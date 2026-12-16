const researchLinks = document.querySelectorAll('.research-nav a');
const overview = document.querySelector('#research-overview');
const tool = document.querySelector('#research-tool');
const toolTitle = document.querySelector('#research-tool-title');
const toolNote = document.querySelector('#research-tool-note');

const storePages = { '#store-research': 'ebay-store.html', '#store-audits': 'ebay-store-data.html' };

const toolNotes = {
  '#product-hunting': 'No product candidates are available yet.',
  '#competitors': 'No competitor records are available yet.',
  '#sourcing': 'No supplier records are available yet.',
  '#cost-calculator': 'Product cost inputs are unavailable.',
  '#validation': 'No products are awaiting validation.',
  '#investment': 'Investment data is unavailable.',
  '#google-sheets': '',
  '#criteria-settings': 'No research criteria have been configured.'
};

if (researchLinks.length) {
  function displayResearchTool() {
    const selection = window.location.hash;
    if (Object.hasOwn(storePages, selection)) {
      window.location.replace(storePages[selection]);
      return;
    }
    if (selection === '#product-hunting') {
      window.location.replace('product-hunting.html');
      return;
    }
    const currentLink = Array.from(researchLinks).find(link => selection && link.hash === selection) ?? researchLinks[0];
    const showTool = Object.hasOwn(toolNotes, selection);
    overview.hidden = showTool;
    tool.hidden = !showTool;
    const sheetControls = document.querySelector('#research-sheet-controls');
    if (sheetControls) sheetControls.hidden = selection !== '#google-sheets';

    if (showTool) {
      toolTitle.textContent = currentLink.textContent;
      toolNote.textContent = toolNotes[selection];
      toolNote.hidden = selection === '#google-sheets';
    }

    researchLinks.forEach(link => {
      if (link === currentLink) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  window.addEventListener('hashchange', displayResearchTool);
  displayResearchTool();
} else {
  const selection = window.location.hash;
  if (Object.hasOwn(storePages, selection)) {
    window.location.replace(storePages[selection]);
  } else if (selection === '#ebay-reports') {
    window.location.replace('ebay-reports.html');
  } else if (selection === '#stock-product-research' || Object.hasOwn(toolNotes, selection)) {
    window.location.replace('stock-product-research.html' + selection);
  }
}

const toolSearch = document.querySelector('#tool-search');
if (toolSearch) {
  const query = document.querySelector('#tool-query');
  const items = Array.from(document.querySelectorAll('#tool-list li'));
  const noResults = document.querySelector('#tool-results');
  toolSearch.hidden = false;
  query.addEventListener('input', () => {
    const search = query.value.trim().toLowerCase();
    items.forEach(item => {
      item.hidden = !item.querySelector('a').textContent.toLowerCase().includes(search);
    });
    noResults.hidden = items.some(item => !item.hidden);
  });
}
