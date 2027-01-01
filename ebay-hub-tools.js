// Shared by the eBay Reports & Listing pages: elements, formats, charts, and calls to the database and the server function.
(() => {
  const access = window.siteAccess;
  const { icon, count, parcelLine } = window.hubMotion;

  function el(tag, properties = {}, ...children) {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(properties)) {
      if (value === undefined || value === null || value === false) continue;
      if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
      else if (name === 'class') element.className = value;
      else if (name in element && !name.startsWith('aria') && !['list', 'width', 'height', 'form'].includes(name)) element[name] = value;
      else element.setAttribute(name, value === true ? '' : value);
    }
    element.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
    return element;
  }
  const svg = (tag, attributes = {}, ...children) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
    element.append(...children);
    return element;
  };

  // ---------------------------------------------------------------- formats
  const formats = new Map();
  function money(value, currency = 'GBP', whole = false) {
    if (value === null || value === undefined || value === '') return '—';
    const key = currency + whole;
    if (!formats.has(key)) formats.set(key, new Intl.NumberFormat('en-GB', { style: 'currency', currency, ...(whole ? { maximumFractionDigits: 0 } : {}) }));
    return formats.get(key).format(Number(value));
  }
  const day = value => value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  function ago(value) {
    if (!value) return 'Never';
    const minutes = Math.round((Date.now() - Date.parse(value)) / 60000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return minutes + ' min ago';
    if (minutes < 1440) return Math.round(minutes / 60) + ' h ago';
    const days = Math.round(minutes / 1440);
    return days < 30 ? days + (days === 1 ? ' day ago' : ' days ago') : day(value);
  }
  const levels = { TOP_RATED: 'Top Rated', ABOVE_STANDARD: 'Above Standard', BELOW_STANDARD: 'Below Standard' };
  const rank = { BELOW_STANDARD: 1, ABOVE_STANDARD: 2, TOP_RATED: 3 };
  const markets = { EBAY_GB: 'United Kingdom', EBAY_US: 'United States', EBAY_DE: 'Germany', EBAY_AU: 'Australia', EBAY_CA: 'Canada', EBAY_FR: 'France', EBAY_IT: 'Italy', EBAY_ES: 'Spain', EBAY_IE: 'Ireland', EBAY_NL: 'Netherlands', EBAY_AT: 'Austria', EBAY_BE: 'Belgium', EBAY_CH: 'Switzerland', EBAY_PL: 'Poland' };
  const badge = (text, tone = '') => el('span', { class: 'hub-badge ' + tone }, text);
  const levelBadge = level => level ? badge(levels[level] ?? level, { TOP_RATED: 'info', ABOVE_STANDARD: 'good', BELOW_STANDARD: 'bad' }[level]) : el('span', { class: 'hub-muted' }, 'Not known yet');
  function change(now, before) {
    if (!Number(before)) return el('span', { class: 'hub-muted' }, '—');
    const percent = (now - before) / before * 100;
    return badge((percent > 0 ? '+' : '') + percent.toFixed(1) + '%', percent >= 0 ? 'good' : 'bad');
  }

  // ---------------------------------------------------------------- calls
  const missing = error => error?.code === 'PGRST202' || /could not find the function/i.test(error?.message ?? '');
  async function rpc(name, values = {}) {
    return access.rpc(name, values);
  }
  async function server(action, values = {}, timeout = 120000) {
    try {
      return await access.serverFunction('ebay-listings', { action, ...values }, timeout);
    } catch (error) {
      if (error.status) throw error;
      throw new Error(error.name === 'TimeoutError' ? 'This is taking longer than usual. Refresh in a minute to see whether it finished.' : 'The eBay server function did not answer. Check that ebay-listings has been deployed.');
    }
  }

  // The figures of the last visit in this tab are shown at once, and the new ones replace them when they arrive.
  const lastSeen = key => 'bizconnect-hub:' + access.current?.user?.id + ':' + key;
  const keep = (key, value) => { try { sessionStorage.setItem(lastSeen(key), JSON.stringify(value)); } catch {} return value; };
  const kept = key => { try { return JSON.parse(sessionStorage.getItem(lastSeen(key))); } catch { return null; } };
  // Nobody loses what they are typing because new figures arrived.
  const busy = () => dialog.open || document.activeElement?.matches('#hub-view input, #hub-view textarea, #hub-view select') || access.hasUnsavedWork();

  const toast = document.querySelector('#hub-toast');
  let toastTimer;
  function say(text, bad = false) {
    clearTimeout(toastTimer);
    toast.textContent = text;
    toast.classList.toggle('bad', bad);
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, bad ? 12000 : 5000);
  }
  // Runs a button's work once at a time and shows what went wrong.
  const run = work => async event => {
    const button = event?.currentTarget;
    if (event?.type === 'submit') event.preventDefault();
    const control = button?.tagName === 'FORM' ? button.querySelector('[type=submit]') : button;
    if (control?.disabled) return;
    if (control && 'disabled' in control) control.disabled = true;
    control?.setAttribute?.('aria-busy', 'true');
    try { await work(event, button); } catch (error) { say(error.message, true); } finally {
      if (control && 'disabled' in control) control.disabled = false;
      control?.removeAttribute?.('aria-busy');
    }
  };
  const button = (label, work, properties = {}) => el('button', { type: 'button', class: 'hub-button', onclick: run(work), ...properties }, label);

  // ---------------------------------------------------------------- dialogs, forms and tables
  const dialog = document.querySelector('#hub-dialog');
  dialog.addEventListener('click', event => { if (event.target === dialog && !dialog.querySelector('form')) dialog.close(); });
  function open(title, ...content) {
    dialog.replaceChildren(el('div', { class: 'hub-dialog-head' }, el('h2', { id: 'hub-dialog-title' }, title), el('button', { type: 'button', class: 'hub-button', 'aria-label': 'Close', onclick: () => dialog.close() }, icon('close'))), ...content.filter(Boolean));
    if (!dialog.open) dialog.showModal();
  }
  const field = (label, control, note) => el('label', { class: 'hub-field' }, el('span', {}, label), control, note && el('small', {}, note));
  const select = (options, value, properties = {}) => {
    const control = el('select', properties);
    options.forEach(([key, label]) => control.add(new Option(label, key)));
    control.value = value ?? options[0]?.[0] ?? '';
    return control;
  };
  function table(caption, headers, rows, emptyText = 'Nothing here yet.') {
    if (!rows.length) return el('p', { class: 'hub-empty' }, emptyText);
    return el('div', { class: 'hub-scroll', tabIndex: 0, role: 'region', 'aria-label': caption }, el('table', { class: 'hub-table' },
      el('caption', { class: 'visually-hidden' }, caption),
      el('thead', {}, el('tr', {}, headers.map(header => typeof header === 'string' ? el('th', { scope: 'col' }, header) : header))),
      el('tbody', {}, rows.map(row => row instanceof Element ? row : el('tr', {}, row.map(cell => cell instanceof HTMLTableCellElement ? cell : el('td', {}, cell)))))));
  }
  const panel = (title, note, ...content) => el('section', { class: 'hub-panel' }, title && el('div', { class: 'hub-panel-head' }, el('h2', {}, title), note instanceof Element ? note : note && el('p', {}, note)), ...content);
  const tile = (label, value, ...more) => el('div', { class: 'hub-tile' }, el('dt', {}, label), el('dd', {}, el('strong', {}, value), more));

  // ---------------------------------------------------------------- charts
  const isoDay = (from, back) => new Date(Date.parse(from + 'T12:00:00Z') - back * 86400000).toISOString().slice(0, 10);
  const lastDays = (days, today, count, back = 0) => Array.from({ length: count }, (_, index) => isoDay(today, back + count - 1 - index)).map(key => ({ key, value: Number(days?.[key] ?? 0) }));
  function sparkline(points) {
    const most = Math.max(...points.map(point => point.value), 1);
    const line = points.map((point, index) => (index / (points.length - 1) * 88 + 1).toFixed(1) + ',' + (23 - point.value / most * 21).toFixed(1)).join(' ');
    return svg('svg', { class: 'hub-spark', viewBox: '0 0 90 24', width: 90, height: 24, 'aria-hidden': 'true' }, svg('polyline', { points: line }));
  }
  const nice = value => {
    const unit = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
    return [1, 2, 2.5, 5, 10].map(step => step * unit).find(step => step >= value);
  };
  // One line for this period and a dashed one for the period before. Values show on hover, with the arrow keys, and in the table.
  function salesChart({ points, before, currency, names, label }) {
    const phone = innerWidth < 600; // Drawn at its real size on a phone, so that the labels stay readable.
    const wide = phone ? 340 : 760, tall = phone ? 210 : 250, left = 54, right = 12, top = 12, bottom = 28;
    const most = nice(Math.max(...points.map(point => point.value), ...before.map(point => point.value), 1) / 4) * 4;
    const x = index => left + index * (wide - left - right) / Math.max(points.length - 1, 1);
    const y = value => top + (1 - value / most) * (tall - top - bottom);
    const path = list => list.map((point, index) => (index ? 'L' : 'M') + x(index).toFixed(1) + ' ' + y(point.value).toFixed(1)).join('');
    const text = key => key.length === 7 ? new Date(key + '-15').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }) : new Date(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const drawing = svg('svg', { viewBox: `0 0 ${wide} ${tall}`, role: 'img', tabindex: 0, 'aria-label': label });
    for (let step = 0; step <= 4; step++) {
      const value = most / 4 * step;
      const mark = svg('text', { x: left - 8, y: y(value) + 4, 'text-anchor': 'end' });
      mark.textContent = money(value, currency, most >= 8);
      drawing.append(svg('line', { class: 'grid', x1: left, x2: wide - right, y1: y(value), y2: y(value) }), mark);
    }
    const every = Math.ceil(points.length / (phone ? 4 : 8));
    points.forEach((point, index) => {
      if ((points.length - 1 - index) % every) return;
      const mark = svg('text', { x: x(index), y: tall - 8, 'text-anchor': index === points.length - 1 ? 'end' : index ? 'middle' : 'start' });
      mark.textContent = text(point.key);
      drawing.append(mark);
    });
    drawing.append(svg('path', { class: 'area', d: path(points) + `L${x(points.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z` }), svg('path', { class: 'before', d: path(before) }), svg('path', { class: 'now', pathLength: 1, d: path(points) }));
    const cross = svg('line', { class: 'cross', y1: top, y2: tall - bottom, visibility: 'hidden' });
    const dot = svg('circle', { class: 'dot', r: 5, visibility: 'hidden' });
    drawing.append(cross, dot);
    const tip = el('div', { class: 'hub-tip', hidden: true });
    let at = points.length - 1;
    const show = index => {
      at = Math.max(0, Math.min(points.length - 1, index));
      cross.setAttribute('x1', x(at)); cross.setAttribute('x2', x(at));
      dot.setAttribute('cx', x(at)); dot.setAttribute('cy', y(points[at].value));
      cross.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
      tip.replaceChildren(el('b', {}, money(points[at].value, currency)), el('span', {}, text(points[at].key)), el('span', {}, money(before[at].value, currency) + ' on ' + text(before[at].key)));
      tip.hidden = false;
      tip.style.left = Math.min(82, Math.max(12, x(at) / wide * 100)) + '%';
    };
    const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
    drawing.addEventListener('pointermove', event => {
      const box = drawing.getBoundingClientRect();
      show(Math.round(((event.clientX - box.left) / box.width * wide - left) / (wide - left - right) * (points.length - 1)));
    });
    drawing.addEventListener('pointerleave', hide);
    drawing.addEventListener('focus', () => show(at));
    drawing.addEventListener('blur', hide);
    drawing.addEventListener('keydown', event => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (step) { event.preventDefault(); show(at + step); }
    });
    return el('div', { class: 'hub-chart' }, el('p', { class: 'hub-legend' }, el('span', { class: 'now' }, names[0]), el('span', { class: 'before' }, names[1])), el('div', { class: 'hub-plot' }, drawing, tip),
      el('details', {}, el('summary', {}, 'Show as a table'), table(label, ['Date', names[0], names[1]], points.map((point, index) => [text(point.key), money(point.value, currency), money(before[index].value, currency)]))));
  }

  // The chart with its period buttons. The previous period always has the same length.
  function chartPanel(title, accounts, today, currency, lead = null) {
    const days = {};
    accounts.forEach(account => Object.entries(account.sales.days ?? {}).forEach(([key, value]) => { days[key] = (days[key] ?? 0) + Number(value); }));
    const section = el('section', { class: 'hub-panel' });
    const draw = range => {
      let points, before, names;
      if (range === 'months') {
        const byMonth = {};
        Object.entries(days).forEach(([key, value]) => { byMonth[key.slice(0, 7)] = (byMonth[key.slice(0, 7)] ?? 0) + value; });
        const all = Array.from({ length: 12 }, (_, index) => { const date = new Date(today.slice(0, 7) + '-15T12:00:00Z'); date.setUTCMonth(date.getUTCMonth() - 11 + index); const key = date.toISOString().slice(0, 7); return { key, value: byMonth[key] ?? 0 }; });
        [before, points, names] = [all.slice(0, 6), all.slice(6), ['Last 6 months', 'Previous 6 months']];
      } else {
        const count = Number(range);
        [points, before, names] = [lastDays(days, today, count), lastDays(days, today, count, count), ['Last ' + count + ' days', 'Previous ' + count + ' days']];
      }
      const total = points.reduce((sum, point) => sum + point.value, 0);
      section.replaceChildren(...[el('div', { class: 'hub-panel-head' }, el('h2', {}, title), el('div', { class: 'hub-row' }, el('p', {}, money(total, currency) + ' in total, ' + money(total / points.length, currency) + (range === 'months' ? ' a month' : ' a day') + ' on average.'),
        el('div', { class: 'hub-segments', role: 'group', 'aria-label': 'Period' }, [['7', '7 days'], ['14', '14 days'], ['30', '30 days'], ['months', '6 months']].map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(key === range), onclick: () => { draw(key); section.querySelector('[aria-pressed=true]').focus(); } }, label))))),
      lead?.(), salesChart({ points, before, currency, names, label: title })].filter(Boolean));
    };
    draw('14');
    return section;
  }

  // ---------------------------------------------------------------- page frame
  function nav(links, current) {
    document.querySelector('#hub-nav').replaceChildren(...links.map(([key, label, address, count]) => el('a', { href: address, 'aria-current': key === current ? 'page' : null }, icon(key), label, count ? el('b', { class: 'hub-count' }, String(count)) : null)));
    // On a phone the links are one row that scrolls sideways.
    const row = document.querySelector('#hub-nav'), now = row.querySelector('[aria-current]');
    if (now && row.scrollWidth > row.clientWidth) row.scrollLeft = now.offsetLeft - row.offsetLeft - 16;
  }
  const page = (name, query = {}, section = '') => name + '?' + new URLSearchParams(query) + (section ? '#' + section : '');
  function side(...links) {
    document.querySelector('#hub-side').replaceChildren(...links, el('a', { class: 'hub-button', href: 'portal.html' }, icon('back'), 'All tools'), el('button', { type: 'button', class: 'hub-button', onclick: access.signOut }, icon('out'), 'Sign out'));
  }
  const view = document.querySelector('#hub-view');
  function problem(error) {
    const [title, text] = missing(error)
      ? ['The database part is not installed yet', 'A Super Admin can finish it on the Setup page.']
      : ['This page could not be loaded', error.message];
    view.replaceChildren(el('h1', {}, 'eBay Reports & Listing'), panel(title, null, el('p', {}, text), el('div', { class: 'hub-row' }, button('Try again', () => location.reload()))));
  }

  let unsaved = () => false;
  access.hasUnsavedWork = () => unsaved() || (dialog.open && Boolean(dialog.querySelector('form')));
  window.addEventListener('beforeunload', event => { if (unsaved()) event.preventDefault(); });
  window.hub = { keep, kept, busy, icon, count, parcelLine, el, money, day, ago, levels, rank, markets, badge, levelBadge, change, rpc, server, say, run, button, dialog, open, field, select, table, panel, tile, lastDays, isoDay, sparkline, chartPanel, nav, side, page, view, problem, missing,
    can: (...values) => access.can(...values), super: () => access.current?.user?.type === 'super_admin', downloadCSV: access.downloadCSV, guard: test => { unsaved = test; } };
})();
