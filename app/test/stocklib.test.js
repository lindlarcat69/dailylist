// 庫存算法：先進先出、盤點、預計扣除、異動紀錄
const test = require('node:test'), assert = require('node:assert/strict');
const SL = require('../src/stocklib.cjs');
const B = () => [{ id: 'a', in: '2026-12-01', qty: 2, exp: '2026-12-20' }, { id: 'b', in: '2026-12-05', qty: 3, exp: '' }];

test('用掉時先扣最早進貨的那批', () => {
  const bs = SL.adjust(B(), -3, '2026-12-07');
  assert.equal(SL.total({ batches: bs }), 2);
  assert.deepEqual(bs.map(b => b.id), ['b']);
});
test('加 1 不會亂動舊批次', () => {
  const bs = SL.adjust(B(), 1, '2026-12-07');
  assert.equal(SL.total({ batches: bs }), 6);
});
test('不會扣成負數', () => {
  assert.equal(SL.total({ batches: SL.adjust(B(), -99, '2026-12-07') }), 0);
});
test('盤點直接改數量', () => {
  assert.equal(SL.total({ batches: SL.setTotal(B(), 1.5, '2026-12-07') }), 1.5);
  assert.equal(SL.total({ batches: SL.setTotal(B(), 8, '2026-12-07') }), 8);
});
test('效期提醒：前 7 天一次、當天一次，回答過就不再問', () => {
  const it = { batches: B() };
  assert.equal(SL.dueBatches(it, '2026-12-12').length, 0);
  assert.equal(SL.dueBatches(it, '2026-12-13')[0].stage, 1);
  assert.equal(SL.dueBatches(it, '2026-12-20')[0].stage, 2);
  it.batches[0].a2 = true;
  assert.equal(SL.dueBatches(it, '2026-12-21').length, 0);
});
test('預計扣除：還沒到不扣，到了自動扣，不夠扣就扣到 0', () => {
  const plans = [{ id: 'p1', date: '2026-12-11', qty: 1, note: '午餐' }, { id: 'p2', date: '2026-12-20', qty: 9 }];
  assert.equal(SL.applyPlans(B(), plans, [], '2026-12-10').done.length, 0);
  const r = SL.applyPlans(B(), plans, [], '2026-12-11');
  assert.equal(SL.total({ batches: r.batches }), 4); assert.equal(r.plans.length, 1); assert.equal(r.log[0].note, '午餐');
  const r2 = SL.applyPlans(B(), plans, [], '2026-12-25');
  assert.equal(SL.total({ batches: r2.batches }), 0); assert.equal(r2.log[0].took, 4);
});
test('卡片上的預計扣除那一行', () => {
  const pl = SL.planLine({ batches: B(), plans: [{ id: 'x', date: '2026-12-15', qty: 2 }, { id: 'y', date: '2026-12-11', qty: 4 }] });
  assert.equal(pl.first.date, '2026-12-11'); assert.equal(pl.n, 2); assert.equal(pl.after, -1);
});
test('每個動作都留下異動紀錄（誰、從幾到幾）', () => {
  const cur = { batches: B() };
  const up = SL.applyOp(cur, 'adjust', { delta: -1 }, '黃杰', '2026-12-07');
  assert.equal(up.hist[0].by, '黃杰'); assert.equal(up.hist[0].from, 5); assert.equal(up.hist[0].to, 4);
  const up2 = SL.applyOp({ ...cur, ...up }, 'set', { n: 10 }, '小明', '2026-12-07');
  assert.equal(up2.hist.length, 2); assert.equal(up2.hist[0].to, 10);
});
test('回答「還有」不算異動；沒有到期的預計扣除不寫資料', () => {
  assert.equal(SL.applyOp({ batches: B() }, 'ack', { bid: 'a', stage: 1 }, 'x', '2026-12-13').hist, undefined);
  assert.equal(SL.applyOp({ batches: B(), plans: [{ id: 'p', date: '2026-12-30', qty: 1 }] }, 'applyPlans', {}, 'x', '2026-12-07'), null);
});
test('異動紀錄最多留 40 筆', () => {
  let cur = { batches: B() };
  for (let i = 0; i < 50; i++) cur = { ...cur, ...SL.applyOp(cur, 'adjust', { delta: 1 }, 'x', '2026-12-07') };
  assert.equal(cur.hist.length, SL.HIST_MAX);
});
test('改品項資料會記下改了什麼', () => {
  const h = SL.editHist({ name: '檸檬', unit: '顆', zone: 'chill', batches: [] }, { name: '檸檬', unit: 'kg', zone: 'chill' }, '黃杰');
  assert.match(h[0].note, /單位：顆 → kg/);
  assert.equal(SL.editHist({ name: 'a' }, { name: 'a' }, 'x'), null);
});

test('盤點：改數量、換單位，都記在異動紀錄', () => {
  const up = SL.applyOp({ batches: B(), unit: '箱' }, 'recount', { n: 3, unit: '盒' }, '黃杰', '2026-12-09');
  assert.equal(up.unit, '盒'); assert.equal(SL.total({ batches: up.batches }), 3);
  assert.match(up.hist[0].note, /單位：箱 → 盒/); assert.equal(up.hist[0].from, 5); assert.equal(up.hist[0].to, 3);
  assert.equal(SL.applyOp({ batches: B(), unit: '箱' }, 'recount', { n: 5, unit: '箱' }, 'x', '2026-12-09'), null);
  const onlyUnit = SL.applyOp({ batches: B(), unit: '箱' }, 'recount', { n: 5, unit: 'kg' }, 'x', '2026-12-09');
  assert.equal(onlyUnit.batches, undefined); assert.equal(onlyUnit.unit, 'kg');
});
test('重複品項：同據點、同名、同規格才算（不分全半形、大小寫、空白）', () => {
  const list = [{ id: 'a', site: '林口', name: '凍番茄', spec: '1kg/包' }, { id: 'b', site: '林口', name: '雞蛋', spec: '' }, { id: 'c', site: '青山', name: '雞蛋', spec: '' }];
  assert.equal(SL.findDup(list, { site: '林口', name: '凍番茄 ', spec: '１KG/包' }).id, 'a');
  assert.equal(SL.findDup(list, { site: '林口', name: '凍番茄', spec: '2kg/包' }), null);
  assert.equal(SL.findDup(list, { site: '林口', name: '雞蛋', spec: '' }).id, 'b');
  assert.equal(SL.findDup(list, { site: '崇光', name: '雞蛋', spec: '' }), null);
  assert.equal(SL.findDup(list, { site: '林口', name: '雞蛋', spec: '' }, 'b'), null);
});
