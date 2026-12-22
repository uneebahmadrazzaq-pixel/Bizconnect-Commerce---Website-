(() => {
  const { market, marketName } = document.querySelector('#main').dataset;
  const status = document.querySelector('#approved-status');
  const results = document.querySelector('#approved-results');
  const workspace = window.researchWorkspace;
  const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
  let records = [];
  let requestId = 0;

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
    status.textContent = approved.length + ' approved ' + (approved.length === 1 ? 'product' : 'products');
    if (approved.length) {
      results.replaceChildren(...approved.map(productRow));
    } else {
      showTableMessage('No approved products for ' + marketName + ' yet.');
    }
  }

  async function refresh() {
    const current = ++requestId;
    showTableMessage('Loading approved products…');
    status.textContent = 'Loading approved products…';
    try {
      const result = await workspace.read('approved');
      if (current !== requestId) return;
      records = result.records.map(record => record.data).filter(Boolean);
    } catch (error) {
      if (current !== requestId) return;
      records = [];
      showTableMessage('Approved products could not be loaded.');
      status.textContent = error.message;
      return;
    }
    render();
  }

  const exportButton = document.querySelector('#approved-export');
  exportButton?.addEventListener('click', async () => {
    const { rpc, downloadCSV } = window.siteAccess;
    try {
      const products = await rpc('export_research_products', { p_view: 'approved' });
      const rows = products.map(product => product.data).filter(data => data['product-marketplace'] === market).map(data => {
        const calculation = window.researchProfitability(key => data['analysis-' + key]);
        return [data['product-keyword'], data['analysis-currency'], data['analysis-selling'],
          calculation?.roi != null ? percent.format(calculation.roi) : '', calculation ? calculation.profit / 100 : '',
          data['analysis-ebayLink'], data['analysis-sourceLink']];
      });
      downloadCSV('approved-products-' + marketName.toLowerCase() + '.csv',
        [['Product', 'Currency', 'Price', 'ROI', 'Expected shipment profit', 'eBay listing', 'Supplier source'], ...rows]);
    } catch (error) {
      status.textContent = error.message;
    }
  });

  refresh();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.addEventListener('focus', refresh);
})();
