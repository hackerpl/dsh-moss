// Only the manual Desktop tools may assume a conventional installation path.
import path from 'node:path';
import { resolveInstallPaths } from '../Releases/desktop-patch.js';

const install = resolveInstallPaths();
const defaults = {
  darwin: '/Applications/DSH NEXT.app/Contents/Resources/app.asar',
  win32: 'D:/Program Files/DSH NEXT/resources/app.asar',
};
export const archive = install.archive || defaults[process.platform];
export const assetDir = install.assetDir || (archive && path.join(path.dirname(archive), 'moss-boot'));
