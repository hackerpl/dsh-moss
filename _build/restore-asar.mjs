/**
 * Restore the ENTIRE installed app.asar from the project backup, undoing the
 * MOSS boot injection (and any other change made since the backup).
 *
 * Restore is in-place (same byte length, no header rewrite) and hash-verified.
 * A fully restarted DSH is required afterwards.
 *
 * Usage: node _build/restore-asar.mjs [--force]
 *   --force  overwrite even if the installed archive no longer matches the
 *            backup or the last patched state (e.g. after a DSH upgrade).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// DSH_ASAR override exists for testing restore against a copy of the archive.
const ARCHIVE = process.env.DSH_ASAR || 'D:/Program Files/DSH NEXT/resources/app.asar';
const DIR = path.join(ROOT, '_scratch', 'asar-backup');
const BACKUP = path.join(DIR, 'app.asar.original');
const META = path.join(DIR, 'app.asar.backup.json');
const STATE = path.join(DIR, 'archive-state.json');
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

if (!fs.existsSync(BACKUP) || !fs.existsSync(META)) {
  console.error('[restore-asar] backup missing:', BACKUP);
  console.error('[restore-asar] run `node _build/backup-asar.mjs` on an unpatched install first.');
  process.exit(1);
}
const meta = JSON.parse(fs.readFileSync(META, 'utf8'));
const backupStat = fs.statSync(BACKUP);
const backupSha = await sha256File(BACKUP);
if (backupStat.size !== meta.bytes || backupSha !== meta.sha256) {
  console.error('[restore-asar] backup failed verification (size/hash mismatch with metadata); refusing.');
  process.exit(1);
}
if (!fs.existsSync(ARCHIVE)) {
  console.error('[restore-asar] installed archive not found:', ARCHIVE);
  process.exit(1);
}
const liveStat = fs.statSync(ARCHIVE);
if (liveStat.size !== backupStat.size) {
  console.error('[restore-asar] installed archive size changed (' + liveStat.size + ' != backup ' + backupStat.size + ').');
  console.error('[restore-asar] this usually means DSH was upgraded/reinstalled; the backup is from a different build.');
  console.error('[restore-asar] refusing an unsafe in-place overwrite.');
  process.exit(1);
}
const liveSha = await sha256File(ARCHIVE);
if (liveSha === meta.sha256) {
  console.log('[restore-asar] installed archive already equals the backup; nothing to do.');
  console.log('  backup sha256:', backupSha);
  process.exit(0);
}
let state = null;
try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch {}
if (!force && !(state && state.patchedSha256 === liveSha)) {
  console.error('[restore-asar] installed app.asar differs from both the backup and the last patched state.');
  console.error('[restore-asar] DSH may have been upgraded since the backup; refusing to overwrite without --force.');
  process.exit(1);
}

console.log('[restore-asar] restoring', backupStat.size, 'bytes from', BACKUP);
const src = fs.openSync(BACKUP, 'r');
const dst = fs.openSync(ARCHIVE, 'r+');
try {
  const chunk = Buffer.allocUnsafe(8 * 1024 * 1024);
  let offset = 0;
  while (offset < backupStat.size) {
    const want = Math.min(chunk.length, backupStat.size - offset);
    const n = fs.readSync(src, chunk, 0, want, offset);
    if (n <= 0) throw new Error('unexpected EOF in backup at offset ' + offset);
    let written = 0;
    while (written < n) written += fs.writeSync(dst, chunk, written, n - written, offset + written);
    offset += n;
  }
  fs.fsyncSync(dst);
} finally {
  fs.closeSync(src);
  fs.closeSync(dst);
}
const finalSha = await sha256File(ARCHIVE);
if (finalSha !== meta.sha256) {
  throw new Error('restore verification failed: sha256 ' + finalSha + ' != ' + meta.sha256);
}
console.log('[restore-asar] OK restored original app.asar');
console.log('  sha256:', finalSha);
console.log('  Fully quit and restart DSH to load the restored archive.');
