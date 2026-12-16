(() => {
  const { market, marketName } = document.querySelector('#main').dataset;
  const status = document.querySelector('#approved-status');
  const results = document.querySelector('#approved-results');
  const workspace = window.researchWorkspace;
  const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
  let records = [];
  let source = '';
  let requestId = 0;

  function localRecords() {
    try {
      const saved = JSON.parse(localStorage.getItem('bizconnect-product-hunting-v1') ?? '[]');
      return Array.isArray(saved) ? saved.map(record => record?.values).filter(Boolean) : [];
    } catch {
      return [];
    }
  }

  function link(label, candidates) {
    for (const candidate of candidates) {
      try {
        const url = new URL(candidate);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue;
        const anchor = document.createElement('a');
        anchor.href = url.href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = label + ' ↗';
        return anchor;
      } catch {}
    }
    const unavailable = document.createElement('span');
    unavailable.textContent = '—';
    unavailable.setAttribute('aria-label', label + ' unavailable');
    return unavailable;
  }

  function productRow(data) {
    const row = document.createElement('tr');
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = data['product-keyword'] || 'Untitled product';
    row.append(heading);
    const value = key => data['analysis-' + key];
    const calculation = window.researchProfitability(value);
    const currency = value('currency');
    const format = ['GBP', 'USD', 'EUR', 'CAD', 'AUD'].includes(currency)
      ? new Intl.NumberFormat(undefined, { style: 'currency', currency }) : null;
    const recordedPrice = String(value('selling') ?? '').trim();
    const selling = Number(recordedPrice);
    const price = format && recordedPrice && Number.isFinite(selling) && selling >= 0
      ? format.format(selling) : '—';
    const roi = calculation?.roi != null ? percent.format(calculation.roi) : '—';
    const profit = calculation && format ? format.format(calculation.profit / 100) : '—';
    const competitorLinks = [1, 2, 3].map(index => data['competitor-' + index + '-link']);
    row.insertCell().textContent = price;
    row.insertCell().textContent = roi;
    row.insertCell().textContent = profit;
    row.insertCell().append(link('eBay listing', [value('ebayLink'), ...competitorLinks]));
    row.insertCell().append(link('Supplier source', [value('sourceLink')]));
    return row;
  }

  function showTableMessage(message) {
    const row = document.createElement('tr');
    const cell = row.insertCell();
    cell.colSpan = 6;
    cell.className = 'approved-table-message';
    cell.textContent = message;
    results.replaceChildren(row);
  }

  function render() {
    const approved = records.filter(data => data['analysis-approval'] === 'Approved' && data['product-marketplace'] === market);
    const count = approved.length + ' approved ' + (approved.length === 1 ? 'product' : 'products');
    status.textContent = [count, source].filter(Boolean).join(' · ');
    if (approved.length) {
      results.replaceChildren(...approved.map(productRow));
    } else {
      showTableMessage('No approved products for ' + marketName + ' yet.');
    }
  }

  async function refresh() {
    const current = ++requestId;
    if (!workspace.connected()) {
      records = localRecords();
      source = 'Showing products saved in this browser. Unlock research sync for workspace products.';
      render();
      return;
    }
    records = [];
    showTableMessage('Loading approved products…');
    status.textContent = 'Loading approved products…';
    try {
      const result = await workspace.read();
      if (current !== requestId) return;
      records = result.records.map(record => record.data).filter(Boolean);
      source = '';
    } catch {
      if (current !== requestId) return;
      records = localRecords();
      source = 'Workspace unavailable. Showing products saved in this browser.';
    }
    render();
  }

  workspace.attach(document.querySelector('#approved-unlock'), refresh);
  if (!workspace.connected()) refresh();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.addEventListener('focus', refresh);
  window.addEventListener('storage', event => {
    if (event.key === 'bizconnect-product-hunting-v1' && !workspace.connected()) refresh();
  });
})();
