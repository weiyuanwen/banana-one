# Banana One: module layout and Messenger CRM integration

## Intent

Merge the standalone Chanh Dây Messenger CRM extension (`n-messenger-crm`) into Banana One and reorganise Banana One into one folder per feature, so each feature can be changed without touching the others. Banana One is positioned for the Chrome Web Store with a single purpose: **sales and advertising tools for businesses on Facebook and Zalo**.

## Decisions (from the conversation)

- Single purpose is Facebook/Zalo. Text editing (tab "Cơ bản") is restricted to Facebook and Zalo pages instead of every website.
- Layout approach 1: one folder per feature under `modules/`, shared code under `core/`, plain scripts sharing `globalThis` namespaces, no build step.
- Messenger CRM becomes a popup tab plus its existing full-page dashboard (the paginated table does not fit the popup).
- The Messenger tab sits behind the existing password unlock. It does not consume the 30-apply edit limit, which belongs to text/ads edits.
- Backend address, token and Facebook profile name are settings each business enters; nothing Chanh Dây-specific is hard-coded.
- Zalo has no feature yet; the layout leaves room for `modules/zalo/`.
- `n-messenger-crm` is archived, not developed further.

## Calls made by the builder

- The API is reached through CORS instead of a host permission, so the extension never asks for broad host access for an arbitrary backend URL. The Chanh Dây backend adds `chrome-extension://` origins to its CORS allow-list (token auth, no cookies, so this exposes nothing new).
- `optional_host_permissions` narrows to `https://*.facebook.com/*` and `https://*.zalo.me/*`; site authorisation (`BananaSites`) rejects other hosts.
- Messenger settings move to new storage keys (`banana.messenger.*`); the token is entered once again after install.
- The dashboard checks the popup's unlock session and the facebook.com site authorisation instead of running its own permission flow.
- The background auto-scan of the newest 100 conversations on Messenger load is kept, and still runs only after a manual scan has saved settings.
- The privacy policy and store listing need an update before submission (contact names and conversation IDs are sent to the business's own backend). This is noted in README; the published gist is not edited by this change.

## Layout

```
background/service-worker.js   importScripts core, then each module's background.js
core/
  router.js        one chrome.runtime.onMessage listener; modules call BananaRouter.on(type, handler)
  modules.js       module registry: content-script files in load order (single source for injection order)
  site-access.js   BananaSites (Facebook/Zalo only)
  edit-limit.js    BananaEditLimit (shared by text-editor and fb-ads)
  content/site-access.js   BananaSiteAccess + BANANA_PING in pages
modules/
  text-editor/    storage/rules.js, content/*.js, background.js, popup-panel.js
  fb-ads/         storage/ads-overrides.js, content/campaign-scanner.js, background.js, popup-panel.js
  messenger-crm/  content/scanner.js, services/settings.js, services/crm-api.js, background.js, popup-panel.js, dashboard/
popup/            shell only: unlock, tab switching, site access; panels come from modules
```

## Non-goals

- No Zalo feature.
- No change to how text edits or Ads overrides behave, beyond the Facebook/Zalo restriction.
- No bundler and no TypeScript.

## Verification

- `node scripts/verify-chrome.mjs` must keep passing. Its text fixture moves to the Facebook test origin, because 127.0.0.1 is no longer allowed. A Messenger fixture check is added: scan, batch sync to a local fake API, and the last-message label.
- Backend: a feature test asserts that the CORS preflight from a `chrome-extension://` origin is allowed.
