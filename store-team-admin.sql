create table if not exists private.store_team_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table if not exists private.store_team_decisions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null check (status in ('rejected', 'removed'))
);
alter table private.store_team_admins enable row level security;
alter table private.store_team_decisions enable row level security;

-- Replace the placeholder with the admin's email when running this. Never commit the real address.
insert into private.store_team_admins (user_id)
select id from auth.users
where lower(email) = 'admin@example.com' and email_confirmed_at is not null
on conflict do nothing;

create or replace function public.is_store_team_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.store_team_admins a
    join public.store_team_members m using (user_id)
    where a.user_id = (select auth.uid())
  );
$$;

create or replace function public.list_store_team_accounts()
returns table (user_id uuid, email text, status text, confirmed boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_store_team_admin() then
    raise exception 'Team admin access required' using errcode = '42501';
  end if;
  return query select u.id, u.email::text,
    case when a.user_id is not null then 'admin'
         when m.user_id is not null then 'approved'
         else coalesce(d.status, 'pending') end,
    u.email_confirmed_at is not null
  from auth.users u
  left join private.store_team_admins a on a.user_id = u.id
  left join public.store_team_members m on m.user_id = u.id
  left join private.store_team_decisions d on d.user_id = u.id
  where u.email is not null
  order by u.created_at desc, u.id;
end;
$$;

create or replace function public.set_store_team_access(p_user uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  confirmed boolean;
  approved boolean;
begin
  if not public.is_store_team_admin() then
    raise exception 'Team admin access required' using errcode = '42501';
  end if;
  select u.email_confirmed_at is not null into confirmed
  from auth.users u where u.id = p_user and u.email is not null for update;
  if not found then raise exception 'Account not found'; end if;
  if exists (select 1 from private.store_team_admins where user_id = p_user) then
    raise exception 'Team admin access cannot be changed here';
  end if;
  approved := exists (select 1 from public.store_team_members where user_id = p_user);
  case p_action
    when 'approve' then
      if not confirmed then raise exception 'The account must confirm its email first'; end if;
      insert into public.store_team_members (user_id) values (p_user) on conflict do nothing;
      delete from private.store_team_decisions where user_id = p_user;
    when 'reject' then
      if approved then raise exception 'Use Remove access for an approved member'; end if;
      if exists (select 1 from private.store_team_decisions where user_id = p_user and status = 'removed') then
        raise exception 'This account already had its access removed';
      end if;
      insert into private.store_team_decisions (user_id, status) values (p_user, 'rejected')
      on conflict (user_id) do update set status = excluded.status;
    when 'remove' then
      if not approved then raise exception 'This account has no team access'; end if;
      delete from public.store_team_members where user_id = p_user;
      insert into private.store_team_decisions (user_id, status) values (p_user, 'removed')
      on conflict (user_id) do update set status = excluded.status;
    else raise exception 'Unknown access action';
  end case;
end;
$$;

revoke all on function public.is_store_team_admin(), public.list_store_team_accounts(),
  public.set_store_team_access(uuid, text) from public, anon, authenticated;
grant execute on function public.is_store_team_admin(), public.list_store_team_accounts(),
  public.set_store_team_access(uuid, text) to authenticated;
