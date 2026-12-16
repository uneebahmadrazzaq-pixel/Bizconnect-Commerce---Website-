(() => {
  const clientId = document.querySelector('meta[name="google-sheets-client-id"]')?.content.trim();
  if (!clientId) return;

  const scope = 'https://www.googleapis.com/auth/spreadsheets';
  const tab = 'Website Product Audits';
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

  async function saveRevision(record, analysis) {
    const fields = Object.keys(record.values);
    const headers = ['Revision ID', 'Product ID', 'Saved at', 'Investment', 'Net profit', 'ROI', ...fields];
    const metadata = await request('?fields=sheets(properties(title))');
    if (!metadata.sheets?.some(sheet => sheet.properties.title === tab)) {
      await request(':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ requests: [{ addSheet: { properties: { title: tab, gridProperties: { columnCount: headers.length, frozenRowCount: 1 } } } }] })
      });
    }
    const sheetRange = range => '/values/' + encodeURIComponent("'" + tab + "'!" + range);
    const firstRow = await request(sheetRange('1:1'));
    if (!firstRow.values?.length) {
      await request(sheetRange('A1') + '?valueInputOption=RAW', {
        method: 'PUT', body: JSON.stringify({ values: [headers] })
      });
    } else if (JSON.stringify(firstRow.values[0]) !== JSON.stringify(headers)) {
      throw new Error('Product saved locally. The Website Product Audits tab has a different column layout.');
    }
    const revisions = await request(sheetRange('A2:A'));
    if (revisions.values?.some(row => row[0] === record.revision)) return;
    let lastColumn = '';
    for (let column = headers.length; column > 0; column = Math.floor((column - 1) / 26)) {
      lastColumn = String.fromCharCode(65 + (column - 1) % 26) + lastColumn;
    }
    await request(sheetRange('A:' + lastColumn) + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', {
      method: 'POST',
      body: JSON.stringify({
        values: [[record.revision, record.id, record.updated, analysis?.investment ?? '', analysis?.profit ?? '',
          analysis?.roi ?? '', ...fields.map(key => record.values[key])]]
      })
    });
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
    save(record, analysis) {
      const saving = queue.then(() => saveRevision(record, analysis));
      queue = saving.catch(() => {});
      return saving;
    }
  };
})();
