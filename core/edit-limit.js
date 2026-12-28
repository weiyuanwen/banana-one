(() => {
  const COUNT_KEY = "banana.appliedEdits.v1";
  const RULES_KEY = "tamplebanana.rules.v1";
  const OVERRIDE_KEYS = { ads: "tamplebanana.ads.overrides.v1", tiktok: "banana.tiktok.overrides.v1" };
  const LIMIT = 30;
  let pending = Promise.resolve();

  function enqueue(operation) {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  }

  function countFrom(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  }

  async function status() {
    const data = await chrome.storage.local.get(COUNT_KEY);
    const count = countFrom(data[COUNT_KEY]);
    return { count, remaining: Math.max(0, LIMIT - count) };
  }

  function save(kind, item) {
    return enqueue(async () => {
      const key = kind === "rule" ? RULES_KEY : OVERRIDE_KEYS[kind];
      const data = await chrome.storage.local.get([COUNT_KEY, key]);
      const count = countFrom(data[COUNT_KEY]);
      if (count >= LIMIT) return { ok: false, error: "edit-limit", remaining: 0 };
      let updated;
      if (kind === "rule") {
        updated = Array.isArray(data[key]) ? data[key] : [];
        const index = updated.findIndex((rule) => rule.id === item.id);
        if (index < 0) updated.push(item);
        else updated[index] = item;
      } else {
        updated = { ...(data[key] || {}), [item.key]: item };
      }
      await chrome.storage.local.set({ [key]: updated, [COUNT_KEY]: count + 1 });
      return { ok: true, remaining: LIMIT - count - 1 };
    });
  }

  globalThis.BananaEditLimit = { status, save };
})();
