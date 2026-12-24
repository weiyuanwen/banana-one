(() => {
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

  BananaRouter.on("SAVE_RULE", (message, sender) => {
    const siteUrl = BananaRouter.fromPopup(sender) ? message.rule?.pageKey : sender.tab?.url || sender.url;
    return BananaSites.contains(BananaSites.siteForUrl(siteUrl))
      .then((allowed) => {
        if (!allowed) throw new Error("Site permission required");
        return BananaEditLimit.save("rule", message.rule);
      })
      .catch((error) => ({ ok: false, error: error.message }));
  });
  BananaRouter.on("START_EDIT", (message) => startPicker(message.tabId));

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
})();
