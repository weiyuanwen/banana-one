# Banana One

**One extension. Endless possibilities..** A lightweight Chrome Manifest V3 extension with sales and advertising tools for businesses on Facebook and Zalo: replace page text and Ads Manager display locally, sync Messenger contacts to your own CRM, and message customers on Messenger and Zalo.

The popup shows the active site and the number of saved edits for that page. Use Ctrl+Shift+E (Control+Shift+E on Mac) to start selecting text, or launch the picker from the popup.

## Install

1. Open chrome://extensions in Chrome.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this project folder.
4. Open or reload a Facebook or Zalo page.

## Use

1. Press **Ctrl+Shift+E** (Control+Shift+E on Mac), or open the Banana One popup and choose **Edit text on this page**.
2. Click the text element to edit.
3. Replace the text and choose **Apply**.
4. Reload the page to confirm the saved replacement is restored.
5. Reopen the popup to edit a saved replacement and choose **Apply**, or remove it.

Applying an edited saved replacement updates the current page immediately when the target still matches uniquely. The updated value is stored for the next reload as well.

Open the popup, choose a feature, then choose **Allow this site** to grant access to the current website (Facebook and Zalo only). Banana registers its scripts only for sites you authorize. Once allowed, the section is hidden and the site stays allowed; to revoke it, remove the site under Banana One → Details → Site access in `chrome://extensions`. Existing saved edits remain in local storage until removed.

The FB Ads tab changes only local browser display. It does not update Meta campaigns, budgets or account data.

## Messenger CRM

The **Messenger CRM** item in the popup menu opens a dashboard that scans the Messenger conversation list (facebook.com/messages) and saves each contact to your CRM backend: name, Messenger ID, conversation link, and the approximate time of the last message (from the relative label Messenger shows, such as "5 tuần trước", counted back from scan time). The backend keeps the first time it receives for each contact and never overwrites it; contacts saved before this field existed get it on their next scan. Message content is never read.

1. Open Messenger, open the popup and choose **Allow this site** for facebook.com.
2. Open **Messenger CRM** → **Connection settings**, and enter the API base URL (for example `https://api.example.vn/api`), the token, and the profile name shown on Messenger.
3. Choose **Scan and sync**. Every 100 contacts are saved as the scan goes; **Stop scan** stops and keeps what was saved.

After the first scan, the newest 100 conversations sync automatically whenever Messenger loads. With **Open Messenger…** turned on in the connection settings (off by default), Chrome opens Messenger each time it starts and syncs the newest 250. The backend must implement `POST /messenger/contacts/sync` and `GET /messenger/contacts` with bearer-token auth, and allow CORS from `chrome-extension://` origins (the extension does not request host access to the API).

## Zalo CRM

The **Zalo CRM** item opens a page that messages past customers (at least one delivered order) by phone number on Zalo Web.

1. Open `chat.zalo.me`, sign in, open the popup and choose **Allow this site**.
2. Open **Zalo CRM** → **Settings**: enter the Zalo account name exactly as Zalo Web shows it, the API address and token (shared with Messenger CRM), and the pauses, daily limit and waiting times.
3. Choose customers (search by name or phone number), write the message, send and confirm. Keep the page open while it runs.

Each customer's Zalo name, avatar link and result are saved to the backend; numbers that are not on Zalo or do not accept messages are marked blocked and not listed again. The backend must implement `GET /zalo/contacts` (with `search`) and `POST /zalo/contacts/{customer}/profile`, `/mark-sent` and `/mark-blocked`. Check with `node scripts/verify-zalo.mjs`.

Basic and FB Ads share a limit of 30 successful Apply actions. The count starts with the first save in this version and is stored locally in Chrome. Removing an edit or resetting a campaign does not reset the count. After the limit is reached, new edits are blocked and the extension displays an error. Existing saved edits can still be removed.

## Code layout

Plain scripts with no build step. Each feature lives in its own folder and shares code through `globalThis` namespaces.

- `core/`: shared code: the message router (`BananaRouter`), the content-script registry (`core/modules.js`, the single place that lists each module's page scripts in load order), site access limited to Facebook/Zalo (`BananaSites`), the edit limit, and the language engine (`core/i18n.js`).
- `modules/text-editor/`, `modules/fb-ads/`, `modules/messenger-crm/`, `modules/zalo-crm/` (no `background.js`): each has `background.js` (its message handlers), `popup-panel.js` (its view in the popup), and its page scripts under `content/`. Messenger CRM also has `services/` (settings and the CRM API client) and `dashboard/`.
- Language: English (default) or Vietnamese, switched with **VI | EN** at the top right of the popup or the dashboard; the choice applies everywhere, including the in-page editor. `core/i18n.js` holds the engine and shared strings; each module keeps its own strings in `modules/<name>/i18n.js`. Markup uses `data-i18n="key"` (plus `data-i18n-placeholder`, `-aria-label`, `-title`); code calls `BananaI18n.t("key", { name })`.
- `popup/`: shell only: the feature menu (choose a feature to open it, **‹ Back** or Escape to return), site access.

To add a module : create `modules/<name>/`, add its page scripts to `core/modules.js`, import its `background.js` in `background/service-worker.js`, add its menu item (`data-panel="<name>"`), panel and script tags to `popup/popup.html`, and put its Vietnamese and English strings in `modules/<name>/i18n.js`.

## Chrome Web Store

**Before the next submission**, update the privacy policy, the store data declarations and the single-purpose description: Messenger CRM sends contact names, conversation IDs and the text of bulk-sent messages to the backend the user configures.

The [submission guide](docs/STORE-SUBMISSION.md) includes listing and privacy declarations. The [privacy policy](docs/PRIVACY.md) is also [published online](https://gist.github.com/weiyuanwen/feb18d68a5affc5397aa0278d831c6c3). Run `node scripts/package-store.mjs` to produce a ZIP with the manifest at its root.

For an isolated Chrome check, run `node scripts/verify-chrome.mjs`. Set `CHROME_BIN` to override the Chrome executable path. This check uses a fixture origin pregranted in a temporary build because headless Chrome cannot accept the native permission prompt.

Rules are stored in chrome.storage.local and scoped to the current URL, including its query parameters (parameter order is normalized) and excluding its fragment. If a page changes its structure and a saved target no longer identifies exactly one element, the extension skips that rule. Remove the stale rule and select the updated element again.

The extension runs only on Facebook and Zalo pages over HTTPS.
