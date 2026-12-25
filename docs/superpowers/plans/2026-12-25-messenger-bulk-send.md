# Messenger Bulk Send Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Gửi tin nhắn" tab to the Messenger CRM dashboard that sends one composed text+image message to a batch of not-yet-sent CRM contacts, one Messenger tab at a time with a delay between sends, marking each as sent on the backend so no run ever messages the same person twice.

**Architecture:** A new `bulk-send.js`, loaded by the existing dashboard page, drives the whole run in the foreground (same pattern as the existing scan/Stop) — it fetches the not-yet-sent pool from the backend (companion plan: `~/Documents/GitHub/chanhdayngocthuytien/docs/superpowers/plans/2026-12-25-messenger-mark-sent.md`), opens one tab per contact, reuses `scanner.js`'s message-send content script (extended to attach an image), marks the backend idempotently, closes the tab, and waits before the next.

**Tech Stack:** Chrome MV3, vanilla JS, no build step (matches the rest of this repo). Verification: `node scripts/verify-chrome.mjs` (headless Chrome over CDP, no other test framework in this repo).

**Spec:** `docs/superpowers/specs/2026-12-25-messenger-bulk-send-design.md`

## Global Constraints

- One Messenger tab open at a time: created fresh per contact, closed right after that contact, never reused across contacts.
- Delay floor 10 s, default 10 s; the actual wait between contacts is randomised between the configured value and twice that.
- FIFO order (oldest lead first) comes from the backend's `unsent_only=1` sort on `listUnsent` — the extension does not re-sort.
- `messagesPerContact` defaults to 1; when an image is set, it is re-attached for every one of those repeats (Messenger's composer drops the attachment after each send).
- A failed send is skipped — not marked sent, not retried within the run. A `markSent` call that still fails after 3 retries halts the *whole* run (not just that contact) — see the design doc's "Mark-sent failure" note.
- No build step: every new file is a classic script added to `dashboard.html`, no bundler, no TypeScript.

## Review Focus

- `markSent` fails on all 3 retries after the message actually went out: the whole run must halt, that contact's tab still closes, and no further contact is opened (test in Task 4).
- The file input for attaching an image isn't found on a conversation page: that contact must be skipped with a visible error in the status line, not silently dropped from the sent/remaining count (test in Task 4).
- The operator clicks Dừng mid-run: no further tab opens after the in-flight contact finishes, and contacts already marked sent before the click stay marked sent (test in Task 4).
- The requested recipient count is larger than the unsent pool: the run sends to everyone available and finishes cleanly instead of erroring or hanging (test in Task 4).
- `messagesPerContact` is set above 1 with an image attached: the image must be re-attached on the second (and later) send to the same contact, not silently become text-only (test in Task 4).

---

### Task 1: CRM API client — `listUnsent` and `markSent`

**Files:**
- Modify: `modules/messenger-crm/services/crm-api.js`
- Modify: `scripts/verify-chrome.mjs` (fake CRM server gains mark-sent + unsent-filter routing)

**Interfaces:**
- Consumes: `request(settings, path, options)` — existing private helper in `crm-api.js`.
- Produces: `BananaCrmApi.listUnsent(settings, { page, perPage, since, until } = {})` → `GET /messenger/contacts?facebook_account_name=...&unsent_only=1[&last_message_from=&last_message_to=&page=&per_page=]`. `BananaCrmApi.markSent(settings, conversationId, attemptId)` → `POST /messenger/contacts/{conversationId}/mark-sent` with body `{facebook_account_name, attempt_id}`, resolving `{sent_count, last_sent_at}`.

- [ ] **Step 1: Write the failing check.** In `scripts/verify-chrome.mjs`, make the fake `crmServer` stateful enough for later tasks too: keep a `const sentIds = new Set()`; when a POST URL matches `/\/mark-sent$/`, read the conversation id from the URL, add it to `sentIds`, and respond `{sent_count: 1, last_sent_at: new Date().toISOString()}` instead of the sync-shaped response; when a GET's query has `unsent_only=1`, filter the synced contacts to exclude any id in `sentIds` before returning them. Everything else (plain sync POST, plain GET) keeps its current behaviour. After the existing "Messenger: full scan resumed" check, add a new block that, via `evaluate(popup, ...)`, calls `BananaCrmApi.listUnsent({accountName:'Test Shop', apiBase: crmApi+'/', token:'verify-token'}, {page:1, perPage:10, since:'2026-01-01', until:'2026-12-31'})` and asserts the matching `crmRequests` entry's `url` contains `unsent_only=1`, `last_message_from=2026-01-01` and `last_message_to=2026-12-31`; then calls `BananaCrmApi.markSent({...same settings}, '222', 'attempt-xyz')` and asserts the matching POST's `url` ends with `/messenger/contacts/222/mark-sent`, its `authorization` is `Bearer verify-token`, and its `body` is `{facebook_account_name:'Test Shop', attempt_id:'attempt-xyz'}`.
- [ ] **Step 2:** Run `node scripts/verify-chrome.mjs`. Expected: FAIL — `BananaCrmApi.listUnsent is not a function`.
- [ ] **Step 3: Implement in `crm-api.js`:**

```js
function listUnsent(settings, { page = 1, perPage = 20, since, until } = {}) {
  const query = new URLSearchParams({ facebook_account_name: settings.accountName, page: String(page), per_page: String(perPage), unsent_only: "1" });
  if (since) query.set("last_message_from", since);
  if (until) query.set("last_message_to", until);
  return request(settings, "/messenger/contacts?" + query);
}

function markSent(settings, conversationId, attemptId) {
  return request(settings, "/messenger/contacts/" + conversationId + "/mark-sent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ facebook_account_name: settings.accountName, attempt_id: attemptId })
  });
}
```

Add both to the `globalThis.BananaCrmApi = { ... }` export at the bottom of the file.

- [ ] **Step 4:** Run `node scripts/verify-chrome.mjs`. Expected: PASS (whole script; it runs as one sequential suite).
- [ ] **Step 5:** Commit `feat(messenger-crm): add listUnsent and markSent to the CRM API client`.

### Task 2: Attach an image to the Messenger composer

**Files:**
- Modify: `modules/messenger-crm/content/scanner.js`
- Modify: `scripts/verify-chrome.mjs` (fixture composer gains a file input; new assertions)

**Interfaces:**
- Consumes: existing `wait(ms)` helper in `scanner.js`; existing `SEND_MESSENGER_MESSAGE` message handling.
- Produces: `sendMessage(messageText, conversationId, image)`, where `image` is `{base64, mime} | null`; new error codes `attach-input-not-found`, `attachment-preview-timeout`; the `SEND_MESSENGER_MESSAGE` message now reads optional `imageBase64`/`imageMime` fields.

- [ ] **Step 1: Write the failing check.** Extend the `messengerPage` fixture template in `scripts/verify-chrome.mjs` with a composer: `<div contenteditable="true" role="textbox" aria-label="Nhắn tin"></div>`, `<button aria-label="Gửi">Gửi</button>`, and a hidden `<input type="file" accept="image/*">` whose own inline `change` listener sets `document.title = 'attached:' + (input.files[0]?.size || 0)` — a deterministic signal to poll instead of guessing Messenger's real preview markup (note in a comment that the actual live-Messenger "image attached" signal is unknown from this codebase and must be found by hand against the real site before shipping; this fixture stand-in only proves the `DataTransfer`/`File` wiring). Add a new assertion block: call `chrome.tabs.sendMessage(messengerTab.id, {type:'SEND_MESSENGER_MESSAGE', text:'Chào bạn', conversationId:'222', imageBase64: <a 1x1 PNG's base64>, imageMime:'image/png'})` and assert the result is `{ok:true}`, the composer's text became `'Chào bạn'`, and `document.title` became `'attached:' + <decoded byte length of that PNG>`. Add a second call with no `imageBase64`/`imageMime` and assert `document.title` is unchanged from before that call (text-only path untouched).
- [ ] **Step 2:** Run `node scripts/verify-chrome.mjs`. Expected: FAIL — result isn't `{ok:true}` / `document.title` never changes.
- [ ] **Step 3: Implement in `scanner.js`:**

```js
function fileFromBase64(base64, mime, name) {
  const bytes = atob(base64);
  const array = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) array[i] = bytes.charCodeAt(i);
  return new File([array], name, { type: mime });
}

