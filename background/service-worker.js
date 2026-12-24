importScripts("../storage/rules.js");
importScripts("../storage/site-access.js");
importScripts("../storage/edit-limit.js");

async function activateSite(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const site = BananaSites.siteForUrl(tab.url);
  await BananaSites.authorize(site);
  const ping = await chrome.tabs.sendMessage(tabId, { type: "BANANA_PING" }).catch(() => null);
  if (!ping?.ok) await chrome.scripting.executeScript({ target: { tabId }, files: BananaSites.FILES });
  return { ok: true };
}

async function startPicker(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!await BananaSites.contains(BananaSites.siteForUrl(tab.url))) return { ok: false, error: "Site permission required" };
    if ((await BananaEditLimit.status()).remaining === 0) {
      await chrome.tabs.sendMessage(tabId, { type: "SHOW_EDIT_LIMIT" }).catch(() => {});
      return { ok: false, error: "edit-limit" };
    }
    await chrome.tabs.sendMessage(tabId, { type: "START_PICKER" });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const fromPopup = sender.url?.startsWith(chrome.runtime.getURL("popup/"));
  if (message.type === "GET_EDIT_LIMIT") {
    BananaEditLimit.status().then(sendResponse).catch(() => sendResponse({ remaining: 0 }));
    return true;
  }
  if (message.type === "ACTIVATE_SITE" && sender.url?.startsWith(chrome.runtime.getURL("popup/"))) {
    activateSite(message.tabId).then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === "SAVE_RULE") {
    const siteUrl = fromPopup ? message.rule?.pageKey : sender.tab?.url || sender.url;
    BananaSites.contains(BananaSites.siteForUrl(siteUrl))
      .then((allowed) => {
        if (!allowed) throw new Error("Site permission required");
        return BananaEditLimit.save("rule", message.rule);
      })
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message.type === "SAVE_ADS_OVERRIDE" && fromPopup) {
    BananaEditLimit.save("ads", message.override)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.type === "START_EDIT") {
    startPicker(message.tabId).then(sendResponse);
    return true;
  }
});

chrome.permissions.onRemoved.addListener(() => {
  void BananaSites.reconcile().catch(() => {});
});
chrome.runtime.onStartup.addListener(() => void BananaSites.reconcile().catch(() => {}));
chrome.runtime.onInstalled.addListener(() => void BananaSites.reconcile().catch(() => {}));

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "edit-text") return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      console.warn("tamplebanana: no active tab for edit-text command");
      return;
    }
    const result = await startPicker(tab.id);
    if (!result.ok) console.warn("tamplebanana: could not start text picker", result.error);
  } catch (error) {
    console.error("tamplebanana: edit-text command failed", error);
  }
});
