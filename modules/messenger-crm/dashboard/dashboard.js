// Messenger CRM dashboard. Settings live in BananaMessengerSettings, API calls go through BananaCrmApi,
// and scanning reuses the content scripts Banana One registers for an authorised facebook.com.
const PER_PAGE = 20;

const accountInput = document.querySelector("#account-name");
const apiBaseInput = document.querySelector("#api-base");
const tokenInput = document.querySelector("#api-token");
const connectionState = document.querySelector("#connection-state");
const scanButton = document.querySelector("#scan-button");
const statusBox = document.querySelector("#status");
const progress = document.querySelector("#scan-progress");
const progressText = document.querySelector("#progress-text");
const contactCount = document.querySelector("#contact-count");
const contactsBody = document.querySelector("#contacts-body");
const tabButtons = [document.querySelector("#scan-tab"), document.querySelector("#settings-tab")];
const pager = document.querySelector("#pager");
const pageInfo = document.querySelector("#page-info");
const prevButton = document.querySelector("#prev-page");
const nextButton = document.querySelector("#next-page");

// The CRM backend is the source of truth; the table shows one server page at a time.
let contacts = [];
let currentPage = 1;
let lastPage = 1;
let lastSavedShown = 0;
let scanningTabId = null;
const stopButton = document.querySelector("#stop-button");

function status(message, kind) {
  statusBox.textContent = message;
  statusBox.className = "status " + (kind || "");
}

function showTab(name) {
  const scan = name === "scan";
  document.querySelector("#scan-panel").hidden = !scan;
  document.querySelector("#settings-panel").hidden = scan;
  tabButtons[0].classList.toggle("active", scan);
  tabButtons[1].classList.toggle("active", !scan);
  tabButtons[0].setAttribute("aria-selected", String(scan));
  tabButtons[1].setAttribute("aria-selected", String(!scan));
}

function errorMessage(error) {
  const text = (error && error.message) || "";
  return text === "messenger-not-open" ? "Mở Messenger (facebook.com/messages) và cấp quyền facebook.com trong popup Banana One (Cho phép website), rồi thử lại."
    : text === "site-permission-required" ? "Chưa cấp quyền facebook.com. Mở popup Banana One trên tab Messenger và chọn Cho phép website."
      : text === "not-configured" ? "Cài đặt API URL và token trước khi đồng bộ."
      : text === "api-401" ? "API token không đúng."
        : text === "api-503" ? "Backend chưa cấu hình MESSENGER_SYNC_TOKEN."
          : text.indexOf("api-") === 0 || error instanceof TypeError ? "Backend API chưa kết nối được. Kiểm tra URL và cấu hình CORS của backend."
            : text || "Có lỗi khi quét và đồng bộ.";
}

function formSettings() {
  return { accountName: accountInput.value.trim(), apiBase: apiBaseInput.value.trim().replace(/\/+$/, ""), token: tokenInput.value.trim() };
}

async function loadContacts(page) {
  const settings = formSettings();
  if (!BananaMessengerSettings.isComplete(settings)) return;
  prevButton.disabled = nextButton.disabled = true;
  try {
    const result = await BananaCrmApi.listContacts(settings, { page, perPage: PER_PAGE });
    contacts = result.data;
    currentPage = result.current_page;
    lastPage = Math.max(1, result.last_page);
    contactCount.textContent = String(result.total);
    renderContacts();
  } catch (error) {
    status(errorMessage(error), "error");
    renderContacts();
  }
}

