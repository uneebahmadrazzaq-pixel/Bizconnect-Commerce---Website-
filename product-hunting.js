const stockForm = document.querySelector('#hunt-form');
const products = document.querySelector('#hunt-products');
const statusLine = document.querySelector('#hunt-status');
const storageKey = 'bizconnect-product-hunting-v1';
const yesNo = ['', 'Yes', 'No'];
const selectionFields = [
  ['keyword', 'Main keyword / product name', 'required'], ['hunter', 'Hunt by'],
  ['seasonal', 'Seasonal', yesNo], ['breakable', 'Breakable', yesNo],
  ['variation', 'High variation', yesNo], ['replica', 'Replica', yesNo],
  ['price', 'Price', 'number'], ['trend', 'Sales trend', ['', 'Incline', 'Stable', 'Decline']],
  ['highSellers', 'Sellers above 100 sales (target 3)', 'integer'],
  ['sales30', 'Terapeak sales (30 days)', 'integer'], ['sales90', 'Terapeak sales (90 days)', 'integer'],
  ['sales365', 'Terapeak sales (365 days)', 'integer'], ['average', 'Average sale price', 'number'],
  ['sellers', 'Total sellers', 'integer']
];
const competitorFields = [
  ['link', 'eBay listing URL', 'url'], ['feedback', 'Feedback count', 'integer'],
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

function addGroups(id, prefix, label, count, fields) {
  const target = document.querySelector(id);
  for (let index = 1; index <= count; index++) {
    const group = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = label + ' ' + index;
    const groupFields = document.createElement('div');
    groupFields.className = 'hunt-fields';
    addFields(groupFields, prefix + index + '-', fields);
    group.append(summary, groupFields);
    target.append(group);
  }
}

addFields(document.querySelector('#hunt-selection'), 'product-', selectionFields);
addGroups('#hunt-competitors', 'competitor-', 'Competitor', 3, competitorFields);
addGroups('#hunt-suppliers', 'supplier-', 'Supplier', 5, supplierFields);
addFields(document.querySelector('#hunt-analysis'), 'analysis-', analysisFields);

const results = document.querySelector('#hunt-results');
const calcNote = document.querySelector('#hunt-calc-note');
const totals = document.querySelector('#hunt-totals');
const summary = document.querySelector('#hunt-summary');

function updateAnalysis() {
  const value = key => stockForm.elements['analysis-' + key].value;
  const number = key => Number(value(key));
  const quantity = number('quantity');
  const hasInputs = value('selling') !== '' && value('cost') !== '' && Number.isSafeInteger(quantity) && quantity > 0
    && ['selling', 'cost', 'shipping', 'domestic', 'fulfilment', 'ebay', 'finance', 'tax', 'misc', 'weight', 'quantity']
      .every(key => stockForm.elements['analysis-' + key].validity.valid);
  results.hidden = !hasInputs;
  calcNote.hidden = hasInputs;
  calcNote.textContent = 'Enter a valid selling price, product cost, and shipment quantity to calculate the analysis.';
  if (!hasInputs) return;

  const fees = ['shipping', 'domestic', 'fulfilment', 'ebay', 'finance'].map(key => Math.round(number(key) * 100));
  const [shipping, domestic, fulfilment, ebay, finance] = fees;
  const sale = Math.round(number('selling') * 100);
  const productCost = Math.round(number('cost') * 100);
  const misc = Math.round(number('misc') * 100);
  const gross = sale - productCost - fees.reduce((sum, fee) => sum + fee, 0);
  const tax = Math.round(Math.max(gross, 0) * number('tax') / 100);
  const net = gross - tax - misc;
  const investment = (productCost + shipping + finance) * quantity;
  const profit = net * quantity;
  const maximumUnitTotal = sale + productCost + fees.reduce((sum, fee) => sum + fee, 0) + tax + misc;
  if (!Number.isSafeInteger(maximumUnitTotal * quantity)) {
    results.hidden = true;
    calcNote.hidden = false;
    calcNote.textContent = 'The shipment totals are too large to calculate accurately.';
    return;
  }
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
  const roi = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
  summary.replaceChildren();
  for (const [label, output] of [
    ['Total investment', money(investment)], ['Total profit', money(profit)],
    ['ROI', investment > 0 ? roi.format(profit / investment) : '—']
  ]) {
    const pair = document.createElement('div');
    const term = document.createElement('dt');
    const definition = document.createElement('dd');
    term.textContent = label;
    definition.textContent = output;
    pair.append(term, definition);
    summary.append(pair);
  }
}

let records = [];
let selectedId = '';
let dirty = false;
let canSave = true;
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

function refreshProducts() {
  products.replaceChildren(new Option('New product', ''));
  records.forEach(record => products.add(new Option(record.values['product-keyword'], record.id)));
  products.value = selectedId;
}

function loadProduct(id) {
  if (dirty && !window.confirm('Discard unsaved changes to this product?')) {
    products.value = selectedId;
    return;
  }
  stockForm.reset();
  selectedId = id;
  const record = records.find(item => item.id === id);
  if (record) {
    for (const input of stockForm.elements) {
      if (Object.hasOwn(record.values, input.name)) input.value = record.values[input.name];
    }
  }
  dirty = false;
  products.value = selectedId;
  if (canSave) statusLine.textContent = '';
  updateAnalysis();
}

products.addEventListener('change', () => loadProduct(products.value));
document.querySelector('#hunt-new').addEventListener('click', () => loadProduct(''));
stockForm.addEventListener('input', () => {
  dirty = true;
  updateAnalysis();
});
stockForm.addEventListener('invalid', event => {
  let panel = event.target.closest('details');
  while (panel) {
    panel.open = true;
    panel = panel.parentElement.closest('details');
  }
}, true);
stockForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!canSave) return;
  const values = Object.fromEntries(new FormData(stockForm));
  values['product-keyword'] = values['product-keyword'].trim();
  if (!values['product-keyword']) {
    const input = stockForm.elements['product-keyword'];
    input.closest('details').open = true;
    input.focus();
    statusLine.textContent = 'Enter a main keyword or product name.';
    return;
  }
  const id = selectedId || crypto.randomUUID();
  const updated = [...records.filter(record => record.id !== id), { id, values }];
  try {
    localStorage.setItem(storageKey, JSON.stringify(updated));
  } catch {
    statusLine.textContent = 'This browser could not save the product.';
    return;
  }
  records = updated;
  selectedId = id;
  dirty = false;
  refreshProducts();
  statusLine.textContent = 'Product saved in this browser.';
});
refreshProducts();
updateAnalysis();
