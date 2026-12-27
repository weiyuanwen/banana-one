(() => {
  // Per-business connection settings, entered on the dashboard. The token stays in this Chrome profile only.
  // Separate from the settings above: saved on its own the moment its checkbox changes. Off unless the user turns it on.
  const OPEN_ON_STARTUP = "banana.messenger.openOnStartup";
  const KEYS = { accountName: "banana.messenger.accountName", apiBase: "banana.messenger.apiBase", token: "banana.messenger.apiToken" };

  async function get() {
    const values = await chrome.storage.local.get(Object.values(KEYS));
    return {
      accountName: (values[KEYS.accountName] || "").trim(),
      apiBase: (values[KEYS.apiBase] || "").trim().replace(/\/+$/, ""),
      token: values[KEYS.token] || ""
    };
  }

  function save({ accountName, apiBase, token }) {
    return chrome.storage.local.set({
      [KEYS.accountName]: String(accountName || "").trim(),
      [KEYS.apiBase]: String(apiBase || "").trim().replace(/\/+$/, ""),
      [KEYS.token]: String(token || "").trim()
    });
  }

  const isComplete = (settings) => !!(settings.accountName && settings.apiBase && settings.token);

  const opensOnStartup = async () => (await chrome.storage.local.get(OPEN_ON_STARTUP))[OPEN_ON_STARTUP] === true;
  const setOpensOnStartup = (on) => chrome.storage.local.set({ [OPEN_ON_STARTUP]: on });

  globalThis.BananaMessengerSettings = { KEYS, get, save, isComplete, opensOnStartup, setOpensOnStartup };
})();
