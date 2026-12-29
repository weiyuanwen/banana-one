(() => {
  // Client for the business's CRM backend. Called from extension pages and the service worker, which reach it
  // through CORS (the backend must allow chrome-extension:// origins), so no host permission is needed.
  // Errors are thrown as short codes: not-configured, api-network, api-<status>.
  async function request(settings, path, options = {}) {
    if (!settings.apiBase || !settings.token) throw new Error("not-configured");
    let response;
    try {
      response = await fetch(/^https?:/.test(path) ? path : settings.apiBase + path, {
        ...options,
        signal: AbortSignal.timeout(60000), // a connection that died without closing would never answer
        headers: { Accept: "application/json", Authorization: "Bearer " + settings.token, ...options.headers }
      });
    } catch {
      throw new Error("api-network");
    }
    if (!response.ok) throw new Error("api-" + response.status);
    try { return await response.json(); }
    catch (error) { throw error instanceof SyntaxError ? error : new Error("api-network"); } // cut off half way
  }

  function syncBatch(settings, accountName, contacts) {
    return request(settings, "/messenger/contacts/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ facebook_account_name: accountName, contacts })
    });
  }

  function listContacts(settings, { page = 1, perPage = 20 } = {}) {
    const query = new URLSearchParams({ facebook_account_name: settings.accountName, page: String(page), per_page: String(perPage) });
    return request(settings, "/messenger/contacts?" + query);
  }

  // listUrl: a full URL to use instead of the CRM's own contact list (same token, same response shape); it keeps its query.
  async function listUnsent(settings, { page = 1, perPage = 20, since, until, listUrl, includeSent = false, messageKey, weeks, search } = {}) {
    const base = listUrl || settings.apiBase + "/messenger/contacts";
    if (listUrl && !(URL.canParse(listUrl) && /^https?:/i.test(listUrl))) throw new Error("list-url-invalid");
    const url = new URL(base);
    const query = url.searchParams;
    for (const [key, value] of Object.entries({ facebook_account_name: settings.accountName, page, per_page: perPage, unsent_only: "1" })) query.set(key, value);
    if (includeSent) query.delete("unsent_only");
    if (messageKey) query.set("message_key", messageKey);
    if (weeks) query.set("last_message_weeks", weeks); // full weeks since the last message, "4-12"
    if (search) query.set("search", search); // name, phone number or conversation link
    if (since) query.set("last_message_from", since);
    if (until) query.set("last_message_to", until);
    return request(settings, url.href);
  }

  function markSent(settings, conversationId, attemptId, message, messageKey) {
    return request(settings, "/messenger/contacts/" + conversationId + "/mark-sent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ facebook_account_name: settings.accountName, attempt_id: attemptId, message, message_key: messageKey })
    });
  }

  function markBlocked(settings, conversationId, reason) {
    return request(settings, "/messenger/contacts/" + conversationId + "/mark-blocked", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ facebook_account_name: settings.accountName, reason })
    });
  }

  globalThis.BananaCrmApi = { request, syncBatch, listContacts, listUnsent, markSent, markBlocked };
})();
