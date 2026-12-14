const $ = (id) => document.getElementById(id);
const tabs = Array.from(document.querySelectorAll('.tab'));
const panels = Array.from(document.querySelectorAll('.panel'));

const CAMPAIGN_FIELDS = [
  'campaignName','websiteUrl','businessName','contactName','email','phone','niche','keywords','bio','description','address'
];

function showStatus(el, msg, ms = 1800) {
  el.textContent = msg;
  if (ms) setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, ms);
}

function switchTab(name) {
  tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  panels.forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
}

tabs.forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));

async function getState() {
  return chrome.storage.local.get({
    campaign: {},
    sites: [],
    logs: [],
    accounts: [],
    groqApiKey: '',
    groqModel: 'llama-3.3-70b-versatile'
  });
}

function readCampaignForm() {
  const out = {};
  for (const k of CAMPAIGN_FIELDS) out[k] = ($(k).value || '').trim();
  return out;
}

function fillCampaignForm(campaign = {}) {
  for (const k of CAMPAIGN_FIELDS) $(k).value = campaign[k] || '';
}


let vaultPassphraseCache = '';
let unlockedPasswords = {}; // accountId -> plaintext password

function uid() { return crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()); }

function b64(buf){ return btoa(String.fromCharCode(...new Uint8Array(buf))); }
function unb64(str){ return Uint8Array.from(atob(str), c => c.charCodeAt(0)); }

async function deriveVaultKey(passphrase, salt) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt','decrypt']
  );
}

async function encryptPassword(plain, passphrase) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveVaultKey(passphrase, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain));
  return { enc: 'aes-gcm-v1', salt: b64(salt), iv: b64(iv), data: b64(ct) };
}

async function decryptPassword(obj, passphrase) {
  if (!obj || !obj.data) return '';
  const dec = new TextDecoder();
  const salt = unb64(obj.salt);
  const iv = unb64(obj.iv);
  const data = unb64(obj.data);
  const key = await deriveVaultKey(passphrase, salt);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  return dec.decode(pt);
}

function accountRowTemplate(account = {}) {
  const tpl = $('accountItemTpl');
  const node = tpl.content.firstElementChild.cloneNode(true);
  node.dataset.id = account.id || uid();
  node.querySelector('.acc-name').value = account.name || '';
  node.querySelector('.acc-url').value = account.url || '';
  node.querySelector('.acc-username').value = account.username || '';
  node.querySelector('.acc-notes').value = account.notes || '';
  const passInput = node.querySelector('.acc-password');
  const known = unlockedPasswords[node.dataset.id] || account.password || '';
  passInput.value = known;
  if (!known && account.passwordEnc) {
    passInput.placeholder = 'Encrypted (unlock vault to view/fill)';
  }

  node.querySelector('.remove-account').addEventListener('click', () => node.remove());
  node.querySelector('.open-account').addEventListener('click', async () => {
    const url = node.querySelector('.acc-url').value.trim();
    if (!url) return;
    await chrome.tabs.create({ url: /^https?:\/\//i.test(url) ? url : `https://${url}` });
  });
  node.querySelector('.save-account-current').addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (tab?.url) node.querySelector('.acc-url').value = tab.url;
  });
  node.querySelector('.fill-login').addEventListener('click', async () => {
    await fillLoginFromRow(node);
  });
  node.querySelector('.fill-password').addEventListener('click', async () => {
    await fillPasswordFromRow(node);
  });
  return node;
}

function renderAccounts(accounts = []) {
  const list = $('accountsList');
  list.innerHTML = '';
  if (!accounts.length) {
    list.innerHTML = '<div class="hint">No saved accounts yet. Add one per site URL (login/profile URL). Passwords stay local to this browser.</div>';
    return;
  }
  for (const a of accounts) list.appendChild(accountRowTemplate(a));
}

