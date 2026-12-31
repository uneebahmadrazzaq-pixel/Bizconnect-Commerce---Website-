-- Switches eBay Reports & Listing off and removes its functions. Orders, messages, clients and the rest are kept in private.hub_* tables.
-- Put the previous website and server function back at the same time. To install ebay-hub.sql again, drop those tables by hand first.
-- This does not undo listings.sql.
begin;
select cron.unschedule('ebay-hub-sync');
delete from vault.secrets where id in (select sheet_key from private.hub_stores) or name = 'bizconnect_ebay_signing_key';
update private.hub_stores set sheet_url = null, sheet_key = null;
drop trigger hub_add_store on private.listing_stores;
delete from private.access_resources where key in ('reports.overview', 'reports.stores', 'reports.clients');
update private.access_resources set label = 'eBay Reports', description = 'Sales, profit and seller health for each eBay account.', route = null where key = 'reports';
update private.access_resources set label = 'Account Reports', description = 'Monthly figures for each account.', route = 'ebay-reports.html', position = 41 where key = 'reports.monthly';
update private.access_resources set label = 'eBay Accounts', position = 42 where key = 'reports.accounts';
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('private', 'public') and p.proname like 'hub\_%' loop
    execute format('drop function if exists %s cascade', f.name);
  end loop;
end;
$$;
commit;
