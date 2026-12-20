import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('pack rejects unexpected and missing entries before npm can filter them', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moss-pack-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = path.join(root, '_build', 'pack-release.mjs');
  const release = path.join(root, 'Releases');
  fs.mkdirSync(path.dirname(script));
  fs.copyFileSync(new URL('./pack-release.mjs', import.meta.url), script);
  fs.cpSync(new URL('../Releases/', import.meta.url), release, { recursive: true });

  const extra = path.join(release, 'boot', '._boot.js');
  fs.writeFileSync(extra, 'metadata');
  fs.mkdirSync(path.join(release, 'drafts'));
  fs.unlinkSync(path.join(release, 'docs', 'preview.svg'));
  const run = spawnSync(process.execPath, [script], { encoding: 'utf8', cwd: root });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Unexpected entries: .*boot\/\._boot\.js/);
  assert.match(run.stderr, /Unexpected entries: .*drafts/);
  assert.match(run.stderr, /Missing files: .*docs\/preview\.svg/);
  assert.equal(fs.readFileSync(extra, 'utf8'), 'metadata');
  assert.equal(fs.existsSync(path.join(root, 'output')), false);
});
