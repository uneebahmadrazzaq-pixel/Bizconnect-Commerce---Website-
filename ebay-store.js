(() => {
  const storageKey = 'bizconnect-ebay-stores-v1';
  const countries = { uk: 'UK', usa: 'USA', germany: 'Germany', australia: 'Australia' };
  const form = document.querySelector('#store-form');
  const list = document.querySelector('#store-records');

  function readStores() {
    const records = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(records)) throw new Error('Store records could not be read.');
    return records;
  }

  function storeURL(value) {
    try {
      const url = new URL(value);
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
        /^(?:[a-z0-9-]+\.)*ebay\.(?:com|co\.uk|de|com\.au)$/i.test(url.hostname)) return url;
    } catch {}
    return null;
  }

  function display(record) {
    const details = document.createElement('details');
    details.className = 'store-record';
    const summary = document.createElement('summary');
    for (const text of [record.name, record.label, record.joined ? 'Joined ' + record.joined : 'Joined date unavailable']) {
      const item = document.createElement('span');
      item.textContent = text;
      summary.append(item);
    }

    const fields = document.createElement('dl');
    const url = storeURL(record.link);
    const link = document.createElement('a');
    if (url) {
      link.href = url.href;
      link.textContent = 'Open eBay store ↗';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    for (const [label, value] of [
      ['Seller username', record.username],
      ['Store link', url ? link : 'Unavailable'],
      ['Country', countries[record.country]],
      ['Shipping days', record.shipping],
      ['Reviews / eBay Feedback Score', record.reviews],
      ['Total Active Listings', record.listings],
      ['Sales in Last 30 Days', record.sales30],
      ['Sales in Last 90 Days', record.sales90]
    ]) {
      const part = document.createElement('div');
      const term = document.createElement('dt');
      const data = document.createElement('dd');
      term.textContent = label;
      data.append(value || '—');
      part.append(term, data);
      fields.append(part);
    }
    const edit = document.createElement('a');
    edit.className = 'tool-link';
    edit.href = 'ebay-store.html?id=' + encodeURIComponent(record.id);
    edit.textContent = 'Edit store';
    details.append(summary, fields, edit);
    return details;
  }

  if (list) {
    function empty(message) {
      const note = document.createElement('p');
      note.className = 'store-empty';
      note.textContent = message;
      list.replaceChildren(note);
    }

    function render() {
      try {
        const records = readStores().filter(record => record?.country === list.dataset.country);
        list.replaceChildren(...records.map(display));
        if (!records.length) empty('No stores saved for ' + countries[list.dataset.country] + ' in this browser.');
      } catch {
        empty('Store records could not be read in this browser.');
      }
    }
    render();
    window.addEventListener('pageshow', render);
    window.addEventListener('storage', event => { if (event.key === storageKey) render(); });
  }

  if (form) {
    const params = new URLSearchParams(location.search);
    const id = params.get('id');
    const status = document.querySelector('#store-status');
    const marketLink = document.querySelector('#store-market-link');
    const country = params.get('country');
    if (Object.hasOwn(countries, country)) form.elements.country.value = country;
    if (id) {
      try {
        const record = readStores().find(item => item?.id === id);
        if (!record) throw new Error('This store was not found in this browser.');
        for (const key of ['name', 'username', 'link', 'shipping', 'reviews', 'listings', 'sales30', 'sales90', 'joined', 'country', 'label']) {
          form.elements[key].value = record[key] ?? '';
        }
      } catch (error) {
        status.textContent = error.message;
        form.querySelector('button[type="submit"]').disabled = true;
      }
    }

    const workspace = window.researchWorkspace;
    const lookupStatus = document.querySelector('#store-lookup-status');
    const marketplaces = { uk: 'EBAY_GB', usa: 'EBAY_US', germany: 'EBAY_DE', australia: 'EBAY_AU' };
    let timer;
    let lookupVersion = 0;

    function scheduleLookup() {
      clearTimeout(timer);
      const version = ++lookupVersion;
      if (!workspace.connected()) return;
      const seller = form.elements.username.value.trim();
      const marketplace = marketplaces[form.elements.country.value];
      if (!/^[A-Za-z0-9_.-]{1,64}$/.test(seller) || !storeURL(form.elements.link.value) || !marketplace) {
        lookupStatus.textContent = 'Enter the seller username, an eBay store link, and the country to look up store metrics.';
        return;
      }
      lookupStatus.textContent = 'Looking up store metrics on eBay…';
      timer = setTimeout(async () => {
        const original = { reviews: form.elements.reviews.value, listings: form.elements.listings.value };
        try {
          const metrics = await workspace.lookupEbayStore({ seller, marketplace });
          if (version !== lookupVersion) return;
          for (const [name, value] of [['reviews', metrics.feedbackScore], ['listings', metrics.listings]]) {
            if (value != null && form.elements[name].value === original[name]) form.elements[name].value = value;
          }
          lookupStatus.textContent = metrics.feedbackScore == null
            ? 'eBay returned no feedback score for this seller in the selected country.'
            : 'eBay feedback score and active listings retrieved.';
        } catch (error) {
          if (version === lookupVersion) lookupStatus.textContent = error.message;
        }
      }, 500);
    }

    workspace.attach(document.querySelector('#store-lookup-unlock'), scheduleLookup);
    for (const name of ['username', 'link', 'country']) form.elements[name].addEventListener('input', scheduleLookup);

    form.addEventListener('input', () => {
      form.elements.link.setCustomValidity('');
      form.elements.name.setCustomValidity('');
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      values.name = values.name.trim();
      const url = storeURL(values.link);
      if (!values.name) {
        form.elements.name.setCustomValidity('Enter a store name.');
        form.elements.name.reportValidity();
        return;
      }
      if (!url) {
        form.elements.link.setCustomValidity('Enter a link on an eBay domain.');
        form.elements.link.reportValidity();
        return;
      }
      if (!Object.hasOwn(countries, values.country)) return;
      try {
        const records = readStores();
        if (id && !records.some(record => record?.id === id)) throw new Error('Store missing');
        const record = { ...values, id: id ?? crypto.randomUUID(), link: url.href };
        const index = records.findIndex(item => item?.id === record.id);
        if (index < 0) records.push(record);
        else records[index] = record;
        localStorage.setItem(storageKey, JSON.stringify(records));
        status.textContent = 'Store saved in this browser.';
        marketLink.href = 'ebay-store-data-' + record.country + '.html';
        marketLink.hidden = false;
        if (!id) {
          form.reset();
          scheduleLookup();
        }
      } catch {
        status.textContent = 'This browser could not save the store.';
      }
    });
  }
})();
