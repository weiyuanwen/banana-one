# Module layout + Messenger CRM Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Reorganise Banana One into `core/` + `modules/` and add the Messenger CRM module.

**Architecture:** Plain MV3 scripts sharing `globalThis` namespaces; `core/modules.js` is the single list of content-script files; `core/router.js` dispatches runtime messages to module handlers.

**Tech Stack:** Chrome MV3, vanilla JS. Backend: Laravel 13.

**Spec:** docs/superpowers/specs/2026-12-24-modules-messenger-crm-design.md

## Global Constraints

- No build step; every file loads as a classic script.
- Messages keep their existing `type` names (`SAVE_RULE`, `SCAN_FB_ADS_CAMPAIGNS`, `MESSENGER_SYNC_BATCH`, …).
- Storage keys of existing features are unchanged (`tamplebanana.rules.v1`, the ads key, `banana.authorizedSites.v1`, the edit-limit key).

## Review Focus

- Existing users who authorised a non-Facebook/Zalo site: `reconcile()` must revoke it cleanly instead of throwing.
- The content-script file list changes: already-registered scripts must be updated (`updateContentScripts`) on startup, or pages load stale paths.
- The popup with three tabs: keyboard arrow navigation must cycle through all of them.
- The scanner running inside every authorised facebook.com page must stay inert until it receives a message.
- The CRM API is unreachable or the token is wrong: the dashboard shows the mapped error, not a stuck spinner.

### Task 1: Move into core/ and modules/ (no behaviour change)
- `git mv` storage/content files into the layout from the spec; split `content/content-script.js` into the ping (core) and the text-editor listener; split the service worker's handlers into each module's `background.js` via `core/router.js`; split `popup.js` into the shell and `modules/*/popup-panel.js`.
- Update `package-store.mjs`, `package-encoded.mjs` and `verify-chrome.mjs` entry lists to `core`, `modules`.
- Verify: `node scripts/verify-chrome.mjs`. Expected: the same output as the baseline.

### Task 2: Restrict to Facebook/Zalo
- `BananaSites.siteForUrl` returns null for other hosts; manifest `optional_host_permissions` narrows; `reconcile()` revokes stored sites that are no longer allowed.
- Move the verify text fixture to the Facebook test origin; add a check that `siteForUrl("https://example.com/")` is null.
- Verify: `node scripts/verify-chrome.mjs` passes.

### Task 3: Messenger CRM module
- Port the scanner, the API client (`services/crm-api.js`: `syncBatch`, `listContacts`), settings (`services/settings.js`), the background handlers (`MESSENGER_SYNC_BATCH`, auto-scan) and the dashboard from n-messenger-crm; add the popup tab.
- Verify: add a Messenger fixture in `verify-chrome.mjs` (a conversation grid with abbr labels, plus a local fake API with CORS) asserting that the batch arrives with `last_message_label`; the full suite passes.

### Task 4: Backend CORS for extensions
- `config/cors.php`: `allowed_origins_patterns` includes `#^chrome-extension://[a-p]{32}$#`. Test: an OPTIONS preflight from an extension origin returns `Access-Control-Allow-Origin`.
- Verify: `php artisan test` passes.

### Task 5: Docs
- README: modules, Facebook/Zalo scope, Messenger setup, and a privacy-policy update note before store submission.
