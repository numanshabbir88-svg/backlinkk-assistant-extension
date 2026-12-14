# Backlink Assistant (Browser Extension MVP)

A **human-in-the-loop** Chrome/Edge extension (Manifest V3) for SEO off-page workflows:
- Save a campaign (website/business/bio/description/keywords)
- Keep a list of backlink sites (profile, business listing, blog, etc.)
- Autofill common signup/profile/listing fields on open pages
- Generate bios, about sections, descriptions, and blog drafts using **Groq**
- Log submissions and export CSV

> This tool is designed to assist real manual outreach/profile work. It does **not** bypass CAPTCHAs, OTP/email verification, or anti-bot protections.

## What it does (MVP)

### 1) Campaign manager
Stores your reusable business details:
- Website, business name, contact, email, phone
- Niche and target keywords
- Bio/about and business description
- Address

### 2) Backlink site list
- Add the sites you use for backlinking
- Mark type/action (profile, listing, blog, etc.)
- Open site in a new tab
- Keep notes per site

### 3) Autofill on current page
When you click **Autofill current page**, the content script scans visible inputs/textareas/selects and fills likely matches for:
- Name / business name
- Email / phone
- Website URL
- Bio / about / description / message
- Category / keywords / address

It skips fields that already contain values and avoids obvious sensitive fields (password/OTP/captcha).

### 4) AI content generation (Groq)
In **Settings** (`options page`), add your Groq API key. Then use **AI Generate** to create:
- Short bio
- About section
- Business listing description
- Blog post draft
- Anchor/title ideas

The prompt uses your saved campaign details for consistency.

### 5) Submission log
- Log current tab after submission/profile creation
- Track status/notes manually (MVP)
- Export logs to CSV

## Install (Chrome / Edge)

1. Open `chrome://extensions` (or `edge://extensions`)
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this folder:
   `backlink-assistant-extension`
5. Pin the extension and open it

## Setup (API key is per-user)

1. Install/load the extension in Chrome/Edge.
2. On first install, the extension opens **Settings** and asks for your **Groq API key**.
3. Paste your own Groq API key and click **Save settings**.
4. The key is stored **locally in your browser's extension storage on your device** (it is saved automatically after you save it once).
5. (Optional) change model (default: `llama-3.3-70b-versatile`).
6. Open the popup and fill your **Campaign** details.

**Privacy/safety:** Each user must add their own API key. The key is not shared, not included in config export, and is only sent to Groq when you click **Generate with Groq**.

## Recommended workflow (human-in-the-loop)

1. Open a target backlink site from the **Sites** tab
2. Sign in / create account manually (CAPTCHA/OTP if any)
3. Go to profile/listing/blog form
4. Click **Autofill current page**
5. Use **AI Generate** for bio/description/blog draft if needed
6. **Review and edit** content
7. Submit manually
8. Click **Log current tab**

## Notes on Gmail / "access to mails"

This MVP does **not** auto-connect to Gmail yet. A safe next version can add **Google OAuth (user-approved)** to:
- detect verification emails
- extract confirmation links
- show them in the extension for you to click

It should not auto-bypass verification flows.

## Notes on "access to extensions"

Browsers do not allow one extension to control other extensions arbitrarily.  
If you need extra capabilities, build them into this extension (with explicit permissions) instead.

## Recommended companion extension (manual use)

- **Buster: Captcha Solver for Humans** (Chrome Web Store): https://chromewebstore.google.com/detail/buster-captcha-solver-for/mpbjkejclgfgadiemmefgebjfooflfhl?hl=en&pli=1

This can be installed separately by the user as a **manual accessibility/helper tool** during legitimate signup flows.  
Backlink Assistant does **not** control Buster, does **not** automate CAPTCHA bypass, and does **not** integrate with third-party extensions. Always follow each website's terms and use human review.

## Project files

- `manifest.json` - MV3 extension config
- `popup.html/css/js` - main UI (campaign, sites, AI generate, logs)
- `options.html/js` - Groq settings
- `background.js` - Groq API calls + storage defaults
- `content.js` - page form detection/autofill

## Suggested next upgrades

- Per-site field mapping editor (CSS selectors / custom rules)
- Gmail OAuth verification-link helper
- Better status pipeline (pending / verified / live / removed)
- Backlink checker (visit URL and verify link exists)
- Multi-profile support (multiple businesses/clients)
- Template variables for anchor/text rotation (safe, non-spammy)
- Local encryption for sensitive fields
