# Banana One

**One extension. Endless possibilities..** A lightweight Chrome Manifest V3 extension with sales and advertising tools for businesses on Facebook, Zalo and TikTok Ads: replace page text and Ads Manager display locally, sync Messenger contacts to your own CRM, and message customers on Messenger and Zalo.

The popup shows the active site and the number of saved edits for that page. Use Ctrl+Shift+E (Control+Shift+E on Mac) to start selecting text, or launch the picker from the popup.

## Install

1. Open chrome://extensions in Chrome.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this project folder.
4. Open or reload a Facebook, Zalo or TikTok Ads page.

## Use

1. Press **Ctrl+Shift+E** (Control+Shift+E on Mac), or open the Banana One popup and choose **Edit text on this page**.
2. Click the text element to edit.
3. Replace the text and choose **Apply**.
4. Reload the page to confirm the saved replacement is restored.
5. Reopen the popup to edit a saved replacement and choose **Apply**, or remove it.

Applying an edited saved replacement updates the current page immediately when the target still matches uniquely. The updated value is stored for the next reload as well.

Open the popup on any website (http or https) and choose **Allow this site** above the feature menu to grant access to the current website. Only the Edit page text scripts run outside Facebook, Zalo and ads.tiktok.com. Banana registers its scripts only for sites you authorize. Once allowed, the section is hidden and the site stays allowed; to revoke it, remove the site under Banana One → Details → Site access in `chrome://extensions`. Existing saved edits remain in local storage until removed.

The Facebook Ads tab changes only local browser display. It does not update Meta campaigns, budgets or account data.

**TikTok → TikTok Ads** does the same for the table open in TikTok Ads Manager (`ads.tiktok.com/…/manage/…`): it reads every column turned on there, scrolling the table sideways once because TikTok only renders the columns in view, and saves only the cells you change. Check with `node scripts/verify-tiktok.mjs`.

## Messenger Sales

The **Messenger Sales** item in the popup menu opens a dashboard that scans the Messenger conversation list (facebook.com/messages) and saves each contact to your CRM backend: name, Messenger ID, conversation link, and the approximate time of the last message (from the relative label Messenger shows, such as "5 tuần trước", counted back from scan time). The backend keeps the first time it receives for each contact and never overwrites it; contacts saved before this field existed get it on their next scan. Message content is never read.

1. Open Messenger, open the popup and choose **Allow this site** for facebook.com.
2. Open **Messenger Sales** → **Connection settings**, and enter the API base URL (for example `https://api.example.vn/api`), the token, and the profile name shown on Messenger.
3. Choose **Scan and sync**. Every 100 contacts are saved as the scan goes; **Stop scan** stops and keeps what was saved.

After the first scan, the newest 100 conversations sync automatically whenever Messenger loads. With **Open Messenger…** turned on in the connection settings (off by default), Chrome opens Messenger each time it starts and syncs the newest 250. The backend must implement `POST /messenger/contacts/sync` and `GET /messenger/contacts` with bearer-token auth, and allow CORS from `chrome-extension://` origins (the extension does not request host access to the API).

## Zalo Sales

The **Zalo Sales** item opens a page that messages past customers (at least one delivered order) by phone number on Zalo Web.

1. Open `chat.zalo.me`, sign in, open the popup and choose **Allow this site**.
2. Open **Zalo Sales** → **Settings**: enter the Zalo account name exactly as Zalo Web shows it, the API address and token (shared with Messenger Sales), and the pauses, daily limit and waiting times.
3. Choose customers (search by name or phone number), write the message, send and confirm. Keep the page open while it runs.

Each customer's Zalo name, avatar link and result are saved to the backend; numbers that are not on Zalo or do not accept messages are marked blocked and not listed again. The backend must implement `GET /zalo/contacts` (with `search`) and `POST /zalo/contacts/{customer}/profile`, `/mark-sent` and `/mark-blocked`. Check with `node scripts/verify-zalo.mjs`.

## Schedule

In step 3 (**Send**) of Messenger Sales and Zalo Sales, **Schedule** takes a start time and an optional end time. **Save** stores the current message, image, filters and ticked contacts, and the extension then sends without asking again: every day between the two times, or only today until 00:00 when the end time is empty. It goes through the list until the time is over, the list ends, **Stop sending** is pressed, or too many contacts in a row fail; Zalo's daily limit applies too. The next day it continues with those who have not received the message.

