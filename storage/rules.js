(() => {
  const STORAGE_KEY = "tamplebanana.rules.v1";

  function pageKeyFromUrl(url) {
    const parsed = new URL(url);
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

  function resolveTarget(rule) {
    try {
      const matches = document.querySelectorAll(rule.selector);
      if (matches.length === 1) {
        const currentText = matches[0].textContent.trim();
        if (!rule.originalText || currentText === rule.originalText || currentText === rule.text) {
          return matches[0];
        }
      }
    } catch {}

    if (!rule.originalText || !rule.tagName) return null;
    const matches = [...document.querySelectorAll(rule.tagName)].filter(
      (element) => element.textContent.trim() === rule.originalText
    );
    const leafMatches = matches.filter((element) =>
      ![...element.querySelectorAll(rule.tagName)].some(
        (child) => child.textContent.trim() === rule.originalText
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
