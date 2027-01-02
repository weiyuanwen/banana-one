import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { execFileSync } from 'node:child_process';

// Runs against a disposable Chrome profile and a local fixture.
const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = mkdtempSync(join(tmpdir(), 'banana-verify-'));
// Text-editing fixture page; served from the Facebook test origin because Banana One only runs on Facebook/Zalo.
const textPage = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 24px; font: 16px Arial, sans-serif; }
  .campaign-header { display: flex; align-items: center; width: 520px; height: 96px; border: 1px solid #c8cbd0; }
  #sample { display: flex; align-items: center; width: 100%; height: 100%; padding: 0 18px; text-align: left; font-size: 25px; font-weight: 700; }
</style><div class="campaign-header"><span id="sample">Hành động</span></div>`;
const certDir = mkdtempSync(join(tmpdir(), 'banana-cert-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=facebook.com',
  '-keyout', join(certDir, 'key.pem'), '-out', join(certDir, 'cert.pem')], { stdio: 'ignore' });
const labels = ['Chiến dịch', 'Kết quả', 'Chi phí trên mỗi kết quả', 'Ngân sách', 'Số tiền đã chi tiêu', 'Lượt hiển thị', 'Người tiếp cận'];
const values = ['Sample campaign', '12', '3', '100', '36', '200', '150'];
const adsServer = createHttpsServer({ key: readFileSync(join(certDir, 'key.pem')), cert: readFileSync(join(certDir, 'cert.pem')) }, (req, res) => {
  if (netDown) return req.socket.destroy();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.url.startsWith('/text')) return res.end(textPage);
  // Like a Facebook profile: a root id that changes with every load, a name with a badge, and the same name on every post.
  if (req.url.startsWith('/nguyen.an')) { res.write(`<!doctype html><meta charset="utf-8"><div id="mount_0_0_${Math.random().toString(36).slice(2, 4)}">
    <h1>Nguyễn An&nbsp;<span><div><svg width="9" height="9"><title>Tài khoản đã xác minh</title></svg></div></span></h1><div id="feed"></div><div id="box" contenteditable="true">Nguyễn An</div></div>
    <script>const post = (n) => { const el = document.createElement('div'); el.className = 'post'; el.innerHTML = '<h3><a role="link" href="/nguyen.an?__cft__[0]=' + n + '"><b><span>Nguyễn An</span></b></a></h3><a class="time" href="/nguyen.an/posts/' + n + '"><span>Hôm qua</span></a>'; feed.append(el); };
    post(1); post(2);</script>`);
    setTimeout(() => res.end('<p>Hết</p>'), req.url.includes('slow') ? 1500 : 0); // the names are there long before the page is complete
    return; }
  if (req.url === '/composer-cleared') { composerClears++; return res.end(''); }
  if (req.url.startsWith('/send-clicked')) {
    sendClickedAt = Date.now();
    lastSend = Object.fromEntries(new URL(req.url, 'https://x').searchParams);
    if (dropOnSend) { dropOnSend = false; netDown = true; }
    return res.end('');
  }
  if (req.url === '/decoy-clicked') { decoyClicks++; return res.end(''); }
  if (req.url.startsWith('/messages/')) {
    const conversationId = req.url.match(/^\/messages\/t\/(\d+)/)?.[1];
    if (conversationId) conversationHits.push({ id: conversationId, at: Date.now() });
    if (conversationId && conversationId === hangConversation) return; // never answers: the tab never finishes loading
    // Like facebook.com, refuse inline scripts the page did not nonce: an injected <script> must not be a way in.
    if (messengerPage.includes('data-lexical-editor')) {
      res.setHeader('Content-Security-Policy', "script-src 'nonce-banana'; script-src-attr 'unsafe-inline'");
      return res.end(messengerPage.replaceAll('<script>', '<script nonce="banana">'));
    }
    return res.end(messengerPage);
  }
  if (req.url.includes('virtual=1')) {
    const row = (items, role) => `<div role="${role}" style="display:flex;width:1050px;height:32px">${items.map((v) => `<span style="display:block;width:150px;height:30px">${v}</span>`).join('')}</div>`;
    res.end(`<!doctype html><div role="table">${row(labels, 'columnheader-row').replaceAll('<span ', '<span role="columnheader" ')}${row(values, 'presentation').replace('<div role="presentation"', '<div data-campaign-id="virtual" role="presentation"')}</div>`);
    return;
  }
  res.end(`<!doctype html><div role="grid"><div role="row">${labels.map((v) => `<span role="columnheader">${v}</span>`).join('')}</div><div role="row" data-campaign-id="sample">${values.map((v) => `<span role="gridcell">${v}</span>`).join('')}</div></div>`);
});
await new Promise((done) => adsServer.listen(0, '127.0.0.1', done));
const adsOrigin = `https://facebook.com:${adsServer.address().port}`;
// Messenger fixture: acting profile in CurrentUserInitialData, a "Đoạn chat" grid with two conversations and
// relative last-message labels; plus a fake CRM API that answers CORS like the real backend.
const messengerRow = (id, name, label) => `<div role="row"><a href="/messages/t/${id}"><span dir="auto">${name}</span></a>`
  + `<div aria-label="Lựa chọn khác cho ${name}"></div><abbr aria-label="${label}"><span>${label}</span></abbr></div>`;
// Composer + Send button. An image is attached by pasting it into the composer, once the caret has settled there; its
// blob: preview shows 1.5 s later. document.title and window.__attachCount record each attached image for the tests.
// Clicking Send records window.__lastSent and empties the composer, as Messenger does. Options model what can go wrong:
//   pasteImage: false       pasting an image does nothing (image-paste-failed)
//   failSecondSend: true    after the first Send the composer refuses input, so repeat 2 of a multi-message send fails
//   composerDelayMs         the composer and Send button render this long after the page loads
//   clearDelayMs            how long after Send the composer empties (null: never); it then requests /composer-cleared
//   leaveOnClick: n         the tab navigates away on the n-th Send click, before the content script can answer
//   composer: false         no composer or Send button; notice is shown in their place
//   account                 the signed-in profile name
//   lexical: true           the composer mimics real Messenger's Lexical editor: only setEditorState (reached through the
//                            page-world __lexicalEditor property) changes it, any other DOM edit is reverted. The
//                            page has a CSP, a "Gửi nhãn dán" button before Send, and a "Gửi lượt thích" button that
//                            turns into Send once the editor state has text. Enter in the composer also sends.
//   sendButton: false       (lexical only) the like button never turns into Send, so only Enter can send
//   sendLabel               the Send element's aria-label; default 'Gửi'. Real Messenger's is "Nhấn Enter để gửi"
//                            ("Press Enter to send") — a div[role=button], not a <button> — confirmed live.
//   lexicalRenderDelayMs    (lexical only) delays the Lexical mock's DOM paint after setEditorState, simulating
//                            async reconciliation on the real site.
function buildMessengerPage({ pasteImage = true, failSecondSend = false, composerDelayMs = 0, clearDelayMs = 0, leaveOnClick = 0, account = 'Test Shop', lexical = false, sendLabel = 'Gửi', sendButton = true, lexicalRenderDelayMs = 0, composer: hasComposer = true, notice = '' } = {}) {
  const composer = !hasComposer ? `<div><span>${notice}</span></div>` : (lexical ? `<div role="button" aria-label="Gửi nhãn dán" onclick="fetch('/decoy-clicked')">Nhãn dán</div>` : '')
    + `<div contenteditable="true" role="textbox" aria-label="${lexical ? 'Viết cho Khách' : 'Nhắn tin'}" ${lexical ? 'data-lexical-editor="true"' : ''} id="composer"></div>`
    + `<div role="button" id="send" aria-label="${lexical ? 'Gửi lượt thích' : sendLabel}" onclick="this.ariaLabel === 'Gửi lượt thích' ? fetch('/decoy-clicked') : onSend('click')">Gửi</div>`;
  // Runs after the composer markup: it needs the element to exist.
  const lexicalSetup = lexical ? `<script>
    (() => {
      const box = document.querySelector('#composer');
      let state = { root: { children: [{ children: [] }] } };
      let painted = '';
      const textOf = () => (state.root.children[0]?.children || []).map((c) => c.text || '').join('');
      const paint = () => {
        painted = textOf();
        box.textContent = painted;
        refreshSend();
      };
      window.refreshSend = () => {
        document.querySelector('#send').ariaLabel = (painted || previews().length) && ${sendButton} ? '${sendLabel}' : 'Gửi lượt thích';
      };
      new MutationObserver(() => { if (box.textContent !== painted) box.textContent = painted; })
        .observe(box, { childList: true, characterData: true, subtree: true });
      box.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey && (textOf() || previews().length)) onSend('enter'); });
      box.__lexicalEditor = {
        getEditorState: () => ({ toJSON: () => JSON.parse(JSON.stringify(state)) }),
        parseEditorState: (json) => JSON.parse(json),
        setEditorState: (newState) => {
          state = newState;
          if (${lexicalRenderDelayMs} > 0) setTimeout(paint, ${lexicalRenderDelayMs});
          else paint();
        }
      };
    })();
  </script>` : '';
  const script = `<script>
    let clicks = 0;
    let caretReady = false;
    const previews = () => document.querySelectorAll('.preview');
    document.addEventListener('selectionchange', () => { caretReady = !!document.querySelector('#composer')?.contains(getSelection().anchorNode); });
    document.addEventListener('paste', (event) => {
      const file = [...event.clipboardData.files].find((item) => item.type.startsWith('image/'));
      if (!${pasteImage} || !file || !caretReady || !event.target.closest('#composer')) return;
      event.preventDefault();
      setTimeout(() => {
        const image = document.createElement('img');
        image.className = 'preview';
        image.src = URL.createObjectURL(file);
        document.querySelector('#send').before(image);
        window.__attachCount = (window.__attachCount || 0) + 1;
        document.title = 'attached:' + file.size;
        window.refreshSend?.();
      }, 1500);
    });
    function onSend(via) {
      const box = document.querySelector('[contenteditable]');
      fetch('/send-clicked?via=' + via + '&images=' + previews().length + '&text=' + encodeURIComponent(box.textContent));
      previews().forEach((image) => image.remove());
      clicks++;
      window.__lastSent = box.textContent;
      const clear = () => { box.textContent = ''; if (${lexical}) box.__lexicalEditor.setEditorState({ root: { children: [{ children: [] }] } }); };
      if (${clearDelayMs} === 0) clear();
      else if (${clearDelayMs} !== null) setTimeout(() => { clear(); fetch('/composer-cleared'); }, ${clearDelayMs});
      if (${failSecondSend}) box.addEventListener('input', clear);
      if (clicks === ${leaveOnClick}) location.href = '/text';
    }
  </script>`;
  return `<!doctype html><meta charset="utf-8"><script type="application/json">{"r":["CurrentUserInitialData",[],{"NAME":"${account}","USER_ID":"1"}]}</script>${script}`
    + `<div role="grid" aria-label="Đoạn chat"><div>${messengerRow('111', 'Khách A', '5 tuần trước')}${messengerRow('222', 'Khách B', '2 giờ trước')}</div></div>`
    + (composerDelayMs ? `<div id="late"></div><script>setTimeout(() => { document.querySelector('#late').innerHTML = ${JSON.stringify(composer)}; }, ${composerDelayMs});</script>` : composer) + lexicalSetup;
}
let messengerPage = buildMessengerPage();
// A big inbox: the list renders 2.5 s after load and gets 50 more rows (400 at most) each time it is scrolled to the end.
const bigInboxPage = `<!doctype html><meta charset="utf-8"><script type="application/json">{"r":["CurrentUserInitialData",[],{"NAME":"Test Shop","USER_ID":"1"}]}</script>
<div id="root"></div><script>setTimeout(() => {
  document.querySelector('#root').innerHTML = '<div role="grid" aria-label="Đoạn chat"><div id="list" style="height:400px;overflow-y:auto"></div></div>';
  const list = document.querySelector('#list');
  let rows = 0;
  const more = () => { for (let i = 0; i < 50 && rows < 400; i++) { rows++; list.insertAdjacentHTML('beforeend',
    '<div role="row" style="height:40px"><a href="/messages/t/' + (9000 + rows) + '"><span dir="auto">Khách ' + rows + '</span></a></div>'); } };
  more();
  list.addEventListener('scroll', () => { if (list.scrollTop + list.clientHeight >= list.scrollHeight - 5) more(); });
}, 2500);</script>`;
let netDown = false; // Wi-Fi without internet: every connection to Facebook and the CRM is cut
let dropOnSend = false;
let hangConversation = null;
let composerClears = 0;
let sendClickedAt = 0;
let lastSend = {}; // { via: 'click' | 'enter', images, text } of the latest send the fixture page accepted
let decoyClicks = 0;
const conversationHits = [];
const crmRequests = [];
const sentIds = new Set();
const blocked = new Map(); // conversation id -> reason
const sentKeys = new Map(); // message_key of each contact's last send
let listIncludesBlocked = false; // a custom list API that does not filter blocked contacts out
let failMarkBlocked = false; // a backend that does not have mark-blocked yet
let failMarkSent = false; // Task 4 scenario: the backend's mark-sent call fails every time, to prove exhausted retries halt the whole run.
let failListAfterMarkSent = false; // The whole backend goes down at the moment mark-sent is called: list requests fail from then on too.
let listDown = false;
const crmServer = createServer((req, res) => {
  if (netDown) return req.socket.destroy();
  if (req.method === 'HEAD') { res.statusCode = 404; return res.end(); } // the connection check: any answer will do
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type, accept');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    crmRequests.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body: body ? JSON.parse(body) : null });
    if (req.method === 'POST' && /\/mark-sent$/.test(req.url)) {
      if (failMarkSent) { listDown = failListAfterMarkSent; res.statusCode = 500; return res.end(JSON.stringify({ error: 'mark-sent-failed' })); }
      sentIds.add(req.url.match(/contacts\/([^/?]+)\/mark-sent$/)[1]);
      sentKeys.set(req.url.match(/contacts\/([^/?]+)\/mark-sent$/)[1], JSON.parse(body).message_key);
      return res.end(JSON.stringify({ sent_count: 1, last_sent_at: new Date().toISOString() }));
    }
    if (req.method === 'POST' && /\/mark-blocked$/.test(req.url)) {
      if (failMarkBlocked) { res.statusCode = 404; return res.end('{}'); }
      blocked.set(req.url.match(/contacts\/([^/?]+)\/mark-blocked$/)[1], JSON.parse(body).reason);
      return res.end('{}');
    }
    if (req.method === 'POST') return res.end(JSON.stringify({ created: JSON.parse(body).contacts.length, updated: 0 }));
    if (listDown) { res.statusCode = 500; return res.end(JSON.stringify({ error: 'down' })); }
    let saved = crmRequests.filter((item) => item.method === 'POST' && !/\/mark-(sent|blocked)$/.test(item.url)).flatMap((item) => item.body.contacts.map((contact) => ({ ...contact, account: item.body.facebook_account_name })));
    saved = saved.filter((contact) => contact.account === new URL(req.url, 'http://x').searchParams.get('facebook_account_name')); // like the backend
    if (req.url.includes('unsent_only=1')) {
      const key = new URL(req.url, 'http://x').searchParams.get('message_key');
      saved = saved.filter(({ conversation_id: id }) => listIncludesBlocked || !blocked.has(id)).filter(({ conversation_id: id }) => !sentIds.has(id) || (key && sentKeys.get(id) && sentKeys.get(id) !== key));
    }
    res.end(JSON.stringify({ data: saved.map((contact) => ({ ...contact, phone: null, customer_name: null, blocked_at: blocked.has(contact.conversation_id) ? new Date().toISOString() : null, blocked_reason: blocked.get(contact.conversation_id) || null })), current_page: 1, last_page: 1, total: saved.length }));
  });
});
await new Promise((done) => crmServer.listen(0, '127.0.0.1', done));
const crmApi = `http://127.0.0.1:${crmServer.address().port}/api`;
const origin = adsOrigin;
// Any other website, over plain http: only Edit page text runs there.
const otherPage = textPage + `<style>#long { width: 300px; margin: 16px 0; } #tall { height: 3000px; }</style>
  <p id="long">Đoạn văn gốc dài nhiều dòng, xuống dòng trong một cột hẹp.</p><p id="parts"></p>
  <p id="mixed">Xem <a href="#x">bảng giá mới</a> và
    <strong>quà tặng</strong>: trong tháng.<br>Liên hệ <em>cửa hàng</em> nhé.</p><div id="pinned"><span>Mục 1</span></div><div id="blocks"><p>Một</p><p>Hai</p></div><div id="tall"></div>
  <script>document.querySelector('#parts').append('Còn ', '5', ' sản phẩm');</script>`;
