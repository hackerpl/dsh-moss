import fs from 'node:fs';
const s = fs.readFileSync('D:/Project/dsh-moss/botanic-moss/index.js', 'utf8');
const m = s.match(/const BOOT_CSS = ("(?:[^"\\]|\\.)*");/);
if (!m) throw new Error('BOOT_CSS not found');
const css = JSON.parse(m[1]);
fs.writeFileSync('D:/Project/dsh-moss/_scratch/moss-eye/built.css', css);
console.log('css len', css.length);
const a = css.indexOf('[data-moss-corner]');
console.log(css.slice(a, css.indexOf('[data-moss-cross]')));
