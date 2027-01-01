// One eBay account: overview, new listing, listings, orders, messages, health, bank check and reports.
(() => {
  const { icon, count, parcelLine, el, money, ago, day, levels, markets, badge, levelBadge, change, rpc, server, say, run, button, dialog, open, field, select, table, panel, tile, chartPanel, nav, side, page, view, problem, keep, kept, busy } = window.hub;
  const { start, editor, listings, pager } = window.hubListing;
  const id = new URLSearchParams(location.search).get('id');
  let account;
  let draft = null;
  const may = permission => account.permissions.includes(permission);
  const go = section => { location.hash = section; };
  const load = async () => { account = keep('account:' + id, await rpc('hub_account', { p_store: id })); };
  const syncButton = work => { const made = button('', work, { 'aria-label': 'Sync with eBay' }); made.replaceChildren(icon('sync'), 'Sync'); return made; };
  const head = (title, ...actions) => el('div', { class: 'hub-head' }, el('div', {}, el('h1', {}, title), el('p', { class: 'hub-muted' }, (title === account.name ? 'eBay ' : account.name + ', ') + markets[account.marketplace] + '. Synced ' + ago(account.synced_at).toLowerCase() + '.')), el('div', { class: 'hub-row' }, actions));
  const sync = () => account.status === 'connected' && syncButton(async () => { say('Reading from eBay. This can take a minute.'); await server('sync', { store: id }); await load(); await show(); say('Up to date.'); });

  // ---------------------------------------------------------------- overview
  const toOrders = filter => () => { Object.assign(orderView, { filter, search: '', offset: 0 }); go('orders'); };
  const jump = (label, value, filter, tone, note) => el('button', { type: 'button', class: 'hub-jump ' + (Number(value) ? tone : ''), onclick: filter === 'messages' ? () => go('messages') : toOrders(filter) }, el('strong', {}, String(value ?? '—')), el('span', {}, label), note && el('small', {}, note));
  function overview() {
    const { sales, orders, cases, messages, health, currency } = account;
    return [
      head(account.name, account.client && badge(account.client.name), levelBadge(health.level), sync()),
      problems(),
      sales.days && el('dl', { class: 'hub-tiles' }, tile('Sales today', money(sales.today, currency), el('span', { class: 'hub-muted' }, sales.orders_today + ' orders')), tile('Last 7 days', money(sales.d7, currency, true), change(sales.d7, sales.p7)), tile('Last 30 days', money(sales.d30, currency, true), change(sales.d30, sales.p30)), tile('Year to date', money(sales.year, currency, true), change(sales.year, sales.last_year)),
        account.listings.active !== undefined && tile('Active listings', String(account.listings.active), el('span', { class: 'hub-muted' }, account.listings.out_of_stock + ' out of stock'))),
      orders.awaiting !== undefined && parcelLine([
        { label: 'To buy from supplier', note: 'No supplier order yet', count: orders.supplier_missing, open: toOrders('supplier_missing') },
        { label: 'To dispatch', note: orders.late ? orders.late + ' late' : 'None late', count: Math.max(0, orders.awaiting - orders.supplier_missing), late: orders.late, open: toOrders('awaiting') },
        { label: 'On the way', note: orders.overdue ? orders.overdue + ' past the delivery date' : 'All on time', count: orders.in_transit, late: orders.overdue, open: toOrders('in_transit') },
        { label: 'Delivered', note: 'In the last 30 days', count: orders.delivered_30, open: toOrders('delivered') },
        { label: 'Returns and INR', note: (cases.returns_action + cases.inr_action) + ' need your answer', count: cases.returns_open + cases.inr_open, late: cases.returns_open + cases.inr_open, apart: true, bad: true, open: toOrders('cases') }], el),
      panel('What needs attention', 'Press one to open it.', el('div', { class: 'hub-jumps' },
        jump('INR open', cases.inr_open, 'cases', 'bad', cases.inr_action ? cases.inr_action + ' need your answer' : null), jump('Returns open', cases.returns_open, 'cases', 'bad', cases.returns_action ? cases.returns_action + ' need your answer' : null), jump('Escalated to eBay', cases.escalated, 'cases', 'bad'),
        jump('Messages to answer', messages.awaiting_reply, 'messages', 'warn', messages.unread ? messages.unread + ' unread' : null), jump('Awaiting dispatch', orders.awaiting, 'awaiting', 'warn'), jump('Late dispatch', orders.late, 'late', 'bad'), jump('No supplier order', orders.supplier_missing, 'supplier_missing', 'warn'),
        jump('Tracking pending', orders.tracking_missing, 'tracking_missing', 'warn'), jump('Not delivered yet', orders.in_transit, 'in_transit', ''), jump('Past delivery date', orders.overdue, 'overdue', 'bad'), jump('Supplier refund waiting', orders.source_waiting, 'source_waiting', 'warn'))),
      sales.days && chartPanel('Sales', [account], account.today, currency)
    ];
  }
  function problems() {
    const list = Object.entries(account.errors);
    if (account.status !== 'connected') return el('div', { class: 'hub-problems bad' }, el('b', {}, account.status === 'expired' ? 'eBay access has ended' : 'Not connected to eBay'), el('p', {}, 'Nothing new is read until it is connected on the ', el('a', { href: page('ebay-reports.html', {}, 'accounts') }, 'Accounts page'), '.'));
    return list.length ? el('div', { class: 'hub-problems warn' }, el('b', {}, 'Some things could not be read last time'), el('ul', {}, list.map(([part, text]) => el('li', {}, part[0].toUpperCase() + part.slice(1) + ': ' + text)))) : null;
  }

  // ---------------------------------------------------------------- orders
  const orderView = { filter: new URLSearchParams(location.search).get('show') ?? 'all', search: '', offset: 0 };
  const stages = { awaiting: ['Awaiting dispatch', 'warn'], shipped: ['On its way', 'info'], delivered: ['Delivered', 'good'], cancelled: ['Cancelled', ''], unconfirmed: ['Delivery not confirmed', ''], refunded: ['Refunded', ''] };
  const refunds = [['none', 'No refund needed'], ['waiting', 'Waiting for the supplier'], ['received', 'Received'], ['refused', 'Supplier refused']];
  async function orders() {
    const { rows, total } = await rpc('hub_orders', { p_store: id, p_filter: orderView.filter, p_search: orderView.search, p_offset: orderView.offset });
    const counts = account.orders;
    const openCases = (account.cases.returns_open ?? 0) + (account.cases.inr_open ?? 0);
    const chips = [['all', 'All'], ['awaiting', 'Awaiting dispatch', counts.awaiting], ['late', 'Late', counts.late], ['supplier_missing', 'No supplier order', counts.supplier_missing], ['tracking_missing', 'Tracking pending', counts.tracking_missing], ['in_transit', 'Not delivered yet', counts.in_transit], ['overdue', 'Past delivery date', counts.overdue], ['delivered', 'Delivered'], ['cases', 'Return or INR open', openCases], ['source_waiting', 'Supplier refund waiting', counts.source_waiting]];
    const ready = rows.filter(row => row.tracking && row.carrier && !row.tracking_sent && row.stage !== 'cancelled');
    const cases = openCases && orderView.filter === 'cases' ? await rpc('hub_cases', { p_store: id, p_open: true }) : [];
    const pick = async (filter, extra = {}) => { Object.assign(orderView, { filter, offset: 0, ...extra }); await show(); };
    return [
      head('Orders', may('edit_orders') && ready.length > 0 && button('Send ' + ready.length + ' tracking to eBay', () => sendTracking(ready)), may('edit_orders') && may('connect') && button(account.sheet ? 'Google Sheet ✓' : 'Link Google Sheet', sheetDialog), sync()),
      problems(),
      el('div', { class: 'hub-chips', role: 'group', 'aria-label': 'Show' }, chips.map(([key, label, count]) => el('button', { type: 'button', 'aria-pressed': String(key === orderView.filter), onclick: () => pick(key) }, label, count !== undefined && el('b', {}, ' ' + count)))),
      cases.length > 0 && panel('Open returns and items not received', 'Answer them on eBay before the date shown.', table('Open cases', ['Type', 'Order', 'Buyer', 'Reason', 'Status', 'Answer by', 'Amount', 'Supplier refund'], cases.map(entry => [badge(entry.kind === 'inr' ? 'Not received' : 'Return', 'bad'), el('span', {}, entry.title || 'Item', el('small', {}, entry.order_id ?? '')), entry.buyer ?? '—', entry.reason || '—', el('span', {}, entry.status, entry.escalated && badge('With eBay', 'bad'), entry.needs_action && badge('Your turn', 'warn')), day(entry.respond_by), money(entry.amount, account.currency), refunds.find(([key]) => key === entry.source_refund)?.[1] ?? '—']))),
      panel(null, null, el('form', { class: 'hub-row filters', onsubmit: run(async event => pick(orderView.filter, { search: event.target.elements.search.value.trim() })) }, el('input', { type: 'search', name: 'search', value: orderView.search, placeholder: 'Search order, buyer, item, supplier order or tracking', 'aria-label': 'Search orders' }), el('button', { type: 'submit', class: 'hub-button' }, 'Search')),
        table('Orders', ['Order', 'Item', 'Total', 'Status', 'Supplier order', 'Tracking', 'Return', ''], rows.map(row => [el('span', { class: 'hub-strong' }, row.order_id, el('small', {}, day(row.ordered_at) + ' · ' + (row.buyer ?? 'closed account'))), el('span', {}, row.title, el('small', {}, [row.quantity > 1 && row.quantity + ' ×', row.variation, row.sku].filter(Boolean).join(' · '))), el('span', {}, money(row.total, row.currency), row.refunded > 0 && el('small', {}, money(row.refunded, row.currency) + ' refunded')),
          el('span', {}, badge(...stages[row.stage]), el('small', {}, row.stage === 'awaiting' ? 'Send by ' + day(row.ship_by) : row.stage === 'shipped' ? 'Due ' + day(row.deliver_by) : row.stage === 'delivered' ? day(row.delivered_at) : '')),
          row.supplier_order ? el('span', {}, row.supplier_order, row.supplier_cost != null && el('small', {}, money(row.supplier_cost, row.currency))) : row.stage === 'awaiting' ? badge('Missing', 'warn') : '—', row.tracking ? el('span', {}, row.tracking, el('small', {}, (row.carrier ?? 'No carrier') + (row.tracking_sent ? ' · on eBay' : ' · not on eBay yet'))) : ['awaiting', 'shipped'].includes(row.stage) ? badge('Pending', 'warn') : '—',
          row.cases.length || row.source_refund !== 'none' ? el('span', {}, row.cases.map(entry => badge((entry.kind === 'inr' ? 'INR ' : 'Return ') + (entry.open ? 'open' : 'closed'), entry.open ? 'bad' : '')), row.source_refund !== 'none' && el('small', {}, 'Supplier refund ' + row.source_refund)) : '—', button(may('edit_orders') ? 'Update' : 'Details', () => orderDialog(row), { 'aria-label': 'Open order ' + row.order_id })]), 'No orders here.'),
        pager(total, orderView, 50, show))
    ];
  }
  async function sendTracking(rows) {
    if (!window.confirm('Send tracking for ' + rows.length + (rows.length === 1 ? ' order' : ' orders') + ' to eBay? eBay marks them as dispatched and tells the buyers.')) return;
    const { sent, problems: failed } = await server('send-tracking', { store: id, orders: [...new Set(rows.map(row => row.order_id))] });
    await load(); await show();
    say(failed.length ? failed.join(' ') : sent + ' sent to eBay.', failed.length > 0);
  }
  function orderDialog(row) {
    const edit = may('edit_orders');
    const to = row.ship_to ?? {};
    const box = (name, value, properties = {}) => el('input', { name, value: value ?? '', disabled: !edit, ...properties });
    const form = el('form', { onsubmit: run(async () => {
      const changes = {};
      for (const [name, value] of new FormData(form)) if (String(value) !== String(row[name] ?? '')) changes[name] = value;
      if (Object.keys(changes).length) await rpc('hub_save_order', { p_store: id, p_order: row.order_id, p_line: row.line_id, p_changes: changes });
      dialog.close(); await load(); await show(); say('Order saved.');
    }) },
      el('p', {}, el('b', {}, row.title), el('br'), row.quantity + ' × · ' + money(row.total, row.currency)), el('p', { class: 'hub-address' }, [to.name, to.line1, to.line2, to.city, to.state, to.postcode, to.country, to.phone].filter(Boolean).join('\n') || 'No address'),
      el('div', { class: 'hub-grid' }, field('Supplier order number', box('supplier_order', row.supplier_order, { maxLength: 80 })), may('view_costs') && field('Supplier cost (' + row.currency + ')', box('supplier_cost', row.supplier_cost, { type: 'number', min: 0, step: 0.01 }), 'For this line.'), field('Carrier', box('carrier', row.carrier, { maxLength: 60, placeholder: 'Royal Mail, Yodel, Evri…' })), field('Tracking number', box('tracking', row.tracking, { maxLength: 60 }), row.tracking_sent ? 'eBay has this number.' : null),
        field('Refund from the supplier', select(refunds, row.source_refund, { name: 'source_refund', disabled: !edit })), may('view_costs') && field('Refund amount (' + row.currency + ')', box('source_refund_amount', row.source_refund_amount, { type: 'number', min: 0, step: 0.01 }))), field('Note', box('note', row.note, { maxLength: 500 })),
      edit && el('div', { class: 'hub-row' }, el('button', { type: 'submit', class: 'hub-button primary' }, 'Save'), row.tracking && row.carrier && !row.tracking_sent && button('Send tracking to eBay', async () => { dialog.close(); await sendTracking([row]); })));
    open('Order ' + row.order_id, form);
  }
  function sheetDialog() {
    const form = el('form', { onsubmit: run(async () => {
      await rpc('hub_save_sheet', { p_store: id, p_url: form.elements.url.value, p_key: form.elements.key.value });
      dialog.close(); await load(); await show(); say('Google Sheet linked. Orders appear there within a few minutes, or press Sync.');
    }) }, el('ol', {}, ['Open your Google Sheet, then Extensions → Apps Script.', 'Paste the whole of ebay-orders-sheet.gs, save, and run setupOrders. Copy the connection key it shows.', 'Press Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone. Copy the web app address.', 'Paste both here. Every account can use the same sheet: each gets its own tab.'].map(text => el('li', {}, text))),
      field('Web app address', el('input', { name: 'url', type: 'url', required: true, value: account.sheet ?? '', placeholder: 'https://script.google.com/macros/s/…/exec' })), field('Connection key', el('input', { name: 'key', type: 'password', required: true, autocomplete: 'off', minLength: 32 })),
      el('p', { class: 'hub-muted' }, 'In the sheet, the team fills in the green columns: supplier order number, cost, carrier and tracking. They come back here at the next sync. Buyer addresses stay on this website.'),
      el('div', { class: 'hub-row' }, el('button', { type: 'submit', class: 'hub-button primary' }, account.sheet ? 'Save' : 'Link sheet'), account.sheet && button('Unlink', async () => { await rpc('hub_save_sheet', { p_store: id, p_url: '', p_key: '' }); dialog.close(); await load(); await show(); }, { class: 'hub-button danger' })));
    open('Google Sheet for orders', form);
  }

  // ---------------------------------------------------------------- messages
  const stageNames = { ordered: 'When someone orders', dispatched: 'When it is dispatched', delivered: 'When it is delivered', message: 'First message from a buyer', return: 'When a return opens', inr: 'When “not received” opens', manual: 'Only when I choose it' };
  let thread = null;
  let onlyWaiting = false;
  async function messages() {
    const [threads, templates] = await Promise.all([rpc('hub_threads', { p_store: id, p_unanswered: onlyWaiting }), rpc('hub_templates', { p_store: id })]);
    const chosen = threads.find(entry => entry.thread_id === thread);
    const conversation = el('div', { class: 'hub-conversation' });
    if (chosen) {
      const list = await rpc('hub_thread', { p_store: id, p_thread: chosen.thread_id });
      const text = el('textarea', { name: 'text', rows: 4, maxLength: 2000, required: true, placeholder: 'Write a reply', 'aria-label': 'Reply' });
      const fill = body => body.replaceAll('{buyer}', chosen.buyer).replaceAll('{item}', chosen.title || 'your item').replaceAll('{store}', account.name);
      conversation.append(...[el('h2', {}, chosen.buyer, el('small', {}, chosen.title)), el('div', { class: 'hub-bubbles', tabIndex: 0, role: 'log', 'aria-label': 'Messages with ' + chosen.buyer }, list.map(message => el('div', { class: 'hub-bubble' + (message.mine ? ' mine' : '') }, el('p', {}, message.body), el('small', {}, (message.mine ? 'You · ' : '') + ago(message.at))))),
        may('send_messages') && el('form', { onsubmit: run(async () => {
          if (/\{\w+\}/.test(text.value)) throw new Error('Replace the words in curly brackets first.');
          await server('message', { store: id, thread: chosen.thread_id, text: text.value });
          await load(); await show(); say('Reply sent.');
        }) }, select([['', 'Use a template…'], ...templates.map(entry => [entry.id, entry.name])], '', { 'aria-label': 'Template', onchange: event => { const found = templates.find(entry => entry.id === event.target.value); if (found) text.value = fill(found.body); event.target.value = ''; } }), text, el('button', { type: 'submit', class: 'hub-button primary' }, 'Send reply'))].filter(Boolean));
      setTimeout(() => { const box = conversation.querySelector('.hub-bubbles'); if (box) box.scrollTop = box.scrollHeight; });
      if (chosen.unread) server('read-message', { store: id, thread: chosen.thread_id }).then(load).catch(() => {});
    } else conversation.append(el('p', { class: 'hub-empty' }, 'Choose a conversation.'));
    return [
      head('Messages', sync()), problems(),
      el('div', { class: 'hub-chips', role: 'group', 'aria-label': 'Show' }, [[false, 'All'], [true, 'To answer']].map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(key === onlyWaiting), onclick: () => { onlyWaiting = key; show(); } }, label))),
      el('div', { class: 'hub-inbox' }, el('div', { class: 'hub-threads' }, threads.length ? threads.map(entry => el('button', { type: 'button', 'aria-current': entry.thread_id === thread ? 'true' : null, onclick: () => { thread = entry.thread_id; show(); } }, el('b', {}, entry.buyer || 'eBay member', entry.unread ? el('span', { class: 'hub-count' }, String(entry.unread)) : null), el('span', {}, (entry.last_mine ? 'You: ' : '') + entry.last_text), el('small', {}, ago(entry.last_at) + (entry.last_mine ? '' : ' · to answer')))) : el('p', { class: 'hub-empty' }, 'No messages.')), conversation),
      panel('Templates and automatic messages', 'An automatic message goes to each buyer once. Switching one on affects only what happens from then on.', table('Templates', ['Name', 'Sent', 'After', 'Automatic', 'So far', ''], templates.map(entry => [el('span', { class: 'hub-strong' }, entry.name, el('small', {}, entry.body.slice(0, 90) + (entry.body.length > 90 ? '…' : ''))), stageNames[entry.stage], entry.stage === 'manual' ? '—' : entry.delay_hours ? entry.delay_hours + ' hours' : 'At once', entry.stage === 'manual' ? '—' : entry.enabled ? badge('On', 'good') : badge('Off'),
        el('span', {}, entry.sent + ' sent', entry.failed > 0 && el('small', { title: entry.last_error }, entry.failed + ' failed: ' + entry.last_error)), may('send_messages') && button('Edit', () => templateDialog(entry), { 'aria-label': 'Edit ' + entry.name })].map(cell => cell || '')), 'No templates yet.'), may('send_messages') && el('div', { class: 'hub-row' }, button('Add template', () => templateDialog())))
    ];
  }
  function templateDialog(entry) {
    const suggestions = { ordered: 'Hi {buyer},\n\nThank you for your order of {item}. We are preparing it now and will send the tracking number as soon as it is on its way.\n\n{store}', dispatched: 'Hi {buyer},\n\nYour {item} is on its way with {carrier}. Tracking number: {tracking}.\n\n{store}', delivered: 'Hi {buyer},\n\nYour {item} should have arrived. If anything is not right, please message us first and we will help.\n\n{store}',
      message: 'Hi {buyer},\n\nThank you for your message. We have received it and will reply within one working day.\n\n{store}', return: 'Hi {buyer},\n\nWe have received your return request for {item}. We are looking at it and will reply shortly.\n\n{store}', inr: 'Hi {buyer},\n\nWe are sorry that {item} has not arrived. We are checking with {carrier} (tracking {tracking}) and will get back to you.\n\n{store}' };
    const body = el('textarea', { name: 'body', rows: 8, maxLength: 1800, required: true, value: entry?.body ?? suggestions.ordered });
    const form = el('form', { onsubmit: run(async () => {
      const values = new FormData(form);
      const on = values.get('enabled') === 'on' && values.get('stage') !== 'manual';
      if (on && !entry?.enabled && !window.confirm('Switch this on? From now on it is sent to buyers by itself.')) return;
      await rpc('hub_save_template', { p_store: id, p_id: entry?.id ?? null, p_template: { name: values.get('name'), stage: values.get('stage'), body: values.get('body'), delay_hours: Number(values.get('delay_hours')), enabled: on } });
      dialog.close(); await show(); say('Template saved.');
    }) }, field('Name', el('input', { name: 'name', required: true, maxLength: 80, value: entry?.name ?? '' })), field('When', select(Object.entries(stageNames), entry?.stage ?? 'ordered', { name: 'stage', onchange: event => { if (Object.values(suggestions).includes(body.value) || !body.value) body.value = suggestions[event.target.value] ?? ''; } })),
      field('Wait this many hours', el('input', { name: 'delay_hours', type: 'number', min: 0, max: 720, step: 1, required: true, value: entry?.delay_hours ?? 0 })), field('Message', body, 'You can use {buyer}, {item}, {order}, {tracking}, {carrier} and {store}. eBay does not allow links, emails or phone numbers that take buyers away from eBay.'),
      el('label', { class: 'hub-check' }, el('input', { type: 'checkbox', name: 'enabled', checked: entry?.enabled ?? false }), 'Send it automatically'),
      el('div', { class: 'hub-row' }, el('button', { type: 'submit', class: 'hub-button primary' }, 'Save template'), entry && button('Delete', async () => { if (window.confirm('Delete this template?')) { await rpc('hub_delete_template', { p_store: id, p_id: entry.id }); dialog.close(); await show(); } }, { class: 'hub-button danger' })));
    open(entry ? 'Edit template' : 'New template', form);
  }

  // ---------------------------------------------------------------- health
  async function health() {
    const { cases, health: now } = account;
    const list = await rpc('hub_cases', { p_store: id, p_open: false });
    const left = Math.max(0, Math.round((Date.parse(account.next_evaluation) - Date.parse(account.today)) / 86400000));
    return [
      head('Account Health', sync()), problems(),
      el('dl', { class: 'hub-tiles' }, tile('Seller level now', levels[now.level] ?? '—'), tile('Projected', levels[now.projected] ?? '—', el('span', { class: 'hub-muted' }, 'on ' + day(account.next_evaluation) + ', in ' + left + ' days')), tile('Returns open', String(cases.returns_open), el('span', { class: 'hub-muted' }, cases.returns_action + ' need your answer')), tile('INR open', String(cases.inr_open), el('span', { class: 'hub-muted' }, cases.inr_action + ' need your answer'))),
      panel('Opened recently', 'How many buyers opened one in each period, whether or not it is closed by now.', table('Cases opened', ['', 'Last 7 days', 'Last 14 days', 'Last 30 days', 'Open now'], [['Items not received (INR)', ...cases.inr.map(String), String(cases.inr_open)], ['Returns', ...cases.returns.map(String), String(cases.returns_open)]])),
      panel('What eBay measures', now.health_at ? 'Read ' + ago(now.health_at).toLowerCase() + '.' : null, table('eBay seller standards', ['Measure', 'Now', 'Limit', 'Level'], (now.metrics ?? []).filter(metric => metric.value !== null).map(metric => [metric.name ?? metric.key, el('span', {}, metric.value + (metric.percent ? '%' : ''), metric.percent && metric.count !== null && el('small', {}, metric.count + ' transactions')), metric.limit ? metric.limit + (metric.percent ? '%' : '') : '—', levelBadge(metric.level)]), 'eBay has not sent any measures yet.')),
      panel('Returns and items not received', null, table('Cases', ['Type', 'Order', 'Reason', 'Status', 'Opened', 'Closed'], list.map(entry => [entry.kind === 'inr' ? 'Not received' : 'Return', el('span', {}, entry.title || 'Item', el('small', {}, entry.order_id ?? '')), entry.reason || '—', entry.open ? badge(entry.status || 'Open', 'bad') : entry.status || 'Closed', day(entry.opened_at), day(entry.closed_at)]), 'None.'))
    ];
  }

  // ---------------------------------------------------------------- bank check
  let bank = null;
  async function bankCheck() {
    const until = account.today;
    const past = await rpc('hub_bank_data', { p_store: id, p_from: until, p_to: until });
    const result = el('div', {});
    const saved = past.checks[0];
    const drawResult = (found, from, to, note) => {
      const groups = [['payout', 'eBay payouts'], ['purchase', 'Supplier payments'], ['return', 'Returns'], ['order', 'Orders'], ['expense', 'Expenses'], ['bank', 'Bank lines']];
      result.replaceChildren(panel(found.issues.length ? found.issues.length + (found.issues.length === 1 ? ' thing to look at' : ' things to look at') : 'Everything agrees', day(from) + ' to ' + day(to) + '. ' + found.verified + ' of ' + found.lines + ' bank lines were matched.' + (note ? ' ' + note : ''),
        found.missing_costs > 0 && el('p', { class: 'hub-notice' }, found.missing_costs + ' supplier orders have no cost yet, so their payments cannot be matched. Add the cost on the Orders page.'),
        ...groups.filter(([key]) => found.issues.some(issue => issue.kind === key)).map(([key, label]) => el('section', {}, el('h3', {}, label), table(label, ['Problem', 'Details', 'Amount'], found.issues.filter(issue => issue.kind === key).map(issue => [el('b', {}, issue.title), issue.detail, money(issue.amount, account.currency)]))))));
    };
    if (bank) drawResult(bank.result, bank.from, bank.to, bank.note);
    else if (saved) drawResult(saved.result, saved.from, saved.to, 'Checked ' + ago(saved.at).toLowerCase() + '.');
    const form = el('form', { onsubmit: run(async () => {
      const file = form.elements.file.files[0];
      if (!file) throw new Error('Choose your bank statement first.');
      const statement = window.bankCheck.readStatement(await file.text(), form.elements.order.value === 'day');
      const found = window.bankCheck.check(statement, await rpc('hub_bank_data', { p_store: id, p_from: statement.from, p_to: statement.to }));
      bank = { result: found, from: statement.from, to: statement.to, note: statement.unread.length ? 'These rows could not be read: ' + statement.unread.slice(0, 10).join(', ') + '.' : '' };
      drawResult(found, statement.from, statement.to, bank.note);
      if (may('edit_reports')) await rpc('hub_save_bank_check', { p_store: id, p_from: statement.from, p_to: statement.to, p_result: { ...found, issues: found.issues.slice(0, 500) } });
      result.scrollIntoView({ block: 'start' });
    }) }, el('div', { class: 'hub-grid' }, field('Bank statement (CSV)', el('input', { name: 'file', type: 'file', accept: '.csv,text/csv', required: true }), 'Every bank can download one. From Excel, choose Save as → CSV.'), field('Dates like 03/04 mean', select([['day', '3 April'], ['month', '4 March']], account.marketplace === 'EBAY_US' ? 'month' : 'day', { name: 'order' }))), el('button', { type: 'submit', class: 'hub-button primary' }, 'Check statement'));
    return [head('Bank Check'), panel('Check a bank statement', null, el('p', {}, 'It compares the statement with this account’s eBay payouts, supplier orders, supplier refunds, returns and expenses, and shows only what does not agree. The statement is read on your computer and is not uploaded. Only the list of problems is saved.'), form), result];
  }

  // ---------------------------------------------------------------- reports
  const period = { from: '', to: '', preset: 'month' };
  const feeNames = { SELLING_FEES: 'Selling fees', AD_FEE: 'Promoted Listings (ads)', PREMIUM_AD_FEES: 'Priority ads', EBAY_STORE_SUBSCRIPTION_FEE: 'Store subscription', INSERTION_FEE: 'Listing fees', OTHER_FEES: 'Other fees' };
  async function reports() {
    const today = account.today;
    const first = back => { const date = new Date(today.slice(0, 7) + '-15T12:00:00Z'); date.setUTCMonth(date.getUTCMonth() - back); return date.toISOString().slice(0, 7) + '-01'; };
    const endOf = month => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    if (period.preset !== 'own') Object.assign(period, { month: { from: first(0), to: today }, last: { from: first(1), to: endOf(first(1)) }, quarter: { from: first(2), to: today }, year: { from: today.slice(0, 4) + '-01-01', to: today }, twelve: { from: first(11), to: today } }[period.preset]);
    const report = await rpc('hub_report', { p_store: id, p_from: period.from, p_to: period.to });
    const { months, client, currency } = report;
    const total = key => months.reduce((sum, month) => sum + Number(month[key] ?? 0), 0);
    const profit = total('profit');
    const share = percent => money(Math.max(profit, 0) * percent / 100, currency);
    const lines = [['Sales', 'sales', 1], ['Refunds to buyers', 'refunds', -1], ['eBay fees', 'fees', -1], ['Ads', 'ads', -1], ['Postage labels', 'labels', -1], ['Other eBay credits and charges', 'other', 1], ['Purchases from suppliers', 'purchases', -1], ['Refunds from suppliers', 'source_refunds', 1], ['Other expenses', 'expenses', -1]].filter(([, key]) => ['sales', 'fees', 'ads', 'purchases', 'expenses'].includes(key) || total(key));
    const signed = (value, sign) => value === null ? '—' : money(Number(value) * sign || 0, currency);
    const notes = [months.some(month => !month.from_ebay && month.orders) && 'In months marked *, eBay’s own transactions have not been read, so fees and ads are missing and profit looks too high.', total('purchases_missing') > 0 && total('purchases_missing') + ' order lines have no supplier cost, so profit looks too high. Add the costs on the Orders page or in the Google Sheet.'].filter(Boolean);
    const many = months.length > 1;
    const statement = table('Profit and loss', ['', ...months.map(month => new Date(month.month + '-15').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) + (month.from_ebay || !month.orders ? '' : ' *')), ...(many ? ['Total'] : [])], [
      ...lines.map(([label, key, sign]) => el('tr', {}, el('th', { scope: 'row' }, label), ...months.map(month => el('td', {}, signed(month[key], sign))), many && el('td', {}, el('b', {}, money(total(key) * sign || 0, currency))))),
      el('tr', { class: 'total' }, el('th', { scope: 'row' }, 'Net profit'), ...months.map(month => el('td', {}, money(month.profit, currency))), many && el('td', {}, money(profit, currency)))]);
    const expense = el('form', { class: 'hub-row filters', onsubmit: run(async () => { await rpc('hub_save_expense', { p_store: id, p_expense: Object.fromEntries(new FormData(expense)) }); await show(); say('Expense added.'); }) }, el('input', { type: 'date', name: 'spent_on', required: true, value: today, max: today, 'aria-label': 'Date' }), el('input', { name: 'category', required: true, maxLength: 60, placeholder: 'Category, e.g. Software', 'aria-label': 'Category' }), el('input', { name: 'description', maxLength: 300, placeholder: 'Description', 'aria-label': 'Description' }), el('input', { name: 'amount', type: 'number', min: 0.01, step: 0.01, required: true, placeholder: 'Amount', 'aria-label': 'Amount' }), el('button', { type: 'submit', class: 'hub-button primary' }, 'Add expense'));
    return [
      head('Reports', button('Export CSV', () => window.hub.downloadCSV('ebay-report-' + period.from + '-' + period.to + '.csv', [['Month', 'Orders', 'Sales', 'Refunds', 'eBay fees', 'Ads', 'Postage labels', 'Other', 'Purchases', 'Supplier refunds', 'Expenses', 'Net profit', 'Currency'], ...months.map(month => [month.month, month.orders, month.sales, month.refunds, month.fees, month.ads, month.labels, month.other, month.purchases, month.source_refunds, month.expenses, month.profit, currency])])), button('Print', () => window.print())),
      el('div', { class: 'hub-chips', role: 'group', 'aria-label': 'Period' }, [['month', 'This month'], ['last', 'Last month'], ['quarter', 'Last 3 months'], ['year', 'This year'], ['twelve', 'Last 12 months']].map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(key === period.preset), onclick: () => { period.preset = key; show(); } }, label)),
        el('form', { class: 'hub-row tight', onsubmit: event => { event.preventDefault(); Object.assign(period, { preset: 'own', from: event.target.elements.from.value, to: event.target.elements.to.value }); show(); } }, el('input', { type: 'date', name: 'from', required: true, value: period.from, 'aria-label': 'From' }), el('input', { type: 'date', name: 'to', required: true, value: period.to, 'aria-label': 'To' }), el('button', { type: 'submit', class: 'hub-button' }, 'Show'))),
      el('dl', { class: 'hub-tiles' }, tile('Sales', money(total('sales'), currency), el('span', { class: 'hub-muted' }, total('orders') + ' orders')), tile('eBay fees and ads', money(total('fees') + total('ads'), currency)), tile('Purchases', money(total('purchases'), currency)), tile('Net profit', money(profit, currency), total('sales') ? el('span', { class: 'hub-muted' }, (profit / total('sales') * 100).toFixed(1) + '% of sales') : null),
        client && tile('Agency share', share(client.agency_percent), el('span', { class: 'hub-muted' }, client.agency_percent + '%')), client && tile(client.name, share(client.client_percent), el('span', { class: 'hub-muted' }, client.client_percent + '%'))),
      notes.length > 0 && el('div', { class: 'hub-problems warn' }, el('ul', {}, notes.map(text => el('li', {}, text)))),
      panel('Profit and loss', day(period.from) + ' to ' + day(period.to), statement),
      el('div', { class: 'hub-split' }, panel('Expenses', 'Everything else you pay for this account.', may('edit_reports') && expense, table('Expenses', ['Date', 'Category', 'Description', 'Amount', ''], report.expenses.map(entry => [day(entry.spent_on), entry.category, entry.description || '—', money(entry.amount, currency), may('edit_reports') ? button('Delete', async () => { if (window.confirm('Delete this expense?')) { await rpc('hub_delete_expense', { p_store: id, p_id: entry.id }); await show(); } }, { 'aria-label': 'Delete ' + entry.category }) : '']), 'No expenses in this period.')),
        panel('What eBay charged', null, table('eBay charges', ['Charge', 'Amount'], report.fees.map(fee => [feeNames[fee.type] ?? fee.type.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase()), money(fee.amount, currency)]), 'Nothing read for this period yet.')))
    ];
  }

  // ---------------------------------------------------------------- frame
  const openDraft = draftId => { draft = draftId; if (location.hash === '#new-listing') show(); else go('new-listing'); };
  const newListing = () => draft ? editor(account, draft, () => { draft = null; window.hub.guard(() => false); show(); }) : start(account, openDraft).then(content => [head('New Listing'), ...content]);
  const sections = [['overview', 'Overview', overview, () => true], ['new-listing', 'New Listing', newListing, () => may('create') || may('approve')], ['listings', 'Listings', () => listings(account, show, openDraft), () => may('view_listings')], ['orders', 'Orders', orders, () => may('view_orders')], ['messages', 'Messages', messages, () => may('view_messages')],
    ['health', 'Account Health', health, () => may('view_health') || may('view_orders')], ['bank', 'Bank Check', bankCheck, () => may('view_reports') && may('view_costs')], ['reports', 'Reports', reports, () => may('view_reports')]];
  let turn = 0;
  async function show() {
    const mine = ++turn;
    const allowed = sections.filter(([, , , test]) => test());
    const [key, label, build] = allowed.find(([name]) => '#' + name === location.hash) ?? allowed[0];
    const counts = { orders: account.orders.awaiting, messages: account.messages.unread, health: (account.cases.returns_open ?? 0) + (account.cases.inr_open ?? 0) };
    nav([['back', 'All accounts', page('ebay-reports.html', {}, 'accounts')], ...allowed.map(([name, text]) => [name, text, '#' + name, counts[name]])], key);
    document.title = label + ' · ' + account.name + ' | eBay Reports & Listing';
    try {
      const content = await build();
      if (mine === turn) window.hubMotion.change(() => view.replaceChildren(...content.filter(Boolean)));
    } catch (error) { if (mine === turn) problem(error); }
  }
  let last = location.hash;
  window.addEventListener('hashchange', () => {
    if (location.hash === last) return;
    if (last === '#new-listing' && draft && window.siteAccess.hasUnsavedWork() && !window.confirm('Leave this listing without saving?')) { history.replaceState(null, '', last); return; }
    if (last === '#new-listing' && location.hash !== '#new-listing') { draft = null; window.hub.guard(() => false); }
    last = location.hash;
    if (dialog.open) dialog.close();
    show();
    window.scrollTo(0, 0);
  });
  side();
  if (!id) location.replace('ebay-reports.html#accounts');
  else {
    const before = kept('account:' + id), same = JSON.stringify(before);
    if (before) { account = before; show(); }
    load().then(() => { if (JSON.stringify(account) !== same && (!before || !draft && !busy())) return show(); }).catch(problem);
  }
})();