function renderContacts() {
  pager.hidden = lastPage <= 1;
  pageInfo.textContent = "Trang " + currentPage + " / " + lastPage;
  prevButton.disabled = currentPage <= 1;
  nextButton.disabled = currentPage >= lastPage;
  contactsBody.replaceChildren();
  if (!contacts.length) {
    const row = document.createElement("tr");
    row.className = "empty";
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.textContent = "Chưa có khách nào trong CRM. Mở Messenger, cấp quyền facebook.com trong popup Banana One rồi bấm Quét và đồng bộ.";
    row.append(cell);
    contactsBody.append(row);
    return;
  }
  for (const contact of contacts) {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    name.className = "contact-name";
    name.textContent = contact.contact_name;
    const id = document.createElement("td");
    id.className = "id-cell";
    id.textContent = contact.conversation_id;
    const phone = document.createElement("td");
    phone.className = "id-cell";
    phone.textContent = contact.phone || "—";
    if (contact.customer_name) phone.title = "Khách hàng: " + contact.customer_name;
    const lastMessage = document.createElement("td");
    lastMessage.className = "id-cell";
    lastMessage.textContent = contact.last_message_at ? new Date(contact.last_message_at).toLocaleDateString("vi-VN") : "—";
    if (contact.last_message_label) lastMessage.title = "Lúc quét Messenger ghi: " + contact.last_message_label;
    const urlCell = document.createElement("td");
    const link = document.createElement("a");
    link.className = "url-link";
    link.href = contact.conversation_url;
    link.textContent = "Mở hội thoại ↗";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    urlCell.append(link);
    const messageCell = document.createElement("td");
    const input = document.createElement("input");
    input.className = "message-input";
    input.placeholder = "Nhập nội dung…";
    input.setAttribute("aria-label", "Tin nhắn gửi tới " + contact.contact_name);
    messageCell.append(input);
    const actionCell = document.createElement("td");
    const send = document.createElement("button");
    send.className = "send-button";
    send.textContent = "Gửi tin nhắn";
    send.addEventListener("click", async () => {
      const text = input.value.trim();
      if (!text) { status("Nhập nội dung tin nhắn trước.", "error"); input.focus(); return; }
      send.disabled = true;
      status("Đang mở hội thoại với " + contact.contact_name + "…");
      try {
        const tab = await messengerTab();
        const loaded = waitForMessengerTab(tab.id);
        await chrome.tabs.update(tab.id, { url: contact.conversation_url, active: true });
        await loaded;
        const result = await chrome.tabs.sendMessage(tab.id, {
          type: "SEND_MESSENGER_MESSAGE",
          text,
          conversationId: contact.conversation_id
        });
        if (!result || !result.ok) throw new Error((result && result.error) || "send-failed");
        status("Đã gửi tin nhắn tới " + contact.contact_name + ".", "success");
        input.value = "";
      } catch {
        status("Chưa gửi được. Mở hội thoại và kiểm tra ô soạn tin nhắn.", "error");
      } finally {
        send.disabled = false;
      }
    });
    actionCell.append(send);
    row.append(name, id, phone, lastMessage, urlCell, messageCell, actionCell);
    contactsBody.append(row);
  }
}

async function messengerTab() {
  const tabs = await chrome.tabs.query({ url: "https://www.facebook.com/messages/*" });
  if (!tabs.length) throw new Error("messenger-not-open");
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
}

function waitForMessengerTab(tabId) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { chrome.tabs.onUpdated.removeListener(listener); reject(new Error("timeout")); }, 12000);
    function listener(updatedId, info) {
      if (updatedId === tabId && info.status === "complete") {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

// Scripts are registered for authorised sites; a Messenger tab opened before authorisation gets them injected now.
async function ensureScanner(tab) {
  if (!await BananaSites.contains(BananaSites.siteForUrl(tab.url))) throw new Error("site-permission-required");
  const ping = await chrome.tabs.sendMessage(tab.id, { type: "BANANA_PING" }).catch(() => null);
  if (!ping?.ok) await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: BananaSites.FILES });
}

