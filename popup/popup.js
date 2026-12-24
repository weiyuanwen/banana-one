const editButton = document.querySelector("#edit");
const status = document.querySelector("#status");
const rulesList = document.querySelector("#rules");
const emptyState = document.querySelector("#empty");
const pageName = document.querySelector("#page-name");
const ruleCount = document.querySelector("#rule-count");
const savedCount = document.querySelector("#saved-count");
const basicTab = document.querySelector("#basic-tab");
const adsTab = document.querySelector("#ads-tab");
const basicPanel = document.querySelector("#basic-panel");
const adsPanel = document.querySelector("#ads-panel");
const scanCampaignsButton = document.querySelector("#scan-campaigns");
const expandAdsTableButton = document.querySelector("#expand-ads-table");
const adsStatus = document.querySelector("#ads-status");
const adsEmpty = document.querySelector("#ads-empty");
const adsTableScroll = document.querySelector("#ads-table-scroll");
const campaignRows = document.querySelector("#campaign-rows");
const unlockPanel = document.querySelector("#unlock-panel");
const unlockForm = document.querySelector("#unlock-form");
const unlockPassword = document.querySelector("#unlock-password");
const unlockSubmit = document.querySelector("#unlock-submit");
const unlockError = document.querySelector("#unlock-error");
let adsTableExpanded = false;
const siteAccessButton = document.querySelector("#site-access-button");
const siteAccessStatus = document.querySelector("#site-access-status");
let currentSite = null;
let siteAuthorized = false;
const EDIT_LIMIT_MESSAGE = "Console error";

function showEditLimit() {
  status.textContent = EDIT_LIMIT_MESSAGE;
  status.dataset.state = "error";
  adsStatus.textContent = EDIT_LIMIT_MESSAGE;
  adsStatus.dataset.state = "error";
}

async function refreshEditLimit() {
  const result = await chrome.runtime.sendMessage({ type: "GET_EDIT_LIMIT" }).catch(() => null);
  if (result?.remaining === 0) showEditLimit();
}

async function refreshSiteAccess() {
  const tab = await currentTab();
  currentSite = BananaSites.siteForUrl(tab?.url);
  siteAuthorized = await BananaSites.contains(currentSite);
  document.body.classList.toggle("site-authorized", siteAuthorized);
  siteAccessButton.disabled = !currentSite;
  siteAccessButton.textContent = siteAuthorized ? "Thu hồi quyền website" : "Cho phép website";
  siteAccessStatus.textContent = !currentSite ? "Mở một trang HTTP hoặc HTTPS để sử dụng."
    : siteAuthorized ? `Đã cấp quyền cho ${currentSite.origin}.`
      : `Cấp quyền cho ${currentSite.origin} để chỉnh sửa và khôi phục sau khi tải lại.`;
}

siteAccessButton.addEventListener("click", async () => {
  const site = currentSite;
  if (!site) return;
  siteAccessButton.disabled = true;
  try {
    if (siteAuthorized) {
      await BananaSites.revoke(site);
    } else {
      // Chrome requires the permission request to run in the click gesture.
      const granted = await chrome.permissions.request({ origins: [site.pattern] });
      if (!granted) throw new Error("Permission declined");
      const tab = await currentTab();
      if (!tab?.id || BananaSites.siteForUrl(tab.url)?.origin !== site.origin) throw new Error("Tab changed");
      const result = await chrome.runtime.sendMessage({ type: "ACTIVATE_SITE", tabId: tab.id });
      if (!result?.ok) throw new Error("Activation failed");
    }
    await refreshSiteAccess();
    if (siteAuthorized) {
      await renderRules();
      if (!adsPanel.hidden) void scanCampaigns();
    }
  } catch {
    await refreshSiteAccess().catch(() => {});
    siteAccessStatus.textContent = "Chưa thể cập nhật quyền website. Hãy thử lại trên trang hiện tại.";
    siteAccessButton.disabled = !currentSite;
  }
});

const ACCESS_CODE_SALT = "BananaWebpageTextEditor-local-passcode-v1:";
const ACCESS_CODE_DIGEST = "6904195e82fee0ce9ab656cd1db9a54288580c58a48a0bbfa1a33d62475a81fc";
const ACCESS_SESSION_KEY = "tamplebanana.access.expiresAt";
const ACCESS_SESSION_DURATION_MS = 30 * 60 * 1000;
let accessTimeout;

