(() => {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "BANANA_PING") {
      BananaSiteAccess.ready.then(() => sendResponse({ ok: true }));
      return true;
    }
    if (!BananaSiteAccess.isAllowed()) return;
    if (message.type === "SHOW_EDIT_LIMIT") globalThis.TampleEditor.showLimit();
    if (message.type === "START_PICKER") globalThis.TamplePicker.start();
    if (message.type === "APPLY_SAVED_RULE") {
      const target = TampleOverlay.resolve(message.rule) || TampleRules.resolveTarget(message.rule);
      if (!target) {
        sendResponse({ ok: false, reason: "target-not-found" });
        return;
      }
      const ok = TampleOverlay.apply(target, message.rule);
      sendResponse({ ok, reason: ok ? undefined : "unsupported-text-element" });
    }
  });
  void BananaSiteAccess.ready.then(() => {
    if (BananaSiteAccess.isAllowed()) return globalThis.TampleApply.applyRulesForCurrentPage();
  });
  document.addEventListener("banana-site-ready", () => void globalThis.TampleApply.applyRulesForCurrentPage());
})();
