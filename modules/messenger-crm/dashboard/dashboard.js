// Messenger CRM dashboard. Settings live in BananaMessengerSettings, API calls go through BananaCrmApi,
// and scanning reuses the content scripts Banana One registers for an authorised facebook.com.
const PER_PAGE = 20;
const { t } = BananaI18n;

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
const tabNames = ["scan", "settings", "bulk"];
const tabButtons = tabNames.map((name) => document.querySelector(`#${name}-tab`));
const tabPanels = tabNames.map((name) => document.querySelector(`#${name}-panel`));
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

// Connection label keeps its i18n key so a language switch re-translates it.
function setConnection(key) {
  connectionState.classList.add("ok");
  connectionState.lastElementChild.dataset.i18n = key;
  connectionState.lastElementChild.textContent = t(key);
}

function status(message, kind) {
  statusBox.textContent = message;
  statusBox.className = "status " + (kind || "");
  if (kind) BananaForm.toast(message, kind); // the box is out of sight on the other tabs
}

// Opens the connection settings with the empty fields marked. True when something is missing.
function connectionMissing() {
  if (apiBaseInput.value.trim() && tokenInput.value.trim()) return false;
  showTab("settings");
  status(BananaForm.missing([apiBaseInput, tokenInput]), "error");
  return true;
}

function showTab(name) {
  tabNames.forEach((tabName, i) => {
    const active = tabName === name;
    tabPanels[i].hidden = !active;
    tabButtons[i].classList.toggle("active", active);
    tabButtons[i].setAttribute("aria-selected", String(active));
  });
}

function errorMessage(error) {
  const text = (error && error.message) || "";
  if (text === "api-network" && !navigator.onLine) return t("crm.err.offline");
  // Codes with a "crm.err.<code>" string of their own (the content script's send errors).
  if (text && t("crm.err." + text) !== "crm.err." + text) return t("crm.err." + text);
  return text === "messenger-not-open" ? t("crm.err.notOpen")
    : text === "site-permission-required" ? t("crm.err.sitePermission")
      : text === "not-configured" ? t("crm.err.notConfigured")
      : text === "api-401" ? t("crm.err.api401")
        : text === "api-503" ? t("crm.err.api503")
          : text.indexOf("api-") === 0 || error instanceof TypeError ? t("crm.err.api")
            : text || t("crm.err.generic");
}