function collectAccountsFromUI(existingById = {}) {
  return Array.from(document.querySelectorAll('.account-item')).map(row => {
    const id = row.dataset.id || uid();
    const prev = existingById[id] || {};
    return {
      id,
      name: row.querySelector('.acc-name').value.trim(),
      url: row.querySelector('.acc-url').value.trim(),
      username: row.querySelector('.acc-username').value.trim(),
      password: row.querySelector('.acc-password').value,
      passwordEnc: prev.passwordEnc || null,
      notes: row.querySelector('.acc-notes').value.trim()
    };
  }).filter(a => a.name || a.url || a.username || a.password || a.notes || a.passwordEnc);
}

async function saveAccounts() {
  const status = $('accountsStatus');
  const { accounts: existing } = await getState();
  const existingById = Object.fromEntries((Array.isArray(existing)?existing:[]).map(a => [a.id, a]));
  const rows = collectAccountsFromUI(existingById);
  const passphrase = ($('vaultPassphrase').value || '').trim() || vaultPassphraseCache;
  const out = [];
  for (const row of rows) {
    const rec = { id: row.id, name: row.name, url: row.url, username: row.username, notes: row.notes, password: '', passwordEnc: row.passwordEnc || null };
    const plain = row.password;
    if (plain) {
      if (passphrase) {
        rec.passwordEnc = await encryptPassword(plain, passphrase);
        rec.password = '';
        unlockedPasswords[rec.id] = plain;
      } else {
        rec.password = plain; // local only, but less protected
        rec.passwordEnc = null;
        unlockedPasswords[rec.id] = plain;
      }
    } else if (row.passwordEnc) {
      rec.passwordEnc = row.passwordEnc;
      rec.password = '';
    }
    out.push(rec);
  }
  await chrome.storage.local.set({ accounts: out });
  if (passphrase) { vaultPassphraseCache = passphrase; $('vaultStatus').textContent = 'Vault unlocked (passwords encrypted on save).'; }
  status.textContent = `Saved ${out.length} account(s) locally.` + (passphrase ? '' : ' (Tip: set a master passphrase to encrypt passwords)');
  renderAccounts(out);
}

async function unlockVault() {
  const passphrase = ($('vaultPassphrase').value || '').trim();
  if (!passphrase) { $('vaultStatus').textContent = 'Enter a master passphrase first.'; return; }
  const { accounts } = await getState();
  const list = Array.isArray(accounts) ? accounts : [];
  unlockedPasswords = {};
  let decrypted = 0;
  for (const a of list) {
    if (a.passwordEnc) {
      try { unlockedPasswords[a.id] = await decryptPassword(a.passwordEnc, passphrase); decrypted++; }
      catch (e) { $('vaultStatus').textContent = 'Wrong passphrase or corrupted encrypted password.'; return; }
    } else if (a.password) {
      unlockedPasswords[a.id] = a.password;
    }
  }
  vaultPassphraseCache = passphrase;
  $('vaultStatus').textContent = `Vault unlocked. ${decrypted} encrypted password(s) ready.`;
  renderAccounts(list);
}

function lockVault() {
  vaultPassphraseCache = '';
  unlockedPasswords = {};
  $('vaultPassphrase').value = '';
  $('vaultStatus').textContent = 'Vault locked.';
  getState().then(s => renderAccounts(s.accounts || []));
}

async function getAccountPasswordForRow(row) {
  const id = row.dataset.id;
  const typed = row.querySelector('.acc-password').value;
  if (typed) return typed;
  if (id && unlockedPasswords[id]) return unlockedPasswords[id];
  const { accounts } = await getState();
  const rec = (accounts || []).find(a => a.id === id);
  if (rec?.password) return rec.password;
  if (rec?.passwordEnc) {
    const passphrase = ($('vaultPassphrase').value || '').trim() || vaultPassphraseCache;
    if (!passphrase) throw new Error('Password is encrypted. Enter master passphrase and click Unlock vault.');
    return await decryptPassword(rec.passwordEnc, passphrase);
  }
  return '';
}

