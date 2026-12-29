// Zalo CRM page: past customers from the CRM backend, one composed message, and a run that finds each phone number on
// one Zalo Web tab (content/sender.js), saves the Zalo name and avatar, sends, and records the result.
const ZALO_URL = "https://chat.zalo.me/";
const PER_PAGE = 20;
const { t } = BananaI18n;
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const form = $("settings-form");

// Zalo has no way to message this customer: saved as blocked, and not listed again.
const BLOCKED_ERRORS = ["zalo-not-found", "recipient-unavailable", "composer-not-found"];
// The sending account or this browser is the problem: every other customer would fail the same way.
const HALT_ERRORS = ["zalo-limited", "zalo-not-ready", "zalo-account-mismatch", "zalo-permission", "site-permission-required"];

let settings = { accountName: "", dailyLimit: 0, delayMin: 0, delayMax: 0 }; // until loadSettings() has read the saved ones
let customers = [];
let page = 1;
let lastPage = 1;
let total = 0;
let sentToday = 0;
let running = false;
let stopRequested = false;
let reportShown = false; // a run's failure report must not be replaced by a list error
let loadId = 0;
let searchTimer;
const selected = new Map(); // customer_id -> customer, kept across pages

function status(message, kind = "") {
  $("bulk-status").textContent = message;
  $("bulk-status").className = "status " + kind;
  if (kind) BananaForm.toast(message, kind);
}

function errorText(error) {
  const code = error?.message || "";
  if (code === "api-network" && !navigator.onLine) return t("crm.err.offline");
  if (code === "not-configured") return t("zalo.notReady");
  if (code === "site-permission-required") return t("crm.err.zalo-permission");
  if (code === "recipient-unavailable") return t("zalo.refused");
  if (code === "api-401") return t("crm.err.api401");
  if (code === "api-503") return t("crm.err.api503");
  if (code.startsWith("api-")) return t("crm.err.api");
  const text = t("crm.err." + code);
  return text === "crm.err." + code ? code || t("crm.err.generic") : text;
}

// ---- Settings ----
const missingSettings = () => BananaForm.missing(["accountName", "apiBase", "token"].map((name) => form.elements[name]));
async function loadSettings() {
  const [zalo, crm] = [await BananaZaloSettings.get(), await BananaMessengerSettings.get()];
  settings = { ...zalo, apiBase: crm.apiBase, token: crm.token };
  for (const [name, value] of Object.entries(settings)) form.elements[name].value = value;
  for (const [name, [, min, max]] of Object.entries(BananaZaloSettings.LIMITS)) Object.assign(form.elements[name], { min, max });
  sentToday = await BananaZaloSettings.sentToday();
  renderSend();
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const missing = missingSettings();
  if (missing) { status(missing, "error"); return; }
  const values = Object.fromEntries(new FormData(form));
  if (!/^https?:/.test(values.apiBase) || !URL.canParse(values.apiBase)) { BananaForm.markInvalid(form.elements.apiBase); status(t("crm.err.invalidApi"), "error"); return; }
  // The Messenger CRM's own profile name is not this page's to change.
  await BananaMessengerSettings.save({ ...await BananaMessengerSettings.get(), apiBase: values.apiBase, token: values.token });
  await BananaZaloSettings.save(values);
  await loadSettings();
  if (await loadCustomers(1)) status(t("zalo.saved"), "success");
});

// ---- Message ----
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ url: reader.result, base64: reader.result.split(",")[1], mime: file.type });
    reader.onerror = () => reject(new Error("image"));
    reader.readAsDataURL(file);
  });
}
async function composed() {
  const file = $("message-image").files[0];
  const text = $("message-text").value.trim();
  const image = file ? await readImage(file) : null;
  let key;
  if (text || image) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([text, image?.base64 || ""])));
    key = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return { text, image: image && { base64: image.base64, mime: image.mime }, key };
}
async function renderPreview() {
  const file = $("message-image").files[0];
  $("preview-text").textContent = $("message-text").value;
  $("preview-text").hidden = !$("message-text").value.trim();
  $("preview-empty").hidden = !!file || !$("preview-text").hidden;
  $("image-name").textContent = file?.name || "";
  $("remove-image").hidden = !file;
  $("bulk-preview-image").hidden = !file;
  if (file) $("bulk-preview-image").src = (await readImage(file).catch(() => ({ url: "" }))).url;
}

