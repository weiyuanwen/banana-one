(() => {
  let active = false;
  let hovered = null;

  function isExtensionNode(element) {
    return element?.closest?.("[data-tamplebanana-root]") != null;
  }

  function onMove(event) {
    const path = event.composedPath();
    if (path.some((node) => node instanceof Element && isExtensionNode(node))) return;
    const next = path.find((node) =>
      node instanceof Element && !isExtensionNode(node) && node.textContent.trim()
    );
    if (hovered && hovered !== next) hovered.style.outline = hovered.dataset.tampleOldOutline || "";
    hovered = next || null;
    if (hovered) {
      if (hovered.dataset.tampleOldOutline === undefined) hovered.dataset.tampleOldOutline = hovered.style.outline;
      hovered.style.outline = "2px solid #3157d5";
    }
  }

  function cleanup() {
    if (!active) return;
    active = false;
    document.removeEventListener("pointerover", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey, true);
    if (hovered) hovered.style.outline = hovered.dataset.tampleOldOutline || "";
    hovered = null;
    document.documentElement.style.cursor = "";
  }

  function onClick(event) {
    if (!hovered || isExtensionNode(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const target = hovered;
    cleanup();
    globalThis.TampleEditor.open(target);
  }

  function onKey(event) {
    if (event.key === "Escape") cleanup();
  }

  function start() {
    if (!BananaSiteAccess.isAllowed()) return;
    cleanup();
    active = true;
    document.documentElement.style.cursor = "crosshair";
    document.addEventListener("pointerover", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
  }

  globalThis.TamplePicker = { start, stop: cleanup, isExtensionNode };
  document.addEventListener("banana-site-revoked", () => {
    cleanup();
    globalThis.TampleEditor?.close();
  });
})();
