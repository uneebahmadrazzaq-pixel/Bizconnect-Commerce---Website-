-- eBay Reports & Listing: orders, tracking, returns, messages, account health, money, bank checks, expenses and clients.
-- Needs access-control.sql and listings.sql. Run once in the Supabase SQL editor. It is one transaction: any error leaves the database unchanged.
-- Undo with ebay-hub-rollback.sql.
--
-- Accounts are the stores that listings.sql already has. As there, every table is private and is reached only through functions:
--   hub_*       called by signed-in people. Each one checks the person's permission for that account.
--   hub_srv_*   called only by the ebay-listings server function.
begin;

do $$
begin
  if to_regclass('private.listing_stores') is null then raise exception 'Run listings.sql first.'; end if;
  if to_regclass('private.hub_stores') is not null then raise exception 'ebay-hub.sql has already been run.'; end if;
end;
$$;

-- ---------------------------------------------------------------- what one person may do in one account
alter table private.listing_access drop constraint listing_access_permissions_check;
alter table private.listing_access add constraint listing_access_permissions_check check (permissions <@ array['view_store', 'view_listings', 'view_prices',
  'view_costs', 'create', 'edit_draft', 'submit', 'view_approved', 'approve', 'publish', 'edit_live', 'change_prices', 'update_quantity', 'end', 'bulk', 'export', 'connect',
  'view_orders', 'edit_orders', 'view_messages', 'send_messages', 'view_health', 'view_reports', 'edit_reports'] and 'view_store' = any (permissions));

create or replace function private.listing_perms(p_user uuid, p_store uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select case
    when not (private.access_allowed(p_user, 'listings', 'view') or private.access_allowed(p_user, 'reports', 'view')) then '{}'
    when (select user_type from private.access_users where user_id = p_user) = 'super_admin' then
      array['view_store', 'view_listings', 'view_prices', 'view_costs', 'create', 'edit_draft', 'submit', 'view_approved', 'approve',
        'publish', 'edit_live', 'change_prices', 'update_quantity', 'end', 'bulk', 'export', 'connect',
        'view_orders', 'edit_orders', 'view_messages', 'send_messages', 'view_health', 'view_reports', 'edit_reports']
    else coalesce((select permissions from private.listing_access where user_id = p_user and store_id = p_store), '{}') end;
$$;

-- ---------------------------------------------------------------- tables
create table private.hub_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  contact text not null default '' check (length(contact) <= 100),
  email text not null default '' check (length(email) <= 254),
  phone text not null default '' check (length(phone) <= 40),
  notes text not null default '' check (length(notes) <= 2000),
  agency_percent numeric(5, 2) not null default 0 check (agency_percent between 0 and 100),
  client_percent numeric(5, 2) not null default 100,
  created_at timestamptz not null default now(),
  check (agency_percent + client_percent = 100)
);
create unique index hub_clients_name on private.hub_clients (lower(name));

