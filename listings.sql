-- eBay listing management: stores, per-store permissions, drafts and approval, live listings, history.
-- Needs access-control.sql. Run once in the Supabase SQL editor. It is one transaction: any error leaves the database unchanged.
-- Undo with listings-rollback.sql.
--
-- Every table is in the private schema, so the website can only reach it through the functions below.
--   listing_*       called by signed-in people. Each one checks the person's permission for that store.
--   listing_srv_*   called only by the ebay-listings server function, which passes the person it has verified.
begin;

-- ---------------------------------------------------------------- tables
create table private.listing_config (
  id boolean primary key default true check (id),
  live_publishing boolean not null default false,   -- while false, only Sandbox stores can be changed on eBay
  ai_daily_limit integer not null default 100 check (ai_daily_limit between 0 and 5000)
);
insert into private.listing_config default values;

create table private.listing_stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  environment text not null check (environment in ('production', 'sandbox')),
  marketplace text not null check (marketplace in ('EBAY_GB', 'EBAY_US', 'EBAY_DE', 'EBAY_AU', 'EBAY_CA', 'EBAY_FR', 'EBAY_IT', 'EBAY_ES', 'EBAY_IE', 'EBAY_NL', 'EBAY_AT', 'EBAY_BE', 'EBAY_CH', 'EBAY_PL')),
  currency text not null,
  status text not null default 'disconnected' check (status in ('disconnected', 'connected', 'expired')),
  ebay_user_id text,
  ebay_username text,
  policies jsonb not null default '{}',
  settings jsonb not null default '{}',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  connected_at timestamptz,
  last_sync_at timestamptz,
  next_sync_at timestamptz,
  sync_lease timestamptz,
  sync_run uuid,
  sync_started_at timestamptz,
  sync_state jsonb,
  sync_error text,
  sync_failures integer not null default 0,
  views_at timestamptz
);
create unique index listing_stores_name on private.listing_stores (lower(name));
create unique index listing_stores_account on private.listing_stores (environment, ebay_user_id, marketplace);

-- The tokens themselves are encrypted in Supabase Vault. Only their Vault ids are kept here.
create table private.listing_tokens (
  owner text primary key,   -- a store id, or 'aliexpress'
  refresh_secret uuid not null,
  access_secret uuid not null,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz
);

create table private.listing_oauth (
  state text primary key check (length(state) >= 32),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid references private.listing_stores (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '15 minutes'
);

-- What one person may do in one store. No row means no access.
create table private.listing_access (
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references private.listing_stores (id) on delete cascade,
  permissions text[] not null check (permissions <@ array['view_store', 'view_listings', 'view_prices', 'view_costs', 'create', 'edit_draft',
    'submit', 'view_approved', 'approve', 'publish', 'edit_live', 'change_prices', 'update_quantity', 'end', 'bulk', 'export', 'connect']
    and 'view_store' = any (permissions)),
  primary key (user_id, store_id)
);

create table private.listing_drafts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references private.listing_stores (id),
  kind text not null default 'create' check (kind in ('create', 'revise', 'relist')),
  target_item text check ((kind = 'create') = (target_item is null)),
  status text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected', 'publishing', 'failed', 'published')),
  content jsonb not null check (length(coalesce(content->>'title', '')) <= 80),
  source jsonb,             -- supplier facts, including costs
  review jsonb not null default '[]',   -- things a person has to look at
  revision integer not null default 1,
  checked_revision integer, -- the version eBay accepted in its own validation
  check_result jsonb,
  hosted jsonb not null default '{}',   -- picture address -> copy on eBay
  approved_revision integer,
  publish_key text,
  publish_until timestamptz,
  publish_unknown boolean not null default false,
  publish_error text,
  item_id text,
  item_url text,
  reject_reason text,
  assigned_to uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  submitted_by uuid references auth.users (id) on delete set null,
  submitted_at timestamptz,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  published_at timestamptz,
  deleted_at timestamptz,
  -- The database itself refuses to publish anything but the exact version that was approved.
  check (status not in ('approved', 'publishing', 'published') or approved_revision = revision),
  check ((status = 'published') = (item_id is not null))
);
create index listing_drafts_store on private.listing_drafts (store_id, status) where deleted_at is null;

create table private.listing_live (
  store_id uuid not null references private.listing_stores (id),
  item_id text not null check (item_id ~ '^[0-9]{6,20}$'),
  status text not null check (status in ('active', 'ended')),
  title text not null default '',
  sku text,
  image text,
  category text,
  price numeric(12, 2),
  price_max numeric(12, 2),
  currency text,
  available integer not null default 0,
  sold integer not null default 0,
  variations integer not null default 0,
  views integer,
  url text,
  content jsonb not null default '{}',
  assigned_to uuid references auth.users (id) on delete set null,
  created_at timestamptz,
  ended_at timestamptz,
  updated_at timestamptz not null default now(),
  synced_at timestamptz not null default now(),
  primary key (store_id, item_id)
);

create table private.listing_history (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  store_id uuid,
  draft_id uuid,
  item_id text,
  actor uuid,
  actor_email text,
  event text not null,
  details jsonb not null default '{}'
);
create index listing_history_store on private.listing_history (store_id, id desc);
create index listing_history_draft on private.listing_history (draft_id, id desc);
create trigger listing_history_is_permanent before update or delete on private.listing_history
  for each row execute function private.access_log_is_permanent();

create table private.listing_ai_use (
  day date not null default current_date,
  user_id uuid not null,
  uses integer not null default 1,
  primary key (day, user_id)
);

