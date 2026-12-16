import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const files = [
  'botanic-moss/index.js',
  'botanic-moss/client.src.js',
  'botanic-moss/client.js',
  'botanic-moss/package.json',
  'botanic-moss/cordis.patch.yml',
  'botanic-moss/locale/en.json',
  'botanic-moss/locale/zh.json',
];
const messages = [];
for (const rel of files) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) { messages.push('MISSING ' + rel); continue; }
  const text = fs.readFileSync(p, 'utf8');
  if (rel.endsWith('.json')) {
    try { JSON.parse(text); messages.push('OK json ' + rel + ' (' + text.length + ' bytes)'); }
    catch (e) { messages.push('BAD json ' + rel + ': ' + e.message); }
  } else if (rel.endsWith('.js')) {
    try { new vm.Script(text, { filename: rel }); messages.push('OK js ' + rel + ' (' + text.length + ' bytes)'); }
    catch (e) { messages.push('BAD js ' + rel + ': ' + e.message); }
  } else messages.push('OK text ' + rel + ' (' + text.length + ' bytes)');
}
// manifest / registration consistency
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'botanic-moss/package.json'), 'utf8'));
const client = fs.readFileSync(path.join(root, 'botanic-moss/client.js'), 'utf8');
messages.push('pkg.name=' + pkg.name + ' clientIdMatch=' + client.includes('id:"@local/botanic-moss"'));
messages.push('reactExternal=' + /require\(["']react["']\)/.test(client));
messages.push('slotPresent=' + client.includes('conversation.hero.brand.mark'));
messages.push('threeInlined=' + client.includes('WebGLRenderer'));
fs.writeFileSync(path.join(root, '_scratch', 'validate.txt'), messages.join('\n') + '\n', 'utf8');
