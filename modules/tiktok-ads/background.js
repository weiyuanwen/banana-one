(() => {
  BananaRouter.on("SAVE_TIKTOK_OVERRIDE", (message, sender) => {
    if (!BananaRouter.fromPopup(sender)) return;
    return BananaEditLimit.save("tiktok", message.override).catch((error) => ({ ok: false, error: error.message }));
  });
})();
