// Shared by every team page. It signs people in, hides what they cannot use, and keeps that up to date.
// This is only the visible half: the database rules in access-control.sql make the real decision on every request.
//
// <html data-access-page="research.hunting">   page needs "view" on this resource ("" = any active team member)
// data-access="research.hunting:add"           element is removed unless one of the listed permissions is held
// <script type="text/access" src="...">        runs only after access is confirmed
(() => {
  const root = document.documentElement;
  const project = 'https://crcqdkpaofrvkbfmdsls.supabase.co';
  const client = window.supabase?.createClient(project, 'sb_publishable_FaiUGnKhvZThMSlzoQLqfQ_Nm_OTIyH', {
    auth: { storageKey: 'bizconnect-store-team-auth' }
  });
  const productCache = 'bizconnect-product-hunting-v1:';
  let access = null;
  let typed = false;
  let people;

  const can = (resource, action = 'view') =>
    Boolean(access?.resources.some(entry => entry.key === resource && entry.actions.includes(action)));
  const canAny = list => list.trim().split(/\s+/).some(entry => can(...entry.split(':')));

  async function rpc(name, values) {
    const { data, error } = await client.rpc(name, values);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    return data;
  }

  async function serverFunction(name, body, timeout = 20000) {
    const { data } = await client.auth.getSession();
    const response = await fetch(project + '/functions/v1/' + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, session: data.session?.access_token }),
      signal: AbortSignal.timeout(timeout)
    });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error || 'The request could not be completed.'), { status: response.status });
    return result;
  }

  async function load() {
    if (!client) throw new Error('The sign-in service could not be loaded.');
    const { data: { session }, error } = await client.auth.getSession();
    if (error) throw error;
    return session ? rpc('my_access') : null;
  }

  // One page can show several areas, chosen by a URL parameter: data-access-map="stage product:research.hunting ..."
  function pageResource() {
    if (!root.dataset.accessMap) return root.dataset.accessPage;
    const [parameter, ...pairs] = root.dataset.accessMap.split(/\s+/);
    const options = new Map(pairs.map(pair => pair.split(':')));
    return options.get(new URLSearchParams(location.search).get(parameter)) ?? options.values().next().value;
  }

  function destination() {
    if (!access || access.user?.status !== 'active') {
      const page = location.pathname.split('/').pop() + location.search;
      return 'team-access.html' + (access ? '?as=member' : '?next=' + encodeURIComponent(page));
    }
    const resource = pageResource();
    return resource && !can(resource) ? 'portal.html?denied=1' : null;
  }

  function showProblem(message) {
    const note = document.createElement('main');
    note.className = 'access-problem';
    const text = document.createElement('p');
    text.textContent = message;
    const link = document.createElement('a');
    link.href = 'team-access.html';
    link.textContent = 'Go to Team access';
    note.append(text, link);
    document.body.replaceChildren(note);
    root.dataset.accessReady = '';
  }

  function showNotice() {
    if (document.querySelector('.access-notice')) return;
    const notice = document.createElement('div');
    notice.className = 'access-notice';
    notice.setAttribute('role', 'status');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Reload page';
    button.addEventListener('click', () => location.reload());
    notice.append('Your access was updated. Finish what you are typing, then reload.', button);
    document.body.append(notice);
  }

  // Keep only drafts that never reached the server. Saved products are loaded again when needed.
  function trimProductCache() {
    const key = productCache + access?.user?.id;
    try {
      const drafts = JSON.parse(localStorage.getItem(key) ?? '[]').filter(record => record.workspacePending);
      if (drafts.length) localStorage.setItem(key, JSON.stringify(drafts));
      else localStorage.removeItem(key);
    } catch {}
  }

  async function start() {
    const guarded = 'accessPage' in root.dataset || 'accessMap' in root.dataset;
    try {
      access = await load();
    } catch (error) {
      if (guarded) showProblem('Your access could not be checked. Check your connection and refresh the page.');
      throw error;
    }
    if (access && !can('research')) trimProductCache();
    if (!guarded) return access;
    const elsewhere = destination();
    if (elsewhere) {
      location.replace(elsewhere);
      return new Promise(() => {});
    }
    document.querySelectorAll('[data-access]').forEach(element => {
      if (!canAny(element.dataset.access)) element.remove();
    });
    document.querySelectorAll('[data-signout]').forEach(button => button.addEventListener('click', signOut));
    root.dataset.accessReady = '';
    for (const placeholder of document.querySelectorAll('script[type="text/access"]')) {
      const script = document.createElement('script');
      script.src = placeholder.getAttribute('src');
      script.async = false;
      placeholder.replaceWith(script);
    }
    document.addEventListener('input', event => { if (event.target.closest('form')) typed = true; });
    window.addEventListener('focus', refresh);
    setInterval(refresh, 60000);
    return access;
  }

  let refreshing = false;
  async function refresh() {
    if (refreshing || document.hidden) return;
    refreshing = true;
    try {
      const previous = JSON.stringify(access);
      const latest = await load();
      if (JSON.stringify(latest) === previous) return;
      access = latest;
      const elsewhere = destination();
      if (elsewhere) {
        delete root.dataset.accessReady;
        location.replace(elsewhere);
      } else if (window.siteAccess.hasUnsavedWork()) {
        showNotice();
      } else {
        location.reload();
      }
    } catch {
      // Keep the page as it is. The server still checks every request.
    } finally {
      refreshing = false;
    }
  }

  async function signOut() {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) return;
    trimProductCache();
    location.href = 'team-access.html';
  }

  // Dropdown that hands a product, store or eBay account to a team member.
  function assignControl(type, id, current, onError, onAssigned = () => {}) {
    const select = document.createElement('select');
    select.className = 'access-assign';
    select.setAttribute('aria-label', 'Assigned to');
    select.add(new Option('Unassigned', ''));
    people ??= rpc('assignable_users');
    people.then(list => {
      list.forEach(person => select.add(new Option(person.name, person.id)));
      select.value = current ?? '';
    }).catch(onError);
    select.addEventListener('change', async () => {
      select.disabled = true;
      try {
        await rpc('assign_record', { p_type: type, p_id: id, p_user: select.value || null });
        current = select.value || null;
        onAssigned(current);
      } catch (error) {
        select.value = current ?? '';
        onError(error);
      } finally {
        select.disabled = false;
      }
    });
    return select;
  }

  function downloadCSV(name, rows) {
    // A leading apostrophe stops spreadsheets from running text as a formula.
    const cell = value => {
      const text = String(value ?? '');
      return '"' + (/^[=+@\t\r]|^-(?![\d.,]+\s?%?$)/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
    };
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  window.siteAccess = {
    client, can, canAny, rpc, serverFunction, signOut, assignControl, downloadCSV, productCache,
    hasUnsavedWork: () => typed,
    get current() { return access; },
    ready: start()
  };
  window.siteAccess.ready.catch(console.error);
})();
