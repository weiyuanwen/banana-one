(() => {
  const panel = document.querySelector("#messenger-panel");
  const statusText = document.querySelector("#messenger-status");
  const openButton = document.querySelector("#open-messenger-dashboard");
  const dashboardUrl = chrome.runtime.getURL("modules/messenger-crm/dashboard/dashboard.html");

  async function renderStatus() {
    const settings = await BananaMessengerSettings.get().catch(() => null);
    if (!settings || !BananaMessengerSettings.isComplete(settings)) {
      statusText.textContent = BananaI18n.t("crm.notConfigured");
      statusText.dataset.state = "error";
      return;
    }
    let host = settings.apiBase;
    try { host = new URL(settings.apiBase).host; } catch {}
    statusText.textContent = BananaI18n.t("crm.syncing", { account: settings.accountName, host });
    statusText.dataset.state = "success";
  }

  openButton.addEventListener("click", async () => {
    const [existing] = await chrome.tabs.query({ url: dashboardUrl });
    if (existing?.id) {
      await chrome.tabs.update(existing.id, { active: true });
      await chrome.windows.update(existing.windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url: dashboardUrl });
    }
    window.close();
  });

  BananaPopup.registerPanel({
    name: "messenger",
    panel,
    onShow: renderStatus,
    onRefresh: renderStatus
  });
})();
