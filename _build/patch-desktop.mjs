/**
 * Make the MOSS 550W boot screen the FIRST frame of the installed DSH Desktop.
 *
 * Why: serveWebDocument() injects loadingStyle + APP_BOOT_SCRIPT into the
 * packaged index.html, but plugin `webserver/index-inject` rows only reach the
 * renderer after `ipcMain.handle(IPC.boot)` awaits `runtime.startup`. So the
 * stock white HARNESS card covers the entire Host startup, and MOSS appears
 * only for the short tail.
 *
 * What this patch does (all inside the installed app.asar, NO header resize):
 *   - rewrites lib/web-document-xDASl_if.js in place, with EXACTLY the same
 *     byte length, so every asar offset stays valid;
 *   - appends resources/moss-boot/head.html (MOSS CSS + dark first-frame
 *     override + <script defer src="/assets/moss-boot.js">) into <head>;
 *   - serves /assets/moss-boot.js from resources/moss-boot/boot.js;
 *   - updates that file's SHA256 in the asar header (same-length hex swap) so
 *     even a build with per-file asar integrity validation accepts it.
 *
 * Assets are regenerated from botanic-moss/index.js (the single source of
 * truth), so `node _build/build-boot.mjs` then `node _build/patch-desktop.mjs`
 * is the full re-apply procedure after a DSH upgrade.
 *
 * Usage: node _build/patch-desktop.mjs [--assets-only | --revert]
 *   --assets-only  just regenerate head.html + boot.js from botanic-moss/index.js
 *                  (no asar writes; use this after rebuilding the bundle on an
 *                  already-patched installation).
 */
import fs from 'node:fs';
import crypto from 'node:crypto';

const ARCHIVE = 'D:/Program Files/DSH NEXT/resources/app.asar';
const ASSET_DIR = 'D:/Program Files/DSH NEXT/resources/moss-boot';
const BACKUP_DIR = 'D:/Project/dsh-moss/_scratch/asar-backup';
const PLUGIN_INDEX = 'D:/Project/dsh-moss/botanic-moss/index.js';
const REL = 'lib/web-document-xDASl_if.js';
const MOSS_JS_PATH = '/assets/moss-boot.js';

// ---- asar header -----------------------------------------------------------
const fd = fs.openSync(ARCHIVE, 'r');
const sizeBuf = Buffer.alloc(8);
fs.readSync(fd, sizeBuf, 0, 8, 0);
const headerPickleSize = sizeBuf.readUInt32LE(4);
const headerBuf = Buffer.alloc(headerPickleSize);
fs.readSync(fd, headerBuf, 0, headerPickleSize, 8);
const jsonLen = headerBuf.readUInt32LE(4);
const json = headerBuf.toString('utf8', 8, 8 + jsonLen);
const header = JSON.parse(json);
const dataStart = 8 + headerPickleSize; // exact: pickle size is 4-aligned
fs.closeSync(fd);

let entry = header;
for (const part of REL.split('/')) entry = entry.files[part];
if (!entry || !entry.offset) throw new Error('asar entry not found: ' + REL);
const absolute = dataStart + Number(entry.offset);
const originalLength = entry.size;
const oldHash = entry.integrity.hash;
console.log('asar entry   :', REL, 'size', originalLength, 'offset', entry.offset, 'absolute', absolute);
console.log('header JSON  :', jsonLen, 'bytes, dataStart', dataStart, 'sha', oldHash);

const backupFile = BACKUP_DIR + '/web-document.original.js';
const metaFile = BACKUP_DIR + '/patch.json';
fs.mkdirSync(BACKUP_DIR, { recursive: true });

// ---- assets ---------------------------------------------------------------
function extractPluginStrings() {
  const text = fs.readFileSync(PLUGIN_INDEX, 'utf8');
  const css = text.match(/const BOOT_CSS = ("(?:\\.|[^"\\])*");\n/);
  const js = text.match(/const BOOT_SCRIPT = ("(?:\\.|[^"\\])*");\n/);
  if (!css || !js) throw new Error('BOOT_CSS / BOOT_SCRIPT not found in ' + PLUGIN_INDEX);
  return { css: JSON.parse(css[1]), script: JSON.parse(js[1]) };
}

function buildAssets() {
  const { css, script } = extractPluginStrings();
  const head = [
    '<style data-moss-head="1">',
    css,
    /* Override loadingStyle()'s #fff so the very first paint is MOSS dark,
       scoped to the boot phase only (root empty / stock boot card present). */
    'html:has(#root:empty), html:has([data-dsh-boot]) { color-scheme: dark; background: #0b0c0e !important; }',
    'body:has(#root:empty), body:has([data-dsh-boot]) { background: #0b0c0e !important; }',
    '</style>',
    '<script defer src="' + MOSS_JS_PATH + '"><\/script>',
    '',
  ].join('\n');
  fs.mkdirSync(ASSET_DIR, { recursive: true });
  fs.writeFileSync(ASSET_DIR + '/head.html', head);
  fs.writeFileSync(ASSET_DIR + '/boot.js', script);
  console.log('assets       :', ASSET_DIR, 'head.html', Buffer.byteLength(head), 'boot.js', Buffer.byteLength(script));
}

