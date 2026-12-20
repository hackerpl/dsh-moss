/**
 * Desktop boot-screen patch, shipped verbatim as Releases/desktop-patch.js.
 *
 * Only the MOSS boot screen belongs in app.asar. The main-UI theme, HUD and
 * WebGL ambience stay in the normal plugin bundle and are injected at runtime.
 *
 * The archive patch is deliberately boring:
 *   - one existing serveWebDocument module is replaced with same-length bytes;
 *   - the asar header hash is updated in place (same-length hex swap);
 *   - head.html + boot.js live outside the archive in resources/moss-boot.
 *
 * A stock module is saved before patching. Reverting restores those exact bytes
 * and removes the external assets, so even an already-imported patched module
 * stops injecting the boot screen on the next document request.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Electron's patched node:fs resolves any path ending in .asar inside the
// archive, so it cannot open the archive file itself from the Host process.
// `original-fs` is Electron's unpatched fs and is what the manual Node CLI
// already sees through plain node:fs. Keep normal fs for assets/profile files.
const require = createRequire(import.meta.url);
let archiveFs = fs;
if (process.versions && process.versions.electron) {
  try { archiveFs = require('original-fs'); } catch {}
}

export const PACKAGE_NAME = '@hackerpl/dsh-moss';
export const PLUGIN_ROW_ID = 'dsh-moss';
const MODULE_MARK = 'async function mossHead()';
const BOOT_HEAD = 'head.html';
const BOOT_JS = 'boot.js';
const MOSS_JS_ROUTE = '/assets/moss-boot.js';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function existingDir(value) {
  try { return typeof value === 'string' && value !== '' && fs.statSync(value).isDirectory(); }
  catch { return false; }
}

/** Locate the installed archive, profile and resources without trusting cwd. */
export function resolveInstallPaths(env = process.env, argv = process.argv, archiveOverride) {
  const argvList = Array.isArray(argv) ? argv : [];
  const argvArchive = argvList.find((arg) => /[/\\]app\.asar$/i.test(arg));
  let profileDir = env.MOSS_PROFILE_DIR || '';
  if (!profileDir) {
    const i = argvArchive ? argvList.indexOf(argvArchive) : -1;
    if (i >= 0 && typeof argvList[i + 1] === 'string' && existingDir(argvList[i + 1])) {
      profileDir = argvList[i + 1];
    }
  }
  // A Web host may run on a machine with Desktop installed. Never guess its path.
  const archive = archiveOverride || env.DSH_ASAR || argvArchive || '';
  return {
    archive,
    profileDir,
    assetDir: env.MOSS_ASSET_DIR || (archive && path.join(path.dirname(archive), 'moss-boot')),
  };
}

function optionsWith(opts) {
  const o = opts || {};
  const install = resolveInstallPaths(o.env || process.env, o.argv || process.argv, o.archive);
  return {
    archive: install.archive,
    assetDir: o.assetDir || install.assetDir,
    stateDir: o.stateDir || (o.env || process.env).MOSS_PATCH_STATE_DIR
      || path.join(os.homedir(), '.dsh', 'moss-boot-patch'),
    pluginRoot: o.pluginRoot || path.dirname(fileURLToPath(import.meta.url)),
    profileDir: o.profileDir || install.profileDir,
    graceMs: Number.isFinite(o.graceMs) ? o.graceMs : 300,
  };
}

function readArchiveInfo(archive) {
  const fd = archiveFs.openSync(archive, 'r');
  try {
    const size = archiveFs.fstatSync(fd).size;
    const sizeBuf = Buffer.alloc(8);
    archiveFs.readSync(fd, sizeBuf, 0, 8, 0);
    const headerPickleSize = sizeBuf.readUInt32LE(4);
    const headerBuf = Buffer.alloc(headerPickleSize);
    archiveFs.readSync(fd, headerBuf, 0, headerPickleSize, 8);
    const jsonLength = headerBuf.readUInt32LE(4);
    const header = JSON.parse(headerBuf.toString('utf8', 8, 8 + jsonLength));
    return { fd, size, headerPickleSize, header, dataStart: 8 + headerPickleSize };
  } catch (error) {
    archiveFs.closeSync(fd);
    throw error;
  }
}

function readRange(fd, position, length) {
  const buf = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = archiveFs.readSync(fd, buf, done, length - done, position + done);
    if (n <= 0) throw new Error('unexpected EOF while reading app.asar');
    done += n;
  }
  return buf;
}

