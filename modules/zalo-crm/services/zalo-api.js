(() => {
  // Same backend, token and error codes as the Messenger CRM.
  const post = (settings, id, action, body) => BananaCrmApi.request(settings, `/zalo/contacts/${id}/${action}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });

  function list(settings, { page = 1, perPage = 20, messageKey, weeks, search } = {}) {
    const query = new URLSearchParams({ page: String(page), per_page: String(perPage) });
    if (messageKey) query.set("message_key", messageKey);
    if (weeks) query.set("last_order_weeks", weeks);
    if (search) query.set("search", search); // name or phone number
    return BananaCrmApi.request(settings, "/zalo/contacts?" + query);
  }

  globalThis.BananaZaloApi = {
    list,
    saveProfile: (settings, id, { name, avatar, accountName }) =>
      post(settings, id, "profile", { zalo_name: name, avatar_url: /^https:/.test(avatar) ? avatar : null, zalo_account_name: accountName }),
    markSent: (settings, id, attemptId, message, messageKey) => post(settings, id, "mark-sent", { attempt_id: attemptId, message, message_key: messageKey }),
    markBlocked: (settings, id, reason) => post(settings, id, "mark-blocked", { reason })
  };
})();
