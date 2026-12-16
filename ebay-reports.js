const storageKey = 'bizconnect-ebay-account-reports-v1';
const month = document.querySelector('#report-month');
const currency = document.querySelector('#report-currency');
const status = document.querySelector('#report-status');
const rows = document.querySelector('#report-rows');
const table = document.querySelector('#report-table');
const empty = document.querySelector('#report-empty');
const dialog = document.querySelector('#report-dialog');
const form = document.querySelector('#report-form');
const mode = document.querySelector('#report-mode');
const message = document.querySelector('#report-message');
const formError = document.querySelector('#report-form-error');
const demo = document.querySelector('#report-demo');
const fields = ['account', 'month', 'currency', 'level', 'forecast', 'sales', 'costs', 'cases', 'feedback'];
const amounts = ['sales', 'costs'];
const counts = ['cases', 'feedback'];
const levels = ['Top Rated', 'Above Standard', 'Below Standard', 'Unknown'];
const currencies = Array.from(currency.options, option => option.value);
const now = new Date();
const thisMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/;
let records = [];
let storageAvailable = true;
let editingId;
let showSamples = false;
let previousFilters;

function validReport(record) {
  return record && typeof record.id === 'string' && typeof record.account === 'string'
    && record.account.trim().length > 0 && record.account.length <= 100
    && validMonth.test(record.month) && currencies.includes(record.currency)
    && levels.includes(record.level) && levels.includes(record.forecast)
    && amounts.every(key => Number.isSafeInteger(record[key]) && record[key] >= 0 && record[key] <= 99999999900)
    && counts.every(key => Number.isSafeInteger(record[key]) && record[key] >= 0 && record[key] <= 999999999)
    && typeof record.updated === 'string' && Number.isFinite(Date.parse(record.updated));
}

try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(saved) || !saved.every(validReport)) throw new Error('Invalid saved reports');
  records = saved;
} catch {
  storageAvailable = false;
  message.textContent = 'Saved reports could not be loaded. Report editing is unavailable in this browser.';
}

const sampleReports = [
  { account: 'Sample store A', level: 'Top Rated', forecast: 'Top Rated', sales: 862000, costs: 624500, cases: 0, feedback: 1 },
  { account: 'Sample store B', level: 'Above Standard', forecast: 'Below Standard', sales: 475000, costs: 392000, cases: 3, feedback: 2 },
  { account: 'Sample store C', level: 'Below Standard', forecast: 'Below Standard', sales: 195000, costs: 212500, cases: 5, feedback: 4 }
].map(report => ({ ...report, month: thisMonth, currency: 'GBP' }));

function needsAttention(report) {
  return report.cases > 0 || report.level === 'Below Standard' || report.forecast === 'Below Standard';
}

function render() {
  const format = new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.value });
  const money = pennies => format.format(pennies / 100);
  const selected = (showSamples ? sampleReports : records).filter(report =>
    report.month === month.value && report.currency === currency.value &&
    (status.value === 'all' || status.value === report.level || (status.value === 'attention' && needsAttention(report)))
  ).sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)) || a.account.localeCompare(b.account));
  const total = key => selected.reduce((sum, report) => sum + report[key], 0);
  document.querySelector('#total-sales').textContent = selected.length ? money(total('sales')) : '—';
  document.querySelector('#total-profit').textContent = selected.length ? money(total('sales') - total('costs')) : '—';
  document.querySelector('#total-cases').textContent = selected.length ? total('cases') : '—';
  document.querySelector('#total-feedback').textContent = selected.length ? total('feedback') : '—';
  rows.replaceChildren();
  for (const report of selected) {
    const row = rows.insertRow();
    const forecast = report.forecast === 'Below Standard' && report.level !== 'Below Standard'
      ? 'Below Standard · At risk' : report.forecast;
    const values = [
      report.account, report.level, forecast, money(report.sales), money(report.sales - report.costs),
      report.cases, report.feedback, report.updated ? new Date(report.updated).toLocaleDateString() : 'Sample'
    ];
    for (const value of values) {
      const cell = row.insertCell();
      cell.textContent = value;
      if (typeof value === 'string' && value.startsWith('Below Standard')) cell.classList.add('ebay-attention');
    }
    const actions = row.insertCell();
    if (showSamples || !storageAvailable) {
      actions.textContent = '—';
    } else {
      const button = document.createElement('button');
      button.className = 'tool-link';
      button.type = 'button';
      button.textContent = 'Edit';
      button.setAttribute('aria-label', 'Edit report for ' + report.account);
      button.addEventListener('click', () => openEditor(report));
      actions.append(button);
    }
  }
  table.hidden = selected.length === 0;
  empty.hidden = selected.length > 0;
}

function openEditor(report) {
  form.reset();
  formError.textContent = '';
  editingId = report?.id;
  document.querySelector('#report-dialog-title').textContent = editingId ? 'Edit account report' : 'Add account report';
  form.elements.month.value = month.value || thisMonth;
  form.elements.currency.value = currency.value;
  if (report) {
    for (const key of fields) form.elements[key].value = amounts.includes(key) ? report[key] / 100 : report[key];
  }
  dialog.showModal();
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  const report = {
    ...values,
    id: editingId ?? crypto.randomUUID(),
    account: values.account.trim(),
    sales: Math.round(Number(values.sales) * 100),
    costs: Math.round(Number(values.costs) * 100),
    cases: Number(values.cases),
    feedback: Number(values.feedback),
    updated: new Date().toISOString()
  };
  if (!validReport(report)) {
    formError.textContent = 'Enter a valid account, reporting month, and values.';
    return;
  }
  const duplicate = records.some(existing => existing.id !== report.id && existing.month === report.month
    && existing.currency === report.currency && existing.account.toLowerCase() === report.account.toLowerCase());
  if (duplicate) {
    formError.textContent = 'A report already exists for that account, month, and currency. Edit the existing report.';
    return;
  }
  const nextRecords = [...records.filter(existing => existing.id !== report.id), report];
  try {
    localStorage.setItem(storageKey, JSON.stringify(nextRecords));
  } catch {
    formError.textContent = 'The report could not be saved in this browser.';
    return;
  }
  records = nextRecords;
  month.value = report.month;
  currency.value = report.currency;
  status.value = 'all';
  dialog.close();
  message.textContent = 'Account report saved in this browser.';
  render();
});

const add = document.querySelector('#report-add');
add.disabled = !storageAvailable;
add.addEventListener('click', () => openEditor());
document.querySelector('#report-cancel').addEventListener('click', () => dialog.close());
demo.addEventListener('click', () => {
  showSamples = !showSamples;
  if (showSamples) {
    previousFilters = [month.value, currency.value, status.value];
    month.value = thisMonth;
    currency.value = 'GBP';
    status.value = 'all';
  } else {
    [month.value, currency.value, status.value] = previousFilters;
  }
  add.disabled = showSamples || !storageAvailable;
  demo.setAttribute('aria-pressed', String(showSamples));
  demo.textContent = showSamples ? 'Show saved reports' : 'Show sample data';
  mode.textContent = showSamples ? 'Sample data for demonstration.' : 'Account reports are entered manually and saved in this browser.';
  render();
});
[month, currency, status].forEach(filter => filter.addEventListener('change', render));
month.value = thisMonth;
render();