function readFileRange(file, position, length) {
  const fd = archiveFs.openSync(file, 'r');
  try { return readRange(fd, position, length); }
  finally { archiveFs.closeSync(fd); }
}

function writeRange(archive, position, buf) {
  const fd = archiveFs.openSync(archive, 'r+');
  try {
    let done = 0;
    while (done < buf.length) done += archiveFs.writeSync(fd, buf, done, buf.length - done, position + done);
    archiveFs.fsyncSync(fd);
  } finally {
    archiveFs.closeSync(fd);
  }
}

function moduleLooksPatched(text) {
  return text.includes(MODULE_MARK) && text.includes('await mossHead()');
}

function moduleLooksSupported(text) {
  return text.includes('const MIME = {')
    && text.includes('\tconst target = resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));')
    && (text.includes('body.toString().replace("<head>", "<head>" + loadingStyle(loadingTheme) + APP_BOOT_SCRIPT)')
      || (moduleLooksPatched(text) && text.includes('loadingStyle(loadingTheme) + APP_BOOT_SCRIPT + await mossHead())')));
}

/** Find the serveWebDocument module in the archive header, tolerating DSH hash renames. */
function findModule(archive, info, hintRel) {
  const lib = info.header && info.header.files && info.header.files.lib;
  const files = lib && lib.files;
  if (!files) throw new Error('app.asar has no lib directory');
  const names = [];
  if (typeof hintRel === 'string' && files[hintRel]) names.push(hintRel);
  for (const name of Object.keys(files)) {
    if (/^web-document-.*\.js$/.test(name) && !names.includes(name)) names.push(name);
  }
  let lastError = '';
  for (const name of names) {
    const file = files[name];
    if (!file || file.offset === undefined || file.unpacked) continue;
    const rel = 'lib/' + name;
    const live = readRange(info.fd, info.dataStart + Number(file.offset), file.size);
    const liveSha = sha256(live);
    const expected = file.integrity && file.integrity.hash;
    if (expected && expected !== liveSha) {
      lastError = rel + ': installed bytes do not match the asar header hash';
      continue;
    }
    const text = live.toString('utf8');
    if (!moduleLooksSupported(text)) {
      lastError = rel + ': serveWebDocument anchors not found';
      continue;
    }
    return {
      rel, name, size: file.size, offset: Number(file.offset),
      absolute: info.dataStart + Number(file.offset), live, liveSha, text,
      headerHash: expected || liveSha,
      patched: moduleLooksPatched(text),
    };
  }
  throw new Error(lastError || 'serveWebDocument module not found in app.asar');
}

function replaceHeaderHash(archive, info, oldHash, newHash) {
  if (oldHash === newHash) return;
  const raw = readFileRange(archive, 8, info.headerPickleSize);
  const oldBuf = Buffer.from(oldHash, 'ascii');
  const newBuf = Buffer.from(newHash, 'ascii');
  let at = -1;
  let count = 0;
  while ((at = raw.indexOf(oldBuf, at + 1)) >= 0) {
    newBuf.copy(raw, at);
    count++;
  }
  if (count < 1) throw new Error('old module hash not found in asar header');
  writeRange(archive, 8, raw);
}

function verifyModule(archive, info, rel, expected) {
  const file = info.header.files.lib.files[path.basename(rel)];
  const live = readFileRange(archive, info.dataStart + Number(file.offset), file.size);
  if (!live.equals(expected)) throw new Error('verification failed: installed module bytes differ');
  const expectedHash = sha256(expected);
  if (file.integrity && file.integrity.hash) {
    const rawHeader = readFileRange(archive, 8, info.headerPickleSize);
    if (!rawHeader.includes(Buffer.from(expectedHash, 'ascii'))) {
      throw new Error('verification failed: header hash was not updated');
    }
  }
  return expectedHash;
}

