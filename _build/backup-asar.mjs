/**
 * Back up the ENTIRE installed app.asar into the project directory.
 *
 * The backup lives at _scratch/asar-backup/app.asar.original (ignored by git)
 * with a metadata sidecar recording its size and SHA-256. It is the restore
 * point used by _build/restore-asar.mjs after applying the MOSS boot patch.
 *
 * Usage: node _build/backup-asar.mjs [--force]
 *   --force  replace an existing backup (only after checking its hash)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ARCHIVE = process.env.DSH_ASAR || 'D:/Program Files/DSH NEXT/resources/app.asar';
const DIR = path.join(ROOT, '_scratch', 'asar-backup');
const BACKUP = path.join(DIR, 'app.asar.original');
const META = path.join(DIR, 'app.asar.backup.json');
const REL = 'lib/web-document-xDASl_if.js';
const force = process.argv.includes('--force');

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject);
  });
}

function inspectArchive(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const sizeBuf = Buffer.alloc(8);
    fs.readSync(fd, sizeBuf, 0, 8, 0);
    const headerPickleSize = sizeBuf.readUInt32LE(4);
    const headerBuf = Buffer.alloc(headerPickleSize);
    fs.readSync(fd, headerBuf, 0, headerPickleSize, 8);
    const jsonLen = headerBuf.readUInt32LE(4);
    const header = JSON.parse(headerBuf.toString('utf8', 8, 8 + jsonLen));
    const dataStart = 8 + headerPickleSize;
    let entry = header;
    for (const part of REL.split('/')) entry = entry.files[part];
    const module = Buffer.alloc(entry.size);
    fs.readSync(fd, module, 0, entry.size, dataStart + Number(entry.offset));
    const pkg = header.files['package.json'];
    let version = 'unknown';
    if (pkg) {
      const pb = Buffer.alloc(pkg.size);
      fs.readSync(fd, pb, 0, pkg.size, dataStart + Number(pkg.offset));
      try { version = JSON.parse(pb.toString('utf8')).version || version; } catch {}
    }
    const text = module.toString('utf8');
    return { version, patched: text.includes('async function mossHead()') && text.includes('await mossHead()') };
  } finally {
    fs.closeSync(fd);
  }
}

if (!fs.existsSync(ARCHIVE)) {
  console.error('[backup-asar] installed archive not found:', ARCHIVE);
  process.exit(1);
}
const info = inspectArchive(ARCHIVE);
if (info.patched) {
  console.error('[backup-asar] installed app.asar is already patched; refusing to make it the restore point.');
  console.error('[backup-asar] restore the stock archive first (node _build/restore-asar.mjs), or point at an unpatched install.');
  process.exit(1);
}

if (fs.existsSync(BACKUP) && !force) {
  const meta = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : null;
  const bytes = fs.statSync(BACKUP).size;
  const hash = await sha256File(BACKUP);
  if (!meta || meta.sha256 !== hash || meta.bytes !== bytes) {
    console.error('[backup-asar] existing backup metadata/hash mismatch; refusing to trust it. Re-run with --force to replace.');
    process.exit(1);
  }
  console.log('[backup-asar] backup already present and verified');
  console.log('  backup :', BACKUP);
  console.log('  bytes  :', bytes);
  console.log('  sha256 :', hash);
  process.exit(0);
}

fs.mkdirSync(DIR, { recursive: true });
const tmp = BACKUP + '.tmp';
const srcStat = fs.statSync(ARCHIVE);
console.log('[backup-asar] copying', srcStat.size, 'bytes ...');
fs.copyFileSync(ARCHIVE, tmp);
const srcSha = await sha256File(ARCHIVE);
const tmpSha = await sha256File(tmp);
if (srcSha !== tmpSha) {
  fs.rmSync(tmp, { force: true });
  throw new Error('backup copy hash mismatch');
}
if (fs.existsSync(BACKUP)) fs.rmSync(BACKUP, { force: true });
fs.renameSync(tmp, BACKUP);
const meta = {
  archive: ARCHIVE,
  backup: BACKUP,
  bytes: srcStat.size,
  sha256: srcSha,
  appVersion: info.version,
  archiveMTime: srcStat.mtime.toISOString(),
  createdAt: new Date().toISOString(),
  note: 'Byte-for-byte backup of the stock installed app.asar before the MOSS 550W boot injection.',
};
fs.writeFileSync(META, JSON.stringify(meta, null, 2));
console.log('[backup-asar] OK backup:', BACKUP);
console.log('  bytes  :', meta.bytes);
console.log('  sha256 :', meta.sha256);
console.log('  version:', meta.appVersion);
console.log('  meta   :', META);
