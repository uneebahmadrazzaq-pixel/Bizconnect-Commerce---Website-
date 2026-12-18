(() => {
  const aliases = {
    item_id: ['ebayitemid', 'itemid', 'listingid', 'ebaylistingid', 'ebaylink', 'ebayurl', 'listingurl', 'producturl', 'productlink'],
    lifetime_sales: ['lifetimesales', 'totalsales', 'totalsold', 'lifetimesold'],
    sales_7: ['7daysales', 'sales7', 'sales7days', '7dayssold', '7daysalescount', '7dayssales', '7daysold'],
    sales_14: ['14daysales', 'sales14', 'sales14days', '14dayssold', '14dayssales', '14daysold'],
    sales_30: ['30daysales', 'sales30', 'sales30days', '30dayssold', '30dayssales', '30daysold']
  };
  const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');

  function itemId(value) {
    const raw = String(value ?? '').trim();
    if (/^\d{9,20}$/.test(raw)) return raw;
    const typed = /^v1\|(\d{9,20})\|\d+$/.exec(raw);
    if (typed) return typed[1];
    try {
      const url = new URL(raw);
      if (!['http:', 'https:'].includes(url.protocol) || !/(^|\.)ebay\.(com|co\.uk|de|com\.au)$/i.test(url.hostname)) return '';
      return /^\/itm\/(?:[^/]+\/)?(\d{9,20})\/?$/.exec(url.pathname)?.[1] || '';
    } catch {
      return '';
    }
  }

  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const character = text[i];
      if (character === '"' && quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (character === '"') {
        quoted = !quoted;
      } else if (!quoted && (character === ',' || character === '\n' || character === '\r')) {
        row.push(field.trim());
        field = '';
        if (character !== ',') {
          if (row.some(Boolean)) rows.push(row);
          row = [];
          if (character === '\r' && text[i + 1] === '\n') i++;
        }
      } else {
        field += character;
      }
    }
    if (quoted) throw new Error('The CSV contains an unclosed quoted field.');
    row.push(field.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  function read(text) {
    const [header = [], ...rows] = parseCSV(text.replace(/^\uFEFF/, ''));
    const columns = Object.fromEntries(Object.entries(aliases).map(([key, names]) =>
      [key, header.findIndex(value => names.includes(normalize(value)))]));
    const metrics = Object.keys(columns).filter(key => key !== 'item_id' && columns[key] >= 0);
    if (columns.item_id < 0 || !metrics.length) {
      throw new Error('Include an eBay Item ID or listing URL and at least one sales column.');
    }
    if (!rows.length || rows.length > 2000) throw new Error('The CSV must have 1–2,000 listing rows.');
    const result = new Map();
    rows.forEach((row, index) => {
      const id = itemId(row[columns.item_id]);
      if (!id) throw new Error('Invalid eBay item ID on CSV row ' + (index + 2) + '.');
      const source = { item_id: id };
      for (const key of metrics) {
        const raw = row[columns[key]] ?? '';
        if (raw === '') continue;
        if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw) || Number(raw.replaceAll(',', '')) > 2147483647) {
          throw new Error('Invalid sales count on CSV row ' + (index + 2) + '.');
        }
        source[key] = Number(raw.replaceAll(',', ''));
        if (result.get(id)?.[key] != null && result.get(id)[key] !== source[key]) {
          throw new Error('Conflicting sales counts for item ' + id + '.');
        }
      }
      if (Object.keys(source).length > 1) result.set(id, { ...result.get(id), ...source });
    });
    if (!result.size) throw new Error('No sales values were found in the CSV.');
    return [...result.values()];
  }

  window.storeZikImport = { itemId, read };
})();
