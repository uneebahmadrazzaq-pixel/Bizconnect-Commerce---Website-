// Runs on the New Listing page. It passes on "get this product" and brings back the answer. Nothing else.
const version = chrome.runtime.getManifest().version;
const tell = message => window.postMessage({ from: 'bizconnect-helper', ...message }, location.origin);
window.addEventListener('message', async event => {
  if (event.source !== window || event.origin !== location.origin || event.data?.to !== 'bizconnect-helper') return;
  const { ask, link } = event.data;
  if (!link) { tell({ ask, version }); return; }
  try { tell({ ask, ...(await chrome.runtime.sendMessage({ link })) }); }
  catch { tell({ ask, error: 'The AliExpress helper was updated. Reload this page (F5) and try again.' }); }
});