create table private.hub_stores (
  store_id uuid primary key references private.listing_stores (id) on delete cascade,
  client_id uuid references private.hub_clients (id) on delete set null,
  managed_since date not null default current_date,
  sheet_url text check (sheet_url ~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$'),
  sheet_key uuid,                          -- Vault id
  next_sync_at timestamptz not null default now(),
  lease timestamptz,
  synced_at timestamptz,
  marks jsonb not null default '{}',       -- how far each kind of data has been read
  errors jsonb not null default '{}',      -- kind -> what went wrong last time
  level text,
  projected text,
  health jsonb not null default '[]',
  health_at timestamptz
);
insert into private.hub_stores (store_id, managed_since) select id, created_at::date from private.listing_stores;
create function private.hub_add_store() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.hub_stores (store_id) values (new.id);
  return new;
end;
$$;
create trigger hub_add_store after insert on private.listing_stores for each row execute function private.hub_add_store();

create table private.hub_orders (
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  order_id text not null,
  line_id text not null,
  item_id text,
  sku text,
  title text not null default '',
  variation text,
  quantity integer not null default 1,
  total numeric(12, 2) not null default 0,   -- item and postage, without tax that eBay collects
  refunded numeric(12, 2) not null default 0,
  currency text not null,
  buyer text,
  ship_to jsonb not null default '{}',
  ordered_at timestamptz not null,
  ship_by timestamptz,
  deliver_by timestamptz,
  cancelled boolean not null default false,
  shipped_at timestamptz,
  delivered_at timestamptz,
  carrier text,
  tracking text,
  tracking_sent boolean not null default false,   -- eBay has this tracking number
  -- Filled in by the team, here or in the Google Sheet. eBay never overwrites these.
  supplier_order text,
  supplier_cost numeric(12, 2) check (supplier_cost >= 0),
  supplier_at timestamptz,
  note text,
  source_refund text not null default 'none' check (source_refund in ('none', 'waiting', 'received', 'refused')),
  source_refund_amount numeric(12, 2) check (source_refund_amount >= 0),
  changed_at timestamptz not null default now(),
  sheet_at timestamptz,
  primary key (store_id, order_id, line_id)
);
create index hub_orders_date on private.hub_orders (store_id, ordered_at desc);

create table private.hub_cases (
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  kind text not null check (kind in ('return', 'inr')),
  case_id text not null,
  order_id text,
  title text not null default '',
  buyer text,
  reason text not null default '',
  status text not null default '',
  open boolean not null,
  needs_action boolean not null default false,
  escalated boolean not null default false,
  respond_by timestamptz,
  amount numeric(12, 2),
  opened_at timestamptz not null,
  closed_at timestamptz,
  seen_at timestamptz not null default now(),
  primary key (store_id, kind, case_id)
);

create table private.hub_threads (
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  thread_id text not null,
  buyer text not null default '',
  title text not null default '',
  item_id text,
  unread integer not null default 0,
  last_text text not null default '',
  last_mine boolean not null default false,
  last_at timestamptz,
  primary key (store_id, thread_id)
);
create table private.hub_messages (
  store_id uuid not null,
  message_id text not null,
  thread_id text not null,
  mine boolean not null,
  body text not null,
  at timestamptz not null,
  primary key (store_id, message_id),
  foreign key (store_id, thread_id) references private.hub_threads on delete cascade
);
create index hub_messages_thread on private.hub_messages (store_id, thread_id, at);

create table private.hub_templates (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  stage text not null check (stage in ('manual', 'ordered', 'dispatched', 'delivered', 'message', 'return', 'inr')),
  body text not null check (length(btrim(body)) between 1 and 1800),
  delay_hours integer not null default 0 check (delay_hours between 0 and 720),
  enabled_at timestamptz                   -- null: not sent automatically. Nothing that happened before this moment is answered.
);
-- One row for each automatic message, written before it is sent, so nobody ever receives the same one twice.
create table private.hub_sent (
  template_id uuid not null references private.hub_templates (id) on delete cascade,
  about text not null,
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  at timestamptz not null default now(),
  error text,
  done boolean not null default false,
  primary key (template_id, about)
);

create table private.hub_money (
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  kind text not null,
  transaction_id text not null,
  at timestamptz not null,
  order_id text,
  net numeric(12, 2) not null,             -- what it added to, or took from, the eBay balance
  fee numeric(12, 2) not null default 0,   -- selling fees inside net: negative when charged
  fee_type text,
  payout_id text,
  memo text,
  currency text not null,
  primary key (store_id, kind, transaction_id)
);
create index hub_money_date on private.hub_money (store_id, at);
create table private.hub_payouts (
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  payout_id text not null,
  at timestamptz not null,
  amount numeric(12, 2) not null,
  currency text not null,
  status text not null,
  reference text,
  primary key (store_id, payout_id)
);

create table private.hub_expenses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  spent_on date not null,
  category text not null check (length(btrim(category)) between 1 and 60),
  description text not null default '' check (length(description) <= 300),
  amount numeric(12, 2) not null check (amount > 0),
  created_by uuid references auth.users (id) on delete set null
);
-- The result only. The bank statement itself is read in the browser and is never stored.
create table private.hub_bank_checks (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  from_date date not null,
  to_date date not null,
  result jsonb not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- A link that lets the owner of an eBay account connect it from their own computer, without an account on this website.
create table private.hub_invites (
  token text primary key,
  store_id uuid not null unique references private.listing_stores (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '48 hours'
);

alter table private.listing_drafts add column ad_rate numeric(4, 1) check (ad_rate between 2 and 100);

do $$
declare t text;
begin
  foreach t in array array['clients', 'stores', 'orders', 'cases', 'threads', 'messages', 'templates', 'sent', 'money', 'payouts', 'expenses', 'bank_checks', 'invites'] loop
    execute format('alter table private.hub_%s enable row level security', t);
    execute format('revoke all on private.hub_%s from public, anon, authenticated, service_role', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------- shared
create function private.hub_zone(p_marketplace text) returns text language sql immutable set search_path = '' as $$
  select case p_marketplace when 'EBAY_GB' then 'Europe/London' when 'EBAY_IE' then 'Europe/Dublin' when 'EBAY_US' then 'America/Los_Angeles'
    when 'EBAY_CA' then 'America/Toronto' when 'EBAY_AU' then 'Australia/Sydney' else 'Europe/Berlin' end;
$$;

create function private.hub_need(p_store uuid, p_permission text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_store is null or not (p_permission = any (private.listing_perms(auth.uid(), p_store))) then
    raise exception 'You do not have permission to do this in this account.' using errcode = '42501';
  end if;
end;
$$;

-- An order line's place on its way to the buyer.
-- A parcel without a delivery scan stops being late 30 days after its date: a buyer can no longer report it then. An order that was refunded before it was sent needs no work.
create function private.hub_stage(o private.hub_orders) returns text language sql stable set search_path = '' as $$
  select case when o.cancelled then 'cancelled' when o.delivered_at is not null then 'delivered'
    when o.shipped_at is not null then case when coalesce(o.deliver_by, o.shipped_at + interval '14 days') < now() - interval '30 days' then 'unconfirmed' else 'shipped' end
    when o.total > 0 and o.refunded >= o.total then 'refunded' else 'awaiting' end;
$$;

-- eBay evaluates sellers on the 20th of each month.
create function private.hub_next_evaluation() returns date language sql stable set search_path = '' as $$
  select (date_trunc('month', current_date) + case when extract(day from current_date) > 20 then interval '1 month' else interval '0' end)::date + 19;
$$;

-- ---------------------------------------------------------------- overview and accounts
create function private.hub_account(p_store uuid, p_perms text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s private.listing_stores; h private.hub_stores; zone text; today date; sales jsonb := '{}'; orders jsonb := '{}'; cases jsonb := '{}'; messages jsonb := '{}'; stock jsonb := '{}'; health jsonb := '{}'; c private.hub_clients;
begin
  select * into s from private.listing_stores where id = p_store;
  select * into h from private.hub_stores where store_id = p_store;
  select * into c from private.hub_clients where id = h.client_id;
  zone := private.hub_zone(s.marketplace);
  today := (now() at time zone zone)::date;
  if 'view_orders' = any (p_perms) then
    with o as materialized (
      select x as row, (x.ordered_at at time zone zone)::date as day, private.hub_stage(x) as stage, x.total, x.cancelled from private.hub_orders x where store_id = p_store)
    select jsonb_build_object(
      'today', coalesce(sum(total) filter (where day = today), 0), 'orders_today', count(distinct (row).order_id) filter (where day = today),
      'd7', coalesce(sum(total) filter (where day > today - 7), 0), 'p7', coalesce(sum(total) filter (where day <= today - 7 and day > today - 14), 0),
      'd30', coalesce(sum(total) filter (where day > today - 30), 0), 'p30', coalesce(sum(total) filter (where day <= today - 30 and day > today - 60), 0),
      'd365', coalesce(sum(total) filter (where day > today - 365), 0),
      'year', coalesce(sum(total) filter (where day >= date_trunc('year', today)::date), 0),
      'last_year', coalesce(sum(total) filter (where day >= (date_trunc('year', today) - interval '1 year')::date and day <= (today - interval '1 year')::date), 0),
      'days', (select coalesce(jsonb_object_agg(d.day, d.n), '{}') from (select day, sum(total) as n from o where not cancelled and day > today - 366 group by day) d))
      into sales from o where not cancelled;
    select jsonb_build_object(
      'awaiting', count(*) filter (where stage = 'awaiting'),
      'late', count(*) filter (where stage = 'awaiting' and (x).ship_by < now()),
      'supplier_missing', count(*) filter (where stage = 'awaiting' and coalesce((x).supplier_order, '') = ''),
      'tracking_missing', count(*) filter (where stage in ('awaiting', 'shipped') and coalesce((x).tracking, '') = '' and (stage = 'shipped' or coalesce((x).supplier_order, '') <> '')),
      'in_transit', count(*) filter (where stage = 'shipped'),
      'overdue', count(*) filter (where stage = 'shipped' and (x).deliver_by < now()),
      'delivered_30', count(*) filter (where stage = 'delivered' and (x).delivered_at > now() - interval '30 days'),
      'source_waiting', count(*) filter (where (x).source_refund = 'waiting'))
      into orders from (select o as x, private.hub_stage(o) as stage from private.hub_orders o where o.store_id = p_store and o.ordered_at > now() - interval '90 days') q;
  end if;
  if p_perms && '{view_orders,view_health}' then
    select jsonb_build_object(
      'returns_open', count(*) filter (where k.kind = 'return' and k.open), 'returns_action', count(*) filter (where k.kind = 'return' and k.open and k.needs_action),
      'inr_open', count(*) filter (where k.kind = 'inr' and k.open), 'inr_action', count(*) filter (where k.kind = 'inr' and k.open and k.needs_action),
      'escalated', count(*) filter (where k.open and k.escalated),
      'returns', jsonb_build_array(count(*) filter (where k.kind = 'return' and k.opened_at > now() - interval '7 days'), count(*) filter (where k.kind = 'return' and k.opened_at > now() - interval '14 days'), count(*) filter (where k.kind = 'return' and k.opened_at > now() - interval '30 days')),
      'inr', jsonb_build_array(count(*) filter (where k.kind = 'inr' and k.opened_at > now() - interval '7 days'), count(*) filter (where k.kind = 'inr' and k.opened_at > now() - interval '14 days'), count(*) filter (where k.kind = 'inr' and k.opened_at > now() - interval '30 days')))
      into cases from private.hub_cases k where k.store_id = p_store;
    health := jsonb_build_object('level', h.level, 'projected', h.projected, 'health_at', h.health_at, 'metrics', h.health);
  end if;
  if 'view_messages' = any (p_perms) then
    select jsonb_build_object('unread', coalesce(sum(t.unread), 0), 'awaiting_reply', count(*) filter (where not t.last_mine and t.last_at is not null)) into messages from private.hub_threads t where t.store_id = p_store;
  end if;
  if 'view_listings' = any (p_perms) then
    select jsonb_build_object('active', count(*) filter (where l.status = 'active'), 'out_of_stock', count(*) filter (where l.status = 'active' and l.available = 0)) into stock from private.listing_live l where l.store_id = p_store;
  end if;
  return jsonb_build_object('id', s.id, 'name', s.name, 'username', s.ebay_username, 'marketplace', s.marketplace, 'environment', s.environment, 'currency', s.currency, 'status', s.status,
    'today', today, 'managed_since', h.managed_since, 'synced_at', h.synced_at, 'syncing', coalesce(h.lease > now(), false), 'errors', h.errors || jsonb_strip_nulls(jsonb_build_object('listings', s.sync_error)),
    'client', case when c.id is not null then jsonb_build_object('id', c.id, 'name', c.name) end, 'permissions', to_jsonb(p_perms),
    'teams', coalesce((select jsonb_agg(distinct t.name) from private.listing_access a join private.access_users u on u.user_id = a.user_id join private.access_teams t on t.id = u.team_id where a.store_id = p_store and u.status = 'active'), '[]'),
    'sales', sales, 'orders', orders, 'cases', cases, 'messages', messages, 'listings', stock, 'health', health);
end;
$$;

create function public.hub_accounts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.access_require('reports', 'view');
  return jsonb_build_object('next_evaluation', private.hub_next_evaluation(), 'live_publishing', (select live_publishing from private.listing_config),
    'aliexpress', exists (select 1 from private.listing_tokens where owner = 'aliexpress' and coalesce(refresh_expires_at, access_expires_at) > now()),
    'accounts', coalesce((select jsonb_agg(private.hub_account(s.id, p.perms) order by s.name) from private.listing_stores s
      cross join lateral (select private.listing_perms(auth.uid(), s.id) as perms) p where 'view_store' = any (p.perms)), '[]'));
end;
$$;

create function public.hub_account(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.hub_need(p_store, 'view_store');
  return private.hub_account(p_store, private.listing_perms(auth.uid(), p_store)) || jsonb_build_object('next_evaluation', private.hub_next_evaluation(),
    'live_publishing', (select live_publishing from private.listing_config), 'sheet', (select sheet_url from private.hub_stores where store_id = p_store and 'edit_orders' = any (private.listing_perms(auth.uid(), p_store))),
    'aliexpress', exists (select 1 from private.listing_tokens where owner = 'aliexpress' and coalesce(refresh_expires_at, access_expires_at) > now()));
end;
$$;

-- ---------------------------------------------------------------- orders
create function public.hub_orders(p_store uuid, p_filter text, p_search text, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare costs boolean; result jsonb;
begin
  perform private.hub_need(p_store, 'view_orders');
  costs := 'view_costs' = any (private.listing_perms(auth.uid(), p_store));
  with found as (
    select o as row, private.hub_stage(o) as stage, (select jsonb_agg(jsonb_build_object('kind', k.kind, 'open', k.open, 'status', k.status)) from private.hub_cases k where k.store_id = o.store_id and k.order_id = o.order_id) as cases
    -- The work lists cover 90 days, which is how long parcels are followed. 'All' goes back as far as the orders do.
    from private.hub_orders o where o.store_id = p_store and (coalesce(p_filter, 'all') in ('all', 'delivered', 'cases') or o.ordered_at > now() - interval '90 days')
      and (coalesce(p_search, '') = '' or strpos(lower(concat_ws(' ', o.order_id, o.title, o.sku, o.buyer, o.supplier_order, o.tracking, o.ship_to->>'name')), lower(p_search)) > 0)
  ), kept as (
    select * from found f where case coalesce(p_filter, 'all')
      when 'all' then true
      when 'awaiting' then stage = 'awaiting'
      when 'late' then stage = 'awaiting' and (f.row).ship_by < now()
      when 'supplier_missing' then stage = 'awaiting' and coalesce((f.row).supplier_order, '') = ''
      when 'tracking_missing' then stage in ('awaiting', 'shipped') and coalesce((f.row).tracking, '') = '' and (stage = 'shipped' or coalesce((f.row).supplier_order, '') <> '')
      when 'in_transit' then stage = 'shipped'
      when 'overdue' then stage = 'shipped' and (f.row).deliver_by < now()
      when 'delivered' then stage = 'delivered'
      when 'cases' then f.cases @> '[{"open":true}]'
      when 'source_waiting' then (f.row).source_refund = 'waiting'
      else false end
  )
  select jsonb_build_object('total', (select count(*) from kept), 'rows', coalesce((select jsonb_agg((to_jsonb(p.row) - 'store_id' - case when costs then '' else 'supplier_cost' end - case when costs then '' else 'source_refund_amount' end)
      || jsonb_build_object('stage', p.stage, 'cases', coalesce(p.cases, '[]')) order by (p.row).ordered_at desc, (p.row).line_id)
    from (select * from kept k order by (k.row).ordered_at desc, (k.row).line_id limit 50 offset greatest(coalesce(p_offset, 0), 0)) p), '[]')) into result;
  return result;
end;
$$;

-- What the team adds to an order. Used by the website and by the Google Sheet.
create function private.hub_apply(p_store uuid, p_order text, p_line text, p jsonb, p_costs boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare o private.hub_orders; was private.hub_orders;
begin
  select * into o from private.hub_orders where store_id = p_store and order_id = p_order and line_id = p_line for update;
  if o.order_id is null then raise exception 'That order was not found.' using errcode = '22023'; end if;
  was := o;
  if p ? 'supplier_order' then
    o.supplier_order := nullif(private.listing_text(p, 'supplier_order', 80, 'The supplier order number'), '');
    o.supplier_at := case when o.supplier_order is null then null else coalesce(o.supplier_at, now()) end;
  end if;
  if p ? 'supplier_cost' and p_costs then o.supplier_cost := private.listing_number(p->>'supplier_cost', 0, 999999, 2, 'The supplier cost'); end if;
  if p ? 'tracking' or p ? 'carrier' then
    if p ? 'tracking' then o.tracking := nullif(regexp_replace(private.listing_text(p, 'tracking', 60, 'The tracking number'), '[\s-]', '', 'g'), ''); end if;
    if p ? 'carrier' then o.carrier := nullif(private.listing_text(p, 'carrier', 60, 'The carrier'), ''); end if;
    if o.tracking !~ '^[A-Za-z0-9]+$' then raise exception 'A tracking number can only have letters and numbers.' using errcode = '22023'; end if;
    if (o.tracking, o.carrier) is distinct from (was.tracking, was.carrier) then o.tracking_sent := false; end if;
  end if;
  if p ? 'note' then o.note := nullif(private.listing_text(p, 'note', 500, 'The note'), ''); end if;
  if p ? 'source_refund' then
    if coalesce(p->>'source_refund', '') not in ('none', 'waiting', 'received', 'refused') then raise exception 'Choose a refund status from the list.' using errcode = '22023'; end if;
    o.source_refund := p->>'source_refund';
  end if;
  if p ? 'source_refund_amount' and p_costs then o.source_refund_amount := private.listing_number(p->>'source_refund_amount', 0, 999999, 2, 'The refund from the supplier'); end if;
  if o is not distinct from was then return false; end if;
  update private.hub_orders set supplier_order = o.supplier_order, supplier_at = o.supplier_at, supplier_cost = o.supplier_cost, tracking = o.tracking, carrier = o.carrier, tracking_sent = o.tracking_sent,
    note = o.note, source_refund = o.source_refund, source_refund_amount = o.source_refund_amount, changed_at = clock_timestamp() where store_id = p_store and order_id = p_order and line_id = p_line;
  return true;
end;
$$;

create function public.hub_save_order(p_store uuid, p_order text, p_line text, p_changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.hub_need(p_store, 'edit_orders');
  if private.hub_apply(p_store, p_order, p_line, coalesce(p_changes, '{}'), 'view_costs' = any (private.listing_perms(auth.uid(), p_store))) then
    perform private.listing_note(auth.uid(), p_store, null, null, 'Order updated', jsonb_build_object('order', p_order, 'changed', (select jsonb_agg(k) from jsonb_object_keys(p_changes) k)));
  end if;
end;
$$;

create function public.hub_cases(p_store uuid, p_open boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.listing_perms(auth.uid(), p_store) && '{view_orders,view_health}' then perform private.hub_need(p_store, 'view_orders'); end if;
  return coalesce((select jsonb_agg((to_jsonb(k) - 'store_id') || (select jsonb_build_object('title', coalesce(nullif(k.title, ''), min(o.title), ''), 'line_id', min(o.line_id), 'source_refund', min(o.source_refund))
      from private.hub_orders o where o.store_id = k.store_id and o.order_id = k.order_id) order by k.open desc, k.needs_action desc, k.opened_at desc) from (
    select * from private.hub_cases where store_id = p_store and (open or not coalesce(p_open, true)) order by open desc, needs_action desc, opened_at desc limit 200) k), '[]');
end;
$$;

-- ---------------------------------------------------------------- messages
create function public.hub_threads(p_store uuid, p_unanswered boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.hub_need(p_store, 'view_messages');
  return coalesce((select jsonb_agg(to_jsonb(t) - 'store_id' order by t.last_at desc nulls last) from (select * from private.hub_threads
    where store_id = p_store and (not coalesce(p_unanswered, false) or not last_mine or unread > 0) order by last_at desc nulls last limit 100) t), '[]');
end;
$$;
create function public.hub_thread(p_store uuid, p_thread text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.hub_need(p_store, 'view_messages');
  return coalesce((select jsonb_agg(to_jsonb(m) - 'store_id' - 'thread_id' order by m.at) from (select * from private.hub_messages where store_id = p_store and thread_id = p_thread order by at desc limit 100) m), '[]');
end;
$$;
create function public.hub_templates(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.hub_need(p_store, 'view_messages');
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'stage', t.stage, 'body', t.body, 'delay_hours', t.delay_hours, 'enabled', t.enabled_at is not null,
    'sent', (select count(*) from private.hub_sent x where x.template_id = t.id and x.done and x.error is null), 'failed', (select count(*) from private.hub_sent x where x.template_id = t.id and x.error is not null),
    'last_error', (select x.error from private.hub_sent x where x.template_id = t.id and x.error is not null order by x.at desc limit 1)) order by t.stage, t.name) from private.hub_templates t where t.store_id = p_store), '[]');
end;
$$;
create function public.hub_save_template(p_store uuid, p_id uuid, p_template jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare saved uuid; on_now boolean := coalesce((p_template->>'enabled')::boolean, false) and p_template->>'stage' <> 'manual';
begin
  perform private.hub_need(p_store, 'send_messages');
  if exists (select 1 from regexp_matches(coalesce(p_template->>'body', ''), '\{([^{}]*)\}', 'g') m where m[1] not in ('buyer', 'item', 'order', 'tracking', 'carrier', 'store')) then
    raise exception 'A template can use {buyer}, {item}, {order}, {tracking}, {carrier} and {store}. Something else is in curly brackets.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into private.hub_templates (store_id, name, stage, body, delay_hours, enabled_at)
    values (p_store, btrim(p_template->>'name'), p_template->>'stage', btrim(p_template->>'body'), coalesce((p_template->>'delay_hours')::integer, 0), case when on_now then now() end) returning id into saved;
  else
    update private.hub_templates set name = btrim(p_template->>'name'), stage = p_template->>'stage', body = btrim(p_template->>'body'), delay_hours = coalesce((p_template->>'delay_hours')::integer, 0),
      -- Switching on, or moving to another stage, starts from now. An edit does not.
      enabled_at = case when not on_now then null when stage = p_template->>'stage' then coalesce(enabled_at, now()) else now() end where id = p_id and store_id = p_store returning id into saved;
    if saved is null then raise exception 'That template no longer exists.' using errcode = '22023'; end if;
  end if;
  perform private.listing_note(auth.uid(), p_store, null, null, 'Message template saved', jsonb_build_object('name', p_template->>'name', 'automatic', on_now));
  return saved;
exception when check_violation or not_null_violation or invalid_text_representation then
  raise exception 'Give the template a name, a stage and a message of at most 1,800 characters, with a delay of 0 to 720 hours.' using errcode = '22023';
end;
$$;
create function public.hub_delete_template(p_store uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.hub_need(p_store, 'send_messages');
  delete from private.hub_templates where id = p_id and store_id = p_store;
end;
$$;

-- ---------------------------------------------------------------- reports
-- One row a month. Money from eBay is used where it has been read; before that, sales come from the orders and fees are unknown (null).
create function private.hub_months(p_store uuid, p_from date, p_to date) returns table (month text, orders integer, sales numeric, refunds numeric, fees numeric, ads numeric, labels numeric, other numeric,
  purchases numeric, purchases_missing integer, source_refunds numeric, expenses numeric, profit numeric, from_ebay boolean)
language sql stable security definer set search_path = '' as $$
  with z as (select private.hub_zone(marketplace) as zone from private.listing_stores where id = p_store),
  m as (select to_char(d, 'YYYY-MM') as month from generate_series(date_trunc('month', p_from), p_to, interval '1 month') d),
  o as (select to_char(x.ordered_at at time zone z.zone, 'YYYY-MM') as month, count(distinct x.order_id) filter (where not x.cancelled)::integer as n, sum(x.total) filter (where not x.cancelled) as sales, sum(x.refunded) filter (where not x.cancelled) as refunds,
      sum(x.supplier_cost) as cost, count(*) filter (where not x.cancelled and x.supplier_cost is null)::integer as missing, sum(x.source_refund_amount) filter (where x.source_refund = 'received') as back
    from private.hub_orders x cross join z where x.store_id = p_store and (x.ordered_at at time zone z.zone)::date between p_from and p_to group by 1),
  t as (select to_char(x.at at time zone z.zone, 'YYYY-MM') as month,
      sum(x.net - x.fee) filter (where x.kind = 'SALE') as sales, -sum(x.net - x.fee) filter (where x.kind in ('REFUND', 'DISPUTE')) as refunds,
      -sum(x.fee) - coalesce(sum(x.net) filter (where x.kind = 'NON_SALE_CHARGE' and coalesce(x.fee_type, '') not in ('AD_FEE', 'PREMIUM_AD_FEES')), 0) as fees,
      -sum(x.net) filter (where x.kind = 'NON_SALE_CHARGE' and x.fee_type in ('AD_FEE', 'PREMIUM_AD_FEES')) as ads,
      -sum(x.net) filter (where x.kind = 'SHIPPING_LABEL') as labels,
      sum(x.net) filter (where x.kind not in ('SALE', 'REFUND', 'DISPUTE', 'NON_SALE_CHARGE', 'SHIPPING_LABEL')) as other
    from private.hub_money x cross join z where x.store_id = p_store and x.kind not in ('TRANSFER', 'WITHDRAWAL', 'PURCHASE', 'LOAN_REPAYMENT') and (x.at at time zone z.zone)::date between p_from and p_to group by 1),
  e as (select to_char(x.spent_on, 'YYYY-MM') as month, sum(x.amount) as spent from private.hub_expenses x where x.store_id = p_store and x.spent_on between p_from and p_to group by 1),
  r as (select m.month, coalesce(o.n, 0) as orders, coalesce(t.sales, case when t.month is null then o.sales end, 0) as sales, coalesce(t.refunds, case when t.month is null then o.refunds end, 0) as refunds,
      case when t.month is not null then coalesce(t.fees, 0) end as fees, case when t.month is not null then coalesce(t.ads, 0) end as ads, coalesce(t.labels, 0) as labels, coalesce(t.other, 0) as other,
      coalesce(o.cost, 0) as purchases, coalesce(o.missing, 0) as missing, coalesce(o.back, 0) as back, coalesce(e.spent, 0) as expenses, t.month is not null as from_ebay
    from m left join o using (month) left join t using (month) left join e using (month))
  select r.month, r.orders, r.sales, r.refunds, r.fees, r.ads, r.labels, r.other, r.purchases, r.missing, r.back, r.expenses,
    r.sales - r.refunds - coalesce(r.fees, 0) - coalesce(r.ads, 0) - r.labels + r.other - r.purchases + r.back - r.expenses, r.from_ebay from r;
$$;

create function public.hub_report(p_store uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c private.hub_clients;
begin
  perform private.hub_need(p_store, 'view_reports');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 1100 then raise exception 'Choose a period of at most three years.' using errcode = '22023'; end if;
  select k.* into c from private.hub_clients k join private.hub_stores h on h.client_id = k.id where h.store_id = p_store;
  return jsonb_build_object('currency', (select currency from private.listing_stores where id = p_store),
    'months', coalesce((select jsonb_agg(to_jsonb(m) order by m.month) from private.hub_months(p_store, p_from, p_to) m), '[]'),
    'client', case when c.id is not null then jsonb_build_object('name', c.name, 'agency_percent', c.agency_percent, 'client_percent', c.client_percent) end,
    'fees', coalesce((select jsonb_agg(f order by f.amount desc) from (select case when x.kind = 'NON_SALE_CHARGE' then coalesce(x.fee_type, 'OTHER_FEES') else 'SELLING_FEES' end as type, -sum(case when x.kind = 'NON_SALE_CHARGE' then x.net else x.fee end) as amount
      from private.hub_money x join private.listing_stores s on s.id = x.store_id where x.store_id = p_store and (x.at at time zone private.hub_zone(s.marketplace))::date between p_from and p_to and (x.kind = 'NON_SALE_CHARGE' or x.fee <> 0) group by 1) f), '[]'),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'spent_on', x.spent_on, 'category', x.category, 'description', x.description, 'amount', x.amount) order by x.spent_on desc) from private.hub_expenses x where x.store_id = p_store and x.spent_on between p_from and p_to), '[]'));
end;
$$;

create function public.hub_save_expense(p_store uuid, p_expense jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare saved uuid;
begin
  perform private.hub_need(p_store, 'edit_reports');
  insert into private.hub_expenses (store_id, spent_on, category, description, amount, created_by)
  values (p_store, (p_expense->>'spent_on')::date, btrim(p_expense->>'category'), btrim(coalesce(p_expense->>'description', '')), private.listing_number(p_expense->>'amount', 0.01, 99999999, 2, 'The amount'), auth.uid()) returning id into saved;
  return saved;
exception when check_violation or not_null_violation or invalid_datetime_format or datetime_field_overflow then raise exception 'Enter a date, a category and an amount.' using errcode = '22023';
end;
$$;
create function public.hub_delete_expense(p_store uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare gone private.hub_expenses;
begin
  perform private.hub_need(p_store, 'edit_reports');
  delete from private.hub_expenses where id = p_id and store_id = p_store returning * into gone;
  if gone.id is not null then perform private.listing_note(auth.uid(), p_store, null, null, 'Expense deleted', to_jsonb(gone) - 'store_id' - 'created_by'); end if;
end;
$$;

-- ---------------------------------------------------------------- bank check
-- Everything a bank statement for this period should agree with. The comparison itself runs in the browser (ebay-bank-check.js).
create function public.hub_bank_data(p_store uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.hub_need(p_store, 'view_reports');
  perform private.hub_need(p_store, 'view_costs');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'Choose a period of at most a year.' using errcode = '22023'; end if;
  return jsonb_build_object('currency', (select currency from private.listing_stores where id = p_store),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('id', x.payout_id, 'date', x.at::date, 'amount', x.amount, 'status', x.status, 'reference', x.reference) order by x.at) from private.hub_payouts x
      where x.store_id = p_store and x.at::date between p_from - 7 and p_to), '[]'),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('order', x.order_id, 'line', x.line_id, 'title', x.title, 'date', x.ordered_at::date, 'total', x.total, 'refunded', x.refunded, 'cancelled', x.cancelled, 'supplier_order', x.supplier_order, 'supplier_date', x.supplier_at::date,
        'supplier_cost', x.supplier_cost, 'source_refund', x.source_refund, 'source_refund_amount', x.source_refund_amount, 'return', exists (select 1 from private.hub_cases k where k.store_id = x.store_id and k.order_id = x.order_id and k.kind = 'return')) order by x.ordered_at) from private.hub_orders x
      where x.store_id = p_store and x.ordered_at::date between p_from - 14 and p_to), '[]'),
    'money', coalesce((select jsonb_agg(jsonb_build_object('kind', x.kind, 'id', x.transaction_id, 'date', x.at::date, 'order', x.order_id, 'net', x.net, 'gross', x.net - x.fee, 'payout', x.payout_id) order by x.at) from private.hub_money x
      where x.store_id = p_store and x.at::date between p_from - 14 and p_to), '[]'),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('date', x.spent_on, 'category', x.category, 'amount', x.amount) order by x.spent_on) from private.hub_expenses x where x.store_id = p_store and x.spent_on between p_from - 7 and p_to), '[]'),
    'checks', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'from', x.from_date, 'to', x.to_date, 'at', x.created_at, 'result', x.result) order by x.created_at desc) from (select * from private.hub_bank_checks where store_id = p_store order by created_at desc limit 10) x), '[]'));
