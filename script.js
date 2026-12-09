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

const dropZone = document.querySelector('#drop-zone');
const fileInput = document.querySelector('#video-file');
const filePreview = document.querySelector('#file-preview');
const fileName = document.querySelector('#file-name');
const fileSize = document.querySelector('#file-size');
const removeFile = document.querySelector('#remove-file');
const form = document.querySelector('#feedback-form');
const formStatus = document.querySelector('#form-status');
const toast = document.querySelector('#toast');
const MAX_SIZE = 100 * 1024 * 1024;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  window.setTimeout(() => toast.classList.remove('show'), 3200);
}

function formatBytes(bytes) {
  if (!bytes) return '0 MB';
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function setFile(file) {
  formStatus.textContent = '';
  formStatus.classList.remove('error');
  if (!file) return;
  if (!file.type.startsWith('video/')) {
    formStatus.textContent = 'Please choose a valid video file.';
    formStatus.classList.add('error');
    return;
  }
  if (file.size > MAX_SIZE) {
    formStatus.textContent = 'That video is larger than 100 MB. Please choose a smaller file.';
    formStatus.classList.add('error');
    return;
  }
  const transfer = new DataTransfer();
  transfer.items.add(file);
  fileInput.files = transfer.files;
  fileName.textContent = file.name;
  fileSize.textContent = formatBytes(file.size);
  filePreview.hidden = false;
}

dropZone?.addEventListener('click', () => fileInput.click());
dropZone?.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    fileInput.click();
  }
});
fileInput?.addEventListener('change', () => setFile(fileInput.files[0]));

['dragenter', 'dragover'].forEach(type => dropZone?.addEventListener(type, event => {
  event.preventDefault();
  dropZone.classList.add('dragging');
}));
['dragleave', 'drop'].forEach(type => dropZone?.addEventListener(type, event => {
  event.preventDefault();
  dropZone.classList.remove('dragging');
}));
dropZone?.addEventListener('drop', event => setFile(event.dataTransfer.files[0]));

removeFile?.addEventListener('click', () => {
  fileInput.value = '';
  filePreview.hidden = true;
  formStatus.textContent = '';
});

form?.addEventListener('submit', event => {
  event.preventDefault();
  formStatus.classList.remove('error');
  if (!form.checkValidity()) {
    formStatus.textContent = 'Please complete the required fields before continuing.';
    formStatus.classList.add('error');
    form.reportValidity();
    return;
  }

  const formData = new FormData(form);
  const submission = {
    name: formData.get('name'),
    email: formData.get('email'),
    service: formData.get('service'),
    feedback: formData.get('feedback'),
    videoName: fileInput.files[0]?.name || 'No video attached',
    createdAt: new Date().toISOString()
  };

  localStorage.setItem('bizconnect-mc011-draft', JSON.stringify(submission));
  formStatus.textContent = 'Feedback draft saved in this browser.';
  showToast('Feedback draft prepared successfully');
});
