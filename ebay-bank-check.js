// Compares a bank statement with eBay payouts, supplier orders, returns and expenses. It runs in the browser: the statement is never uploaded.
(() => {
  function parseCSV(text) {
    const first = text.replace(/^\uFEFF/, '');
    const head = first.split(/\r?\n/, 1)[0];
    const separator = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
    const rows = [[]];
    let cell = '';
    let quoted = false;
    for (let at = 0; at < first.length; at++) {
      const letter = first[at];
      if (quoted) {
        if (letter !== '"') cell += letter;
        else if (first[at + 1] === '"') { cell += '"'; at++; } else quoted = false;
      } else if (letter === '"') quoted = true;
      else if (letter === separator || letter === '\n') {
        rows.at(-1).push(cell.trim());
        cell = '';
        if (letter === '\n') rows.push([]);
      } else if (letter !== '\r') cell += letter;
    }
    rows.at(-1).push(cell.trim());
    return rows.filter(row => row.some(Boolean));
  }

  function amount(text) {
    let value = String(text ?? '').replace(/[^\d.,()\-−]/g, '').replace('−', '-');
    if (!/\d/.test(value)) return null;
    const negative = /^\(.*\)$/.test(value) || value.includes('-');
    value = value.replace(/[()\-]/g, '');
    // 1.234,56 and 1,234.56: whichever sign comes last, with one or two digits after it, is the decimal sign.
    if (/,\d{1,2}$/.test(value)) value = value.replace(/\./g, '').replace(',', '.');
    else value = value.replace(/,/g, '');
    const number = Number(value);
    return Number.isFinite(number) ? Math.round((negative ? -number : number) * 100) / 100 : null;
  }

  const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  // dayFirst decides 03/04/2026. A date that can only be read one way ignores it.
  function date(text, dayFirst) {
    const value = String(text ?? '').trim();
    let parts = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value);
    let year, month, day;
    if (parts) [, year, month, day] = parts.map(Number);
    else if ((parts = /^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s,-]+(\d{2,4})/i.exec(value))) [day, month, year] = [Number(parts[1]), months.indexOf(parts[2].toLowerCase()) + 1, Number(parts[3])];
    else if ((parts = /^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/i.exec(value))) [month, day, year] = [months.indexOf(parts[1].toLowerCase()) + 1, Number(parts[2]), Number(parts[3])];
    else if ((parts = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(value))) {
      [day, month, year] = parts.slice(1).map(Number);
      if (month > 12 || (!dayFirst && day <= 12)) [day, month] = [month, day];
    } else return null;
    if (year < 100) year += 2000;
    const made = new Date(Date.UTC(year, month - 1, day));
    return month >= 1 && made.getUTCMonth() === month - 1 && made.getUTCDate() === day ? made.toISOString().slice(0, 10) : null;
  }

  // Finds the columns of a bank's file by their names.
  function readStatement(text, dayFirst = true) {
    const rows = parseCSV(text);
    const named = (row, pattern) => row.findIndex(cell => pattern.test(cell));
    const start = rows.findIndex(row => named(row, /date/i) >= 0 && (named(row, /amount|value|betrag/i) >= 0 || named(row, /credit|paid in|money in|deposit/i) >= 0));
    if (start < 0) throw new Error('This file has no columns called Date and Amount (or Money in and Money out). Download the statement from your bank as CSV.');
    const head = rows[start];
    const dates = named(head, /date/i);
    const money = named(head, /^(?!.*(credit|debit|balance)).*(amount|value|betrag)/i);
    const paidIn = named(head, /credit(?!or)|paid in|money in|deposit/i);
    const paidOut = named(head, /debit(?!or)|paid out|money out|withdrawal/i);
    const words = head.map((cell, index) => index).filter(index => /desc|detail|narrative|reference|memo|name|type|counter|merchant|payee/i.test(head[index]));
    const lines = [];
    const unread = [];
    rows.slice(start + 1).forEach((row, index) => {
      const when = date(row[dates], dayFirst);
      const value = money >= 0 && amount(row[money]) !== null ? amount(row[money]) : (Math.abs(amount(row[paidIn]) ?? 0) - Math.abs(amount(row[paidOut]) ?? 0));
      if (!when || (!value && !row[dates])) { if (row.length > 1) unread.push(start + index + 2); return; }
      if (value) lines.push({ row: start + index + 2, date: when, amount: Math.round(value * 100) / 100, text: [...new Set(words.map(word => row[word]).filter(Boolean))].join(' ') });
    });
    if (!lines.length) throw new Error('No transactions could be read from this file.');
    return { lines, unread, from: lines.reduce((least, line) => line.date < least ? line.date : least, lines[0].date), to: lines.reduce((most, line) => line.date > most ? line.date : most, lines[0].date) };
  }

  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const cents = value => Math.round(Number(value) * 100);
  const fromEbay = text => /e\s?bay/i.test(text);

  function check(statement, data) {
    const { lines, from, to } = statement;
    const free = new Set(lines);
    const issues = [];
    let verified = 0;
    const add = (kind, title, detail, value) => issues.push({ kind, title, detail, amount: value });
    // The closest free line with exactly this amount, within so many days after (or a few before) the date.
    const take = (value, when, before, after, test = () => true) => {
      const match = [...free].filter(line => cents(line.amount) === cents(value) && days(when, line.date) >= -before && days(when, line.date) <= after && test(line))
        .sort((a, b) => Math.abs(days(when, a.date)) - Math.abs(days(when, b.date)))[0];
      if (match) { free.delete(match); verified++; }
      return match;
    };

    // 1. Every eBay payout arrived in the bank.
    for (const payout of data.payouts) {
      if (payout.status !== 'SUCCEEDED' && payout.status !== 'INITIATED') {
        if (payout.date >= from) add('payout', 'eBay payout failed', 'Payout ' + payout.id + ' of ' + payout.date + ' has the status ' + payout.status.toLowerCase().replaceAll('_', ' ') + '.', payout.amount);
        continue;
      }
      if (!Number(payout.amount) || take(payout.amount, payout.date, 1, 7, line => fromEbay(line.text)) || take(payout.amount, payout.date, 1, 7)) continue;
      // It may still arrive after the statement ends, or have arrived before it began.
      if (days(payout.date, to) < 5 || payout.date < from) continue;
      add('payout', 'eBay payout not found in the bank', 'Payout ' + payout.id + ' was sent on ' + payout.date + '.', payout.amount);
    }
    // 2. Every supplier order was paid for once. One payment can cover several lines of the same supplier order.
    const purchases = new Map();
    for (const order of data.orders) {
      if (!order.supplier_order || order.supplier_cost == null) continue;
      const entry = purchases.get(order.supplier_order) ?? { id: order.supplier_order, date: order.supplier_date ?? order.date, amount: 0, orders: [] };
      entry.amount += Number(order.supplier_cost);
      entry.orders.push(order.order);
      purchases.set(order.supplier_order, entry);
    }
    for (const purchase of purchases.values()) {
      if (!purchase.amount || take(-purchase.amount, purchase.date, 4, 7)) continue;
      if (purchase.date < from || days(purchase.date, to) < 3) continue;
      add('purchase', 'Supplier payment not found in the bank', 'Supplier order ' + purchase.id + ' for eBay order ' + [...new Set(purchase.orders)].join(', ') + '.', -purchase.amount);
    }
    // 3. Refunds that the supplier is said to have paid really came in, and none was forgotten.
    for (const order of data.orders) {
      if (order.source_refund === 'received') {
        if (order.source_refund_amount == null) add('return', 'Supplier refund has no amount', 'Order ' + order.order + ' is marked as refunded by the supplier. Enter how much came back.', null);
        else if (!take(order.source_refund_amount, order.supplier_date ?? order.date, 0, 120)) add('return', 'Supplier refund not found in the bank', 'Order ' + order.order + ' is marked as refunded by the supplier.', Number(order.source_refund_amount));
      } else if (order.supplier_order && order.source_refund !== 'refused' && Number(order.total) > 0 && Number(order.refunded) >= Number(order.total)) {
        add('return', 'Buyer refunded, supplier refund missing', 'Order ' + order.order + ' was refunded to the buyer. ' + (order.source_refund === 'waiting' ? 'The supplier refund is still waiting.' : 'No supplier refund is recorded.'), order.supplier_cost == null ? null : Number(order.supplier_cost));
      }
    }
    // 4. Expenses.
    for (const expense of data.expenses) {
      if (take(-expense.amount, expense.date, 3, 7) || expense.date < from || days(expense.date, to) < 3) continue;
      add('expense', 'Expense not found in the bank', expense.category + ' on ' + expense.date + '.', -expense.amount);
    }
    // 5. eBay's own records agree with the orders.
    if (data.money.length) {
      const read = new Set(data.money.filter(entry => entry.kind === 'SALE').map(entry => entry.order));
      const refunds = new Map();
      data.money.filter(entry => entry.kind === 'REFUND').forEach(entry => refunds.set(entry.order, (refunds.get(entry.order) ?? 0) - Number(entry.gross)));
      const first = data.money.reduce((least, entry) => entry.date < least ? entry.date : least, data.money[0].date);
      const seen = new Set();
      for (const order of data.orders) {
        if (seen.has(order.order) || order.date < first || order.date < from || days(order.date, to) < 2) continue;
        seen.add(order.order);
        const all = data.orders.filter(other => other.order === order.order);
        const total = all.reduce((sum, other) => sum + Number(other.total), 0);
        if (!order.cancelled && total > 0 && !read.has(order.order)) add('order', 'Order has no payment on eBay', 'Order ' + order.order + ' of ' + order.date + ' is not in the eBay transactions.', total);
        const refunded = all.reduce((sum, other) => sum + Number(other.refunded), 0);
        if (refunded > 0 && !refunds.has(order.order)) add('order', 'Refund is not in the eBay transactions', 'Order ' + order.order + ' shows a refund to the buyer.', -refunded);
      }
    }
    // 6. What is left in the bank has no explanation here.
    for (const line of [...free].sort((a, b) => a.row - b.row)) {
      if (line.amount > 0) add('bank', fromEbay(line.text) ? 'Money from eBay that matches no payout' : 'Money in that nothing explains', line.date + ' · ' + (line.text || 'no description') + ' (row ' + line.row + ')', line.amount);
      else add('bank', 'Money out with no matching purchase or expense', line.date + ' · ' + (line.text || 'no description') + ' (row ' + line.row + ')', line.amount);
    }
    return { issues, verified, lines: lines.length, payouts: data.payouts.length, missing_costs: data.orders.filter(order => order.supplier_order && order.supplier_cost == null).length };
  }

  const tools = { parseCSV, amount, date, readStatement, check };
  if (typeof window === 'undefined') globalThis.bankCheck = tools;
  else window.bankCheck = tools;
})();