async function scanAndSync() {
  const settings = formSettings();
  const accountName = settings.accountName;
  if (!accountName) { status("Nhập tên profile Facebook cần xác nhận.", "error"); accountInput.focus(); return; }
  if (!settings.apiBase || !settings.token) { status("Cài đặt API URL và token trước khi đồng bộ.", "error"); showTab("settings"); return; }
  scanButton.disabled = true;
  stopButton.hidden = false;
  stopButton.disabled = false;
  lastSavedShown = 0;
  progress.hidden = false;
  progressText.textContent = "Đang kiểm tra profile Facebook…";
  status("");
  try {
    // The background worker saves each batch with the stored settings, so persist what is on screen first.
    await BananaMessengerSettings.save(settings);
    const tab = await messengerTab();
    scanningTabId = tab.id;
    await ensureScanner(tab);
    progressText.textContent = "Đang quét danh sách hội thoại…";
    // Hidden tabs get throttled timers and no rendering, so Messenger stops loading rows; show it while scanning.
    const dashboardTab = await chrome.tabs.getCurrent();
    await chrome.tabs.update(tab.id, { active: true });
    // ponytail: 30-minute safety cap; batches are saved as the scan goes, so stopping loses nothing saved.
    const timer = setTimeout(stopScan, 1800000);
    const result = await chrome.tabs.sendMessage(tab.id, { type: "SCAN_MESSENGER", accountName })
      .catch(() => ({ ok: false, error: "no-connection" }));
    clearTimeout(timer);
    if (dashboardTab) await chrome.tabs.update(dashboardTab.id, { active: true }).catch(() => {});
    if (!result || !result.ok) {
      const errors = {
        "account-mismatch": "Tên profile trên Messenger không trùng khớp. Đã dừng quét.",
        "site-permission-required": errorMessage(new Error("site-permission-required")),
        "conversation-list-not-found": "Không thấy danh sách Đoạn chat. Mở hộp thư Messenger rồi thử lại.",
        "scan-failed": "Quét bị gián đoạn. Tải lại Messenger rồi thử lại.",
        "no-connection": "Không kết nối được Messenger. Hãy tải lại tab Messenger."
      };
      const reason = errors[result && result.error] || errorMessage(new Error(result && result.error));
      throw new Error(result && result.saved ? reason + " Đã lưu " + result.saved + " khách trước khi dừng." : reason);
    }
    if (!result.count) { status("Không tìm thấy hội thoại nào đang tải trong danh sách.", "error"); return; }
    const note = result.stopped ? " Đã dừng theo yêu cầu." : " Đã quét hết danh sách.";
    status("Đã lưu " + result.saved + " khách vào CRM. Mới " + result.created + ", cập nhật " + result.updated + "." + note, "success");
    connectionState.classList.add("ok");
    connectionState.lastElementChild.textContent = "CRM đã kết nối";
    await loadContacts(1);
  } catch (error) {
    status(errorMessage(error), "error");
  } finally {
    progress.hidden = true;
    stopButton.hidden = true;
    scanButton.disabled = false;
    scanningTabId = null;
  }
}

function stopScan() {
  if (!scanningTabId) return;
  stopButton.disabled = true;
  progressText.textContent = "Đang dừng và lưu phần còn lại…";
  chrome.tabs.sendMessage(scanningTabId, { type: "STOP_MESSENGER_SCAN" }).catch(() => {});
}

document.querySelector("#scan-tab").addEventListener("click", () => showTab("scan"));
document.querySelector("#settings-tab").addEventListener("click", () => showTab("settings"));
document.querySelector("#scan-button").addEventListener("click", scanAndSync);
stopButton.addEventListener("click", stopScan);
document.querySelector("#save-settings").addEventListener("click", async () => {
  const settings = formSettings();
  try { new URL(settings.apiBase); }
  catch { status("Địa chỉ API chưa hợp lệ.", "error"); return; }
  await BananaMessengerSettings.save(settings);
  connectionState.classList.add("ok");
  connectionState.lastElementChild.textContent = "Đã lưu cấu hình";
  status("Đã lưu. Kiểm tra token và CORS ở backend rồi quét danh sách.", "success");
  loadContacts(1);
});
prevButton.addEventListener("click", () => loadContacts(currentPage - 1));
nextButton.addEventListener("click", () => loadContacts(currentPage + 1));

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "MESSENGER_SCAN_PROGRESS") {
    if (!stopButton.disabled) {
      progressText.textContent = "Đang cuộn và quét… " + message.count + " khách · đã lưu " + message.saved + " vào CRM";
    }
    if (message.saved > lastSavedShown) { lastSavedShown = message.saved; loadContacts(currentPage); }
  }
  if (message.type === "MESSENGER_AUTO_SYNC_COMPLETE") loadContacts(currentPage);
});

// The dashboard follows the popup's password unlock; locked, it shows nothing from the CRM.
(async () => {
  if (!await BananaAccess.isUnlocked()) {
    document.body.classList.add("is-locked");
    return;
  }
  const settings = await BananaMessengerSettings.get();
  accountInput.value = settings.accountName;
  apiBaseInput.value = settings.apiBase;
  tokenInput.value = settings.token;
  renderContacts();
  if (BananaMessengerSettings.isComplete(settings)) {
    connectionState.classList.add("ok");
    connectionState.lastElementChild.textContent = "Cấu hình đã lưu";
    loadContacts(1);
  }
})();
