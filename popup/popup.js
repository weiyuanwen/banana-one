// Popup shell: password unlock, the feature menu and site access. Each module adds its feature through
// BananaPopup.registerPanel({ name, panel, onShow, onHide, onRefresh }); its menu item is the
// .menu-item with data-panel="<name>". See modules/*/popup-panel.js.
const unlockPanel = document.querySelector("#unlock-panel");
const unlockForm = document.querySelector("#unlock-form");
const unlockPassword = document.querySelector("#unlock-password");
const unlockSubmit = document.querySelector("#unlock-submit");
const unlockError = document.querySelector("#unlock-error");
const siteAccessButton = document.querySelector("#site-access-button");
const siteAccessStatus = document.querySelector("#site-access-status");
const { t } = BananaI18n;
const featureMenu = document.querySelector("#feature-menu");
const featureHeader = document.querySelector("#feature-header");
const featureTitle = document.querySelector("#feature-title");
const backButton = document.querySelector("#back-button");
const panels = [];
let activePanel = null;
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
  siteAccessButton.textContent = t(siteAuthorized ? "site.revoke" : "site.allow");
  siteAccessStatus.textContent = !currentSite ? t("site.unsupported")
    : t(siteAuthorized ? "site.granted" : "site.request", { origin: currentSite.origin });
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
    siteAccessStatus.textContent = t("site.failed");
    siteAccessButton.disabled = !currentSite;
  }
});

const ACCESS_CODE_SALT = "BananaWebpageTextEditor-local-passcode-v1:";
const ACCESS_CODE_DIGEST = "6904195e82fee0ce9ab656cd1db9a54288580c58a48a0bbfa1a33d62475a81fc";
const ACCESS_SESSION_KEY = BananaAccess.KEY;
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
  unlockError.textContent = t("unlock.expired");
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
    unlockError.textContent = t("unlock.restoreFailed");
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
      unlockError.textContent = t("unlock.wrong");
      unlockPassword.focus();
      return;
    }
    const expiresAt = Date.now() + ACCESS_SESSION_DURATION_MS;
    await chrome.storage.session.set({ [ACCESS_SESSION_KEY]: expiresAt });
    showUnlockedState(expiresAt);
    unlockPassword.value = "";
    await refresh();
  } catch {
    unlockError.textContent = t("unlock.checkFailed");
  } finally {
    unlockSubmit.disabled = false;
  }
});

// One feature at a time: the menu lists them, choosing one shows only that feature with a Back button.
function openPanel(name) {
  const entry = panels.find((item) => item.name === name);
  if (!entry) return;
  activePanel = entry;
  for (const item of panels) item.panel.hidden = item !== entry;
  featureMenu.hidden = true;
  featureHeader.hidden = false;
  featureTitle.textContent = entry.item.querySelector("strong").textContent;
  document.body.classList.add("in-feature");
  document.body.classList.toggle("site-independent", entry.panel.hasAttribute("data-site-independent"));
  backButton.focus();
  entry.onShow?.();
}

function showMenu() {
  const previous = activePanel;
  if (!previous) return;
  previous.onHide?.();
  activePanel = null;
  for (const item of panels) item.panel.hidden = true;
  featureHeader.hidden = true;
  featureMenu.hidden = false;
  document.body.classList.remove("in-feature", "site-independent");
  previous.item.focus();
}

function registerPanel(entry) {
  entry.item = featureMenu.querySelector(`.menu-item[data-panel="${entry.name}"]`);
  panels.push(entry);
  entry.item.addEventListener("click", () => openPanel(entry.name));
}

backButton.addEventListener("click", showMenu);
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !activePanel || event.target.closest?.("input, textarea")) return;
  event.preventDefault();
  showMenu();
});

globalThis.BananaPopup = {
  registerPanel,
  currentTab,
  showEditLimit,
  refreshEditLimit,
  refreshSiteAccess,
  isSiteAuthorized: () => siteAuthorized
};

// Language switch (top right): static text re-translates itself; rebuild what panels drew in code.
BananaI18n.bindSwitch();
BananaI18n.onChange(() => {
  if (activePanel) featureTitle.textContent = activePanel.item.querySelector("strong").textContent;
  for (const element of document.querySelectorAll("[data-edit-limit-status], #unlock-error")) {
    if (element.textContent !== EDIT_LIMIT_MESSAGE) element.textContent = "";
  }
  if (document.body.classList.contains("is-unlocked")) void refresh();
});

// Panel scripts load after this file; start once all of them have registered and the language is known.
document.addEventListener("DOMContentLoaded", () => void BananaI18n.ready.then(restoreAccessSession));