async function attachImage({ base64, mime }) {
  const input = document.querySelector('input[type="file"][accept*="image"]');
  if (!input) return { ok: false, error: "attach-input-not-found" };
  const transfer = new DataTransfer();
  transfer.items.add(fileFromBase64(base64, mime, "banana-one-image"));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await wait(800); // placeholder until the real live-Messenger attach signal is found; see note above
  return input.files.length ? { ok: true } : { ok: false, error: "attachment-preview-timeout" };
}
```

Change `sendMessage`'s signature to `async function sendMessage(messageText, conversationId, image)`; right before the existing block that finds and clicks the Gửi/Send button, insert:

```js
if (image) {
  const attached = await attachImage(image);
  if (!attached.ok) return attached;
}
```

- [ ] **Step 4:** In the `chrome.runtime.onMessage` listener's `SEND_MESSENGER_MESSAGE` branch, change the call to `sendMessage(message.text, message.conversationId, message.imageBase64 ? { base64: message.imageBase64, mime: message.imageMime } : null)`.
- [ ] **Step 5:** Run `node scripts/verify-chrome.mjs`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(messenger-crm): attach an image to the Messenger composer before sending`.

### Task 3: "Gửi tin nhắn" tab — list, live preview, config fields

**Files:**
- Modify: `modules/messenger-crm/dashboard/dashboard.html` (third tab + panel)
- Modify: `modules/messenger-crm/dashboard/dashboard.css` (three-column layout)
- Modify: `modules/messenger-crm/dashboard/dashboard.js` (extend `showTab`/`tabButtons` to the third tab; export `ensureScanner` and `waitForMessengerTab` via `globalThis.BananaMessengerDashboard = { ensureScanner, waitForMessengerTab }` for Task 4 to reuse instead of duplicating)
- Modify: `modules/messenger-crm/i18n.js` (new `crm.tabBulk`, `crm.bulk.*` keys, vi + en)
- Create: `modules/messenger-crm/dashboard/bulk-send.js` (loaded after `dashboard.js` in `dashboard.html`)
- Modify: `scripts/verify-chrome.mjs`

