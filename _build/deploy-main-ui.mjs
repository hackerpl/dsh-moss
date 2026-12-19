/**
 * Rebuild the separated artifacts and check that the split is still clean.
 *
 *   Releases/index.js          Host plugin: boot-patch lifecycle only
 *   Releases/client.js         Client module: theme + ambience + HUD
 *   Releases/desktop-patch.js  boot-only archive patch/lifecycle helper
 *   Releases/boot/*            boot-only assets (the ONLY Desktop payload)
 *
 * The archive is patched/reverted automatically by the enabled plugin. If the
 * patch is already installed in resources/moss-boot, refresh its assets here;
 * otherwise leave the installation stock until the plugin is enabled.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_ASSETS = process.platform === 'darwin'
  ? '/Applications/DSH NEXT.app/Contents/Resources/moss-boot'
  : process.platform === 'win32'
    ? 'D:/Program Files/DSH NEXT/resources/moss-boot'
    : '';
const ASSETS = process.env.MOSS_ASSET_DIR || DEFAULT_ASSETS;
const run = (file, args = []) =>
  execFileSync(process.execPath, [path.join(ROOT, '_build', file), ...args], { cwd: ROOT, stdio: 'inherit' });

run('build-boot.mjs');
if (ASSETS && fs.existsSync(path.join(ASSETS, 'boot.js'))) run('patch-desktop.mjs', ['--assets-only']);

const index = fs.readFileSync(path.join(ROOT, 'Releases/index.js'), 'utf8');
const client = fs.readFileSync(path.join(ROOT, 'Releases/client.js'), 'utf8');
const runtime = fs.readFileSync(path.join(ROOT, 'Releases/desktop-patch.js'), 'utf8');
const head = fs.readFileSync(path.join(ROOT, 'Releases/boot/head.html'), 'utf8');
const boot = fs.readFileSync(path.join(ROOT, 'Releases/boot/boot.js'), 'utf8');
const checks = [
  ['index.js is lifecycle only', index, ['activateDesktopBoot', 'ctx.effect'], ['__MOSS_EYE__', '__MOSS_STATUS__', '__MOSS_AMBIENCE__', '__MOSS_HUD__', 'moss-stage-hud']],
  ['client.js owns main UI', client, ['__ModuleLoader__.load', '__MOSS_AMBIENCE__', '__MOSS_HUD__', 'moss-stage-hud'], ['__MOSS_EYE__', '__MOSS_STATUS__', '__MOSS_BOOT__']],
  ['boot.js is boot only', boot, ['__MOSS_EYE__', '__MOSS_STATUS__', '__MOSS_BOOT__'], ['__MOSS_AMBIENCE__', '__MOSS_HUD__', 'moss-stage-hud']],
  ['head.html is eye only', head, ['data-moss-head="1"', '/assets/moss-boot.js'], ['data-moss-hud']],
  ['runtime owns archive lifecycle', runtime, ['ensureDesktopBoot', 'revertDesktopBoot', 'isPluginEnabled'], []],
];

let ok = true;
console.log('\n[deploy-main-ui] artifact boundary check');
for (const [label, text, required, forbidden] of checks) {
  const missing = required.filter(m => !text.includes(m));
  const leaked = forbidden.filter(m => text.includes(m));
  console.log(`  ${label}: ${Buffer.byteLength(text)} bytes; missing=[${missing}] leaked=[${leaked}]`);
  if (missing.length || leaked.length) ok = false;
}
console.log(ok ? '[deploy-main-ui] OK' : '[deploy-main-ui] FAILED');
if (!ok) process.exitCode = 1;
