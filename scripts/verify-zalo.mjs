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
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.url.startsWith('/sent')) { sends.push({ ...Object.fromEntries(new URL(req.url, 'https://x').searchParams), at: Date.now() }); return res.end(); }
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
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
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

  // PART=1..3 runs one group, so three processes can cover them at once; without PART everything runs.
  const part = (number) => !process.env.PART || process.env.PART === String(number);
  if (part(1)) {
  run = await send({ count: 2, text: 'Dòng 1\nDòng 2\n\nCuối 😀' });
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
  if (process.env.BANANA_SCREENSHOT_PATH) {
    await call('Emulation.setDeviceMetricsOverride', { width: 1300, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
    await evaluate(`document.querySelector('#settings').open = true`);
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
