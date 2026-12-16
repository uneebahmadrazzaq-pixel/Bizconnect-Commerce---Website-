const options = document.querySelectorAll('.portal-options a');
const researchLinks = document.querySelectorAll('.research-nav a');
const research = document.querySelector('#stock-product-research');
const reports = document.querySelector('#ebay-reports');
const overview = document.querySelector('#research-overview');
const tool = document.querySelector('#research-tool');
const toolTitle = document.querySelector('#research-tool-title');
const toolNote = document.querySelector('#research-tool-note');

const toolNotes = {
  '#store-research': 'No stores are available for review yet.',
  '#store-audits': 'No store audits are available yet.',
  '#product-hunting': 'No product candidates are available yet.',
  '#competitors': 'No competitor records are available yet.',
  '#sourcing': 'No supplier records are available yet.',
  '#cost-calculator': 'Product cost inputs are unavailable.',
  '#validation': 'No products are awaiting validation.',
  '#investment': 'Investment data is unavailable.',
  '#approved-products': 'No approved product records are available yet.',
  '#google-sheets': 'No Google Sheet is linked to this portal.',
  '#criteria-settings': 'No research criteria have been configured.'
};

function displaySection() {
  const selection = window.location.hash;
  const showReports = selection === '#ebay-reports';
  const currentResearchLink = Array.from(researchLinks).find(link => link.hash === selection);
  const showTool = Object.hasOwn(toolNotes, selection);
  research.hidden = !currentResearchLink;
  reports.hidden = !showReports;
  overview.hidden = showTool;
  tool.hidden = !showTool;

  if (showTool) {
    toolTitle.textContent = currentResearchLink.textContent;
    toolNote.textContent = toolNotes[selection];
  }

  options.forEach(link => {
    const current = link.hash === selection || (currentResearchLink && link.hash === '#stock-product-research');
    if (current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  researchLinks.forEach(link => {
    if (link === currentResearchLink) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

window.addEventListener('hashchange', displaySection);
displaySection();
