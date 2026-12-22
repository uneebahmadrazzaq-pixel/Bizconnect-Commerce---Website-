create table if not exists private.ebay_uk_sales_queue (
  item_id text primary key check (item_id ~ '^\d{9,20}$'),
  group_id text check (group_id ~ '^\d{1,20}$'),
  due_at timestamptz not null default now()
);

create index if not exists ebay_uk_sales_due on private.ebay_uk_sales_queue (due_at, item_id);

create table if not exists private.ebay_uk_sales_snapshots (
  item_id text not null references private.ebay_uk_sales_queue (item_id),
  sample_date date not null,
  sold integer check (sold >= 0),
  series text,
  primary key (item_id, sample_date)
);

alter table private.ebay_uk_sales_queue enable row level security;
alter table private.ebay_uk_sales_snapshots enable row level security;

create or replace function public.ebay_uk_sales_register(p_items jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into private.ebay_uk_sales_queue (item_id, group_id)
  select distinct on (i.item_id) i.item_id, i.group_id
  from jsonb_to_recordset(p_items) as i(item_id text, group_id text)
  order by i.item_id, i.group_id nulls last
  on conflict (item_id) do update set group_id = excluded.group_id
  where excluded.group_id is not null;
$$;

create or replace function public.ebay_uk_sales_claim()
returns table (item_id text, group_id text, lease timestamptz)
language sql security definer set search_path = '' as $$
  with due as (
    select q.item_id from private.ebay_uk_sales_queue q
    where q.due_at <= now()
    order by q.due_at, q.item_id limit 24 for update skip locked
  )
  update private.ebay_uk_sales_queue q set due_at = now() + interval '10 minutes'
  from due where q.item_id = due.item_id returning q.item_id, q.group_id, q.due_at;
$$;

create or replace function public.ebay_uk_sales_save(p_item text, p_lease timestamptz, p_sold integer, p_series text, p_delay integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
begin
  update private.ebay_uk_sales_queue
  set due_at = date_trunc('minute', now()) + make_interval(hours => p_delay)
  where item_id = p_item and due_at = p_lease;
  if found then
    insert into private.ebay_uk_sales_snapshots values (p_item, today, p_sold, p_series)
    on conflict (item_id, sample_date) do update set sold = excluded.sold, series = excluded.series;
  end if;
end;
$$;

create or replace function public.ebay_uk_sales_read(p_ids text[])
returns table (item_id text, lifetime_sales integer, sales_7 integer, sales_14 integer, sales_30 integer, sample_date date)
language sql stable security definer set search_path = '' as $$
  with latest as (
    select distinct on (s.item_id) s.*
    from private.ebay_uk_sales_snapshots s where s.item_id = any(p_ids)
    order by s.item_id, s.sample_date desc
  ), intervals as (
    select l.item_id, l.sold, l.sample_date, days,
      case when l.sample_date >= (now() at time zone 'Asia/Karachi')::date - 1
        and l.series = old.series and l.sold >= old.sold and not exists (
        select 1 from (
          select s.series, s.sold, lag(s.sold) over (order by s.sample_date) as previous
          from private.ebay_uk_sales_snapshots s
          where s.item_id = l.item_id and s.sample_date between old.sample_date and l.sample_date
        ) history where history.series is distinct from l.series or history.sold < history.previous
      ) then l.sold - old.sold end as units
    from latest l cross join (values (7), (14), (30)) as periods(days)
    left join private.ebay_uk_sales_snapshots old
      on old.item_id = l.item_id and old.sample_date = l.sample_date - days
  )
  select i.item_id, i.sold,
    max(i.units) filter (where i.days = 7), max(i.units) filter (where i.days = 14),
    max(i.units) filter (where i.days = 30), i.sample_date
  from intervals i group by i.item_id, i.sold, i.sample_date;
$$;

revoke all on function public.ebay_uk_sales_register(jsonb), public.ebay_uk_sales_claim(),
  public.ebay_uk_sales_save(text, timestamptz, integer, text, integer), public.ebay_uk_sales_read(text[])
  from public, anon, authenticated;
grant execute on function public.ebay_uk_sales_register(jsonb), public.ebay_uk_sales_claim(),
  public.ebay_uk_sales_save(text, timestamptz, integer, text, integer), public.ebay_uk_sales_read(text[])
  to service_role;

select cron.schedule('ebay-uk-listing-sales', '* * * * *', $job$
  select net.http_post(
    url := 'https://crcqdkpaofrvkbfmdsls.supabase.co/functions/v1/research-nightly-sync',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('action', 'ebay-uk-sales-snapshot', 'key', public.read_research_connection()),
    timeout_milliseconds := 55000
  ) where exists (select 1 from private.ebay_uk_sales_queue where due_at <= now());
$job$);

create table if not exists private.ebay_uk_sales_budget (
  budget_date date primary key,
  calls integer not null
);
alter table private.ebay_uk_sales_budget enable row level security;

create or replace function public.acquire_ebay_uk_sales_budget()
returns boolean language sql security definer set search_path = '' as $$
  with reserved as (
    insert into private.ebay_uk_sales_budget as b (budget_date, calls)
    values ((now() at time zone 'UTC')::date, 1)
    on conflict (budget_date) do update set calls = b.calls + 1 where b.calls < 2000
    returning 1
  )
  select exists (select 1 from reserved);
$$;
revoke all on function public.acquire_ebay_uk_sales_budget() from public, anon, authenticated;
grant execute on function public.acquire_ebay_uk_sales_budget() to service_role;

create or replace function public.ebay_uk_sales_progress(p_ids text[])
returns table (
  item_id text, lifetime_sales integer, sales_7 integer, sales_14 integer, sales_30 integer,
  sample_date date, available_7 date, available_14 date, available_30 date
)
language sql stable security definer set search_path = '' as $$
  select r.*, dates.available_7, dates.available_14, dates.available_30
  from public.ebay_uk_sales_read(p_ids) r
  join private.ebay_uk_sales_snapshots latest using (item_id, sample_date)
  cross join lateral (
    select
      min(history.sample_date + 7) filter (where history.sample_date + 7 >= today.date) as available_7,
      min(history.sample_date + 14) filter (where history.sample_date + 14 >= today.date) as available_14,
      min(history.sample_date + 30) filter (where history.sample_date + 30 >= today.date) as available_30
    from (
      select s.sample_date, s.sold, s.series,
        max(s.sample_date) filter (where s.series is distinct from s.previous_series or s.sold < s.previous_sold)
          over () as restarted
      from (
        select snap.*, lag(snap.sold) over timeline as previous_sold,
          lag(snap.series) over timeline as previous_series
        from private.ebay_uk_sales_snapshots snap
        where snap.item_id = r.item_id and snap.sample_date >= (now() at time zone 'Asia/Karachi')::date - 30
        window timeline as (order by snap.sample_date)
      ) s
    ) history
    cross join (select (now() at time zone 'Asia/Karachi')::date as date) today
    where history.sample_date >= history.restarted and latest.sold is not null
      and history.sold is not null and history.series = latest.series
  ) dates;
$$;
revoke all on function public.ebay_uk_sales_progress(text[]) from public, anon, authenticated;
grant execute on function public.ebay_uk_sales_progress(text[]) to service_role;

create or replace function public.ebay_uk_sales_claim_first(p_ids text[])
returns table (item_id text, group_id text, lease timestamptz)
language sql security definer set search_path = '' as $$
  with due as (
    select q.item_id from private.ebay_uk_sales_queue q
    where q.item_id = any(p_ids) and q.due_at <= now()
      and not exists (select 1 from private.ebay_uk_sales_snapshots s where s.item_id = q.item_id)
    order by array_position(p_ids, q.item_id) limit 12 for update skip locked
  )
  update private.ebay_uk_sales_queue q set due_at = now() + interval '10 minutes'
  from due where q.item_id = due.item_id returning q.item_id, q.group_id, q.due_at;
$$;
revoke all on function public.ebay_uk_sales_claim_first(text[]) from public, anon, authenticated;
grant execute on function public.ebay_uk_sales_claim_first(text[]) to service_role;