end;
$$;
create function public.hub_save_bank_check(p_store uuid, p_from date, p_to date, p_result jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.hub_need(p_store, 'edit_reports');
  if jsonb_typeof(p_result) is distinct from 'object' or length(p_result::text) > 200000 then raise exception 'This result is too large to save.' using errcode = '22023'; end if;
  insert into private.hub_bank_checks (store_id, from_date, to_date, result, created_by) values (p_store, p_from, p_to, p_result, auth.uid());
end;
$$;

-- ---------------------------------------------------------------- clients
create function public.hub_clients() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare first_day date := date_trunc('month', current_date)::date;
begin
  perform private.access_require('reports.clients', 'view');
  return jsonb_build_object('clients', coalesce((select jsonb_agg((to_jsonb(c) - 'created_at') || jsonb_build_object('accounts', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'currency', s.currency,
        'profit', case when 'view_reports' = any (p.perms) then (select m.profit from private.hub_months(s.id, first_day, current_date) m limit 1) end) order by s.name)
      from private.hub_stores h join private.listing_stores s on s.id = h.store_id cross join lateral (select private.listing_perms(auth.uid(), s.id) as perms) p where h.client_id = c.id and 'view_store' = any (p.perms)), '[]')) order by c.name)
    from private.hub_clients c), '[]'));
