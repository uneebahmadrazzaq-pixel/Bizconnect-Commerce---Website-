-- Full account control from the Admin Panel: email confirmation, sign-in links, account deletion and team deletion.
-- Run in the Supabase SQL editor after access-control.sql. Safe to run again. access-control-rollback.sql also switches these off.
begin;

-- Decides, and records, what an admin may do to someone's sign-in account.
-- Called with the admin's own session by the team-admin server function, just before it does the work.
create or replace function public.admin_account_check(p_user uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  account auth.users;
  known boolean;
begin
  perform private.access_require('admin.users', 'view');
  if p_action is null or p_action not in ('invite_link', 'confirm', 'resend', 'reset', 'link', 'delete') then
    raise exception 'Unknown account action.' using errcode = '22023';
  end if;
  -- These could be used to get into an account, or cannot be undone.
  if p_action in ('invite_link', 'confirm', 'link', 'delete') and not private.access_is_super() then
    raise exception 'Only a Super Admin can do this.' using errcode = '42501';
  end if;
  if p_action = 'invite_link' then return '{}'; end if;

  select * into account from auth.users where id = p_user and email is not null;
  if not found then raise exception 'Account not found.' using errcode = '22023'; end if;
  perform private.access_require_manageable(p_user);
  known := exists (select 1 from private.access_users where user_id = p_user and status not in ('rejected', 'removed'));

  if p_action in ('confirm', 'resend') and account.email_confirmed_at is not null then
    raise exception 'This email address is already confirmed.' using errcode = '22023';
  end if;
  if p_action = 'resend' then
    perform private.access_require('admin.users', case when account.invited_at is not null then 'add' else 'approve' end);
  elsif p_action = 'reset' then
    perform private.access_require('admin.users', 'edit');
  elsif p_action = 'delete' and p_user = auth.uid() then
    raise exception 'You cannot delete your own account.' using errcode = '42501';
  end if;
  if p_action in ('reset', 'link') and not known then
    raise exception 'Approve this account first.' using errcode = '22023';
  end if;

  perform private.access_write_log('permission', case p_action
    when 'confirm' then 'Email confirmation by admin requested'
    when 'resend' then 'Confirmation email requested'
    when 'reset' then 'Password reset email requested'
    when 'link' then 'Password link requested'
    else 'Account deletion requested' end, p_user, 'admin.users', null);
  return jsonb_build_object('email', account.email, 'invited', account.invited_at is not null);
end;
$$;

create or replace function public.admin_delete_team(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare label text;
begin
  perform private.access_require('admin.users', 'manage');
  perform 1 from private.access_teams where id = p_id for update;
  if exists (select 1 from private.access_users where team_id = p_id) then
    raise exception 'Move the people in this team to another team first.' using errcode = '22023';
  end if;
  delete from private.access_teams where id = p_id returning name into label;
  if label is null then raise exception 'Team not found.' using errcode = '22023'; end if;
  perform private.access_write_log('permission', 'Team deleted', null, 'admin.users', jsonb_build_object('team', label));
end;
$$;

revoke all on function public.admin_account_check(uuid, text), public.admin_delete_team(uuid) from public, anon, authenticated;
grant execute on function public.admin_account_check(uuid, text), public.admin_delete_team(uuid) to authenticated;

commit;
