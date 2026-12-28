(() => {
  // Everything the operator can tune. The API address and token are the Messenger CRM's (BananaMessengerSettings).
  const KEY = "banana.zalo.settings";
  const SENT_TODAY = "banana.zalo.sentToday";
  const LIMITS = { // name: [default, min, max]
    delayMin: [30, 5, 3600], delayMax: [60, 5, 7200], dailyLimit: [30, 1, 1000],
    stopAfter: [5, 1, 100], searchSeconds: [5, 2, 60], sendSeconds: [3, 1, 60]
  };

  function normalize(values = {}) {
    const settings = { accountName: String(values.accountName || "").trim() };
    for (const [name, [initial, min, max]] of Object.entries(LIMITS)) {
      const value = Math.floor(Number(values[name] ?? NaN));
      settings[name] = values[name] !== "" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : initial;
    }
    settings.delayMax = Math.max(settings.delayMin, settings.delayMax);
    return settings;
  }
  const get = async () => normalize((await chrome.storage.local.get(KEY))[KEY]);
  async function save(values) {
    const settings = normalize(values);
    await chrome.storage.local.set({ [KEY]: settings });
    return settings;
  }

  // Counted per local day, on this computer.
  const today = () => new Date().toLocaleDateString("en-CA");
  async function sentToday() {
    const saved = (await chrome.storage.local.get(SENT_TODAY))[SENT_TODAY];
    return saved?.day === today() ? saved.count : 0;
  }
  const countSent = async () => chrome.storage.local.set({ [SENT_TODAY]: { day: today(), count: await sentToday() + 1 } });

  globalThis.BananaZaloSettings = { KEY, LIMITS, get, save, sentToday, countSent };
})();
