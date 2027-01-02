(() => {
  let host;

  // Ids made up anew on every load (Facebook's root, React's useId) would lose the place after a reload.
  const isStable = (id) => id && !/^(mount_|:|_r_)/.test(id);

  function describeTarget(element) {
    if (isStable(element.id)) {
      const selector = "#" + CSS.escape(element.id);
      if (document.querySelectorAll(selector).length === 1) return { selector };
    }
    for (const attribute of element.attributes) {
      if (!attribute.name.startsWith("data-") || !attribute.value) continue;
      const selector = element.tagName.toLowerCase() + "[" + attribute.name + "=\"" + CSS.escape(attribute.value) + "\"]";
      if (document.querySelectorAll(selector).length === 1) return { selector };
    }
    const parts = [];
    let current = element;
    while (current && current !== document.documentElement) {
      let part = current.tagName.toLowerCase();
      if (isStable(current.id)) {
        parts.unshift("#" + CSS.escape(current.id));
        break;
      }
      const siblings = current.parentElement
        ? [...current.parentElement.children].filter((sibling) => sibling.tagName === current.tagName)
        : [];
      if (siblings.length > 1) part += ":nth-of-type(" + (siblings.indexOf(current) + 1) + ")";
      parts.unshift(part);
      current = current.parentElement;
    }
    const selector = parts.join(" > ");
    return document.querySelectorAll(selector).length === 1 ? { selector } : null;
  }

  // A person's or page's name on Facebook: the title, or a link straight to a profile, has exactly this text.
  const PROFILE_PATH = /^\/(?!(photo|watch|reel|permalink\.php|story\.php|hashtag)\b)([^/]+|people\/[^/]+\/\d+|groups\/[^/]+\/user\/\d+)\/?$/;
  function isFacebookName(text) {
    if (!/(^|\.)facebook\.com$/i.test(location.hostname) || !/^\p{L}/u.test(text)) return false;
    return [...document.querySelectorAll("h1, a[href]")].some((element) => (element.tagName === "H1" || PROFILE_PATH.test(element.pathname))
      && TampleOverlay.originalText(TampleOverlay.textElement(element) || element) === text);
  }

  function close() {
    host?.remove();
    host = null;
  }

  function showLimit() {
    close();
    host = document.createElement("div");
    host.dataset.tamplebananaRoot = "true";
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        section { position: fixed; z-index: 2147483647; top: 22px; right: 22px;
          width: min(320px, calc(100vw - 32px)); box-sizing: border-box; padding: 16px;
          background: #fafafa; color: #18181b; border: 1px solid #ca8a04;
          box-shadow: 0 8px 24px #18181b2b; font: 13px/1.5 Inter, Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        p { margin: 0 0 12px; }
        button { border: 1px solid #a16207; background: #facc15; color: #18181b; padding: 6px 12px; cursor: pointer; }
      </style>
      <section role="alertdialog" aria-label="Console error">
        <p>Console error</p>
        <button type="button">${BananaI18n.t("basic.close")}</button>
      </section>`;
    shadow.querySelector("button").addEventListener("click", close);
    document.documentElement.append(host);
    shadow.querySelector("button").focus();
  }

  function open(element) {
    close();
    // A link inside a paragraph that was edited as a whole is part of that edit.
    element = TampleOverlay.owner(element)?.element || TampleOverlay.textElement(element) || element;
    const target = describeTarget(element);
    host = document.createElement("div");
    host.dataset.tamplebananaRoot = "true";
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        :host { color-scheme: light; }
        section {
          position: fixed; z-index: 2147483647; top: 22px; right: 22px;
          width: min(360px, calc(100vw - 32px)); padding: 17px;
          border: 1px solid #e4e4e7; border-radius: 8px;
          background: #fafafa; color: #18181b;
          box-shadow: 0 12px 34px #18181b2b;
          font: 13px/1.45 Inter, Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        }
        .head { display: flex; align-items: center; gap: 9px; margin-bottom: 10px; }
        .mark { display: block; width: 36px; height: 36px; flex: none; object-fit: contain; }
        .title { margin: 0; font-size: 13px; line-height: 1.25; font-weight: 700; }
        .slogan { margin: 3px 0 0; color: #71717a; font-size: 12px; font-weight: 500; }
        .site { margin: 0 0 12px; color: #71717a; font-size: 12px; overflow-wrap: anywhere; }
        label { display: block; margin: 0 0 6px; font-size: 12px; font-weight: 650; }
        textarea { scrollbar-color: #ca8a04 #fafafa; scrollbar-width: thin; }
        textarea::-webkit-scrollbar { width: 10px; }
        textarea::-webkit-scrollbar-track { background: #fafafa; border-left: 1px solid #e4e4e7; }
        textarea::-webkit-scrollbar-thumb { min-height: 28px; border: 2px solid #fafafa; border-radius: 0; background: #ca8a04; }
        textarea::-webkit-scrollbar-thumb:hover { background: #a16207; }
        textarea {
          display: block; width: 100%; min-height: 104px; resize: vertical; padding: 10px;
          border: 1px solid #71717a; border-radius: 4px; background: #fff; color: #18181b;
          font: inherit;
        }
        textarea::selection { background: #fef9c3; color: #18181b; }
        textarea:focus-visible, button:focus-visible { outline: 3px solid #245b88; outline-offset: 2px; }
        footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 11px; }
        button {
          min-height: 36px; padding: 0 12px; border: 1px solid #71717a; border-radius: 0;
          background: #fff; color: #18181b; cursor: pointer; font: inherit; font-weight: 600;
        }
        #apply { border-color: #ca8a04; background: #facc15; color: #18181b; }
        #apply:hover { border-color: #a16207; background: #eab308; }
        #cancel:hover { background: #f4f4f5; }
        p.error { margin: 8px 0 0; color: #a34439; font-size: 12px; }
      </style>
      <section role="dialog" aria-label="${BananaI18n.t("basic.dialog")}">
        <div class="head">
          <img class="mark" alt="">
          <div><p class="title">Banana One</p><p class="slogan">One extension. Endless possibilities.</p></div>
        </div>
        <p class="site"></p>
        <label for="value">${BananaI18n.t("basic.replacement")}</label>
        <textarea id="value"></textarea>
        <p class="error" id="error" aria-live="polite"></p>
        <footer><button id="cancel" type="button">${BananaI18n.t("basic.cancel")}</button><button id="apply" type="button">${BananaI18n.t("basic.apply")}</button></footer>
      </section>`;
    shadow.querySelector(".mark").src = chrome.runtime.getURL("icons/banana-48.png");
    shadow.querySelector(".site").textContent = location.hostname;
    document.documentElement.append(host);
    const input = shadow.querySelector("#value");
    input.value = TampleOverlay.textOf(element);
    shadow.querySelector("#cancel").addEventListener("click", close);
    shadow.querySelector("#apply").addEventListener("click", async () => {
      if (!target) {
        shadow.querySelector("#error").textContent = BananaI18n.t("basic.errIdentify");
        return;
      }
      const text = input.value;
      const pageKey = TampleRules.pageKeyFromUrl(location.href);
      let id = TampleOverlay.owner(element)?.id ?? pageKey + "::" + target.selector; // an edited text keeps its rule
      if (!TampleOverlay.textElement(element)) {
        shadow.querySelector("#error").textContent = BananaI18n.t("basic.errSingle");
        return;
      }
      try {
        const rules = await TampleRules.getRulesForPage(pageKey);
        let saved = rules.find((item) => item.id === id);
        // After an update of the extension, the page can still show a replacement this script did not put there.
        const source = TampleOverlay.originalText(element);
        const originalText = saved && source === saved.text ? saved.originalText : source;
        // The page shows several texts in this place, one at a time: each has its own edit.
        if (saved?.originalText && TampleOverlay.bare(saved.originalText) !== TampleOverlay.bare(originalText)) {
          id = pageKey + "::" + target.selector + "::" + originalText;
          saved = rules.find((item) => item.id === id);
        }
        // A name stands in many places that move while scrolling: one edit covers them all.
        const everywhere = isFacebookName(originalText);
        if (everywhere) id = pageKey + "::name::" + originalText;
        const rule = {
            id,
            ...(everywhere && { everywhere }),
            pageKey,
            selector: saved?.selector || target.selector,
            tagName: element.tagName.toLowerCase(),
            role: element.getAttribute("role") || "",
            originalText,
            text,
            editCount: 1
          };
        const response = await chrome.runtime.sendMessage({ type: "SAVE_RULE", rule });
        if (response?.error === "edit-limit") { showLimit(); return; }
        if (!response?.ok) throw new Error("Storage failed");
        const covered = everywhere // this edit covers them now
          ? rules.filter((item) => item.id !== id && TampleOverlay.bare(item.originalText || "") === TampleOverlay.bare(originalText)).map((item) => item.id)
          : TampleOverlay.insideIds(element);
        for (const other of covered) {
          await TampleRules.removeRule(other);
          TampleOverlay.remove(other);
        }
        if (!(everywhere ? TampleOverlay.spread([rule], [document.documentElement]) : TampleOverlay.apply(element, rule))) {
          shadow.querySelector("#error").textContent = BananaI18n.t("basic.errSingle");
          return;
        }
        close();
      } catch {
        shadow.querySelector("#error").textContent = BananaI18n.t("basic.errSave");
      }
    });
    input.focus();
  }

  globalThis.TampleEditor = { open, close, showLimit, describeTarget };
})();
