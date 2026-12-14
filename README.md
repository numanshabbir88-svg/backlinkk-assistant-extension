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

### 3) Watch-mode autofill on current page
Use **Open & Autofill (Watch)** with a target URL, or **Autofill current page** on an already open tab. The content script scans visible inputs/textareas/selects and fills likely matches for:
- Name / business name
- Email / phone
- Website URL
- Bio / about / description / message
- Category / keywords / address

It skips fields that already contain values. Sensitive fields (password/OTP/captcha) are **not auto-filled silently**.

### 4) Accounts / credentials / OTP (safe manual actions)
- **Accounts tab**: save login details per site URL (name, URL, username/email, password, notes).
- Passwords are stored **locally** in browser extension storage on that device/profile.
- Optional **master passphrase** encrypts saved passwords locally (AES-GCM). Unlock is required to fill encrypted passwords.
- Buttons (manual, visible): **Fill login on page**, **Fill password only**, **Fill code on current page** (OTP/verification code you paste).
- **Save published URL** logs the final profile/blog/listing URL after you publish.
- No CAPTCHA bypass. No automatic Gmail inbox reading in this version (Gmail OAuth code-reader can be added later).

### 5) AI content generation (Groq)
In **Settings** (`options page`), add your Groq API key. Then use **AI Generate** to create:
- Short bio
- About section
- Business listing description
- Blog post draft
- Anchor/title ideas

The prompt uses your saved campaign details for consistency.

### 6) Submission log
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

1. Add your Groq API key in Settings (once per user/browser profile).
2. Fill **Campaign** details.
3. Add target site in **Sites** and/or save account in **Accounts** (with site URL).
4. Paste target URL and click **Open & Autofill (Watch)** (or open page and click Autofill).
5. If login is needed, click **Fill login on page** / **Fill password only** (manual action).
6. If email/SMS code is needed, paste it into **Verification code / OTP** and click **Fill code on current page**.
7. Complete CAPTCHA/verification manually when required, review content, then submit/publish manually.
8. Click **Save published URL** to store the final live profile/blog/listing URL in logs.

## Notes on Gmail / "access to mails"

This version does **not** auto-connect to Gmail yet (no inbox access). For now you can paste verification codes into the **Accounts** tab and click **Fill code on current page**.
A safe next version can add **Google OAuth (user-approved)** to:
- detect verification emails
- extract confirmation links/codes
- show them in the extension for you to confirm/fill

It should not auto-bypass verification flows or CAPTCHAs.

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
