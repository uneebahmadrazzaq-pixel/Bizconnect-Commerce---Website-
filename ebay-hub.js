// eBay Reports & Listing: overview, accounts, clients and team.
(() => {
  const { el, money, ago, day, levels, rank, markets, badge, levelBadge, change, rpc, server, say, run, button, dialog, open, field, select, table, panel, tile, lastDays, sparkline, chartPanel, nav, side, page, view, problem, can } = window.hub;
  let state;
  let currency;
  let filter = 'all';
  let search = '';
  let sort = 'd30';
  let client = '';
  const accountLink = (account, tab = '', only = '') => page('ebay-account.html', { id: account.id, ...(only ? { show: only } : {}) }, tab);
  const sum = (accounts, read) => accounts.reduce((total, account) => total + (Number(read(account)) || 0), 0);
  const cases = account => (account.cases.returns_open ?? 0) + (account.cases.inr_open ?? 0);
  const falls = account => rank[account.health.projected] < rank[account.health.level];
  const rises = account => rank[account.health.projected] > rank[account.health.level];

  async function load() {
    state = await rpc('hub_accounts');
    const known = [...new Set(state.accounts.map(account => account.currency))];
    if (!known.includes(currency)) currency = known.sort((a, b) => state.accounts.filter(account => account.currency === b).length - state.accounts.filter(account => account.currency === a).length)[0] ?? 'GBP';
  }

  const syncAll = run(async () => {
    const connected = state.accounts.filter(account => account.status === 'connected');
    if (!connected.length) throw new Error('Connect an eBay account first.');
    say('Syncing ' + connected.length + (connected.length === 1 ? ' account' : ' accounts') + '. This can take a minute or two.');
    const results = await Promise.allSettled(connected.map(account => server('sync', { store: account.id })));
    await load();
    show();
    const failed = results.filter(result => result.status === 'rejected');
    say(failed.length ? failed[0].reason.message : 'Everything is up to date.', failed.length > 0);
  });

  // ---------------------------------------------------------------- overview
  function overview() {
    const all = state.accounts;
    const shown = all.filter(account => account.currency === currency);
    const known = [...new Set(all.map(account => account.currency))];
    if (!all.length) return [head('Overview'), welcome()];
    const today = shown[0]?.today ?? new Date().toISOString().slice(0, 10);
    const next = state.next_evaluation;
    const last = new Date(Date.UTC(Number(next.slice(0, 4)), Number(next.slice(5, 7)) - 2, 20)).toISOString().slice(0, 10);
    const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
    const left = Math.max(days(today, next), 0);
    const through = Math.min(100, Math.max(0, days(last, today) / days(last, next) * 100));
    const sales = key => sum(shown, account => account.sales[key]);
    const flag = (count, label, tone) => el('div', { class: 'hub-flag ' + tone }, el('strong', {}, String(count)), el('span', {}, label));
    const total = (group, key) => sum(all, account => account[group][key]);

    return [
      head('Overview', known.length > 1 ? field('Currency', select(known.map(code => [code, code]), currency, { onchange: event => { currency = event.target.value; show(); } })) : null, el('button', { type: 'button', class: 'hub-button', onclick: syncAll }, '⟳ Sync all')),
      el('section', { class: 'hub-panel hub-evaluation', 'aria-label': 'Next eBay seller evaluation' },
        el('div', {}, el('span', { class: 'hub-muted' }, 'Next eBay seller evaluation'), el('strong', {}, left === 0 ? 'Today' : left + (left === 1 ? ' day' : ' days')), el('span', { class: 'hub-muted' }, new Date(next).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))),
        el('div', { class: 'hub-track' }, el('div', { class: 'bar' }, el('i', { style: 'width:' + through + '%' })), el('div', { class: 'ends' }, el('span', {}, day(last) + ', last evaluation'), el('span', {}, day(next) + ', next evaluation'))),
        el('div', { class: 'hub-flags' }, flag(all.filter(falls).length, 'Projected to drop', 'warn'), flag(all.filter(account => account.health.level === 'BELOW_STANDARD').length, 'Below Standard now', 'bad'), flag(all.filter(rises).length, 'Projected to improve', 'good'))),
      el('dl', { class: 'hub-tiles' },
        tile('Sales today', money(sales('today'), currency), el('span', { class: 'hub-muted' }, sum(shown, account => account.sales.orders_today) + ' orders')),
        tile('Last 7 days', money(sales('d7'), currency, true), change(sales('d7'), sales('p7')), el('span', { class: 'hub-muted' }, ' vs prior 7 days')),
        tile('Last 30 days', money(sales('d30'), currency, true), change(sales('d30'), sales('p30')), el('span', { class: 'hub-muted' }, ' vs prior 30 days')),
        tile('Year to date', money(sales('year'), currency, true), change(sales('year'), sales('last_year')), el('span', { class: 'hub-muted' }, ' vs last year')),
        tile('Awaiting dispatch', String(total('orders', 'awaiting')), total('orders', 'late') ? badge(total('orders', 'late') + ' late', 'bad') : el('span', { class: 'hub-muted' }, 'None late')),
        tile('Unread messages', String(total('messages', 'unread')), el('span', { class: 'hub-muted' }, total('messages', 'awaiting_reply') + ' awaiting a reply')),
        tile('Returns and cases open', String(sum(all, cases)), total('cases', 'returns_action') + total('cases', 'inr_action') ? badge(total('cases', 'returns_action') + total('cases', 'inr_action') + ' need action', 'warn') : el('span', { class: 'hub-muted' }, 'None need action'))),
      attention(all),
      el('div', { class: 'hub-split' }, chartPanel('Sales across all accounts', shown, today, currency), levelPanel(all))
    ];
  }

  const work = [['INR open', 'cases', 'inr_open', 'orders'], ['Returns open', 'cases', 'returns_open', 'orders'], ['Escalated to eBay', 'cases', 'escalated', 'orders'], ['Messages to answer', 'messages', 'awaiting_reply', 'messages'], ['Late dispatch', 'orders', 'late', 'orders'],
    ['No supplier order', 'orders', 'supplier_missing', 'orders'], ['Tracking pending', 'orders', 'tracking_missing', 'orders'], ['Not delivered yet', 'orders', 'in_transit', 'orders'], ['Past delivery date', 'orders', 'overdue', 'orders'], ['Supplier refund waiting', 'orders', 'source_waiting', 'orders']];
  function attention(accounts) {
    const totals = work.map(([, group, key]) => sum(accounts, account => account[group][key]));
    const rows = accounts.filter(account => account.status !== 'connected' || Object.keys(account.errors).length || work.some(([, group, key]) => account[group][key]))
      .map(account => el('tr', {}, el('th', { scope: 'row' }, el('a', { href: accountLink(account) }, account.name), warning(account)),
        ...work.map(([label, group, key, tab]) => { const count = account[group][key]; return el('td', {}, count ? el('a', { class: 'hub-number' + (['late', 'overdue', 'escalated', 'inr_open'].includes(key) ? ' bad' : ''), href: accountLink(account, tab, group === 'cases' ? 'cases' : tab === 'orders' ? key : ''), 'aria-label': count + ' ' + label + ' in ' + account.name }, String(count)) : el('span', { class: 'hub-muted' }, count === 0 ? '0' : '—')); })));
    if (rows.length && accounts.length > 1) rows.push(el('tr', { class: 'total' }, el('th', { scope: 'row' }, 'All accounts'), ...totals.map(count => el('td', {}, String(count)))));
    return panel('What needs attention', 'Press a number to open it.', table('Work waiting in each account', ['Account', ...work.map(([label]) => label)], rows, 'Nothing is waiting. Every account is up to date.'));
  }
  const warning = account => account.status === 'expired' ? badge('Reconnect', 'bad') : account.status !== 'connected' ? badge('Not connected', 'warn') : Object.keys(account.errors).length ? el('span', { class: 'hub-badge warn', title: Object.entries(account.errors).map(([part, text]) => part + ': ' + text).join('\n') }, 'Sync problem') : null;

  function levelPanel(accounts) {
    const row = (level, label) => { const now = accounts.filter(account => (account.health.level ?? null) === level).length; const later = accounts.filter(account => (account.health.projected ?? null) === level).length; return [level ? levelBadge(level) : label, String(now), String(later)]; };
    return panel('Seller levels', 'Now, and projected for ' + day(state.next_evaluation) + '.', table('Seller levels', ['Level', 'Now', 'Projected'], [row('TOP_RATED'), row('ABOVE_STANDARD'), row('BELOW_STANDARD'), row(null, 'Not known yet')]));
  }

  const head = (title, ...actions) => el('div', { class: 'hub-head' }, el('div', {}, el('h1', {}, title), el('p', { class: 'hub-muted' }, new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))), el('div', { class: 'hub-row' }, actions));
  const welcome = () => panel('No accounts yet', null, el('p', {}, can('listings.stores', 'add') ? 'Add your first eBay account. You sign in on eBay itself, so your password never comes here.' : 'Ask your admin to give you access to an account.'),
    el('div', { class: 'hub-row' }, can('listings.stores', 'add') && button('Connect account', connectDialog, { class: 'hub-button primary' }), el('a', { class: 'hub-button', href: '?sample=1' }, 'See it with sample data')));

  // ---------------------------------------------------------------- accounts
  const filters = [['all', 'All accounts', () => true], ['top', 'Top Rated', account => account.health.level === 'TOP_RATED'], ['above', 'Above Standard', account => account.health.level === 'ABOVE_STANDARD'], ['below', 'Below Standard', account => account.health.level === 'BELOW_STANDARD'],
    ['drop', 'Projected to drop', falls], ['dispatch', 'Awaiting dispatch', account => account.orders.awaiting > 0], ['cases', 'Returns or INR need action', account => (account.cases.returns_action ?? 0) + (account.cases.inr_action ?? 0) > 0],
    ['messages', 'Unread messages', account => account.messages.unread > 0], ['reconnect', 'Needs connecting', account => account.status !== 'connected']];
  function accounts() {
    const wanted = filters.find(([key]) => key === filter)[2];
    const rows = state.accounts.filter(wanted).filter(account => !client || account.client?.id === client).filter(account => [account.name, account.username, account.client?.name].join(' ').toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : (Number(sort === 'cases' ? cases(b) : sort === 'awaiting' ? b.orders.awaiting : b.sales[sort]) || 0) - (Number(sort === 'cases' ? cases(a) : sort === 'awaiting' ? a.orders.awaiting : a.sales[sort]) || 0));
    const clients = new Map(state.accounts.filter(account => account.client).map(account => [account.client.id, account.client.name]));
    const list = el('div', { class: 'hub-nowrap' });
    const draw = () => list.replaceChildren(table('eBay accounts', ['Account', 'Client', 'Team', 'Level now', 'At ' + new Date(state.next_evaluation).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), 'Last 14 days', 'Today', 'Last 30 days', 'vs prior 30', 'Dispatch', 'Unread', 'Returns', 'INR', 'Last sync', 'Managed since', ''],
      rows.map(account => [el('a', { class: 'hub-strong', href: accountLink(account) }, account.name, el('small', {}, [account.username, account.marketplace.slice(5)].filter(Boolean).join(' · ') + (account.environment === 'sandbox' ? ' · test' : ''))), account.client?.name ?? el('span', { class: 'hub-muted' }, 'No client'), account.teams.join(', ') || el('span', { class: 'hub-muted' }, 'No team'),
        levelBadge(account.health.level), falls(account) ? badge('Drop to ' + levels[account.health.projected], 'bad') : rises(account) ? badge('Up to ' + levels[account.health.projected], 'good') : el('span', { class: 'hub-muted' }, account.health.projected ? 'No change' : '—'),
        account.sales.days ? sparkline(lastDays(account.sales.days, account.today, 14)) : '—', money(account.sales.today, account.currency), el('b', {}, money(account.sales.d30, account.currency)), change(account.sales.d30, account.sales.p30), account.orders.awaiting ?? '—', account.messages.unread ?? '—',
        count(account.cases.returns_open), count(account.cases.inr_open), warning(account) ?? ago(account.synced_at), day(account.managed_since),
        el('div', { class: 'hub-row tight' }, account.status === 'connected' ? button('Sync', async () => { await server('sync', { store: account.id }); await load(); show(); say(account.name + ' is up to date.'); }, { 'aria-label': 'Sync ' + account.name }) : account.permissions.includes('connect') && button('Connect', () => connect(account.id), { class: 'hub-button primary', 'aria-label': 'Connect ' + account.name }),
          account.permissions.includes('connect') && button('Settings', () => settingsDialog(account), { 'aria-label': 'Settings for ' + account.name }))].map(cell => cell instanceof Element ? cell : String(cell))), 'No account matches.'));
    draw();
    const redraw = () => show();
    return [
      head('Accounts', button('Export CSV', () => window.hub.downloadCSV('ebay-accounts.csv', [['Account', 'Username', 'Marketplace', 'Client', 'Level', 'Projected', 'Currency', 'Today', 'Last 30 days', 'Prior 30 days', 'Awaiting dispatch', 'Unread', 'Returns open', 'INR open', 'Managed since'],
        ...rows.map(account => [account.name, account.username, markets[account.marketplace], account.client?.name, levels[account.health.level], levels[account.health.projected], account.currency, account.sales.today, account.sales.d30, account.sales.p30, account.orders.awaiting, account.messages.unread, account.cases.returns_open, account.cases.inr_open, account.managed_since])])),
        el('button', { type: 'button', class: 'hub-button', onclick: syncAll }, '⟳ Sync all'), can('listings.stores', 'add') && button('Connect account', connectDialog, { class: 'hub-button primary' })),
      el('div', { class: 'hub-chips', role: 'group', 'aria-label': 'Show' }, filters.map(([key, label, test]) => el('button', { type: 'button', 'aria-pressed': String(key === filter), onclick: () => { filter = key; redraw(); } }, label + ' ', el('b', {}, String(state.accounts.filter(test).length))))),
      panel(null, null, el('div', { class: 'hub-row filters' }, el('input', { type: 'search', value: search, placeholder: 'Search accounts or clients', 'aria-label': 'Search accounts or clients', id: 'account-search', oninput: event => { search = event.target.value; redraw(); const again = document.querySelector('#account-search'); again.focus(); again.setSelectionRange(search.length, search.length); } }),
        select([['', 'All clients'], ...clients], client, { 'aria-label': 'Client', onchange: event => { client = event.target.value; redraw(); } }),
        select([['d30', 'Sort by last 30 days'], ['today', 'Sort by today'], ['awaiting', 'Sort by awaiting dispatch'], ['cases', 'Sort by returns and INR'], ['name', 'Sort by name']], sort, { 'aria-label': 'Sort by', onchange: event => { sort = event.target.value; redraw(); } })), state.accounts.length ? list : welcome()),
      window.hub.super() && switches()
    ];
  }
  const count = value => value ? el('b', { class: 'hub-number bad' }, String(value)) : String(value ?? '—');

  const switches = () => panel('For Super Admins', null, el('div', { class: 'hub-settings' },
    el('div', {}, el('b', {}, 'Listing on live eBay accounts'), el('p', {}, state.live_publishing ? 'On. People with permission can list, change and end real listings.' : 'Off. Listings can be prepared and checked, but nothing goes live until you switch this on.'),
      button(state.live_publishing ? 'Switch off' : 'Switch on', async () => {
        if (!state.live_publishing && !window.confirm('Allow people with permission to publish, change and end real eBay listings?')) return;
        const { ai_daily_limit: limit } = await rpc('listing_overview');
        await rpc('listing_save_config', { p_live: !state.live_publishing, p_ai_limit: limit ?? 100 });
        await load(); show();
      })),
    el('div', {}, el('b', {}, 'AliExpress'), el('p', {}, state.aliexpress ? 'Connected. New Listing can read products from a link.' : 'Not connected. Connect it once, and every account can start a listing from an AliExpress link.'),
      state.aliexpress ? button('Disconnect', async () => { if (window.confirm('Disconnect AliExpress for every account?')) { await server('disconnect-aliexpress'); await load(); show(); } }) : button('Connect AliExpress', async () => leave(await server('connect-aliexpress')), { class: 'hub-button primary' }))));

  function leave({ url, state: started }) {
    if (!url) return;
    try { sessionStorage.setItem('bizconnect-connect-state', started); } catch {}
    location.href = url;
  }
  const connect = async store => leave(await server('connect', { store }));

  function connectDialog() {
    const form = el('form', { onsubmit: run(async () => {
      const store = await rpc('listing_save_store', { p_id: null, p_name: form.elements.name.value, p_marketplace: form.elements.marketplace.value, p_environment: form.elements.environment.value });
      dialog.close();
      await load(); show();
      await connect(store);
    }) },
      field('Name', el('input', { name: 'name', required: true, maxLength: 80, placeholder: 'For example the shop or client name' })), field('eBay site', select(Object.entries(markets), 'EBAY_GB', { name: 'marketplace' })),
      field('Type', select([['production', 'Real eBay account'], ['sandbox', 'eBay Sandbox test account']], 'production', { name: 'environment' })),
      el('p', { class: 'hub-muted' }, 'Next, eBay opens and asks you to sign in to this account. If your browser is already signed in to another eBay account, sign out there first.'), el('button', { type: 'submit', class: 'hub-button primary' }, 'Continue to eBay'));
    open('Connect an eBay account', form);
  }

  async function settingsDialog(account) {
    const list = can('reports.clients') ? (await rpc('hub_clients')).clients : null;
    const form = el('form', { onsubmit: run(async () => {
      if (form.elements.name.value.trim() !== account.name) await rpc('listing_save_store', { p_id: account.id, p_name: form.elements.name.value, p_marketplace: account.marketplace, p_environment: account.environment });
      await rpc('hub_save_account', { p_store: account.id, p_client: form.elements.client ? form.elements.client.value || null : account.client?.id ?? null, p_since: form.elements.since.value || null });
      dialog.close(); await load(); show(); say('Account saved.');
    }) }, field('Name', el('input', { name: 'name', required: true, maxLength: 80, value: account.name })),
      list && field('Client', select([['', 'No client'], ...list.map(entry => [entry.id, entry.name])], account.client?.id ?? '', { name: 'client', disabled: !can('reports.clients', 'edit') })), field('Managed since', el('input', { name: 'since', type: 'date', value: account.managed_since })),
      el('div', { class: 'hub-row' }, el('button', { type: 'submit', class: 'hub-button primary' }, 'Save'), button(account.status === 'connected' ? 'Reconnect to eBay' : 'Connect to eBay', () => connect(account.id)),
        account.status === 'connected' && button('Disconnect', async () => { if (!window.confirm('Disconnect ' + account.name + '? Its orders and reports stay here, but nothing new is read from eBay.')) return; await server('disconnect', { store: account.id }); dialog.close(); await load(); show(); }, { class: 'hub-button danger' })));
    open(account.name, form);
  }

  // ---------------------------------------------------------------- clients
  async function clients() {
    const { clients: list } = await rpc('hub_clients');
    const card = entry => el('article', { class: 'hub-panel' }, el('div', { class: 'hub-panel-head' }, el('h2', {}, entry.name), el('p', {}, [entry.contact, entry.email, entry.phone].filter(Boolean).join(' · ') || 'No contact details')),
      el('div', { class: 'hub-share', role: 'img', 'aria-label': 'Agency ' + entry.agency_percent + '%, client ' + entry.client_percent + '%' }, el('i', { style: 'flex-grow:' + entry.agency_percent }), el('i', { class: 'client', style: 'flex-grow:' + entry.client_percent })),
      el('p', {}, el('b', {}, entry.agency_percent + '%'), ' agency · ', el('b', {}, entry.client_percent + '%'), ' client, of net profit'),
      table('Accounts of ' + entry.name, ['Account', 'Profit this month', 'Agency share', 'Client share'], entry.accounts.map(account => { const part = percent => account.profit === null ? '—' : money(Math.max(account.profit, 0) * percent / 100, account.currency); return [el('a', { href: page('ebay-account.html', { id: account.id }, 'reports') }, account.name), money(account.profit, account.currency), part(entry.agency_percent), part(entry.client_percent)]; }), 'No accounts yet. Choose this client in an account’s Settings.'),
      entry.notes && el('p', { class: 'hub-muted' }, entry.notes),
      el('div', { class: 'hub-row' }, can('reports.clients', 'edit') && button('Edit', () => clientDialog(entry), { 'aria-label': 'Edit ' + entry.name }), can('reports.clients', 'delete') && button('Delete', async () => { if (window.confirm('Delete ' + entry.name + '? Their accounts stay, without a client.')) { await rpc('hub_delete_client', { p_id: entry.id }); await show(); } }, { class: 'hub-button danger', 'aria-label': 'Delete ' + entry.name })));
    return [head('Clients', can('reports.clients', 'add') && button('Add client', () => clientDialog(), { class: 'hub-button primary' })), el('p', { class: 'hub-muted' }, 'Who owns each account, and how its net profit is shared. A month with a loss has nothing to share.'), list.length ? el('div', { class: 'hub-cards' }, list.map(card)) : el('p', { class: 'hub-empty' }, 'No clients yet.')];
  }
  function clientDialog(entry) {
    const share = el('output', {});
    const form = el('form', { onsubmit: run(async () => {
      await rpc('hub_save_client', { p_id: entry?.id ?? null, p_client: Object.fromEntries(new FormData(form)) });
      dialog.close(); await show(); say('Client saved.');
    }), oninput: () => { share.textContent = 'The client keeps ' + (100 - (Number(form.elements.agency_percent.value) || 0)) + '%.'; } },
      field('Client name', el('input', { name: 'name', required: true, maxLength: 100, value: entry?.name ?? '' })), field('Contact person', el('input', { name: 'contact', maxLength: 100, value: entry?.contact ?? '' })),
      field('Email', el('input', { name: 'email', type: 'email', maxLength: 254, value: entry?.email ?? '' })), field('Phone', el('input', { name: 'phone', maxLength: 40, value: entry?.phone ?? '' })),
      field('Agency share of net profit (%)', el('input', { name: 'agency_percent', type: 'number', min: 0, max: 100, step: 0.01, required: true, value: entry?.agency_percent ?? 30 })), share, field('Notes', el('textarea', { name: 'notes', maxLength: 2000, rows: 3, value: entry?.notes ?? '' })), el('button', { type: 'submit', class: 'hub-button primary' }, 'Save client'));
    open(entry ? 'Edit client' : 'Add client', form);
    form.dispatchEvent(new Event('input'));
  }

  // ---------------------------------------------------------------- team
  const abilities = [
    ['Listings', 'See listings', ['view_listings', 'view_prices']], ['Listings', 'Prepare new listings', ['create', 'edit_draft', 'submit', 'view_prices']],
    ['Listings', 'List, change and end on eBay', ['create', 'edit_draft', 'submit', 'view_approved', 'approve', 'publish', 'edit_live', 'change_prices', 'update_quantity', 'end', 'bulk', 'view_listings', 'view_prices']],
    ['Orders', 'See orders, returns and tracking', ['view_orders']], ['Orders', 'Add supplier orders and tracking', ['view_orders', 'edit_orders']], ['Orders', 'See supplier costs', ['view_costs']],
    ['Messages', 'Read messages', ['view_messages']], ['Messages', 'Reply and edit templates', ['view_messages', 'send_messages']], ['Reports', 'See account health', ['view_health']],
    ['Reports', 'See reports and the bank check', ['view_reports', 'view_costs']], ['Reports', 'Add expenses and save bank checks', ['view_reports', 'view_costs', 'edit_reports']], ['Account', 'Connect to eBay and change settings', ['connect']]];
  async function team() {
    const { stores, access, people } = await rpc('hub_team');
    const of = (person, store) => access.find(entry => entry.user_id === person.id && entry.store_id === store.id)?.permissions ?? [];
    const summary = (person, store) => {
      if (person.type === 'super_admin') return badge('Everything', 'info');
      const held = of(person, store);
      if (!held.length) return el('span', { class: 'hub-muted' }, 'No access');
      const names = abilities.filter(([, , needs]) => needs.every(need => held.includes(need)));
      return el('span', { title: names.map(([, label]) => label).join('\n') }, names.length === abilities.length ? 'Full access' : names.length ? [...new Set(names.map(([group]) => group))].join(', ') : 'Name only');
    };
    return [head('Team', el('a', { class: 'hub-button', href: 'admin-panel.html#users' }, 'Add or approve people')), el('p', { class: 'hub-muted' }, 'Choose what each person can open in each account. Someone with no access to an account does not see that it exists. Changes apply immediately.'),
      panel(null, null, table('Access of each person', ['Person', ...stores.map(store => store.name)], people.map(person => el('tr', {}, el('th', { scope: 'row' }, person.name || person.email, el('small', {}, [person.name && person.email, person.team, person.status !== 'active' && person.status].filter(Boolean).join(' · '))),
        ...stores.map(store => el('td', {}, summary(person, store), person.type !== 'super_admin' && can('admin.listings', 'edit') && button('Change', () => accessDialog(person, store, of(person, store)), { 'aria-label': 'Change what ' + (person.name || person.email) + ' can do in ' + store.name }))))), 'Nobody has been approved yet.'))];
  }
  function accessDialog(person, store, held) {
    const groups = [...new Set(abilities.map(([group]) => group))];
    const boxes = abilities.map(([group, label, needs]) => ({ group, label, needs, box: el('input', { type: 'checkbox', checked: needs.every(need => held.includes(need)), disabled: !needs.every(need => store.mine.includes(need)) }) }));
    const form = el('form', { onsubmit: run(async () => {
      // What was given in more detail elsewhere, and is not one of these choices, stays as it is.
      const covered = new Set(abilities.flatMap(([, , needs]) => needs));
      const wanted = new Set([...held.filter(permission => !covered.has(permission) && permission !== 'view_store'), ...boxes.filter(({ box }) => box.checked).flatMap(({ needs }) => needs)]);
      await rpc('hub_save_access', { p_user: person.id, p_store: store.id, p_permissions: [...wanted] });
      dialog.close(); await show(); say('Access saved.');
    }) }, groups.map(group => el('fieldset', {}, el('legend', {}, group), boxes.filter(entry => entry.group === group).map(({ label, box }) => el('label', { class: 'hub-check' }, box, label)))),
      el('div', { class: 'hub-row' }, el('button', { type: 'submit', class: 'hub-button primary' }, 'Save access'), el('button', { type: 'button', class: 'hub-button', onclick: () => boxes.forEach(({ box }) => { if (!box.disabled) box.checked = true; }) }, 'Tick all'), el('button', { type: 'button', class: 'hub-button danger', onclick: () => boxes.forEach(({ box }) => { if (!box.disabled) box.checked = false; }) }, 'No access')));
    open((person.name || person.email) + ' · ' + store.name, form);
  }

  // ---------------------------------------------------------------- frame
  const pages = [['overview', 'Overview', overview, () => true], ['accounts', 'Accounts', accounts, () => true], ['clients', 'Clients', clients, () => can('reports.clients')], ['team', 'Team', team, () => can('admin.listings')]];
  let turn = 0;
  async function show() {
    const mine = ++turn;
    const allowed = pages.filter(([, , , test]) => test());
    const [key, label, build] = allowed.find(([name]) => '#' + name === location.hash) ?? allowed[0];
    nav([...allowed.map(([name, text]) => [name, text, '#' + name]), ...(can('reports.monthly') ? [['monthly', 'Manual monthly reports', 'ebay-monthly-reports.html']] : [])], key);
    document.title = label + ' | eBay Reports & Listing';
    try {
      const content = await build();
      if (mine === turn) view.replaceChildren(...content.filter(Boolean));
    } catch (error) { if (mine === turn) problem(error); }
  }
  window.addEventListener('hashchange', () => { dialog.close(); show(); window.scrollTo(0, 0); });
  side(window.hub.sampleMode ? '' : el('a', { class: 'hub-button', href: '?sample=1' }, 'Sample data'));
  load().then(show).catch(problem);
})();
