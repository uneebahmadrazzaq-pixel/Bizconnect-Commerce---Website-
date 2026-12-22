const stockForm = document.querySelector('#hunt-form');
const products = document.querySelector('#hunt-products');
const statusLine = document.querySelector('#hunt-status');
const { can, assignControl, rpc: accessRpc } = window.siteAccess;
const storageKey = window.siteAccess.productCache + window.siteAccess.current.user.id;
const browserKey = 'bizconnect-product-hunting-v1'; // Products saved in this browser before team accounts.
const selectionKey = 'bizconnect-active-research-product';
const stages = [
  { id: 'product', title: 'Product Hunting', save: 'Save product', intro: 'Capture the product, screen for risk, and record evidence of demand.' },
  { id: 'competitors', title: 'Competitor Analysis', save: 'Save competitors', intro: 'Compare eBay listings, sales, prices, and variations for this product.' },
  { id: 'sourcing', title: 'Sourcing', save: 'Save sourcing', intro: 'Compare supplier quotes, packing, reliability, and shipping times.' },
  { id: 'analysis', title: 'Final Analysis', save: 'Save analysis', intro: 'Review the costs, net profit, and ROI for your planned shipment.' }
];
const route = new URLSearchParams(window.location.search);
let stage = stages.find(item => item.id === route.get('stage')) ?? stages[0];
const yesNo = ['', 'Yes', 'No'];
const marketplaces = ['eBay US', 'eBay UK', 'eBay Germany', 'eBay Australia'];
const selectionFields = [
  ['keyword', 'Main keyword / product name', 'required'], ['hunter', 'Hunt by'],
  ['marketplace', 'eBay marketplace', ['', ...marketplaces]],
  ['seasonal', 'Seasonal', yesNo], ['breakable', 'Breakable', yesNo],
  ['variation', 'High variation', yesNo], ['replica', 'Replica', yesNo],
  ['price', 'Price', 'number'], ['trend', 'Sales trend', ['', 'Incline', 'Stable', 'Decline']],
  ['highSellers', 'Sellers above 100 sales (target 3)', 'integer'],
  ['sales30', 'Terapeak sales (30 days)', 'integer'], ['sales90', 'Terapeak sales (90 days)', 'integer'],
  ['sales365', 'Terapeak sales (365 days)', 'integer'], ['average', 'Average sale price', 'number'],
  ['sellers', 'Total sellers', 'integer']
];
const competitorFields = [
  ['username', 'Competitor eBay username'], ['link', 'eBay listing URL', 'url'], ['feedback', 'Feedback count', 'integer'],
  ['price', 'Sale price', 'number'], ['sales', '30-day sales', 'integer'], ['variations', 'Pack / colour variations']
];
const supplierFields = [
  ['name', 'Supplier name'], ['packs', 'Packs per carton', 'integer'], ['city', 'Provider city'], ['province', 'Provider province'],
  ['product', 'Product cost (USD)', 'number'], ['packing', 'Extra packing (USD)', 'number'],
  ['negotiated', 'Negotiated pack price (USD)', 'number'], ['trade', 'Trade Assurance', yesNo],
  ['verified', 'Verified supplier', yesNo], ['reviews', 'Retail reviews'], ['diamond', 'Transaction Diamond (SOPI)'],
  ['itemWeight', 'Item weight (g / oz)'], ['packWeight', 'Pack weight (g / oz)'], ['cartonWeight', 'Carton weight (kg / lb)'],
  ['packSize', 'Pack dimensions (cm / in)'], ['cartonSize', 'Carton dimensions (cm / in)'],
  ['domestic', 'Factory-to-port shipping (USD/kg)', 'number'], ['ddp', 'International sea DDP (USD/kg)', 'number'],
  ['productionDays', 'Production days', 'integer'], ['domesticDays', 'Domestic shipping days', 'integer'],
  ['internationalDays', 'International sea shipping days', 'integer']
];
const analysisFields = [
  ['approval', 'Product decision', ['In process', 'Approved', 'Rejected']],
  ['ebayLink', 'eBay listing URL', 'url'], ['sourceLink', 'Supplier source URL', 'url'],
  ['supplier', 'Supplier selected', ['', 'Supplier 1', 'Supplier 2', 'Supplier 3', 'Supplier 4', 'Supplier 5']],
  ['currency', 'Selling currency', ['GBP', 'USD', 'EUR', 'CAD', 'AUD']],
  ['quantity', 'Shipment quantity', 'quantity'], ['weight', 'Product weight (kg)', 'number'],
  ['selling', 'Selling price', 'number'], ['cost', 'Product cost', 'number'],
  ['shipping', 'International shipping', 'number'], ['domestic', 'Domestic shipping in target country', 'number'],
  ['fulfilment', 'Fulfilment', 'number'], ['ebay', 'eBay and payment charges', 'number'],
  ['finance', 'Alibaba and finance cost', 'number'], ['tax', 'Tax rate (%)', 'percentage'],
  ['misc', 'Miscellaneous expenses', 'number']
];

