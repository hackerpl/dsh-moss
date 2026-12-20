import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { activateDesktopBoot, resolveInstallPaths } from '../Releases/desktop-patch.js';

function sandbox(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'moss-host-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Web activation and repeated disposal are silent and leave no files', t => {
  const dir = sandbox(t);
  const info = t.mock.method(console, 'info', () => {});
  const warn = t.mock.method(console, 'warn', () => {});
  const argv = ['node', 'dsh', 'web'];
  assert.deepEqual(resolveInstallPaths({}, argv), { archive: '', profileDir: '', assetDir: '' });
  for (const env of [{}, { DSH_ASAR: path.join(dir, 'missing.asar') }]) {
    const guard = activateDesktopBoot({ env, argv, stateDir: dir, pluginRoot: dir });
    guard.dispose();
    guard.dispose();
  }
  assert.equal(info.mock.callCount(), 0);
  assert.equal(warn.mock.callCount(), 0);
  assert.deepEqual(readdirSync(dir), []);
});

test('Desktop honors argv, explicit overrides and the associated profile', t => {
  const dir = sandbox(t);
  const archive = path.join(dir, 'app.asar');
  const argv = ['node', 'host', archive, dir];
  assert.deepEqual(resolveInstallPaths({}, argv), {
    archive, profileDir: dir, assetDir: path.join(dir, 'moss-boot'),
  });
  const env = { DSH_ASAR: 'test.asar', MOSS_PROFILE_DIR: 'profile', MOSS_ASSET_DIR: 'assets' };
  assert.deepEqual(resolveInstallPaths(env, argv), {
    archive: env.DSH_ASAR, profileDir: 'profile', assetDir: 'assets',
  });
});

test('An invalid installed archive still warns without breaking plugin activation', t => {
  const dir = sandbox(t);
  const archive = path.join(dir, 'app.asar');
  writeFileSync(archive, Buffer.alloc(8));
  const warn = t.mock.method(console, 'warn', () => {});
  const guard = activateDesktopBoot({ env: {}, argv: ['node', archive], stateDir: dir });
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /auto-patch failed/);
  guard.dispose();
});
