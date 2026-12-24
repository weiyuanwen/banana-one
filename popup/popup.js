// Popup shell: password unlock, tab switching and site access. Each module adds its tab panel through
// BananaPopup.registerPanel({ name, tab, panel, onShow, onHide, onRefresh }); see modules/*/popup-panel.js.
const unlockPanel = document.querySelector("#unlock-panel");
const unlockForm = document.querySelector("#unlock-form");
const unlockPassword = document.querySelector("#unlock-password");
const unlockSubmit = document.querySelector("#unlock-submit");
const unlockError = document.querySelector("#unlock-error");
const siteAccessButton = document.querySelector("#site-access-button");
const siteAccessStatus = document.querySelector("#site-access-status");
const panels = [];
let currentSite = null;
let siteAuthorized = false;
const EDIT_LIMIT_MESSAGE = "Console error";

function showEditLimit() {
  for (const element of document.querySelectorAll("[data-edit-limit-status]")) {
    element.textContent = EDIT_LIMIT_MESSAGE;
    element.dataset.state = "error";
  }
}

async function refreshEditLimit() {
  const result = await chrome.runtime.sendMessage({ type: "GET_EDIT_LIMIT" }).catch(() => null);
  if (result?.remaining === 0) showEditLimit();
}

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function refreshSiteAccess() {
  const tab = await currentTab();
  currentSite = BananaSites.siteForUrl(tab?.url);
  siteAuthorized = await BananaSites.contains(currentSite);
  document.body.classList.toggle("site-authorized", siteAuthorized);
  siteAccessButton.disabled = !currentSite;
  siteAccessButton.textContent = siteAuthorized ? "Thu hồi quyền website" : "Cho phép website";
  siteAccessStatus.textContent = !currentSite ? "Mở một trang Facebook hoặc Zalo để sử dụng."
    : siteAuthorized ? `Đã cấp quyền cho ${currentSite.origin}.`
      : `Cấp quyền cho ${currentSite.origin} để chỉnh sửa và khôi phục sau khi tải lại.`;
}

// Re-reads limit and site access, then lets every panel redraw for the current tab.
async function refresh() {
  await refreshEditLimit();
  await refreshSiteAccess();
  for (const entry of panels) await entry.onRefresh?.();
}

siteAccessButton.addEventListener("click", async () => {
  const site = currentSite;
  if (!site) return;
  siteAccessButton.disabled = true;
  try {
    if (siteAuthorized) {
      await BananaSites.revoke(site);
    } else {
      // Chrome requires the permission request to run in the click gesture.
      const granted = await chrome.permissions.request({ origins: [site.pattern] });
      if (!granted) throw new Error("Permission declined");
      const tab = await currentTab();
      if (!tab?.id || BananaSites.siteForUrl(tab.url)?.origin !== site.origin) throw new Error("Tab changed");
      const result = await chrome.runtime.sendMessage({ type: "ACTIVATE_SITE", tabId: tab.id });
      if (!result?.ok) throw new Error("Activation failed");
    }
    await refresh();
  } catch {
    await refreshSiteAccess().catch(() => {});
    siteAccessStatus.textContent = "Chưa thể cập nhật quyền website. Hãy thử lại trên trang hiện tại.";
    siteAccessButton.disabled = !currentSite;
  }
});

const ACCESS_CODE_SALT = "BananaWebpageTextEditor-local-passcode-v1:";
const ACCESS_CODE_DIGEST = "6904195e82fee0ce9ab656cd1db9a54288580c58a48a0bbfa1a33d62475a81fc";
const ACCESS_SESSION_KEY = "tamplebanana.access.expiresAt";
const ACCESS_SESSION_DURATION_MS = 30 * 60 * 1000;
let accessTimeout;

function showUnlockedState(expiresAt) {
  document.body.classList.add("is-unlocked");
  unlockPanel.hidden = true;
  window.clearTimeout(accessTimeout);
  accessTimeout = window.setTimeout(() => void lockExtension(), Math.max(0, expiresAt - Date.now()));
}

async function lockExtension() {
  window.clearTimeout(accessTimeout);
  try {
    await chrome.storage.session.remove(ACCESS_SESSION_KEY);
  } catch {}
  document.body.classList.remove("is-unlocked");
  unlockPanel.hidden = false;
  unlockPassword.value = "";
  unlockError.textContent = "Phiên sử dụng đã hết hạn. Nhập mật khẩu để mở khóa lại.";
  unlockPassword.focus();
}

async function restoreAccessSession() {
  try {
    const stored = await chrome.storage.session.get(ACCESS_SESSION_KEY);
    const expiresAt = Number(stored[ACCESS_SESSION_KEY]);
    if (expiresAt > Date.now()) {
      showUnlockedState(expiresAt);
      await refresh();
      return;
    }
    if (stored[ACCESS_SESSION_KEY]) await chrome.storage.session.remove(ACCESS_SESSION_KEY);
  } catch {
    unlockError.textContent = "Không thể khôi phục phiên. Hãy thử mở lại extension.";
  }
  unlockPassword.focus();
}

async function verifyAccessCode(value) {
  const data = new TextEncoder().encode(ACCESS_CODE_SALT + value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("") === ACCESS_CODE_DIGEST;
}

unlockForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  unlockSubmit.disabled = true;
  unlockError.textContent = "";
  try {
    if (!(await verifyAccessCode(unlockPassword.value))) {
      unlockPassword.value = "";
      unlockError.textContent = "Mật khẩu không đúng. Vui lòng thử lại.";
      unlockPassword.focus();
      return;
    }
    const expiresAt = Date.now() + ACCESS_SESSION_DURATION_MS;
    await chrome.storage.session.set({ [ACCESS_SESSION_KEY]: expiresAt });
    showUnlockedState(expiresAt);
    unlockPassword.value = "";
    await refresh();
  } catch {
    unlockError.textContent = "Không thể kiểm tra mật khẩu. Hãy đóng rồi mở lại extension.";
  } finally {
    unlockSubmit.disabled = false;
  }
});

function setActiveTab(name) {
  for (const entry of panels) {
    const active = entry.name === name;
    entry.tab.classList.toggle("is-active", active);
    entry.tab.setAttribute("aria-selected", String(active));
    if (!active && !entry.panel.hidden) entry.onHide?.();
    entry.panel.hidden = !active;
  }
  panels.find((entry) => entry.name === name)?.onShow?.();
}

function registerPanel(entry) {
  panels.push(entry);
  entry.tab.addEventListener("click", () => setActiveTab(entry.name));
  entry.tab.addEventListener("keydown", (event) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = panels.indexOf(entry);
    const destination = event.key === "Home" ? panels[0]
      : event.key === "End" ? panels.at(-1)
        : panels[(index + (event.key === "ArrowRight" ? 1 : panels.length - 1)) % panels.length];
    destination.tab.focus();
    setActiveTab(destination.name);
  });
}

globalThis.BananaPopup = {
  registerPanel,
  currentTab,
  showEditLimit,
  refreshEditLimit,
  refreshSiteAccess,
  isSiteAuthorized: () => siteAuthorized
};

// Panel scripts load after this file; start once all of them have registered.
document.addEventListener("DOMContentLoaded", () => void restoreAccessSession());
