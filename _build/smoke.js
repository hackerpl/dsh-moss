const esbuild = require('esbuild');
esbuild.build({ stdin: { contents: 'const x = 1; module.exports = x;', resolveDir: __dirname }, bundle: true, write: false, format: 'cjs', platform: 'browser' })
  .then(r => { require('node:fs').writeFileSync(__dirname + '/../_scratch/esbuild-smoke.txt', 'OK ' + r.outputFiles[0].text.slice(0, 80)); })
  .catch(e => { require('node:fs').writeFileSync(__dirname + '/../_scratch/esbuild-smoke.txt', 'ERR ' + e.message); });
