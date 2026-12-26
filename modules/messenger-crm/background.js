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

  // Quietly saves the newest 100 conversations whenever Messenger loads, once settings exist and facebook.com is authorised.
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
