// New Listing and Listings: from an AliExpress link to a live eBay listing, and changes to what is already live.
window.hubListing = (() => {
  const { el, money, ago, badge, rpc, server, say, run, button, field, select, table, panel, open, dialog, can } = window.hub;

  // ---------------------------------------------------------------- start
  async function start(account, openDraft) {
    const drafts = [];
    for (const section of ['drafts', 'pending', 'approved', 'failed', 'rejected']) {
      if (window.hub.sampleMode || can('listings.' + section)) drafts.push(...(await rpc('listing_find', { p_section: section, p_store: account.id, p_filters: {}, p_sort: 'updated_at', p_desc: true, p_offset: 0 })).rows);
    }
    const link = el('input', { type: 'url', name: 'link', required: true, placeholder: 'https://www.aliexpress.com/item/…', maxLength: 2000 });
    const form = el('form', { class: 'hub-start', onsubmit: run(async () => {
      say('Reading the product from AliExpress…');
      let made = await server('import', { store: account.id, url: link.value });
      if (made.duplicate) {
        if (!window.confirm('This product is already in this account. Start another listing for it?')) return;
        made = await server('import', { store: account.id, url: link.value, again: true });
      }
      if (made.id) openDraft(made.id);
    }) }, field('AliExpress product link', link), el('button', { type: 'submit', class: 'hub-button primary' }, 'Get product'));
    const status = { draft: ['Draft', ''], pending: ['Waiting for approval', 'warn'], approved: ['Approved', 'good'], failed: ['Not published', 'bad'], rejected: ['Rejected', 'bad'], publishing: ['Publishing', 'info'] };
    return [
      account.permissions.includes('create') && panel('Start a new listing', null, el('p', {}, 'Paste a link. The pictures, description, options and supplier details are filled in for you. You add the item specifics, price and ad rate. Hidden details such as camera, location and software are removed from every picture.'), form,
        !account.aliexpress && el('p', { class: 'hub-notice' }, 'AliExpress is not connected yet. A Super Admin can connect it on the Accounts page.'), el('div', { class: 'hub-row' }, button('Start with an empty form', async () => openDraft(await rpc('listing_create', { p_store: account.id }))))),
      panel('Not on eBay yet', null, table('Drafts', ['', 'Title', 'Status', 'Price', 'Changed', ''], drafts.map(draft => [draft.image ? el('img', { class: 'hub-thumb', src: draft.image, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }) : '', el('span', {}, draft.title || 'No title yet', draft.note && el('small', {}, draft.note)), badge(...(status[draft.status] ?? [draft.status])), draft.price === null ? '—' : money(draft.price, draft.currency), ago(draft.updated_at), button('Open', () => openDraft(draft.id), { 'aria-label': 'Open ' + (draft.title || 'draft') })]), 'No drafts.'))
    ];
  }

  // ---------------------------------------------------------------- editor
  async function editor(account, id, close) {
    let draft = await rpc('listing_draft', { p_id: id });
    let rate = await rpc('hub_draft_ad_rate', { p_draft: id });
    const content = structuredClone(draft.content);
    content.location ??= { country: '', city: '', postalCode: '' };
    content.policies ??= { shipping: '', return: '', payment: '' };
    let policies = Array.isArray(account.policies?.shipping) ? account.policies : null;
    let dirty = false;
    const locked = !draft.editable;
    const touched = () => { dirty = true; };
    window.hub.guard(() => dirty && !locked);
    const input = (object, key, properties = {}) => el('input', { value: object[key] ?? '', disabled: locked, oninput: event => { object[key] = event.target.value; touched(); }, ...properties });

    // Pictures
    const pictures = el('div', { class: 'hub-pictures' });
    const drawPictures = () => pictures.replaceChildren(...content.images.map((url, index) => el('figure', {}, el('img', { src: url, alt: 'Picture ' + (index + 1), loading: 'lazy', referrerPolicy: 'no-referrer' }), el('figcaption', {}, index === 0 ? 'Main picture' : el('button', { type: 'button', class: 'hub-button', disabled: locked, 'aria-label': 'Make picture ' + (index + 1) + ' the main picture', onclick: () => { content.images.splice(index, 1); content.images.unshift(url); touched(); drawPictures(); } }, 'Make main'),
      el('button', { type: 'button', class: 'hub-button', disabled: locked, 'aria-label': 'Remove picture ' + (index + 1), onclick: () => { content.images.splice(index, 1); touched(); drawPictures(); } }, 'Remove')))), content.images.length ? '' : el('p', { class: 'hub-empty' }, 'No pictures yet.'));
    drawPictures();
    const pictureLink = el('input', { type: 'url', placeholder: 'https://… address of another picture', 'aria-label': 'Address of another picture', disabled: locked });

    // Title and description
    const letters = el('small', {});
    const title = input(content, 'title', { maxLength: 80, oninput: event => { content.title = event.target.value; touched(); countLetters(); } });
    const countLetters = () => { letters.textContent = title.value.length + ' of 80 letters'; };
    countLetters();
    // Simple text is shown without its HTML. A designed description is shown as it is.
    const original = content.description ?? '';
    const simple = !/<(?!\/?p>|br\s*\/?>)[a-z!/]/i.test(original);
    const shownText = simple ? new DOMParser().parseFromString(original.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*/gi, '\n\n'), 'text/html').body.textContent.trim() : original;
    const toHTML = text => text.split(/\n\s*\n/).map(part => part.trim()).filter(Boolean).map(part => '<p>' + part.replace(/[&<>]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[sign]).replaceAll('\n', '<br>') + '</p>').join('\n');
    const description = el('textarea', { rows: 10, disabled: locked, value: shownText, oninput: event => { content.description = simple ? toHTML(event.target.value) : event.target.value; touched(); } });

    // Category, condition and item specifics
    const specifics = el('div', {});
    const condition = select([['', 'Choose a condition'], ...(content.conditionId ? [[content.conditionId, 'Condition ' + content.conditionId]] : [])], content.conditionId, { disabled: locked, onchange: event => { content.conditionId = event.target.value; touched(); } });
    const categoryName = el('b', {}, content.categoryName || 'None chosen');
    const facts = new Map((draft.source?.facts ?? []).map(fact => [fact.name.toLowerCase(), fact.value]));
    let aspects = [];
    const valueOf = name => content.specifics.find(entry => entry.name.toLowerCase() === name.toLowerCase());
    function drawSpecifics() {
      const traits = (content.variations?.traits ?? []).map(name => name.toLowerCase());
      const known = aspects.filter(aspect => !traits.includes(aspect.name.toLowerCase()));
      const extra = content.specifics.filter(entry => !known.some(aspect => aspect.name.toLowerCase() === entry.name.toLowerCase()));
      const row = (name, aspect) => {
        const list = 'values-' + name.replace(/\W/g, '-');
        const box = el('input', { value: valueOf(name)?.values.join(' | ') ?? '', disabled: locked, list: aspect?.values.length ? list : null, maxLength: aspect?.several ? 400 : 65, oninput: event => {
          const values = event.target.value.split('|').map(value => value.trim()).filter(Boolean);
          const entry = valueOf(name);
          if (entry) entry.values = values; else content.specifics.push({ name, values });
          content.specifics = content.specifics.filter(one => one.values.length || !known.some(other => other.name === one.name));
          touched();
        } });
        const suggestion = facts.get(name.toLowerCase());
        return el('div', { class: 'hub-specific' }, field(name + (aspect?.required ? ' (required)' : ''), box, aspect?.several ? 'For several values, put | between them.' : null), aspect?.values.length ? el('datalist', { id: list }, aspect.values.map(value => el('option', { value }))) : null,
          suggestion && !locked && el('button', { type: 'button', class: 'hub-button', onclick: () => { box.value = suggestion; box.dispatchEvent(new Event('input')); } }, 'Use “' + suggestion + '”'),
          !aspect && !locked && el('button', { type: 'button', class: 'hub-button', 'aria-label': 'Remove ' + name, onclick: () => { content.specifics = content.specifics.filter(entry => entry.name !== name); touched(); drawSpecifics(); } }, 'Remove'));
      };
      const newName = el('input', { placeholder: 'Name, for example Wattage', maxLength: 65, 'aria-label': 'Name of another specific' });
      const main = known.filter(aspect => aspect.required || aspect.recommended || valueOf(aspect.name));
      const others = known.filter(aspect => !main.includes(aspect));
      specifics.replaceChildren(...[!aspects.length && el('p', { class: 'hub-muted' }, 'Choose a category to see which specifics eBay asks for.'), el('div', { class: 'hub-grid' }, main.map(aspect => row(aspect.name, aspect)), extra.map(entry => row(entry.name))),
        others.length ? el('details', {}, el('summary', {}, others.length + ' more that are optional'), el('div', { class: 'hub-grid' }, others.map(aspect => row(aspect.name, aspect)))) : null,
        !locked && el('div', { class: 'hub-row' }, newName, el('button', { type: 'button', class: 'hub-button', onclick: () => { const name = newName.value.trim(); if (name && !valueOf(name)) { content.specifics.push({ name, values: [] }); drawSpecifics(); } } }, 'Add another'))].filter(Boolean));
    }
    drawSpecifics();
    async function loadCategory() {
      if (!content.categoryId) return;
      const found = await server('aspects', { store: account.id, category: content.categoryId });
      aspects = found.aspects;
      if (found.conditions.length) {
        condition.replaceChildren(new Option('Choose a condition', ''), ...found.conditions.map(entry => new Option(entry.name, entry.id)));
        condition.value = found.conditions.some(entry => entry.id === content.conditionId) ? content.conditionId : '';
      }
      drawSpecifics();
    }
    const results = el('div', { class: 'hub-options' });
    const categorySearch = el('input', { type: 'search', value: '', placeholder: content.title || 'What is it?', 'aria-label': 'Search for a category', disabled: locked });
    const findCategory = button('Find category', async () => {
      const { categories } = await server('categories', { store: account.id, search: categorySearch.value || content.title });
      results.replaceChildren(...(categories.length ? categories.map(entry => el('button', { type: 'button', class: 'hub-button', onclick: run(async () => { content.categoryId = entry.id; content.categoryName = entry.name; categoryName.textContent = entry.name; results.replaceChildren(); touched(); await loadCategory(); }) }, entry.name)) : [el('p', { class: 'hub-muted' }, 'eBay found no category. Try simpler words.')]));
    }, { disabled: locked });

    // Price, quantity and options
    const costs = draft.source?.costs ?? [];
    const pricing = el('div', {});
    function drawPricing() {
      const varied = content.variations?.items;
      if (!varied) {
        pricing.replaceChildren(el('div', { class: 'hub-grid' }, field('Price (' + account.currency + ')', input(content, 'price', { type: 'number', min: 0, step: 0.01, disabled: locked || draft.keeps_price }), costs[0]?.cost ? 'Supplier price when it was read: ' + money(costs[0].cost, costs[0].currency) : null), field('Quantity', input(content, 'quantity', { type: 'number', min: 0, step: 1, disabled: locked || draft.keeps_quantity })), field('SKU', input(content, 'sku', { maxLength: 50 }))));
        return;
      }
      const all = key => el('input', { type: 'number', min: 0, step: key === 'price' ? 0.01 : 1, placeholder: key === 'price' ? 'Price for all' : 'Quantity for all', 'aria-label': key === 'price' ? 'Price for all options' : 'Quantity for all options', disabled: locked || (key === 'price' ? draft.keeps_price : draft.keeps_quantity), onchange: event => { varied.forEach(item => { item[key] = event.target.value; }); touched(); drawPricing(); } });
      const costOf = item => costs.find(cost => cost.options === Object.values(item.traits).join(' / '));
      pricing.replaceChildren(el('div', { class: 'hub-row' }, all('price'), all('quantity')), table('Options', [...content.variations.traits, 'Supplier price', 'Price (' + account.currency + ')', 'Quantity', 'SKU', ''], varied.map((item, index) => [...content.variations.traits.map(name => el('input', { value: item.traits[name], maxLength: 65, 'aria-label': name, disabled: locked, oninput: event => {
          const old = item.traits[name];
          item.traits[name] = event.target.value;
          // The picture of an option follows its new name.
          if (name === content.variations.imageTrait && content.variations.images?.[old] && !varied.some(other => other.traits[name] === old)) { content.variations.images[event.target.value] = content.variations.images[old]; delete content.variations.images[old]; }
          touched();
        } })),
        costOf(item)?.cost ? money(costOf(item).cost, costOf(item).currency) : '—', input(item, 'price', { type: 'number', min: 0, step: 0.01, 'aria-label': 'Price', disabled: locked || draft.keeps_price }), input(item, 'quantity', { type: 'number', min: 0, step: 1, 'aria-label': 'Quantity', disabled: locked || draft.keeps_quantity }), input(item, 'sku', { maxLength: 50, 'aria-label': 'SKU' }),
        el('button', { type: 'button', class: 'hub-button', disabled: locked, onclick: () => { varied.splice(index, 1); if (!varied.length) content.variations = null; touched(); drawPricing(); drawSpecifics(); } }, 'Remove')])));
    }
    drawPricing();
    const adRate = el('input', { type: 'number', min: 2, max: 100, step: 0.1, value: rate ?? '', disabled: locked, placeholder: 'No advert', oninput: touched });

    // Policies and place
    const policyFields = el('div', { class: 'hub-grid' });
    const drawPolicies = () => policyFields.replaceChildren(...[['shipping', 'Postage policy'], ['return', 'Returns policy'], ['payment', 'Payment policy']].map(([key, label]) => field(label, select([['', policies ? 'Choose' : 'Loading…'], ...(policies?.[key] ?? []).map(policy => [policy.id, policy.name])], content.policies[key], { disabled: locked, onchange: event => { content.policies[key] = event.target.value; touched(); } }))));
    drawPolicies();
    const remember = el('input', { type: 'checkbox' });

    const problems = el('div', { role: 'status' });
    const showProblems = (list, tone = 'bad') => problems.replaceChildren(list.length ? el('div', { class: 'hub-problems ' + tone }, el('b', {}, tone === 'bad' ? 'Before this can go on eBay' : 'Good to know'), el('ul', {}, list.map(text => el('li', {}, text)))) : '');
    if (draft.reject_reason) showProblems(['It was sent back: ' + draft.reject_reason]);
    else if (draft.publish_error) showProblems([draft.publish_error]);

    async function save() {
      if (locked) return;
      const revision = await rpc('listing_save', { p_id: id, p_revision: draft.revision, p_content: { ...content, specifics: content.specifics.filter(entry => entry.values.length) } });
      const wanted = adRate.value === '' ? null : Number(adRate.value);
      if (wanted !== (rate === null ? null : Number(rate))) { await rpc('hub_ad_rate', { p_draft: id, p_rate: wanted }); rate = wanted; }
      draft = { ...draft, revision };
      dirty = false;
      if (remember.checked) {
        const settings = await rpc('listing_settings', { p_store: account.id });
        await rpc('listing_save_settings', { p_store: account.id, p_settings: { ...settings, policies: content.policies, location: content.location, conditionId: content.conditionId } });
        remember.checked = false;
      }
    }
    async function finish(result) {
      if (result.waiting) { say('Checked by eBay and sent for approval.'); close(); return; }
      if (!result.ok) { showProblems(result.problems); say('eBay needs a few changes first.', true); problems.scrollIntoView({ block: 'center' }); return; }
      window.hub.guard(() => false);
      open('It’s live on eBay', el('p', {}, content.title), result.warnings.length ? el('ul', {}, result.warnings.map(text => el('li', {}, text))) : null, el('div', { class: 'hub-row' }, el('a', { class: 'hub-button primary', href: result.url, target: '_blank', rel: 'noopener' }, 'See it on eBay'), el('button', { type: 'button', class: 'hub-button', onclick: () => dialog.close() }, 'Done')));
      close();
    }
    const list = button({ create: 'List on eBay', revise: 'Update on eBay', relist: 'Relist on eBay' }[draft.kind], async () => {
      if (dirty) await save();
      showProblems([]);
      const many = content.variations?.items?.length;
      const price = many ? many + ' options' : money(content.price, account.currency);
      if (!window.confirm((draft.kind === 'revise' ? 'Update “' : 'List “') + content.title + '” on ' + account.name + ' now? ' + price + (adRate.value ? ', advert at ' + adRate.value + '% of each sale.' : ', no advert.'))) return;
      say('eBay is checking the listing and its pictures…');
      try { await finish(await server('list', { id, revision: draft.revision })); } finally { draft = { ...draft, ...(await rpc('listing_draft', { p_id: id }).catch(() => ({}))) }; }
    }, { class: 'hub-button primary' });

    // These need eBay, so the form opens first and they follow.
    Promise.allSettled([loadCategory(), policies ? null : server('policies', { store: account.id }).then(found => { policies = found; drawPolicies(); })]).then(outcome => { const failed = outcome.find(entry => entry.status === 'rejected'); if (failed) say(failed.reason.message, true); });

    return [
      el('div', { class: 'hub-head' }, el('div', {}, el('h1', {}, { create: 'New listing', revise: 'Edit listing', relist: 'Relist' }[draft.kind]), draft.source?.url && el('a', { class: 'hub-link', href: draft.source.url, target: '_blank', rel: 'noopener noreferrer' }, 'See the product on AliExpress')), el('div', { class: 'hub-row' }, el('button', { type: 'button', class: 'hub-button', onclick: () => { if (!dirty || window.confirm('Leave without saving?')) { dirty = false; close(); } } }, '← All drafts'))),
      problems,
      panel('Pictures', 'The first one is what buyers see in search. Hidden details are removed from all of them.', pictures, !locked && el('div', { class: 'hub-row' }, pictureLink, button('Add picture', () => { if (!/^https:\/\/\S+$/.test(pictureLink.value)) throw new Error('Paste an address that starts with https://.'); content.images.push(pictureLink.value.trim()); pictureLink.value = ''; touched(); drawPictures(); }))),
      panel('Title and description', null, field('Title', title, letters), field('Description', description, 'Check it: supplier text is often clumsy.')),
      panel('Category and item specifics', null, el('p', {}, 'Category: ', categoryName), el('div', { class: 'hub-row' }, categorySearch, findCategory), results, field('Condition', condition), el('h3', {}, 'Item specifics'), specifics,
        facts.size ? el('details', {}, el('summary', {}, 'What the supplier says (' + facts.size + ')'), table('Supplier details', ['Name', 'Value'], draft.source.facts.map(fact => [fact.name, fact.value]))) : null),
      panel('Price and stock', null, pricing, field('Ad rate (%)', adRate, 'Promoted Listings: eBay charges this share of the sale only when the advert leads to it. From 2%. Leave it empty for no advert.')),
      panel('Postage, returns and place', null, policyFields, el('div', { class: 'hub-grid' }, field('Item country (two letters)', input(content.location, 'country', { maxLength: 2, placeholder: 'GB', oninput: event => { event.target.value = event.target.value.toUpperCase(); content.location.country = event.target.value; touched(); } })), field('Town', input(content.location, 'city', { maxLength: 100 })), field('Postcode', input(content.location, 'postalCode', { maxLength: 12 }))),
        !locked && (window.hub.sampleMode || can('listings.templates', 'edit')) && el('label', { class: 'hub-check' }, remember, 'Use these policies, place and condition for every new listing in this account')),
      el('div', { class: 'hub-bar' }, !locked && button('Save draft', async () => { await save(); say('Draft saved.'); }), draft.status !== 'published' && list,
        draft.status === 'pending' && account.permissions.includes('approve') && button('Send back', async () => { const reason = window.prompt('What should be changed?'); if (reason) { await rpc('listing_decide', { p_id: id, p_revision: draft.revision, p_approve: false, p_reason: reason }); dirty = false; close(); } }),
        !locked && button('Delete draft', async () => { if (window.confirm('Delete this draft?')) { await rpc('listing_discard', { p_id: id }); dirty = false; close(); } }, { class: 'hub-button danger' }))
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
  const pager = (total, where, size, redraw) => total > size ? el('div', { class: 'hub-row pager' }, el('button', { type: 'button', class: 'hub-button', disabled: !where.offset, onclick: () => { where.offset -= size; redraw(); } }, '← Newer'), el('span', { class: 'hub-muted' }, (where.offset + 1) + ' to ' + Math.min(where.offset + size, total) + ' of ' + total), el('button', { type: 'button', class: 'hub-button', disabled: where.offset + size >= total, onclick: () => { where.offset += size; redraw(); } }, 'Older →')) : null;
  return { start, editor, listings, pager };
})();
