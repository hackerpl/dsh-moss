import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { minify } from 'terser';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const outfile = path.join(root, 'botanic-moss', 'client.js');
const sourcePath = path.join(root, 'botanic-moss', 'client.src.js');
const threePath = path.join(here, 'node_modules', 'three', 'build', 'three.cjs');

// esbuild cannot spawn its native binary under this sandbox, so the bundle is
// assembled in-process: three.cjs is self-contained (no require calls) and is
// inlined as a local THREE module; the client source keeps `require('react')`
// resolved by the DSH browser module table through the factory parameter.
const three = fs.readFileSync(threePath, 'utf8');
const source = fs.readFileSync(sourcePath, 'utf8');

const raw = [
  'window.__ModuleLoader__.load({id:"@local/botanic-moss",factory:function(__dshRequire){',
  'var module={exports:{}};var exports=module.exports;',
  'var __THREE_BUNDLE=(function(){var module={exports:{}};var exports=module.exports;\n',
  three,
  '\nreturn module.exports;})();',
  'function require(name){return name==="three"?__THREE_BUNDLE:__dshRequire(name);}\n',
  source,
  '\nreturn module.exports;}});\n',
].join('');

const result = await minify(raw, {
  format: { comments: false },
  compress: { passes: 1 },
  mangle: true,
});
if (result.error) throw result.error;
const code = result.code || '';
fs.writeFileSync(outfile, code, 'utf8');
process.stdout.write(`wrote ${outfile} (${code.length} bytes)\n`);