async function fillLoginFromRow(row) {
  const status = $('accountsStatus');
  const tab = await getActiveTab();
  if (!tab?.id) { status.textContent = 'No active tab.'; return; }
  const username = row.querySelector('.acc-username').value.trim();
  let password = '';
  try { password = await getAccountPasswordForRow(row); } catch (e) { status.textContent = e.message; return; }
  if (!username && !password) { status.textContent = 'No username/password to fill.'; return; }
  await ensureContentScript(tab.id);
  const res = await chrome.tabs.sendMessage(tab.id, { type: 'FILL_LOGIN', credentials: { username, password }, options: { watch: true } });
  status.textContent = res?.ok ? `Filled ${res.filledCount || 0} login field(s). Review and submit manually.` : (res?.error || 'Could not fill login.');
}

async function fillPasswordFromRow(row) {
  const status = $('accountsStatus');
  const tab = await getActiveTab();
  if (!tab?.id) { status.textContent = 'No active tab.'; return; }
  let password = '';
  try { password = await getAccountPasswordForRow(row); } catch (e) { status.textContent = e.message; return; }
  if (!password) { status.textContent = 'No password available (enter or unlock vault).'; return; }
  await ensureContentScript(tab.id);
  const res = await chrome.tabs.sendMessage(tab.id, { type: 'FILL_PASSWORD', password, options: { watch: true } });
  status.textContent = res?.ok ? 'Password filled. Review and submit manually.' : (res?.error || 'Could not fill password.');
}

async function fillOtpOnCurrentPage() {
  const status = $('otpStatus');
  const code = ($('otpCode').value || '').trim();
  if (!code) { status.textContent = 'Paste the verification code first.'; return; }
  const tab = await getActiveTab();
  if (!tab?.id) { status.textContent = 'No active tab.'; return; }
  await ensureContentScript(tab.id);
  const res = await chrome.tabs.sendMessage(tab.id, { type: 'FILL_OTP', code, options: { watch: true } });
  status.textContent = res?.ok ? 'Code filled. Review and submit manually.' : (res?.error || 'Could not fill code.');
}

function siteRowTemplate(site = {}) {
  const tpl = $('siteItemTpl');
  const node = tpl.content.firstElementChild.cloneNode(true);
  node.querySelector('.site-name').value = site.name || '';
  node.querySelector('.site-url').value = site.url || '';
  node.querySelector('.site-type').value = site.type || 'profile';
  node.querySelector('.site-action').value = site.action || 'profile';
  node.querySelector('.site-notes').value = site.notes || '';

  node.querySelector('.remove-site').addEventListener('click', () => {
    node.remove();
  });
  node.querySelector('.open-site').addEventListener('click', async () => {
    const url = node.querySelector('.site-url').value.trim();
    if (!url) return;
    const finalUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    await chrome.tabs.create({ url: finalUrl });
  });
  return node;
}

function renderSites(sites = []) {
  const list = $('sitesList');
  list.innerHTML = '';
  const items = sites.length ? sites : [
    { name: 'Google Business Profile', url: 'https://business.google.com/', type: 'business-listing', action: 'listing', notes: 'Use for business listing. Manual verification required.' },
    { name: 'Medium', url: 'https://medium.com/', type: 'blog', action: 'blog', notes: 'Post article draft. Review before publish.' },
    { name: 'About.me', url: 'https://about.me/', type: 'profile', action: 'profile', notes: 'Profile backlink.' }
  ];
  for (const s of items) list.appendChild(siteRowTemplate(s));
}

function collectSites() {
  return Array.from(document.querySelectorAll('.site-item')).map((row) => ({
    name: row.querySelector('.site-name').value.trim(),
    url: row.querySelector('.site-url').value.trim(),
    type: row.querySelector('.site-type').value,
    action: row.querySelector('.site-action').value,
    notes: row.querySelector('.site-notes').value.trim()
  })).filter(s => s.name || s.url || s.notes);
}

