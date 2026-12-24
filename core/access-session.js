(() => {
  // The popup's password unlock, shared with extension pages such as the Messenger dashboard.
  const KEY = "tamplebanana.access.expiresAt";

  async function isUnlocked() {
    try {
      return Number((await chrome.storage.session.get(KEY))[KEY]) > Date.now();
    } catch { return false; }
  }

  globalThis.BananaAccess = { KEY, isUnlocked };
})();
