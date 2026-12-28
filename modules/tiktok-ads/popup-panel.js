(() => {
  const KEY = "banana.tiktok.overrides.v1"; // see content/table-editor.js
  const { t } = BananaI18n;
  const $ = (id) => document.getElementById("tiktok-" + id);
  const panel = $("panel");
  let scanning = false;

  function status(key, state, vars) {
    $("status").textContent = t(key, vars);
    $("status").dataset.state = state;
  }
  function button(label, className, onClick) {
    const element = Object.assign(document.createElement("button"), { type: "button", className, textContent: t(label) });
    element.addEventListener("click", async () => {
      element.disabled = true;
      try { await onClick(); } catch { status("tiktok.failed", "error"); }
      element.disabled = false;
    });
    return element;
  }

  function renderRow(row, columns) {
    const line = document.createElement("tr");
    const inputs = new Map();
    for (const { id, label } of columns) {
      const cell = document.createElement("td");
      const value = row.values[id];
      if (value) {
        const input = Object.assign(document.createElement("input"), { type: "text", className: "campaign-value", value: value.value });
        input.setAttribute("aria-label", `${label}: ${row.values.name?.original || row.key}`);
        inputs.set(id, input);
        cell.append(input);
      }
      line.append(cell);
    }
    async function reset() {
      const all = (await chrome.storage.local.get(KEY))[KEY] || {};
      delete all[row.key];
      await chrome.storage.local.set({ [KEY]: all });
      row.saved = {};
      for (const [id, input] of inputs) input.value = row.values[id].original;
      status("tiktok.reset", "success");
    }
    async function apply() {
      // Edits of columns that are turned off on TikTok right now are kept; an emptied box goes back to TikTok's text.
      const values = Object.fromEntries(Object.entries(row.saved).filter(([id]) => !inputs.has(id)));
      for (const [id, input] of inputs) {
        const text = input.value.trim();
        if (!text) input.value = row.values[id].original;
        else if (text !== row.values[id].original) values[id] = text;
      }
      if (!Object.keys(values).length) {
        if (Object.keys(row.saved).length) await reset();
        else status("tiktok.unchanged", "info");
        return;
      }
      const saved = await chrome.runtime.sendMessage({ type: "SAVE_TIKTOK_OVERRIDE", override: { key: row.key, values } });
      if (saved?.error === "edit-limit") { BananaPopup.showEditLimit(); return; }
      if (!saved?.ok) throw new Error("Storage failed");
      row.saved = values;
      status("tiktok.applied", "success");
      if (saved.remaining === 0) BananaPopup.showEditLimit();
    }
    const actions = Object.assign(document.createElement("td"), { className: "campaign-actions" });
    actions.append(button("ads.apply", "campaign-apply", apply), button("ads.reset", "campaign-reset", reset));
    line.append(actions);
    return line;
  }

  function render(columns, rows) {
    const found = columns?.length && rows.length;
    document.body.classList.toggle("ads-expanded", Boolean(found) && !panel.hidden);
    $("scroll").hidden = !found;
    $("empty").hidden = Boolean(found);
    if (!found) return;
    $("columns").replaceChildren(...[...columns.map(({ label }) => label), t("ads.col.actions")]
      .map((text) => Object.assign(document.createElement("th"), { scope: "col", textContent: text })));
    $("rows").replaceChildren(...rows.map((row) => renderRow(row, columns)));
  }

  async function scan() {
    if (scanning || !BananaPopup.isSiteAuthorized()) return;
    scanning = $("scan").disabled = true;
    status("tiktok.reading", "loading");
    try {
      const tab = await BananaPopup.currentTab();
      const onTikTok = tab?.url && new URL(tab.url).hostname === "ads.tiktok.com";
      const result = onTikTok ? await chrome.tabs.sendMessage(tab.id, { type: "SCAN_TIKTOK_ADS" }).catch(() => null) : { reason: "not-ads-manager" };
      render(result?.columns, result?.rows);
      if (result?.ok) status("tiktok.scanned", "success", { n: result.rows.length, columns: result.columns.length });
      else status(["not-ads-manager", "table-not-found"].includes(result?.reason) ? "tiktok.notOpen" : "tiktok.unreadable", "error");
      await BananaPopup.refreshEditLimit();
    } finally {
      scanning = $("scan").disabled = false;
    }
  }

  $("scan").addEventListener("click", scan);
  BananaPopup.registerPanel({
    name: "tiktok",
    panel,
    onShow: scan,
    onHide: () => document.body.classList.remove("ads-expanded"),
    onRefresh: () => { if (!panel.hidden) void scan(); }
  });
})();
