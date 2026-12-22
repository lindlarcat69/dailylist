// 每個畫面的程式都要能載入：語法錯，或兩個東西取了一樣的名字（v4.22.0 前差點發出去：白板的 hit 重複），整個畫面都會壞掉
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');
const inline = f => [...fs.readFileSync(path.join(SRC, f), 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const compile = (code, name) => { try { new vm.Script(code, { filename: name }); } catch (e) { assert.fail(`${name}：${e.message}`); } };

for (const f of ['board.html', 'alarm.html', 'guide.html']) {
  if (!fs.existsSync(path.join(SRC, f))) continue;
  test(`${f} 的程式載入得了`, () => inline(f).forEach((c, i) => compile(c, `${f} 第 ${i + 1} 段`)));
}
test('主視窗的程式（src/ui/*.js 照載入順序放在一起）載入得了、沒有重複的名字', () => {
  const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="(ui\/[^"]+)"><\/script>/g)].map(m => m[1]);
  assert.ok(files.length >= 5, '找不到 ui/*.js');
  compile(files.map(f => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n;\n'), 'src/ui/*.js');
  inline('index.html').forEach((c, i) => compile(c, `index.html 第 ${i + 1} 段`));
});
test('主程式 main.js 語法沒錯', () => compile(fs.readFileSync(path.join(SRC, 'main.js'), 'utf8').replace(/^#!.*/, ''), 'main.js'));
test('看照片 viewer.js 語法沒錯', () => compile(fs.readFileSync(path.join(SRC, 'viewer.js'), 'utf8'), 'viewer.js'));
