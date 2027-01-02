(() => {
  const KEY = "banana.authorizedSites.v1";
  const FILES = BananaModules.contentFiles();

  // Edit page text works on any website the user allows; the sales and ads scripts only go to these.
  const PLATFORM_HOST = /(^|\.)(facebook\.com|zalo\.me)$|^ads\.tiktok\.com$/i;
  const WEB_STORE = /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)(\/|$)/i; // Chrome lets no extension in
  const filesFor = (site) => BananaModules.contentFiles(site.platform);

  function siteForUrl(value) {
    try {
      const url = new URL(value);
      if (!/^https?:$/.test(url.protocol) || WEB_STORE.test(url.href)) return null;
      return { origin: url.origin, pattern: `${url.origin}/*`, platform: url.protocol === "https:" && PLATFORM_HOST.test(url.hostname) };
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
      id, matches: [site.pattern], js: filesFor(site), persistAcrossSessions: true,
      runAt: "document_start" // saved text has to be in place before the page is first painted
    };
    if (!existing.length) await chrome.scripting.registerContentScripts([definition]);
    else if (existing[0].runAt !== definition.runAt || JSON.stringify(existing[0].js) !== JSON.stringify(definition.js)) await chrome.scripting.updateContentScripts([definition]);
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
      // Not a website Chrome lets us into: drop the record, script and host access.
      else await revoke({ origin, pattern: origin + "/*" }).catch(() => {});
    }
  }

  globalThis.BananaSites = { KEY, FILES, filesFor, siteForUrl, list, contains, authorize, revoke, reconcile };
})();
