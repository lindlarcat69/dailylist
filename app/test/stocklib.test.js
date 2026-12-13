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

test('重複品項：同據點、同名、同規格才算（不分全半形、大小寫、空白）', () => {
  const list = [{ id: 'a', site: '林口', name: '凍番茄', spec: '1kg/包' }, { id: 'b', site: '林口', name: '雞蛋', spec: '' }, { id: 'c', site: '青山', name: '雞蛋', spec: '' }];
  assert.equal(SL.findDup(list, { site: '林口', name: '凍番茄 ', spec: '１KG/包' }).id, 'a');
  assert.equal(SL.findDup(list, { site: '林口', name: '凍番茄', spec: '2kg/包' }), null);
  assert.equal(SL.findDup(list, { site: '林口', name: '雞蛋', spec: '' }).id, 'b');
  assert.equal(SL.findDup(list, { site: '崇光', name: '雞蛋', spec: '' }), null);
  assert.equal(SL.findDup(list, { site: '林口', name: '雞蛋', spec: '' }, 'b'), null);
});

test('每個動作都留下異動紀錄（誰、從幾到幾），另外存，不塞在品項裡', () => {
  const up = SL.applyOp({ batches: B() }, 'adjust', { delta: -1 }, '黃杰', '2026-12-07');
  assert.equal(up._log.by, '黃杰'); assert.equal(up._log.from, 5); assert.equal(up._log.to, 4); assert.equal(up.hist, undefined);
});
test('回答「還有」不算異動；沒有到期的預計扣除不寫資料', () => {
  assert.equal(SL.applyOp({ batches: B() }, 'ack', { bid: 'a', stage: 1 }, 'x', '2026-12-13')._log, undefined);
  assert.equal(SL.applyOp({ batches: B(), plans: [{ id: 'p', date: '2026-12-30', qty: 1 }] }, 'applyPlans', {}, 'x', '2026-12-07'), null);
});
test('盤點：改數量、換單位', () => {
  const up = SL.applyOp({ batches: B(), unit: '箱' }, 'recount', { n: 3, unit: '盒' }, '黃杰', '2026-12-09');
  assert.equal(up.unit, '盒'); assert.equal(SL.total({ batches: up.batches }), 3);
  assert.match(up._log.note, /單位：箱 → 盒/); assert.equal(up._log.from, 5); assert.equal(up._log.to, 3);
  assert.equal(SL.applyOp({ batches: B(), unit: '箱' }, 'recount', { n: 5, unit: '箱' }, 'x', '2026-12-09'), null);
});
test('復原：放回改之前的批次和單位', () => {
  const cur = { batches: B(), unit: '箱' }, prev = { batches: cur.batches, unit: '箱' };
  const after = { ...cur, ...SL.applyOp(cur, 'recount', { n: 1, unit: '盒' }, 'x', '2026-12-09') };
  const back = SL.applyOp(after, 'restore', { prev, what: '盤點' }, 'x', '2026-12-09');
  assert.equal(SL.total({ batches: back.batches }), 5); assert.equal(back.unit, '箱'); assert.match(back._log.note, /復原/);
});
test('改品項資料會記下改了什麼', () => {
  const h = SL.editLog({ name: '檸檬', unit: '顆', zone: 'chill', batches: [] }, { name: '檸檬', unit: 'kg', zone: 'chill', cat: '' }, '黃杰');
  assert.match(h.note, /單位：顆 → kg/);
  assert.equal(SL.editLog({ name: 'a' }, { name: 'a' }, 'x'), null);
});
test('排序：0 的放最下面，再照小類順序', () => {
  const cats = ['肉類', '麵點類'], mk = (id, cat, q, ord) => ({ id, cat, ord, batches: q ? [{ id: 'b', qty: q }] : [] });
  assert.deepEqual(SL.sortStock([mk('a', '麵點類', 1, 1), mk('b', '肉類', 0, 2), mk('c', '肉類', 3, 3), mk('d', '', 2, 0)], cats).map(x => x.id), ['c', 'a', 'd', 'b']);
});
test('大幅變動：改成 0、或變動超過一半要確認', () => {
  assert.ok(SL.bigChange(10, 0)); assert.ok(SL.bigChange(10, 4)); assert.ok(SL.bigChange(10, 16));
  assert.ok(!SL.bigChange(10, 9)); assert.ok(!SL.bigChange(0, 5)); assert.ok(SL.bigChange(1, 0));
});

test('一個品項可以有好幾個小類，點哪一個都找得到', () => {
  const cats = ['加工品', '海鮮加工品', '肉類'], it = { cats: ['海鮮加工品', '加工品'] };
  assert.ok(SL.catHit(it, cats, ['加工品'])); assert.ok(SL.catHit(it, cats, ['海鮮加工品'])); assert.ok(!SL.catHit(it, cats, ['肉類']));
  assert.ok(SL.catHit({ cat: '肉類' }, cats, ['肉類']));            // 舊資料只有一個 cat
  assert.ok(SL.catHit({}, cats, ['未分類'])); assert.ok(!SL.catHit({}, cats, ['肉類']));
  assert.deepEqual(SL.sortStock([{ id: 'a', cats: ['肉類'], batches: [{ qty: 1 }] }, { id: 'b', cats: ['肉類', '加工品'], batches: [{ qty: 1 }] }], cats).map(x => x.id), ['b', 'a']);
  assert.match(SL.editLog({ name: 'x', cat: '加工品' }, { name: 'x', cats: ['加工品', '海鮮加工品'] }, 'y').note, /小類：加工品 → 加工品、海鮮加工品/);
});

test('資料格式相容碼沒被改壞', () => {
  assert.equal(SL.credit(), '© 2026 黃杰');
  assert.equal(SL.fmtInfo().length, 4);
});

test('白板新便條找空位：空的就放在想放的地方', () => {
  assert.deepEqual(SL.findSpot([], { x: 300, y: 200 }), { x: 300, y: 200 });
});
test('白板新便條找空位：想放的地方有便條，就找最近不會疊到的位置', () => {
  const rects = [{ x: 300, y: 200 }];
  const p = SL.findSpot(rects, { x: 300, y: 200 });
  const ov = r => Math.max(0, Math.min(p.x + 224, r.x + 224) - Math.max(p.x, r.x)) * Math.max(0, Math.min(p.y + 232, r.y + 232) - Math.max(p.y, r.y));
  assert.equal(ov(rects[0]), 0);
  assert.ok(Math.hypot(p.x - 300, p.y - 200) < 300, '要在附近，不要跑很遠');
});
test('白板新便條找空位：一整排都滿了也找得到空位，不會超出白板寬度', () => {
  const rects = []; for (let x = 20; x < 1400 - 224; x += 236) rects.push({ x, y: 200 });
  const p = SL.findSpot(rects, { x: 500, y: 200 });
  assert.ok(p.x >= 20 && p.x <= 1400 - 224 - 20);
  for (const r of rects) assert.ok(Math.abs(p.y - r.y) >= 232 || Math.abs(p.x - r.x) >= 224);
});
test('白板新便條找空位：10 個人在同一個地方各貼一張，全部都不會疊到', () => {
  const rects = [];
  for (let i = 0; i < 10; i++) rects.push(SL.findSpot(rects, { x: 500, y: 300 }));
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++)
    assert.ok(Math.abs(rects[i].x - rects[j].x) >= 224 || Math.abs(rects[i].y - rects[j].y) >= 232, `${i} 和 ${j} 疊到了`);
});