function showUnlockedState(expiresAt) {
  document.body.classList.add("is-unlocked");
  unlockPanel.hidden = true;
  window.clearTimeout(accessTimeout);
  accessTimeout = window.setTimeout(() => void lockExtension(), Math.max(0, expiresAt - Date.now()));
}

async function lockExtension() {
  window.clearTimeout(accessTimeout);
  try {
    await chrome.storage.session.remove(ACCESS_SESSION_KEY);
  } catch {}
  document.body.classList.remove("is-unlocked");
  unlockPanel.hidden = false;
  unlockPassword.value = "";
  unlockError.textContent = "Phiên sử dụng đã hết hạn. Nhập mật khẩu để mở khóa lại.";
  unlockPassword.focus();
}

async function restoreAccessSession() {
  try {
    const stored = await chrome.storage.session.get(ACCESS_SESSION_KEY);
    const expiresAt = Number(stored[ACCESS_SESSION_KEY]);
    if (expiresAt > Date.now()) {
      showUnlockedState(expiresAt);
      await renderRules();
      return;
    }
    if (stored[ACCESS_SESSION_KEY]) await chrome.storage.session.remove(ACCESS_SESSION_KEY);
  } catch {
    unlockError.textContent = "Không thể khôi phục phiên. Hãy thử mở lại extension.";
  }
  unlockPassword.focus();
}

async function verifyAccessCode(value) {
  const data = new TextEncoder().encode(ACCESS_CODE_SALT + value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("") === ACCESS_CODE_DIGEST;
}

unlockForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  unlockSubmit.disabled = true;
  unlockError.textContent = "";
  try {
    if (!(await verifyAccessCode(unlockPassword.value))) {
      unlockPassword.value = "";
      unlockError.textContent = "Mật khẩu không đúng. Vui lòng thử lại.";
      unlockPassword.focus();
      return;
    }
    const expiresAt = Date.now() + ACCESS_SESSION_DURATION_MS;
    await chrome.storage.session.set({ [ACCESS_SESSION_KEY]: expiresAt });
    showUnlockedState(expiresAt);
    unlockPassword.value = "";
    await renderRules();
  } catch {
    unlockError.textContent = "Không thể kiểm tra mật khẩu. Hãy đóng rồi mở lại extension.";
  } finally {
    unlockSubmit.disabled = false;
  }
});

const campaignFields = [
  { key: "campaign", label: "Chiến dịch" },
  { key: "results", label: "Kết quả" },
  { key: "costPerResult", label: "Chi phí trên mỗi kết quả" },
  { key: "budget", label: "Ngân sách" },
  { key: "amountSpent", label: "Số tiền đã chi tiêu" },
  { key: "impressions", label: "Lượt hiển thị" },
  { key: "reach", label: "Người tiếp cận" }
];

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function renderRules() {
  await refreshEditLimit();
  await refreshSiteAccess();
  if (!siteAuthorized) return;
  const tab = await currentTab();
  if (!tab?.url?.startsWith("http")) {
    emptyState.textContent = "This page does not support text editing.";
    pageName.textContent = "Unsupported page";
    ruleCount.textContent = "";
    savedCount.textContent = "0";
    return;
  }
  pageName.textContent = new URL(tab.url).hostname;
  const pageKey = TampleRules.pageKeyFromUrl(tab.url);
  const rules = await TampleRules.getRulesForPage(pageKey);
  rulesList.replaceChildren();
  emptyState.hidden = rules.length > 0;
  ruleCount.textContent = rules.length ? rules.length + (rules.length === 1 ? " saved edit" : " saved edits") : "Ready to edit";
  savedCount.textContent = String(rules.length);

  for (const rule of rules) {
    const item = document.createElement("li");
    const values = document.createElement("div");
    values.className = "rule-values";
    const originalField = document.createElement("label");
    originalField.className = "rule-field";
    originalField.append(document.createTextNode("Original value"));
    const originalEditor = document.createElement("textarea");
    originalEditor.value = rule.originalText || "";
    originalEditor.readOnly = true;
    originalEditor.setAttribute("aria-label", "Original value");
    originalField.append(originalEditor);
    const newField = document.createElement("label");
    newField.className = "rule-field";
    newField.append(document.createTextNode("New value"));
    const editor = document.createElement("textarea");
    editor.value = rule.text;
    editor.setAttribute("aria-label", "New value");
    newField.append(editor);
    values.append(originalField, newField);
    const controls = document.createElement("div");
    controls.className = "rule-controls";
    const editCount = document.createElement("span");
    editCount.className = "rule-edit-count";
    const getApplyCount = () => Math.max(1, Number(rule.editCount) || 1);
    const updateApplyCount = () => {
      const count = getApplyCount();
      editCount.textContent = `${count} ${count === 1 ? "apply" : "applies"}`;
    };
    updateApplyCount();
    const apply = document.createElement("button");
    apply.type = "button";
    apply.textContent = "Apply";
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
          ? "Saved text updated on this page."
          : result?.reason === "target-not-found"
            ? "Saved, but this target no longer matches. Remove and select it again."
            : result?.reason === "unsupported-text-element"
              ? "Saved, but this element cannot be displayed. Select a single text element."
            : "Saved. Reload this page to reconnect the editor.";
        status.dataset.state = result?.ok ? "success" : "error";
        Object.assign(rule, updatedRule);
        updateApplyCount();
        if (saved.remaining === 0) showEditLimit();
      } catch {
        status.textContent = "Could not save this edit. Try again.";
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
    remove.textContent = "Remove";
    remove.addEventListener("click", async () => {
      await TampleRules.removeRule(rule.id);
      await renderRules();
    });
    controls.append(editCount, apply, remove);
    item.append(values, controls);
    rulesList.append(item);
  }
}