// ---- Customers ----
// The list on screen and the run that sends to its first customers use the same filters.
const filters = () => ({ weeks: $("period").value, search: $("search").value.trim() });
const emptyText = () => t($("search").value.trim() ? "crm.bulk.notFound" : "zalo.empty");
async function loadCustomers(wanted) {
  clearTimeout(searchTimer);
  const id = ++loadId;
  try {
    const result = await BananaZaloApi.list(settings, { page: wanted, perPage: PER_PAGE, messageKey: (await composed()).key, ...filters() });
    if (id !== loadId) return false; // a newer request owns the list
    customers = result.data;
    page = result.current_page;
    lastPage = Math.max(1, result.last_page);
    total = result.total;
    renderCustomers();
    return true;
  } catch (error) {
    if (id === loadId && !reportShown) status(errorText(error), "error");
    return false;
  }
}
// While a run is on, the table shows the run's own queue: the page of the customer at index, without those already sent to
// or blocked, so the next customer moves up. Pages are cut from the whole queue, so nobody jumps between pages.
const runGone = new Set(); // customer_ids that left the list
const runFailed = new Set(); // not sent, still in the list
let sendingId = null;
function showRunAt(queue, index) {
  loadId++; // a list still loading must not replace the queue
  sendingId = queue[index].customer_id;
  page = Math.floor(index / PER_PAGE) + 1;
  lastPage = Math.ceil(queue.length / PER_PAGE);
  customers = queue.slice((page - 1) * PER_PAGE, page * PER_PAGE).filter((customer) => !runGone.has(customer.customer_id));
  renderCustomers();
}
function removeCustomer(id) {
  selected.delete(id);
  runGone.add(id);
  total = Math.max(0, total - 1);
}
function renderCustomers() {
  $("customer-count").textContent = String(total);
  $("pager").hidden = lastPage <= 1;
  $("page-info").textContent = t("crm.page", { page, last: lastPage });
  $("prev-page").disabled = running || page <= 1;
  $("next-page").disabled = running || page >= lastPage;
  $("customers").replaceChildren(...customers.map((customer) => {
    const row = document.createElement("tr");
    const box = Object.assign(document.createElement("input"), { type: "checkbox", value: customer.customer_id });
    box.setAttribute("aria-label", customer.name);
    const cells = [box, customer.name + (customer.zalo_name ? ` (Zalo: ${customer.zalo_name})` : ""), customer.phone,
      customer.last_delivery_date ? customer.last_delivery_date.split("-").reverse().join("/") : "—"].map((content, index) => {
      const cell = document.createElement("td");
      cell.className = ["", "contact-name", "id-cell", "id-cell"][index];
      cell.append(content);
      return cell;
    });
    if (running) {
      row.classList.toggle("sending-now", customer.customer_id === sendingId);
      if (runFailed.has(customer.customer_id)) cells[1].append(Object.assign(document.createElement("small"), { className: "run-mark", textContent: t("crm.bulk.markFailed") }));
    }
    row.append(...cells);
    return row;
  }));
  if (!customers.length) {
    const cell = Object.assign(document.createElement("td"), { colSpan: 4, textContent: emptyText() });
    const row = Object.assign(document.createElement("tr"), { className: "empty" });
    row.append(cell);
    $("customers").append(row);
  }
  renderSend();
}
const boxes = () => [...$("customers").querySelectorAll("input")];
function select(box, on) {
  const id = Number(box.value);
  if (on) selected.set(id, customers.find((customer) => customer.customer_id === id));
  else selected.delete(id);
}
function renderSend() {
  for (const box of boxes()) Object.assign(box, { checked: selected.has(Number(box.value)), disabled: running });
  const ticked = boxes().filter((box) => box.checked).length;
  Object.assign($("select-all"), { checked: ticked > 0 && ticked === boxes().length, indeterminate: ticked > 0 && ticked < boxes().length, disabled: running || !boxes().length });
  $("selected-info").textContent = selected.size ? t("crm.bulk.selected", { count: selected.size }) : "";
  $("clear-selection").hidden = running || !selected.size;
  $("count-field").hidden = selected.size > 0;
  $("target").hidden = !selected.size;
  $("target").textContent = t("crm.bulk.targetSelected", { count: selected.size });
  $("account-shown").textContent = settings.accountName || t("crm.bulk.noAccount");
  $("today").textContent = t("zalo.today", { count: sentToday, limit: settings.dailyLimit });
  $("pause-hint").textContent = t("zalo.pauseHint", { min: settings.delayMin, max: settings.delayMax });
  $("bulk-send-button").textContent = targetCount() ? t("crm.bulk.sendCount", { count: targetCount() }) : t("crm.bulk.send");
  $("bulk-send-button").disabled = $("load-button").disabled = $("save-settings").disabled = running;
  $("bulk-form").hidden = running;
  $("bulk-progress").hidden = !running;
}
const leftToday = () => Math.max(0, settings.dailyLimit - sentToday);
const wantedCount = () => selected.size || Math.min(total, Math.max(1, Math.floor(Number($("recipient-count").value)) || 1));
const targetCount = () => Math.min(wantedCount(), leftToday());

