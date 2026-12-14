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
  const data = await chrome.storage.local.get({ campaign: {}, sites: [], logs: [], groqModel: 'llama-3.3-70b-versatile', defaultLanguage: 'English', systemPrompt: '' });
  const safe = {
    campaign: data.campaign || {},
    sites: data.sites || [],
    logs: data.logs || [],
    groqModel: data.groqModel || '',
    defaultLanguage: data.defaultLanguage || '',
    systemPrompt: data.systemPrompt || ''
    // groqApiKey intentionally excluded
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
    if (typeof data.groqModel === 'string' && data.groqModel) patch.groqModel = data.groqModel;
    if (typeof data.defaultLanguage === 'string' && data.defaultLanguage) patch.defaultLanguage = data.defaultLanguage;
    if (typeof data.systemPrompt === 'string' && data.systemPrompt) patch.systemPrompt = data.systemPrompt;
    // Never auto-import API keys from files.
    await chrome.storage.local.set(patch);
    const state = await getState();
    fillCampaignForm(state.campaign || {});
    renderSites(state.sites || []);
    renderLogs(state.logs || {});
    showStatus($('sitesStatus'), 'Config imported.');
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
  renderLogs(state.logs || []);
  await refreshApiSetupBanner();

  $('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());
  const openOptionsFromBanner = document.getElementById('openOptionsFromBanner');
  if (openOptionsFromBanner) openOptionsFromBanner.addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('saveCampaign').addEventListener('click', saveCampaign);
  $('saveSites').addEventListener('click', saveSites);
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
