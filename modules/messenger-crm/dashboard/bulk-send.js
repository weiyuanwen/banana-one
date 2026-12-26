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

let bulkContacts = [];
let bulkCurrentPage = 1;
let bulkLastPage = 1;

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

document.querySelector("#bulk-tab").addEventListener("click", () => showTab("bulk"));
bulkMessageText.addEventListener("input", renderPreview);
bulkMessageImage.addEventListener("change", renderPreview);
bulkPrevButton.addEventListener("click", () => loadBulkContacts(bulkCurrentPage - 1));
bulkNextButton.addEventListener("click", () => loadBulkContacts(bulkCurrentPage + 1));

BananaI18n.onChange(() => renderBulkContacts());

renderBulkContacts();
loadBulkContacts(1);

// Task 4 extends this same object with run/stop for the actual send loop.
globalThis.BananaBulkSend = { renderPreview, loadContacts: loadBulkContacts };
