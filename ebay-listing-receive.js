// Where "Get product" arrives with the product from AliExpress. It keeps the product in this browser and goes back to New Listing.
(async () => {
  const packed = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  try {
    const letters = atob(packed.replace(/-/g, '+').replace(/_/g, '/'));
    const stream = new Blob([Uint8Array.from(letters, letter => letter.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'));
    // A real product page is far smaller. The limit keeps a made-up link from filling the browser.
    const reader = stream.getReader(), parts = [];
    for (let size = 0, part = await reader.read(); !part.done; part = await reader.read()) { size += part.value.length; if (size > 3000000) throw new Error('too large'); parts.push(part.value); }
    const { url, html, text } = JSON.parse(await new Blob(parts).text());
    if (!/^https:\/\/([a-z0-9-]+\.)*aliexpress\.(com|us|ru)\/item\/\d+\.html$/.test(url) || typeof html !== 'string' || typeof text !== 'string') throw new Error('not a product');
    localStorage.setItem('bizconnect-listing-product', JSON.stringify({ at: Date.now(), url, html, text }));
    const waiting = JSON.parse(localStorage.getItem('bizconnect-listing-waiting') ?? 'null');
    location.replace(waiting?.account ? 'ebay-account.html?id=' + encodeURIComponent(waiting.account) + '#new-listing' : 'ebay-reports.html#accounts');
  } catch {
    const title = document.createElement('h1'), line = document.createElement('p'), back = document.createElement('a');
    title.textContent = 'The product did not arrive';
    line.textContent = 'Open the product on AliExpress again, wait until its pictures show, and press Get product once more.';
    back.className = 'hub-button primary'; back.href = 'ebay-reports.html#accounts'; back.textContent = 'Go to Accounts';
    document.querySelector('#receive').replaceChildren(title, line, back);
  }
})();
