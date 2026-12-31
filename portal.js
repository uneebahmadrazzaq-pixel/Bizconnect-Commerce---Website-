const portalAccess = window.siteAccess;

function setupResearchPortal() {
  const nav = document.querySelector('.research-nav');
  const overview = document.querySelector('#research-overview');
  const tool = document.querySelector('#research-tool');
  const toolTitle = document.querySelector('#research-tool-title');
  const toolNote = document.querySelector('#research-tool-note');
  const sheetControls = document.querySelector('#research-sheet-controls');
  const movedPages = {
    '#store-research': 'ebay-store.html', '#store-audits': 'ebay-store-data.html',
    '#product-hunting': 'product-hunting.html', '#validation': 'research-products.html?view=validation'
  };
  const toolNotes = {
    '#cost-calculator': 'Product cost inputs are unavailable.',
    '#investment': 'Investment data is unavailable.',
    '#google-sheets': '',
    '#criteria-settings': 'No research criteria have been configured.'
  };

  // Research pages registered later in the Admin Panel appear here once they are granted.
  const listed = new Set(Array.from(nav.querySelectorAll('[data-access]'), link => link.dataset.access));
  for (const page of portalAccess.current.resources) {
    if (!page.key.startsWith('research.') || !page.route || listed.has(page.key)) continue;
    const link = document.createElement('a');
    link.href = page.route;
    link.textContent = page.label;
    nav.append(link);
  }
  const links = Array.from(nav.querySelectorAll('a'));

  function display() {
    const selection = window.location.hash;
    if (Object.hasOwn(movedPages, selection)) {
      window.location.replace(movedPages[selection]);
      return;
    }
    const current = links.find(link => selection && link.hash === selection && !link.search && link.pathname === location.pathname);
    const showTool = Boolean(current) && Object.hasOwn(toolNotes, selection);
    if (overview) overview.hidden = showTool;
    tool.hidden = !showTool && Boolean(overview);
    if (sheetControls) sheetControls.hidden = !showTool || selection !== '#google-sheets';
    if (!tool.hidden) {
      toolTitle.textContent = showTool ? current.textContent : 'Stock Product Research';
      toolNote.textContent = showTool ? toolNotes[selection] : 'Choose a page from the menu.';
      toolNote.hidden = !toolNote.textContent;
    }
    const active = showTool ? current : links.find(link => link.dataset.access === 'research.dashboard');
    links.forEach(link => {
      if (link === active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange', display);
  display();
}

function setupTeamPortal() {
  const oldLinks = { '#ebay-reports': 'ebay-reports.html', '#stock-product-research': 'stock-product-research.html',
    '#store-research': 'ebay-store.html', '#store-audits': 'ebay-store-data.html' };
  if (Object.hasOwn(oldLinks, location.hash)) {
    location.replace(oldLinks[location.hash]);
    return;
  }
  const { user, resources } = portalAccess.current;
  document.querySelector('#portal-name').textContent = user.name || user.email;
  if (new URLSearchParams(location.search).has('denied')) document.querySelector('#portal-denied').hidden = false;
  const list = document.querySelector('#tool-list');
  const icons = { stores: 'assets/ebay.svg', reports: 'assets/ebay.svg' };
  // Listing happens inside each account of eBay Reports & Listing, so it has no card of its own.
  const modules = resources.filter(entry => entry.kind === 'module' && entry.key !== 'listings');
  for (const module of modules) {
    const pages = resources.filter(entry => entry.route && entry.key.startsWith(module.key + '.'));
    const item = document.createElement('li');
    const card = document.createElement('article');
    card.className = 'tool-card';
    const icon = document.createElement('span');
    icon.className = 'tool-card-icon' + (icons[module.key] ? '' : ' tool-card-chart');
    icon.setAttribute('aria-hidden', 'true');
    if (icons[module.key]) {
      const image = document.createElement('img');
      image.src = icons[module.key];
      image.alt = '';
      image.width = image.height = 38;
      icon.append(image);
    } else {
      icon.append(...[1, 2, 3].map(() => document.createElement('i')));
    }
    const title = document.createElement('h3');
    title.textContent = module.label;
    const text = document.createElement('p');
    text.textContent = module.description;
    card.append(icon, title, text);
    if (pages.length) {
      const links = document.createElement('ul');
      links.className = 'access-pages';
      links.setAttribute('aria-label', module.label + ' pages');
      for (const page of pages) {
        const entry = document.createElement('li');
        const link = document.createElement('a');
        link.href = page.route;
        link.textContent = page.label;
        entry.append(link);
        links.append(entry);
      }
      card.append(links);
    }
    const target = module.route ?? pages[0]?.route;
    if (target) {
      const open = document.createElement('a');
      open.className = 'tool-card-action';
      open.href = target;
      open.setAttribute('aria-label', 'Open ' + module.label);
      const arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '↗';
      open.append('Open', arrow);
      card.append(open);
    }
    item.append(card);
    list.append(item);
  }

  const query = document.querySelector('#tool-query');
  const noResults = document.querySelector('#tool-results');
  const items = Array.from(list.children);
  document.querySelector('#tool-search').hidden = items.length < 2;
  if (!items.length) {
    noResults.textContent = 'No tools have been given to you yet. Ask your admin for access.';
    noResults.hidden = false;
  }
  query.addEventListener('input', () => {
    const search = query.value.trim().toLowerCase();
    items.forEach(item => { item.hidden = !item.textContent.toLowerCase().includes(search); });
    noResults.hidden = items.some(item => !item.hidden);
  });
}

if (document.querySelector('.research-nav')) setupResearchPortal();
else setupTeamPortal();
