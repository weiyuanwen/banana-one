(() => {
  const STORAGE_KEY = "tamplebanana.rules.v1";

  function pageKeyFromUrl(url) {
    const parsed = new URL(url);
    // Tracking that changes with every visit would hide the edits of the page.
    for (const name of [...parsed.searchParams.keys()]) if (/^(__cft__|__tn__|fbclid)/.test(name)) parsed.searchParams.delete(name);
    parsed.searchParams.sort();
    return parsed.origin + parsed.pathname + parsed.search;
  }

  async function getAllRules() {
    try {
      const values = await chrome.storage.local.get(STORAGE_KEY);
      return values[STORAGE_KEY] || [];
    } catch (error) {
      if (error?.message?.includes("Extension context invalidated")) return [];
      throw error;
    }
  }

  async function getRulesForPage(pageKey) {
    const normalizedKey = pageKeyFromUrl(pageKey);
    return (await getAllRules()).filter((rule) => {
      try { return pageKeyFromUrl(rule.pageKey) === normalizedKey; }
      catch { return false; }
    });
  }

  async function saveRule(rule) {
    const rules = await getAllRules();
    const index = rules.findIndex((item) => item.id === rule.id);
    if (index === -1) rules.push(rule);
    else rules[index] = rule;
    await chrome.storage.local.set({ [STORAGE_KEY]: rules });
  }

  async function removeRule(ruleId) {
    const rules = await getAllRules();
    await chrome.storage.local.set({
      [STORAGE_KEY]: rules.filter((rule) => rule.id !== ruleId)
    });
  }

  // search: false looks only at the saved place, not through the whole page.
  function resolveTarget(rule, search = true) {
    const { bare } = TampleOverlay;
    const original = bare(rule.originalText || "");
    // Also an element whose own text it is, next to a badge or an icon.
    const shows = (element, text) => bare(element.textContent) === text || (element.children.length > 0
      && [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue.trim())
      && bare(TampleOverlay.textOf(TampleOverlay.textElement(element) || element)) === text);
    try {
      const matches = document.querySelectorAll(rule.selector);
      if (matches.length === 1) {
        if (!original || shows(matches[0], original) || shows(matches[0], bare(rule.text))) {
          return matches[0];
        }
      }
    } catch {}

    if (!search || !original || !rule.tagName) return null;
    const matches = [...document.querySelectorAll(rule.tagName)].filter(
      (element) => shows(element, original)
    );
    const leafMatches = matches.filter((element) =>
      ![...element.querySelectorAll(rule.tagName)].some(
        (child) => shows(child, original)
      )
    );
    if (leafMatches.length === 1) return leafMatches[0];

    if (rule.role) {
      const roleMatches = leafMatches.filter((element) => element.getAttribute("role") === rule.role);
      if (roleMatches.length === 1) return roleMatches[0];
    } else {
      const semanticMatches = leafMatches.filter((element) =>
        ["button", "link"].includes(element.getAttribute("role")) || element.matches("button, a")
      );
      if (semanticMatches.length === 1) return semanticMatches[0];
    }

    return null;
  }

  globalThis.TampleRules = { pageKeyFromUrl, getAllRules, getRulesForPage, saveRule, removeRule, resolveTarget };
})();