function addFields(target, prefix, fields) {
  for (const [key, label, type] of fields) {
    const wrapper = document.createElement('label');
    wrapper.append(label);
    let input;
    if (Array.isArray(type)) {
      input = document.createElement('select');
      type.forEach(option => input.add(new Option(option || 'Select', option)));
    } else {
      input = document.createElement('input');
      if (['number', 'integer', 'percentage', 'quantity'].includes(type)) {
        input.type = 'number';
        input.min = type === 'quantity' ? '1' : '0';
        input.max = type === 'percentage' ? '100' : '999999999';
        input.step = ['integer', 'quantity'].includes(type) ? '1' : '0.01';
      } else {
        input.type = type === 'url' ? 'url' : 'text';
        input.maxLength = type === 'url' ? 2048 : 180;
        input.required = type === 'required';
      }
    }
    input.name = prefix + key;
    wrapper.append(input);
    target.append(wrapper);
  }
}

const maxCompetitors = 3;
const maxSuppliers = 5;

function addGroups(id, prefix, label, count, fields) {
  const target = document.querySelector(id);
  const groups = [];
  for (let index = 1; index <= count; index++) {
    const group = document.createElement('details');
    group.open = index === 1;
    const summary = document.createElement('summary');
    summary.textContent = label + ' ' + index;
    const groupFields = document.createElement('div');
    groupFields.className = 'hunt-fields';
    addFields(groupFields, prefix + index + '-', fields);
    group.append(summary, groupFields);
    target.append(group);
    groups.push({ group, summary });
  }
  return groups;
}

