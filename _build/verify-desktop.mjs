/**
 * Offline verification of the INSTALLED boot-only serveWebDocument patch.
 * No DSH restart is needed: the live module is read from app.asar, imported
 * next to a stub desktop-contract import, and exercised over / and the JS asset.
 * Run after enabling the plugin (which installs the patch) or manual patch.
 */
import fs from 'node:fs';
import path from 'node:path';

const ARCHIVE = process.env.DSH_ASAR || 'D:/Program Files/DSH NEXT/resources/app.asar';
const ROOT = 'D:/Project/dsh-moss';
const TMP = ROOT + '/_scratch/asar-backup/verify';
const REL = 'lib/web-document-xDASl_if.js';
fs.mkdirSync(TMP, { recursive: true });

// Read the live module directly from the archive rather than a stale backup copy.
const fd = fs.openSync(ARCHIVE, 'r');
let live;
try {
  const sizeBuf = Buffer.alloc(8);
  fs.readSync(fd, sizeBuf, 0, 8, 0);
  const headerSize = sizeBuf.readUInt32LE(4);
  const headerBuf = Buffer.alloc(headerSize);
  fs.readSync(fd, headerBuf, 0, headerSize, 8);
  const header = JSON.parse(headerBuf.toString('utf8', 8, 8 + headerBuf.readUInt32LE(4)));
  const dataStart = 8 + headerSize;
  let entry = header;
  for (const part of REL.split('/')) entry = entry.files[part];
  if (!entry) throw new Error('installed archive has no ' + REL);
  live = Buffer.alloc(entry.size);
  fs.readSync(fd, live, 0, entry.size, dataStart + Number(entry.offset));
} finally { fs.closeSync(fd); }
if (!live.toString('utf8').includes('await mossHead()')) {
  throw new Error('installed module is stock (plugin disabled / not patched); enable the plugin first');
}

fs.writeFileSync(TMP + '/desktop-contract-2kCRj8Bl.js', "export const r = 'x-dsh-native-access';\n");
fs.writeFileSync(TMP + '/web-document.js', live);
fs.mkdirSync(TMP + '/root', { recursive: true });
fs.writeFileSync(TMP + '/root/index.html', '<!doctype html>\n<html><head><meta charset="UTF-8" /><script type="module" crossorigin src="./assets/index-DhwETCdw.js"></script></head><body><div id="root"></div></body></html>\n');

const { a: serveWebDocument } = await import('file:///' + TMP + '/web-document.js?t=' + Date.now());
const doc = await serveWebDocument(new Request('dsh-app://app/'), TMP + '/root', true, 'light');
const html = await doc.text();
const checks = {
  status: doc.status,
  contentType: doc.headers.get('content-type'),
  bootReadyInHead: html.indexOf('__DSH_BOOT_READY__') >= 0 && html.indexOf('__DSH_BOOT_READY__') < html.indexOf('<script type="module"'),
  mossStyleInHead: html.includes('<style data-moss-head="1">'),
  darkFirstPaint: html.includes('html:has(#root:empty), html:has([data-dsh-boot]) { color-scheme: dark; background: #0b0c0e !important; }'),
  deferredBootScript: html.includes('<script defer src="/assets/moss-boot.js"></script>'),
  order: html.indexOf('data-moss-head') < html.indexOf('<script defer src="/assets/moss-boot.js">'),
  order2: html.indexOf('<script defer src="/assets/moss-boot.js">') < html.indexOf('<script type="module"'),
  headHasNoMainUiTheme: !html.includes('moss-stage-hud') && !html.includes('__MOSS_HUD__') && !html.includes('__MOSS_AMBIENCE__'),
};

const asset = await serveWebDocument(new Request('dsh-app://app/assets/moss-boot.js'), TMP + '/root', true, 'light');
const boot = await asset.text();
checks.assetStatus = asset.status;
checks.assetContentType = asset.headers.get('content-type');
checks.assetBytes = Buffer.byteLength(boot);
checks.assetHasEye = boot.includes('__MOSS_EYE__');
checks.assetHasGuard = boot.includes('__MOSS_BOOT__') && boot.includes('report');
checks.assetHasMinHold = boot.includes('__MOSS_BOOT_MIN_MS__');
checks.assetAnimatesUnderReducedMotion = boot.includes('__MOSS_RESPECT_REDUCED_MOTION__');
checks.assetScansCssModuleSpinner = boot.includes('[class*="spinner"]') && boot.includes('--dsh-boot-arc');
checks.assetHooksLateLoader = boot.includes('__ModuleLoader__') && boot.includes('pendingQueue');
checks.assetHasNoMainUi = !boot.includes('__MOSS_HUD__') && !boot.includes('__MOSS_AMBIENCE__') && !boot.includes('moss-stage-hud');
checks.assetMatchesBuild = boot === fs.readFileSync(ROOT + '/Releases/boot/boot.js', 'utf8');

const missing = await serveWebDocument(new Request('dsh-app://app/assets/nope.js'), TMP + '/root', true, 'light');
checks.unknownAsset404 = missing.status === 404;

console.log(JSON.stringify(checks, null, 2));
const failures = Object.entries(checks).filter(([k, v]) => k.endsWith('Status') ? v !== 200 : typeof v === 'boolean' && !v);
if (failures.length) { console.error('FAILED:', failures); process.exit(1); }
console.log('ALL CHECKS PASSED');
