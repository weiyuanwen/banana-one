(() => {
  // Local display edits of the TikTok Ads Manager list table (campaigns, ad groups, ads). Columns are identified by
  // TikTok's data-column-id and rows by data-row-id, so every column the user has turned on can be edited in any language.
  // Saved edits: { "<advertiser>::<row id>": { key, values: { "<column id>": "text" } } }, changed columns only.
  const KEY = "banana.tiktok.overrides.v1";
  const SKIP_COLUMNS = ["__selection__", "__toggler__", "switch"];
  const TABLE = "table.ks-table__table";
  const shown = new WeakMap(); // text node -> { original, value }: what TikTok wrote and what we show instead
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let overrides = {};
  let observer;
  let timer;

  const isManager = () => location.hostname === "ads.tiktok.com" && location.pathname.includes("/manage/");
  const rowKey = (row) => `${new URLSearchParams(location.search).get("aadvid") || "account"}::${row.dataset.rowId}`;

  // The first line of a cell: the name, the status, the figure. Tooltips and row buttons are not cell values.
  function primaryText(cell) {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      return node.slot === "content" || /^(svg|button|ks-(button|icon|dropdown-menu)\b.*)$/i.test(node.localName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    });
    return walker.nextNode();
  }

  // Edited text nodes are only ever changed through nodeValue: replacing nodes would break TikTok's own rendering.
  // A node whose text is no longer ours was rewritten by TikTok (new figures, or the row reused for another campaign).
  function originalText(node) {
    const state = shown.get(node);
    return state && node.nodeValue === state.value ? state.original : node.nodeValue;
  }

  function cells() {
    return [...document.querySelectorAll(`${TABLE} tbody tr[data-row-id]`)].flatMap((row) => [...row.children]
      .filter((cell) => cell.dataset.columnId && !SKIP_COLUMNS.includes(cell.dataset.columnId))
      .map((cell) => ({ key: rowKey(row), column: cell.dataset.columnId, node: primaryText(cell) }))
      .filter((entry) => entry.node));
  }

  // Makes the loaded cells show the saved edits, and the page's own text wherever there is none.
  function sync() {
    if (!BananaSiteAccess.isAllowed() || !isManager()) return;
    for (const { key, column, node } of cells()) {
      const original = originalText(node);
      const wanted = overrides[key]?.values[column];
      if (wanted === undefined) shown.delete(node);
      else shown.set(node, { original, value: wanted });
      if (node.nodeValue !== (wanted ?? original)) node.nodeValue = wanted ?? original;
    }
  }

  function watch() {
    if (observer || !BananaSiteAccess.isAllowed() || !Object.keys(overrides).length) return;
    observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(sync, 60); });
    observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["data-row-id"] });
  }

  async function load() {
    overrides = (await chrome.storage.local.get(KEY))[KEY] || {};
    watch();
    sync();
  }

  function scroller() {
    for (let element = document.querySelector(TABLE); element; element = element.parentElement) {
      if (element.scrollWidth > element.clientWidth + 5 && /auto|scroll/.test(getComputedStyle(element).overflowX)) return element;
    }
    return null;
  }

  // TikTok only renders the columns in view, so the table is scrolled across once and put back.
  async function scan() {
    if (!isManager()) return { ok: false, reason: "not-ads-manager" };
    if (!document.querySelector(TABLE)) return { ok: false, reason: "table-not-found" };
    await load();
    const columns = new Map();
    const rows = new Map();
    const read = () => {
      sync();
      for (const header of document.querySelectorAll(`${TABLE} thead [data-column-id]`)) {
        const id = header.dataset.columnId;
        if (!SKIP_COLUMNS.includes(id)) columns.set(id, { id, label: primaryText(header)?.nodeValue.trim() || id, order: Number(header.getAttribute("aria-colindex")) });
      }
      for (const { key, column, node } of cells()) {
        if (!rows.has(key)) rows.set(key, { key, saved: overrides[key]?.values || {}, values: {} });
        rows.get(key).values[column] = { original: originalText(node).trim(), value: node.nodeValue.trim() };
      }
    };
    read();
    const box = scroller();
    if (box) {
      const start = box.scrollLeft;
      try {
        for (let left = 0; ; left += Math.max(200, box.clientWidth / 3)) { // pinned columns cover part of the width
          box.scrollLeft = left;
          await wait(120);
          read();
          if (left >= box.scrollWidth - box.clientWidth) break;
        }
      } finally {
        box.scrollLeft = start;
      }
    }
    return { ok: true, columns: [...columns.values()].sort((a, b) => a.order - b.order), rows: [...rows.values()] };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type !== "SCAN_TIKTOK_ADS" || !BananaSiteAccess.isAllowed()) return;
    scan().then(sendResponse).catch((error) => sendResponse({ ok: false, reason: error.message }));
    return true;
  });
  if (location.hostname !== "ads.tiktok.com") return;
  // Saving or resetting in the popup changes storage; every open TikTok tab follows it.
  chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes[KEY]) void load(); });
  document.addEventListener("banana-site-ready", () => void load());
  document.addEventListener("banana-site-revoked", () => { observer?.disconnect(); observer = null; clearTimeout(timer); });
  void BananaSiteAccess.ready.then(load);
})();
