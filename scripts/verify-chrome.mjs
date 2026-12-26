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
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.url.startsWith('/text')) return res.end(textPage);
  if (req.url.startsWith('/messages/')) return res.end(messengerPage);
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
// Composer + Send button + a hidden file input standing in for Messenger's real attach widget. The file input's
// inline change listener setting document.title is a deterministic test signal only: the real live-Messenger
// "image attached" signal is unknown from this codebase and must be found by hand against the real site before
// shipping — this fixture only proves the DataTransfer/File wiring, not Messenger's actual preview markup.
// includeFileInput=false models Messenger's attach widget being missing (Task 4 scenario: attach-input-not-found).
// The change listener also bumps window.__attachCount, alongside its existing document.title behavior, so a test can
// prove an image is re-attached on each repeat of a multi-message send rather than only attached once and dropped.
// failSecondSend=true models a mid-repeat send failure (Task 4 scenario, added on review: repeat 1 of a multi-message
// send goes out, then something about the page changes before repeat 2) by having the Send button's own click
// handler remove the composer right after its first click — repeat 1 still returns ok (sendMessage already clicked
// Send before this runs), but repeat 2's composer lookup then fails.
function buildMessengerPage(includeFileInput = true, failSecondSend = false) {
  const sendOnclick = failSecondSend
    ? ` onclick="window.__sendClicks=(window.__sendClicks||0)+1; if(window.__sendClicks===1){document.querySelector('[contenteditable]')?.remove();}"`
    : '';
  const composer = `<div contenteditable="true" role="textbox" aria-label="Nhắn tin"></div><button aria-label="Gửi"${sendOnclick}>Gửi</button>`
    + (includeFileInput ? `<input type="file" accept="image/*" style="display:none" onchange="window.__attachCount = (window.__attachCount||0)+1, document.title = 'attached:' + (this.files[0] ? this.files[0].size : 0)">` : '');
  return `<!doctype html><meta charset="utf-8"><script type="application/json">{"r":["CurrentUserInitialData",[],{"NAME":"Test Shop","USER_ID":"1"}]}</script>`
    + `<div role="grid" aria-label="Đoạn chat"><div>${messengerRow('111', 'Khách A', '5 tuần trước')}${messengerRow('222', 'Khách B', '2 giờ trước')}</div></div>`
    + composer;
}
let messengerPage = buildMessengerPage();
const crmRequests = [];
const sentIds = new Set();
let failMarkSent = false; // Task 4 scenario: the backend's mark-sent call fails every time, to prove exhausted retries halt the whole run.
const crmServer = createServer((req, res) => {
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
      if (failMarkSent) { res.statusCode = 500; return res.end(JSON.stringify({ error: 'mark-sent-failed' })); }
      sentIds.add(req.url.match(/contacts\/([^/?]+)\/mark-sent$/)[1]);
      return res.end(JSON.stringify({ sent_count: 1, last_sent_at: new Date().toISOString() }));
    }
    if (req.method === 'POST') return res.end(JSON.stringify({ created: JSON.parse(body).contacts.length, updated: 0 }));
    let saved = crmRequests.filter((item) => item.method === 'POST' && !/\/mark-sent$/.test(item.url)).flatMap((item) => item.body.contacts);
    if (req.url.includes('unsent_only=1')) saved = saved.filter((contact) => !sentIds.has(contact.conversation_id));
    res.end(JSON.stringify({ data: saved.map((contact) => ({ ...contact, phone: null, customer_name: null })), current_page: 1, last_page: 1, total: saved.length }));
  });
});
await new Promise((done) => crmServer.listen(0, '127.0.0.1', done));
const crmApi = `http://127.0.0.1:${crmServer.address().port}/api`;
const origin = adsOrigin;
// Headless Chrome cannot accept the native permission prompt. Use an isolated
// copy with only the fixture origin pregranted, while loading the real manifest
// separately to check that it is accepted without any host access.
const build = mkdtempSync(join(tmpdir(), 'banana-fixture-build-'));
for (const entry of ['manifest.json', 'popup', 'core', 'modules', 'background', 'icons']) cpSync(resolve(entry), join(build, entry), { recursive: true });
const manifest = JSON.parse(readFileSync(join(build, 'manifest.json'), 'utf8'));
manifest.host_permissions = [adsOrigin + '/*'];
writeFileSync(join(build, 'manifest.json'), JSON.stringify(manifest));
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--disable-background-networking',
  '--no-proxy-server', '--host-resolver-rules=MAP facebook.com 127.0.0.1', '--ignore-certificate-errors',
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
      const timer = setTimeout(() => { socket.removeEventListener('message', listener); fail(Error(`Timeout: ${method}`)); }, 8000);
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
    const items = [...document.querySelectorAll('.menu-item')];
    const menu = document.querySelector('#feature-menu');
    const visible = () => [...document.querySelectorAll('.tab-panel')].filter((panel) => !panel.hidden).map((panel) => panel.id);
    const result = { noPassword: !document.querySelector('input[type=password]') && getComputedStyle(menu).display !== 'none', items: items.map((item) => item.id), menu: !menu.hidden, initial: visible() };
    items.at(-1).click();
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
  if (!shell.noPassword || shell.items.length !== 3 || !shell.menu || shell.initial.length || shell.opened.join() !== 'messenger-panel' || shell.menuAfterOpen
    || !shell.title || shell.focus !== 'back-button' || shell.back.length || !shell.menuAfterBack || shell.focusBack !== shell.items.at(-1) || shell.escape.length
    || !shell.siteAccessBefore || shell.siteAccessAuthorized) {
    throw Error('Popup menu failed: ' + JSON.stringify(shell));
  }
  console.log('Popup menu:', shell.items.join(', '), '- opens one feature, Back and Escape return to the menu; site access hidden once allowed');
  const english = await evaluate(popup, `(async () => {
    const rawKeys = [...document.querySelectorAll('body *')].filter((el) => !el.children.length && /^[a-z]+(\\.[a-zA-Z]+)+$/.test(el.textContent.trim())).map((el) => el.textContent.trim());
    const before = document.querySelector('#menu-basic strong').textContent;
    document.querySelector('[data-lang-option="en"]').click();
    await new Promise((done) => setTimeout(done, 150));
    return { rawKeys, before, after: document.querySelector('#menu-basic strong').textContent, lang: document.documentElement.lang,
      stored: (await chrome.storage.local.get('banana.language'))['banana.language'],
      pressed: document.querySelector('[data-lang-option="en"]').getAttribute('aria-pressed') };
  })()`);
  if (english.rawKeys.length || english.before !== 'Sửa chữ trên trang' || english.after !== 'Edit page text' || english.lang !== 'en' || english.stored !== 'en' || english.pressed !== 'true') {
    throw Error('Language switch failed: ' + JSON.stringify(english));
  }
  console.log('Language: popup switches VI → EN and remembers it');
  const scope = await evaluate(popup, `['https://www.facebook.com/messages/t/', 'https://chat.zalo.me/', 'https://zalo.me/', 'https://example.com/', 'https://evilfacebook.com/', 'http://www.facebook.com/']
    .map((url) => !!BananaSites.siteForUrl(url))`);
  if (JSON.stringify(scope) !== '[true,true,true,false,false,false]') throw Error('Site scope is not Facebook/Zalo only: ' + JSON.stringify(scope));
  console.log('Site scope: Facebook and Zalo only');
  const legacy = await evaluate(popup, `chrome.storage.local.set({[BananaSites.KEY]: ['https://example.com']})
    .then(() => BananaSites.reconcile()).then(() => BananaSites.list())`);
  if (legacy.length) throw Error('Legacy non-Facebook site kept: ' + JSON.stringify(legacy));
  console.log('Legacy authorised sites outside Facebook/Zalo are removed');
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
  const value = await evaluate(fixture, `({ original: document.querySelector('#sample').textContent, display: document.querySelector('#sample').getAttribute('data-banana-value') })`);
  if (value.original !== 'Hành động' || value.display !== 'Hành động abc') throw Error('Reload did not restore the display overlay');
  if (process.env.BANANA_SCREENSHOT_PATH) {
    const image = await call('Page.captureScreenshot', { format: 'png' }, fixture);
    writeFileSync(process.env.BANANA_SCREENSHOT_PATH, Buffer.from(image.data, 'base64'));
  }
  console.log('Reload restored “Hành động abc” without changing source text');
  await evaluate(popup, 'BananaSites.revoke(BananaSites.siteForUrl(' + JSON.stringify(origin) + '), false)');
  await call('Page.reload', {}, fixture);
  await new Promise((done) => setTimeout(done, 600));
  const original = await evaluate(fixture, 'document.querySelector("#sample").textContent');
  if (original !== 'Hành động') throw Error('Revoked site still modified');
  console.log('Revocation restored original on reload:', original);
  if ((await evaluate(popup, 'chrome.scripting.getRegisteredContentScripts()')).length) throw Error('Revoked script remains registered');
  const ads = await page(adsOrigin + '/adsmanager/manage/campaigns?act=fixture');
  await new Promise((done) => setTimeout(done, 500));
  const adsTab = (await evaluate(popup, 'chrome.tabs.query({})')).find((item) => item.url?.startsWith(adsOrigin + '/adsmanager/'));
  if (!adsTab) throw Error('Ads fixture not found');
  const activated = await evaluate(popup, `chrome.runtime.sendMessage({type:'ACTIVATE_SITE',tabId:${adsTab.id}})`);
  if (!activated?.ok) throw Error('Ads site activation failed');
  const scan = await evaluate(popup, `chrome.tabs.sendMessage(${adsTab.id},{type:'SCAN_FB_ADS_CAMPAIGNS'})`);
  if (!scan?.ok || scan.detectedColumns.length !== 7 || scan.campaigns[0]?.values.amountSpent !== '36') throw Error('Ads scan failed');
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
  // The fixture scan waits ~18 s at the list end, longer than one CDP call allows: keep the result in a global and poll.
  await evaluate(popup, `(globalThis.fullScan = null, chrome.tabs.sendMessage(${messengerTab.id},{type:'SCAN_MESSENGER',accountName:'Test Shop'}).then((r) => { globalThis.fullScan = r; }), true)`);
  await new Promise((done) => setTimeout(done, 800));
  const autoDuring = await evaluate(popup, `Promise.race([chrome.tabs.sendMessage(${messengerTab.id},{type:'SCAN_MESSENGER',accountName:'Test Shop',maxContacts:100,auto:true}),
    new Promise((done) => setTimeout(() => done('waited behind the full scan'), 3000))])`);
  let resumed = null;
  for (let tries = 0; !resumed && tries < 60; tries++) {
    await new Promise((done) => setTimeout(done, 1000));
    resumed = await evaluate(popup, 'globalThis.fullScan');
  }
  const resumePosts = crmRequests.filter((item) => item.method === 'POST').slice(postsBefore).flatMap((item) => item.body.contacts.map((contact) => contact.conversation_id));
  const progressLeft = await evaluate(popup, `chrome.storage.local.get('banana.messenger.scanProgress')`);
  if (autoDuring?.error !== 'scan-running' || !resumed?.ok || resumed.stopped || resumed.skipped !== 1 || resumePosts.join() !== '222'
    || progressLeft['banana.messenger.scanProgress']) {
    throw Error('Messenger resume failed: ' + JSON.stringify({ autoDuring, resumed, resumePosts, progressLeft }));
  }
  console.log('Messenger: full scan resumed (skipped 1 saved), auto scan did not stop it, progress cleared at the end');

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
  const afterImage = await evaluate(messenger, `({ composer: document.querySelector('[contenteditable="true"][role="textbox"]').textContent, title: document.title })`);
  if (!withImage?.ok || afterImage.composer !== 'Chào bạn' || afterImage.title !== 'attached:' + pngBytes) {
    throw Error('Messenger image attach failed: ' + JSON.stringify({ withImage, afterImage }));
  }
  const titleBeforeTextOnly = afterImage.title;
  const textOnly = await evaluate(popup, `chrome.tabs.sendMessage(${messengerTab.id},${JSON.stringify({ type: 'SEND_MESSENGER_MESSAGE', text: 'Chào bạn', conversationId: '222' })})`);
  const titleAfterTextOnly = await evaluate(messenger, 'document.title');
  if (!textOnly?.ok || titleAfterTextOnly !== titleBeforeTextOnly) {
    throw Error('Messenger text-only send unexpectedly touched the attach signal: ' + JSON.stringify({ textOnly, titleAfterTextOnly }));
  }
  console.log('Messenger: image attached to the composer before sending; text-only send leaves the attach signal untouched');

  // Bulk-send tab (Task 3): its own listUnsent-backed list, a live text+image preview. bulk-send.js loads the
  // list as soon as the dashboard page parses it (well before the mark-sent call above), so both fixture
  // contacts are still unsent there.
  const bulkTab = await evaluate(dashboard, `(() => {
    document.querySelector('#bulk-tab').click();
    return { bulkHidden: document.querySelector('#bulk-panel').hidden, scanHidden: document.querySelector('#scan-panel').hidden };
  })()`);
  const bulkList = await evaluate(dashboard, `({ rows: document.querySelectorAll('#bulk-contacts-body tr:not(.empty)').length, pagerHidden: document.querySelector('#bulk-pager').hidden })`);
  if (bulkTab.bulkHidden || !bulkTab.scanHidden || bulkList.rows !== 2 || !bulkList.pagerHidden) {
    throw Error('Bulk tab list failed: ' + JSON.stringify({ bulkTab, bulkList }));
  }
  console.log('Bulk tab: list loaded via listUnsent, pager hidden for 2 rows');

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
  const { root: bulkRoot } = await call('DOM.getDocument', {}, dashboard);
  const { nodeId: bulkImageNodeId } = await call('DOM.querySelector', { nodeId: bulkRoot.nodeId, selector: '#bulk-message-image' }, dashboard);
  await call('DOM.setFileInputFiles', { files: [bulkImagePath], nodeId: bulkImageNodeId }, dashboard);
  await evaluate(dashboard, `document.querySelector('#bulk-message-image').dispatchEvent(new Event('change', { bubbles: true }))`);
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

  // Scenario 1: a normal run sends to both unsent contacts, marks each sent exactly once, and empties the bulk list.
  sentIds.clear();
  const markSentBefore1 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).length;
  await evaluate(dashboard, `(globalThis.__run1 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:2,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run1 = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run1'), (value) => value === true);
  const markSentDuring1 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).slice(markSentBefore1);
  // Also checks #bulk-recipient-count/#bulk-contact-count reflect the server's true remaining total (0) after run()'s
  // own loadBulkContacts(1) resync, not a value corrupted down to the (now-empty) current page array's length.
  const bulkAfterRun1 = await evaluate(dashboard, `({ rows: document.querySelectorAll('#bulk-contacts-body tr:not(.empty)').length, status: document.querySelector('#bulk-status').textContent,
    recipientCount: document.querySelector('#bulk-recipient-count').textContent, contactCount: document.querySelector('#bulk-contact-count').textContent })`);
  if (markSentDuring1.length !== 2 || markSentDuring1.map((item) => item.url.match(/contacts\/([^/?]+)\/mark-sent$/)[1]).sort().join() !== '111,222'
    || bulkAfterRun1.rows !== 0 || !bulkAfterRun1.status.includes('2') || bulkAfterRun1.recipientCount !== '0' || bulkAfterRun1.contactCount !== '0') {
    throw Error('Bulk send scenario 1 (normal run) failed: ' + JSON.stringify({ markSentDuring1, bulkAfterRun1 }));
  }
  console.log('Bulk send: run() sends to both unsent contacts, marks each sent once, empties the contact list and resyncs the displayed counts');

  // Scenario 2: the backend's mark-sent fails every time. The message already went out for contact 1, so the exhausted
  // retry must halt the WHOLE run (not skip to contact 2) — never let a sent message go untracked.
  sentIds.clear();
  failMarkSent = true;
  const opensBefore2 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  await evaluate(dashboard, `(globalThis.__run2 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:2,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run2 = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run2'), (value) => value === true);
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

  // Scenario 4: stop() while the first contact's tab is still open must prevent a second tab from ever opening.
  sentIds.clear();
  const opensBefore4 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  await evaluate(dashboard, `(globalThis.__run4 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:2,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run4 = true; }), true)`);
  // Wait for confirmation that the first contact's tab has actually opened before stopping, so the test deterministically
  // exercises "stop while contact 1 is in flight" instead of racing stop() against fetchBatch's own async work.
  await pollUntil(() => evaluate(popup, 'globalThis.__messengerOpens').then((opens) => opens.length), (length) => length > opensBefore4);
  await evaluate(dashboard, 'BananaBulkSend.stop()');
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run4'), (value) => value === true);
  const opensAfter4 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  if (opensAfter4 - opensBefore4 !== 1) throw Error('Bulk send scenario 4 (stop mid-run) failed: opened ' + (opensAfter4 - opensBefore4) + ' tab(s), expected 1');
  console.log('Bulk send: stop() during the first contact prevents a second tab from ever opening');

  // Scenario 5: the Messenger page has no attach widget (attachImage returns attach-input-not-found). The message was
  // never sent, so the contact must never be marked sent, and must still be in the unsent pool for the next run.
  sentIds.clear();
  messengerPage = buildMessengerPage(false);
  await evaluate(dashboard, `(globalThis.__run5 = null, BananaBulkSend.run({text:'Chào',image:{base64:${JSON.stringify(pngBase64)},mime:'image/png'},recipientCount:1,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run5 = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run5'), (value) => value === true);
  messengerPage = buildMessengerPage(true);
  // Checks the FINAL status (text and class), not just that the contact stayed unsent — a per-contact skip message
  // that gets silently overwritten by a success-styled "done" summary would hide the failure from the operator.
  const status5 = await evaluate(dashboard, `({ text: document.querySelector('#bulk-status').textContent, className: document.querySelector('#bulk-status').className })`);
  if (sentIds.size !== 0 || !status5.text.includes('0/1') || status5.className.includes('success') || !status5.className.includes('error')) {
    throw Error('Bulk send scenario 5 (missing attach input) failed: ' + JSON.stringify({ sentIds: [...sentIds], status5 }));
  }
  await evaluate(dashboard, `(globalThis.__run5b = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:1,messagesPerContact:1,delaySeconds:0.05}).then(() => { globalThis.__run5b = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run5b'), (value) => value === true);
  if (sentIds.size !== 1) throw Error('Bulk send scenario 5 follow-up failed: the contact was not still findable in the unsent pool: ' + JSON.stringify([...sentIds]));
  console.log('Bulk send: a send failure (missing attach input) never marks the contact sent, and it stays unsent for the next run');

  // Scenario 6: messagesPerContact repeats must re-attach the image on every repeat, not just the first — proven by
  // the fixture's file-input change listener firing once per repeat.
  sentIds.clear();
  const opensBefore6 = (await evaluate(popup, 'globalThis.__messengerOpens')).length;
  await evaluate(dashboard, `(globalThis.__run6 = null, BananaBulkSend.run({text:'Chào',image:{base64:${JSON.stringify(pngBase64)},mime:'image/png'},recipientCount:1,messagesPerContact:2,delaySeconds:0.05}).then(() => { globalThis.__run6 = true; }), true)`);
  // Read window.__attachCount via the extension's own chrome.scripting API against the exact tab id the onCreated
  // listener already captured, rather than racing to discover-and-attach a second raw CDP session by URL: that
  // approach found the right page but was fragile under real-run timing (sometimes read before the race settled).
  await pollUntil(() => evaluate(popup, 'globalThis.__messengerOpens').then((opens) => opens.length), (length) => length > opensBefore6);
  const sendTabId6 = (await evaluate(popup, 'globalThis.__messengerOpens')).at(-1);
  const attachCount6 = await pollUntil(
    // world: 'MAIN' — the inline onchange handler sets window.__attachCount in the page's own main world, not the
    // isolated world chrome.scripting.executeScript injects into by default.
    () => evaluate(popup, `chrome.scripting.executeScript({ target: { tabId: ${sendTabId6} }, world: 'MAIN', func: () => window.__attachCount || 0 })
      .then((results) => results[0]?.result || 0).catch(() => 0)`),
    (count) => count >= 2
  );
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run6'), (value) => value === true);
  if (attachCount6 !== 2) throw Error('Bulk send scenario 6 (repeat re-attach) failed: attach listener fired ' + attachCount6 + ' time(s), expected 2');
  console.log('Bulk send: messagesPerContact repeats re-attach the image each time, not just once');

  // Scenario 7 (added on review): messagesPerContact: 2, repeat 1 sends but repeat 2 fails (the fixture's Send button
  // removes the composer right after its first click). The contact already received one real message, so it MUST
  // still be marked sent — a partial send is still a send — and the final status must warn instead of claiming
  // silent success.
  sentIds.clear();
  messengerPage = buildMessengerPage(true, true);
  const markSentBefore7 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).length;
  await evaluate(dashboard, `(globalThis.__run7 = null, BananaBulkSend.run({text:'Chào',image:null,recipientCount:1,messagesPerContact:2,delaySeconds:0.05}).then(() => { globalThis.__run7 = true; }), true)`);
  await pollUntil(() => evaluate(dashboard, 'globalThis.__run7'), (value) => value === true);
  messengerPage = buildMessengerPage(true, false);
  const markSentDuring7 = crmRequests.filter((item) => item.method === 'POST' && /\/mark-sent$/.test(item.url)).slice(markSentBefore7);
  const status7 = await evaluate(dashboard, `({ text: document.querySelector('#bulk-status').textContent, className: document.querySelector('#bulk-status').className })`);
  if (markSentDuring7.length !== 1 || sentIds.size !== 1 || status7.className.includes('success') || !status7.className.includes('error')) {
    throw Error('Bulk send scenario 7 (partial-send tracking) failed: ' + JSON.stringify({ markSentDuring7, sentIds: [...sentIds], status7 }));
  }
  console.log('Bulk send: a mid-repeat send failure after a real send still marks the contact sent, with a non-success status warning the operator');
} finally {
  socket?.close();
  browser.kill();
  adsServer.close();
  crmServer.close();
  browser.on('exit', () => rmSync(profile, { recursive: true, force: true }));
  rmSync(build, { recursive: true, force: true });
  rmSync(certDir, { recursive: true, force: true });
}
