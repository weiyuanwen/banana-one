(() => {
  // Is there internet, for a run that must wait for it instead of failing contact after contact.
  // navigator.onLine only knows about the network cable or Wi-Fi, so each address is really asked; any answer counts.
  const CHECK_EVERY_MS = 5000;
  const SETTLE_MS = 5000; // Messenger and Zalo need a moment to reconnect too
  const LIMIT_MS = 30 * 60000; // without an end time: messages must not start going out again hours later
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let lastDrop = 0;
  addEventListener("offline", () => { lastDrop = Date.now(); });

  const answers = (url) => fetch(url, { method: "HEAD", mode: "no-cors", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(8000) })
    .then(() => true, () => false);
  // The CRM and the site a page belongs to: a send needs both.
  const addresses = (apiBase, pageUrl) => [apiBase, URL.canParse(pageUrl) && new URL(pageUrl).origin + "/favicon.ico"].filter(Boolean);

  async function online(urls) {
    const ok = navigator.onLine && (await Promise.all(urls.map(answers))).every(Boolean);
    if (!ok) lastDrop = Date.now();
    return ok;
  }

  // True once there is a connection; false when stopped or out of time. onWait is called once, if there is a wait at all.
  async function waitOnline(urls, { stopped, until = Date.now() + LIMIT_MS, onWait }) {
    if (await online(urls)) return true;
    await onWait?.();
    let nextCheck = Date.now() + CHECK_EVERY_MS;
    while (!stopped() && Date.now() < until) {
      await wait(500);
      if (Date.now() < nextCheck) continue;
      if (await online(urls)) {
        await wait(SETTLE_MS);
        return true;
      }
      nextCheck = Date.now() + CHECK_EVERY_MS;
    }
    return false;
  }

  // Corrects a send result when the connection dropped since the send began. "offline": nothing went out, and the failure
  // is not the contact's. "send-uncertain": Send was clicked, and what the page showed after that proves nothing.
  async function judge(result, since, urls, clicked = false) {
    if (!(lastDrop >= since || !await online(urls))) return result;
    return { ...result, ok: false, error: result.ok || clicked || result.error === "send-uncertain" ? "send-uncertain" : "offline" };
  }

  // Saves to the CRM: three quick tries, and a dropped connection is waited out (waitForNet) without using them up.
  async function save(action, urls, waitForNet) {
    for (let tries = 1; ; tries++) {
      try { return await action(); }
      catch (error) {
        if (error.message === "api-network" && !await online(urls) && await waitForNet()) { tries = 0; continue; }
        if (tries >= 3) throw error;
        await wait(500);
      }
    }
  }

  globalThis.BananaNet = { SETTLE_MS, addresses, online, waitOnline, judge, save };
})();
