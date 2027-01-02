import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';

// Zalo CRM against a fixture of Zalo Web (markup copied from the live site on 2026-12-28) and a fake CRM API, in a
// disposable Chrome profile. A pass does not prove the live site still looks like this.
const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const work = mkdtempSync(join(tmpdir(), 'banana-zalo-'));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=chat.zalo.me',
  '-keyout', join(work, 'key.pem'), '-out', join(work, 'cert.pem')], { stdio: 'ignore' });

// Behaviour per phone number; a number not listed here is "not registered". options.* apply to the whole page.
const people = { '0901000001': { uid: '11', name: 'Lan\u00a0Zalo' }, '0901000002': { uid: '22', name: 'Bình' }, '0901000003': { uid: '33', name: 'Chặn', refuses: true },
  '0901000004': { uid: '44', name: 'Kín', noComposer: true }, '0901000005': { uid: '55', name: 'Nháp', draft: 'đang viết dở' }, '0901000006': { uid: '66', name: 'Kẹt', stuck: true } };
let options = {};
const sends = [];
let netDown = false; // Wi-Fi without internet: every connection to Zalo and the CRM is cut
let loads = 0;
const zaloPage = () => `<!doctype html><meta charset="utf-8"><title>${options.account ?? 'Zalo - Shop Test'}</title>
<div class="group-search"><input id="contact-search-input" type="text"></div><div id="results"></div>
<div id="chatViewContainer"><header id="header"><div id="ava_chat_box_view"></div></header><div id="messageViewScroll"></div><div id="foot"></div></div>
<script>
const people = ${JSON.stringify(people)}, limited = ${!!options.limited}, wrongChat = ${!!options.wrongChat}, silent = ${!!options.silent};
let current, timer, image = 0;
const $ = (s) => document.querySelector(s);
$('#contact-search-input').addEventListener('input', (e) => { clearTimeout(timer); const phone = e.target.value;
  if (!phone) { $('#results').innerHTML = ''; return; }
  timer = setTimeout(() => { const p = people[phone];
    if (silent) return;
    $('#results').innerHTML = limited ? '<div><span>Bạn đã tìm kiếm quá số lần cho phép, vui lòng thử lại sau</span></div>'
      : p ? '<div id="friend-item-' + p.uid + '" class="conv-item"><img data-ava-uid="' + p.uid + '" src="https://ava.example/' + p.uid + '.jpg?key=1"><div-16 class="conv-item-title__name"><span class="truncate">' + p.name + '</span></div-16><span class="txt-highlight">' + phone + '</span></div>'
      : '<div><span data-translate-inner="STR_UNVALID_SEARCH_NUM_PHONE">Số điện thoại chưa đăng ký tài khoản hoặc không cho phép tìm kiếm.</span></div>';
    const row = $('#results [id^=friend-item-]'); if (row) row.onclick = () => { if (!wrongChat) open(p); }; }, 400); });
function message(text, me, at) { $('#messageViewScroll').insertAdjacentHTML('beforeend', '<div class="chat-message ' + (me ? 'me' : '') + '" id="bb_msg_id_' + at + '"><span>' + text + '</span></div>'); }
function open(p) { current = p; image = 0; $('#ava_chat_box_view').innerHTML = '<div data-ava-uid="' + p.uid + '">x</div>'; $('#messageViewScroll').innerHTML = '';
  message('mình không nhận tin nhắn quảng cáo đâu nhé, thử lại sau', false, 1700000000000); message('tin cũ', true, 1700000000001); compose(p.noComposer ? null : (p.draft || '')); }
// Like Zalo, the composer element is replaced after a paste, and Send only exists while there is something to send.
function compose(text) { if (text === null) { $('#foot').innerHTML = ''; return; }
  $('#foot').innerHTML = '<div id="richInput" contenteditable="true" style="min-height:20px"></div>' + (image ? '<img class="thumb" width="9" height="9" src="blob:x">' : '') + (text || image ? '<div class="send-msg-btn" title="Gửi" data-translate-title="STR_SEND">G</div>' : '');
  const box = $('#richInput'); for (const line of (text || '').split('\\n')) { const d = document.createElement('div'); d.append(line || document.createElement('br')); box.append(d); }
  box.addEventListener('paste', (e) => { e.preventDefault(); if (!box.contains(getSelection().anchorNode)) return;
    if (e.clipboardData.files.length) { image++; setTimeout(() => compose(read()), 300); } else compose(e.clipboardData.getData('text/plain')); });
  box.addEventListener('input', () => { if (!read()) { image = 0; compose(''); } });
  const send = $('.send-msg-btn'); if (send) send.onclick = () => { const said = read(); fetch('/sent?' + new URLSearchParams({ uid: current.uid, text: said, images: image }));
    if (current.stuck) return; message('gửi', true, Date.now()); image = 0; compose('');
    if (current.refuses) setTimeout(() => $('#foot').insertAdjacentHTML('beforeend', '<div>Người dùng này không muốn nhận tin nhắn từ người lạ.</div>'), 500); }; }
function read() { return [...$('#richInput').children].map((d) => d.textContent).join('\\n').trim(); }
</script>`;
const zalo = createHttpsServer({ key: readFileSync(join(work, 'key.pem')), cert: readFileSync(join(work, 'cert.pem')) }, (req, res) => {
  if (options.dropOnLoad && req.url === '/') { options.dropOnLoad = false; netDown = true; }
  if (netDown) return req.socket.destroy();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.url.startsWith('/sent')) { sends.push({ ...Object.fromEntries(new URL(req.url, 'https://x').searchParams), at: Date.now() }); if (options.dropOnSend) { options.dropOnSend = false; netDown = true; } return res.end(); }
  if (req.url !== '/') { res.statusCode = 404; return res.end(); }
  loads++;
  res.end(zaloPage());
});
await new Promise((done) => zalo.listen(0, '127.0.0.1', done));
const zaloUrl = `https://chat.zalo.me:${zalo.address().port}/`;

