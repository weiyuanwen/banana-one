(() => {
  // "Schedule" in Messenger Sales and Zalo Sales: a saved message that is sent every day between two times, or only today
  // until midnight when no end time is set. The service worker calls tick() every minute and makes sure the page is open;
  // the page does the sending, through the same run() as its Send button.
  const ALARM = "banana.schedule";
  const PAGES = { messenger: "modules/messenger-crm/dashboard/dashboard.html", zalo: "modules/zalo-crm/dashboard/dashboard.html" };
  const keyOf = (name) => "banana.schedule." + name; // { start, end, day, options }
  const doneKey = (name) => "banana.scheduleDone." + name; // the day whose sending is over
  const heldKey = (name) => "banana.unrecorded." + name; // { contact id: message key }
  const read = async (key) => (await chrome.storage.local.get(key))[key];
  const dayOf = (date) => date.toLocaleDateString("en-CA");
  const at = (date, time) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), ...time.split(":").map(Number)).getTime();

  const validTimes = (start, end) => !end || end === "00:00" || end > start;
  // When today's sending has to end, or 0 when nothing is to be sent now.
  function dueUntil({ start, end, day }, doneDay, now = new Date()) {
    if (doneDay === dayOf(now) || (!end && day !== dayOf(now))) return 0;
    const close = at(now, !end || end === "00:00" ? "24:00" : end);
    return now >= at(now, start) && now < close ? close : 0;
  }

  async function get(name) {
    const schedule = await read(keyOf(name));
    if (!schedule || schedule.end || schedule.day === dayOf(new Date())) return schedule;
    await remove(name); // it was for one day only, and that day is over
  }
  async function save(name, { start, end, options }) {
    await chrome.storage.local.set({ [keyOf(name)]: { start, end, day: dayOf(new Date()), options } });
    await chrome.storage.local.remove(doneKey(name));
    await chrome.storage.session.remove(pageKey(name));
    await chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  }
  const remove = (name) => chrome.storage.local.remove([keyOf(name), doneKey(name)]);

  // The page is opened at most once for a day's sending, and never next to one that is or was open: closing it stops the
  // sending. Kept until Chrome closes: { opened: day, missingSince: time }.
  const pageKey = (name) => "banana.schedulePage." + name;
  const markOpened = (name) => chrome.storage.session.set({ [pageKey(name)]: { opened: dayOf(new Date()) } });
  async function mayOpen(name) {
    const { opened, missingSince } = (await chrome.storage.session.get(pageKey(name)))[pageKey(name)] || {};
    if (opened === dayOf(new Date())) return false;
    // Missing at two checks: when Chrome has just started, the tabs of the last session are not back yet.
    if (missingSince) return Date.now() - missingSince > 45000;
    await chrome.storage.session.set({ [pageKey(name)]: { missingSince: Date.now() } });
    return false;
  }

  // One page per channel, wherever the second comes from (this schedule, "Restore pages", a bookmark): the first holds a lock
  // for as long as it is open, and a later one closes itself. So a page that is sending is never the one that closes.
  const own = Object.entries(PAGES).find(([, page]) => location.pathname === "/" + page);
  const onlyPage = own && new Promise((resolve) => {
    // Waits a little: after a reload, the page's own old lock can take a moment to go.
    navigator.locks.request("banana.page." + own[0], { signal: AbortSignal.timeout(2000) }, () => { resolve(true); return new Promise(() => {}); })
      .catch(() => { resolve(false); void closeExtra(); });
  });
  async function closeExtra() {
    const tab = await chrome.tabs.getCurrent();
    const other = (await chrome.tabs.query({ url: chrome.runtime.getURL(own[1]) })).find(({ id }) => id !== tab.id);
    if (tab.active && other) await chrome.tabs.update(other.id, { active: true });
    await chrome.tabs.remove(tab.id);
  }

  // ---- Service worker ----
  // One at a time: two checks at once would both find no page and open two.
  const tick = () => navigator.locks.request("banana.scheduleTick", runTick);
  async function runTick() {
    let active = false;
    for (const [name, page] of Object.entries(PAGES)) {
      const schedule = await get(name);
      if (!schedule) continue;
      active = true;
      if (!dueUntil(schedule, await read(doneKey(name)))) continue;
      const url = chrome.runtime.getURL(page);
      const [tab] = await chrome.tabs.query({ url });
      if (!tab) {
        if (!await mayOpen(name)) continue;
        await markOpened(name);
        await chrome.tabs.create({ url }).catch(() => chrome.windows.create({ url })); // Chrome can run without a window
        continue;
      }
      await markOpened(name);
      if (tab.discarded || tab.frozen) await chrome.tabs.update(tab.id, { active: true }); // wakes it up
      else await chrome.runtime.sendMessage({ type: "SCHEDULE_DUE", name }).catch(() => {});
    }
    if (!active) await chrome.alarms.clear(ALARM);
    else if (!await chrome.alarms.get(ALARM)) await chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  }

  // ---- Sending ----
  // A send needs its tab on screen, so Messenger and Zalo take turns, one contact at a time. Resolves with the function that ends the turn.
  const takeTurn = () => new Promise((resolve) => {
    void navigator.locks.request("banana.send", () => new Promise((endTurn) => resolve(endTurn)));
  });
  // Held from just before a send until its result is in the CRM. Whoever is still held after a crash or a failed save may
  // have the message already: a scheduled run, which nobody is watching, leaves them out.
  const held = async (name) => await read(heldKey(name)) || {};
  const hold = async (name, id, key) => chrome.storage.local.set({ [heldKey(name)]: { ...await held(name), [id]: key } });
  async function release(name, id) {
    const { [id]: _, ...rest } = await held(name);
    await chrome.storage.local.set({ [heldKey(name)]: rest });
  }

  // ---- The form on both pages ----
  // compose(): what to save, or nothing after telling the user what is missing. run(options): true when the day's sending is over.
  async function bind({ name, compose, run, describe }) {
    const { t } = BananaI18n;
    const $ = (id) => document.getElementById("schedule-" + id);
    const say = (message, kind = "") => {
      $("status").textContent = message;
      $("status").className = "status " + kind;
      if (kind) BananaForm.toast(message, kind);
    };
    async function render() {
      const schedule = await get(name);
      $("off").hidden = $("summary").hidden = !schedule;
      if (!schedule) return;
      const { start, end, options } = schedule;
      $("summary").textContent = [
        t(end ? "crm.schedule.daily" : "crm.schedule.today", { start, end }),
        describe(options),
        [options.text, options.image && t("crm.bulk.withImage")].filter(Boolean).join(" "),
        await read(doneKey(name)) === dayOf(new Date()) && t("crm.schedule.doneToday")
      ].filter(Boolean).join("\n");
    }
    async function check() {
      const schedule = await get(name);
      const until = schedule && dueUntil(schedule, await read(doneKey(name)));
      if (!until) return render();
      await markOpened(name);
      const day = dayOf(new Date()); // the run can end after midnight
      if (await run({ ...schedule.options, until })) {
        if (schedule.end) await chrome.storage.local.set({ [doneKey(name)]: day });
        else await remove(name);
      }
      await render();
    }
    $("save").addEventListener("click", async () => {
      const [start, end] = [$("start").value, $("end").value];
      if (!start) { say(BananaForm.missing([$("start")]), "error"); return; }
      if (!validTimes(start, end)) { BananaForm.markInvalid($("end")); say(t("crm.schedule.badEnd"), "error"); return; }
      const options = await compose();
      if (!options) return;
      try { await save(name, { start, end, options }); }
      catch { say(t("crm.schedule.saveFailed"), "error"); return; }
      say(t("crm.schedule.saved"), "success");
      await render();
      await check();
    });
    $("off").addEventListener("click", async () => {
      await remove(name);
      say(t("crm.schedule.turnedOff"), "success");
      await render();
    });
    chrome.runtime.onMessage.addListener((message) => { if (message.type === "SCHEDULE_DUE" && message.name === name) void onlyPage.then((only) => only && check()); });
    BananaI18n.onChange(() => { say(""); void render(); });
    void get(name).then((schedule) => {
      if (!schedule) return;
      Object.assign($("start"), { value: schedule.start });
      Object.assign($("end"), { value: schedule.end });
      $("form").open = true;
    });
    return await onlyPage && check();
  }

  globalThis.BananaSchedule = { ALARM, dueUntil, validTimes, tick, takeTurn, held, hold, release, bind };
})();
