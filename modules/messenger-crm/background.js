(() => {
  const MESSENGER_URL = "https://www.facebook.com/messages/";
  const AUTO_CONTACTS = 100;
  const STARTUP_CONTACTS = 250;
  const autoScans = new Map();
  // Set when Chrome starts with "open on startup" on: the first automatic scan that finishes covers more contacts.
  let startupScan = false;

  function isMessengerUrl(value) {
    try {
      const url = new URL(value);
      return /(^|\.)facebook\.com$/i.test(url.hostname) && url.pathname.startsWith("/messages/");
    } catch { return false; }
  }

  // The scanner sends each batch of conversations here while it scrolls.
  BananaRouter.on("MESSENGER_SYNC_BATCH", async (message, sender) => {
    if (!isMessengerUrl(sender.tab?.url) || !await BananaSites.contains(BananaSites.siteForUrl(sender.tab.url))) return { ok: false, error: "site-permission-required" };
    try {
      const result = await BananaCrmApi.syncBatch(await BananaMessengerSettings.get(), message.accountName, message.contacts);
      return { ok: true, created: result.created, updated: result.updated };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  // Runs in the page's own world, so it must not use anything from outside its body.
  function setLexicalText(marker, text) {
    const editor = document.querySelector(`[data-banana-composer="${marker}"]`)?.__lexicalEditor;
    const state = editor?.getEditorState().toJSON();
    const paragraph = state?.root.children[0];
    if (!paragraph) return false;
    state.root.children = [paragraph];
    paragraph.children = text ? [{ detail: 0, format: 0, mode: "normal", style: "", text, type: "text", version: 1 }] : [];
    editor.setEditorState(editor.parseEditorState(JSON.stringify(state)));
    return true;
  }

  BananaRouter.on("MESSENGER_INSERT_TEXT", async (message, sender) => {
    if (!isMessengerUrl(sender.tab?.url)) return { ok: false };
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, frameIds: [sender.frameId] }, world: "MAIN",
      func: setLexicalText, args: [message.marker, message.text]
    });
    return { ok: injection?.result === true };
  });

  // Quietly saves the newest conversations whenever Messenger loads, once settings exist and facebook.com is authorised.
  async function autoScan(tabId, tabUrl) {
    if (!isMessengerUrl(tabUrl) || autoScans.get(tabId) === tabUrl) return;
    autoScans.set(tabId, tabUrl);
    try {
      const settings = await BananaMessengerSettings.get();
      if (!BananaMessengerSettings.isComplete(settings) || !await BananaSites.contains(BananaSites.siteForUrl(tabUrl))) return;
      await new Promise((resolve) => setTimeout(resolve, 1300));
      // Scanning scrolls the chat list: leave the tabs that bulk-send.js opened to send a message alone.
      const sendTab = "banana.messenger.sendTab." + tabId;
      if ((await chrome.storage.session.get(sendTab))[sendTab]) return;
      const result = await chrome.tabs.sendMessage(tabId, { type: "SCAN_MESSENGER", accountName: settings.accountName,
        maxContacts: startupScan ? STARTUP_CONTACTS : AUTO_CONTACTS, auto: true });
      if (result?.ok) startupScan = false;
      if (result?.saved) chrome.runtime.sendMessage({ type: "MESSENGER_AUTO_SYNC_COMPLETE", saved: result.saved }).catch(() => {});
    } catch {
      // Keep background scanning quiet; the dashboard offers a visible manual scan.
    }
  }

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === "complete" && isMessengerUrl(tab.url)) void autoScan(tabId, tab.url);
  });
  chrome.tabs.onRemoved.addListener((tabId) => autoScans.delete(tabId));
  async function onStartup() {
    startupScan = await BananaMessengerSettings.opensOnStartup() && BananaMessengerSettings.isComplete(await BananaMessengerSettings.get())
      && await BananaSites.contains(BananaSites.siteForUrl(MESSENGER_URL));
    // Give Chrome time to restore the last session's tabs, so Messenger is not opened twice.
    if (startupScan) await new Promise((resolve) => setTimeout(resolve, 3000));
    const tabs = await chrome.tabs.query({ url: MESSENGER_URL + "*" });
    if (startupScan) {
      // On screen, because Messenger loads no more of the list in a hidden tab.
      if (tabs.length) await chrome.tabs.update(tabs[0].id, { active: true });
      else await chrome.tabs.create({ url: MESSENGER_URL, active: true });
    }
    // Tabs still loading, or restored but not loaded yet, are scanned by onUpdated once they complete.
    for (const tab of tabs) if (tab.status === "complete") void autoScan(tab.id, tab.url);
  }
  chrome.runtime.onStartup.addListener(() => void onStartup().catch(() => {}));
})();
