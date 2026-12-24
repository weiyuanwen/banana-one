(() => {
  const adsPanel = document.querySelector("#ads-panel");
  const scanCampaignsButton = document.querySelector("#scan-campaigns");
  const expandAdsTableButton = document.querySelector("#expand-ads-table");
  const adsStatus = document.querySelector("#ads-status");
  const adsEmpty = document.querySelector("#ads-empty");
  const adsTableScroll = document.querySelector("#ads-table-scroll");
  const campaignRows = document.querySelector("#campaign-rows");
  const { currentTab, showEditLimit } = BananaPopup;
  const { t } = BananaI18n;
  let adsTableExpanded = false;

// Labels come from BananaI18n ("ads.col.<key>").
const campaignFields = [
  { key: "campaign" },
  { key: "results" },
  { key: "costPerResult" },
  { key: "budget" },
  { key: "amountSpent" },
  { key: "impressions" },
  { key: "reach" }
];

function renderCampaigns(campaigns) {
  campaignRows.replaceChildren();
  for (const campaign of campaigns) {
    const row = document.createElement("tr");
    const inputs = {};
    for (const field of campaignFields) {
      const cell = document.createElement("td");
      const input = document.createElement("input");
      input.type = "text";
      input.className = "campaign-value";
      input.value = campaign.values[field.key] || "";
      input.setAttribute("aria-label", `${t("ads.col." + field.key)}: ${campaign.originalCampaignName || campaign.values.campaign}`);
      input.dataset.field = field.key;
      cell.append(input);
      row.append(cell);
      inputs[field.key] = input;
    }
    const actions = document.createElement("td");
    actions.className = "campaign-actions";
    const applyButton = document.createElement("button");
    applyButton.type = "button";
    applyButton.className = "campaign-apply";
    applyButton.textContent = t("ads.apply");
    applyButton.addEventListener("click", async () => {
      applyButton.disabled = true;
      const override = {
        key: campaign.key,
        accountId: campaign.accountId,
        originalCampaignName: campaign.originalCampaignName,
        ...(campaign.hasOriginalSnapshot ? { originalValues: { ...campaign.originalValues } } : {}),
        values: Object.fromEntries(campaignFields.map((field) => [field.key, inputs[field.key].value]))
      };
      try {
        const saved = await chrome.runtime.sendMessage({ type: "SAVE_ADS_OVERRIDE", override });
        if (saved?.error === "edit-limit") { showEditLimit(); return; }
        if (!saved?.ok) throw new Error("Storage failed");
        campaign.hasOverride = true;
        resetButton.disabled = false;
        const tab = await currentTab();
        const result = tab?.id
          ? await chrome.tabs.sendMessage(tab.id, { type: "APPLY_FB_ADS_OVERRIDE", override }).catch(() => null)
          : null;
        if (result?.ok) {
          campaign.values = { ...override.values };
          adsStatus.textContent = t("ads.applied");
          adsStatus.dataset.state = "success";
        } else {
          adsStatus.textContent = t("ads.savedReload");
          adsStatus.dataset.state = "info";
        }
        if (saved.remaining === 0) showEditLimit();
      } catch {
        adsStatus.textContent = t("ads.saveFailed");
        adsStatus.dataset.state = "error";
      } finally {
        applyButton.disabled = false;
      }
    });
    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.className = "campaign-reset";
    resetButton.textContent = t("ads.reset");
    resetButton.disabled = !campaign.hasOverride;
    resetButton.addEventListener("click", async () => {
      if (resetButton.disabled) return;
      resetButton.disabled = true;
      try {
        await TampleAdsStorage.remove(campaign.key);
        const tab = await currentTab();
        const result = tab?.id
          ? await chrome.tabs.sendMessage(tab.id, {
              type: "RESET_FB_ADS_OVERRIDE",
              key: campaign.key,
              originalValues: campaign.hasOriginalSnapshot ? campaign.originalValues : null
            }).catch(() => null)
          : null;
        campaign.hasOverride = false;
        if (result?.ok) {
          campaign.values = { ...result.campaign.values };
          campaign.originalValues = { ...result.campaign.values };
          campaign.originalCampaignName = result.campaign.originalCampaignName;
          campaign.hasOriginalSnapshot = true;
          for (const field of campaignFields) inputs[field.key].value = result.campaign.values[field.key] || "";
          adsStatus.textContent = result.refreshed
            ? t("ads.resetRefreshed")
            : t("ads.resetRescanned");
          adsStatus.dataset.state = "success";
        } else {
          adsStatus.textContent = t("ads.resetPartial");
          adsStatus.dataset.state = "info";
        }
      } catch {
        adsStatus.textContent = t("ads.resetFailed");
        adsStatus.dataset.state = "error";
        resetButton.disabled = false;
      }
    });
    actions.append(applyButton, resetButton);
    row.append(actions);
    campaignRows.append(row);
  }
}

async function scanCampaigns() {
  if (!BananaPopup.isSiteAuthorized()) return;
  scanCampaignsButton.disabled = true;
  scanCampaignsButton.textContent = t("ads.scanning");
  adsStatus.textContent = t("ads.reading");
  adsStatus.dataset.state = "loading";
  try {
    const tab = await currentTab();
    if (!tab?.id || !/^https?:\/\/(?:[^/]+\.)?facebook\.com\//i.test(tab.url || "") || !tab.url.includes("/adsmanager/")) {
      adsTableScroll.hidden = true;
      adsEmpty.hidden = false;
      adsEmpty.textContent = t("ads.openAdsManager");
      adsStatus.textContent = t("ads.notAdsManager");
      adsStatus.dataset.state = "error";
      return;
    }
    let result = await chrome.tabs.sendMessage(tab.id, { type: "SCAN_FB_ADS_CAMPAIGNS" }).catch(() => null);
    if (!result?.ok) {
      adsTableScroll.hidden = true;
      adsEmpty.hidden = false;
      adsEmpty.textContent = result?.reason === "campaign-table-not-found"
        ? t("ads.tableNotFound")
        : t("ads.tableUnreadable");
      adsStatus.textContent = t("ads.noReadableTable");
      adsStatus.dataset.state = "error";
      return;
    }
    renderCampaigns(result.campaigns);
    const missing = campaignFields.filter((field) => !result.detectedColumns.includes(field.key));
    adsTableScroll.hidden = result.campaigns.length === 0;
    adsEmpty.hidden = result.campaigns.length > 0;
    adsEmpty.textContent = t("ads.noRows");
    adsStatus.dataset.state = missing.length ? "info" : "success";
    adsStatus.textContent = missing.length
      ? t("ads.scannedMissing", { n: result.campaigns.length, missing: missing.map((field) => t("ads.col." + field.key)).join(", ") })
      : t("ads.scanned", { n: result.campaigns.length });
  } catch {
    adsStatus.textContent = t("ads.scanFailed");
    adsStatus.dataset.state = "error";
  } finally {
    scanCampaignsButton.disabled = false;
    scanCampaignsButton.textContent = t("ads.rescan");
  }
}

  function syncExpanded() {
    const visible = !adsPanel.hidden;
    document.body.classList.toggle("ads-expanded", visible && adsTableExpanded);
    expandAdsTableButton.textContent = t(adsTableExpanded ? "ads.collapse" : "ads.expand");
    expandAdsTableButton.setAttribute("aria-expanded", String(visible && adsTableExpanded));
  }

  scanCampaignsButton.addEventListener("click", scanCampaigns);
  expandAdsTableButton.addEventListener("click", () => {
    adsTableExpanded = !adsTableExpanded;
    syncExpanded();
  });

  BananaPopup.registerPanel({
    name: "ads",
    panel: adsPanel,
    onShow: () => {
      syncExpanded();
      if (BananaPopup.isSiteAuthorized()) void scanCampaigns();
    },
    onHide: () => document.body.classList.remove("ads-expanded"),
    onRefresh: () => {
      if (!adsPanel.hidden && BananaPopup.isSiteAuthorized()) void scanCampaigns();
    }
  });
})();
