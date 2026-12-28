import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:https';

// TikTok Ads against a fixture of its campaign table (markup copied from the live site on 2026-12-28), which like the
// site only renders the columns in view and reuses text nodes. A pass does not prove the live site still looks like this.
const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const work = mkdtempSync(join(tmpdir(), 'banana-tiktok-'));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=ads.tiktok.com',
  '-keyout', join(work, 'key.pem'), '-out', join(work, 'cert.pem')], { stdio: 'ignore' });
const fixture = `<!doctype html><meta charset="utf-8"><title>TikTok Ads</title>
<div id="box" style="width:900px;overflow:auto"><table class="ks-table__table" style="display:block;width:3346px"><thead><tr></tr></thead><tbody></tbody></table></div><script>
const columns = ['__selection__', 'switch', 'name', 'status', 'campaign_budget', 'stat_cost', ...Array.from({ length: 12 }, (_, i) => 'metric_' + i)];
const labels = { name: 'Tên', status: 'Trạng thái', campaign_budget: 'Ngân sách chiến dịch', stat_cost: 'Chi tiêu' };
let rows = [{ id: '101', name: 'Chiến dịch A', cost: '0.00 USD' }, { id: '102', name: 'Chiến dịch B', cost: '0.00 USD' }];
const tip = (text) => '<ks-tooltip-931><svg></svg><span slot="content">' + text + '</span></ks-tooltip-931>';
function cell(row, id) {
  if (id === 'name') return '<ks-link-931><span><div>' + tip('Chiến dịch Smart+') + '</div><span class="v">' + row.name + '</span></span></ks-link-931><ks-button-931><span>Sửa</span></ks-button-931>';
  if (id === 'status') return '<ks-status-dot-931>Đã tạm dừng</ks-status-dot-931><div role="button"><ks-text-931>Học tập</ks-text-931></div>';
  if (id === 'stat_cost') return '<div class="v">' + row.cost + '</div>';
  return id === '__selection__' || id === 'switch' ? '' : '<div>' + (id === 'campaign_budget' ? 'Toàn bộ' : id + '/' + row.id) + '</div>';
}
function draw() {
  const left = box.scrollLeft, shown = columns.map((id, i) => [id, i]).filter(([id, i]) => i < 3 || (i * 180 > left - 200 && i * 180 < left + 1000));
  document.querySelector('thead tr').innerHTML = shown.map(([id, i]) => '<th aria-colindex="' + (i + 1) + '" data-column-id="' + id + '"><ks-icon><svg></svg></ks-icon><span>' + (labels[id] || (id.startsWith('metric') ? 'Chỉ số ' + id : '')) + '</span>' + tip('Giải thích') + '</th>').join('');
  document.querySelector('tbody').innerHTML = rows.map((row) => '<tr data-row-id="' + row.id + '">' + shown.map(([id, i]) => '<td aria-colindex="' + (i + 1) + '" data-column-id="' + id + '">' + cell(row, id) + '</td>').join('') + '</tr>').join('');
}
box.addEventListener('scroll', draw); draw();
// React style: the first row element is reused for another campaign, and only text that differs is written.
function reuse(id, name) { const row = document.querySelector('tbody tr'); row.dataset.rowId = id; row.querySelector('[data-column-id=name] .v').firstChild.nodeValue = name; }
</script>`;
const server = createServer({ key: readFileSync(join(work, 'key.pem')), cert: readFileSync(join(work, 'cert.pem')) }, (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(fixture);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const site = `https://ads.tiktok.com:${server.address().port}/`;

const build = join(work, 'build');
for (const entry of ['manifest.json', 'popup', 'core', 'modules', 'background', 'icons']) cpSync(resolve(entry), join(build, entry), { recursive: true });
const patch = (file, change) => writeFileSync(join(build, file), change(readFileSync(join(build, file), 'utf8')));
patch('manifest.json', (text) => JSON.stringify({ ...JSON.parse(text), host_permissions: [site + '*'] }));
// The popup is opened as a tab here, so "the current tab" is the TikTok one.
patch('popup/popup.js', (text) => text.replace('{ active: true, currentWindow: true }', '{ url: "https://ads.tiktok.com/*" }'));
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--disable-background-networking', '--no-proxy-server', '--host-resolver-rules=MAP ads.tiktok.com 127.0.0.1',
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
  const page = async (url) => (await call('Target.attachToTarget', { targetId: (await call('Target.createTarget', { url })).targetId, flatten: true })).sessionId;
  const evaluate = async (session, expression) => {
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  const until = async (session, expression) => { for (let i = 0; i < 100; i++) { if (await evaluate(session, expression)) return true; await pause(100); } return false; };
  const check = (label, ok, detail) => { if (!ok) throw Error(`TikTok Ads (${label}) failed: ` + JSON.stringify(detail)); console.log('TikTok Ads:', label); };

  const { id: extension } = await call('Extensions.loadUnpacked', { path: build });
  const tiktok = await page(site + 'i18n/manage/campaign?aadvid=7');
  const popup = await page(`chrome-extension://${extension}/popup/popup.html`);
  await until(popup, `globalThis.BananaPopup && document.readyState === 'complete'`);
  await until(popup, `chrome.tabs.query({ url: 'https://ads.tiktok.com/*' }).then(([tab]) => tab?.status === 'complete')`);
  const activated = await evaluate(popup, `chrome.tabs.query({ url: 'https://ads.tiktok.com/*' }).then(([tab]) => chrome.runtime.sendMessage({ type: 'ACTIVATE_SITE', tabId: tab.id }))`);
  check('the site can be allowed', activated?.ok, activated);
  const open = async () => {
    await call('Page.reload', {}, popup);
    await call('Page.bringToFront', {}, tiktok); // as with the real popup, the page stays visible (hidden tabs get no scroll events)
    await pause(500);
    await until(popup, `document.body.classList.contains('site-authorized')`);
    await evaluate(popup, `document.querySelector('#menu-tiktok').click()`);
    if (!await until(popup, `document.querySelectorAll('#tiktok-rows tr').length > 0`)) throw Error('No rows: ' + await evaluate(popup, `document.querySelector('#tiktok-status').textContent`));
  };
  await open();
  const table = await evaluate(popup, `({ heads: [...document.querySelectorAll('#tiktok-columns th')].map((th) => th.textContent), first: [...document.querySelectorAll('#tiktok-rows tr:first-child input')].map((i) => i.value) })`);
  check('every column is read, including the ones out of view', table.heads.length === 17 && table.heads.slice(0, 4).join() === 'Tên,Trạng thái,Ngân sách chiến dịch,Chi tiêu'
    && table.first.slice(0, 4).join() === 'Chiến dịch A,Đã tạm dừng,Toàn bộ,0.00 USD' && table.first[15] === 'metric_11/101', table);
  check('the table is scrolled back', await evaluate(tiktok, `box.scrollLeft`) === 0);
  if (process.env.BANANA_SCREENSHOT_PATH) {
    await call('Emulation.setDeviceMetricsOverride', { width: 800, height: 520, deviceScaleFactor: 1, mobile: false }, popup);
    writeFileSync(process.env.BANANA_SCREENSHOT_PATH, Buffer.from((await call('Page.captureScreenshot', { format: 'png' }, popup)).data, 'base64'));
  }

  const cell = (row, id) => `document.querySelector('[data-row-id="${row}"] [data-column-id=${id}]').textContent`;
  await evaluate(popup, `(() => { const inputs = document.querySelectorAll('#tiktok-rows tr:first-child input'); inputs[0].value = 'Tên mới'; inputs[3].value = '99.00 USD'; inputs[15].value = '777';
    document.querySelector('#tiktok-rows .campaign-apply').click(); })()`);
  await until(tiktok, `${cell(101, 'stat_cost')} === '99.00 USD'`);
  const applied = await evaluate(tiktok, `({ name: ${cell(101, 'name')}, cost: ${cell(101, 'stat_cost')}, status: ${cell(101, 'status')}, other: ${cell(102, 'stat_cost')} })`);
  check('an edit changes only its own cells and keeps tooltip and buttons', applied.name === 'Chiến dịch Smart+Tên mớiSửa' && applied.cost === '99.00 USD' && applied.status === 'Đã tạm dừngHọc tập' && applied.other === '0.00 USD', applied);
  const stored = await evaluate(popup, `chrome.storage.local.get('banana.tiktok.overrides.v1').then((d) => d['banana.tiktok.overrides.v1'])`);
  check('only changed columns are saved', JSON.stringify(stored) === JSON.stringify({ '7::101': { key: '7::101', values: { metric_11: '777', name: 'Tên mới', stat_cost: '99.00 USD' } } }), stored);

  await evaluate(tiktok, `reuse('103', 'Chiến dịch C')`);
  check('a row reused for another campaign shows that campaign\'s own figures', await until(tiktok, `${cell(103, 'stat_cost')} === '0.00 USD' && ${cell(103, 'name')}.includes('Chiến dịch C')`), await evaluate(tiktok, cell(103, 'stat_cost')));

  await call('Page.reload', {}, tiktok);
  await pause(500);
  check('edits come back after a reload', await until(tiktok, `${cell(101, 'stat_cost')} === '99.00 USD'`));
  await evaluate(tiktok, `box.scrollLeft = 2400`);
  check('a column that scrolls into view is edited too', await until(tiktok, `document.querySelector('[data-row-id="101"] [data-column-id=metric_11]')?.textContent === '777'`));
  await evaluate(tiktok, `box.scrollLeft = 0`);

  await open();
  const reopened = await evaluate(popup, `document.querySelectorAll('#tiktok-rows tr:first-child input')[3].value`);
  await evaluate(popup, `document.querySelector('#tiktok-rows .campaign-reset').click()`);
  const back = await until(tiktok, `${cell(101, 'stat_cost')} === '0.00 USD' && ${cell(101, 'name')}.includes('Chiến dịch A')`);
  check('reset shows TikTok\'s own figures again', reopened === '99.00 USD' && back && await until(popup, `document.querySelectorAll('#tiktok-rows tr:first-child input')[3].value === '0.00 USD'`), { reopened, back });
} finally {
  socket?.close();
  const exited = new Promise((done) => browser.once('exit', done));
  browser.kill();
  await exited;
  server.close(); server.closeAllConnections();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
