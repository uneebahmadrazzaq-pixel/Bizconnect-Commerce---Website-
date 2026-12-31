// Where eBay and AliExpress send people back after they sign in, and where the owner of an account opens their connection link.
(async () => {
  const place = document.querySelector('#connect');
  const site = window.siteAccess;
  const answer = new URLSearchParams(location.search);
  const markets = { EBAY_GB: 'United Kingdom', EBAY_US: 'United States', EBAY_DE: 'Germany', EBAY_AU: 'Australia', EBAY_CA: 'Canada', EBAY_FR: 'France', EBAY_IT: 'Italy', EBAY_ES: 'Spain', EBAY_IE: 'Ireland', EBAY_NL: 'Netherlands', EBAY_AT: 'Austria', EBAY_BE: 'Belgium', EBAY_CH: 'Switzerland', EBAY_PL: 'Poland' };
  function show(title, paragraphs, link) {
    const heading = document.createElement('h1');
    heading.textContent = title;
    place.replaceChildren(heading, ...paragraphs.map(text => { const line = document.createElement('p'); line.textContent = text; return line; }));
    if (!link) return;
    const button = document.createElement('a');
    button.className = 'hub-button primary';
    button.href = link[1];
    button.textContent = link[0];
    place.append(button);
  }
  let started = null;
  try {
    started = sessionStorage.getItem('bizconnect-connect-state');
    sessionStorage.removeItem('bizconnect-connect-state');
  } catch {}
  const [code, invite] = [answer.get('code'), answer.get('invite')];
  const state = answer.get('state') ?? started;
  const owner = Boolean(invite) || state?.startsWith('owner-');
  history.replaceState(null, '', location.pathname); // Codes and links work once and do not belong in the history.
  try {
    if (invite) {
      const found = await site.serverFunction('ebay-listings', { action: 'open-invite', invite }, 30000);
      show('Connect ' + found.name + ' to Bizconnect Commerce', [
        'You were sent this page because you own this eBay account (' + (markets[found.marketplace] ?? found.marketplace) + ').',
        'You sign in on eBay itself. Bizconnect Commerce never sees your password. eBay shows what the connection allows: orders, listings, messages, returns, ads, fees and payouts.',
        'You can end it at any time on eBay, under third-party app access in your account settings. If you did not expect this page, close it.'
      ], ['Continue to eBay', found.url]);
      return;
    }
    if (!code) {
      show(state ? 'Nothing was connected' : 'Nothing to finish here', [state ? 'The sign-in on eBay was cancelled, and nothing was changed.' : 'To connect an account, open Accounts and press Connect account.'], owner ? null : ['Go to Accounts', 'ebay-reports.html#accounts']);
      return;
    }
    show('Finishing the connection', ['This takes a few seconds. Keep this page open.']);
    const result = await site.serverFunction('ebay-listings', { action: 'finish-connect', code, state }, 60000);
    if (result.owner) show(result.name + ' is connected', ['Thank you. The team can now see it, and you can close this page.']);
    else location.replace(result.store ? 'ebay-reports.html?tested=' + result.store + '#setup' : 'ebay-reports.html#setup');
  } catch (error) {
    show('The connection was not finished', [error.message], owner ? null : ['Back to Setup', 'ebay-reports.html#setup']);
  }
})();
