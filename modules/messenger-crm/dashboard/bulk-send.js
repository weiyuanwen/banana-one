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

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let bulkContacts = [];
let bulkCurrentPage = 1;
let bulkLastPage = 1;
let stopRequested = false;
let running = false;
// The true unsent count across every page (what loadBulkContacts gets from the server as result.total), tracked
// separately from bulkContacts.length: bulkContacts only ever holds ONE page's worth of rows, so removeContactRow
// must not use its length as the displayed total (that previously corrupted #bulk-recipient-count/#bulk-contact-count
// down to the current page size after the very first send).
let bulkTotalUnsent = 0;

function bulkStatus(message, kind) {
  bulkStatusBox.textContent = message;
  bulkStatusBox.className = "status " + (kind || "");
}

// Named loadBulkContacts (not loadContacts): classic scripts share one global scope, and a same-named top-level
// function here would silently overwrite dashboard.js's own loadContacts. Exported below as BananaBulkSend.loadContacts.
// Settings read straight from storage (not the scan tab's form) since this tab has no settings fields of its own.
async function loadBulkContacts(page) {
  const settings = await BananaMessengerSettings.get();
  if (!BananaMessengerSettings.isComplete(settings)) return;
  bulkPrevButton.disabled = bulkNextButton.disabled = true;
  try {
    const result = await BananaCrmApi.listUnsent(settings, { page, perPage: PER_PAGE });
    bulkContacts = result.data;
    bulkCurrentPage = result.current_page;
    bulkLastPage = Math.max(1, result.last_page);
    bulkTotalUnsent = result.total;
    bulkContactCount.textContent = String(bulkTotalUnsent);
    bulkRecipientCount.textContent = String(bulkTotalUnsent);
    renderBulkContacts();
  } catch (error) {
    bulkStatus(errorMessage(error), "error");
    renderBulkContacts();
  }
}

function renderBulkContacts() {
  bulkPager.hidden = bulkLastPage <= 1;
  bulkPageInfo.textContent = t("crm.page", { page: bulkCurrentPage, last: bulkLastPage });
  bulkPrevButton.disabled = bulkCurrentPage <= 1;
  bulkNextButton.disabled = bulkCurrentPage >= bulkLastPage;
  bulkContactsBody.replaceChildren();
  if (!bulkContacts.length) {
    const row = document.createElement("tr");
    row.className = "empty";
    const cell = document.createElement("td");
    cell.colSpan = 3;
    cell.textContent = t("crm.bulk.empty");
    row.append(cell);
    bulkContactsBody.append(row);
    return;
  }
  for (const contact of bulkContacts) {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    name.className = "contact-name";
    name.textContent = contact.contact_name;
    const id = document.createElement("td");
    id.className = "id-cell";
    id.textContent = contact.conversation_id;
    const lastMessage = document.createElement("td");
    lastMessage.className = "id-cell";
    lastMessage.textContent = contact.last_message_at
      ? new Date(contact.last_message_at).toLocaleDateString(BananaI18n.get() === "en" ? "en-GB" : "vi-VN")
      : "—";
    row.append(name, id, lastMessage);
    bulkContactsBody.append(row);
  }
}

