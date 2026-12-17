(() => {
  const form = document.querySelector('#ebay-search');
  const status = document.querySelector('#ebay-status');
  const results = document.querySelector('#ebay-results');
  const tbody = results.querySelector('tbody');
  const submit = form.querySelector('[type=submit]');
  const workspace = window.researchWorkspace;
  workspace.attach(document.querySelector('#ebay-unlock'), () => {
    submit.disabled = false;
    status.textContent = '';
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    results.hidden = true;
    status.textContent = 'Searching eBay…';
    try {
      const data = await workspace.searchEbay(Object.fromEntries(new FormData(form)));
      tbody.replaceChildren();
      for (const item of data.items) {
        const row = tbody.insertRow();
        const listing = row.insertCell();
        listing.textContent = item.title || 'Untitled listing';
        try {
          const url = new URL(item.url);
          if (url.protocol === 'https:' && /^(?:[a-z0-9-]+\.)*ebay\.(com|co\.uk|de|com\.au)$/i.test(url.hostname)) {
            const anchor = document.createElement('a');
            anchor.href = url.href;
            anchor.textContent = listing.textContent;
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            listing.replaceChildren(anchor);
          }
        } catch {}
        row.insertCell().textContent = [item.currency, item.price].filter(Boolean).join(' ') || '—';
        row.insertCell().textContent = item.seller || '—';
        row.insertCell().textContent = item.feedback == null ? '—' : item.feedback + '%';
      }
      results.hidden = data.items.length === 0;
      status.textContent = data.items.length ? 'Showing ' + data.items.length + ' of ' + data.total + ' matching active listings.' : 'No active listings matched.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
})();