function renderLogs(logs = []) {
  const list = $('logsList');
  list.innerHTML = '';
  const safeLogs = Array.isArray(logs) ? logs : [];
  if (!safeLogs.length) {
    list.innerHTML = '<div class="hint">No logs yet. Open a site and click "Log current tab" after you submit or create a profile.</div>';
    return;
  }
  for (const log of safeLogs.slice().reverse()) {
    const div = document.createElement('div');
    div.className = 'log-item';
    const when = log.createdAt ? new Date(log.createdAt).toLocaleString() : '';
    div.innerHTML = `
      <div class="top">
        <div>
          <strong>${escapeHtml(log.title || log.siteName || 'Untitled')}</strong>
          <div class="url">${escapeHtml(log.url || '')}</div>
        </div>
        <span class="badge">${escapeHtml(log.status || 'logged')}</span>
      </div>
      <div class="meta">${escapeHtml(log.action || 'action')} • ${escapeHtml(when)}</div>
      ${log.notes ? `<div class="meta">Notes: ${escapeHtml(log.notes)}</div>` : ''}
    `;
    list.appendChild(div);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function saveCampaign() {
  const campaign = readCampaignForm();
  await chrome.storage.local.set({ campaign });
  showStatus($('campaignStatus'), 'Campaign saved.');
}

async function saveSites() {
  const sites = collectSites();
  await chrome.storage.local.set({ sites });
  showStatus($('sitesStatus'), `Saved ${sites.length} site(s).`);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'PING_CONTENT' });
  } catch (_) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  }
}

async function autofillCurrentPage(options = {}) {
  const status = $('pageStatus');
  status.textContent = options.watch ? 'Watching: filling fields on page...' : 'Autofilling...';
  const tab = options.tab || await getActiveTab();
  if (!tab?.id || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://') || tab.url.startsWith('about:')) {
    status.textContent = 'Cannot autofill this browser page. Open a website tab.';
    return null;
  }
  const { campaign } = await getState();
  try {
    await ensureContentScript(tab.id);
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'AUTOFILL', campaign, options: { watch: !!options.watch } });
    if (response?.ok) {
      status.textContent = `Autofilled ${response.filledCount || 0} field(s) on ${new URL(tab.url).hostname}. Review, submit manually, then click "Save published URL".`;
      return response;
    }
    status.textContent = response?.error || 'Autofill could not run on this page.';
    return response;
  } catch (e) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      const retry = await chrome.tabs.sendMessage(tab.id, { type: 'AUTOFILL', campaign, options: { watch: !!options.watch } });
      if (retry?.ok) {
        status.textContent = `Autofilled ${retry.filledCount || 0} field(s). Review, submit manually, then click "Save published URL".`;
        return retry;
      }
      status.textContent = 'No fillable fields detected. You can still copy/paste generated content.';
    } catch (err) {
      status.textContent = 'Could not access this page. Refresh the tab and try again.';
    }
  }
  return null;
}

function normalizeUrlInput(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

async function waitForTabComplete(tabId, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete') return tab;
    await new Promise(r => setTimeout(r, 400));
  }
  return chrome.tabs.get(tabId);
}

async function runGuidedAutofill() {
  const status = $('pageStatus');
  const input = normalizeUrlInput(document.getElementById('runUrl')?.value || '');
  if (!input) {
    status.textContent = 'Paste a target URL first (signup/profile/listing/blog page).';
    return;
  }
  await chrome.storage.local.set({
    pendingGuidedAutofill: { url: input, createdAt: Date.now(), watch: true }
  });
  status.textContent = 'Opening URL... (autofill will run visibly on the page)';
  const tab = await chrome.tabs.create({ url: input, active: true });
  status.textContent = 'Page opened. Waiting for load...';
  await waitForTabComplete(tab.id);
  await new Promise(r => setTimeout(r, 1200)); // allow dynamic form render
  // Try direct message too (in case popup is still open); content script also auto-runs from pendingGuidedAutofill.
  try {
    await autofillCurrentPage({ tab: await chrome.tabs.get(tab.id), watch: true });
  } catch (_) {
    // Content script will handle via pendingGuidedAutofill.
  }
}

async function savePublishedUrl() {
  const tab = await getActiveTab();
  if (!tab?.url) return;
  const { logs, campaign } = await getState();
  const entry = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
    createdAt: new Date().toISOString(),
    title: tab.title || campaign.businessName || 'Published backlink page',
    url: tab.url,
    action: 'published-url',
    status: 'published/live-check-pending',
    notes: 'Saved by user as final published/profile URL.'
  };
  logs.push(entry);
  await chrome.storage.local.set({ logs });
  renderLogs(logs);
  try { await navigator.clipboard.writeText(tab.url); } catch (_) {}
  showStatus($('pageStatus'), `Published URL saved (copied): ${tab.url}`, 7000);
}

