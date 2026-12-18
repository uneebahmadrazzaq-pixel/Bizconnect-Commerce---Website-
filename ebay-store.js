(async () => {
  const team = window.storeTeam;
  await team?.ready;
  const storageKey = 'bizconnect-ebay-stores-v1';
  const countries = { uk: 'UK', usa: 'USA', germany: 'Germany', australia: 'Australia' };
  const marketplaces = { uk: 'EBAY_GB', usa: 'EBAY_US', germany: 'EBAY_DE', australia: 'EBAY_AU' };
  async function lookupEbayStore(filters) {
    const response = await fetch('https://crcqdkpaofrvkbfmdsls.supabase.co/functions/v1/research-nightly-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'ebay-store-lookup', ...filters }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || 'eBay store lookup is unavailable.');
      error.status = response.status;
      throw error;
    }
    return data;
  }
  const form = document.querySelector('#store-form');
  const list = document.querySelector('#store-records');

  function readStores() {
    if (team?.shared.connected) return team.shared.records.slice();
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

  function sellerFromLink(url) {
    return /^\/(?:usr|str)\/([A-Za-z0-9_.-]+)\/?$/i.exec(url?.pathname ?? '')?.[1] || '';
  }

  function joinedMonth(value) {
    const input = /^(\d{4}-(?:0[1-9]|1[0-2]))(?:-\d{2})?$/.exec(value ?? '');
    return input?.[1] ?? '';
  }

  function parseJoined(value) {
    const month = joinedMonth(value);
    if (month) return month;
    const match = /^([a-z]+)\s+(\d{4})$/i.exec(value.trim());
    if (!match) return '';
    const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const name = match[1].toLowerCase();
    const index = names.findIndex(entry => [entry.toLowerCase(), entry.slice(0, 3).toLowerCase()].includes(name));
    return index < 0 ? '' : match[2] + '-' + String(index + 1).padStart(2, '0');
  }

  function displayJoined(value) {
    const month = joinedMonth(value);
    return month ? new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(month + '-01T00:00:00Z')) : '';
  }

  function detailList(entries) {
    const fields = document.createElement('dl');
    for (const [label, value] of entries) {
      const part = document.createElement('div');
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = label;
      detail.append(value == null || value === '' ? '—' : typeof value === 'number' ? String(value) : value);
      part.append(term, detail);
      fields.append(part);
    }
    return fields;
  }

  function appendZikMetrics(container, record) {
    const periods = [30, 14, 7];
    const filled = value => value != null && String(value).trim() !== '';
    if (!periods.some(days => ['zikRate', 'zikSold', 'zikRevenue'].some(key => filled(record[key + days])))) return;
    const section = document.createElement('section');
    section.className = 'store-zik store-profile-zik';
    const heading = document.createElement('h2');
    heading.textContent = 'ZIK Analytics';
    const wrapper = document.createElement('div');
    wrapper.className = 'store-table-scroll';
    const table = document.createElement('table');
    table.className = 'store-table store-zik-table';
    table.setAttribute('aria-label', 'ZIK Analytics by reporting period');
    const headers = table.createTHead().insertRow();
    for (const label of ['Period', 'Sell-through rate', 'Items sold', 'Revenue']) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      headers.append(th);
    }
    const body = table.createTBody();
    const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
    const counts = new Map();
    for (const days of periods) {
      const row = body.insertRow();
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = 'Last ' + days + ' days';
      row.append(th);
      const [rate, sold, revenue] = ['zikRate', 'zikSold', 'zikRevenue'].map(key => record[key + days]);
      for (const [value, suffix] of [[rate, '%'], [sold, ''], [revenue, '']]) {
        row.insertCell().textContent = filled(value) && Number.isFinite(Number(value)) ? number.format(Number(value)) + suffix : '—';
      }
      if (filled(sold) && Number.isInteger(Number(sold)) && Number(sold) >= 0) counts.set(days, Number(sold));
    }
    wrapper.append(table);
    section.append(heading, wrapper);
    const comparisons = [
      { recent: 7, total: 14, older: 'Previous 7 days' },
      { recent: 14, total: 30, older: 'Previous 16 days' }
    ];
    const chart = document.createElement('div');
    chart.className = 'store-trend';
    const title = document.createElement('h3');
    title.textContent = 'Sales pace · items sold per day';
    chart.append(title);
    const notes = [];
    const valid = comparisons.flatMap(({ recent, total, older }) => {
      if (!counts.has(recent) || !counts.has(total)) return [];
      const current = counts.get(recent);
      const whole = counts.get(total);
      if (current > whole) {
        notes.push('The ' + recent + '-day total exceeds the ' + total + '-day total. Check those ZIK figures before comparing them.');
        return [];
      }
      return [{ recent, older, current, previous: whole - current, previousDays: total - recent }];
    });
    const max = Math.max(1, ...valid.flatMap(period => [period.current / period.recent, period.previous / period.previousDays]));
    for (const period of valid) {
      const { recent, older, current, previous, previousDays } = period;
      const direction = Math.sign(current * previousDays - previous * recent);
      const comparison = document.createElement('div');
      comparison.className = 'store-trend-comparison';
      const label = document.createElement('h4');
      const trend = direction > 0 ? 'Increasing' : direction < 0 ? 'Decreasing' : 'Steady';
      const change = previous === 0
        ? current === 0 ? '0%' : 'Started from zero sales'
        : new Intl.NumberFormat(undefined, { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2 })
          .format((current * previousDays - previous * recent) / (previous * recent));
      label.textContent = 'Last ' + recent + ' days · ' + trend + ' (' + change + ')';
      comparison.append(label);
      for (const [name, pace] of [['Last ' + recent + ' days', current / recent], [older, previous / previousDays]]) {
        const row = document.createElement('div');
        row.className = 'store-trend-row';
        const caption = document.createElement('span');
        caption.textContent = name;
        const track = document.createElement('span');
        track.className = 'store-trend-track';
        track.setAttribute('aria-hidden', 'true');
        const bar = document.createElement('span');
        bar.style.width = (pace / max * 100) + '%';
        track.append(bar);
        const value = document.createElement('strong');
        value.textContent = number.format(pace);
        row.append(caption, track, value);
        comparison.append(row);
      }
      chart.append(comparison);
    }
    if (!valid.length && !notes.length) notes.push('Enter items sold for two matching reporting periods to see a comparison.');
    for (const message of notes) {
      const note = document.createElement('p');
      note.className = 'portal-note';
      note.textContent = message;
      chart.append(note);
    }
    section.append(chart);
    container.append(section);
  }

  function ebayLink(value, label) {
    const url = storeURL(value);
    if (!url) return label;
    const link = document.createElement('a');
    link.href = url.href;
    link.textContent = label;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  function display(record) {
    const card = document.createElement('a');
    card.className = 'store-record store-summary-card';
    card.href = 'ebay-store-profile.html?id=' + encodeURIComponent(record.id);
    const heading = document.createElement('h2');
    heading.textContent = record.username || record.name;
    card.append(heading, detailList([
      ['Feedback score', record.reviews], ['Joined', displayJoined(record.joined)], ['Active listings', record.listings]
    ]));
    return card;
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
    const search = document.querySelector('#store-team-search');
    if (team?.shared.connected && search) {
      search.hidden = false;
      search.addEventListener('submit', async event => {
        event.preventDefault();
        const button = search.querySelector('button');
        const note = search.querySelector('[role=status]');
        const seller = search.elements.seller.value.trim();
        if (!/^[A-Za-z0-9_.-]{1,64}$/.test(seller)) {
          note.textContent = 'Enter an exact eBay seller username.';
          return;
        }
        const existing = readStores().find(record => record.username?.toLowerCase() === seller.toLowerCase());
        if (existing) {
          location.href = 'ebay-store-profile.html?id=' + encodeURIComponent(existing.id);
          return;
        }
        button.disabled = true;
        note.textContent = 'Looking up seller on eBay…';
        try {
          const country = list.dataset.country;
          const details = await lookupEbayStore({ seller, marketplace: marketplaces[country] });
          if (!details.username) throw new Error('eBay returned no matching seller. Verify the username.');
          const domains = { uk: 'co.uk', usa: 'com', germany: 'de', australia: 'com.au' };
          const record = { id: crypto.randomUUID(), country, name: details.username, username: details.username,
            link: 'https://www.ebay.' + domains[country] + '/usr/' + encodeURIComponent(details.username),
            reviews: details.feedbackScore, listings: details.listings,
            feedbackPercentage: details.feedbackPercentage, sellerType: details.sellerType };
          await team.save(record);
          location.href = 'ebay-store-profile.html?id=' + encodeURIComponent(record.id);
        } catch (error) {
          note.textContent = error.message;
          button.disabled = false;
        }
      });
    }
    render();
    window.addEventListener('pageshow', render);
    window.addEventListener('storage', event => { if (event.key === storageKey) render(); });
  }

  const profile = document.querySelector('#store-profile');
  if (profile) {
    const title = document.querySelector('#store-profile-title');
    const status = document.querySelector('#store-profile-status');
    const rows = document.querySelector('#store-listing-rows');
    const username = document.querySelector('#store-profile-username');
    const resolver = document.querySelector('#store-seller-resolution');
    let record;
    try {
      const id = new URLSearchParams(location.search).get('id');
      record = readStores().find(item => item?.id === id);
    } catch {}
    if (!record) {
      status.textContent = 'This store is unavailable in this browser.';
      resolver.hidden = true;
      document.querySelector('.store-listings').hidden = true;
      document.querySelector('.store-delivery-summary').hidden = true;
    } else {
      const seller = record.username || sellerFromLink(storeURL(record.link));
      const marketplace = marketplaces[record.country];
      const sellerForm = document.querySelector('#store-seller-form');
      const sellerStatus = document.querySelector('#store-seller-status');
      const verify = sellerForm.querySelector('[type=submit]');
      sellerForm.elements.usernameOverride.value = seller || '';
      resolver.open = Boolean(record.lookupFailed);
      sellerForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (verify.disabled) return;
        const override = sellerForm.elements.usernameOverride.value.trim();
        const link = sellerForm.elements.sellerListing.value.trim();
        const listing = storeURL(link);
        const item = /\/itm\/(?:[^/]+\/)?(\d{9,20})\/?$/i.exec(listing?.pathname ?? '')?.[1];
        if ((link && !item) || (!item && !/^[A-Za-z0-9_.-]{1,64}$/.test(override))) {
          sellerStatus.textContent = 'Enter the exact seller username or a valid active eBay listing link.';
          return;
        }
        if (!marketplace) {
          sellerStatus.textContent = 'Choose the store country in Edit store first.';
          return;
        }
        verify.disabled = true;
        sellerStatus.textContent = 'Verifying seller with eBay…';
        try {
          const verified = item ? await lookupEbayStore({ action: 'ebay-resolve-seller', item, marketplace }) : null;
          const candidate = verified?.username || override;
          const metrics = await lookupEbayStore({ seller: candidate, marketplace });
          if (!verified && !metrics.username) throw new Error('eBay returned no seller details. Try an active listing link.');
          const records = readStores();
          const index = records.findIndex(saved => saved?.id === record.id);
          if (index < 0) throw new Error('This store is no longer saved in this browser.');
          const updated = { ...records[index], username: metrics.username || candidate, lookupFailed: false };
          const feedback = metrics.feedbackScore ?? verified?.feedbackScore;
          const positive = metrics.feedbackPercentage ?? verified?.feedbackPercentage;
          const type = metrics.sellerType ?? verified?.sellerType;
          if (feedback != null) updated.reviews = String(feedback);
          if (positive != null) updated.feedbackPercentage = positive;
          if (type != null) updated.sellerType = type;
          if (metrics.listings != null) updated.listings = String(metrics.listings);
          if (team?.shared.connected) await team.save(updated);
          else localStorage.setItem(storageKey, JSON.stringify(records.map((saved, i) => i === index ? updated : saved)));
          location.reload();
        } catch (error) {
          sellerStatus.textContent = error.message;
          verify.disabled = false;
        }
      });
      const salesByItem = new Map();
      const trackedSales = new Map();
      const salesCoverage = document.querySelector('#store-sales-coverage');
      const salesCells = new Map();
      const salesFields = ['lifetime_sales', 'sales_7', 'sales_14', 'sales_30'];
      const csv = window.storeZikImport;
      const importForm = document.querySelector('#store-zik-import');
      const salesStatus = importForm.querySelector('[role=status]');
      const trackingDate = new Intl.DateTimeFormat('en-GB', {
        day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
      });
      const updateSales = (cells, id) => {
        const metrics = listingSales(id);
        const tracked = trackedSales.get(id);
        cells.forEach((cell, i) => {
          const field = salesFields[i];
          const value = metrics[field];
          const date = tracked?.[field.replace('sales_', 'available_')];
          cell.classList.toggle('store-sales-pending', value == null && marketplace === 'EBAY_GB');
          cell.classList.toggle('store-sales-date', value == null && Boolean(date) && marketplace === 'EBAY_GB');
          cell.textContent = value != null ? value.toLocaleString() :
            marketplace !== 'EBAY_GB' ? '—' :
            date ? trackingDate.format(new Date(date + 'T00:00:00Z')) :
            tracked?.lifetime_sales != null ? 'Awaiting snapshot' :
            tracked ? 'eBay count unavailable' : 'Awaiting first count';
        });
      };
      const salesStorageKey = 'bizconnect-zik-sales-v1:' + record.id;
      const readLocalSales = () => JSON.parse(localStorage.getItem(salesStorageKey) ?? '[]');
      function listingSales(id) {
        const imported = salesByItem.get(id);
        const tracked = trackedSales.get(id);
        return Object.fromEntries(salesFields.map(field => [field, tracked?.[field] ?? imported?.[field]]));
      }

      function renderSalesCoverage() {
        if (!salesCoverage) return;
        if (record.country === 'uk') {
          const available = [...trackedSales.values()].filter(item => item.lifetime_sales != null).length;
          salesCoverage.textContent = available + ' of ' + salesCells.size +
            ' listings have an eBay sold-count estimate. Dates show the earliest possible results in Pakistan time, subject to eBay providing a count that day.';
          return;
        }
        if (!salesByItem.size) {
          salesCoverage.textContent = 'No ZIK sales imported for this seller. Use Import listing sales above.';
          return;
        }
        const matched = [...salesCells.keys()].filter(id => salesByItem.has(id)).length;
        salesCoverage.textContent = matched
          ? matched + ' of ' + salesByItem.size + ' imported item IDs match the listings loaded so far. Blank cells have no imported value.'
          : 'None of the ' + salesByItem.size + ' imported item IDs match the listings loaded so far. Check the seller and include eBay item IDs or listing links in the CSV.';
      }

      async function refreshSales() {
        const sales = team?.shared.connected ? await team.readSales(record.id) : readLocalSales();
        salesByItem.clear();
        for (const item of sales) salesByItem.set(item.item_id, item);
        for (const [id, groups] of salesCells) {
          groups.forEach(cells => updateSales(cells, id));
        }
        renderSalesCoverage();
        salesStatus.textContent = sales.length ? sales.length + ' listing sales records loaded. Figures appear where item IDs match.' :
          'Import a ZIK CSV to populate the sales columns.';
      }

      importForm.hidden = false;
      refreshSales().catch(error => { salesStatus.textContent = error.message; });
      importForm.addEventListener('submit', async event => {
        event.preventDefault();
        const file = importForm.elements.file.files[0];
        if (!file) return;
        const button = importForm.querySelector('button');
        if (button.disabled) return;
        button.disabled = true;
        let imported = false;
        try {
          if (file.size > 4 * 1024 * 1024) throw new Error('Choose a CSV file smaller than 4 MB.');
          const entries = csv.read(await file.text());
          if (team?.shared.connected) {
            await team.importSales(record.id, entries);
          } else {
            const merged = new Map(readLocalSales().map(item => [item.item_id, item]));
            for (const item of entries) merged.set(item.item_id, { ...merged.get(item.item_id), ...item });
            localStorage.setItem(salesStorageKey, JSON.stringify([...merged.values()]));
          }
          imported = true;
          await refreshSales();
          salesStatus.textContent = entries.length + ' listing sales records imported. Figures appear where item IDs match.';
          importForm.reset();
        } catch (error) {
          salesStatus.textContent = (imported ? 'Import saved, but display could not refresh. ' : '') + error.message;
        } finally {
          button.disabled = false;
        }
      });
      let offset = 0;
      const variationJobs = new Map();
      const pendingVariations = [];
      let activeVariationRequests = 0;
      let lookupCooldown;
      const variationConcurrency = 4;
      const seen = new Set();
      let estimated = 0;
      let deliverySum = 0;
      const today = new Date().toISOString().slice(0, 10);
      const summary = document.querySelector('#store-delivery-average');
      const resume = document.querySelector('#store-delivery-resume');
      title.textContent = record.name || seller;
      username.textContent = seller ? 'Seller · ' + seller : '';
      const edit = document.createElement('a');
      edit.className = 'tool-link';
      edit.href = 'ebay-store.html?id=' + encodeURIComponent(record.id);
      edit.textContent = 'Edit store';
      const renderProfile = (data = {}) => {
        username.textContent = data.username || seller ? 'Seller · ' + (data.username || seller) : '';
        profile.replaceChildren(detailList([
          ['Feedback score', data.feedbackScore ?? record.reviews],
          ['Positive feedback', percentage(data.feedbackPercentage ?? record.feedbackPercentage)],
          ['Seller type', sellerType(data.sellerType ?? record.sellerType)],
          ['Joined date', displayJoined(record.joined)],
          ['Active listings', data.listings ?? record.listings],
          ['Country', countries[record.country]],
          ['Store link', ebayLink(record.link, 'Open eBay store')],
          ['Label', record.label], ['Shipping days', record.shipping],
          ['Sales in last 30 days', record.sales30], ['Sales in last 90 days', record.sales90]
        ]), edit);
        appendZikMetrics(profile, record);
      };
      function percentage(value) { return value == null || value === '' ? '' : value + '%'; }
      function sellerType(value) {
        return ({ BUSINESS: 'Business', INDIVIDUAL: 'Private' })[value] || '';
      }
      function money(price) { return price?.value == null ? '—' : [price.currency, price.value].filter(Boolean).join(' '); }
      function deliveryDays(item) {
        const latest = (item.deliveryTo || item.deliveryFrom)?.slice(0, 10);
        if (!latest) return null;
        const days = (Date.parse(latest) - Date.parse(today)) / 86400000;
        return Number.isInteger(days) && days >= 0 ? days : null;
      }
      function delivery(item) {
        const dates = [...new Set([item.deliveryFrom, item.deliveryTo].filter(Boolean).map(value => value.slice(0, 10)))];
        return dates.length ? dates.join(' to ') : '—';
      }
      function addListing(item) {
        const row = rows.insertRow();
        const listing = row.insertCell();
        const entry = document.createElement('div');
        entry.className = 'store-listing-title';
        try {
          const url = new URL(item.imageUrl);
          if (url.protocol === 'https:' && (url.hostname === 'ebayimg.com' || url.hostname.endsWith('.ebayimg.com'))) {
            const image = document.createElement('img');
            image.src = url.href;
            image.alt = '';
            image.width = 48;
            image.height = 48;
            image.loading = 'lazy';
            image.decoding = 'async';
            image.addEventListener('error', () => image.remove(), { once: true });
            entry.append(image);
          }
        } catch {}
        entry.append(ebayLink(item.url, item.title || 'eBay listing'));
        listing.append(entry);
        const days = deliveryDays(item);
        const estimate = row.insertCell();
        estimate.textContent = delivery(item);
        if (days != null && days < 5) {
          row.classList.add('store-fast-delivery');
          estimate.append(' · Under 5 days');
        }
        const price = row.insertCell();
        price.textContent = money(item.price);
        const variations = row.insertCell();
        const itemId = csv.itemId(item.id) || csv.itemId(item.url);
        const cells = salesFields.map(() => row.insertCell());
        updateSales(cells, itemId);
        if (itemId) {
          if (!salesCells.has(itemId)) salesCells.set(itemId, []);
          salesCells.get(itemId).push(cells);
        }
        if (!item.group) {
          variations.textContent = '—';
          return;
        }
        variations.textContent = 'Checking…';
        let job = variationJobs.get(item.group);
        if (!job) {
          job = { group: item.group, cells: [], done: false };
          variationJobs.set(item.group, job);
          pendingVariations.push(job);
        }
        const cell = { variations, price };
        if (job.done) renderVariation(cell, job.data);
        else job.cells.push(cell);
      }

      function waitForLookupLimit() {
        if (!lookupCooldown) {
          lookupCooldown = new Promise(resolve => setTimeout(resolve, 60000)).finally(() => {
            lookupCooldown = null;
          });
        }
        return lookupCooldown;
      }

      async function requestListings(filters, onWait) {
        if (lookupCooldown) {
          onWait();
          await lookupCooldown;
        }
        try {
          return await lookupEbayStore(filters);
        } catch (error) {
          if (error.status !== 429) throw error;
          onWait();
          await waitForLookupLimit();
          return lookupEbayStore(filters);
        }
      }

      function renderVariation({ variations, price }, data) {
        variations.textContent = data?.count ?? 'Unavailable';
        if (data?.min != null) price.textContent = money({ currency: data.currency, value: data.min }) +
          (data.max !== data.min ? ' to ' + money({ currency: data.currency, value: data.max }) : '');
      }

      function fillVariations() {
        while (activeVariationRequests < variationConcurrency && pendingVariations.length) {
          const job = pendingVariations.shift();
          activeVariationRequests++;
          requestListings({ action: 'ebay-store-variations', group: job.group, marketplace }, () => {
            job.cells.forEach(({ variations }) => { variations.textContent = 'Waiting for eBay…'; });
          }).then(data => {
            job.data = data;
          }).catch(() => {
            job.data = null;
          }).finally(() => {
            job.done = true;
            job.cells.forEach(cell => renderVariation(cell, job.data));
            job.cells.length = 0;
            activeVariationRequests--;
            renderSalesCoverage();
            fillVariations();
          });
        }
      }

      function renderDelivery(note = '') {
        const average = estimated ? (deliverySum / estimated).toFixed(1) + ' days' : 'No usable estimates yet';
        summary.textContent = average + ' · ' + estimated + ' of ' + seen.size +
          ' checked listings had estimates. Uses the latest estimated delivery date. ' + note;
      }

      async function loadAllListings() {
        if (!seller || !marketplace) {
          status.textContent = 'Edit the store to enter the exact eBay seller username and country.';
          summary.textContent = 'No delivery estimates available.';
          return;
        }
        resume.hidden = true;
        try {
          while (offset < 10000) {
            const data = await requestListings({ seller, marketplace, offset, scan: true }, () => {
              status.textContent = 'eBay’s lookup limit was reached. Loading will resume automatically.';
              renderDelivery('Waiting to continue…');
            });
            renderProfile(data);
            for (const item of data.items) {
              const key = item.id || item.url;
              if (key && seen.has(key)) continue;
              seen.add(key || Symbol());
              addListing(item);
              const days = deliveryDays(item);
              if (days == null) continue;
              estimated++;
              deliverySum += days;
            }
            offset += 200;
            const finished = data.items.length < 200 || offset >= Math.min(data.listings, 10000);
            renderDelivery(finished ? (data.listings > 10000 ? 'Reached eBay’s 10,000-result limit.' : '') : 'Still checking…');
            status.textContent = 'Showing ' + rows.children.length + ' of ' + data.listings + ' active listings.';
            fillVariations();
            if (finished) break;
          }
        } catch (error) {
          status.textContent = error.status === 422 ? error.message + ' Use Seller lookup help below to verify the seller.' : error.message;
          renderDelivery('Listing and delivery checks paused.');
          resume.hidden = error.status === 422;
          if (error.status === 422) resolver.open = true;
        }
      }

      renderProfile();
      resume.textContent = 'Retry listing and delivery check';
      resume.addEventListener('click', loadAllListings);
      if (marketplace === 'EBAY_GB') {
        const refreshTracking = async () => {
          const ids = [...salesCells.keys()];
          try {
            for (let offset = 0; offset < ids.length; offset += 200) {
              const { sales } = await lookupEbayStore({ action: 'ebay-uk-sales-read', ids: ids.slice(offset, offset + 200) });
              for (const item of sales) {
                trackedSales.set(item.item_id, item);
                salesCells.get(item.item_id)?.forEach(cells => updateSales(cells, item.item_id));
              }
            }
            renderSalesCoverage();
          } catch {
            if (salesCoverage) salesCoverage.textContent = 'Daily sales tracking is temporarily unavailable.';
          }
        };
        loadAllListings().then(refreshTracking);
        setInterval(refreshTracking, 60000);
      } else {
        loadAllListings();
      }
    }
  }

  if (form) {
    const params = new URLSearchParams(location.search);
    let id = params.get('id');
    let savedProfile = {};
    const status = document.querySelector('#store-status');
    const marketLink = document.querySelector('#store-market-link');
    const country = params.get('country');
    if (Object.hasOwn(countries, country)) form.elements.country.value = country;
    if (id) {
      try {
        const record = readStores().find(item => item?.id === id);
        if (!record) throw new Error('This store was not found in this browser.');
        savedProfile = record;
        for (const field of form.elements) {
          if (field.name) field.value = field.name === 'joined' ? displayJoined(record.joined) : (record[field.name] ?? '');
        }
      } catch (error) {
        status.textContent = error.message;
        form.querySelector('button[type="submit"]').disabled = true;
      }
    }

    const lookupStatus = document.querySelector('#store-lookup-status');
    const submit = form.querySelector('button[type="submit"]');
    const fields = form.querySelector('.store-fields');
    let saving = false;
    const joinedField = form.elements.joined;
    joinedField.addEventListener('input', () => joinedField.setCustomValidity(''));
    joinedField.addEventListener('blur', () => {
      const month = parseJoined(joinedField.value);
      if (month) joinedField.value = displayJoined(month);
    });

    form.elements.link.addEventListener('change', () => {
      const url = storeURL(form.elements.link.value);
      if (!url) return;
      const host = url.hostname;
      if (!form.elements.country.value) form.elements.country.value =
        host.endsWith('.co.uk') ? 'uk' : host.endsWith('.com.au') ? 'australia' : host.endsWith('.de') ? 'germany' : 'usa';
    });
    form.addEventListener('input', () => {
      form.elements.link.setCustomValidity('');
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (saving) return;
      status.textContent = '';
      const values = Object.fromEntries(new FormData(form));
      const month = parseJoined(values.joined);
      if (!month) {
        joinedField.setCustomValidity('Enter the joined month and year, for example Dec 2024.');
        joinedField.reportValidity();
        return;
      }
      values.joined = month === joinedMonth(savedProfile.joined) ? savedProfile.joined : month;
      const url = storeURL(values.link);
      if (!url) {
        form.elements.link.setCustomValidity('Enter a link on an eBay domain.');
        form.elements.link.reportValidity();
        return;
      }
      if (!Object.hasOwn(countries, values.country)) return;
      const originalURL = storeURL(savedProfile.link);
      const sameStore = originalURL?.hostname === url.hostname && originalURL.pathname === url.pathname;
      const seller = (sameStore && savedProfile.username) || sellerFromLink(url);
      values.name = (sameStore && savedProfile.name) || seller || url.hostname;
      let importNote;
      values.lookupFailed = false;
      if (!seller || !/^[A-Za-z0-9_.-]{1,64}$/.test(seller)) {
        importNote = 'Open View saved store to verify the seller under Seller lookup help.';
        values.lookupFailed = true;
      } else {
        saving = true;
        submit.disabled = true;
        fields.inert = true;
        lookupStatus.textContent = 'Importing store metrics from eBay…';
        try {
          const marketplace = marketplaces[values.country];
          const metrics = await lookupEbayStore({ seller, marketplace });
          values.username = metrics.username || seller;
          values.feedbackPercentage = metrics.feedbackPercentage;
          values.sellerType = metrics.sellerType;
          if (metrics.feedbackScore != null) values.reviews = String(metrics.feedbackScore);
          if (metrics.listings != null) values.listings = String(metrics.listings);
          importNote = metrics.feedbackScore == null
            ? 'eBay did not return a feedback score. Verify the username and marketplace.'
            : 'Imported eBay feedback score and active listings.';
        } catch (error) {
          values.lookupFailed = true;
          importNote = error.message + ' Open View saved store for Seller lookup help.';
        } finally {
          saving = false;
          submit.disabled = false;
          fields.inert = false;
        }
      }
      values.username ||= seller;
      lookupStatus.textContent = importNote;
      try {
        const records = readStores();
        if (id && !records.some(record => record?.id === id)) throw new Error('Store missing');
        const record = { ...savedProfile, ...values, id: id ?? crypto.randomUUID(), link: url.href };
        const index = records.findIndex(item => item?.id === record.id);
        if (index < 0) records.push(record);
        else records[index] = record;
        if (team?.shared.connected) {
          await team.save(record);
          team.shared.records = records;
        } else localStorage.setItem(storageKey, JSON.stringify(records));
        marketLink.href = 'ebay-store-profile.html?id=' + encodeURIComponent(record.id);
        marketLink.textContent = 'View saved store';
        marketLink.hidden = false;
        if (!id && !values.lookupFailed) form.reset();
        if (values.lookupFailed) {
          id = record.id;
        }
        if (id) savedProfile = record;
      } catch {
        status.textContent = team?.shared.connected ? 'Shared Store Data could not save the store.' : 'This browser could not save the store.';
      }
    });
  }
})();
