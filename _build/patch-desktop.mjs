/**
 * Manual entry point for the same boot-only Desktop patch used automatically
 * by the plugin. Normal use needs no manual step: enabling the plugin calls
 * ensureDesktopBoot(), disabling calls revertDesktopBoot().
 *
 *   node _build/patch-desktop.mjs               install/refresh boot patch
 *   node _build/patch-desktop.mjs --assets-only copy boot assets, leave asar
 *   node _build/patch-desktop.mjs --revert      restore stock serveWebDocument
 *
 * Only boot/{head.html,boot.js} are copied to resources/moss-boot. The main-UI
 * theme/HUD/ambience stay in Releases/client.js and never enter app.asar.
 * DSH_ASAR overrides the archive path for tests; the byte-for-byte full backup
 * is managed separately by backup-asar.mjs / restore-asar.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDesktopBoot, revertDesktopBoot } from '../Releases/desktop-patch.js';
import { archive, assetDir } from './desktop-paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = new Set(process.argv.slice(2));
if (!assetDir || (!args.has('--assets-only') && !archive)) {
  console.error('[moss-patch] Set DSH_ASAR to the installed app.asar path.');
  process.exit(1);
}

if (args.has('--assets-only')) {
  const from = path.join(ROOT, 'Releases', 'boot');
  for (const file of ['head.html', 'boot.js']) {
    fs.mkdirSync(assetDir, { recursive: true });
    fs.copyFileSync(path.join(from, file), path.join(assetDir, file));
  }
  console.log('[moss-patch] refreshed boot assets only:', assetDir);
  console.log('[moss-patch] app.asar untouched');
  process.exit(0);
}

try {
  if (args.has('--revert')) {
    const result = revertDesktopBoot({ archive, assetDir });
    console.log('[moss-patch] revert:', result.status, result.archive);
    if (result.status === 'reverted') console.log('[moss-patch] stock boot screen restored; external boot assets removed');
    if (result.status === 'already-stock') console.log('[moss-patch] archive already contains the stock module');
  } else {
    const result = ensureDesktopBoot({ archive, assetDir });
    console.log('[moss-patch]', result.status, result.archive);
    console.log('[moss-patch] module:', result.rel, 'assets:', result.assetDir);
    console.log('[moss-patch] fully restart DSH once to load the archive patch into the Host process');
  }
} catch (error) {
  console.error('[moss-patch] failed:', error && error.stack ? error.stack : error);
  process.exitCode = 1;
}