const detailsFields = document.querySelector('#hunt-details');
addFields(detailsFields, 'product-', selectionFields.slice(0, 2));
const marketGroup = document.createElement('div');
marketGroup.className = 'hunt-market-choice';
marketGroup.setAttribute('role', 'group');
marketGroup.setAttribute('aria-label', 'eBay marketplace');
const marketHeading = document.createElement('p');
marketHeading.textContent = 'eBay marketplace';
const marketDropdown = document.createElement('details');
marketDropdown.className = 'hunt-market-dropdown';
const marketSummary = document.createElement('summary');
const marketValue = document.createElement('span');
marketSummary.append(marketValue);
const marketChoices = document.createElement('div');
marketChoices.className = 'hunt-market-options';
const marketInput = document.createElement('input');
marketInput.type = 'hidden';
marketInput.name = 'product-marketplace';
marketDropdown.append(marketSummary, marketChoices);
marketGroup.append(marketHeading, marketDropdown, marketInput);
detailsFields.append(marketGroup);
const marketOptions = ['', ...marketplaces];
const marketButtons = marketOptions.map(market => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = market || 'Unassigned';
  button.addEventListener('click', () => {
    marketInput.value = market;
    displayMarketplace();
    marketDropdown.open = false;
    marketSummary.focus();
    marketInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  marketChoices.append(button);
  return button;
});

function displayMarketplace() {
  marketValue.textContent = marketInput.value || 'Select marketplace';
  marketButtons.forEach((button, index) => {
    button.setAttribute('aria-pressed', String(marketInput.value === marketOptions[index]));
  });
}

document.addEventListener('pointerdown', event => {
  if (marketDropdown.open && !marketDropdown.contains(event.target)) marketDropdown.open = false;
});
marketDropdown.addEventListener('focusout', event => {
  if (event.relatedTarget && !marketDropdown.contains(event.relatedTarget)) marketDropdown.open = false;
});
marketDropdown.addEventListener('keydown', event => {
  if (event.key === 'Escape' && marketDropdown.open) {
    marketDropdown.open = false;
    marketSummary.focus();
    event.preventDefault();
  }
});

addFields(document.querySelector('#hunt-screening'), 'product-', selectionFields.slice(3, 7));
addFields(document.querySelector('#hunt-demand'), 'product-', selectionFields.slice(7));
const competitorGroups = addGroups('#hunt-competitors', 'competitor-', 'Competitor', maxCompetitors, competitorFields);
const addCompetitor = document.querySelector('#hunt-add-competitor');
let visibleCompetitors = 1;
const supplierGroups = addGroups('#hunt-suppliers', 'supplier-', 'Supplier', maxSuppliers, supplierFields);
const addSupplier = document.querySelector('#hunt-add-supplier');
let visibleSuppliers = 1;
addFields(document.querySelector('#hunt-analysis'), 'analysis-', analysisFields);

const results = document.querySelector('#hunt-results');
const calcNote = document.querySelector('#hunt-calc-note');
const totals = document.querySelector('#hunt-totals');
const summary = document.querySelector('#hunt-summary');
const supplierSummary = document.querySelector('#hunt-supplier-summary');
const linkedEvidence = document.querySelector('#hunt-linked-evidence');

function displayCompetitors() {
  competitorGroups.forEach(({ group, summary }, offset) => {
    const index = offset + 1;
    const username = stockForm.elements['competitor-' + index + '-username'].value.trim();
    group.hidden = index > visibleCompetitors;
    summary.textContent = username ? 'Competitor · ' + username : 'Competitor ' + index;
  });
  addCompetitor.hidden = visibleCompetitors >= maxCompetitors;
  addCompetitor.textContent = '+ Add competitor ' + (visibleCompetitors + 1);
}

addCompetitor.addEventListener('click', () => {
  if (visibleCompetitors >= maxCompetitors) return;
  const { group } = competitorGroups[visibleCompetitors];
  visibleCompetitors++;
  displayCompetitors();
  group.open = true;
  stockForm.elements['competitor-' + visibleCompetitors + '-username'].focus();
});

function displaySuppliers() {
  supplierGroups.forEach(({ group }, offset) => {
    group.hidden = offset >= visibleSuppliers;
  });
  addSupplier.hidden = visibleSuppliers >= maxSuppliers;
  addSupplier.textContent = '+ Add supplier ' + (visibleSuppliers + 1);
}

addSupplier.addEventListener('click', () => {
  if (visibleSuppliers >= maxSuppliers) return;
  const { group } = supplierGroups[visibleSuppliers];
  visibleSuppliers++;
  displaySuppliers();
  group.open = true;
  stockForm.elements['supplier-' + visibleSuppliers + '-name'].focus();
});

function restoreGroups(groups, prefix, fields) {
  let visible = 1;
  groups.forEach(({ group }, offset) => {
    const index = offset + 1;
    const populated = fields.some(([key]) => stockForm.elements[prefix + index + '-' + key].value.trim() !== '');
    if (populated) visible = index;
    group.open = index === 1 || populated;
  });
  return visible;
}

function updateAnalysis() {
  const value = key => stockForm.elements['analysis-' + key].value;
  const number = key => Number(value(key));
  const supplierNumber = /^Supplier ([1-5])$/.exec(value('supplier'))?.[1];
  const supplier = key => supplierNumber ? stockForm.elements['supplier-' + supplierNumber + '-' + key].value : '';
  for (const option of stockForm.elements['analysis-supplier'].options) {
    const index = /^Supplier ([1-5])$/.exec(option.value)?.[1];
    if (!index) continue;
    const name = stockForm.elements['supplier-' + index + '-name'].value.trim();
    option.textContent = name ? option.value + ' · ' + name : option.value;
  }
  const supplierDetails = [
    supplier('name') || value('supplier'),
    supplier('negotiated') !== '' ? 'Negotiated pack price USD ' + supplier('negotiated') : '',
    supplier('ddp') !== '' ? 'Sea freight USD ' + supplier('ddp') + '/kg' : ''
  ].filter(Boolean);
  supplierSummary.textContent = supplierDetails.join(' · ');
  supplierSummary.hidden = supplierDetails.length === 0;
  const quantity = number('quantity');
  const hasInputs = value('selling') !== '' && value('cost') !== '' && Number.isSafeInteger(quantity) && quantity > 0
    && ['selling', 'cost', 'shipping', 'domestic', 'fulfilment', 'ebay', 'finance', 'tax', 'misc', 'weight', 'quantity']
      .every(key => stockForm.elements['analysis-' + key].validity.valid);
  results.hidden = !hasInputs;
  calcNote.hidden = hasInputs;
  calcNote.textContent = 'Enter a valid selling price, product cost, and shipment quantity to calculate the analysis.';
  if (!hasInputs) return;

  const calculation = window.researchProfitability(value);
  if (!calculation) {
    results.hidden = true;
    calcNote.hidden = false;
    calcNote.textContent = 'The shipment totals are too large to calculate accurately.';
    return;
  }
  const { sale, productCost, shipping, domestic, fulfilment, ebay, finance, misc, gross, tax, net, investment, profit, roi } = calculation;
  const format = new Intl.NumberFormat(undefined, { style: 'currency', currency: value('currency') });
  const money = cents => format.format(cents / 100);
  const weight = number('weight');
  const kg = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'kilogram' });
  const metrics = [
    ['Selling price', sale], ['Product cost', productCost], ['Product weight', weight, kg.format],
    ['International shipping', shipping], ['Domestic shipping', domestic], ['Fulfilment', fulfilment],
    ['eBay and payment charges', ebay], ['Alibaba and finance', finance],
    ['Gross profit', gross], ['Tax', tax], ['Miscellaneous expenses', misc], ['Net profit', net]
  ];
  totals.replaceChildren();
  for (const [label, amount, formatter = money] of metrics) {
    const row = totals.insertRow();
    const metric = document.createElement('th');
    metric.scope = 'row';
    metric.textContent = label;
    row.append(metric);
    row.insertCell().textContent = formatter(amount);
    row.insertCell().textContent = formatter(amount * quantity);
  }
  const formatROI = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
  summary.replaceChildren();
  for (const [label, output] of [
    ['Total investment', money(investment)], ['Total profit', money(profit)],
    ['ROI', roi != null ? formatROI.format(roi) : '—']
  ]) {
    const pair = document.createElement('div');
    const term = document.createElement('dt');
    const definition = document.createElement('dd');
    term.textContent = label;
    definition.textContent = output;
    pair.append(term, definition);
    summary.append(pair);
  }
  return { roi, investment: money(investment), profit: money(profit) };
}

let records = [];
let selectedId = '';
let dirty = false;
let canSave = true;
const savedList = document.querySelector('#hunt-list');
const marketFilter = document.querySelector('#hunt-market-filter');
for (const market of [...marketplaces, 'Unassigned']) marketFilter.add(new Option(market, market));
const audit = document.querySelector('#hunt-audit');
const auditTitle = document.querySelector('#hunt-audit-title');
const auditBody = document.querySelector('#hunt-audit-body');
const sheetStatus = document.querySelector('#hunt-sheet-status');
const connect = document.querySelector('#hunt-connect');
const stageContext = document.querySelector('#hunt-context');
const saveButton = document.querySelector('#hunt-save');
const productHeading = Array.from(document.querySelector('#hunt-title').childNodes, node => node.cloneNode(true));
const productList = document.querySelector('#product-list');
const competitorStatuses = competitorGroups.map(({ group }, offset) => {
  const controls = document.createElement('div');
  controls.className = 'hunt-entry-actions';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tool-link tool-link-primary';
  button.textContent = 'Save competitor';
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  controls.append(button, note);
  group.append(controls);
  button.addEventListener('click', () => saveCompetitor(offset + 1, note));
  return { button, note };
});
try {
  records = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(records) || !records.every(record => typeof record?.id === 'string'
      && typeof record.values?.['product-keyword'] === 'string')) throw new Error('Invalid product records');
} catch {
  canSave = false;
  records = [];
  stockForm.querySelector('[type=submit]').disabled = true;
  statusLine.textContent = 'Saved products could not be loaded. Saving is unavailable in this browser.';
}

