const menuButton = document.querySelector('.menu-btn');
const siteNav = document.querySelector('.site-nav');

menuButton?.addEventListener('click', () => {
  const isOpen = siteNav.classList.toggle('open');
  menuButton.setAttribute('aria-expanded', String(isOpen));
  menuButton.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
});

siteNav?.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
  siteNav.classList.remove('open');
  menuButton?.setAttribute('aria-expanded', 'false');
  menuButton?.setAttribute('aria-label', 'Open menu');
}));

document.querySelector('#year').textContent = new Date().getFullYear();

const form = document.querySelector('#feedback-form');
const status = document.querySelector('#form-status');
const button = form.querySelector('button[type="submit"]');
const endpoint = 'https://crcqdkpaofrvkbfmdsls.supabase.co/rest/v1/mc011_feedback';
const publishableKey = 'sb_publishable_FaiUGnKhvZThMSlzoQLqfQ_Nm_OTIyH';
let pendingSubmission;

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;

  status.classList.remove('error');
  const fields = new FormData(form);
  const feedback = {
    name: fields.get('name').trim(),
    email: fields.get('email').trim(),
    service: fields.get('service'),
    feedback: fields.get('feedback').trim(),
    consent: fields.has('consent')
  };
  if (!form.reportValidity() || !feedback.name || !feedback.feedback) {
    status.textContent = 'Please complete all required fields.';
    status.classList.add('error');
    return;
  }

  const content = JSON.stringify(feedback);
  if (pendingSubmission?.content !== content) {
    pendingSubmission = { content, id: crypto.randomUUID() };
  }
  button.disabled = true;
  status.textContent = 'Sending feedback…';
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { apikey: publishableKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ id: pendingSubmission.id, ...feedback }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const duplicate = response.status === 409 && (await response.json()).code === '23505';
      if (!duplicate) throw new Error('Feedback submission failed');
    }
    if (JSON.stringify([...new FormData(form)]) === JSON.stringify([...fields])) form.reset();
    pendingSubmission = undefined;
    status.textContent = 'Feedback sent. Thank you.';
  } catch {
    status.textContent = 'We could not confirm delivery. Please try again.';
    status.classList.add('error');
  } finally {
    button.disabled = false;
  }
});

// Keeps the website's files on this computer, so that pages open at once. See site-cache.js.
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('site-cache.js').catch(() => {}));
