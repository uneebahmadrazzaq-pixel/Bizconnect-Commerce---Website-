// eBay and AliExpress send people back here after they sign in.
(async () => {
  const status = document.querySelector('#connect-status');
  const answer = new URLSearchParams(location.search);
  let started = null;
  try {
    started = sessionStorage.getItem('bizconnect-connect-state');
    sessionStorage.removeItem('bizconnect-connect-state');
  } catch {}
  history.replaceState(null, '', location.pathname); // The code works once and does not belong in the history.
  const code = answer.get('code');
  if (!code) {
    status.textContent = answer.get('error') || answer.has('isAuthSuccessful') ? 'The connection was cancelled. Nothing was changed.' : 'Open Accounts and press Connect to start.';
    return;
  }
  try {
    const result = await window.siteAccess.serverFunction('ebay-listings', { action: 'finish-connect', code, state: answer.get('state') ?? started }, 60000);
    location.replace(result.store ? 'ebay-account.html?id=' + result.store : 'ebay-reports.html#accounts');
  } catch (error) {
    status.textContent = error.message;
  }
})();
