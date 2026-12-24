(() => {
  const adsPanel = document.querySelector("#ads-panel");
  const scanCampaignsButton = document.querySelector("#scan-campaigns");
  const expandAdsTableButton = document.querySelector("#expand-ads-table");
  const adsStatus = document.querySelector("#ads-status");
  const adsEmpty = document.querySelector("#ads-empty");
  const adsTableScroll = document.querySelector("#ads-table-scroll");
  const campaignRows = document.querySelector("#campaign-rows");
  const { currentTab, showEditLimit } = BananaPopup;
  let adsTableExpanded = false;

const campaignFields = [
  { key: "campaign", label: "Chiến dịch" },
  { key: "results", label: "Kết quả" },
  { key: "costPerResult", label: "Chi phí trên mỗi kết quả" },
  { key: "budget", label: "Ngân sách" },
  { key: "amountSpent", label: "Số tiền đã chi tiêu" },
  { key: "impressions", label: "Lượt hiển thị" },
  { key: "reach", label: "Người tiếp cận" }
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
      input.setAttribute("aria-label", `${field.label}: ${campaign.originalCampaignName || campaign.values.campaign}`);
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
    applyButton.textContent = "Apply";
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
          adsStatus.textContent = "Đã áp dụng và lưu hiển thị cục bộ. Dữ liệu Meta không thay đổi.";
          adsStatus.dataset.state = "success";
        } else {
          adsStatus.textContent = "Đã lưu cục bộ. Hãy tải lại Ads Manager để áp dụng lên trang.";
          adsStatus.dataset.state = "info";
        }
        if (saved.remaining === 0) showEditLimit();
      } catch {
        adsStatus.textContent = "Không lưu được thay đổi. Hãy thử lại.";
        adsStatus.dataset.state = "error";
      } finally {
        applyButton.disabled = false;
      }
    });
    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.className = "campaign-reset";
    resetButton.textContent = "Reset";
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
            ? "Đã xóa dữ liệu chỉnh sửa và tải lại số liệu hiện tại của campaign."
            : "Đã xóa dữ liệu chỉnh sửa và quét lại campaign.";
          adsStatus.dataset.state = "success";
        } else {
          adsStatus.textContent = "Đã xóa chỉnh sửa đã lưu nhưng chưa tải lại được campaign. Hãy tải lại Ads Manager.";
          adsStatus.dataset.state = "info";
        }
      } catch {
        adsStatus.textContent = "Không thể đặt lại campaign. Hãy thử lại.";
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
  scanCampaignsButton.textContent = "Đang quét…";
  adsStatus.textContent = "Đang đọc bảng campaign…";
  adsStatus.dataset.state = "loading";
  try {
    const tab = await currentTab();
    if (!tab?.id || !/^https?:\/\/(?:[^/]+\.)?facebook\.com\//i.test(tab.url || "") || !tab.url.includes("/adsmanager/")) {
      adsTableScroll.hidden = true;
      adsEmpty.hidden = false;
      adsEmpty.textContent = "Mở trang Campaigns trong Meta Ads Manager, rồi quét lại.";
      adsStatus.textContent = "Chưa mở Meta Ads Manager.";
      adsStatus.dataset.state = "error";
      return;
    }
    let result = await chrome.tabs.sendMessage(tab.id, { type: "SCAN_FB_ADS_CAMPAIGNS" }).catch(() => null);
    if (!result?.ok) {
      adsTableScroll.hidden = true;
      adsEmpty.hidden = false;
      adsEmpty.textContent = result?.reason === "campaign-table-not-found"
        ? "Chưa nhận diện được bảng campaign. Kiểm tra các cột trong Ads Manager, tải lại trang rồi quét lại."
        : "Không đọc được bảng. Hãy tải lại trang Ads Manager rồi quét lại.";
      adsStatus.textContent = "Không tìm thấy bảng campaign có thể đọc.";
      adsStatus.dataset.state = "error";
      return;
    }
    renderCampaigns(result.campaigns);
    const missing = campaignFields.filter((field) => !result.detectedColumns.includes(field.key));
    adsTableScroll.hidden = result.campaigns.length === 0;
    adsEmpty.hidden = result.campaigns.length > 0;
    adsEmpty.textContent = "Không có dòng campaign nào đang được hiển thị trong bảng.";
    adsStatus.dataset.state = missing.length ? "info" : "success";
    adsStatus.textContent = missing.length
      ? `Đã quét ${result.campaigns.length} campaign; chưa nhận diện được: ${missing.map((field) => field.label).join(", ")}.`
      : `Đã quét ${result.campaigns.length} campaign đang hiển thị. Chỉ các dòng đã tải trong bảng được đọc.`;
  } catch {
    adsStatus.textContent = "Có lỗi khi quét campaign. Hãy tải lại trang rồi thử lại.";
    adsStatus.dataset.state = "error";
  } finally {
    scanCampaignsButton.disabled = false;
    scanCampaignsButton.textContent = "Quét lại";
  }
}

  function syncExpanded() {
    const visible = !adsPanel.hidden;
    document.body.classList.toggle("ads-expanded", visible && adsTableExpanded);
    expandAdsTableButton.textContent = adsTableExpanded ? "Thu gọn bảng" : "Mở rộng bảng";
    expandAdsTableButton.setAttribute("aria-expanded", String(visible && adsTableExpanded));
  }

  scanCampaignsButton.addEventListener("click", scanCampaigns);
  expandAdsTableButton.addEventListener("click", () => {
    adsTableExpanded = !adsTableExpanded;
    syncExpanded();
  });

  BananaPopup.registerPanel({
    name: "ads",
    tab: document.querySelector("#ads-tab"),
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
