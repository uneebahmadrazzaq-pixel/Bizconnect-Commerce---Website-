-- New Listing: both source links, extra eBay features, saved design choices, and ChatGPT.
-- Needs listings.sql and ebay-hub.sql. Run once in the Supabase SQL editor. It is one transaction: any error leaves the database unchanged.
-- Undo with ebay-listing-studio-rollback.sql.
begin;

do $$
begin
  if to_regclass('private.hub_stores') is null then raise exception 'Run ebay-hub.sql first.'; end if;
  if to_regprocedure('private.listing_extras(jsonb)') is not null then raise exception 'ebay-listing-studio.sql has already been run.'; end if;
end;
$$;

-- ---------------------------------------------------------------- what a draft can hold besides the basics
create function private.listing_extras(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare tier jsonb; tiers jsonb := '[]'; place integer := 1; before numeric := 0; percent numeric; begins text := btrim(coalesce(p->>'startAt', '')); studio jsonb := p->'studio';
begin
  if coalesce(p->>'secondCategoryId', '') !~ '^[0-9]{0,12}$' then raise exception 'The second category is not valid.' using errcode = '22023'; end if;
  if begins <> '' and begins !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$' then raise exception 'The start time is not valid.' using errcode = '22023'; end if;
  if jsonb_typeof(studio) is distinct from 'object' then studio := null;
  elsif length(studio::text) > 60000 then raise exception 'The description is too long to save.' using errcode = '22023'; end if;
  -- eBay wants each step to be one more item than the one before it, with a bigger discount.
  for tier in select * from jsonb_array_elements(private.listing_list(p->'multibuy', 3, 'Multi-buy')) loop
    place := place + 1;
    percent := private.listing_number(tier->>'percent', 1, 80, 0, 'A multi-buy discount');
    if percent is null or percent <= before then raise exception 'Each multi-buy discount must be bigger than the one before it.' using errcode = '22023'; end if;
    before := percent;
    tiers := tiers || jsonb_build_object('quantity', place, 'percent', percent);
  end loop;
  return jsonb_build_object(
    'subtitle', private.listing_text(p, 'subtitle', 55, 'The subtitle'),
    'secondCategoryId', coalesce(p->>'secondCategoryId', ''), 'secondCategoryName', left(coalesce(p->>'secondCategoryName', ''), 300),
    'offers', jsonb_build_object('on', coalesce(p->'offers'->>'on', '') = 'true',
      'accept', private.listing_number(p->'offers'->>'accept', 0, 999999, 2, 'The offer to accept'), 'decline', private.listing_number(p->'offers'->>'decline', 0, 999999, 2, 'The offer to decline')),
    'limit', private.listing_number(p->>'limit', 1, 9999, 0, 'The limit for each buyer'),
    'parcel', jsonb_build_object('grams', private.listing_number(p->'parcel'->>'grams', 1, 100000, 0, 'The parcel weight'), 'length', private.listing_number(p->'parcel'->>'length', 0, 500, 1, 'The parcel length'),
      'width', private.listing_number(p->'parcel'->>'width', 0, 500, 1, 'The parcel width'), 'height', private.listing_number(p->'parcel'->>'height', 0, 500, 1, 'The parcel height')),
    'startAt', begins, 'private', coalesce(p->>'private', '') = 'true', 'vat', private.listing_number(p->>'vat', 0, 30, 1, 'The VAT rate'),
    'multibuy', tiers, 'studio', studio);
end;
$$;

alter function private.listing_clean(jsonb) rename to listing_clean_basic;
create function private.listing_clean(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select private.listing_clean_basic(p) || private.listing_extras(p); $$;

-- ---------------------------------------------------------------- where a draft came from
-- Supplier link, price and text are for people who may see costs, as before. What a competitor shows is public.
alter function public.listing_draft(uuid) rename to listing_draft_basic;
alter function public.listing_draft_basic(uuid) set schema private;
create function public.listing_draft(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare draft jsonb := private.listing_draft_basic(p_id); origin jsonb;
begin
  select source into origin from private.listing_drafts where id = p_id;
  if origin is null then return draft; end if;
  return draft || jsonb_build_object('source', coalesce(nullif(draft->'source', 'null'), '{}') || jsonb_strip_nulls(jsonb_build_object('competitor', origin->'competitor', 'text', origin->'text')));
end;
$$;

create function public.hub_srv_draft_source(p_user uuid, p_id uuid, p_revision integer, p_source jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare d private.listing_drafts := private.listing_edit_draft(p_user, p_id, p_revision);
begin
  if length(p_source::text) > 300000 then raise exception 'That page is too long to keep.' using errcode = '22023'; end if;
  update private.listing_drafts set source = coalesce(d.source, '{}') || p_source where id = p_id;
  perform private.listing_note(p_user, d.store_id, d.id, d.target_item, 'Source changed', '{}');
end;
$$;

-- ---------------------------------------------------------------- ChatGPT
-- The key is encrypted in Supabase Vault. Nothing here gives it to the website, only to the server function.
alter table private.listing_config add column ai_model text not null default 'gpt-6-luna' check (ai_model ~ '^[a-z0-9][a-z0-9.:_-]{1,60}$');

create function public.hub_ai() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.access_allowed(auth.uid(), 'listings', 'view') or private.access_allowed(auth.uid(), 'reports', 'view')) then return '{"ready":false}'; end if;
  return (select jsonb_build_object('ready', exists (select 1 from vault.secrets where name = 'bizconnect_openai_key'), 'limit', c.ai_daily_limit,
    'used', coalesce((select uses from private.listing_ai_use where day = current_date and user_id = auth.uid()), 0),
    'model', case when private.access_is_super() then c.ai_model end) from private.listing_config c);
end;
$$;

create function public.hub_srv_ai(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare key text := (select decrypted_secret from vault.decrypted_secrets where name = 'bizconnect_openai_key');
begin
  if key is null then raise exception 'ChatGPT is not connected yet. A Super Admin can connect it on the Setup page.' using errcode = '22023'; end if;
  perform public.listing_srv_ai_use(p_user);
  return (select jsonb_build_object('key', key, 'model', ai_model) from private.listing_config);
end;
$$;

-- No key and no model disconnects ChatGPT. A model without a key keeps the key that is there.
create function public.hub_srv_save_ai(p_user uuid, p_key text, p_model text, p_limit integer) returns void
language plpgsql security definer set search_path = '' as $$
declare kept uuid := (select id from vault.secrets where name = 'bizconnect_openai_key');
begin
  if not exists (select 1 from private.access_users where user_id = p_user and user_type = 'super_admin' and status = 'active') then
    raise exception 'Only a Super Admin can connect ChatGPT.' using errcode = '42501'; end if;
  if p_key is null and p_model is null then delete from vault.secrets where id = kept;
  else
    if p_key is null and kept is null then raise exception 'Paste the OpenAI key first.' using errcode = '22023'; end if;
    if p_key is not null then
      if kept is null then perform vault.create_secret(p_key, 'bizconnect_openai_key'); else perform vault.update_secret(kept, p_key); end if;
    end if;
    update private.listing_config set ai_model = coalesce(p_model, ai_model), ai_daily_limit = coalesce(p_limit, ai_daily_limit);
  end if;
  perform private.access_write_log('permission', case when p_key is null and p_model is null then 'ChatGPT disconnected' else 'ChatGPT connected' end, null, 'listings', '{}');
end;
$$;

revoke all on function private.listing_extras(jsonb), private.listing_clean(jsonb), private.listing_draft_basic(uuid) from public, anon, authenticated;
revoke all on function public.listing_draft(uuid), public.hub_ai(), public.hub_srv_ai(uuid), public.hub_srv_save_ai(uuid, text, text, integer), public.hub_srv_draft_source(uuid, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.listing_draft(uuid), public.hub_ai() to authenticated;
grant execute on function public.hub_srv_ai(uuid), public.hub_srv_save_ai(uuid, text, text, integer), public.hub_srv_draft_source(uuid, uuid, integer, jsonb) to service_role;
commit;
