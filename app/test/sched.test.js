// 重複工作「哪一天要做」
const test = require('node:test'), assert = require('node:assert/strict');
const { isDue, s2d } = require('../src/sched');
const due = (t, s) => isDue({ created: '2026-01-05', ...t }, s2d(s));

test('每日：只有勾的那幾天', () => {
  const t = { freq: 'daily', days: [0, 1, 2, 3, 4] };
  assert.ok(due(t, '2026-12-07'));          // 週一
  assert.ok(!due(t, '2026-12-12'));         // 週六
});
test('每週六', () => {
  const t = { freq: 'weekly', days: [5] };
  assert.ok(due(t, '2026-12-12')); assert.ok(!due(t, '2026-12-11'));
});
test('隔週：從起始那週算，一週做一週不做', () => {
  const t = { freq: 'weekly', days: [3], interval: 2, anchor: '2026-12-03' };   // 週四
  assert.ok(due(t, '2026-12-03')); assert.ok(!due(t, '2026-12-10')); assert.ok(due(t, '2026-12-17'));
});
test('每月 31 號：小月改成月底那天', () => {
  const t = { freq: 'monthly', monthday: 31 };
  assert.ok(due(t, '2026-11-30')); assert.ok(due(t, '2026-12-31')); assert.ok(due(t, '2027-02-28'));
});
test('每月第二個週三、最後一個週五', () => {
  assert.ok(due({ freq: 'monthly', monthMode: 'nth', nths: [2], nthWds: [2] }, '2026-12-09'));
  assert.ok(!due({ freq: 'monthly', monthMode: 'nth', nths: [2], nthWds: [2] }, '2026-12-02'));
  assert.ok(due({ freq: 'monthly', monthMode: 'nth', nths: [-1], nthWds: [4] }, '2026-12-25'));
  assert.ok(!due({ freq: 'monthly', monthMode: 'nth', nths: [-1], nthWds: [4] }, '2026-12-18'));
});
test('月底：當月最後一個上班日', () => {
  assert.ok(due({ freq: 'monthend' }, '2026-10-30'));   // 10/31 是週六
  assert.ok(!due({ freq: 'monthend' }, '2026-10-31'));
  assert.ok(due({ freq: 'monthend' }, '2026-12-31'));
});
test('每年', () => {
  assert.ok(due({ freq: 'yearly', yearMonth: 2, monthday: 29 }, '2027-02-28'));
  assert.ok(due({ freq: 'yearly', yearMonth: 3, monthday: 1 }, '2027-03-01'));
});
test('單次', () => { assert.ok(due({ freq: 'once', date: '2026-12-11' }, '2026-12-11')); });
