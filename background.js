const DEFAULT_SETTINGS = {
  groqApiKey: '',
  groqModel: 'llama-3.3-70b-versatile',
  defaultLanguage: 'English',
  systemPrompt: 'You are an SEO assistant helping a real business create legitimate profile and listing content. Write natural, accurate, non-spammy copy. Avoid keyword stuffing, false claims, and fake credentials. Follow the requested format and length.'
};

chrome.runtime.onInstalled.addListener(async (details) => {
  const current = await chrome.storage.local.get(null);
  const toSet = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (current[k] === undefined) toSet[k] = v;
  }
  if (current.campaign === undefined) {
    toSet.campaign = {
      campaignName: '',
      websiteUrl: '',
      businessName: '',
      contactName: '',
      email: '',
      phone: '',
      niche: '',
      keywords: '',
      bio: '',
      description: '',
      address: ''
    };
  }
  if (current.sites === undefined) toSet.sites = [];
  if (current.logs === undefined) toSet.logs = [];
  if (Object.keys(toSet).length) await chrome.storage.local.set(toSet);

  // On first install, open setup so the user can add their own API key (stored locally).
  if (details.reason === 'install') {
    const { groqApiKey } = await chrome.storage.local.get({ groqApiKey: '' });
    if (!groqApiKey) {
      chrome.runtime.openOptionsPage();
    }
  }
});

function buildPrompt(payload, campaign, settings) {
  const { type, tone, instructions } = payload;
  const lang = settings.defaultLanguage || 'English';
  const keywords = campaign.keywords || '';
  const common = [
    `Language: ${lang}`,
    `Tone: ${tone || 'professional'}`,
    `Business name: ${campaign.businessName || ''}`,
    `Website: ${campaign.websiteUrl || ''}`,
    `Niche: ${campaign.niche || ''}`,
    `Target keywords: ${keywords}`,
    `Contact/location context: ${campaign.address || ''}`,
    `Existing bio: ${campaign.bio || ''}`,
    `Existing description: ${campaign.description || ''}`
  ].join('\n');

  const asks = {
    bio: 'Write a short bio (60-120 words) for profile/about fields. Return plain text only.',
    about: 'Write an "About" section (120-200 words) suitable for a profile page. Return plain text.',
    description: 'Write a business listing description (120-220 words). Include the website naturally once. Return plain text.',
    blog: 'Write an original SEO blog post draft (500-800 words) with a clear title, short intro, 3-5 H2 sections, and a natural concluding mention of the website. Use markdown.',
    anchor: 'Generate 10 natural anchor text/title ideas for backlinks and profile links. Return a numbered list.'
  };

  return `${asks[type] || asks.description}\n\nBusiness context:\n${common}\n\nExtra instructions from user:\n${instructions || 'None'}\n\nQuality rules:\n- Human, credible, and specific\n- No spammy keyword stuffing\n- No fake awards/certifications/claims\n- Make it ready to paste after light review`;
}

async function generateWithGroq(payload) {
  const data = await chrome.storage.local.get({ ...DEFAULT_SETTINGS, campaign: {} });
  const apiKey = (data.groqApiKey || '').trim();
  if (!apiKey) {
    throw new Error('Groq API key is missing. Open Settings and add your key first.');
  }
  const model = (data.groqModel || DEFAULT_SETTINGS.groqModel).trim();
  const systemPrompt = data.systemPrompt || DEFAULT_SETTINGS.systemPrompt;
  const userPrompt = buildPrompt(payload, data.campaign || {}, data);

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch (_) { json = null; }

  if (!res.ok) {
    const msg = (json && (json.error?.message || json.message)) || text.slice(0, 400);
    throw new Error(`Groq API error (${res.status}): ${msg}`);
  }

  const content = json?.choices?.[0]?.message?.content;
  if (!content) throw new Error('Groq returned no content.');
  return content.trim();
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg?.type === 'GENERATE_CONTENT') {
        const content = await generateWithGroq(msg.payload || {});
        sendResponse({ ok: true, content });
        return;
      }
      if (msg?.type === 'GET_STATE') {
        const data = await chrome.storage.local.get(null);
        sendResponse({ ok: true, data });
        return;
      }
      if (msg?.type === 'PING') {
        sendResponse({ ok: true });
        return;
      }
      sendResponse({ ok: false, error: 'Unknown message type' });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true; // async response
});