do $$
declare t text;
begin
  foreach t in array array['config', 'stores', 'tokens', 'oauth', 'access', 'drafts', 'live', 'history', 'ai_use'] loop
    execute format('alter table private.listing_%s enable row level security', t);
    execute format('revoke all on private.listing_%s from public, anon, authenticated, service_role', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------- decisions
create function private.listing_perms(p_user uuid, p_store uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select case
    when not private.access_allowed(p_user, 'listings', 'view') then '{}'
    when (select user_type from private.access_users where user_id = p_user) = 'super_admin' then
      array['view_store', 'view_listings', 'view_prices', 'view_costs', 'create', 'edit_draft', 'submit', 'view_approved', 'approve',
        'publish', 'edit_live', 'change_prices', 'update_quantity', 'end', 'bulk', 'export', 'connect']
    else coalesce((select permissions from private.listing_access where user_id = p_user and store_id = p_store), '{}') end;
$$;

create function private.listing_need(p_user uuid, p_store uuid, p_permission text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_store is null or p_permission is null or not (p_permission = any (private.listing_perms(p_user, p_store))) then
    raise exception 'You do not have permission to do this in this store.' using errcode = '42501';
  end if;
end;
$$;

create function private.listing_sections(p_user uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(split_part(key, '.', 2)), '{}') from private.access_resources
  where parent = 'listings' and private.access_allowed(p_user, key, 'view');
$$;

create function private.listing_draft_section(p_status text) returns text
language sql immutable set search_path = '' as $$
  select case p_status when 'draft' then 'drafts' when 'publishing' then 'approved' else p_status end;
$$;

-- People see their own drafts. Other people's need the matching permission.
create function private.listing_draft_visible(p_user uuid, p_perms text[], p_status text, p_created_by uuid) returns boolean
language sql immutable set search_path = '' as $$
  select 'view_store' = any (p_perms) and case
    when p_status in ('draft', 'rejected') then p_created_by = p_user and p_perms && '{create,edit_live}' or 'edit_draft' = any (p_perms)
    when p_status = 'pending' then p_created_by = p_user and p_perms && '{create,edit_live}' or p_perms && '{edit_draft,approve}'
    when p_status = 'failed' then p_perms && '{edit_draft,approve,publish,view_approved}'
    else p_perms && '{view_approved,approve,publish}' end;
$$;

create function private.listing_draft_editable(p_user uuid, p_perms text[], d private.listing_drafts) returns boolean
language sql stable set search_path = '' as $$
  select d.status not in ('publishing', 'published') and not d.publish_unknown and d.deleted_at is null and ('edit_draft' = any (p_perms)
    or d.created_by = p_user and (case when d.kind = 'create' then 'create' else 'edit_live' end) = any (p_perms));
$$;

create function private.listing_note(p_actor uuid, p_store uuid, p_draft uuid, p_item text, p_event text, p_details jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into private.listing_history (actor, actor_email, store_id, draft_id, item_id, event, details)
  values (p_actor, (select email from auth.users where id = p_actor), p_store, p_draft, p_item, p_event, jsonb_strip_nulls(coalesce(p_details, '{}')));
$$;

-- ---------------------------------------------------------------- checking what people type
create function private.listing_text(p jsonb, p_key text, p_max integer, p_label text) returns text
language plpgsql immutable set search_path = '' as $$
declare value text := btrim(coalesce(p->>p_key, ''));
begin
  if length(value) > p_max then
    raise exception '% can have at most % characters.', p_label, p_max using errcode = '22023';
  end if;
  return value;
end;
$$;

create function private.listing_number(p text, p_min numeric, p_max numeric, p_scale integer, p_label text) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if btrim(coalesce(p, '')) = '' then return null; end if;
  if p !~ '^\s*-?[0-9]{1,12}(\.[0-9]{1,6})?\s*$' or p::numeric < p_min or p::numeric > p_max or p::numeric <> round(p::numeric, p_scale) then
    raise exception '% is not valid.', p_label using errcode = '22023';
  end if;
  return p::numeric;
end;
$$;

create function private.listing_list(p jsonb, p_max integer, p_label text) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or jsonb_typeof(p) = 'null' then return '[]'; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > p_max then
    raise exception '% can have at most % entries.', p_label, p_max using errcode = '22023';
  end if;
  return p;
end;
$$;

create function private.listing_html(p jsonb, p_key text) returns text
language plpgsql immutable set search_path = '' as $$
declare value text := private.listing_text(p, p_key, 200000, 'The description');
begin
  if value ~* '<\s*/?\s*(script|iframe|object|embed|form|input|button|textarea|select|link|meta|base|svg|math|frame|applet|video|audio)\M'
     or value ~* '<[^>]*[\s/"'']on[a-z]+\s*=' or value ~* '<[^>]*(javascript|vbscript|data)\s*:' then
    raise exception 'The description contains active content, such as a script or form. eBay does not allow this.' using errcode = '22023';
  end if;
  return value;
end;
$$;

create function private.listing_urls(p jsonb, p_max integer, p_label text) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements_text(private.listing_list(p, p_max, p_label)) u where u is null or length(u) > 2000 or u !~ '^https://[^\s"''<>\\]+$') then
    raise exception '% need web addresses that start with https://.', p_label using errcode = '22023';
  end if;
  return (select coalesce(jsonb_agg(u order by n), '[]') from (select u, min(n) as n
    from jsonb_array_elements_text(private.listing_list(p, p_max, p_label)) with ordinality x(u, n) group by u) d);
end;
$$;

create function private.listing_specifics(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare item jsonb; result jsonb := '[]'; item_values jsonb; item_name text;
begin
  for item in select * from jsonb_array_elements(private.listing_list(p, 100, 'Item specifics')) loop
    item_name := private.listing_text(item, 'name', 65, 'A specification name');
    select coalesce(jsonb_agg(btrim(v) order by n), '[]') into item_values
      from jsonb_array_elements_text(private.listing_list(item->'values', 30, 'A specification')) with ordinality x(v, n) where btrim(v) <> '';
    if exists (select 1 from jsonb_array_elements_text(item_values) v where length(v) > 65) then
      raise exception 'Each specification value can have at most 65 characters: %.', item_name using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(result) r where lower(r->>'name') = lower(item_name)) and item_name <> '' then
      raise exception 'The specification “%” is there twice.', item_name using errcode = '22023';
    end if;
    if item_name <> '' or jsonb_array_length(item_values) > 0 then
      result := result || jsonb_build_object('name', item_name, 'values', item_values);
    end if;
  end loop;
  return result;
end;
$$;

create function private.listing_ids(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare result jsonb := '{}'; k text;
begin
  foreach k in array array['shipping', 'return', 'payment'] loop
    if coalesce(p->>k, '') !~ '^[0-9]{0,30}$' then raise exception 'A policy is not valid.' using errcode = '22023'; end if;
    result := result || jsonb_build_object(k, coalesce(p->>k, ''));
  end loop;
  return result;
end;
$$;

create function private.listing_place(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(p->>'country', '') !~ '^([A-Z]{2})?$' then raise exception 'The item country needs its two-letter code.' using errcode = '22023'; end if;
  return jsonb_build_object('country', coalesce(p->>'country', ''), 'city', private.listing_text(p, 'city', 100, 'The item location'),
    'postalCode', private.listing_text(p, 'postalCode', 12, 'The postcode'));
end;
$$;

-- Keeps only known fields, in a known shape. Incomplete drafts are fine here; listing_problems lists what is missing.
create function private.listing_clean(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare result jsonb; variations jsonb; v jsonb; items jsonb := '[]'; traits jsonb; trait_images jsonb := '{}'; k text; t text; one jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' or length(p::text) > 900000 then
    raise exception 'This listing cannot be saved.' using errcode = '22023';
  end if;
  if coalesce(p->>'categoryId', '') !~ '^[0-9]{0,12}$' or coalesce(p->>'conditionId', '') !~ '^[0-9]{0,8}$' then
    raise exception 'The category or condition is not valid.' using errcode = '22023';
  end if;
  foreach k in array array['ean', 'upc', 'isbn'] loop
    if coalesce(p->'identifiers'->>k, '') !~ '^([0-9]{7,13}[0-9X]?|Does not apply)?$' then
      raise exception 'The % is not valid.', upper(k) using errcode = '22023';
    end if;
  end loop;
  variations := p->'variations';
  if jsonb_typeof(variations) = 'object' then
    traits := private.listing_list(variations->'traits', 5, 'Variation types');
    if jsonb_array_length(traits) = 0 or exists (select 1 from jsonb_array_elements_text(traits) x where length(btrim(coalesce(x, ''))) not between 1 and 40)
       or (select count(distinct lower(x)) from jsonb_array_elements_text(traits) x) <> jsonb_array_length(traits) then
      raise exception 'Each variation type needs its own name, such as Colour or Size.' using errcode = '22023';
    end if;
    for v in select * from jsonb_array_elements(private.listing_list(variations->'items', 250, 'Variations')) loop
      one := '{}';
      for t in select * from jsonb_array_elements_text(traits) loop
        one := one || jsonb_build_object(t, private.listing_text(v->'traits', t, 65, 'A variation value'));
      end loop;
      items := items || jsonb_build_object('sku', private.listing_text(v, 'sku', 50, 'A SKU'), 'traits', one,
        'price', private.listing_number(v->>'price', 0, 999999, 2, 'A variation price'),
        'quantity', private.listing_number(v->>'quantity', 0, 99999, 0, 'A variation quantity'));
    end loop;
    if jsonb_typeof(variations->'images') = 'object' and traits ? coalesce(variations->>'imageTrait', '') then
      for k in select jsonb_object_keys(variations->'images') loop
        trait_images := trait_images || jsonb_build_object(left(k, 65), private.listing_urls(variations->'images'->k, 12, 'Variation images'));
      end loop;
    end if;
    variations := jsonb_build_object('traits', traits, 'items', items, 'images', trait_images,
      'imageTrait', case when traits ? coalesce(variations->>'imageTrait', '') then variations->>'imageTrait' else '' end);
  else
    variations := null;
  end if;
  return jsonb_build_object(
    'title', private.listing_text(p, 'title', 80, 'The title'),
    'description', private.listing_html(p, 'description'),
    'categoryId', coalesce(p->>'categoryId', ''), 'categoryName', left(coalesce(p->>'categoryName', ''), 300),
    'conditionId', coalesce(p->>'conditionId', ''), 'conditionDescription', private.listing_text(p, 'conditionDescription', 1000, 'The condition note'),
    'images', private.listing_urls(p->'images', 24, 'Images'),
    'specifics', private.listing_specifics(p->'specifics'),
    'sku', private.listing_text(p, 'sku', 50, 'The SKU'),
    'price', private.listing_number(p->>'price', 0, 999999, 2, 'The price'),
    'quantity', private.listing_number(p->>'quantity', 0, 99999, 0, 'The quantity'),
    'variations', variations,
    'policies', private.listing_ids(p->'policies'),
    'location', private.listing_place(p->'location'),
    'identifiers', jsonb_build_object('ean', coalesce(p->'identifiers'->>'ean', ''), 'upc', coalesce(p->'identifiers'->>'upc', ''), 'isbn', coalesce(p->'identifiers'->>'isbn', '')));
end;
$$;

create function private.listing_problems(p jsonb, p_kind text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare found_problems text[] := '{}'; v jsonb := p->'variations'; has_variations boolean := jsonb_typeof(p->'variations') = 'object';
begin
  if p->>'title' = '' then found_problems := found_problems || 'Add a title.'::text; end if;
  if length(regexp_replace(p->>'description', '<[^>]*>|&nbsp;|\s', '', 'g')) < 20 then found_problems := found_problems || 'Add a description.'::text; end if;
  if p->>'categoryId' = '' then found_problems := found_problems || 'Choose a category.'::text; end if;
  if p->>'conditionId' = '' then found_problems := found_problems || 'Choose the condition.'::text; end if;
  if jsonb_array_length(p->'images') = 0 then found_problems := found_problems || 'Add at least one image.'::text; end if;
  if exists (select 1 from jsonb_array_elements(p->'specifics') s where s->>'name' = '' or jsonb_array_length(s->'values') = 0) then
    found_problems := found_problems || 'Fill in or remove the empty specifications.'::text;
  end if;
  if has_variations then
    if jsonb_array_length(v->'items') = 0 then found_problems := found_problems || 'Add at least one variation.'::text; end if;
    if exists (select 1 from jsonb_array_elements(v->'items') i where i->>'sku' = '') then found_problems := found_problems || 'Every variation needs a SKU.'::text; end if;
    if (select count(distinct i->>'sku') from jsonb_array_elements(v->'items') i) < jsonb_array_length(v->'items') then
      found_problems := found_problems || 'Every variation needs a different SKU.'::text; end if;
    if (select count(distinct lower((i->'traits')::text)) from jsonb_array_elements(v->'items') i) < jsonb_array_length(v->'items') then
      found_problems := found_problems || 'Two variations have the same options.'::text; end if;
    if exists (select 1 from jsonb_array_elements(v->'items') i, jsonb_each_text(i->'traits') t where t.value = '') then
      found_problems := found_problems || 'Every variation needs a value for each option.'::text; end if;
    if exists (select 1 from jsonb_array_elements(v->'items') i where coalesce((i->>'price')::numeric, 0) <= 0) then
      found_problems := found_problems || 'Every variation needs a price.'::text; end if;
    if exists (select 1 from jsonb_array_elements(v->'items') i where i->>'quantity' is null)
       or not exists (select 1 from jsonb_array_elements(v->'items') i where (i->>'quantity')::numeric > 0) then
      found_problems := found_problems || 'Every variation needs a quantity, and at least one must be in stock.'::text; end if;
    if exists (select 1 from jsonb_array_elements(p->'specifics') s, jsonb_array_elements_text(v->'traits') t where lower(s->>'name') = lower(t)) then
      found_problems := found_problems || 'Remove specifications that are already variation options.'::text; end if;
  else
    if coalesce((p->>'price')::numeric, 0) <= 0 then found_problems := found_problems || 'Add a price.'::text; end if;
    if coalesce((p->>'quantity')::numeric, 0) <= 0 then found_problems := found_problems || 'Add a quantity.'::text; end if;
    if p_kind <> 'revise' and p->>'sku' = '' then found_problems := found_problems || 'Add a SKU.'::text; end if;
  end if;
  if p_kind = 'create' then
    if p->'policies'->>'shipping' = '' or p->'policies'->>'return' = '' or p->'policies'->>'payment' = '' then
      found_problems := found_problems || 'Choose a shipping, return and payment policy.'::text; end if;
    if p->'location'->>'country' = '' or p->'location'->>'city' = '' and p->'location'->>'postalCode' = '' then
      found_problems := found_problems || 'Add where the item is located.'::text; end if;
  end if;
  return found_problems;
end;
$$;

create function private.listing_totals(p jsonb, out price numeric, out price_max numeric, out available integer)
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p->'variations') = 'object' then (select min((i->>'price')::numeric) from jsonb_array_elements(p->'variations'->'items') i) else (p->>'price')::numeric end,
    case when jsonb_typeof(p->'variations') = 'object' then (select max((i->>'price')::numeric) from jsonb_array_elements(p->'variations'->'items') i) else (p->>'price')::numeric end,
    coalesce(case when jsonb_typeof(p->'variations') = 'object' then (select sum((i->>'quantity')::integer) from jsonb_array_elements(p->'variations'->'items') i) else (p->>'quantity')::integer end, 0)::integer;
$$;

-- Copies one field (price or quantity) from an older version, matching variations by SKU. A null source just blanks it.
create function private.listing_keep(p jsonb, p_from jsonb, p_field text) returns jsonb
language sql immutable set search_path = '' as $$
  select p || jsonb_build_object(p_field, p_from->p_field) || case when jsonb_typeof(p->'variations') = 'object' then
    jsonb_build_object('variations', (p->'variations') || jsonb_build_object('items', coalesce((
      select jsonb_agg(i || jsonb_build_object(p_field, (select o->p_field from jsonb_array_elements(
        case when jsonb_typeof(p_from->'variations') = 'object' then p_from->'variations'->'items' else '[]' end) o where o->>'sku' = i->>'sku' limit 1)) order by n)
      from jsonb_array_elements(p->'variations'->'items') with ordinality x(i, n)), '[]'))) else '{}' end;
$$;

-- ---------------------------------------------------------------- reading
create function private.listing_store_json(s private.listing_stores, p_perms text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'environment', s.environment, 'marketplace', s.marketplace, 'currency', s.currency,
    'status', s.status, 'username', s.ebay_username, 'connected_at', s.connected_at, 'last_sync_at', s.last_sync_at, 'next_sync_at', s.next_sync_at,
    'syncing', coalesce(s.sync_lease > now(), false), 'sync_error', s.sync_error, 'permissions', to_jsonb(p_perms), 'policies', s.policies,
    'renew_by', (select refresh_expires_at from private.listing_tokens where owner = s.id::text),
    'templates', coalesce(s.settings->'templates', '[]'), 'defaults', jsonb_build_object('policies', s.settings->'policies', 'location', s.settings->'location',
      'conditionId', s.settings->'conditionId', 'specifics', s.settings->'specifics', 'quantity', s.settings->'quantity'),
    'members', case when 'connect' = any (p_perms) then coalesce((select jsonb_agg(coalesce(nullif(u.full_name, ''), a.email) order by a.email)
      from private.listing_access l join auth.users a on a.id = l.user_id join private.access_users u on u.user_id = l.user_id
      where l.store_id = s.id and u.status = 'active'), '[]') end);
$$;

create function private.listing_rows(p_user uuid) returns table (
  kind text, id text, store_id uuid, item_id text, title text, sku text, image text, category text, price numeric, price_max numeric, currency text,
  available integer, sold integer, status text, section text, variations integer, views integer, url text, assigned_to uuid, created_by uuid,
  created_at timestamptz, updated_at timestamptz, ended_at timestamptz, revision integer, note text, can_export boolean)
language sql stable security definer set search_path = '' as $$
  with mine as materialized (select s.id, s.currency, private.listing_perms(p_user, s.id) as perms from private.listing_stores s),
  allowed as materialized (select private.listing_sections(p_user) as sections)
  select d.kind, d.id::text, d.store_id, d.target_item, d.content->>'title', d.content->>'sku', d.content->'images'->>0, d.content->>'categoryName',
    case when 'view_prices' = any (m.perms) then t.price end, case when 'view_prices' = any (m.perms) then t.price_max end, m.currency,
    t.available, null::integer, d.status, private.listing_draft_section(d.status), coalesce(jsonb_array_length(d.content->'variations'->'items'), 0),
    null::integer, null::text, d.assigned_to, d.created_by, d.created_at, d.updated_at, null::timestamptz, d.revision,
    case when d.status = 'rejected' then d.reject_reason when d.status = 'failed' then d.publish_error end, 'export' = any (m.perms)
  from private.listing_drafts d join mine m on m.id = d.store_id cross join lateral private.listing_totals(d.content) t
  where d.deleted_at is null and d.status <> 'published' and private.listing_draft_visible(p_user, m.perms, d.status, d.created_by)
    and private.listing_draft_section(d.status) = any ((select sections from allowed)::text[])
  union all
  select 'live', l.item_id, l.store_id, l.item_id, l.title, l.sku, l.image, l.category,
    case when 'view_prices' = any (m.perms) then l.price end, case when 'view_prices' = any (m.perms) then l.price_max end, coalesce(l.currency, m.currency),
    l.available, l.sold, l.status, x.section, l.variations, l.views, l.url, l.assigned_to, null, l.created_at, l.updated_at, l.ended_at, null, null, 'export' = any (m.perms)
  from private.listing_live l join mine m on m.id = l.store_id
    cross join lateral (select case when l.status = 'ended' then 'ended' when l.available = 0 then 'out-of-stock' else 'active' end as section) x
  where m.perms @> '{view_store,view_listings}' and x.section = any ((select sections from allowed)::text[]);
$$;

create function public.listing_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  perform private.access_require('listings', 'view');
  return jsonb_build_object(
    'live_publishing', (select live_publishing from private.listing_config),
    'ai_daily_limit', case when private.access_is_super() then (select ai_daily_limit from private.listing_config) end,
    'aliexpress', exists (select 1 from private.listing_tokens where owner = 'aliexpress' and coalesce(refresh_expires_at, access_expires_at) > now()),
    'stores', coalesce((select jsonb_agg(private.listing_store_json(s, p.perms) order by s.name)
      from private.listing_stores s cross join lateral (select private.listing_perms(me, s.id) as perms) p where 'view_store' = any (p.perms)), '[]'),
    'counts', coalesce((select jsonb_agg(c) from (select store_id, section, count(*)::integer as n from private.listing_rows(me) group by store_id, section) c), '[]'),
    'published', coalesce((select jsonb_object_agg(store_id, n) from (select d.store_id, count(*) as n from private.listing_drafts d
      where d.status = 'published' and 'view_listings' = any (private.listing_perms(me, d.store_id)) group by d.store_id) c), '{}'));
end;
$$;

create function private.listing_search(p_user uuid, p_section text, p_store uuid, p_filters jsonb, p_sort text, p_desc boolean, p_limit integer, p_offset integer, p_export boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb; column_name text := case when p_sort in ('title', 'item_id', 'sku', 'category', 'price', 'available', 'sold', 'status', 'created_at', 'updated_at', 'variations', 'views') then p_sort else 'updated_at' end;
begin
  perform private.access_require('listings.' || p_section, 'view');
  execute format($q$
    with found as (
      select r.*, s.name as store_name, coalesce(nullif(u.full_name, ''), a.email) as assigned_name
      from private.listing_rows($1) r join private.listing_stores s on s.id = r.store_id
      left join auth.users a on a.id = r.assigned_to left join private.access_users u on u.user_id = r.assigned_to
      where ($2 = 'all' or r.section = $2) and ($3 is null or r.store_id = $3) and (not $7 or r.can_export)
        and ($4->>'search' is null or strpos(lower(concat_ws(' ', r.title, r.sku, r.item_id)), lower($4->>'search')) > 0)
        and ($4->>'category' is null or strpos(lower(coalesce(r.category, '')), lower($4->>'category')) > 0)
        and ($4->>'price_from' is null or r.price_max >= ($4->>'price_from')::numeric)
        and ($4->>'price_to' is null or r.price <= ($4->>'price_to')::numeric)
        and ($4->>'stock_to' is null or r.available <= ($4->>'stock_to')::integer)
        and ($4->>'since' is null or r.updated_at >= ($4->>'since')::date)
        and ($4->>'variations' is null or (r.variations > 0) = ($4->>'variations')::boolean)
        and ($4->>'mine' is null or r.assigned_to = $1))
    select jsonb_build_object('total', (select count(*) from found), 'rows', coalesce((select jsonb_agg(to_jsonb(p) - 'can_export')
      from (select * from found order by %I %s nulls last, id limit $5 offset $6) p), '[]'))$q$, column_name, case when p_desc then 'desc' else 'asc' end)
  into result using p_user, p_section, p_store, coalesce(p_filters, '{}'), p_limit, p_offset, p_export;
  return result;
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
  raise exception 'A filter is not valid.' using errcode = '22023';
end;
$$;

create function public.listing_find(p_section text, p_store uuid, p_filters jsonb, p_sort text, p_desc boolean, p_offset integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.listing_search(auth.uid(), p_section, p_store, p_filters, p_sort, coalesce(p_desc, true), 50, greatest(coalesce(p_offset, 0), 0), false);
$$;

create function public.listing_export(p_section text, p_store uuid, p_filters jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if p_store is not null then perform private.listing_need(auth.uid(), p_store, 'export'); end if;
  result := private.listing_search(auth.uid(), p_section, p_store, p_filters, 'title', false, 20000, 0, true);
  if jsonb_array_length(result->'rows') = 0 then raise exception 'There is nothing here that you can export.' using errcode = '22023'; end if;
  perform private.listing_note(auth.uid(), x.id, null, null, 'Exported listings', jsonb_build_object('section', p_section, 'rows', x.n))
    from (select (r->>'store_id')::uuid as id, count(*) as n from jsonb_array_elements(result->'rows') r group by 1) x;
  return result->'rows';
end;
$$;

create function private.listing_get_draft(p_user uuid, p_id uuid, p_lock boolean) returns private.listing_drafts
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts; perms text[];
begin
  if p_lock then select * into d from private.listing_drafts where id = p_id and deleted_at is null for update;
  else select * into d from private.listing_drafts where id = p_id and deleted_at is null; end if;
  perms := private.listing_perms(p_user, d.store_id);
  if d.id is null or not private.listing_draft_visible(p_user, perms, d.status, d.created_by)
     or not (private.listing_draft_section(d.status) = any (private.listing_sections(p_user)) or d.status = 'published'
       or d.created_by = p_user and d.status = 'draft' and private.access_allowed(p_user, 'listings.create', 'view')) then
    raise exception 'This listing does not exist, or you cannot open it.' using errcode = '42501';
  end if;
  return d;
end;
$$;

create function public.listing_draft(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); d private.listing_drafts := private.listing_get_draft(me, p_id, false); perms text[] := private.listing_perms(me, d.store_id);
  prices boolean := 'view_prices' = any (perms); costs boolean := 'view_costs' = any (perms);
begin
  return jsonb_build_object('id', d.id, 'store_id', d.store_id, 'kind', d.kind, 'target_item', d.target_item, 'status', d.status, 'revision', d.revision,
    'content', case when prices then d.content else private.listing_keep(d.content, '{}', 'price') end,
    'problems', to_jsonb(private.listing_problems(d.content, d.kind)), 'review', d.review,
    'checked', d.checked_revision = d.revision, 'check', case when prices then d.check_result else d.check_result - 'fees' end,
    -- The supplier link leads to the supplier price, so it is only for people who may see costs.
    'source', case when d.source is null then null when costs then d.source
      else jsonb_build_object('title', d.source->'title', 'facts', d.source->'facts', 'fetched_at', d.source->'fetched_at') end,
    'publish_error', d.publish_error, 'publish_unknown', d.publish_unknown, 'publishing', d.status = 'publishing' and d.publish_until > now(), 'reject_reason', d.reject_reason, 'item_id', d.item_id, 'item_url', d.item_url,
    'assigned_to', d.assigned_to, 'editable', private.listing_draft_editable(me, perms, d),
    'keeps_price', not prices or d.kind = 'revise' and not 'change_prices' = any (perms),
    'keeps_quantity', d.kind = 'revise' and not 'update_quantity' = any (perms),
    'updated_at', d.updated_at, 'people', jsonb_build_object('created', (select email from auth.users where id = d.created_by), 'updated', (select email from auth.users where id = d.updated_by),
      'submitted', (select email from auth.users where id = d.submitted_by), 'approved', (select email from auth.users where id = d.approved_by),
      'published', (select email from auth.users where id = d.published_by)));
end;
$$;

create function private.listing_get_live(p_user uuid, p_store uuid, p_item text) returns private.listing_live
language plpgsql stable security definer set search_path = '' as $$
declare l private.listing_live; perms text[] := private.listing_perms(p_user, p_store);
begin
  select * into l from private.listing_live where store_id = p_store and item_id = p_item;
  if l.item_id is null or not perms @> '{view_store,view_listings}' or not (case when l.status = 'ended' then 'ended' when l.available = 0 then 'out-of-stock' else 'active' end) = any (private.listing_sections(p_user)) then
    raise exception 'This listing does not exist, or you cannot open it.' using errcode = '42501';
  end if;
  return l;
end;
$$;

create function public.listing_live(p_store uuid, p_item text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l private.listing_live := private.listing_get_live(auth.uid(), p_store, p_item);
begin
  return jsonb_build_object('store_id', l.store_id, 'item_id', l.item_id, 'title', l.title, 'status', l.status, 'url', l.url, 'sold', l.sold, 'content',
    case when 'view_prices' = any (private.listing_perms(auth.uid(), p_store)) then l.content else private.listing_keep(l.content, '{}', 'price') end);
end;
$$;

create function public.listing_history(p_store uuid, p_draft uuid, p_item text, p_before bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.access_require('listings.history', 'view');
  return coalesce((select jsonb_agg(h order by h.id desc) from (
    select e.id, e.at, e.store_id, s.name as store_name, e.draft_id, e.item_id, e.actor_email, e.event,
      case when 'view_prices' = any (p.perms) then e.details else e.details - 'price_before' - 'price_after' end as details
    from private.listing_history e join private.listing_stores s on s.id = e.store_id
      cross join lateral (select private.listing_perms(auth.uid(), s.id) as perms offset 0) p
    where p.perms @> '{view_store,view_listings}' and (p_store is null or e.store_id = p_store) and (p_draft is null or e.draft_id = p_draft)
      and (p_item is null or e.item_id = p_item) and (p_before is null or e.id < p_before)
    order by e.id desc limit 50) h), '[]');
end;
$$;

-- ---------------------------------------------------------------- drafts and approval
create function private.listing_insert_draft(p_user uuid, p_store uuid, p_kind text, p_target text, p_content jsonb, p_event text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  insert into private.listing_drafts (store_id, kind, target_item, content, created_by, updated_by, assigned_to)
  values (p_store, p_kind, p_target, private.listing_clean(p_content), p_user, p_user, p_user) returning id into new_id;
  perform private.listing_note(p_user, p_store, new_id, p_target, p_event, jsonb_build_object('title', p_content->>'title'));
  return new_id;
end;
$$;

create function private.listing_defaults(p_store uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('policies', settings->'policies', 'location', settings->'location', 'conditionId', settings->'conditionId',
    'specifics', settings->'specifics', 'quantity', settings->'quantity') from private.listing_stores where id = p_store;
$$;

create function public.listing_create(p_store uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform private.access_require('listings.create', 'view');
  perform private.listing_need(auth.uid(), p_store, 'create');
  return private.listing_insert_draft(auth.uid(), p_store, 'create', null, private.listing_defaults(p_store), 'Draft created');
end;
$$;

-- Changing or relisting an eBay listing, or copying it to another store, always goes through a draft and approval.
create function public.listing_copy(p_store uuid, p_item text, p_kind text, p_to uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l private.listing_live := private.listing_get_live(me, p_store, p_item); existing uuid; body jsonb;
  prices boolean := 'view_prices' = any (private.listing_perms(me, p_store));
begin
  if p_kind = 'create' then
    perform private.access_require('listings.create', 'view');
    perform private.listing_need(me, p_to, 'create');
    if p_to = p_store then raise exception 'Choose a different store to copy to.' using errcode = '22023'; end if;
    body := l.content || jsonb_strip_nulls(private.listing_defaults(p_to) - 'specifics' - 'conditionId' - 'quantity') || case when (select marketplace from private.listing_stores where id = p_store)
      = (select marketplace from private.listing_stores where id = p_to) then '{}'::jsonb else '{"categoryId":"","categoryName":""}'::jsonb end;
    if not private.listing_defaults(p_to) ? 'policies' or jsonb_typeof(private.listing_defaults(p_to)->'policies') is distinct from 'object' then body := body - 'policies'; end if;
    -- A price in another currency, or one this person may not see, must be set again.
    if not prices or (select currency from private.listing_stores where id = p_store) <> (select currency from private.listing_stores where id = p_to) then
      body := private.listing_keep(body, '{}', 'price');
    end if;
    return private.listing_insert_draft(me, p_to, 'create', null, body, 'Copied from another store');
  end if;
  perform private.listing_need(me, p_store, 'edit_live');
  if p_kind is null or p_kind not in ('revise', 'relist') or (p_kind = 'revise') <> (l.status = 'active') then
    raise exception 'Active listings can be edited and ended listings can be relisted.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_store::text || p_item));
  select id into existing from private.listing_drafts where store_id = p_store and target_item = p_item and deleted_at is null and status <> 'published' limit 1;
  if existing is not null then
    raise exception 'Someone is already working on this listing. Look for it in the drafts, pending or approved list.' using errcode = '22023';
  end if;
  return private.listing_insert_draft(me, p_store, p_kind, p_item, l.content, case p_kind when 'revise' then 'Edit started' else 'Relist started' end);
end;
$$;

create function private.listing_store_content(p_user uuid, d private.listing_drafts, p_content jsonb, p_event text, p_formula boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare perms text[] := private.listing_perms(p_user, d.store_id); body jsonb := private.listing_clean(p_content); was record; now_is record;
begin
  -- p_formula: a new listing's price comes from the store's own formula, which is safe even when this person cannot see prices.
  if not (p_formula and d.kind = 'create') and (not 'view_prices' = any (perms) or d.kind = 'revise' and not 'change_prices' = any (perms)) then body := private.listing_keep(body, d.content, 'price'); end if;
  if d.kind = 'revise' and not 'update_quantity' = any (perms) then body := private.listing_keep(body, d.content, 'quantity'); end if;
  if body = d.content then return d.revision; end if;
  was := private.listing_totals(d.content);
  now_is := private.listing_totals(body);
  -- Any change makes a new version, which nobody has checked or approved yet.
  update private.listing_drafts set content = body, revision = d.revision + 1, status = 'draft', approved_revision = null, approved_by = null, approved_at = null,
    submitted_by = null, submitted_at = null, publish_error = null, publish_key = null, updated_by = p_user, updated_at = now() where id = d.id;
  perform private.listing_note(p_user, d.store_id, d.id, d.target_item, p_event, jsonb_build_object('version', d.revision + 1,
    'changed', (select jsonb_agg(k) from jsonb_object_keys(body) k where body->k is distinct from d.content->k),
    'approval_reset', case when d.status in ('approved', 'pending', 'failed') then true end,
    'price_before', case when was.price is distinct from now_is.price then was.price end, 'price_after', case when was.price is distinct from now_is.price then now_is.price end,
    'quantity_before', case when was.available <> now_is.available then was.available end, 'quantity_after', case when was.available <> now_is.available then now_is.available end));
  return d.revision + 1;
end;
$$;

create function private.listing_edit_draft(p_user uuid, p_id uuid, p_revision integer) returns private.listing_drafts
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts := private.listing_get_draft(p_user, p_id, true);
begin
  if not private.listing_draft_editable(p_user, private.listing_perms(p_user, d.store_id), d) then
    raise exception 'You cannot edit this listing%', case when d.publish_unknown or d.status = 'publishing' then ' until eBay has confirmed whether it was published. Press List Product again to check.' else '.' end using errcode = '42501';
  end if;
  if d.revision is distinct from p_revision then
    raise exception 'Someone else changed this listing. Reload it to see the latest version.' using errcode = 'PT409';
  end if;
  return d;
end;
$$;

create function public.listing_save(p_id uuid, p_revision integer, p_content jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts := private.listing_edit_draft(auth.uid(), p_id, p_revision);
begin
  return private.listing_store_content(auth.uid(), d, p_content, 'Draft edited', false);
end;
$$;

create function public.listing_discard(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts := private.listing_get_draft(auth.uid(), p_id, true);
begin
  perform private.listing_edit_draft(auth.uid(), p_id, d.revision);
  update private.listing_drafts set deleted_at = now(), status = 'draft', approved_revision = null, updated_by = auth.uid(), updated_at = now() where id = p_id;
  perform private.listing_note(auth.uid(), d.store_id, d.id, d.target_item, 'Draft deleted', jsonb_build_object('title', d.content->>'title'));
end;
$$;

create function public.listing_submit(p_id uuid, p_revision integer) returns void
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts := private.listing_get_draft(auth.uid(), p_id, true);
begin
  perform private.listing_need(auth.uid(), d.store_id, 'submit');
  if d.revision is distinct from p_revision or d.status not in ('draft', 'rejected') then
    raise exception 'This listing has changed. Reload it first.' using errcode = 'PT409';
  end if;
  if cardinality(private.listing_problems(d.content, d.kind)) > 0 then
    raise exception 'This listing is not complete: %', array_to_string(private.listing_problems(d.content, d.kind), ' ') using errcode = '22023';
  end if;
  if d.checked_revision is distinct from d.revision then
    raise exception 'Check this version with eBay first.' using errcode = '22023';
  end if;
  update private.listing_drafts set status = 'pending', submitted_by = auth.uid(), submitted_at = now(), reject_reason = null where id = p_id;
  perform private.listing_note(auth.uid(), d.store_id, d.id, d.target_item, 'Submitted for approval', jsonb_build_object('version', d.revision));
end;
$$;

create function public.listing_decide(p_id uuid, p_revision integer, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts := private.listing_get_draft(auth.uid(), p_id, true);
begin
  perform private.listing_need(auth.uid(), d.store_id, 'approve');
  if d.revision is distinct from p_revision or not (d.status = 'pending' or d.status in ('approved', 'failed') and not p_approve and not d.publish_unknown) then
    raise exception 'This listing has changed. Reload it first.' using errcode = 'PT409';
  end if;
  if p_approve then
    update private.listing_drafts set status = 'approved', approved_revision = d.revision, approved_by = auth.uid(), approved_at = now() where id = p_id;
  else
    if length(btrim(coalesce(p_reason, ''))) not between 3 and 1000 then raise exception 'Write a short reason, so it can be corrected.' using errcode = '22023'; end if;
    update private.listing_drafts set status = 'rejected', approved_revision = null, approved_by = null, approved_at = null, publish_error = null, reject_reason = btrim(p_reason) where id = p_id;
  end if;
  perform private.listing_note(auth.uid(), d.store_id, d.id, d.target_item, case when p_approve then 'Approved' else 'Rejected' end,
    jsonb_build_object('version', d.revision, 'reason', case when not p_approve then btrim(p_reason) end));
end;
$$;

create function public.listing_people(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.listing_need(auth.uid(), p_store, 'view_store');
  if not private.listing_perms(auth.uid(), p_store) && '{edit_draft,edit_live}' then return '[]'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', coalesce(nullif(u.full_name, ''), a.email)) order by a.email)
    from private.access_users u join auth.users a on a.id = u.user_id where 'view_store' = any (private.listing_perms(u.user_id, p_store))), '[]');
end;
$$;

create function public.listing_assign(p_store uuid, p_draft uuid, p_item text, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts;
begin
  if p_user is not null and not 'view_store' = any (private.listing_perms(p_user, p_store)) then
    raise exception 'That person cannot open this store.' using errcode = '22023';
  end if;
  if p_draft is not null then
    d := private.listing_get_draft(auth.uid(), p_draft, true);
    perform private.listing_need(auth.uid(), d.store_id, 'edit_draft');
    if d.store_id is distinct from p_store then raise exception 'That listing is in another store.' using errcode = '22023'; end if;
    update private.listing_drafts set assigned_to = p_user where id = p_draft;
  else
    perform private.listing_get_live(auth.uid(), p_store, p_item);
    perform private.listing_need(auth.uid(), p_store, 'edit_live');
    update private.listing_live set assigned_to = p_user where store_id = p_store and item_id = p_item;
  end if;
  perform private.listing_note(auth.uid(), p_store, p_draft, p_item, 'Assigned', jsonb_build_object('to', (select email from auth.users where id = p_user)));
end;
$$;

-- ---------------------------------------------------------------- stores and their settings
create function public.listing_save_store(p_id uuid, p_name text, p_marketplace text, p_environment text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid; money text := case p_marketplace when 'EBAY_GB' then 'GBP' when 'EBAY_US' then 'USD' when 'EBAY_AU' then 'AUD' when 'EBAY_CA' then 'CAD'
  when 'EBAY_CH' then 'CHF' when 'EBAY_PL' then 'PLN' else 'EUR' end;
begin
  if length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the store a name.' using errcode = '22023'; end if;
  if p_id is null then
    perform private.access_require('listings.stores', 'add');
    insert into private.listing_stores (name, marketplace, environment, currency, created_by) values (btrim(p_name), p_marketplace, p_environment, money, auth.uid()) returning id into new_id;
    -- Whoever adds a store can connect it. Everything else is given in the Admin Panel.
    if not private.access_is_super() then insert into private.listing_access values (auth.uid(), new_id, '{view_store,connect}'); end if;
    perform private.listing_note(auth.uid(), new_id, null, null, 'Store added', jsonb_build_object('name', btrim(p_name), 'marketplace', p_marketplace, 'environment', p_environment));
    return new_id;
  end if;
  perform private.listing_need(auth.uid(), p_id, 'connect');
  update private.listing_stores set name = btrim(p_name) where id = p_id;
  perform private.listing_note(auth.uid(), p_id, null, null, 'Store renamed', jsonb_build_object('name', btrim(p_name)));
  return p_id;
exception when unique_violation then raise exception 'Another store already has this name.' using errcode = '22023';
  when check_violation then raise exception 'Choose a marketplace from the list.' using errcode = '22023';
end;
$$;

create function public.listing_settings(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.access_require('listings.templates', 'view');
  perform private.listing_need(auth.uid(), p_store, 'view_store');
  return (select case when 'view_costs' = any (private.listing_perms(auth.uid(), p_store)) then settings else settings - 'pricing' end from private.listing_stores where id = p_store);
end;
$$;

create function public.listing_save_settings(p_store uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p jsonb := coalesce(p_settings, '{}'); price jsonb := p->'pricing'; t jsonb; saved_templates jsonb := '[]'; costs boolean; clean jsonb;
begin
  perform private.access_require('listings.templates', 'edit');
  perform private.listing_need(auth.uid(), p_store, 'view_store');
  costs := 'view_costs' = any (private.listing_perms(auth.uid(), p_store));
  if length(p::text) > 900000 then raise exception 'These settings are too long.' using errcode = '22023'; end if;
  for t in select * from jsonb_array_elements(private.listing_list(p->'templates', 20, 'Templates')) loop
    if private.listing_text(t, 'name', 80, 'A template name') = '' then raise exception 'Give each template a name.' using errcode = '22023'; end if;
    saved_templates := saved_templates || jsonb_build_object('name', btrim(t->>'name'), 'html', private.listing_html(t, 'html'));
  end loop;
  if coalesce(price->>'ending', '') not in ('', '.99', '.95', '.00') then raise exception 'Choose a price ending from the list.' using errcode = '22023'; end if;
  if coalesce(p->>'conditionId', '') !~ '^[0-9]{0,8}$' then raise exception 'The condition is not valid.' using errcode = '22023'; end if;
  if coalesce(private.listing_number(price->>'feePercent', 0, 90, 2, 'The eBay fee'), 0) + coalesce(private.listing_number(price->>'marginPercent', 0, 90, 2, 'The profit margin'), 0) > 90 then
    raise exception 'The fee and margin together must be 90%% or less.' using errcode = '22023';
  end if;
  clean := jsonb_build_object('titleRules', private.listing_text(p, 'titleRules', 1000, 'The title rules'), 'descriptionRules', private.listing_text(p, 'descriptionRules', 2000, 'The description rules'),
    'templates', saved_templates, 'specifics', private.listing_specifics(p->'specifics'), 'conditionId', coalesce(p->>'conditionId', ''),
    'quantity', private.listing_number(p->>'quantity', 0, 99999, 0, 'The default quantity'), 'policies', private.listing_ids(p->'policies'), 'location', private.listing_place(p->'location'),
    'syncMinutes', coalesce(private.listing_number(p->>'syncMinutes', 15, 1440, 0, 'The sync interval'), 30),
    'pricing', jsonb_build_object('shipping', private.listing_number(price->>'shipping', 0, 99999, 2, 'The shipping cost'), 'fixedFee', private.listing_number(price->>'fixedFee', 0, 99999, 2, 'The fixed fee'),
      'feePercent', private.listing_number(price->>'feePercent', 0, 90, 2, 'The eBay fee'), 'marginPercent', private.listing_number(price->>'marginPercent', 0, 90, 2, 'The profit margin'),
      'minPrice', private.listing_number(price->>'minPrice', 0, 999999, 2, 'The lowest price'), 'ending', coalesce(price->>'ending', '')));
  update private.listing_stores set settings = case when costs then clean else (clean - 'pricing') || jsonb_strip_nulls(jsonb_build_object('pricing', settings->'pricing')) end where id = p_store;
  perform private.listing_note(auth.uid(), p_store, null, null, 'Store settings changed', '{}');
end;
$$;

create function public.listing_save_config(p_live boolean, p_ai_limit integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.access_is_super() then raise exception 'Only a Super Admin can change this.' using errcode = '42501'; end if;
  if p_live is null or p_ai_limit is null or p_ai_limit not between 0 and 5000 then raise exception 'Choose a daily limit from 0 to 5000.' using errcode = '22023'; end if;
  perform private.access_write_log('activity', 'Listing settings changed', null, 'listings', (select jsonb_build_object('before', to_jsonb(c) - 'id', 'after',
    jsonb_build_object('live_publishing', p_live, 'ai_daily_limit', p_ai_limit)) from private.listing_config c));
  update private.listing_config set live_publishing = p_live, ai_daily_limit = p_ai_limit;
end;
$$;

-- ---------------------------------------------------------------- Admin Panel: who can do what in which store
create function public.admin_listing_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.access_require('admin.listings', 'view');
  return jsonb_build_object('stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'marketplace', s.marketplace, 'environment', s.environment,
      'mine', to_jsonb(private.listing_perms(auth.uid(), s.id))) order by s.name) from private.listing_stores s where 'view_store' = any (private.listing_perms(auth.uid(), s.id))), '[]'),
    'access', coalesce((select jsonb_agg(to_jsonb(l)) from private.listing_access l join private.access_users u on u.user_id = l.user_id
      where 'view_store' = any (private.listing_perms(auth.uid(), l.store_id)) and (private.access_is_super() or u.user_type = 'member')), '[]'));
end;
$$;

create function public.admin_save_listing_access(p_user uuid, p_store uuid, p_permissions text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare wanted text[]; before text[]; changed text[];
begin
  perform private.access_require('admin.listings', 'edit');
  perform private.access_require_manageable(p_user);
  if not exists (select 1 from private.access_users where user_id = p_user and user_type <> 'super_admin' and status not in ('rejected', 'removed')) then
    raise exception 'This person needs to be approved first.' using errcode = '22023';
  end if;
  if p_permissions is null then raise exception 'Choose the permissions.' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct x), '{}') into wanted from unnest(p_permissions || case when cardinality(p_permissions) > 0 then '{view_store}'::text[] else '{}' end) x;
  perform pg_advisory_xact_lock(hashtext('listing_access' || p_user::text));
  before := coalesce((select permissions from private.listing_access where user_id = p_user and store_id = p_store), '{}');
  changed := private.access_changed(before, wanted);
  -- Admins can only give, or take away, what they hold in this store themselves.
  if not private.access_is_super() and not (changed <@ private.listing_perms(auth.uid(), p_store) and 'view_store' = any (private.listing_perms(auth.uid(), p_store))) then
    raise exception 'You can only manage permissions that you hold yourself in this store.' using errcode = '42501';
  end if;
  if cardinality(changed) = 0 then return; end if;
  if cardinality(wanted) = 0 then delete from private.listing_access where user_id = p_user and store_id = p_store;
  else insert into private.listing_access values (p_user, p_store, wanted) on conflict (user_id, store_id) do update set permissions = excluded.permissions; end if;
  perform private.access_write_log('permission', 'Store permissions changed', p_user, 'listings', jsonb_build_object('name', (select name from private.listing_stores where id = p_store),
    'allowed', array_to_string(array(select unnest(wanted) except select unnest(before)), ', '), 'removed', array_to_string(array(select unnest(before) except select unnest(wanted)), ', ')));
exception when check_violation or foreign_key_violation then raise exception 'That store or permission does not exist.' using errcode = '22023';
end;
$$;

-- ---------------------------------------------------------------- server function: accounts
create function public.listing_whoami() returns uuid language sql stable set search_path = '' as $$ select auth.uid(); $$;

create function private.listing_store_for_server(p_store uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', id, 'name', name, 'environment', environment, 'marketplace', marketplace, 'currency', currency, 'status', status,
    'user_id', ebay_user_id, 'settings', settings, 'policies', policies) from private.listing_stores where id = p_store;
$$;

create function public.listing_srv_permit(p_user uuid, p_store uuid, p_permission text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.listing_need(p_user, p_store, p_permission);
  return private.listing_store_for_server(p_store);
end;
$$;

create function public.listing_srv_oauth_start(p_user uuid, p_store uuid, p_state text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_store is not null then perform private.listing_need(p_user, p_store, 'connect');
  elsif not exists (select 1 from private.access_users where user_id = p_user and user_type = 'super_admin' and status = 'active') then
    raise exception 'Only a Super Admin can connect AliExpress.' using errcode = '42501';
  end if;
  delete from private.listing_oauth where expires_at < now();
  insert into private.listing_oauth (state, user_id, store_id) values (p_state, p_user, p_store);
  return private.listing_store_for_server(p_store);
end;
$$;

-- A sign-in started by one person cannot be finished by another, and works once.
create function public.listing_srv_oauth_use(p_user uuid, p_state text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o private.listing_oauth;
begin
  delete from private.listing_oauth where state = p_state and user_id = p_user and expires_at > now() returning * into o;
  if o.state is null then raise exception 'This connection request has expired. Start again from the Stores page.' using errcode = '22023'; end if;
  if o.store_id is not null then perform private.listing_need(p_user, o.store_id, 'connect'); end if;
  return jsonb_build_object('store', private.listing_store_for_server(o.store_id));
end;
$$;

create function public.listing_srv_tokens(p_owner text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('access', a.decrypted_secret, 'refresh', r.decrypted_secret, 'access_expires_at', t.access_expires_at, 'refresh_expires_at', t.refresh_expires_at)
  from private.listing_tokens t join vault.decrypted_secrets a on a.id = t.access_secret join vault.decrypted_secrets r on r.id = t.refresh_secret where t.owner = p_owner;
$$;

create function public.listing_srv_save_tokens(p_owner text, p_access text, p_access_expires timestamptz, p_refresh text, p_refresh_expires timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare t private.listing_tokens;
begin
  select * into t from private.listing_tokens where owner = p_owner for update;
  if t.owner is null then
    if p_refresh is null then raise exception 'This account is not connected.' using errcode = '22023'; end if;
    insert into private.listing_tokens values (p_owner, vault.create_secret(p_refresh), vault.create_secret(p_access), p_access_expires, p_refresh_expires);
  else
    perform vault.update_secret(t.access_secret, p_access);
    if p_refresh is not null then perform vault.update_secret(t.refresh_secret, p_refresh); end if;
    update private.listing_tokens set access_expires_at = p_access_expires, refresh_expires_at = case when p_refresh is null then refresh_expires_at else p_refresh_expires end where owner = p_owner;
  end if;
end;
$$;

create function private.listing_forget_tokens(p_owner text) returns void
language plpgsql security definer set search_path = '' as $$
declare t private.listing_tokens;
begin
  delete from private.listing_tokens where owner = p_owner returning * into t;
  delete from vault.secrets where id in (t.refresh_secret, t.access_secret);
end;
$$;

create function public.listing_srv_connected(p_user uuid, p_store uuid, p_ebay_id text, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare s private.listing_stores;
begin
  perform private.listing_need(p_user, p_store, 'connect');
  select * into s from private.listing_stores where id = p_store for update;
  if coalesce(p_ebay_id, '') = '' then raise exception 'eBay did not say which account this is.' using errcode = '22023'; end if;
  -- Otherwise one account's listings would be mixed with another's.
  if s.ebay_user_id is not null and s.ebay_user_id <> p_ebay_id then
    raise exception 'That is a different eBay account from the one this store was set up with. Add it as a new store instead.' using errcode = '22023';
  end if;
  update private.listing_stores set ebay_user_id = p_ebay_id, ebay_username = p_username, status = 'connected', connected_at = now(), next_sync_at = now(), sync_error = null, sync_failures = 0, sync_state = null, sync_lease = null where id = p_store;
  perform private.listing_note(p_user, p_store, null, null, 'eBay account connected', jsonb_build_object('username', p_username));
exception when unique_violation then raise exception 'This eBay account is already connected as another store for the same marketplace.' using errcode = '22023';
end;
$$;

create function public.listing_srv_disconnect(p_user uuid, p_store uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_store is null then
    if not exists (select 1 from private.access_users where user_id = p_user and user_type = 'super_admin' and status = 'active') then
      raise exception 'Only a Super Admin can disconnect AliExpress.' using errcode = '42501';
    end if;
    perform private.listing_forget_tokens('aliexpress');
    return;
  end if;
  perform private.listing_need(p_user, p_store, 'connect');
  perform private.listing_forget_tokens(p_store::text);
  update private.listing_stores set status = 'disconnected', next_sync_at = null, sync_state = null, sync_lease = null, sync_run = null where id = p_store;
  perform private.listing_note(p_user, p_store, null, null, 'eBay account disconnected', '{}');
end;
$$;

create function public.listing_srv_expired(p_store uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.listing_stores set status = 'expired', next_sync_at = null, sync_lease = null, sync_state = null, sync_error = 'eBay access has ended. Reconnect this store.' where id = p_store and status = 'connected';
  if found then perform private.listing_note(null, p_store, null, null, 'eBay access ended', '{}'); end if;
end;
$$;

create function public.listing_srv_policies(p_store uuid, p_policies jsonb) returns void
language sql security definer set search_path = '' as $$ update private.listing_stores set policies = p_policies where id = p_store; $$;

-- ---------------------------------------------------------------- server function: drafts
create function public.listing_srv_import(p_user uuid, p_store uuid, p_source jsonb, p_content jsonb, p_again boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare new_id uuid; existing uuid;
begin
  perform private.listing_need(p_user, p_store, 'create');
  if not private.access_allowed(p_user, 'listings.create', 'view') then raise exception 'You do not have permission to do this.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext(p_store::text || (p_source->>'productId')));
  select d.id into existing from private.listing_drafts d left join private.listing_live l on l.store_id = d.store_id and l.item_id = d.item_id
    where d.store_id = p_store and d.deleted_at is null and d.source->>'productId' = p_source->>'productId' and (d.status <> 'published' or coalesce(l.status, 'active') = 'active') limit 1;
  if existing is not null and not coalesce(p_again, false) then return jsonb_build_object('duplicate', true); end if;
  new_id := private.listing_insert_draft(p_user, p_store, 'create', null, jsonb_strip_nulls(private.listing_defaults(p_store)) || p_content, 'Imported from AliExpress');
  update private.listing_drafts set source = p_source where id = new_id;
  return jsonb_build_object('id', new_id);
end;
$$;

create function public.listing_srv_draft(p_user uuid, p_id uuid, p_revision integer, p_edit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts;
begin
  if p_edit then d := private.listing_edit_draft(p_user, p_id, p_revision);
  else
    d := private.listing_get_draft(p_user, p_id, false);
    if not private.listing_perms(p_user, d.store_id) && '{create,edit_draft,edit_live,submit,approve,publish}' then raise exception 'You do not have permission to do this.' using errcode = '42501'; end if;
    if d.revision is distinct from p_revision then raise exception 'Someone else changed this listing. Reload it first.' using errcode = 'PT409'; end if;
  end if;
  return jsonb_build_object('id', d.id, 'kind', d.kind, 'target', d.target_item, 'content', d.content, 'source', d.source, 'hosted', d.hosted, 'revision', d.revision, 'review', d.review,
    'problems', to_jsonb(private.listing_problems(d.content, d.kind)), 'store', private.listing_store_for_server(d.store_id),
    'live', (select content from private.listing_live where store_id = d.store_id and item_id = d.target_item));
end;
$$;

create function public.listing_srv_ai_use(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.listing_ai_use as a (user_id) select p_user where (select ai_daily_limit from private.listing_config) > 0
    on conflict (day, user_id) do update set uses = a.uses + 1 where a.uses < (select ai_daily_limit from private.listing_config);
  if not found then raise exception 'You have reached today’s limit for writing listings with AI.' using errcode = '22023'; end if;
end;
$$;

create function public.listing_srv_generated(p_user uuid, p_id uuid, p_revision integer, p_content jsonb, p_review jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts := private.listing_edit_draft(p_user, p_id, p_revision); saved integer;
begin
  update private.listing_drafts set review = p_review where id = p_id;
  saved := private.listing_store_content(p_user, d, p_content, 'Written with AI', true);
  return saved;
end;
$$;

create function public.listing_srv_checked(p_user uuid, p_id uuid, p_revision integer, p_ok boolean, p_result jsonb, p_hosted jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts;
begin
  update private.listing_drafts set checked_revision = case when p_ok then p_revision end, check_result = p_result, hosted = coalesce(p_hosted, hosted)
    where id = p_id and revision = p_revision and deleted_at is null returning * into d;
  if d.id is null then raise exception 'This listing changed while eBay was checking it. Check it again.' using errcode = 'PT409'; end if;
  perform private.listing_note(p_user, d.store_id, d.id, d.target_item, case when p_ok then 'Passed the eBay check' else 'Did not pass the eBay check' end,
    jsonb_build_object('version', p_revision, 'problems', case when not p_ok then p_result->'problems' end));
end;
$$;

create function private.listing_need_live(p_store uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare s private.listing_stores;
begin
  select * into s from private.listing_stores where id = p_store;
  if s.status <> 'connected' then raise exception 'This store is not connected to eBay. Connect it on the Stores page.' using errcode = '22023'; end if;
  if s.environment = 'production' and not (select live_publishing from private.listing_config) then
    raise exception 'Live eBay changes are switched off. A Super Admin can switch them on, on the Stores page, after testing.' using errcode = '22023';
  end if;
end;
$$;

-- Only one request can hold a listing at a time. The key stays the same until eBay gives a definite answer.
create function public.listing_srv_publish_claim(p_user uuid, p_id uuid, p_revision integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts := private.listing_get_draft(p_user, p_id, true); again boolean;
begin
  perform private.listing_need(p_user, d.store_id, 'publish');
  if d.status = 'published' then raise exception 'This listing is already on eBay.' using errcode = '22023'; end if;
  if d.status = 'publishing' and d.publish_until > now() then raise exception 'This listing is being published right now.' using errcode = '22023'; end if;
  if d.revision is distinct from p_revision then raise exception 'This listing has changed. Reload it first.' using errcode = 'PT409'; end if;
  if d.approved_revision is distinct from d.revision or d.status not in ('approved', 'publishing', 'failed') then
    raise exception 'This version has not been approved.' using errcode = '42501';
  end if;
  if d.checked_revision is distinct from d.revision or cardinality(private.listing_problems(d.content, d.kind)) > 0 then
    raise exception 'Check this version with eBay first.' using errcode = '22023';
  end if;
  perform private.listing_need_live(d.store_id);
  again := d.status = 'publishing' or d.publish_unknown;
  if d.kind = 'create' and not again and exists (select 1 from private.listing_live l where l.store_id = d.store_id and l.status = 'active' and l.sku = d.content->>'sku' and l.sku <> '') then
    raise exception 'This store already has an active listing with the SKU %.', d.content->>'sku' using errcode = '22023';
  end if;
  if d.kind <> 'create' and not again and not exists (select 1 from private.listing_live l where l.store_id = d.store_id and l.item_id = d.target_item and (l.status = 'active') = (d.kind = 'revise')) then
    raise exception 'The listing on eBay has changed since this was started. Discard this and start again.' using errcode = '22023';
  end if;
  update private.listing_drafts set status = 'publishing', publish_until = now() + interval '3 minutes', publish_key = coalesce(publish_key, upper(replace(gen_random_uuid()::text, '-', ''))),
    publish_unknown = true, publish_error = null, published_by = p_user where id = p_id returning * into d;
  return jsonb_build_object('id', d.id, 'kind', d.kind, 'target', d.target_item, 'content', d.content, 'hosted', d.hosted, 'key', d.publish_key, 'again', again,
    'store', private.listing_store_for_server(d.store_id), 'live', (select content from private.listing_live where store_id = d.store_id and item_id = d.target_item));
end;
$$;

create function public.listing_srv_publish_done(p_user uuid, p_id uuid, p_key text, p_item text, p_url text, p_error text, p_unknown boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts; t record;
begin
  select * into d from private.listing_drafts where id = p_id for update;
  if d.status <> 'publishing' or d.publish_key is distinct from p_key then return; end if;
  if p_item is null then
    update private.listing_drafts set status = 'failed', publish_until = null, publish_unknown = p_unknown, publish_error = left(p_error, 4000),
      publish_key = case when p_unknown then publish_key end where id = p_id;
    perform private.listing_note(p_user, d.store_id, p_id, d.target_item, case when p_unknown then 'eBay did not confirm the listing' else 'Publishing failed' end, jsonb_build_object('error', left(p_error, 4000)));
    return;
  end if;
  update private.listing_drafts set status = 'published', publish_until = null, publish_unknown = false, publish_error = null, item_id = p_item, item_url = p_url, published_at = now() where id = p_id;
  t := private.listing_totals(d.content);
  insert into private.listing_live as l (store_id, item_id, status, title, sku, image, category, price, price_max, currency, available, variations, url, content, assigned_to, created_at)
    values (d.store_id, p_item, 'active', d.content->>'title', nullif(d.content->>'sku', ''), d.content->'images'->>0, d.content->>'categoryName', t.price, t.price_max,
      (select currency from private.listing_stores where id = d.store_id), t.available, coalesce(jsonb_array_length(d.content->'variations'->'items'), 0), p_url, d.content, d.assigned_to, now())
    on conflict (store_id, item_id) do update set status = 'active', title = excluded.title, sku = excluded.sku, image = excluded.image, category = excluded.category, price = excluded.price,
      price_max = excluded.price_max, available = excluded.available, variations = excluded.variations, content = excluded.content, updated_at = now(), synced_at = now(), ended_at = null;
  perform private.listing_note(p_user, d.store_id, p_id, p_item, case d.kind when 'create' then 'Published on eBay' when 'revise' then 'Changes published on eBay' else 'Relisted on eBay' end,
    jsonb_build_object('version', d.revision, 'price_after', t.price, 'quantity_after', t.available));
end;
$$;

-- ---------------------------------------------------------------- server function: live listings
create function public.listing_srv_change_check(p_user uuid, p_store uuid, p_kind text, p_changes jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c jsonb; l private.listing_live; items text[] := '{}'; result jsonb := '[]'; v jsonb; new_price numeric; new_quantity integer;
begin
  for c in select * from jsonb_array_elements(private.listing_list(p_changes, 200, 'One request')) loop
    l := private.listing_get_live(p_user, p_store, c->>'item');
    if l.status <> 'active' then raise exception '“%” is no longer active.', l.title using errcode = '22023'; end if;
    items := items || l.item_id;
    if p_kind = 'end' then
      perform private.listing_need(p_user, p_store, 'end');
      result := result || jsonb_build_object('item', l.item_id, 'title', l.title);
      continue;
    end if;
    new_price := private.listing_number(c->>'price', 0.01, 999999, 2, 'The price');
    new_quantity := private.listing_number(c->>'quantity', 0, 99999, 0, 'The quantity');
    if new_price is null and new_quantity is null then raise exception 'Enter a price or quantity.' using errcode = '22023'; end if;
    if new_price is not null then perform private.listing_need(p_user, p_store, 'change_prices'); end if;
    if new_quantity is not null then perform private.listing_need(p_user, p_store, 'update_quantity'); end if;
    if l.variations > 0 then
      select i into v from jsonb_array_elements(l.content->'variations'->'items') i where i->>'sku' = c->>'sku' and c->>'sku' <> '';
      if v is null then raise exception '“%” has variations. Choose the variation to change; it needs a SKU on eBay.', l.title using errcode = '22023'; end if;
    else v := l.content || jsonb_build_object('sku', l.sku); end if;
    result := result || jsonb_strip_nulls(jsonb_build_object('item', l.item_id, 'title', l.title, 'sku', case when l.variations > 0 then v->>'sku' end, 'price', new_price, 'quantity', new_quantity,
      'price_before', case when new_price is not null then v->'price' end, 'quantity_before', case when new_quantity is not null then v->'quantity' end));
  end loop;
  if cardinality(items) = 0 or p_kind not in ('end', 'inventory') then raise exception 'Nothing was chosen.' using errcode = '22023'; end if;
  if (select count(distinct x) from unnest(items) x) > 1 then perform private.listing_need(p_user, p_store, 'bulk'); end if;
  perform private.listing_need_live(p_store);
  return jsonb_build_object('store', private.listing_store_for_server(p_store), 'changes', result);
end;
$$;

create function public.listing_srv_changed(p_user uuid, p_store uuid, p_kind text, p_change jsonb, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare l private.listing_live; body jsonb; t record; patch jsonb := jsonb_strip_nulls(jsonb_build_object('price', p_change->'price', 'quantity', p_change->'quantity'));
begin
  perform private.listing_note(p_user, p_store, null, p_change->>'item', case when p_error is not null then 'eBay refused a change' when p_kind = 'end' then 'Listing ended' else 'Price or quantity changed' end,
    jsonb_build_object('title', p_change->'title', 'sku', p_change->'sku', 'price_before', p_change->'price_before', 'price_after', p_change->'price', 'quantity_before', p_change->'quantity_before',
      'quantity_after', p_change->'quantity', 'error', left(p_error, 2000)));
  if p_error is not null then return; end if;
  select * into l from private.listing_live where store_id = p_store and item_id = p_change->>'item' for update;
  if p_kind = 'end' then
    update private.listing_live set status = 'ended', ended_at = now(), updated_at = now(), synced_at = now() where store_id = p_store and item_id = l.item_id;
    return;
  end if;
  body := case when p_change ? 'sku' then jsonb_set(l.content, '{variations,items}', (select jsonb_agg(case when i->>'sku' = p_change->>'sku' then i || patch else i end order by n)
    from jsonb_array_elements(l.content->'variations'->'items') with ordinality x(i, n))) else l.content || patch end;
  t := private.listing_totals(body);
  update private.listing_live set content = body, price = t.price, price_max = t.price_max, available = t.available, updated_at = now(), synced_at = now() where store_id = p_store and item_id = l.item_id;
end;
$$;

-- ---------------------------------------------------------------- server function: synchronisation
create function public.listing_srv_sync_key(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'bizconnect_listing_sync_key' and decrypted_secret = p_key);
$$;

create function public.listing_srv_sync_claim(p_store uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s private.listing_stores;
begin
  select * into s from private.listing_stores where status = 'connected' and coalesce(sync_lease, '-infinity') < now()
    and (id = p_store or p_store is null and next_sync_at <= now()) order by next_sync_at limit 1 for update skip locked;
  if s.id is null then return null; end if;
  if s.sync_state is null then
    s.sync_run := gen_random_uuid(); s.sync_started_at := now(); s.sync_state := '{"phase":"active","page":1}';
  end if;
  update private.listing_stores set sync_run = s.sync_run, sync_started_at = s.sync_started_at, sync_state = s.sync_state, sync_lease = now() + interval '3 minutes' where id = s.id;
  return jsonb_build_object('store', private.listing_store_for_server(s.id), 'run', s.sync_run, 'state', s.sync_state, 'last', s.last_sync_at, 'views_due', coalesce(s.views_at < now() - interval '20 hours', true));
end;
$$;

create function public.listing_srv_sync_page(p_store uuid, p_run uuid, p_rows jsonb, p_state jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare started timestamptz;
begin
  update private.listing_stores set sync_state = p_state, sync_lease = now() + interval '3 minutes' where id = p_store and sync_run = p_run and status = 'connected' returning sync_started_at into started;
  if started is null then return false; end if;
  insert into private.listing_live as l (store_id, item_id, status, title, sku, image, category, price, price_max, currency, available, sold, variations, url, content, created_at, ended_at)
  select p_store, r->>'item_id', r->>'status', coalesce(r->>'title', ''), r->>'sku', r->>'image', r->>'category', t.price, t.price_max, r->>'currency', t.available, coalesce((r->>'sold')::integer, 0),
    coalesce(jsonb_array_length(r->'content'->'variations'->'items'), 0), r->>'url', r->'content', (r->>'created_at')::timestamptz, (r->>'ended_at')::timestamptz
  from jsonb_array_elements(p_rows) r cross join lateral private.listing_totals(r->'content') t
  on conflict (store_id, item_id) do update set status = excluded.status, title = excluded.title, sku = excluded.sku, image = excluded.image, category = excluded.category, price = excluded.price,
    price_max = excluded.price_max, currency = excluded.currency, available = excluded.available, sold = excluded.sold, variations = excluded.variations, url = excluded.url, content = excluded.content,
    created_at = coalesce(excluded.created_at, l.created_at), ended_at = case when excluded.status = 'ended' then coalesce(excluded.ended_at, l.ended_at, now()) end, synced_at = now(),
    updated_at = case when (l.status, l.sold, l.content) is distinct from (excluded.status, excluded.sold, excluded.content) then now() else l.updated_at end
    -- A change made here after this sync began is newer than what eBay sent.
    where l.synced_at < started or l.updated_at < started;
  return true;
end;
$$;

create function public.listing_srv_sync_done(p_store uuid, p_run uuid, p_error text, p_wait integer) returns void
language plpgsql security definer set search_path = '' as $$
declare s private.listing_stores; gone integer; fresh integer;
begin
  select * into s from private.listing_stores where id = p_store and sync_run = p_run for update;
  if s.id is null then return; end if;
  if p_error is not null then
    update private.listing_stores set sync_state = null, sync_lease = null, sync_error = left(p_error, 500), sync_failures = s.sync_failures + 1,
      next_sync_at = case when status = 'connected' then now() + make_interval(secs => greatest(coalesce(p_wait, 0), least(60 * power(2, least(s.sync_failures, 8)), 21600)::integer)) end where id = p_store;
    if s.sync_error is distinct from left(p_error, 500) then perform private.listing_note(null, p_store, null, null, 'Synchronisation failed', jsonb_build_object('error', left(p_error, 500))); end if;
    return;
  end if;
  -- Every active listing was read. One that was not among them, and was not added since, is no longer active.
  update private.listing_live set status = 'ended', ended_at = coalesce(ended_at, now()), updated_at = now() where store_id = p_store and status = 'active' and synced_at < s.sync_started_at;
  get diagnostics gone = row_count;
  select count(*) into fresh from private.listing_live where store_id = p_store and status = 'active' and created_at >= s.last_sync_at;
  update private.listing_stores set sync_state = null, sync_lease = null, sync_error = null, sync_failures = 0, last_sync_at = now(),
    next_sync_at = now() + make_interval(mins => coalesce((settings->>'syncMinutes')::integer, 30)) where id = p_store;
  if s.last_sync_at is null or gone + fresh > 0 or s.sync_error is not null then
    perform private.listing_note(null, p_store, null, null, 'Synchronised with eBay', jsonb_build_object('new', fresh, 'no_longer_active', gone));
  end if;
end;
$$;

create function public.listing_srv_views(p_store uuid, p_views jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.listing_live l set views = v.value::integer from jsonb_each_text(p_views) v where l.store_id = p_store and l.item_id = v.key;
  update private.listing_stores set views_at = now() where id = p_store;
end;
$$;

create function public.listing_srv_active_ids(p_store uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(item_id), '[]') from (select item_id from private.listing_live where store_id = p_store and status = 'active' order by updated_at desc limit 1000) x;
$$;

-- eBay told us that an account was closed: remove everything that identifies it.
create function public.listing_srv_forget_seller(p_ebay_id text) returns integer
language plpgsql security definer set search_path = '' as $$
declare s record; n integer := 0;
begin
  for s in select id from private.listing_stores where ebay_user_id = p_ebay_id and p_ebay_id <> '' and environment = 'production' loop
    perform private.listing_forget_tokens(s.id::text);
    update private.listing_stores set status = 'disconnected', ebay_user_id = null, ebay_username = null, next_sync_at = null, sync_state = null, sync_lease = null, sync_run = null where id = s.id;
    perform private.listing_note(null, s.id, null, null, 'eBay account closed', '{}');
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------- who may call what
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as name, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('private', 'public') and (p.proname like 'listing\_%' or p.proname in ('admin_listing_access', 'admin_save_listing_access')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.name);
    if f.nspname = 'public' then
      execute format('grant execute on function %s to %s', f.name, case when f.proname like 'listing\_srv\_%' then 'service_role' else 'authenticated' end);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------- pages. Nobody but Super Admins gets them until they are granted.
update private.access_resources set label = 'eBay Listings', description = 'Create, approve, publish and manage listings in every eBay store.', route = 'listings.html', enabled = true where key = 'listings';
insert into private.access_resources (key, parent, kind, label, description, route, actions, enabled, position) values
('listings.dashboard', 'listings', 'page', 'Listing Dashboard', 'Totals for the stores you can see.', 'listings.html#dashboard', '{view}', true, 51),
('listings.create', 'listings', 'page', 'Create New Listing', 'Start from an AliExpress link or a blank form.', 'listings.html#create', '{view}', true, 52),
('listings.all', 'listings', 'page', 'All Listings', 'Everything from the other sections this person can open.', 'listings.html#all', '{view}', true, 53),
('listings.drafts', 'listings', 'page', 'Draft Listings', '', 'listings.html#drafts', '{view}', true, 54),
('listings.pending', 'listings', 'page', 'Pending Approval', '', 'listings.html#pending', '{view}', true, 55),
('listings.approved', 'listings', 'page', 'Approved Listings', '', 'listings.html#approved', '{view}', true, 56),
('listings.rejected', 'listings', 'page', 'Rejected Listings', '', 'listings.html#rejected', '{view}', true, 57),
('listings.active', 'listings', 'page', 'Active Listings', '', 'listings.html#active', '{view}', true, 58),
('listings.ended', 'listings', 'page', 'Ended Listings', '', 'listings.html#ended', '{view}', true, 59),
('listings.out-of-stock', 'listings', 'page', 'Out-of-Stock Listings', '', 'listings.html#out-of-stock', '{view}', true, 60),
('listings.failed', 'listings', 'page', 'Failed Listings', '', 'listings.html#failed', '{view}', true, 61),
('listings.templates', 'listings', 'page', 'Templates and Rules', 'Descriptions, pricing and defaults for each store.', 'listings.html#templates', '{view,edit}', true, 62),
('listings.history', 'listings', 'page', 'Listing History', 'Who did what, and when.', 'listings.html#history', '{view}', true, 63),
('listings.stores', 'listings', 'page', 'eBay Stores', 'Connect stores and synchronise them.', 'listings.html#stores', '{view,add}', true, 64),
('admin.listings', 'admin', 'page', 'Store Permissions', 'What each person can do in each eBay store.', 'admin-panel.html#listings', '{view,edit}', true, 97);
update private.access_resources set position = 65 where key = 'sourcing';

-- ---------------------------------------------------------------- automatic synchronisation
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'bizconnect_listing_sync_key');
select cron.schedule('ebay-listing-sync', '* * * * *', $job$
  select net.http_post(
    url := 'https://crcqdkpaofrvkbfmdsls.supabase.co/functions/v1/ebay-listings',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('action', 'sync-due', 'key', (select decrypted_secret from vault.decrypted_secrets where name = 'bizconnect_listing_sync_key')),
    timeout_milliseconds := 55000
  ) where exists (select 1 from private.listing_stores where status = 'connected' and next_sync_at <= now() and coalesce(sync_lease, '-infinity') < now());
$job$);

select private.access_write_log('permission', 'eBay Listings installed', null, 'listings', '{}');
commit;
