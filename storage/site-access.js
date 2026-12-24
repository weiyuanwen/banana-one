(() => {
  const KEY = "banana.authorizedSites.v1";
  const FILES = ["content/site-access.js", "storage/rules.js", "storage/ads-overrides.js", "content/text-overlay.js", "content/element-picker.js", "content/text-editor.js", "content/apply-saved-rules.js", "content/campaign-scanner.js", "content/content-script.js"];

  function siteForUrl(value) {
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol)) return null;
      return { origin: url.origin, pattern: `${url.origin}/*` };
    } catch { return null; }
  }

  async function list() {
    return (await chrome.storage.local.get(KEY))[KEY] || [];
  }

  async function contains(site) {
    return !!site && (await list()).includes(site.origin) &&
      await chrome.permissions.contains({ origins: [site.pattern] });
  }

  async function scriptId(site) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(site.origin));
    return "banana-" + [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function register(site) {
    const id = await scriptId(site);
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    const definition = {
      id, matches: [site.pattern], js: FILES, runAt: "document_idle", persistAcrossSessions: true
    };
    if (!existing.length) await chrome.scripting.registerContentScripts([definition]);
    else if (JSON.stringify(existing[0].js) !== JSON.stringify(FILES)) await chrome.scripting.updateContentScripts([definition]);
  }

  async function authorize(site) {
    if (!site || !await chrome.permissions.contains({ origins: [site.pattern] })) throw new Error("Permission required");
    await register(site);
    const sites = await list();
    if (!sites.includes(site.origin)) await chrome.storage.local.set({ [KEY]: [...sites, site.origin] });
  }

  async function revoke(site, removePermission = true) {
    const sites = await list();
    await chrome.storage.local.set({ [KEY]: sites.filter((origin) => origin !== site.origin) });
    await chrome.scripting.unregisterContentScripts({ ids: [await scriptId(site)] }).catch(() => {});
    if (removePermission) await chrome.permissions.remove({ origins: [site.pattern] });
  }

  async function reconcile() {
    for (const origin of await list()) {
      const site = siteForUrl(origin);
      if (await contains(site)) await register(site);
      else if (site) await revoke(site, false);
    }
  }

  globalThis.BananaSites = { KEY, FILES, siteForUrl, list, contains, authorize, revoke, reconcile };
})();
