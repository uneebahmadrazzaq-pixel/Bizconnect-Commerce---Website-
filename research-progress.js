(() => {
  const { can } = window.siteAccess;
  const markets = ['eBay UK', 'eBay US', 'eBay Germany', 'eBay Australia', 'Unassigned'];
  const stages = [
    ['product', 'Product Hunting'],
    ['competitors', 'Competitor Analysis'],
    ['sourcing', 'Sourcing'],
    ['analysis', 'Final Analysis']
  ];
  const totals = ['research-total', 'research-complete', 'research-in-progress'].map(id => document.getElementById(id));
  const marketsBody = document.getElementById('research-market-counts');
  const productsBody = document.getElementById('research-product-status');
  const empty = document.getElementById('research-progress-empty');
  const list = document.getElementById('research-progress-list');
  const workspaceNote = document.getElementById('research-workspace-status');
  const sheetRun = document.getElementById('research-sheet-run');
  const sheetLink = document.getElementById('research-sheet-link');
  const sheetMessage = document.getElementById('research-sheet-message');
  let records = [];

  const entered = value => String(value ?? '').trim() !== '';
  const number = value => entered(value) && Number.isFinite(Number(value)) && Number(value) >= 0;
  const listingUrl = value => /^https?:\/\/\S+$/i.test(String(value ?? '').trim());

  function productStatus(record) {
    const values = record.values;
    const market = markets.includes(values['product-marketplace']) ? values['product-marketplace'] : 'Unassigned';
    const product = market !== 'Unassigned' && ['sales30', 'sales90', 'sales365'].some(period => number(values['product-' + period]));
    const competitors = [1, 2, 3].some(index => listingUrl(values['competitor-' + index + '-link'])
      && number(values['competitor-' + index + '-price']));
    const sourcing = [1, 2, 3, 4, 5].some(index => entered(values['supplier-' + index + '-name'])
      && ['product', 'negotiated'].some(field => number(values['supplier-' + index + '-' + field])));
    const quantity = Number(values['analysis-quantity']);
    const analysis = number(values['analysis-selling']) && number(values['analysis-cost'])
      && Number.isSafeInteger(quantity) && quantity > 0;
    // Areas this person cannot open are left out, because their data is not sent here.
    const missing = [product, competitors, sourcing, analysis]
      .findIndex((done, index) => !done && can('research.' + ['hunting', 'competitors', 'sourcing', 'analysis'][index]));
    return { id: record.id, title: values['product-keyword'], market, next: stages[missing] };
  }

  // Completion is unknown to someone who cannot open any of the research areas.
  const seesProgress = ['hunting', 'competitors', 'sourcing', 'analysis'].some(area => can('research.' + area));

  function count(products) {
    if (!seesProgress) return [products.length, '—', '—'];
    const complete = products.filter(product => !product.next).length;
    return [products.length, complete, products.length - complete];
  }

  function addLink(cell, product, stage, label) {
    if (!can('research.' + (stage === 'product' ? 'hunting' : stage))) {
      cell.textContent = label;
      return;
    }
    const link = document.createElement('a');
    const query = new URLSearchParams({ product: product.id });
    if (stage !== 'product') query.set('stage', stage);
    link.href = 'product-hunting.html?' + query;
    link.textContent = label;
    cell.append(link);
  }

  function render() {
    marketsBody.replaceChildren();
    productsBody.replaceChildren();
    const products = records.filter(record => typeof record?.id === 'string' && entered(record?.values?.['product-keyword']))
      .map(productStatus);
    count(products).forEach((value, index) => { totals[index].textContent = value; });

    for (const market of markets) {
      const row = marketsBody.insertRow();
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = market;
      row.append(name);
      for (const value of count(products.filter(product => product.market === market))) {
        row.insertCell().textContent = value;
      }
    }
    for (const product of products) {
      const row = productsBody.insertRow();
      addLink(row.insertCell(), product, 'product', product.title);
      row.insertCell().textContent = product.market;
      const status = row.insertCell();
      status.textContent = !seesProgress ? '—' : product.next ? 'In progress' : 'Complete';
      status.className = product.next ? 'research-status-pending' : 'research-status-complete';
      const checkpoint = product.next ?? ['analysis', can('research.analysis') ? 'View Final Analysis' : '—'];
      addLink(row.insertCell(), product, checkpoint[0], checkpoint[1]);
    }
    empty.textContent = 'Save a product in Product Hunting to see its status here.';
    empty.hidden = products.length > 0;
    list.hidden = products.length === 0;
  }

  async function refresh() {
    try {
      const [remote, auditTime] = await Promise.all([window.researchWorkspace.read(), window.researchWorkspace.lastAudit()]);
      records = remote.records.map(({ id, data }) => ({ id, values: data }));
      const format = new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi' });
      const note = auditTime ? 'Last successful audit · ' + format.format(new Date(auditTime)) + ' PKT' : 'No nightly audit has run yet.';
      if (sheetMessage) sheetMessage.textContent = note;
      if (!workspaceNote) return;
      workspaceNote.textContent = note;
      render();
    } catch (error) {
      if (workspaceNote) workspaceNote.textContent = error.message;
      if (sheetMessage) sheetMessage.textContent = error.message;
    }
  }

  if (sheetLink) {
    window.researchWorkspace.sheetControls().then(({ sheetControls }) => {
      sheetLink.href = sheetControls;
      sheetLink.hidden = !sheetControls;
    }).catch(() => {});
  }
  sheetRun?.addEventListener('click', async () => {
    sheetRun.disabled = true;
    sheetMessage.textContent = 'Syncing website and spreadsheet data…';
    try {
      await window.researchWorkspace.sync();
      await refresh();
    } catch (error) {
      sheetMessage.textContent = error.message;
    } finally {
      sheetRun.disabled = false;
    }
  });
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  refresh();
})();
