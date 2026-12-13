// 提醒卡片要不要跳：特別是「一台電腦看過，另一台不要再跳」
const test = require('node:test'), assert = require('node:assert/strict');
const { alarmStep, alarmsReady, pruneSeen } = require('../src/alarmstep');

const DS = '2026-12-12';
const base = (o = {}) => ({ st: {}, due: null, rem: 9 * 60, nowMin: 9 * 60 + 5, nowMs: 0, ds: DS, occ: DS, id: 't1', reminded: undefined, overdueMarked: false, seen: {}, ...o });

test('提醒時間到了：跳提醒，記下今天提醒過', () => {
  const c = base(), r = alarmStep(c);
  assert.equal(r.show, 'remind'); assert.equal(r.reminded, true); assert.equal(c.st.shown, true);
});
test('還沒到提醒時間：不跳', () => {
  assert.equal(alarmStep(base({ nowMin: 8 * 60 })).show, null);
});
test('別台電腦今天已經提醒過：這台不跳，但記成跳過了（不會一直檢查）', () => {
  const c = base({ reminded: DS }), r = alarmStep(c);
  assert.equal(r.show, null); assert.equal(r.reminded, false); assert.equal(c.st.shown, true); assert.equal(r.changed, true);
});
test('昨天提醒過不算：今天照樣提醒', () => {
  assert.equal(alarmStep(base({ reminded: '2026-12-11' })).show, 'remind');
});
test('同一台電腦跳過了，不會再跳第二次', () => {
  const c = base(); alarmStep(c); assert.equal(alarmStep(c).show, null);
});
test('過了截止時間：跳逾時', () => {
  const r = alarmStep(base({ due: 10 * 60, nowMin: 10 * 60 + 3 }));
  assert.equal(r.show, 'overdue'); assert.equal(r.overdue, true);
});
test('別台電腦已經標成逾時：這台不再跳逾時', () => {
  const c = base({ due: 10 * 60, nowMin: 10 * 60 + 3, overdueMarked: true }), r = alarmStep(c);
  assert.equal(r.show, null); assert.equal(r.overdue, false); assert.equal(c.st.overdue, true);
});
test('截止前 5 分鐘：最後提醒，記成看過', () => {
  const r = alarmStep(base({ due: 10 * 60, nowMin: 9 * 60 + 56 }));
  assert.equal(r.show, 'final'); assert.equal(r.seenKey, `final|t1|${DS}`);
});
test('最後提醒在別台電腦看過了：這台不跳', () => {
  const r = alarmStep(base({ due: 10 * 60, nowMin: 9 * 60 + 56, seen: { [`final|t1|${DS}`]: DS } }));
  assert.equal(r.show, null); assert.equal(r.seenKey, null);
});
test('最後提醒會蓋過「先不要吵我」和貪睡', () => {
  const c = base({ due: 10 * 60, nowMin: 9 * 60 + 56, st: { quiet: true, snoozeUntil: 999 } }), r = alarmStep(c);
  assert.equal(r.show, 'final'); assert.equal(c.st.quiet, false); assert.equal(c.st.snoozeUntil, 0);
});
test('按了「先不要吵我」：提醒不跳', () => {
  assert.equal(alarmStep(base({ st: { quiet: true } })).show, null);
});
test('貪睡時間到了：再跳一次', () => {
  const c = base({ st: { shown: true, snoozeUntil: 100 }, nowMs: 200 });
  assert.equal(alarmStep(c).show, 'remind'); assert.equal(c.st.snoozeUntil, 0);
});
test('貪睡還沒到：不跳', () => {
  assert.equal(alarmStep(base({ st: { shown: true, snoozeUntil: 300 }, nowMs: 200 })).show, null);
});

test('剛開機：雲端資料還沒到就先不提醒，最多等 1 分鐘', () => {
  const o = { cloudReady: false, uid: 'u', localOnly: false, bootAt: 0 };
  assert.equal(alarmsReady({ ...o, now: 30 * 1000 }), false);
  assert.equal(alarmsReady({ ...o, now: 61 * 1000 }), true);
  assert.equal(alarmsReady({ ...o, cloudReady: true, now: 1 }), true);
  assert.equal(alarmsReady({ ...o, uid: '', now: 1 }), true);       // 沒登入雲端：不用等
  assert.equal(alarmsReady({ ...o, localOnly: true, now: 1 }), true);
});
test('看過的卡片只留 7 天', () => {
  const s = pruneSeen({ a: '2026-12-01', b: '2026-12-06', c: DS }, '2026-12-05');
  assert.deepEqual(Object.keys(s), ['b', 'c']);
});
