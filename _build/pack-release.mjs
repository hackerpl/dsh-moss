/** Pack on a local filesystem so shared-volume modes and metadata don't leak. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const release = path.join(root, 'Releases');
const output = path.join(root, 'output', 'npm');
const required = [
  'package.json', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md',
  'index.js', 'client.js', 'desktop-patch.js', 'boot/head.html', 'boot/boot.js',
  'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'icon.svg',
  'docs/DETAIL.md', 'docs/preview.svg',
];

// npm omits some hidden files. Inspect the actual DSH directory first, without
// following links or modifying anything that isn't part of the release.
function checkReleaseTree() {
  const missing = new Set(required);
  const directories = new Set(required.map(file => path.posix.dirname(file)));
  const unexpected = [];
  function visit(dir) {
    for (const entry of fs.readdirSync(path.join(release, dir), { withFileTypes: true })) {
      const name = path.posix.join(dir, entry.name);
      if (entry.isDirectory() && directories.has(name)) visit(name);
      else if (!entry.isFile() || !missing.delete(name)) unexpected.push(name);
    }
  }
  visit('');
  const issues = [];
  if (unexpected.length) issues.push('Unexpected entries: ' + unexpected.join(', '));
  if (missing.size) issues.push('Missing files: ' + [...missing].join(', '));
  if (issues.length) throw new Error('Invalid Releases/ directory. ' + issues.join('. '));
}

checkReleaseTree();
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'moss-pack-'));
try {
  // Use npm's own allowlist. Read exact lengths because some shared volumes
  // add zero padding to the last block when copying large files.
  const pack = (cwd, preview = false) => JSON.parse(execSync(
    preview ? 'npm pack --ignore-scripts --json --dry-run' : 'npm pack --ignore-scripts --json',
    { cwd, encoding: 'utf8', windowsHide: true }))[0];
  const { files } = pack(release, true);
  for (const { path: name } of files) {
    const from = path.join(release, name);
    const to = path.join(stage, name);
    const size = fs.statSync(from).size;
    const data = fs.readFileSync(from);
    if (data.length < size || data.subarray(size).some(Boolean) || data.subarray(0, size).includes(0)) {
      throw new Error('Invalid release text file: ' + name);
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, data.subarray(0, size));
    fs.chmodSync(to, 0o644);
  }
  const result = pack(stage);
  const manifest = new Map(result.files.map(file => [file.path, file.mode]));
  if (manifest.size !== required.length || required.some(name => manifest.get(name) !== 0o644)) {
    throw new Error('Unexpected npm contents or permissions: ' + JSON.stringify(result.files));
  }
  fs.mkdirSync(output, { recursive: true });
  const dest = path.join(output, result.filename);
  fs.writeFileSync(dest, fs.readFileSync(path.join(stage, result.filename)));
  console.log(dest, result.entryCount, 'files (0644)', result.integrity);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