const otherSite = createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(otherPage); });
await new Promise((done) => otherSite.listen(0, '127.0.0.1', done));
const otherOrigin = `http://shop.example:${otherSite.address().port}`;
// Headless Chrome cannot accept the native permission prompt. Use an isolated
// copy with only the fixture origin pregranted, while loading the real manifest
// separately to check that it is accepted without any host access.
const build = mkdtempSync(join(tmpdir(), 'banana-fixture-build-'));
for (const entry of ['manifest.json', 'popup', 'core', 'modules', 'background', 'icons']) cpSync(resolve(entry), join(build, entry), { recursive: true });
// A full scan waits 5 minutes before it calls the list finished; the test build waits 3 rounds.
const scannerFile = join(build, 'modules/messenger-crm/content/scanner.js');
const scannerSource = readFileSync(scannerFile, 'utf8');
const scanWait = ['IDLE_WAIT_MS', 'FULL_IDLE_ROUNDS'].map((name) => Number(scannerSource.match(new RegExp(`const ${name} = (\\d+);`))?.[1]));
if (!(scanWait[0] * scanWait[1] >= 5 * 60000)) throw Error('A full scan must wait 5 minutes at the end of the list: ' + scanWait);
writeFileSync(scannerFile, scannerSource.replace(/const FULL_IDLE_ROUNDS = \d+;/, 'const FULL_IDLE_ROUNDS = 3;'));
const messengerBackground = join(build, 'modules/messenger-crm/background.js');
writeFileSync(messengerBackground, readFileSync(messengerBackground, 'utf8').replaceAll('https://www.facebook.com/messages/', adsOrigin + '/messages/'));
const manifest = JSON.parse(readFileSync(join(build, 'manifest.json'), 'utf8'));
manifest.host_permissions = [adsOrigin + '/*', otherOrigin + '/*'];
writeFileSync(join(build, 'manifest.json'), JSON.stringify(manifest));
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--disable-background-networking',
  '--no-proxy-server', '--host-resolver-rules=MAP facebook.com 127.0.0.1, MAP shop.example 127.0.0.1', '--ignore-certificate-errors',
  '--enable-unsafe-extension-debugging', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
