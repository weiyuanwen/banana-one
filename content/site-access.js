(() => {
  const key = "banana.authorizedSites.v1";
  let allowed = false;
  const update = (sites) => {
    const next = Array.isArray(sites) && sites.includes(location.origin);
    const previous = allowed;
    allowed = next;
    if (previous && !next) document.dispatchEvent(new Event("banana-site-revoked"));
    if (!previous && next) document.dispatchEvent(new Event("banana-site-ready"));
  };
  const ready = chrome.storage.local.get(key).then((data) => update(data[key])).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[key]) update(changes[key].newValue);
  });
  globalThis.BananaSiteAccess = { ready, isAllowed: () => allowed };
})();
