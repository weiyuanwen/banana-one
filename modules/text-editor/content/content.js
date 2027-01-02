(() => {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!BananaSiteAccess.isAllowed()) return;
    if (message.type === "SHOW_EDIT_LIMIT") globalThis.TampleEditor.showLimit();
    if (message.type === "START_PICKER") globalThis.TamplePicker.start();
    if (message.type === "APPLY_SAVED_RULE" && message.rule.everywhere) {
      const ok = TampleOverlay.spread([message.rule], [document.documentElement]) > 0;
      sendResponse({ ok, reason: ok ? undefined : "target-not-found" });
    } else if (message.type === "APPLY_SAVED_RULE") {
      const target = TampleOverlay.resolve(message.rule) || TampleRules.resolveTarget(message.rule);
      if (!target) {
        sendResponse({ ok: false, reason: "target-not-found" });
        return;
      }
      const ok = TampleOverlay.apply(target, message.rule);
      sendResponse({ ok, reason: ok ? undefined : "unsupported-text-element" });
    }
  });
  // A page that is just starting stays transparent for the few milliseconds it takes to read the saved text; otherwise its
  // first frame could show the original. Half a second at most, whatever happens. The sheet leaves no trace in the page's HTML.
  const cover = new CSSStyleSheet();
  const uncover = () => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== cover); };
  if (!document.body) {
    cover.replaceSync("html { opacity: 0 !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, cover];
    setTimeout(uncover, 500);
  }
  void BananaSiteAccess.ready.then(() => {
    if (BananaSiteAccess.isAllowed()) return globalThis.TampleApply.applyRulesForCurrentPage();
  }).finally(uncover);
  document.addEventListener("banana-site-ready", () => void globalThis.TampleApply.applyRulesForCurrentPage());
})();
