import { mkdtempSync, mkdirSync, cpSync, readFileSync, rmSync, renameSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = resolve('.');
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const output = resolve(process.argv[2] || `dist/banana-one-${manifest.version}.zip`);
const stage = mkdtempSync(join(tmpdir(), 'banana-package-'));
const temporaryZip = join(stage, 'package.zip');
const payload = join(stage, 'payload');
try {
  mkdirSync(payload);
  for (const entry of ['manifest.json', 'popup', 'core', 'modules', 'background']) {
    cpSync(join(root, entry), join(payload, entry), { recursive: true,
      filter: (source) => !source.includes('/.') && (!/\.[^/]+$/.test(source) || /\.(js|html|css|json)$/.test(source)) });
  }
  mkdirSync(join(payload, 'icons'));
  // SVGs shown by the popup and the dashboards, which are not manifest icons.
  for (const icon of [...Object.values(manifest.icons), 'icons/banana-one.svg', 'icons/facebook.svg', 'icons/zalo.svg', 'icons/tiktok.svg']) cpSync(join(root, icon), join(payload, icon));
  for (const path of [manifest.action.default_popup, manifest.background.service_worker, ...Object.values(manifest.icons)]) {
    if (!existsSync(join(payload, path))) throw Error(`Missing package file: ${path}`);
  }
  execFileSync('zip', ['-q', '-r', temporaryZip, 'manifest.json', 'popup', 'core', 'modules', 'background', 'icons'], { cwd: payload });
  execFileSync('unzip', ['-t', '-q', temporaryZip]);
  mkdirSync(resolve(output, '..'), { recursive: true });
  renameSync(temporaryZip, output);
  console.log(output);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