// ---- patched module (same byte length) ------------------------------------
function patchModule(orig) {
  const helper = [
    'const MOSS_DIR = "' + ASSET_DIR + '";',
    'async function mossRead(file) { return await readFile(MOSS_DIR + "/" + file); }',
    'async function mossHead() { try { return (await mossRead("head.html")).toString(); } catch { return ""; } }',
    '',
  ].join('\n');
  const special = [
    '\tif (pathname === "' + MOSS_JS_PATH + '") {',
    '\t\ttry {',
    '\t\t\tconst moss = await mossRead("boot.js");',
    '\t\t\treturn new Response(request.method === "HEAD" ? null : moss, { headers: { "content-type": MIME[".js"] } });',
    '\t\t} catch {}',
    '\t}',
  ].join('\n');

  let out = orig;
  const anchor = 'const MIME = {';
  if (!out.includes(anchor)) throw new Error('module anchor missing');
  out = out.replace(anchor, helper + anchor);

  const targetAnchor = '\tconst target = resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));';
  if (!out.includes(targetAnchor)) throw new Error('target anchor missing');
  out = out.replace(targetAnchor, special + '\n' + targetAnchor);

  const oldInject = 'body.toString().replace("<head>", "<head>" + loadingStyle(loadingTheme) + APP_BOOT_SCRIPT)';
  const newInject = 'body.toString().replace("<head>", "<head>" + loadingStyle(loadingTheme) + APP_BOOT_SCRIPT + await mossHead())';
  if (!out.includes(oldInject)) throw new Error('inject anchor missing');
  out = out.replace(oldInject, newInject);

  // JSDoc blocks are pure ballast: free room without touching any behaviour.
  out = out.replace(/\/\*\*[\s\S]*?\*\/\n?/g, '');
  return out;
}

function pad(text, length) {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length > length) throw new Error('patched module too long: ' + bytes.length + ' > ' + length);
  if (bytes.length === length) return bytes;
  // A trailing line comment of spaces keeps the ESM valid and the size exact.
  const filler = '\n//' + ' '.repeat(length - bytes.length - 3);
  return Buffer.concat([bytes, Buffer.from(filler, 'utf8')]);
}

function writeAt(position, buffer) {
  const fd = fs.openSync(ARCHIVE, 'r+');
  try { fs.writeSync(fd, buffer, 0, buffer.length, position); }
  finally { fs.closeSync(fd); }
}

function replaceHash(newHash) {
  const hdr = Buffer.alloc(headerPickleSize);
  const f = fs.openSync(ARCHIVE, 'r');
  fs.readSync(f, hdr, 0, headerPickleSize, 8);
  fs.closeSync(f);
  const oldBuf = Buffer.from(oldHash, 'ascii');
  const newBuf = Buffer.from(newHash, 'ascii');
  let at = -1, count = 0;
  while ((at = hdr.indexOf(oldBuf, at + 1)) >= 0) {
    newBuf.copy(hdr, at);
    count++;
  }
  if (count !== 2) throw new Error('expected 2 header hash occurrences, found ' + count);
  writeAt(8, hdr);
  console.log('header hash  :', oldHash, '->', newHash, '(' + count + ' occurrences)');
}

function verify(patched) {
  const f = fs.openSync(ARCHIVE, 'r');
  const buf = Buffer.alloc(originalLength);
  fs.readSync(f, buf, 0, originalLength, absolute);
  fs.closeSync(f);
  if (!buf.equals(patched)) throw new Error('verify failed: archive bytes differ');
  const hdr = Buffer.alloc(headerPickleSize);
  const f2 = fs.openSync(ARCHIVE, 'r');
  fs.readSync(f2, hdr, 0, headerPickleSize, 8);
  fs.closeSync(f2);
  const newHash = crypto.createHash('sha256').update(patched).digest('hex');
  if (!hdr.includes(Buffer.from(newHash, 'ascii'))) throw new Error('verify failed: header hash missing');
  console.log('verify       : OK, sha256', newHash);
}

const original = Buffer.alloc(originalLength);
const fr = fs.openSync(ARCHIVE, 'r');
fs.readSync(fr, original, 0, originalLength, absolute);
fs.closeSync(fr);
if (!fs.existsSync(backupFile)) fs.writeFileSync(backupFile, original);
if (crypto.createHash('sha256').update(original).digest('hex') !== oldHash) {
  throw new Error('original content hash != asar header hash (already patched or different build?)');
}

const args = new Set(process.argv.slice(2));
if (args.has('--assets-only')) {
  buildAssets();
  console.log('assets-only  : asar untouched');
  process.exit(0);
}
if (args.has('--revert')) {
  // `oldHash` and `original` above describe the LIVE (patched) archive, not the
  // pre-patch state. Revert must use the saved backup + patch.json's oldHash,
  // otherwise it writes the patched bytes back and is a silent no-op.
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  const candidates = [backupFile, 'D:/Project/dsh-moss/asar-patch/code/web-document.original.js'];
  let backup = null, from = '';
  for (const p of candidates) {
    if (!fs.existsSync(p)) continue;
    const b = fs.readFileSync(p);
    if (b.length === originalLength && crypto.createHash('sha256').update(b).digest('hex') === meta.oldHash) {
      backup = b;
      from = p;
      break;
    }
  }
  if (!backup) throw new Error('original backup not found or hash mismatch (expected ' + meta.oldHash + ')');
  writeAt(absolute, backup);
  replaceHash(meta.oldHash);
  console.log('reverted     : original module + hash restored from', from);
  verify(backup);
} else {
  buildAssets();
  const patched = pad(patchModule(original.toString('utf8')), originalLength);
  fs.writeFileSync(BACKUP_DIR + '/web-document.patched.js', patched);
  fs.writeFileSync(metaFile, JSON.stringify({ rel: REL, absolute, size: originalLength, oldHash, newHash: crypto.createHash('sha256').update(patched).digest('hex'), assetDir: ASSET_DIR, patchedAt: new Date().toISOString() }, null, 2));
  writeAt(absolute, patched);
  replaceHash(crypto.createHash('sha256').update(patched).digest('hex'));
  verify(patched);
  console.log('patched      :', REL, patched.length, 'bytes (unchanged length)');
}
