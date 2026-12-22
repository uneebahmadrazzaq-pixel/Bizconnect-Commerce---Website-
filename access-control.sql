-- Team access, roles and permissions.
-- Run once in the Supabase SQL editor. It is one transaction: any error leaves the database unchanged.
-- Undo with access-control-rollback.sql.
begin;

-- ---------------------------------------------------------------- backup
create table private.access_policy_backup as
  select tablename::text, policyname::text, cmd, roles::text[] as roles, qual, with_check
  from pg_policies
  where schemaname = 'public'
    and tablename in ('research_products', 'research_audit_runs', 'team_stores', 'team_listing_sales');
alter table private.access_policy_backup enable row level security;

-- ---------------------------------------------------------------- tables
-- Every module, page and feature that can be permitted. Nothing is granted by being listed here.
create table private.access_resources (
  key text primary key check (key ~ '^[a-z0-9-]+(\.[a-z0-9-]+)*$' and length(key) <= 80),
  parent text references private.access_resources (key),
  kind text not null check (kind in ('module', 'page', 'feature')),
  label text not null check (length(btrim(label)) between 1 and 80),
  description text not null default '' check (length(description) <= 300),
  route text check (route ~ '^[a-z0-9-]+\.html([?#][A-Za-z0-9=&_-]*)?$'),
  actions text[] not null default '{view}' check (
    'view' = any (actions) and actions <@ array['view', 'add', 'edit', 'delete', 'approve', 'reject',
      'import', 'export', 'download', 'assign', 'manage']),
  enabled boolean not null default true,
  position integer not null default 100,
  check ((parent is null) = (kind = 'module')),
  check (parent is null or starts_with(key, parent || '.'))
);

create table private.access_teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80)
);
create unique index access_teams_name on private.access_teams (lower(name));

create table private.access_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  description text not null default '' check (length(description) <= 300)
);
create unique index access_roles_name on private.access_roles (lower(name));

create table private.access_role_grants (
  role_id uuid not null references private.access_roles (id) on delete cascade,
  resource text not null references private.access_resources (key) on delete cascade,
  action text not null,
  primary key (role_id, resource, action)
);

create table private.access_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  user_type text not null default 'member' check (user_type in ('super_admin', 'admin', 'member')),
  status text not null check (status in ('active', 'inactive', 'suspended', 'rejected', 'removed')),
  full_name text not null default '' check (length(full_name) <= 120),
  role_id uuid references private.access_roles (id),
  team_id uuid references private.access_teams (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Differences from the user's role. true adds a permission, false takes one away.
create table private.access_user_overrides (
  user_id uuid not null references private.access_users (user_id) on delete cascade,
  resource text not null references private.access_resources (key) on delete cascade,
  action text not null,
  allowed boolean not null,
  primary key (user_id, resource, action)
);

create table private.access_user_scopes (
  user_id uuid not null references private.access_users (user_id) on delete cascade,
  data_type text not null check (data_type in ('products', 'stores', 'accounts', 'reports')),
  scope text not null check (scope in ('none', 'own', 'assigned', 'team', 'selected', 'all')),
  items uuid[] not null default '{}',
  primary key (user_id, data_type)
);

create table private.access_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  category text not null check (category in ('activity', 'permission')),
  actor uuid,
  actor_email text,
  event text not null,
  target_user uuid,
  target_email text,
  resource text,
  details jsonb not null default '{}'
);
create index access_log_category on private.access_log (category, id desc);

alter table private.access_resources enable row level security;
alter table private.access_teams enable row level security;
alter table private.access_roles enable row level security;
alter table private.access_role_grants enable row level security;
alter table private.access_users enable row level security;
alter table private.access_user_overrides enable row level security;
alter table private.access_user_scopes enable row level security;
alter table private.access_log enable row level security;
revoke all on all tables in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------- guards
create function private.access_keep_super_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.user_type = 'super_admin' and old.status = 'active'
     and (tg_op = 'DELETE' or new.user_type <> 'super_admin' or new.status <> 'active') then
    perform pg_advisory_xact_lock(hashtext('access_super_admin'));
    if not exists (select 1 from private.access_users
      where user_type = 'super_admin' and status = 'active' and user_id <> old.user_id) then
      raise exception 'The last active Super Admin cannot be removed or changed.' using errcode = '42501';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger access_keep_super_admin before update or delete on private.access_users
  for each row execute function private.access_keep_super_admin();

create function private.access_log_is_permanent() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Audit history cannot be changed.' using errcode = '42501';
end;
$$;
create trigger access_log_is_permanent before update or delete on private.access_log
  for each row execute function private.access_log_is_permanent();

-- ---------------------------------------------------------------- decisions
create function private.access_granted(p_user uuid, p_resource text, p_action text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select o.allowed from private.access_user_overrides o
      where o.user_id = p_user and o.resource = p_resource and o.action = p_action),
    exists (select 1 from private.access_users u join private.access_role_grants g on g.role_id = u.role_id
      where u.user_id = p_user and g.resource = p_resource and g.action = p_action));
$$;

-- The single rule used everywhere: active user, registered action, every level above switched on and viewable.
create function private.access_allowed(p_user uuid, p_resource text, p_action text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when u.status <> 'active' then false
      when not exists (select 1 from private.access_resources r
        where r.key = p_resource and p_action = any (r.actions)) then false
      when u.user_type = 'super_admin' then true
      when split_part(p_resource, '.', 1) = 'admin' and u.user_type <> 'admin' then false
      else private.access_granted(p_user, p_resource, p_action) and not exists (
        select 1 from private.access_resources r
        where (r.key = p_resource or starts_with(p_resource, r.key || '.'))
          and (not r.enabled or not private.access_granted(p_user, r.key, 'view')))
    end
    from private.access_users u where u.user_id = p_user), false);
$$;

create function public.access_check(p_resource text, p_action text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.access_allowed((select auth.uid()), p_resource, p_action);
$$;

create function private.access_require(p_resource text, p_action text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.access_allowed(auth.uid(), p_resource, p_action) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
end;
$$;

create function private.access_is_super() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.access_users
    where user_id = (select auth.uid()) and user_type = 'super_admin' and status = 'active');
$$;

-- Which rows: own < assigned < team, or hand-picked records, or everything. No setting means own records only.
create function public.access_row_visible(p_type text, p_id uuid, p_created_by uuid, p_assigned_to uuid, p_team uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when u.status <> 'active' then false
      when u.user_type = 'super_admin' or s.scope = 'all' then true
      when s.scope = 'none' then false
      when p_created_by = u.user_id then true
      when s.scope in ('assigned', 'team') and p_assigned_to = u.user_id then true
      when s.scope = 'team' and p_team = u.team_id then true
      when s.scope = 'selected' and p_id = any (s.items) then true
      else false
    end
    from private.access_users u
    left join private.access_user_scopes s on s.user_id = u.user_id and s.data_type = p_type
    where u.user_id = (select auth.uid())), false);
$$;

