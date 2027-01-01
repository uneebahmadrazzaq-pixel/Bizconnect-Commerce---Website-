// New Listing and Listings: from two links to a live eBay listing, and changes to what is already live.
window.hubListing = (() => {
  const { el, icon, money, ago, badge, rpc, server, say, run, button, field, select, table, panel, open, dialog, can } = window.hub;
  const studio = window.listingStudio;
  const remembered = { read(key) { try { return JSON.parse(localStorage.getItem('bizconnect-listing-' + key)); } catch { return null; } }, write(key, value) { try { localStorage.setItem('bizconnect-listing-' + key, JSON.stringify(value)); } catch {} } };
  const small = (url, properties = {}) => el('img', { src: url, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', ...properties });

  // ---------------------------------------------------------------- the two sources
  // AliExpress does not let a server read its pages. The helper in the person's own Chrome (folder aliexpress-helper) opens the product, reads it and closes it again.
  const askHelper = (link, time) => new Promise((done, failed) => {
    const ask = crypto.randomUUID();
    const finish = (settle, value) => { clearTimeout(timer); window.removeEventListener('message', hear); settle(value); };
    const hear = event => { if (event.source !== window || event.origin !== location.origin || event.data?.from !== 'bizconnect-helper' || event.data.ask !== ask) return; if (event.data.error) finish(failed, new Error(event.data.error)); else finish(done, event.data); };
    const timer = setTimeout(() => finish(failed, new Error('The AliExpress helper did not answer. Reload this page (F5) and try again.')), time);
    window.addEventListener('message', hear);
    window.postMessage({ to: 'bizconnect-helper', ask, link }, location.origin);
  });
  const hasHelper = () => askHelper(null, 500).then(({ version }) => version || '1.0.0', () => null), silent = version => Boolean(version) && !version.startsWith('1.0.');
  const coming = new Map();
  const cleanLink = text => { const link = /https:\/\/[^\s"'<>]+/.exec(text)?.[0] ?? ''; const id = /aliexpress\.(?:com|us|ru)\/(?:item|i)\/(?:[^/]*\/)?(\d{8,20})/.exec(link)?.[1]; return id ? 'https://www.aliexpress.com/item/' + id + '.html' : /^https:\/\/(a|s\.click)\.aliexpress\.com\//.test(link) ? link : null; };
  // The same product is read once. It starts when the link is pasted, so it is often there before the button is pressed.
  function fetchProduct(text) {
    const link = cleanLink(text), known = link && coming.get(link);
    if (known && Date.now() - known.at < 600000) return known.product;
    const product = readProduct(link);
    if (link) { coming.set(link, { at: Date.now(), product }); product.catch(() => coming.delete(link)); }
    return product;
  }
  async function readProduct(link) {
    if (!link) throw new Error('That is not an AliExpress product link. It looks like https://www.aliexpress.com/item/1005….html');
    if (!await hasHelper()) { showHelper(); throw new Error('Add the AliExpress helper to Chrome once. Then the links are enough.'); }
    const { url, html, text: words } = await askHelper(link, 190000);
    const read = studio.readPage(html, words);
    if (!read.title || !read.images.length) throw new Error('AliExpress did not show the whole product. Try again.');
    return { url, read };
  }
  const helperSteps = () => el('ol', { class: 'hub-adds' }, el('li', {}, el('a', { class: 'hub-button primary', href: 'aliexpress-helper.zip', download: '' }, 'Download the helper'), ' Then right-click the file and choose Extract All.'), el('li', {}, 'Open a new tab, type ', el('b', {}, 'chrome://extensions'), ' and press Enter.'), el('li', {}, 'Switch on ', el('b', {}, 'Developer mode'), ' at the top right.'), el('li', {}, 'Press ', el('b', {}, 'Load unpacked'), ' and choose the folder ', el('b', {}, 'aliexpress-helper'), '.'), el('li', {}, 'Come back here and reload this page (F5).'));
  const showHelper = () => open('Add the AliExpress helper, once', el('p', {}, 'AliExpress blocks websites from reading its products. This helper reads them quietly in your own Chrome, only for the link you paste here. Keep its folder: Chrome uses it.'), helperSteps());
  // The supplier's price is only a cost when it is in the account's own currency.
  const costOf = (price, currency) => { const mark = { GBP: /^(£|￡|GBP)/, USD: /^(US ?\$|\$)/, EUR: /€/ }[currency]; const value = Number(String(price).replace(/[^\d.]/g, '')); return mark?.test(String(price).trim()) && value > 0 ? value : null; };
  const priced = new Map();

  // Every mix of the chosen options, such as Black / M.
  const mix = (groups, sku) => groups.length ? { traits: groups.map(group => group.name), imageTrait: groups.find(group => group.values.some(value => value.image))?.name ?? '', images: Object.fromEntries((groups.find(group => group.values.some(value => value.image))?.values ?? []).filter(value => value.image).map(value => [value.name, [value.image]])),
    items: groups.reduce((sets, group) => sets.flatMap(set => group.values.map(value => ({ ...set, [group.name]: value.name }))), [{}]).slice(0, 120).map((traits, index) => ({ sku: sku + '-' + (index + 1), traits, price: null, quantity: null })) } : null;

  // ---------------------------------------------------------------- start
  async function start(account, openDraft) {
    // The form is there at once. The drafts under it follow.
    const draftBox = el('div', {}, el('p', { class: 'hub-muted' }, 'Loading your drafts…'));
    const loadDrafts = async () => (await Promise.all(['drafts', 'pending', 'approved', 'failed', 'rejected'].filter(section => can('listings.' + section)).map(section => rpc('listing_find', { p_section: section, p_store: account.id, p_filters: {}, p_sort: 'updated_at', p_desc: true, p_offset: 0 })))).flatMap(found => found.rows);
    const rival = el('input', { type: 'url', name: 'competitor', placeholder: 'https://www.ebay.co.uk/itm/…', maxLength: 2000 }), supplier = el('input', { type: 'url', name: 'supplier', placeholder: 'https://www.aliexpress.com/item/…', maxLength: 2000 });
    const notice = el('div', {}), without = button('Go on without AliExpress', () => makeListing(true), { hidden: true });
    hasHelper().then(there => { if (there && !silent(there)) notice.replaceChildren(el('div', { class: 'hub-helper' }, el('b', {}, 'Update the AliExpress helper, one time'), el('p', { class: 'hub-muted' }, 'The new one is faster and opens no window.'), el('ol', { class: 'hub-adds' }, el('li', {}, 'If you downloaded the helper before, ', el('a', { class: 'hub-link', href: 'aliexpress-helper.zip', download: '' }, 'download it again'), ' and replace the old folder.'), el('li', {}, 'Open ', el('b', {}, 'chrome://extensions'), ' and press the round arrow on “Bizconnect AliExpress helper”.'), el('li', {}, 'Reload this page (F5).')))); if (!there) notice.replaceChildren(el('div', { class: 'hub-helper' }, el('b', {}, 'One time only: add the AliExpress helper'), el('p', { class: 'hub-muted' }, 'AliExpress blocks websites from reading its products. With this small helper in your Chrome, the two links are enough.'), helperSteps())); });
    supplier.addEventListener('input', () => { if (cleanLink(supplier.value)) hasHelper().then(there => { if (silent(there)) fetchProduct(supplier.value).catch(() => {}); }); });
    async function makeListing(anyway) {
      const [competitor, link] = [rival.value.trim(), supplier.value.trim()];
      if (!competitor && !link) throw new Error('Paste the eBay competitor link and the AliExpress link.');
      let product = null;
      if (link && !anyway) { without.hidden = false; say('Getting the product from AliExpress…'); product = await fetchProduct(link); }
      say('Reading the competitor and making the listing…');
      const read = product?.read;
      const wanted = { store: account.id, competitor, link: product ? cleanLink(product.url) : cleanLink(link) ?? '', source: read && { title: read.title, facts: read.facts, text: read.text }, images: read?.images.slice(0, 12) ?? [], options: read?.options ?? [] };
      let made = await server('start', wanted);
      if (made.duplicate) {
        if (!window.confirm('This product is already in this account. Start another listing for it?')) return;
        made = await server('start', { ...wanted, again: true });
      }
      if (!made.id) return;
      if (read) priced.set(made.id, costOf(read.price, account.currency));
      openDraft(made.id);
    }
    const make = button('Make listing', () => makeListing(false), { class: 'hub-button primary big' });
    const status = { draft: ['Draft', ''], pending: ['Waiting for approval', 'warn'], approved: ['Approved', 'good'], failed: ['Not published', 'bad'], rejected: ['Rejected', 'bad'], publishing: ['Publishing', 'info'] };
    loadDrafts().then(drafts => draftBox.replaceChildren(table('Drafts', ['', 'Title', 'Status', 'Price', 'Changed', ''], drafts.map(draft => [draft.image ? small(draft.image, { class: 'hub-thumb' }) : '', el('span', {}, draft.title || 'No title yet', draft.note && el('small', {}, draft.note)), badge(...(status[draft.status] ?? [draft.status])), draft.price === null ? '—' : money(draft.price, draft.currency), ago(draft.updated_at), button('Open', () => openDraft(draft.id), { 'aria-label': 'Open ' + (draft.title || 'draft') })]), 'No drafts.'))).catch(error => draftBox.replaceChildren(el('p', { class: 'hub-muted' }, error.message)));
    return [
      account.permissions.includes('create') && el('section', { class: 'hub-panel hub-begin' }, el('div', {}, el('h2', {}, 'Start a new listing'), field('eBay competitor link', rival), field('AliExpress product link', supplier), el('div', { class: 'hub-row' }, make, without, button('Start with an empty form', async () => openDraft(await rpc('listing_create', { p_store: account.id })))), notice),
        el('aside', {}, el('h3', {}, 'What happens next'), el('ol', {}, ['Pictures, options, specifics and description come from AliExpress. The title comes from the eBay listing, which also fills the gaps.', 'The main picture gets its logos, and you pick a description design.', 'You set the price and press List.'].map(text => el('li', {}, text))))),
      panel('Not on eBay yet', null, draftBox)
    ];
  }

  // ---------------------------------------------------------------- editor
  async function editor(account, id, close) {
    let [draft, rate, ai] = await Promise.all([rpc('listing_draft', { p_id: id }), rpc('hub_draft_ad_rate', { p_draft: id }), rpc('hub_ai').catch(() => ({ ready: false }))]);
    const content = structuredClone(draft.content);
    content.location ??= { country: '', city: '', postalCode: '' };
    content.policies ??= { shipping: '', return: '', payment: '' };
    content.identifiers ??= { ean: '', upc: '', isbn: '' };
    content.offers ??= { on: false, accept: null, decline: null };
    content.parcel ??= { grams: null, length: null, width: null, height: null };
    const had = content.studio ?? {}, last = remembered.read('design') ?? {}, place = remembered.read('place-' + account.id) ?? {};
    const design = content.studio = { look: studio.looks[had.look] || had.look === 'own' ? had.look : content.description && !had.parts ? 'own' : studio.looks[last.look] ? last.look : 'studio', accent: studio.looks[had.look] && had.accent ? had.accent : '', parts: had.parts ?? null, logo: { on: had.logo?.on ?? (draft.kind === 'create' || Boolean(had.logo?.picture)), style: had.logo?.style ?? 0, keys: had.logo?.picture ? had.logo.keys ?? [] : [], picture: had.logo?.picture ?? null }, origins: had.origins ?? null, cost: had.cost ?? priced.get(id) ?? null, fee: had.fee ?? last.fee ?? null, postage: had.postage ?? null };
    // A new listing starts with the usual 1, 2 and 3 percent for buying more and an advert at 4 percent. All of it can be changed.
    content.multibuy ??= [];
    const sell = design.sell = { multi: true, off: [1, 2, 3], advert: true, rate: 4, ...had.sell };
    const adRate = () => draft.kind === 'revise' || !sell.advert ? null : Number(sell.rate) || null;
    const sellFaster = () => { if (draft.kind === 'revise') return; content.multibuy = []; if (sell.multi && !content.variations?.items?.length) for (const [at, percent] of sell.off.entries()) { if (!Number(percent)) break; content.multibuy.push({ quantity: at + 2, percent: Number(percent) }); } };
    if (draft.editable && draft.kind === 'create') {
      sellFaster();
      if (!content.location.country && place.location) content.location = { ...place.location };
      content.location.country ||= '';
    }
    let source = draft.source ?? null;
    const home = account.marketplace.slice(5);
    let policies = Array.isArray(account.policies?.shipping) ? account.policies : null;
    let dirty = false, marketWords = [], marketPrices = null;
    const locked = !draft.editable;
    const touched = () => { dirty = true; summary(); };
    window.hub.guard(() => dirty && !locked);
    const input = (object, key, properties = {}) => el('input', { value: object[key] ?? '', disabled: locked, oninput: event => { object[key] = event.target.value; touched(); }, ...properties });
    const number = (object, key, properties = {}) => input(object, key, { type: 'number', min: 0, step: 0.01, ...properties });
    const askAI = (label, work, properties = {}) => { const made = button('', async () => { if (!ai.ready) throw new Error(window.hub.super() ? 'Connect ChatGPT on the Setup page first.' : 'ChatGPT is not connected yet. Ask your Super Admin.'); if (locked) throw new Error('This listing cannot be edited now.'); await work(); }, { class: 'hub-button hub-ai', disabled: locked, ...properties }); made.append(icon('spark'), label); return made; };

    // ------------------------------------------------ sources
    const sourceBox = el('div', { class: 'hub-from-links' });
    function drawSources() {
      const rival = source?.competitor, link = (url, label) => el('a', { class: 'hub-link', href: url, target: '_blank', rel: 'noopener noreferrer' }, label);
      sourceBox.replaceChildren(...[source?.url && link(source.url, 'AliExpress product'), rival && link(rival.url, 'eBay competitor'), rival?.price && el('span', { class: 'hub-muted' }, 'sells at ' + money(rival.price, rival.currency ?? account.currency) + (rival.postage === 0 ? ' with free delivery' : rival.postage ? ' + ' + money(rival.postage, rival.currency ?? account.currency) : '')), !locked && button(source ? 'Change links' : 'Add links', changeSources),
        source?.url && !source.title && !locked && el('div', { class: 'hub-problems warn' }, el('b', {}, 'The AliExpress product is not here yet'), el('p', {}, 'That is why pictures and details are missing.'), button('Get it now', () => useLinks(source.competitor?.url ?? '', source.url), { class: 'hub-button primary' }))].filter(Boolean));
    }
    function changeSources() {
      const rival = el('input', { type: 'url', value: source?.competitor?.url ?? '', maxLength: 2000 }), supplier = el('input', { type: 'url', value: source?.url ?? '', maxLength: 2000 });
      open('Sources of this listing', field('eBay competitor link', rival), field('AliExpress product link', supplier), button('Use these', async () => { const [competitor, link] = [rival.value.trim(), supplier.value.trim()]; dialog.close(); await useLinks(competitor, link); }, { class: 'hub-button primary' }));
    }
    async function useLinks(competitor, link) {
      const product = link && (link !== source?.url || !source?.title) ? await fetchProduct(link) : null;
      if (product) { const cost = costOf(product.read.price, account.currency); if (cost && !design.cost) design.cost = cost; }
      await useSource({ competitor, link: product ? cleanLink(product.url) : '', read: product?.read });
      if (product) drawPricing();
    }
    async function useSource({ competitor, link, read }) {
      if (dirty) await save();
      // A description made before the supplier's product was here is made again.
      if (read && !source?.title) untouched = true;
      const found = await server('source', { id, revision: draft.revision, competitor: competitor === source?.competitor?.url ? '' : competitor, link, source: read && { title: read.title, facts: read.facts, text: read.text } });
      source = { ...source, ...found };
      if (read) {
        const shown = content.images.filter(url => !isLogo(url));
        content.images = [...content.images, ...read.images.filter(url => !shown.includes(url)).slice(0, Math.max(0, 12 - content.images.length))];
        if (!content.variations && read.options.length && !(Number(content.price) > 0)) { content.variations = mix(read.options, content.sku || 'AE' + (source.productId ?? '')); sellFaster(); drawMulti(); drawPricing(); }
        if (untouched) design.parts = null;
      }
      if (!content.categoryId && found.competitor?.categoryId) { content.categoryId = found.competitor.categoryId; content.categoryName = found.competitor.categoryName; categoryName.textContent = content.categoryName; }
      if (content.categoryId) await loadCategory();
      drawSources(); drawPictures(); fillSpecifics(); drawSpecifics(); touched();
      await firstDraft();
    }
    // A new listing starts complete: the competitor's title, and a description from both sources.
    async function firstDraft() {
      if (locked || draft.kind !== 'create' || !source) return;
      const own = studio.makeTitle(source);
      const first = !design.parts;
      if (!content.title || content.title === own) setTitle(source.competitor?.title || own);
      if (untouched || !design.parts) design.parts = studio.firstParts(content.title || own, source);
      await colourFromPicture();
      drawWordsOfDescription(); drawLooks(); drawPreview();
      await dress().catch(error => say(error.message, true));
      touched(); await save();
      if (source.title && first) say('Filled in from your links. Check it and set the price.');
    }

    // ------------------------------------------------ pictures and logos
    const pictures = el('div', { class: 'hub-pictures' });
    const isLogo = url => Boolean(design.logo.picture && design.logo.picture.url === url);
    const tool = (label, work, more = {}) => el('button', { type: 'button', class: 'hub-button', disabled: locked, onclick: run(work), ...more }, label);
    const drawPictures = () => pictures.replaceChildren(...content.images.map((url, index) => el('figure', {}, small(url, { alt: 'Picture ' + (index + 1) }), el('figcaption', {}, index === 0 ? el('b', {}, 'Main picture') : tool('Make main', () => { content.images.splice(index, 1); content.images.unshift(url); pictureChanged(); }, { 'aria-label': 'Make picture ' + (index + 1) + ' the main picture' }),
      index === 0 && !locked && (design.logo.on ? [tool('Logo colour', async () => { design.logo.style = (design.logo.style + 1) % window.listingLogos.styles.length; say('Changing the logos…'); await dress(true); say('Logos: ' + window.listingLogos.styles[design.logo.style].name + '.'); }), tool('No logos', async () => { design.logo.on = false; await dress(); })] : tool('Add logos', async () => { design.logo.on = true; say('Adding the logos…'); await dress(); say('Logos added.'); })),
      tool('Remove', () => { content.images.splice(index, 1); pictureChanged(); }, { 'aria-label': 'Remove picture ' + (index + 1) })))), content.images.length ? '' : el('p', { class: 'hub-empty' }, 'No pictures yet.'));
    const pictureChanged = () => { touched(); drawPictures(); drawPreview(); dressLater(); };
    const pictureLink = el('input', { type: 'url', placeholder: 'https://… address of another picture', 'aria-label': 'Address of another picture', disabled: locked });
    const base64 = blob => new Promise((done, failed) => { const reader = new FileReader(); reader.onload = () => done(reader.result.split(',')[1]); reader.onerror = () => failed(new Error('The picture could not be read.')); reader.readAsDataURL(blob); });
    const files = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, hidden: true, onchange: run(async event => {
      const chosen = [...event.target.files];
      for (const [index, file] of chosen.entries()) {
        if (file.size > 12000000) throw new Error(file.name + ' is larger than 12 MB.');
        if (content.images.length >= 24) throw new Error('A listing can have 24 pictures.');
        say('Cleaning and saving picture ' + (index + 1) + ' of ' + chosen.length + '…');
        content.images.push((await server('upload-picture', { store: account.id, data: await base64(file) })).url);
        pictureChanged();
      }
      files.value = '';
      say('Pictures added.');
    }) });
    const upload = el('button', { type: 'button', class: 'hub-button', disabled: locked, onclick: () => files.click() }, 'Upload pictures');

    const firstPicture = () => design.logo.picture && content.images[0] === design.logo.picture.url ? design.logo.picture.from : content.images[0];
    const plainPictures = () => content.images.map(url => isLogo(url) ? design.logo.picture.from : url).filter((url, index, all) => all.indexOf(url) === index);
    // The server gives the picture without its hidden details, and in a form whose colours may be read.
    const loaded = new Map();
    const photo = url => { if (!loaded.has(url)) { const coming = server('picture', { store: account.id, url }).then(async ({ type, data }) => { const image = new Image(); image.src = 'data:' + type + ';base64,' + data; await image.decode(); return image; }); coming.catch(() => loaded.delete(url)); loaded.set(url, coming); } return loaded.get(url); };
    async function colourFromPicture() { const url = firstPicture(); if (url && !design.accent) try { design.accent = studio.colourOf(await photo(url)); } catch {} }
    // Free Shipping goes when the chosen postage policy is not free, and the flag when the item is in another country.
    const logoKeys = () => [(!content.policies.shipping || !policies || policies.shipping?.find(policy => policy.id === content.policies.shipping)?.free) && 'free', (!content.location.country || content.location.country === home) && 'stock'].filter(Boolean);
    // The main picture is a copy with the logos. The picture itself is kept, and comes back when they go or another one becomes the main picture.
    async function dressNow(again) {
      if (locked) return;
      const logo = design.logo, keys = logo.on ? logoKeys() : [], old = logo.picture;
      if (old ? !again && content.images[0] === old.url && keys.join() === logo.keys.join() : !keys.length) return;
      if (old) content.images = content.images.map(url => url === old.url ? old.from : url).filter((url, at, all) => all.indexOf(url) === at);
      Object.assign(logo, { picture: null, keys: [] });
      const from = content.images[0];
      if (keys.length && from) {
        let image; try { image = await photo(from); } catch { drawPictures(); throw new Error('The logos could not be put on this picture. Choose another main picture.'); }
        const canvas = await window.listingLogos.draw(document.createElement('canvas'), image, { style: logo.style, colour: studio.colourOf(image), shipping: keys.includes('free') && ['FREE', 'SHIPPING', 'van'], country: keys.includes('stock') && home });
        const { url } = await server('upload-picture', { store: account.id, data: await base64(await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.95))) });
        if (content.images[0] !== from) return dressNow(true);
        content.images[0] = url;
        Object.assign(logo, { picture: { url, from }, keys });
      }
      touched(); drawPictures(); drawPreview();
    }
    let dressing = Promise.resolve();
    const dress = again => dressing = dressing.catch(() => {}).then(() => dressNow(again));
    const dressLater = () => { dress().catch(error => say(error.message, true)); };

    // ------------------------------------------------ title and search words
    const letters = el('small', {});
    const title = input(content, 'title', { maxLength: 80, oninput: event => retitle(event.target.value) });
    const countLetters = () => { letters.textContent = title.value.length + ' of 80 letters' + (title.value.length && title.value.length < 60 ? '. Longer titles are found by more searches.' : ''); };
    // The description always carries the title, so it changes with it.
    const retitle = text => { const before = content.title; content.title = text; if (before && text && design.parts?.intro?.includes(before)) { design.parts.intro = design.parts.intro.replaceAll(before, text); drawWordsOfDescription(); } touched(); countLetters(); drawPreview(); };
    const setTitle = text => { title.value = text.slice(0, 80); retitle(title.value); };
    const subtitle = input(content, 'subtitle', { maxLength: 55 });
    const ideas = el('div', {});
    async function loadWords() {
      const search = (content.title || source?.competitor?.title || source?.title || '').split(/\s+/).slice(0, 6).join(' ');
      if (!search) throw new Error('Write a title or add a source first.');
      const found = await server('words', { store: account.id, search, category: content.categoryId });
      marketWords = found.words; marketPrices = found.prices;
      drawMarket();
    }
    const writeTitle = async () => {
      if (!marketWords.length) await loadWords().catch(() => {});
      const revision = await saved();
      const { titles, subtitle: under } = await server('write', { id, revision, want: 'title', title: content.title, specifics: filled(), words: marketWords.map(entry => entry.word) });
      if (!title.value) setTitle(titles[0]);
      ideas.replaceChildren(el('h3', {}, 'Titles from ChatGPT'), el('div', { class: 'hub-ideas' }, titles.map(text => el('button', { type: 'button', onclick: () => setTitle(text) }, text, el('small', {}, text.length + ' letters'))), under ? el('button', { type: 'button', onclick: () => { subtitle.value = under; content.subtitle = under; touched(); } }, under, el('small', {}, 'Subtitle. eBay charges extra for one.')) : null));
    };

    // ------------------------------------------------ category, condition and item specifics
    const specifics = el('div', {});
    const condition = select([['', 'Choose a condition'], ...(content.conditionId ? [[content.conditionId, 'Condition ' + content.conditionId]] : [])], content.conditionId, { disabled: locked, onchange: event => { content.conditionId = event.target.value; touched(); } });
    const categoryName = el('b', {}, content.categoryName || 'None chosen');
    let aspects = [];
    const quotes = new Map();
    const valueOf = name => content.specifics.find(entry => entry.name.toLowerCase() === name.toLowerCase());
    const filled = () => content.specifics.filter(entry => entry.values.length);
    const traitNames = () => (content.variations?.traits ?? []).map(name => name.toLowerCase());
    const known = () => aspects.filter(aspect => !traitNames().includes(aspect.name.toLowerCase()));
    // AliExpress first, then the competitor. What is there already is never changed.
    function fillSpecifics() {
      design.origins ??= {};
      let count = 0;
      for (const aspect of known()) {
        if (valueOf(aspect.name)?.values.length) continue;
        const { supplier, competitor, safe } = studio.answers(aspect, source);
        const [values, from] = supplier.length ? [supplier, 'supplier'] : competitor.length && safe ? [competitor, 'competitor'] : [[], null];
        if (from) { setSpecific(aspect.name, values, from); count++; }
      }
      return count;
    }
    function setSpecific(name, values, from) {
      const entry = valueOf(name);
      if (entry) entry.values = values; else content.specifics.push({ name, values });
      design.origins[name] = from;
    }
    // A box to type in, with every value eBay knows under it.
    function combo(values, several, properties) {
      const list = el('ul', { hidden: true, role: 'listbox' }), box = el('input', { type: 'text', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false', ...properties });
      const typed = () => several ? box.value.split('|').at(-1).trim().toLowerCase() : box.value.trim().toLowerCase();
      const shut = () => { list.hidden = true; box.setAttribute('aria-expanded', 'false'); };
      const show = all => { const word = all ? '' : typed(), found = values.filter(value => value.toLowerCase().includes(word)).slice(0, 200); list.replaceChildren(...found.map(value => el('li', { role: 'option', onmousedown: event => { event.preventDefault(); box.value = several && box.value.includes('|') ? box.value.slice(0, box.value.lastIndexOf('|') + 1) + ' ' + value : value; box.dispatchEvent(new Event('input')); shut(); } }, value))); list.hidden = !found.length; box.setAttribute('aria-expanded', String(!list.hidden)); };
      if (values.length) { box.addEventListener('focus', () => show(true)); box.addEventListener('click', () => { if (list.hidden) show(true); }); box.addEventListener('input', event => { if (event.isTrusted) show(false); }); box.addEventListener('blur', shut); box.addEventListener('keydown', event => { if (event.key === 'Escape') shut(); }); }
      return [el('span', { class: 'hub-combo' + (values.length ? ' list' : '') }, box, list), box];
    }
    const thousands = count => count >= 1000 ? (Math.round(count / 100) / 10) + 'k' : String(count);
    function drawSpecifics() {
      design.origins ??= {};
      const all = known(), extra = content.specifics.filter(entry => !all.some(aspect => aspect.name.toLowerCase() === entry.name.toLowerCase()));
      const row = (name, aspect) => {
        const mark = el('small', {});
        const drawMark = () => { const full = valueOf(name)?.values.length; mark.className = aspect?.required && !full ? 'needed' : ''; mark.textContent = aspect?.required && !full ? 'Needed' : full && design.origins[name] === 'ai' ? 'From ChatGPT' : aspect?.searches ? '~ ' + thousands(aspect.searches) + ' searches' : aspect?.recommended && !aspect.required ? 'Recommended' : ''; mark.title = quotes.get(name) ?? ''; };
        const said = aspect && !valueOf(name)?.values.length ? studio.answers(aspect, source) : null, hint = said?.competitor.length && !said.safe ? said.competitor.join(', ') : null;
        const [shell, box] = combo(aspect?.values ?? [], aspect?.several, { value: valueOf(name)?.values.join(' | ') ?? '', disabled: locked, maxLength: aspect?.several ? 400 : 65, placeholder: hint ? 'Competitor: ' + hint : aspect?.several ? 'Several: put | between them' : '', 'aria-label': name });
        box.addEventListener('input', () => { setSpecific(name, box.value.split('|').map(value => value.trim()).filter(Boolean), 'you'); content.specifics = content.specifics.filter(one => one.values.length || !all.some(other => other.name === one.name)); drawMark(); touched(); drawPreview(); });
        drawMark();
        return el('div', { class: 'hub-spec' }, el('span', {}, el('b', {}, name), mark), shell, !aspect && !locked ? el('button', { type: 'button', class: 'hub-button', 'aria-label': 'Remove ' + name, onclick: () => { content.specifics = content.specifics.filter(entry => entry.name !== name); touched(); drawSpecifics(); } }, 'Remove') : null);
      };
      const order = list => list.map((aspect, at) => [aspect, at]).sort(([a, x], [b, y]) => (b.searches ?? 0) - (a.searches ?? 0) || Number(b.recommended) - Number(a.recommended) || x - y).map(([aspect]) => aspect);
      const needed = order(all.filter(aspect => aspect.required)), others = order(all.filter(aspect => !aspect.required)), empty = all.filter(aspect => !aspect.fixed && !valueOf(aspect.name)?.values.length);
      const newName = el('input', { placeholder: 'Name, for example Wattage', maxLength: 65, 'aria-label': 'Name of your own specific' }), newValue = el('input', { placeholder: 'Value, for example 5 W', maxLength: 65, 'aria-label': 'Value of your own specific' });
      const addOwn = run(() => {
        const name = newName.value.trim(), value = newValue.value.trim();
        if (!name || !value) { (name ? newValue : newName).focus(); throw new Error(name ? 'Write the value too.' : 'Write a name first, for example Wattage.'); }
        if (traitNames().includes(name.toLowerCase())) throw new Error(name + ' is already one of the options of this listing.');
        // What eBay already asks for is filled in there, so nothing is in the list twice.
        const there = all.find(aspect => aspect.name.toLowerCase() === name.toLowerCase())?.name ?? valueOf(name)?.name ?? name;
        setSpecific(there, [value], 'you'); touched(); drawSpecifics(); drawPreview();
        [...specifics.querySelectorAll('.hub-spec b')].find(label => label.textContent === there)?.closest('.hub-spec').scrollIntoView({ block: 'center' });
        say(there + ' is added.');
      });
      for (const box of [newName, newValue]) box.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); addOwn(event); } });
      const facts = (source?.facts ?? []).filter(fact => ![...all, ...extra].some(entry => studio.same(fact.name, entry.name)) && !traitNames().includes(fact.name.toLowerCase()));
      specifics.replaceChildren(...[!aspects.length && el('p', { class: 'hub-muted' }, 'Choose a category to see the specifics eBay asks for.'),
        needed.length && [el('h3', {}, 'Required'), ...needed.map(aspect => row(aspect.name, aspect))],
        others.length && [el('h3', {}, 'Additional (optional)'), el('p', { class: 'hub-muted' }, 'Buyers also search for these details.'), ...others.map(aspect => row(aspect.name, aspect))],
        extra.map(entry => row(entry.name)),
        facts.length && !locked && [el('h3', {}, 'AliExpress also says'), el('div', { class: 'hub-words' }, facts.map(fact => el('button', { type: 'button', onclick: () => { setSpecific(fact.name, [fact.value.slice(0, 65)], 'supplier'); touched(); drawSpecifics(); } }, fact.name + ': ' + fact.value)))],
        !locked && el('div', { class: 'hub-row' }, empty.length ? el('button', { type: 'button', class: 'hub-button', onclick: () => { empty.forEach(aspect => setSpecific(aspect.name, [/^(mpn|ean|upc|isbn|gtin|manufacturer part number)$/i.test(aspect.name) ? 'Does not apply' : /^brand$/i.test(aspect.name) ? 'Unbranded' : 'See in description'], 'you')); touched(); drawSpecifics(); } }, 'Fill ' + empty.length + ' empty with “See in description”') : null), !locked && [el('h3', {}, 'Add your own'), el('div', { class: 'hub-row hub-own' }, newName, newValue, el('button', { type: 'button', class: 'hub-button', onclick: addOwn }, 'Add'))]].flat().filter(Boolean));
    }
    async function findMissing() {
      const missing = known().filter(aspect => !valueOf(aspect.name)?.values.length);
      if (!missing.length) { say('Every specific is filled in.'); return; }
      const { found } = await server('write', { id, revision: await saved(), want: 'specifics', missing: missing.sort((a, b) => Number(b.required) - Number(a.required) || Number(b.recommended) - Number(a.recommended)).map(({ name, values, fixed, several }) => ({ name, values, fixed, several })) });
      found.forEach(entry => { setSpecific(entry.name, entry.values, 'ai'); quotes.set(entry.name, 'From the ' + (entry.from === 'supplier' ? 'AliExpress' : 'competitor') + ' text: “' + entry.quote + '”'); });
      drawSpecifics(); touched();
      say(found.length ? 'ChatGPT found ' + found.length + '. Hold the mouse over its mark to see where.' : 'Neither text says more. Fill in the rest yourself.');
    }
    async function loadCategory() {
      if (!content.categoryId) return;
      const found = await server('aspects', { store: account.id, category: content.categoryId });
      aspects = found.aspects;
      if (found.conditions.length) {
        condition.replaceChildren(new Option('Choose a condition', ''), ...found.conditions.map(entry => new Option(entry.name, entry.id)));
        if (!content.conditionId && draft.kind === 'create' && found.conditions.some(entry => String(entry.id) === '1000')) content.conditionId = '1000';
        condition.value = found.conditions.some(entry => String(entry.id) === String(content.conditionId)) ? content.conditionId : '';
      }
      if (!locked && !had.origins) fillSpecifics();
      drawSpecifics(); drawPreview(); summary();
    }
    const categoryPicker = (chosen, placeholder) => {
      const results = el('div', { class: 'hub-options' }), search = el('input', { type: 'search', placeholder, 'aria-label': 'Search for a category', disabled: locked });
      const find = button('Find category', async () => {
        const { categories } = await server('categories', { store: account.id, search: search.value || content.title || source?.title });
        results.replaceChildren(...(categories.length ? categories.map(entry => el('button', { type: 'button', class: 'hub-button', onclick: run(async () => { results.replaceChildren(); await chosen(entry); touched(); }) }, entry.name)) : [el('p', { class: 'hub-muted' }, 'eBay found no category. Try simpler words.')]));
      }, { disabled: locked });
      return [el('div', { class: 'hub-row' }, search, find), results];
    };

    // ------------------------------------------------ description
    const preview = el('iframe', { class: 'hub-preview', title: 'Description preview', sandbox: '' });
    const lookBox = el('div', { class: 'hub-looks', role: 'group', 'aria-label': 'Description designs' }), words = el('div', {});
    // Until someone edits it, the first description follows the title and the sources.
    // One from before this was marked is known by its first words and its points, which are still the supplier's.
    const older = () => { const own = studio.makeTitle(source), fresh = studio.firstParts(content.title, source).points; return Boolean(own && had.parts.headline && had.parts.intro?.startsWith(own) && had.parts.points.every((point, at) => point.text === fresh[at]?.text)); };
    let untouched = !had.parts?.points?.length || (had.parts.auto ?? older());
    const parts = () => { design.parts ??= studio.firstParts(content.title || studio.makeTitle(source) || '', source); return design.parts; };
    const rendered = () => design.look === 'own' ? content.description ?? '' : describeIn(design.look);
    const describeIn = look => { const [main, ...rest] = plainPictures(); return studio.describe({ look, accent: design.accent, title: content.title, parts: { support: last.support, hours: last.hours, ...parts() }, specifics: studio.allFacts(filled(), source, content.variations?.traits), pictures: [...rest, main].filter(Boolean) }); };
    let drawing;
    const minis = new Map(), paper = html => '<!doctype html><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><body style="margin:12px;background:#fff">' + html;
    const drawPreview = () => { clearTimeout(drawing); drawing = setTimeout(() => { preview.srcdoc = paper(rendered()); minis.forEach((frame, look) => { frame.srcdoc = paper(describeIn(look)); }); }, 350); };
    const original = content.description ?? '';
    const simple = !/<(?!\/?p>|br\s*\/?>)[a-z!/]/i.test(original);
    const shownText = simple ? new DOMParser().parseFromString(original.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*/gi, '\n\n'), 'text/html').body.textContent.trim() : original;
    const toHTML = text => text.split(/\n\s*\n/).map(part => part.trim()).filter(Boolean).map(part => '<p>' + part.replace(/[&<>]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[sign]).replaceAll('\n', '<br>') + '</p>').join('\n');
    function drawWordsOfDescription() {
      if (design.look === 'own') { words.replaceChildren(field('Description', el('textarea', { rows: 14, disabled: locked, value: shownText, oninput: event => { content.description = simple ? toHTML(event.target.value) : event.target.value; touched(); drawPreview(); } }), 'Your own text or HTML, without a design.')); return; }
      const now = parts();
      const area = (label, key, rows, read, note) => field(label, el('textarea', { rows, disabled: locked, value: read ? read.out(now[key]) : now[key] ?? '', oninput: event => { untouched = now.auto = false; now[key] = read ? read.in(event.target.value) : event.target.value; touched(); drawPreview(); } }), note);
      const always = (label, key, usual) => field(label, el('textarea', { rows: 3, disabled: locked, value: now[key] ?? last[key] ?? usual, oninput: event => { now[key] = last[key] = event.target.value; touched(); drawPreview(); } }));
      const lines = { out: list => (list ?? []).join('\n'), in: text => text.split('\n').map(line => line.trim()).filter(Boolean) };
      const pairs = { out: list => (list ?? []).map(point => [point.name, point.text].filter(Boolean).join(': ')).join('\n'), in: text => text.split('\n').map(line => line.trim()).filter(Boolean).map(line => { const at = line.indexOf(':'); return at > 0 && at < 60 ? { name: line.slice(0, at).trim(), text: line.slice(at + 1).trim() } : { name: '', text: line }; }) };
      words.replaceChildren(area('Introduction', 'intro', 8), area('Features, one on each line', 'points', 14, pairs, 'Put the short name first, then a colon.'), el('div', { class: 'hub-grid' }, area('Good for, one on each line', 'uses', 4, lines), area('In the box, one on each line', 'included', 4, lines)), area('Safety or care', 'care', 2), el('div', { class: 'hub-grid' }, always('Customer support', 'support', studio.support), always('Working hours', 'hours', studio.hours)));
    }
    function drawLooks() {
      minis.clear();
      lookBox.replaceChildren(...Object.entries(studio.looks).map(([key, { name, pictures: many }]) => { const frame = el('iframe', { sandbox: '', tabIndex: -1, 'aria-hidden': 'true', loading: 'lazy' }); minis.set(key, frame); return el('button', { type: 'button', 'aria-pressed': String(design.look === key), disabled: locked, onclick: () => chooseLook(key) }, el('i', { 'aria-hidden': 'true' }, frame), el('span', {}, many ? name + ', ' + many + ' pictures' : name)); }),
        ...(design.look === 'own' || original ? [el('button', { type: 'button', 'aria-pressed': String(design.look === 'own'), disabled: locked, onclick: () => chooseLook('own') }, el('i', { 'aria-hidden': 'true', class: 'own' }, '</>'), el('span', {}, 'My own HTML'))] : []));
      colours.hidden = design.look === 'own';
      markColour();
    }
    const chooseLook = key => { design.look = key; touched(); [...lookBox.children].forEach((entry, at) => entry.setAttribute('aria-pressed', String(([...Object.keys(studio.looks), 'own'])[at] === key))); colours.hidden = key === 'own'; drawWordsOfDescription(); drawPreview(); };
    const markColour = () => [...colours.children].forEach(entry => entry.setAttribute('aria-pressed', String(entry.value === design.accent)));
    const colours = el('div', { class: 'hub-colours', role: 'group', 'aria-label': 'Colour' }, el('button', { type: 'button', value: 'picture', disabled: locked, class: 'auto', onclick: run(async () => { design.accent = ''; await colourFromPicture(); touched(); markColour(); drawPreview(); }) }, 'Colour of the picture'), Object.entries(studio.accents).map(([name, value]) => el('button', { type: 'button', value, title: name, 'aria-label': name, disabled: locked, style: 'background:' + value, onclick: () => { design.accent = value; touched(); markColour(); drawPreview(); } })));
    const writeDescription = async () => {
      if (!marketWords.length) await loadWords().catch(() => {});
      untouched = false;
      design.parts = await server('write', { id, revision: await saved(), want: 'description', title: content.title, specifics: filled(), words: marketWords.map(entry => entry.word) });
      if (design.look === 'own') design.look = 'studio';
      drawLooks(); drawWordsOfDescription(); drawPreview(); touched();
      say('ChatGPT wrote the description. Read it before you list.');
    };

    // ------------------------------------------------ price, stock and offers
    const costs = source?.costs ?? [];
    const pricing = el('div', {}), market = el('div', { class: 'hub-market' });
    function drawMarket() {
      const words = (content.title || source?.competitor?.title || '').split(/\s+/).slice(0, 6).join(' '), host = { GB: 'co.uk', US: 'com', DE: 'de', AU: 'com.au', IE: 'ie', CA: 'ca', FR: 'fr', IT: 'it', ES: 'es' }[home] ?? 'com', p = marketPrices;
      market.replaceChildren(el('b', {}, 'Similar new listings'), ...(p?.middle ? [el('dl', {}, el('dt', {}, 'Typical price'), el('dd', {}, money(p.middle, p.currency)), el('dt', {}, 'Most are'), el('dd', {}, money(p.low, p.currency) + ' to ' + money(p.high, p.currency)))] : [el('p', { class: 'hub-muted' }, 'Prices with delivery show here.')]), words ? el('a', { class: 'hub-link', href: 'https://www.ebay.' + host + '/sch/i.html?_nkw=' + encodeURIComponent(words) + '&LH_Sold=1&LH_Complete=1', target: '_blank', rel: 'noopener noreferrer' }, 'See sold listings') : '');
    }
    function drawPricing() {
      const varied = content.variations?.items;
      if (!varied) {
        pricing.replaceChildren(el('div', { class: 'hub-grid' }, field('Price (' + account.currency + ')', number(content, 'price', { disabled: locked || draft.keeps_price })), field('Quantity', number(content, 'quantity', { step: 1, disabled: locked || draft.keeps_quantity }))));
        return;
      }
      const all = key => el('input', { type: 'number', min: 0, step: key === 'price' ? 0.01 : 1, placeholder: key === 'price' ? 'Price for all' : 'Quantity for all', 'aria-label': key === 'price' ? 'Price for all options' : 'Quantity for all options', disabled: locked || (key === 'price' ? draft.keeps_price : draft.keeps_quantity), onchange: event => { varied.forEach(item => { item[key] = event.target.value; }); touched(); drawPricing(); } });
      const costOf = item => costs.find(cost => cost.options === Object.values(item.traits).join(' / '));
      pricing.replaceChildren(el('div', { class: 'hub-row' }, all('price'), all('quantity')), table('Options', [...content.variations.traits, ...(costs.length ? ['Supplier price'] : []), 'Price (' + account.currency + ')', 'Quantity', 'SKU', ''], varied.map((item, index) => [...content.variations.traits.map(name => el('input', { value: item.traits[name], maxLength: 65, 'aria-label': name, disabled: locked, oninput: event => {
          const old = item.traits[name];
          item.traits[name] = event.target.value;
          // The picture of an option follows its new name.
          if (name === content.variations.imageTrait && content.variations.images?.[old] && !varied.some(other => other.traits[name] === old)) { content.variations.images[event.target.value] = content.variations.images[old]; delete content.variations.images[old]; }
          touched();
        } })),
        ...(costs.length ? [costOf(item)?.cost ? money(costOf(item).cost, costOf(item).currency) : '—'] : []), number(item, 'price', { 'aria-label': 'Price', disabled: locked || draft.keeps_price }), number(item, 'quantity', { step: 1, 'aria-label': 'Quantity', disabled: locked || draft.keeps_quantity }), input(item, 'sku', { maxLength: 50, 'aria-label': 'SKU' }),
        el('button', { type: 'button', class: 'hub-button', disabled: locked, onclick: () => { varied.splice(index, 1); if (!varied.length) content.variations = null; sellFaster(); drawMulti(); touched(); drawPricing(); drawSpecifics(); } }, 'Remove')])));
    }
    const lowest = () => content.variations?.items?.length ? Math.min(...content.variations.items.map(item => Number(item.price) || Infinity)) : Number(content.price) || Infinity;
    const toggle = (label, note, key, ...body) => { const box = el('input', { type: 'checkbox', checked: sell[key], disabled: locked, onchange: event => { sell[key] = event.target.checked; inside.hidden = !sell[key]; sellFaster(); touched(); } }), inside = el('div', { hidden: !sell[key] }, ...body); return el('div', { class: 'hub-offer' }, el('label', {}, el('span', {}, el('b', {}, label), el('small', {}, note)), box), inside); };
    const percents = [['', 'None'], ...Array.from({ length: 80 }, (_, at) => [String(at + 1), (at + 1) + '%'])];
    const savings = el('p', { class: 'hub-muted' });
    const multiBox = el('div', {}), drawMulti = () => multiBox.replaceChildren(content.variations?.items?.length ? el('div', { class: 'hub-offer' }, el('b', {}, 'Multi-buy'), el('p', { class: 'hub-muted' }, 'eBay does not use multi-buy on listings with options.')) :
      toggle('Add multi-buy', 'Offer a discount when buyers purchase more than one item at a time.', 'multi', el('div', { class: 'hub-grid' }, ['Buy 2 and save', 'Buy 3 and save (optional)', 'Buy 4 or more and save (optional)'].map((label, at) => field(label, select(at ? percents : percents.slice(1), String(sell.off[at] ?? ''), { disabled: locked, onchange: event => { sell.off[at] = Number(event.target.value) || ''; sellFaster(); touched(); } })))), savings));
    const advertBox = toggle('Promote this listing', 'eBay shows it to more buyers and charges the ad rate only when the advert brings a sale.', 'advert', el('div', { class: 'hub-grid' }, field('Ad rate (%)', number(sell, 'rate', { min: 2, max: 100, step: 0.1 }))));
    const rising = () => content.multibuy.every((tier, at, all) => !at || tier.percent > all[at - 1].percent);
    const drawFaster = () => { const price = lowest(); savings.textContent = !rising() ? 'Each discount must be bigger than the one before it.' : Number.isFinite(price) && price > 0 ? content.multibuy.map(tier => tier.quantity + (tier === content.multibuy.at(-1) ? ' or more' : '') + ': ' + money(price * (1 - tier.percent / 100), account.currency) + ' each').join(', ') : ''; savings.classList.toggle('hub-loss', !rising()); };
    const offer = el('input', { type: 'checkbox', checked: content.offers.on === true, disabled: locked, onchange: event => { content.offers.on = event.target.checked; offerLimits.hidden = !event.target.checked; touched(); } });
    const offerLimits = el('div', { class: 'hub-grid', hidden: !content.offers.on }, field('Accept by itself from (' + account.currency + ')', number(content.offers, 'accept')), field('Refuse by itself under (' + account.currency + ')', number(content.offers, 'decline')));

    // ------------------------------------------------ delivery, returns and place
    const policyFields = el('div', { class: 'hub-grid' }), paymentField = el('div', {}), returnField = el('div', { class: 'hub-grid' });
    const places = { country: input(content.location, 'country', { maxLength: 2, placeholder: 'GB', oninput: event => { event.target.value = event.target.value.toUpperCase(); content.location.country = event.target.value; touched(); if (event.target.value.length !== 1) dressLater(); } }), city: input(content.location, 'city', { maxLength: 100 }), postalCode: input(content.location, 'postalCode', { maxLength: 12 }) };
    // The first listing made here starts where the account's live listings are.
    async function placeFromLive() {
      if (locked || draft.kind !== 'create' || content.location.country || !account.permissions.includes('view_listings')) return;
      const { rows } = await rpc('listing_find', { p_section: 'active', p_store: account.id, p_filters: {}, p_sort: 'updated_at', p_desc: true, p_offset: 0 });
      const live = rows[0] && await rpc('listing_live', { p_store: account.id, p_item: rows[0].item_id }), found = (live?.content ?? live)?.location;
      if (!found?.country || content.location.country) return;
      for (const key of Object.keys(places)) { content.location[key] = found[key] ?? ''; places[key].value = content.location[key]; }
      touched(); dressLater();
    }
    const about = { shipping: policy => [policy.free ? 'free' : policy.cost ? money(policy.cost, account.currency) : null, policy.days != null ? 'sent in ' + policy.days + 'd' : null], return: policy => [policy.accepted ? (policy.days ? policy.days + ' days' : null) : policy.accepted === false ? 'no returns' : null], payment: () => [] };
    const drawPolicies = () => {
      // One policy of a kind leaves nothing to choose. Otherwise the last used one comes back.
      if (policies && !locked && draft.kind === 'create') for (const key of ['shipping', 'return', 'payment']) if (!content.policies[key]) content.policies[key] = policies[key]?.length === 1 ? policies[key][0].id : policies[key]?.find(policy => policy.id === place.policies?.[key])?.id ?? '';
      const boxes = [['shipping', 'Postage policy'], ['return', 'Returns policy'], ['payment', 'Payment policy']].map(([key, label]) => field(label, select([['', policies ? 'Choose' : 'Loading…'], ...(policies?.[key] ?? []).map(policy => { const more = about[key](policy).filter(Boolean).join(', '); return [policy.id, policy.name + (more ? ' (' + more + ')' : '')]; })], content.policies[key], { disabled: locked, onchange: event => { content.policies[key] = event.target.value; touched(); dressLater(); } })));
      policyFields.replaceChildren(boxes[0]); returnField.replaceChildren(boxes[1]); paymentField.replaceChildren(boxes[2]);
    };
    const begins = el('input', { type: 'datetime-local', disabled: locked, value: content.startAt ? new Date(Date.parse(content.startAt) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '', oninput: event => { content.startAt = event.target.value ? new Date(event.target.value).toISOString() : ''; touched(); } });
    const closed = el('input', { type: 'checkbox', checked: content.private === true, disabled: locked, onchange: event => { content.private = event.target.checked; touched(); } });
    const secondName = el('b', {}, content.secondCategoryName || 'None');

    // ------------------------------------------------ what is ready, and the card at the side
    const todo = el('div', { class: 'hub-left', 'aria-live': 'polite' }), profit = el('p', { class: 'hub-muted' });
    const missingNow = () => [
      [content.images.length > 0, 'pictures', 'Add a picture'], [Boolean(content.title), 'title', 'Write a title'], [Boolean(content.categoryId), 'category', 'Choose a category'], [Boolean(content.conditionId), 'condition', 'Choose the condition'],
      [!known().some(aspect => aspect.required && !valueOf(aspect.name)?.values.length), 'details', 'Fill in the needed specifics'], [design.look !== 'own' ? Boolean(parts().intro || parts().points.length) : Boolean(content.description), 'description', 'Write the description'],
      [Number.isFinite(lowest()) && lowest() > 0, 'price', 'Set a price'], [content.variations?.items?.length ? content.variations.items.some(item => Number(item.quantity) > 0) : Number(content.quantity) > 0, 'price', 'Set a quantity'],
      ...(draft.kind === 'create' ? [[Boolean(content.policies.shipping), 'delivery', 'Choose the postage policy'], [Boolean(content.policies.payment), 'price', 'Choose the payment policy'], [Boolean(content.location.country && (content.location.city || content.location.postalCode)), 'preferences', 'Say where the item is'], [Boolean(content.policies.return), 'preferences', 'Choose the returns policy']] : []),
      [rising(), 'price', 'Make each multi-buy discount bigger'], [draft.kind === 'revise' || !sell.advert || Number(sell.rate) >= 2, 'faster', 'Ad rate from 2%']];
    function summary() {
      const open = missingNow().filter(([done]) => !done);
      todo.replaceChildren(...(open.length ? [el('b', {}, open.length + ' left:'), ...open.slice(0, 3).map(([, section, text]) => el('button', { type: 'button', onclick: () => document.querySelector('#part-' + section).scrollIntoView({ behavior: 'smooth', block: 'start' }) }, text)), open.length > 3 ? el('span', { class: 'hub-muted' }, '+ ' + (open.length - 3)) : ''] : [icon('check'), el('b', { class: 'ready' }, 'Ready to list')]));
      const price = lowest(), [cost, fee, post] = [design.cost, design.fee, design.postage].map(value => Number(value) || 0), left = price - cost - post - price * (fee + (adRate() ?? 0)) / 100;
      profit.textContent = Number.isFinite(price) && cost ? 'Product cost ' + money(cost, account.currency) + '. After ' + (adRate() ? 'the advert' : 'this') + (fee ? ', eBay fees' : '') + (post ? ', postage' : '') + ' you keep ' + money(left, account.currency) + (fee ? '.' : ' before eBay fees.') : cost ? 'Product cost ' + money(cost, account.currency) + '.' : '';
      profit.classList.toggle('hub-loss', Number.isFinite(price) && cost > 0 && left <= 0);
      drawFaster();
    }
    const section = (key, title, ...body) => { const made = el('section', { class: 'hub-part', id: 'part-' + key }, el('h2', {}, title), ...body); return made; };

    // ------------------------------------------------ saving and listing
    const problems = el('div', { role: 'status' });
    const showProblems = (list, tone = 'bad') => problems.replaceChildren(list.length ? el('div', { class: 'hub-problems ' + tone }, el('b', {}, tone === 'bad' ? 'Before this can go on eBay' : 'Good to know'), el('ul', {}, list.map(text => el('li', {}, text)))) : '');
    if (draft.reject_reason) showProblems(['It was sent back: ' + draft.reject_reason]);
    else if (draft.publish_error) showProblems([draft.publish_error]);

    async function save() {
      if (locked) return;
      content.description = rendered();
      const revision = await rpc('listing_save', { p_id: id, p_revision: draft.revision, p_content: { ...content, specifics: filled() } });
      const wanted = adRate();
      if (draft.kind !== 'revise' && wanted !== (rate === null ? null : Number(rate))) { await rpc('hub_ad_rate', { p_draft: id, p_rate: wanted }); rate = wanted; }
      draft = { ...draft, revision };
      dirty = false;
      remembered.write('design', { look: design.look, fee: design.fee, support: last.support, hours: last.hours });
      if (['shipping', 'return', 'payment'].every(key => content.policies[key]) && content.location.country) remembered.write('place-' + account.id, { policies: content.policies, location: content.location });
    }
    const saved = async () => { if (dirty) await save(); return draft.revision; };
    async function finish(result) {
      if (result.waiting) { say('Checked by eBay and sent for approval.'); close(); return; }
      if (!result.ok) { showProblems(result.problems); say('eBay needs a few changes first.', true); problems.scrollIntoView({ block: 'center' }); return; }
      window.hub.guard(() => false);
      open(content.startAt && Date.parse(content.startAt) > Date.now() ? 'It starts by itself' : 'It’s live on eBay', el('p', {}, content.title), result.warnings.length ? el('ul', {}, result.warnings.map(text => el('li', {}, text))) : null, el('div', { class: 'hub-row' }, el('a', { class: 'hub-button primary', href: result.url, target: '_blank', rel: 'noopener' }, 'See it on eBay'), el('button', { type: 'button', class: 'hub-button', onclick: () => dialog.close() }, 'Done')));
      close();
    }
    const list = button({ create: 'List on eBay', revise: 'Update on eBay', relist: 'Relist on eBay' }[draft.kind], async () => {
      await dress(); await save();
      showProblems([]);
      const many = content.variations?.items?.length;
      const price = many ? many + ' options from ' + money(lowest(), account.currency) : money(content.price, account.currency);
      if (!window.confirm((draft.kind === 'revise' ? 'Update “' : 'List “') + content.title + '” on ' + account.name + ' now? ' + price + (adRate() ? ', ad rate ' + adRate() + '%.' : ', no advert.') + (design.logo.picture ? '\n\nThe main picture has logos. eBay’s picture policy does not allow added text, so eBay may hide the listing.' : ''))) return;
      say('eBay is checking the listing and its pictures…');
      try { await finish(await server('list', { id, revision: draft.revision })); } finally { draft = { ...draft, ...(await rpc('listing_draft', { p_id: id }).catch(() => ({}))) }; }
    }, { class: 'hub-button primary' });

    drawSources(); drawPictures(); countLetters(); drawSpecifics(); drawLooks(); drawWordsOfDescription(); drawPreview(); drawPricing(); drawMulti(); drawMarket(); drawPolicies(); summary();
    // These need eBay, so the form opens first and they follow.
    Promise.allSettled([loadCategory(), placeFromLive(), content.title || source ? loadWords() : null, server('policies', { store: account.id }).then(found => { policies = found; drawPolicies(); dressLater(); summary(); }), locked ? null : loadWords().catch(() => {})]).then(outcome => { const failed = outcome.find(entry => entry.status === 'rejected'); if (failed) say(failed.reason.message, true); if (locked) return; if (source && draft.kind === 'create' && (!had.parts || untouched)) return firstDraft(); const clean = !dirty; return colourFromPicture().then(() => { markColour(); drawPreview(); return dress(); }).then(() => clean && dirty ? save() : null); }).catch(error => say(error.message, true));

    const everything = askAI('Do it all with ChatGPT', async () => {
      say('ChatGPT is looking for missing specifics…'); await findMissing();
      say('ChatGPT is writing titles…'); await writeTitle();
      say('ChatGPT is writing the description…'); await writeDescription();
      say('Done. Read the title, specifics and description before you list.');
    });
    const useAI = ai.ready && !locked;
    const code = (name, key, properties = {}) => el('div', { class: 'hub-spec' }, el('span', {}, el('b', {}, name)), el('span', { class: 'hub-combo' }, input(content.identifiers, key, { maxLength: 14, placeholder: 'Does not apply', 'aria-label': name, ...properties })));
    const codes = el('div', {}, code('EAN', 'ean'), code('UPC', 'upc'), code('ISBN', 'isbn'));
    return [
      el('div', { class: 'hub-head' }, el('div', {}, el('h1', {}, { create: 'Complete your listing', revise: 'Edit your listing', relist: 'Relist' }[draft.kind]), sourceBox), el('div', { class: 'hub-row' }, useAI && everything, el('button', { type: 'button', class: 'hub-button', onclick: () => { if (!dirty || window.confirm('Leave without saving?')) { dirty = false; close(); } } }, 'All drafts'))),
      problems,
      el('div', { class: 'hub-form' },
        section('pictures', 'Photos', pictures, files, !locked && el('div', { class: 'hub-row' }, upload, pictureLink, button('Add from link', () => { if (!/^https:\/\/\S+$/.test(pictureLink.value)) throw new Error('Paste an address that starts with https://.'); content.images.push(pictureLink.value.trim()); pictureLink.value = ''; pictureChanged(); }))),
        section('title', 'Title', field('Item title', title, letters), el('div', { class: 'hub-grid' }, field('Subtitle (optional)', subtitle, 'eBay charges extra.'), !content.variations && field('Custom label (SKU)', input(content, 'sku', { maxLength: 50 }))), useAI && el('div', { class: 'hub-row' }, askAI('More titles', writeTitle)), ideas),
        section('category', 'Item category', el('div', { class: 'hub-two' }, el('div', {}, el('h3', {}, 'First category'), el('p', {}, categoryName), ...categoryPicker(async entry => { content.categoryId = entry.id; content.categoryName = entry.name; categoryName.textContent = entry.name; had.origins = null; await loadCategory(); }, 'Another category: what is it?')),
          el('div', {}, el('h3', {}, 'Second category (optional)'), el('p', {}, secondName), ...categoryPicker(async entry => { content.secondCategoryId = entry.id; content.secondCategoryName = entry.name; secondName.textContent = entry.name; }, 'eBay may charge for it'), !locked && button('No second category', () => { content.secondCategoryId = ''; content.secondCategoryName = ''; secondName.textContent = 'None'; touched(); })))),
        section('details', 'Item specifics', useAI && el('div', { class: 'hub-row' }, askAI('Find missing ones', findMissing)), codes, specifics),
        section('condition', 'Condition', el('div', { class: 'hub-two' }, field('Item condition', condition), field('Condition description (optional)', input(content, 'conditionDescription', { maxLength: 1000 }), 'Only for items that are not new.'))),
        section('description', 'Description', lookBox, colours, useAI && el('div', { class: 'hub-row' }, askAI('Use AI description', writeDescription)), el('div', { class: 'hub-write' }, preview, el('div', {}, el('h3', {}, 'Words'), words))),
        section('price', 'Pricing', el('div', { class: 'hub-price' }, el('div', {}, field('Format', select([['fixed', 'Buy It Now']], 'fixed', { disabled: true })), pricing, profit, field('VAT (%, if applicable)', number(content, 'vat', { step: 0.1, max: 30 }), 'Included in price'), paymentField, el('div', { class: 'hub-grid' }, field('Most each buyer can buy', number(content, 'limit', { min: 1, step: 1, placeholder: 'No limit' })), draft.kind === 'create' ? field('Scheduled start time', begins, 'Empty: it starts now.') : null), el('label', { class: 'hub-check' }, closed, 'Private listing (hides who bought it)')), el('div', {}, market, el('div', { class: 'hub-market' }, el('b', {}, 'Your costs, only for you'), el('div', { class: 'hub-costs' }, field('Product (' + account.currency + ')', number(design, 'cost')), field('Postage (' + account.currency + ')', number(design, 'postage')), field('eBay fees (%)', number(design, 'fee', { step: 0.1 })))))),
          draft.kind !== 'revise' && multiBox, content.variations ? null : el('div', { class: 'hub-offer' }, el('label', {}, el('span', {}, el('b', {}, 'Allow offers'), el('small', {}, 'Buyers can suggest a price.')), offer), offerLimits)),
        section('delivery', 'Postage', policyFields, el('h3', {}, 'Package weight and size'), el('div', { class: 'hub-grid' }, field('Weight (g)', number(content.parcel, 'grams', { step: 1 })), field('Length (cm)', number(content.parcel, 'length', { step: 0.1 })), field('Width (cm)', number(content.parcel, 'width', { step: 0.1 })), field('Height (cm)', number(content.parcel, 'height', { step: 0.1 })))),
        section('preferences', 'Preferences', el('h3', {}, 'Item location'), el('div', { class: 'hub-grid' }, field('Country (two letters)', places.country, 'Where it really is when it is sent.'), field('Town', places.city), field('Postcode', places.postalCode)), returnField, !locked && el('p', { class: 'hub-muted' }, 'Your next listing starts with these.')),
        draft.kind !== 'revise' && section('faster', 'Sell it faster', advertBox)),
      el('div', { class: 'hub-list-bar' }, todo, el('div', { class: 'hub-row' },
        draft.status === 'pending' && account.permissions.includes('approve') && button('Send back', async () => { const reason = window.prompt('What should be changed?'); if (reason) { await rpc('listing_decide', { p_id: id, p_revision: draft.revision, p_approve: false, p_reason: reason }); dirty = false; close(); } }),
        !locked && button('Delete', async () => { if (window.confirm('Delete this draft?')) { await rpc('listing_discard', { p_id: id }); dirty = false; close(); } }, { class: 'hub-button danger' }), !locked && button('Save for later', async () => { await save(); say('Saved.'); }), draft.status !== 'published' && list))
    ];
  }

  // ---------------------------------------------------------------- what is on eBay
  const shown = { section: 'active', search: '', offset: 0, sort: 'sold' };
  async function listings(account, redraw, openDraft) {
    const { rows, total } = await rpc('listing_find', { p_section: shown.section, p_store: account.id, p_filters: shown.search ? { search: shown.search } : {}, p_sort: shown.sort, p_desc: shown.sort !== 'title', p_offset: shown.offset });
    const may = permission => account.permissions.includes(permission);
    const apply = async (kind, change) => {
      const { problems } = await server('change', { store: account.id, kind, changes: [change] });
      if (problems.length) throw new Error(problems[0]);
      await redraw();
      say(kind === 'end' ? 'The listing has ended.' : 'Changed on eBay.');
    };
    const editStock = row => {
      const form = el('form', { onsubmit: run(async () => {
        const change = { item: row.item_id };
        for (const key of ['price', 'quantity']) if (form.elements[key] && form.elements[key].value !== '' && Number(form.elements[key].value) !== Number(key === 'price' ? row.price : row.available)) change[key] = form.elements[key].value;
        if (Object.keys(change).length === 1) throw new Error('Nothing was changed.');
        dialog.close();
        await apply('inventory', change);
      }) }, may('change_prices') && field('Price (' + row.currency + ')', el('input', { name: 'price', type: 'number', min: 0.01, step: 0.01, value: row.price })), may('update_quantity') && field('Quantity', el('input', { name: 'quantity', type: 'number', min: 0, step: 1, value: row.available })), el('button', { type: 'submit', class: 'hub-button primary' }, 'Change on eBay now'));
      open(row.title, form);
    };
    return [
      el('div', { class: 'hub-head' }, el('h1', {}, 'Listings'), el('div', { class: 'hub-row' }, may('export') && button('Export CSV', async () => { const all = await rpc('listing_export', { p_section: shown.section, p_store: account.id, p_filters: {} }); window.hub.downloadCSV('ebay-listings.csv', [['Item', 'Title', 'SKU', 'Category', 'Price', 'Currency', 'Available', 'Sold', 'Status', 'Link'], ...all.map(row => [row.item_id, row.title, row.sku, row.category, row.price, row.currency, row.available, row.sold, row.status, row.url])]); }))),
      el('div', { class: 'hub-chips', role: 'group', 'aria-label': 'Show' }, [['active', 'Active'], ['out-of-stock', 'Out of stock'], ['ended', 'Ended']].map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(key === shown.section), onclick: () => { Object.assign(shown, { section: key, offset: 0 }); redraw(); } }, label))),
      panel(null, null, el('form', { class: 'hub-row filters', onsubmit: event => { event.preventDefault(); Object.assign(shown, { search: event.target.elements.search.value.trim(), offset: 0 }); redraw(); } }, el('input', { type: 'search', name: 'search', value: shown.search, placeholder: 'Search title, SKU or item number', 'aria-label': 'Search listings' }), select([['sold', 'Most sold first'], ['updated_at', 'Changed last'], ['available', 'Most in stock'], ['price', 'Highest price'], ['title', 'Title']], shown.sort, { 'aria-label': 'Sort by', onchange: event => { Object.assign(shown, { sort: event.target.value, offset: 0 }); redraw(); } }), el('button', { type: 'submit', class: 'hub-button' }, 'Search')),
        table('Listings', ['', 'Listing', 'Price', 'Available', 'Sold', 'Sales value', 'Category', ''], rows.map(row => [row.image ? el('img', { class: 'hub-thumb', src: row.image, alt: '', loading: 'lazy' }) : '', el('a', { class: 'hub-strong', href: row.url, target: '_blank', rel: 'noopener' }, row.title, el('small', {}, row.item_id + (row.sku ? ' · ' + row.sku : '') + (row.variations ? ' · ' + row.variations + ' options' : ''))),
          row.price === null ? '—' : money(row.price, row.currency) + (row.price_max > row.price ? ' to ' + money(row.price_max, row.currency) : ''), String(row.available), String(row.sold ?? 0), row.price === null ? '—' : 'about ' + money(row.price * (row.sold ?? 0), row.currency, true), row.category ?? '—',
          el('div', { class: 'hub-row tight' }, row.status === 'active' && !row.variations && (may('change_prices') || may('update_quantity')) && button('Price & stock', () => editStock(row), { 'aria-label': 'Change price and stock of ' + row.title }), may('edit_live') && button(row.status === 'active' ? 'Edit' : 'Relist', async () => openDraft(await rpc('listing_copy', { p_store: account.id, p_item: row.item_id, p_kind: row.status === 'active' ? 'revise' : 'relist', p_to: null })), { 'aria-label': (row.status === 'active' ? 'Edit ' : 'Relist ') + row.title }),
            row.status === 'active' && may('end') && button('End', async () => { if (window.confirm('End “' + row.title + '” on eBay now?')) await apply('end', { item: row.item_id }); }, { class: 'hub-button danger', 'aria-label': 'End ' + row.title }))]), 'No listings here.'),
        pager(total, shown, 50, redraw))
    ];
  }
  const pager = (total, where, size, redraw) => total > size ? el('div', { class: 'hub-row pager' }, el('button', { type: 'button', class: 'hub-button', disabled: !where.offset, onclick: () => { where.offset -= size; redraw(); } }, 'Newer'), el('span', { class: 'hub-muted' }, (where.offset + 1) + ' to ' + Math.min(where.offset + size, total) + ' of ' + total), el('button', { type: 'button', class: 'hub-button', disabled: where.offset + size >= total, onclick: () => { where.offset += size; redraw(); } }, 'Older')) : null;
  return { start, editor, listings, pager };
})();
