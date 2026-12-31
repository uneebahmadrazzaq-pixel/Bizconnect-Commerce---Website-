-- Undoes ebay-listing-studio.sql. Drafts stay, without their extra features and design choices the next time each is saved.
begin;
drop function public.hub_ai(), public.hub_srv_ai(uuid), public.hub_srv_save_ai(uuid, text, text, integer), public.hub_srv_draft_source(uuid, uuid, integer, jsonb), public.listing_draft(uuid);
alter function private.listing_draft_basic(uuid) set schema public;
alter function public.listing_draft_basic(uuid) rename to listing_draft;
grant execute on function public.listing_draft(uuid) to authenticated;
drop function private.listing_clean(jsonb);
alter function private.listing_clean_basic(jsonb) rename to listing_clean;
drop function private.listing_extras(jsonb);
delete from vault.secrets where name = 'bizconnect_openai_key';
alter table private.listing_config drop column ai_model;
commit;