// The first customers of the list, fetched in full before sending starts: the list shrinks while a run is on.
async function fetchFirst(count, key, listFilters) {
  const found = new Map();
  for (let next = 1; found.size < count; next++) {
    const result = await BananaZaloApi.list(settings, { page: next, perPage: 100, messageKey: key, ...listFilters });
    for (const customer of result.data) found.set(customer.customer_id, customer);
    if (next >= result.last_page) break;
  }
  return [...found.values()].slice(0, count);
}

// ---- The Zalo tab ----
// Zalo Web is meant to be open once per account, so an open tab is used as it is; only a tab opened here is closed after.
async function openZalo() {
  const [existing] = await chrome.tabs.query({ url: ZALO_URL + "*" });
  const tab = existing || await chrome.tabs.create({ url: ZALO_URL, active: true });
  await chrome.tabs.update(tab.id, { active: true });
  await loaded(tab.id);
  return { id: tab.id, created: !existing };
}
async function loaded(tabId) {
  for (let i = 0; i < 100; i++) {
    const now = await chrome.tabs.get(tabId);
    if (now.status === "complete" && now.url?.startsWith("https:")) break;
    await wait(200);
  }
}
async function prepareZalo(tabId) {
  const { url } = await chrome.tabs.get(tabId);
  if (!url?.startsWith(ZALO_URL)) throw new Error("zalo-not-ready"); // signed out: Zalo moves the tab to its login page
  if (!await BananaSites.contains(BananaSites.siteForUrl(url))) throw new Error("zalo-permission");
  const ping = await chrome.tabs.sendMessage(tabId, { type: "BANANA_PING" }).catch(() => null);
  if (ping?.ok) return;
  const inject = () => chrome.scripting.executeScript({ target: { tabId }, files: BananaSites.FILES });
  try { await inject(); }
  catch { // Chrome's own "no internet" page is in the tab: load Zalo again
    await chrome.tabs.reload(tabId);
    await wait(500);
    await loaded(tabId);
    if (!(await chrome.tabs.sendMessage(tabId, { type: "BANANA_PING" }).catch(() => null))?.ok) await inject();
  }
}
let sendClicked = false;
chrome.runtime.onMessage.addListener((message) => { if (message.type === "ZALO_SEND_CLICKED") sendClicked = true; });

