(() => {
  const clientId = document.querySelector('meta[name="google-sheets-client-id"]')?.content.trim();
  if (!clientId) return;

  const scope = 'https://www.googleapis.com/auth/spreadsheets';
  const tab = 'Website Research Sync';
  let workbook;
  let session;
  let queue = Promise.resolve();
  let tokenClient;
  const library = document.createElement('script');
  library.src = 'https://accounts.google.com/gsi/client';
  library.async = true;
  document.head.append(library);

  function connected() {
    return Boolean(session && workbook && Date.now() < session.expires);
  }

  async function request(path, options = {}) {
    if (!connected()) throw new Error('Google Sheets authorization expired. Reconnect and save again.');
    const response = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + workbook + path, {
      ...options,
      headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000)
    });
    if (response.status === 401) session = undefined;
    if (!response.ok) {
      const reason = response.status === 403 ? 'Check that the connected Google account can edit the sheet.' : 'Reconnect or try again.';
      throw new Error('Product saved locally. Google Sheets did not confirm the upload. ' + reason);
    }
    return response.json();
  }

  function columnName(index) {
    let name = '';
    for (let number = index; number > 0; number = Math.floor((number - 1) / 26)) {
      name = String.fromCharCode(65 + (number - 1) % 26) + name;
    }
    return name;
  }

  const a1 = range => "'" + tab + "'!" + range;
  const valuesPath = range => '/values/' + encodeURIComponent(a1(range));
  const strings = (fields, values) => Object.fromEntries(fields.map(key => [key, String(values?.[key] ?? '')]));
  const same = (fields, left, right) => fields.every(key => left[key] === right[key]);

  async function readWorkbook(fields) {
    const headers = ['Product ID', ...fields];
    const metadata = await request('?fields=sheets(properties(title))');
    if (!metadata.sheets?.some(sheet => sheet.properties.title === tab)) {
      await request(':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ requests: [{ addSheet: { properties: { title: tab, gridProperties: { columnCount: headers.length, frozenRowCount: 1, frozenColumnCount: 2 } } } }] })
      });
    }
    const range = 'A:' + columnName(headers.length);
    const result = await request(valuesPath(range) + '?valueRenderOption=UNFORMATTED_VALUE');
    const rows = result.values ?? [];
    if (rows.length && JSON.stringify(rows[0]) !== JSON.stringify(headers)) {
      throw new Error('The Website Research Sync column names changed. Restore the headers to resume sync.');
    }
    return { headers, range, rows };
  }

  async function syncWorkbook(local, fields, pushIds) {
    const { headers, range, rows } = await readWorkbook(fields);
    const keywordIndex = fields.indexOf('product-keyword') + 1;
    const remote = new Map();
    const changes = [];
    const imports = [];
    const conflicts = [];
    if (!rows.length) changes.push({ range: a1('A1'), values: [headers] });
    for (const [offset, row] of rows.slice(1).entries()) {
      if (!String(row[keywordIndex] ?? '').trim()) continue;
      const id = String(row[0] ?? '').trim() || crypto.randomUUID();
      if (remote.has(id)) throw new Error('The spreadsheet contains duplicate Product IDs. Sync was paused.');
      const values = Object.fromEntries(fields.map((key, index) => [key, String(row[index + 1] ?? '')]));
      const rowNumber = offset + 2;
      remote.set(id, { values, rowNumber });
      if (!String(row[0] ?? '').trim()) changes.push({ range: a1('A' + rowNumber), values: [[id]] });
    }

    const next = [];
    const append = [];
    for (const record of local) {
      const entry = remote.get(record.id);
      const draft = strings(fields, record.values);
      const base = record.sheetLink?.workbook === workbook ? strings(fields, record.sheetLink.values) : null;
      const push = pushIds.includes(record.id);
      remote.delete(record.id);
      if (record.sheetLink && !base) {
        if (push || entry) conflicts.push(draft['product-keyword']);
        next.push(record);
        continue;
      }
      if (!entry) {
        if (base) {
          conflicts.push(draft['product-keyword']);
          next.push(record);
        } else if (push) {
          append.push([record.id, ...fields.map(key => draft[key])]);
          next.push({ ...record, syncPending: false, sheetLink: { workbook, values: draft } });
        } else {
          next.push(record);
        }
        continue;
      }

      const values = { ...draft };
      const sheetValues = { ...entry.values };
      let conflict = false;
      fields.forEach((key, index) => {
        if (draft[key] === entry.values[key]) return;
        if (!base || (draft[key] !== base[key] && entry.values[key] !== base[key])) {
          conflict = true;
          return;
        }
        if (draft[key] === base[key]) {
          values[key] = entry.values[key];
        } else if (push) {
          sheetValues[key] = draft[key];
          changes.push({ range: a1(columnName(index + 2) + entry.rowNumber), values: [[draft[key]]] });
        }
      });
      if (conflict) {
        conflicts.push(draft['product-keyword']);
        // Keep a conflicting cell's previous baseline so the next sync still detects it.
        for (const key of fields) {
          if (draft[key] !== entry.values[key] && (!base || (draft[key] !== base[key] && entry.values[key] !== base[key]))) {
            sheetValues[key] = base?.[key] ?? entry.values[key];
          }
        }
      }
      next.push({
        ...record, values, syncPending: conflict ? record.syncPending : false,
        sheetLink: conflict && !base ? undefined : { workbook, values: sheetValues }
      });
    }
    for (const [id, entry] of remote) {
      next.push({ id, values: entry.values, sheetLink: { workbook, values: { ...entry.values } } });
      imports.push(id);
    }

    if (changes.length) {
      await request('/values:batchUpdate', {
        method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: changes })
      });
    }
    if (append.length) {
      await request(valuesPath(range) + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', {
        method: 'POST', body: JSON.stringify({ values: append })
      });
    }
    return {
      records: next,
      imported: imports.length,
      changed: next.some((record, index) => !local[index] || !same(fields, strings(fields, local[index].values), record.values)),
      conflicts
    };
  }

  window.productHuntingSheets = {
    configured: true,
    connected,
    connect() {
      const url = window.prompt('Paste the Google Sheets link for your Stock Product Hunting workbook.');
      const match = url?.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)(?:[/?#]|$)/);
      if (!match) return Promise.reject(new Error('A valid Google Sheets link is required.'));
      const oauth = window.google?.accounts?.oauth2;
      if (!oauth) return Promise.reject(new Error('Google sign-in is unavailable. Refresh the page and try again.'));
      return new Promise((resolve, reject) => {
        window.clearTimeout(tokenClient);
        tokenClient = window.setTimeout(() => reject(new Error('Google authorization was not completed.')), 90000);
        const client = oauth.initTokenClient({
          client_id: clientId,
          scope,
          callback(response) {
            window.clearTimeout(tokenClient);
            if (!response.access_token || !oauth.hasGrantedAllScopes(response, scope)) {
              reject(new Error('Google Sheets permission was not granted.'));
              return;
            }
            workbook = match[1];
            session = { token: response.access_token, expires: Date.now() + Number(response.expires_in) * 1000 };
            resolve();
          },
          error_callback() {
            window.clearTimeout(tokenClient);
            reject(new Error('Google authorization was not completed.'));
          }
        });
        client.requestAccessToken();
      });
    },
    sync(records, fields, pushIds = []) {
      const saving = queue.then(() => syncWorkbook(records, fields, pushIds));
      queue = saving.catch(() => {});
      return saving;
    }
  };
})();
