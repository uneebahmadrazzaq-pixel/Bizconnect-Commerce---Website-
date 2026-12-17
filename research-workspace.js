(() => {
  const endpoint = 'https://crcqdkpaofrvkbfmdsls.supabase.co/functions/v1/research-nightly-sync';
  const tokenKey = 'bizconnect-research-session';
  let token;
  try { token = sessionStorage.getItem(tokenKey); } catch {}

  function connected() {
    return Boolean(token && Number(token.split('.')[0]) > Date.now());
  }

  async function request(action, body = {}) {
    const response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token, ...body }),
      signal: AbortSignal.timeout(action === 'sync' ? 120000 : 15000)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The private research workspace could not be reached.');
    return result;
  }

  function attach(button, onConnect) {
    const dialog = document.createElement('dialog');
    dialog.className = 'research-unlock-dialog';
    dialog.innerHTML = '<form><h2>Unlock research sync</h2><label>Private connection key<input type="password" required autocomplete="off"></label><p role="status"></p><div><button type="button" class="tool-link">Cancel</button> <button class="tool-link tool-link-primary">Unlock</button></div></form>';
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    const input = dialog.querySelector('input');
    const note = dialog.querySelector('[role="status"]');
    const submit = dialog.querySelector('button:not([type])');
    dialog.querySelector('button[type=button]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => form.reset());
    button.addEventListener('click', () => {
      note.textContent = '';
      dialog.showModal();
      input.focus();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      submit.disabled = true;
      note.textContent = 'Checking your connection…';
      try {
        const result = await request('login', { key: input.value.trim() });
        token = result.token;
        try { sessionStorage.setItem(tokenKey, token); } catch {}
        button.textContent = 'Reconnect research sync';
        dialog.close();
        await onConnect();
      } catch (error) {
        note.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });
    if (connected()) {
      button.textContent = 'Reconnect research sync';
      onConnect();
    }
  }

  window.researchWorkspace = {
    attach,
    connected,
    read: () => request('read'),
    lookupEbayStore: filters => request('ebay-store-lookup', filters),
    searchEbay: filters => request('ebay-search', filters),
    sync: () => request('sync'),
    save: record => request('save', {
      id: record.id, revision: record.workspaceRevision, data: record.values
    })
  };
})();
