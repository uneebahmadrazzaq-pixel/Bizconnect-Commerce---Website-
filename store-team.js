(() => {
  const client = window.supabase?.createClient('https://crcqdkpaofrvkbfmdsls.supabase.co', 'sb_publishable_FaiUGnKhvZThMSlzoQLqfQ_Nm_OTIyH', {
    auth: { storageKey: 'bizconnect-store-team-auth' }
  });
  const host = document.querySelector('#store-team-access');
  const localKey = 'bizconnect-ebay-stores-v1';
  const fail = error => { if (error) throw error; };
  const shared = { connected: false, records: [] };

  async function pageRows(query) {
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await query().range(offset, offset + 499);
      fail(error);
      rows.push(...data);
      if (data.length < 500) return rows;
    }
  }

  function localRecords() {
    const saved = JSON.parse(localStorage.getItem(localKey) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  }

  async function save(record) {
    const { error } = await client.from('team_stores').upsert({ id: record.id, country: record.country, data: record });
    fail(error);
  }

  async function accessToken() {
    const { data } = await client.auth.getSession();
    return data.session?.access_token;
  }

  async function readSales(id) {
    return pageRows(() => client.from('team_listing_sales').select('item_id,lifetime_sales,sales_7,sales_14,sales_30,imported_at').eq('store_id', id).order('item_id'));
  }

  async function importSales(storeId, rows) {
    const { data, error } = await client.rpc('import_team_listing_sales', { p_store: storeId, p_rows: rows });
    fail(error);
    return data;
  }

  async function setupAdmin() {
    const panel = document.querySelector('#team-admin-panel');
    if (!panel) return;
    const { data: isAdmin, error } = await client.rpc('is_store_team_admin');
    if (error || !isAdmin) return;
    const list = panel.querySelector('ul');
    const status = panel.querySelector('[role=status]');
    const refresh = panel.querySelector('[data-admin-refresh]');
    const labels = { admin: 'Admin', approved: 'Approved', pending: 'Pending', rejected: 'Rejected', removed: 'Access removed' };
    let busy = false;

    async function load() {
      const accounts = await pageRows(() => client.rpc('list_store_team_accounts'));
      list.replaceChildren(...accounts.map(account => {
        const row = document.createElement('li');
        const identity = document.createElement('div');
        identity.className = 'team-admin-account';
        const email = document.createElement('strong');
        email.textContent = account.email;
        const state = document.createElement('span');
        state.textContent = labels[account.status] + (account.confirmed ? '' : ' · Email unconfirmed');
        identity.append(email, state);
        row.append(identity);
        const options = account.status === 'approved' ? [['remove', 'Remove access']] : [];
        if (account.status !== 'admin' && account.status !== 'approved') {
          if (account.confirmed) options.push(['approve', 'Approve']);
          if (account.status === 'pending') options.push(['reject', 'Reject']);
        }
        for (const [action, text] of options) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tool-link' + (action === 'approve' ? ' tool-link-primary' : '');
          button.textContent = text;
          button.setAttribute('aria-label', text + ' for ' + account.email);
          button.addEventListener('click', () => update(account.user_id, action));
          row.append(button);
        }
        return row;
      }));
    }

    async function update(userId, action) {
      if (busy) return;
      busy = true;
      panel.querySelectorAll('button').forEach(button => { button.disabled = true; });
      status.textContent = '';
      try {
        if (userId) {
          const { error } = await client.rpc('set_store_team_access', { p_user: userId, p_action: action });
          fail(error);
          status.textContent = { approve: 'Team access approved.', reject: 'Sign-up rejected.', remove: 'Team access removed.' }[action];
        }
        await load();
      } catch (error) {
        status.textContent += (status.textContent ? ' ' : '') + error.message;
      } finally {
        busy = false;
        panel.querySelectorAll('button').forEach(button => { button.disabled = false; });
      }
    }

    refresh.addEventListener('click', () => update());
    panel.addEventListener('toggle', () => { if (panel.open) update(); });
    panel.hidden = false;
  }

  async function setup() {
    const form = host?.querySelector('form');
    const actions = host?.querySelector('.store-actions');
    const status = host?.querySelector('[role=status]');
    const setStatus = message => { if (status) status.textContent = message; };
    if (!client) {
      if (form) form.hidden = true;
      setStatus('Team connection unavailable. Browser records are still accessible.');
      return;
    }
    const accountForm = host?.querySelector('[data-account-form]');
    const accessUrl = new URL('team-access.html', location.href);
    const requestedMode = new URLSearchParams(location.search).get('mode');
    let mode = ['signup', 'forgot', 'reset'].includes(requestedMode) ? requestedMode : null;
    const accountSubmit = accountForm?.querySelector('button[type=submit]');
    function showAccountForm() {
      const [title, description, action] = {
        signup: ['Sign up', 'Create an account with your team email. Store Data access requires approval.', 'Create account'],
        forgot: ['Forgot your password?', 'Enter your email to receive a password reset link.', 'Send reset link'],
        reset: ['Choose a new password', 'Enter a new password for your team account.', 'Update password']
      }[mode];
      const heading = document.querySelector('#team-access-title');
      heading.textContent = title;
      heading.nextElementSibling.textContent = description;
      form.hidden = true;
      actions.hidden = true;
      accountForm.hidden = false;
      const email = accountForm.elements.email;
      email.disabled = mode === 'reset';
      email.hidden = email.disabled;
      accountForm.querySelector('label[for=team-account-email]').hidden = email.disabled;
      const password = accountForm.elements.password;
      password.disabled = mode === 'forgot';
      password.required = !password.disabled;
      accountForm.querySelector('[data-new-password]').hidden = password.disabled;
      accountSubmit.textContent = action;
      accountSubmit.disabled = mode === 'reset';
    }
    if (accountForm && mode) showAccountForm();
    if (accountForm) client.auth.onAuthStateChange((event) => {
      if (event !== 'PASSWORD_RECOVERY') return;
      mode = 'reset';
      showAccountForm();
      accountSubmit.disabled = false;
    });
    accountForm?.addEventListener('submit', async event => {
      event.preventDefault();
      if (accountSubmit.disabled) return;
      accountSubmit.disabled = true;
      setStatus('');
      try {
        const { email, password } = Object.fromEntries(new FormData(accountForm));
        if (mode === 'signup') {
          const { error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: accessUrl.href } });
          fail(error);
          accountForm.reset();
          setStatus('Check your email for the confirmation link. Once confirmed, ask your team admin to approve Store Data access.');
        } else if (mode === 'forgot') {
          const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: accessUrl.href });
          fail(error);
          setStatus('If your account exists, you’ll receive a password reset link by email.');
        } else {
          const { error } = await client.auth.updateUser({ password });
          fail(error);
          accountForm.reset();
          setStatus('Password updated. You can now return to Team access.');
          mode = null;
        }
      } catch (error) {
        setStatus(error.message);
      } finally {
        accountSubmit.disabled = !mode;
      }
    });
    const toggle = form?.querySelector('[data-password-toggle]');
    toggle?.addEventListener('click', () => {
      const password = form.elements.password;
      const show = password.type === 'password';
      password.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'Hide' : 'Show';
    });
    const submit = form?.querySelector('button[type=submit]');
    form?.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button[type=submit]');
      button.disabled = true;
      try {
        const credentials = Object.fromEntries(new FormData(form));
        const { error } = await client.auth.signInWithPassword(credentials);
        fail(error);
        location.reload();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });
    if (submit) submit.disabled = false;
    host?.querySelector('[data-signout]').addEventListener('click', async () => {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) status.textContent = error.message;
      else location.reload();
    });
    try {
      const { data: { session }, error } = await client.auth.getSession();
      fail(error);
      if (accountForm && mode) {
        if (mode === 'reset' && session) accountSubmit.disabled = false;
        else if (mode === 'reset') setStatus('This reset link is unavailable. Request a new link from the sign-in page.');
        return;
      }
      if (!session) return;
      if (form) form.hidden = true;
      if (actions) actions.hidden = false;
      const { data: member, error: memberError } = await client.from('store_team_members')
        .select('user_id').eq('user_id', session.user.id).maybeSingle();
      fail(memberError);
      const copy = host?.querySelector('[data-import]');
      if (copy) copy.hidden = !member;
      if (!member) {
        setStatus('This account is awaiting Store Data team access.');
        return;
      }
      const country = document.querySelector('#store-records')?.dataset.country;
      const id = new URLSearchParams(location.search).get('id');
      const readRecords = async () => (await pageRows(() => {
        let query = client.from('team_stores').select('id,country,data').order('id');
        if (country) query = query.eq('country', country);
        if (id) query = query.eq('id', id);
        return query;
      })).map(row => ({ ...row.data, id: row.id, country: row.country }));
      shared.records = country || id ? await readRecords() : [];
      shared.connected = true;
      const tools = host?.querySelector('[data-team-tools]');
      if (tools) tools.hidden = false;
      setStatus('Signed in to shared Store Data.');
      setupAdmin().catch(console.error);
      if (country) {
        let refreshing = false;
        const refresh = async () => {
          if (document.hidden || refreshing) return;
          refreshing = true;
          try {
            const records = await readRecords();
            if (JSON.stringify(records) !== JSON.stringify(shared.records)) {
              shared.records = records;
              window.dispatchEvent(new Event('store-team-updated'));
            }
            setStatus('Signed in to shared Store Data.');
          } catch {
            setStatus('Could not refresh shared stores. Trying again automatically.');
          } finally {
            refreshing = false;
          }
        };
        window.addEventListener('focus', refresh);
        setInterval(refresh, 15000);
      }
      copy?.addEventListener('click', async () => {
        copy.disabled = true;
        try {
          const rows = localRecords().filter(record => record &&
            /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(record.id) &&
            ['uk', 'usa', 'germany', 'australia'].includes(record.country));
          if (!rows.length) { status.textContent = 'No local store records found.'; return; }
          for (let i = 0; i < rows.length; i += 100) {
            const { error } = await client.from('team_stores').upsert(
              rows.slice(i, i + 100).map(record => ({ id: record.id, country: record.country, data: record })),
              { onConflict: 'id', ignoreDuplicates: true }
            );
            fail(error);
          }
          location.reload();
        } catch (error) {
          status.textContent = error.message;
        } finally {
          copy.disabled = false;
        }
      });
    } catch (error) {
      setStatus('Team Store Data unavailable. ' + error.message);
    }
  }

  window.storeTeam = { ...shared, shared, save, accessToken, readSales, importSales, ready: setup() };
})();
