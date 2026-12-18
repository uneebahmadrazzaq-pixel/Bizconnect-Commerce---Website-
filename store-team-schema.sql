begin;
create table public.store_team_members (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.store_team_members enable row level security;
revoke all on public.store_team_members from anon, authenticated;
grant select on public.store_team_members to authenticated;
create policy store_team_read_self on public.store_team_members for select to authenticated using ((select auth.uid()) = user_id);

create table public.team_stores (
  id uuid primary key,
  country text not null check (country in ('uk','usa','germany','australia')),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 32768)
);
create index team_stores_country on public.team_stores(country);
alter table public.team_stores enable row level security;
revoke all on public.team_stores from anon, authenticated;
grant select, insert, update on public.team_stores to authenticated;
create policy team_store_access on public.team_stores for all to authenticated
  using (exists (select 1 from public.store_team_members where user_id = (select auth.uid())))
  with check (exists (select 1 from public.store_team_members where user_id = (select auth.uid())));

create table public.team_listing_sales (
  store_id uuid not null references public.team_stores(id) on delete cascade,
  item_id text not null check (item_id ~ '^[0-9]{9,20}$'),
  lifetime_sales integer check (lifetime_sales >= 0),
  sales_7 integer check (sales_7 >= 0),
  sales_14 integer check (sales_14 >= 0),
  sales_30 integer check (sales_30 >= 0),
  imported_at timestamptz not null default now(),
  primary key (store_id, item_id)
);
alter table public.team_listing_sales enable row level security;
revoke all on public.team_listing_sales from anon, authenticated;
grant select, insert, update on public.team_listing_sales to authenticated;
create policy team_listing_sales_access on public.team_listing_sales for all to authenticated
  using (exists (select 1 from public.store_team_members where user_id = (select auth.uid())))
  with check (exists (select 1 from public.store_team_members where user_id = (select auth.uid())));

create function public.import_team_listing_sales(p_store uuid, p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare affected integer;
begin
  if not exists (select 1 from public.team_stores where id = p_store) then
    raise exception 'Store is unavailable';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 2000 then
    raise exception 'Import must contain between 1 and 2000 listings';
  end if;
  insert into public.team_listing_sales as existing
    (store_id, item_id, lifetime_sales, sales_7, sales_14, sales_30)
  select p_store, source.item_id, source.lifetime_sales, source.sales_7, source.sales_14, source.sales_30
  from jsonb_to_recordset(p_rows) as source(item_id text, lifetime_sales integer, sales_7 integer, sales_14 integer, sales_30 integer)
  on conflict (store_id, item_id) do update set
    lifetime_sales = coalesce(excluded.lifetime_sales, existing.lifetime_sales),
    sales_7 = coalesce(excluded.sales_7, existing.sales_7),
    sales_14 = coalesce(excluded.sales_14, existing.sales_14),
    sales_30 = coalesce(excluded.sales_30, existing.sales_30),
    imported_at = now();
  get diagnostics affected = row_count;
  return affected;
end;
$$;
revoke all on function public.import_team_listing_sales(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.import_team_listing_sales(uuid,jsonb) to authenticated;
commit;