function stageHref(id, productId) {
  const params = new URLSearchParams();
  if (id !== 'product') params.set('stage', id);
  if (productId) params.set('product', productId);
  return 'product-hunting.html' + (params.size ? '?' + params : '');
}

function rememberedProduct() {
  try {
    return window.sessionStorage.getItem(selectionKey) ?? '';
  } catch {
    return '';
  }
}

function rememberProduct() {
  try {
    if (selectedId) window.sessionStorage.setItem(selectionKey, selectedId);
    else window.sessionStorage.removeItem(selectionKey);
  } catch {
    // Explicit product links still work when session storage is unavailable.
  }
}

const newButton = document.querySelector('#hunt-new');
let workspaceProblems = new Map();
const stageArea = () => 'research.' + (stage.id === 'product' ? 'hunting' : stage.id);
const areaFilled = record => Object.entries(record.values).some(([key, value]) => 'research.' + window.researchWorkspace.areaOf(key) === stageArea()
  && !['analysis-approval', 'analysis-currency'].includes(key) && String(value ?? '').trim());

function stageWritable(record) {
  if (!record) return can('research.hunting', 'add') && stage.id === 'product';
  if (['Approved', 'Rejected'].includes(record.values['analysis-approval']) && !can('research.validation', 'approve')) return false;
  return can(stageArea(), 'edit') || (stage.id !== 'product' && can(stageArea(), 'add') && !areaFilled(record));
}

function renderRecordActions(record) {
  const target = document.querySelector('#hunt-record-actions');
  target.replaceChildren();
  if (record?.workspacePending && workspaceProblems.has(record.id)) {
    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'tool-link';
    discard.textContent = 'Discard my unsaved version';
    discard.addEventListener('click', () => {
      if (!window.confirm('Discard your unsaved changes to “' + record.values['product-keyword'] + '”?')) return;
      dirty = false;
      records = records.map(item => item.id === record.id ? { ...item, workspacePending: false } : item);
      statusLine.textContent = '';
      queueWorkspaceRefresh();
    });
    target.append(discard);
  }
  if (!record?.workspaceRevision) return;
  const problem = error => { statusLine.textContent = error.message; };
  if (can('research.hunting', 'assign')) target.append(assignControl('products', record.id, record.assignedTo, problem, person => {
    records = records.map(item => item.id === record.id ? { ...item, assignedTo: person } : item);
  }));
  if (!can('research.hunting', 'delete')) return;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'tool-link';
  remove.textContent = 'Delete product';
  remove.addEventListener('click', async () => {
    if (!window.confirm('Delete “' + record.values['product-keyword'] + '”?')) return;
    remove.disabled = true;
    try {
      await accessRpc('delete_research_product', { p_id: record.id });
      records = records.filter(item => item.id !== record.id);
      localStorage.setItem(storageKey, JSON.stringify(records));
      dirty = false;
      loadProduct('');
      refreshProducts();
      sheetStatus.textContent = 'Product deleted.';
    } catch (error) {
      problem(error);
      remove.disabled = false;
    }
  });
  target.append(remove);
}