The computer must be awake with Chrome open. A chrome.alarms alarm checks every minute and opens the page if it was not open yet that day. Each channel has one page: a second one, such as a tab Chrome restores, closes itself. Closing the page stops that day's sending; opening it again within the hours resumes it. Messenger and Zalo take turns, because a send needs its tab on screen. The code is in `core/schedule.js`.

Edit page text, Facebook Ads and TikTok Ads share a limit of 30 successful Apply actions. The count starts with the first save in this version and is stored locally in Chrome. Removing an edit or resetting a campaign does not reset the count. After the limit is reached, new edits are blocked and the extension displays an error. Existing saved edits can still be removed.

## Code layout

Plain scripts with no build step. Each feature lives in its own folder and shares code through `globalThis` namespaces.

- `core/`: shared code: the message router (`BananaRouter`), the content-script registry (`core/modules.js`, the single place that lists each module's page scripts in load order), site access per website the user allows (`BananaSites`; modules without `anySite` only load on Facebook, Zalo and TikTok Ads), the edit limit, and the language engine (`core/i18n.js`).
- `modules/text-editor/`, `modules/fb-ads/`, `modules/tiktok-ads/`, `modules/messenger-crm/`, `modules/zalo-crm/` (no `background.js`): each has `background.js` (its message handlers), `popup-panel.js` (its view in the popup), and its page scripts under `content/`. Messenger Sales also has `services/` (settings and the CRM API client) and `dashboard/`.
- Language: English (default) or Vietnamese, switched with **VI | EN** at the top right of the popup or the dashboard; the choice applies everywhere, including the in-page editor. `core/i18n.js` holds the engine and shared strings; each module keeps its own strings in `modules/<name>/i18n.js`. Markup uses `data-i18n="key"` (plus `data-i18n-placeholder`, `-aria-label`, `-title`); code calls `BananaI18n.t("key", { name })`.
- `popup/`: shell only: the feature menu (choose a feature to open it, **‹ Back** or Escape to return), site access.

To add a module : create `modules/<name>/`, add its page scripts to `core/modules.js`, import its `background.js` in `background/service-worker.js`, add its menu item (`data-panel="<name>"`), panel and script tags to `popup/popup.html`, and put its Vietnamese and English strings in `modules/<name>/i18n.js`.

## Chrome Web Store

**Before the next submission**, update the privacy policy, the store data declarations and the single-purpose description: Messenger Sales sends contact names, conversation IDs and the text of bulk-sent messages to the backend the user configures.

The [submission guide](docs/STORE-SUBMISSION.md) includes listing and privacy declarations. The [privacy policy](docs/PRIVACY.md) is also [published online](https://gist.github.com/weiyuanwen/feb18d68a5affc5397aa0278d831c6c3). Run `node scripts/package-store.mjs` to produce a ZIP with the manifest at its root.

For an isolated Chrome check, run `node scripts/verify-chrome.mjs`. Set `CHROME_BIN` to override the Chrome executable path. This check uses a fixture origin pregranted in a temporary build because headless Chrome cannot accept the native permission prompt.

Rules are stored in chrome.storage.local and scoped to the current URL, including its query parameters (parameter order is normalized) and excluding its fragment. If a page changes its structure and a saved target no longer identifies exactly one element, the extension skips that rule. Remove the stale rule and select the updated element again.

A replacement is written into the page's own text nodes, so it scrolls and wraps with the page. A paragraph with links or bold text is edited as one text: words that stay keep their link or bold, and new words take the place of the ones they replace. A replacement shows only while the page has the original text in that place; when the page puts other text there (a pinned table of contents, a live figure), that text is left alone and can have its own edit.

On Facebook, editing a person's or page's name (a title, or the text of a link to a profile) changes every place on that page that shows exactly this name, including posts that load later. Messenger Sales, Zalo Sales and Facebook Ads always read the page's own text, never an edit.

Edit page text runs on any http or https website the user allows, except the Chrome Web Store. Everything else runs only on Facebook, Zalo and TikTok Ads over HTTPS.