**Interfaces:**
- Consumes: `BananaCrmApi.listUnsent` (Task 1), `BananaMessengerSettings.get()`, `BananaI18n` — all existing/Task 1.
- Produces: DOM ids `#bulk-tab`, `#bulk-panel`, `#bulk-contacts-body`, `#bulk-contact-count`, `#bulk-pager`/`#bulk-prev-page`/`#bulk-next-page`, `#bulk-preview-text`, `#bulk-preview-image`, `#bulk-message-text`, `#bulk-message-image`, `#bulk-recipient-count`, `#bulk-messages-per-contact` (default value 1), `#bulk-delay-seconds` (`min="10"`, default value 10), `#bulk-send-button`, `#bulk-stop-button` (hidden), `#bulk-status`; `BananaBulkSend.renderPreview()`; `BananaBulkSend.loadContacts(page)` (same shape as `dashboard.js`'s `loadContacts`, calling `listUnsent`).

- [ ] **Step 1: Write the failing check.** In `scripts/verify-chrome.mjs`, after opening the dashboard fixture: click `#bulk-tab`, assert `#bulk-panel` becomes visible and `#scan-panel` hides; assert `#bulk-contacts-body` renders the 2 fixture contacts (same fake CRM data as the scan tab, now served through `unsent_only=1`) with `#bulk-pager` hidden (only 2 rows, under one page); type `'Xin chào'` into `#bulk-message-text`, dispatch `input`, and poll (`#bulk-preview-text` textContent) up to ~1 s for it to equal `'Xin chào'`; use CDP `DOM.setFileInputFiles` on `#bulk-message-image` with a small fixture PNG written to disk during setup, dispatch `change`, and poll `#bulk-preview-image` for `hidden === false` and a `src` starting with `data:image/png`.
- [ ] **Step 2:** Run `node scripts/verify-chrome.mjs`. Expected: FAIL — `#bulk-tab` not found.
- [ ] **Step 3: Implement.** HTML: third `<button class="tab" id="bulk-tab" role="tab">` + `<section class="panel" id="bulk-panel" role="tabpanel" hidden>` containing a `.bulk-grid` of three children — `.bulk-list` (a table like `#scan-panel`'s, bound to `#bulk-contacts-body`/`#bulk-contact-count`/`#bulk-pager`), `.bulk-preview` (`#bulk-preview-text`, an `<img id="bulk-preview-image" hidden>`), `.bulk-config` (the form fields and buttons/status listed in Interfaces). CSS: `.bulk-grid { display: grid; grid-template-columns: 2fr 1.2fr 1fr; gap: ... }` (implementer's call on exact spacing, matching the dashboard's existing look). `dashboard.js`: add `"bulk"` to the tab/panel arrays `showTab` toggles; at the bottom, add `globalThis.BananaMessengerDashboard = { ensureScanner, waitForMessengerTab };`. `bulk-send.js`: `loadContacts(page)` mirroring `dashboard.js`'s version but calling `BananaCrmApi.listUnsent`; `renderPreview()` setting `#bulk-preview-text`'s text from `#bulk-message-text` and, via `FileReader.readAsDataURL` on `#bulk-message-image`'s file (if any), `#bulk-preview-image`'s `src`/`hidden`; wire `#bulk-tab` to call the existing `showTab("bulk")` and `#bulk-message-text`/`#bulk-message-image` `input`/`change` to call `renderPreview()`. End the file with `globalThis.BananaBulkSend = { renderPreview, loadContacts };` — Task 4 extends this same object with `run`/`stop`.
- [ ] **Step 4:** Run `node scripts/verify-chrome.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(messenger-crm): add the Gửi tin nhắn tab with a live message preview`.

### Task 4: The send loop

**Files:**
- Modify: `modules/messenger-crm/dashboard/bulk-send.js` (add the run loop)
- Modify: `scripts/verify-chrome.mjs`

**Interfaces:**
- Consumes: `BananaCrmApi.listUnsent`/`markSent` (Task 1), `SEND_MESSENGER_MESSAGE` with image support (Task 2), the `#bulk-*` DOM and `loadContacts`/`renderPreview` (Task 3), `BananaMessengerDashboard.ensureScanner`/`waitForMessengerTab` (Task 3).
- Produces: `BananaBulkSend.run({ text, image, recipientCount, messagesPerContact, delaySeconds })` (async, wired to `#bulk-send-button`'s click using the current form field values) and `BananaBulkSend.stop()` (wired to `#bulk-stop-button`'s click).

- [ ] **Step 1: Write the failing check.** In `scripts/verify-chrome.mjs`, after Task 3's checks: call `BananaBulkSend.run({ text: 'Chào', image: null, recipientCount: 2, messagesPerContact: 1, delaySeconds: 0.05 })` via `evaluate` on the dashboard page and poll until it resolves; assert exactly 2 POSTs to a URL matching `/mark-sent$/` landed in `crmRequests`, for conversation ids `111` and `222`; assert `#bulk-contacts-body` is empty afterwards (both rows removed); assert `#bulk-status`'s text reflects completion (e.g. contains `2`/`2`). Add a second scenario: make the fake `crmServer` answer every `/mark-sent` POST with a 500 for this run, call `BananaBulkSend.run` again with the same 2 fixture contacts (reset `sentIds` first so they're still "unsent"), and assert only ONE tab's worth of send happened (one Messenger tab opened+closed — check via a counter you add to the fixture's `beforeunload`/creation, or by asserting only one `SEND_MESSENGER_MESSAGE` was handled) before the run halts, `#bulk-status` shows an error, and no contact ended up marked sent (`sentIds` still empty, since the fake 500s never actually recorded one). Add a third scenario: call `run` with `recipientCount: 50` against the 2-contact fixture pool and assert it finishes (doesn't hang) having sent to both. Add a fourth: start a `run`, call `BananaBulkSend.stop()` while the first contact's tab is still open, and assert the second contact's tab never opens (no second `SEND_MESSENGER_MESSAGE`). Add a fifth: temporarily remove the fixture's file input from the page (so `attachImage` in Task 2 returns `attach-input-not-found`), call `run` with an image set for 1 recipient, and assert that contact is never marked sent, `#bulk-status` shows the error, and (restoring the input) a following `run` for the same contact still finds it in the unsent pool. Add a sixth: call `run` with `messagesPerContact: 2` and an image set for 1 recipient, and assert the fixture's file-input `change` listener fired twice (e.g. have it push to a `window.__attachCount` counter instead of only setting `document.title`, and assert it reaches 2) — proving the image is re-attached on the second send, not dropped.
- [ ] **Step 2:** Run `node scripts/verify-chrome.mjs`. Expected: FAIL — `BananaBulkSend.run is not a function`.
- [ ] **Step 3: Implement in `bulk-send.js`:**

```js
let stopRequested = false;
let running = false;

async function fetchBatch(count) {
  const settings = await BananaMessengerSettings.get();
  const contacts = [];
  for (let page = 1; contacts.length < count; page++) {
    const result = await BananaCrmApi.listUnsent(settings, { page, perPage: 100 });
    contacts.push(...result.data);
    if (page >= result.last_page) break;
  }
  return contacts.slice(0, count);
}

async function sendAllRepeats(tabId, text, image, conversationId, repeats) {
  for (let i = 0; i < repeats; i++) {
    const result = await chrome.tabs.sendMessage(tabId, {
      type: "SEND_MESSENGER_MESSAGE", text, conversationId,
      imageBase64: image?.base64, imageMime: image?.mime
    });
    if (!result?.ok) return result;
  }
  return { ok: true };
}

async function markSentWithRetry(settings, conversationId) {
  const attemptId = crypto.randomUUID();
  for (let tries = 1; ; tries++) {
    try { return await BananaCrmApi.markSent(settings, conversationId, attemptId); }
    catch (error) { if (tries >= 3) throw error; await wait(500); }
  }
}

async function run({ text, image, recipientCount, messagesPerContact, delaySeconds }) {
  if (running) return;
  running = true;
  stopRequested = false;
  const settings = await BananaMessengerSettings.get();
  try {
    const queue = await fetchBatch(recipientCount);
    let sent = 0;
    for (const contact of queue) {
      if (stopRequested) break;
      setStatus(t("crm.bulk.sending", { name: contact.contact_name, sent, total: queue.length }));
      const tab = await chrome.tabs.create({ url: contact.conversation_url, active: true });
      try {
        await BananaMessengerDashboard.waitForMessengerTab(tab.id);
        await BananaMessengerDashboard.ensureScanner(tab);
        const result = await sendAllRepeats(tab.id, text, image, contact.conversation_id, messagesPerContact);
        if (!result.ok) { setStatus(t("crm.bulk.skip", { name: contact.contact_name, error: result.error })); continue; }
        await markSentWithRetry(settings, contact.conversation_id);
        removeContactRow(contact.conversation_id);
        sent++;
      } finally {
        await chrome.tabs.remove(tab.id).catch(() => {});
      }
      if (stopRequested) break;
      await wait((delaySeconds + Math.random() * delaySeconds) * 1000);
    }
    setStatus(t("crm.bulk.done", { sent, total: queue.length }));
  } catch (error) {
    setStatus(t("crm.bulk.halted", { error: error.message }));
  } finally {
    running = false;
  }
}

function stop() { stopRequested = true; }
```

`removeContactRow(conversationId)` removes the matching `<tr>` from `#bulk-contacts-body` and decrements `#bulk-contact-count`. Wire `#bulk-send-button`'s click to read the form fields and call `run(...)`; wire `#bulk-stop-button`'s click to `stop()`. Extend the `globalThis.BananaBulkSend` object Task 3 created with `run` and `stop`.

- [ ] **Step 4:** Run `node scripts/verify-chrome.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(messenger-crm): run the bulk-send queue (open, send, mark sent, close, delay)`.