create function private.access_write_log(p_category text, p_event text, p_target uuid, p_resource text, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into private.access_log (category, actor, actor_email, event, target_user, target_email, resource, details)
  values (p_category, auth.uid(), (select email from auth.users where id = auth.uid()), p_event, p_target,
    (select email from auth.users where id = p_target), p_resource, coalesce(p_details, '{}'));
$$;

-- ---------------------------------------------------------------- what the signed-in user can use
create function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (
    select a.id, a.email, coalesce(u.full_name, '') as full_name, u.user_type, coalesce(u.status, 'pending') as status
    from auth.users a left join private.access_users u on u.user_id = a.id where a.id = (select auth.uid())
  ), allowed as (
    select r.key, r.parent, r.kind, r.label, r.description, r.route, r.position,
      array(select a from unnest(r.actions) a where private.access_allowed((select id from me), r.key, a)) as actions
    from private.access_resources r where (select status from me) = 'active' and (r.enabled or r.key = 'admin')
  )
  select jsonb_build_object(
    'user', (select jsonb_build_object('id', id, 'email', email, 'name', full_name,
      'type', case when status = 'active' then user_type end, 'status', status) from me),
    'resources', coalesce((select jsonb_agg(to_jsonb(a) order by a.position, a.key) from allowed a
      where 'view' = any (a.actions)), '[]'));
$$;

create function public.record_sign_in() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.access_users where user_id = auth.uid()) and not exists (
    select 1 from private.access_log where actor = auth.uid() and event = 'Signed in' and at > now() - interval '1 minute') then
    perform private.access_write_log('activity', 'Signed in', null, null, null);
  end if;
end;
$$;

-- ---------------------------------------------------------------- administration
-- Admins manage team members only. Super Admins manage everyone.
create function private.access_require_manageable(p_user uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.access_is_super() then return; end if;
  if p_user = auth.uid() or exists (select 1 from private.access_users
    where user_id = p_user and user_type <> 'member') then
    raise exception 'Only a Super Admin can change this account.' using errcode = '42501';
  end if;
end;
$$;

-- An admin can only hand out, or take away, permissions they hold themselves, and never Admin Panel ones.
create function private.access_require_delegable(p_grants text[]) returns void
language plpgsql stable security definer set search_path = '' as $$
declare item text;
begin
  if private.access_is_super() then return; end if;
  foreach item in array p_grants loop
    if starts_with(item, 'admin') and split_part(split_part(item, ':', 1), '.', 1) = 'admin'
       or not private.access_allowed(auth.uid(), split_part(item, ':', 1), split_part(item, ':', 2)) then
      raise exception 'You can only manage permissions that you hold yourself.' using errcode = '42501';
    end if;
  end loop;
end;
$$;

create function private.access_validate_grants(p_grants text[]) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_grants is null or exists (select 1 from unnest(p_grants) g where g is null or not exists (
    select 1 from private.access_resources r
    where r.key = split_part(g, ':', 1) and split_part(g, ':', 2) = any (r.actions) and g = r.key || ':' || split_part(g, ':', 2))) then
    raise exception 'That list contains an unknown permission.' using errcode = '22023';
  end if;
end;
$$;

create function private.access_role_list(p_role uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(resource || ':' || action order by resource, action), '{}')
  from private.access_role_grants where role_id = p_role;
$$;

create function private.access_user_list(p_user uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(r.key || ':' || a order by r.key, a), '{}')
  from private.access_resources r cross join unnest(r.actions) a where private.access_granted(p_user, r.key, a)
    and (split_part(r.key, '.', 1) <> 'admin' or exists (select 1 from private.access_users u where u.user_id = p_user and u.user_type <> 'member'));
$$;

-- The part of a list that really works: every level above, and the page itself, must be viewable.
create function private.access_working(p_grants text[]) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(g), '{}') from unnest(p_grants) g where not exists (
    select 1 from private.access_resources r
    where (r.key = split_part(g, ':', 1) or starts_with(split_part(g, ':', 1), r.key || '.')) and (r.key || ':view') <> all (p_grants));
$$;

-- Can the signed-in admin hand out, or take away, this much data?
create function private.access_scope_delegable(p_user uuid, p_type text, p_scope text, p_items uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.access_is_super() or coalesce((
    select case own.scope when 'all' then true when 'none' then p_scope = 'none'
      else p_scope in ('none', 'own')
        or (p_scope = 'assigned' and own.scope in ('assigned', 'team'))
        or (p_scope = 'team' and own.scope = 'team' and own.team_id = (select team_id from private.access_users where user_id = p_user))
        or (p_scope = 'selected' and own.scope = 'selected' and p_items <@ own.items) end
    from (select u.team_id, coalesce(s.scope, 'own') as scope, coalesce(s.items, '{}') as items
      from private.access_users u left join private.access_user_scopes s on s.user_id = u.user_id and s.data_type = p_type
      where u.user_id = auth.uid()) own), false);
$$;

create function private.access_changed(p_old text[], p_new text[]) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(x), '{}') from (
    (select unnest(p_old) except select unnest(p_new)) union (select unnest(p_new) except select unnest(p_old))) d(x);
$$;

create function public.admin_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  super boolean := private.access_is_super();
  see_users boolean := public.access_check('admin.users', 'view');
  see_permissions boolean := public.access_check('admin.permissions', 'view');
  see_data boolean := public.access_check('admin.data', 'view');
begin
  perform private.access_require('admin', 'view');
  return jsonb_build_object(
    'super', super,
    'me', auth.uid(),
    'resources', (select jsonb_agg(to_jsonb(r) order by r.position, r.key) from private.access_resources r
      where super or r.key <> 'admin' and not starts_with(r.key, 'admin.')),
    'teams', coalesce((select jsonb_agg(to_jsonb(t) order by t.name) from private.access_teams t), '[]'),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'description', r.description,
        'grants', private.access_role_list(r.id),
        'users', (select count(*) from private.access_users u where u.role_id = r.id)) order by r.name)
      from private.access_roles r where see_users or public.access_check('admin.roles', 'view')), '[]'),
    'users', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'email', a.email, 'name', coalesce(u.full_name, ''), 'type', coalesce(u.user_type, 'member'),
        'status', coalesce(u.status, 'pending'), 'role', u.role_id, 'team', u.team_id,
        'confirmed', a.email_confirmed_at is not null, 'last_sign_in', a.last_sign_in_at,
        'manageable', super or (a.id <> auth.uid() and coalesce(u.user_type, 'member') = 'member'),
        'grants', case when see_permissions and (super or coalesce(u.user_type, 'member') = 'member')
          then private.access_user_list(a.id) end,
        'scopes', case when see_data and (super or coalesce(u.user_type, 'member') = 'member') then
          coalesce((select jsonb_object_agg(s.data_type, jsonb_build_object('scope', s.scope, 'items', s.items))
            from private.access_user_scopes s where s.user_id = a.id), '{}') end) order by a.email)
      from auth.users a left join private.access_users u on u.user_id = a.id
      where a.email is not null and (see_users or see_permissions or see_data)), '[]'));
end;
$$;

