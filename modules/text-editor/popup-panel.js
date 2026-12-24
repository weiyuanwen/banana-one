(() => {
  const editButton = document.querySelector("#edit");
  const status = document.querySelector("#status");
  const rulesList = document.querySelector("#rules");
  const emptyState = document.querySelector("#empty");
  const pageName = document.querySelector("#page-name");
  const ruleCount = document.querySelector("#rule-count");
  const savedCount = document.querySelector("#saved-count");
  const { currentTab, showEditLimit } = BananaPopup;
  const { t } = BananaI18n;

async function renderRules() {
  if (!BananaPopup.isSiteAuthorized()) return;
  const tab = await BananaPopup.currentTab();
  if (!tab?.url?.startsWith("http")) {
    emptyState.textContent = t("basic.unsupportedEmpty");
    pageName.textContent = t("basic.unsupportedPage");
    ruleCount.textContent = "";
    savedCount.textContent = "0";
    return;
  }
  pageName.textContent = new URL(tab.url).hostname;
  const pageKey = TampleRules.pageKeyFromUrl(tab.url);
  const rules = await TampleRules.getRulesForPage(pageKey);
  rulesList.replaceChildren();
  emptyState.hidden = rules.length > 0;
  ruleCount.textContent = rules.length ? t(rules.length === 1 ? "basic.countOne" : "basic.countMany", { n: rules.length }) : t("basic.ready");
  savedCount.textContent = String(rules.length);

  for (const rule of rules) {
    const item = document.createElement("li");
    const values = document.createElement("div");
    values.className = "rule-values";
    const originalField = document.createElement("label");
    originalField.className = "rule-field";
    originalField.append(document.createTextNode(t("basic.original")));
    const originalEditor = document.createElement("textarea");
    originalEditor.value = rule.originalText || "";
    originalEditor.readOnly = true;
    originalEditor.setAttribute("aria-label", t("basic.original"));
    originalField.append(originalEditor);
    const newField = document.createElement("label");
    newField.className = "rule-field";
    newField.append(document.createTextNode(t("basic.newValue")));
    const editor = document.createElement("textarea");
    editor.value = rule.text;
    editor.setAttribute("aria-label", t("basic.newValue"));
    newField.append(editor);
    values.append(originalField, newField);
    const controls = document.createElement("div");
    controls.className = "rule-controls";
    const editCount = document.createElement("span");
    editCount.className = "rule-edit-count";
    const getApplyCount = () => Math.max(1, Number(rule.editCount) || 1);
    const updateApplyCount = () => {
      const count = getApplyCount();
      editCount.textContent = t(count === 1 ? "basic.appliesOne" : "basic.appliesMany", { n: count });
    };
    updateApplyCount();
    const apply = document.createElement("button");
    apply.type = "button";
    apply.textContent = t("basic.apply");
    const applyRow = async () => {
      if (apply.disabled) return;
      apply.disabled = true;
      try {
        const updatedRule = { ...rule, text: editor.value, editCount: getApplyCount() + 1 };
        const saved = await chrome.runtime.sendMessage({ type: "SAVE_RULE", rule: updatedRule });
        if (saved?.error === "edit-limit") { showEditLimit(); return; }
        if (!saved?.ok) throw new Error("Storage failed");
        let result = await chrome.tabs.sendMessage(tab.id, {
          type: "APPLY_SAVED_RULE",
          rule: updatedRule
        }).catch(() => null);
        if (!result?.ok) {
          try {
            const activated = await chrome.runtime.sendMessage({ type: "ACTIVATE_SITE", tabId: tab.id });
            if (activated?.ok) result = await chrome.tabs.sendMessage(tab.id, {
              type: "APPLY_SAVED_RULE", rule: updatedRule
            });
          } catch {
            result = null;
          }
        }
        status.textContent = result?.ok
          ? t("basic.savedUpdated")
          : result?.reason === "target-not-found"
            ? t("basic.savedNotFound")
            : result?.reason === "unsupported-text-element"
              ? t("basic.savedUnsupported")
            : t("basic.savedReload");
        status.dataset.state = result?.ok ? "success" : "error";
        Object.assign(rule, updatedRule);
        updateApplyCount();
        if (saved.remaining === 0) showEditLimit();
      } catch {
        status.textContent = t("basic.saveFailed");
        status.dataset.state = "error";
      } finally {
        apply.disabled = false;
      }
    };
    apply.addEventListener("click", applyRow);
    editor.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      void applyRow();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = t("basic.remove");
    remove.addEventListener("click", async () => {
      await TampleRules.removeRule(rule.id);
      await renderRules();
    });
    controls.append(editCount, apply, remove);
    item.append(values, controls);
    rulesList.append(item);
  }
}

editButton.addEventListener("click", async () => {
  const limit = await chrome.runtime.sendMessage({ type: "GET_EDIT_LIMIT" }).catch(() => null);
  if (!limit || limit.remaining === 0) { showEditLimit(); return; }
  const tab = await currentTab();
  if (!tab?.id || !tab.url?.startsWith("http")) {
    status.textContent = t("basic.openPage");
    status.dataset.state = "error";
    return;
  }
  editButton.disabled = true;
  editButton.querySelector("span").textContent = t("basic.starting");
  status.textContent = "";
  try {
    const result = await chrome.runtime.sendMessage({ type: "START_EDIT", tabId: tab.id });
    if (result?.error === "edit-limit") {
      showEditLimit();
      editButton.disabled = false;
      editButton.querySelector("span").textContent = t("basic.edit");
      return;
    }
    if (!result?.ok) throw new Error("Could not reach the page");
    window.close();
  } catch {
    status.textContent = t("basic.startFailed");
    status.dataset.state = "error";
    editButton.disabled = false;
    editButton.querySelector("span").textContent = t("basic.edit");
  }
});

  BananaPopup.registerPanel({
    name: "basic",
    panel: document.querySelector("#basic-panel"),
    onRefresh: renderRules
  });
})();
