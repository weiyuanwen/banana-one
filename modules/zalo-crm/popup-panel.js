(() => {
  const statusText = document.querySelector("#zalo-status");
  const dashboardUrl = chrome.runtime.getURL("modules/zalo-crm/dashboard/dashboard.html");

  async function renderStatus() {
    const { accountName } = await BananaZaloSettings.get();
    const { apiBase, token } = await BananaMessengerSettings.get();
    const ready = accountName && apiBase && token;
    statusText.textContent = ready ? BananaI18n.t("zalo.ready", { account: accountName }) : BananaI18n.t("zalo.notConfigured");
    statusText.dataset.state = ready ? "success" : "error";
  }

  document.querySelector("#open-zalo-dashboard").addEventListener("click", async () => {
    const [existing] = await chrome.tabs.query({ url: dashboardUrl });
    if (existing?.id) {
      await chrome.tabs.update(existing.id, { active: true });
      await chrome.windows.update(existing.windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url: dashboardUrl });
    }
    window.close();
  });

  BananaPopup.registerPanel({ name: "zalo", panel: document.querySelector("#zalo-panel"), onShow: renderStatus, onRefresh: renderStatus });
})();
