(() => {
  const site = window.siteAccess;
  const { rpc, can } = site;
  const me = site.current.user;
  const isSuper = me.type === 'super_admin';
  const view = document.querySelector('#admin-view');
  const message = document.querySelector('#admin-message');
  const dialog = document.querySelector('#admin-dialog');
  const actionNames = ['view', 'add', 'edit', 'delete', 'approve', 'reject', 'import', 'export', 'download', 'assign', 'manage'];
  const typeNames = { super_admin: 'Super Admin', admin: 'Admin', member: 'Team member' };
  const scopeNames = {
    none: 'Nothing', own: 'Only records they added', assigned: 'Records they added or were assigned',
    team: 'Their team’s records', selected: 'Selected records', all: 'All records'
  };
  const dataNames = { products: 'Research products', stores: 'eBay stores', accounts: 'eBay accounts', reports: 'eBay account reports' };
  const sections = {
    users: ['User Management', 'Approve, edit, suspend and remove team members.', () => can('admin.users'), renderUsers],
    admins: ['Admin Management', 'Only a Super Admin can add, change or remove admins.', () => isSuper, renderUsers],
    roles: ['Role Management', 'A role is a reusable set of permissions. Changing it updates everyone who has it.', () => can('admin.roles'), renderRoles],
    modules: ['Module Management', 'Register modules, pages and features. Nobody can use a new one until it is granted.', () => isSuper, renderModules],
    permissions: ['User Permissions', 'Choose exactly what one person can open and do.', () => can('admin.permissions'), renderPermissions],
    data: ['Data Access', 'Choose which records one person can see inside the pages they can open.', () => can('admin.data'), renderData],
    activity: ['Activity Log', 'Sign-ins, and records added, changed, exported or deleted.', () => can('admin.activity'), renderLog],
    audit: ['Permission History', 'Every change to people, roles, permissions and modules. Entries cannot be edited.', () => can('admin.audit'), renderLog]
  };
  let state;
  let section;
  let dirty = false;
  let chosenUser = '';

  // Small element builder. Text is always added as text, never as HTML.
  function el(tag, properties = {}, ...children) {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(properties)) {
      if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
      else if (name in element) element[name] = value;
      else element.setAttribute(name, value);
    }
    element.append(...children.flat().filter(child => child != null));
    return element;
  }
  const button = (label, onclick, primary) =>
    el('button', { type: 'button', className: 'tool-link' + (primary ? ' tool-link-primary' : ''), onclick }, label);
  const field = (label, input) => el('label', {}, label, input);
  function select(options, value, properties = {}) {
    const input = el('select', properties, options.map(([id, label]) => new Option(label, id)));
    input.value = value ?? '';
    return input;
  }
  function table(headings, rows, empty) {
    if (!rows.length) return el('p', { className: 'portal-note' }, empty);
    return el('div', { className: 'admin-scroll', tabIndex: 0 }, el('table', { className: 'admin-table' },
      el('thead', {}, el('tr', {}, headings.map(heading => el('th', { scope: 'col' }, heading)))), el('tbody', {}, rows)));
  }
  const personName = user => user.name || user.email;
  const formatTime = value => value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Never';
  const resourceLabel = key => {
    const names = [];
    for (let entry = state.resources.find(item => item.key === key); entry; entry = state.resources.find(item => item.key === entry.parent)) names.unshift(entry.label);
    return names.join(' › ') || key;
  };
  const grantLabel = grant => { const [key, action] = grant.split(':'); return resourceLabel(key) + ': ' + action; };

  function say(text, error = false) {
    message.textContent = text;
    message.classList.toggle('is-error', error);
  }
  const mayLeave = () => !dirty || window.confirm('Discard the changes you have not saved?');

  async function run(work, done) {
    say('');
    try {
      await work();
      state = await rpc('admin_state');
      dirty = false;
      draw();
      say(done);
      return true;
    } catch (error) {
      say(error.message, true);
      return false;
    }
  }

  function openForm(title, fields, submitLabel, onSubmit) {
    const error = el('p', { className: 'admin-error', role: 'alert' });
    const submit = el('button', { className: 'tool-link tool-link-primary' }, submitLabel);
    const form = el('form', {
      onsubmit: async event => {
        event.preventDefault();
        submit.disabled = true;
        error.textContent = '';
        try {
          const done = await onSubmit(form);
          state = await rpc('admin_state');
          dialog.close();
          draw();
          say(done);
        } catch (problem) {
          error.textContent = problem.message;
        } finally {
          submit.disabled = false;
        }
      }
    }, el('h2', { id: 'admin-dialog-title' }, title), el('div', { className: 'admin-fields' }, fields), error,
    el('div', { className: 'admin-dialog-actions' }, button('Cancel', () => dialog.close()), submit));
    dialog.replaceChildren(form);
    dialog.showModal();
  }

  // ------------------------------------------------------------------ people
  const roleOptions = () => [['', 'No role'], ...state.roles.map(role => [role.id, role.name])];
  const teamOptions = () => [['', 'No team'], ...state.teams.map(team => [team.id, team.name])];
  const saveUser = user => rpc('admin_save_user', {
    p_user: user.id, p_name: user.name, p_type: user.type, p_status: user.status, p_role: user.role || null, p_team: user.team || null
  });
  const typeField = value => isSuper ? field('User type', select(Object.entries(typeNames), value, { name: 'type' })) : null;

  function editUser(user, approving) {
    const known = !['pending', 'rejected', 'removed'].includes(user.status);
    openForm(approving ? 'Approve ' + user.email : 'Edit ' + user.email, [
      field('Name', el('input', { name: 'name', value: user.name, maxLength: 120 })),
      typeField(user.type),
      known ? field('Status', select([['active', 'Active'], ['inactive', 'Inactive'], ['suspended', 'Suspended']], user.status, { name: 'status' })) : null,
      field('Role', select(roleOptions(), user.role, { name: 'role', disabled: !can('admin.users', 'assign') })),
      field('Team', select(teamOptions(), user.team, { name: 'team', disabled: !can('admin.users', 'assign') }))
    ], approving ? 'Approve' : 'Save', async form => {
      const values = form.elements;
      await saveUser({ id: user.id, name: values.name.value, type: values.type?.value ?? user.type,
        status: values.status?.value ?? 'active', role: values.role.value, team: values.team.value });
      return personName(user) + (approving ? ' was approved.' : ' was updated.');
    });
  }

  function invite(type) {
    openForm(type === 'admin' ? 'Add admin' : 'Add team member', [
      field('Email', el('input', { name: 'email', type: 'email', required: true, maxLength: 254 })),
      field('Name', el('input', { name: 'name', maxLength: 120 })),
      typeField(type),
      field('Role', select(roleOptions(), '', { name: 'role', disabled: !can('admin.users', 'assign') })),
      field('Team', select(teamOptions(), '', { name: 'team', disabled: !can('admin.users', 'assign') })),
      el('p', { className: 'portal-note' }, 'They will get an email with a link to choose their password.')
    ], 'Send invitation', async form => {
      const values = form.elements;
      await site.serverFunction('team-admin', { action: 'invite', email: values.email.value, name: values.name.value,
        type: values.type?.value ?? 'member', role: values.role.value || null, team: values.team.value || null });
      return 'Invitation sent to ' + values.email.value + '.';
    });
  }

  function manageTeams() {
    const existing = select([['', 'New team'], ...state.teams.map(team => [team.id, team.name])], '', { name: 'team' });
    const name = el('input', { name: 'name', required: true, maxLength: 80 });
    existing.addEventListener('change', () => { name.value = existing.value ? existing.selectedOptions[0].text : ''; });
    openForm('Teams', [field('Team', existing), field('Team name', name)], 'Save team', async () => {
      await rpc('admin_save_team', { p_id: existing.value || null, p_name: name.value });
      return 'Team saved.';
    });
  }

  function userActions(user) {
    if (!user.manageable) return el('small', {}, user.id === state.me ? 'You' : 'Managed by a Super Admin');
    const actions = [];
    const add = (allowed, label, work) => { if (allowed) actions.push(el('button', { type: 'button', onclick: work }, label)); };
    const known = !['pending', 'rejected', 'removed'].includes(user.status);
    if (known) {
      add(can('admin.users', 'edit'), 'Edit', () => editUser(user));
      add(can('admin.permissions') && user.type !== 'super_admin', 'Permissions', () => { chosenUser = user.id; location.hash = 'permissions'; });
      add(can('admin.data') && user.type !== 'super_admin', 'Data access', () => { chosenUser = user.id; location.hash = 'data'; });
      add(can('admin.users', 'edit') && user.status === 'active', 'Suspend', () =>
        run(() => saveUser({ ...user, status: 'suspended' }), personName(user) + ' was suspended.'));
      add(can('admin.users', 'edit') && user.status !== 'active', 'Activate', () =>
        run(() => saveUser({ ...user, status: 'active' }), personName(user) + ' is active again.'));
      add(can('admin.users', 'delete'), 'Remove', () => {
        if (window.confirm('Remove ' + personName(user) + '? They lose all access now. Their records are kept.')) {
          run(() => saveUser({ ...user, status: 'removed' }), personName(user) + ' was removed.');
        }
      });
    } else {
      add(user.confirmed && can('admin.users', 'approve'), user.status === 'pending' ? 'Approve' : 'Approve again', () => editUser(user, true));
      add(user.status === 'pending' && can('admin.users', 'reject'), 'Reject', () =>
        run(() => saveUser({ ...user, status: 'rejected' }), personName(user) + ' was rejected.'));
      if (!user.confirmed) actions.push(el('small', {}, 'Waiting for email confirmation'));
    }
    return el('div', { className: 'admin-row-actions' }, actions);
  }

  function renderUsers() {
    const admins = section === 'admins';
    const people = state.users.filter(user => (user.type !== 'member') === admins);
    const search = el('input', { type: 'search', placeholder: 'Name or email' });
    const status = select([['', 'All statuses'], ...['pending', 'active', 'inactive', 'suspended', 'rejected', 'removed']
      .map(value => [value, value[0].toUpperCase() + value.slice(1)])], '');
    const results = el('div');
    const show = () => {
      const text = search.value.trim().toLowerCase();
      const rows = people.filter(user => (!status.value || user.status === status.value) && (user.name + ' ' + user.email).toLowerCase().includes(text))
        .sort((a, b) => (b.status === 'pending') - (a.status === 'pending'))
        .map(user => el('tr', {},
          el('th', { scope: 'row' }, personName(user), user.name ? el('small', {}, user.email) : null),
          el('td', {}, el('span', { className: 'admin-status', 'data-status': user.status }, user.status)),
          el('td', {}, admins ? typeNames[user.type] : state.roles.find(role => role.id === user.role)?.name ?? '—'),
          el('td', {}, state.teams.find(team => team.id === user.team)?.name ?? '—'),
          el('td', {}, formatTime(user.last_sign_in)), el('td', {}, userActions(user))));
      results.replaceChildren(table(['Person', 'Status', admins ? 'Type' : 'Role', 'Team', 'Last sign-in', 'Actions'], rows, 'No one matches.'));
    };
    search.addEventListener('input', show);
    status.addEventListener('change', show);
    show();
    view.replaceChildren(el('div', { className: 'admin-toolbar' }, field('Search', search), field('Status', status),
      el('span', { className: 'admin-spacer' }),
      can('admin.users', 'manage') && !admins ? button('Teams', manageTeams) : null,
      can('admin.users', 'add') ? button(admins ? 'Add admin' : 'Add team member', () => invite(admins ? 'admin' : 'member'), true) : null), results);
  }

  // ------------------------------------------------------------------ permission checkboxes
  function permissionGrid(grants, { includeAdmin, editable }) {
    const chosen = new Set(grants);
    const boxes = new Map();
    const resources = state.resources.filter(entry => includeAdmin || entry.key.split('.')[0] !== 'admin');
    const parents = key => { const parts = key.split('.'); return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('.')); };
    const unlocked = grant => editable && (isSuper || (!grant.startsWith('admin') && can(...grant.split(':'))));
    const set = (grant, on) => {
      if (!boxes.has(grant) || !unlocked(grant)) return;
      if (on) chosen.add(grant); else chosen.delete(grant);
    };
    function change(grant, on) {
      const [key, action] = grant.split(':');
      set(grant, on);
      // Nothing works without "view" on the page and on everything above it.
      if (on) [key, ...parents(key)].forEach(entry => set(entry + ':view', true));
      else if (action === 'view') for (const other of boxes.keys()) {
        if (other.startsWith(key + ':') || other.startsWith(key + '.')) set(other, false);
      }
    }
    const sync = () => {
      boxes.forEach((box, grant) => { box.checked = chosen.has(grant); });
      counters.forEach(update => update());
    };
    const touched = () => { dirty = true; sync(); };
    const all = (prefix, on) => {
      for (const grant of boxes.keys()) if (!prefix || grant.startsWith(prefix + ':') || grant.startsWith(prefix + '.')) set(grant, on);
      touched();
    };
    const counters = [];
    const root = el('div', {}, resources.filter(entry => !entry.parent).map((module, index) => {
      const rows = resources.filter(entry => entry.key === module.key || entry.key.startsWith(module.key + '.'));
      const actions = actionNames.filter(action => rows.some(row => row.actions.includes(action)));
      const count = el('small');
      const total = rows.reduce((sum, row) => sum + row.actions.length, 0);
      counters.push(() => {
        const used = [...boxes.keys()].filter(grant => chosen.has(grant) && (grant.startsWith(module.key + ':') || grant.startsWith(module.key + '.'))).length;
        count.textContent = used + ' of ' + total + ' allowed' + (module.enabled ? '' : ' · module is off');
      });
      const body = rows.map(row => el('tr', {},
        el('th', { scope: 'row' }, row === module ? 'Open this module' : row.label, row.description && row !== module ? el('small', {}, row.description) : null),
        actions.map(action => {
          if (!row.actions.includes(action)) return el('td', {}, '');
          const grant = row.key + ':' + action;
          const box = el('input', { type: 'checkbox', disabled: !unlocked(grant), 'aria-label': row.label + ': ' + action,
            onchange: event => { change(grant, event.target.checked); touched(); } });
          boxes.set(grant, box);
          return el('td', {}, box);
        })));
      return el('details', { className: 'admin-module', open: index === 0 }, el('summary', {}, module.label, count),
        editable ? el('div', { className: 'admin-module-tools' }, el('button', { type: 'button', onclick: () => all(module.key, true) }, 'Select all'),
          el('button', { type: 'button', onclick: () => all(module.key, false) }, 'Deselect all')) : null,
        el('div', { className: 'admin-scroll' }, el('table', { className: 'admin-table admin-grid' },
          el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Page or feature'), actions.map(action => el('th', { scope: 'col' }, action[0].toUpperCase() + action.slice(1))))),
          el('tbody', {}, body))));
    }));
    sync();
    return { root, all, values: () => [...chosen] };
  }

  function saveBar(grid, save) {
    return el('div', { className: 'admin-save' }, button('Save Changes', save, true),
      button('Reset', () => { if (mayLeave()) { dirty = false; draw(); say('Changes discarded.'); } }),
      button('Select All', () => grid.all('', true)), button('Deselect All', () => grid.all('', false)));
  }

  function personPicker(render) {
    const people = state.users.filter(user => user.manageable && user.type !== 'super_admin' && !['pending', 'rejected', 'removed'].includes(user.status));
    if (!people.some(user => user.id === chosenUser)) chosenUser = '';
    const picker = select([['', 'Choose a person'], ...people.map(user => [user.id, personName(user) + ' · ' + typeNames[user.type]])], chosenUser);
    picker.addEventListener('change', () => {
      if (!mayLeave()) { picker.value = chosenUser; return; }
      dirty = false;
      chosenUser = picker.value;
      say('');
      draw();
    });
    const user = people.find(person => person.id === chosenUser);
    view.replaceChildren(el('div', { className: 'admin-toolbar' }, field('Person', picker)),
      ...(user ? render(user) : [el('p', { className: 'portal-note' }, people.length ? 'Choose a person to see their access.' : 'Approve or add someone first.')]));
  }

  function renderPermissions() {
    personPicker(user => {
      const editable = can('admin.permissions', 'edit');
      const grid = permissionGrid(user.grants, { includeAdmin: isSuper && user.type === 'admin', editable });
      const role = state.roles.find(entry => entry.id === user.role);
      return [el('p', { className: 'portal-note' }, role
        ? 'Starts from the “' + role.name + '” role. Anything you change here applies only to this person.'
        : 'This person has no role, so only the boxes ticked here are allowed.'), grid.root,
      editable ? saveBar(grid, () => run(() => rpc('admin_save_permissions', { p_user: user.id, p_grants: grid.values() }),
        'Permissions saved for ' + personName(user) + '. They apply immediately.')) : null].filter(Boolean);
    });
  }

  // ------------------------------------------------------------------ data access
  function renderData() {
    personPicker(user => {
      const editable = can('admin.data', 'edit');
      const save = button('Save Changes', () => run(async () => {
        for (const card of cards) {
          if (card.changed) await rpc('admin_save_scope', { p_user: user.id, p_type: card.type, p_scope: card.scope.value, p_items: card.items() });
        }
      }, 'Data access saved for ' + personName(user) + '. It applies immediately.'), true);
      const cards = Object.entries(dataNames).map(([type, label]) => {
        const current = user.scopes[type] ?? { scope: 'own', items: [] };
        const scope = select(Object.entries(scopeNames), current.scope, { disabled: !editable });
        const list = el('div', { className: 'admin-options' });
        const card = { type, scope, changed: false, ready: true, root: el('div', { className: 'admin-panel-card' }, field(label, scope), list),
          // Records chosen by someone else that are not in this list stay chosen.
          items: () => [...list.querySelectorAll('input:checked')].map(box => box.value).concat(card.unlisted), unlisted: [] };
        const touch = () => { card.changed = dirty = true; };
        const showItems = async () => {
          list.replaceChildren();
          card.ready = scope.value !== 'selected';
          update();
          if (card.ready) return;
          list.textContent = 'Loading…';
          try {
            const options = await rpc('admin_data_options', { p_type: type });
            if (scope.value !== 'selected') return;
            card.unlisted = current.items.filter(id => !options.some(option => option.id === id));
            list.replaceChildren(...(options.length ? options.map(option => el('label', { className: 'admin-check' },
              el('input', { type: 'checkbox', value: option.id, checked: current.items.includes(option.id), disabled: !editable }), option.label))
              : ['There are no records to choose from yet.']));
            card.ready = true;
          } catch (error) {
            list.textContent = 'The records could not be loaded. ' + error.message;
          }
          update();
        };
        scope.addEventListener('change', () => { touch(); showItems(); });
        list.addEventListener('change', touch);
        card.start = showItems;
        return card;
      });
      function update() { save.disabled = cards.some(card => !card.ready); }
      cards.forEach(card => card.start());
      return [...cards.map(card => card.root), ...(editable ? [el('div', { className: 'admin-save' }, save,
        button('Reset', () => { if (mayLeave()) { dirty = false; draw(); say('Changes discarded.'); } }))] : [])];
    });
  }

  // ------------------------------------------------------------------ roles
  function renderRoles() {
    view.replaceChildren(el('div', { className: 'admin-toolbar' }, el('span', { className: 'admin-spacer' }),
      can('admin.roles', 'add') ? button('Create role', () => editRole({ name: '', description: '', grants: [] }), true) : null),
    table(['Role', 'People', 'Permissions', 'Actions'], state.roles.map(role => el('tr', {},
      el('th', { scope: 'row' }, role.name, role.description ? el('small', {}, role.description) : null),
      el('td', {}, String(role.users)), el('td', {}, String(role.grants.length)),
      el('td', {}, el('div', { className: 'admin-row-actions' },
        el('button', { type: 'button', onclick: () => editRole(role) }, can('admin.roles', 'edit') ? 'Edit' : 'View'),
        can('admin.roles', 'add') ? el('button', { type: 'button', onclick: () => editRole({ ...role, id: undefined, name: role.name + ' copy' }) }, 'Copy') : null,
        can('admin.roles', 'delete') ? el('button', { type: 'button', onclick: () => {
          if (window.confirm('Delete the “' + role.name + '” role?')) run(() => rpc('admin_delete_role', { p_id: role.id }), 'Role deleted.');
        } }, 'Delete') : null)))), 'No roles yet.'));
  }

  function editRole(role) {
    say('');
    const editable = can('admin.roles', role.id ? 'edit' : 'add');
    const name = el('input', { value: role.name, maxLength: 80, disabled: !editable, oninput: () => { dirty = true; } });
    const description = el('input', { value: role.description, maxLength: 300, disabled: !editable, oninput: () => { dirty = true; } });
    const grid = permissionGrid(role.grants, { includeAdmin: isSuper, editable });
    const back = () => { if (mayLeave()) { dirty = false; draw(); } };
    view.replaceChildren(el('div', { className: 'admin-toolbar' }, button('← All roles', back), field('Role name', name), field('Description', description)), grid.root,
      ...(editable ? [saveBar(grid, () => run(() => rpc('admin_save_role', {
        p_id: role.id ?? null, p_name: name.value, p_description: description.value, p_grants: grid.values()
      }), 'Role saved.'))] : []));
  }

  // ------------------------------------------------------------------ modules
  function renderModules() {
    const rows = [...state.resources].filter(entry => entry.key.split('.')[0] !== 'admin').sort((a, b) => {
      const order = entry => state.resources.find(item => item.key === entry.key.split('.')[0]).position;
      return order(a) - order(b) || a.key.split('.')[0].localeCompare(b.key.split('.')[0]) || Number(Boolean(a.parent)) - Number(Boolean(b.parent)) || a.position - b.position;
    });
    const save = (entry, done) => run(() => saveResource(entry), done);
    view.replaceChildren(el('div', { className: 'admin-toolbar' }, el('span', { className: 'admin-spacer' }), button('Register module or page', () => editResource(), true)),
      table(['Name', 'Type', 'Page address', 'Actions available', 'State', ''], rows.map(entry => el('tr', {},
        el('th', { scope: 'row' }, (entry.parent ? '— ' : '') + entry.label, el('small', {}, entry.key)),
        el('td', {}, entry.kind), el('td', {}, entry.route ?? '—'), el('td', {}, entry.actions.join(', ')),
        el('td', {}, el('span', { className: 'admin-status', 'data-status': entry.enabled ? 'active' : 'inactive' }, entry.enabled ? 'on' : 'off')),
        el('td', {}, el('div', { className: 'admin-row-actions' }, el('button', { type: 'button', onclick: () => editResource(entry) }, 'Edit'),
          el('button', { type: 'button', onclick: () => save({ ...entry, enabled: !entry.enabled }, entry.label + (entry.enabled ? ' is off for everyone except Super Admins.' : ' is on.')) },
            entry.enabled ? 'Turn off' : 'Turn on'))))), ''));
  }

  const saveResource = entry => rpc('admin_save_resource', {
    p_key: entry.key, p_parent: entry.parent || null, p_kind: entry.kind, p_label: entry.label, p_description: entry.description,
    p_route: entry.route || null, p_actions: entry.actions, p_enabled: entry.enabled, p_position: entry.position
  });

  function editResource(entry) {
    const parent = select([['', 'None (this is a new module)'], ...state.resources.filter(item => item.key.split('.')[0] !== 'admin').map(item => [item.key, resourceLabel(item.key)])],
      entry?.parent, { name: 'parent', disabled: Boolean(entry) });
    const boxes = actionNames.map(action => el('label', { className: 'admin-check' },
      el('input', { type: 'checkbox', name: 'actions', value: action, checked: action === 'view' || Boolean(entry?.actions.includes(action)), disabled: action === 'view' }), action));
    openForm(entry ? 'Edit ' + entry.label : 'Register module or page', [
      field('Name', el('input', { name: 'label', value: entry?.label ?? '', required: true, maxLength: 80 })),
      field('Belongs to', parent),
      entry ? null : field('Type', select([['page', 'Page'], ['feature', 'Feature or tab']], 'page', { name: 'kind' })),
      field('Description', el('input', { name: 'description', value: entry?.description ?? '', maxLength: 300 })),
      field('Page address (optional)', el('input', { name: 'route', value: entry?.route ?? '', placeholder: 'listing-management.html' })),
      field('Order', el('input', { name: 'position', type: 'number', step: 1, min: 0, max: 9999, required: true, value: entry?.position ?? 100 })),
      el('fieldset', {}, el('legend', {}, 'Actions that can be permitted'), boxes)
    ], 'Save', async form => {
      const values = form.elements;
      const slug = values.label.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const key = entry?.key ?? (parent.value ? parent.value + '.' : '') + slug;
      if (!entry && state.resources.some(item => item.key === key)) throw new Error('Something with this name is already registered here.');
      await saveResource({
        key, parent: entry ? entry.parent : parent.value, kind: entry?.kind ?? (parent.value ? values.kind.value : 'module'), label: values.label.value,
        description: values.description.value, route: values.route.value, position: Number(values.position.value), enabled: entry?.enabled ?? true,
        actions: [...form.querySelectorAll('[name=actions]:checked')].map(box => box.value)
      });
      return entry ? 'Saved.' : 'Registered. Nobody can use it until you grant it in a role or to a person.';
    });
  }

  // ------------------------------------------------------------------ history
  function logDetails(entry) {
    const { granted = [], revoked = [], before, after, ...other } = entry.details;
    const lines = [...granted.map(grant => 'Allowed ' + grantLabel(grant)), ...revoked.map(grant => 'Removed ' + grantLabel(grant))];
    const format = value => value == null || value === '' ? 'none' : Array.isArray(value) ? (value.every(item => actionNames.includes(item)) && value.length ? value.join(', ') : value.length + ' chosen')
      : value === true ? 'on' : value === false ? 'off' : String(value);
    for (const key of Object.keys(after ?? {})) {
      if (JSON.stringify(before?.[key] || null) !== JSON.stringify(after[key] || null)) lines.push(key + ': ' + format(before?.[key]) + ' → ' + format(after[key]));
    }
    if (other.name) lines.unshift(other.name);
    if (other.role) lines.unshift('Role: ' + other.role);
    if (other.team) lines.unshift('Team: ' + other.team);
    if (other.data) lines.unshift(dataNames[other.data]);
    if (!lines.length) return '—';
    const list = items => el('ul', { className: 'admin-changes' }, items.map(line => el('li', {}, line)));
    return lines.length <= 4 ? list(lines) : el('details', {}, el('summary', {}, lines.length + ' changes'), list(lines));
  }

  function renderLog() {
    const category = section === 'activity' ? 'activity' : 'permission';
    const picker = select([['', 'Everyone'], ...state.users.map(user => [user.id, personName(user)])], '');
    const results = el('div');
    const body = [];
    const more = button('Show older entries', () => load());
    const requested = section;
    let last = null;
    async function load() {
      more.disabled = true;
      try {
        const entries = await rpc('admin_log', { p_category: category, p_before: last, p_user: picker.value || null });
        if (section !== requested) return;
        last = entries.at(-1)?.id ?? last;
        body.push(...entries.map(entry => el('tr', {}, el('td', {}, formatTime(entry.at)), el('td', {}, entry.actor_email ?? 'System'),
          el('th', { scope: 'row' }, entry.event, entry.resource ? el('small', {}, resourceLabel(entry.resource)) : null),
          el('td', {}, entry.target_email ?? '—'), el('td', {}, logDetails(entry)))));
        results.replaceChildren(table(['When', 'Who', 'What', 'Person affected', 'Details'], body, 'Nothing recorded yet.'));
        more.hidden = entries.length < 50;
      } catch (error) {
        say(error.message, true);
      } finally {
        more.disabled = false;
      }
    }
    picker.addEventListener('change', () => { body.length = 0; last = null; load(); });
    view.replaceChildren(el('div', { className: 'admin-toolbar' }, state.users.length ? field('Person', picker) : null), results, el('p', {}, more));
    load();
  }

  // ------------------------------------------------------------------ navigation
  const available = Object.keys(sections).filter(key => sections[key][2]());
  function draw() {
    const [title, intro, , render] = sections[section];
    document.querySelector('#admin-title').textContent = title;
    document.querySelector('#admin-intro').textContent = intro;
    document.querySelector('#admin-nav').replaceChildren(...available.map(key => {
      const pending = key === 'users' ? state.users.filter(user => user.status === 'pending' && user.confirmed).length : 0;
      const link = el('a', { href: '#' + key }, sections[key][0] + (pending ? ' (' + pending + ')' : ''));
      if (key === section) link.setAttribute('aria-current', 'page');
      return link;
    }));
    render();
  }
  function navigate() {
    const wanted = location.hash.slice(1);
    const next = available.includes(wanted) ? wanted : available[0];
    if (next === section) return;
    if (section && !mayLeave()) {
      history.replaceState(null, '', '#' + section);
      return;
    }
    dirty = false;
    section = next;
    say('');
    if (section) draw();
    else document.querySelector('#admin-intro').textContent = 'No Admin Panel sections have been given to you yet.';
  }

  window.addEventListener('beforeunload', event => { if (dirty) event.preventDefault(); });
  window.addEventListener('hashchange', navigate);
  site.hasUnsavedWork = () => dirty || dialog.open;
  rpc('admin_state').then(result => {
    state = result;
    navigate();
  }).catch(error => say(error.message, true));
})();
