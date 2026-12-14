(() => {
  if (window.__backlinkAssistantLoaded) return;
  window.__backlinkAssistantLoaded = true;

  function norm(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[_-]+/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isFillable(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (!isVisible(el)) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea' || tag === 'select') return true;
    if (tag !== 'input') return false;
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return ['text', 'email', 'url', 'tel', 'search', 'name', ''].includes(type);
  }

  function getLabelText(el) {
    const parts = [];
    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label) parts.push(label.innerText || label.textContent || '');
    }
    const parentLabel = el.closest('label');
    if (parentLabel) parts.push(parentLabel.innerText || parentLabel.textContent || '');
    if (el.getAttribute('aria-label')) parts.push(el.getAttribute('aria-label'));
    if (el.getAttribute('placeholder')) parts.push(el.getAttribute('placeholder'));
    if (el.getAttribute('name')) parts.push(el.getAttribute('name'));
    if (el.id) parts.push(el.id);
    // Nearby text (sometimes label is sibling)
    const prev = el.previousElementSibling;
    if (prev && prev.textContent && prev.textContent.length < 120) parts.push(prev.textContent);
    return norm(parts.join(' '));
  }

  function setNativeValue(el, value) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'select') {
      // try to pick a matching option if exact value not obvious; fallback to leaving as-is
      const valNorm = norm(value);
      let match = null;
      for (const opt of Array.from(el.options || [])) {
        const hay = norm(opt.value + ' ' + opt.textContent);
        if (hay && valNorm && (hay.includes(valNorm) || valNorm.includes(hay))) { match = opt; break; }
      }
      if (match) {
        el.value = match.value;
      } else {
        return false;
      }
    } else {
      const proto = tag === 'textarea' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, value);
      else el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }

  function pickValueForField(label, campaign, url) {
    const l = label;
    const siteName = location.hostname.replace(/^www\./, '');

    const rules = [
      { re: /\b(first name|given name)\b/, value: (campaign.contactName || '').split(/\s+/)[0] || '' },
      { re: /\b(last name|surname|family name)\b/, value: (campaign.contactName || '').split(/\s+/).slice(1).join(' ') || '' },
      { re: /\b(full name|your name|contact name|name)\b/, value: campaign.contactName || campaign.businessName || '' },
      { re: /\b(email|e mail)\b/, value: campaign.email || '' },
      { re: /\b(phone|mobile|telephone|tel)\b/, value: campaign.phone || '' },
      { re: /\b(website|site url|web address|homepage|url|link)\b/, value: campaign.websiteUrl || '' },
      { re: /\b(company|business name|organization|organisation|brand)\b/, value: campaign.businessName || '' },
      { re: /\b(tagline|headline|title)\b/, value: (campaign.bio || '').split(/[.!?]/)[0].slice(0, 120) || campaign.businessName || '' },
      { re: /\b(category|niche|industry)\b/, value: campaign.niche || '' },
      { re: /\b(keyword|keywords|tags)\b/, value: campaign.keywords || '' },
      { re: /\b(address|location|city|country)\b/, value: campaign.address || '' },
      { re: /\b(about|bio|biography|profile description|company description|business description|description|summary|message)\b/, value: campaign.description || campaign.bio || '' }
    ];

    for (const rule of rules) {
      if (rule.re.test(l) && rule.value) return rule.value;
    }

    // URL field fallback: if element looks like URL but label was weak
    if (/https?:\/\//.test(campaign.websiteUrl || '') && /\burl|link|website\b/.test(l)) return campaign.websiteUrl;
    // Generic message field on blog/contact forms
    if (/\b(comment|post|article|content|body)\b/.test(l) && campaign.description) return campaign.description;
    return '';
  }

  function collectFillableFields() {
    const selectors = 'input, textarea, select';
    return Array.from(document.querySelectorAll(selectors)).filter(isFillable);
  }

  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  function ensureOverlay() {
    let box = document.getElementById('__backlink_assistant_overlay');
    if (box) return box;
    box = document.createElement('div');
    box.id = '__backlink_assistant_overlay';
    box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:360px;background:#134e4a;color:#fff;padding:12px 14px;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.25);font:13px/1.4 Segoe UI,Arial,sans-serif;';
    box.innerHTML = '<div style="font-weight:700;margin-bottom:4px;">Backlink Assistant</div><div id="__backlink_assistant_overlay_text">Ready</div>';
    document.documentElement.appendChild(box);
    return box;
  }
  function setOverlay(text) {
    const box = ensureOverlay();
    const t = box.querySelector('#__backlink_assistant_overlay_text');
    if (t) t.textContent = text;
    box.style.display = 'block';
  }
  function hideOverlayLater() {
    const box = document.getElementById('__backlink_assistant_overlay');
    if (!box) return;
    setTimeout(() => { if (box) box.style.display = 'none'; }, 3500);
  }

  async function autofill(campaign, options = {}) {
    const watch = !!options.watch;
    const fields = collectFillableFields();
    let filledCount = 0;
    const filled = [];

    if (watch) setOverlay(`Found ${fields.length} field(s). Starting visible autofill...`);

    for (const el of fields) {
      // Skip if already has meaningful value (don't overwrite user input)
      const current = (el.value || '').trim();
      if (current && current.length > 2) continue;

      const label = getLabelText(el);
      if (!label) continue;
      // Avoid password/otp/sensitive fields by label heuristics
      if (/\b(password|otp|verification code|captcha|2fa|credit card|card number|cvv)\b/.test(label)) continue;

      const value = pickValueForField(label, campaign, location.href);
      if (!value) continue;

      if (watch) {
        try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
        el.style.outline = '3px solid #f59e0b';
        el.style.outlineOffset = '2px';
        setOverlay(`Filling: ${label.slice(0, 50)}...`);
        await sleep(450);
      }

      const ok = setNativeValue(el, value);
      if (ok) {
        filledCount++;
        filled.push({ label: label.slice(0, 60), tag: el.tagName.toLowerCase() });
        el.setAttribute('data-backlink-assistant-filled', '1');
        el.style.outline = '3px solid #22c55e';
        el.style.outlineOffset = '2px';
        if (watch) {
          setOverlay(`Filled ${filledCount}: ${label.slice(0, 45)}`);
          await sleep(350);
        }
        setTimeout(() => {
          if (el.getAttribute('data-backlink-assistant-filled') === '1') {
            el.style.outline = '';
            el.style.outlineOffset = '';
          }
        }, watch ? 4000 : 2500);
      } else if (watch) {
        el.style.outline = '';
        el.style.outlineOffset = '';
      }
    }

    if (watch) {
      setOverlay(`Done. Filled ${filledCount} field(s). Review & submit manually. After publish, open extension and click "Save published URL".`);
      hideOverlayLater();
    }
    return { ok: true, filledCount, filled, url: location.href, title: document.title };
  }

  function findPasswordField() {
    const candidates = Array.from(document.querySelectorAll('input[type="password"]')).filter(isVisible).filter(el => !el.disabled && !el.readOnly);
    return candidates[0] || null;
  }

  function findUsernameField() {
    const fields = collectFillableFields();
    const scored = [];
    for (const el of fields) {
      if ((el.getAttribute('type') || '').toLowerCase() === 'password') continue;
      const label = getLabelText(el);
      let score = 0;
      if (/\b(email|e mail)\b/.test(label)) score += 5;
      if (/\b(username|user name|login|account)\b/.test(label)) score += 4;
      if ((el.getAttribute('type') || '').toLowerCase() === 'email') score += 4;
      if (/\b(name)\b/.test(label)) score += 1;
      if (score > 0) scored.push({ el, score });
    }
    scored.sort((a,b)=>b.score-a.score);
    return scored[0]?.el || null;
  }

  function findOtpField() {
    const fields = collectFillableFields();
    const scored = [];
    for (const el of fields) {
      const label = getLabelText(el);
      const type = (el.getAttribute('type') || '').toLowerCase();
      let score = 0;
      if (/\b(otp|one time|verification code|verify code|code|2fa|auth code|security code)\b/.test(label)) score += 6;
      if (/\b(otp|code)\b/.test((el.name||'') + ' ' + (el.id||''))) score += 3;
      if (el.getAttribute('autocomplete') === 'one-time-code') score += 8;
      if (type === 'tel' || type === 'number' || type === 'text') score += 1;
      if (score > 0) scored.push({ el, score });
    }
    scored.sort((a,b)=>b.score-a.score);
    return scored[0]?.el || null;
  }

  async function fillLogin(credentials = {}, options = {}) {
    const watch = !!options.watch;
    let filled = 0;
    const userEl = findUsernameField();
    const passEl = findPasswordField();
    if (userEl && credentials.username) {
      if (watch) { try { userEl.scrollIntoView({behavior:'smooth', block:'center'});} catch(_){}; setOverlay('Filling username/email...'); await sleep(300); }
      if (setNativeValue(userEl, credentials.username)) { filled++; userEl.style.outline='3px solid #22c55e'; setTimeout(()=>userEl.style.outline='',2000); }
    }
    if (passEl && credentials.password) {
      if (watch) { try { passEl.scrollIntoView({behavior:'smooth', block:'center'});} catch(_){}; setOverlay('Filling password (manual action)...'); await sleep(300); }
      if (setNativeValue(passEl, credentials.password)) { filled++; passEl.style.outline='3px solid #22c55e'; setTimeout(()=>passEl.style.outline='',2000); }
    }
    if (watch) { setOverlay(filled ? `Filled ${filled} login field(s). Review and submit manually.` : 'No login fields found.'); hideOverlayLater(); }
    return { ok: true, filledCount: filled, url: location.href };
  }

  async function fillPasswordOnly(password, options = {}) {
    const watch = !!options.watch;
    const passEl = findPasswordField();
    if (!passEl) return { ok: false, error: 'No password field found on this page.' };
    if (watch) { try { passEl.scrollIntoView({behavior:'smooth', block:'center'});} catch(_){}; setOverlay('Filling password (manual action)...'); await sleep(250); }
    const ok = setNativeValue(passEl, password);
    if (ok) { passEl.style.outline='3px solid #22c55e'; setTimeout(()=>passEl.style.outline='',2000); }
    if (watch) { setOverlay(ok ? 'Password filled. Review and submit manually.' : 'Could not fill password field.'); hideOverlayLater(); }
    return { ok: !!ok, filledCount: ok ? 1 : 0, url: location.href };
  }

  async function fillOtpCode(code, options = {}) {
    const watch = !!options.watch;
    const el = findOtpField();
    if (!el) return { ok: false, error: 'No verification/OTP code field found on this page.' };
    if (watch) { try { el.scrollIntoView({behavior:'smooth', block:'center'});} catch(_){}; setOverlay('Filling verification code...'); await sleep(250); }
    const ok = setNativeValue(el, code);
    if (ok) { el.style.outline='3px solid #22c55e'; setTimeout(()=>el.style.outline='',2000); }
    if (watch) { setOverlay(ok ? 'Verification code filled. Review and submit manually.' : 'Could not fill code field.'); hideOverlayLater(); }
    return { ok: !!ok, filledCount: ok ? 1 : 0, url: location.href };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'AUTOFILL') {
      (async () => {
        try {
          const result = await autofill(msg.campaign || {}, msg.options || {});
          sendResponse(result);
        } catch (e) {
          sendResponse({ ok: false, error: e?.message || String(e) });
        }
      })();
      return true;
    }
    if (msg?.type === 'FILL_LOGIN') {
      (async () => {
        try { sendResponse(await fillLogin(msg.credentials || {}, msg.options || { watch: true })); }
        catch (e) { sendResponse({ ok:false, error: e?.message || String(e) }); }
      })();
      return true;
    }
    if (msg?.type === 'FILL_PASSWORD') {
      (async () => {
        try { sendResponse(await fillPasswordOnly(msg.password || '', msg.options || { watch: true })); }
        catch (e) { sendResponse({ ok:false, error: e?.message || String(e) }); }
      })();
      return true;
    }
    if (msg?.type === 'FILL_OTP') {
      (async () => {
        try { sendResponse(await fillOtpCode(msg.code || '', msg.options || { watch: true })); }
        catch (e) { sendResponse({ ok:false, error: e?.message || String(e) }); }
      })();
      return true;
    }
    if (msg?.type === 'PING_CONTENT') {
      sendResponse({ ok: true, url: location.href });
      return true;
    }
    return false;
  });

  // Auto-run guided autofill if popup requested it (works even if popup closes after opening tab)
  (async () => {
    try {
      const data = await chrome.storage.local.get({ pendingGuidedAutofill: null, campaign: {} });
      const pending = data.pendingGuidedAutofill;
      if (!pending || !pending.url) return;
      const age = Date.now() - (pending.createdAt || 0);
      if (age > 2 * 60 * 1000) return; // stale
      const pendingHost = new URL(pending.url).hostname.replace(/^www\./,'');
      const curHost = location.hostname.replace(/^www\./,'');
      const sameUrl = location.href.startsWith(pending.url) || pending.url.startsWith(location.href);
      if (!sameUrl && pendingHost !== curHost) return;
      await chrome.storage.local.set({ pendingGuidedAutofill: null });
      setOverlay('Backlink Assistant: page loaded. Starting visible autofill (watch mode)...');
      await sleep(1200);
      await autofill(data.campaign || {}, { watch: true });
    } catch (_) {}
  })();
})();
