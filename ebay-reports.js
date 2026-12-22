const { client, can, rpc: reportRpc, assignControl: assignAccount, downloadCSV } = window.siteAccess;
const browserKey = 'bizconnect-ebay-account-reports-v1'; // Reports saved in this browser before team accounts.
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
let accounts = [];
let storageAvailable = false;
let editingId;
let showSamples = false;
let previousFilters;

function validReport(record) {
  return record && typeof record.id === 'string' && typeof record.account === 'string'
    && record.account.trim().length > 0 && record.account.trim().length <= 100
    && validMonth.test(record.month) && currencies.includes(record.currency)
    && levels.includes(record.level) && levels.includes(record.forecast)
    && amounts.every(key => Number.isSafeInteger(record[key]) && record[key] >= 0 && record[key] <= 99999999900)
    && counts.every(key => Number.isSafeInteger(record[key]) && record[key] >= 0 && record[key] <= 999999999)
    && typeof record.updated === 'string' && Number.isFinite(Date.parse(record.updated));
}

const sampleReports = [
  { account: 'Sample store A', level: 'Top Rated', forecast: 'Top Rated', sales: 862000, costs: 624500, cases: 0, feedback: 1 },
  { account: 'Sample store B', level: 'Above Standard', forecast: 'Below Standard', sales: 475000, costs: 392000, cases: 3, feedback: 2 },
  { account: 'Sample store C', level: 'Below Standard', forecast: 'Below Standard', sales: 195000, costs: 212500, cases: 5, feedback: 4 }
].map(report => ({ ...report, month: thisMonth, currency: 'GBP' }));

function needsAttention(report) {
  return report.cases > 0 || report.level === 'Below Standard' || report.forecast === 'Below Standard';
}

async function rowsOf(table, columns) {
  const found = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from(table).select(columns).order('id').range(offset, offset + 499);
    if (error) throw error;
    found.push(...data);
    if (data.length < 500) return found;
  }
}

async function load() {
  try {
    const [savedAccounts, savedReports] = await Promise.all([
      rowsOf('ebay_accounts', 'id,name,assigned_to'),
      rowsOf('ebay_account_reports', 'id,account_id,month,currency,level,forecast,sales,costs,cases,feedback,updated_at')
    ]);
    accounts = savedAccounts.sort((a, b) => a.name.localeCompare(b.name));
    const names = new Map(accounts.map(account => [account.id, account.name]));
    records = savedReports.map(({ account_id, updated_at, ...report }) => ({ ...report, account: names.get(account_id) ?? 'Unknown account', updated: updated_at }));
    storageAvailable = true;
  } catch (error) {
    storageAvailable = false;
    message.textContent = 'Reports could not be loaded. ' + error.message;
  }
  if (add) add.disabled = showSamples || !storageAvailable;
  document.querySelector('#report-accounts').replaceChildren(...accounts.map(account => new Option(account.name, account.name)));
  renderAccounts();
  offerImport();
  render();
}

// Runs a table change. Row rules can filter it to nothing, which means it was not permitted.
async function change(request, confirmation) {
  const { data, error } = await request;
  message.textContent = error ? (error.code === '23503' ? 'Delete this account’s reports first.' : error.message)
    : data.length ? confirmation : 'You do not have permission to change this.';
  if (!error) await load();
}

function renderAccounts() {
  const body = document.querySelector('#account-rows');
  if (!body) return;
  body.replaceChildren();
  for (const account of accounts) {
    const row = body.insertRow();
    row.insertCell().textContent = account.name;
    const assigned = row.insertCell();
    if (can('reports.accounts', 'assign')) assigned.append(assignAccount('accounts', account.id, account.assigned_to, error => { message.textContent = error.message; }));
    else assigned.textContent = '—';
    const actions = row.insertCell();
    const button = (label, work) => {
      const element = document.createElement('button');
      element.className = 'tool-link';
      element.type = 'button';
      element.textContent = label;
      element.setAttribute('aria-label', label + ' ' + account.name);
      element.addEventListener('click', work);
      actions.append(element);
    };
    if (can('reports.accounts', 'edit')) button('Rename', () => {
      const name = window.prompt('Account name', account.name)?.trim();
      if (name && name !== account.name) change(client.from('ebay_accounts').update({ name }).eq('id', account.id).select('id'), 'Account renamed.');
    });
    if (can('reports.accounts', 'delete')) button('Delete', () => {
      if (window.confirm('Delete ' + account.name + '?')) change(client.from('ebay_accounts').delete().eq('id', account.id).select('id'), 'Account deleted.');
    });
  }
}

