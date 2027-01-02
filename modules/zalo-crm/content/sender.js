(() => {
  // Loaded on every authorised page but inert until the Zalo CRM dashboard asks a chat.zalo.me tab to find and message a number.
  // Selectors were confirmed on live Zalo Web on 2026-12-28, including a real send with an image, except the refusal/limit notices.
  if (globalThis.__bananaZaloSenderInstalled || location.hostname !== "chat.zalo.me") return;
  globalThis.__bananaZaloSenderInstalled = true;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clean = (value) => String(value || "").normalize("NFC").replace(/\s+/g, " ").trim();
  const digits = (value) => String(value || "").replace(/\D/g, "").replace(/^84(?=\d{9}$)/, "0");

  const REFUSED = /không (muốn |thể )?nhận (được )?tin nhắn|chặn (không )?(nhận )?tin nhắn|(chưa|không) thể gửi tin nhắn|chỉ nhận tin nhắn từ bạn bè/i;
  const LIMITED = /quá (nhiều|số) lần|vượt quá|đạt giới hạn|bị (tạm )?(hạn chế|giới hạn|khoá|khóa)|thử lại sau/i;

  function visible(element) {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden";
  }

  async function poll(find, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = find();
      if (found || Date.now() >= deadline) return found;
      await wait(200);
    }
  }

  // The tab title is "Zalo - <name>", with an unread count in front at times.
  const signedInName = () => clean(document.title.match(/Zalo\s*-\s*(.+)$/)?.[1]);
  const searchBox = () => document.querySelector("#contact-search-input");
  // Zalo replaces this element after a paste: always look it up again, never keep it.
  const composer = () => [document.querySelector("#richInput")].find((element) => element && visible(element));
  const composerText = () => composer()?.innerText.trim() || "";
  // Who the open conversation is with. It stays on the previous person when a search finds nobody.
  const openUid = () => document.querySelector("#header #ava_chat_box_view [data-ava-uid]")?.dataset.avaUid;
  const sendButton = () => [...document.querySelectorAll('.send-msg-btn,[data-translate-title="STR_SEND"]')].find(visible);

  function findResult(phone) {
    const row = [...document.querySelectorAll('[id^="friend-item-"]')].find((item) => visible(item) &&
      [...item.querySelectorAll(".txt-highlight")].some((element) => digits(TampleOverlay.pageText(element)) === digits(phone)));
    const uid = row?.id.slice("friend-item-".length);
    return uid ? { row, uid, name: clean(TampleOverlay.pageText(row.querySelector(".conv-item-title__name") || row)), avatar: row.querySelector("img[data-ava-uid]")?.src || "" } : null;
  }
  const notFoundNotice = () => [...document.querySelectorAll('[data-translate-inner="STR_UNVALID_SEARCH_NUM_PHONE"]')].find(visible)
    || notices().find((text) => /chưa đăng ký tài khoản|không cho phép tìm kiếm/i.test(text));

  // Short texts Zalo itself shows: never what people wrote, in messages, the chat list or the composer.
  function notices() {
    return [...document.querySelectorAll("span,div,p")].filter((element) => element.textContent.length < 200
      && [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim())
      && !element.closest('.chat-message,.conv-item,[id^="friend-item-"],#richInput,#header') && visible(element)).map((element) => clean(element.textContent));
  }

  // Message ids end in a millisecond timestamp, so a higher one than before is a message that was not there.
  const messageTime = (element) => Number(element.id.match(/(\d+)$/)?.[1]) || 0;
  const newestMessage = () => Math.max(0, ...[...document.querySelectorAll(".chat-message[id]")].map(messageTime));
  const sentAfter = (time) => [...document.querySelectorAll(".chat-message.me[id]")].some((element) => messageTime(element) > time);

  function setSearch(value) {
    const input = searchBox();
    input.focus();
    input.click();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  async function findPhone({ phone, accountName, searchMs }) {
    if (!await poll(() => searchBox() && signedInName(), 15000)) return { ok: false, error: "zalo-not-ready" };
    if (signedInName().toLocaleLowerCase("vi") !== clean(accountName).toLocaleLowerCase("vi")) return { ok: false, error: "zalo-account-mismatch" };
    // The previous number's "not found" notice must be gone first, or it would be taken for this number's answer.
    setSearch("");
    if (!await poll(() => !notFoundNotice() && !findResult(phone), 3000)) return { ok: false, error: "zalo-search-failed" };
    const before = new Set(notices());
    const limited = () => notices().some((text) => LIMITED.test(text) && !before.has(text));
    setSearch(phone);
    await poll(() => findResult(phone) || notFoundNotice() || limited(), searchMs);
    if (limited()) return { ok: false, error: "zalo-limited" };
    if (!findResult(phone) && notFoundNotice()) {
      await wait(1000); // a result can still replace the notice
      if (!findResult(phone)) return { ok: false, error: limited() ? "zalo-limited" : "zalo-not-found" };
    }
    const result = findResult(phone);
    if (!result?.name) return { ok: false, error: "zalo-search-failed" };
    return { ok: true, uid: result.uid, name: result.name, avatar: result.avatar };
  }

  function caretToEnd() {
    const line = [...composer().children].at(-1) || composer();
    composer().focus();
    const range = document.createRange();
    range.selectNodeContents(line);
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    return line;
  }

  function paste(fill) {
    const clipboardData = new DataTransfer();
    fill(clipboardData);
    caretToEnd().dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true, composed: true }));
  }

  function clearComposer() {
    if (!composer()) return;
    composer().focus();
    getSelection().selectAllChildren(composer());
    document.execCommand("delete");
  }

  function fileFromBase64({ base64, mime }) {
    return new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], "image." + (mime.split("/")[1] || "png"), { type: mime });
  }

  // Any error other than "send-uncertain" means nothing went out.
  async function sendTo({ uid, phone, text, image, sendMs }) {
    const result = findResult(phone);
    if (result?.uid !== uid) return { ok: false, error: "zalo-search-failed" };
    result.row.click();
    const refused = () => notices().some((notice) => REFUSED.test(notice));
    const rightChat = () => openUid() === uid;
    if (!await poll(rightChat, 10000)) return { ok: false, error: "zalo-wrong-chat" };
    await poll(composer, 10000);
    if (!composer()) return { ok: false, error: refused() ? "recipient-unavailable" : "composer-not-found" };
    await wait(500); // the conversation's history and any draft are still arriving
    if (refused()) return { ok: false, error: "recipient-unavailable" };
    if (composerText()) return { ok: false, error: "zalo-draft" }; // never send, or erase, what the user was writing

    const start = newestMessage();
    // An image may leave as soon as it is pasted, so a failure after that is never reported as "nothing sent".
    const fail = (error) => {
      if (rightChat()) clearComposer();
      return { ok: false, error: sentAfter(start) ? "send-uncertain" : error };
    };
    if (text) {
      paste((data) => data.setData("text/plain", text));
      const compact = (value) => value.replace(/\s+/g, "");
      if (!await poll(() => compact(composerText()) === compact(text), 3000)) return fail("message-entry-failed");
    }
    if (image) {
      const previews = () => document.querySelectorAll('img[src^="blob:"],img[src^="data:"],[style*="blob:"]').length;
      const previewsBefore = previews();
      paste((data) => data.items.add(fileFromBase64(image)));
      if (!await poll(() => previews() > previewsBefore || sentAfter(start), 8000)) return fail("image-paste-failed");
    }
    await wait(sendMs);
    if (!rightChat()) return { ok: false, error: sentAfter(start) ? "send-uncertain" : "zalo-wrong-chat" };
    const button = await poll(sendButton, 2000);
    if (!button) {
      if (!text && sentAfter(start)) return { ok: true }; // the image was sent by the paste itself
      return fail("send-button-not-found");
    }
    if (!navigator.onLine) return fail("offline");
    const before = newestMessage();
    const noticesBefore = new Set(notices());
    const limited = () => notices().some((notice) => LIMITED.test(notice) && !noticesBefore.has(notice));
    // If the tab dies right after the click, this is the only evidence the dashboard has that Send was clicked.
    chrome.runtime.sendMessage({ type: "ZALO_SEND_CLICKED", uid }).catch(() => {});
    button.click();
    await poll(() => (sentAfter(before) && !composerText()) || refused() || limited(), 10000);
    await wait(1500); // a refusal shows up after the message does
    if (limited()) return { ok: false, error: "zalo-limited" };
    if (refused()) return { ok: false, error: "recipient-unavailable" };
    return sentAfter(before) && !composerText() ? { ok: true } : { ok: false, error: "send-uncertain" };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const action = { ZALO_FIND_PHONE: findPhone, ZALO_SEND: sendTo }[message.type];
    if (!action) return;
    if (!BananaSiteAccess.isAllowed()) {
      sendResponse({ ok: false, error: "site-permission-required" });
      return;
    }
    action(message).then(sendResponse).catch(() => sendResponse({ ok: false, error: message.type === "ZALO_SEND" ? "send-uncertain" : "zalo-search-failed" }));
    return true;
  });
})();
