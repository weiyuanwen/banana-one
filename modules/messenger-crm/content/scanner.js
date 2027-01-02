(() => {
  // Loaded on every authorised Facebook page but inert until the popup, dashboard or background sends SCAN_MESSENGER.
  if (globalThis.__bananaMessengerScannerInstalled) return;
  globalThis.__bananaMessengerScannerInstalled = true;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function visible(element) {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  }

  function accountMatches(expectedName) {
    const normalize = (value) => String(value || "").normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("vi");
    const expected = normalize(expectedName);
    if (!expected) return false;
    // Facebook no longer renders the acting profile's name in the DOM; it only ships it in CurrentUserInitialData JSON.
    for (const script of document.querySelectorAll('script[type="application/json"]')) {
      const match = script.textContent.match(/"CurrentUserInitialData",\[\],(\{[^{}]*\})/);
      if (!match) continue;
      try { if (normalize(JSON.parse(match[1]).NAME) === expected) return true; } catch {}
    }
    const labels = [...document.querySelectorAll('span[dir="auto"],[aria-label],[title]')];
    return labels.some((element) => visible(element) && [TampleOverlay.pageText(element), element.getAttribute("aria-label"), element.getAttribute("title")]
      .some((value) => normalize(value) === expected));
  }

  function findConversationGrid() {
    return [...document.querySelectorAll('[role="grid"]')]
      .find((element) => /đoạn chat|chats|conversations/i.test(element.getAttribute("aria-label") || ""));
  }

  function scrollable(element) {
    return element.scrollHeight > element.clientHeight + 24 && /auto|scroll|overlay/.test(getComputedStyle(element).overflowY);
  }

  function scrollContainer(grid) {
    // Messenger (12/2026) puts the scrolling element inside the grid; older layouts had it on an ancestor.
    const inner = [...grid.querySelectorAll("div")].find(scrollable);
    if (inner) return inner;
    let current = grid;
    while (current && current !== document.body) {
      const style = getComputedStyle(current);
      if (current.scrollHeight > current.clientHeight + 24 && /auto|scroll|overlay/.test(style.overflowY)) return current;
      current = current.parentElement;
    }
    return grid;
  }

  function nameFromRow(anchor, row) {
    const ariaLabel = [...row.querySelectorAll("[aria-label]")]
      .map((element) => element.getAttribute("aria-label") || "")
      .find((value) => /^(Lựa chọn khác cho|More options for|Options for)\s+/i.test(value));
    if (ariaLabel) return ariaLabel.replace(/^(Lựa chọn khác cho|More options for|Options for)\s+/i, "").trim();
    return [...anchor.querySelectorAll('span[dir="auto"]')]
      .map((element) => TampleOverlay.pageText(element).trim())
      .find((value) => value && !/^(Bạn:|You:|Sent:|Đã gửi:)/i.test(value) && value !== "·") || "";
  }

  // Messenger shows the last message time as a relative label (abbr aria-label "5 tuần trước"); turn it into an
  // approximate timestamp counted back from the scan time. Unknown formats give null (the raw label is still saved).
  const UNIT_MS = { phút: 6e4, giờ: 36e5, ngày: 864e5, tuần: 6048e5, tháng: 2592e6, năm: 31536e6,
    m: 6e4, min: 6e4, mins: 6e4, minute: 6e4, minutes: 6e4, h: 36e5, hr: 36e5, hrs: 36e5, hour: 36e5, hours: 36e5,
    d: 864e5, day: 864e5, days: 864e5, w: 6048e5, wk: 6048e5, wks: 6048e5, week: 6048e5, weeks: 6048e5,
    mo: 2592e6, month: 2592e6, months: 2592e6, y: 31536e6, yr: 31536e6, yrs: 31536e6, year: 31536e6, years: 31536e6 };
  function relativeTime(label, now) {
    const text = String(label || "").normalize("NFC").trim().toLocaleLowerCase("vi");
    if (/^(vừa xong|just now|now)$/.test(text)) return new Date(now).toISOString();
    const match = text.match(/^(\d+)\s*([a-zà-ỹ]+)/u);
    const unit = match && UNIT_MS[match[2]];
    return unit ? new Date(now - Number(match[1]) * unit).toISOString() : null;
  }

  function collect(grid, contacts) {
    const now = Date.now();
    for (const anchor of grid.querySelectorAll('a[href^="/messages/t/"]')) {
      const match = anchor.getAttribute("href").match(/^\/messages\/t\/(\d+)\/?$/);
      if (!match) continue;
      const row = anchor.closest('[role="row"]') || anchor.closest('[role="gridcell"]') || anchor.parentElement;
      const name = nameFromRow(anchor, row);
      if (!name) continue;
      const id = match[1];
      const label = (row.querySelector("abbr[aria-label]")?.getAttribute("aria-label") || "").trim().slice(0, 50);
      contacts.set(id, {
        conversation_id: id,
        contact_name: name,
        conversation_url: new URL("/messages/t/" + id, location.origin).href,
        last_message_at: relativeTime(label, now),
        last_message_label: label || null
      });
    }
  }

  const BATCH_SIZE = 100;
  // How long the bottom of the list may stay without anything new before the scan calls it the end. Messenger can take
  // over a minute to load the next page of a big inbox, so a full scan waits 5 minutes; the automatic one about 20 s.
  const IDLE_WAIT_MS = 1500;
  const FULL_IDLE_ROUNDS = 200;
  const AUTO_IDLE_ROUNDS = 12;
  const STARTUP_IDLE_ROUNDS = 80; // 2 minutes, for the bigger automatic scan when Chrome starts
  // IDs already saved by an unfinished full scan, so the next full scan skips them instead of re-sending thousands.
  // Cleared when a full scan reaches the end of the list.
  const PROGRESS_KEY = "banana.messenger.scanProgress";
  let stopRequested = false;
  let currentScan = null;

  // maxContacts limits a scan to the newest conversations (used by the automatic scan); 0 scans the whole inbox.
  async function scan(accountName, maxContacts = 0) {
    stopRequested = false;
    // An automatic scan starts as soon as the page loads, which can be before Messenger has drawn the list.
    if (maxContacts) await poll(() => stopRequested || findConversationGrid(), 30000);
    if (!accountName || !accountMatches(accountName)) return { ok: false, error: "account-mismatch" };
    const grid = findConversationGrid();
    if (!grid) return { ok: false, error: "conversation-list-not-found" };
    const scroller = scrollContainer(grid);
    const contacts = new Map();
    const saved = new Set();
    const totals = { created: 0, updated: 0 };
    const full = !maxContacts;
    const idleLimit = full ? FULL_IDLE_ROUNDS : maxContacts > BATCH_SIZE ? STARTUP_IDLE_ROUNDS : AUTO_IDLE_ROUNDS;
    const stored = full ? (await chrome.storage.local.get(PROGRESS_KEY))[PROGRESS_KEY] : null;
    const known = new Set(stored?.account === accountName ? stored.ids : []);
    let skipped = 0;

    const site = BananaNet.addresses("", location.href);
    const waitForNet = () => BananaNet.waitOnline(site, { stopped: () => stopRequested, onWait: () => progress(false, true) });
    // Only a full scan waits for the connection; the automatic one simply runs again the next time.
    async function sync(batch) {
      for (let tries = 1; ; tries++) {
        const result = await chrome.runtime.sendMessage({ type: "MESSENGER_SYNC_BATCH", accountName, contacts: batch });
        if (result?.ok || result?.error !== "api-network" || !full || stopRequested) return result;
        if (!await BananaNet.online(site)) {
          if (!await waitForNet()) return result;
          tries = 0;
        } else if (tries >= 3) return result; // there is internet: the CRM itself is the problem
        else await wait(2000);
      }
    }

    // Save every BATCH_SIZE new conversations through the background worker (the page's CORS blocks direct API calls),
    // so an interrupted scan keeps what it already found.
    async function flush(all) {
      const before = saved.size;
      const unsaved = [...contacts.values()].filter((contact) => !saved.has(contact.conversation_id));
      for (let index = 0; index + (all ? 1 : BATCH_SIZE) <= unsaved.length; index += BATCH_SIZE) {
        const batch = unsaved.slice(index, index + BATCH_SIZE);
        const result = await sync(batch);
        if (!result || !result.ok) throw new Error((result && result.error) || "sync-failed");
        batch.forEach((contact) => saved.add(contact.conversation_id));
        totals.created += result.created || 0;
        totals.updated += result.updated || 0;
        if (full) await chrome.storage.local.set({ [PROGRESS_KEY]: { account: accountName, ids: [...saved] } });
      }
      return saved.size - before;
    }
    // Saved rows are hidden (not removed: Messenger is a React app) so the list stays short; they come back at the end.
    const hiddenRows = [];
    function hideSaved() {
      for (const anchor of grid.querySelectorAll('a[href^="/messages/t/"]')) {
        const match = anchor.getAttribute("href").match(/^\/messages\/t\/(\d+)\/?$/);
        const row = anchor.closest('[role="row"]');
        if (!match || !row || !saved.has(match[1]) || row.style.display === "none") continue;
        row.style.display = "none";
        hiddenRows.push(row);
      }
    }
    const progress = (waiting = false, offline = false) => chrome.runtime.sendMessage({ type: "MESSENGER_SCAN_PROGRESS", count: contacts.size, saved: saved.size, waiting, offline }).catch(() => {});
    const summary = (extra) => ({ count: contacts.size, saved: saved.size, skipped, ...totals, accountName, ...extra });

    scroller.scrollTop = 0;
    await wait(250);
    let idleRounds = 0;
    let lastCount = -1;
    let lastHeight = -1;
    try {
      // No step cap: the loop ends at the bottom of the list, on Stop, or when maxContacts is reached.
      while (!stopRequested) {
        collect(grid, contacts);
        if (maxContacts && contacts.size >= maxContacts) break;
        // Saved by the previous unfinished scan: count as saved and hide, without sending them again.
        const before = skipped;
        for (const id of contacts.keys()) if (known.has(id) && !saved.has(id)) { saved.add(id); skipped++; }
        if (skipped > before) {
          hideSaved();
          progress();
          continue;
        }
        // After each saved batch of BATCH_SIZE: hide those rows, then keep scrolling.
        if (await flush(false)) {
          hideSaved();
          continue;
        }
        progress(idleRounds >= AUTO_IDLE_ROUNDS);
        const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        if (scroller.scrollTop >= maxTop - 2) {
          // Messenger loads nothing while its tab is hidden, so that time says nothing about the end of the list.
          if (full && document.visibilityState !== "visible") {
            await wait(IDLE_WAIT_MS);
            continue;
          }
          // New means another conversation, or a list taller than ever: a loading placeholder that comes and goes
          // changes the height too, and must not keep the scan alive forever.
          idleRounds = contacts.size > lastCount || scroller.scrollHeight > lastHeight ? 0 : idleRounds + 1;
          lastCount = contacts.size;
          lastHeight = Math.max(lastHeight, scroller.scrollHeight);
          if (idleRounds >= idleLimit) {
            // Nothing new without a connection says nothing about the end of the list.
            if (!full || await BananaNet.online(site)) break;
            if (!await waitForNet() && !stopRequested) throw new Error("offline");
            idleRounds = 0;
            continue;
          }
          if (idleRounds % 3 === 2) {
            // Nudge: hidden rows can collapse the list so it no longer scrolls and Messenger never asks for more.
            // Show them again, scroll up a bit and back down so its loader fires; they get re-hidden after the next batch.
            hiddenRows.forEach((row) => { row.style.display = ""; });
            scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - 800);
            await wait(300);
            scroller.scrollTop = scroller.scrollHeight;
            scroller.dispatchEvent(new Event("scroll"));
          }
          await wait(IDLE_WAIT_MS);
          continue;
        }
        scroller.scrollTop = Math.min(maxTop, scroller.scrollTop + Math.max(280, Math.floor(scroller.clientHeight * 0.72)));
        await wait(140);
      }
      collect(grid, contacts);
      await flush(true);
      progress();
      if (full && !stopRequested) await chrome.storage.local.remove(PROGRESS_KEY);
    } catch (error) {
      return summary({ ok: false, error: error.message || "sync-failed" });
    } finally {
      hiddenRows.forEach((row) => { row.style.display = ""; });
    }
    return summary({ ok: true, stopped: stopRequested, limited: Boolean(maxContacts) && contacts.size >= maxContacts });
  }

  function fileFromBase64(base64, mime, name) {
    const bytes = atob(base64);
    const array = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) array[i] = bytes.charCodeAt(i);
    return new File([array], name, { type: mime });
  }

  // Pastes the image into the composer, as Cmd+V does, then waits for Messenger to show it. The blob: preview check is
  // what stops a message going out without its image when Messenger ignores the paste.
  async function attachImage(composer, { base64, mime }) {
    const previews = () => document.querySelectorAll('img[src^="blob:"]').length;
    const before = previews();
    composer.focus();
    getSelection().selectAllChildren(composer);
    getSelection().collapseToEnd();
    await wait(200); // the editor learns the caret position from an asynchronous selectionchange event
    const clipboardData = new DataTransfer();
    clipboardData.items.add(fileFromBase64(base64, mime, "image." + mime.split("/")[1]));
    composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true, composed: true }));
    await wait(5000);
    return await poll(() => previews() > before, 5000) ? { ok: true } : { ok: false, error: "image-paste-failed" };
  }

  // Messenger renders client-side, so what we need can appear after the tab reports "complete".
  async function poll(find, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = find();
      if (found || Date.now() >= deadline) return found;
      await wait(250);
    }
  }

  function findComposer() {
    const editors = [...document.querySelectorAll('[contenteditable="true"][role="textbox"]')].filter(visible);
    // Real Messenger's composer aria-label is "Viết cho <tên>" / "Write to <name>", not "nhắn tin"/"message".
    return editors.find((element) => /nhắn tin|message|reply|viết cho|write to/i.test(element.getAttribute("aria-label") || "")) || editors.at(-1);
  }

  // The notice Messenger shows in place of the composer when a contact cannot be messaged. The exact markup is not
  // confirmed live, so it is only looked for once the composer is known to be missing, and never in the chat list.
  function hasUnavailableNotice() {
    return [...document.querySelectorAll("span,div")].some((element) => !element.closest('[role="grid"]') && element.textContent.length < 200
      && /^\s*(người (dùng )?này|this (person|user|account))\b.*(không|n['’]t|not).*(nhận|receiv).*(tin nhắn|message)/i.test(element.textContent) && visible(element));
  }

  // Messenger's composer is a Lexical editor: it reverts text put in the DOM by execCommand or synthetic input/paste
  // events, and only its own setEditorState works (confirmed live). That lives on composer.__lexicalEditor, a page-world
  // property this isolated-world script cannot see, and facebook.com's CSP can refuse an injected <script>, so the
  // service worker does it with chrome.scripting in the MAIN world. Other composers take the execCommand path.
  async function insertComposerText(composer, text) {
    if (composer.dataset.lexicalEditor === "true") {
      const marker = crypto.randomUUID();
      composer.setAttribute("data-banana-composer", marker);
      try { await chrome.runtime.sendMessage({ type: "MESSENGER_INSERT_TEXT", marker, text }); }
      finally { composer.removeAttribute("data-banana-composer"); }
      return;
    }
    composer.textContent = "";
    if (text) document.execCommand("insertText", false, text);
    composer.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  }

  // Whole-label match: Messenger also has "Gửi lượt thích" (sends a like), "Gửi nhãn dán"... buttons.
  function findSendButton() {
    return [...document.querySelectorAll('button,[role="button"]')].filter(visible)
      .find((element) => /^(gửi|send|nhấn enter để gửi|press enter to send)$/i.test((element.getAttribute("aria-label") || element.innerText || "").trim()));
  }

  function pressEnter(composer) {
    composer.focus();
    const init = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
    composer.dispatchEvent(new KeyboardEvent("keydown", init));
    composer.dispatchEvent(new KeyboardEvent("keyup", init));
  }

  // text may be empty when an image is attached. accountName is checked whenever the caller passes one (bulk send does).
  // Any error other than "send-uncertain" means Send was never clicked.
  async function sendMessage(messageText, conversationId, image, accountName) {
    const text = String(messageText || "").trim();
    if (!text && !image) return { ok: false, error: "empty-message" };
    const wrongConversation = () => conversationId && location.pathname.replace(/\/$/, "") !== "/messages/t/" + conversationId;
    if (wrongConversation()) return { ok: false, error: "conversation-mismatch" };
    const composer = await poll(findComposer);
    if (accountName !== undefined && !accountMatches(accountName)) return { ok: false, error: "account-mismatch" };
    if (!composer) return { ok: false, error: hasUnavailableNotice() ? "recipient-unavailable" : "composer-not-found" };
    composer.focus();
    await insertComposerText(composer, text);
    // Lexical's own DOM paint can lag its setEditorState call, so recheck briefly rather than reading innerText
    // exactly once right after calling it.
    const entered = await poll(() => composer.innerText.trim() === text, 2000);
    if (!entered) return { ok: false, error: "message-entry-failed" };
    await wait(120);
    if (image) {
      const attached = await attachImage(composer, image);
      if (!attached.ok) return attached;
    }
    // Fixed settle time before clicking, whether or not there's an image: gives Messenger's own UI (text entry,
    // image upload preview) time to catch up before Send is clicked.
    await wait(3000);
    const send = await poll(findSendButton, 2000);
    // The waits above are long enough for the tab to have moved to another conversation.
    if (wrongConversation()) return { ok: false, error: "conversation-mismatch" };
    if (!navigator.onLine) return { ok: false, error: "offline" };
    // Fire-and-forget, sent before the click (or Enter): if the tab dies right after clicking (channel lost, sendMessage's
    // promise rejects with no response), this marker is the only evidence the dashboard has that Send was actually
    // clicked, since scanner.js's own return value never arrives in that case.
    chrome.runtime.sendMessage({ type: "MESSENGER_SEND_CLICKED", conversationId }).catch(() => {});
    // One or the other, never both: a second attempt could send the message twice.
    if (send) send.click();
    else pressEnter(findComposer() || composer);
    // Best effort, not proof of delivery: Messenger's real "message sent" signal is not known from this codebase, so
    // wait a minimum settle time and then for the composer to be empty again. An image leaves no trace in the composer
    // text, so it only gets a longer settle time for the upload; tune these against the live site.
    await wait(image ? 3000 : 1000);
    const cleared = await poll(() => { const current = findComposer(); return current && !current.innerText.trim(); });
    return cleared ? { ok: true } : { ok: false, error: "send-uncertain" };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!["SCAN_MESSENGER", "STOP_MESSENGER_SCAN", "SEND_MESSENGER_MESSAGE"].includes(message.type)) return;
    if (!BananaSiteAccess.isAllowed()) {
      sendResponse({ ok: false, error: "site-permission-required" });
      return;
    }
    if (message.type === "SCAN_MESSENGER") {
      // The automatic scan (Messenger reloaded or changed URL) never interrupts a running scan; a manual scan stops a
      // running one, which still saves its batches.
      if (currentScan && message.auto) {
        sendResponse({ ok: false, error: "scan-running" });
        return;
      }
      if (currentScan) stopRequested = true;
      const previous = currentScan || Promise.resolve();
      const run = previous.catch(() => {}).then(() => scan(message.accountName, message.maxContacts || 0));
      currentScan = run;
      run.catch(() => {}).then(() => { if (currentScan === run) currentScan = null; });
      run.then(sendResponse).catch(() => sendResponse({ ok: false, error: "scan-failed" }));
      return true;
    }
    if (message.type === "STOP_MESSENGER_SCAN") {
      stopRequested = true;
      sendResponse({ ok: true });
      return;
    }
    if (message.type === "SEND_MESSENGER_MESSAGE") {
      sendMessage(message.text, message.conversationId, message.imageBase64 ? { base64: message.imageBase64, mime: message.imageMime } : null, message.accountName)
        .then(sendResponse).catch(() => sendResponse({ ok: false, error: "send-failed" }));
      return true;
    }
  });
})();