function setActiveTab(tabName) {
  const showAds = tabName === "ads";
  basicTab.classList.toggle("is-active", !showAds);
  basicTab.setAttribute("aria-selected", String(!showAds));
  adsTab.classList.toggle("is-active", showAds);
  adsTab.setAttribute("aria-selected", String(showAds));
  basicPanel.hidden = showAds;
  adsPanel.hidden = !showAds;
  document.body.classList.toggle("ads-expanded", showAds && adsTableExpanded);
  expandAdsTableButton.textContent = adsTableExpanded ? "Thu gọn bảng" : "Mở rộng bảng";
  expandAdsTableButton.setAttribute("aria-expanded", String(showAds && adsTableExpanded));
  if (showAds && siteAuthorized) void scanCampaigns();
}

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
  if (!siteAuthorized) return;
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

basicTab.addEventListener("click", () => setActiveTab("basic"));
adsTab.addEventListener("click", () => setActiveTab("ads"));
scanCampaignsButton.addEventListener("click", scanCampaigns);
expandAdsTableButton.addEventListener("click", () => {
  adsTableExpanded = !adsTableExpanded;
  document.body.classList.toggle("ads-expanded", adsTableExpanded && !adsPanel.hidden);
  expandAdsTableButton.textContent = adsTableExpanded ? "Thu gọn bảng" : "Mở rộng bảng";
  expandAdsTableButton.setAttribute("aria-expanded", String(adsTableExpanded && !adsPanel.hidden));
});

for (const [tab, name] of [[basicTab, "basic"], [adsTab, "ads"]]) {
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const destination = event.key === "Home"
      ? basicTab
      : event.key === "End"
        ? adsTab
        : name === "basic" ? adsTab : basicTab;
    destination.focus();
    setActiveTab(destination === adsTab ? "ads" : "basic");
  });
}

editButton.addEventListener("click", async () => {
  const limit = await chrome.runtime.sendMessage({ type: "GET_EDIT_LIMIT" }).catch(() => null);
  if (!limit || limit.remaining === 0) { showEditLimit(); return; }
  const tab = await currentTab();
  if (!tab?.id || !tab.url?.startsWith("http")) {
    status.textContent = "Open a regular webpage first.";
    status.dataset.state = "error";
    return;
  }
  editButton.disabled = true;
  editButton.querySelector("span").textContent = "Starting text picker…";
  status.textContent = "";
  try {
    const result = await chrome.runtime.sendMessage({ type: "START_EDIT", tabId: tab.id });
    if (result?.error === "edit-limit") {
      showEditLimit();
      editButton.disabled = false;
      editButton.querySelector("span").textContent = "Edit page text";
      return;
    }
    if (!result?.ok) throw new Error("Could not reach the page");
    window.close();
  } catch {
    status.textContent = "Could not start. Reload this page and try again.";
    status.dataset.state = "error";
    editButton.disabled = false;
    editButton.querySelector("span").textContent = "Edit page text";
  }
});

void restoreAccessSession();
