(() => {
  // Single source of truth for the scripts injected into authorised pages, in load order.
  // A new module adds its entry here; core files always load first.
  const CORE_CONTENT = ["core/i18n.js", "core/net.js", "core/content/site-access.js"];
  const MODULES = [
    {
      id: "text-editor",
      anySite: true, // the other modules only run on Facebook, Zalo and TikTok Ads
      content: [
        "modules/text-editor/i18n.js",
        "modules/text-editor/storage/rules.js",
        "modules/text-editor/content/text-overlay.js",
        "modules/text-editor/content/element-picker.js",
        "modules/text-editor/content/text-editor.js",
        "modules/text-editor/content/apply-saved-rules.js",
        "modules/text-editor/content/content.js"
      ]
    },
    {
      id: "fb-ads",
      content: ["modules/fb-ads/storage/ads-overrides.js", "modules/fb-ads/content/campaign-scanner.js"]
    },
    {
      id: "messenger-crm",
      content: ["modules/messenger-crm/content/scanner.js"]
    },
    {
      id: "zalo-crm",
      content: ["modules/zalo-crm/content/sender.js"]
    },
    {
      id: "tiktok-ads",
      content: ["modules/tiktok-ads/content/table-editor.js"]
    }
  ];

  globalThis.BananaModules = { MODULES, contentFiles: (platform = true) => [...CORE_CONTENT, ...MODULES.filter((module) => platform || module.anySite).flatMap((module) => module.content)] };
})();
