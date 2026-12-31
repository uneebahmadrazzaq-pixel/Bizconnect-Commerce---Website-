// Google Sheet for eBay orders. Paste it into Extensions > Apps Script of the sheet, run setupOrders once, then deploy it as a web app
// (Execute as: Me. Who has access: Anyone). The website sends orders here every 15 minutes, one tab for each eBay account.
// The team fills in the four green columns. Everything else is written by the website.
const ORDER_HEADERS = ['Order date', 'Order number', 'Buyer', 'Item', 'Options', 'SKU', 'Qty', 'Total', 'Currency', 'Status', 'Ship by', 'Delivered', 'Returns and cases',
  'Supplier order number', 'Supplier cost', 'Carrier', 'Tracking number', 'Problem', 'Key', 'Last sync'];
const TYPED = ['supplier_order', 'supplier_cost', 'carrier', 'tracking'];
const FIRST_TYPED = 14;
const PROBLEM = 18;
const KEY = 19;
const LAST = 20;

function setupOrders() {
  const workbook = SpreadsheetApp.getActiveSpreadsheet();
  const settings = PropertiesService.getScriptProperties();
  const key = settings.getProperty('ORDERS_KEY') || Utilities.getUuid() + Utilities.getUuid();
  settings.setProperties({ ORDERS_WORKBOOK: workbook.getId(), ORDERS_KEY: key });
  SpreadsheetApp.getUi().alert('Connection key for the website', key, SpreadsheetApp.getUi().ButtonSet.OK);
}

function doPost(event) {
  const settings = PropertiesService.getScriptProperties();
  const answer = value => ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
  try {
    const request = JSON.parse(event.postData.contents);
    if (!sameKey(settings.getProperty('ORDERS_KEY'), request.key)) return answer({ error: 'The connection key is wrong. Copy it again from the sheet.' });
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const tab = ordersTab(SpreadsheetApp.openById(settings.getProperty('ORDERS_WORKBOOK')), String(request.account));
      return answer(request.action === 'read' ? { typed: typedOrders(tab) } : writeOrders(tab, request));
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return answer({ error: 'The sheet could not finish this update.' });
  }
}

function sameKey(expected, received) {
  if (!expected || typeof received !== 'string' || received.length !== expected.length) return false;
  let different = 0;
  for (let index = 0; index < expected.length; index++) different |= expected.charCodeAt(index) ^ received.charCodeAt(index);
  return different === 0;
}

function ordersTab(workbook, account) {
  const name = account.replace(/[\[\]*?:\/\\']/g, ' ').slice(0, 90).trim() || 'Orders';
  const found = workbook.getSheetByName(name);
  if (found) {
    if (String(found.getRange(1, KEY).getValue()) !== 'Key') throw new Error('Another tab has this name');
    return found;
  }
  const tab = workbook.insertSheet(name);
  if (tab.getMaxColumns() < ORDER_HEADERS.length) tab.insertColumnsAfter(tab.getMaxColumns(), ORDER_HEADERS.length - tab.getMaxColumns());
  tab.getRange(1, 1, 1, ORDER_HEADERS.length).setValues([ORDER_HEADERS]).setFontWeight('bold');
  tab.getRange(1, FIRST_TYPED, 1, TYPED.length).setBackground('#d9ead3');
  tab.setFrozenRows(1);
  tab.setFrozenColumns(2);
  tab.hideColumns(KEY, 2);
  // As text, so that long numbers keep every digit.
  tab.getRange(1, 1, tab.getMaxRows(), ORDER_HEADERS.length).setNumberFormat('@');
  return tab;
}

const typedText = values => JSON.stringify(TYPED.map(name => String(values[name] == null ? '' : values[name]).trim()));
const rowTyped = row => typedText(Object.fromEntries(TYPED.map((name, index) => [name, row[FIRST_TYPED - 1 + index]])));

function readOrders(tab) {
  const count = tab.getLastRow() - 1;
  return count > 0 ? tab.getRange(2, 1, count, ORDER_HEADERS.length).getDisplayValues() : [];
}

// Rows where somebody typed something since the website last wrote them.
function typedOrders(tab) {
  return readOrders(tab).filter(row => row[KEY - 1] && rowTyped(row) !== row[LAST - 1])
    .map(row => ({ key: row[KEY - 1], ...Object.fromEntries(JSON.parse(rowTyped(row)).map((value, index) => [TYPED[index], TYPED[index] === 'supplier_cost' ? value.replace(/[£$€,\s]/g, '') : value])) }))
    .slice(0, 500);
}

function writeOrders(tab, request) {
  const rows = readOrders(tab);
  const places = new Map(rows.map((row, index) => [row[KEY - 1], index]));
  const seen = new Map((request.seen || []).map(entry => [entry.key, entry]));
  const problems = new Map((request.problems || []).map(entry => [entry.key, entry.problem]));
  const safe = value => /^[=+\-@]/.test(String(value)) ? "'" + value : value;
  const changed = new Set();
  // A cell that somebody changed after it was read stays as it is, and is read next time.
  const untouched = (row, entry) => {
    const now = rowTyped(row);
    return now === row[LAST - 1] || (entry && now.replace(/[£$€,\s]/g, '') === typedText(entry).replace(/[£$€,\s]/g, ''));
  };
  seen.forEach((entry, key) => {
    const index = places.get(key);
    if (index === undefined || !untouched(rows[index], entry)) return;
    rows[index][LAST - 1] = rowTyped(rows[index]);
    rows[index][PROBLEM - 1] = problems.get(key) || '';
    changed.add(index);
  });
  (request.rows || []).forEach(order => {
    const facts = [order.date, order.order, order.buyer, order.title, order.variation, order.sku, order.quantity, Number(order.total).toFixed(2), order.currency, order.status, order.ship_by, order.delivered, order.cases].map(value => safe(value == null ? '' : value));
    let index = places.get(order.key);
    if (index === undefined) {
      index = rows.push(Array(ORDER_HEADERS.length).fill('')) - 1;
      places.set(order.key, index);
      rows[index][KEY - 1] = order.key;
      rows[index][LAST - 1] = rowTyped(rows[index]);
    }
    const row = rows[index];
    facts.forEach((value, column) => { row[column] = value; });
    if (untouched(row) && !problems.has(order.key)) {
      TYPED.forEach((name, column) => { row[FIRST_TYPED - 1 + column] = safe(order[name] == null ? '' : order[name]); });
      row[LAST - 1] = typedText(order);
    }
    changed.add(index);
  });
  const last = rows.length + 1;
  if (last > tab.getMaxRows()) {
    const more = last - tab.getMaxRows() + 200;
    tab.insertRowsAfter(tab.getMaxRows(), more);
  }
  // Neighbouring rows are written together.
  const order = [...changed].sort((a, b) => a - b);
  for (let at = 0; at < order.length;) {
    let end = at;
    while (order[end + 1] === order[end] + 1) end++;
    tab.getRange(order[at] + 2, 1, end - at + 1, ORDER_HEADERS.length).setNumberFormat('@').setValues(rows.slice(order[at], order[end] + 1));
    at = end + 1;
  }
  return { written: changed.size };
}
