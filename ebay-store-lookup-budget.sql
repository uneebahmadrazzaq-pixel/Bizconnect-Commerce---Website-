create schema if not exists private;
create table if not exists private.ebay_store_lookup_budget (
  id boolean primary key default true check (id),
  minute_bucket timestamptz not null, minute_count integer not null,
  day_bucket date not null, day_count integer not null
);
alter table private.ebay_store_lookup_budget enable row level security;
grant usage on schema private to service_role;
grant select, insert, update on private.ebay_store_lookup_budget to service_role;
create or replace function public.acquire_ebay_store_lookup()
returns boolean language sql security invoker set search_path = '' as $$
  with budget as (
    insert into private.ebay_store_lookup_budget as current_budget
      (id, minute_bucket, minute_count, day_bucket, day_count)
    values (true, date_trunc('minute', now()), 1, (now() at time zone 'UTC')::date, 1)
    on conflict (id) do update set
      minute_bucket = excluded.minute_bucket,
      minute_count = case when current_budget.minute_bucket = excluded.minute_bucket then current_budget.minute_count + 1 else 1 end,
      day_bucket = excluded.day_bucket,
      day_count = case when current_budget.day_bucket = excluded.day_bucket then current_budget.day_count + 1 else 1 end
    where (current_budget.minute_bucket <> excluded.minute_bucket or current_budget.minute_count < 30)
      and (current_budget.day_bucket <> excluded.day_bucket or current_budget.day_count < 750)
    returning id
  ) select exists (select 1 from budget);
$$;
revoke all on function public.acquire_ebay_store_lookup() from public, anon, authenticated;
grant execute on function public.acquire_ebay_store_lookup() to service_role;
