// "Gửi tin nhắn" tab: a listUnsent-backed contact list plus a live preview of the message being composed.
// PER_PAGE, t, errorMessage and showTab come from dashboard.js (loaded first, same classic-script global scope).
const bulkContactsBody = document.querySelector("#bulk-contacts-body");
const bulkContactCount = document.querySelector("#bulk-contact-count");
const bulkRecipientCount = document.querySelector("#bulk-recipient-count");
const bulkPager = document.querySelector("#bulk-pager");
const bulkPageInfo = bulkPager.querySelector(".page-info");
const bulkPrevButton = document.querySelector("#bulk-prev-page");
const bulkNextButton = document.querySelector("#bulk-next-page");
const bulkMessageText = document.querySelector("#bulk-message-text");
const bulkMessageImage = document.querySelector("#bulk-message-image");
const bulkPreviewText = document.querySelector("#bulk-preview-text");
const bulkPreviewImage = document.querySelector("#bulk-preview-image");
const bulkStatusBox = document.querySelector("#bulk-status");
const bulkMessagesPerContact = document.querySelector("#bulk-messages-per-contact");
const bulkDelaySeconds = document.querySelector("#bulk-delay-seconds");
const bulkSendButton = document.querySelector("#bulk-send-button");
const bulkStopButton = document.querySelector("#bulk-stop-button");
const bulkAccountNameInput = document.querySelector("#bulk-account-name");
const bulkSingleLinkInput = document.querySelector("#bulk-single-link");
const bulkSingleSendButton = document.querySelector("#bulk-single-send-button");
const bulkSingleStatusBox = document.querySelector("#bulk-single-status");

const $bulk = (id) => document.querySelector("#bulk-" + id);
const bulkPeriod = $bulk("period");
const bulkConfirm = $bulk("confirm");

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function bulkSingleStatus(message, kind) {
  bulkSingleStatusBox.textContent = message;
  bulkSingleStatusBox.className = "status " + (kind || "");
  if (kind) BananaForm.toast(message, kind);
}

// Scoped to this tab only (not the Scan tab's shared settings.accountName): the operator may confirm a different
// profile here than the one used for scanning. It is the one name this tab uses: for the list, the send and mark-sent.
const BULK_ACCOUNT_KEY = "banana.messenger.bulkAccountName";
async function loadBulkAccountName() {
  const values = await chrome.storage.local.get(BULK_ACCOUNT_KEY);
  bulkAccountNameInput.value = values[BULK_ACCOUNT_KEY] || "";
  renderAccount();
  if (!bulkAccountNameInput.value) $bulk("settings").open = true;
}
function renderAccount() {
  $bulk("account-shown").textContent = bulkAccountNameInput.value.trim() || t("crm.bulk.noAccount");
}
bulkAccountNameInput.addEventListener("change", () => {
  chrome.storage.local.set({ [BULK_ACCOUNT_KEY]: bulkAccountNameInput.value.trim() });
  renderAccount();
  clearSelection(); // the ticked conversations belong to the previous profile
  if (!running) loadBulkContacts(1);
});
async function bulkSettings(accountName = bulkAccountNameInput.value.trim()) {
  const settings = await BananaMessengerSettings.get();
  return { ...settings, accountName: accountName || settings.accountName };
}

// Where this tab gets its contacts. Empty = the CRM API from the connection settings, whose token is used either way.
const BULK_LIST_URL_KEY = "banana.messenger.bulkListUrl";
const bulkListUrlInput = document.querySelector("#bulk-list-url");
async function loadBulkListUrl() {
  const values = await chrome.storage.local.get(BULK_LIST_URL_KEY);
  bulkListUrlInput.value = values[BULK_LIST_URL_KEY] || "";
}
bulkListUrlInput.addEventListener("change", () => {
  chrome.storage.local.set({ [BULK_LIST_URL_KEY]: bulkListUrlInput.value.trim() });
  clearSelection();
  if (!running) loadBulkContacts(1);
});

bulkPeriod.addEventListener("change", () => {
  clearSelection();
  if (!running) loadBulkContacts(1);
});
// Searching keeps the ticks, so people found one after another can be sent to together.
const bulkSearch = $bulk("search");
let searchTimer;
bulkSearch.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { if (!running) loadBulkContacts(1); }, 350);
});
// What every list request of this tab has in common, so that a run draws from exactly the list on screen.
const listOptions = () => ({ listUrl: bulkListUrlInput.value.trim(), weeks: bulkPeriod.value, search: bulkSearch.value.trim() });

