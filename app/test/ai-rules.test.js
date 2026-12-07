// 一句話新增：不靠 AI 的規則判斷
const test = require('node:test'), assert = require('node:assert/strict');
const AI = require('../src/ai');
const T = new Date(2026, 11, 7);   // 2026-12-07 週一

test('「每週六下午…」是每週六，不是單次', () => {
  const r = AI.ruleParse('每週六下午整理冰箱', T);
  assert.equal(r.freq, 'weekly'); assert.deepEqual(r.days, [5]);
});
test('「下午」沒說幾點就是 13:00', () => {
  const r = AI.ruleParse('每週六下午整理冰箱', T);
  assert.equal(r.remind, '13:00');
});
