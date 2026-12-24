(() => {
  let pageKey;
  let rules = [];
  let generation = 0;
  let loadingKey;
  let retryTimer;

  function applyCached(search = true) {
    if (!BananaSiteAccess.isAllowed()) return;
    TampleOverlay.retain(new Set(rules.map((rule) => rule.id)));
    for (const rule of rules) {
      let target = TampleOverlay.resolve(rule);
      if (!target && search) target = TampleRules.resolveTarget(rule);
      if (!target && !search && !retryTimer) {
        retryTimer = setTimeout(() => { retryTimer = undefined; applyCached(); }, 120);
      }
      if (!target || target.closest("[data-tamplebanana-root]")) continue;
      TampleOverlay.apply(target, rule);
    }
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
    rules = loaded;
    applyCached();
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
  });
  observer.observe(document.documentElement, {
    childList: true, characterData: true, subtree: true, attributes: true,
    attributeFilter: ["data-banana-render", "data-banana-value"]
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
    TampleOverlay.retain(new Set());
  });
  window.addEventListener("popstate", () => void applyRulesForCurrentPage());
  window.addEventListener("hashchange", () => void applyRulesForCurrentPage());
  globalThis.TampleApply = { applyRulesForCurrentPage };
})();
