// eBay Reports & Listing: overview, accounts, clients and team.
(() => {
  const { icon, count: countUp, parcelLine, missing, el, money, ago, day, levels, rank, markets, badge, levelBadge, change, rpc, server, say, run, button, dialog, open, field, select, table, panel, tile, lastDays, sparkline, chartPanel, nav, side, page, view, problem, can, keep, kept, busy } = window.hub;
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
    state = keep('accounts', await rpc('hub_accounts'));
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
    const flag = (count, label, tone) => el('span', { class: 'hub-flag ' + (count ? tone : '') }, el('b', {}, String(count)), ' ' + label);
    const total = (group, key) => sum(all, account => account[group][key]);

    const figure = (key, label, ...more) => el('div', {}, el('dt', {}, label), el('dd', {}, el('strong', {}, countUp('sales-' + key + currency, sales(key), value => money(value, currency, value >= 1000))), more));
    const inbox = (count, label, note, tone, address) => el('a', { class: 'hub-inbox-item ' + (count ? tone : ''), href: address }, el('strong', {}, countUp('inbox-' + label, count, value => String(Math.round(value)))), el('span', {}, label, el('small', {}, note)));
    const only = all.length === 1 ? all[0] : null;
    const toWork = (tab, show) => only ? accountLink(only, tab, show) : '#accounts';
    const jump = (tab, show) => () => { if (only) location.href = accountLink(only, tab, show); else document.querySelector('#attention').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    const action = total('cases', 'returns_action') + total('cases', 'inr_action');
    const pace = (key, before) => el('span', { class: 'hub-pace' }, change(sales(key), sales(before)));

    return [
      head('Overview', known.length > 1 ? field('Currency', select(known.map(code => [code, code]), currency, { onchange: event => { currency = event.target.value; show(); } })) : null, el('button', { type: 'button', class: 'hub-button', onclick: syncAll }, icon('sync'), 'Sync all')),
      el('div', { class: 'hub-top' },
        chartPanel('Sales', shown, today, currency, () => el('dl', { class: 'hub-figures' }, figure('today', 'Today', el('span', { class: 'hub-pace hub-muted' }, sum(shown, account => account.sales.orders_today) + ' orders')), figure('d7', 'Last 7 days', pace('d7', 'p7')), figure('d30', 'Last 30 days', pace('d30', 'p30')), figure('year', 'Year to date', pace('year', 'last_year')))),
        el('div', { class: 'hub-top-side' },
          el('section', { class: 'hub-panel hub-evaluation', 'aria-label': 'Next eBay seller evaluation' }, el('div', { class: 'hub-days' }, el('strong', {}, countUp('days', left, value => String(Math.round(value)))), el('span', {}, left === 1 ? 'day to eBay’s seller evaluation' : 'days to eBay’s seller evaluation', el('small', {}, new Date(next).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })))),
            el('div', { class: 'hub-track' }, el('i', { style: 'width:' + through + '%' })),
            el('div', { class: 'hub-flags' }, flag(all.filter(falls).length, 'set to drop', 'bad'), flag(all.filter(account => account.health.level === 'BELOW_STANDARD').length, 'below standard', 'bad'), flag(all.filter(rises).length, 'set to improve', 'good'))),
          el('nav', { class: 'hub-panel hub-inboxes', 'aria-label': 'Waiting for you' }, inbox(total('messages', 'unread'), 'Unread messages', total('messages', 'awaiting_reply') + ' to answer', 'warn', toWork('messages')), inbox(sum(all, cases), 'Returns and INR open', action ? action + ' need your answer' : 'None need your answer', 'bad', toWork('orders', 'cases')), inbox(total('orders', 'awaiting'), 'Awaiting dispatch', total('orders', 'late') ? total('orders', 'late') + ' are late' : 'None are late', total('orders', 'late') ? 'bad' : 'warn', toWork('orders', 'awaiting'))))),
      parcelLine([
        { label: 'To buy from supplier', note: 'No supplier order yet', count: total('orders', 'supplier_missing'), open: jump('orders', 'supplier_missing') },
        { label: 'To dispatch', note: total('orders', 'late') ? total('orders', 'late') + ' late' : 'None late', count: Math.max(0, total('orders', 'awaiting') - total('orders', 'supplier_missing')), late: total('orders', 'late'), open: jump('orders', 'awaiting') },
        { label: 'On the way', note: total('orders', 'overdue') ? total('orders', 'overdue') + ' past the delivery date' : 'All on time', count: total('orders', 'in_transit'), late: total('orders', 'overdue'), open: jump('orders', 'in_transit') },
        { label: 'Delivered', note: 'In the last 30 days', count: total('orders', 'delivered_30'), open: jump('orders', 'delivered') },
        { label: 'Returns and INR', note: action ? action + ' need your answer' : 'None need your answer', count: sum(all, cases), late: sum(all, cases), apart: true, bad: true, open: jump('orders', 'cases') }], el),
      attention(all),
      levelPanel(all)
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
    const section = panel('What needs attention', 'Press a number to open it.', table('Work waiting in each account', ['Account', ...work.map(([label]) => label)], rows, 'Nothing is waiting. Every account is up to date.'));
    section.id = 'attention';
    return section;
  }
  const warning = account => account.status === 'expired' ? badge('Reconnect', 'bad') : account.status !== 'connected' ? badge('Not connected', 'warn') : Object.keys(account.errors).length ? el('span', { class: 'hub-badge warn', title: Object.entries(account.errors).map(([part, text]) => part + ': ' + text).join('\n') }, 'Sync problem') : null;

  function levelPanel(accounts) {
    const row = (level, label) => { const now = accounts.filter(account => (account.health.level ?? null) === level).length; const later = accounts.filter(account => (account.health.projected ?? null) === level).length; return [level ? levelBadge(level) : label, String(now), String(later)]; };
    return panel('Seller levels', 'Now, and projected for ' + day(state.next_evaluation) + '.', table('Seller levels', ['Level', 'Now', 'Projected'], [row('TOP_RATED'), row('ABOVE_STANDARD'), row('BELOW_STANDARD'), row(null, 'Not known yet')]));
  }

  const head = (title, ...actions) => el('div', { class: 'hub-head' }, el('div', {}, el('h1', {}, title), el('p', { class: 'hub-muted' }, new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))), el('div', { class: 'hub-row' }, actions));
  const welcome = () => panel('No accounts yet', null, el('p', {}, can('listings.stores', 'add') ? 'Add your first eBay account. You sign in on eBay itself, so your password never comes here.' : 'Ask your admin to give you access to an account.'),
    el('div', { class: 'hub-row' }, can('listings.stores', 'add') && button('Connect account', () => connectDialog(), { class: 'hub-button primary' })));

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
        el('div', { class: 'hub-row tight' }, account.status === 'connected' ? button('Sync', async () => { await server('sync', { store: account.id }); await load(); show(); say(account.name + ' is up to date.'); }, { 'aria-label': 'Sync ' + account.name }) : account.permissions.includes('connect') && button('Connect', () => connectDialog(account), { class: 'hub-button primary', 'aria-label': 'Connect ' + account.name }),
          account.permissions.includes('connect') && button('Settings', () => settingsDialog(account), { 'aria-label': 'Settings for ' + account.name }))].map(cell => cell instanceof Element ? cell : String(cell))), 'No account matches.'));
    draw();
    const redraw = () => show();
    if (!state.accounts.length) return [head('Accounts'), welcome(), window.hub.super() && switches()];
    return [
      head('Accounts', button('Export CSV', () => window.hub.downloadCSV('ebay-accounts.csv', [['Account', 'Username', 'Marketplace', 'Client', 'Level', 'Projected', 'Currency', 'Today', 'Last 30 days', 'Prior 30 days', 'Awaiting dispatch', 'Unread', 'Returns open', 'INR open', 'Managed since'],
        ...rows.map(account => [account.name, account.username, markets[account.marketplace], account.client?.name, levels[account.health.level], levels[account.health.projected], account.currency, account.sales.today, account.sales.d30, account.sales.p30, account.orders.awaiting, account.messages.unread, account.cases.returns_open, account.cases.inr_open, account.managed_since])])),
        el('button', { type: 'button', class: 'hub-button', onclick: syncAll }, icon('sync'), 'Sync all'), can('listings.stores', 'add') && button('Connect account', () => connectDialog(), { class: 'hub-button primary' })),
      el('div', { class: 'hub-chips', role: 'group', 'aria-label': 'Show' }, filters.map(([key, label, test]) => el('button', { type: 'button', 'aria-pressed': String(key === filter), onclick: () => { filter = key; redraw(); } }, label + ' ', el('b', {}, String(state.accounts.filter(test).length))))),
      panel(null, null, el('div', { class: 'hub-row filters' }, el('input', { type: 'search', value: search, placeholder: 'Search accounts or clients', 'aria-label': 'Search accounts or clients', id: 'account-search', oninput: event => { search = event.target.value; redraw(); const again = document.querySelector('#account-search'); again.focus(); again.setSelectionRange(search.length, search.length); } }),
        select([['', 'All clients'], ...clients], client, { 'aria-label': 'Client', onchange: event => { client = event.target.value; redraw(); } }),
        select([['d30', 'Sort by last 30 days'], ['today', 'Sort by today'], ['awaiting', 'Sort by awaiting dispatch'], ['cases', 'Sort by returns and INR'], ['name', 'Sort by name']], sort, { 'aria-label': 'Sort by', onchange: event => { sort = event.target.value; redraw(); } })), state.accounts.length ? list : welcome()),
      window.hub.super() && switches()
    ];
  }
  const count = value => value ? el('b', { class: 'hub-number bad' }, String(value)) : String(value ?? '—');

  const liveSwitch = () => button(state.live_publishing ? 'Switch off' : 'Switch on', async () => {
        if (!state.live_publishing && !window.confirm('Allow people with permission to publish, change and end real eBay listings?')) return;
        const { ai_daily_limit: limit } = await rpc('listing_overview');
        await rpc('listing_save_config', { p_live: !state.live_publishing, p_ai_limit: limit ?? 100 });
        await load(); show();
      });
  const switches = () => panel('For Super Admins', null, el('div', { class: 'hub-settings' },
    el('div', {}, el('b', {}, 'Listing on live eBay accounts'), el('p', {}, state.live_publishing ? 'On. People with permission can list, change and end real listings.' : 'Off. Listings can be prepared and checked, but nothing goes live until you switch this on.'),
      liveSwitch()),
    el('div', {}, el('b', {}, 'ChatGPT'), el('p', {}, 'Writes titles and descriptions, and looks for missing specifics.'), el('a', { class: 'hub-button', href: '#setup' }, 'Open Setup'))));

  function leave({ url, state: started }) {
    if (!url) return;
    try { sessionStorage.setItem('bizconnect-connect-state', started); } catch {}
    location.href = url;
  }
  const connect = async store => leave(await server('connect', { store }));

  // Connecting: name and site, then one sign-in on eBay, by the person here or by the owner through a link.
  function connectDialog(known = null) {
    let store = known?.id, site = known?.marketplace ?? 'EBAY_GB';
    const name = el('input', { required: true, maxLength: 80, placeholder: 'For example, the shop name', onkeydown: event => { if (event.key === 'Enter') { event.preventDefault(); here.click(); } } });
    const more = select([['', 'Another country'], ...Object.entries(markets).filter(([key]) => !['EBAY_GB', 'EBAY_US'].includes(key))], '', { 'aria-label': 'Another country', onchange: event => pick(event.target.value || 'EBAY_GB') });
    const sites = [['EBAY_GB', 'United Kingdom'], ['EBAY_US', 'United States']].map(([key, label]) => el('button', { type: 'button', value: key, onclick: () => pick(key) }, label));
    function pick(key) {
      site = key;
      sites.forEach(button => button.setAttribute('aria-pressed', String(button.value === key)));
      if (sites.some(button => button.value === key)) more.value = '';
      more.classList.toggle('chosen', Boolean(more.value));
    }
    pick(site);
    // The account is saved when a way to sign in is chosen. One that was started before under this name is used again.
    async function save() {
      if (known) return known;
      if (!name.reportValidity()) return null;
      const label = name.value.trim();
      const before = state.accounts.find(account => account.name.toLowerCase() === label.toLowerCase());
      if (before?.status === 'connected') throw new Error('An account with this name is connected already. Choose another name.');
      if (before && before.marketplace !== site) throw new Error('This name is used already for ' + markets[before.marketplace] + '. Choose another name.');
      store ??= before?.id ?? await rpc('listing_save_store', { p_id: null, p_name: label, p_marketplace: site, p_environment: 'production' });
      return { id: store, name: label };
    }
    const here = button('', async () => { const account = await save(); if (account) await connect(account.id); }, { class: 'hub-button primary' });
    here.append('Sign in on eBay', icon('open'));
    const owner = button('', async () => { const account = await save(); if (account) await ownerLink(account); });
    owner.append(icon('link'), 'Create a link for the owner');
    open(known ? 'Connect ' + known.name : 'Connect an eBay account',
      !known && field('Account name', name),
      !known && el('div', { class: 'hub-field' }, el('span', {}, 'Where it sells'), el('div', { class: 'hub-sites', role: 'group', 'aria-label': 'Where it sells' }, sites, more)),
      el('div', { class: 'hub-way' }, here, el('p', {}, 'eBay opens. Sign in with the selling account and press Agree. eBay then brings you back here.')),
      el('div', { class: 'hub-way' }, owner, el('p', {}, 'For an owner in another place, such as the UK or the US. They sign in on their own computer, and you never need their password.')));
    if (!known) name.focus();
  }
  async function ownerLink(account) {
    const token = await rpc('hub_invite', { p_store: account.id });
    const address = new URL('ebay-connect.html?invite=' + token, location.href).href;
    const box = el('input', { readOnly: true, value: address, 'aria-label': 'Link for the owner', onfocus: event => event.target.select() });
    const waiting = el('p', { class: 'hub-working', role: 'status' }, 'Waiting for the owner. You can also close this and come back later.');
    open('Link for ' + account.name, el('p', {}, 'Send this link to the owner of the account, and to nobody else. It works once, for 48 hours.'),
      el('div', { class: 'hub-row hub-copy' }, box, button('Copy link', async () => { await navigator.clipboard.writeText(address); say('Link copied.'); }, { class: 'hub-button primary' })), waiting);
    await load(); show();
    // Notices by itself when the owner has finished.
    while (dialog.open && waiting.isConnected) {
      await new Promise(done => setTimeout(done, 8000));
      if (!dialog.open || !waiting.isConnected || document.hidden) continue;
      try { await load(); } catch { continue; }
      const now = state.accounts.find(entry => entry.id === account.id);
      if (now?.status === 'connected' && waiting.isConnected) { show(); return welcomeAccount(now); }
    }
  }

  async function settingsDialog(account) {
    const list = can('reports.clients') ? (await rpc('hub_clients')).clients : null;
    const form = el('form', { onsubmit: run(async () => {
      if (form.elements.name.value.trim() !== account.name) await rpc('listing_save_store', { p_id: account.id, p_name: form.elements.name.value, p_marketplace: account.marketplace, p_environment: account.environment });
      await rpc('hub_save_account', { p_store: account.id, p_client: form.elements.client ? form.elements.client.value || null : account.client?.id ?? null, p_since: form.elements.since.value || null });
      dialog.close(); await load(); show(); say('Account saved.');
    }) }, field('Name', el('input', { name: 'name', required: true, maxLength: 80, value: account.name })),
      list && field('Client', select([['', 'No client'], ...list.map(entry => [entry.id, entry.name])], account.client?.id ?? '', { name: 'client', disabled: !can('reports.clients', 'edit') })), field('Managed since', el('input', { name: 'since', type: 'date', value: account.managed_since })),
      el('div', { class: 'hub-row' }, el('button', { type: 'submit', class: 'hub-button primary' }, 'Save'), button(account.status === 'connected' ? 'Reconnect to eBay' : 'Connect to eBay', () => connectDialog(account)),
        account.status === 'connected' && button('Test connection', async () => { await runTest(account); }), account.status === 'connected' && button('Disconnect', async () => { if (!window.confirm('Disconnect ' + account.name + '? Its orders and reports stay here, but nothing new is read from eBay.')) return; await server('disconnect', { store: account.id }); dialog.close(); await load(); show(); }, { class: 'hub-button danger' })));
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

  // ---------------------------------------------------------------- setup
  const project = 'https://supabase.com/dashboard/project/crcqdkpaofrvkbfmdsls/';
  const redirect = 'https://www.bizconnectcommerce.com/ebay-connect.html';
  const fileText = async name => { const response = await fetch(name, { cache: 'no-store' }); if (!response.ok) throw new Error('The file ' + name + ' could not be read.'); return response.text(); };
  const copyText = async (text, done) => { await navigator.clipboard.writeText(text); say(done); };
  // Supabase's editor takes one file most easily, so the two parts are joined.
  const functionText = async () => (await fileText('ebay-listings-tools.ts')) + '\n' + (await fileText('ebay-listings.ts')).replace(/import \{[^}]*\} from '\.\/ebay-listings-tools\.ts';\n/, '');
  const copy = (label, work) => button('', work, { 'aria-label': label });
  const copyButton = (label, work) => { const made = copy(label, work); made.replaceChildren(icon('copy'), label); return made; };
  const outside = (label, address) => el('a', { class: 'hub-button', href: address, target: '_blank', rel: 'noopener' }, icon('open'), label);
  const checkNames = { 'sign-in': 'Sign-in', orders: 'Orders', listings: 'Listings', returns: 'Returns', inr: 'Items not received', messages: 'Messages', health: 'Account health', money: 'Fees and payouts', ads: 'Promoted Listings', policies: 'Business policies' };
  const results = new Map();
  const checkList = checks => el('ul', { class: 'hub-checks' }, checks.map((check, index) => el('li', { class: check.ok ? 'ok' : 'no', style: '--at:' + index }, icon(check.ok ? 'check' : 'close'), el('span', {}, el('b', {}, checkNames[check.key] ?? check.key), el('small', {}, check.detail)))));
  async function runTest(account) {
    open('Testing ' + account.name, el('p', { class: 'hub-working' }, 'Asking eBay for one small thing from each area. Nothing on the account changes.'));
    let checks;
    try { ({ checks } = await server('test', { store: account.id })); } catch (error) { checks = [{ key: 'sign-in', ok: false, detail: error.message }]; }
    results.set(account.id, checks);
    const wrong = checks.filter(check => !check.ok).length;
    open(wrong ? wrong + (wrong === 1 ? ' thing needs' : ' things need') + ' attention' : account.name + ' is ready', checkList(checks), wrong ? el('p', { class: 'hub-muted' }, 'A line about permission means that the eBay app itself has not been given that access. Ask eBay developer support for it, then reconnect the account. The other areas keep working.') : null);
    if (location.hash === '#setup') show();
  }

  // The key goes straight to the server function, which keeps it encrypted. It is never shown again.
  const models = [['gpt-6-luna', 'GPT-6 Luna, the cheapest'], ['gpt-6.1-terra', 'GPT-6.1 Terra, better writing'], ['gpt-6.2-sol', 'GPT-6.2 Sol, best writing, costs more']];
  function chatPanel(chat, ready, possible) {
    const key = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: ready ? 'Saved. Paste a new key to replace it.' : 'sk-…', maxLength: 400 });
    const model = select(models.some(([name]) => name === chat?.model) || !chat?.model ? models : [[chat.model, chat.model], ...models], chat?.model ?? 'gpt-6-luna');
    const limit = el('input', { type: 'number', min: 0, max: 5000, step: 1, value: chat?.limit ?? 100 });
    const form = el('form', { onsubmit: run(async () => {
      if (!possible) throw new Error('Finish steps 1 and 2 first.');
      await server('save-ai', { openai: key.value.trim() || null, model: model.value, limit: limit.value });
      key.value = '';
      await show();
      say('ChatGPT is ready in New Listing.');
    }) }, el('div', { class: 'hub-grid' }, field('OpenAI API key', key), field('Model', model), field('Uses for each person a day', limit)), el('div', { class: 'hub-row' }, el('button', { type: 'submit', class: 'hub-button primary' }, ready ? 'Save changes' : 'Connect ChatGPT'), outside('Get a key', 'https://platform.openai.com/api-keys'), outside('Add credit', 'https://platform.openai.com/settings/organization/billing/overview'),
      ready && button('Disconnect', async () => { if (window.confirm('Disconnect ChatGPT for everyone?')) { await server('save-ai', { off: true }); await show(); } }, { class: 'hub-button danger' })));
    return panel('ChatGPT', badge(ready ? 'Connected' : 'Not connected', ready ? 'good' : ''), el('p', {}, 'Everyone who makes listings can use it by pressing a ChatGPT button. A ChatGPT login or a Plus plan does not work for this: OpenAI needs an API key with its own credit. The key is kept encrypted and nobody can read it here.'), form);
  }

  async function setup() {
    let database = Boolean(state);
    if (!database) try { await load(); database = true; } catch (error) { if (!missing(error)) throw error; }
    let checks = null, trouble = '';
    try { ({ checks } = await server('setup', {}, 30000)); } catch (error) { trouble = error.message; }
    const found = key => checks?.find(check => check.key === key);
    const chat = database ? await rpc('hub_ai').catch(error => { if (!missing(error)) throw error; return null; }) : null;
    const keys = found('ebay-keys'), app = found('ebay-app');
    const list = state?.accounts ?? [];
    const connected = list.filter(account => account.status === 'connected');
    const passed = connected.filter(account => results.get(account.id)?.every(check => check.ok));
    const steps = [
      { title: 'Install the database', done: database, text: 'Copy the script, paste it into the Supabase SQL editor and press Run. It either finishes completely or changes nothing.', note: database ? 'Installed.' : 'Not installed yet.',
        actions: () => [copyButton('Copy database script', async () => copyText((await fileText('listings.sql')).replace(/^commit;/m, '') + '\n' + (await fileText('ebay-hub.sql')).replace(/^(begin|commit);/gm, '') + '\n' + (await fileText('ebay-listing-studio.sql')).replace(/^begin;/m, ''), 'Database script copied.')), outside('Open SQL editor', project + 'sql/new')] },
      { title: 'Deploy the server function', done: Boolean(checks), text: 'In Supabase choose Deploy a new function, then Via Editor. Name it ebay-listings, replace everything in the editor with the copied code, and deploy. Then open its settings and switch off “Verify JWT”. Do the same with ebay-account-deletion, which exists already: only replace its code.', note: checks ? 'It answers.' : trouble.includes('deployed') ? 'Not deployed yet.' : trouble,
        actions: () => [copyButton('Copy ebay-listings', async () => copyText(await functionText(), 'Function code copied.')), copyButton('Copy ebay-account-deletion', async () => copyText(await fileText('ebay-account-deletion.ts'), 'Function code copied.')), outside('Open functions', project + 'functions')] },
      { title: 'Add the eBay app keys', done: Boolean(keys?.ok && app?.ok), text: 'On eBay’s developer site open User Tokens for your Production keys, and check that the address below is the “auth accepted URL” and the “auth declined URL” of the redirect. The keys are kept in Supabase as the secrets EBAY_CLIENT_ID and EBAY_CLIENT_SECRET.', note: !checks ? 'Checked after step 2.' : keys.ok ? app.detail : keys.detail,
        actions: () => [copyButton('Copy redirect address', async () => copyText(redirect, 'Address copied.')), outside('Open eBay developer site', 'https://developer.ebay.com/my/auth/?env=production&index=0'), outside('Open secrets', project + 'functions/secrets')] },
      { title: 'Connect an eBay account', done: connected.length > 0, text: 'Sign in on eBay yourself, or send the owner of the account a link.', note: connected.length ? connected.length + (connected.length === 1 ? ' account is connected.' : ' accounts are connected.') : 'No account is connected yet.',
        actions: () => [button('Connect account', () => connectDialog(), { class: 'hub-button primary', disabled: !(database && keys?.ok) })] },
      { title: 'Test each account', done: connected.length > 0 && passed.length === connected.length, text: 'The test reads one small thing from every area: orders, listings, returns, messages, health, fees, ads and policies. It changes nothing on eBay.', note: connected.length ? passed.length + ' of ' + connected.length + ' passed.' : 'Connect an account first.',
        actions: () => [], more: () => connected.length ? el('div', { class: 'hub-tests' }, connected.map(account => { const checks = results.get(account.id); const wrong = checks?.filter(check => !check.ok).length; return el('div', {}, el('b', {}, account.name, el('small', {}, (account.username ?? '') + ' on ' + markets[account.marketplace])), !checks ? el('span', { class: 'hub-muted' }, 'Not tested today') : wrong ? badge(wrong + ' to fix', 'bad') : badge('Ready', 'good'), checks && button('See results', () => open(account.name, checkList(checks))), button(checks ? 'Test again' : 'Run test', () => runTest(account), { class: 'hub-button primary', 'aria-label': 'Test ' + account.name })); })) : null },
      { title: 'Allow live listing', done: Boolean(state?.live_publishing), text: 'Until this is on, listings can be prepared and checked but never go live. Switch it on after the tests pass, and list one trial item first.', note: state?.live_publishing ? 'On.' : 'Off.', actions: () => database ? [liveSwitch()] : [] }
    ];
    const done = steps.filter(step => step.done).length;
    const current = steps.findIndex(step => !step.done);
    const extra = (title, ok, text, ...actions) => el('div', {}, el('b', {}, title, ' ', badge(ok ? 'Ready' : 'Not set up', ok ? 'good' : '')), el('p', {}, text), el('div', { class: 'hub-row' }, actions));
    return [
      head('Setup', button('Check again', async () => { state = null; await show(); }, {})),
      el('section', { class: 'hub-panel hub-progress' }, el('div', {}, el('h2', {}, done === steps.length ? 'Everything is ready' : done + ' of ' + steps.length + ' steps are done'), el('p', { class: 'hub-muted' }, done === steps.length ? 'You can add more accounts at any time.' : 'Next: ' + steps[current].title[0].toLowerCase() + steps[current].title.slice(1) + '.')), el('div', { class: 'hub-track', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': steps.length, 'aria-valuenow': done, 'aria-label': 'Setup progress' }, el('i', { style: 'width:' + done / steps.length * 100 + '%' }))),
      el('ol', { class: 'hub-steps' }, steps.map((step, index) => el('li', { class: step.done ? 'done' : index === current ? 'now' : '' }, el('span', { class: 'mark' }, step.done ? icon('check') : String(index + 1)), el('details', { open: index === current || (index === 4 && connected.length > 0) }, el('summary', {}, el('b', {}, step.title), el('span', { class: 'hub-muted' }, step.note)), el('p', {}, step.text), step.more?.(), el('div', { class: 'hub-row' }, step.actions()))))),
      chatPanel(chat, found('chatgpt')?.ok === true, database && Boolean(checks)),
      panel('Not needed for the first test', null, el('div', { class: 'hub-settings' },
        extra('Google Sheet', list.some(account => account.sheet), 'Link it inside an account, under Orders.', copyButton('Copy sheet script', async () => copyText(await fileText('ebay-orders-sheet.gs'), 'Sheet script copied.'))))),
      panel('Working from another country', null, el('div', { class: 'hub-prose' },
        el('p', {}, 'Your team can use this website from Pakistan for UK and US accounts. Orders, listings and messages travel between our server and eBay, using the permission the owner gave. eBay does not see the computers of the people who work here.'),
        el('p', {}, 'The one moment that comes from a person’s own computer is the sign-in on eBay. Let the owner do it with the link, on the device they always use. eBay can still ask any account to confirm its details, so the owner’s registered name, address and bank must be real and up to date.'),
        el('p', {}, 'If someone also needs to open eBay itself, use eBay’s own Team Access: the owner invites them, and nobody shares a password.'), el('div', { class: 'hub-row' }, outside('How Team Access works', 'https://www.ebay.co.uk/help/account/team-access/team-access?id=5197'))))
    ];
  }

  // ---------------------------------------------------------------- frame
  const pages = [['overview', 'Overview', overview, () => true], ['accounts', 'Accounts', accounts, () => true], ['clients', 'Clients', clients, () => can('reports.clients')], ['team', 'Team', team, () => can('admin.listings')], ['setup', 'Setup', setup, () => window.hub.super()]];
  let turn = 0;
  async function show() {
    if (!state && location.hash !== '#setup') {
      try { await load(); } catch (error) { return problem(error); }
    }
    const mine = ++turn;
    const allowed = pages.filter(([, , , test]) => test());
    const [key, label, build] = allowed.find(([name]) => '#' + name === location.hash) ?? allowed[0];
    nav([...allowed.map(([name, text]) => [name, text, '#' + name]), ...(can('reports.monthly') ? [['monthly', 'Manual monthly reports', 'ebay-monthly-reports.html']] : [])], key);
    document.title = label + ' | eBay Reports & Listing';
    try {
      const content = await build();
      if (mine === turn) window.hubMotion.change(() => view.replaceChildren(...content.filter(Boolean)));
    } catch (error) { if (mine === turn) problem(error); }
  }
  window.addEventListener('hashchange', () => { dialog.close(); show(); window.scrollTo(0, 0); });
  side();
  // Back from eBay after connecting: test the account, then fetch its orders.
  const arrived = new URLSearchParams(location.search).get('tested');
  if (arrived) history.replaceState(null, '', location.pathname + location.hash);
  async function firstLook() {
    const account = arrived && state?.accounts.find(entry => entry.id === arrived);
    if (account) await welcomeAccount(account);
  }
  async function welcomeAccount(account) {
    await runTest(account);
    if (!results.get(account.id).find(check => check.key === 'sign-in')?.ok) return;
    say('Fetching the orders of ' + account.name + '. A year of orders can take several minutes, and it carries on if you close this page.');
    await server('sync', { store: account.id });
    await load();
    if (!dialog.open) show();
    say(account.name + ' is connected and its first orders are here.');
  }
  const before = arrived ? null : kept('accounts');
  if (before) { state = before; show(); }
  const same = JSON.stringify(before);
  load().then(() => { if (JSON.stringify(state) !== same && (!before || !busy())) return show(); }).then(run(firstLook)).catch(error => {
    // Nothing is installed yet: a Super Admin goes straight to what has to be done.
    if (!missing(error) || !window.hub.super()) return problem(error);
    if (location.hash !== '#setup') history.replaceState(null, '', '#setup');
    show();
  });
})();
