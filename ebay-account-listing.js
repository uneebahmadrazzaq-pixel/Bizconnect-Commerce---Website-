// New Listing and Listings: from two links to a live eBay listing, and changes to what is already live.
window.hubListing = (() => {
  const { el, icon, money, ago, badge, rpc, server, say, run, button, field, select, table, panel, open, dialog, can } = window.hub;
  const studio = window.listingStudio;
  const remembered = { read(key) { try { return JSON.parse(localStorage.getItem('bizconnect-listing-' + key)); } catch { return null; } }, write(key, value) { try { localStorage.setItem('bizconnect-listing-' + key, JSON.stringify(value)); } catch {} } };
  const small = (url, properties = {}) => el('img', { src: url, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', ...properties });

  // ---------------------------------------------------------------- the two sources
  // AliExpress does not let a server read its pages. "Get product" reads the page the person has open and brings it here (see listingStudio.bookmark).
  const arrived = () => { const [product, waiting] = [remembered.read('product'), remembered.read('waiting')]; return product && waiting && Date.now() - product.at < 3600000 ? { ...waiting, ...product } : null; };
  const used = () => { remembered.write('product', null); remembered.write('waiting', null); remembered.write('helper', true); };
  function sourceForm({ account, draft = null, competitor = '', link = '', product = null, onread, before } = {}) {
    let read = null;
    const waits = () => remembered.write('waiting', { account, draft, competitor: rival.value.trim(), link: supplier.value.trim() });
    const rival = el('input', { type: 'url', value: competitor, placeholder: 'https://www.ebay.co.uk/itm/…', maxLength: 2000, oninput: waits });
    const supplier = el('input', { type: 'url', value: link, placeholder: 'https://www.aliexpress.com/item/…', maxLength: 2000, oninput: waits });
    const visitable = () => /^https:\/\/([a-z0-9-]+\.)*aliexpress\.(com|us|ru)\/\S+$/.test(supplier.value.trim()) ? supplier.value.trim() : null;
    // The product opens in this same tab, and Get product comes back to it.
    const visit = button('Open product', async () => { const to = visitable(); if (!to) throw new Error('Paste the AliExpress link first.'); await before?.(); waits(); window.hub.guard(() => false); location.href = to; }, { class: 'hub-button primary' });
    const result = el('div', { 'aria-live': 'polite' });
    const take = (html, text) => {
      read = studio.readPage(html, text);
      if (!read.title || (!read.facts.length && !read.images.length)) { read = null; result.replaceChildren(el('div', { class: 'hub-problems warn' }, el('b', {}, 'That was not a full product page'), el('p', {}, 'Open the product on AliExpress, wait until its pictures show, and try again.'))); return; }
      const some = (count, one, many) => count ? count + ' ' + (count === 1 ? one : many) : null;
      result.replaceChildren(el('div', { class: 'hub-read' }, read.images[0] ? small(read.images[0]) : null, el('div', {}, el('b', {}, read.title), el('p', { class: 'hub-muted' }, [some(read.images.length, 'picture', 'pictures'), some(read.options.reduce((sum, group) => sum + group.values.length, 0), 'option', 'options'), some(read.facts.length, 'specific', 'specifics'), read.text ? 'the description' : null].filter(Boolean).join(', ') + ' found.'))));
      onread?.(read);
    };
    const paste = el('textarea', { rows: 2, class: 'hub-paste', 'aria-label': 'Paste the copied AliExpress page', placeholder: 'Click here and press Ctrl + V', onpaste: event => { event.preventDefault(); take(event.clipboardData.getData('text/html'), event.clipboardData.getData('text/plain')); paste.value = ''; } });
    const helper = el('a', { class: 'hub-button hub-grab', href: studio.bookmark(new URL('ebay-listing-receive.html', location.href).href), onclick: event => { event.preventDefault(); say('Do not press it here. Drag it up to your bookmarks bar.', true); } }, 'Get product');
    waits();
    if (product) queueMicrotask(() => take(product.html, product.text));
    return {
      nodes: [
        el('div', { class: 'hub-source' }, el('span', { class: 'mark' }, '1'), el('div', {}, field('eBay competitor link', rival, 'Used for its category, missing specifics, search words and the facts in its description.'))),
        el('div', { class: 'hub-source' }, el('span', { class: 'mark' }, '2'), el('div', {}, field('AliExpress product link', supplier), el('div', { class: 'hub-row' }, visit))),
        el('div', { class: 'hub-source' }, el('span', { class: 'mark' }, '3'), el('div', {}, el('b', {}, 'On the AliExpress page, press “Get product” in your bookmarks bar'), el('p', { class: 'hub-muted' }, 'It brings the pictures, options, specifics and description, and opens this page again.'), result,
          el('details', { class: 'hub-helper', open: !remembered.read('helper') }, el('summary', {}, 'First time: add the button, once'), el('ol', {}, el('li', {}, 'Press Ctrl + Shift + B to show the bookmarks bar.'), el('li', {}, 'Drag this button onto that bar: ', helper))),
          el('details', {}, el('summary', {}, 'It does not work? Copy the page instead'), el('p', { class: 'hub-muted' }, 'On AliExpress, scroll to the end, then press Ctrl + A and Ctrl + C. This way has no description.'), paste)))],
      values: () => ({ competitor: rival.value.trim(), link: supplier.value.trim(), read })
    };
  }
  // Every mix of the chosen options, such as Black / M.
  const mix = (groups, sku) => groups.length ? { traits: groups.map(group => group.name), imageTrait: groups.find(group => group.values.some(value => value.image))?.name ?? '', images: Object.fromEntries((groups.find(group => group.values.some(value => value.image))?.values ?? []).filter(value => value.image).map(value => [value.name, [value.image]])),
    items: groups.reduce((sets, group) => sets.flatMap(set => group.values.map(value => ({ ...set, [group.name]: value.name }))), [{}]).slice(0, 120).map((traits, index) => ({ sku: sku + '-' + (index + 1), traits, price: null, quantity: null })) } : null;

  // ---------------------------------------------------------------- start
  async function start(account, openDraft) {
    const drafts = [];
    for (const section of ['drafts', 'pending', 'approved', 'failed', 'rejected']) {
      if (can('listings.' + section)) drafts.push(...(await rpc('listing_find', { p_section: section, p_store: account.id, p_filters: {}, p_sort: 'updated_at', p_desc: true, p_offset: 0 })).rows);
    }
    const chosen = el('div', {});
    const back = arrived(), here = back?.account === account.id && !back.draft ? back : null;
    let pictures = new Set(), options = [];
    const form = sourceForm({ account: account.id, competitor: here?.competitor, link: here?.url ?? here?.link, product: here, onread: read => {
      pictures = new Set(read.images.slice(0, 12)); options = read.options.map(group => new Set(group.values.map(option => option.name)));
      const pick = (set, key, title, node) => { const box = el('button', { type: 'button', class: 'hub-pick', 'aria-pressed': String(set.has(key)), 'aria-label': title, onclick: () => { if (set.has(key)) set.delete(key); else set.add(key); box.setAttribute('aria-pressed', String(set.has(key))); } }, node); return box; };
      chosen.replaceChildren(...[read.images.length && el('h3', {}, 'Pictures to use'), read.images.length && el('div', { class: 'hub-picks' }, read.images.map((url, index) => pick(pictures, url, 'Picture ' + (index + 1), small(url)))),
        ...read.options.flatMap((group, at) => [el('h3', {}, group.name + ' options to sell'), el('div', { class: 'hub-picks named' }, group.values.map(option => pick(options[at], option.name, option.name, el('span', {}, option.image ? small(option.image) : null, option.name))))]), read.options.length && el('p', { class: 'hub-muted' }, 'With one option or none, the listing has a single price.')].filter(Boolean));
    } });
    const without = button('Go on without AliExpress', () => makeListing(true), { hidden: true });
    async function makeListing(anyway) {
      const { competitor, link, read } = form.values();
      if (!competitor && !link && !read) throw new Error('Add the eBay competitor link, the AliExpress link, or both.');
      if (!read && !anyway) { without.hidden = false; throw new Error('The AliExpress product is not here yet. Press Open product, then Get product in your bookmarks bar.'); }
      say('Reading both sources…');
      const groups = (read?.options ?? []).map((group, at) => ({ name: group.name, values: group.values.filter(option => options[at].has(option.name)) })).filter(group => group.values.length > 1);
      const wanted = { store: account.id, competitor, link, source: read && { title: read.title, facts: read.facts, text: read.text }, images: read?.images.filter(url => pictures.has(url)) ?? [], options: groups };
      let made = await server('start', wanted);
      if (made.duplicate) {
        if (!window.confirm('This product is already in this account. Start another listing for it?')) return;
        made = await server('start', { ...wanted, again: true });
      }
      if (made.id) { if (read) used(); openDraft(made.id); }
    }
    const make = button('Make listing', () => makeListing(false), { class: 'hub-button primary big' });
    const status = { draft: ['Draft', ''], pending: ['Waiting for approval', 'warn'], approved: ['Approved', 'good'], failed: ['Not published', 'bad'], rejected: ['Rejected', 'bad'], publishing: ['Publishing', 'info'] };
    return [
      account.permissions.includes('create') && el('section', { class: 'hub-panel hub-begin' }, el('div', {}, el('h2', {}, 'Start a new listing'), form.nodes, chosen, el('div', { class: 'hub-row' }, make, without, button('Start with an empty form', async () => openDraft(await rpc('listing_create', { p_store: account.id }))))),
        el('aside', {}, el('h3', {}, 'What happens next'), el('ol', {}, ['Item specifics come from AliExpress. Gaps are filled from the competitor, and what neither has stays empty for you.', 'The title and description are filled in from both sources. You choose one of 4 designs.', 'You press one of 20 logo designs, and it goes on the first picture.', 'ChatGPT can write all of it better, once it is connected on Setup.', 'Hidden details are removed from every picture. The product itself is never changed.', 'eBay checks everything before it goes live.'].map(text => el('li', {}, text))))),
      panel('Not on eBay yet', null, table('Drafts', ['', 'Title', 'Status', 'Price', 'Changed', ''], drafts.map(draft => [draft.image ? small(draft.image, { class: 'hub-thumb' }) : '', el('span', {}, draft.title || 'No title yet', draft.note && el('small', {}, draft.note)), badge(...(status[draft.status] ?? [draft.status])), draft.price === null ? '—' : money(draft.price, draft.currency), ago(draft.updated_at), button('Open', () => openDraft(draft.id), { 'aria-label': 'Open ' + (draft.title || 'draft') })]), 'No drafts.'))
    ];
  }

  // ---------------------------------------------------------------- editor
  async function editor(account, id, close) {
    let draft = await rpc('listing_draft', { p_id: id });
    let rate = await rpc('hub_draft_ad_rate', { p_draft: id });
    const ai = await rpc('hub_ai').catch(() => ({ ready: false }));
    const content = structuredClone(draft.content);
    content.location ??= { country: '', city: '', postalCode: '' };
    content.policies ??= { shipping: '', return: '', payment: '' };
    content.identifiers ??= { ean: '', upc: '', isbn: '' };
    content.offers ??= { on: false, accept: null, decline: null };
    content.parcel ??= { grams: null, length: null, width: null, height: null };
    content.multibuy ??= [];
    const had = content.studio ?? {}, last = remembered.read('design') ?? {};
    const design = content.studio = { look: had.look ?? (content.description ? 'own' : last.look ?? 'clean'), accent: had.accent ?? last.accent ?? '#1d3f8f', parts: had.parts ?? null, logo: { places: ['', ''], size: 1, ...(had.logo ?? { template: last.template ?? 0, keys: last.keys?.some(key => studio.phrases[key]) ? last.keys : ['best-seller', 'fast-delivery'], places: last.places ?? ['', ''], size: last.size ?? 1, where: 'none', picture: null }) }, origins: had.origins ?? null, cost: had.cost ?? null, fee: had.fee ?? last.fee ?? null, postage: had.postage ?? null };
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
    const sourceBox = el('div', {});
    function drawSources() {
      const rival = source?.competitor;
      sourceBox.replaceChildren(el('div', { class: 'hub-sources' },
        el('article', {}, el('h3', {}, 'AliExpress'), source?.title ? el('p', {}, source.title) : el('p', { class: 'hub-muted' }, 'Nothing pasted yet.'), el('p', { class: 'hub-muted' }, (source?.facts?.length ?? 0) + ' specifics'), source?.url ? el('a', { class: 'hub-link', href: source.url, target: '_blank', rel: 'noopener noreferrer' }, 'See the product') : null),
        el('article', {}, el('h3', {}, 'eBay competitor'), rival ? el('div', { class: 'hub-rival' }, rival.image ? small(rival.image) : null, el('div', {}, el('p', {}, rival.title), el('p', { class: 'hub-muted' }, [rival.price && money(rival.price, rival.currency ?? account.currency), rival.postage === 0 ? 'free delivery' : rival.postage ? money(rival.postage, rival.currency ?? account.currency) + ' delivery' : null, rival.sold ? rival.sold + ' sold' : null, rival.facts.length + ' specifics'].filter(Boolean).join(', ')), el('a', { class: 'hub-link', href: rival.url, target: '_blank', rel: 'noopener noreferrer' }, 'See the listing'))) : el('p', { class: 'hub-muted' }, 'No competitor yet.'))),
        source && !source.title && !locked ? el('div', { class: 'hub-problems warn' }, el('b', {}, 'The AliExpress product is not here yet'), el('p', {}, 'That is why pictures and supplier specifics are missing.'), button('Get it now', changeSources, { class: 'hub-button primary' })) : '',
        !locked ? el('div', { class: 'hub-row' }, button(source ? 'Change or add a source' : 'Add sources', changeSources)) : '');
    }
    function changeSources() {
      const form = sourceForm({ account: account.id, draft: id, competitor: source?.competitor?.url ?? '', link: source?.url ?? '', before: async () => { if (dirty) await save(); } });
      open('Sources of this listing', ...form.nodes, button('Use these', async () => { await useSource(form.values()); dialog.close(); }, { class: 'hub-button primary' }));
    }
    async function useSource({ competitor, link, read }) {
      if (dirty) await save();
      const found = await server('source', { id, revision: draft.revision, competitor: competitor === source?.competitor?.url ? '' : competitor, link, source: read && { title: read.title, facts: read.facts, text: read.text } });
      source = { ...source, ...found };
      if (read) {
        const shown = content.images.filter(url => !isLogo(url));
        content.images = [...content.images, ...read.images.filter(url => !shown.includes(url)).slice(0, Math.max(0, 12 - content.images.length))];
        if (!content.variations && read.options.length && !(Number(content.price) > 0)) { content.variations = mix(read.options, content.sku || 'AE' + (source.productId ?? '')); drawPricing(); }
        if (untouched) design.parts = null;
      }
      if (!content.categoryId && found.competitor?.categoryId) { content.categoryId = found.competitor.categoryId; content.categoryName = found.competitor.categoryName; categoryName.textContent = content.categoryName; }
      if (content.categoryId) await loadCategory();
      drawSources(); drawPictures(); fillSpecifics(); drawSpecifics(); touched();
      await firstDraft();
    }
    // A new listing starts with a title, a description and the logos of last time, so there is something to improve.
    async function firstDraft() {
      if (locked || draft.kind !== 'create' || !source) return;
      if (!marketWords.length) await loadWords().catch(() => {});
      if (!content.title && source.title) setTitle(studio.makeTitle(source, marketWords));
      if (untouched || !design.parts) design.parts = studio.firstParts(content.title || source.title || '', source);
      drawWordsOfDescription(); drawPreview(); drawTemplates();
      if (last.where === 'picture' && design.logo.where === 'none' && !had.logo && content.images.length) await placeLogos('picture').catch(error => say(error.message, true));
      touched(); await save();
    }

    // ------------------------------------------------ pictures and logos
    const pictures = el('div', { class: 'hub-pictures' });
    const isLogo = url => Boolean(design.logo.picture && design.logo.picture.url === url);
    const drawPictures = () => pictures.replaceChildren(...content.images.map((url, index) => el('figure', {}, small(url, { alt: 'Picture ' + (index + 1) }), el('figcaption', {}, index === 0 ? el('b', {}, isLogo(url) ? 'First, with logos' : 'First picture') : el('button', { type: 'button', class: 'hub-button', disabled: locked, 'aria-label': 'Make picture ' + (index + 1) + ' the first picture', onclick: () => { content.images.splice(index, 1); content.images.unshift(url); pictureChanged(); } }, 'Make first'),
      el('button', { type: 'button', class: 'hub-button', disabled: locked, 'aria-label': 'Remove picture ' + (index + 1), onclick: () => { content.images.splice(index, 1); if (isLogo(url)) design.logo.picture = null; pictureChanged(); } }, 'Remove')))), content.images.length ? '' : el('p', { class: 'hub-empty' }, 'No pictures yet.'));
    const pictureChanged = () => { touched(); drawPictures(); drawTemplates(); };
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

    // What stands against a logo. Something not chosen yet only stands against it when "strict".
    const allowed = strict => {
      const shipping = policies?.shipping?.find(policy => policy.id === content.policies.shipping), returns = policies?.return?.find(policy => policy.id === content.policies.return), country = content.location.country;
      const open = known => !strict && !known;
      return { free: shipping?.free || open(shipping) ? null : 'needs a free postage policy', home: country === home || open(country) ? null : 'needs the item to be in ' + (home === 'GB' ? 'the UK' : home), fast: (shipping?.days != null && shipping.days <= 1) || open(shipping) ? null : 'needs dispatch within 1 day', returns: returns?.accepted || open(returns) ? null : 'needs a policy that takes returns', multi: content.multibuy.length || !strict ? null : 'needs multi-buy', new: String(content.conditionId) === '1000' || open(content.conditionId) ? null : 'needs the condition New', top: account.health?.level === 'TOP_RATED' ? null : 'needs a Top Rated account' };
    };
    const logoText = key => studio.phraseLines(key, home).join(' ').toLowerCase().replace(/^./, first => first.toUpperCase()).replace(/\buk\b/gi, 'UK').replace(/\bus\b/gi, 'US');
    const firstPicture = () => design.logo.picture && content.images[0] === design.logo.picture.url ? design.logo.picture.from : content.images[0];
    const templates = el('div', { class: 'hub-templates', role: 'group', 'aria-label': 'Logo designs' });
    const logoChoice = el('div', { class: 'hub-grid' }), logoNote = el('div', {});
    let thumb = null;
    async function drawTemplates() {
      const url = firstPicture();
      if (!url) { templates.replaceChildren(el('p', { class: 'hub-muted' }, 'Add a picture to see the designs on it.')); return; }
      if (thumb?.address !== url) { const image = new Image(); image.referrerPolicy = 'no-referrer'; image.src = url; image.address = url; try { await image.decode(); } catch { templates.replaceChildren(el('p', { class: 'hub-muted' }, 'The first picture could not be shown.')); return; } if (firstPicture() !== url) return; thumb = image; }
      try { await document.fonts.load('800 20px THICCCBOI'); } catch {}
      const { places, size } = design.logo, keys = design.logo.keys.some(Boolean) ? design.logo.keys : ['best-seller', 'fast-delivery'];
      templates.replaceChildren(...studio.badges.map((template, index) => { const canvas = el('canvas', { 'aria-hidden': 'true' }); studio.drawLogos(canvas, thumb, index, keys, home, { longest: 360, places, size }); return el('button', { type: 'button', 'aria-pressed': String(design.logo.where !== 'none' && design.logo.template === index), disabled: locked, onclick: run(async () => { design.logo.template = index; if (!design.logo.keys.some(Boolean)) design.logo.keys = [...keys]; drawLogoChoice(); if (design.logo.where === 'description') logoChanged(); else await placeLogos('picture'); }) }, canvas, el('span', {}, template.name)); }));
    }
    function drawLogoChoice() {
      const why = allowed();
      const choice = at => select([['', 'No logo'], ...Object.entries(studio.phrases).map(([key, phrase]) => [key, logoText(key) + (why[phrase.needs] ? ' (' + why[phrase.needs] + ')' : '')])], design.logo.keys[at], { disabled: locked, onchange: event => { design.logo.keys[at] = event.target.value; logoChanged(); drawLogoChoice(); } });
      const boxes = [choice(0), choice(1)];
      boxes.forEach(box => [...box.options].forEach(option => { option.disabled = Boolean(option.value && why[studio.phrases[option.value].needs]); }));
      const corners = [['', 'As in the design'], ['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']];
      const corner = at => select(corners, design.logo.places[at], { disabled: locked, onchange: event => { design.logo.places[at] = event.target.value; logoChanged(); } });
      logoChoice.replaceChildren(field('First logo', boxes[0]), field('Second logo', boxes[1]), field('First logo goes', corner(0)), field('Second logo goes', corner(1)), field('Size', select([['0.8', 'Small'], ['1', 'Normal'], ['1.25', 'Large']], String(design.logo.size), { disabled: locked, onchange: event => { design.logo.size = Number(event.target.value); logoChanged(); } })));
      const claims = design.logo.keys.filter(key => studio.phrases[key]?.needs === 'claim');
      const places = [['none', 'No logos'], ['description', 'In the description'], ['picture', 'On the first picture']];
      logoNote.replaceChildren(...[el('div', { class: 'hub-sites', role: 'group', 'aria-label': 'Where the logos go' }, places.map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(design.logo.where === key), disabled: locked, onclick: run(async () => { await placeLogos(key); }) }, label))),
        design.logo.where === 'description' && el('p', { class: 'hub-muted' }, 'eBay allows this. The logos are at the top of the description, and the pictures stay plain.'),
        design.logo.where === 'picture' && el('div', { class: 'hub-problems warn' }, el('b', {}, 'eBay’s picture policy does not allow this'), el('p', {}, 'It bans added text and marketing on photos. eBay may hide or remove the listing. If that happens, press “No logos” and update it.')),
        claims.length ? el('p', { class: 'hub-muted' }, 'Use “' + claims.map(logoText).join('” and “') + '” only when it is true for this item.') : null].filter(Boolean));
    }
    const logoChanged = () => { touched(); drawTemplates(); if (design.logo.where === 'picture') renderSoon(); };
    let waiting;
    const renderSoon = () => { clearTimeout(waiting); waiting = setTimeout(run(() => placeLogos('picture')), 700); };
    // The original is kept. The first picture becomes a copy of it with the logos on top.
    async function placeLogos(where) {
      clearTimeout(waiting);
      if (where !== 'none' && !design.logo.keys.some(Boolean)) throw new Error('Choose at least one logo first.');
      const { picture } = design.logo, original = firstPicture();
      if (where === 'picture') {
        if (!original) throw new Error('Add a picture first.');
        say('Drawing the logos on a copy of the first picture…');
        const { type, data } = await server('picture', { store: account.id, url: original });
        const image = new Image(); image.src = 'data:' + type + ';base64,' + data; await image.decode();
        await document.fonts.load('800 20px THICCCBOI').catch(() => {});
        const canvas = studio.drawLogos(document.createElement('canvas'), image, design.logo.template, design.logo.keys, home, { places: design.logo.places, size: design.logo.size });
        const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.95));
        const { url } = await server('upload-picture', { store: account.id, data: await base64(blob) });
        content.images = [url, ...content.images.filter(address => address !== original && address !== picture?.url)];
        design.logo.picture = { url, from: original };
        say('The first picture has its logos.');
      } else if (picture) {
        content.images = content.images.map(address => address === picture.url ? picture.from : address).filter((address, index, all) => all.indexOf(address) === index);
        design.logo.picture = null;
      }
      design.logo.where = where;
      touched(); drawPictures(); drawTemplates(); drawLogoChoice(); drawPreview();
    }

    // ------------------------------------------------ title and search words
    const letters = el('small', {});
    const title = input(content, 'title', { maxLength: 80, oninput: event => { content.title = event.target.value; touched(); countLetters(); drawWords(); } });
    const countLetters = () => { letters.textContent = title.value.length + ' of 80 letters' + (title.value.length && title.value.length < 60 ? '. Longer titles are found by more searches.' : ''); };
    const setTitle = text => { title.value = text.slice(0, 80); content.title = title.value; touched(); countLetters(); drawWords(); };
    const subtitle = input(content, 'subtitle', { maxLength: 55 });
    const wordBox = el('div', { class: 'hub-words' }), ideas = el('div', {});
    const inTitle = word => (' ' + title.value.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ') + ' ').includes(' ' + word + ' ');
    function drawWords() {
      wordBox.replaceChildren(...marketWords.slice(0, 24).map(({ word, share }) => el('button', { type: 'button', 'aria-pressed': String(inTitle(word)), disabled: locked, title: share + '% of similar listings use this', onclick: () => {
        if (inTitle(word)) return;
        const longer = (title.value.trim() + ' ' + word.replace(/(^| )\p{L}/gu, first => first.toUpperCase())).trim();
        if (longer.length > 80) { say('That does not fit in 80 letters. Take another word out first.', true); return; }
        setTitle(longer);
      } }, word, el('small', {}, share + '%'))));
    }
    async function loadWords() {
      const search = (content.title || source?.competitor?.title || source?.title || '').split(/\s+/).slice(0, 6).join(' ');
      if (!search) throw new Error('Write a title or add a source first.');
      const found = await server('words', { store: account.id, search, category: content.categoryId });
      marketWords = found.words; marketPrices = found.prices;
      drawWords(); drawMarket();
      if (!marketWords.length) say('eBay has too few similar listings to compare.');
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
    const condition = select([['', 'Choose a condition'], ...(content.conditionId ? [[content.conditionId, 'Condition ' + content.conditionId]] : [])], content.conditionId, { disabled: locked, onchange: event => { content.conditionId = event.target.value; touched(); drawLogoChoice(); } });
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
    const from = { supplier: ['AliExpress', 'info'], competitor: ['Competitor', 'warn'], ai: ['ChatGPT', 'good'], you: ['You', ''] };
    function drawSpecifics() {
      design.origins ??= {};
      const all = known();
      const extra = content.specifics.filter(entry => !all.some(aspect => aspect.name.toLowerCase() === entry.name.toLowerCase()));
      const row = (name, aspect) => {
        const list = 'values-' + name.replace(/\W/g, '-');
        const mark = el('span', { class: 'hub-from' });
        const drawMark = () => { const origin = valueOf(name)?.values.length ? design.origins[name] : null; mark.replaceChildren(...(origin && from[origin] ? [badge(...from[origin])] : aspect?.required && !valueOf(name)?.values.length ? [badge('Needed', 'bad')] : [])); mark.title = origin === 'ai' ? quotes.get(name) ?? '' : ''; };
        const box = el('input', { value: valueOf(name)?.values.join(' | ') ?? '', disabled: locked, list: aspect?.values.length ? list : null, maxLength: aspect?.several ? 400 : 65, oninput: event => {
          const values = event.target.value.split('|').map(value => value.trim()).filter(Boolean);
          setSpecific(name, values, 'you');
          content.specifics = content.specifics.filter(one => one.values.length || !all.some(other => other.name === one.name));
          drawMark(); touched();
        } });
        drawMark();
        const said = aspect && !valueOf(name)?.values.length ? studio.answers(aspect, source) : null;
        const hint = said?.competitor.length && !said.safe ? said.competitor.join(', ') : null;
        return el('div', { class: 'hub-specific' }, el('label', { class: 'hub-field' }, el('span', {}, name, mark), box, hint ? el('small', {}, 'The competitor says “' + hint + '”. Check that it is true for yours.') : aspect?.several ? el('small', {}, 'For several values, put | between them.') : null), aspect?.values.length ? el('datalist', { id: list }, aspect.values.map(value => el('option', { value }))) : null,
          !aspect && !locked && el('button', { type: 'button', class: 'hub-button', 'aria-label': 'Remove ' + name, onclick: () => { content.specifics = content.specifics.filter(entry => entry.name !== name); touched(); drawSpecifics(); } }, 'Remove'));
      };
      const newName = el('input', { placeholder: 'Name, for example Wattage', maxLength: 65, 'aria-label': 'Name of an additional specific' });
      const main = all.filter(aspect => aspect.required || aspect.recommended || valueOf(aspect.name)?.values.length);
      const others = all.filter(aspect => !main.includes(aspect));
      const used = new Set([...all, ...extra].flatMap(entry => (source?.facts ?? []).filter(fact => studio.same(fact.name, entry.name)).map(fact => fact.name)));
      const spare = (source?.facts ?? []).filter(fact => !used.has(fact.name) && !traitNames().includes(fact.name.toLowerCase()));
      specifics.replaceChildren(...[!aspects.length && el('p', { class: 'hub-muted' }, 'Choose a category to see which specifics eBay asks for.'), el('div', { class: 'hub-grid' }, main.map(aspect => row(aspect.name, aspect))),
        others.length ? el('details', {}, el('summary', {}, others.length + ' more that eBay offers'), el('div', { class: 'hub-grid' }, others.map(aspect => row(aspect.name, aspect)))) : null,
        el('h3', {}, 'Additional specifics'), el('p', { class: 'hub-muted' }, 'Only what you add yourself.'), extra.length ? el('div', { class: 'hub-grid' }, extra.map(entry => row(entry.name))) : null,
        !locked && el('div', { class: 'hub-row' }, newName, el('button', { type: 'button', class: 'hub-button', onclick: () => { const name = newName.value.trim(); if (name && !valueOf(name)) { content.specifics.push({ name, values: [] }); drawSpecifics(); } } }, 'Add')),
        spare.length && !locked ? el('details', {}, el('summary', {}, 'More that AliExpress says (' + spare.length + ')'), el('div', { class: 'hub-words' }, spare.map(fact => el('button', { type: 'button', onclick: () => { setSpecific(fact.name, [fact.value.slice(0, 65)], 'supplier'); touched(); drawSpecifics(); } }, fact.name + ': ' + fact.value)))) : null].filter(Boolean));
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
      drawSpecifics(); drawLogoChoice(); summary();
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
    const deliveryLines = () => {
      const shipping = policies?.shipping?.find(policy => policy.id === content.policies.shipping), returns = policies?.return?.find(policy => policy.id === content.policies.return);
      return [shipping && (shipping.free ? 'Free delivery' : shipping.cost ? 'Delivery ' + money(shipping.cost, account.currency) : null), shipping?.days != null && (shipping.days === 0 ? 'Sent the same working day' : 'Sent within ' + shipping.days + (shipping.days === 1 ? ' working day' : ' working days')), returns?.accepted && returns.days ? returns.days + '-day returns' : null].filter(Boolean);
    };
    const logosNow = () => design.logo.where !== 'description' ? [] : design.logo.keys.map((key, at) => key && { text: logoText(key), colours: studio.badges[design.logo.template]?.colours[at] ?? ['#111111', '#ffffff', '#111111'] }).filter(Boolean);
    // Until someone edits it, the first description follows the title and the sources.
    let untouched = !had.parts?.points?.length;
    const parts = () => { design.parts ??= studio.firstParts(content.title || source?.title || '', source); return design.parts; };
    const rendered = () => design.look === 'own' ? content.description ?? '' : studio.describe({ look: design.look, accent: design.accent, parts: { ...parts(), headline: parts().headline || content.title }, specifics: filled(), delivery: deliveryLines(), logos: logosNow() });
    let drawing;
    const drawPreview = () => { clearTimeout(drawing); drawing = setTimeout(() => { preview.srcdoc = '<!doctype html><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><body style="margin:12px;background:#fff">' + rendered(); }, 200); };
    const original = content.description ?? '';
    const simple = !/<(?!\/?p>|br\s*\/?>)[a-z!/]/i.test(original);
    const shownText = simple ? new DOMParser().parseFromString(original.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*/gi, '\n\n'), 'text/html').body.textContent.trim() : original;
    const toHTML = text => text.split(/\n\s*\n/).map(part => part.trim()).filter(Boolean).map(part => '<p>' + part.replace(/[&<>]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[sign]).replaceAll('\n', '<br>') + '</p>').join('\n');
    function drawWordsOfDescription() {
      if (design.look === 'own') { words.replaceChildren(field('Description', el('textarea', { rows: 14, disabled: locked, value: shownText, oninput: event => { content.description = simple ? toHTML(event.target.value) : event.target.value; touched(); drawPreview(); } }), 'Your own text or HTML, without a design.')); return; }
      const now = parts();
      const area = (label, key, rows, read, note) => field(label, el('textarea', { rows, disabled: locked, value: read ? read.out(now[key]) : now[key] ?? '', oninput: event => { untouched = false; now[key] = read ? read.in(event.target.value) : event.target.value; touched(); drawPreview(); } }), note);
      const lines = { out: list => (list ?? []).join('\n'), in: text => text.split('\n').map(line => line.trim()).filter(Boolean) };
      const pairs = { out: list => (list ?? []).map(point => [point.name, point.text].filter(Boolean).join(': ')).join('\n'), in: text => text.split('\n').map(line => line.trim()).filter(Boolean).map(line => { const at = line.indexOf(':'); return at > 0 && at < 60 ? { name: line.slice(0, at).trim(), text: line.slice(at + 1).trim() } : { name: '', text: line }; }) };
      words.replaceChildren(area('Headline', 'headline', 1), area('Introduction', 'intro', 4), area('Features, one on each line', 'points', 7, pairs, 'Put the short name first, then a colon.'), el('div', { class: 'hub-grid' }, area('Good for, one on each line', 'uses', 4, lines), area('In the box, one on each line', 'included', 4, lines)), area('Safety or care', 'care', 2), el('p', { class: 'hub-muted' }, 'The specification table, delivery and returns are added from the other sections.'));
    }
    function drawLooks() {
      lookBox.replaceChildren(...[...Object.entries(studio.looks), ['own', 'My own text']].map(([key, label]) => el('button', { type: 'button', class: 'look-' + key, 'aria-pressed': String(design.look === key), disabled: locked, style: '--accent:' + design.accent, onclick: () => { design.look = key; touched(); drawLooks(); drawWordsOfDescription(); drawPreview(); } }, el('i', { 'aria-hidden': 'true' }, el('u'), el('u'), el('u'), el('u')), label)));
      colours.hidden = design.look === 'own';
      [...colours.children].forEach(entry => entry.setAttribute('aria-pressed', String(entry.value === design.accent)));
    }
    const colours = el('div', { class: 'hub-colours', role: 'group', 'aria-label': 'Colour' }, Object.entries(studio.accents).map(([name, value]) => el('button', { type: 'button', value, title: name, 'aria-label': name, disabled: locked, style: 'background:' + value, onclick: () => { design.accent = value; touched(); drawLooks(); drawPreview(); } })));
    const writeDescription = async () => {
      if (!marketWords.length) await loadWords().catch(() => {});
      untouched = false;
      design.parts = await server('write', { id, revision: await saved(), want: 'description', title: content.title, specifics: filled(), words: marketWords.map(entry => entry.word) });
      if (design.look === 'own') design.look = last.look && last.look !== 'own' ? last.look : 'clean';
      drawLooks(); drawWordsOfDescription(); drawPreview(); touched();
      say('ChatGPT wrote the description. Read it before you list.');
    };

    // ------------------------------------------------ price, stock and offers
    const costs = source?.costs ?? [];
    const pricing = el('div', {}), market = el('div', {});
    function drawMarket() { market.replaceChildren(marketPrices?.middle ? el('p', { class: 'hub-muted' }, 'Similar new items with delivery: ' + money(marketPrices.low, marketPrices.currency) + ' to ' + money(marketPrices.high, marketPrices.currency) + ', half of them under ' + money(marketPrices.middle, marketPrices.currency) + '.') : ''); }
    function drawPricing() {
      const varied = content.variations?.items;
      if (!varied) {
        pricing.replaceChildren(el('div', { class: 'hub-grid' }, field('Price (' + account.currency + ')', number(content, 'price', { disabled: locked || draft.keeps_price })), field('Quantity', number(content, 'quantity', { step: 1, disabled: locked || draft.keeps_quantity })), field('SKU', input(content, 'sku', { maxLength: 50 }))));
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
        el('button', { type: 'button', class: 'hub-button', disabled: locked, onclick: () => { varied.splice(index, 1); if (!varied.length) content.variations = null; touched(); drawPricing(); drawSpecifics(); } }, 'Remove')])));
    }
    const adRate = el('input', { type: 'number', min: 2, max: 100, step: 0.1, value: rate ?? '', disabled: locked, placeholder: 'No advert', oninput: touched });
    const lowest = () => content.variations?.items?.length ? Math.min(...content.variations.items.map(item => Number(item.price) || Infinity)) : Number(content.price) || Infinity;
    const tiers = [2, 3, 4].map((quantity, at) => el('input', { type: 'number', min: 1, max: 80, step: 1, value: content.multibuy[at]?.percent ?? '', disabled: locked, placeholder: 'Off', oninput: () => { content.multibuy = []; for (const [place, box] of tiers.entries()) { if (!box.value) break; content.multibuy.push({ quantity: place + 2, percent: Number(box.value) }); } touched(); drawTiers(); drawLogoChoice(); } }));
    const tierNote = el('p', { class: 'hub-muted' });
    const drawTiers = () => { const price = lowest(); tierNote.textContent = content.multibuy.length && Number.isFinite(price) ? content.multibuy.map(tier => tier.quantity + (tier.quantity === content.multibuy.length + 1 ? ' or more' : '') + ': ' + money(price * (1 - tier.percent / 100), account.currency) + ' each').join(', ') + '.' : 'Leave empty for no multi-buy. Each discount must be bigger than the one before.'; };
    const offer = el('input', { type: 'checkbox', checked: content.offers.on === true, disabled: locked, onchange: event => { content.offers.on = event.target.checked; offerLimits.hidden = !event.target.checked; touched(); } });
    const offerLimits = el('div', { class: 'hub-grid', hidden: !content.offers.on }, field('Accept by itself from (' + account.currency + ')', number(content.offers, 'accept')), field('Refuse by itself under (' + account.currency + ')', number(content.offers, 'decline')));

    // ------------------------------------------------ delivery, returns and place
    const policyFields = el('div', { class: 'hub-grid' });
    const about = { shipping: policy => [policy.free ? 'free' : policy.cost ? money(policy.cost, account.currency) : null, policy.days != null ? 'sent in ' + policy.days + 'd' : null], return: policy => [policy.accepted ? (policy.days ? policy.days + ' days' : null) : policy.accepted === false ? 'no returns' : null], payment: () => [] };
    const drawPolicies = () => {
      // An account with one policy of a kind has nothing to choose.
      if (policies && !locked && draft.kind === 'create') for (const key of ['shipping', 'return', 'payment']) if (!content.policies[key] && policies[key]?.length === 1) content.policies[key] = policies[key][0].id;
      policyFields.replaceChildren(...[['shipping', 'Postage policy'], ['return', 'Returns policy'], ['payment', 'Payment policy']].map(([key, label]) => field(label, select([['', policies ? 'Choose' : 'Loading…'], ...(policies?.[key] ?? []).map(policy => { const more = about[key](policy).filter(Boolean).join(', '); return [policy.id, policy.name + (more ? ' (' + more + ')' : '')]; })], content.policies[key], { disabled: locked, onchange: event => { content.policies[key] = event.target.value; touched(); drawLogoChoice(); drawPreview(); } }))));
    };
    const remember = el('input', { type: 'checkbox' });
    const begins = el('input', { type: 'datetime-local', disabled: locked, value: content.startAt ? new Date(Date.parse(content.startAt) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '', oninput: event => { content.startAt = event.target.value ? new Date(event.target.value).toISOString() : ''; touched(); } });
    const closed = el('input', { type: 'checkbox', checked: content.private === true, disabled: locked, onchange: event => { content.private = event.target.checked; touched(); } });
    const secondName = el('b', {}, content.secondCategoryName || 'None');

    // ------------------------------------------------ what is ready, and the card at the side
    const card = el('div', { class: 'hub-result' }), todo = el('ul', { class: 'hub-todo' }), profit = el('dl', { class: 'hub-profit' });
    const missingNow = () => [
      [content.images.length > 0, 'pictures', 'Add a picture'], [Boolean(content.title), 'title', 'Write a title'], [Boolean(content.categoryId), 'details', 'Choose a category'], [Boolean(content.conditionId), 'details', 'Choose the condition'],
      [!known().some(aspect => aspect.required && !valueOf(aspect.name)?.values.length), 'details', 'Fill in the specifics marked Needed'], [design.look !== 'own' ? Boolean(parts().intro || parts().points.length) : Boolean(content.description), 'description', 'Write the description'],
      [Number.isFinite(lowest()) && lowest() > 0, 'price', 'Set a price'], [content.variations?.items?.length ? content.variations.items.some(item => Number(item.quantity) > 0) : Number(content.quantity) > 0, 'price', 'Set a quantity'],
      [draft.kind !== 'create' || ['shipping', 'return', 'payment'].every(key => content.policies[key]), 'delivery', 'Choose the three policies'], [draft.kind !== 'create' || Boolean(content.location.country && (content.location.city || content.location.postalCode)), 'delivery', 'Say where the item is'],
      ...(design.logo.where === 'none' ? [] : design.logo.keys.filter(Boolean).map(key => [allowed(true)[studio.phrases[key]?.needs], key]).filter(([why]) => why).map(([why, key]) => [false, 'pictures', 'The logo “' + logoText(key) + '” ' + why]))];
    function summary() {
      const price = lowest(), shipping = policies?.shipping?.find(policy => policy.id === content.policies.shipping);
      card.replaceChildren(content.images[0] ? small(content.images[0]) : el('span', { class: 'none' }), el('div', {}, el('p', {}, content.title || 'Your title'), content.subtitle ? el('small', {}, content.subtitle) : '', el('strong', {}, Number.isFinite(price) ? money(price, account.currency) : '—'), el('small', {}, shipping?.free ? 'Free delivery' : shipping?.cost ? '+ ' + money(shipping.cost, account.currency) + ' delivery' : '')));
      const open = missingNow().filter(([ready]) => !ready);
      todo.replaceChildren(...(open.length ? open.map(([, section, text]) => el('li', {}, el('button', { type: 'button', onclick: () => document.querySelector('#part-' + section).scrollIntoView({ behavior: 'smooth', block: 'start' }) }, text))) : [el('li', { class: 'ready' }, icon('check'), 'Ready for eBay to check')]));
      const bad = new Set(open.map(([, section]) => section));
      steps.querySelectorAll('a').forEach(link => link.classList.toggle('done', !bad.has(link.dataset.part)));
      const [cost, fee, post] = [design.cost, design.fee, design.postage].map(value => Number(value) || 0), advert = Number(adRate.value) || 0;
      const left = price - cost - post - price * (fee + advert) / 100;
      profit.replaceChildren(...(Number.isFinite(price) && design.cost ? [['Price', price], ['Product', -cost], ['Your postage', -post], ['eBay fee', -price * fee / 100], ['Advert', -price * advert / 100]].filter(([, value]) => value).flatMap(([label, value]) => [el('dt', {}, label), el('dd', {}, money(value, account.currency))]).concat([el('dt', { class: 'sum' }, 'Left for you'), el('dd', { class: 'sum ' + (left > 0 ? 'good' : 'bad') }, money(left, account.currency) + ' (' + Math.round(left / price * 100) + '%)')]) : []));
      drawTiers();
    }
    const sections = [['sources', 'Sources'], ['pictures', 'Pictures'], ['title', 'Title'], ['details', 'Specifics'], ['description', 'Description'], ['price', 'Price'], ['delivery', 'Delivery'], ['extras', 'Extras']];
    const steps = el('nav', { class: 'hub-parts', 'aria-label': 'Parts of this listing' }, sections.map(([key, label]) => el('a', { href: '#part-' + key, 'data-part': key, onclick: event => { event.preventDefault(); document.querySelector('#part-' + key).scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, icon('check'), label)));
    const section = (key, title, note, ...body) => { const made = panel(title, note, ...body); made.id = 'part-' + key; return made; };

    // ------------------------------------------------ saving and listing
    const problems = el('div', { role: 'status' });
    const showProblems = (list, tone = 'bad') => problems.replaceChildren(list.length ? el('div', { class: 'hub-problems ' + tone }, el('b', {}, tone === 'bad' ? 'Before this can go on eBay' : 'Good to know'), el('ul', {}, list.map(text => el('li', {}, text)))) : '');
    if (draft.reject_reason) showProblems(['It was sent back: ' + draft.reject_reason]);
    else if (draft.publish_error) showProblems([draft.publish_error]);

    async function save() {
      if (locked) return;
      content.description = rendered();
      const revision = await rpc('listing_save', { p_id: id, p_revision: draft.revision, p_content: { ...content, specifics: filled() } });
      const wanted = adRate.value === '' ? null : Number(adRate.value);
      if (wanted !== (rate === null ? null : Number(rate))) { await rpc('hub_ad_rate', { p_draft: id, p_rate: wanted }); rate = wanted; }
      draft = { ...draft, revision };
      dirty = false;
      remembered.write('design', { look: design.look, accent: design.accent, template: design.logo.template, keys: design.logo.keys, places: design.logo.places, size: design.logo.size, where: design.logo.where, fee: design.fee });
      if (remember.checked) {
        const settings = await rpc('listing_settings', { p_store: account.id });
        await rpc('listing_save_settings', { p_store: account.id, p_settings: { ...settings, policies: content.policies, location: content.location, conditionId: content.conditionId } });
        remember.checked = false;
      }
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
      await save();
      showProblems([]);
      const many = content.variations?.items?.length;
      const price = many ? many + ' options from ' + money(lowest(), account.currency) : money(content.price, account.currency);
      if (!window.confirm((draft.kind === 'revise' ? 'Update “' : 'List “') + content.title + '” on ' + account.name + ' now? ' + price + (adRate.value ? ', advert at ' + adRate.value + '% of each sale.' : ', no advert.') + (design.logo.where === 'picture' ? '\n\nThe first picture has logos on it. eBay’s picture policy does not allow that.' : ''))) return;
      say('eBay is checking the listing and its pictures…');
      try { await finish(await server('list', { id, revision: draft.revision })); } finally { draft = { ...draft, ...(await rpc('listing_draft', { p_id: id }).catch(() => ({}))) }; }
    }, { class: 'hub-button primary' });

    drawSources(); drawPictures(); drawTemplates(); drawLogoChoice(); countLetters(); drawSpecifics(); drawLooks(); drawWordsOfDescription(); drawPreview(); drawPricing(); drawPolicies(); summary();
    // The product that Get product just brought for this draft.
    const back = arrived(), comes = !locked && back?.draft === id ? back : null;
    if (back?.draft === id) used();
    if (comes) { say('Filling in the AliExpress product…'); }
    // These need eBay, so the form opens first and they follow.
    const ready = Promise.allSettled([loadCategory(), server('policies', { store: account.id }).then(found => { policies = found; drawPolicies(); drawLogoChoice(); drawPreview(); summary(); }), locked ? null : loadWords().catch(() => {})]).then(outcome => { const failed = outcome.find(entry => entry.status === 'rejected'); if (failed) say(failed.reason.message, true); return !comes && !had.look && firstDraft(); }).catch(error => say(error.message, true));
    if (comes) ready.then(() => useSource({ competitor: comes.competitor, link: comes.url, read: studio.readPage(comes.html, comes.text) })).then(() => say('The AliExpress product is in.')).catch(error => say(error.message, true));

    const everything = askAI('Do it all with ChatGPT', async () => {
      say('ChatGPT is looking for missing specifics…'); await findMissing();
      say('ChatGPT is writing titles…'); await writeTitle();
      say('ChatGPT is writing the description…'); await writeDescription();
      say('Done. Read the title, specifics and description before you list.');
    });
    const bar = [!locked && button('Save draft', async () => { await save(); say('Draft saved.'); }), draft.status !== 'published' && list];
    return [
      el('div', { class: 'hub-head' }, el('div', {}, el('h1', {}, { create: 'New listing', revise: 'Edit listing', relist: 'Relist' }[draft.kind]), el('p', { class: 'hub-muted' }, account.name)), el('div', { class: 'hub-row' }, everything, el('button', { type: 'button', class: 'hub-button', onclick: () => { if (!dirty || window.confirm('Leave without saving?')) { dirty = false; close(); } } }, 'All drafts'))),
      problems, steps,
      el('div', { class: 'hub-studio' }, el('div', {},
        section('sources', 'Sources', null, sourceBox),
        section('pictures', 'Pictures and logos', 'The product is never changed. Hidden details are removed from every picture.', pictures, files, !locked && el('div', { class: 'hub-row' }, upload, pictureLink, button('Add picture', () => { if (!/^https:\/\/\S+$/.test(pictureLink.value)) throw new Error('Paste an address that starts with https://.'); content.images.push(pictureLink.value.trim()); pictureLink.value = ''; pictureChanged(); })),
          el('h3', {}, 'Logos on the first picture'), el('p', { class: 'hub-muted' }, 'Press a design to put it on.'), templates, el('h3', {}, 'Which logos'), logoChoice, el('h3', {}, 'Where they go'), logoNote),
        section('title', 'Title and search words', null, field('Title', title, letters), el('div', { class: 'hub-row' }, askAI('Write titles', writeTitle), button('Find search words', loadWords, { disabled: locked })), ideas, el('h3', {}, 'Words in similar listings'), el('p', { class: 'hub-muted' }, 'Press a word to add it to the title. Use only what is true for your item.'), wordBox, field('Subtitle', subtitle, 'Not needed. eBay charges extra for one.')),
        section('details', 'Category and item specifics', null, el('p', {}, 'Category: ', categoryName), ...categoryPicker(async entry => { content.categoryId = entry.id; content.categoryName = entry.name; categoryName.textContent = entry.name; had.origins = null; await loadCategory(); }, 'What is it?'), field('Condition', condition), el('div', { class: 'hub-panel-head hub-between' }, el('h3', {}, 'Item specifics'), askAI('Find missing ones', findMissing)), el('p', { class: 'hub-muted' }, 'AliExpress first, then the competitor. Empty ones are for you or ChatGPT.'), specifics,
          el('details', {}, el('summary', {}, 'Product codes'), el('div', { class: 'hub-grid' }, field('EAN', input(content.identifiers, 'ean', { maxLength: 14, placeholder: 'Does not apply' })), field('UPC', input(content.identifiers, 'upc', { maxLength: 14 })), field('ISBN', input(content.identifiers, 'isbn', { maxLength: 14 }))))),
        section('description', 'Description', null, lookBox, colours, el('div', { class: 'hub-row' }, askAI('Write the description', writeDescription)), words, el('h3', {}, 'How it looks on eBay'), preview),
        section('price', 'Price, stock and offers', null, market, pricing, el('h3', {}, 'Multi-buy'), draft.kind === 'revise' ? el('p', { class: 'hub-muted' }, 'Change multi-buy for a live listing on eBay, under Marketing.') : el('div', {}, el('div', { class: 'hub-grid' }, tiers.map((box, at) => field('Buy ' + (at + 2) + (at === 2 ? ' or more' : '') + ' (% off)', box))), tierNote),
          el('h3', {}, 'Offers and advert'), content.variations ? el('p', { class: 'hub-muted' }, 'eBay takes best offers only on listings without options.') : el('label', { class: 'hub-check' }, offer, 'Let buyers make an offer'), content.variations ? null : offerLimits, el('div', { class: 'hub-grid' }, field('Ad rate (%)', adRate, 'eBay charges this share when a sale comes from the advert. From 2%.'), field('Most each buyer can buy', number(content, 'limit', { min: 1, step: 1, placeholder: 'No limit' }))),
          el('h3', {}, 'What you keep'), el('div', { class: 'hub-grid' }, field('Product cost (' + account.currency + ')', number(design, 'cost')), field('Your postage cost (' + account.currency + ')', number(design, 'postage')), field('Your eBay fee (%)', number(design, 'fee', { step: 0.1 }), 'All selling fees together. Reports shows what you really paid.'))),
        section('delivery', 'Delivery, returns and place', null, policyFields, el('div', { class: 'hub-grid' }, field('Item country (two letters)', input(content.location, 'country', { maxLength: 2, placeholder: 'GB', oninput: event => { event.target.value = event.target.value.toUpperCase(); content.location.country = event.target.value; touched(); drawLogoChoice(); } }), 'Where the item really is when it is sent. eBay checks this.'), field('Town', input(content.location, 'city', { maxLength: 100 })), field('Postcode', input(content.location, 'postalCode', { maxLength: 12 }))),
          el('h3', {}, 'Parcel'), el('div', { class: 'hub-grid' }, field('Weight (g)', number(content.parcel, 'grams', { step: 1 })), field('Length (cm)', number(content.parcel, 'length', { step: 0.1 })), field('Width (cm)', number(content.parcel, 'width', { step: 0.1 })), field('Height (cm)', number(content.parcel, 'height', { step: 0.1 }))),
          !locked && can('listings.templates', 'edit') && el('label', { class: 'hub-check' }, remember, 'Use these policies, place and condition for every new listing in this account')),
        section('extras', 'Extras', 'None of these is needed.', el('div', { class: 'hub-grid' }, draft.kind === 'create' ? field('Start later', begins, 'In your own time. Leave it empty to start now.') : null, field('VAT (%)', number(content, 'vat', { step: 0.1, max: 30 }), 'Only for VAT-registered sellers.'), field('Condition note', input(content, 'conditionDescription', { maxLength: 1000 }), 'Only for items that are not new.')),
          el('label', { class: 'hub-check' }, closed, 'Hide who bought it (private listing)'), el('p', {}, 'Second category: ', secondName), el('p', { class: 'hub-muted' }, 'eBay may charge for a second category.'), ...categoryPicker(async entry => { content.secondCategoryId = entry.id; content.secondCategoryName = entry.name; secondName.textContent = entry.name; }, 'Another category'), !locked && button('No second category', () => { content.secondCategoryId = ''; content.secondCategoryName = ''; secondName.textContent = 'None'; touched(); }))),
      el('aside', { class: 'hub-side-card' }, el('h2', {}, 'In eBay search'), card, el('h3', {}, 'Still to do'), todo, profit, el('div', { class: 'hub-side-actions' }, bar,
        draft.status === 'pending' && account.permissions.includes('approve') && button('Send back', async () => { const reason = window.prompt('What should be changed?'); if (reason) { await rpc('listing_decide', { p_id: id, p_revision: draft.revision, p_approve: false, p_reason: reason }); dirty = false; close(); } }),
        !locked && button('Delete draft', async () => { if (window.confirm('Delete this draft?')) { await rpc('listing_discard', { p_id: id }); dirty = false; close(); } }, { class: 'hub-button danger' }))))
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
  // The draft a product was fetched for, when the person has just come back with it.
  const returning = account => { const back = arrived(); return back?.account === account.id && back.draft || null; };
  return { start, editor, listings, pager, returning };
})();
