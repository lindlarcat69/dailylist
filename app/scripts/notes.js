// 從 src/changelog.js 產生 GitHub Releases 上的「這次更新了什麼」
const fs = require('fs'), path = require('path');
global.window = {};
require(path.join(__dirname, '..', 'src', 'changelog.js'));
const v = require('../package.json').version;
const e = window.CHANGELOG.find(x => x.v === v);
const body = e ? `## 這次更新了什麼（v${v}）\n\n` + e.items.map(i => `- ${i}`).join('\n') + '\n' : `v${v}\n`;
fs.writeFileSync(path.join(__dirname, '..', 'release-notes.md'), body);
console.log(body);