function patchModule(original, assetDir) {
  const helper = [
    'const MOSS_DIR = ' + JSON.stringify(assetDir.replace(/\\/g, '/')) + ';',
    'async function mossRead(file) { return await readFile(MOSS_DIR + "/" + file); }',
    'async function mossHead() { try { return (await mossRead("head.html")).toString(); } catch { return ""; } }',
    '',
  ].join('\n');
  const special = [
    '\tif (pathname === "' + MOSS_JS_ROUTE + '") {',
    '\t\ttry {',
    '\t\t\tconst moss = await mossRead("boot.js");',
    '\t\t\treturn new Response(request.method === "HEAD" ? null : moss, { headers: { "content-type": MIME[".js"] } });',
    '\t\t} catch {}',
    '\t}',
  ].join('\n');
  const anchor = 'const MIME = {';
  const targetAnchor = '\tconst target = resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));';
  const oldInject = 'body.toString().replace("<head>", "<head>" + loadingStyle(loadingTheme) + APP_BOOT_SCRIPT)';
  if (!original.includes(anchor) || !original.includes(targetAnchor) || !original.includes(oldInject)) {
    throw new Error('serveWebDocument anchors missing');
  }
  let out = original;
  out = out.replace(anchor, helper + anchor);
  out = out.replace(targetAnchor, special + '\n' + targetAnchor);
  out = out.replace(oldInject, oldInject.slice(0, -1) + ' + await mossHead())');
  out = out.replace(/\/\*\*[\s\S]*?\*\/\n?/g, '');
  return out;
}

function padded(buf, length, label) {
  const bytes = Buffer.from(buf);
  if (bytes.length > length) throw new Error(label + ' is too large: ' + bytes.length + ' > ' + length);
  if (bytes.length === length) return bytes;
  if (length - bytes.length < 3) throw new Error(label + ' has too little padding room');
  // '\n//' is three bytes and keeps the trailing spaces in a JS comment.
  const exact = Buffer.concat([bytes, Buffer.from('\n//', 'ascii')]);
  const spaces = length - exact.length;
  return Buffer.concat([exact, Buffer.alloc(spaces, 0x20)]);
}

