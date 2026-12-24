(() => {
  const STORAGE_KEY = "tamplebanana.ads.overrides.v1";

  async function getAll() {
    try {
      const values = await chrome.storage.local.get(STORAGE_KEY);
      return values[STORAGE_KEY] || {};
    } catch (error) {
      if (error?.message?.includes("Extension context invalidated")) return {};
      throw error;
    }
  }

  async function save(override) {
    const overrides = await getAll();
    overrides[override.key] = override;
    await chrome.storage.local.set({ [STORAGE_KEY]: overrides });
  }

  async function remove(key) {
    const overrides = await getAll();
    const removed = overrides[key] || null;
    delete overrides[key];
    await chrome.storage.local.set({ [STORAGE_KEY]: overrides });
    return removed;
  }

  globalThis.TampleAdsStorage = { getAll, save, remove };
})();
