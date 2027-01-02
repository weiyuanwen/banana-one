importScripts(
  "../core/modules.js",
  "../core/router.js",
  "../core/site-access.js",
  "../core/edit-limit.js",
  "../core/schedule.js",
  "../modules/text-editor/background.js",
  "../modules/fb-ads/background.js",
  "../modules/tiktok-ads/background.js",
  "../modules/messenger-crm/services/settings.js",
  "../modules/messenger-crm/services/crm-api.js",
  "../modules/messenger-crm/background.js"
);

async function activateSite(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const site = BananaSites.siteForUrl(tab.url);
  await BananaSites.authorize(site);
  const ping = await chrome.tabs.sendMessage(tabId, { type: "BANANA_PING" }).catch(() => null);
  if (!ping?.ok) await chrome.scripting.executeScript({ target: { tabId }, files: BananaSites.filesFor(site) });
  return { ok: true };
}

BananaRouter.on("GET_EDIT_LIMIT", () => BananaEditLimit.status().catch(() => ({ remaining: 0 })));
BananaRouter.on("ACTIVATE_SITE", (message, sender) => {
  if (!BananaRouter.fromPopup(sender)) return;
  return activateSite(message.tabId).catch(() => ({ ok: false }));
});

chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === BananaSchedule.ALARM) void BananaSchedule.tick().catch(() => {}); });
// Alarms do not always survive a Chrome restart or an update of the extension; tick() sets the missing one again.
chrome.runtime.onStartup.addListener(() => void BananaSchedule.tick().catch(() => {}));
chrome.runtime.onInstalled.addListener(() => void BananaSchedule.tick().catch(() => {}));

chrome.permissions.onRemoved.addListener(() => {
  void BananaSites.reconcile().catch(() => {});
});
chrome.runtime.onStartup.addListener(() => void BananaSites.reconcile().catch(() => {}));
chrome.runtime.onInstalled.addListener(() => void BananaSites.reconcile().catch(() => {}));