// Send errors that mean the contact cannot be messaged at all: saved in the CRM as blocked, with the text shown here.
const isBlockedError = (code) => code === "recipient-unavailable" || code === "composer-not-found";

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
  pageInfo.textContent = t("crm.page", { page: currentPage, last: lastPage });
  prevButton.disabled = currentPage <= 1;
  nextButton.disabled = currentPage >= lastPage;
  contactsBody.replaceChildren();
  if (!contacts.length) {
    const row = document.createElement("tr");
    row.className = "empty";
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.textContent = t("crm.empty");
    row.append(cell);
    contactsBody.append(row);
    return;
  }
  for (const contact of contacts) {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    name.className = "contact-name";
    name.textContent = contact.contact_name;
    if (contact.blocked_at) {
      const badge = document.createElement("small");
      badge.className = "blocked-badge";
      badge.textContent = t("crm.blocked", { reason: contact.blocked_reason || "" });
      name.append(badge);
    }
    const id = document.createElement("td");
    id.className = "id-cell";
    id.textContent = contact.conversation_id;
    const phone = document.createElement("td");
    phone.className = "id-cell";
    phone.textContent = contact.phone || "—";
    if (contact.customer_name) phone.title = t("crm.customer", { name: contact.customer_name });
    const lastMessage = document.createElement("td");
    lastMessage.className = "id-cell";
    lastMessage.textContent = contact.last_message_at ? new Date(contact.last_message_at).toLocaleDateString(BananaI18n.get() === "en" ? "en-GB" : "vi-VN") : "—";
    if (contact.last_message_label) lastMessage.title = t("crm.lastMessageAt", { label: contact.last_message_label });
    const urlCell = document.createElement("td");
    urlCell.hidden = true; // hidden for now, with its column header in dashboard.html
    const link = document.createElement("a");
    link.className = "url-link";
    link.href = contact.conversation_url;
    link.textContent = t("crm.openConversation");
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    urlCell.append(link);
    const messageCell = document.createElement("td");
    const input = document.createElement("input");
    input.className = "message-input";
    input.placeholder = t("crm.messagePlaceholder");
    input.setAttribute("aria-label", t("crm.messageTo", { name: contact.contact_name }));
    messageCell.append(input);
    const actionCell = document.createElement("td");
    const send = document.createElement("button");
    send.className = "send-button";
    send.textContent = t("crm.send");
    input.disabled = send.disabled = Boolean(contact.blocked_at); // a blocked contact is never messaged again
    send.addEventListener("click", async () => {
      const text = input.value.trim();
      if (!text) { BananaForm.markInvalid(input); status(t("crm.sendEmpty"), "error"); input.focus(); return; }
      send.disabled = true;
      status(t("crm.sendOpening", { name: contact.contact_name }));
      const settings = formSettings();
      const net = BananaNet.addresses(settings.apiBase, contact.conversation_url);
      try {
        if (!await BananaNet.online(net)) throw new Error("offline");
        const started = Date.now();
        const tab = await messengerTab();
        const loaded = waitForMessengerTab(tab.id);
        await chrome.tabs.update(tab.id, { url: contact.conversation_url, active: true });
        await loaded;
        const result = await BananaNet.judge(await chrome.tabs.sendMessage(tab.id, {
          type: "SEND_MESSENGER_MESSAGE",
          text,
          accountName: settings.accountName, // under another profile a missing composer says nothing about this contact
          conversationId: contact.conversation_id
        }).catch(() => ({ ok: false, error: "send-uncertain" })), started, net);
        if (!result || !result.ok) throw new Error((result && result.error) || "send-failed");
        status(t("crm.sendDone", { name: contact.contact_name }), "success");
        input.value = "";
      } catch (error) {
        // "Not sent" would invite a second send when the message may in fact have gone out.
        if (isBlockedError(error.message)) {
          const reason = errorMessage(error);
          try {
            await BananaCrmApi.markBlocked(settings, contact.conversation_id, BananaI18n.vi("crm.err." + error.message));
            removeContactRow(contact.conversation_id); // bulk-send.js: also drops a tick made there earlier
            await loadContacts(currentPage);
            status(t("crm.markedBlocked", { name: contact.contact_name, error: reason }), "error");
          } catch (saveError) {
            status(t("crm.markBlockedFailed", { name: contact.contact_name, error: reason, saveError: errorMessage(saveError) }), "error");
          }
          return;
        }
        status(["send-uncertain", "account-mismatch", "offline"].includes(error.message) ? errorMessage(error) : t("crm.sendFailed"), "error");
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
    // A fast page can be complete before the listener exists. A tab still on its blank start page does not count.
    chrome.tabs.get(tabId).then((tab) => {
      if (tab.status === "complete" && tab.url?.startsWith("https:")) listener(tabId, { status: "complete" });
    }, () => {});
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
  if (!accountName) { status(BananaForm.missing([accountInput]), "error"); return; }
  if (connectionMissing()) return;
  scanButton.disabled = true;
  stopButton.hidden = false;
  stopButton.disabled = false;
  lastSavedShown = 0;
  progress.hidden = false;
  progressText.textContent = t("crm.checkingProfile");
  status("");
  try {
    // The background worker saves each batch with the stored settings, so persist what is on screen first.
    await BananaMessengerSettings.save(settings);
    const tab = await messengerTab();
    scanningTabId = tab.id;
    await ensureScanner(tab);
    progressText.textContent = t("crm.scanningList");
    // Hidden tabs get throttled timers and no rendering, so Messenger stops loading rows; show it while scanning.
    const dashboardTab = await chrome.tabs.getCurrent();
    await chrome.tabs.update(tab.id, { active: true });
    const result = await chrome.tabs.sendMessage(tab.id, { type: "SCAN_MESSENGER", accountName })
      .catch(() => ({ ok: false, error: "no-connection" }));
    if (dashboardTab) await chrome.tabs.update(dashboardTab.id, { active: true }).catch(() => {});
    if (!result || !result.ok) {
      const errors = {
        "account-mismatch": t("crm.err.accountMismatch"),
        "site-permission-required": errorMessage(new Error("site-permission-required")),
        "conversation-list-not-found": t("crm.err.listNotFound"),
        "scan-failed": t("crm.err.scanFailed"),
        "no-connection": t("crm.err.noConnection")
      };
      const reason = errors[result && result.error] || errorMessage(new Error(result && result.error));
      throw new Error(result && result.saved ? t("crm.err.savedBeforeStop", { reason, n: result.saved }) : reason);
    }
    if (!result.count) { status(t("crm.noConversations"), "error"); return; }
    const note = t(result.stopped ? "crm.stoppedNote" : "crm.finishedNote")
      + (result.skipped ? " " + t("crm.resumedNote", { n: result.skipped }) : "");
    status(t("crm.done", { saved: result.saved, created: result.created, updated: result.updated, note }), "success");
    setConnection("crm.connected");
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
  progressText.textContent = t("crm.stopping");
  chrome.tabs.sendMessage(scanningTabId, { type: "STOP_MESSENGER_SCAN" }).catch(() => {});
}

document.querySelector("#scan-tab").addEventListener("click", () => showTab("scan"));
document.querySelector("#settings-tab").addEventListener("click", () => showTab("settings"));
document.querySelector("#scan-button").addEventListener("click", scanAndSync);
stopButton.addEventListener("click", stopScan);
document.querySelector("#save-settings").addEventListener("click", async () => {
  if (connectionMissing()) return;
  const settings = formSettings();
  try { new URL(settings.apiBase); }
  catch { BananaForm.markInvalid(apiBaseInput); status(t("crm.err.invalidApi"), "error"); return; }
  await BananaMessengerSettings.save(settings);
  setConnection("crm.settingsJustSaved");
  status(t("crm.savedCheck"), "success");
  loadContacts(1);
});
const openOnStartup = document.querySelector("#open-on-startup");
openOnStartup.addEventListener("change", () => BananaMessengerSettings.setOpensOnStartup(openOnStartup.checked));
prevButton.addEventListener("click", () => loadContacts(currentPage - 1));
nextButton.addEventListener("click", () => loadContacts(currentPage + 1));

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "MESSENGER_SCAN_PROGRESS") {
    if (!stopButton.disabled) {
      progressText.textContent = t(message.offline ? "crm.progressOffline" : message.waiting ? "crm.progressWaiting" : "crm.progress", { count: message.count, saved: message.saved });
    }
    if (message.saved > lastSavedShown) { lastSavedShown = message.saved; loadContacts(currentPage); }
  }
  if (message.type === "MESSENGER_AUTO_SYNC_COMPLETE") loadContacts(currentPage);
});

BananaI18n.bindSwitch();
// Static text re-translates itself; the table, pager and messages are rebuilt in the new language.
BananaI18n.onChange(() => {
  renderContacts();
  status("");
});

// Shared with bulk-send.js (Task 4's send loop) instead of it duplicating these.
globalThis.BananaMessengerDashboard = { ensureScanner, waitForMessengerTab };

(async () => {
  const settings = await BananaMessengerSettings.get();
  accountInput.value = settings.accountName;
  apiBaseInput.value = settings.apiBase;
  tokenInput.value = settings.token;
  openOnStartup.checked = await BananaMessengerSettings.opensOnStartup();
  renderContacts();
  if (BananaMessengerSettings.isComplete(settings)) {
    setConnection("crm.settingsSaved");
    loadContacts(1);
  }
})();
