(() => {
  const { can, rpc, downloadCSV } = window.siteAccess;
  const titles = { pending: 'Pending Products', validation: 'Product Validation', rejected: 'Rejected Products', reports: 'Research Reports' };
  const requested = new URLSearchParams(location.search).get('view');
  const view = Object.hasOwn(titles, requested) ? requested : 'pending';
  const status = document.querySelector('#list-status');
  const head = document.querySelector('#list-head');
  const body = document.querySelector('#list-body');
  const markets = ['eBay UK', 'eBay US', 'eBay Germany', 'eBay Australia', 'Unassigned'];
  const marketOf = product => product.data['product-marketplace'] || 'Unassigned';
  document.title = titles[view] + ' | Bizconnect Commerce';
  document.querySelector('#list-title').textContent = titles[view];
  document.querySelector('.access-tabs a[href="?view=' + view + '"]')?.setAttribute('aria-current', 'page');

  function headings(names) {
    const row = document.createElement('tr');
    for (const name of names) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = name;
      row.append(cell);
    }
    head.replaceChildren(row);
  }
  function rowHeading(row, text) {
    const cell = document.createElement('th');
    cell.scope = 'row';
    cell.textContent = text;
    row.append(cell);
  }
  function figures(data) {
    const value = key => data['analysis-' + key];
    const calculation = window.researchProfitability(value);
    const currency = ['GBP', 'USD', 'EUR', 'CAD', 'AUD'].includes(value('currency')) ? value('currency') : null;
    const selling = String(value('selling') ?? '').trim();
    return {
      price: currency && selling && Number(selling) >= 0 ? new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(selling)) : '—',
      roi: calculation?.roi != null ? new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 }).format(calculation.roi) : '—'
    };
  }

  function decision(product, value, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tool-link' + (value === 'Approved' ? ' tool-link-primary' : '');
    button.textContent = label;
    button.addEventListener('click', async () => {
      const buttons = button.parentElement.querySelectorAll('button');
      buttons.forEach(item => { item.disabled = true; });
      try {
        await rpc('review_research_product', { p_id: product.id, p_revision: product.revision, p_decision: value });
        await load();
        status.textContent = product.data['product-keyword'] + ': decision saved. ' + status.textContent;
      } catch (error) {
        status.textContent = error.message;
        buttons.forEach(item => { item.disabled = false; });
      }
    });
    return button;
  }

  function renderList(products) {
    const decisions = view === 'validation' ? [can('research.validation', 'approve') && ['Approved', 'Approve'], can('research.validation', 'reject') && ['Rejected', 'Reject']].filter(Boolean)
      : view === 'rejected' && can('research.validation', 'approve') ? [['In process', 'Return to pending']] : [];
    headings(['Product title', 'Marketplace', 'Price', 'ROI', 'Added by', 'Updated', ...(decisions.length ? ['Decision'] : [])]);
    body.replaceChildren();
    for (const product of products) {
      const row = body.insertRow();
      const { price, roi } = figures(product.data);
      rowHeading(row, product.data['product-keyword']);
      if (can('research.hunting')) {
        const link = document.createElement('a');
        link.href = 'product-hunting.html?product=' + encodeURIComponent(product.id);
        link.textContent = product.data['product-keyword'];
        row.firstChild.replaceChildren(link);
      }
      for (const value of [marketOf(product), price, roi, product.added_by ?? '—', new Date(product.updated_at).toLocaleDateString()]) row.insertCell().textContent = value;
      if (decisions.length) {
        const actions = document.createElement('div');
        actions.className = 'access-actions';
        actions.append(...decisions.map(([value, label]) => decision(product, value, label)));
        row.insertCell().append(actions);
      }
    }
    status.textContent = products.length + (products.length === 1 ? ' product' : ' products');
  }

  function renderReport(products) {
    headings(['Marketplace', 'Pending', 'Approved', 'Rejected', 'Total']);
    body.replaceChildren();
    for (const market of [...markets, 'All marketplaces']) {
      const selected = products.filter(product => market === 'All marketplaces' || marketOf(product) === market);
      const row = body.insertRow();
      rowHeading(row, market);
      for (const state of ['pending', 'approved', 'rejected']) row.insertCell().textContent = selected.filter(product => product.status === state).length;
      row.insertCell().textContent = selected.length;
    }
    status.textContent = 'Counts include only the products you can see.';
  }

  async function load() {
    try {
      const products = await rpc('list_research_products', { p_view: view });
      (view === 'reports' ? renderReport : renderList)(products);
    } catch (error) {
      status.textContent = error.message;
    }
  }

  const exportButton = document.querySelector('#list-export');
  if (view === 'reports' && exportButton) {
    exportButton.hidden = false;
    exportButton.addEventListener('click', async () => {
      try {
        const products = await rpc('export_research_products', { p_view: 'reports' });
        downloadCSV('research-products.csv', [['Product', 'Marketplace', 'Status', 'Price', 'ROI', 'Added by', 'Updated'], ...products.map(product => {
          const { price, roi } = figures(product.data);
          return [product.data['product-keyword'], marketOf(product), product.status, price, roi, product.added_by, product.updated_at];
        })]);
      } catch (error) {
        status.textContent = error.message;
      }
    });
  }
  load();
})();
