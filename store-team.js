(() => {
  const client = window.supabase?.createClient('https://crcqdkpaofrvkbfmdsls.supabase.co', 'sb_publishable_FaiUGnKhvZThMSlzoQLqfQ_Nm_OTIyH', {
    auth: { storageKey: 'bizconnect-store-team-auth' }
  });
  const host = document.querySelector('#store-team-access');
  const localKey = 'bizconnect-ebay-stores-v1';
  const fail = error => { if (error) throw error; };
  const shared = { connected: false, records: [] };

  async function pageRows(query) {
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await query().range(offset, offset + 499);
      fail(error);
      rows.push(...data);
      if (data.length < 500) return rows;
    }
  }

  function localRecords() {
    const saved = JSON.parse(localStorage.getItem(localKey) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  }

  async function save(record) {
    const { error } = await client.from('team_stores').upsert({ id: record.id, country: record.country, data: record });
    fail(error);
  }

  async function readSales(id) {
    return pageRows(() => client.from('team_listing_sales').select('item_id,lifetime_sales,sales_7,sales_14,sales_30,imported_at').eq('store_id', id).order('item_id'));
  }

  async function importSales(storeId, rows) {
    const { data, error } = await client.rpc('import_team_listing_sales', { p_store: storeId, p_rows: rows });
    fail(error);
    return data;
  }

  async function setup() {
    const form = host?.querySelector('form');
    const actions = host?.querySelector('.store-actions');
    const status = host?.querySelector('[role=status]');
    const setStatus = message => { if (status) status.textContent = message; };
    if (!client) {
      if (form) form.hidden = true;
      setStatus('Team connection unavailable. Browser records are still accessible.');
      return;
    }
    const toggle = form?.querySelector('[data-password-toggle]');
    toggle?.addEventListener('click', () => {
      const password = form.elements.password;
      const show = password.type === 'password';
      password.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'Hide' : 'Show';
    });
    const submit = form?.querySelector('button[type=submit]');
    form?.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button[type=submit]');
      button.disabled = true;
      try {
        const credentials = Object.fromEntries(new FormData(form));
        const { error } = await client.auth.signInWithPassword(credentials);
        fail(error);
        location.reload();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });
    if (submit) submit.disabled = false;
    host?.querySelector('[data-signout]').addEventListener('click', async () => {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) status.textContent = error.message;
      else location.reload();
    });
    try {
      const { data: { session }, error } = await client.auth.getSession();
      fail(error);
      if (!session) return;
      if (form) form.hidden = true;
      if (actions) actions.hidden = false;
      const { data: member, error: memberError } = await client.from('store_team_members')
        .select('user_id').eq('user_id', session.user.id).maybeSingle();
      fail(memberError);
      const copy = host?.querySelector('[data-import]');
      if (copy) copy.hidden = !member;
      if (!member) {
        setStatus('This account is awaiting Store Data team access.');
        return;
      }
      const country = document.querySelector('#store-records')?.dataset.country;
      const id = new URLSearchParams(location.search).get('id');
      const readRecords = async () => (await pageRows(() => {
        let query = client.from('team_stores').select('id,country,data').order('id');
        if (country) query = query.eq('country', country);
        if (id) query = query.eq('id', id);
        return query;
      })).map(row => ({ ...row.data, id: row.id, country: row.country }));
      shared.records = country || id ? await readRecords() : [];
      shared.connected = true;
      const tools = host?.querySelector('[data-team-tools]');
      if (tools) tools.hidden = false;
      setStatus('Signed in to shared Store Data.');
      if (country) {
        let refreshing = false;
        const refresh = async () => {
          if (document.hidden || refreshing) return;
          refreshing = true;
          try {
            const records = await readRecords();
            if (JSON.stringify(records) !== JSON.stringify(shared.records)) {
              shared.records = records;
              window.dispatchEvent(new Event('store-team-updated'));
            }
            setStatus('Signed in to shared Store Data.');
          } catch {
            setStatus('Could not refresh shared stores. Trying again automatically.');
          } finally {
            refreshing = false;
          }
        };
        window.addEventListener('focus', refresh);
        setInterval(refresh, 15000);
      }
      copy?.addEventListener('click', async () => {
        copy.disabled = true;
        try {
          const rows = localRecords().filter(record => record &&
            /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(record.id) &&
            ['uk', 'usa', 'germany', 'australia'].includes(record.country));
          if (!rows.length) { status.textContent = 'No local store records found.'; return; }
          for (let i = 0; i < rows.length; i += 100) {
            const { error } = await client.from('team_stores').upsert(
              rows.slice(i, i + 100).map(record => ({ id: record.id, country: record.country, data: record })),
              { onConflict: 'id', ignoreDuplicates: true }
            );
            fail(error);
          }
          location.reload();
        } catch (error) {
          status.textContent = error.message;
        } finally {
          copy.disabled = false;
        }
      });
    } catch (error) {
      setStatus('Team Store Data unavailable. ' + error.message);
    }
  }

  window.storeTeam = { ...shared, shared, save, readSales, importSales, ready: setup() };
})();
