// Research records and research services, limited by the database to what this person may use.
(() => {
  const { rpc, serverFunction, can } = window.siteAccess;
  try { sessionStorage.removeItem('bizconnect-research-session'); } catch {}
  const request = (action, body, timeout) => serverFunction('research-nightly-sync', { ...body, action }, timeout);
  const areaOf = key => ({ product: 'hunting', competitor: 'competitors', supplier: 'sourcing', analysis: 'analysis' })[key.split('-')[0]];

  window.researchWorkspace = {
    areaOf,
    read: async (view = 'workspace') => ({ records: await rpc('list_research_products', { p_view: view }) }),
    lastAudit: () => rpc('research_last_audit'),
    save: record => rpc('save_research_product', {
      p_id: record.id,
      p_revision: record.workspaceRevision ?? null,
      // Send only the areas this person can fill in. The server checks the same rules again.
      p_data: Object.fromEntries(Object.entries(record.values).filter(([key]) => key === 'analysis-approval'
        || ['add', 'edit'].some(action => can('research.' + areaOf(key), action))))
    }),
    searchEbay: filters => request('ebay-search', filters),
    sheetControls: () => request('sheet-link', {}),
    sync: () => request('sync', {}, 120000)
  };
})();
