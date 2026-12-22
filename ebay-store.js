(async () => {
  const team = window.storeTeam;
  const { can, canAny, assignControl, serverFunction } = window.siteAccess;
  await team?.ready;
  const countries = { uk: 'UK', usa: 'USA', germany: 'Germany', australia: 'Australia' };
  const marketplaces = { uk: 'EBAY_GB', usa: 'EBAY_US', germany: 'EBAY_DE', australia: 'EBAY_AU' };
  const lookupEbayStore = filters => serverFunction('research-nightly-sync', { action: 'ebay-store-lookup', ...filters }, 15000);
  const form = document.querySelector('#store-form');
  const list = document.querySelector('#store-records');

  function readStores() {
    if (team?.shared.connected) return team.shared.records.slice();
    throw new Error('Team stores could not be loaded. Refresh the page to try again.');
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
    const chart = document.createElement('div');
    chart.className = 'store-trend';
    const title = document.createElement('h3');
    title.textContent = 'Items sold by period';
    const explanation = document.createElement('p');
    explanation.className = 'portal-note';
    explanation.textContent = 'These periods overlap. Bars show total items sold on the same scale. Trend percentages compare average items sold per day.';
    const cards = document.createElement('div');
    cards.className = 'store-trend-cards';
    const max = Math.max(1, ...counts.values());
    const percent = new Intl.NumberFormat(undefined, {
      style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1
    });
    for (const days of periods) {
      const card = document.createElement('div');
      card.className = 'store-trend-comparison';
      const label = document.createElement('h4');
      label.textContent = 'Last ' + days + ' days';
      const total = document.createElement('strong');
      total.className = 'store-trend-total';
      const sold = counts.get(days);
      total.textContent = sold == null ? 'No sales figure' : number.format(sold) + ' sold';
      card.append(label, total);
      if (sold != null) {
        const track = document.createElement('div');
        track.className = 'store-trend-track';
        track.setAttribute('aria-hidden', 'true');
        const bar = document.createElement('span');
        bar.style.width = (sold / max * 100) + '%';
        track.append(bar);
        card.append(track);
      }
      const detail = document.createElement('p');
      detail.className = 'portal-note';
      const longer = days === 7 ? 14 : days === 14 ? 30 : null;
      const combined = counts.get(longer);
      if (sold == null) {
        detail.textContent = 'Add items sold in Edit store.';
      } else if (longer == null) {
        detail.textContent = number.format(sold / days) + ' per day. A prior 30-day total is needed to show change.';
      } else if (combined == null) {
        detail.textContent = 'Add the ' + longer + '-day total to compare sales pace.';
      } else if (sold > combined) {
        detail.textContent = 'Check the totals: ' + days + '-day sales exceed ' + longer + '-day sales.';
      } else {
        const previousDays = longer - days;
        const currentPace = sold / days;
        const previousPace = (combined - sold) / previousDays;
        const change = previousPace ? percent.format(currentPace / previousPace - 1) :
          currentPace ? 'Up from zero' : '0%';
        const changeLabel = document.createElement('strong');
        changeLabel.textContent = change;
        detail.append(changeLabel, ' vs previous ' + previousDays + ' days. ' +
          number.format(currentPace) + ' vs ' + number.format(previousPace) + ' per day.');
      }
      card.append(detail);
      cards.append(card);
    }
    chart.append(title, explanation, cards);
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
    const action = document.createElement('span');
    action.className = 'store-summary-action';
    action.setAttribute('aria-hidden', 'true');
    action.textContent = 'View store →';
    card.append(action);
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
        if (!records.length) empty('No ' + countries[list.dataset.country] + ' stores to show.');
      } catch (error) {
        empty(error.message);
      }
    }
    const search = document.querySelector('#store-team-search');
    if (team?.shared.connected && search && can('stores.' + list.dataset.country, 'add')) {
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
    window.addEventListener('store-team-updated', render);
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
      status.textContent = 'This store is not available to you.';
      resolver.hidden = true;
      document.querySelector('.store-listings').hidden = true;
    } else {
      const seller = record.username || sellerFromLink(storeURL(record.link));
      const marketplace = marketplaces[record.country];
      const sellerForm = document.querySelector('#store-seller-form');
      const sellerStatus = document.querySelector('#store-seller-status');
      const verify = sellerForm.querySelector('[type=submit]');
      sellerForm.elements.usernameOverride.value = seller || '';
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
          if (index < 0) throw new Error('This store is no longer saved.');
          const updated = { ...records[index], username: metrics.username || candidate, lookupFailed: false };
          const feedback = metrics.feedbackScore ?? verified?.feedbackScore;
          const positive = metrics.feedbackPercentage ?? verified?.feedbackPercentage;
          const type = metrics.sellerType ?? verified?.sellerType;
          if (feedback != null) updated.reviews = String(feedback);
          if (positive != null) updated.feedbackPercentage = positive;
          if (type != null) updated.sellerType = type;
          if (metrics.listings != null) updated.listings = String(metrics.listings);
          await team.save(updated);
          location.reload();
        } catch (error) {
          sellerStatus.textContent = error.message;
          verify.disabled = false;
        }
      });
      const trackedSales = new Map();
      const salesCoverage = document.querySelector('#store-sales-coverage');
      const salesCells = new Map();
      const updateSales = (cell, id) => {
        const tracked = trackedSales.get(id);
        const value = tracked?.lifetime_sales;
        cell.classList.toggle('store-sales-pending', value == null && marketplace === 'EBAY_GB');
        cell.textContent = value?.toLocaleString() ??
          (marketplace !== 'EBAY_GB' ? '—' : tracked ? 'eBay count unavailable' : 'Checking eBay…');
      };
      function renderSalesCoverage() {
        if (!salesCoverage || marketplace !== 'EBAY_GB') return;
        const available = [...trackedSales.values()].filter(item => item.lifetime_sales != null).length;
        salesCoverage.textContent = available + ' of ' + salesCells.size +
          ' listings have an eBay sold-count estimate.';
      }

      let offset = 0;
      const variationJobs = new Map();
      const pendingVariations = [];
      let activeVariationRequests = 0;
      let listingsLoading = false;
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
      edit.classList.add('tool-link-primary', 'store-profile-edit');
      edit.textContent = 'Edit store';
      const resource = 'stores.' + record.country;
      const controls = document.createElement('div');
      controls.className = 'access-actions';
      if (can(resource, 'edit')) controls.append(edit);
      if (can(resource, 'assign')) controls.append(assignControl('stores', record.id, record.assignedTo, error => { status.textContent = error.message; }));
      if (can(resource, 'delete')) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'tool-link';
        remove.textContent = 'Delete store';
        remove.addEventListener('click', async () => {
          if (!window.confirm('Delete ' + (record.name || seller) + ' and its imported sales figures?')) return;
          remove.disabled = true;
          try {
            await team.remove(record.id);
            location.replace('ebay-store-data-' + record.country + '.html');
          } catch (error) {
            status.textContent = error.message;
            remove.disabled = false;
          }
        });
        controls.append(remove);
      }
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
          ['Label', record.label]
        ]), controls);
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
        const itemId = /^v1\|(\d{9,20})\|\d+$/.exec(item.id)?.[1] || /\/itm\/(?:[^/]+\/)?(\d{9,20})(?:[/?#]|$)/.exec(item.url)?.[1];
        const soldCell = row.insertCell();
        updateSales(soldCell, itemId);
        if (itemId) {
          if (!salesCells.has(itemId)) salesCells.set(itemId, []);
          salesCells.get(itemId).push(soldCell);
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
          const untilNextMinute = 60000 - Date.now() % 60000 + 1000;
          lookupCooldown = new Promise(resolve => setTimeout(resolve, untilNextMinute)).finally(() => {
            lookupCooldown = null;
          });
        }
        return lookupCooldown;
      }

      async function requestListings(filters, onWait) {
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
        while (!listingsLoading && activeVariationRequests < variationConcurrency && pendingVariations.length) {
          const job = pendingVariations.shift();
          activeVariationRequests++;
          (async () => {
            if (lookupCooldown) await lookupCooldown;
            return requestListings({ action: 'ebay-store-variations', group: job.group, marketplace }, () => {
              job.cells.forEach(({ variations }) => { variations.textContent = 'Waiting for eBay…'; });
            });
          })().then(data => {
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

      function renderDelivery(fallback = 'Unavailable') {
        summary.textContent = estimated ? (deliverySum / estimated).toFixed(1) + ' days' : fallback;
      }

      async function loadAllListings() {
        if (listingsLoading) return;
        const showSellerLookup = () => {
          if (!can('stores.' + record.country, 'edit')) return;
          resolver.hidden = false;
          resolver.open = true;
        };
        if (!seller || !marketplace) {
          status.textContent = 'Edit the store to enter the exact eBay seller username and country.';
          renderDelivery();
          if (marketplace) showSellerLookup();
          return;
        }
        resume.hidden = true;
        listingsLoading = true;
        try {
          while (offset < 10000) {
            const data = await requestListings({ seller, marketplace, offset, scan: true }, () => {
              status.textContent = 'eBay’s lookup limit was reached. Loading will resume automatically.';
              renderDelivery('Waiting…');
            });
            renderProfile(data);
            if (offset === 0) {
              if (data.username || data.items.length) resolver.hidden = true;
              else showSellerLookup();
            }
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
            renderDelivery(finished ? 'Unavailable' : 'Checking…');
            status.textContent = 'Showing ' + rows.children.length + ' of ' + data.listings + ' active listings.' +
              (finished && data.listings > 10000 ? ' Reached eBay’s 10,000-result limit.' : '');
            if (finished) break;
          }
        } catch (error) {
          if (offset === 0 && error.status !== 401) showSellerLookup();
          status.textContent = error.status === 422 && offset === 0
            ? error.message + ' Use Seller lookup help below to verify the seller.'
            : error.message;
          renderDelivery('Paused');
          resume.hidden = error.status === 422;
        } finally {
          listingsLoading = false;
          fillVariations();
        }
      }

      renderProfile();
      resume.addEventListener('click', loadAllListings);
      if (marketplace === 'EBAY_GB') {
        let refreshingCounts = false;
        const refreshTracking = async () => {
          if (refreshingCounts || document.hidden) return;
          const ids = [...salesCells.keys()].filter(id => !trackedSales.has(id));
          if (!ids.length) return;
          refreshingCounts = true;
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
            if (salesCoverage) salesCoverage.textContent = 'Could not refresh eBay sold counts. Retrying automatically.';
          } finally {
            refreshingCounts = false;
          }
        };
        loadAllListings().then(refreshTracking);
        setInterval(refreshTracking, 10000);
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
    for (const option of [...form.elements.country.options]) {
      if (option.value && !can('stores.' + option.value, id ? 'edit' : 'add')) option.remove();
    }
    if (!id && !canAny(Object.keys(countries).map(key => 'stores.' + key + ':add').join(' '))) {
      status.textContent = 'You do not have permission to add stores.';
      form.querySelector('button[type="submit"]').disabled = true;
    }
    if (id) {
      try {
        const record = readStores().find(item => item?.id === id);
        if (!record) throw new Error('This store is not available to you.');
        if (!can('stores.' + record.country, 'edit')) throw new Error('You do not have permission to edit this store.');
        savedProfile = record;
        for (const field of form.elements) {
          if (field.name) field.value = field.name === 'joined' ? displayJoined(record.joined) : (record[field.name] ?? '');
        }
      } catch (error) {
        status.textContent = error.message;
        form.querySelector('button[type="submit"]').disabled = true;
      }
    }

    if (!id && Object.hasOwn(countries, country) && can('stores.' + country, 'add')) form.elements.country.value = country;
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
      if (!team?.shared.connected) {
        const link = document.createElement('a');
        link.href = 'team-access.html';
        link.className = 'text-link';
        link.textContent = 'Sign in through Team access';
        status.replaceChildren(link, ' to save stores to the team workspace.');
        return;
      }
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
        await team.save(record);
        team.shared.records = records;
        status.textContent = 'Saved to Team Store Data.';
        marketLink.href = 'ebay-store-profile.html?id=' + encodeURIComponent(record.id);
        marketLink.textContent = 'View saved store';
        marketLink.hidden = false;
        if (!id && !values.lookupFailed) form.reset();
        if (values.lookupFailed) {
          id = record.id;
        }
        if (id) savedProfile = record;
      } catch (error) {
        status.textContent = 'The store could not be saved. ' + error.message;
      }
    });
  }
})();
