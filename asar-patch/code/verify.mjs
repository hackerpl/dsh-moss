/**
 * Offline verification of the patched serveWebDocument, without restarting DSH.
 * Self-contained copy of _build/verify-desktop.mjs: reads the archived patched
 * module from this folder, stubs its desktop-contract import, builds a minimal
 * web root, and exercises the exact / and /assets/moss-boot.js paths the
 * Electron protocol handler uses.
 *
 * Usage: node asar-patch/code/verify.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(HERE, 'verify-tmp');
fs.mkdirSync(TMP, { recursive: true });
fs.writeFileSync(TMP + '/desktop-contract-2kCRj8Bl.js', "export const r = 'x-dsh-native-access';\n");
fs.copyFileSync(HERE + '/web-document.patched.js', TMP + '/web-document.js');
fs.mkdirSync(TMP + '/root', { recursive: true });
fs.writeFileSync(TMP + '/root/index.html', '<!doctype html>\n<html><head><meta charset="UTF-8" /><script type="module" crossorigin src="./assets/index-DhwETCdw.js"></script></head><body><div id="root"></div></body></html>\n');

const { a: serveWebDocument } = await import('file:///' + TMP.replace(/\\/g, '/') + '/web-document.js');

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

const missing = await serveWebDocument(new Request('dsh-app://app/assets/nope.js'), TMP + '/root', true, 'light');
checks.unknownAsset404 = missing.status === 404;

console.log(JSON.stringify(checks, null, 2));
const failures = Object.entries(checks).filter(([k, v]) => k.endsWith('Status') ? v !== 200 : typeof v === 'boolean' && !v);
if (failures.length) { console.error('FAILED:', failures); process.exit(1); }
console.log('ALL CHECKS PASSED');