async function generateContent() {
  const btn = $('generateBtn');
  const status = $('genStatus');
  btn.disabled = true;
  status.textContent = 'Generating...';
  try {
    const payload = {
      type: $('genType').value,
      tone: $('genTone').value,
      instructions: $('genPrompt').value.trim()
    };
    const res = await chrome.runtime.sendMessage({ type: 'GENERATE_CONTENT', payload });
    if (!res?.ok) throw new Error(res?.error || 'Generation failed');
    $('genOutput').value = res.content || '';
    status.textContent = 'Draft ready. Review before using.';
  } catch (e) {
    status.textContent = e.message || String(e);
  } finally {
    btn.disabled = false;
  }
}

async function applyGeneratedToCampaign() {
  const text = $('genOutput').value.trim();
  if (!text) return showStatus($('genStatus'), 'Nothing to apply.');
  const type = $('genType').value;
  const campaign = readCampaignForm();
  if (type === 'bio') campaign.bio = text;
  else if (type === 'about' || type === 'description') campaign.description = text;
  else if (type === 'blog') {
    // Store blog draft in clipboard-friendly output only; keep description unchanged.
    await navigator.clipboard.writeText(text);
    showStatus($('genStatus'), 'Blog draft copied (not auto-applied to description).');
    return;
  } else {
    await navigator.clipboard.writeText(text);
    showStatus($('genStatus'), 'Copied to clipboard.');
    return;
  }
  fillCampaignForm(campaign);
  await chrome.storage.local.set({ campaign });
  showStatus($('genStatus'), 'Applied to campaign and saved.');
}

async function logCurrentTab() {
  const tab = await getActiveTab();
  if (!tab?.url) return;
  const { logs, campaign } = await getState();
  const entry = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
    createdAt: new Date().toISOString(),
    title: tab.title || campaign.businessName || 'Backlink submission',
    url: tab.url,
    action: 'manual-log',
    status: 'submitted/pending',
    notes: ''
  };
  logs.push(entry);
  await chrome.storage.local.set({ logs });
  renderLogs(logs);
  showStatus($('pageStatus'), 'Current tab logged.');
}

