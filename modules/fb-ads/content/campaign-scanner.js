(() => {
  const FIELD_DEFINITIONS = [
    { key: "campaign", labels: ["campaign", "campaign name", "campaigns", "chien dich", "ten chien dich"] },
    { key: "results", labels: ["results", "ket qua"] },
    { key: "costPerResult", labels: ["cost per result", "chi phi tren moi ket qua"] },
    { key: "budget", labels: ["budget", "ngan sach"] },
    { key: "amountSpent", labels: ["amount spent", "spend", "so tien da chi tieu", "so tien chi tieu"] },
    { key: "impressions", labels: ["impressions", "luot hien thi"] },
    { key: "reach", labels: ["reach", "nguoi tiep can", "pham vi tiep can"] }
  ];
  const FIELD_KEYS = FIELD_DEFINITIONS.map(({ key }) => key);
  let observer;
  let applyTimer;
  let applying = false;
  function isAdsManager() {
    return /(^|\.)facebook\.com$/i.test(location.hostname) && location.pathname.includes("/adsmanager/");
  }

  function normalize(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[đĐ]/g, "d")
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleLowerCase();
  }

  function rowCells(row, selectors) {
    const direct = [...row.children].filter((cell) => cell.matches(selectors));
    if (direct.length) return direct;
    const all = [...row.querySelectorAll(selectors)];
    const cells = all.filter((cell) => cell.closest('[role="row"], tr') === row);
    const outermost = cells.filter((cell) => !cells.some((other) => other !== cell && other.contains(cell)));
    return outermost.length ? outermost : [...row.children];
  }

  function headerText(cell) {
    return TampleOverlay.sourceText(cell) || cell.innerText || cell.getAttribute("aria-label") || cell.textContent || "";
  }

  function headerMapping(cells) {
    const mapping = {};
    cells.forEach((cell, position) => {
      const label = normalize(headerText(cell));
      const ariaIndex = Number(cell.getAttribute("aria-colindex"));
      const index = Number.isInteger(ariaIndex) && ariaIndex > 0 ? ariaIndex - 1 : position;
      for (const field of FIELD_DEFINITIONS) {
        if (mapping[field.key] !== undefined) continue;
        if (field.labels.some((alias) => label === alias || label.includes(alias))) mapping[field.key] = index;
      }
    });
    return mapping;
  }

  function cellMap(row) {
    const cells = rowCells(row, '[role="gridcell"], [role="rowheader"], [role="cell"], td');
    const map = new Map();
    cells.forEach((cell, position) => {
      const ariaIndex = Number(cell.getAttribute("aria-colindex"));
      const index = Number.isInteger(ariaIndex) && ariaIndex > 0 ? ariaIndex - 1 : position;
      map.set(index, cell);
    });
    return map;
  }

  function displayText(cell) {
    return String((cell && TampleOverlay.sourceText(cell)) || cell?.innerText || cell?.textContent || "").replace(/\s+/g, " ").trim();
  }

  function campaignIdFromRow(row) {
    const dataId = row.getAttribute("data-campaign-id") || row.querySelector("[data-campaign-id]")?.getAttribute("data-campaign-id");
    if (dataId) return dataId;
    for (const anchor of row.querySelectorAll("a[href]")) {
      try {
        const url = new URL(anchor.href, location.href);
        const id = url.searchParams.get("campaign_id");
        if (id) return id;
      } catch {}
    }
    return "";
  }

  function accountId() {
    return new URL(location.href).searchParams.get("act") || "account";
  }

  function campaignKey(row, campaignName) {
    const account = accountId();
    const existing = row.getAttribute("data-tamplebanana-campaign-key");
    if (existing?.startsWith(`${account}::`)) return existing;
    const campaignId = campaignIdFromRow(row);
    const identity = campaignId ? `id:${campaignId}` : `name:${normalize(campaignName)}`;
    return `${account}::${identity}`;
  }

  function findModel() {
    const candidates = [...document.querySelectorAll('tr, [role="row"]')];
    let best = null;
    for (const headerRow of candidates) {
      const headers = rowCells(headerRow, '[role="columnheader"], th');
      if (!headers.length) continue;
      const mapping = headerMapping(headers);
      if (mapping.campaign === undefined || Object.keys(mapping).length < 2) continue;
      const root = headerRow.closest('[role="grid"], [role="table"], table') || document;
      const rows = [...root.querySelectorAll('tr, [role="row"]')]
        .filter((row) => row !== headerRow && !row.querySelector('[role="columnheader"], th'))
        .map((row) => ({ row, cells: cellMap(row) }))
        .filter(({ cells }) => displayText(cells.get(mapping.campaign)));
      const score = Object.keys(mapping).length * 100 + rows.length;
      if (!best || score > best.score) best = { mapping, rows, score };
    }
    return best?.rows.length ? best : findVirtualizedMetaModel() || best;
  }

  // Meta Ads Manager renders campaign data in a virtualized div grid. Its header
  // has ARIA column roles, but its body often has only role="presentation" and
  // positioned text leaves (no tr, role=row, or role=cell nodes).
  function findVirtualizedMetaModel() {
    const tables = [...document.querySelectorAll('[role="table"]')];
    for (const root of tables) {
      const headers = [...root.querySelectorAll('[role="columnheader"]')];
      const mapping = headerMapping(headers);
      if (mapping.campaign === undefined || Object.keys(mapping).length < 2) continue;

      const headerCenters = headers.map((header, position) => {
        const rect = header.getBoundingClientRect();
        return { index: position, x: rect.left + rect.width / 2, visible: rect.width > 0 && rect.height > 0 };
      });
      const visibleCenters = headerCenters.filter(({ visible }) => visible);
      if (!visibleCenters.length) continue;

      const rowsByTop = new Map();
      for (const row of root.querySelectorAll('[role="presentation"]')) {
        if (row.querySelector('[role="columnheader"]')) continue;
        const rect = row.getBoundingClientRect();
        if (rect.width < 500 || rect.height < 20 || rect.height > 120) continue;
        const leaves = [...row.querySelectorAll('*')].filter((element) => {
          if (element.children.length || !element.textContent.trim()) return false;
          const box = element.getBoundingClientRect();
          return box.width > 0 && box.height > 0;
        });
        const valuesByColumn = new Map();
        for (const leaf of leaves) {
          const box = leaf.getBoundingClientRect();
          const center = box.left + box.width / 2;
          let nearest = null;
          for (const header of visibleCenters) {
            const distance = Math.abs(header.x - center);
            if (!nearest || distance < nearest.distance) nearest = { index: header.index, distance };
          }
          if (!nearest) continue;
          const list = valuesByColumn.get(nearest.index) || [];
          list.push({ element: leaf, text: displayText(leaf), top: box.top, distance: nearest.distance });
          valuesByColumn.set(nearest.index, list);
        }
        const campaignLeaves = valuesByColumn.get(mapping.campaign) || [];
        if (!campaignLeaves.length) continue;
        const top = Math.round(rect.top);
        const previous = rowsByTop.get(top);
        if (!previous || rect.width > previous.row.getBoundingClientRect().width) {
          rowsByTop.set(top, { row, valuesByColumn });
        }
      }

      const rows = [...rowsByTop.values()].map(({ row, valuesByColumn }) => {
        const cells = new Map();
        for (const [column, entries] of valuesByColumn) {
          entries.sort((a, b) => a.top - b.top || a.distance - b.distance);
          // The first visible line is the primary value (campaign name, result,
          // cost, etc.); explanatory subtitles remain untouched in the grid.
          cells.set(column, entries[0].element);
        }
        return { row, cells };
      }).filter(({ cells }) => displayText(cells.get(mapping.campaign)));

      if (rows.length) return { mapping, rows, score: Object.keys(mapping).length * 100 + rows.length };
    }
    return null;
  }

  function readValues(cells, mapping) {
    const values = {};
    for (const key of FIELD_KEYS) values[key] = mapping[key] === undefined ? "" : displayText(cells.get(mapping[key]));
    return values;
  }

  function setCellText(cell, value) {
    if (!cell || displayText(cell) === value) return;
    const currentText = displayText(cell);
    const leaf = [...cell.querySelectorAll("*")]
      .filter((element) => !element.children.length && displayText(element) === currentText)
      .sort((a, b) => a.textContent.length - b.textContent.length)[0];
    if (leaf) {
      leaf.textContent = value;
      return;
    }
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) nodes.push(walker.currentNode);
    if (!nodes.length) {
      cell.textContent = value;
      return;
    }
    nodes[0].nodeValue = value;
    for (const node of nodes.slice(1)) node.nodeValue = "";
  }

  function collectRows(model) {
    return model.rows.map(({ row, cells }) => {
      const values = readValues(cells, model.mapping);
      const key = campaignKey(row, values.campaign);
      row.setAttribute("data-tamplebanana-campaign-key", key);
      return { row, cells, key, values };
    });
  }

  function applyOverrideToRow(entry, override, mapping) {
    for (const key of FIELD_KEYS) {
      const value = override.values?.[key];
      // An earlier scan may have saved an empty value for a column that the
      // current Meta grid did not expose. Do not let that stale empty override
      // erase the value Meta has since rendered for that cell.
      if (mapping[key] === undefined || typeof value !== "string" || value.trim() === "") continue;
      setCellText(entry.cells.get(mapping[key]), value);
      entry.values[key] = value;
    }
  }

  async function applySavedOverrides() {
    if (!BananaSiteAccess.isAllowed() || !isAdsManager() || applying) return;
    applying = true;
    try {
      const overrides = await TampleAdsStorage.getAll();
      if (!Object.keys(overrides).length) return;
      const model = findModel();
      if (!model) return;
      for (const entry of collectRows(model)) {
        const override = overrides[entry.key];
        if (override) applyOverrideToRow(entry, override, model.mapping);
      }
    } catch (error) {
      if (!error?.message?.includes("Extension context invalidated")) console.warn("Banana Ads: could not restore campaign edits", error);
    } finally {
      applying = false;
    }
  }

  async function scan() {
    if (!BananaSiteAccess.isAllowed()) return { ok: false, reason: "site-permission-required" };
    if (!isAdsManager()) return { ok: false, reason: "not-ads-manager" };
    const model = findModel();
    if (!model) return { ok: false, reason: "campaign-table-not-found" };
    const overrides = await TampleAdsStorage.getAll();
    const campaigns = collectRows(model).map((entry) => {
      const override = overrides[entry.key];
      const hasOriginalSnapshot = !override || Boolean(override.originalValues);
      const originalValues = override?.originalValues || { ...entry.values };
      if (override) applyOverrideToRow(entry, override, model.mapping);
      return {
        key: entry.key,
        accountId: accountId(),
        originalCampaignName: override?.originalCampaignName || entry.values.campaign,
        originalValues: { ...originalValues },
        hasOriginalSnapshot,
        hasOverride: Boolean(override),
        values: { ...entry.values }
      };
    });
    return { ok: true, campaigns, detectedColumns: Object.keys(model.mapping) };
  }

  async function applyOverride(override) {
    if (!BananaSiteAccess.isAllowed()) return { ok: false, reason: "site-permission-required" };
    if (!isAdsManager()) return { ok: false, reason: "not-ads-manager" };
    watchForCampaignRows();
    const model = findModel();
    if (!model) return { ok: false, reason: "campaign-table-not-found" };
    const entry = collectRows(model).find((candidate) => candidate.key === override.key);
    if (!entry) return { ok: false, reason: "campaign-not-found" };
    applyOverrideToRow(entry, override, model.mapping);
    return { ok: true };
  }

  function restoreOriginalValues(key, originalValues) {
    if (!isAdsManager()) return { ok: false, reason: "not-ads-manager" };
    const model = findModel();
    if (!model) return { ok: false, reason: "campaign-table-not-found" };
    const entry = collectRows(model).find((candidate) => candidate.key === key);
    if (!entry) return { ok: false, reason: "campaign-not-found" };
    if (!originalValues || typeof originalValues !== "object") return { ok: false, reason: "original-values-unavailable" };
    for (const field of FIELD_KEYS) {
      if (model.mapping[field] === undefined || typeof originalValues[field] !== "string") continue;
      setCellText(entry.cells.get(model.mapping[field]), originalValues[field]);
      entry.values[field] = originalValues[field];
    }
    return { ok: true };
  }

  function waitForCampaignTableRefresh(root, timeoutMs = 5000) {
    return new Promise((resolve) => {
      let sawMutation = false;
      let quietTimer;
      let minimumTimer;
      const observer = new MutationObserver(() => {
        sawMutation = true;
        clearTimeout(quietTimer);
        quietTimer = setTimeout(() => {
          if (Date.now() >= minimumAt) finish(true);
          else minimumTimer = setTimeout(() => finish(true), minimumAt - Date.now());
        }, 300);
      });
      const minimumAt = Date.now() + 900;
      const timeout = setTimeout(() => finish(sawMutation), timeoutMs);
      function finish(changed) {
        clearTimeout(timeout);
        clearTimeout(quietTimer);
        clearTimeout(minimumTimer);
        observer.disconnect();
        resolve(changed);
      }
      observer.observe(root, { childList: true, characterData: true, subtree: true });
    });
  }

  async function resetCampaign(key, originalValues) {
    if (!BananaSiteAccess.isAllowed()) return { ok: false, reason: "site-permission-required" };
    if (!isAdsManager()) return { ok: false, reason: "not-ads-manager" };
    const model = findModel();
    if (!model) return { ok: false, reason: "campaign-table-not-found" };
    const entry = collectRows(model).find((candidate) => candidate.key === key);
    if (!entry) return { ok: false, reason: "campaign-not-found" };

    if (originalValues && typeof originalValues === "object") restoreOriginalValues(key, originalValues);

    const refreshButton = [...document.querySelectorAll('button, [role="button"]')].find((button) => {
      const label = normalize([button.innerText, button.getAttribute("aria-label"), button.getAttribute("title")].filter(Boolean).join(" "));
      return label.includes("lam moi du lieu bang") || label.includes("refresh table data");
    });
    if (!refreshButton) {
      if (!originalValues) return { ok: false, reason: "refresh-control-not-found" };
      const current = await scan();
      return { ...current, refreshed: false, ok: current.ok };
    }

    const table = document.querySelector('[role="table"]') || document.documentElement;
    const changed = waitForCampaignTableRefresh(table);
    refreshButton.click();
    await changed;

    const refreshed = await scan();
    const campaign = refreshed.campaigns?.find((item) => item.key === key);
    if (!refreshed.ok || !campaign) return { ok: false, reason: "campaign-not-found-after-refresh" };
    return { ok: true, refreshed: true, campaign };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!BananaSiteAccess.isAllowed()) return;
    if (message.type === "SCAN_FB_ADS_CAMPAIGNS") {
      scan().then(sendResponse).catch((error) => sendResponse({ ok: false, reason: "scan-failed", message: error.message }));
      return true;
    }
    if (message.type === "APPLY_FB_ADS_OVERRIDE") {
      applyOverride(message.override).then(sendResponse).catch((error) => sendResponse({ ok: false, reason: "apply-failed", message: error.message }));
      return true;
    }
    if (message.type === "RESET_FB_ADS_OVERRIDE") {
      resetCampaign(message.key, message.originalValues)
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, reason: "reset-failed", message: error.message }));
      return true;
    }
  });

  function watchForCampaignRows() {
    if (!document.documentElement || observer) return;
    observer = new MutationObserver(() => {
      if (!isAdsManager()) {
        return;
      }
      if (applying) return;
      clearTimeout(applyTimer);
      applyTimer = setTimeout(applySavedOverrides, 120);
    });
    observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
  }

  globalThis.TampleCampaigns = { scan, applyOverride, applySavedOverrides };
  BananaSiteAccess.ready.then(() => TampleAdsStorage.getAll()).then((overrides) => {
    if (!BananaSiteAccess.isAllowed()) return;
    if (!Object.keys(overrides).length) return;
    watchForCampaignRows();
    void applySavedOverrides();
  }).catch((error) => console.warn("Banana Ads: could not read saved campaign edits", error));
  document.addEventListener("banana-site-revoked", () => {
    observer?.disconnect();
    observer = null;
    clearTimeout(applyTimer);
  });
  document.addEventListener("banana-site-ready", () => {
    void TampleAdsStorage.getAll().then((overrides) => {
      if (!Object.keys(overrides).length) return;
      watchForCampaignRows();
      void applySavedOverrides();
    });
  });
})();
