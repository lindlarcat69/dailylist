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

/* ── 包裝換算 ── */
const tomato = { unit: '罐', packs: [{ u: '箱', n: 12 }], batches: [{ id: 'b1', qty: 34 }] };
const bun = { unit: '顆', packs: [{ u: '箱', n: 10 }, { u: '包', n: 20 }], batches: [{ id: 'b1', qty: 200 }] };
const kg = { unit: 'K', packs: [{ u: '箱', n: 15 }], batches: [{ id: 'b1', qty: 13.9 }] };
test('包裝：每一層等於幾個最小單位', () => {
  assert.deepEqual(SL.levels(bun), [{ u: '箱', f: 200 }, { u: '包', f: 20 }, { u: '顆', f: 1 }]);
  assert.deepEqual(SL.levels({ unit: '包' }), [{ u: '包', f: 1 }]);
});
test('包裝：顯示「2 箱 10 罐」、選罐那層就是「34 罐」', () => {
  assert.equal(SL.fmtQty(tomato, 34), '2 箱 10 罐');
  assert.equal(SL.fmtQty(tomato, 34, 1), '34 罐');
  assert.equal(SL.fmtQty(tomato, 24), '2 箱');
  assert.equal(SL.fmtQty(tomato, 0), '0 箱');
  assert.equal(SL.fmtQty(tomato, -5), '-5 罐');
});
test('包裝：三層：200 顆饅頭 = 1 箱；100 顆 = 5 包；243 顆 = 1 箱 2 包 3 顆', () => {
  assert.equal(SL.fmtQty(bun, 200), '1 箱');
  assert.equal(SL.fmtQty(bun, 100), '5 包');
  assert.equal(SL.fmtQty(bun, 243), '1 箱 2 包 3 顆');
  assert.equal(SL.fmtQty(bun, 243, 1), '12 包 3 顆');
  assert.equal(SL.fmtQty(bun, 243, 2), '243 顆');
});
test('包裝：輸入時填哪一格都可以：5 包 和 100 顆 一樣', () => {
  assert.equal(SL.fromParts(bun, [0, 5, 0]), 100);
  assert.equal(SL.fromParts(bun, ['', '', 100]), 100);
  assert.equal(SL.fromParts(bun, [1, 2, 3]), 243);
  assert.equal(SL.fromParts(tomato, [2, 10]), 34);
});
test('包裝：用 K 的也可以：1 箱 = 15 K，13.9 K 顯示「13.9 K」，20 K 顯示「1 箱 5 K」', () => {
  assert.equal(SL.fmtQty(kg, 13.9), '13.9 K');
  assert.equal(SL.fmtQty(kg, 20), '1 箱 5 K');
  assert.equal(SL.fmtQty(kg, 30.5), '2 箱 0.5 K');
  assert.equal(SL.fromParts(kg, [1, 0.5]), 15.5);
});
test('包裝：沒設包裝的照舊', () => {
  assert.equal(SL.fmtQty({ unit: '包' }, 3.5), '3.5 包');
  assert.equal(SL.fromParts({ unit: '包' }, [2]), 2);
});
test('包裝文字', () => {
  assert.equal(SL.packText(bun), '1 箱 = 10 包、1 包 = 20 顆');
  assert.equal(SL.packText({ unit: '包' }), '');
});
test('改包裝：原本用「箱」記 3 箱，改成最小單位罐、1 箱 = 12 罐 → 36 罐（預計扣除也一起換）', () => {
  const cur = { unit: '箱', batches: [{ id: 'b', qty: 3 }], plans: [{ id: 'p', date: '2026-12-20', qty: 1 }] };
  const r = SL.repack(cur, '罐', [{ u: '箱', n: 12 }]);
  assert.equal(r.f, 12); assert.equal(r.batches[0].qty, 36); assert.equal(r.plans[0].qty, 12);
});
test('改包裝：最小單位不變、只加一層大的 → 數量不用換', () => {
  const r = SL.repack({ unit: '盒', batches: [{ id: 'b', qty: 6 }] }, '盒', [{ u: '箱', n: 12 }]);
  assert.equal(r.f, 1); assert.equal(r.batches[0].qty, 6);
});
test('改包裝：1 箱 = 12 罐 改成 24 罐，實際的罐數不變', () => {
  const r = SL.repack(tomato, '罐', [{ u: '箱', n: 24 }]);
  assert.equal(r.f, 1); assert.equal(r.batches[0].qty, 34);
  assert.equal(SL.fmtQty(r, 34), '1 箱 10 罐');
});
test('改包裝：一樣就不改；每層單位不能重複', () => {
  assert.equal(SL.repack(tomato, '罐', [{ u: '箱', n: 12 }]), null);
  assert.throws(() => SL.repack(tomato, '罐', [{ u: '罐', n: 12 }]));
});
test('改包裝：經過 applyOp 會寫異動紀錄、復原放得回去', () => {
  const cur = { unit: '箱', batches: [{ id: 'b', qty: 3 }], plans: [] };
  const out = SL.applyOp(cur, 'packs', { unit: '罐', packs: [{ u: '箱', n: 12 }] }, '黃杰', '2026-12-16');
  assert.equal(out.unit, '罐'); assert.equal(out.batches[0].qty, 36);
  assert.match(out._log.note, /箱 → 1 箱 = 12 罐（數量 ×12）/);
  const back = SL.applyOp({ ...cur, ...out }, 'restore', { prev: { batches: cur.batches, unit: '箱', packs: [], plans: [] } }, '黃杰', '2026-12-16');
  assert.equal(back.unit, '箱'); assert.deepEqual(back.packs, []); assert.equal(back.batches[0].qty, 3);
});
test('從規格讀包裝', () => {
  assert.deepEqual(SL.specPacks('（31/40）12盒/箱', '盒'), { unit: '盒', packs: [{ u: '箱', n: 12 }] });
  assert.deepEqual(SL.specPacks('60g(50片/箱)', '片'), { unit: '片', packs: [{ u: '箱', n: 50 }] });
  assert.deepEqual(SL.specPacks('200條/箱', '箱'), { unit: '條', packs: [{ u: '箱', n: 200 }] });
  assert.deepEqual(SL.specPacks('(15K/箱)', 'K'), { unit: 'K', packs: [{ u: '箱', n: 15 }] });
  assert.deepEqual(SL.specPacks('(10k/箱)', 'K'), { unit: 'K', packs: [{ u: '箱', n: 10 }] });
  assert.equal(SL.specPacks('(10k/箱，約100片)', '片'), null);   // 「約」的不算
  assert.deepEqual(SL.specPacks('(50~70g/片，10K/箱)', '箱'), { unit: 'K', packs: [{ u: '箱', n: 10 }] });   // 用箱記、一箱 10K → 建議改用 K（「~」那段不算）
  assert.equal(SL.specPacks('1kg', '包'), null);
});
test('單位打小寫 k 會變成大家在用的 K', () => {
  const known = ['K', 'K', 'K', 'k', '包'];
  assert.equal(SL.normUnit('k', known), 'K');
  assert.equal(SL.normUnit(' 包 ', known), '包');
  assert.equal(SL.normUnit('瓶', known), '瓶');
  const ul = SL.unitList([{ unit: 'K' }, { unit: 'K' }, { unit: 'k' }, { unit: '罐', packs: [{ u: '箱', n: 12 }] }]);
  assert.equal(ul[0], 'K'); assert.deepEqual(ul.slice(1).sort(), ['箱', '罐'].sort()); assert.equal(ul.length, 3);   // k 併進 K
});