function browserReports() {
  try {
    const key = report => [report.account.trim().toLowerCase(), report.month, report.currency].join('|');
    const known = new Set(records.map(key));
    return JSON.parse(localStorage.getItem(browserKey) ?? '[]').filter(report => validReport(report) && !known.has(key(report)));
  } catch {
    return [];
  }
}
const importReports = document.querySelector('#report-import');
function offerImport() {
  importReports.hidden = !storageAvailable || !can('reports.monthly', 'import') || !browserReports().length;
}
importReports.addEventListener('click', async () => {
  importReports.disabled = true;
  try {
    const waiting = browserReports();
    let count = 0;
    for (let i = 0; i < waiting.length; i += 100) count += await reportRpc('import_ebay_reports', { p_rows: waiting.slice(i, i + 100) });
    await load();
    message.textContent = count + ' reports imported.';
  } catch (error) {
    message.textContent = error.message;
  } finally {
    importReports.disabled = false;
  }
});
document.querySelector('#report-export')?.addEventListener('click', async () => {
  try {
    const exported = await reportRpc('export_ebay_reports');
    downloadCSV('ebay-account-reports.csv', [['Account', 'Month', 'Currency', 'Seller level', 'Forecast', 'Sales', 'Costs', 'Profit', 'Open cases', 'Negative feedback'],
      ...exported.map(report => [report.account, report.month, report.currency, report.level, report.forecast, report.sales / 100, report.costs / 100,
        (report.sales - report.costs) / 100, report.cases, report.feedback])]);
  } catch (error) {
    message.textContent = error.message;
  }
});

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
    if (showSamples || !(can('reports.monthly', 'edit') || can('reports.monthly', 'delete'))) {
      actions.textContent = '—';
      continue;
    }
    if (can('reports.monthly', 'edit')) {
      const button = document.createElement('button');
      button.className = 'tool-link';
      button.type = 'button';
      button.textContent = 'Edit';
      button.setAttribute('aria-label', 'Edit report for ' + report.account);
      button.addEventListener('click', () => openEditor(report));
      actions.append(button);
    }
    if (can('reports.monthly', 'delete')) {
      const remove = document.createElement('button');
      remove.className = 'tool-link';
      remove.type = 'button';
      remove.textContent = 'Delete';
      remove.setAttribute('aria-label', 'Delete report for ' + report.account);
      remove.addEventListener('click', () => {
        if (window.confirm('Delete the ' + report.month + ' report for ' + report.account + '?')) {
          change(client.from('ebay_account_reports').delete().eq('id', report.id).select('id'), 'Report deleted.');
        }
      });
      actions.append(remove);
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

form.addEventListener('submit', async event => {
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
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    let account = accounts.find(entry => entry.name.toLowerCase() === report.account.toLowerCase())?.id;
    if (!account) {
      if (!can('reports.accounts', 'add')) throw new Error('Choose one of the listed accounts. You cannot add a new one.');
      account = crypto.randomUUID();
      const { error } = await client.from('ebay_accounts').insert({ id: account, name: report.account });
      if (error) throw error;
      accounts.push({ id: account, name: report.account });
    }
    const values = { account_id: account, ...Object.fromEntries(fields.slice(1).map(key => [key, report[key]])) };
    const table = client.from('ebay_account_reports');
    const { data, error } = editingId
      ? await table.update({ ...values, updated_at: report.updated }).eq('id', editingId).select('id')
      : await table.insert({ id: report.id, ...values }).select('id');
    if (error) throw error.code === '23505' ? new Error('A report already exists for that account, month, and currency.') : error;
    if (!data.length) throw new Error('You do not have permission to change this report.');
  } catch (error) {
    formError.textContent = error.message;
    return;
  } finally {
    submit.disabled = false;
  }
  month.value = report.month;
  currency.value = report.currency;
  status.value = 'all';
  dialog.close();
  message.textContent = 'Account report saved.';
  await load();
});

const add = document.querySelector('#report-add');
add?.addEventListener('click', () => openEditor());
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
  if (add) add.disabled = showSamples || !storageAvailable;
  demo.setAttribute('aria-pressed', String(showSamples));
  demo.textContent = showSamples ? 'Show saved reports' : 'Show sample data';
  mode.textContent = showSamples ? 'Sample data for demonstration.' : 'Account reports are entered manually and shared with the people who can see that account.';
  render();
});
[month, currency, status].forEach(filter => filter.addEventListener('change', render));
month.value = thisMonth;
window.siteAccess.hasUnsavedWork = () => dialog.open;
load();
