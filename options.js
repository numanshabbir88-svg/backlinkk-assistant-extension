const DEFAULTS = {
  groqApiKey: '',
  groqModel: 'llama-3.3-70b-versatile',
  defaultLanguage: 'English',
  systemPrompt: 'You are an SEO assistant helping a real business create legitimate profile and listing content. Write natural, accurate, non-spammy copy. Avoid keyword stuffing, false claims, and fake credentials. Follow the requested format and length.'
};

const $ = (id) => document.getElementById(id);

async function load() {
  const data = await chrome.storage.local.get(DEFAULTS);
  $('groqApiKey').value = data.groqApiKey || '';
  $('groqModel').value = data.groqModel || DEFAULTS.groqModel;
  $('defaultLanguage').value = data.defaultLanguage || DEFAULTS.defaultLanguage;
  $('systemPrompt').value = data.systemPrompt || DEFAULTS.systemPrompt;
}

async function save() {
  await chrome.storage.local.set({
    groqApiKey: $('groqApiKey').value.trim(),
    groqModel: $('groqModel').value.trim() || DEFAULTS.groqModel,
    defaultLanguage: $('defaultLanguage').value.trim() || DEFAULTS.defaultLanguage,
    systemPrompt: $('systemPrompt').value.trim() || DEFAULTS.systemPrompt
  });
  $('status').textContent = 'Settings saved.';
  setTimeout(() => { $('status').textContent = ''; }, 1800);
}

function toggleKey() {
  const el = $('groqApiKey');
  el.type = el.type === 'password' ? 'text' : 'password';
}

document.addEventListener('DOMContentLoaded', () => {
  load();
  $('save').addEventListener('click', save);
  $('toggleKey').addEventListener('click', toggleKey);
});