function renderStage() {
  const record = records.find(item => item.id === selectedId);
  const blocked = !record && (stage.id !== 'product' || !can('research.hunting', 'add'));
  const writable = stageWritable(record);
  const canDecide = ['approve', 'reject'].some(action => can('research.validation', action));
  const heading = document.querySelector('#hunt-title');
  if (stage.id === 'product') heading.replaceChildren(...productHeading.map(node => node.cloneNode(true)));
  else heading.textContent = stage.title;
  document.title = stage.title + ' | Bizconnect Commerce';
  document.querySelector('#hunt-intro').textContent = stage.intro;
  stageContext.textContent = record ? 'Product · ' + record.values['product-keyword'] + ' · ' + productMarket(record)
    : blocked ? 'Choose a saved product to see it here.' : '';
  stageContext.hidden = !stageContext.textContent;
  stockForm.hidden = blocked;
  saveButton.hidden = stage.id === 'competitors' || !(writable || (stage.id === 'analysis' && canDecide));
  saveButton.disabled = !canSave || saveButton.hidden;
  saveButton.textContent = stage.save;
  const competitorView = stage.id === 'competitors';
  productList.hidden = competitorView;
  document.querySelector('#hunt-list-link').hidden = competitorView;
  statusLine.closest('.hunt-actions').hidden = competitorView && canSave;
  if (stage.id === 'analysis') productList.before(audit);
  else productList.after(audit);
  for (const link of document.querySelectorAll('.hunt-page-link')) {
    link.href = stageHref(link.dataset.page, selectedId);
    if (link.dataset.page === stage.id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (newButton) newButton.textContent = 'New product';
  for (const section of stockForm.querySelectorAll('[data-stage]')) {
    section.hidden = section.dataset.stage !== stage.id;
    for (const input of section.querySelectorAll('input, select')) {
      input.disabled = section.hidden || (input.name === 'analysis-approval' ? !canDecide : !writable);
    }
  }
  marketButtons.forEach(button => { button.disabled = !writable; });
  competitorStatuses.forEach(({ button }) => { button.hidden = !writable; });
  if (!writable) addCompetitor.hidden = addSupplier.hidden = true;
  renderRecordActions(record);
}

function productMarket(record) {
  return record.values['product-marketplace'] || 'Unassigned';
}

function renderProductList() {
  savedList.replaceChildren();
  const filtered = records.filter(record => !marketFilter.value || productMarket(record) === marketFilter.value);
  for (const record of filtered) {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    const product = document.createElement('span');
    product.className = 'hunt-list-product';
    product.textContent = record.values['product-keyword'];
    const market = document.createElement('small');
    market.className = 'hunt-market-label';
    market.textContent = productMarket(record);
    product.append(market);
    const action = document.createElement('span');
    action.textContent = 'View audit →';
    button.append(product, action);
    button.addEventListener('click', () => {
      if (loadProduct(record.id)) auditTitle.focus();
    });
    row.append(button);
    savedList.append(row);
  }
  const empty = document.querySelector('#hunt-list-empty');
  empty.textContent = records.length ? 'No saved products match this marketplace.' : 'Save a product to see it here.';
  empty.hidden = filtered.length > 0;
}

function refreshProducts() {
  products.replaceChildren(new Option('New product', ''));
  for (const record of records) {
    products.add(new Option(record.values['product-keyword'] + ' · ' + productMarket(record), record.id));
  }
  products.value = selectedId;
  renderProductList();
}

function addAuditFields(target, title, values, prefix, fields) {
  const entries = fields.map(([key, label]) => [label, values[prefix + key]])
    .filter(([, value]) => value !== undefined && value !== '');
  if (!entries.length) return;
  const section = document.createElement('section');
  section.className = 'hunt-audit-section';
  const heading = document.createElement('h3');
  heading.textContent = title;
  const list = document.createElement('dl');
  list.className = 'hunt-audit-fields';
  for (const [label, value] of entries) {
    const pair = document.createElement('div');
    const term = document.createElement('dt');
    const definition = document.createElement('dd');
    term.textContent = label;
    definition.textContent = value;
    pair.append(term, definition);
    list.append(pair);
  }
  section.append(heading, list);
  target.append(section);
}

function renderResearchEvidence(target, values, showEmptyGroups = false) {
  addAuditFields(target, 'Product details and demand', values, 'product-', selectionFields);
  const groups = [
    ['Competitor analysis', 'Competitor', 'competitor-', maxCompetitors, competitorFields],
    ['Sourcing quotes', 'Supplier', 'supplier-', maxSuppliers, supplierFields]
  ];
  for (const [title, label, prefix, count, fields] of groups) {
    const group = document.createElement('details');
    group.className = 'hunt-linked-group';
    group.open = true;
    const heading = document.createElement('summary');
    heading.textContent = title;
    group.append(heading);
    for (let index = 1; index <= count; index++) {
      const username = prefix === 'competitor-' ? values[prefix + index + '-username']?.trim() : '';
      addAuditFields(group, username ? 'Competitor · ' + username : label + ' ' + index, values, prefix + index + '-', fields);
    }
    if (group.childElementCount === 1) {
      if (!showEmptyGroups) continue;
      const note = document.createElement('p');
      note.className = 'portal-note';
      note.textContent = 'No ' + label.toLowerCase() + ' details have been saved for this product.';
      group.append(note);
    }
    target.append(group);
  }
}

function renderAudit(record, analysis) {
  audit.hidden = !record || stage.id === 'competitors';
  auditBody.replaceChildren();
  if (audit.hidden) return;
  const finalView = stage.id === 'analysis';
  auditTitle.textContent = (finalView ? 'Profitability report · ' : 'Product audit · ') + record.values['product-keyword'];
  if (analysis) {
    if (analysis.roi !== null) {
      const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
      const chart = document.createElement('figure');
      chart.className = 'hunt-roi-chart';
      const caption = document.createElement('figcaption');
      caption.textContent = 'ROI ' + percent.format(analysis.roi);
      const track = document.createElement('div');
      track.className = 'hunt-roi-track';
      track.setAttribute('aria-hidden', 'true');
      const bar = document.createElement('span');
      const scale = Math.max(1, Math.ceil(Math.abs(analysis.roi)));
      const width = 50 * Math.abs(analysis.roi) / scale;
      bar.style.width = width + '%';
      bar.style.left = (analysis.roi < 0 ? 50 - width : 50) + '%';
      if (analysis.roi < 0) bar.className = 'hunt-roi-loss';
      track.append(bar);
      const axis = document.createElement('div');
      axis.className = 'hunt-roi-axis';
      for (const point of [-scale, 0, scale]) {
        const tick = document.createElement('span');
        tick.textContent = percent.format(point);
        axis.append(tick);
      }
      chart.append(caption, track, axis);
      auditBody.append(chart);
    } else if (finalView) {
      const note = document.createElement('p');
      note.textContent = 'ROI requires a positive investment.';
      auditBody.append(note);
    }
    if (!finalView) {
      const calculation = results.cloneNode(true);
      calculation.removeAttribute('id');
      calculation.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
      auditBody.append(calculation);
    }
  } else {
    const note = document.createElement('p');
    note.textContent = 'Complete Final Analysis and save the product to see profitability and ROI here.';
    auditBody.append(note);
  }
  if (!finalView) {
    renderResearchEvidence(auditBody, record.values);
    addAuditFields(auditBody, 'Final analysis inputs', record.values, 'analysis-', analysisFields);
  }
}

function loadProduct(id, updateUrl = true) {
  if (dirty && !window.confirm('Discard unsaved changes to this product?')) {
    products.value = selectedId;
    return false;
  }
  stockForm.reset();
  marketInput.value = '';
  marketDropdown.open = false;
  const record = records.find(item => item.id === id);
  selectedId = record?.id ?? '';
  rememberProduct();
  if (record) {
    for (const input of stockForm.elements) {
      if (Object.hasOwn(record.values, input.name)) input.value = record.values[input.name];
    }
  }
  const approval = stockForm.elements['analysis-approval'];
  if (!approval.value) approval.value = 'In process';
  displayMarketplace();
  visibleCompetitors = restoreGroups(competitorGroups, 'competitor-', competitorFields);
  visibleSuppliers = restoreGroups(supplierGroups, 'supplier-', supplierFields);
  competitorStatuses.forEach(({ button, note }) => {
    button.disabled = !canSave;
    note.textContent = '';
  });
  displayCompetitors();
  displaySuppliers();
  dirty = false;
  products.value = selectedId;
  if (canSave) statusLine.textContent = '';
  if (updateUrl) window.history.replaceState(null, '', stageHref(stage.id, selectedId));
  renderStage();
  if (stage.id === 'analysis') {
    linkedEvidence.replaceChildren();
    if (record) renderResearchEvidence(linkedEvidence, record.values, true);
  }
  renderAudit(record, updateAnalysis());
  return true;
}

products.addEventListener('change', () => {
  if (loadProduct(products.value) && selectedId && !audit.hidden) auditTitle.focus();
});
newButton?.addEventListener('click', () => {
  if (stage.id === 'product') loadProduct('');
  else window.location.href = 'product-hunting.html?new=1';
});
window.addEventListener('beforeunload', event => {
  if (dirty) event.preventDefault();
});
stockForm.addEventListener('input', event => {
  dirty = true;
  if (/^competitor-\d+-username$/.test(event.target.name)) displayCompetitors();
  const analysis = updateAnalysis();
  if (stage.id === 'analysis') renderAudit(records.find(record => record.id === selectedId), analysis);
});
stockForm.addEventListener('invalid', event => {
  let panel = event.target.closest('details');
  while (panel) {
    panel.open = true;
    panel = panel.parentElement.closest('details');
  }
}, true);
function formValues() {
  return Object.fromEntries(Array.from(stockForm.elements)
    .filter(input => input.name).map(input => [input.name, input.value]));
}

function saveCompetitor(index, note) {
  const existing = records.find(record => record.id === selectedId);
  if (!canSave || !existing) return;
  const prefix = 'competitor-' + index + '-';
  for (const [key] of competitorFields) {
    if (!stockForm.elements[prefix + key].reportValidity()) return;
  }
  const draft = formValues();
  if (!competitorFields.some(([key]) => draft[prefix + key].trim())) {
    note.textContent = 'Enter competitor details before saving.';
    return;
  }
  const values = Object.fromEntries(Object.keys(draft).map(key =>
    [key, key.startsWith(prefix) ? draft[key] : existing.values[key] ?? '']
  ));
  saveRecord(values, note, 'Competitor saved.', true);
}

stockForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!canSave || stage.id === 'competitors' || (stage.id !== 'product' && !selectedId)) return;
  const values = formValues();
  values['product-keyword'] = values['product-keyword'].trim();
  if (!values['product-keyword']) {
    const input = stockForm.elements['product-keyword'];
    const panel = input.closest('details');
    if (panel) panel.open = true;
    input.focus();
    statusLine.textContent = 'Enter a main keyword or product name.';
    return;
  }
  saveRecord(values, statusLine, 'Product saved.');
});

