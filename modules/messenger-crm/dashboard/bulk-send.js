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
    bulkContactCount.textContent = String(result.total);
    bulkRecipientCount.textContent = String(result.total);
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
  bulkContactCount.textContent = String(bulkContacts.length);
  bulkRecipientCount.textContent = String(bulkContacts.length);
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
        if (!result.ok) { bulkStatus(t("crm.bulk.skip", { name: contact.contact_name, error: result.error })); continue; }
        await markSentWithRetry(settings, contact.conversation_id);
        removeContactRow(contact.conversation_id);
        sent++;
      } finally {
        await chrome.tabs.remove(tab.id).catch(() => {});
      }
      if (stopRequested) break;
      await wait((delaySeconds + Math.random() * delaySeconds) * 1000);
    }
    bulkStatus(t("crm.bulk.done", { sent, total: queue.length }), "success");
  } catch (error) {
    bulkStatus(t("crm.bulk.halted", { error: error.message }), "error");
  } finally {
    running = false;
    bulkSendButton.disabled = false;
    bulkStopButton.hidden = true;
  }
}

function stop() { stopRequested = true; }

document.querySelector("#bulk-tab").addEventListener("click", () => showTab("bulk"));
bulkMessageText.addEventListener("input", renderPreview);
bulkMessageImage.addEventListener("change", renderPreview);
bulkPrevButton.addEventListener("click", () => loadBulkContacts(bulkCurrentPage - 1));
bulkNextButton.addEventListener("click", () => loadBulkContacts(bulkCurrentPage + 1));
bulkSendButton.addEventListener("click", async () => {
  const file = bulkMessageImage.files[0];
  const image = file ? await fileToImage(file) : null;
  run({
    text: bulkMessageText.value,
    image,
    recipientCount: Number(bulkRecipientCount.textContent) || 0,
    messagesPerContact: Math.max(1, Number(bulkMessagesPerContact.value) || 1),
    delaySeconds: Math.max(0, Number(bulkDelaySeconds.value) || 0)
  });
});
bulkStopButton.addEventListener("click", () => stop());

BananaI18n.onChange(() => renderBulkContacts());

renderBulkContacts();
loadBulkContacts(1);

globalThis.BananaBulkSend = { renderPreview, loadContacts: loadBulkContacts, run, stop };
