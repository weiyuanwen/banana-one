(() => {
  // One runtime.onMessage listener for the service worker. Modules register handlers by message type;
  // a handler returns a value or a Promise (sent back as the response) or undefined (no response).
  const handlers = new Map();

  function on(type, handler) {
    if (handlers.has(type)) throw new Error("Duplicate message handler: " + type);
    handlers.set(type, handler);
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const handler = handlers.get(message?.type);
    if (!handler) return;
    let result;
    try {
      result = handler(message, sender);
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || "failed" });
      return;
    }
    if (!(result instanceof Promise)) {
      if (result !== undefined) sendResponse(result);
      return;
    }
    result.then(sendResponse, (error) => sendResponse({ ok: false, error: error?.message || "failed" }));
    return true;
  });

  const fromPopup = (sender) => !!sender.url?.startsWith(chrome.runtime.getURL("popup/"));

  globalThis.BananaRouter = { on, fromPopup };
})();