function renderPreview() {
  bulkPreviewText.textContent = bulkMessageText.value;
  const file = bulkMessageImage.files[0];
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
  const index = bulkContacts.findIndex((contact) => contact.conversation_id === conversationId);
  if (index === -1) return;
  bulkContacts.splice(index, 1);
  bulkTotalUnsent = Math.max(0, bulkTotalUnsent - 1);
  bulkContactCount.textContent = String(bulkTotalUnsent);
  bulkRecipientCount.textContent = String(bulkTotalUnsent);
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
async function fetchBatch(count) {
  const settings = await BananaMessengerSettings.get();
  const seen = new Set();
  const contacts = [];
  for (let page = 1; contacts.length < count; page++) {
    const result = await BananaCrmApi.listUnsent(settings, { page, perPage: 100 });
    for (const contact of result.data) {
      if (seen.has(contact.conversation_id)) continue;
      seen.add(contact.conversation_id);
      contacts.push(contact);
    }
    if (page >= result.last_page) break;
  }
  return contacts.slice(0, count);
}

// Reports sentCount (how many repeats actually went out) separately from ok (whether every repeat succeeded):
// if repeat 1 of 2 sent and repeat 2 failed, the contact still received one real message, so run() must still mark
// it sent even though ok is false — a partial send is still a send, not a skip.
async function sendAllRepeats(tabId, text, image, conversationId, repeats) {
  let sentCount = 0;
  for (let i = 0; i < repeats; i++) {
    const result = await chrome.tabs.sendMessage(tabId, {
      type: "SEND_MESSENGER_MESSAGE", text, conversationId,
      imageBase64: image?.base64, imageMime: image?.mime
    });
    if (!result?.ok) return { ok: false, error: result?.error, sentCount };
    sentCount++;
  }
  return { ok: true, sentCount };
}

// attemptId is reused across every retry of the same contact so the (idempotent) backend never records two
// mark-sent attempts for one send. Exhausting retries throws, which run() treats as a reason to halt the whole
// run rather than move on: the message already went out, so silently skipping would drop it from tracking.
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
  bulkSendButton.disabled = true;
  bulkStopButton.hidden = false;
  bulkStopButton.disabled = false;
  const settings = await BananaMessengerSettings.get();
  const failures = [];
  // Set right before the one call that can throw after a message has genuinely gone out (markSentWithRetry).
  // If it throws while this is set, the catch below knows the halt happened after a real send, not before one.
  let sentButUnmarked = null;
  try {
    const queue = await fetchBatch(recipientCount);
    let sent = 0;
    for (const contact of queue) {
      if (stopRequested) break;
      bulkStatus(t("crm.bulk.sending", { name: contact.contact_name, sent, total: queue.length }));
      const tab = await chrome.tabs.create({ url: contact.conversation_url, active: true });
      try {
        await BananaMessengerDashboard.waitForMessengerTab(tab.id);
        // tab (from tabs.create) is a snapshot from before navigation; its .url is still blank at this point,
        // which makes ensureScanner's site check fail every time. Re-fetch the live tab for its real .url.
        await BananaMessengerDashboard.ensureScanner(await chrome.tabs.get(tab.id));
        const result = await sendAllRepeats(tab.id, text, image, contact.conversation_id, messagesPerContact);
        if (result.sentCount === 0) {
          failures.push({ name: contact.contact_name, error: result.error });
          bulkStatus(t("crm.bulk.skip", { name: contact.contact_name, error: result.error }));
          continue;
        }
        // At least one repeat actually sent — track it even if a later repeat in this same batch failed
        // (result.ok false): a partially-sent message is still a message that went out.
        sentButUnmarked = contact;
        await markSentWithRetry(settings, contact.conversation_id);
        sentButUnmarked = null;
        removeContactRow(contact.conversation_id);
        sent++;
        if (!result.ok) {
          failures.push({ name: contact.contact_name, error: result.error, partial: true });
          bulkStatus(t("crm.bulk.partial", { name: contact.contact_name, sentCount: result.sentCount, total: messagesPerContact, error: result.error }));
        }
      } finally {
        await chrome.tabs.remove(tab.id).catch(() => {});
      }
      if (stopRequested) break;
      await wait((delaySeconds + Math.random() * delaySeconds) * 1000);
    }
    const doneMessage = t("crm.bulk.done", { sent, total: queue.length });
    if (failures.length) bulkStatus(doneMessage + " " + t("crm.bulk.doneWithErrors", { count: failures.length }), "error");
    else bulkStatus(doneMessage, "success");
  } catch (error) {
    // haltedAfterSend specifically names the double-send risk: it only fires when the error came from
    // markSentWithRetry itself (a message already went out for sentButUnmarked), not from an earlier failure
    // (e.g. fetchBatch) where no message was ever sent and the plain "halted" message is accurate instead.
    bulkStatus(sentButUnmarked
      ? t("crm.bulk.haltedAfterSend", { name: sentButUnmarked.contact_name, error: error.message })
      : t("crm.bulk.halted", { error: error.message }), "error");
  } finally {
    running = false;
    bulkSendButton.disabled = false;
    bulkStopButton.hidden = true;
    // Resyncs the list/pager/counts with the server (removeContactRow only tracks what this run itself sent;
    // this also re-grounds bulkTotalUnsent if something else changed it server-side meanwhile).
    await loadBulkContacts(1);
  }
}

function stop() { stopRequested = true; }

document.querySelector("#bulk-tab").addEventListener("click", () => showTab("bulk"));
bulkMessageText.addEventListener("input", renderPreview);
bulkMessageImage.addEventListener("change", renderPreview);
bulkPrevButton.addEventListener("click", () => loadBulkContacts(bulkCurrentPage - 1));
bulkNextButton.addEventListener("click", () => loadBulkContacts(bulkCurrentPage + 1));
bulkSendButton.addEventListener("click", async () => {
  const text = bulkMessageText.value.trim();
  const file = bulkMessageImage.files[0];
  if (!text && !file) { bulkStatus(t("crm.sendEmpty"), "error"); bulkMessageText.focus(); return; }
  const image = file ? await fileToImage(file) : null;
  run({
    text,
    image,
    recipientCount: bulkTotalUnsent,
    messagesPerContact: Math.max(1, Number(bulkMessagesPerContact.value) || 1),
    // 10s is the stated floor (also the #bulk-delay-seconds min="10" HTML hint): clamp here too, since a typed
    // value isn't otherwise enforced before it reaches run().
    delaySeconds: Math.max(10, Number(bulkDelaySeconds.value) || 10)
  });
});
bulkStopButton.addEventListener("click", () => stop());

BananaI18n.onChange(() => renderBulkContacts());

renderBulkContacts();
loadBulkContacts(1);

globalThis.BananaBulkSend = { renderPreview, loadContacts: loadBulkContacts, run, stop };
