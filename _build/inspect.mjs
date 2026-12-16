import fs from 'node:fs';
const text = fs.readFileSync('D:/Project/dsh-moss/botanic-moss/client.js', 'utf8');
const out = [];
for (const needle of ['"react"', "'react'", 'react']) {
  let i = 0, n = 0;
  while ((i = text.indexOf(needle, i)) !== -1 && n < 5) {
    out.push(needle + ' @' + i + ': ' + text.slice(Math.max(0, i - 120), i + 120));
    i += needle.length; n++;
  }
}
out.push('tail: ' + text.slice(-600));
fs.writeFileSync('D:/Project/dsh-moss/_scratch/inspect.txt', out.join('\n') + '\n', 'utf8');