// The CRM: customers 1..7 have phones ...01 to ...07 (07 is not on Zalo).
const customers = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ customer_id: id, name: 'Khách ' + id, phone: '090100000' + id, zalo_name: null, last_delivery_date: '2026-12-01', last_sent_message_key: null }));
let calls = [];
let blocked = new Map();
let down = '';
const api = createServer((req, res) => {
  if (netDown) return req.socket.destroy();
  if (req.method === 'HEAD') { res.statusCode = 404; return res.end(); } // the connection check: any answer will do
  for (const [name, value] of [['Origin', '*'], ['Headers', 'authorization, content-type, accept'], ['Methods', 'GET, POST']]) res.setHeader('Access-Control-Allow-' + name, value);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    const url = new URL(req.url, 'http://x');
    const [, id, action] = url.pathname.match(/\/zalo\/contacts\/(\d+)\/([a-z-]+)$/) || [];
    if (req.headers.authorization !== 'Bearer t' || (action && action === down)) { res.statusCode = 500; return res.end('{}'); }
    if (!action) {
      const key = url.searchParams.get('message_key');
      const data = customers.filter((c) => !blocked.has(c.customer_id) && (!c.last_sent_message_key || (key && c.last_sent_message_key !== key)) && (c.name + c.phone).includes(url.searchParams.get('search') || ''));
      calls.push({ action: 'list', weeks: url.searchParams.get('last_order_weeks') });
      return res.end(JSON.stringify({ data, current_page: 1, last_page: 1, total: data.length }));
    }
    const data = JSON.parse(body);
    calls.push({ id: Number(id), action, ...data });
    if (action === 'mark-sent') customers[id - 1].last_sent_message_key = data.message_key;
    if (action === 'mark-blocked') blocked.set(Number(id), data.reason);
    res.end('{}');
  });
});
await new Promise((done) => api.listen(0, '127.0.0.1', done));

const build = join(work, 'build');
for (const entry of ['manifest.json', 'popup', 'core', 'modules', 'background', 'icons']) cpSync(resolve(entry), join(build, entry), { recursive: true });
const patch = (file, change) => writeFileSync(join(build, file), change(readFileSync(join(build, file), 'utf8')));
patch('manifest.json', (text) => JSON.stringify({ ...JSON.parse(text), host_permissions: [zaloUrl + '*'] }));
patch('modules/zalo-crm/dashboard/dashboard.js', (text) => text.replace('"https://chat.zalo.me/"', JSON.stringify(zaloUrl)));
patch('modules/zalo-crm/services/settings.js', (text) => text.replace('[30, 5, 3600]', '[30, 0, 3600]').replace('[60, 5, 7200]', '[60, 0, 7200]'));
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--disable-background-networking', '--no-proxy-server', '--host-resolver-rules=MAP chat.zalo.me 127.0.0.1',
  '--ignore-certificate-errors', '--enable-unsafe-extension-debugging', '--remote-debugging-port=0', `--user-data-dir=${join(work, 'profile')}`, 'about:blank'], { stdio: 'ignore' });