async function saveRecord(values, note, confirmation, partial = false) {
  const id = selectedId || crypto.randomUUID();
  const existing = records.find(record => record.id === id);
  const unchanged = existing?.revision && JSON.stringify(existing.values) === JSON.stringify(values);
  const record = unchanged ? existing : {
    ...existing, id, values, revision: crypto.randomUUID(), updated: new Date().toISOString(),
    syncPending: Boolean(window.productHuntingSheets?.configured), workspacePending: true
  };
  const updated = [...records.filter(item => item.id !== id), record];
  try {
    localStorage.setItem(storageKey, JSON.stringify(updated));
  } catch {
    note.textContent = 'This browser could not save the product.';
    return;
  }
  records = updated;
  selectedId = id;
  rememberProduct();
  dirty = partial && Object.entries(formValues()).some(([key, value]) =>
    key.startsWith('competitor-') && values[key] !== value
  );
  refreshProducts();
  window.history.replaceState(null, '', stageHref(stage.id, selectedId));
  renderStage();
  note.textContent = 'Saving…';
  const analysis = updateAnalysis();
  renderAudit(record, analysis);
  queueWorkspaceRefresh().then(problems => {
    note.textContent = problems.has(id) ? 'Not saved: ' + problems.get(id) : problems.has('') ? 'Kept in this browser until the connection returns.' : confirmation;
  });
  if (window.productHuntingSheets?.connected()) {
    queuedSync([id]);
  } else if (window.productHuntingSheets?.configured) {
    sheetStatus.textContent = 'Connect Google Sheets, then save again to upload this product.';
  }
}