async function exportLogs() {
  const { logs } = await getState();
  const rows = [['createdAt','status','action','title','url','notes']];
  for (const l of logs) rows.push([l.createdAt||'', l.status||'', l.action||'', l.title||'', l.url||'', l.notes||'']);
  const csv = rows.map(r => r.map(v => `"${String(v).replaceAll('"','""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'backlink-submission-log.csv';
  a.click();
  URL.revokeObjectURL(url);
}

async function clearLogs() {
  if (!confirm('Clear all submission logs?')) return;
  await chrome.storage.local.set({ logs: [] });
  renderLogs([]);
}

async function exportConfig() {
  const data = await chrome.storage.local.get({ campaign: {}, sites: [], logs: [], accounts: [], groqModel: 'llama-3.3-70b-versatile', defaultLanguage: 'English', systemPrompt: '' });
  // Export accounts WITHOUT passwords for safety.
  const safeAccounts = (Array.isArray(data.accounts) ? data.accounts : []).map(a => ({
    name: a.name || '',
    url: a.url || '',
    username: a.username || '',
    notes: a.notes || '',
    hasPassword: !!(a.passwordEnc || a.password)
  }));
  const safe = {
    campaign: data.campaign || {},
    sites: data.sites || [],
    logs: data.logs || [],
    accounts: safeAccounts,
    groqModel: data.groqModel || '',
    defaultLanguage: data.defaultLanguage || '',
    systemPrompt: data.systemPrompt || ''
    // groqApiKey and passwords intentionally excluded
  };
  const blob = new Blob([JSON.stringify(safe, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'backlink-assistant-config.json';
  a.click();
  URL.revokeObjectURL(url);
  showStatus($('sitesStatus'), 'Config exported (API key excluded).');
}

async function importConfigFile(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const patch = {};
    if (data.campaign && typeof data.campaign === 'object') patch.campaign = data.campaign;
    if (Array.isArray(data.sites)) patch.sites = data.sites;
    if (Array.isArray(data.logs)) patch.logs = data.logs;
    if (Array.isArray(data.accounts)) {
      // import non-sensitive account metadata only
      patch.accounts = data.accounts.map(a => ({
        name: a.name || '',
        url: a.url || '',
        username: a.username || '',
        notes: a.notes || '',
        password: '',
        passwordEnc: null
      }));
    }
    if (typeof data.groqModel === 'string' && data.groqModel) patch.groqModel = data.groqModel;
    if (typeof data.defaultLanguage === 'string' && data.defaultLanguage) patch.defaultLanguage = data.defaultLanguage;
    if (typeof data.systemPrompt === 'string' && data.systemPrompt) patch.systemPrompt = data.systemPrompt;
    // Never auto-import API keys from files.
    await chrome.storage.local.set(patch);
    const state = await getState();
    fillCampaignForm(state.campaign || {});
    renderSites(state.sites || []);
    renderAccounts(state.accounts || []);
    renderLogs(state.logs || {});
    showStatus($('sitesStatus'), 'Config imported (passwords not imported for safety).');
  } catch (e) {
    showStatus($('sitesStatus'), 'Import failed: invalid JSON file.');
  }
}

async function copyGenerated() {
  const text = $('genOutput').value;
  if (!text) return;
  await navigator.clipboard.writeText(text);
  showStatus($('genStatus'), 'Copied.');
}

async function refreshApiSetupBanner() {
  const { groqApiKey } = await chrome.storage.local.get({ groqApiKey: '' });
  const banner = document.getElementById('setupBanner');
  if (banner) banner.style.display = String(groqApiKey || '').trim() ? 'none' : 'flex';
}

async function init() {
  const manifest = chrome.runtime.getManifest();
  $('version').textContent = `v${manifest.version}`;

  const state = await getState();
  fillCampaignForm(state.campaign || {});
  renderSites(state.sites || []);
  renderAccounts(state.accounts || []);
  renderLogs(state.logs || []);
  await refreshApiSetupBanner();

  $('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());
  const openOptionsFromBanner = document.getElementById('openOptionsFromBanner');
  if (openOptionsFromBanner) openOptionsFromBanner.addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('saveCampaign').addEventListener('click', saveCampaign);
  $('saveSites').addEventListener('click', saveSites);
  $('addAccount').addEventListener('click', () => $('accountsList').appendChild(accountRowTemplate({}))); 
  $('saveAccounts').addEventListener('click', saveAccounts);
  $('unlockVault').addEventListener('click', unlockVault);
  $('lockVault').addEventListener('click', lockVault);
  $('fillOtpBtn').addEventListener('click', fillOtpOnCurrentPage);
  $('addSite').addEventListener('click', () => $('sitesList').appendChild(siteRowTemplate({})));
  $('exportConfig').addEventListener('click', exportConfig);
  $('importConfig').addEventListener('click', () => $('importConfigFile').click());
  $('importConfigFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) await importConfigFile(file);
    e.target.value = '';
  });
  const runGuidedBtn = document.getElementById('runGuidedBtn');
  if (runGuidedBtn) runGuidedBtn.addEventListener('click', runGuidedAutofill);
  const savePublishedBtn = document.getElementById('savePublishedBtn');
  if (savePublishedBtn) savePublishedBtn.addEventListener('click', savePublishedUrl);
  $('autofillBtn').addEventListener('click', () => autofillCurrentPage());
  $('generateBtn').addEventListener('click', generateContent);
  $('copyGen').addEventListener('click', copyGenerated);
  $('applyGen').addEventListener('click', applyGeneratedToCampaign);
  $('logCurrent').addEventListener('click', logCurrentTab);
  $('exportLogs').addEventListener('click', exportLogs);
  $('clearLogs').addEventListener('click', clearLogs);

  // Helpful default prompt
  $('genPrompt').value = 'Create content for this business. Keep it natural and trustworthy for a real profile/listing.';
}

document.addEventListener('DOMContentLoaded', init);