let socket;
try {
  const portFile = join(work, 'profile', 'DevToolsActivePort');
  for (let i = 0; i < 60 && !existsSync(portFile); i++) await pause(200);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  socket = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  let sequence = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => { const { id, result, error } = JSON.parse(data); waiting.get(id)?.(result, error); waiting.delete(id); };
  const call = (method, params = {}, sessionId) => new Promise((done, fail) => {
    const id = ++sequence;
    waiting.set(id, (result, error) => error ? fail(Error(method + ': ' + error.message)) : done(result));
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const { id: extension } = await call('Extensions.loadUnpacked', { path: build });
  const { targetId } = await call('Target.createTarget', { url: `chrome-extension://${extension}/modules/zalo-crm/dashboard/dashboard.html` });
  let { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  const until = async (expression, tries = 300) => { for (let i = 0; i < tries; i++) { if (await evaluate(expression)) return true; await pause(100); } return false; };
  const check = (label, ok, detail) => { if (!ok) throw Error(`Zalo CRM (${label}) failed: ` + JSON.stringify(detail)); console.log('Zalo CRM:', label); };
  await pause(500);

  const configure = async (values = {}) => {
    const all = { accountName: 'shop test', dailyLimit: 30, delayMin: 0, delayMax: 0, searchSeconds: 2, sendSeconds: 1, stopAfter: 5, apiBase: `http://127.0.0.1:${api.address().port}/api`, token: 't', ...values };
    await evaluate(`(() => { status(''); const f = document.querySelector('#settings-form'); for (const [k, v] of Object.entries(${JSON.stringify(all)})) f.elements[k].value = v; f.requestSubmit(); })()`);
    if (!await until(`document.querySelector('#bulk-status').textContent.includes('Đã lưu')`, 50)) throw Error('Settings not saved: ' + await evaluate(`document.querySelector('#bulk-status').textContent`));
  };
  await until(`globalThis.BananaI18n && document.readyState === 'complete'`);
  await evaluate(`BananaI18n.ready`);
  const heading = await evaluate(`document.querySelector('h1').textContent + document.documentElement.lang`);
  check('the page opens in English until a language is picked', /^[\x20-\x7e]+en$/.test(heading), heading);
  await evaluate(`BananaI18n.set('vi')`);
  const empty = await evaluate(`(() => { document.querySelector('#bulk-send-button').click(); const f = document.querySelector('#settings-form'), red = () => [...document.querySelectorAll('[aria-invalid]')].map((el) => el.name).join();
    const result = { red: red(), toast: document.querySelector('.toast.error span')?.textContent, focus: document.activeElement.name };
    f.elements.accountName.value = 'x'; f.elements.accountName.dispatchEvent(new Event('input')); result.after = red();
    const eye = document.querySelector('.secret-toggle'); eye.click(); result.shown = f.elements.token.type; eye.click(); result.hidden = f.elements.token.type; return result; })()`);
  check('empty settings turn red with a toast naming them, and the eye shows and hides the token', empty.red === 'accountName,apiBase,token' && empty.toast?.includes('API token') && empty.focus === 'accountName'
    && empty.after === 'apiBase,token' && empty.shown === 'text' && empty.hidden === 'password', empty);
  await configure();
  const page = await evaluate(`({ rows: document.querySelectorAll('#customers input').length, account: document.querySelector('#account-shown').textContent, first: document.querySelector('#customers tr').innerText,
    raw: [...document.querySelectorAll('body *')].filter((el) => !el.children.length && /^(zalo|crm)\\.[\\w.]+$/.test(el.textContent.trim())).map((el) => el.textContent) })`);
  check('settings are saved and the past customers are listed with their numbers', page.rows === 7 && page.account === 'shop test' && page.first.includes('0901000001') && page.first.includes('01/12/2026') && !page.raw.length, page);

  // Runs through the real buttons on the ticked customers (ids), or on the first `count`.
  async function send({ ids = [], count = 1, text = 'Chào', settings, page = {}, during } = {}) {
    calls = []; sends.length = 0; loads = 0; blocked = new Map(); options = page;
    for (const customer of customers) customer.last_sent_message_key = null;
    if (!during?.keepCount) await evaluate(`chrome.storage.local.remove('banana.zalo.sentToday')`);
    await configure(settings);
    await evaluate(`(() => { const box = document.querySelector('#message-text'); box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event('input')); document.querySelector('#recipient-count').value = ${count};
      selected.clear(); for (const b of document.querySelectorAll('#customers input')) if (${JSON.stringify(ids)}.includes(Number(b.value))) select(b, true); renderSend(); document.querySelector('#bulk-send-button').click(); })()`);
    if (!await until(`document.querySelector('#bulk-confirm').open || document.querySelector('#bulk-status').className.includes('error')`, 60)) throw Error('No confirmation');
    const confirmText = await evaluate(`document.querySelector('#bulk-confirm').open ? document.querySelector('#bulk-confirm').innerText : ''`);
    if (sends.length) throw Error('Sent before the confirmation');
    if (confirmText) {
      await evaluate(`document.querySelector('#confirm-button').click()`);
      await until(`running`, 20);
      await during?.act?.();
      if (!await until(`!running`, 600)) throw Error('Run did not finish: ' + JSON.stringify({ calls, sends, status: await evaluate(`document.querySelector('#bulk-status').textContent + document.querySelector('#next').textContent`), tabs: await evaluate(`chrome.tabs.query({}).then((tabs) => tabs.map((tab) => [tab.url, tab.active, tab.status]))`) }));
    }
    await pause(200);
    return { confirmText, sends: [...sends], loads, blocked: [...blocked], calls: calls.filter((c) => c.action !== 'list'), sent: calls.filter((c) => c.action === 'mark-sent').map((c) => c.id),
      ...await evaluate(`({ text: document.querySelector('#bulk-status').textContent, kind: document.querySelector('#bulk-status').className, left: document.querySelector('#today').textContent })`),
      zaloTabs: await evaluate(`chrome.tabs.query({ url: ZALO_URL + '*' }).then((tabs) => tabs.length)`) };
  }
  const closeZalo = () => evaluate(`chrome.tabs.query({ url: ZALO_URL + '*' }).then((tabs) => chrome.tabs.remove(tabs.map((tab) => tab.id)))`);

  let run = await send({ ids: [1] });
  check('without site permission nothing is sent or marked', !run.sends.length && !run.calls.length && run.text.includes('Chưa cấp quyền chat.zalo.me'), run);
  await evaluate(`BananaSites.authorize(BananaSites.siteForUrl(ZALO_URL))`);
  await closeZalo();

  // PART=1..5 runs one group, so five processes can cover them at once; without PART everything runs.
  const part = (number) => !process.env.PART || process.env.PART === String(number);
  if (part(1)) {
  // Is the customer still in the table when the backend has answered, and gone right after?
  await evaluate(`(() => { globalThis.order = []; const save = BananaZaloApi.markSent; BananaZaloApi.markSent = async (...args) => {
    const listed = () => !!document.querySelector('#customers input[value="' + args[1] + '"]');
    const answer = await save(...args); order.push([args[1], listed()]); return answer; }; })()`);
  run = await send({ count: 2, text: 'Dòng 1\nDòng 2\n\nCuối 😀' });
  const order = await evaluate(`({ order, gone: [...runGone].join() })`);
  check('a customer leaves the table only after the backend has saved the send', JSON.stringify(order) === '{"order":[[1,true],[2,true]],"gone":"1,2"}', order);
  const [profile] = run.calls;
  check('one tab finds each number, sends the whole text to the right person, then closes', run.sends.map((s) => s.uid).join() === '11,22' && run.sends.every((s) => s.text === 'Dòng 1\nDòng 2\n\nCuối 😀')
    && run.loads === 1 && run.zaloTabs === 0 && run.kind.includes('success') && run.left.includes('2/30'), run);
  check('the Zalo name and avatar link are saved before the message is recorded', profile.action === 'profile' && profile.zalo_name === 'Lan Zalo' && profile.avatar_url === 'https://ava.example/11.jpg?key=1'
    && profile.zalo_account_name === 'shop test' && run.calls.map((c) => c.action).join() === 'profile,mark-sent,profile,mark-sent' && run.calls[1].message.startsWith('Dòng 1') && run.calls[1].message_key.length === 64, run.calls);

  run = await send({ ids: [1, 7, 2], during: { act: () => evaluate(`BananaI18n.set('en')`) } });
  await evaluate(`BananaI18n.set('vi')`);
  check('the blocked reason is saved in Vietnamese while the page is in English', run.text.includes('has no Zalo account') && run.blocked[0]?.[1].includes('chưa đăng ký Zalo'), run);
  check('a number that is not on Zalo is blocked and never sent to the conversation still open', run.sends.map((s) => s.uid).join() === '11,22' && run.sent.join() === '1,2' && run.blocked.length === 1 && run.blocked[0][0] === 7
    && run.blocked[0][1].includes('chưa đăng ký Zalo'), run);

  run = await send({ ids: [3, 4, 5, 6] });
  check('refusals and a missing message box block, a draft is left alone, an unconfirmed send counts as sent', JSON.stringify(run.blocked) === JSON.stringify([[3, 'Người dùng này không nhận tin nhắn trên Zalo'], [4, 'Không thấy ô soạn tin nhắn']]) && run.sent.join() === '6'
    && !run.sends.some((s) => s.uid === '55') && run.text.includes('tin nháp') && run.text.includes('Không chắc Khách 6'), run);

  }
  if (part(2)) {
  run = await send({ ids: [1, 2], page: { limited: true } });
  check('a Zalo limit stops the run, blocks nobody and leaves the tab open', !run.sends.length && !run.calls.length && run.text.includes('giới hạn') && run.zaloTabs === 1, run);
  await closeZalo();
  run = await send({ ids: [1, 2], page: { account: '(3) Zalo - Người Khác' } });
  check('another signed-in account stops the run', !run.sends.length && !run.calls.length && run.text.includes('không khớp'), run);
  await closeZalo();
  run = await send({ ids: [1, 2, 3], settings: { stopAfter: 2 }, page: { silent: true } });
  check('no answer from the search blocks nobody, and the set number of failures in a row stops the run', !run.calls.length && run.text.includes('2 khách liên tiếp'), run);
  run = await send({ ids: [1], page: { account: '(3) Zalo - Shop Test', wrongChat: true } });
  check('nothing is typed when Zalo does not open the right conversation', !run.sends.length && !run.sent.length && !run.blocked.length && run.text.includes('đúng cuộc trò chuyện'), run);

  down = 'profile';
  run = await send({ ids: [1] });
  check('a backend that is down stops the run before anything is sent', !run.sends.length && run.text.includes('Đã dừng'), run);
  await closeZalo();
  down = 'mark-sent';
  run = await send({ ids: [1, 2] });
  const kept = await evaluate(`({ gone: runGone.size, listed: !!document.querySelector('#customers input[value="1"]') })`);
  check('a customer whose send the backend did not save stays in the list', kept.gone === 0 && kept.listed, kept);
  down = '';
  check('a send that cannot be recorded stops the run and names the customer', run.sends.length === 1 && run.text.includes('Khách 1') && run.text.includes('có thể đã nhận'), run);
  await closeZalo();

  }
  if (part(3)) {
  run = await send({ ids: [1, 2, 6], settings: { dailyLimit: 1 } });
  check('the daily limit caps the run', run.sends.length === 1 && run.confirmText.includes('1 khách') && run.left.includes('1/1'), run);
  run = await send({ ids: [2], settings: { dailyLimit: 1 }, during: { keepCount: true } });
  check('and blocks the next one that day', !run.sends.length && run.text.includes('giới hạn 1 khách'), run);

  run = await send({ ids: [1, 2], settings: { delayMin: 20, delayMax: 20, sendSeconds: 3 }, during: { act: async () => { await until(`/\\d/.test(document.querySelector('#next').textContent)`); await evaluate(`document.querySelector('#stop-button').click()`); } } });
  check('the pause counts down on this page and Stop ends the run at once', run.sends.length === 1 && run.text.includes('Đã dừng theo yêu cầu'), run);

  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await evaluate(`(() => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob('${png}'), (c) => c.charCodeAt(0))], 'a.png', { type: 'image/png' })); document.querySelector('#message-image').files = d.files; document.querySelector('#message-image').dispatchEvent(new Event('change')); })()`);
  run = await send({ ids: [1] });
  check('text and image go out together (fixture only)', run.sends.length === 1 && run.sends[0].images === '1' && run.sends[0].text === 'Chào' && run.calls[1].message === 'Chào\n[Kèm ảnh]', run);

  const search = async (value, rows) => {
    await evaluate(`(document.querySelector('#search').value = '${value}', document.querySelector('#search').dispatchEvent(new Event('input')))`);
    await pause(600); // past the typing delay, or the previous search's rows would be taken for this one's
    return until(`document.querySelectorAll('#customers input').length === ${rows}`, 30);
  };
  const tick = () => evaluate(`document.querySelector('#customers input').click()`);
  await evaluate(`document.querySelector('#clear-selection').click()`);
  customers.forEach((customer) => { customer.last_sent_message_key = null; });
  const found = [await search('Khách 3', 1), await tick(), await search('0901000005', 1), await tick()];
  const nobody = [await search('không có ai', 0), await evaluate(`document.querySelector('#customers').innerText`)];
  found.push(await search('', 7));
  const kept = await evaluate(`[...selected.keys()].join()`);
  check('search finds a customer by name or number and keeps earlier ticks', found[0] && found[2] && found[4] && kept === '3,5' && nobody[0] && nobody[1].includes('Không tìm thấy'), { found, kept, nobody });
  await evaluate(`document.querySelector('#clear-selection').click()`);
  await search('Khách 2', 1);
  await evaluate(`(document.querySelector('#recipient-count').value = 5, document.querySelector('#bulk-send-button').click())`);
  await until(`document.querySelector('#bulk-confirm').open`, 50);
  sends.length = 0;
  await evaluate(`document.querySelector('#confirm-button').click()`);
  await until(`running`, 20);
  await until(`!running`, 300);
  check('without ticks a run only sends to the customers the search shows', sends.map((s) => s.uid).join() === '22', sends);
  await search('', 6);

  await evaluate(`(document.querySelector('#period').value = '4-12', document.querySelector('#period').dispatchEvent(new Event('change')))`);
  await pause(300);
  check('the last-purchase period filters the list', calls.findLast((c) => c.action === 'list').weeks === '4-12', calls);
  }
  if (part(4)) {
  const due = (schedule, doneDay, time) => evaluate(`BananaSchedule.dueUntil(${JSON.stringify(schedule)}, ${JSON.stringify(doneDay)}, new Date('${time}'))`);
  const stamp = (time) => evaluate(`new Date('${time}').getTime()`);
  const daily = { start: '07:00', end: '19:00', day: '2026-12-01' };
  const today = { start: '07:00', end: '', day: '2026-12-29' };
  const times = [await due(daily, null, '2026-12-29T06:59:59'), await due(daily, null, '2026-12-29T07:00:00') === await stamp('2026-12-29T19:00:00'), await due(daily, null, '2026-12-29T19:00:00'),
    await due(daily, '2026-12-29', '2026-12-29T10:00:00'), await due(daily, '2026-12-29', '2026-12-30T10:00:00') > 0,
    await due(today, null, '2026-12-29T23:59:00') === await stamp('2026-12-30T00:00:00'), await due(today, null, '2026-12-30T10:00:00')];
  check('daily times repeat every day, no end time means only that day until midnight', JSON.stringify(times) === '[0,true,0,0,true,true,0]', times);

  const reset = async (list) => {
    customers.splice(0, customers.length, ...list.map(([name, phone], index) => ({ customer_id: index + 1, name, phone, last_sent_message_key: null })));
    calls = []; sends.length = 0; blocked = new Map(); options = {};
    await evaluate(`(selected.clear(), chrome.storage.local.remove(['banana.zalo.sentToday', 'banana.unrecorded.zalo']))`);
  };
  const saveSchedule = (start, end, text = 'Hẹn') => evaluate(`(() => { const set = (id, value) => { document.getElementById(id).value = value; };
    set('message-text', ${JSON.stringify(text)}); set('schedule-start', '${start}'); set('schedule-end', '${end}'); document.querySelector('#schedule-save').click(); })()`);
  const stored = () => evaluate(`chrome.storage.local.get(['banana.schedule.zalo', 'banana.scheduleDone.zalo']).then((values) => ({ schedule: values['banana.schedule.zalo'], done: values['banana.scheduleDone.zalo'] }))`);
  const scheduleText = () => evaluate(`document.querySelector('#schedule-status').textContent`);

  // Page 1: 20 numbers that are not on Zalo, which is quick, except 19, whose draft makes it fail. Page 2: three who get the message.
  await configure({ stopAfter: 100 });
  await reset([...Array.from({ length: 20 }, (_, i) => ['Khách ' + (i + 1), i === 18 ? '0901000005' : '09090000' + String(i).padStart(2, '0')]), ['A', '0901000001'], ['B', '0901000002'], ['C', '0901000006']]);
  await saveSchedule('09:00', '08:00');
  check('an end time before the start time is refused', (await scheduleText()).includes('phải sau') && !(await stored()).schedule, await scheduleText());
  await saveSchedule('', '19:00');
  check('a start time is required', (await scheduleText()).includes('Giờ bắt đầu') && !(await stored()).schedule, await scheduleText());
  await evaluate(`(() => { globalThis.pagesSeen = []; new MutationObserver(() => { if (!running) return; const now = document.querySelector('.sending-now'); if (!now) return;
    const seen = { page: document.querySelector('#page-info').textContent, name: now.children[1].firstChild.textContent, rows: [...document.querySelectorAll('#customers tr')].map((row) => row.children[1].firstChild.textContent).join(), count: document.querySelector('#customer-count').textContent, marks: document.querySelectorAll('.run-mark').length };
    if (pagesSeen.at(-1)?.name !== seen.name) pagesSeen.push(seen); }).observe(document.querySelector('#customers'), { childList: true, subtree: true }); })()`);
  await saveSchedule('00:00', '');
  await until(`running`, 50);
  if (!await until(`!running`, 900)) throw Error('Scheduled run did not finish');
  await pause(500);
  const seen = await evaluate(`pagesSeen`);
  const last = seen.slice(-4).map(({ page, name, rows, count, marks }) => [page, name, rows, count, marks].join(' | '));
  check('whoever is done leaves the table at once on every page, the next one moves up, and the count follows', seen.length === 23
    && seen.slice(0, 19).every((step, i) => step.page === 'Trang 1 / 2' && step.name === 'Khách ' + (i + 1) && step.rows.startsWith(step.name) && step.rows.split(',').length === 20 - i && step.count === String(23 - i))
    && JSON.stringify(last) === JSON.stringify(['Trang 1 / 2 | Khách 20 | Khách 19,Khách 20 | 5 | 1', 'Trang 2 / 2 | A | A,B,C | 4 | 0', 'Trang 2 / 2 | B | B,C | 3 | 0', 'Trang 2 / 2 | C | C | 2 | 0'])
    && sends.map((s) => s.uid + s.text).join() === '11Hẹn,22Hẹn,66Hẹn', { seen: seen.length, first: seen.slice(0, 2), last, sends });
  const after = await evaluate(`({ rows: [...document.querySelectorAll('#customers .contact-name')].map((cell) => cell.textContent).join(), count: document.querySelector('#customer-count').textContent })`);
  check('after the run the list from the CRM is the same as what was left on screen', after.rows === 'Khách 19' && after.count === '1', after);
  check('a schedule without an end time turns itself off after its day', !(await stored()).schedule && await evaluate(`document.querySelector('#schedule-off').hidden`), await stored());

  await reset([['Khách 1', '0901000001'], ['Khách 2', '0901000002']]);
  await saveSchedule('00:00', '00:00');
  await until(`running`, 50);
  await until(`!running`, 300);
  await pause(500);
  const once = { ...await stored(), uids: sends.map((s) => s.uid).join(), summary: await evaluate(`document.querySelector('#schedule-summary').textContent`) };
  check('a daily schedule stays on and is done for today', once.uids === '11,22' && once.schedule && once.done && once.summary.includes('mỗi ngày') && once.summary.includes('Hẹn') && once.summary.includes('đã kết thúc'), once);

  // The next day, with the page closed: the alarm opens it, and only the new customer gets the message.
  customers.push({ customer_id: 3, name: 'Khách 3', phone: '0901000005', last_sent_message_key: null }, { customer_id: 4, name: 'Khách 4', phone: '0901000006', last_sent_message_key: null });
  people['0901000005'].draft = '';
  sends.length = 0;
  const { targetId: otherTarget } = await call('Target.createTarget', { url: `chrome-extension://${extension}/popup/popup.html` });
  const { sessionId: other } = await call('Target.attachToTarget', { targetId: otherTarget, flatten: true });
  const elsewhere = async (expression) => (await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, other)).result.value;
  await pause(500);
  // Customer 4 may already have it: an earlier send was never recorded.
  await elsewhere(`chrome.storage.local.get('banana.schedule.zalo').then((v) => chrome.storage.local.set({ 'banana.unrecorded.zalo': { 4: v['banana.schedule.zalo'].options.key } })).then(() => chrome.storage.local.remove('banana.scheduleDone.zalo'))`);
  const pages = () => elsewhere(`chrome.tabs.query({}).then((tabs) => tabs.filter((tab) => (tab.url || tab.pendingUrl || '').includes('zalo-crm/dashboard')).length)`);
  const worker = (await call('Target.getTargets')).targetInfos.find((item) => item.type === 'service_worker' && item.url.includes(extension));
  const { sessionId: background } = await call('Target.attachToTarget', { targetId: worker.targetId, flatten: true });
  // Two checks at the same moment, as when Chrome starts with an overdue alarm.
  const ring = async () => { await call('Runtime.evaluate', { expression: `(chrome.runtime.onStartup.dispatch(), chrome.alarms.onAlarm.dispatch({ name: 'banana.schedule' }))` }, background); await pause(1200); };
  const pageState = (value) => elsewhere(`chrome.storage.session.set({ 'banana.schedulePage.zalo': ${value} })`);
  await call('Target.closeTarget', { targetId });
  await ring();
  const closedToday = await pages();
  await pageState('{}');
  await ring();
  const firstCheck = await pages();
  check('a page closed by the user is not opened again that day, and a new one waits for a second check', closedToday === 0 && firstCheck === 0, { closedToday, firstCheck });
  await pageState('{ missingSince: 1 }');
  await ring();
  await ring();
  check('the alarm opens one page, not two, and none next to an open one', await pages() === 1, await pages());
  // A second page, as when Chrome brings back yesterday's tabs next to the one the alarm opened.
  await call('Target.createTarget', { url: `chrome-extension://${extension}/modules/zalo-crm/dashboard/dashboard.html` });
  let doneAgain;
  for (let i = 0; i < 300 && !doneAgain; i++) { await pause(200); doneAgain = await elsewhere(`chrome.storage.local.get('banana.scheduleDone.zalo').then((v) => v['banana.scheduleDone.zalo'])`); }
  check('the alarm opens a closed page and sends only to customers who did not get the message, leaving out an unrecorded send', !!doneAgain && sends.map((s) => s.uid).join() === '55', { doneAgain, sends });
  await pause(4000);
  check('a second page closes itself and sends nothing', await pages() === 1 && sends.map((s) => s.uid).join() === '55', { pages: await pages(), sends });
  const next = (await call('Target.getTargets')).targetInfos.find((item) => item.url.includes('zalo-crm/dashboard'));
  const { sessionId: reloading } = await call('Target.attachToTarget', { targetId: next.targetId, flatten: true });
  await call('Page.reload', {}, reloading);
  await pause(4000);
  check('reloading the only page keeps it open', await pages() === 1, await pages());
  await call('Target.closeTarget', { targetId: otherTarget });
  ({ sessionId } = await call('Target.attachToTarget', { targetId: next.targetId, flatten: true }));

  await reset([['Khách 1', '0901000001'], ['Khách 2', '0901000002']]);
  await configure({ delayMin: 20, delayMax: 20 });
  await evaluate(`(document.querySelector('#schedule-off').click(), globalThis.freeTurn = null, BananaSchedule.takeTurn().then((end) => { freeTurn = end; }))`);
  await evaluate(`(globalThis.timed = null, composed().then((m) => run({ ...m, text: 'Giờ', key: 'k', listFilters: filters(), until: Date.now() + 12000 })).then((v) => { timed = v; }), true)`);
  await pause(3000);
  const whileWaiting = sends.length;
  await evaluate(`freeTurn()`);
  await until(`timed !== null`, 200);
  const over = await evaluate(`({ timed, text: document.querySelector('#bulk-status').textContent })`);
  check('a run waits while the other channel sends, and stops at the end time', whileWaiting === 0 && sends.length === 1 && over.timed === true && over.text.includes('Hết giờ hẹn'), { whileWaiting, sends, over });
  check('the schedule can be turned off', !(await stored()).schedule, await stored());
  }
  if (part(5)) {
  // The connection drops: the run waits at that customer and goes on by itself.
  const offline = `document.querySelector('#bulk-status').textContent.includes('Mất kết nối')`;
  const outage = async (act) => {
    const waited = await until(offline, 400);
    const before = sends.length;
    await pause(6000); // past one more check
    const quiet = waited && sends.length === before && await evaluate(`running && !runFailed.size`);
    await act?.();
    netDown = false;
    return quiet;
  };
  let quiet;
  run = await send({ ids: [1, 2, 7], settings: { stopAfter: 1 }, during: { act: async () => { while (!sends.length) await pause(50); await until(`runGone.size === 1`); netDown = true; quiet = await outage(); } } });
  check('without a connection the run waits, then sends to everybody left, once', quiet && run.sends.map((s) => s.uid).join() === '11,22' && run.sent.join() === '1,2' && run.blocked.map(([id]) => id).join() === '7', { quiet, run });

  await closeZalo();
  run = await send({ ids: [1], page: { dropOnLoad: true }, during: { act: async () => { quiet = await outage(); } } });
  check('a Zalo tab that could not load is loaded again and the customer still gets the message', quiet && run.sends.map((s) => s.uid).join() === '11' && run.sent.join() === '1' && !run.blocked.length && run.kind.includes('success'), { quiet, run });

  run = await send({ ids: [1, 2], page: { dropOnSend: true }, during: { act: async () => { quiet = await outage(); } } });
  check('a connection lost at the click counts as sent, is never repeated, and names the customer to check', quiet && run.sends.map((s) => s.uid).join() === '11,22' && run.sent.join() === '1,2'
    && run.text.includes('Không chắc Khách 1') && !run.text.includes('Không chắc Khách 2'), { quiet, run });

  run = await send({ ids: [1, 2], settings: { delayMin: 3, delayMax: 3 }, during: { act: async () => { await until(`runGone.size === 1`); netDown = true; quiet = await outage(() => evaluate(`document.querySelector('#stop-button').click()`)); } } });
  check('Stop works while waiting', quiet && run.sends.length === 1 && run.text.includes('Đã dừng theo yêu cầu'), { quiet, run });

  // A scheduled run waits until its end time and no longer.
  customers.forEach((customer) => { customer.last_sent_message_key = null; });
  sends.length = 0;
  await evaluate(`(globalThis.timed = null, run({ text: 'x', key: 'k', listFilters: {}, only: [1, 2], until: Date.now() + 14000 }).then((v) => { timed = v; }), true)`);
  await until(`runGone.size === 1`);
  netDown = true;
  const waited = await until(offline);
  await until(`timed !== null`, 200);
  netDown = false;
  const over = await evaluate(`({ timed, text: document.querySelector('#bulk-status').textContent })`);
  check('a scheduled run waits for the connection only until its end time', waited && sends.length === 1 && over.timed === true && over.text.includes('Hết giờ hẹn'), { waited, sends, over });
  }
  if (process.env.BANANA_SCREENSHOT_PATH) {
    await call('Emulation.setDeviceMetricsOverride', { width: 1300, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
    await evaluate(`document.querySelector('#settings').open = document.querySelector('#schedule-form').open = true`);
    writeFileSync(process.env.BANANA_SCREENSHOT_PATH, Buffer.from((await call('Page.captureScreenshot', { format: 'png' }, sessionId)).data, 'base64'));
  }
} finally {
  socket?.close();
  const exited = new Promise((done) => browser.once('exit', done));
  browser.kill();
  await exited;
  zalo.close(); zalo.closeAllConnections(); api.close(); api.closeAllConnections();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
