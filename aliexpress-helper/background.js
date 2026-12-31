// Opens the one product that was asked for in a small window, reads it, and closes the window again.
// It is the person's own browser and their own visit. If AliExpress asks to check that they are a person, they do that themselves in the window.
const pause = time => new Promise(done => setTimeout(done, time));

function address(link) {
  let url;
  try { url = new URL(String(link).trim()); } catch { return null; }
  if (url.protocol !== 'https:' || !/(^|\.)aliexpress\.(com|us|ru)$/.test(url.hostname)) return null;
  const id = /\/(?:item|i)\/(?:[^/]*\/)?(\d{8,20})/.exec(url.pathname)?.[1];
  if (id) return 'https://www.aliexpress.com/item/' + id + '.html';
  // Links shared from the app are short and lead to the product.
  return /^(a|s\.click)\.aliexpress\.com$/.test(url.hostname) ? url.href : null;
}

// Runs inside the product page.
async function read() {
  const wait = time => new Promise(done => setTimeout(done, time)), all = (where, from = document) => [...from.querySelectorAll(where)];
  const heading = () => document.querySelector('[data-pl="product-title"]') ?? (/\/item\//.test(location.pathname) ? document.querySelector('h1') : null);
  const ready = () => heading()?.textContent.trim() && all('[class*="slider--img"] img').length;
  if (!ready()) return { missing: /can.t find that page|item is no longer available|page not found/i.test(document.body?.innerText ?? '') };
  const told = () => all('#product-description, [class*="description--product-description"]').flatMap(box => [box, ...all('*', box)]).map(node => node.shadowRoot).find(Boolean);
  // AliExpress loads the description once its place has been on the screen, without moving, for a few seconds.
  for (let step = 0; step < 45 && !told()?.textContent.trim() && !told()?.querySelector('img'); step++) { if (step % 16 === 0) (document.querySelector('#nav-description .lazy-load') ?? document.querySelector('#nav-description') ?? document.body).scrollIntoView({ block: 'center' }); await wait(300); }
  const more = all('#nav-specification button, [class*="specification"] button, [class*="sku-item"] button').filter(button => /view more|show more/i.test(button.textContent));
  more.forEach(button => button.click());
  if (more.length) await wait(600);
  const pieces = [...all('[class*="slider--img"]'), ...all('[class*="sku-item--property"]'), ...all('[class*="specification--prop"]'), ...all('[class*="price-default--current"]').slice(0, 1)].map(node => node.outerHTML);
  const words = (told() ?? document.querySelector('#product-description'))?.innerHTML ?? '';
  const html = '<h1>' + heading().textContent.replace(/[<&]/g, ' ') + '</h1>' + pieces.join('') + '<div id="product-description">' + words.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/ style="[^"]*"/gi, '') + '</div>';
  return { url: location.origin + location.pathname, html: html.slice(0, 600000), text: document.body.innerText.slice(0, 40000) };
}

async function getProduct(link) {
  const url = address(link);
  if (!url) return { error: 'That is not an AliExpress product link.' };
  const { id: windowId, tabs: [{ id: tabId }] } = await chrome.windows.create({ url, type: 'popup', width: 1180, height: 820, focused: true });
  const close = () => chrome.windows.remove(windowId).catch(() => {});
  let missing = 0;
  // Three minutes, so there is time for a check by AliExpress.
  for (const end = Date.now() + 180000; Date.now() < end; await pause(700)) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return { error: 'The AliExpress window was closed before the product was read.' };
    if (tab.status !== 'complete' && !tab.url?.includes('/item/')) continue;
    // A page that is still changing cannot be read yet.
    const [answer] = await chrome.scripting.executeScript({ target: { tabId }, func: read }).catch(() => []);
    if (answer?.result?.html) { await close(); return answer.result; }
    if (answer?.result?.missing && ++missing > 4) { await close(); return { error: 'AliExpress says this product does not exist, or does not sell it to your country. Open the link yourself to check it.' }; }
  }
  await close();
  return { error: 'AliExpress did not show the product in time. Try again.' };
}

chrome.runtime.onMessage.addListener((message, sender, answer) => {
  if (sender.id !== chrome.runtime.id || !/^https:\/\/(www\.)?bizconnectcommerce\.com\/ebay-account\.html/.test(sender.url ?? '')) return;
  getProduct(message.link).then(answer, () => answer({ error: 'The AliExpress window could not be opened. Try again.' }));
  return true;
});
