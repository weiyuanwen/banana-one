(() => {
  BananaRouter.on("SAVE_ADS_OVERRIDE", (message, sender) => {
    if (!BananaRouter.fromPopup(sender)) return;
    return BananaEditLimit.save("ads", message.override).catch((error) => ({ ok: false, error: error.message }));
  });
})();
