(() => {
  const buttons = [...document.querySelectorAll('[data-market]')];
  const status = document.querySelector('#approved-status');
  const results = document.querySelector('#approved-results');
  const workspace = window.researchWorkspace;
  const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
  let active = buttons[0];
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
    unavailable.textContent = label + ' unavailable';
    return unavailable;
  }

  function card(data) {
    const article = document.createElement('article');
    article.className = 'approved-card';
    const heading = document.createElement('h2');
    heading.textContent = data['product-keyword'] || 'Untitled product';
    const value = key => data['analysis-' + key];
    const calculation = window.researchProfitability(value);
    const currency = value('currency');
    const format = ['GBP', 'USD', 'EUR', 'CAD', 'AUD'].includes(currency)
      ? new Intl.NumberFormat(undefined, { style: 'currency', currency }) : null;
    const recordedPrice = String(value('selling') ?? '').trim();
    const selling = Number(recordedPrice);
    const price = format && recordedPrice && Number.isFinite(selling) && selling >= 0
      ? format.format(selling) : '—';
    const metrics = document.createElement('dl');
    for (const [label, amount] of [
      ['Price', price],
      ['ROI', calculation?.roi != null ? percent.format(calculation.roi) : '—'],
      ['Expected shipment profit', calculation && format ? format.format(calculation.profit / 100) : '—']
    ]) {
      const term = document.createElement('dt');
      term.textContent = label;
      const detail = document.createElement('dd');
      detail.textContent = amount;
      if (label === 'ROI') detail.dataset.roi = '';
      const metric = document.createElement('div');
      metric.append(term, detail);
      metrics.append(metric);
    }
    const links = document.createElement('div');
    links.className = 'approved-links';
    links.append(
      link('eBay listing', [value('ebayLink'), ...[1, 2, 3].map(index => data['competitor-' + index + '-link'])]),
      link('Source link', [value('sourceLink')])
    );
    article.append(heading, metrics, links);
    return article;
  }

  function render() {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button === active));
    const approved = records.filter(data => data['analysis-approval'] === 'Approved' && data['product-marketplace'] === active.dataset.market);
    results.replaceChildren(...approved.map(card));
    status.textContent = [source, approved.length
      ? approved.length + ' approved ' + (approved.length === 1 ? 'product' : 'products') + ' · ' + active.textContent
      : 'No approved products for ' + active.textContent + ' yet.'].filter(Boolean).join(' ');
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
    results.replaceChildren();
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

  for (const button of buttons) {
    button.addEventListener('click', () => {
      active = button;
      render();
    });
  }
  workspace.attach(document.querySelector('#approved-unlock'), refresh);
  if (!workspace.connected()) refresh();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.addEventListener('focus', refresh);
  window.addEventListener('storage', event => {
    if (event.key === 'bizconnect-product-hunting-v1' && !workspace.connected()) refresh();
  });
})();