// Uploads unsaved drafts, then takes the server's version of everything else.
// Products the server no longer returns are dropped here too, so removed access also clears this browser.
// Resolves to a map of product id to problem; the key '' means the workspace could not be reached.
let workspaceQueue = Promise.resolve();
function queueWorkspaceRefresh() {
  workspaceQueue = workspaceQueue.then(async () => {
    const problems = new Map();
    if (!canSave) return problems;
    // Another tab may hold a draft that has not been uploaded yet.
    try {
      const drafts = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
        .filter(draft => draft.workspacePending && !records.some(record => record.id === draft.id));
      if (drafts.length) records = [...records, ...drafts];
    } catch {}
    const snapshot = records;
    const uploaded = new Map();
    const remote = await window.researchWorkspace.read();
    const server = new Map(remote.records.map(record => [record.id, record]));
    const fromServer = saved => ({ id: saved.id, values: saved.data, workspacePending: false, workspaceRevision: saved.revision, assignedTo: saved.assigned_to });
    const updated = [];
    for (const record of snapshot) {
      const saved = server.get(record.id);
      server.delete(record.id);
      if (!record.workspacePending) {
        if (saved) updated.push(fromServer(saved));
        continue;
      }
      if (!saved && record.workspaceRevision) {
        problems.set(record.id, '“' + record.values['product-keyword'] + '” is no longer available to you.');
        continue;
      }
      const text = (values, key) => String(values[key] ?? '') || (key === 'analysis-approval' ? 'In process' : '');
      const editable = key => key === 'analysis-approval' || ['add', 'edit'].some(action => can('research.' + window.researchWorkspace.areaOf(key), action));
      const matches = saved && Object.keys(record.values).every(key => !editable(key) || text(record.values, key) === text(saved.data, key));
      if (matches) {
        updated.push(fromServer(saved));
        continue;
      }
      if (saved && record.workspaceRevision !== saved.revision) {
        problems.set(record.id, 'someone else changed “' + record.values['product-keyword'] + '”. Your version is kept in this browser.');
        updated.push(record);
        continue;
      }
      try {
        const result = await window.researchWorkspace.save(record);
        uploaded.set(record.id, { values: record.values, revision: result.revision });
        updated.push({ ...record, workspacePending: false, workspaceRevision: result.revision });
      } catch (error) {
        problems.set(record.id, error.message);
        updated.push(record);
      }
    }
    for (const saved of server.values()) updated.push(fromServer(saved));
    workspaceProblems = problems;
    if (records !== snapshot) {
      // Something was saved meanwhile. Keep it, but let it build on the version just uploaded.
      records = records.map(record => {
        const sent = uploaded.get(record.id);
        return sent ? { ...record, workspaceRevision: sent.revision, workspacePending: record.values !== sent.values && record.workspacePending } : record;
      });
      localStorage.setItem(storageKey, JSON.stringify(records));
      return problems;
    }
    const selectedBefore = snapshot.find(record => record.id === selectedId);
    const selectedAfter = updated.find(record => record.id === selectedId);
    const values = record => record && JSON.stringify(Object.entries(record.values).filter(([, value]) => value !== '' && value != null).sort());
    const changed = values(selectedBefore) !== values(selectedAfter);
    const editing = changed && dirty && selectedAfter;
    // Keep the version being edited, so saving it is recognised as a conflict instead of overwriting a colleague.
    records = editing ? updated.map(record => record === selectedAfter ? selectedBefore : record).filter(Boolean) : updated;
    localStorage.setItem(storageKey, JSON.stringify(records));
    refreshProducts();
    if (editing) {
      sheetStatus.textContent = 'This product changed for everyone while you were editing. Review the saved version in another tab before saving.';
      return problems;
    }
    if (changed && !selectedAfter && problems.has(selectedId)) {
      // Leave what was typed on screen so it can be copied.
      dirty = false;
    } else if (changed) {
      if (!selectedAfter) dirty = false;
      loadProduct(selectedId, false);
    } else {
      renderStage();
    }
    offerBrowserImport();
    sheetStatus.textContent = problems.size ? 'Not saved: ' + [...problems.values()].join(' ') : 'Saved products are up to date.';
    return problems;
  }).catch(error => {
    sheetStatus.textContent = error.message;
    return new Map([['', error.message]]);
  });
  return workspaceQueue;
}