// ---- The run ----
let deadline = Infinity; // the end time of a scheduled run
const ended = () => stopRequested || Date.now() >= deadline;
// until: a scheduled run, which goes through the whole list (only: just these ids of it) up to that time. It resolves to
// true when the day's sending is over, and to nothing when it did not get to start and is to be tried again.
function run(options) {
  if (running) return Promise.resolve();
  // The same page open twice must not send twice.
  return navigator.locks.request("banana.run.zalo", { ifAvailable: true }, (lock) => {
    if (lock) return runLocked(options);
    if (!options.until) status(t("crm.bulk.busy"), "error");
  });
}
async function runLocked({ text, image, key, contacts = [], count, listFilters, until, only }) {
  if (running) return;
  running = true;
  deadline = until || Infinity;
  runGone.clear();
  runFailed.clear();
  stopRequested = reportShown = false;
  $("stop-button").disabled = false;
  renderSend();
  const failures = [];
  let sent = 0;
  let queue = [];
  let zalo = null;
  let halted = false; // leaves the Zalo tab open for the operator to see why
  let unmarked = null; // the customer whose message went out but is not recorded yet
  const ownTab = await chrome.tabs.getCurrent();
  const fail = (message) => { failures.push(message); status(message); };
  const progress = (done) => {
    $("progress-count").textContent = t("crm.bulk.progress", { done, total: queue.length });
    Object.assign($("bulk-progress-bar"), { max: queue.length || 1, value: done });
    $("bulk-progress-result").textContent = t("crm.bulk.progressResult", { sent, failed: failures.length });
  };
  const report = (message, kind) => {
    reportShown = kind === "error" || failures.length > 0;
    status(failures.length ? message + " " + t("crm.bulk.doneWithErrors", { count: failures.length, list: failures.join(" • ") }) : message, reportShown ? "error" : kind);
  };
  try {
    progress(0);
    sentToday = await BananaZaloSettings.sentToday(); // the page may be open since yesterday
    if (until) {
      const held = await BananaSchedule.held("zalo");
      if (leftToday()) {
        const list = await fetchFirst(Infinity, key, listFilters);
        total = list.length; // the list on screen may be another message's
        queue = list.filter(({ customer_id: id }) => held[id] !== key && (!only || only.includes(id)));
      }
    } else queue = contacts.length ? contacts.filter((customer) => customer.last_sent_message_key !== key) : await fetchFirst(count, key, listFilters);
    for (const customer of contacts) if (!queue.includes(customer)) fail(t("crm.bulk.sameMessage", { name: customer.name }));
    queue = queue.slice(0, leftToday());
    if (!queue.length) { report(t(leftToday() ? "zalo.noneLeft" : "zalo.limitReached", { limit: settings.dailyLimit }), "error"); return true; }
    let inARow = 0;
    let gaveUp = false; // no connection for too long
    const net = BananaNet.addresses(settings.apiBase, ZALO_URL);
    const showOwnTab = async () => { if (ownTab) await chrome.tabs.update(ownTab.id, { active: true }); }; // the countdown and Stop are here
    const waitForNet = (show) => BananaNet.waitOnline(net, { stopped: () => stopRequested, until, onWait: async () => {
      status(t("crm.bulk.offline"));
      if (show) await showOwnTab();
    } });
    for (let index = 0; index < queue.length; index++) {
      const customer = queue[index];
      if (ended()) break;
      const { customer_id: id, name, phone } = customer;
      showRunAt(queue, index);
      progress(index);
      if (!await waitForNet()) { gaveUp = true; break; }
      const endTurn = await BananaSchedule.takeTurn();
      try {
        if (ended()) break; // while waiting for the turn
        let result;
        let thrown = null;
        const started = Date.now();
        sendClicked = false;
        try {
          zalo ||= await openZalo();
          status(t("zalo.sending", { name, phone }));
          await chrome.tabs.update(zalo.id, { active: true }); // a hidden tab is throttled and cannot take a paste
          await prepareZalo(zalo.id);
          result = await chrome.tabs.sendMessage(zalo.id, { type: "ZALO_FIND_PHONE", phone, accountName: settings.accountName, searchMs: settings.searchSeconds * 1000 })
            .catch(() => null) || { ok: false, error: "zalo-search-failed" };
          if (result.ok) {
            // Before sending: if the backend is down, stop while nothing has gone out.
            await BananaNet.save(() => BananaZaloApi.saveProfile(settings, id, { name: result.name, avatar: result.avatar, accountName: settings.accountName }), net, () => false);
            if (ended()) break;
            await BananaSchedule.hold("zalo", id, key);
            result = await chrome.tabs.sendMessage(zalo.id, { type: "ZALO_SEND", uid: result.uid, phone, text, image, sendMs: settings.sendSeconds * 1000 }).catch(() => null);
            if (!result) {
              await wait(200); // the click marker can land just after the tab's channel is gone
              result = { ok: false, error: sendClicked ? "send-uncertain" : "send-channel-lost" };
            }
          }
        } catch (error) {
          thrown = error; // before anything was sent
          result = { ok: false, error: error.message };
        }
        result = await BananaNet.judge(result, started, net, sendClicked);
        if (result.error === "offline") { // not this customer's fault: again once there is a connection
          await BananaSchedule.release("zalo", id);
          await showOwnTab();
          index--;
          continue;
        }
        if (thrown) throw thrown;
        const reason = result.ok ? "" : errorText(new Error(result.error));
        if (result.ok || result.error === "send-uncertain") {
          unmarked = customer;
          const attempt = crypto.randomUUID();
          // Zalo stays open until the connection is back, so it can still deliver what was clicked.
          if (!result.ok && await waitForNet(true)) await wait(BananaNet.SETTLE_MS);
          await BananaNet.save(() => BananaZaloApi.markSent(settings, id, attempt, [text, image && "[Kèm ảnh]"].filter(Boolean).join("\n"), key), net, () => waitForNet(true));
          unmarked = null;
          await BananaSchedule.release("zalo", id);
          await BananaZaloSettings.countSent();
          sentToday = await BananaZaloSettings.sentToday();
          sent++;
          inARow = 0;
          removeCustomer(id);
          if (!result.ok) fail(t("zalo.uncertain", { name }));
        } else if (HALT_ERRORS.includes(result.error)) {
          await BananaSchedule.release("zalo", id);
          throw new Error(result.error);
        } else {
          await BananaSchedule.release("zalo", id);
          inARow++;
          runFailed.add(id);
          if (!BLOCKED_ERRORS.includes(result.error)) fail(t("crm.bulk.skip", { name, error: reason }));
          else {
            try {
              await BananaZaloApi.markBlocked(settings, id, BananaI18n.vi(result.error === "recipient-unavailable" ? "zalo.refused" : "crm.err." + result.error));
              removeCustomer(id);
              fail(t("crm.markedBlocked", { name, error: reason }));
            } catch (error) {
              fail(t("crm.markBlockedFailed", { name, error: reason, saveError: errorText(error) }));
            }
          }
          if (inARow >= settings.stopAfter && index < queue.length - 1) { report(t("zalo.tooManyFailures", { count: inARow }), "error"); return true; }
        }
        progress(index + 1);
        showRunAt(queue, Math.min(index + 1, queue.length - 1)); // the next customer, on its page
        if (ended() || index === queue.length - 1) break;
        await showOwnTab();
      } finally { endTurn(); }
      const pauseEnd = Date.now() + (settings.delayMin + Math.random() * (settings.delayMax - settings.delayMin)) * 1000;
      for (let left; (left = pauseEnd - Date.now()) > 0 && !ended();) {
        $("next").textContent = t("crm.bulk.next", { seconds: Math.ceil(left / 1000) });
        await wait(Math.min(left, 1000));
      }
      $("next").textContent = "";
    }
    if (stopRequested) report(t("crm.bulk.stopped", { sent, total: queue.length }));
    else if (ended()) report(t("crm.schedule.timeUp", { sent, total: queue.length }), "success");
    else if (gaveUp) report(t("crm.bulk.offlineGaveUp", { sent, total: queue.length }), "error");
    else report(t("crm.bulk.done", { sent, total: queue.length }), "success");
    return true;
  } catch (error) {
    halted = true;
    report(unmarked ? t("crm.bulk.haltedAfterSend", { name: unmarked.name, error: errorText(error) }) : t("crm.bulk.halted", { error: errorText(error) }), "error");
    return queue.length > 0; // the list could not be loaded: a scheduled run tries again
  } finally {
    running = false;
    if (zalo) {
      const endTurn = await BananaSchedule.takeTurn();
      if (ownTab) await chrome.tabs.update(ownTab.id, { active: true }).catch(() => {});
      if (zalo.created && !halted) await chrome.tabs.remove(zalo.id).catch(() => {});
      endTurn();
    }
    $("next").textContent = "";
    const shown = reportShown;
    reportShown = true; // a list that cannot be loaded must not replace what the run just reported
    await loadCustomers(1);
    reportShown = shown;
    renderSend();
  }
}