// Identifies a message by its text and image. The CRM keeps the key of each contact's last message, so a contact is
// never sent the same message twice in a row. Undefined while nothing is composed: only never-messaged contacts are listed.
async function messageKey(text, image) {
  if (!text && !image) return undefined;
  const bytes = new TextEncoder().encode(JSON.stringify([text, image?.base64 || ""]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function composedMessageKey() {
  const file = bulkMessageImage.files[0];
  return messageKey(bulkMessageText.value.trim(), file && await fileToImage(file).catch(() => null));
}

const bulkLoadButton = document.querySelector("#bulk-load-button");
bulkLoadButton.addEventListener("click", async () => {
  bulkLoadButton.disabled = true;
  if (!runWarningShown) bulkStatus(t("crm.loading"));
  const loaded = await loadBulkContacts(1);
  // A run started meanwhile owns the status box, and a double-send warning must stay on screen.
  if (loaded && !running && !runWarningShown) {
    if (bulkTotalUnsent) bulkStatus(t("crm.bulk.listLoaded", { count: bulkTotalUnsent }), "success");
    else await explainEmptyList();
  }
  bulkLoadButton.disabled = running;
});

// An empty list has two very different causes: nobody saved under this profile name, or everybody already messaged.
async function explainEmptyList() {
  try {
    const settings = await bulkSettings();
    const { total } = await BananaCrmApi.listUnsent(settings, { perPage: 1, ...listOptions(), includeSent: true });
    if (bulkSearch.value.trim()) bulkStatus(t("crm.bulk.notFound"));
    else if (!total && bulkPeriod.value) bulkStatus(t("crm.bulk.nobodyInPeriod"), "error");
    else if (total) bulkStatus(t("crm.bulk.allSent", { count: total, account: settings.accountName }), "success");
    else bulkStatus(t("crm.bulk.nobodySaved", { account: settings.accountName }), "error");
  } catch (error) {
    bulkStatus(errorMessage(error), "error");
  }
}

// Accepts the real facebook.com URL and the test fixture's host:port form; requires a numeric conversation id.
function extractConversationId(url) {
  const match = String(url || "").trim().match(/^https:\/\/(?:www\.)?facebook\.com(?::\d+)?\/messages\/t\/(\d+)\/?$/);
  return match ? match[1] : null;
}

// Background.js reads the mark and does not auto-scan (scroll) a tab opened to send a message.
const sendTabKey = (tabId) => "banana.messenger.sendTab." + tabId;
async function openSendTab(url) {
  const tab = await chrome.tabs.create({ url, active: true });
  await chrome.storage.session.set({ [sendTabKey(tab.id)]: true });
  return tab;
}
async function closeSendTab(tab) {
  await chrome.tabs.remove(tab.id).catch(() => {});
  await chrome.storage.session.remove(sendTabKey(tab.id));
}

// Ticked contacts by conversation_id, kept across pages; position is the place in the whole list, so sending keeps list order.
const bulkSelected = new Map();
const bulkSelectAll = document.querySelector("#bulk-select-all");
const bulkSelectedInfo = document.querySelector("#bulk-selected-info");
const rowCheckboxes = () => [...bulkContactsBody.querySelectorAll("input[type=checkbox]")];
const selectedContacts = () => [...bulkSelected.values()].sort((a, b) => a.position - b.position).map((item) => item.contact);

function setSelected(id, selected) {
  const index = bulkContacts.findIndex((contact) => contact.conversation_id === id);
  if (selected) bulkSelected.set(id, { contact: bulkContacts[index], position: (bulkCurrentPage - 1) * PER_PAGE + index });
  else bulkSelected.delete(id);
}
function renderSelection() {
  const boxes = rowCheckboxes();
  for (const box of boxes) {
    box.checked = bulkSelected.has(box.value);
    box.disabled = running;
  }
  const ticked = boxes.filter((box) => box.checked).length;
  bulkSelectAll.checked = ticked > 0 && ticked === boxes.length;
  bulkSelectAll.indeterminate = ticked > 0 && ticked < boxes.length;
  bulkSelectAll.disabled = running || !boxes.length;
  bulkRecipientCount.disabled = bulkSelected.size > 0; // the ticked contacts decide who is sent to
  bulkSelectedInfo.textContent = bulkSelected.size ? t("crm.bulk.selected", { count: bulkSelected.size }) : "";
  $bulk("clear-selection").hidden = running || !bulkSelected.size;
  renderTarget();
}
// The send card always says how many contacts the button will message.
const wantedCount = () => Math.max(1, Math.floor(Number(bulkRecipientCount.value)) || 1);
const targetCount = () => bulkSelected.size || Math.min(wantedCount(), bulkTotalUnsent);
// 10s is the stated floor (also the min="10" hint): a typed value isn't otherwise enforced before it reaches run().
const delaySecondsValue = () => Math.max(10, Number(bulkDelaySeconds.value) || 10);
function renderTarget() {
  $bulk("recipient-field").hidden = bulkSelected.size > 0;
  $bulk("target").hidden = !bulkSelected.size;
  $bulk("target").textContent = t("crm.bulk.targetSelected", { count: bulkSelected.size });
  bulkSendButton.textContent = targetCount() ? t("crm.bulk.sendCount", { count: targetCount() }) : t("crm.bulk.send");
  $bulk("delay-hint").textContent = t("crm.bulk.delayHint", { min: delaySecondsValue(), max: delaySecondsValue() * 2 });
}
for (const input of [bulkRecipientCount, bulkDelaySeconds]) input.addEventListener("input", renderTarget);
$bulk("clear-selection").addEventListener("click", () => clearSelection());
function clearSelection() {
  bulkSelected.clear();
  renderSelection();
}
bulkContactsBody.addEventListener("change", (event) => {
  setSelected(event.target.value, event.target.checked);
  renderSelection();
});
bulkSelectAll.addEventListener("change", () => {
  for (const box of rowCheckboxes()) setSelected(box.value, bulkSelectAll.checked);
  renderSelection();
});

let bulkContacts = [];
let bulkCurrentPage = 1;
let bulkLastPage = 1;
let stopRequested = false;
let running = false;
// The true unsent count across every page (what loadBulkContacts gets from the server as result.total), tracked
// separately from bulkContacts.length: bulkContacts only ever holds ONE page's worth of rows, so removeContactRow
// must not use its length as the displayed total (that previously corrupted #bulk-contact-count
// down to the current page size after the very first send).
let bulkTotalUnsent = 0;
// True while #bulk-status shows a run's halt/failure report. That report can name a contact at risk of a double send,
// so a failing list reload (likely, if the backend being down caused the halt) must not replace it.
let runWarningShown = false;
let listErrorShown = false; // #bulk-status shows a list-load error: the next successful load clears it.

function bulkStatus(message, kind) {
  listErrorShown = false;
  bulkStatusBox.textContent = message;
  bulkStatusBox.className = "status " + (kind || "");
  // The list also loads while another tab is shown; only a run is worth announcing there.
  if (kind && (running || !$bulk("panel").hidden)) BananaForm.toast(message, kind);
}

// Named loadBulkContacts (not loadContacts): classic scripts share one global scope, and a same-named top-level
// function here would silently overwrite dashboard.js's own loadContacts. Exported below as BananaBulkSend.loadContacts.
// Settings read straight from storage (not the scan tab's form) since this tab has no settings fields of its own.
let bulkLoadId = 0;
async function loadBulkContacts(page) {
  clearTimeout(searchTimer);
  const id = ++bulkLoadId;
  try {
    const settings = await bulkSettings();
    if (!BananaMessengerSettings.isComplete(settings)) throw new Error("bulk-not-configured");
    bulkPrevButton.disabled = bulkNextButton.disabled = true;
    const result = await BananaCrmApi.listUnsent(settings, { page, perPage: PER_PAGE, ...listOptions(), messageKey: await composedMessageKey() });
    if (id !== bulkLoadId) return; // a newer request owns the list
    bulkContacts = result.data.filter((contact) => !contact.blocked_at); // a custom list API may still return blocked ones
    bulkCurrentPage = result.current_page;
    bulkLastPage = Math.max(1, result.last_page);
    bulkTotalUnsent = result.total;
    bulkContactCount.textContent = String(bulkTotalUnsent);
    renderBulkContacts();
    if (listErrorShown) bulkStatus("");
    return true;
  } catch (error) {
    if (id !== bulkLoadId) return;
    if (!runWarningShown) {
      bulkStatus(errorMessage(error), "error");
      listErrorShown = true;
    }
    renderBulkContacts();
  }
}

// While a run is on, the table shows the run's own queue: the page of the contact at index, without those already sent to
// or blocked, so the next contact moves up. Pages are cut from the whole queue, so nobody jumps between pages.
const runGone = new Set(); // conversation_ids that left the list
const runFailed = new Set(); // not sent, still in the list
let sendingId = null;
function showRunAt(queue, index) {
  bulkLoadId++; // a list still loading must not replace the queue
  sendingId = queue[index].conversation_id;
  bulkCurrentPage = Math.floor(index / PER_PAGE) + 1;
  bulkLastPage = Math.ceil(queue.length / PER_PAGE);
  bulkContacts = queue.slice((bulkCurrentPage - 1) * PER_PAGE, bulkCurrentPage * PER_PAGE).filter((contact) => !runGone.has(contact.conversation_id));
  renderBulkContacts();
}

function renderBulkContacts() {
  bulkPager.hidden = bulkLastPage <= 1;
  bulkPageInfo.textContent = t("crm.page", { page: bulkCurrentPage, last: bulkLastPage });
  bulkPrevButton.disabled = running || bulkCurrentPage <= 1;
  bulkNextButton.disabled = running || bulkCurrentPage >= bulkLastPage;
  bulkContactsBody.replaceChildren();
  if (!bulkContacts.length) {
    const row = document.createElement("tr");
    row.className = "empty";
    const cell = document.createElement("td");
    cell.colSpan = 3;
    cell.textContent = t(bulkSearch.value.trim() ? "crm.bulk.notFound" : "crm.bulk.empty");
    row.append(cell);
    bulkContactsBody.append(row);
    renderSelection();
    return;
  }
  for (const contact of bulkContacts) {
    const row = document.createElement("tr");
    const pick = document.createElement("td");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = contact.conversation_id;
    box.setAttribute("aria-label", contact.contact_name);
    pick.append(box);
    const name = document.createElement("td");
    name.className = "contact-name";
    name.textContent = contact.contact_name;
    name.title = "Messenger ID: " + contact.conversation_id;
    const lastMessage = document.createElement("td");
    lastMessage.className = "id-cell";
    lastMessage.textContent = contact.last_message_at
      ? new Date(contact.last_message_at).toLocaleDateString(BananaI18n.get() === "en" ? "en-GB" : "vi-VN")
      : "—";
    if (running) {
      row.classList.toggle("sending-now", contact.conversation_id === sendingId);
      if (runFailed.has(contact.conversation_id)) name.append(Object.assign(document.createElement("small"), { className: "run-mark", textContent: t("crm.bulk.markFailed") }));
    }
    row.append(pick, name, lastMessage);
    bulkContactsBody.append(row);
  }
  renderSelection();
}

function renderPreview() {
  const file = bulkMessageImage.files[0];
  bulkPreviewText.textContent = bulkMessageText.value;
  bulkPreviewText.hidden = !bulkMessageText.value.trim();
  $bulk("preview-empty").hidden = !!file || !bulkPreviewText.hidden;
  $bulk("image-name").textContent = file ? file.name : "";
  $bulk("remove-image").hidden = !file;
  if (!file) {
    bulkPreviewImage.hidden = true;
    bulkPreviewImage.src = "";
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    bulkPreviewImage.src = reader.result;
    bulkPreviewImage.hidden = false;
  };
  reader.readAsDataURL(file);
}

// Removes one sent contact from the in-memory list and redraws, rather than touching the <tr> directly: a later
// renderBulkContacts() call (page change, language switch) would otherwise resurrect a row removed straight from the DOM.
function removeContactRow(conversationId) {
  bulkSelected.delete(conversationId);
  runGone.add(conversationId);
  renderSelection();
  const index = bulkContacts.findIndex((contact) => contact.conversation_id === conversationId);
  if (index === -1) return;
  bulkContacts.splice(index, 1);
  bulkTotalUnsent = Math.max(0, bulkTotalUnsent - 1);
  bulkContactCount.textContent = String(bulkTotalUnsent);
  renderBulkContacts();
}

function fileToImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ base64: reader.result.split(",")[1], mime: file.type });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// De-duplicates by conversation_id while assembling the batch: the backend can return the same conversation twice
// across pages (e.g. tied last_message_at values from one sync batch), and a duplicate row must not consume a
// recipient slot or queue the same real contact for a second message in one run.
async function fetchBatch(settings, count, key, filters = listOptions()) {
  const seen = new Set();
  const contacts = [];
  for (let page = 1; contacts.length < count; page++) {
    const result = await BananaCrmApi.listUnsent(settings, { page, perPage: 100, ...filters, messageKey: key });
    for (const contact of result.data) {
      if (seen.has(contact.conversation_id) || contact.blocked_at) continue; // a custom list API may still return blocked ones
      seen.add(contact.conversation_id);
      contacts.push(contact);
    }
    if (page >= result.last_page) break;
  }
  return contacts.slice(0, count);
}

// scanner.js fires this (fire-and-forget) right before it clicks Send, so a channel death right after the click
// still leaves evidence an attempt happened, even though scanner.js's own return value never arrives in that case.
let sendClicked = false;
chrome.runtime.onMessage.addListener((message) => { if (message.type === "MESSENGER_SEND_CLICKED") sendClicked = true; });

// Reports sentCount (how many repeats actually went out) separately from ok (whether every repeat succeeded):
// if repeat 1 of 2 sent and repeat 2 failed, the contact still received one real message, so run() must still mark
// it sent even though ok is false — a partial send is still a send, not a skip.
// Error "send-uncertain" (Send was clicked, confirmed either by scanner.js's own return value or by the
// MESSENGER_SEND_CLICKED marker arriving before the channel died) means a message beyond sentCount may also have
// gone out — run() treats that as evidence of an attempt even with sentCount 0.
// Error "send-channel-lost" means the channel died with NO evidence Send was ever clicked — unlike "send-uncertain",
// run() must never treat a sentCount-0 "send-channel-lost" as a reason to mark the contact sent. Never throws.
async function sendAllRepeats(tabId, text, image, conversationId, accountName, repeats) {
  let sentCount = 0;
  for (let i = 0; i < repeats; i++) {
    sendClicked = false;
    const result = await chrome.tabs.sendMessage(tabId, {
      type: "SEND_MESSENGER_MESSAGE", text, conversationId, accountName,
      imageBase64: image?.base64, imageMime: image?.mime
    }).catch(() => null);
    if (!result?.ok) {
      // The click marker is sent independently of the main response and can land slightly after the tab's channel
      // is already gone — give it a brief grace period before concluding no click ever happened.
      if (!sendClicked) await wait(200);
      return { ok: false, error: result?.error || (sendClicked ? "send-uncertain" : "send-channel-lost"), sentCount };
    }
    sentCount++;
  }
  return { ok: true, sentCount };
}

// attemptId is reused across every retry of the same contact so the (idempotent) backend never records two
// mark-sent attempts for one send. Exhausting retries throws, which run() treats as a reason to halt the whole
// run rather than move on: the message already went out, so silently skipping would drop it from tracking.
function markSentWithRetry(settings, conversationId, message, key, net, waitForNet) {
  const attemptId = crypto.randomUUID();
  return BananaNet.save(() => BananaCrmApi.markSent(settings, conversationId, attemptId, message, key), net, waitForNet);
}

// The send card shows this panel instead of its form while a run is on.
function renderProgress({ done, total, sent, failed }) {
  $bulk("progress-count").textContent = t("crm.bulk.progress", { done, total });
  $bulk("progress-bar").max = total || 1;
  $bulk("progress-bar").value = done;
  $bulk("progress-result").textContent = t("crm.bulk.progressResult", { sent, failed });
}
function showProgress(visible) {
  $bulk("progress").hidden = !visible;
  $bulk("form").hidden = visible;
  $bulk("next").textContent = "";
}
let deadline = Infinity; // the end time of a scheduled run
const ended = () => stopRequested || Date.now() >= deadline;
// Counts down to the next contact; Stop ends it at once.
async function pauseBeforeNext(ms) {
  const until = Date.now() + ms;
  for (let left = ms; left > 0 && !ended(); left = until - Date.now()) {
    $bulk("next").textContent = t("crm.bulk.next", { seconds: Math.ceil(left / 1000) });
    await wait(Math.min(left, 1000));
  }
  $bulk("next").textContent = "";
}

// contacts: the ticked ones; without any, the first recipientCount contacts whose last message was not this one.
// until: a scheduled run, which goes through the whole list (only: just these ids of it) up to that time. It resolves to
// true when the day's sending is over, and to nothing when it did not get to start and is to be tried again.
function run(options) {
  if (running || (options.until && scanningTabId)) return Promise.resolve(); // a scan needs its own tab on screen
  // The same page open twice must not send twice.
  return navigator.locks.request("banana.run.messenger", { ifAvailable: true }, (lock) => {
    if (lock) return runLocked(options);
    if (!options.until) bulkStatus(t("crm.bulk.busy"), "error");
  });
}
const MAX_FAILURES_IN_A_ROW = 5; // scheduled runs only: nobody is there to press Stop
async function runLocked({ text, image, contacts = [], recipientCount, messagesPerContact, delaySeconds, accountName, until, only, filters }) {
  if (running) return;
  running = true;
  stopRequested = false;
  deadline = until || Infinity;
  runGone.clear();
  runFailed.clear();
  if (until) showTab("bulk");
  runWarningShown = false;
  bulkSendButton.disabled = bulkLoadButton.disabled = true;
  renderSelection();
  bulkStopButton.hidden = false;
  bulkStopButton.disabled = false;
  renderProgress({ done: 0, total: 0, sent: 0, failed: 0 });
  showProgress(true);
  const failures = [];
  const progress = (message) => { if (!stopRequested) bulkStatus(message); };
  const fail = (key, vars) => {
    failures.push(t(key, vars));
    progress(failures.at(-1));
  };
  // The final status always names every contact that failed, however the run ended.
  const report = (message, kind) => {
    runWarningShown = kind === "error" || failures.length > 0;
    bulkStatus(failures.length ? message + " " + t("crm.bulk.doneWithErrors", { count: failures.length, list: failures.join(" • ") }) : message,
      runWarningShown ? "error" : kind);
  };
  // Set right before the one call that can throw after a message has genuinely gone out (markSentWithRetry).
  // If it throws while this is set, the catch below knows the halt happened after a real send, not before one.
  let sentButUnmarked = null;
  let queue = [];
  try {
    const settings = await bulkSettings(accountName);
    const key = await messageKey(text, image);
    if (until) {
      const held = await BananaSchedule.held("messenger");
      const list = await fetchBatch(settings, Infinity, key, filters);
      bulkTotalUnsent = list.length; // the list on screen may be another message's
      bulkContactCount.textContent = String(bulkTotalUnsent);
      queue = list.filter(({ conversation_id: id }) => held[id] !== key && (!only || only.includes(id)));
    } else queue = contacts.length ? contacts.filter((contact) => !contact.blocked_at && contact.last_sent_message_key !== key) : await fetchBatch(settings, recipientCount, key);
    if (!queue.length) { report(t("crm.bulk.noneLeft"), "error"); return true; }
    for (const contact of contacts) if (!queue.includes(contact)) {
      if (contact.blocked_at) fail("crm.bulk.skip", { name: contact.contact_name, error: t("crm.blocked", { reason: contact.blocked_reason || "" }) });
      else fail("crm.bulk.sameMessage", { name: contact.contact_name });
    }
    let sent = 0;
    let failedInARow = 0;
    let gaveUp = false; // no connection for too long
    // show: brings this page, with Stop on it, in front of the tab being sent from.
    const waitForNet = (net, show) => BananaNet.waitOnline(net, { stopped: () => stopRequested, until, onWait: async () => {
      progress(t("crm.bulk.offline"));
      const own = show && await chrome.tabs.getCurrent();
      if (own) await chrome.tabs.update(own.id, { active: true });
    } });
    for (let index = 0; index < queue.length; index++) {
      const contact = queue[index];
      if (ended()) break;
      const net = BananaNet.addresses(settings.apiBase, contact.conversation_url);
      const name = contact.contact_name;
      showRunAt(queue, index);
      renderProgress({ done: index, total: queue.length, sent, failed: failures.length });
      if (!await waitForNet(net)) { gaveUp = true; break; }
      progress(t("crm.bulk.sending", { name, sent, total: queue.length }));
      let tab = null;
      const endTurn = await BananaSchedule.takeTurn();
      try {
        if (ended()) break; // while waiting for the turn
        await BananaSchedule.hold("messenger", contact.conversation_id, key);
        let result;
        const started = Date.now();
        try {
          tab = await openSendTab(contact.conversation_url);
          await BananaMessengerDashboard.waitForMessengerTab(tab.id);
          // tab (from tabs.create) is a snapshot from before navigation; its .url is still blank at this point,
          // which makes ensureScanner's site check fail every time. Re-fetch the live tab for its real .url.
          await BananaMessengerDashboard.ensureScanner(await chrome.tabs.get(tab.id));
          result = await sendAllRepeats(tab.id, text, image, contact.conversation_id, accountName, messagesPerContact);
        } catch (error) {
          // sendAllRepeats never throws, so nothing was sent to this contact yet: skip it, not the whole run.
          result = { ok: false, error: error.message, sentCount: 0 };
        }
        result = await BananaNet.judge(result, started, net);
        const uncertain = result.error === "send-uncertain";
        if (result.error === "offline" && result.sentCount === 0) { // not this contact's fault: again once there is a connection
          await BananaSchedule.release("messenger", contact.conversation_id);
          index--;
          continue;
        }
        if (result.sentCount === 0 && !uncertain) {
          await BananaSchedule.release("messenger", contact.conversation_id);
          runFailed.add(contact.conversation_id);
          failedInARow++;
          // No access to the site at all: every remaining contact would fail the same way.
          if (result.error === "site-permission-required") throw new Error(result.error);
          const reason = errorMessage(new Error(result.error));
          if (!isBlockedError(result.error)) fail("crm.bulk.skip", { name, error: reason });
          else {
            // Nothing was sent, so failing to save the mark only means this contact is tried again next time.
            try {
              await BananaCrmApi.markBlocked(settings, contact.conversation_id, BananaI18n.vi("crm.err." + result.error));
              removeContactRow(contact.conversation_id);
              fail("crm.markedBlocked", { name, error: reason });
            } catch (error) {
              fail("crm.markBlockedFailed", { name, error: reason, saveError: errorMessage(error) });
            }
          }
        } else {
          // At least one repeat sent, or may have: track it as sent even if a later repeat failed. Wrongly treating it
          // as unsent would message the same person again on the next run.
          sentButUnmarked = contact;
          // The tab stays open until the connection is back, so Messenger can still deliver what was clicked.
          if (uncertain && await waitForNet(net, true)) await wait(BananaNet.SETTLE_MS);
          await markSentWithRetry(settings, contact.conversation_id, [text, image && "[Kèm ảnh]"].filter(Boolean).join("\n"), key, net, () => waitForNet(net, true));
          sentButUnmarked = null;
          await BananaSchedule.release("messenger", contact.conversation_id);
          failedInARow = 0;
          removeContactRow(contact.conversation_id);
          sent++;
          if (!result.ok) {
            fail(uncertain ? "crm.bulk.uncertain" : "crm.bulk.partial",
              { name, sentCount: result.sentCount, total: messagesPerContact, error: errorMessage(new Error(result.error)) });
          }
        }
      } finally {
        try { if (tab) await closeSendTab(tab); } finally { endTurn(); }
      }
      showRunAt(queue, Math.min(index + 1, queue.length - 1)); // the next contact, on its page
      if (until && failedInARow >= MAX_FAILURES_IN_A_ROW) { report(t("crm.schedule.tooManyFailures", { count: failedInARow }), "error"); return true; }
      // Skipped contacts wait too: opening tabs back-to-back is what the delay exists to prevent.
      if (ended() || index === queue.length - 1) break;
      renderProgress({ done: index + 1, total: queue.length, sent, failed: failures.length });
      await pauseBeforeNext((delaySeconds + Math.random() * delaySeconds) * 1000);
    }
    if (stopRequested) report(t("crm.bulk.stopped", { sent, total: queue.length }));
    else if (ended()) report(t("crm.schedule.timeUp", { sent, total: queue.length }), "success");
    else if (gaveUp) report(t("crm.bulk.offlineGaveUp", { sent, total: queue.length }), "error");
    else report(t("crm.bulk.done", { sent, total: queue.length }), "success");
    return true;
  } catch (error) {
    // haltedAfterSend specifically names the double-send risk: it only fires when the error came from
    // markSentWithRetry itself (a message already went out for sentButUnmarked), not from an earlier failure
    // (e.g. fetchBatch) where no message was ever sent and the plain "halted" message is accurate instead.
    report(sentButUnmarked
      ? t("crm.bulk.haltedAfterSend", { name: sentButUnmarked.contact_name, error: errorMessage(error) })
      : t("crm.bulk.halted", { error: errorMessage(error) }), "error");
    return queue.length > 0; // the list could not be loaded: a scheduled run tries again
  } finally {
    running = false;
    bulkSendButton.disabled = bulkLoadButton.disabled = false;
    renderSelection();
    bulkStopButton.hidden = true;
    showProgress(false);
    // Resyncs the list/pager/counts with the server (removeContactRow only tracks what this run itself sent;
    // this also re-grounds bulkTotalUnsent if something else changed it server-side meanwhile).
    const shown = runWarningShown;
    runWarningShown = true; // a list that cannot be loaded must not replace what the run just reported
    await loadBulkContacts(1);
    runWarningShown = shown;
  }
}

function stop() {
  if (!running) return;
  stopRequested = true;
  bulkStopButton.disabled = true;
  bulkStatus(t("crm.bulk.stopping"));
}

document.querySelector("#bulk-tab").addEventListener("click", () => {
  showTab("bulk");
  if (!running) loadBulkContacts(1);
});
// Leaving mid-run can strand a contact between "sent" and "marked sent".
// Chrome only shows the question on a page the user has clicked or typed in, and logs an error for asking on any other.
window.addEventListener("beforeunload", (event) => {
  if (!running || !navigator.userActivation.hasBeenActive) return;
  event.preventDefault();
  event.returnValue = "";
});
bulkMessageText.addEventListener("input", renderPreview);
bulkMessageImage.addEventListener("change", renderPreview);
$bulk("remove-image").addEventListener("click", () => {
  bulkMessageImage.value = "";
  bulkMessageImage.dispatchEvent(new Event("change"));
});
// Who may be sent to depends on the message, so the list follows it.
for (const input of [bulkMessageText, bulkMessageImage]) input.addEventListener("change", () => { if (!running) loadBulkContacts(1); });
bulkPrevButton.addEventListener("click", () => loadBulkContacts(bulkCurrentPage - 1));
bulkNextButton.addEventListener("click", () => loadBulkContacts(bulkCurrentPage + 1));
// The message and settings on screen, or nothing after saying what is missing.
async function composeRun() {
  const accountName = bulkAccountNameInput.value.trim();
  if (!accountName) { bulkStatus(BananaForm.missing([bulkAccountNameInput]), "error"); return; }
  if (connectionMissing()) return;
  const text = bulkMessageText.value.trim();
  const file = bulkMessageImage.files[0];
  if (!text && !file) { BananaForm.markInvalid(bulkMessageText); bulkStatus(t("crm.sendEmpty"), "error"); bulkMessageText.focus(); return; }
  let image = null;
  try { if (file) image = await fileToImage(file); }
  catch { bulkStatus(t("crm.bulk.imageError"), "error"); return; }
  return { text, image, accountName, messagesPerContact: Math.max(1, Math.floor(Number(bulkMessagesPerContact.value)) || 1), delaySeconds: delaySecondsValue() };
}
bulkSendButton.addEventListener("click", async () => {
  const options = await composeRun();
  if (!options) return;
  const contacts = selectedContacts();
  if (!contacts.length) {
    // Who can get the message depends on what was just typed: count from a fresh list, never the one on screen.
    runWarningShown = false;
    bulkSendButton.disabled = true;
    const loaded = await loadBulkContacts(1);
    bulkSendButton.disabled = running;
    if (!loaded || running) return;
  }
  askConfirm({ ...options, contacts, recipientCount: wantedCount() });
});

// Nothing is sent until the operator has seen who gets what. The confirmed options are the ones that run.
let confirmedRun = null;
function askConfirm(options) {
  const { text, image, contacts, accountName, messagesPerContact, delaySeconds } = options;
  const count = contacts.length || Math.min(options.recipientCount, bulkTotalUnsent);
  if (!count) { bulkStatus(t("crm.bulk.empty"), "error"); return; }
  // Rough: page load plus the scanner's fixed waits for each message, and the average pause (1.5 x the delay).
  const seconds = count * (5 + messagesPerContact * (image ? 12 : 5)) + (count - 1) * delaySeconds * 1.5;
  const rows = [
    ["crm.bulk.confirmTo", contacts.length ? t("crm.bulk.targetSelected", { count }) : t("crm.bulk.targetFirst", { count })],
    ["crm.bulk.confirmFrom", accountName],
    ["crm.bulk.messageLabel", [text, image && t("crm.bulk.withImage")].filter(Boolean).join("\n")],
    ["crm.bulk.perContact", String(messagesPerContact)],
    ["crm.bulk.confirmTime", t("crm.bulk.minutes", { count: Math.max(1, Math.round(seconds / 60)) })]
  ];
  $bulk("confirm-title").textContent = t("crm.bulk.confirmTitle", { count });
  $bulk("confirm-list").replaceChildren(...rows.flatMap(([key, value]) => {
    const term = document.createElement("dt");
    term.textContent = t(key);
    const detail = document.createElement("dd");
    detail.textContent = value;
    return [term, detail];
  }));
  confirmedRun = { ...options, recipientCount: count }; // never more than the number shown
  bulkConfirm.returnValue = "";
  bulkConfirm.showModal();
}
bulkConfirm.addEventListener("close", () => {
  if (bulkConfirm.returnValue === "send" && confirmedRun) run(confirmedRun);
  confirmedRun = null;
});
bulkStopButton.addEventListener("click", () => stop());

// Ad hoc single send: one pasted Messenger link, the same composed text+image, no CRM involvement at all —
// never calls markSent, never touches bulkContacts/bulkTotalUnsent.
bulkSingleSendButton.addEventListener("click", async () => {
  const accountName = bulkAccountNameInput.value.trim();
  if (!accountName) { bulkSingleStatus(BananaForm.missing([bulkAccountNameInput]), "error"); return; }
  const conversationId = extractConversationId(bulkSingleLinkInput.value);
  if (!conversationId) { BananaForm.markInvalid(bulkSingleLinkInput); bulkSingleStatus(t("crm.bulk.singleInvalidLink"), "error"); bulkSingleLinkInput.focus(); return; }
  const text = bulkMessageText.value.trim();
  const file = bulkMessageImage.files[0];
  if (!text && !file) { BananaForm.markInvalid(bulkMessageText); bulkSingleStatus(t("crm.sendEmpty"), "error"); bulkMessageText.focus(); return; }
  let image = null;
  try { if (file) image = await fileToImage(file); }
  catch { bulkSingleStatus(t("crm.bulk.imageError"), "error"); return; }
  bulkSingleSendButton.disabled = bulkSendButton.disabled = true; // two sends at once would fight over the active tab
  bulkSingleStatus(t("crm.bulk.singleSending"));
  let tab = null;
  const endTurn = await BananaSchedule.takeTurn();
  try {
    const net = BananaNet.addresses("", bulkSingleLinkInput.value.trim()); // the CRM plays no part here
    if (!await BananaNet.online(net)) throw new Error("offline");
    const started = Date.now();
    tab = await openSendTab(bulkSingleLinkInput.value.trim());
    await BananaMessengerDashboard.waitForMessengerTab(tab.id);
    await BananaMessengerDashboard.ensureScanner(await chrome.tabs.get(tab.id));
    const result = await BananaNet.judge(await sendAllRepeats(tab.id, text, image, conversationId, accountName, 1), started, net);
    if (!result.ok) throw new Error(result.error);
    bulkSingleStatus(t("crm.bulk.singleSent"), "success");
  } catch (error) {
    bulkSingleStatus(t("crm.bulk.singleFailed", { error: errorMessage(error) }), "error");
  } finally {
    try { if (tab) await closeSendTab(tab); } finally { endTurn(); }
    bulkSingleSendButton.disabled = bulkSendButton.disabled = false;
  }
});

BananaI18n.onChange(() => { renderAccount(); renderBulkContacts(); });

renderBulkContacts();
Promise.all([loadBulkListUrl(), loadBulkAccountName()]).then(async () => {
  await loadBulkContacts(1);
  await BananaSchedule.bind({
    name: "messenger",
    run,
    async compose() {
      const options = await composeRun();
      return options && { ...options, filters: listOptions(), only: bulkSelected.size ? [...bulkSelected.keys()] : null };
    },
    describe: ({ accountName, only, filters }) => [accountName, only ? t("crm.bulk.targetSelected", { count: only.length }) : t("crm.schedule.everyone"),
      filters.weeks && bulkPeriod.querySelector(`[value="${filters.weeks}"]`)?.textContent, filters.search && t("crm.schedule.search", { search: filters.search })].filter(Boolean).join(" · ")
  });
});

globalThis.BananaBulkSend = { renderPreview, loadContacts: loadBulkContacts, run, stop, selectedContacts };