// Products typed in before team accounts existed stay in this browser until someone chooses to import them.
// Only products this person may save in full are offered, so no detail is lost on the way.
function fullySavable(values) {
  const decision = { Approved: 'approve', Rejected: 'reject' }[values['analysis-approval']];
  if (decision && !can('research.validation', decision)) return false;
  return Object.entries(values).every(([key, value]) => !String(value ?? '').trim()
    || ['analysis-approval', 'analysis-currency'].includes(key)
    || ['add', 'edit'].some(action => can('research.' + window.researchWorkspace.areaOf(key), action)));
}
function browserProducts() {
  try {
    const known = new Set(records.map(record => record.id));
    return JSON.parse(localStorage.getItem(browserKey) ?? '[]').filter(record => /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(record?.id)
      && String(record.values?.['product-keyword'] ?? '').trim() && !known.has(record.id) && fullySavable(record.values));
  } catch {
    return [];
  }
}
const importButton = document.querySelector('#hunt-import');
function offerBrowserImport() {
  importButton.hidden = !can('research.hunting', 'add') || !browserProducts().length;
}
importButton.addEventListener('click', async () => {
  importButton.disabled = true;
  const drafts = browserProducts().map(({ id, values }) => ({ id, values, workspacePending: true }));
  records = [...records, ...drafts];
  const problems = await queueWorkspaceRefresh();
  // A product that was refused is not kept as a draft. The original stays in this browser.
  const refused = drafts.filter(draft => problems.has(draft.id)).map(draft => draft.id);
  if (refused.length) {
    records = records.filter(record => !refused.includes(record.id));
    localStorage.setItem(storageKey, JSON.stringify(records));
    refreshProducts();
  }
  importButton.disabled = false;
});

let sheetQueue = Promise.resolve();
function queuedSync(pushIds = []) {
  sheetQueue = sheetQueue.then(async () => {
    if (!window.productHuntingSheets?.connected() || !canSave) return;
    const snapshot = records;
    const originalStorage = localStorage.getItem(storageKey);
    const fields = Object.keys(formValues());
    const pending = [...new Set([...pushIds, ...snapshot.filter(record => record.syncPending).map(record => record.id)])];
    if (pending.length) sheetStatus.textContent = 'Uploading saved changes to Google Sheets…';
    const outcome = await window.productHuntingSheets.sync(snapshot, fields, pending);
    if (snapshot !== records || originalStorage !== localStorage.getItem(storageKey)) {
      sheetStatus.textContent = 'Saved data changed during sync. Save again to confirm the latest version.';
      return;
    }
    const selectedBefore = records.find(record => record.id === selectedId);
    const selectedAfter = outcome.records.find(record => record.id === selectedId);
    const selectedChanged = JSON.stringify(selectedBefore?.values) !== JSON.stringify(selectedAfter?.values);
    if (dirty && selectedChanged) {
      sheetStatus.textContent = 'This product changed in Google Sheets. Finish your current edit to check for conflicts.';
      return;
    }
    const serialized = JSON.stringify(outcome.records);
    if (serialized !== originalStorage) localStorage.setItem(storageKey, serialized);
    records = outcome.records;
    if (outcome.changed) {
      refreshProducts();
      if (selectedChanged && !dirty) loadProduct(selectedId, false);
    }
    sheetStatus.textContent = outcome.conflicts.length
      ? 'Sync conflict for ' + outcome.conflicts.join(', ') + '. Check the differences in the sheet and browser before saving again.'
      : pending.length ? 'Product saved to Google Sheets.'
        : 'Google Sheets connected · ' + new Date().toLocaleTimeString();
  }).catch(error => {
    sheetStatus.textContent = error.message || 'Google Sheets sync could not complete.';
  });
  return sheetQueue;
}

function openStageRoute(url) {
  const next = new URL(url, window.location.href);
  stage = stages.find(item => item.id === next.searchParams.get('stage')) ?? stages[0];
  loadProduct(next.searchParams.has('new') ? '' : next.searchParams.get('product') ?? rememberedProduct(), false);
}

if (window.productHuntingSheets?.configured) {
  connect.hidden = false;
  connect.addEventListener('click', async () => {
    connect.disabled = true;
    try {
      await window.productHuntingSheets.connect();
      sheetStatus.textContent = 'Loading product data from Google Sheets…';
      await queuedSync(records.filter(record => !record.sheetLink).map(record => record.id));
    } catch (error) {
      sheetStatus.textContent = error.message;
    } finally {
      connect.disabled = false;
    }
  });
  window.setInterval(() => {
    if (!document.hidden && window.productHuntingSheets.connected() && !dirty) queuedSync();
  }, 30000);
  window.addEventListener('focus', () => {
    if (!dirty && window.productHuntingSheets.connected()) queuedSync();
  });
  for (const link of document.querySelectorAll('.hunt-page-link')) {
    link.addEventListener('click', event => {
      if (!window.productHuntingSheets.connected() || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (dirty && !window.confirm('Discard unsaved changes to this product?')) return;
      dirty = false;
      window.history.pushState(null, '', link.href);
      openStageRoute(link.href);
    });
  }
  window.addEventListener('popstate', () => {
    if (dirty) {
      window.history.pushState(null, '', stageHref(stage.id, selectedId));
      return;
    }
    openStageRoute(window.location.href);
  });
}
marketFilter.addEventListener('change', renderProductList);
refreshProducts();
const requestedProduct = route.has('new') ? '' : route.get('product') ?? rememberedProduct();
loadProduct(requestedProduct, false);
window.siteAccess.hasUnsavedWork = () => dirty;
queueWorkspaceRefresh().then(() => {
  if (!requestedProduct || selectedId || dirty) return;
  if (records.some(record => record.id === requestedProduct)) loadProduct(requestedProduct, false);
  else if (route.has('product')) statusLine.textContent = 'That product is not available to you.';
});
window.addEventListener('focus', () => { if (!dirty) queueWorkspaceRefresh(); });
