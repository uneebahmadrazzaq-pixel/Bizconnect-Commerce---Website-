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
    users: ['People', 'Add, approve and control everyone from one place.', () => can('admin.users') || can('admin.permissions') || can('admin.data'), renderUsers],
    teams: ['Teams', 'Group people so that they can share records.', () => can('admin.users', 'manage'), renderTeams],
    roles: ['Roles', 'A role is a reusable set of permissions. Changing it updates everyone who has it.', () => can('admin.roles'), renderRoles],
    modules: ['Modules', 'Register modules, pages and features. Nobody can use a new one until it is granted.', () => isSuper, renderModules],
    activity: ['Activity Log', 'Sign-ins, and records added, changed, exported or deleted.', () => can('admin.activity'), renderLog],
    audit: ['Permission History', 'Every change to people, roles, permissions and modules. Entries cannot be edited.', () => can('admin.audit'), renderLog]
  };
  let state;
  let section;
  let dirty = false;
  let person = '';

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

  function openForm(title, fields, submitLabel, onSubmit, onSaved) {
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
          onSaved?.();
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
  const isKnown = user => !['pending', 'rejected', 'removed'].includes(user.status);
  const saveUser = user => rpc('admin_save_user', {
    p_user: user.id, p_name: user.name, p_type: user.type, p_status: user.status, p_role: user.role || null, p_team: user.team || null
  });
  const typeField = value => isSuper ? field('User type', select(Object.entries(typeNames), value, { name: 'type' })) : null;
  const card = (title, note, ...children) => el('section', { className: 'admin-panel-card' },
    el('h2', {}, title), note ? el('p', { className: 'portal-note' }, note) : null, children);
  const statusBadge = user => el('span', { className: 'admin-status', 'data-status': user.status }, user.status);
  const confirmNote = user => user.confirmed ? null
    : el('small', {}, isKnown(user) ? 'Invited, not joined yet' : 'Email not confirmed');

  async function accountAction(action, user) {
    try {
      return await site.serverFunction('team-admin', { action, user: user.id });
    } catch (error) {
      throw accountProblem(error);
    }
  }
  // A refusal from the function has a message of its own. Anything else means the function was not reached.
  const accountProblem = error => error.status && error.status !== 401 ? error
    : new Error('The account service did not accept the request. Sign in again. If it still fails, check that “Verify JWT” is off for team-admin in Supabase.');

  function showLink(title, link) {
    const input = el('input', { value: link, readOnly: true, 'aria-label': 'Link', onfocus: event => event.target.select() });
    const copy = button('Copy link', async () => {
      try {
        await navigator.clipboard.writeText(link);
        copy.textContent = 'Copied';
      } catch {
        input.focus();
      }
    }, true);
    dialog.replaceChildren(el('h2', { id: 'admin-dialog-title' }, title), el('div', { className: 'admin-fields' }, input,
      el('p', { className: 'portal-note' }, 'Send this privately to that person only. Whoever opens it can choose the password for the account. It works once and expires.')),
    el('div', { className: 'admin-dialog-actions' }, button('Close', () => dialog.close()), copy));
    dialog.showModal();
  }

  function invite() {
    const delivery = isSuper ? field('How to invite', select([['email', 'Email the invitation'], ['link', 'Create a link that I send myself']], 'email', { name: 'delivery' })) : null;
    let link;
    openForm('Add person', [
      field('Email', el('input', { name: 'email', type: 'email', required: true, maxLength: 254 })),
      field('Name', el('input', { name: 'name', maxLength: 120 })),
      typeField('member'),
      field('Role', select(roleOptions(), '', { name: 'role', disabled: !can('admin.users', 'assign') })),
      field('Team', select(teamOptions(), '', { name: 'team', disabled: !can('admin.users', 'assign') })),
      delivery,
      el('p', { className: 'portal-note' }, 'They choose their own password. Without a role they cannot open anything until you give them access.')
    ].filter(Boolean), 'Add person', async form => {
      const values = form.elements;
      try {
        ({ link } = await site.serverFunction('team-admin', { action: 'invite', email: values.email.value, name: values.name.value,
          type: values.type?.value ?? 'member', role: values.role.value || null, team: values.team.value || null,
          delivery: values.delivery?.value ?? 'email' }));
      } catch (error) {
        throw accountProblem(error);
      }
      return values.email.value + (link ? ' was added.' : ' was invited by email.');
    }, () => { if (link) showLink('Invitation link', link); });
  }

  // Everything that can be done to one account straight away, used by the list and by the person's own page.
  function accountActions(user) {
    const known = isKnown(user);
    const self = user.id === state.me;
    const actions = [];
    const add = (allowed, label, work, options = {}) => {
      if (allowed) actions.push({ label, ...options, work: () => { if (mayLeave()) work(); } });
    };
    const name = personName(user);
    add(!user.confirmed && isSuper, 'Confirm email', async () => {
      if (!window.confirm('Confirm ' + user.email + ' yourself?\n\nOnly do this if you know this person made the account. Someone else could have signed up with their address.')) return;
      const done = await run(() => accountAction('confirm', user), user.email + ' is confirmed.' + (known ? '' : ' Choose their access, then approve them.'));
      if (done && !known && !person) {
        person = user.id;
        history.pushState(null, '', '#users/' + person);
        draw();
        window.scrollTo(0, 0);
      }
    }, { quick: true });
    add(!user.confirmed && can('admin.users', known ? 'add' : 'approve'), 'Resend email', () =>
      run(() => accountAction('resend', user), 'Email sent to ' + user.email + '.'));
    add(known && user.confirmed && can('admin.users', 'edit'), 'Email password reset', () =>
      run(() => accountAction('reset', user), 'Password reset email sent to ' + user.email + '.'));
    add(known && isSuper, 'Create password link', async () => {
      let link;
      if (await run(async () => { ({ link } = await accountAction('link', user)); }, 'Password link created for ' + name + '.')) showLink('Password link for ' + name, link);
    });
    add(user.status === 'pending' && can('admin.users', 'reject'), 'Reject', () =>
      run(() => saveUser({ ...user, status: 'rejected' }), name + ' was rejected.'), { quick: true });
    add(known && !self && user.status === 'active' && can('admin.users', 'edit'), 'Suspend', () =>
      run(() => saveUser({ ...user, status: 'suspended' }), name + ' was suspended.'), { quick: true });
    add(known && user.status !== 'active' && can('admin.users', 'edit'), 'Activate', () =>
      run(() => saveUser({ ...user, status: 'active' }), name + ' is active again.'), { quick: true });
    add(known && !self && can('admin.users', 'delete'), 'Remove access', () => {
      if (window.confirm('Remove ' + name + '? They lose all access now. Their records are kept.')) {
        run(() => saveUser({ ...user, status: 'removed' }), name + ' was removed.');
      }
    }, { danger: true });
    add(isSuper && !self, 'Delete account', () => {
      if (window.confirm('Permanently delete the account ' + user.email + '?\n\nThis cannot be undone. Products, stores and reports they added are kept, but no longer belong to anyone. They can sign up again later.')) {
        run(() => accountAction('delete', user), user.email + ' was deleted.');
      }
    }, { danger: true, quick: ['rejected', 'removed'].includes(user.status) });
    return actions;
  }
  const actionButton = action => el('button', { type: 'button', className: action.danger ? 'is-danger' : '', onclick: action.work }, action.label);

  const peopleFilters = {
    all: ['Everyone', () => true],
    pending: ['Waiting for approval', user => user.status === 'pending'],
    active: ['Active', user => user.status === 'active'],
    admins: ['Admins', user => user.type !== 'member'],
    paused: ['Suspended or inactive', user => ['suspended', 'inactive'].includes(user.status)],
    closed: ['Rejected or removed', user => ['rejected', 'removed'].includes(user.status)]
  };
  let peopleFilter = 'all';
  let peopleSearch = '';

  function renderUsers() {
    const user = person && state.users.find(entry => entry.id === person);
    if (user) return renderPerson(user);
    if (person) {
      person = '';
      history.replaceState(null, '', '#users');
    }
    const search = el('input', { type: 'search', placeholder: 'Name or email', value: peopleSearch });
    const results = el('div');
    const chips = el('div', { className: 'admin-chips', role: 'group', 'aria-label': 'Show' });
    const show = () => {
      const text = peopleSearch.trim().toLowerCase();
      chips.replaceChildren(...Object.entries(peopleFilters).map(([key, [label, matches]]) =>
        el('button', { type: 'button', 'aria-pressed': String(key === peopleFilter), onclick: () => {
          peopleFilter = key;
          show();
          chips.querySelector('[aria-pressed=true]').focus();
        } }, label + ' ', el('b', {}, String(state.users.filter(matches).length)))));
      const rows = state.users.filter(entry => peopleFilters[peopleFilter][1](entry) && (entry.name + ' ' + entry.email).toLowerCase().includes(text))
        .sort((a, b) => (b.status === 'pending') - (a.status === 'pending'))
        .map(entry => el('tr', {},
          el('th', { scope: 'row' }, entry.manageable ? el('a', { href: '#users/' + entry.id }, personName(entry)) : personName(entry), entry.name ? el('small', {}, entry.email) : null),
          el('td', {}, statusBadge(entry), confirmNote(entry)),
          el('td', {}, isKnown(entry) ? typeNames[entry.type] : '—',
            isKnown(entry) && entry.type !== 'super_admin' ? el('small', {}, state.roles.find(role => role.id === entry.role)?.name ?? 'No role') : null),
          el('td', {}, state.teams.find(team => team.id === entry.team)?.name ?? '—'),
          el('td', {}, formatTime(entry.last_sign_in)),
          el('td', {}, entry.manageable ? el('div', { className: 'admin-row-actions' },
            el('a', { href: '#users/' + entry.id }, !isKnown(entry) && entry.confirmed && can('admin.users', 'approve') ? 'Approve' : 'Manage'),
            accountActions(entry).filter(action => action.quick).map(actionButton))
            : el('small', {}, entry.id === state.me ? 'You' : 'Managed by a Super Admin'))));
      results.replaceChildren(table(['Person', 'Status', 'Type and role', 'Team', 'Last sign-in', 'Actions'], rows, 'No one matches.'));
    };
    search.addEventListener('input', () => { peopleSearch = search.value; show(); });
    show();
    view.replaceChildren(el('div', { className: 'admin-toolbar' }, field('Search', search), el('span', { className: 'admin-spacer' }),
      can('admin.users', 'add') ? button('Add person', invite, true) : ''), chips, results);
  }

  // ------------------------------------------------------------------ one person: details, permissions, records, account
  function renderPerson(user) {
    const known = isKnown(user);
    const self = user.id === state.me;
    const back = el('a', { className: 'admin-back', href: '#users' }, '← Everyone');
    const heading = el('div', { className: 'admin-person' }, el('h2', {}, personName(user)), statusBadge(user), confirmNote(user),
      el('small', {}, (user.name ? user.email + ' · ' : '') + 'Last sign-in: ' + formatTime(user.last_sign_in)));
    if (!user.manageable) {
      view.replaceChildren(back, heading, el('p', { className: 'portal-note' }, self ? 'Only a Super Admin can change your account.' : 'Only a Super Admin can change this account.'));
      return;
    }
    const mayEdit = known ? can('admin.users', 'edit') : user.confirmed && can('admin.users', 'approve');
    const mayAssign = mayEdit && can('admin.users', 'assign');
    let detailsChanged = false;
    const input = {
      name: el('input', { value: user.name, maxLength: 120, disabled: !mayEdit }),
      type: select(Object.entries(typeNames), user.type, { disabled: !mayEdit || !isSuper || self }),
      status: select([['active', 'Active'], ['inactive', 'Inactive'], ['suspended', 'Suspended']], known ? user.status : 'active', { disabled: !mayEdit || !known || self }),
      role: select(roleOptions(), user.role, { disabled: !mayAssign }),
      team: select(teamOptions(), user.team, { disabled: !mayAssign })
    };
    const details = card('Details', null, el('div', { className: 'admin-details' }, field('Name', input.name), field('User type', input.type),
      known ? field('Status', input.status) : null, field('Role', input.role), field('Team', input.team)));

    const seesPermissions = can('admin.permissions') && user.grants && (known || user.confirmed);
    const seesData = can('admin.data') && user.scopes && (known || user.confirmed);
    const editsPermissions = seesPermissions && can('admin.permissions', 'edit') && (known || mayEdit);
    const editsData = seesData && can('admin.data', 'edit') && (known || mayEdit);
    const roleGrants = id => state.roles.find(role => role.id === id)?.grants ?? [];
    const permissions = el('div');
    const permissionNote = el('p', { className: 'portal-note' });
    let grid = null;
    let shownRole = user.role ?? '';
    function showPermissions(grants, changed) {
      const admin = isSuper && input.type.value === 'admin';
      grid = permissionGrid(grants.filter(grant => admin || !/^admin[.:]/.test(grant)), { includeAdmin: admin, editable: editsPermissions, changed });
      permissions.replaceChildren(grid.root, ...(editsPermissions ? [el('div', { className: 'admin-row-actions' },
        el('button', { type: 'button', onclick: () => grid.all('', true) }, 'Allow everything'),
        el('button', { type: 'button', onclick: () => grid.all('', false) }, 'Allow nothing'),
        input.role.value ? el('button', { type: 'button', onclick: () => { showPermissions(roleGrants(input.role.value), true); dirty = true; } }, 'Match the role') : null)] : []));
      const role = state.roles.find(entry => entry.id === input.role.value);
      permissionNote.textContent = role ? 'Starts from the “' + role.name + '” role. Changes here apply only to this person.'
        : 'This person has no role, so only the boxes ticked here are allowed.';
    }
    const data = seesData ? dataCards(user, editsData, () => update()) : null;
    const permissionCard = seesPermissions ? card('What they can open and do', null, permissionNote, permissions) : null;
    const dataCard = data ? card('Which records they can see', 'This applies inside the pages they can open.', el('div', { className: 'admin-details' }, data.cards.map(entry => entry.root))) : null;
    const superNote = el('p', { className: 'portal-note' }, 'A Super Admin can open, see and change everything.');
    const showType = () => {
      const all = input.type.value === 'super_admin';
      if (permissionCard) permissionCard.hidden = all;
      if (dataCard) dataCard.hidden = all;
      superNote.hidden = !all;
    };
    if (seesPermissions) showPermissions(user.grants, false);
    showType();
    details.addEventListener('input', () => { detailsChanged = dirty = true; });
    // Keep personal changes on top of whichever role is chosen. The list is then saved exactly as it is shown.
    input.role.addEventListener('change', () => {
      if (!grid) return;
      const before = roleGrants(shownRole);
      const now = grid.values();
      shownRole = input.role.value;
      showPermissions([...roleGrants(shownRole).filter(grant => now.includes(grant) || !before.includes(grant)),
        ...now.filter(grant => !before.includes(grant))], true);
    });
    input.type.addEventListener('change', () => {
      showType();
      if (grid) showPermissions([...grid.values(), ...(user.type === 'admin' ? [] : roleGrants(input.role.value).filter(grant => /^admin[.:]/.test(grant)))], true);
    });

    const save = button(known ? 'Save changes' : 'Approve and save', async () => {
      save.disabled = true;
      const isAll = input.type.value === 'super_admin';
      const saved = [];
      const ok = await run(async () => {
        try {
          if (mayEdit && (detailsChanged || !known)) {
            await saveUser({ id: user.id, name: input.name.value, type: input.type.value, status: input.status.value, role: input.role.value, team: input.team.value });
            saved.push('details');
          }
          if (editsPermissions && !isAll && grid.changed()) {
            await rpc('admin_save_permissions', { p_user: user.id, p_grants: grid.values() });
            saved.push('permissions');
          }
          if (editsData && !isAll) await data.save();
        } catch (error) {
          throw saved.length ? new Error('Only the ' + saved.join(' and ') + ' were saved. ' + error.message) : error;
        }
      }, personName({ name: input.name.value.trim(), email: user.email }) + (known ? ' was updated. It applies immediately.' : ' was approved.'));
      if (!ok) update();
    }, true);
    function update() { save.disabled = Boolean(data && !data.ready()); }
    data?.start();

    const actions = accountActions(user);
    const showHistory = ['audit', 'activity'].filter(key => available.includes(key));
    const recent = el('div');
    view.replaceChildren(...[back, heading,
      actions.length ? el('div', { className: 'admin-row-actions admin-person-actions' }, actions.map(actionButton)) : null,
      !known && !user.confirmed ? card('This person cannot be approved yet', 'They have not opened the confirmation link sent to ' + user.email + '. '
        + (isSuper ? 'Resend it, or confirm the address yourself if you know the account is theirs.' : 'Resend it, or ask a Super Admin to confirm the address.')) : details,
      superNote, permissionCard, dataCard,
      showHistory.length ? card('History', null, el('div', { className: 'admin-row-actions' }, showHistory.map(key =>
        el('button', { type: 'button', onclick: () => showLog(recent, key, user.id) }, sections[key][0]))), recent) : null,
      mayEdit || (known && (editsPermissions || editsData)) ? el('div', { className: 'admin-save' }, save,
        button('Undo changes', () => { if (mayLeave()) { dirty = false; draw(); say('Changes discarded.'); } })) : null
    ].filter(Boolean));
  }

  // ------------------------------------------------------------------ teams
  function editTeam(team) {
    const name = el('input', { required: true, maxLength: 80, value: team?.name ?? '' });
    openForm(team ? 'Rename team' : 'Create team', [field('Team name', name)], 'Save', async () => {
      await rpc('admin_save_team', { p_id: team?.id ?? null, p_name: name.value });
      return 'Team saved.';
    });
  }

  function renderTeams() {
    const known = state.users.filter(isKnown);
    view.replaceChildren(el('div', { className: 'admin-toolbar' }, el('span', { className: 'admin-spacer' }), button('Create team', () => editTeam(), true)),
      table(['Team', 'People', 'Actions'], state.teams.map(team => {
        const members = known.filter(user => user.team === team.id);
        return el('tr', {}, el('th', { scope: 'row' }, team.name),
          el('td', {}, members.length ? el('div', { className: 'admin-names' }, members.map(user => el('a', { href: '#users/' + user.id }, personName(user)))) : 'No one yet'),
          el('td', {}, el('div', { className: 'admin-row-actions' }, el('button', { type: 'button', onclick: () => editTeam(team) }, 'Rename'),
            el('button', { type: 'button', className: 'is-danger', onclick: () => {
              if (window.confirm('Delete the “' + team.name + '” team?')) run(() => rpc('admin_delete_team', { p_id: team.id }), 'Team deleted.');
            } }, 'Delete'))));
      }), 'No teams yet. Create one, then choose it on each person’s page.'));
  }

  // ------------------------------------------------------------------ permission checkboxes
  function permissionGrid(grants, { includeAdmin, editable, changed = false }) {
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
    const touched = () => { changed = dirty = true; sync(); };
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
    return { root, all, values: () => [...chosen], changed: () => changed };
  }

  function saveBar(grid, save) {
    return el('div', { className: 'admin-save' }, button('Save Changes', save, true),
      button('Reset', () => { if (mayLeave()) { dirty = false; draw(); say('Changes discarded.'); } }),
      button('Select All', () => grid.all('', true)), button('Deselect All', () => grid.all('', false)));
  }

  // ------------------------------------------------------------------ data access
  function dataCards(user, editable, onReady) {
    const cards = Object.entries(dataNames).map(([type, label]) => {
      const current = user.scopes[type] ?? { scope: 'own', items: [] };
      const scope = select(Object.entries(scopeNames), current.scope, { disabled: !editable });
      const list = el('div', { className: 'admin-options' });
      const entry = { type, scope, changed: false, ready: true, root: el('div', {}, field(label, scope), list),
        // Records chosen by someone else that are not in this list stay chosen.
        items: () => [...list.querySelectorAll('input:checked')].map(box => box.value).concat(entry.unlisted), unlisted: [] };
      const touch = () => { entry.changed = dirty = true; };
      entry.start = async () => {
        list.replaceChildren();
        entry.ready = scope.value !== 'selected';
        onReady();
        if (entry.ready) return;
        list.textContent = 'Loading…';
        try {
          const options = await rpc('admin_data_options', { p_type: type });
          if (scope.value !== 'selected') return;
          entry.unlisted = current.items.filter(id => !options.some(option => option.id === id));
          list.replaceChildren(...(options.length ? options.map(option => el('label', { className: 'admin-check' },
            el('input', { type: 'checkbox', value: option.id, checked: current.items.includes(option.id), disabled: !editable }), option.label))
            : ['There are no records to choose from yet.']));
          entry.ready = true;
        } catch (error) {
          list.textContent = 'The records could not be loaded. ' + error.message;
        }
        onReady();
      };
      scope.addEventListener('change', () => { touch(); entry.start(); });
      list.addEventListener('change', touch);
      return entry;
    });
    return {
      cards,
      start: () => cards.forEach(entry => entry.start()),
      ready: () => cards.every(entry => entry.ready),
      save: async () => {
        for (const entry of cards) {
          if (entry.changed) await rpc('admin_save_scope', { p_user: user.id, p_type: entry.type, p_scope: entry.scope.value, p_items: entry.items() });
        }
      }
    };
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
    const picker = select([['', 'Everyone'], ...state.users.map(user => [user.id, personName(user)])], '');
    const area = el('div');
    picker.addEventListener('change', () => showLog(area, section, picker.value));
    view.replaceChildren(el('div', { className: 'admin-toolbar' }, state.users.length ? field('Person', picker) : ''), area);
    showLog(area, section, '');
  }

  function showLog(area, key, user) {
    const category = key === 'activity' ? 'activity' : 'permission';
    const results = el('div');
    const body = [];
    const more = button('Show older entries', () => load());
    let last = null;
    async function load() {
      more.disabled = true;
      try {
        const entries = await rpc('admin_log', { p_category: category, p_before: last, p_user: user || null });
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
    area.replaceChildren(results, el('p', {}, more));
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
  // Addresses of the separate pages that the People page replaced.
  const moved = { admins: 'users', permissions: 'users', data: 'users' };
  function navigate() {
    const [name, id = ''] = location.hash.slice(1).split('/');
    const wanted = moved[name] ?? name;
    const next = available.includes(wanted) ? wanted : available[0];
    const nextPerson = next === 'users' ? id : '';
    if (next === section && nextPerson === person) return;
    if (section && !mayLeave()) {
      history.replaceState(null, '', '#' + section + (person ? '/' + person : ''));
      return;
    }
    dirty = false;
    section = next;
    person = nextPerson;
    say('');
    if (section) {
      draw();
      window.scrollTo(0, 0);
    }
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
