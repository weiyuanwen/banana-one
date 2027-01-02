(() => {
  let pageKey;
  let rules = [];
  let names = []; // rules for a name, shown wherever the page has it
  let generation = 0;
  let loadingKey;
  let retryTimer;
  let searchedAt = 0;

  function applyCached(search = true) {
    if (!BananaSiteAccess.isAllowed()) return;
    TampleOverlay.retain(new Set(rules.map((rule) => rule.id)));
    // Searching the whole page costs time: at once when something changes, then at most every 120 ms.
    search ||= Date.now() - searchedAt > 120;
    let searched = false;
    for (const rule of rules) {
      let target = TampleOverlay.resolve(rule);
      if (!target) target = TampleRules.resolveTarget(rule, search);
      if (!target && search) searched = true;
      if (!target && !search && !retryTimer) {
        retryTimer = setTimeout(() => { retryTimer = undefined; applyCached(); }, 120);
      }
      if (!target || target.closest("[data-tamplebanana-root]")) continue;
      TampleOverlay.apply(target, rule);
    }
    if (searched) searchedAt = Date.now();
  }

  async function applyRulesForCurrentPage() {
    if (!BananaSiteAccess.isAllowed()) return;
    const request = ++generation;
    const key = TampleRules.pageKeyFromUrl(location.href);
    loadingKey = key;
    let loaded;
    try { loaded = await TampleRules.getRulesForPage(key); }
    catch (error) { console.warn("Banana: could not load saved text", error); return; }
    finally { if (request === generation) loadingKey = undefined; }
    if (request !== generation || !BananaSiteAccess.isAllowed() || key !== TampleRules.pageKeyFromUrl(location.href)) return;
    pageKey = key;
    rules = loaded.filter((rule) => !rule.everywhere);
    const hadNames = names.length;
    names = loaded.filter((rule) => rule.everywhere);
    applyCached();
    if (names.length || hadNames) TampleOverlay.spread(names, [document.documentElement]);
  }

  const observer = new MutationObserver((records) => {
    if (!BananaSiteAccess.isAllowed()) return;
    if (records.every((record) => record.target.closest?.("[data-tamplebanana-root]"))) return;
    if (pageKey !== TampleRules.pageKeyFromUrl(location.href)) {
      if (loadingKey !== TampleRules.pageKeyFromUrl(location.href)) void applyRulesForCurrentPage();
      return;
    }
    // Mutation observers run before painting. Keep the replacement in place when
    // a framework replaces the underlying text node or element.
    applyCached(false);
    if (names.length) TampleOverlay.spread(names, records.flatMap((record) => record.type === "characterData" ? [record.target] : [...record.addedNodes]));
  });
  observer.observe(document.documentElement, {
    childList: true, characterData: true, subtree: true
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes["tamplebanana.rules.v1"]) void applyRulesForCurrentPage();
  });
  document.addEventListener("banana-site-revoked", () => {
    generation++;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    loadingKey = undefined;
    pageKey = undefined;
    rules = [];
    names = [];
    TampleOverlay.retain(new Set());
    TampleOverlay.spread([], [document.documentElement]);
  });
  window.addEventListener("popstate", () => void applyRulesForCurrentPage());
  window.addEventListener("hashchange", () => void applyRulesForCurrentPage());
  globalThis.TampleApply = { applyRulesForCurrentPage };
})();
