-- Switches eBay Listings off and removes its functions. Stores, drafts, listings and history are kept in private.listing_* tables.
-- eBay listings themselves are not affected. Put the previous website back at the same time.
-- To remove the kept data as well, or to install listings.sql again, drop those tables by hand first.
begin;
select cron.unschedule('ebay-listing-sync');
-- Connections are removed, so that nothing can act on the eBay accounts any more.
delete from vault.secrets where id in (select refresh_secret from private.listing_tokens union select access_secret from private.listing_tokens) or name = 'bizconnect_listing_sync_key';
delete from private.listing_tokens;
update private.listing_stores set status = 'disconnected', next_sync_at = null, sync_state = null, sync_lease = null;
delete from private.access_resources where parent = 'listings' or key = 'admin.listings';
update private.access_resources set label = 'Listing Management', description = 'Planned module.', route = null, enabled = false where key = 'listings';
update private.access_resources set position = 60 where key = 'sourcing';
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('private', 'public') and (p.proname like 'listing\_%' or p.proname in ('admin_listing_access', 'admin_save_listing_access')) loop
    execute format('drop function if exists %s cascade', f.name);
  end loop;
end;
$$;
commit;