end;
$$;
create function public.hub_save_client(p_id uuid, p_client jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare share numeric; saved uuid;
begin
  perform private.access_require('reports.clients', case when p_id is null then 'add' else 'edit' end);
  share := coalesce(private.listing_number(p_client->>'agency_percent', 0, 100, 2, 'The agency percentage'), 0);
  if p_id is null then
    insert into private.hub_clients (name, contact, email, phone, notes, agency_percent, client_percent)
    values (btrim(p_client->>'name'), btrim(coalesce(p_client->>'contact', '')), btrim(coalesce(p_client->>'email', '')), btrim(coalesce(p_client->>'phone', '')), btrim(coalesce(p_client->>'notes', '')), share, 100 - share) returning id into saved;
  else
    update private.hub_clients set name = btrim(p_client->>'name'), contact = btrim(coalesce(p_client->>'contact', '')), email = btrim(coalesce(p_client->>'email', '')), phone = btrim(coalesce(p_client->>'phone', '')),
      notes = btrim(coalesce(p_client->>'notes', '')), agency_percent = share, client_percent = 100 - share where id = p_id returning id into saved;
  end if;
  perform private.access_write_log('activity', case when p_id is null then 'Client added' else 'Client updated' end, null, 'reports.clients', jsonb_build_object('name', btrim(p_client->>'name'), 'agency_percent', share));
  return saved;
exception when unique_violation then raise exception 'There is already a client with this name.' using errcode = '22023';
  when check_violation or not_null_violation then raise exception 'Give the client a name.' using errcode = '22023';
end;
$$;
create function public.hub_delete_client(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare gone private.hub_clients;
begin
  perform private.access_require('reports.clients', 'delete');
  delete from private.hub_clients where id = p_id returning * into gone;
  if gone.id is not null then perform private.access_write_log('activity', 'Client deleted', null, 'reports.clients', jsonb_build_object('deleted', to_jsonb(gone))); end if;
end;
$$;

-- Which client an account belongs to, and since when it is managed.
create function public.hub_save_account(p_store uuid, p_client uuid, p_since date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.hub_need(p_store, 'connect');
  if p_client is distinct from (select client_id from private.hub_stores where store_id = p_store) then perform private.access_require('reports.clients', 'edit'); end if;
  update private.hub_stores set client_id = p_client, managed_since = coalesce(p_since, managed_since) where store_id = p_store;
  perform private.listing_note(auth.uid(), p_store, null, null, 'Account details changed', jsonb_build_object('client', (select name from private.hub_clients where id = p_client), 'since', p_since));
exception when foreign_key_violation then raise exception 'That client no longer exists.' using errcode = '22023';
end;
$$;

-- Makes a new link for the account's owner. The one before it stops working.
create function public.hub_invite(p_store uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare made text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  perform private.hub_need(p_store, 'connect');
  insert into private.hub_invites (token, store_id, created_by) values (made, p_store, auth.uid())
    on conflict (store_id) do update set token = excluded.token, created_by = excluded.created_by, expires_at = default;
  perform private.listing_note(auth.uid(), p_store, null, null, 'Owner link created', '{}');
  return made;
end;
$$;

-- The address and key of the Google Sheet script. The key goes to Vault and is never shown again.
create function public.hub_save_sheet(p_store uuid, p_url text, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare h private.hub_stores;
begin
  perform private.hub_need(p_store, 'edit_orders');
  perform private.hub_need(p_store, 'connect');
  select * into h from private.hub_stores where store_id = p_store for update;
  if coalesce(btrim(p_url), '') = '' then
    delete from vault.secrets where id = h.sheet_key;
    update private.hub_stores set sheet_url = null, sheet_key = null where store_id = p_store;
    return;
  end if;
  if length(coalesce(p_key, '')) not between 32 and 200 then raise exception 'Paste the connection key that the sheet showed you.' using errcode = '22023'; end if;
  if h.sheet_key is null then h.sheet_key := vault.create_secret(btrim(p_key)); else perform vault.update_secret(h.sheet_key, btrim(p_key)); end if;
  update private.hub_stores set sheet_url = btrim(p_url), sheet_key = h.sheet_key, next_sync_at = now() where store_id = p_store;
  update private.hub_orders set sheet_at = null where store_id = p_store;
  perform private.listing_note(auth.uid(), p_store, null, null, 'Google Sheet connected', '{}');
exception when check_violation then raise exception 'That is not a Google Apps Script web app address. It starts with https://script.google.com/macros/s/ and ends with /exec.' using errcode = '22023';
end;
$$;

-- ---------------------------------------------------------------- team
-- One place to say who can do what in which account. It also opens the pages that the choice needs.
create function public.hub_save_access(p_user uuid, p_store uuid, p_permissions text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare pages text[]; held text[];
begin
  perform public.admin_save_listing_access(p_user, p_store, p_permissions);
  select coalesce(array_agg(distinct x), '{}') into held from private.listing_access a cross join unnest(a.permissions) x where a.user_id = p_user;
  select array_agg(r.key) into pages from private.access_resources r where cardinality(held) > 0 and (r.key in ('reports', 'reports.overview', 'reports.stores')
    or held && '{view_listings,create,edit_draft,approve,publish,edit_live,view_approved,submit}' and (r.key = 'listings' or r.parent = 'listings' and r.key not in ('listings.stores')));
  pages := coalesce(pages, '{}');
  -- Only what changes has to be the admin's own to give, or to take away.
  perform private.access_require_delegable(array(select k || ':view' from unnest(pages) k where not private.access_granted(p_user, k, 'view')));
  insert into private.access_user_overrides (user_id, resource, action, allowed) select p_user, k, 'view', true from unnest(pages) k where not private.access_granted(p_user, k, 'view')
    on conflict (user_id, resource, action) do update set allowed = true;
  delete from private.access_user_overrides o where o.user_id = p_user and o.allowed and o.action = 'view' and (o.resource in ('reports.overview', 'reports.stores', 'listings') or starts_with(o.resource, 'listings.')) and o.resource <> 'listings.stores' and not o.resource = any (pages);
end;
$$;

create function public.hub_team() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.access_require('admin.listings', 'view');
  return public.admin_listing_access() || jsonb_build_object('people', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'email', a.email, 'name', u.full_name, 'type', u.user_type, 'status', u.status,
    'team', (select name from private.access_teams where id = u.team_id)) order by a.email) from private.access_users u join auth.users a on a.id = u.user_id
    where u.status in ('active', 'inactive', 'suspended') and (private.access_is_super() or u.user_type = 'member')), '[]'));
end;
$$;

-- ---------------------------------------------------------------- listing in one step
create function public.hub_ad_rate(p_draft uuid, p_rate numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts := private.listing_get_draft(auth.uid(), p_draft, true);
begin
  if not private.listing_draft_editable(auth.uid(), private.listing_perms(auth.uid(), d.store_id), d) then raise exception 'You cannot edit this listing.' using errcode = '42501'; end if;
  if p_rate is not distinct from d.ad_rate then return; end if;
  -- Advertising costs money, so a new rate needs a new approval like any other change.
  update private.listing_drafts set ad_rate = p_rate, status = 'draft', approved_revision = null, approved_by = null, approved_at = null, submitted_by = null, submitted_at = null, updated_by = auth.uid(), updated_at = now() where id = p_draft;
  perform private.listing_note(auth.uid(), d.store_id, d.id, d.target_item, 'Ad rate changed', jsonb_build_object('before', d.ad_rate, 'after', p_rate));
exception when check_violation then raise exception 'The ad rate is a percentage from 2 to 100. Leave it empty for no advert.' using errcode = '22023';
end;
$$;
create function public.hub_draft_ad_rate(p_draft uuid) returns numeric
language sql security definer set search_path = '' as $$ select ad_rate from private.listing_get_draft(auth.uid(), p_draft, false); $$;

-- ---------------------------------------------------------------- server function: synchronisation
create function public.hub_srv_claim(p_store uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h private.hub_stores;
begin
  select x.* into h from private.hub_stores x join private.listing_stores s on s.id = x.store_id where s.status = 'connected' and coalesce(x.lease, '-infinity') < now()
    and (x.store_id = p_store or p_store is null and x.next_sync_at <= now()) order by x.next_sync_at limit 1 for update of x skip locked;
  if h.store_id is null then return null; end if;
  update private.hub_stores set lease = now() + interval '4 minutes' where store_id = h.store_id;
  return jsonb_build_object('store', private.listing_store_for_server(h.store_id) || jsonb_build_object('username', (select ebay_username from private.listing_stores where id = h.store_id)), 'marks', h.marks, 'errors', h.errors,
    'sheet', case when h.sheet_url is not null then jsonb_build_object('url', h.sheet_url, 'key', (select decrypted_secret from vault.decrypted_secrets where id = h.sheet_key)) end);
end;
$$;
create function public.hub_srv_done(p_store uuid, p_marks jsonb, p_errors jsonb, p_minutes integer) returns void
language sql security definer set search_path = '' as $$
  update private.hub_stores set marks = p_marks, errors = p_errors, lease = null, synced_at = now(), next_sync_at = now() + make_interval(mins => p_minutes) where store_id = p_store;
$$;

create function public.hub_srv_orders(p_store uuid, p_rows jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into private.hub_orders as o (store_id, order_id, line_id, item_id, sku, title, variation, quantity, total, refunded, currency, buyer, ship_to, ordered_at, ship_by, deliver_by, cancelled, shipped_at)
  select p_store, r.order_id, r.line_id, r.item_id, r.sku, coalesce(r.title, ''), r.variation, coalesce(r.quantity, 1), coalesce(r.total, 0), coalesce(r.refunded, 0), r.currency, r.buyer, coalesce(r.ship_to, '{}'), r.ordered_at, r.ship_by, r.deliver_by, coalesce(r.cancelled, false),
    case when r.shipped then now() end
  from jsonb_to_recordset(p_rows) as r(order_id text, line_id text, item_id text, sku text, title text, variation text, quantity integer, total numeric, refunded numeric, currency text, buyer text, ship_to jsonb, ordered_at timestamptz, ship_by timestamptz, deliver_by timestamptz, cancelled boolean, shipped boolean)
  on conflict (store_id, order_id, line_id) do update set title = excluded.title, quantity = excluded.quantity, total = excluded.total, refunded = excluded.refunded, buyer = excluded.buyer, ship_to = excluded.ship_to, ship_by = excluded.ship_by, deliver_by = excluded.deliver_by,
    cancelled = excluded.cancelled, shipped_at = coalesce(o.shipped_at, excluded.shipped_at), changed_at = clock_timestamp()
    where (o.title, o.quantity, o.total, o.refunded, o.buyer, o.ship_to, o.ship_by, o.deliver_by, o.cancelled, o.shipped_at is null) is distinct from
      (excluded.title, excluded.quantity, excluded.total, excluded.refunded, excluded.buyer, excluded.ship_to, excluded.ship_by, excluded.deliver_by, excluded.cancelled, coalesce(o.shipped_at, excluded.shipped_at) is null);
$$;

-- Orders whose parcel is still on its way.
create function public.hub_srv_moving(p_store uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(order_id), '[]') from (select order_id from private.hub_orders where store_id = p_store and shipped_at is not null and delivered_at is null and not cancelled and ordered_at > now() - interval '90 days'
    group by order_id order by max(ordered_at) desc limit 500) x;
$$;
create function public.hub_srv_tracking(p_store uuid, p_rows jsonb) returns void
language sql security definer set search_path = '' as $$
  update private.hub_orders o set tracking = coalesce(r.tracking, o.tracking), carrier = coalesce(r.carrier, o.carrier), tracking_sent = o.tracking_sent or r.tracking is not null,
    shipped_at = coalesce(r.shipped_at, o.shipped_at), delivered_at = coalesce(r.delivered_at, o.delivered_at), changed_at = clock_timestamp()
  from jsonb_to_recordset(p_rows) as r(order_id text, tracking text, carrier text, shipped_at timestamptz, delivered_at timestamptz)
  where o.store_id = p_store and o.order_id = r.order_id and (o.tracking, o.carrier, o.shipped_at, o.delivered_at) is distinct from
    (coalesce(r.tracking, o.tracking), coalesce(r.carrier, o.carrier), coalesce(r.shipped_at, o.shipped_at), coalesce(r.delivered_at, o.delivered_at));
$$;
-- Tracking numbers that someone wants to send to eBay. Lines of one order with the same number go together.
create function public.hub_srv_to_ship(p_user uuid, p_store uuid, p_orders text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.listing_need(p_user, p_store, 'edit_orders');
  return coalesce((select jsonb_agg(x) from (select order_id, tracking, carrier, jsonb_agg(jsonb_build_object('lineItemId', line_id, 'quantity', quantity)) as lines from private.hub_orders
    where store_id = p_store and order_id = any (p_orders) and not cancelled and not tracking_sent and tracking <> '' and carrier <> '' group by 1, 2, 3 order by 1 limit 50) x), '[]');
end;
$$;
create function public.hub_srv_shipped(p_user uuid, p_store uuid, p_order text, p_tracking text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.hub_orders set tracking_sent = true, shipped_at = coalesce(shipped_at, now()), changed_at = clock_timestamp() where store_id = p_store and order_id = p_order and tracking = p_tracking;
  perform private.listing_note(p_user, p_store, null, null, 'Tracking sent to eBay', jsonb_build_object('order', p_order, 'tracking', p_tracking));
end;
$$;

-- p_complete: the list has every open case of this kind, so one that is missing has been closed.
create function public.hub_srv_cases(p_store uuid, p_kind text, p_rows jsonb, p_complete boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare started timestamptz := clock_timestamp();
begin
  insert into private.hub_cases as k (store_id, kind, case_id, order_id, title, buyer, reason, status, open, needs_action, escalated, respond_by, amount, opened_at, closed_at, seen_at)
  select p_store, p_kind, r.case_id, r.order_id, coalesce(r.title, ''), r.buyer, coalesce(r.reason, ''), coalesce(r.status, ''), r.open, coalesce(r.needs_action, false), coalesce(r.escalated, false), r.respond_by, r.amount, r.opened_at, r.closed_at, clock_timestamp()
  from (select distinct on (x.case_id) x.* from jsonb_to_recordset(p_rows) as x(case_id text, order_id text, title text, buyer text, reason text, status text, open boolean, needs_action boolean, escalated boolean, respond_by timestamptz, amount numeric, opened_at timestamptz, closed_at timestamptz) order by x.case_id, x.needs_action desc) r
  on conflict (store_id, kind, case_id) do update set order_id = coalesce(excluded.order_id, k.order_id), title = excluded.title, reason = excluded.reason, status = excluded.status, open = excluded.open, needs_action = excluded.needs_action,
    escalated = excluded.escalated, respond_by = excluded.respond_by, amount = coalesce(excluded.amount, k.amount), closed_at = excluded.closed_at, seen_at = clock_timestamp();
  if p_complete then
    update private.hub_cases set open = false, needs_action = false, closed_at = coalesce(closed_at, now()) where store_id = p_store and kind = p_kind and open and seen_at < started;
  end if;
  -- A new return starts a question: will the supplier refund it? Someone answers it on the Orders page.
  if p_kind = 'return' then
    update private.hub_orders o set source_refund = 'waiting', changed_at = clock_timestamp() where o.store_id = p_store and o.source_refund = 'none' and o.supplier_order is not null and not exists (
        select 1 from private.listing_history x where x.store_id = p_store and x.event = 'Order updated' and x.details->>'order' = o.order_id and x.details->'changed' ? 'source_refund')
      and exists (select 1 from private.hub_cases k where k.store_id = p_store and k.kind = 'return' and k.open and k.order_id = o.order_id);
  end if;
end;
$$;

create function public.hub_srv_threads(p_store uuid, p_rows jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into private.hub_threads as t (store_id, thread_id, buyer, title, item_id, unread, last_text, last_mine, last_at)
  select p_store, r.thread_id, coalesce(r.buyer, ''), coalesce(r.title, ''), r.item_id, coalesce(r.unread, 0), left(coalesce(r.last_text, ''), 300), coalesce(r.last_mine, false), r.last_at
  from jsonb_to_recordset(p_rows) as r(thread_id text, buyer text, title text, item_id text, unread integer, last_text text, last_mine boolean, last_at timestamptz)
  on conflict (store_id, thread_id) do update set buyer = coalesce(nullif(excluded.buyer, ''), t.buyer), title = excluded.title, item_id = coalesce(excluded.item_id, t.item_id), unread = excluded.unread, last_text = excluded.last_text, last_mine = excluded.last_mine, last_at = excluded.last_at
    where t.last_at is null or excluded.last_at >= t.last_at;
$$;
create function public.hub_srv_messages(p_store uuid, p_thread text, p_rows jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into private.hub_messages (store_id, message_id, thread_id, mine, body, at)
  select p_store, r.message_id, p_thread, r.mine, left(coalesce(r.body, ''), 10000), r.at from jsonb_to_recordset(p_rows) as r(message_id text, mine boolean, body text, at timestamptz) on conflict do nothing;
$$;
create function public.hub_srv_thread(p_user uuid, p_store uuid, p_thread text, p_permission text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.listing_need(p_user, p_store, p_permission);
  return (select to_jsonb(t) from private.hub_threads t where t.store_id = p_store and t.thread_id = p_thread);
end;
$$;
create function public.hub_srv_replied(p_user uuid, p_store uuid, p_thread text, p_message text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.hub_messages values (p_store, p_message, p_thread, true, p_body, now()) on conflict do nothing;
  update private.hub_threads set last_text = left(p_body, 300), last_mine = true, last_at = now(), unread = 0 where store_id = p_store and thread_id = p_thread;
  if p_user is not null then perform private.listing_note(p_user, p_store, null, null, 'Message sent', jsonb_build_object('thread', p_thread)); end if;
end;
$$;
create function public.hub_srv_read(p_store uuid, p_thread text) returns void
language sql security definer set search_path = '' as $$ update private.hub_threads set unread = 0 where store_id = p_store and thread_id = p_thread; $$;

-- Automatic messages that are due now. Each is marked as taken before it is sent, and is never taken again.
create function public.hub_srv_messages_due(p_store uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  with events as (
    select 'ordered' as stage, o.order_id as about, o.ordered_at as at, o.order_id, null::text as thread_id, o.buyer from private.hub_orders o where o.store_id = p_store and not o.cancelled
    union all select 'dispatched', o.order_id, o.shipped_at, o.order_id, null, o.buyer from private.hub_orders o where o.store_id = p_store and o.shipped_at is not null and not o.cancelled
    union all select 'delivered', o.order_id, o.delivered_at, o.order_id, null, o.buyer from private.hub_orders o where o.store_id = p_store and o.delivered_at is not null and not o.cancelled
    union all select k.kind, k.case_id, k.opened_at, k.order_id, null, k.buyer from private.hub_cases k where k.store_id = p_store and k.open
    -- The first message of a conversation gets one automatic answer. The rest are for a person.
    union all select 'message', t.thread_id, (select min(m.at) from private.hub_messages m where m.store_id = p_store and m.thread_id = t.thread_id), null, t.thread_id, t.buyer
      from private.hub_threads t where t.store_id = p_store and not t.last_mine and not exists (select 1 from private.hub_messages m where m.store_id = p_store and m.thread_id = t.thread_id and m.mine)
  ), due as (
    select distinct on (t.id, e.about) t.id as template_id, t.body, e.*  from private.hub_templates t join events e on e.stage = t.stage
    where t.store_id = p_store and t.enabled_at is not null and e.at >= t.enabled_at and e.at + make_interval(hours => t.delay_hours) <= now() and e.at > now() - make_interval(hours => t.delay_hours + 72)
      and not exists (select 1 from private.hub_sent s where s.template_id = t.id and s.about = e.about)
    order by t.id, e.about, e.at limit 20
  ), taken as (
    insert into private.hub_sent (template_id, about, store_id) select template_id, about, p_store from due on conflict do nothing returning template_id, about
  )
  select coalesce(jsonb_agg(jsonb_build_object('template', d.template_id, 'about', d.about, 'thread', d.thread_id, 'buyer', coalesce(d.buyer, o.buyer), 'item_id', o.item_id, 'body',
    left(replace(replace(replace(replace(replace(replace(d.body, '{buyer}', coalesce(nullif(split_part(o.ship_to->>'name', ' ', 1), ''), d.buyer, 'there')), '{item}', coalesce(o.title, 'your item')), '{order}', coalesce(o.order_id, '')),
      '{tracking}', coalesce(o.tracking, 'not available yet')), '{carrier}', coalesce(o.carrier, 'the carrier')), '{store}', (select name from private.listing_stores where id = p_store)), 2000))), '[]') into result
  from due d join taken using (template_id, about) left join lateral (select x.* from private.hub_orders x where x.store_id = p_store and x.order_id = d.order_id order by x.line_id limit 1) o on true;
  return result;
end;
$$;
create function public.hub_srv_message_sent(p_template uuid, p_about text, p_error text) returns void
language sql security definer set search_path = '' as $$ update private.hub_sent set done = true, error = left(p_error, 500) where template_id = p_template and about = p_about; $$;

create function public.hub_srv_money(p_store uuid, p_rows jsonb, p_payouts jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.hub_money select p_store, r.kind, r.transaction_id, r.at, r.order_id, r.net, coalesce(r.fee, 0), r.fee_type, r.payout_id, r.memo, r.currency
    from jsonb_to_recordset(p_rows) as r(kind text, transaction_id text, at timestamptz, order_id text, net numeric, fee numeric, fee_type text, payout_id text, memo text, currency text)
    on conflict (store_id, kind, transaction_id) do update set net = excluded.net, fee = excluded.fee, payout_id = coalesce(excluded.payout_id, private.hub_money.payout_id);
  insert into private.hub_payouts select p_store, r.payout_id, r.at, r.amount, r.currency, r.status, r.reference
    from jsonb_to_recordset(p_payouts) as r(payout_id text, at timestamptz, amount numeric, currency text, status text, reference text)
    on conflict (store_id, payout_id) do update set status = excluded.status, amount = excluded.amount, at = excluded.at, reference = excluded.reference;
end;
$$;
create function public.hub_srv_health(p_store uuid, p_level text, p_projected text, p_metrics jsonb) returns void
language sql security definer set search_path = '' as $$ update private.hub_stores set level = p_level, projected = p_projected, health = p_metrics, health_at = now() where store_id = p_store; $$;

-- Order lines that changed since they were last written to the Google Sheet. Addresses stay out of the sheet.
create function public.hub_srv_sheet_rows(p_store uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]') from (select o.order_id || '/' || o.line_id as key, o.changed_at, to_char(o.ordered_at, 'YYYY-MM-DD') as date, o.order_id as "order", o.buyer, o.title, o.variation, o.sku, o.quantity, o.total, o.currency, private.hub_stage(o) as status,
      to_char(o.ship_by, 'YYYY-MM-DD') as ship_by, to_char(o.delivered_at, 'YYYY-MM-DD') as delivered, coalesce((select string_agg(k.kind || case when k.open then ' open' else ' closed' end, ', ') from private.hub_cases k where k.store_id = o.store_id and k.order_id = o.order_id), '') as cases,
      coalesce(o.supplier_order, '') as supplier_order, o.supplier_cost, coalesce(o.carrier, '') as carrier, coalesce(o.tracking, '') as tracking
    from private.hub_orders o where o.store_id = p_store and (o.sheet_at is null or o.changed_at > o.sheet_at) order by o.ordered_at, o.line_id limit 300) x;
$$;
-- What people typed in the sheet comes back here. A value that is not allowed is reported and skipped.
create function public.hub_srv_sheet_saved(p_store uuid, p_written jsonb, p_typed jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; problems jsonb := '[]';
begin
  for r in select * from jsonb_array_elements(coalesce(p_typed, '[]')) loop
    begin
      perform private.hub_apply(p_store, split_part(r->>'key', '/', 1), split_part(r->>'key', '/', 2), r - 'key', true);
    exception when others then problems := problems || jsonb_build_object('key', r->>'key', 'problem', sqlerrm);
    end;
  end loop;
  update private.hub_orders o set sheet_at = (w->>'changed_at')::timestamptz from jsonb_array_elements(coalesce(p_written, '[]')) w
    where o.store_id = p_store and o.order_id = split_part(w->>'key', '/', 1) and o.line_id = split_part(w->>'key', '/', 2);
  return problems;
end;
$$;

-- The link works while the person who made it may still connect this account. p_done: the account is connected, so the link is used up.
create function public.hub_srv_invite(p_token text, p_done boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i private.hub_invites;
begin
  select * into i from private.hub_invites where token = p_token and expires_at > now();
  if i.token is null or not 'connect' = any (private.listing_perms(i.created_by, i.store_id)) then
    raise exception 'This link has expired or was already used. Ask for a new one.' using errcode = '22023';
  end if;
  if p_done then delete from private.hub_invites where token = p_token; end if;
  return jsonb_build_object('user', i.created_by, 'store', private.listing_store_for_server(i.store_id));
end;
$$;

create function public.hub_srv_ad_rate(p_draft uuid) returns numeric
language sql stable security definer set search_path = '' as $$ select ad_rate from private.listing_drafts where id = p_draft; $$;

-- eBay's signing key, needed to read a UK or EU seller's money. One key serves every account.
create function public.hub_srv_signing_key(p_new jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_new is not null then
    delete from vault.secrets where name = 'bizconnect_ebay_signing_key';
    perform vault.create_secret(p_new::text, 'bizconnect_ebay_signing_key');
  end if;
  return (select decrypted_secret::jsonb from vault.decrypted_secrets where name = 'bizconnect_ebay_signing_key');
end;
$$;

-- eBay told us that a member closed their account: remove what identifies them, as a buyer and as a seller.
create function public.hub_srv_forget(p_username text, p_ebay_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_username, '') <> '' then
    update private.hub_orders set buyer = null, ship_to = '{}', changed_at = clock_timestamp() where lower(buyer) = lower(p_username);
    update private.hub_cases set buyer = null where lower(buyer) = lower(p_username);
    delete from private.hub_threads where lower(buyer) = lower(p_username);
  end if;
  perform public.listing_srv_forget_seller(p_ebay_id);
end;
$$;

-- ---------------------------------------------------------------- who may call what
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as name, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('private', 'public') and p.proname like 'hub\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.name);
    if f.nspname = 'public' then execute format('grant execute on function %s to %s', f.name, case when f.proname like 'hub\_srv\_%' then 'service_role' else 'authenticated' end); end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------- pages
update private.access_resources set label = 'eBay Reports & Listing', description = 'Every eBay account in one place: sales, listings, orders, messages, health and profit.', route = 'ebay-reports.html' where key = 'reports';
update private.access_resources set label = 'Manual Monthly Reports', description = 'Monthly figures typed in by hand.', route = 'ebay-monthly-reports.html', position = 47 where key = 'reports.monthly';
update private.access_resources set label = 'Manual Report Accounts', position = 48 where key = 'reports.accounts';
insert into private.access_resources (key, parent, kind, label, description, route, actions, position) values
('reports.overview', 'reports', 'page', 'Overview', 'Totals for the accounts you can see.', 'ebay-reports.html', '{view}', 41),
('reports.stores', 'reports', 'page', 'Accounts', 'Every connected eBay account.', 'ebay-reports.html#accounts', '{view}', 42),
('reports.clients', 'reports', 'page', 'Clients', 'Who owns each account, and how profit is shared.', 'ebay-reports.html#clients', '{view,add,edit,delete}', 43);
-- Listing now happens inside each account. Its permissions stay as they are.
update private.access_resources set route = null where key = 'listings' or parent = 'listings';

-- ---------------------------------------------------------------- automatic synchronisation
select cron.schedule('ebay-hub-sync', '* * * * *', $job$
  select net.http_post(
    url := 'https://crcqdkpaofrvkbfmdsls.supabase.co/functions/v1/ebay-listings',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('action', 'hub-due', 'key', (select decrypted_secret from vault.decrypted_secrets where name = 'bizconnect_listing_sync_key')),
    timeout_milliseconds := 55000
  ) where exists (select 1 from private.hub_stores h join private.listing_stores s on s.id = h.store_id where s.status = 'connected' and h.next_sync_at <= now() and coalesce(h.lease, '-infinity') < now());
$job$);

select private.access_write_log('permission', 'eBay Reports & Listing installed', null, 'reports', '{}');
commit;
