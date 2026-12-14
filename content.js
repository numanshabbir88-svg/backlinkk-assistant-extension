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

  function autofill(campaign) {
    const fields = collectFillableFields();
    let filledCount = 0;
    const filled = [];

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

      const ok = setNativeValue(el, value);
      if (ok) {
        filledCount++;
        filled.push({ label: label.slice(0, 60), tag: el.tagName.toLowerCase() });
        el.setAttribute('data-backlink-assistant-filled', '1');
        el.style.outline = '2px solid #67c7bf';
        el.style.outlineOffset = '1px';
        setTimeout(() => {
          if (el.getAttribute('data-backlink-assistant-filled') === '1') {
            el.style.outline = '';
            el.style.outlineOffset = '';
          }
        }, 2500);
      }
    }

    return { ok: true, filledCount, filled, url: location.href, title: document.title };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'AUTOFILL') {
      try {
        const result = autofill(msg.campaign || {});
        sendResponse(result);
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || String(e) });
      }
      return true;
    }
    if (msg?.type === 'PING_CONTENT') {
      sendResponse({ ok: true, url: location.href });
      return true;
    }
    return false;
  });
})();