// ---- Wiring ----
let confirmed = null;
// The message on screen, or nothing after saying what is missing.
async function composeRun() {
  if (running) return;
  if (!settings.accountName || !settings.apiBase || !settings.token) {
    $("settings").open = true;
    status(missingSettings() || t("zalo.notReady"), "error"); // filled in but not saved yet
    return;
  }
  let message;
  try { message = await composed(); } catch { status(t("crm.bulk.imageError"), "error"); return; }
  if (!message.key) { BananaForm.markInvalid($("message-text")); status(t("crm.sendEmpty"), "error"); $("message-text").focus(); return; }
  return message;
}
$("bulk-send-button").addEventListener("click", async () => {
  const message = await composeRun();
  if (!message) return;
  reportShown = false;
  sentToday = await BananaZaloSettings.sentToday();
  if (!leftToday()) { status(t("zalo.limitReached", { limit: settings.dailyLimit }), "error"); renderSend(); return; }
  // Who can get this message depends on what was just typed: count from a fresh list.
  if (!selected.size && !await loadCustomers(1)) return;
  const count = targetCount();
  if (!count) { status(emptyText(), "error"); return; }
  status("");
  const seconds = count * (settings.sendSeconds + 6) + (count - 1) * (settings.delayMin + settings.delayMax) / 2;
  const rows = [
    ["crm.bulk.confirmTo", t(selected.size ? "crm.bulk.targetSelected" : "crm.bulk.targetFirst", { count })],
    ["zalo.confirmFrom", settings.accountName],
    ["crm.bulk.messageLabel", [message.text, message.image && t("crm.bulk.withImage")].filter(Boolean).join("\n")],
    ["crm.bulk.confirmTime", t("crm.bulk.minutes", { count: Math.max(1, Math.round(seconds / 60)) })]
  ];
  $("confirm-title").textContent = t("crm.bulk.confirmTitle", { count });
  $("confirm-list").replaceChildren(...rows.flatMap(([key, value]) => [
    Object.assign(document.createElement("dt"), { textContent: t(key) }), Object.assign(document.createElement("dd"), { textContent: value })
  ]));
  confirmed = { ...message, contacts: [...selected.values()], count, listFilters: filters() };
  $("bulk-confirm").returnValue = "";
  $("bulk-confirm").showModal();
});
$("bulk-confirm").addEventListener("close", () => {
  if ($("bulk-confirm").returnValue === "send" && confirmed) void run(confirmed);
  confirmed = null;
});
$("stop-button").addEventListener("click", () => {
  stopRequested = true;
  $("stop-button").disabled = true;
  status(t("crm.bulk.stopping"));
});
$("load-button").addEventListener("click", async () => {
  reportShown = false;
  if (await loadCustomers(1)) status(total ? t("crm.bulk.listLoaded", { count: total }) : emptyText(), total ? "success" : "");
});
$("period").addEventListener("change", () => { selected.clear(); if (!running) void loadCustomers(1); });
// Searching keeps the ticks, so people found one after another can be sent to together.
$("search").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { if (!running) void loadCustomers(1); }, 350);
});
$("prev-page").addEventListener("click", () => loadCustomers(page - 1));
$("next-page").addEventListener("click", () => loadCustomers(page + 1));
$("customers").addEventListener("change", (event) => { select(event.target, event.target.checked); renderSend(); });
$("select-all").addEventListener("change", () => { for (const box of boxes()) select(box, $("select-all").checked); renderSend(); });
$("clear-selection").addEventListener("click", () => { selected.clear(); renderSend(); });
$("recipient-count").addEventListener("input", renderSend);
$("message-text").addEventListener("input", renderPreview);
$("message-image").addEventListener("change", renderPreview);
for (const input of [$("message-text"), $("message-image")]) input.addEventListener("change", () => { if (!running) void loadCustomers(1); });
$("remove-image").addEventListener("click", () => { $("message-image").value = ""; $("message-image").dispatchEvent(new Event("change")); });
// Leaving mid-run can strand a customer between "sent" and "marked sent".
// Chrome only shows the question on a page the user has clicked or typed in, and logs an error for asking on any other.
window.addEventListener("beforeunload", (event) => { if (running && navigator.userActivation.hasBeenActive) { event.preventDefault(); event.returnValue = ""; } });

BananaI18n.bindSwitch();
BananaI18n.onChange(() => { renderCustomers(); if (!running) status(""); });

void loadSettings().then(async () => {
  if (settings.accountName && settings.apiBase && settings.token) await loadCustomers(1);
  else { $("settings").open = true; renderCustomers(); }
  await BananaSchedule.bind({
    name: "zalo",
    run,
    async compose() {
      const message = await composeRun();
      return message && { ...message, listFilters: filters(), only: selected.size ? [...selected.keys()] : null };
    },
    describe: ({ only, listFilters }) => [only ? t("crm.bulk.targetSelected", { count: only.length }) : t("crm.schedule.everyone"),
      listFilters.weeks && $("period").querySelector(`[value="${listFilters.weeks}"]`)?.textContent, listFilters.search && t("crm.schedule.search", { search: listFilters.search })].filter(Boolean).join(" · ")
  });
});