let socket;
try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 60 && !existsSync(portFile); i++) await new Promise((done) => setTimeout(done, 200));
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  socket = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  let sequence = 0;
  function call(method, params = {}, sessionId) {
    return new Promise((done, fail) => {
      const id = ++sequence;
      const listener = (event) => {
        const response = JSON.parse(event.data);
        if (response.id !== id) return;
        clearTimeout(timer);
        socket.removeEventListener('message', listener);
        response.error ? fail(Error(response.error.message)) : done(response.result);
      };
      // 20s: a directly-awaited sendMessage with an image can legitimately run past 8s now (text entry + image
      // attach + the fixed pre-click settle wait + the post-click image settle wait all stack on one real send).
      const timer = setTimeout(() => { socket.removeEventListener('message', listener); fail(Error(`Timeout: ${method}`)); }, 20000);
      socket.addEventListener('message', listener);
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  async function page(url) {
    const target = await call('Target.createTarget', { url });
    return (await call('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
  }
  async function evaluate(session, expression) {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  // Task 4 (bulk send): run() resolves well after the CDP call that starts it, so poll a global flag it sets on completion.
  async function pollUntil(fn, predicate, tries = 150, intervalMs = 200) {
    let value;
    for (let i = 0; i < tries; i++) {
      value = await fn();
      if (predicate(value)) return value;
      await new Promise((done) => setTimeout(done, intervalMs));
    }
    return value;
  }
  const production = await call('Extensions.loadUnpacked', { path: resolve('.') });
  console.log('Production manifest loaded:', !!production.id);
  const productionPopup = await page(`chrome-extension://${production.id}/popup/popup.html`);
  await new Promise((done) => setTimeout(done, 300));
  if (await evaluate(productionPopup, `chrome.permissions.contains({origins:[${JSON.stringify(origin + '/*')}]})`)) throw Error('Production unexpectedly has host access');
  if ((await evaluate(productionPopup, 'chrome.scripting.getRegisteredContentScripts()')).length) throw Error('Production registered scripts without consent');
  console.log('Production starts without host access or registered scripts');
  await call('Extensions.uninstall', { id: production.id });
  const { id } = await call('Extensions.loadUnpacked', { path: build });
  const popup = await page(`chrome-extension://${id}/popup/popup.html`);
  const fixtureUrl = origin + '/text?a=1&b=2';
  const legacyPageKey = origin + '/text?b=2&a=1';
  const fixture = await page(fixtureUrl);
  await new Promise((done) => setTimeout(done, 600));
  console.log('Popup title:', await evaluate(popup, 'document.title'));
  // Popup shell: opens straight on the feature menu (no password); choosing a feature shows only it, Back returns.
  await call('Page.reload', {}, popup);
  await new Promise((done) => setTimeout(done, 600));
  const shell = await evaluate(popup, `(() => {
    const items = [...document.querySelectorAll('.menu-item[data-panel]')];
    const listed = () => items.filter((item) => item.checkVisibility()).map((item) => item.id).join();
    const submenus = [listed()];
    for (const id of ['facebook', 'zalo', 'tiktok']) { document.querySelector('#group-' + id + ' summary').click(); submenus.push(listed()); }
    const menu = document.querySelector('#feature-menu');
    const visible = () => [...document.querySelectorAll('.tab-panel')].filter((panel) => !panel.hidden).map((panel) => panel.id);
    const result = { noPassword: !document.querySelector('input[type=password]') && getComputedStyle(menu).display !== 'none', items: items.map((item) => item.id), menu: !menu.hidden, initial: visible() };
    // An allowable page that is not allowed yet shows the notice above the menu and inside every feature.
    const access = document.querySelector('.site-access');
    const shown = () => getComputedStyle(access).display !== 'none';
    const supported = document.body.classList.contains('site-supported');
    document.body.classList.remove('site-supported');
    const notice = [shown()];
    document.body.classList.add('site-supported');
    notice.push(shown() && access.getBoundingClientRect().bottom <= menu.getBoundingClientRect().top);
    document.querySelector('#group-zalo summary').click();
    document.querySelector('#menu-zalo').click();
    notice.push(shown());
    document.querySelector('#back-button').click();
    document.body.classList.add('site-authorized');
    notice.push(shown());
    document.body.classList.remove('site-authorized');
    document.body.classList.toggle('site-supported', supported);
    result.notice = notice.join();
    document.querySelector('#menu-zalo').click();
    result.submenus = submenus.join(' | ');
    Object.assign(result, { opened: visible(), menuAfterOpen: !menu.hidden, title: document.querySelector('#feature-title').textContent, focus: document.activeElement.id });
    document.querySelector('#back-button').click();
    Object.assign(result, { back: visible(), menuAfterBack: !menu.hidden, focusBack: document.activeElement.id });
    items[0].click();
    const siteAccess = document.querySelector('.site-access');
    result.siteAccessBefore = getComputedStyle(siteAccess).display !== 'none';
    document.body.classList.add('site-authorized');
    result.siteAccessAuthorized = getComputedStyle(siteAccess).display !== 'none';
    document.body.classList.remove('site-authorized');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    result.escape = visible();
    return result;
  })()`);
  if (!shell.noPassword || shell.items.length !== 5 || !shell.menu || shell.initial.length || shell.opened.join() !== 'zalo-panel' || shell.menuAfterOpen
    || !shell.title || shell.focus !== 'back-button' || shell.back.length || !shell.menuAfterBack || shell.focusBack !== 'menu-zalo' || shell.submenus !== 'menu-basic | menu-ads,menu-messenger,menu-basic | menu-zalo,menu-basic | menu-tiktok,menu-basic' || shell.escape.length
    || shell.notice !== 'false,true,true,false' || !shell.siteAccessBefore || shell.siteAccessAuthorized) {
    throw Error('Popup menu failed: ' + JSON.stringify(shell));
  }
  console.log('Popup menu:', shell.items.join(', '), '- opens one feature, Back and Escape return to the menu; site access shown above the menu until allowed');
  const english = await evaluate(popup, `(async () => {
    const rawKeys = [...document.querySelectorAll('body *')].filter((el) => !el.children.length && /^[a-z]+(\\.[a-zA-Z]+)+$/.test(el.textContent.trim())).map((el) => el.textContent.trim());
    const initial = document.querySelector('#menu-basic strong').textContent;
    document.querySelector('[data-lang-option="vi"]').click();
    await new Promise((done) => setTimeout(done, 150));
    const before = document.querySelector('#menu-basic strong').textContent;
    document.querySelector('[data-lang-option="en"]').click();
    await new Promise((done) => setTimeout(done, 150));
    return { rawKeys, initial, before, after: document.querySelector('#menu-basic strong').textContent, lang: document.documentElement.lang,
      stored: (await chrome.storage.local.get('banana.language'))['banana.language'],
      pressed: document.querySelector('[data-lang-option="en"]').getAttribute('aria-pressed') };
  })()`);
  if (english.rawKeys.length || english.initial !== 'Edit page text' || english.before !== 'Sửa chữ trên trang' || english.after !== 'Edit page text' || english.lang !== 'en' || english.stored !== 'en' || english.pressed !== 'true') {
    throw Error('Language switch failed: ' + JSON.stringify(english));
  }
  console.log('Language: starts in English; popup switches to VI and back, and remembers it');
  const scope = await evaluate(popup, `['https://www.facebook.com/messages/t/', 'https://chat.zalo.me/', 'https://zalo.me/', 'https://ads.tiktok.com/i18n/manage/campaign', 'https://www.tiktok.com/', 'https://example.com/', 'https://evilfacebook.com/', 'http://www.facebook.com/',
    'https://chromewebstore.google.com/detail/x', 'https://chrome.google.com/webstore/x', 'chrome://extensions/', 'file:///tmp/a.html']
    .map((url) => { const site = BananaSites.siteForUrl(url); return site ? (site.platform ? 2 : 1) : 0; }).join('')`);
  if (scope !== '222211110000') throw Error('Site scope is wrong: ' + JSON.stringify(scope));
  console.log('Site scope: any website can be allowed; only Facebook, Zalo and TikTok Ads get the sales and ads scripts');
  const legacy = await evaluate(popup, `chrome.storage.local.set({[BananaSites.KEY]: ['https://example.com']})
    .then(() => BananaSites.reconcile()).then(() => BananaSites.list())`);
  if (legacy.length) throw Error('Site without permission kept: ' + JSON.stringify(legacy));
  console.log('Saved sites that Chrome no longer allows are removed');
  console.log('Initially registered scripts:', (await evaluate(popup, 'chrome.scripting.getRegisteredContentScripts()')).length);
  console.log('Fixture permission pregranted:', await evaluate(popup, `chrome.permissions.contains({origins:[${JSON.stringify(origin + '/*')}]})`));
  const tabs = await evaluate(popup, 'chrome.tabs.query({})');
  console.log('Fixture URL visible:', tabs.some((item) => item.url === fixtureUrl));
  const tab = tabs.find((item) => item.url === fixtureUrl);
  if (!tab) throw Error('Fixture tab not found after granting permission');
  const activation = await evaluate(popup, `chrome.runtime.sendMessage({type:'ACTIVATE_SITE',tabId:${tab.id}})`);
  if (!activation?.ok) throw Error('Site activation failed');
  console.log('Site activated; ping:', await evaluate(popup, `chrome.tabs.sendMessage(${tab.id},{type:'BANANA_PING'})`));
  // The in-page editor follows the language chosen in the popup (English at this point).
  await evaluate(popup, `chrome.tabs.sendMessage(${tab.id},{type:'START_PICKER'})`);
  const dialog = await evaluate(fixture, `(async () => {
    document.querySelector('#sample').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }));
    document.querySelector('#sample').click();
    await new Promise((done) => setTimeout(done, 100));
    const shadow = document.querySelector('[data-tamplebanana-root]')?.shadowRoot;
    const result = { label: shadow?.querySelector('label')?.textContent, cancel: shadow?.querySelector('#cancel')?.textContent };
    shadow?.querySelector('#cancel')?.click();
    return result;
  })()`);
  if (dialog.label !== 'Replacement text' || dialog.cancel !== 'Cancel') throw Error('In-page editor language failed: ' + JSON.stringify(dialog));
  console.log('Language: in-page editor shown in English');
  if ((await evaluate(popup, 'chrome.scripting.getRegisteredContentScripts()')).length !== 1) throw Error('Expected one site registration');
  await evaluate(popup, `chrome.storage.local.set({'tamplebanana.rules.v1':[{id:'verify',pageKey:${JSON.stringify(legacyPageKey)},selector:'#sample',originalText:'Hành động',text:'Hành động abc',tagName:'span'}]})`);
  await call('Page.reload', {}, fixture);
  await new Promise((done) => setTimeout(done, 800));
  const value = await evaluate(fixture, `({ text: document.querySelector("#sample").textContent, layers: document.querySelectorAll('[data-tamplebanana-root]').length })`);
  if (value.text !== 'Hành động abc' || value.layers) throw Error('Reload did not restore the edited text: ' + JSON.stringify(value));
  if (process.env.BANANA_SCREENSHOT_PATH) {
    const image = await call('Page.captureScreenshot', { format: 'png' }, fixture);
    writeFileSync(process.env.BANANA_SCREENSHOT_PATH, Buffer.from(image.data, 'base64'));
  }
  console.log('Reload restored “Hành động abc”');
  // A name on Facebook: one edit covers every place that shows it, also after a reload and in posts that load later.
  const profilePage = await page(origin + '/nguyen.an?__cft__[0]=abc');
  await new Promise((done) => setTimeout(done, 700));
  const profileTab = (await evaluate(popup, 'chrome.tabs.query({})')).find((item) => item.url?.startsWith(origin + '/nguyen.an'));
  const rename = async (selector, text) => {
    await evaluate(popup, `chrome.runtime.sendMessage({type:'START_EDIT',tabId:${profileTab.id}})`);
    return evaluate(profilePage, `(async () => { const target = document.querySelector('${selector}');
      target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true })); target.click(); await new Promise((done) => setTimeout(done, 100));
      const shadow = document.querySelector('[data-tamplebanana-root]').shadowRoot; const was = shadow.querySelector('#value').value; shadow.querySelector('#value').value = '${text}'; shadow.querySelector('#apply').click();
      await new Promise((done) => setTimeout(done, 300)); return was; })()`);
  };
  const names = () => evaluate(profilePage, `[...document.querySelectorAll('h1, h3, .time, #box')].map((el) => el.firstChild.nodeType === 3 ? el.firstChild.nodeValue.trim() : el.textContent.trim()).join()`);
  const was = [await rename('.post h3 span', 'Trần Bình'), await rename('h1', 'Lê Chi'), await rename('.time span', 'Hôm nay')];
  const renamedNow = await names();
  await call('Page.navigate', { url: origin + '/nguyen.an' }, profilePage);
  await new Promise((done) => setTimeout(done, 900));
  await evaluate(profilePage, `(post(3), new Promise((done) => setTimeout(done, 300)))`);
  const renamedLater = await names();
  // Every painted frame counts: the page's own name must not show first and change later.
  await call('Page.enable', {}, profilePage);
  const sampler = await call('Page.addScriptToEvaluateOnNewDocument', { source: `window.frames = { old: 0, edited: 0 };
    (function look() { const h1 = document.querySelector('h1'); if (h1 && getComputedStyle(document.documentElement).opacity !== '0') frames[h1.textContent.includes('Nguyễn An') ? 'old' : 'edited']++; requestAnimationFrame(look); })();` }, profilePage);
  await call('Page.navigate', { url: origin + '/nguyen.an?slow=1&__tn__=x' }, profilePage);
  await new Promise((done) => setTimeout(done, 2300));
  const slowRule = await evaluate(profilePage, 'frames'); // another address, so without edits
  await evaluate(popup, `chrome.storage.local.get('tamplebanana.rules.v1').then((v) => chrome.storage.local.set({ 'tamplebanana.rules.v1': [...v['tamplebanana.rules.v1'],
    { id: 'slow', pageKey: '${origin}/nguyen.an?slow=1', originalText: 'Nguyễn An', text: 'Lê Chi', everywhere: true }] }))`);
  await call('Page.reload', {}, profilePage);
  await new Promise((done) => setTimeout(done, 2300));
  const slowFrames = await evaluate(profilePage, 'frames');
  await call('Page.removeScriptToEvaluateOnNewDocument', sampler, profilePage);
  if (!slowRule.old || slowRule.old < 60 || slowFrames.old || slowFrames.edited < 60) throw Error('The original name shows before the edit: ' + JSON.stringify({ slowRule, slowFrames }));
  console.log('Facebook name: not one painted frame shows the original while a slow page loads', JSON.stringify(slowFrames));
  await evaluate(popup, `chrome.storage.local.get('tamplebanana.rules.v1').then((v) => chrome.storage.local.set({ 'tamplebanana.rules.v1': v['tamplebanana.rules.v1'].filter((rule) => rule.id !== 'slow') }))`);
  await call('Page.navigate', { url: origin + '/nguyen.an' }, profilePage);
  await new Promise((done) => setTimeout(done, 900));
  await evaluate(profilePage, `(post(3), new Promise((done) => setTimeout(done, 300)))`);
  const nameRules = await evaluate(popup, `chrome.storage.local.get('tamplebanana.rules.v1').then((v) => v['tamplebanana.rules.v1'].filter((rule) => rule.pageKey.includes('/nguyen.an')).map((rule) => rule.originalText + '>' + rule.text).join())`);
  await evaluate(popup, `chrome.storage.local.get('tamplebanana.rules.v1').then((v) => chrome.storage.local.set({ 'tamplebanana.rules.v1': v['tamplebanana.rules.v1'].filter((rule) => !rule.pageKey.includes('/nguyen.an')) }))`);
  await new Promise((done) => setTimeout(done, 300));
  const namesBack = await names();
  if (was.join() !== 'Nguyễn An,Trần Bình,Hôm qua' || renamedNow !== 'Lê Chi,Lê Chi,Hôm nay,Lê Chi,Hôm qua,Nguyễn An' || !renamedLater.startsWith('Lê Chi,Lê Chi,') || renamedLater.split(',').filter((name) => name === 'Lê Chi').length !== 4
    || !renamedLater.endsWith(',Nguyễn An') || nameRules !== 'Nguyễn An>Lê Chi,Hôm qua>Hôm nay' || namesBack !== 'Nguyễn An,Nguyễn An,Hôm qua,Nguyễn An,Hôm qua,Nguyễn An,Hôm qua,Nguyễn An') {
    throw Error('Editing a name on Facebook failed: ' + JSON.stringify({ was, renamedNow, renamedLater, nameRules, namesBack }, null, 1));
  }
  console.log('Facebook name: one edit covers the title and every post, later posts and reloads included, and leaves other texts and the message box alone');
  await evaluate(popup, `chrome.tabs.remove(${profileTab.id})`);
  await evaluate(popup, 'BananaSites.revoke(BananaSites.siteForUrl(' + JSON.stringify(origin) + '), false)');
  await call('Page.reload', {}, fixture);
  await new Promise((done) => setTimeout(done, 600));
  const original = await evaluate(fixture, 'document.querySelector("#sample").textContent');
  if (original !== 'Hành động') throw Error('Revoked site still modified');
  console.log('Revocation restored original on reload:', original);
  if ((await evaluate(popup, 'chrome.scripting.getRegisteredContentScripts()')).length) throw Error('Revoked script remains registered');
  const other = await page(otherOrigin + '/');
  await new Promise((done) => setTimeout(done, 500));
  const otherTab = (await evaluate(popup, 'chrome.tabs.query({})')).find((item) => item.url === otherOrigin + '/');
  const otherActivated = await evaluate(popup, `chrome.runtime.sendMessage({type:'ACTIVATE_SITE',tabId:${otherTab.id}})`);
  const otherScripts = (await evaluate(popup, 'chrome.scripting.getRegisteredContentScripts()')).flatMap((script) => script.js);
  const picked = await evaluate(popup, `chrome.runtime.sendMessage({type:'START_EDIT',tabId:${otherTab.id}})`);
  const editText = async (selector, text) => {
    await evaluate(popup, `chrome.runtime.sendMessage({type:'START_EDIT',tabId:${otherTab.id}})`);
    await evaluate(other, `(async () => {
      const target = document.querySelector('${selector}');
      target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }));
      target.click();
      await new Promise((done) => setTimeout(done, 100));
      const shadow = document.querySelector('[data-tamplebanana-root]').shadowRoot;
      shadow.querySelector('#value').value = '${text}';
      shadow.querySelector('#apply').click();
      await new Promise((done) => setTimeout(done, 300));
    })()`);
  };
  const longText = 'Đoạn văn đã sửa cũng dài nhiều dòng, và phải xuống dòng trong đúng cột hẹp của đoạn gốc.';
  await editText('#sample', 'Chữ nháp');
  await editText('#sample', 'Chữ mới'); // editing an edited text keeps the page's own text as the original
  await editText('#long', longText);
  await editText('#parts', 'Hết hàng');
  await editText('#mixed a', 'bảng giá cũ'); // then the whole paragraph, which takes that edit over
  await editText('#mixed', 'Hãy xem bảng giá 2027 và quà tặng lớn: trong năm.\\nLiên hệ cửa hàng ngay.');
  const mixedHtml = '<p id="mixed">Hãy xem <a href="#x">bảng giá 2027</a> và <strong>quà tặng lớn</strong>: trong năm.<br>Liên hệ <em>cửa hàng</em> ngay.</p>';
  // A bar whose text the page changes while scrolling: each text has its own edit, and other texts are left alone.
  const pin = (text) => evaluate(other, `(async () => { document.querySelector('#pinned span').firstChild.nodeValue = '${text}'; await new Promise((done) => setTimeout(done, 250)); return document.querySelector('#pinned').textContent; })()`);
  await editText('#pinned span', 'Phần A');
  const pinned = [await pin('Mục 2')];
  await editText('#pinned span', 'Phần B');
  pinned.push(await pin('Mục 3'), await pin('Mục 1'), await pin('Mục 2'));
  await evaluate(popup, `chrome.runtime.sendMessage({type:'START_EDIT',tabId:${otherTab.id}})`);
  const refused = await evaluate(other, `(async () => { const blocks = document.querySelector('#blocks'); blocks.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true })); blocks.click();
    await new Promise((done) => setTimeout(done, 100)); const shadow = document.querySelector('[data-tamplebanana-root]').shadowRoot; shadow.querySelector('#apply').click();
    await new Promise((done) => setTimeout(done, 200)); const error = shadow.querySelector('#error').textContent; shadow.querySelector('#cancel').click(); return error; })()`);
  await call('Page.reload', {}, other);
  await new Promise((done) => setTimeout(done, 800));
  const otherShown = await evaluate(other, `document.querySelector('#sample').textContent`);
  if (!otherActivated?.ok || !picked?.ok || otherShown !== 'Chữ mới' || !otherScripts.includes('modules/text-editor/content/content.js') || otherScripts.some((file) => /messenger|zalo|ads/.test(file))) {
    throw Error('Text editing on another website failed: ' + JSON.stringify({ otherActivated, picked, otherShown, otherScripts }));
  }
  console.log('Another website (http): text is edited and restored after reload, with only the text scripts on the page');
  // The replacement is the page's own text, so it scrolls, wraps, hides and re-renders with the page.
  const flow = await evaluate(other, `(async () => {
    const wait = () => new Promise((done) => setTimeout(done, 150));
    const $ = (id) => document.querySelector(id);
    const rect = (id) => { const range = document.createRange(); range.selectNodeContents($(id)); return range.getBoundingClientRect(); };
    const result = { layers: document.querySelectorAll('[data-tamplebanana-root]').length, long: $('#long').textContent, parts: $('#parts').textContent,
      mixed: $('#mixed').outerHTML, lines: rect('#long').height > 30, inColumn: rect('#long').width <= 300 };
    $('#sample').firstChild.nodeValue = 'Hành động'; await wait();
    result.redrawn = $('#sample').textContent;
    $('#mixed a').firstChild.nodeValue = 'bảng giá mới'; await wait();
    result.mixedRedrawn = $('#mixed').outerHTML;
    const copy = $('#long').cloneNode(); copy.textContent = 'Đoạn văn gốc dài nhiều dòng, xuống dòng trong một cột hẹp.'; $('#long').replaceWith(copy); await wait();
    result.replaced = $('#long').textContent;
    // A page that always puts its own text back must not hang the tab.
    new MutationObserver(() => { if ($('#sample').textContent !== 'Hành động') $('#sample').textContent = 'Hành động'; }).observe($('#sample'), { childList: true, characterData: true, subtree: true });
    $('#sample').firstChild.nodeValue = 'Hành động'; await wait();
    return result;
  })()`);
  const rules = await evaluate(popup, `chrome.storage.local.get('tamplebanana.rules.v1').then((v) => v['tamplebanana.rules.v1'].filter((rule) => rule.pageKey.startsWith('${otherOrigin}')).map((rule) => rule.originalText + '>' + rule.text))`);
  await evaluate(popup, `chrome.storage.local.set({ 'tamplebanana.rules.v1': [] })`);
  await new Promise((done) => setTimeout(done, 300));
  const undone = await evaluate(other, `[document.querySelector('#parts').textContent, document.querySelector('#parts').childNodes.length, document.querySelector('#long').textContent, document.querySelector('#pinned').textContent].join('|')`);
  const mixedAfter = await evaluate(other, `document.querySelector('#mixed').innerHTML`);
  if (flow.layers || flow.long !== longText || flow.parts !== 'Hết hàng' || !flow.lines || !flow.inColumn || flow.redrawn !== 'Chữ mới' || flow.replaced !== longText
    || rules.length !== 6 || rules[0] !== 'Hành động>Chữ mới' || undone !== 'Còn 5 sản phẩm|3|Đoạn văn gốc dài nhiều dòng, xuống dòng trong một cột hẹp.|Mục 1'
    || flow.mixed !== mixedHtml || flow.mixedRedrawn !== mixedHtml || mixedAfter !== 'Xem <a href="#x">bảng giá mới</a> và\n    <strong>quà tặng</strong>: trong tháng.<br>Liên hệ <em>cửa hàng</em> nhé.' || pinned.join() !== 'Mục 2,Mục 3,Phần A,Phần B' || !refused) {
    throw Error('Edited text does not follow the page: ' + JSON.stringify({ flow, rules, undone, mixedAfter, pinned, refused }, null, 1));
  }
  console.log('Edited text follows the page: wraps, keeps links and bold, leaves other texts of a changing bar alone, and removing the edit brings the original back');
  await evaluate(popup, `BananaSites.revoke(BananaSites.siteForUrl('${otherOrigin}'), false).then(() => chrome.storage.local.remove(['tamplebanana.rules.v1', 'banana.appliedEdits.v1']))`);
  const ads = await page(adsOrigin + '/adsmanager/manage/campaigns?act=fixture');
  await new Promise((done) => setTimeout(done, 500));
  const adsTab = (await evaluate(popup, 'chrome.tabs.query({})')).find((item) => item.url?.startsWith(adsOrigin + '/adsmanager/'));
  if (!adsTab) throw Error('Ads fixture not found');
  const activated = await evaluate(popup, `chrome.runtime.sendMessage({type:'ACTIVATE_SITE',tabId:${adsTab.id}})`);
  if (!activated?.ok) throw Error('Ads site activation failed');
  const scan = await evaluate(popup, `chrome.tabs.sendMessage(${adsTab.id},{type:'SCAN_FB_ADS_CAMPAIGNS'})`);
  if (!scan?.ok || scan.detectedColumns.length !== 7 || scan.campaigns[0]?.values.amountSpent !== '36') throw Error('Ads scan failed');
  // Renaming a column and a campaign with Edit page text must not blind the scan.
  const adsPage = adsOrigin + '/adsmanager/manage/campaigns?act=fixture';
  const renames = [['[role=columnheader]:nth-of-type(5)', 'Số tiền đã chi tiêu', 'Tiền', 'span'], ['[role=gridcell]:nth-of-type(1)', 'Sample campaign', 'Tên khác', 'span']]
    .map(([selector, originalText, text, tagName]) => ({ id: selector, pageKey: adsPage, selector, originalText, text, tagName }));
  await evaluate(popup, `chrome.storage.local.set({ 'tamplebanana.rules.v1': ${JSON.stringify(renames)} })`);
  await new Promise((done) => setTimeout(done, 300));
  const renamed = await evaluate(ads, `document.querySelector('[role=grid]').textContent`);
  const rescan = await evaluate(popup, `chrome.tabs.sendMessage(${adsTab.id},{type:'SCAN_FB_ADS_CAMPAIGNS'})`);
  if (!renamed.includes('Tiền') || renamed.includes('Số tiền đã chi tiêu') || !renamed.includes('Tên khác') || JSON.stringify(rescan) !== JSON.stringify(scan)) {
    throw Error('Ads scan after renaming failed: ' + JSON.stringify({ renamed, rescan }));
  }
  await evaluate(popup, `chrome.storage.local.remove('tamplebanana.rules.v1')`);
  await new Promise((done) => setTimeout(done, 300));
  console.log('Ads scan still reads a table whose column and campaign were renamed with Edit page text');
  const campaign = scan.campaigns[0];
  const override = { key: campaign.key, accountId: campaign.accountId, originalCampaignName: campaign.originalCampaignName,
    originalValues: campaign.originalValues, values: { ...campaign.values, amountSpent: '99' } };
  await evaluate(popup, `TampleAdsStorage.save(${JSON.stringify(override)})`);
  const applied = await evaluate(popup, `chrome.tabs.sendMessage(${adsTab.id},${JSON.stringify({ type: 'APPLY_FB_ADS_OVERRIDE', override })})`);
  if (!applied?.ok) throw Error('Ads apply failed');
  const display = await evaluate(ads, `({ amount: document.querySelectorAll('[role=gridcell]')[4].textContent, notice: !!document.querySelector('[data-tamplebanana-root="ads-indicator"]') })`);
  if (display.amount !== '99' || display.notice) throw Error('Local edit or unexpected status notice');
  await call('Page.reload', {}, ads);
  await new Promise((done) => setTimeout(done, 800));
  if (await evaluate(ads, `document.querySelectorAll('[role=gridcell]')[4].textContent`) !== '99') throw Error('Ads reload failed');
  await evaluate(popup, `TampleAdsStorage.remove(${JSON.stringify(override.key)})`);
  const reset = await evaluate(popup, `chrome.tabs.sendMessage(${adsTab.id},${JSON.stringify({ type: 'RESET_FB_ADS_OVERRIDE', key: override.key, originalValues: override.originalValues })})`);
  if (!reset?.ok || await evaluate(ads, `document.querySelectorAll('[role=gridcell]')[4].textContent`) !== '36') throw Error('Ads reset failed');
  console.log('Ads fixture: seven fields scanned; apply, reload and reset verified with no status notice');
  const virtual = await page(adsOrigin + '/adsmanager/manage/campaigns?act=virtual&virtual=1');
  await new Promise((done) => setTimeout(done, 500));
  const virtualTab = (await evaluate(popup, 'chrome.tabs.query({})')).find((item) => item.url?.includes('virtual=1'));
  if (!virtualTab) throw Error('Virtual fixture missing');
  const virtualScan = await evaluate(popup, `chrome.tabs.sendMessage(${virtualTab.id},{type:'SCAN_FB_ADS_CAMPAIGNS'})`);
  if (!virtualScan?.ok || virtualScan.campaigns[0]?.values.amountSpent !== '36') throw Error('Virtual Ads scan failed');
  console.log('Virtual Ads grid: spend column scanned');

  const messenger = await page(adsOrigin + '/messages/t/');
  await new Promise((done) => setTimeout(done, 600));
  const messengerTab = (await evaluate(popup, 'chrome.tabs.query({})')).find((item) => item.url?.startsWith(adsOrigin + '/messages/'));
  if (!messengerTab) throw Error('Messenger fixture missing');
  await evaluate(popup, `chrome.runtime.sendMessage({type:'ACTIVATE_SITE',tabId:${messengerTab.id}})`);
  await evaluate(popup, `BananaMessengerSettings.save({ accountName: 'Test Shop', apiBase: ${JSON.stringify(crmApi + '/')}, token: 'verify-token' })`);
  // Names changed with Edit page text must reach neither the profile check nor the CRM.
  const fakeNames = [['Khách A', 'Tên giả'], ['Test Shop', 'Another Shop']].map(([originalText, text]) => ({ id: originalText, pageKey: adsOrigin + '/messages/t/', originalText, text, everywhere: true }));
  await evaluate(popup, `chrome.storage.local.set({ 'tamplebanana.rules.v1': ${JSON.stringify(fakeNames)} })`);
  await new Promise((done) => setTimeout(done, 300));
  if (!await evaluate(messenger, `document.body.textContent.includes('Tên giả')`)) throw Error('Messenger name was not changed on the page');
  const mismatch = await evaluate(popup, `chrome.tabs.sendMessage(${messengerTab.id},{type:'SCAN_MESSENGER',accountName:'Another Shop'})`);
  if (mismatch?.error !== 'account-mismatch') throw Error('Messenger profile check failed: ' + JSON.stringify(mismatch));
  const messengerScan = await evaluate(popup, `chrome.tabs.sendMessage(${messengerTab.id},{type:'SCAN_MESSENGER',accountName:'Test Shop',maxContacts:2})`);
  const posted = crmRequests.find((item) => item.method === 'POST');
  const first = posted?.body.contacts.find((contact) => contact.conversation_id === '111');
  if (!messengerScan?.ok || messengerScan.saved !== 2 || posted.authorization !== 'Bearer verify-token' || posted.url !== '/api/messenger/contacts/sync'
    || posted.body.facebook_account_name !== 'Test Shop' || first?.contact_name !== 'Khách A' || first.last_message_label !== '5 tuần trước'
    || Math.abs(Date.now() - 35 * 864e5 - Date.parse(first.last_message_at)) > 60000) {
    throw Error('Messenger sync failed: ' + JSON.stringify({ messengerScan, posted }));
  }
  await evaluate(popup, `chrome.storage.local.remove('tamplebanana.rules.v1')`);
  console.log('Messenger: profile checked, 2 conversations synced to the CRM with last-message time');
  await call('Page.reload', {}, popup);
  await new Promise((done) => setTimeout(done, 600));
  const messengerPanel = await evaluate(popup, `(() => { document.querySelector('#menu-messenger').click();
    const panel = document.querySelector('#messenger-panel');
    return { visible: getComputedStyle(panel).display !== 'none', status: document.querySelector('#messenger-status').textContent }; })()`);
  await new Promise((done) => setTimeout(done, 200));
  const messengerStatus = await evaluate(popup, `document.querySelector('#messenger-status').textContent`);
  if (!messengerPanel.visible || !messengerStatus.includes('Test Shop')) throw Error('Messenger popup tab failed: ' + JSON.stringify({ messengerPanel, messengerStatus }));
  console.log('Messenger popup tab visible on any page:', messengerStatus);
  // The Bulk tab's own account-name confirmation is scoped separately from the Scan tab's settings.accountName.
  await evaluate(popup, `chrome.storage.local.set({ 'banana.messenger.bulkAccountName': 'Test Shop' })`);
  const dashboard = await page(`chrome-extension://${id}/modules/messenger-crm/dashboard/dashboard.html`);
  await new Promise((done) => setTimeout(done, 800));
  const table = await evaluate(dashboard, `({ rows: document.querySelectorAll('#contacts-body tr:not(.empty)').length, total: document.querySelector('#contact-count').textContent,
    last: document.querySelector('#contacts-body tr td:nth-child(4)')?.title })`);
  if (table.rows !== 2 || table.total !== '2' || !table.last?.includes('tuần')) throw Error('Messenger dashboard failed: ' + JSON.stringify(table));
  const dashboardLang = await evaluate(dashboard, `(async () => {
    const english = { rawKeys: [...document.querySelectorAll('body *')].filter((el) => !el.children.length && /^[a-z]+(\\.[a-zA-Z]+)+$/.test(el.textContent.trim())).map((el) => el.textContent.trim()), title: document.querySelector('h1').textContent, page: document.querySelector('#page-info').textContent };
    document.querySelector('[data-lang-option="vi"]').click();
    await new Promise((done) => setTimeout(done, 150));
    return { english, vietnamese: document.querySelector('h1').textContent, page: document.querySelector('#page-info').textContent };
  })()`);
  await new Promise((done) => setTimeout(done, 200));
  const popupFollowed = await evaluate(popup, `document.querySelector('#menu-basic strong').textContent`);
  if (dashboardLang.english.rawKeys.length || dashboardLang.english.title !== 'Messenger contacts' || dashboardLang.vietnamese !== 'Khách Messenger' || !dashboardLang.page.startsWith('Trang')
    || popupFollowed !== 'Sửa chữ trên trang') throw Error('Dashboard language failed: ' + JSON.stringify({ dashboardLang, popupFollowed }));
  console.log('Language: dashboard opened in English; switching it to VI also switched the popup');
  console.log('Messenger dashboard: CRM list rendered');

  // A full scan resumes an interrupted one (skips the IDs it already saved), and the automatic top-100 scan that
  // fires when Messenger reloads must not stop it.
  await evaluate(popup, `chrome.storage.local.set({ 'banana.messenger.scanProgress': { account: 'Test Shop', ids: ['111'] } })`);
  const postsBefore = crmRequests.filter((item) => item.method === 'POST').length;
  // The scan starts with Messenger hidden: that time does not count as waiting. A conversation that loads late is saved.
  const setVisibility = (state) => evaluate(popup, `chrome.scripting.executeScript({ target: { tabId: ${messengerTab.id} }, args: ['${state}'],
    func: (value) => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value }) }).then(() => true)`);
  await call('Page.bringToFront', {}, messenger); // a tab really in the back runs its timers slowly and at random
  await setVisibility('hidden');
  // The scan can outlast one CDP call: keep the result in a global and poll.
  await evaluate(popup, `(globalThis.fullScan = null, chrome.tabs.sendMessage(${messengerTab.id},{type:'SCAN_MESSENGER',accountName:'Test Shop'}).then((r) => { globalThis.fullScan = r; }), true)`);
  await new Promise((done) => setTimeout(done, 800));
  const autoDuring = await evaluate(popup, `Promise.race([chrome.tabs.sendMessage(${messengerTab.id},{type:'SCAN_MESSENGER',accountName:'Test Shop',maxContacts:100,auto:true}),
    new Promise((done) => setTimeout(() => done('waited behind the full scan'), 3000))])`);
  await new Promise((done) => setTimeout(done, 14000)); // well past the 3 rounds the test build waits
  const endedHidden = await evaluate(popup, 'globalThis.fullScan');
  await evaluate(messenger, `(document.querySelector('[role=grid] > div').insertAdjacentHTML('beforeend', ${JSON.stringify(messengerRow('333', 'Khách C', '1 năm trước'))}), true)`);
  await setVisibility('visible');
  let resumed = null;
  for (let tries = 0; !resumed && tries < 60; tries++) {
    await new Promise((done) => setTimeout(done, 1000));
    resumed = await evaluate(popup, 'globalThis.fullScan');
  }
  const resumePosts = crmRequests.filter((item) => item.method === 'POST').slice(postsBefore).flatMap((item) => item.body.contacts.map((contact) => contact.conversation_id));
  const progressLeft = await evaluate(popup, `chrome.storage.local.get('banana.messenger.scanProgress')`);
  if (autoDuring?.error !== 'scan-running' || !resumed?.ok || resumed.stopped || resumed.skipped !== 1 || endedHidden || resumePosts.join() !== '222,333'
    || progressLeft['banana.messenger.scanProgress']) {
    throw Error('Messenger resume failed: ' + JSON.stringify({ autoDuring, endedHidden, resumed, resumePosts, progressLeft }));
  }
  console.log('Messenger: full scan resumed (skipped 1 saved), auto scan did not stop it, progress cleared at the end');
  console.log('Messenger: a full scan waits 5 minutes at the list end, not counting time hidden, and saves late conversations');
  await call('Page.bringToFront', {}, dashboard); // where the operator is for everything below
  // The tests below expect only the two original contacts in the CRM.
  for (const { body } of crmRequests) if (body?.contacts) body.contacts = body.contacts.filter((contact) => contact.conversation_id !== '333');

  const crmSettings = { accountName: 'Test Shop', apiBase: crmApi + '/', token: 'verify-token' };
  await evaluate(dashboard, `BananaCrmApi.listUnsent(${JSON.stringify(crmSettings)}, {page:1, perPage:10, since:'2026-01-01', until:'2026-12-31'})`);
  const listUnsentReq = crmRequests.findLast((item) => item.method === 'GET' && item.url.includes('unsent_only=1'));
  if (!listUnsentReq || !listUnsentReq.url.includes('last_message_from=2026-01-01') || !listUnsentReq.url.includes('last_message_to=2026-12-31')) {
    throw Error('listUnsent request failed: ' + JSON.stringify(listUnsentReq));
  }
  await evaluate(dashboard, `BananaCrmApi.markSent(${JSON.stringify(crmSettings)}, '222', 'attempt-xyz')`);
  const markSentReq = crmRequests.findLast((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url));
  if (!markSentReq || !markSentReq.url.endsWith('/messenger/contacts/222/mark-sent') || markSentReq.authorization !== 'Bearer verify-token'
    || JSON.stringify(markSentReq.body) !== JSON.stringify({ facebook_account_name: 'Test Shop', attempt_id: 'attempt-xyz' })) {
    throw Error('markSent request failed: ' + JSON.stringify(markSentReq));
  }
  console.log('CRM API client: listUnsent filtered by unsent_only/date range, markSent posted to the mark-sent endpoint');

  // Image attachment: a 1x1 PNG attached to the composer before Send, and the text-only path left untouched by it.
  // Navigate to a conversation-specific URL so sendMessage's conversationId check passes.
  await call('Page.navigate', { url: adsOrigin + '/messages/t/222' }, messenger);
  await new Promise((done) => setTimeout(done, 600));
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const pngBytes = Buffer.from(pngBase64, 'base64').length;
  const withImage = await evaluate(popup, `chrome.tabs.sendMessage(${messengerTab.id},${JSON.stringify({ type: 'SEND_MESSENGER_MESSAGE', text: 'Chào bạn', conversationId: '222', imageBase64: pngBase64, imageMime: 'image/png' })})`);
  const afterImage = await evaluate(messenger, `({ sent: window.__lastSent, title: document.title })`);
  if (!withImage?.ok || afterImage.sent !== 'Chào bạn' || afterImage.title !== 'attached:' + pngBytes) {
    throw Error('Messenger image attach failed: ' + JSON.stringify({ withImage, afterImage }));
  }
  const titleBeforeTextOnly = afterImage.title;
  const textOnly = await evaluate(popup, `chrome.tabs.sendMessage(${messengerTab.id},${JSON.stringify({ type: 'SEND_MESSENGER_MESSAGE', text: 'Chào bạn', conversationId: '222' })})`);
  const titleAfterTextOnly = await evaluate(messenger, 'document.title');
  if (!textOnly?.ok || titleAfterTextOnly !== titleBeforeTextOnly) {
    throw Error('Messenger text-only send unexpectedly touched the attach signal: ' + JSON.stringify({ textOnly, titleAfterTextOnly }));
  }
  console.log('Messenger: image attached to the composer before sending; text-only send leaves the attach signal untouched');

  // Bulk-send tab (Task 3): its own listUnsent-backed list, a live text+image preview. bulk-send.js loaded the list
  // when the dashboard page was parsed, before the mark-sent call above; opening the tab must reload it, so "222" is
  // gone. Compares distinct ids: the fixture's sync history can hold duplicate rows.
  const bulkTab = await evaluate(dashboard, `(() => {
    document.querySelector('#bulk-tab').click();
    return { bulkHidden: document.querySelector('#bulk-panel').hidden, scanHidden: document.querySelector('#scan-panel').hidden };
  })()`);
  const bulkList = await pollUntil(() => evaluate(dashboard, `({ ids: [...new Set([...document.querySelectorAll('#bulk-contacts-body input[type=checkbox]')].map((box) => box.value))].join(), pagerHidden: document.querySelector('#bulk-pager').hidden })`),
    (list) => list.ids === '111', 20);
  if (bulkTab.bulkHidden || !bulkTab.scanHidden || bulkList.ids !== '111' || !bulkList.pagerHidden) {
    throw Error('Bulk tab list failed: ' + JSON.stringify({ bulkTab, bulkList }));
  }
  console.log('Bulk tab: opening it reloads the listUnsent list (a contact sent meanwhile is gone), pager hidden for one page');

  await evaluate(dashboard, `(() => {
    const input = document.querySelector('#bulk-message-text');
    input.value = 'Xin chào';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  let previewText;
  for (let tries = 0; tries < 10; tries++) {
    previewText = await evaluate(dashboard, `document.querySelector('#bulk-preview-text').textContent`);
    if (previewText === 'Xin chào') break;
    await new Promise((done) => setTimeout(done, 100));
  }
  if (previewText !== 'Xin chào') throw Error('Bulk live text preview failed: ' + previewText);
  console.log('Bulk tab: live text preview tracks the message as it is typed');

  const bulkImagePath = join(profile, 'bulk-fixture.png');
  writeFileSync(bulkImagePath, Buffer.from(pngBase64, 'base64'));
  async function attachBulkImage() {
    const { root: bulkRoot } = await call('DOM.getDocument', {}, dashboard);
    const { nodeId: bulkImageNodeId } = await call('DOM.querySelector', { nodeId: bulkRoot.nodeId, selector: '#bulk-message-image' }, dashboard);
    await call('DOM.setFileInputFiles', { files: [bulkImagePath], nodeId: bulkImageNodeId }, dashboard);
    await evaluate(dashboard, `document.querySelector('#bulk-message-image').dispatchEvent(new Event('change', { bubbles: true }))`);
  }
  await attachBulkImage();
  let bulkImagePreview;
  for (let tries = 0; tries < 10; tries++) {
    bulkImagePreview = await evaluate(dashboard, `({ hidden: document.querySelector('#bulk-preview-image').hidden, src: document.querySelector('#bulk-preview-image').src })`);
    if (bulkImagePreview.hidden === false && bulkImagePreview.src.startsWith('data:image/png')) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  if (bulkImagePreview.hidden !== false || !bulkImagePreview.src.startsWith('data:image/png')) throw Error('Bulk live image preview failed: ' + JSON.stringify(bulkImagePreview));
  console.log('Bulk tab: live image preview updates after attaching a file');

  // Task 4: the send loop. Opens each unsent contact's own conversation tab, sends, marks sent on the (idempotent)
  // backend, closes the tab, waits, repeats — until recipientCount is reached or stop() is called. The CRM API client
  // check above already marked "222" sent directly, so reset sentIds for a clean 2-contact unsent pool.
  await evaluate(popup, `(globalThis.__messengerOpens = [], chrome.tabs.onCreated.addListener((tab) => {
    const url = tab.url || tab.pendingUrl || '';
    if (url.includes('/messages/t/') && !url.endsWith('/messages/t/')) globalThis.__messengerOpens.push(tab.id);
  }), true)`);

  // The send scenarios are slow (each send really waits), and the groups below do not depend on each other. PART=1..8
  // runs one group, so eight processes can cover them in parallel; without PART everything runs.
  const part = (number) => !process.env.PART || process.env.PART === String(number);
  if (part(1)) {
  // Scenario 1: a normal run sends to both unsent contacts, marks each sent exactly once, and empties the bulk list.
  sentIds.clear();
  // The displayed list follows the composed message, so the composer must hold the one this run sends.
  await evaluate(dashboard, `(document.querySelector('#bulk-message-text').value = 'Chào', document.querySelector('#bulk-message-image').value = '', true)`);
  // Is the contact still in the table when the backend has answered, and gone after that?
  await evaluate(dashboard, `(() => { globalThis.__order = []; const save = BananaCrmApi.markSent; BananaCrmApi.markSent = async (...args) => {
    const answer = await save(...args); __order.push(args[1] + ' ' + !!document.querySelector('#bulk-contacts-body input[value="' + args[1] + '"]')); return answer; }; })()`);
  const markSentBefore1 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).length;
  await evaluate(dashboard, `(globalThis.__run1 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:2,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run1 = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run1'), (value) => value === true);
  const markSentDuring1 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).slice(markSentBefore1);
  // Also checks #bulk-contact-count reflects the server's true remaining total (0) after run()'s
  // own loadBulkContacts(1) resync, not a value corrupted down to the (now-empty) current page array's length.
  const bulkAfterRun1 = await evaluate(dashboard, `({ rows: document.querySelectorAll('#bulk-contacts-body tr:not(.empty)').length, status: document.querySelector('#bulk-status').textContent,
    contactCount: document.querySelector('#bulk-contact-count').textContent })`);
  if (markSentDuring1.length !== 2 || markSentDuring1.map((item) => item.url.match(/contacts\/([^/?]+)\/mark-sent$/)[1]).sort().join() !== '111,222'
    || bulkAfterRun1.rows !== 0 || !bulkAfterRun1.status.includes('2') || bulkAfterRun1.contactCount !== '0') {
    throw Error('Bulk send scenario 1 (normal run) failed: ' + JSON.stringify({ markSentDuring1, bulkAfterRun1 }));
  }
  const order = await evaluate(dashboard, `__order.sort().join() + ' gone ' + [...runGone].sort().join()`);
  if (order !== '111 true,222 true gone 111,222') throw Error('A contact left the table before the backend saved the send: ' + order);
  console.log('Bulk send: a contact leaves the table only after the backend has saved the send');
  console.log('Bulk send: run() sends to both unsent contacts, marks each sent once, empties the contact list and resyncs the displayed counts');

  // Scenario 2: the backend's mark-sent fails every time. The message already went out for contact 1, so the exhausted
  // retry must halt the WHOLE run (not skip to contact 2) — never let a sent message go untracked.
  sentIds.clear();
  failMarkSent = true;
  const opensBefore2 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  await evaluate(dashboard, `(globalThis.__run2 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:2,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run2 = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run2'), (value) => value === true);
  const kept2 = await evaluate(dashboard, `runGone.size === 0 && !!document.querySelector('#bulk-contacts-body input[value="111"]')`);
  if (!kept2) throw Error('A contact whose send the backend did not save left the table');
  failMarkSent = false;
  const opensAfter2 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  const statusClass2 = await evaluate(dashboard, `document.querySelector('#bulk-status').className`);
  if (opensAfter2 - opensBefore2 !== 1 || sentIds.size !== 0 || !statusClass2.includes('error')) {
    throw Error('Bulk send scenario 2 (mark-sent always fails) failed: ' + JSON.stringify({ opened: opensAfter2 - opensBefore2, sentIds: [...sentIds], statusClass2 }));
  }
  console.log('Bulk send: exhausted mark-sent retries halt the whole run after exactly one tab, nothing left marked sent');

  // Scenario 3: recipientCount larger than the unsent pool still finishes (does not hang), sending to every contact
  // EXACTLY ONCE EACH — the CRM fixture's sync history has a duplicate row for "222" (an earlier, unrelated
  // full-scan-resume test resynced it, and the fixture's GET handler doesn't dedupe), so this is also the regression
  // test for fetchBatch's own de-dup: without it, "222" would be queued and messaged twice in a single run.
  sentIds.clear();
  const markSentBefore3 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).length;
  const opensBefore3 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  await evaluate(dashboard, `(globalThis.__run3 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:50,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run3 = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run3'), (value) => value === true);
  const markSentDuring3 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).slice(markSentBefore3);
  const opensAfter3 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  const statusClass3 = await evaluate(dashboard, `document.querySelector('#bulk-status').className`);
  if (markSentDuring3.length !== 2 || markSentDuring3.map((item) => item.url.match(/contacts\/([^/?]+)\/mark-sent$/)[1]).sort().join() !== '111,222'
    || opensAfter3 - opensBefore3 !== 2 || sentIds.size !== 2 || !statusClass3.includes('success')) {
    throw Error('Bulk send scenario 3 (recipientCount over pool size, duplicate sync row) failed: '
      + JSON.stringify({ markSentDuring3, opened: opensAfter3 - opensBefore3, sentIds: [...sentIds], statusClass3 }));
  }
  console.log('Bulk send: recipientCount above the unsent pool size still finishes, messaging each distinct contact exactly once despite a duplicate sync row');

  // Both contacts just got "Chào": the same message again reaches nobody, even ticked ones; a different one reaches both.
  const runAndMarks = async (options) => {
    const before = crmRequests.length;
    await evaluate(dashboard, `(globalThis.__runSame = null, BananaBulkSend.run({image:null,recipientCount:50,messagesPerContact:1,delaySeconds:0.05,...${JSON.stringify(options)}}).then(() => { globalThis.__runSame = true; }), true)`);
    await pollUntil(() => evaluate(dashboard, 'globalThis.__runSame'), (value) => value === true);
    return crmRequests.slice(before).filter((item) => /\/mark-sent$/.test(item.url)).map((item) => item.body.message);
  };
  const ticked = [{ conversation_id: '111', contact_name: 'A', conversation_url: adsOrigin + '/messages/t/111', last_sent_message_key: sentKeys.get('111') }];
  const same = [await runAndMarks({ text: 'Chào' }), await runAndMarks({ text: 'Chào', contacts: ticked })];
  const sameStatus = await evaluate(dashboard, `document.querySelector('#bulk-status').textContent`);
  const different = await runAndMarks({ text: 'Khác' });
  if (same.flat().length || !sameStatus.includes('Không gửi') || different.join() !== 'Khác,Khác') {
    throw Error('Bulk send same-message block failed: ' + JSON.stringify({ same, sameStatus, different }));
  }
  console.log('Bulk send: a contact whose last message is identical is not sent to again; a different message is, and its text is recorded');

  // Scenario 4: stop() while the first contact's tab is still open must prevent a second tab from ever opening.
  sentIds.clear();
  const opensBefore4 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  await evaluate(dashboard, `(globalThis.__run4 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:2,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run4 = true; }), true)`);
  // Wait for confirmation that the first contact's tab has actually opened before stopping, so the test deterministically
  // exercises "stop while contact 1 is in flight" instead of racing stop() against fetchBatch's own async work.
  await pollUntil(() => evaluate(popup, 'globalThis.__messengerOpens').then((opens) => opens.length), (length) => length > opensBefore4);
  // Stop answers at once, a stopped run does not claim success, and leaving the page mid-run asks for confirmation.
  // Not on a page nobody has touched, such as one a schedule opened: Chrome refuses and logs an error.
  const leaving = `const leave = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(leave);`;
  const untouched = await evaluate(dashboard, `(() => { ${leaving} return { active: navigator.userActivation.hasBeenActive, warns: leave.defaultPrevented }; })()`);
  if (untouched.active || untouched.warns) throw Error('An untouched page asks before leaving: ' + JSON.stringify(untouched));
  await call('Runtime.evaluate', { expression: '1', userGesture: true }, dashboard);
  const stopping4 = await evaluate(dashboard, `(() => {
    BananaBulkSend.stop();
    ${leaving}
    return { text: document.querySelector('#bulk-status').textContent, warnsOnLeave: leave.defaultPrevented };
  })()`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run4'), (value) => value === true);
  const opensAfter4 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  const status4 = await evaluate(dashboard, `({ text: document.querySelector('#bulk-status').textContent, className: document.querySelector('#bulk-status').className })`);
  if (!stopping4.text.includes('Đang dừng') || !stopping4.warnsOnLeave || !status4.text.includes('Đã dừng theo yêu cầu') || status4.className.includes('success')) {
    throw Error('Bulk send scenario 4 (stop feedback) failed: ' + JSON.stringify({ stopping4, status4 }));
  }
  if (opensAfter4 - opensBefore4 !== 1) throw Error('Bulk send scenario 4 (stop mid-run) failed: opened ' + (opensAfter4 - opensBefore4) + ' tab(s), expected 1');
  console.log('Bulk send: stop() during the first contact prevents a second tab from ever opening');

  // Scenario 5: Messenger ignores the pasted image (attachImage returns image-paste-failed). The message was
  // never sent, so the contact must never be marked sent, and must still be in the unsent pool for the next run.
  sentIds.clear();
  messengerPage = buildMessengerPage({ pasteImage: false });
  await evaluate(dashboard, `(globalThis.__run5 = null, BananaBulkSend.run({text:'Chào',image:{base64:${JSON.stringify(pngBase64)},mime:'image/png'},recipientCount:1,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run5 = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run5'), (value) => value === true);
  messengerPage = buildMessengerPage();
  // Checks the FINAL status (text and class), not just that the contact stayed unsent — a per-contact skip message
  // that gets silently overwritten by a success-styled "done" summary would hide the failure from the operator.
  const status5 = await evaluate(dashboard, `({ text: document.querySelector('#bulk-status').textContent, className: document.querySelector('#bulk-status').className })`);
  if (sentIds.size !== 0 || !status5.text.includes('0/1') || status5.className.includes('success') || !status5.className.includes('error')) {
    throw Error('Bulk send scenario 5 (image paste ignored) failed: ' + JSON.stringify({ sentIds: [...sentIds], status5 }));
  }
  await evaluate(dashboard, `(globalThis.__run5b = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:1,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run5b = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run5b'), (value) => value === true);
  if (sentIds.size !== 1) throw Error('Bulk send scenario 5 follow-up failed: the contact was not still findable in the unsent pool: ' + JSON.stringify([...sentIds]));
  console.log('Bulk send: a send failure (image paste ignored) never marks the contact sent, and it stays unsent for the next run');

  }
  if (part(2)) {
  // Scenario 6: messagesPerContact repeats must re-attach the image on every repeat, not just the first — proven by
  // the fixture's paste handler attaching once per repeat.
  sentIds.clear();
  const opensBefore6 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  await evaluate(dashboard, `(globalThis.__run6 = null, BananaBulkSend.run({text:'Chào',image:{base64:${JSON.stringify(pngBase64)},mime:'image/png'},recipientCount:1,messagesPerContact:2,delaySeconds:0.05}).then(() => { globalThis.__run6 = true; }), true)`);
  // Read window.__attachCount via the extension's own chrome.scripting API against the exact tab id the onCreated
  // listener already captured, rather than racing to discover-and-attach a second raw CDP session by URL: that
  // approach found the right page but was fragile under real-run timing (sometimes read before the race settled).
  await pollUntil(() => evaluate(popup, 'globalThis.__messengerOpens').then((opens) => opens.length), (length) => length > opensBefore6);
  const sendTabId6 = (await evaluate(popup, 'globalThis.__messengerOpens')).at(-1);
  const attachCount6 = await pollUntil(
    // world: 'MAIN' — the page's paste handler sets window.__attachCount in the page's own main world, not the
    // isolated world chrome.scripting.executeScript injects into by default.
    () => evaluate(popup, `chrome.scripting.executeScript({ target: { tabId: ${sendTabId6} }, world: 'MAIN', func: () => window.__attachCount || 0 })
      .then((results) => results[0]?.result || 0).catch(() => 0)`),
    (count) => count >= 2
  );
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run6'), (value) => value === true);
  if (attachCount6 !== 2) throw Error('Bulk send scenario 6 (repeat re-attach) failed: the image was attached ' + attachCount6 + ' time(s), expected 2');
  console.log('Bulk send: messagesPerContact repeats re-attach the image each time, not just once');

  // Scenario 7 (added on review): messagesPerContact: 2, repeat 1 sends but repeat 2 fails (the fixture's composer
  // refuses input after the first Send). The contact already received one real message, so it MUST
  // still be marked sent — a partial send is still a send — and the final status must warn instead of claiming
  // silent success.
  sentIds.clear();
  messengerPage = buildMessengerPage({ failSecondSend: true });
  const markSentBefore7 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).length;
  await evaluate(dashboard, `(globalThis.__run7 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:1,messagesPerContact:2,delaySeconds:0.05}).then(() => { globalThis.__run7 = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run7'), (value) => value === true);
  messengerPage = buildMessengerPage();
  const markSentDuring7 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).slice(markSentBefore7);
  const status7 = await evaluate(dashboard, `({ text: document.querySelector('#bulk-status').textContent, className: document.querySelector('#bulk-status').className })`);
  if (markSentDuring7.length !== 1 || sentIds.size !== 1 || status7.className.includes('success') || !status7.className.includes('error')) {
    throw Error('Bulk send scenario 7 (partial-send tracking) failed: ' + JSON.stringify({ markSentDuring7, sentIds: [...sentIds], status7 }));
  }
  console.log('Bulk send: a mid-repeat send failure after a real send still marks the contact sent, with a non-success status warning the operator');

  // Scenario 8 (second final-review fix round): the tab's content script is confirmed alive (ensureScanner already
  // succeeded, and it's actively polling for the composer — composerDelayMs holds the composer back) when the tab is
  // killed outright, so chrome.tabs.sendMessage REJECTS rather than resolving an error object. Unlike scenario 6/7's
  // leaveOnClick cases (Send was clicked before the channel died — real evidence of an attempt), here Send was never
  // clicked: zero evidence any message went out, so the contact must NOT be marked sent.
  sentIds.clear();
  messengerPage = buildMessengerPage({ composerDelayMs: 2000 });
  const opensBefore8 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  const markSentBefore8 = crmRequests.filter((item) => /\/mark-sent$/.test(item.url)).length;
  await evaluate(dashboard, `(globalThis.__run8 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:1,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run8 = true; }), true)`);
  await pollUntil(() => evaluate(popup, 'globalThis.__messengerOpens').then((opens) => opens.length), (length) => length > opensBefore8);
  const sendTabId8 = (await evaluate(popup, 'globalThis.__messengerOpens')).at(-1);
  await new Promise((done) => setTimeout(done, 200)); // inside the 2000ms composer delay: the content script is alive and polling, but Send cannot exist yet
  await evaluate(popup, `chrome.tabs.remove(${sendTabId8}).catch(() => {})`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run8'), (value) => value === true);
  messengerPage = buildMessengerPage();
  const markSentDuring8 = crmRequests.filter((item) => /\/mark-sent$/.test(item.url)).slice(markSentBefore8);
  const status8 = await evaluate(dashboard, `({ text: document.querySelector('#bulk-status').textContent, className: document.querySelector('#bulk-status').className })`);
  if (markSentDuring8.length !== 0 || sentIds.size !== 0 || status8.className.includes('success')) {
    throw Error('Bulk send scenario 8 (tab killed before Send is ever clicked) failed: ' + JSON.stringify({ markSentDuring8, sentIds: [...sentIds], status8 }));
  }
  console.log('Bulk send: a tab killed before Send is ever clicked is never marked sent');

  }
  // Final-review scenarios. bulkScenario starts a run (run() options, or an expression that clicks through the real UI)
  // on a clean unsent pool and reports what the operator and the backend end up with. Queue order is Khách A (111), Khách B (222).
  async function bulkScenario(start, fixture = {}) {
    sentIds.clear();
    messengerPage = buildMessengerPage(fixture);
    const marksBefore = crmRequests.filter((item) => /\/mark-sent$/.test(item.url)).length;
    const hitsBefore = conversationHits.length;
    const expression = typeof start === 'string' ? start
      : `BananaBulkSend.run(${JSON.stringify({ text: 'Chào', image: null, accountName: 'Test Shop', recipientCount: 1, messagesPerContact: 1, delaySeconds: 0.05, ...start })})`;
    await evaluate(dashboard, `(document.querySelector('#bulk-status').textContent = '', ${expression}, true)`);
    // Finished = a final status is showing and the Stop button is hidden again.
    const finished = await pollUntil(() => evaluate(dashboard, `document.querySelector('#bulk-stop-button').hidden && document.querySelector('#bulk-status').textContent !== ''`), Boolean, 300);
    await new Promise((done) => setTimeout(done, 300)); // the post-run list reload
    messengerPage = buildMessengerPage();
    const status = await evaluate(dashboard, `({ text: document.querySelector('#bulk-status').textContent, className: document.querySelector('#bulk-status').className })`);
    return { finished, ...status, hits: conversationHits.slice(hitsBefore),
      marked: crmRequests.filter((item) => /\/mark-sent$/.test(item.url)).slice(marksBefore).map((item) => item.url.match(/contacts\/([^/?]+)\/mark-sent$/)[1]).join() };
  }
  const expectBulk = (label, result, ok) => {
    if (!result.finished || !ok) throw Error(`Bulk send (${label}) failed: ` + JSON.stringify(result));
    console.log('Bulk send:', label);
  };
  // The message text recorded on the backend by the latest mark-sent call.
  const savedMessage = () => crmRequests.findLast((item) => /\/mark-sent$/.test(item.url)).body.message;
  // Goes through the confirmation dialog, which must be open before anything is sent.
  const clickSend = (text, count) => `(document.querySelector('#bulk-message-text').value = ${JSON.stringify(text)},
    document.querySelector('#bulk-recipient-count').value = '${count}', document.querySelector('#bulk-send-button').click(), (async () => {
      while (!document.querySelector('#bulk-confirm').open) await new Promise((done) => setTimeout(done, 20));
      document.querySelector('#bulk-confirm-button').click();
    })())`;

  let bulk;
  if (part(2)) {
  // Ticked contacts: only they are sent to, in list order, whatever the recipient count says.
  sentIds.clear();
  await evaluate(dashboard, `document.querySelector('#bulk-load-button').click()`);
  await pollUntil(() => evaluate(dashboard, `document.querySelectorAll('#bulk-contacts-body input[type=checkbox]').length`), (count) => count >= 2, 20);
  const tick = (selector) => `document.querySelector('${selector}').click()`;
  const row = (id) => `#bulk-contacts-body input[value="${id}"]`;
  const picked = await evaluate(dashboard, `(() => {
    const state = () => ({ ids: BananaBulkSend.selectedContacts().map((contact) => contact.conversation_id).join(), info: document.querySelector('#bulk-selected-info').textContent,
      countDisabled: document.querySelector('#bulk-recipient-count').disabled, all: document.querySelector('#bulk-select-all').checked, some: document.querySelector('#bulk-select-all').indeterminate });
    const none = state();
    ${tick(row(222))}; const one = state();
    ${tick(row(111))}; const both = state();
    ${tick('#bulk-select-all')}; const cleared = state();
    ${tick('#bulk-select-all')}; const all = state();
    ${tick(row(111))}; const last = state();
    return { none, one, both, cleared, all, last };
  })()`);
  if (picked.none.ids || picked.none.countDisabled || picked.one.ids !== '222' || !picked.one.some || !picked.one.countDisabled || !picked.one.info.includes('Đã chọn 1 khách')
    || picked.both.ids !== '111,222' || !picked.both.all || picked.cleared.ids || picked.all.ids !== '111,222' || picked.last.ids !== '222') {
    throw Error('Contact checkboxes failed: ' + JSON.stringify(picked));
  }
  // The button names the count; the dialog shows who gets what, and closing it sends nothing.
  const hitsBeforeCancel = conversationHits.length;
  const dialog = await evaluate(dashboard, `(async () => {
    const at = (id) => document.querySelector('#bulk-' + id);
    at('message-text').value = 'Chào';
    const button = at('send-button').textContent;
    at('send-button').click();
    while (!at('confirm').open) await new Promise((done) => setTimeout(done, 20));
    const text = at('confirm').innerText;
    at('confirm').querySelector('button').click();
    await new Promise((done) => setTimeout(done, 300));
    return { button, text, open: at('confirm').open, countHidden: at('recipient-field').hidden, running: !at('progress').hidden };
  })()`);
  if (dialog.button !== 'Gửi 1 khách' || !['cho 1 khách', '1 khách đã chọn', 'Test Shop', 'Chào'].every((part) => dialog.text.includes(part))
    || dialog.open || dialog.running || !dialog.countHidden || conversationHits.length !== hitsBeforeCancel) {
    throw Error('Send confirmation failed: ' + JSON.stringify(dialog));
  }
  console.log('Bulk tab: the send button names the count, and cancelling the confirmation sends nothing');
  // While a run waits between contacts the card shows progress and a countdown; Stop ends the wait at once.
  await evaluate(dashboard, `(globalThis.__waiting = null, BananaBulkSend.run({ text: 'Đếm ngược', image: null, accountName: 'Test Shop', recipientCount: 2, messagesPerContact: 1, delaySeconds: 60 }).then(() => { globalThis.__waiting = 'done'; }), true)`);
  const readProgress = () => evaluate(dashboard, `({ next: document.querySelector('#bulk-next').textContent, count: document.querySelector('#bulk-progress-count').textContent,
    result: document.querySelector('#bulk-progress-result').textContent, formHidden: document.querySelector('#bulk-form').hidden, bar: document.querySelector('#bulk-progress-bar').value })`);
  const waiting = await pollUntil(readProgress, (state) => state.next !== '', 150);
  await evaluate(dashboard, 'BananaBulkSend.stop()');
  const stoppedQuickly = await pollUntil(() => evaluate(dashboard, 'globalThis.__waiting'), (value) => value === 'done', 25);
  const formBack = await evaluate(dashboard, `!document.querySelector('#bulk-form').hidden && document.querySelector('#bulk-progress').hidden`);
  if (!/tiếp theo sau \d+ giây/.test(waiting.next) || !waiting.count.includes('1/2') || !waiting.result.includes('1 đã gửi') || !waiting.formHidden || waiting.bar !== 1 || stoppedQuickly !== 'done' || !formBack) {
    throw Error('Run progress failed: ' + JSON.stringify({ waiting, stoppedQuickly, formBack }));
  }
  console.log('Bulk send: progress and a countdown show while waiting, and Stop ends the wait at once');
  // The period filter applies to the list and to the contacts a run picks.
  const setPeriod = (value) => evaluate(dashboard, `(document.querySelector('#bulk-period').value = '${value}', document.querySelector('#bulk-period').dispatchEvent(new Event('change')), true)`);
  sentIds.clear();
  const beforePeriod = crmRequests.length;
  await setPeriod('4-12');
  await bulkScenario({});
  const periodLists = crmRequests.slice(beforePeriod).filter((item) => item.method === 'GET' && item.url.includes('unsent_only=1'));
  await setPeriod('');
  if (periodLists.length < 3 || !periodLists.every((item) => item.url.includes('last_message_weeks=4-12'))) throw Error('Period filter failed: ' + JSON.stringify(periodLists));
  console.log('Bulk tab: the last-message period filters the list and the run');
  // Typing in the search box filters the list by itself, and a run without ticks draws from that same search.
  const link = 'https://www.facebook.com/messages/t/111';
  const setSearch = (value) => evaluate(dashboard, `(document.querySelector('#bulk-search').value = '${value}', document.querySelector('#bulk-search').dispatchEvent(new Event('input')), true)`);
  const unsentSince = (from) => crmRequests.slice(from).filter((item) => item.method === 'GET' && item.url.includes('unsent_only=1'));
  sentIds.clear();
  await new Promise((done) => setTimeout(done, 500)); // the reload after clearing the period must not count here
  const beforeSearch = crmRequests.length;
  await setSearch(link);
  const typed = await pollUntil(() => unsentSince(beforeSearch).length, (count) => count > 0, 30);
  await bulkScenario({});
  const searches = unsentSince(beforeSearch);
  await setSearch('');
  await new Promise((done) => setTimeout(done, 700));
  if (!typed || searches.length < 3 || !searches.every((item) => new URL(item.url, 'http://x').searchParams.get('search') === link) || unsentSince(0).at(-1).url.includes('search=')) {
    throw Error('Bulk search failed: ' + JSON.stringify(searches));
  }
  console.log('Bulk tab: search by name, phone or Messenger link filters the list and the run');
  // Sending right after an edit: the dialog must count from a fresh list, not from the one still on screen.
  sentIds.clear();
  const freshTitle = await evaluate(dashboard, `(async () => {
    const at = (id) => document.querySelector('#bulk-' + id);
    BananaBulkSend.selectedContacts().length && at('clear-selection').click();
    bulkTotalUnsent = 1;
    at('message-text').value = 'Vừa sửa';
    at('recipient-count').value = '2';
    at('send-button').click();
    while (!at('confirm').open) await new Promise((done) => setTimeout(done, 20));
    const title = at('confirm-title').textContent;
    at('confirm').querySelector('button').click();
    return title;
  })()`);
  if (!freshTitle.includes('2 khách')) throw Error('Confirmation used a stale count: ' + freshTitle);
  console.log('Bulk tab: the confirmation counts contacts from a fresh list');
  // Back to one ticked contact for the send below.
  sentIds.clear();
  await evaluate(dashboard, `document.querySelector('#bulk-load-button').click()`);
  await pollUntil(() => evaluate(dashboard, `!!document.querySelector('${row(222)}') && !document.querySelector('#bulk-load-button').disabled`), Boolean, 20);
  await evaluate(dashboard, tick(row(222)));
  const syncs = () => crmRequests.filter((item) => /\/contacts\/sync$/.test(item.url)).length;
  const syncsBefore = syncs();
  bulk = await bulkScenario(clickSend('Chào', 1));
  expectBulk('only the ticked contact is sent to, and leaves the selection', { ...bulk, left: await evaluate(dashboard, `BananaBulkSend.selectedContacts().length`) },
    bulk.marked === '222' && bulk.hits.map((hit) => hit.id).join() === '222' && await evaluate(dashboard, `BananaBulkSend.selectedContacts().length`) === 0);
  // The background auto scan scrolls Messenger's chat list; tabs opened to send a message must be left alone.
  if (syncs() !== syncsBefore) throw Error('The background scan ran in a tab opened for sending');
  console.log('Bulk send: the background scan does not scroll the tabs opened for sending');
  await evaluate(dashboard, `(${tick(row(111))}, document.querySelector('#bulk-account-name').dispatchEvent(new Event('change')), true)`);
  if (await evaluate(dashboard, `BananaBulkSend.selectedContacts().length`)) throw Error('Changing the profile kept the old selection');
  console.log('Bulk tab: changing the profile clears the selection');
  }
  if (part(3)) {
  await attachBulkImage(); // part 1 clears it
  bulk = await bulkScenario(clickSend('Xin chào', 1));
  expectBulk('the typed recipient count (1 of 2) limits a run started with the Send button', bulk, bulk.marked === '111' && bulk.className.includes('success'));
  if (savedMessage() !== 'Xin chào\n[Kèm ảnh]') throw Error('Sent text and image not recorded: ' + JSON.stringify(savedMessage()));

  lastSend = {};
  bulk = await bulkScenario(clickSend('', 1));
  expectBulk('an image with no text is sent', { ...bulk, lastSend }, lastSend.images === '1' && bulk.marked === '111' && bulk.className.includes('success'));
  if (savedMessage() !== '[Kèm ảnh]') throw Error('Sent image not recorded: ' + JSON.stringify(savedMessage()));

  // The tab leaves on the first click (nothing confirmed) or on the second (one repeat confirmed): both may have reached
  // the contact, so both must be marked sent, with a warning naming them.
  for (const leaveOnClick of [1, 2]) {
    bulk = await bulkScenario({ messagesPerContact: 2 }, { leaveOnClick });
    expectBulk(`a tab that navigates away during send ${leaveOnClick} of 2 is marked sent with a warning`, bulk,
      bulk.marked === '111' && bulk.text.includes('Không chắc Khách A') && bulk.text.includes(`${leaveOnClick - 1}/2`) && bulk.className.includes('error'));
  }

  failMarkSent = failListAfterMarkSent = true;
  bulk = await bulkScenario({ recipientCount: 2 });
  await evaluate(dashboard, `document.querySelector('#bulk-tab').click()`); // reopening the tab reloads the list too
  await new Promise((done) => setTimeout(done, 500));
  bulk.afterReopen = await evaluate(dashboard, `document.querySelector('#bulk-status').textContent`);
  failMarkSent = failListAfterMarkSent = listDown = false;
  expectBulk('the double-send warning survives a failing list reload', bulk,
    bulk.hits.length === 1 && [bulk.text, bulk.afterReopen].every((text) => text.includes('Khách A') && text.includes('có thể đã nhận được tin nhắn')));

  bulk = await bulkScenario({ recipientCount: 2, delaySeconds: 2, image: { base64: pngBase64, mime: 'image/png' } }, { pasteImage: false });
  expectBulk('skipped contacts still wait out the delay, and the final status names each one with its reason', bulk,
    bulk.marked === '' && bulk.hits.length === 2 && bulk.hits[1].at - bulk.hits[0].at >= 2000
    && ['Khách A', 'Khách B', 'Messenger không hiện ảnh đã dán'].every((part) => bulk.text.includes(part)));

  }
  if (part(4)) {
  bulk = await bulkScenario({}, { composerDelayMs: 2000 });
  expectBulk('a composer that renders 2 s after load is waited for', bulk, bulk.marked === '111' && bulk.className.includes('success'));
  if (savedMessage() !== 'Chào') throw Error('Sent text not recorded: ' + JSON.stringify(savedMessage()));
  console.log('Bulk send: the message text is recorded on the backend with mark-sent');

  const clearsBefore = composerClears;
  bulk = await bulkScenario({}, { clearDelayMs: 2500 });
  bulk.clears = composerClears - clearsBefore;
  expectBulk('the tab stays open until the composer clears', bulk, bulk.clears === 1 && bulk.marked === '111' && bulk.className.includes('success'));

  bulk = await bulkScenario({}, { clearDelayMs: null });
  expectBulk('a send that is never confirmed is marked sent with a warning', bulk,
    bulk.marked === '111' && bulk.text.includes('Không chắc Khách A') && bulk.className.includes('error'));

  bulk = await bulkScenario({}, { account: 'Another Shop' });
  expectBulk('nothing is sent under a different Facebook profile', bulk,
    bulk.marked === '' && bulk.text.includes('Khách A') && bulk.text.includes('không khớp') && bulk.className.includes('error'));

  // A contact that cannot be messaged is saved as blocked with the reason, leaves the list, and is never marked sent.
  const notice = 'Người dùng này không nhận tin nhắn trên Messenger';
  bulk = await bulkScenario({}, { composer: false, notice });
  bulk.blocked = [...blocked];
  expectBulk('a contact who does not receive messages is saved as blocked', bulk, bulk.marked === '' && JSON.stringify(bulk.blocked) === JSON.stringify([['111', notice]])
    && bulk.text.includes('Đã đánh dấu là bị chặn') && !await evaluate(dashboard, `!!document.querySelector('#bulk-contacts-body input[value="111"]')`));
  bulk = await bulkScenario({}, { composer: false });
  bulk.blocked = [...blocked];
  expectBulk('the next run skips the blocked contact; a missing message box also blocks', bulk, bulk.marked === '' && bulk.hits.map((hit) => hit.id).join() === '222'
    && blocked.get('222') === 'Không thấy ô soạn tin nhắn');
  await evaluate(dashboard, `loadContacts(1)`);
  const blockedList = await evaluate(dashboard, `({ badges: [...document.querySelectorAll('#contacts-body .blocked-badge')].map((el) => el.textContent),
    headers: [...document.querySelectorAll('#scan-panel th')].filter((el) => !el.hidden).map((el) => el.textContent), links: [...document.querySelectorAll('#contacts-body .url-link')].filter((el) => !el.closest('td').hidden).length })`);
  if (!blockedList.badges.includes('Bị chặn: ' + notice) || blockedList.headers.includes('Hội thoại') || blockedList.links) throw Error('Blocked marks or hidden column failed: ' + JSON.stringify(blockedList));
  const locked = await evaluate(dashboard, `[...document.querySelectorAll('#contacts-body tr')].every((row) => row.querySelector('.send-button').disabled && row.querySelector('.message-input').disabled)`);
  if (!locked) throw Error('A blocked contact can still be messaged from the list');
  blocked.delete('222');
  listIncludesBlocked = true;
  bulk = await bulkScenario({ recipientCount: 2 });
  expectBulk('a blocked contact returned by the list API is still not sent to', bulk, bulk.marked === '222' && bulk.hits.map((hit) => hit.id).join() === '222');
  sentIds.clear();
  await evaluate(dashboard, `BananaBulkSend.loadContacts(1)`);
  const shown = await evaluate(dashboard, `[...new Set([...document.querySelectorAll('#bulk-contacts-body input[type=checkbox]')].map((box) => box.value))].join()`);
  if (shown !== '222') throw Error('A blocked contact is shown in the send list: ' + shown);
  listIncludesBlocked = false;
  bulk = await bulkScenario({ contacts: ['111', '222'].map((conversation_id) => ({ conversation_id, contact_name: 'Khách ' + conversation_id, conversation_url: adsOrigin + '/messages/t/' + conversation_id, blocked_at: conversation_id === '111' ? 'x' : null, blocked_reason: notice })) });
  expectBulk('a ticked blocked contact is skipped with its reason', bulk, bulk.marked === '222' && bulk.hits.length === 1 && bulk.text.includes('Bị chặn: ' + notice));
  blocked.clear();
  failMarkBlocked = true;
  bulk = await bulkScenario({ recipientCount: 2 }, { composer: false });
  failMarkBlocked = false;
  expectBulk('a blocked mark that cannot be saved is reported and the run continues', bulk, bulk.marked === '' && bulk.hits.length === 2 && bulk.text.includes('Chưa lưu được dấu bị chặn'));
  bulk = await bulkScenario({}, { composer: false, account: 'Another Shop' });
  expectBulk('a missing message box under a different profile blocks nobody', { ...bulk, blocked: [...blocked] }, blocked.size === 0 && bulk.text.includes('không khớp'));

  hangConversation = '111';
  bulk = await bulkScenario({ recipientCount: 2 });
  hangConversation = null;
  expectBulk('a tab that never loads skips that contact and the run continues', bulk,
    bulk.marked === '222' && bulk.text.includes('Khách A') && bulk.text.includes('tải quá lâu') && bulk.text.includes('1/2'));

  }
  if (part(5)) {
  // This tab's own profile name picks the list and is what mark-sent records, even when the Scan tab holds another name.
  const setBulkName = (name) => evaluate(dashboard, `(document.querySelector('#bulk-account-name').value = ${JSON.stringify(name)},
    document.querySelector('#bulk-account-name').dispatchEvent(new Event('change')), true)`);
  const loadAndRead = async (pattern) => {
    await evaluate(dashboard, `document.querySelector('#bulk-load-button').click()`);
    await pollUntil(() => evaluate(dashboard, `document.querySelector('#bulk-status').textContent`), (text) => text.includes(pattern), 20);
    return evaluate(dashboard, `({ text: document.querySelector('#bulk-status').textContent, rows: document.querySelectorAll('#bulk-contacts-body tr:not(.empty)').length })`);
  };
  sentIds.clear();
  await evaluate(popup, `chrome.storage.local.set({ 'banana.messenger.accountName': 'Scan Name' })`);
  const own = await loadAndRead('Đã tải');
  if (!own.rows) throw Error('The list did not use the bulk tab profile name: ' + JSON.stringify(own));
  bulk = await bulkScenario({});
  const ownMark = crmRequests.findLast((item) => /\/mark-sent$/.test(item.url));
  expectBulk('the list and mark-sent use this tab\'s profile name', { ...bulk, ownMark }, bulk.marked === '111' && ownMark.body.facebook_account_name === 'Test Shop');
  await evaluate(popup, `chrome.storage.local.set({ 'banana.messenger.accountName': 'Test Shop' })`);
  await setBulkName('Tên Sai');
  const nobody = await loadAndRead('Tên Sai');
  if (nobody.rows || !nobody.text.includes('Chưa có khách nào được lưu theo profile “Tên Sai”')) throw Error('Unknown profile not explained: ' + JSON.stringify(nobody));
  await setBulkName('Test Shop');
  sentIds.add('111').add('222');
  sentKeys.clear();
  const allSent = await loadAndRead('đã được gửi');
  if (allSent.rows || !allSent.text.includes('đều đã được gửi tin nhắn')) throw Error('All-sent list not explained: ' + JSON.stringify(allSent));
  console.log('Bulk tab: an empty list says whether the profile has no saved contacts or all were already messaged');

  // The list API link: its own URL (query kept), the shared token, used by the list and by a run; mark-sent stays on the CRM API.
  const setListUrl = (url) => evaluate(dashboard, `(document.querySelector('#bulk-list-url').value = ${JSON.stringify(url)},
    document.querySelector('#bulk-list-url').dispatchEvent(new Event('change')), true)`);
  // Only this tab's requests: the Scan tab refreshes its own list (without unsent_only) after a background sync.
  const isUnsentList = (item) => item.method === 'GET' && item.url.includes('unsent_only=1');
  const lastList = () => crmRequests.findLast(isUnsentList);
  const isCustom = (item) => item.url.startsWith('/api/custom/people?group=vip&') && item.url.includes('unsent_only=1') && item.authorization === 'Bearer verify-token';
  sentIds.clear();
  await setListUrl(crmApi + '/custom/people?group=vip');
  if (!await pollUntil(async () => isCustom(lastList()), Boolean, 20)) throw Error('List API link not used: ' + JSON.stringify(lastList()));
  const requestsBefore = crmRequests.length;
  bulk = await bulkScenario({});
  const during = crmRequests.slice(requestsBefore);
  expectBulk('the list API link feeds the list and the run, with the shared token', { ...bulk, during }, bulk.marked === '111'
    && during.filter(isUnsentList).every(isCustom) && during.some((item) => item.url === '/api/messenger/contacts/111/mark-sent'));
  const stored = await evaluate(popup, `chrome.storage.local.get('banana.messenger.bulkListUrl')`);
  if (stored['banana.messenger.bulkListUrl'] !== crmApi + '/custom/people?group=vip') throw Error('List API link not saved: ' + JSON.stringify(stored));
  const bulkStatusText = () => evaluate(dashboard, `document.querySelector('#bulk-status').textContent`);
  // The load button fetches the typed link on demand and says how many contacts came back.
  const clickLoad = () => evaluate(dashboard, `(document.querySelector('#bulk-load-button').click(), document.querySelector('#bulk-load-button').disabled)`);
  sentIds.clear();
  const beforeLoad = crmRequests.length;
  const disabledWhileLoading = await clickLoad();
  const loadedText = await pollUntil(bulkStatusText, (text) => text.includes('Đã tải'), 20);
  const loaded = await evaluate(dashboard, `({ rows: document.querySelectorAll('#bulk-contacts-body tr:not(.empty)').length, count: document.querySelector('#bulk-contact-count').textContent, disabled: document.querySelector('#bulk-load-button').disabled })`);
  if (!disabledWhileLoading || loaded.disabled || !loaded.rows || !loadedText.includes('Đã tải ' + loaded.count + ' khách') || !crmRequests.slice(beforeLoad).some(isCustom) || !crmRequests.slice(beforeLoad).filter(isUnsentList).every(isCustom)) {
    throw Error('Load list button failed: ' + JSON.stringify({ disabledWhileLoading, loadedText, loaded }));
  }
  console.log('Bulk tab: the load button fetches the list from the typed link and reports the count');
  await setListUrl('not a link');
  if (!await pollUntil(bulkStatusText, (text) => text.includes('Link API không hợp lệ'), 20).then((text) => text.includes('Link API không hợp lệ'))) throw Error('Invalid list API link not reported');
  const sentBeforeEmpty = crmRequests.length;
  await setListUrl('');
  if (!await pollUntil(async () => crmRequests.length > sentBeforeEmpty && lastList().url.startsWith('/api/messenger/contacts?'), Boolean, 20)) throw Error('Empty list API link did not fall back to the CRM API');
  await pollUntil(bulkStatusText, (text) => text === '', 20);
  if (await bulkStatusText()) throw Error('A stale list error stayed on screen');
  await evaluate(popup, `chrome.storage.local.set({ 'banana.messenger.apiToken': '' })`);
  await evaluate(dashboard, `document.querySelector('#bulk-tab').click()`);
  const missingToken = await pollUntil(bulkStatusText, Boolean, 20);
  await evaluate(popup, `chrome.storage.local.set({ 'banana.messenger.apiToken': 'verify-token' })`);
  if (!missingToken.includes('Cài đặt kết nối')) throw Error('Missing API settings not reported: ' + missingToken);
  console.log('Bulk tab: the list API link is saved, a bad one is reported, an empty one uses the CRM API, missing settings are named');

  // Bulk tab's own account-name field is scoped separately from the Scan tab's settings.accountName: changing one
  // must never touch the other's stored value.
  await evaluate(dashboard, `(document.querySelector('#bulk-account-name').value = 'Someone Else',
    document.querySelector('#bulk-account-name').dispatchEvent(new Event('change')), true)`);
  await new Promise((done) => setTimeout(done, 100));
  const scoping = await evaluate(popup, `chrome.storage.local.get(['banana.messenger.accountName', 'banana.messenger.bulkAccountName'])`);
  if (scoping['banana.messenger.accountName'] !== 'Test Shop' || scoping['banana.messenger.bulkAccountName'] !== 'Someone Else') {
    throw Error('Bulk account name scoping failed: ' + JSON.stringify(scoping));
  }
  console.log('Bulk tab: its own account-name field is stored separately from the Scan tab\'s');
  await evaluate(dashboard, `(document.querySelector('#bulk-account-name').value = 'Test Shop',
    document.querySelector('#bulk-account-name').dispatchEvent(new Event('change')), true)`);

  // Single-link send: one pasted Messenger link, the shared composed text+image, no CRM call at all.
  const hitsBeforeSingle = conversationHits.length;
  const marksBeforeSingle = crmRequests.filter((item) => /\/mark-sent$/.test(item.url)).length;
  await evaluate(dashboard, `(document.querySelector('#bulk-message-text').value = 'Chào',
    document.querySelector('#bulk-single-link').value = ${JSON.stringify(adsOrigin + '/messages/t/333')},
    document.querySelector('#bulk-single-send-button').click(), true)`);
  await pollUntil(() => evaluate(dashboard, `document.querySelector('#bulk-single-status').textContent`), (text) => !!text && text !== 'Đang gửi…');
  const single = await evaluate(dashboard, `({ text: document.querySelector('#bulk-single-status').textContent, className: document.querySelector('#bulk-single-status').className })`);
  if (!single.className.includes('success') || conversationHits.slice(hitsBeforeSingle).map((hit) => hit.id).join() !== '333'
    || crmRequests.filter((item) => /\/mark-sent$/.test(item.url)).length !== marksBeforeSingle) {
    throw Error('Single-link send failed: ' + JSON.stringify({ single, hits: conversationHits.slice(hitsBeforeSingle) }));
  }
  console.log('Bulk tab: a single pasted Messenger link is sent to directly, with no CRM tracking at all');

  // An invalid link is rejected before anything opens.
  const hitsBeforeInvalid = conversationHits.length;
  await evaluate(dashboard, `(document.querySelector('#bulk-single-link').value = 'not-a-messenger-link',
    document.querySelector('#bulk-single-send-button').click(), true)`);
  await new Promise((done) => setTimeout(done, 200));
  const invalidLink = await evaluate(dashboard, `document.querySelector('#bulk-single-status').textContent`);
  if (!invalidLink.includes('Link không hợp lệ') || conversationHits.length !== hitsBeforeInvalid) {
    throw Error('Invalid single link was not rejected: ' + JSON.stringify({ invalidLink, hits: conversationHits.slice(hitsBeforeInvalid) }));
  }
  console.log('Bulk tab: an invalid single-link URL is rejected without opening a tab');

  // An empty account-name field blocks a single-link send, same as it blocks a bulk run.
  await evaluate(dashboard, `(document.querySelector('#bulk-account-name').value = '',
    document.querySelector('#bulk-single-link').value = ${JSON.stringify(adsOrigin + '/messages/t/333')},
    document.querySelector('#bulk-single-send-button').click(), true)`);
  await new Promise((done) => setTimeout(done, 200));
  const hitsBeforeNoAccount = conversationHits.length;
  const noAccount = await evaluate(dashboard, `document.querySelector('#bulk-single-status').textContent`);
  if (!noAccount.includes('Chưa nhập: Tên profile') || conversationHits.length !== hitsBeforeNoAccount) {
    throw Error('Empty account name did not block single-link send: ' + JSON.stringify(noAccount));
  }
  console.log('Bulk tab: an empty account-name field blocks a single-link send');
  await evaluate(dashboard, `(document.querySelector('#bulk-account-name').value = 'Test Shop',
    document.querySelector('#bulk-account-name').dispatchEvent(new Event('change')), true)`);

  }
  if (part(6)) {
  // Real Messenger: a Lexical composer behind a CSP, with other "Gửi ..." buttons around the real Send.
  const image = { base64: pngBase64, mime: 'image/png' };
  for (const [label, via, options, message = {}] of [
    ['a Lexical composer gets its text through the page world, and the exact Send button is clicked', 'click', {}],
    ['a Lexical composer whose DOM paint lags setEditorState by 500ms is still sent', 'click', { lexicalRenderDelayMs: 500 }],
    ['Enter sends when no Send button is found, without clicking the like or sticker button', 'enter', { sendButton: false }],
    ['a pasted image is sent together with the text once its preview shows', 'click', {}, { image }],
    ['a pasted image alone is sent', 'click', {}, { image, text: '' }]
  ]) {
    lastSend = {};
    decoyClicks = 0;
    bulk = await bulkScenario(message, { lexical: true, sendLabel: 'Nhấn Enter để gửi', ...options });
    expectBulk(label, { ...bulk, lastSend, decoyClicks }, bulk.marked === '111' && bulk.className.includes('success') && decoyClicks === 0
      && lastSend.via === via && lastSend.text === (message.text ?? 'Chào') && lastSend.images === (message.image ? '1' : '0'));
  }

  // Send always waits a fixed settle time after text/image entry before clicking, whether or not there's an
  // image — gives Messenger's own UI time to catch up before the click (confirmed necessary on the real site).
  sendClickedAt = 0;
  const beforeDelaySend = Date.now();
  bulk = await bulkScenario({});
  if (sendClickedAt - beforeDelaySend < 2900) {
    throw Error('Send was not delayed by the required settle time: ' + (sendClickedAt - beforeDelaySend) + 'ms');
  }
  console.log('Bulk send: Send is clicked only after a fixed settle wait following text/image entry');
  }
  if (part(7)) {
  // Page 2 of a run holds A, B, C: each one leaves the table when done, and the next one moves up.
  const pageTwo = await evaluate(dashboard, `(() => {
    const queue = Array.from({ length: 23 }, (_, i) => ({ conversation_id: 'q' + i, contact_name: i < 20 ? 'Khách ' + i : 'ABC'[i - 20] }));
    const shown = () => bulkPageInfo.textContent + ' ' + [...bulkContactsBody.querySelectorAll('.contact-name')].map((cell) => cell.textContent).join('') + ' ' + bulkContactCount.textContent;
    running = true; runGone.clear(); runFailed.clear(); bulkTotalUnsent = 3; bulkContactCount.textContent = '3';
    const steps = [];
    for (const index of [20, 21, 22]) { showRunAt(queue, index); steps.push(shown()); removeContactRow('q' + index); }
    running = false; runGone.clear(); return steps; })()`);
  if (JSON.stringify(pageTwo) !== JSON.stringify(['Trang 2 / 2 ABC 3', 'Trang 2 / 2 BC 2', 'Trang 2 / 2 C 1'])) throw Error('Sent contacts stay on page 2: ' + JSON.stringify(pageTwo));
  console.log('Bulk send: sent contacts leave the table on page 2 too, and the next one moves up');

  // Schedule: saving inside its hours starts it, it goes through the list, and without an end time it then turns off.
  await evaluate(dashboard, `(bulkSelected.clear(), bulkSelected.set('222', {}), true)`); // one ticked contact: the schedule is for that one only
  bulk = await bulkScenario(`(document.querySelector('#bulk-message-text').value = 'Theo giờ', document.querySelector('#schedule-start').value = '00:00', document.querySelector('#schedule-end').value = '', document.querySelector('#bulk-delay-seconds').value = 10, document.querySelector('#schedule-save').click())`);
  await new Promise((done) => setTimeout(done, 500));
  const scheduleLeft = await evaluate(popup, `chrome.storage.local.get(['banana.schedule.messenger', 'banana.unrecorded.messenger'])`);
  expectBulk('a saved schedule sends to the ticked contact and turns itself off without an end time', { ...bulk, scheduleLeft },
    bulk.marked === '222' && savedMessage().startsWith('Theo giờ') && !scheduleLeft['banana.schedule.messenger'] && !Object.keys(scheduleLeft['banana.unrecorded.messenger']).length);
  }
  if (part(8)) {
  // The connection drops: a run waits at that contact and goes on by itself, and nobody is blocked or sent to twice.
  const outage = async () => {
    const waited = await pollUntil(() => evaluate(dashboard, `document.querySelector('#bulk-status').textContent.includes('Mất kết nối')`), Boolean, 200);
    const hits = conversationHits.length;
    await new Promise((done) => setTimeout(done, 6000)); // past one more check
    const quiet = waited && conversationHits.length === hits && await evaluate(dashboard, `running && !runFailed.size`);
    netDown = false;
    return quiet;
  };
  blocked.clear();
  sentIds.clear();
  let dropped = (async () => { await pollUntil(() => sentIds.size, Boolean, 200); netDown = true; return outage(); })();
  bulk = await bulkScenario({ recipientCount: 2, delaySeconds: 2 });
  expectBulk('without a connection the run waits, then sends to the contact left', { ...bulk, quiet: await dropped }, await dropped && bulk.marked === '111,222' && bulk.hits.length === 2 && bulk.className.includes('success'));

  // The page is there but its message box never comes, because the connection is gone: not a contact to block.
  const hitsBefore = conversationHits.length;
  dropped = (async () => { await pollUntil(() => conversationHits.length > hitsBefore, Boolean, 200); netDown = true; messengerPage = buildMessengerPage(); return outage(); })();
  bulk = await bulkScenario({}, { composer: false });
  expectBulk('a message box missing because of the connection blocks nobody, and the contact is tried again', { ...bulk, quiet: await dropped, blocked: [...blocked] }, await dropped && !blocked.size && bulk.marked === '111' && bulk.hits.map((hit) => hit.id).join() === '111,111');

  dropOnSend = true;
  dropped = outage();
  bulk = await bulkScenario({ recipientCount: 2 });
  expectBulk('a connection lost at the click counts as sent, is never repeated, and names the contact to check', { ...bulk, quiet: await dropped }, await dropped && bulk.marked === '111,222' && bulk.hits.length === 2 && bulk.text.includes('Không chắc Khách A') && !bulk.text.includes('Không chắc Khách B'));

  // A full scan waits too, in the middle of the list and at its end, and does not call the list finished.
  messengerPage = bigInboxPage;
  await evaluate(popup, `chrome.storage.local.remove('banana.messenger.scanProgress')`);
  const scanTab = await evaluate(popup, `chrome.tabs.create({ url: '${adsOrigin}/messages/', active: true }).then((tab) => tab.id)`);
  await new Promise((done) => setTimeout(done, 9000)); // the automatic scan of the newest 100 is over
  const syncs = () => crmRequests.filter((item) => item.url.endsWith('/contacts/sync')).length;
  const syncsBefore = syncs();
  await evaluate(popup, `(globalThis.offlineScan = null, globalThis.scanWaits = 0, chrome.runtime.onMessage.addListener((m) => { if (m.type === 'MESSENGER_SCAN_PROGRESS' && m.offline) scanWaits++; }),
    chrome.tabs.sendMessage(${scanTab}, { type: 'SCAN_MESSENGER', accountName: 'Test Shop' }).then((r) => { offlineScan = r; }), true)`);
  await pollUntil(() => syncs() > syncsBefore, Boolean, 300, 20);
  netDown = true;
  await pollUntil(() => evaluate(popup, 'scanWaits'), (count) => count === 1, 100);
  const early = await evaluate(popup, 'offlineScan');
  netDown = false;
  await pollUntil(() => syncs() >= syncsBefore + 4, Boolean, 1500, 20);
  netDown = true;
  await pollUntil(() => evaluate(popup, 'scanWaits'), (count) => count === 2, 100);
  const earlyEnd = await evaluate(popup, 'offlineScan');
  netDown = false;
  const scanned = await pollUntil(() => evaluate(popup, 'offlineScan'), Boolean, 200);
  if (early || earlyEnd || !scanned?.ok || scanned.saved !== 400 || await evaluate(popup, 'scanWaits') !== 2) throw Error('Scan without a connection failed: ' + JSON.stringify({ early, earlyEnd, scanned, waits: await evaluate(popup, 'scanWaits') }));
  console.log('Scan: waits for the connection in the middle and at the end of the list, then saves all', scanned.saved);
  }
  if (part(5)) {
  // Chrome start: with the setting on, Messenger opens by itself and the newest 250 are saved; with it off nothing opens.
  messengerPage = bigInboxPage;
  const messengerTabs = () => evaluate(popup, `chrome.tabs.query({}).then((tabs) => tabs.filter((tab) => tab.url?.startsWith('${adsOrigin}/messages/')).map(({ id, active }) => ({ id, active })))`);
  await evaluate(popup, `chrome.tabs.query({}).then((tabs) => chrome.tabs.remove(tabs.filter((tab) => tab.url?.startsWith('${adsOrigin}/messages/')).map((tab) => tab.id))).then(() => true)`);
  const startChrome = async () => {
    await evaluate(popup, `chrome.runtime.sendMessage({ type: 'GET_EDIT_LIMIT' })`); // wakes the service worker
    const { targetInfos } = await call('Target.getTargets');
    const worker = targetInfos.find((item) => item.type === 'service_worker' && item.url.includes(id));
    const { sessionId } = await call('Target.attachToTarget', { targetId: worker.targetId, flatten: true });
    await evaluate(sessionId, '(chrome.runtime.onStartup.dispatch(), true)');
    await call('Target.detachFromTarget', { sessionId });
    await new Promise((done) => setTimeout(done, 5000));
  };
  await startChrome();
  if ((await messengerTabs()).length) throw Error('Messenger opened at startup although the setting is off');
  await evaluate(dashboard, `(document.querySelector('#open-on-startup').click(), true)`);
  await new Promise((done) => setTimeout(done, 300));
  const postsBeforeStart = crmRequests.length;
  await startChrome();
  const opened = await messengerTabs();
  const savedAtStart = () => new Set(crmRequests.slice(postsBeforeStart).filter((item) => item.url.endsWith('/contacts/sync')).flatMap((item) => item.body.contacts.map((contact) => contact.conversation_id))).size;
  let startCount = -1;
  await pollUntil(async () => { const now = savedAtStart(); const settled = now >= 250 && now === startCount; startCount = now; return settled; }, Boolean, 25, 3000);
  if (opened.length !== 1 || !opened[0].active || startCount < 250 || startCount > 300) throw Error('Startup scan failed: ' + JSON.stringify({ opened, startCount }));
  await startChrome();
  if ((await messengerTabs()).length !== 1) throw Error('A second Messenger tab was opened at startup');
  await call('Page.reload', {}, dashboard);
  await new Promise((done) => setTimeout(done, 800));
  if (!await evaluate(dashboard, `document.querySelector('#open-on-startup').checked`)) throw Error('The startup setting was not remembered');
  console.log('Chrome start: off opens nothing; on opens one Messenger tab, waits for a slow list and saves the newest', startCount);
  }
} finally {
  socket?.close();
  browser.kill();
  adsServer.close();
  crmServer.close(); otherSite.close();
  browser.on('exit', () => rmSync(profile, { recursive: true, force: true }));
  rmSync(build, { recursive: true, force: true });
  rmSync(certDir, { recursive: true, force: true });
}
