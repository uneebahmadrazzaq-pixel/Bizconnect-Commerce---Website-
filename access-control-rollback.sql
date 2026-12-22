-- Restores the access rules that were in place before access-control.sql.
-- Stores, products, eBay reports, roles, users and the audit history are kept, only no longer used.
-- People suspended or removed since then stay out. People added since then must be approved again on the old Team access page.
-- Put the previous research-nightly-sync function and website back at the same time.
-- To install access-control.sql again afterwards, the kept private.access_* tables must be handled first.
begin;

drop policy stores_read on public.team_stores;
drop policy stores_add on public.team_stores;
drop policy stores_edit on public.team_stores;
drop policy stores_delete on public.team_stores;
drop policy sales_read on public.team_listing_sales;
drop policy sales_import on public.team_listing_sales;
drop policy sales_reimport on public.team_listing_sales;

-- The old rules read these lists, which the Admin Panel does not update.
delete from public.store_team_members m using private.access_users u where u.user_id = m.user_id and u.status <> 'active';
insert into private.store_team_decisions (user_id, status)
  select user_id, status from private.access_users where status in ('rejected', 'removed')
  on conflict (user_id) do update set status = excluded.status;
insert into private.store_team_admins (user_id)
  select user_id from private.access_users where user_type = 'super_admin' and status = 'active' on conflict do nothing;
delete from private.store_team_admins a where not exists (select 1 from private.access_users u
  where u.user_id = a.user_id and u.user_type = 'super_admin' and u.status = 'active');
create policy "Deleted products stay hidden" on public.research_products as restrictive for select to authenticated
  using (deleted_at is null);

do $$
declare p record;
begin
  for p in select * from private.access_policy_backup loop
    execute format('create policy %I on public.%I for %s to %s%s%s', p.policyname, p.tablename, p.cmd,
      (select string_agg(quote_ident(r), ', ') from unnest(p.roles) r),
      case when p.qual is not null then ' using (' || p.qual || ')' else '' end,
      case when p.with_check is not null then ' with check (' || p.with_check || ')' else '' end);
  end loop;
end;
$$;

revoke all on public.team_stores, public.team_listing_sales from authenticated;
grant select, insert, update on public.team_stores, public.team_listing_sales, public.research_products to authenticated;
grant select on public.research_audit_runs to authenticated;
revoke all on public.ebay_accounts, public.ebay_account_reports from authenticated;
grant execute on function public.set_store_team_access(uuid, text), public.list_store_team_accounts(), public.is_store_team_admin() to authenticated;

drop trigger access_log on public.team_stores;
drop trigger access_stamp on public.team_stores;
drop trigger access_stamp on public.research_products;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'admin\_%' or p.proname in ('access_check', 'access_row_visible', 'my_access', 'record_sign_in',
      'import_team_stores', 'import_ebay_reports', 'record_export', 'export_ebay_reports', 'list_research_products', 'export_research_products',
      'save_research_product', 'review_research_product', 'delete_research_product', 'research_last_audit', 'assignable_users', 'assign_record')) loop
    execute format('revoke execute on function %s from authenticated', f.name);
  end loop;
end;
$$;

commit;