create function public.admin_save_user(p_user uuid, p_name text, p_type text, p_status text, p_role uuid, p_team uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  account auth.users;
  before private.access_users;
  known boolean;
  needed text;
  working text[];
begin
  perform private.access_require('admin.users', 'view');
  select * into account from auth.users where id = p_user and email is not null for update;
  if not found then raise exception 'Account not found.' using errcode = '22023'; end if;
  select * into before from private.access_users where user_id = p_user for update;
  known := found and before.status not in ('rejected', 'removed');
  perform private.access_require_manageable(p_user);
  if (p_type <> 'member' or coalesce(before.user_type, 'member') <> 'member') and not private.access_is_super() then
    raise exception 'Only a Super Admin can manage admins.' using errcode = '42501';
  end if;
  needed := case
    when p_status = 'rejected' and not known then 'reject'
    when p_status in ('rejected', 'removed') then 'delete'
    when known then 'edit'
    when account.invited_at is not null and before.user_id is null then 'add'
    else 'approve' end;
  perform private.access_require('admin.users', needed);
  if not known and p_status not in ('rejected', 'removed')
     and account.email_confirmed_at is null and account.invited_at is null then
    raise exception 'This person must confirm their email address first.' using errcode = '22023';
  end if;
  working := private.access_working(private.access_user_list(p_user));
  if p_status in ('rejected', 'removed') then
    p_type := 'member'; p_role := null; p_team := null;
    delete from private.access_user_overrides where user_id = p_user;
    delete from private.access_user_scopes where user_id = p_user;
  elsif p_role is distinct from before.role_id or p_team is distinct from before.team_id then
    perform private.access_require('admin.users', 'assign');
    if p_role is distinct from before.role_id then
      perform private.access_require_delegable(private.access_role_list(p_role) || private.access_role_list(before.role_id));
    end if;
    if p_team is distinct from before.team_id and not private.access_is_super() and p_team is distinct from
       (select team_id from private.access_users where user_id = auth.uid()) and p_team is not null then
      raise exception 'You can only add people to your own team.' using errcode = '42501';
    end if;
    if p_team is distinct from before.team_id and p_team is not null and not private.access_is_super() and exists (
      select 1 from private.access_user_scopes s where s.user_id = p_user and s.scope = 'team' and not exists (
        select 1 from private.access_user_scopes own where own.user_id = auth.uid() and own.data_type = s.data_type and own.scope in ('team', 'all'))) then
      raise exception 'This person can see their whole team’s data, which is more than you can see. Ask a Super Admin.' using errcode = '42501';
    end if;
  end if;
  insert into private.access_users as u (user_id, user_type, status, full_name, role_id, team_id)
  values (p_user, p_type, p_status, btrim(coalesce(p_name, '')), p_role, p_team)
  on conflict (user_id) do update set user_type = excluded.user_type, status = excluded.status,
    full_name = excluded.full_name, role_id = excluded.role_id, team_id = excluded.team_id, updated_at = now();
  -- A role can also switch on permissions the person already had but could not use.
  if p_status not in ('rejected', 'removed') then
    perform private.access_require_delegable(private.access_changed(working, private.access_working(private.access_user_list(p_user))));
  end if;
  perform private.access_write_log('permission', case
      when p_status = 'rejected' then 'Sign-up rejected'
      when p_status = 'removed' then 'Access removed'
      when not known then 'User added'
      when p_status <> before.status then 'Status changed'
      when p_type <> before.user_type then 'User type changed'
      else 'User updated' end, p_user, 'admin.users', jsonb_build_object(
    'before', case when before.user_id is not null then jsonb_build_object('type', before.user_type, 'status', before.status,
      'name', before.full_name, 'role', (select name from private.access_roles where id = before.role_id),
      'team', (select name from private.access_teams where id = before.team_id)) end,
    'after', jsonb_build_object('type', p_type, 'status', p_status, 'name', p_name,
      'role', (select name from private.access_roles where id = p_role),
      'team', (select name from private.access_teams where id = p_team))));
end;
$$;

-- Called by the team-admin server function before it emails an invitation.
create function public.admin_invite_check(p_email text, p_type text, p_role uuid, p_team uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.access_require('admin.users', 'add');
  if p_type is distinct from 'member' and not private.access_is_super() then
    raise exception 'Only a Super Admin can add admins.' using errcode = '42501';
  end if;
  if p_role is not null or p_team is not null then
    perform private.access_require('admin.users', 'assign');
    perform private.access_require_delegable(private.access_role_list(p_role));
  end if;
  if p_role is not null and not exists (select 1 from private.access_roles where id = p_role)
     or p_team is not null and not exists (select 1 from private.access_teams where id = p_team) then
    raise exception 'That role or team no longer exists.' using errcode = '22023';
  end if;
  if p_team is not null and not private.access_is_super() and p_team is distinct from
     (select team_id from private.access_users where user_id = auth.uid()) then
    raise exception 'You can only add people to your own team.' using errcode = '42501';
  end if;
  if exists (select 1 from auth.users where lower(email) = lower(btrim(p_email))) then
    raise exception 'This email already has an account. Find it in the user list.' using errcode = '22023';
  end if;
end;
$$;

create function public.admin_save_permissions(p_user uuid, p_grants text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  target private.access_users;
  before text[];
  difference text[];
begin
  perform private.access_require('admin.permissions', 'edit');
  perform private.access_validate_grants(p_grants);
  select * into target from private.access_users where user_id = p_user for update;
  perform private.access_require_manageable(p_user);
  if target.user_id is null or target.status in ('rejected', 'removed') then
    raise exception 'Approve this account before setting permissions.' using errcode = '22023';
  end if;
  if target.user_type = 'super_admin' then
    raise exception 'A Super Admin always has full access.' using errcode = '22023';
  end if;
  if target.user_type <> 'admin' and exists (select 1 from unnest(p_grants) g where split_part(split_part(g, ':', 1), '.', 1) = 'admin') then
    raise exception 'Only admins can use the Admin Panel. Change the user type first.' using errcode = '22023';
  end if;
  before := private.access_user_list(p_user);
  difference := private.access_changed(before, p_grants);
  perform private.access_require_delegable(difference);
  perform private.access_require_delegable(private.access_changed(private.access_working(before), private.access_working(p_grants)));
  if cardinality(difference) = 0 then return; end if;
  delete from private.access_user_overrides where user_id = p_user;
  insert into private.access_user_overrides (user_id, resource, action, allowed)
  select p_user, r.key, a, not private.access_granted(p_user, r.key, a)
  from private.access_resources r cross join unnest(r.actions) a
  where ((r.key || ':' || a) = any (p_grants)) <> private.access_granted(p_user, r.key, a);
  perform private.access_write_log('permission', 'Permissions changed', p_user, 'admin.permissions', jsonb_build_object(
    'granted', (select coalesce(jsonb_agg(d order by d), '[]') from unnest(difference) d where d = any (p_grants)),
    'revoked', (select coalesce(jsonb_agg(d order by d), '[]') from unnest(difference) d where d <> all (p_grants))));
end;
$$;

create function public.admin_save_scope(p_user uuid, p_type text, p_scope text, p_items uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  before jsonb;
begin
  perform private.access_require('admin.data', 'edit');
  perform 1 from private.access_users where user_id = p_user for update;
  perform private.access_require_manageable(p_user);
  if not exists (select 1 from private.access_users where user_id = p_user and status not in ('rejected', 'removed')) then
    raise exception 'Approve this account before setting data access.' using errcode = '22023';
  end if;
  p_items := case when p_scope = 'selected' then coalesce(p_items, '{}') else '{}' end;
  if not private.access_scope_delegable(p_user, p_type, p_scope, p_items) or not private.access_scope_delegable(p_user, p_type,
      coalesce((select scope from private.access_user_scopes where user_id = p_user and data_type = p_type), 'own'),
      coalesce((select items from private.access_user_scopes where user_id = p_user and data_type = p_type), '{}')) then
    raise exception 'You can only change access to data that you can see yourself.' using errcode = '42501';
  end if;
  select jsonb_build_object('scope', scope, 'items', items) into before
  from private.access_user_scopes where user_id = p_user and data_type = p_type;
  insert into private.access_user_scopes (user_id, data_type, scope, items) values (p_user, p_type, p_scope, p_items)
  on conflict (user_id, data_type) do update set scope = excluded.scope, items = excluded.items;
  perform private.access_write_log('permission', 'Data access changed', p_user, 'admin.data', jsonb_build_object(
    'data', p_type, 'before', before, 'after', jsonb_build_object('scope', p_scope, 'items', p_items)));
end;
$$;

create function public.admin_save_role(p_id uuid, p_name text, p_description text, p_grants text[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  saved uuid := p_id;
  before text[];
  difference text[];
  person record;
  working jsonb;
begin
  perform 1 from private.access_roles where id = p_id for update;
  before := private.access_role_list(p_id);
  select jsonb_object_agg(user_id, to_jsonb(private.access_working(private.access_user_list(user_id)))) into working
  from private.access_users where role_id = p_id;
  perform private.access_require('admin.roles', case when p_id is null then 'add' else 'edit' end);
  perform private.access_validate_grants(p_grants);
  difference := private.access_changed(before, p_grants);
  perform private.access_require_delegable(difference);
  if p_id is null then
    insert into private.access_roles (name, description) values (btrim(p_name), coalesce(p_description, '')) returning id into saved;
  else
    if not private.access_is_super() then
      if exists (select 1 from private.access_users where role_id = p_id and user_type <> 'member') then
        raise exception 'Only a Super Admin can change a role used by admins.' using errcode = '42501';
      end if;
    end if;
    update private.access_roles set name = btrim(p_name), description = coalesce(p_description, '') where id = p_id;
    if not found then raise exception 'Role not found.' using errcode = '22023'; end if;
    delete from private.access_role_grants where role_id = p_id;
  end if;
  insert into private.access_role_grants (role_id, resource, action)
  select distinct saved, split_part(g, ':', 1), split_part(g, ':', 2) from unnest(p_grants) g;
  -- The change can also switch on permissions someone already had but could not use.
  for person in select key::uuid as id, array(select jsonb_array_elements_text(value)) as had from jsonb_each(coalesce(working, '{}')) loop
    perform private.access_require_delegable(private.access_changed(person.had, private.access_working(private.access_user_list(person.id))));
  end loop;
  perform private.access_write_log('permission', case when p_id is null then 'Role created' else 'Role changed' end, null, 'admin.roles',
    jsonb_build_object('role', btrim(p_name),
      'granted', (select coalesce(jsonb_agg(d order by d), '[]') from unnest(difference) d where d = any (p_grants)),
      'revoked', (select coalesce(jsonb_agg(d order by d), '[]') from unnest(difference) d where d <> all (p_grants))));
  return saved;
end;
$$;

create function public.admin_delete_role(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare label text;
begin
  perform private.access_require('admin.roles', 'delete');
  perform private.access_require_delegable(private.access_role_list(p_id));
  if exists (select 1 from private.access_users where role_id = p_id) then
    raise exception 'Give the people with this role another role first.' using errcode = '22023';
  end if;
  delete from private.access_roles where id = p_id returning name into label;
  if label is null then raise exception 'Role not found.' using errcode = '22023'; end if;
  perform private.access_write_log('permission', 'Role deleted', null, 'admin.roles', jsonb_build_object('role', label));
end;
$$;

create function public.admin_save_team(p_id uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare saved uuid := p_id;
begin
  perform private.access_require('admin.users', 'manage');
  if p_id is null then
    insert into private.access_teams (name) values (btrim(p_name)) returning id into saved;
  else
    update private.access_teams set name = btrim(p_name) where id = p_id;
    if not found then raise exception 'Team not found.' using errcode = '22023'; end if;
  end if;
  perform private.access_write_log('permission', 'Team saved', null, 'admin.users', jsonb_build_object('team', btrim(p_name)));
  return saved;
end;
$$;

create function public.admin_save_resource(p_key text, p_parent text, p_kind text, p_label text, p_description text,
  p_route text, p_actions text[], p_enabled boolean, p_position integer) returns void
language plpgsql security definer set search_path = '' as $$
declare before jsonb;
begin
  if not private.access_is_super() then
    raise exception 'Only a Super Admin can manage modules.' using errcode = '42501';
  end if;
  if split_part(p_key, '.', 1) = 'admin' then
    raise exception 'The Admin Panel itself cannot be changed here.' using errcode = '22023';
  end if;
  select to_jsonb(r) into before from private.access_resources r where key = p_key;
  if before is not null and (before->>'parent' is distinct from p_parent or before->>'kind' <> p_kind) then
    raise exception 'That key is already used by "%".', before->>'label' using errcode = '22023';
  end if;
  insert into private.access_resources (key, parent, kind, label, description, route, actions, enabled, position)
  values (p_key, p_parent, p_kind, btrim(p_label), coalesce(p_description, ''), nullif(btrim(p_route), ''), p_actions, p_enabled, p_position)
  on conflict (key) do update set label = excluded.label, description = excluded.description, route = excluded.route,
    actions = excluded.actions, enabled = excluded.enabled, position = excluded.position;
  -- A removed action must not come back already granted if it is registered again later.
  delete from private.access_role_grants where resource = p_key and action <> all (p_actions);
  delete from private.access_user_overrides where resource = p_key and action <> all (p_actions);
  perform private.access_write_log('permission', case when before is null then 'Module or page registered' else 'Module or page changed' end,
    null, p_key, jsonb_build_object('before', before, 'after', (select to_jsonb(r) from private.access_resources r where key = p_key)));
end;
$$;

create function public.admin_log(p_category text, p_before bigint, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.access_require(case p_category when 'activity' then 'admin.activity' else 'admin.audit' end, 'view');
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    -- The full copy of a deleted record is for Super Admins only.
    select id, at, actor_email, event, target_email, resource,
      case when private.access_is_super() then details else details - 'deleted' end as details from private.access_log
    where category = p_category and (p_before is null or id < p_before)
      and (p_user is null or actor = p_user or target_user = p_user)
    order by id desc limit 50) x), '[]');
end;
$$;

-- ---------------------------------------------------------------- record ownership
alter table public.research_products
  add column created_by uuid default auth.uid() references auth.users (id) on delete set null,
  add column assigned_to uuid references auth.users (id) on delete set null,
  add column team_id uuid references private.access_teams (id) on delete set null,
  add column deleted_at timestamptz;
alter table public.team_stores
  add column created_by uuid default auth.uid() references auth.users (id) on delete set null,
  add column assigned_to uuid references auth.users (id) on delete set null,
  add column team_id uuid references private.access_teams (id) on delete set null;

create table public.ebay_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  assigned_to uuid references auth.users (id) on delete set null,
  team_id uuid references private.access_teams (id) on delete set null
);
create table public.ebay_account_reports (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.ebay_accounts (id),
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  currency text not null check (currency in ('GBP', 'USD', 'EUR', 'CAD', 'AUD')),
  level text not null check (level in ('Top Rated', 'Above Standard', 'Below Standard', 'Unknown')),
  forecast text not null check (forecast in ('Top Rated', 'Above Standard', 'Below Standard', 'Unknown')),
  sales bigint not null check (sales between 0 and 99999999900),
  costs bigint not null check (costs between 0 and 99999999900),
  cases integer not null check (cases between 0 and 999999999),
  feedback integer not null check (feedback between 0 and 999999999),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  assigned_to uuid references auth.users (id) on delete set null,
  team_id uuid references private.access_teams (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (account_id, month, currency)
);

-- Stamps the owner's team, and records every change. A deleted row is kept in full in the log.
create function private.access_stamp_row() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.team_id is null then
    new.team_id := (select team_id from private.access_users where user_id = new.created_by);
  end if;
  return new;
end;
$$;
create function private.access_log_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  item jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  what text := case tg_table_name when 'team_stores' then 'Store' when 'ebay_accounts' then 'eBay account' else 'eBay report' end;
begin
  perform private.access_write_log('activity',
    what || case tg_op when 'INSERT' then ' added' when 'UPDATE' then ' updated' else ' deleted' end, null,
    case tg_table_name when 'team_stores' then 'stores.' || (item->>'country')
      when 'ebay_accounts' then 'reports.accounts' else 'reports.monthly' end,
    jsonb_strip_nulls(jsonb_build_object('id', item->'id', 'name', coalesce(item->'name', item->'data'->'name', item->'month'),
      'deleted', case when tg_op = 'DELETE' then item end)));
  return null;
end;
$$;
create trigger access_stamp before insert on public.research_products for each row execute function private.access_stamp_row();
create trigger access_stamp before insert on public.team_stores for each row execute function private.access_stamp_row();
create trigger access_stamp before insert on public.ebay_accounts for each row execute function private.access_stamp_row();
create trigger access_stamp before insert on public.ebay_account_reports for each row execute function private.access_stamp_row();
create trigger access_log after insert or update or delete on public.team_stores for each row execute function private.access_log_row();
create trigger access_log after insert or update or delete on public.ebay_accounts for each row execute function private.access_log_row();
create trigger access_log after insert or update or delete on public.ebay_account_reports for each row execute function private.access_log_row();

-- ---------------------------------------------------------------- row level security
drop policy team_store_access on public.team_stores;
drop policy team_listing_sales_access on public.team_listing_sales;
drop policy "Research owner can read products" on public.research_products;
drop policy "Research owner can add products" on public.research_products;
drop policy "Research owner can update products" on public.research_products;
drop policy "Research owner can read nightly audits" on public.research_audit_runs;

-- Products hold fields from several permission areas, so they are only reachable through the functions below.
revoke all on public.research_products, public.research_audit_runs from anon, authenticated;

revoke all on public.team_stores, public.team_listing_sales, public.ebay_accounts, public.ebay_account_reports from anon, authenticated;
alter table public.ebay_accounts enable row level security;
alter table public.ebay_account_reports enable row level security;
grant select, delete on public.team_stores, public.ebay_accounts, public.ebay_account_reports to authenticated;
grant insert (id, country, data), update (country, data) on public.team_stores to authenticated;
grant insert (id, name), update (name) on public.ebay_accounts to authenticated;
grant insert (id, account_id, month, currency, level, forecast, sales, costs, cases, feedback),
  update (account_id, month, currency, level, forecast, sales, costs, cases, feedback, updated_at) on public.ebay_account_reports to authenticated;
grant select on public.team_listing_sales to authenticated;
grant insert (store_id, item_id, lifetime_sales, sales_7, sales_14, sales_30),
  update (lifetime_sales, sales_7, sales_14, sales_30, imported_at) on public.team_listing_sales to authenticated;

create policy stores_read on public.team_stores for select to authenticated
  using (public.access_check('stores.' || country, 'view') and public.access_row_visible('stores', id, created_by, assigned_to, team_id));
create policy stores_add on public.team_stores for insert to authenticated
  with check (public.access_check('stores.' || country, 'add') and created_by = (select auth.uid()));
create policy stores_edit on public.team_stores for update to authenticated
  using (public.access_check('stores.' || country, 'edit') and public.access_row_visible('stores', id, created_by, assigned_to, team_id))
  with check (public.access_check('stores.' || country, 'edit'));
create policy stores_delete on public.team_stores for delete to authenticated
  using (public.access_check('stores.' || country, 'delete') and public.access_row_visible('stores', id, created_by, assigned_to, team_id));

create policy sales_read on public.team_listing_sales for select to authenticated
  using (exists (select 1 from public.team_stores s where s.id = store_id));
create policy sales_import on public.team_listing_sales for insert to authenticated
  with check (exists (select 1 from public.team_stores s where s.id = store_id and public.access_check('stores.' || s.country, 'import')));
create policy sales_reimport on public.team_listing_sales for update to authenticated
  using (exists (select 1 from public.team_stores s where s.id = store_id and public.access_check('stores.' || s.country, 'import')))
  with check (exists (select 1 from public.team_stores s where s.id = store_id and public.access_check('stores.' || s.country, 'import')));

create policy accounts_read on public.ebay_accounts for select to authenticated
  using ((public.access_check('reports.accounts', 'view') or public.access_check('reports.monthly', 'view'))
    and public.access_row_visible('accounts', id, created_by, assigned_to, team_id));
create policy accounts_add on public.ebay_accounts for insert to authenticated
  with check (public.access_check('reports.accounts', 'add') and created_by = (select auth.uid()));
create policy accounts_edit on public.ebay_accounts for update to authenticated
  using (public.access_check('reports.accounts', 'edit') and public.access_row_visible('accounts', id, created_by, assigned_to, team_id))
  with check (public.access_check('reports.accounts', 'edit'));
create policy accounts_delete on public.ebay_accounts for delete to authenticated
  using (public.access_check('reports.accounts', 'delete') and public.access_row_visible('accounts', id, created_by, assigned_to, team_id));

-- The account subquery is itself filtered by accounts_read, so a hidden account hides its reports.
create policy reports_read on public.ebay_account_reports for select to authenticated
  using (public.access_check('reports.monthly', 'view') and public.access_row_visible('reports', id, created_by, assigned_to, team_id)
    and exists (select 1 from public.ebay_accounts a where a.id = account_id));
create policy reports_add on public.ebay_account_reports for insert to authenticated
  with check (public.access_check('reports.monthly', 'add') and created_by = (select auth.uid())
    and exists (select 1 from public.ebay_accounts a where a.id = account_id));
create policy reports_edit on public.ebay_account_reports for update to authenticated
  using (public.access_check('reports.monthly', 'edit') and public.access_row_visible('reports', id, created_by, assigned_to, team_id)
    and exists (select 1 from public.ebay_accounts a where a.id = account_id))
  with check (public.access_check('reports.monthly', 'edit') and exists (select 1 from public.ebay_accounts a where a.id = account_id));
create policy reports_delete on public.ebay_account_reports for delete to authenticated
  using (public.access_check('reports.monthly', 'delete') and public.access_row_visible('reports', id, created_by, assigned_to, team_id)
    and exists (select 1 from public.ebay_accounts a where a.id = account_id));

-- ---------------------------------------------------------------- store and report operations
create function public.import_team_stores(p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare item record; added integer := 0; affected integer;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'Import between 1 and 500 stores at a time.' using errcode = '22023';
  end if;
  for item in select * from jsonb_to_recordset(p_rows) as x(id uuid, country text, data jsonb) loop
    perform private.access_require('stores.' || item.country, 'import');
    insert into public.team_stores (id, country, data) values (item.id, item.country, item.data) on conflict (id) do nothing;
    get diagnostics affected = row_count;
    added := added + affected;
  end loop;
  return added;
end;
$$;

create function public.import_ebay_reports(p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare item record; account uuid; added integer := 0; affected integer;
begin
  perform private.access_require('reports.monthly', 'import');
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'Import between 1 and 500 reports at a time.' using errcode = '22023';
  end if;
  for item in select * from jsonb_to_recordset(p_rows) as x(account text, month text, currency text, level text,
    forecast text, sales bigint, costs bigint, cases integer, feedback integer) loop
    select a.id into account from public.ebay_accounts a where lower(a.name) = lower(btrim(item.account))
      and public.access_row_visible('accounts', a.id, a.created_by, a.assigned_to, a.team_id) limit 1;
    if account is null then
      perform private.access_require('reports.accounts', 'add');
      insert into public.ebay_accounts (name) values (btrim(item.account)) returning id into account;
    end if;
    insert into public.ebay_account_reports (account_id, month, currency, level, forecast, sales, costs, cases, feedback)
    values (account, item.month, item.currency, item.level, item.forecast, item.sales, item.costs, item.cases, item.feedback)
    on conflict (account_id, month, currency) do nothing;
    get diagnostics affected = row_count;
    added := added + affected;
  end loop;
  return added;
end;
$$;

create function public.record_export(p_resource text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.access_require(p_resource, 'export');
  perform private.access_write_log('activity', 'Data exported', null, p_resource, null);
end;
$$;
-- Runs as the caller, so the row rules above still decide what is included.
create function public.export_ebay_reports() returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.record_export('reports.monthly');
  return coalesce((select jsonb_agg(jsonb_build_object('account', a.name, 'month', r.month, 'currency', r.currency, 'level', r.level,
      'forecast', r.forecast, 'sales', r.sales, 'costs', r.costs, 'cases', r.cases, 'feedback', r.feedback) order by r.month desc, a.name)
    from public.ebay_account_reports r join public.ebay_accounts a on a.id = r.account_id), '[]');
end;
$$;

-- ---------------------------------------------------------------- research products
create function private.product_status(p_data jsonb) returns text
language sql immutable set search_path = '' as $$
  select case p_data->>'analysis-approval' when 'Approved' then 'approved' when 'Rejected' then 'rejected' else 'pending' end;
$$;

create function private.product_area(p_field text) returns text
language sql immutable set search_path = '' as $$
  select case split_part(p_field, '-', 1) when 'product' then 'research.hunting' when 'competitor' then 'research.competitors'
    when 'supplier' then 'research.sourcing' when 'analysis' then 'research.analysis' end;
$$;

create function private.product_visible(p public.research_products) returns boolean
language sql stable security definer set search_path = '' as $$
  select p.deleted_at is null
    and public.access_row_visible('products', p.id, p.created_by, p.assigned_to, p.team_id)
    and case private.product_status(p.data)
      when 'approved' then public.access_check('research.approved', 'view')
      when 'rejected' then public.access_check('research.rejected', 'view')
      else exists (select 1 from unnest(array['dashboard', 'hunting', 'competitors', 'sourcing', 'analysis', 'pending', 'validation', 'reports']) page
        where public.access_check('research.' || page, 'view')) end;
$$;

-- p_view 'workspace' returns the fields of each area the user can open.
-- The list pages return only the summary they show: name, marketplace and the figures behind price and ROI.
create function private.product_list(p_view text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare areas text[];
begin
  if p_view not in ('workspace', 'pending', 'validation', 'approved', 'rejected', 'reports') or p_view is null then
    raise exception 'Unknown product view.' using errcode = '22023';
  end if;
  if p_view = 'workspace' then perform private.access_require('research', 'view');
  else perform private.access_require('research.' || p_view, 'view'); end if;
  areas := array(select a from unnest(array['research.hunting', 'research.competitors', 'research.sourcing', 'research.analysis']) a
    where public.access_check(a, 'view'));
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'revision', p.revision, 'status', private.product_status(p.data),
      'updated_at', p.updated_at, 'assigned_to', p.assigned_to, 'mine', p.created_by = auth.uid(),
      'added_by', (select coalesce(nullif(u.full_name, ''), a.email) from auth.users a
        left join private.access_users u on u.user_id = a.id where a.id = p.created_by),
      'data', (select coalesce(jsonb_object_agg(f.key, f.value), '{}') from jsonb_each_text(p.data) f
        where f.key in ('product-keyword', 'product-marketplace', 'analysis-approval')
          or private.product_area(f.key) = any (areas)
          or (p_view <> 'workspace' and private.product_area(f.key) = 'research.analysis' and f.key <> 'analysis-supplier')))
      order by p.updated_at desc)
    from public.research_products p
    where private.product_visible(p) and (p_view in ('workspace', 'reports')
      or private.product_status(p.data) = case p_view when 'validation' then 'pending' else p_view end)), '[]');
end;
$$;

create function public.list_research_products(p_view text) returns jsonb
language sql stable security definer set search_path = '' as $$ select private.product_list(p_view); $$;

create function public.export_research_products(p_view text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_view is null or p_view not in ('approved', 'reports') then raise exception 'Unknown product view.' using errcode = '22023'; end if;
  perform public.record_export('research.' || p_view);
  return private.product_list(p_view);
end;
$$;

-- Moving a product between pending, approved and rejected needs its own permission.
create function private.product_require_decision(p_from text, p_to text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_from = p_to then return; end if;
  if p_to = 'pending' and p_from = 'approved' then perform private.access_require('research.validation', 'reject');
  elsif p_to = 'pending' then perform private.access_require('research.validation', 'approve');
  else perform private.access_require('research.validation', case p_to when 'approved' then 'approve' else 'reject' end); end if;
end;
$$;

create function public.save_research_product(p_id uuid, p_revision uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  existing public.research_products;
  is_new boolean;
  merged jsonb;
  field record;
  area text;
  prior text;
  saved public.research_products;
begin
  perform private.access_require('research', 'view');
  if p_id is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text) > 131072 then
    raise exception 'The product could not be read.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(p_data) f where jsonb_typeof(f.value) <> 'string' or length(f.value #>> '{}') > 2048
    or f.key !~ '^(product|competitor-[1-3]|supplier-[1-5]|analysis)-[A-Za-z0-9]{1,30}$') then
    raise exception 'The product contains an unknown or oversized field.' using errcode = '22023';
  end if;
  select * into existing from public.research_products where id = p_id for update;
  is_new := not found;
  if is_new then
    perform private.access_require('research.hunting', 'add');
  else
    if not private.product_visible(existing) then
      raise exception 'This product is not available to you.' using errcode = '42501';
    end if;
    if p_revision is distinct from existing.revision then
      raise exception 'This product has a newer saved version. Reopen it before saving.' using errcode = '40001';
    end if;
  end if;
  merged := coalesce(existing.data, '{}');
  for field in select key, value from jsonb_each_text(p_data) loop
    prior := coalesce(merged->>field.key, '');
    continue when prior = field.value;
    area := private.product_area(field.key);
    if field.key = 'analysis-approval' then
      if field.value not in ('', 'In process', 'Approved', 'Rejected') then
        raise exception 'Unknown product decision.' using errcode = '22023';
      end if;
      perform private.product_require_decision(private.product_status(coalesce(existing.data, '{}')),
        private.product_status(jsonb_build_object('analysis-approval', field.value)));
    elsif not public.access_check(area, 'view') then
      continue; -- The form never received this field, so its blank value is not a change.
    elsif not (public.access_check(area, 'edit') and not (is_new and area = 'research.hunting')
      or public.access_check(area, 'add') and (is_new or area <> 'research.hunting' and not exists (
        select 1 from jsonb_each_text(existing.data) e where private.product_area(e.key) = area
          and e.key <> 'analysis-approval' and e.key <> 'analysis-currency' and btrim(e.value) <> ''))) then
      raise exception 'You do not have permission to change these product details.' using errcode = '42501';
    end if;
    merged := merged || jsonb_build_object(field.key, field.value);
  end loop;
  if length(btrim(coalesce(merged->>'product-keyword', ''))) not between 1 and 180 then
    raise exception 'Enter a product name of up to 180 characters.' using errcode = '22023';
  end if;
  if is_new then
    insert into public.research_products (id, data, created_by) values (p_id, merged, auth.uid()) returning * into saved;
  elsif merged is distinct from existing.data then
    update public.research_products set data = merged, revision = gen_random_uuid(), updated_at = now() where id = p_id returning * into saved;
  else
    saved := existing;
  end if;
  -- Otherwise an approved product's figures could be changed after the decision.
  if not is_new and merged - 'analysis-approval' is distinct from existing.data - 'analysis-approval' and private.product_status(existing.data) <> 'pending'
     and not public.access_check('research.validation', 'approve') then
    raise exception 'This product has been decided. Only someone who can approve products can change it.' using errcode = '42501';
  end if;
  if is_new or merged is distinct from existing.data then
    perform private.access_write_log('activity', case
        when is_new then 'Product added'
        when private.product_status(merged) <> private.product_status(existing.data) then 'Product ' || private.product_status(merged)
        else 'Product updated' end, null, 'research.hunting',
      jsonb_build_object('id', p_id, 'name', merged->>'product-keyword'));
  end if;
  return jsonb_build_object('id', saved.id, 'revision', saved.revision);
end;
$$;

create function public.review_research_product(p_id uuid, p_revision uuid, p_decision text) returns void
language plpgsql security definer set search_path = '' as $$
declare existing public.research_products;
begin
  if p_decision is null or p_decision not in ('Approved', 'Rejected', 'In process') then
    raise exception 'Unknown product decision.' using errcode = '22023';
  end if;
  select * into existing from public.research_products where id = p_id for update;
  if not found or not private.product_visible(existing) then
    raise exception 'This product is not available to you.' using errcode = '42501';
  end if;
  perform private.access_require('research.validation', 'view');
  perform private.product_require_decision(private.product_status(existing.data),
    private.product_status(jsonb_build_object('analysis-approval', p_decision)));
  if p_revision is distinct from existing.revision then
    raise exception 'This product changed. Refresh the list and review it again.' using errcode = '40001';
  end if;
  update public.research_products set data = data || jsonb_build_object('analysis-approval', p_decision),
    revision = gen_random_uuid(), updated_at = now() where id = p_id;
  perform private.access_write_log('activity', 'Product ' || case p_decision when 'In process' then 'returned to pending' else lower(p_decision) end,
    null, 'research.validation', jsonb_build_object('id', p_id, 'name', existing.data->>'product-keyword'));
end;
$$;

-- Hidden rather than erased, so it can be restored and the Google Sheet does not add it back.
create function public.delete_research_product(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare existing public.research_products;
begin
  perform private.access_require('research.hunting', 'delete');
  select * into existing from public.research_products where id = p_id for update;
  if not found or not private.product_visible(existing) then
    raise exception 'This product is not available to you.' using errcode = '42501';
  end if;
  update public.research_products set deleted_at = now() where id = p_id;
  perform private.access_write_log('activity', 'Product deleted', null, 'research.hunting',
    jsonb_build_object('id', p_id, 'name', existing.data->>'product-keyword'));
end;
$$;

create function public.research_last_audit() returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.access_require('research', 'view');
  return (select max(completed_at) from public.research_audit_runs);
end;
$$;

-- The nightly audit skips deleted products. Everything else in it stays as it is.
do $$
begin
  execute replace(pg_get_functiondef('public.run_research_audit()'::regprocedure),
    'from public.research_products', 'from public.research_products where deleted_at is null');
end;
$$;

-- ---------------------------------------------------------------- assigning records
create function private.access_assign_resource(p_type text, p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case p_type
    when 'products' then (select 'research.hunting' from public.research_products p where p.id = p_id and private.product_visible(p))
    when 'stores' then (select 'stores.' || s.country from public.team_stores s
      where s.id = p_id and public.access_row_visible('stores', s.id, s.created_by, s.assigned_to, s.team_id))
    when 'accounts' then (select 'reports.accounts' from public.ebay_accounts a
      where a.id = p_id and public.access_row_visible('accounts', a.id, a.created_by, a.assigned_to, a.team_id)) end;
$$;

create function public.assignable_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.access_resources r where public.access_check(r.key, 'assign') and r.key <> 'admin.users') then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', u.user_id, 'name', coalesce(nullif(u.full_name, ''), a.email)) order by a.email)
    from private.access_users u join auth.users a on a.id = u.user_id where u.status = 'active'), '[]');
end;
$$;

create function public.assign_record(p_type text, p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare resource text := private.access_assign_resource(p_type, p_id);
begin
  if resource is null then raise exception 'This record is not available to you.' using errcode = '42501'; end if;
  perform private.access_require(resource, 'assign');
  if p_user is not null and not exists (select 1 from private.access_users where user_id = p_user and status = 'active') then
    raise exception 'Choose an active user.' using errcode = '22023';
  end if;
  case p_type
    when 'products' then update public.research_products set assigned_to = p_user where id = p_id;
    when 'stores' then update public.team_stores set assigned_to = p_user where id = p_id;
    when 'accounts' then update public.ebay_accounts set assigned_to = p_user where id = p_id;
  end case;
  perform private.access_write_log('activity', case when p_user is null then 'Record unassigned' else 'Record assigned' end,
    p_user, resource, jsonb_build_object('id', p_id));
end;
$$;

-- Records an admin can choose from when giving access to selected items.
create function public.admin_data_options(p_type text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.access_require('admin.data', 'view');
  return coalesce(case p_type
    when 'products' then (select jsonb_agg(jsonb_build_object('id', id, 'label', data->>'product-keyword') order by data->>'product-keyword')
      from public.research_products p where private.product_visible(p))
    when 'stores' then (select jsonb_agg(jsonb_build_object('id', id, 'label', coalesce(data->>'name', data->>'username', id::text) || ' · ' || country) order by country, data->>'name')
      from public.team_stores where public.access_check('stores.' || country, 'view') and public.access_row_visible('stores', id, created_by, assigned_to, team_id))
    when 'accounts' then (select jsonb_agg(jsonb_build_object('id', id, 'label', name) order by name)
      from public.ebay_accounts where public.access_check('reports.accounts', 'view') and public.access_row_visible('accounts', id, created_by, assigned_to, team_id))
    when 'reports' then (select jsonb_agg(jsonb_build_object('id', r.id, 'label', a.name || ' · ' || r.month || ' · ' || r.currency) order by r.month desc, a.name)
      from public.ebay_account_reports r join public.ebay_accounts a on a.id = r.account_id
      where public.access_check('reports.monthly', 'view') and public.access_row_visible('reports', r.id, r.created_by, r.assigned_to, r.team_id)
        and public.access_row_visible('accounts', a.id, a.created_by, a.assigned_to, a.team_id)) end, '[]');
end;
$$;

-- ---------------------------------------------------------------- who may call what
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as name, n.nspname, p.prorettype from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'private' and (p.proname like 'access\_%' or p.proname like 'product\_%'))
      or (n.nspname = 'public' and (p.proname like 'admin\_%' or p.proname in ('access_check', 'access_row_visible', 'my_access', 'record_sign_in',
        'import_team_stores', 'import_ebay_reports', 'record_export', 'export_ebay_reports', 'list_research_products', 'export_research_products',
        'save_research_product', 'review_research_product', 'delete_research_product', 'research_last_audit', 'assignable_users', 'assign_record'))) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.name);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.name); end if;
  end loop;
end;
$$;
-- The old approval functions are replaced by the Admin Panel.
revoke execute on function public.set_store_team_access(uuid, text), public.list_store_team_accounts(), public.is_store_team_admin() from authenticated;

-- Used only by the sheet sync, which runs with the service role.
revoke all on function public.acquire_research_sync(uuid), public.release_research_sync(uuid) from public, anon, authenticated;
grant execute on function public.acquire_research_sync(uuid), public.release_research_sync(uuid) to service_role;

-- ---------------------------------------------------------------- modules and pages
insert into private.access_resources (key, parent, kind, label, description, route, actions, enabled, position) values
('research', null, 'module', 'Stock Product Research', 'Find, compare, validate and approve stock products.', 'stock-product-research.html', '{view}', true, 10),
('research.dashboard', 'research', 'page', 'Dashboard', 'Progress of the products you can see.', 'stock-product-research.html', '{view}', true, 11),
('research.hunting', 'research', 'page', 'Product Hunting', 'Submit products with screening and demand details.', 'product-hunting.html', '{view,add,edit,delete,assign}', true, 12),
('research.competitors', 'research', 'page', 'Competitor Research', 'Compare competing eBay listings.', 'product-hunting.html?stage=competitors', '{view,add,edit}', true, 13),
('research.sourcing', 'research', 'page', 'Product Sourcing', 'Supplier quotes and shipping times.', 'product-hunting.html?stage=sourcing', '{view,add,edit}', true, 14),
('research.analysis', 'research', 'page', 'Final Analysis', 'Costs, profit and ROI.', 'product-hunting.html?stage=analysis', '{view,add,edit}', true, 15),
('research.pending', 'research', 'page', 'Pending Products', 'Products waiting for a decision.', 'research-products.html?view=pending', '{view}', true, 16),
('research.validation', 'research', 'page', 'Product Validation', 'Approve or reject pending products.', 'research-products.html?view=validation', '{view,approve,reject}', true, 17),
('research.approved', 'research', 'page', 'Approved Products', 'Approved stock products by marketplace.', 'approved-products.html', '{view,export}', true, 18),
('research.rejected', 'research', 'page', 'Rejected Products', 'Products that were turned down.', 'research-products.html?view=rejected', '{view}', true, 19),
('research.reports', 'research', 'page', 'Research Reports', 'Totals by marketplace and status.', 'research-products.html?view=reports', '{view,export}', true, 20),
('research.ebay-search', 'research', 'page', 'eBay Product Search', 'Search live eBay listings.', 'ebay-product-search.html', '{view}', true, 21),
('research.sheets', 'research', 'page', 'Google Sheets', 'Sync research with the spreadsheet.', 'stock-product-research.html#google-sheets', '{view,manage}', true, 22),
('research.calculator', 'research', 'page', 'Cost Calculator', 'Not built yet.', 'stock-product-research.html#cost-calculator', '{view}', true, 23),
('research.investment', 'research', 'page', 'Investment', 'Not built yet.', 'stock-product-research.html#investment', '{view}', true, 24),
('research.criteria', 'research', 'page', 'Criteria Settings', 'Not built yet.', 'stock-product-research.html#criteria-settings', '{view}', true, 25),
('stores', null, 'module', 'eBay Store Data', 'Saved eBay sellers, their listings and delivery times.', 'ebay-store-data.html', '{view}', true, 30),
('stores.uk', 'stores', 'page', 'UK Stores', '', 'ebay-store-data-uk.html', '{view,add,edit,delete,import,assign}', true, 31),
('stores.usa', 'stores', 'page', 'USA Stores', '', 'ebay-store-data-usa.html', '{view,add,edit,delete,import,assign}', true, 32),
('stores.germany', 'stores', 'page', 'Germany Stores', '', 'ebay-store-data-germany.html', '{view,add,edit,delete,import,assign}', true, 33),
('stores.australia', 'stores', 'page', 'Australia Stores', '', 'ebay-store-data-australia.html', '{view,add,edit,delete,import,assign}', true, 34),
('reports', null, 'module', 'eBay Reports', 'Sales, profit and seller health for each eBay account.', null, '{view}', true, 40),
('reports.monthly', 'reports', 'page', 'Account Reports', 'Monthly figures for each account.', 'ebay-reports.html', '{view,add,edit,delete,import,export}', true, 41),
('reports.accounts', 'reports', 'feature', 'eBay Accounts', 'The list of accounts that reports belong to.', null, '{view,add,edit,delete,assign}', true, 42),
('listings', null, 'module', 'Listing Management', 'Planned module.', null, '{view}', false, 50),
('sourcing', null, 'module', 'Product Sourcing', 'Planned module.', null, '{view}', false, 60),
('accounts', null, 'module', 'Account Management', 'Planned module.', null, '{view}', false, 70),
('admin', null, 'module', 'Admin Panel', 'Users, roles and permissions.', 'admin-panel.html', '{view}', true, 90),
('admin.users', 'admin', 'page', 'User Management', 'Approve, edit and remove team members.', 'admin-panel.html#users', '{view,add,edit,delete,approve,reject,assign,manage}', true, 91),
('admin.roles', 'admin', 'page', 'Role Management', 'Reusable sets of permissions.', 'admin-panel.html#roles', '{view,add,edit,delete}', true, 92),
('admin.permissions', 'admin', 'page', 'User Permissions', 'Permissions for one person.', 'admin-panel.html#permissions', '{view,edit}', true, 93),
('admin.data', 'admin', 'page', 'Data Access', 'Which records each person can see.', 'admin-panel.html#data', '{view,edit}', true, 94),
('admin.activity', 'admin', 'page', 'Activity Log', 'What people did.', 'admin-panel.html#activity', '{view}', true, 95),
('admin.audit', 'admin', 'page', 'Permission History', 'Every access change.', 'admin-panel.html#audit', '{view}', true, 96);

-- ---------------------------------------------------------------- existing people keep the access they have today
insert into private.access_users (user_id, user_type, status)
select user_id, 'super_admin', 'active' from private.store_team_admins;
do $$
begin
  if not exists (select 1 from private.access_users where user_type = 'super_admin') then
    raise exception 'No existing admin was found to become the first Super Admin.';
  end if;
end;
$$;

with role as (
  insert into private.access_roles (name, description) values ('Store Data member', 'The store access that team members had before roles were added.') returning id
)
insert into private.access_role_grants (role_id, resource, action)
select role.id, r.key, a from role, private.access_resources r cross join unnest(r.actions) a
where (r.key = 'stores' or r.parent = 'stores') and a in ('view', 'add', 'edit', 'import');

insert into private.access_users (user_id, user_type, status, role_id)
select user_id, 'member', 'active', (select id from private.access_roles where name = 'Store Data member')
from public.store_team_members on conflict (user_id) do nothing;
insert into private.access_user_scopes (user_id, data_type, scope)
select user_id, 'stores', 'all' from private.access_users where user_type = 'member';
insert into private.access_users (user_id, user_type, status)
select user_id, 'member', status from private.store_team_decisions on conflict (user_id) do nothing;

insert into private.access_log (category, event, details)
values ('permission', 'Access control installed', jsonb_build_object('users', (select count(*) from private.access_users)));

commit;
