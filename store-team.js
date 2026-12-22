// Shared store records for the eBay store pages. The database returns only the stores this person may see.
(() => {
  const { client, can, rpc } = window.siteAccess;
  const localKey = 'bizconnect-ebay-stores-v1';
  const countries = ['uk', 'usa', 'germany', 'australia'];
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

  async function save(record) {
    const { assignedTo, ...data } = record;
    const known = shared.records.some(saved => saved.id === record.id);
    if (!known) {
      const { error } = await client.from('team_stores').insert({ id: record.id, country: record.country, data });
      fail(error);
      return;
    }
    const { data: changed, error } = await client.from('team_stores').update({ country: record.country, data }).eq('id', record.id).select('id');
    fail(error);
    if (!changed.length) throw new Error('You do not have permission to change this store.');
  }

  async function remove(id) {
    const { data, error } = await client.from('team_stores').delete().eq('id', id).select('id');
    fail(error);
    if (!data.length) throw new Error('You do not have permission to delete this store.');
  }

  async function readSales(id) {
    return pageRows(() => client.from('team_listing_sales').select('item_id,lifetime_sales,sales_7,sales_14,sales_30,imported_at').eq('store_id', id).order('item_id'));
  }

  const importSales = (storeId, rows) => rpc('import_team_listing_sales', { p_store: storeId, p_rows: rows });

  function setupImport(country, status) {
    const button = document.querySelector('#store-import');
    if (!button || !can('stores.' + country, 'import')) return;
    let rows = [];
    try {
      rows = JSON.parse(localStorage.getItem(localKey) ?? '[]').filter(record => record?.country === country &&
        /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(record.id) && !shared.records.some(saved => saved.id === record.id));
    } catch {}
    button.hidden = !rows.length;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        for (let i = 0; i < rows.length; i += 100) {
          await rpc('import_team_stores', { p_rows: rows.slice(i, i + 100).map(record => ({ id: record.id, country, data: record })) });
        }
        location.reload();
      } catch (error) {
        status.textContent = error.message;
        button.disabled = false;
      }
    });
  }

  async function setup() {
    await window.siteAccess.ready;
    if (!countries.some(country => can('stores.' + country))) return;
    const country = document.querySelector('#store-records')?.dataset.country;
    const id = new URLSearchParams(location.search).get('id');
    const readRecords = async () => (await pageRows(() => {
      let query = client.from('team_stores').select('id,country,data,assigned_to').order('id');
      if (country) query = query.eq('country', country);
      if (id) query = query.eq('id', id);
      return query;
    })).map(row => ({ ...row.data, id: row.id, country: row.country, assignedTo: row.assigned_to }));
    shared.records = country || id ? await readRecords() : [];
    shared.connected = true;
    if (!country) return;
    setupImport(country, document.querySelector('#store-page-status'));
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
      } catch {
        // The next refresh tries again.
      } finally {
        refreshing = false;
      }
    };
    window.addEventListener('focus', refresh);
    setInterval(refresh, 15000);
  }

  window.storeTeam = { shared, save, remove, readSales, importSales, ready: setup().catch(console.error) };
})();
