/**
 * Rebuild and deploy the persistent MOSS main-UI layer.
 *
 *   node _build/build-boot.mjs                     # rebuild dsh-moss plugin index.js
 *   node _build/patch-desktop.mjs --assets-only    # regenerate head.html + boot.js
 *   (plugin reload via plugin_manager, or HMR on the linked package)
 *
 * This script chains the two local build steps and verifies that both the
 * plugin bundle (Web GUI path) and the Desktop first-frame assets contain the
 * new ambience / HUD markers. It never writes app.asar: the asar patch that
 * redirects to /assets/moss-boot.js is already installed (see patch.json).
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const ROOT = 'D:/Project/dsh-moss';
const ASSETS = 'D:/Program Files/DSH NEXT/resources/moss-boot';
const run = (file, args = []) =>
  execFileSync(process.execPath, [ROOT + '/_build/' + file, ...args], { cwd: ROOT, stdio: 'inherit' });

run('build-boot.mjs');
run('patch-desktop.mjs', ['--assets-only']);

const index = fs.readFileSync(ROOT + '/botanic-moss/index.js', 'utf8');
const head = fs.readFileSync(ASSETS + '/head.html', 'utf8');
const boot = fs.readFileSync(ASSETS + '/boot.js', 'utf8');
const markers = ['data-moss-ambience', 'moss-stage-hud', '__MOSS_AMBIENCE__', '__MOSS_HUD__'];

const report = [];
let ok = true;
for (const [name, text] of [['index.js', index], ['head.html', head], ['boot.js', boot]]) {
  const missing = markers.filter(m => !text.includes(m) && !(name === 'head.html' && m.startsWith('__MOSS_')));
  report.push({ file: name, bytes: Buffer.byteLength(text), missingMarkers: missing });
  if (missing.length) ok = false;
}
console.log('\n[deploy-main-ui] asset check');
for (const r of report) console.log(`  ${r.file}: ${r.bytes} bytes, missing: ${r.missingMarkers.join(', ') || 'none'}`);
console.log(ok ? '[deploy-main-ui] OK' : '[deploy-main-ui] FAILED');
if (!ok) process.exitCode = 1;
