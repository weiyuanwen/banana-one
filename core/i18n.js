(() => {
  // Vietnamese/English UI. Each module registers its strings with BananaI18n.add({ vi: {...}, en: {...} }).
  // Static markup uses data-i18n="key" (text), data-i18n-placeholder, data-i18n-aria-label and data-i18n-title;
  // dynamic text calls t("key", { name: value }) for {name} placeholders. The choice is shared by every page.
  if (globalThis.BananaI18n) return;
  const KEY = "banana.language";
  const LANGS = ["vi", "en"];
  const dictionaries = { vi: {}, en: {} };
  const listeners = [];
  let lang = "en"; // until the user picks one

  function add(strings) {
    for (const code of LANGS) Object.assign(dictionaries[code], strings[code]);
  }

  function t(key, vars = {}) {
    let text = dictionaries[lang][key] ?? dictionaries.vi[key] ?? key;
    for (const [name, value] of Object.entries(vars)) text = text.replaceAll("{" + name + "}", String(value));
    return text;
  }

  // Text saved in the CRM, whose admin pages are Vietnamese whatever language this extension shows.
  const vi = (key) => dictionaries.vi[key];

  function apply(root = document) {
    if (root === document) document.documentElement.lang = lang;
    for (const element of root.querySelectorAll("[data-i18n]")) element.textContent = t(element.dataset.i18n);
    for (const [attribute, data] of [["placeholder", "i18nPlaceholder"], ["aria-label", "i18nAriaLabel"], ["title", "i18nTitle"]]) {
      for (const element of root.querySelectorAll(`[data-i18n-${attribute}]`)) {
        element.setAttribute(attribute, t(element.dataset[data]));
      }
    }
    for (const button of root.querySelectorAll("[data-lang-option]")) button.setAttribute("aria-pressed", String(button.dataset.langOption === lang));
  }

  function update(next) {
    if (!LANGS.includes(next) || next === lang) return;
    lang = next;
    if (globalThis.document) apply();
    for (const listener of listeners) listener(lang);
  }

  async function set(next) {
    update(next);
    await chrome.storage.local.set({ [KEY]: lang });
  }

  // Wires every [data-lang-option] button (the VI | EN switch) on the page.
  function bindSwitch(root = document) {
    for (const button of root.querySelectorAll("[data-lang-option]")) {
      button.addEventListener("click", () => void set(button.dataset.langOption));
    }
  }

  // Apply only after the page has parsed: module string files load after this script, and a fast storage read
  // must not translate the page before their keys exist.
  const domReady = globalThis.document?.readyState === "loading"
    ? new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }))
    : Promise.resolve();
  const ready = Promise.all([
    chrome.storage.local.get(KEY).then((data) => { if (LANGS.includes(data[KEY])) lang = data[KEY]; }).catch(() => {}),
    domReady
  ]).then(() => { if (globalThis.document) apply(); });
  // Another page (popup, dashboard, a tab) switched language: follow it here too.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[KEY]) update(changes[KEY].newValue);
  });

  globalThis.BananaI18n = { KEY, LANGS, add, t, vi, apply, set, bindSwitch, ready, get: () => lang, onChange: (listener) => listeners.push(listener) };

  add({
    vi: {
      "lang.switch": "Ngôn ngữ",
      "brand.slogan": "One extension. Endless possibilities.",
      "menu.label": "Chức năng",
      "menu.back": "‹ Quay lại",
      "menu.backLabel": "Quay lại danh sách chức năng",
      "menu.locked": "Tạm khoá",
      "form.missing": "Chưa nhập: {fields}.",
      "form.close": "Đóng thông báo",
      "form.showSecret": "Hiện token",
      "site.title": "Quyền website",
      "site.detecting": "Đang xác định trang hiện tại…",
      "site.allow": "Cho phép website",
      "site.revoke": "Thu hồi quyền website",
      "site.unsupported": "Mở một trang Facebook, Zalo hoặc TikTok Ads để sử dụng.",
      "site.granted": "Đã cấp quyền cho {origin}.",
      "site.request": "Cấp quyền cho {origin} để dùng Banana One trên trang này.",
      "site.failed": "Chưa thể cập nhật quyền website. Hãy thử lại trên trang hiện tại.",
      "privacy": "Chính sách quyền riêng tư"
    },
    en: {
      "lang.switch": "Language",
      "brand.slogan": "One extension. Endless possibilities.",
      "menu.label": "Features",
      "menu.back": "‹ Back",
      "menu.backLabel": "Back to the feature list",
      "menu.locked": "Locked for now",
      "form.missing": "Missing: {fields}.",
      "form.close": "Close notification",
      "form.showSecret": "Show token",
      "site.title": "Site access",
      "site.detecting": "Detecting the current page…",
      "site.allow": "Allow this site",
      "site.revoke": "Revoke site access",
      "site.unsupported": "Open a Facebook, Zalo or TikTok Ads page to use this.",
      "site.granted": "Access granted for {origin}.",
      "site.request": "Grant access to {origin} to use Banana One on this page.",
      "site.failed": "Could not update site access. Try again on the current page.",
      "privacy": "Privacy policy"
    }
  });
})();
