(() => {
  const autoScans = new Map();

  function isMessengerUrl(value) {
    try {
      const url = new URL(value);
      return /(^|\.)facebook\.com$/i.test(url.hostname) && url.pathname.startsWith("/messages/");
    } catch { return false; }
  }

  // The scanner sends each batch of conversations here while it scrolls.
  BananaRouter.on("MESSENGER_SYNC_BATCH", async (message, sender) => {
    if (!await BananaSites.contains(BananaSites.siteForUrl(sender.tab?.url))) return { ok: false, error: "site-permission-required" };
    try {
      const result = await BananaCrmApi.syncBatch(await BananaMessengerSettings.get(), message.accountName, message.contacts);
      return { ok: true, created: result.created, updated: result.updated };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  // Quietly saves the newest 100 conversations whenever Messenger loads, once settings exist and facebook.com is authorised.
  async function autoScan(tabId, tabUrl) {
    if (!isMessengerUrl(tabUrl) || autoScans.get(tabId) === tabUrl) return;
    autoScans.set(tabId, tabUrl);
    try {
      const settings = await BananaMessengerSettings.get();
      if (!BananaMessengerSettings.isComplete(settings) || !await BananaSites.contains(BananaSites.siteForUrl(tabUrl))) return;
      await new Promise((resolve) => setTimeout(resolve, 1300));
      const result = await chrome.tabs.sendMessage(tabId, { type: "SCAN_MESSENGER", accountName: settings.accountName, maxContacts: 100, auto: true });
      if (result?.saved) chrome.runtime.sendMessage({ type: "MESSENGER_AUTO_SYNC_COMPLETE", saved: result.saved }).catch(() => {});
    } catch {
      // Keep background scanning quiet; the dashboard offers a visible manual scan.
    }
  }

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === "complete" && isMessengerUrl(tab.url)) void autoScan(tabId, tab.url);
  });
  chrome.tabs.onRemoved.addListener((tabId) => autoScans.delete(tabId));
  chrome.runtime.onStartup.addListener(async () => {
    const tabs = await chrome.tabs.query({ url: "https://www.facebook.com/messages/*" }).catch(() => []);
    for (const tab of tabs) if (tab.id && tab.url) void autoScan(tab.id, tab.url);
  });
})();
