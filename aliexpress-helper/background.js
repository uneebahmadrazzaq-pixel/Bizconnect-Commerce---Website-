// Opens the one product that was asked for in a quiet tab, reads it, and closes the tab again. It is the person's own browser and their own visit.
// Only if AliExpress asks to check that they are a person does the tab come forward, so that they can do that themselves.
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
async function read(last) {
  const all = (where, from = document) => [...from.querySelectorAll(where)], wait = time => new Promise(done => setTimeout(done, time));
  const heading = document.querySelector('[data-pl="product-title"]') ?? (/\/item\//.test(location.pathname) ? document.querySelector('h1') : null);
  if (!heading?.textContent.trim() || !all('[class*="slider--img"] img').length) return { missing: /can.t find that page|item is no longer available|page not found/i.test(document.body?.innerText ?? ''), check: /_____tmd_____|\/punish/.test(location.href) || all('iframe').some(frame => /_____tmd_____|punish|captcha/i.test(frame.src) && frame.getBoundingClientRect().height > 100) };
  const told = () => all('#product-description, [class*="description--product-description"]').flatMap(box => [box, ...all('*', box)]).map(node => node.shadowRoot).find(Boolean);
  // The description comes a moment after the rest. A product without one does not hold things up for long.
  if (!last && !told()?.textContent.trim() && !told()?.querySelector('img')) return { soon: true };
  const more = all('#nav-specification button, [class*="specification"] button, [class*="sku-item"] button').filter(button => /view more|show more/i.test(button.textContent));
  more.forEach(button => button.click());
  if (more.length) await wait(400);
  const pieces = [...all('[class*="slider--img"]'), ...all('[class*="sku-item--property"]'), ...all('[class*="specification--prop"]'), ...all('[class*="price-default--current"]').slice(0, 1)].map(node => node.outerHTML);
  const words = (told() ?? document.querySelector('#product-description'))?.innerHTML ?? '';
  const html = '<h1>' + heading.textContent.replace(/[<&]/g, ' ') + '</h1>' + pieces.join('') + '<div id="product-description">' + words.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/ style="[^"]*"/gi, '') + '</div>';
  return { url: location.origin + location.pathname, html: html.slice(0, 600000), text: document.body.innerText.slice(0, 40000) };
}

async function getProduct(link, from) {
  const url = address(link);
  if (!url) return { error: 'That is not an AliExpress product link.' };
  const { id: tabId } = await chrome.tabs.create({ url: url + '#bizconnect', active: false, windowId: from?.windowId, index: from ? from.index + 1 : undefined });
  let missing = 0, soon = 0, shown = false;
  const end = async answer => { await chrome.tabs.remove(tabId).catch(() => {}); if (shown && from) await chrome.tabs.update(from.id, { active: true }).catch(() => {}); return answer; };
  // Three minutes, so there is time for a check by AliExpress.
  for (const start = Date.now(); Date.now() < start + 180000; await pause(250)) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return { error: 'The AliExpress tab was closed before the product was read.' };
    // A page that is still changing cannot be read yet.
    const [answer] = await chrome.scripting.executeScript({ target: { tabId }, func: read, args: [soon > 24], injectImmediately: true }).catch(() => []);
    const result = answer?.result;
    if (result?.html) return end(result);
    if (result?.soon) soon++;
    if (result?.missing && ++missing > 8) return end({ error: 'AliExpress says this product does not exist, or does not sell it to your country. Open the link yourself to check it.' });
    if (!shown && !result?.soon && (result?.check || Date.now() > start + 20000)) { shown = true; await chrome.tabs.update(tabId, { active: true }).catch(() => {}); }
  }
  return end({ error: 'AliExpress did not show the product in time. Try again.' });
}

chrome.runtime.onMessage.addListener((message, sender, answer) => {
  if (sender.id !== chrome.runtime.id || !/^https:\/\/(www\.)?bizconnectcommerce\.com\/ebay-account\.html/.test(sender.url ?? '')) return;
  getProduct(message.link, sender.tab).then(answer, () => answer({ error: 'The AliExpress page could not be opened. Try again.' }));
  return true;
});