function writeAtomic(file, data) {
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function readBootSources(root) {
  const head = fs.readFileSync(path.join(root, 'boot', BOOT_HEAD));
  const boot = fs.readFileSync(path.join(root, 'boot', BOOT_JS));
  const headText = head.toString('utf8');
  const bootText = boot.toString('utf8');
  if (!headText.includes('data-moss-head="1"') || !headText.includes('<script defer src="' + MOSS_JS_ROUTE + '">')) {
    throw new Error('plugin boot/head.html is missing the MOSS boot markers');
  }
  if (!bootText.includes('__MOSS_EYE__') || !bootText.includes('__MOSS_BOOT__')) {
    throw new Error('plugin boot/boot.js is missing the eye/status contract');
  }
  if (headText.includes('data-moss-hud') || headText.includes('moss-stage-hud') || bootText.includes('__MOSS_HUD__')) {
    throw new Error('boot-only asset unexpectedly contains main-UI theme code');
  }
  return { head, boot };
}

function installAssets(assetDir, sources) {
  fs.mkdirSync(assetDir, { recursive: true });
  writeAtomic(path.join(assetDir, BOOT_HEAD), sources.head);
  writeAtomic(path.join(assetDir, BOOT_JS), sources.boot);
}

function removeAssets(assetDir) {
  fs.rmSync(path.join(assetDir, BOOT_HEAD), { force: true });
  fs.rmSync(path.join(assetDir, BOOT_JS), { force: true });
  try { fs.rmdirSync(assetDir); } catch {}
}

function readState(stateDir) {
  try { return JSON.parse(fs.readFileSync(path.join(stateDir, 'state.json'), 'utf8')); }
  catch { return null; }
}

function saveState(stateDir, state) {
  fs.mkdirSync(stateDir, { recursive: true });
  writeAtomic(path.join(stateDir, 'state.json'), JSON.stringify(state, null, 2) + '\n');
}

function validOriginal(buf, size) {
  if (!buf || buf.length !== size) return false;
  const text = buf.toString('utf8');
  return moduleLooksSupported(text) && !moduleLooksPatched(text);
}

function loadOriginal(p, mod, state) {
  const runtimeFile = path.join(p.stateDir, 'module.original');
  if (fs.existsSync(runtimeFile)) {
    const saved = fs.readFileSync(runtimeFile);
    if (validOriginal(saved, mod.size)) return saved;
  }
  const candidates = [
    process.env.MOSS_ORIGINAL_MODULE,
    path.join(p.pluginRoot, '..', '_scratch', 'asar-backup', 'web-document.original.js'),
    path.join(p.pluginRoot, '_scratch', 'asar-backup', 'web-document.original.js'),
    path.join(p.pluginRoot, 'web-document.original.js'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const saved = fs.readFileSync(candidate);
      if (!validOriginal(saved, mod.size)) continue;
      if (state && state.archive === p.archive && state.originalSha && sha256(saved) !== state.originalSha) continue;
      fs.mkdirSync(p.stateDir, { recursive: true });
      writeAtomic(runtimeFile, saved);
      return saved;
    } catch {}
  }
  return null;
}

/**
 * Install or refresh the Desktop boot-only injection. Never throws out of the
 * plugin lifecycle; callers receive a result object instead.
 */
export function ensureDesktopBoot(opts) {
  const p = optionsWith(opts);
  const sources = readBootSources(p.pluginRoot);
  const info = readArchiveInfo(p.archive);
  let mod;
  try { mod = findModule(p.archive, info, (readState(p.stateDir) || {}).rel); }
  finally { archiveFs.closeSync(info.fd); }

  const state = readState(p.stateDir) || {};
  if (!mod.patched) {
    const original = mod.live;
    fs.mkdirSync(p.stateDir, { recursive: true });
    writeAtomic(path.join(p.stateDir, 'module.original'), original);
    const next = {
      archive: p.archive, rel: mod.rel, size: mod.size,
      originalSha: mod.liveSha, patchedSha: null,
      patchedAt: null, revertedAt: state.revertedAt || null,
    };
    saveState(p.stateDir, next);
    const patched = padded(patchModule(mod.text, p.assetDir), mod.size, 'patched web-document module');
    const patchedSha = sha256(patched);
    try {
      writeRange(p.archive, mod.absolute, patched);
      replaceHeaderHash(p.archive, info, mod.liveSha, patchedSha);
      verifyModule(p.archive, info, mod.rel, patched);
      installAssets(p.assetDir, sources);
    } catch (error) {
      try { writeRange(p.archive, mod.absolute, original); } catch {}
      try { replaceHeaderHash(p.archive, info, patchedSha, mod.liveSha); } catch {}
      try { removeAssets(p.assetDir); } catch {}
      throw error;
    }
    const now = new Date().toISOString();
    next.patchedSha = patchedSha;
    next.patchedAt = now;
    saveState(p.stateDir, next);
    return { status: 'patched', archive: p.archive, rel: mod.rel, assetDir: p.assetDir, patchedSha };
  }

  // Already patched: only accept a recoverable original, then refresh boot assets.
  const original = loadOriginal(p, mod, state);
  if (!original) throw new Error('app.asar is already patched, but no valid original module backup was found; run the manual revert once');
  const patchedSha = mod.liveSha;
  installAssets(p.assetDir, sources);
  saveState(p.stateDir, {
    archive: p.archive, rel: mod.rel, size: mod.size,
    originalSha: sha256(original), patchedSha,
    patchedAt: state.patchedAt || new Date().toISOString(), revertedAt: state.revertedAt || null,
  });
  return { status: 'already-patched', archive: p.archive, rel: mod.rel, assetDir: p.assetDir, patchedSha };
}

/** Restore the stock serveWebDocument module and make the external assets inert. */
export function revertDesktopBoot(opts) {
  const p = optionsWith(opts);
  const info = readArchiveInfo(p.archive);
  let mod;
  try { mod = findModule(p.archive, info, (readState(p.stateDir) || {}).rel); }
  finally { archiveFs.closeSync(info.fd); }
  const state = readState(p.stateDir) || {};
  if (!mod.patched) {
    removeAssets(p.assetDir);
    if (state.archive === p.archive) {
      state.patchedSha = null;
      state.revertedAt = new Date().toISOString();
      saveState(p.stateDir, state);
    }
    return { status: 'already-stock', archive: p.archive, rel: mod.rel, assetDir: p.assetDir };
  }
  const original = loadOriginal(p, mod, state);
  if (!original) throw new Error('cannot revert: original web-document backup is missing');
  const originalSha = sha256(original);
  const liveSha = mod.liveSha;
  try {
    writeRange(p.archive, mod.absolute, original);
    replaceHeaderHash(p.archive, info, liveSha, originalSha);
    verifyModule(p.archive, info, mod.rel, original);
    removeAssets(p.assetDir);
  } catch (error) {
    try { writeRange(p.archive, mod.absolute, mod.live); } catch {}
    try { replaceHeaderHash(p.archive, info, originalSha, liveSha); } catch {}
    throw error;
  }
  saveState(p.stateDir, {
    archive: p.archive, rel: mod.rel, size: mod.size,
    originalSha, patchedSha: null,
    patchedAt: state.patchedAt || null, revertedAt: new Date().toISOString(),
  });
  return { status: 'reverted', archive: p.archive, rel: mod.rel, assetDir: p.assetDir, restoredSha: originalSha };
}

/**
 * Authoritative enough for the lifecycle guard: a surviving bundle row is not
 * enough, because the UI can disable the row in cordis.patch.yml directly.
 */
export function isPluginEnabled(profileDir, packageName = PACKAGE_NAME, rowId = PLUGIN_ROW_ID) {
  if (!profileDir) return false;
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8')); }
  catch { return false; }
  const bundles = pkg && pkg.dsh && pkg.dsh.profile && pkg.dsh.profile.bundles;
  if (!Array.isArray(bundles) || !bundles.includes(packageName)) return false;
  let patchText = '';
  try { patchText = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8'); }
  catch {}
  return !patchDisablesRow(patchText, rowId, packageName);
}

function unquote(value) {
  const v = String(value || '').trim();
  if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) return v.slice(1, -1);
  return v;
}

/** Minimal parser for the two shapes the profile writer emits for our top-level row. */
function patchDisablesRow(text, rowId, packageName) {
  let current = null;
  let disabled = false;
  const flush = () => {
    if (!current) return;
    if (current.id === rowId || current.name === packageName) disabled = current.disabled === true;
    current = null;
  };
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, '');
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (line.startsWith('-')) {
      flush();
      current = { id: null, name: null, disabled: false };
      const rest = line.replace(/^-\s*/, '').trim();
      if (rest.startsWith('{')) {
        for (const pair of rest.replace(/^\{|\}$/g, '').split(',')) {
          const m = pair.match(/^\s*([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*$/);
          if (!m) continue;
          if (m[1] === 'id') current.id = unquote(m[2]);
          if (m[1] === 'name') current.name = unquote(m[2]);
          if (m[1] === 'disabled') current.disabled = m[2].trim() === 'true';
        }
      } else {
        const m = rest.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
        if (m) {
          if (m[1] === 'id') current.id = unquote(m[2]);
          if (m[1] === 'name') current.name = unquote(m[2]);
          if (m[1] === 'disabled') current.disabled = m[2].trim() === 'true';
        }
      }
      continue;
    }
    if (!current) continue;
    // Fields of the top-level mapping are indented exactly two spaces. Deeper
    // `disabled` keys belong to nested inserts/groups and must not be mistaken
    // for the bundle row's own switch.
    const field = rawLine.match(/^  ([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*$/);
    if (!field) continue;
    if (field[1] === 'id') current.id = unquote(field[2]);
    if (field[1] === 'name') current.name = unquote(field[2]);
    if (field[1] === 'disabled') current.disabled = field[2].trim() === 'true';
  }
  flush();
  return disabled;
}

/**
 * Plugin lifecycle adapter. Patching happens synchronously on enable; disposal
 * only reverts after confirming that the profile really disabled the plugin.
 * Normal DSH shutdown also disposes fibers, but leaves the profile enabled and
 * therefore keeps the boot patch in place.
 */
export function activateDesktopBoot(opts) {
  const p = optionsWith(opts);
  // Skip both lifecycle hooks outside Desktop, including disposal on Web shutdown.
  if (!p.archive || !archiveFs.existsSync(p.archive)) return { dispose() {} };
  try {
    const result = ensureDesktopBoot(p);
    console.info('[moss-desktop] boot patch:', result.status, '(' + result.archive + ')');
  } catch (error) {
    console.warn('[moss-desktop] auto-patch failed:', error && error.stack ? error.stack : error);
  }
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      if (!p.profileDir) {
        console.warn('[moss-desktop] auto-revert skipped: desktop profile path is unknown');
        return;
      }
      let timer;
      try {
        timer = setTimeout(() => {
          timer = null;
          try {
            if (isPluginEnabled(p.profileDir)) return;
            const result = revertDesktopBoot(p);
            console.info('[moss-desktop] boot patch:', result.status);
          } catch (error) {
            console.warn('[moss-desktop] auto-revert failed:', error && error.stack ? error.stack : error);
          }
        }, p.graceMs);
        if (timer && typeof timer.unref === 'function') timer.unref();
      } catch (error) {
        console.warn('[moss-desktop] could not schedule auto-revert:', error && error.message ? error.message : error);
      }
    },
  };
}
