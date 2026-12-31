// Invented accounts for looking around (add ?sample=1). Nothing here comes from eBay and nothing is saved.
window.hubSample = (() => {
  const now = Date.now();
  const iso = days => new Date(now - days * 86400000).toISOString();
  const today = iso(0).slice(0, 10);
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const all = ['view_store', 'view_listings', 'view_prices', 'view_costs', 'create', 'edit_draft', 'submit', 'view_approved', 'approve', 'publish', 'edit_live', 'change_prices', 'update_quantity', 'end', 'bulk', 'export', 'connect', 'view_orders', 'edit_orders', 'view_messages', 'send_messages', 'view_health', 'view_reports', 'edit_reports'];
  const evaluation = (() => { const date = new Date(); return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + (date.getUTCDate() > 20 ? 1 : 0), 20)).toISOString().slice(0, 10); })();
  const metrics = [{ key: 'DEFECT', name: 'Transaction defect rate', level: 'TOP_RATED', value: '0.31', count: 2, percent: true, limit: '0.50' }, { key: 'LATE', name: 'Late dispatch rate', level: 'ABOVE_STANDARD', value: '3.40', count: 22, percent: true, limit: '3.00' }, { key: 'CASES', name: 'Cases closed without seller resolution', level: 'TOP_RATED', value: '0.00', count: 0, percent: true, limit: '0.30' }, { key: 'TXN', name: 'Transactions', level: 'TOP_RATED', value: '648', count: null, percent: false, limit: '100' }];
  const make = (id, name, marketplace, currency, size, level, projected, client, numbers) => {
    const days = {};
    for (let back = 0; back < 366; back++) days[iso(back).slice(0, 10)] = Math.round(size * (0.5 + random()) * (1.25 - back / 500) * 100) / 100;
    const total = (from, to) => Object.entries(days).filter(([key]) => key <= iso(from).slice(0, 10) && key > iso(to).slice(0, 10)).reduce((sum, [, value]) => sum + value, 0);
    const year = Object.entries(days).filter(([key]) => key.slice(0, 4) === today.slice(0, 4)).reduce((sum, [, value]) => sum + value, 0);
    const [awaiting, late, supplier, tracking, transit, overdue, source, returns, inr, action, unread, waiting] = numbers;
    return { id, name, username: name.toLowerCase().replace(/\W/g, '-'), marketplace, environment: 'production', currency, status: 'connected', today, managed_since: '2026-04-01', synced_at: iso(0.008), syncing: false, errors: {}, client, permissions: all, teams: client ? ['Orders team'] : [], next_evaluation: evaluation, live_publishing: false, aliexpress: true, sheet: null,
      sales: { today: days[today], orders_today: 4, d7: total(0, 7), p7: total(7, 14), d30: total(0, 30), p30: total(30, 60), d365: total(0, 365), year, last_year: year * 0.7, days }, orders: { awaiting, late, supplier_missing: supplier, tracking_missing: tracking, in_transit: transit, overdue, delivered_30: 61, source_waiting: source },
      cases: { returns_open: returns, returns_action: Math.min(action, returns), inr_open: inr, inr_action: Math.max(0, action - returns), escalated: 0, returns: [1, 2, 4], inr: [1, 1, 3] }, messages: { unread, awaiting_reply: waiting }, listings: { active: 184, out_of_stock: 6 }, health: { level, projected, health_at: iso(0.1), metrics } };
  };
  const north = { id: 'c1', name: 'Northgate Trading' }, maple = { id: 'c2', name: 'Maple Home Ltd' };
  const accounts = [make('sample-1', 'Harbour Home', 'EBAY_GB', 'GBP', 96, 'TOP_RATED', 'TOP_RATED', north, [9, 1, 3, 2, 14, 1, 1, 1, 1, 1, 3, 4]), make('sample-2', 'Willow Living', 'EBAY_GB', 'GBP', 61, 'ABOVE_STANDARD', 'TOP_RATED', maple, [4, 0, 0, 1, 8, 0, 0, 0, 0, 0, 0, 1]),
    make('sample-3', 'Brightside Tools', 'EBAY_GB', 'GBP', 38, 'ABOVE_STANDARD', 'BELOW_STANDARD', north, [6, 3, 4, 2, 5, 2, 2, 2, 1, 3, 1, 2]), make('sample-4', 'Cedar Outdoor', 'EBAY_US', 'USD', 74, 'TOP_RATED', 'TOP_RATED', null, [3, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0])];
  accounts[1].errors = { money: 'eBay has not given this app permission for that yet.' };
  const names = ['LED desk lamp with USB port', 'Folding laundry basket', 'Magnetic knife rack', 'Bamboo drawer dividers', 'Garden hose nozzle', 'Phone stand for desk'];
  const orders = Array.from({ length: 26 }, (_, index) => {
    const stage = index < 5 ? 'awaiting' : index < 12 ? 'shipped' : index === 17 ? 'cancelled' : 'delivered';
    const back = index * 0.8 + 0.1;
    return { order_id: '12-10' + (450 - index) + '-' + (20381 + index * 37), line_id: '1', item_id: '11' + (223344556 + index), sku: 'AE' + (1005001 + index % 6), title: names[index % 6], variation: index % 3 ? null : 'Colour: Black', quantity: index % 7 === 3 ? 2 : 1, total: 14.99 + index % 6 * 3, refunded: index === 14 ? 14.99 + index % 6 * 3 : 0, currency: 'GBP', buyer: 'sample_buyer_' + (index + 1),
      ship_to: { name: 'Sample Buyer ' + (index + 1), line1: '1 Example Street', city: 'Sampletown', postcode: 'ZZ1 1ZZ', country: 'GB' }, ordered_at: iso(back), ship_by: iso(back - 2), deliver_by: iso(back - 8), delivered_at: stage === 'delivered' ? iso(back - 6) : null, stage, supplier_order: index > 2 ? '80' + (31415926535 + index) : null, supplier_cost: index > 2 ? 5.2 + index % 6 : null,
      tracking: index > 3 ? 'SAMPLE' + (100200 + index) : null, carrier: index > 3 ? 'Royal Mail' : null, tracking_sent: index > 4, source_refund: index === 14 ? 'waiting' : 'none', source_refund_amount: null, note: null, cases: index === 14 ? [{ kind: 'return', open: true }] : index === 9 ? [{ kind: 'inr', open: true }] : [] };
  });
  const tests = { all: () => true, awaiting: row => row.stage === 'awaiting', late: row => row.stage === 'awaiting' && row.ship_by < iso(0), supplier_missing: row => row.stage === 'awaiting' && !row.supplier_order, tracking_missing: row => row.supplier_order && !row.tracking, in_transit: row => row.stage === 'shipped', overdue: row => row.stage === 'shipped' && row.deliver_by < iso(0), delivered: row => row.stage === 'delivered', cases: row => row.cases.length, source_waiting: row => row.source_refund === 'waiting' };
  const caseOf = (row, kind, extra) => ({ kind, case_id: kind + row.order_id, order_id: row.order_id, title: row.title, buyer: row.buyer, reason: kind === 'return' ? 'Arrived damaged' : '', status: 'Open', open: true, needs_action: true, escalated: false, respond_by: iso(-2), amount: row.total, opened_at: iso(2), closed_at: null, source_refund: row.source_refund, ...extra });
  const picture = colour => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#e9e9e4"/><path d="M30 78h40M50 78V44M50 44l18-16" stroke="#444" stroke-width="5" fill="none"/><path d="M58 14l26 24-20 8z" fill="' + colour + '"/></svg>');
  const draft = { id: 'sample-draft', store_id: 'sample-1', kind: 'create', status: 'draft', revision: 1, editable: true, problems: [], source: { title: names[0], facts: [{ name: 'Material', value: 'Metal' }, { name: 'Wattage', value: '10W' }], costs: [{ options: 'Black', cost: 6.2, currency: 'GBP' }, { options: 'White', cost: 6.4, currency: 'GBP' }] },
    content: { title: 'LED Desk Lamp with USB Port Dimmable Reading Light', description: '<p>Soft light in three colours.</p>\n<p>USB port for your phone.</p>', categoryId: '112581', categoryName: 'Home, Furniture & DIY > Lighting > Lamps', conditionId: '1000', images: ['#222', '#fff', '#c7ea54'].map(picture), specifics: [], sku: 'AE1005001', price: null, quantity: null, policies: { shipping: '', return: '', payment: '' }, location: { country: 'GB', city: 'London', postalCode: '' },
      variations: { traits: ['Colour'], imageTrait: '', images: {}, items: [{ sku: 'AE1005001-1', traits: { Colour: 'Black' }, price: null, quantity: 5 }, { sku: 'AE1005001-2', traits: { Colour: 'White' }, price: null, quantity: 5 }] } } };
  const months = (from, to) => {
    const list = [];
    for (const date = new Date(from.slice(0, 7) + '-15T12:00:00Z'); date.toISOString().slice(0, 7) <= to.slice(0, 7); date.setUTCMonth(date.getUTCMonth() + 1)) {
      const sales = Math.round(2600 + Math.sin(date.getUTCMonth()) * 500);
      const month = { month: date.toISOString().slice(0, 7), orders: Math.round(sales / 18), sales, refunds: 74, fees: Math.round(sales * 0.128), ads: Math.round(sales * 0.045), labels: 0, other: 0, purchases: Math.round(sales * 0.41), purchases_missing: 0, source_refunds: 22, expenses: 64, from_ebay: true };
      month.profit = month.sales - month.refunds - month.fees - month.ads - month.purchases + month.source_refunds - month.expenses;
      list.push(month);
    }
    return list;
  };
  const templates = [{ id: 't1', name: 'Thank you', stage: 'ordered', body: 'Hi {buyer},\n\nThank you for your order of {item}.\n\n{store}', delay_hours: 0, enabled: true, sent: 48, failed: 0 }, { id: 't2', name: 'On its way', stage: 'dispatched', body: 'Hi {buyer},\n\nYour {item} is on its way. Tracking: {tracking}.\n\n{store}', delay_hours: 2, enabled: true, sent: 41, failed: 0 }, { id: 't3', name: 'Late parcel', stage: 'manual', body: 'Hi {buyer},\n\nSorry about the wait. We are checking with the carrier.\n\n{store}', delay_hours: 0, enabled: false, sent: 0, failed: 0 }];
  const threads = [['m1', 'sample_buyer_2', names[1], 'When will this arrive?', false, 0.1, 1], ['m2', 'sample_buyer_9', names[2], 'The parcel has not arrived yet.', false, 0.4, 1], ['m3', 'sample_buyer_5', names[4], 'Glad it works well now.', true, 1.2, 0]].map(([thread_id, buyer, title, last_text, last_mine, back, unread]) => ({ thread_id, buyer, title, last_text, last_mine, last_at: iso(back), unread }));
  const find = id => accounts.find(account => account.id === id) ?? accounts[0];
  const answers = {
    hub_accounts: () => ({ next_evaluation: evaluation, live_publishing: false, aliexpress: true, accounts }),
    hub_account: ({ p_store }) => find(p_store),
    hub_clients: () => ({ clients: [{ ...north, contact: 'Sample contact', email: '', phone: '', notes: '', agency_percent: 30, client_percent: 70, accounts: [{ id: 'sample-1', name: 'Harbour Home', currency: 'GBP', profit: 812.4 }, { id: 'sample-3', name: 'Brightside Tools', currency: 'GBP', profit: 143.1 }] }, { ...maple, contact: '', email: '', phone: '', notes: 'Report on the 1st of each month.', agency_percent: 25, client_percent: 75, accounts: [{ id: 'sample-2', name: 'Willow Living', currency: 'GBP', profit: 530 }] }] }),
    hub_team: () => ({ stores: accounts.map(account => ({ id: account.id, name: account.name, mine: all })), people: [{ id: 'p1', name: 'Sample owner', email: 'owner@example.com', type: 'super_admin', status: 'active' }, { id: 'p2', name: 'Sample lister', email: 'lister@example.com', type: 'member', status: 'active', team: 'Listing team' }, { id: 'p3', name: 'Sample order handler', email: 'orders@example.com', type: 'member', status: 'active', team: 'Orders team' }],
      access: [...accounts.slice(0, 2).map(account => ({ user_id: 'p2', store_id: account.id, permissions: ['view_store', 'view_listings', 'view_prices', 'create', 'edit_draft', 'submit'] })), { user_id: 'p3', store_id: 'sample-1', permissions: ['view_store', 'view_orders', 'edit_orders', 'view_messages', 'send_messages'] }] }),
    hub_orders: ({ p_filter, p_search, p_offset }) => { const rows = orders.filter(tests[p_filter] ?? tests.all).filter(row => !p_search || JSON.stringify(row).toLowerCase().includes(p_search.toLowerCase())); return { total: rows.length, rows: rows.slice(p_offset, p_offset + 50) }; },
    hub_cases: ({ p_open }) => [caseOf(orders[14], 'return'), caseOf(orders[9], 'inr'), ...(p_open ? [] : [caseOf(orders[20], 'return', { open: false, needs_action: false, status: 'Closed', opened_at: iso(20), closed_at: iso(12) })])],
    hub_threads: ({ p_unanswered }) => threads.filter(thread => !p_unanswered || !thread.last_mine),
    hub_thread: ({ p_thread }) => { const thread = threads.find(entry => entry.thread_id === p_thread); return [{ message_id: '1', mine: true, body: 'Hi, thank you for your order.', at: iso(3) }, { message_id: '2', mine: thread.last_mine, body: thread.last_text, at: thread.last_at }]; },
    hub_templates: () => templates,
    hub_bank_data: () => ({ currency: 'GBP', payouts: [], orders: [], money: [], expenses: [], checks: [{ from: iso(35).slice(0, 10), to: iso(5).slice(0, 10), at: iso(4), result: { verified: 61, lines: 64, missing_costs: 2, issues: [{ kind: 'payout', title: 'eBay payout not found in the bank', detail: 'Payout 6123 was sent on ' + iso(12).slice(0, 10) + '.', amount: 214.6 }, { kind: 'return', title: 'Buyer refunded, supplier refund missing', detail: 'Order ' + orders[14].order_id + ' was refunded to the buyer. The supplier refund is still waiting.', amount: 7.2 }, { kind: 'bank', title: 'Money out with no matching purchase or expense', detail: iso(9).slice(0, 10) + ' · SAMPLE SHOP (row 22)', amount: -18.5 }] } }] }),
    hub_report: ({ p_from, p_to }) => ({ currency: 'GBP', months: months(p_from, p_to), client: { name: 'Northgate Trading', agency_percent: 30, client_percent: 70 }, fees: [['SELLING_FEES', 'fees'], ['AD_FEE', 'ads']].map(([type, key]) => ({ type, amount: months(p_from, p_to).reduce((sum, month) => sum + month[key], 0) })), expenses: [{ id: 'e1', spent_on: today, category: 'Software', description: 'Sample subscription', amount: 64 }] }),
    listing_find: ({ p_section }) => p_section === 'drafts' ? { total: 1, rows: [{ id: draft.id, title: draft.content.title, image: draft.content.images[0], status: 'draft', price: null, currency: 'GBP', updated_at: iso(0.2) }] } : p_section === 'active' ? { total: 6, rows: names.map((title, index) => ({ item_id: '11' + (223344556 + index), title, image: picture(['#7aa2f7', '#c7ea54', '#e58f65'][index % 3]), sku: 'AE' + (1005001 + index), price: 14.99 + index * 3, price_max: 14.99 + index * 3, currency: 'GBP', available: 20 - index * 3, sold: 80 - index * 11, status: 'active', category: 'Home', variations: 0, url: 'https://www.ebay.co.uk' })) } : { total: 0, rows: [] },
    listing_draft: () => draft, hub_draft_ad_rate: () => 5,
    'server:aspects': () => ({ aspects: [{ name: 'Brand', required: true, values: ['Unbranded'] }, { name: 'Type', required: true, values: ['Desk Lamp', 'Table Lamp'] }, { name: 'Colour', required: true, values: [] }, { name: 'Material', recommended: true, several: true, values: ['Metal', 'Plastic'] }, { name: 'Wattage', values: [] }, { name: 'Voltage', values: [] }], conditions: [{ id: '1000', name: 'New' }, { id: '3000', name: 'Used' }] }),
    'server:categories': () => ({ categories: [{ id: '112581', name: 'Home, Furniture & DIY > Lighting > Lamps' }] }),
    'server:policies': () => ({ shipping: [{ id: '1', name: 'Free 48h postage' }], return: [{ id: '2', name: '30 days returns' }], payment: [{ id: '3', name: 'eBay payments' }] }),
    'server:setup': () => ({ checks: [{ key: 'ebay-keys', ok: true, detail: 'The app keys and RuName are saved.' }, { key: 'ebay-app', ok: true, detail: 'eBay accepts the app keys.' }, { key: 'aliexpress-keys', ok: true, detail: '' }, { key: 'aliexpress-account', ok: true, detail: '' }] }),
    'server:test': ({ store }) => ({ checks: ['sign-in', 'orders', 'listings', 'returns', 'inr', 'messages', 'health', 'money', 'ads', 'policies'].map(key => ({ key, ok: !(store === 'sample-2' && key === 'money'), detail: store === 'sample-2' && key === 'money' ? 'eBay has not given this app permission for that yet.' : 'Works.' })) }),
    hub_invite: () => 'sample-link-that-does-not-work',
    'server:read-message': () => ({ done: true })
  };
  return async (name, values = {}) => {
    if (!Object.hasOwn(answers, name)) throw new Error('This is sample data, so nothing was changed or sent.');
    return structuredClone(answers[name](values));
  };
})();
