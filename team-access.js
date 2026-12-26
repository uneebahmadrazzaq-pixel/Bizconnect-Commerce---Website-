(() => {
  // An emailed link carries its purpose in the address. Read it before the sign-in library clears it.
  const linkDetails = new URLSearchParams(location.hash.slice(1));
  // A link made in the Admin Panel. It is used up only when the new password is saved.
  const setupToken = ['invite', 'recovery'].includes(linkDetails.get('setup')) ? linkDetails.get('token') : null;
  const linkType = setupToken ? linkDetails.get('setup') : linkDetails.get('type');
  let setupPending = Boolean(setupToken);
  const linkFailed = linkDetails.has('error') || linkDetails.has('error_code');
  const library = document.createElement('script');
  library.src = 'access-control.js?v=access-control';
  library.addEventListener('load', () => setup(window.siteAccess));
  document.head.append(library);

  const find = id => document.querySelector('#' + id);
  const params = new URLSearchParams(location.search);
  const entry = params.get('as') === 'admin' ? 'admin' : 'member';
  const requested = params.get('mode');
  let mode = ['recovery', 'invite'].includes(linkType) ? 'reset'
    : ['signup', 'forgot', 'reset'].includes(requested) ? requested : 'signin';
  const choosing = mode === 'signin' && !params.has('as') && !params.has('next') && !linkFailed;
  const form = find('team-form');
  const submit = form.querySelector('[type=submit]');
  const status = find('team-status');
  const next = /^[a-z0-9-]+\.html(\?[\w=&.-]*)?$/.test(params.get('next') ?? '') ? params.get('next') : null;
  const text = {
    signin: [entry === 'admin' ? 'Admin Panel' : 'Team Member Access', 'Sign in with your team account.', 'Sign in'],
    signup: ['Sign up', 'Create an account with your team email. An admin must approve it before you can use the tools.', 'Create account'],
    forgot: ['Forgot your password?', 'Enter your email to receive a password reset link.', 'Send reset link'],
    reset: [linkType === 'invite' ? 'Welcome to the team' : 'Choose a new password',
      linkType === 'invite' ? 'Choose a password to finish setting up your account.' : 'Enter a new password for your team account.', 'Save password']
  };

  function link(label, query) {
    const anchor = document.createElement('a');
    anchor.href = 'team-access.html' + query;
    anchor.textContent = label;
    return anchor;
  }

  function showForm() {
    const [title, intro, action] = text[mode];
    find('team-access-title').textContent = title;
    find('team-access-intro').textContent = intro;
    submit.textContent = action;
    find('team-email-field').hidden = form.elements.email.disabled = mode === 'reset';
    find('team-password-block').hidden = form.elements.password.disabled = mode === 'forgot';
    form.elements.password.autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
    if (mode !== 'signin') form.elements.password.minLength = 8;
    find('team-password-text').textContent = mode === 'signin' ? 'Password' : 'New password';
    find('team-forgot').hidden = mode !== 'signin';
    find('team-forgot').href = '?mode=forgot&as=' + entry;
    find('team-switch').replaceChildren(...(mode === 'signin'
      ? ['Need an account? ', link('Sign up', '?mode=signup&as=' + entry)] : [link('Back to sign in', '?as=' + entry)]));
    form.hidden = false;
    find('team-signed-in').hidden = true;
  }

  function showSignedIn(site, access) {
    const user = access.user;
    const admin = site.can('admin');
    form.hidden = true;
    find('team-signed-in').hidden = false;
    find('team-access-title').textContent = entry === 'admin' ? 'Admin Panel' : 'Team Member Access';
    find('team-access-intro').textContent = 'Signed in as ' + user.email + '.';
    const message = {
      pending: 'Your account is waiting for an admin to approve it.',
      rejected: 'This sign-up was not approved. Contact your admin if you think this is a mistake.',
      removed: 'Your access has been removed. Contact your admin.',
      suspended: 'Your access is suspended. Contact your admin.',
      inactive: 'Your account is inactive. Contact your admin.'
    }[user.status];
    const target = find('team-continue');
    if (message) {
      status.textContent = message;
      return;
    }
    if (entry === 'admin' && !admin) {
      status.textContent = 'This account does not have Admin Panel access.';
      target.textContent = 'Open team tools';
      target.href = 'portal.html';
      target.hidden = false;
      return;
    }
    location.replace(next ?? (entry === 'admin' ? 'admin-panel.html' : 'portal.html'));
  }

  async function setup(site) {
    find('team-choice').hidden = !choosing;
    find('team-card').hidden = choosing;
    if (choosing) return;
    find('team-back').href = 'team-access.html';
    find('team-back').textContent = '← All sign-in options';
    showForm();
    if (!site.client) {
      status.textContent = 'The sign-in service is unavailable. Refresh the page to try again.';
      return;
    }
    const { auth } = site.client;
    find('team-signout').addEventListener('click', site.signOut);
    find('team-password-toggle').addEventListener('click', event => {
      const show = form.elements.password.type === 'password';
      form.elements.password.type = show ? 'text' : 'password';
      event.target.textContent = show ? 'Hide' : 'Show';
    });
    auth.onAuthStateChange(event => {
      if (event !== 'PASSWORD_RECOVERY') return;
      mode = 'reset';
      showForm();
      submit.disabled = false;
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      status.textContent = '';
      let finished = false;
      const { email, password } = Object.fromEntries(new FormData(form));
      const redirectTo = new URL('team-access.html', location.href).href;
      try {
        const { error } = await {
          signin: () => auth.signInWithPassword({ email, password }),
          signup: () => auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } }),
          forgot: () => auth.resetPasswordForEmail(email, { redirectTo }),
          reset: async () => {
            if (setupPending) {
              const opened = await auth.verifyOtp({ token_hash: setupToken, type: linkType });
              if (opened.error) throw new Error('This link has expired or was already used. Ask your admin for a new one.');
              setupPending = false;
            }
            return auth.updateUser({ password });
          }
        }[mode]();
        if (error) throw error;
        finished = true;
        if (mode === 'signin') {
          await site.rpc('record_sign_in').catch(() => {});
          location.reload();
        } else if (mode === 'reset') {
          location.replace('team-access.html?as=member');
        } else {
          form.reset();
          status.textContent = mode === 'signup'
            ? 'Check your email for the confirmation link. Then ask your admin to approve your account.'
            : 'If your account exists, you’ll receive a password reset link by email.';
        }
      } catch (error) {
        status.textContent = error.message;
      } finally {
        submit.disabled = finished && mode !== 'signin';
      }
    });
    let access;
    try {
      access = await site.ready;
    } catch {
      status.textContent = 'Your account could not be checked. Refresh the page to try again.';
      submit.disabled = mode === 'reset' && !setupToken;
      return;
    }
    if (mode === 'reset') {
      submit.disabled = !access && !setupToken;
      if (submit.disabled) status.textContent = 'This link has expired. Request a new one from the sign-in page.';
      return;
    }
    submit.disabled = false;
    if (linkFailed) status.textContent = 'That email link has expired or was already used. Sign in, or use “Forgot your password?” for a new one.';
    if (access?.user && mode === 'signin') showSignedIn(site, access);
  }
})();
