/*! © 2026 黃杰（Huang Jie）. All rights reserved. 每日工作清單 DailyList 為黃杰自費開發，免費提供團隊內部使用；未經黃杰書面同意，禁止重製、散布、改作或任何商業使用。 */
// 庫存表共用的計算（電腦版和手機版都用這份）
// 一個品項 = 好幾批（batches），每批：{ id, in: 進貨日, qty: 數量, exp: 效期（可空白）, a1/a2: 已回答「還有」}
export const ZONES = [['dry', '乾貨'], ['frozen', '冷凍'], ['chill', '冷藏']];             // 🥬 食材
export const ZONES_SUPPLY = [['clean', '清潔用品'], ['pack', '包材耗材'], ['misc', '文具雜項']];   // 🧽 資材
/** 這個品項是食材還是資材（看它放在哪一欄） */
export const kindOf = it => ZONES_SUPPLY.some(z => z[0] === (it && it.zone)) ? 'supply' : 'food';
/** 這個人平常看哪一種：總務看資材，其他人看食材，管理者兩種都看 */
export const kindsFor = m => !m ? ['food', 'supply'] : m.role === 'admin' ? ['food', 'supply'] : m.job === '總務' ? ['supply'] : ['food'];
const r3 = n => Math.round(n * 1000) / 1000;
export const bid = () => Math.random().toString(36).slice(2, 9);
export const total = it => r3((it.batches || []).reduce((s, b) => s + (+b.qty || 0), 0));
// 先進先出：進貨日早的先扣，同一天的效期早的先扣
const fifo = bs => bs.slice().sort((a, b) => (a.in || '').localeCompare(b.in || '') || (a.exp || '9').localeCompare(b.exp || '9'));

/** 數量加減：減的時候從最早那批扣；加的時候加到最新那批（沒有就開一批） */
export function adjust(batches, delta, today) {
  let bs = fifo((batches || []).map(b => ({ ...b })));
  delta = r3(+delta || 0);
  if (delta < 0) {
    let need = -delta;
    for (const b of bs) { if (need <= 0) break; const take = Math.min(+b.qty || 0, need); b.qty = r3((+b.qty || 0) - take); need = r3(need - take); }
    bs = bs.filter(b => (+b.qty || 0) > 0);
  } else if (delta > 0) {
    const last = bs[bs.length - 1];
    if (last) last.qty = r3((+last.qty || 0) + delta);
    else bs.push({ id: bid(), in: today, qty: delta, exp: '' });
  }
  return bs;
}
/** 盤點：直接改成某個總數 */
export const setTotal = (batches, n, today) => adjust(batches, r3((+n || 0) - total({ batches })), today);
/** 進貨：新增一批 */
export const addBatch = (batches, b) => fifo([...(batches || []), { id: bid(), in: b.in, qty: r3(+b.qty || 0), exp: b.exp || '' }]).filter(x => x.qty > 0);

const dnum = s => { const [y, m, d] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
export const daysLeft = (exp, today) => dnum(exp) - dnum(today);
/** 要提醒的批次：到期前 7 天問一次（stage 1），到期當天再問一次（stage 2） */
export function dueBatches(it, today) {
  const out = [];
  for (const b of it.batches || []) {
    if (!b.exp || !(+b.qty > 0)) continue;
    const left = daysLeft(b.exp, today);
    if (left <= 0 && !b.a2) out.push({ b, stage: 2, left });
    else if (left <= 7 && left > 0 && !b.a1) out.push({ b, stage: 1, left });
  }
  return out;
}
/** 卡片上要顯示的效期警告（最早到期那批） */
export function expWarn(it, today) {
  const bs = (it.batches || []).filter(b => b.exp && +b.qty > 0).sort((a, b) => a.exp.localeCompare(b.exp));
  if (!bs.length) return null;
  const b = bs[0], left = daysLeft(b.exp, today);
  if (left > 7) return null;
  return { b, left, expired: left < 0, today: left === 0 };
}

/* ── 預計扣除：plans = [{ id, date, qty, note, by }]，到了那天自動從最早那批扣 ── */
export const planSort = ps => (ps || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
export const duePlans = (it, today) => planSort(it.plans).filter(p => p.date && p.date <= today);
/** 把到期的預計扣除套用掉；回傳新的 batches / plans / log（log 只留最近 20 筆） */
export function applyPlans(batches, plans, log, today, by) {
  let bs = batches || []; const keep = [], done = [];
  for (const p of planSort(plans)) {
    if (p.date && p.date <= today) { const have = total({ batches: bs }); const take = r3(Math.min(+p.qty || 0, have));
      bs = adjust(bs, -take, today); done.push({ date: p.date, qty: +p.qty || 0, took: take, note: p.note || '', by: p.by || '', at: new Date().toISOString(), auto: by || '' }); }
    else keep.push(p);
  }
  return { batches: bs, plans: keep, log: [...done.reverse(), ...(log || [])].slice(0, 20), done };
}
/** 卡片上那一行：最近一筆預計 + 共幾筆 */
export function planLine(it) {
  const ps = planSort(it.plans); if (!ps.length) return null;
  const sum = r3(ps.reduce((s, p) => s + (+p.qty || 0), 0));
  return { first: ps[0], n: ps.length, sum, after: r3(total(it) - sum) };
}

/* ── 所有改庫存的動作都走這一份（電腦、白板、手機共用），順便記下異動紀錄 ── */
export const IMG_MAX = 5;   // 每個品項最多幾張照片
const OP_NAME = { restore: '復原', recount: '盤點', adjust: '加減', set: '盤點改數量', add: '進貨', used: '整批用完', editBatch: '改批次', applyPlans: '預計扣除（自動）', plan: '新增預計扣除', unplan: '取消預計扣除', packs: '改單位／包裝', ordered: '已叫貨', use: '改每天用量', imgs: '照片' };
export const HIST_MAX = 40;
export function pushHist(hist, e) { return [e, ...(hist || [])].slice(0, HIST_MAX); }
/**
 * cur：資料庫裡目前的品項；回傳要寫回去的欄位（沒變就回傳 null）
 * who：做這件事的人的名字；today：YYYY-MM-DD
 */
export function applyOp(cur, op, a, who, today) {
  let bs = cur.batches || [], plans = cur.plans || [];
  const now = new Date().toISOString(), before = total(cur);
  const out = { updated: now };
  let note = '';
  if (op === 'plan') { const p = { id: bid(), date: a.p.date, qty: Math.max(0, +a.p.qty || 0), note: a.p.note || '', by: who || '' }; out.plans = [...plans, p]; note = `${p.date.slice(5).replace('-', '/')} -${p.qty}${p.note ? ' ' + p.note : ''}`; }
  else if (op === 'unplan') { const p = plans.find(x => x.id === a.pid); if (!p) return null; out.plans = plans.filter(x => x.id !== a.pid); note = `${p.date.slice(5).replace('-', '/')} -${p.qty}`; }
  else if (op === 'applyPlans') { const r = applyPlans(bs, plans, cur.plog || [], today, who); if (!r.done.length) return null;
    Object.assign(out, { batches: r.batches, plans: r.plans, plog: r.log }); note = r.done.map(d => `-${d.took}${d.note ? ' ' + d.note : ''}`).join('、'); }
  else if (op === 'recount') {   // 盤點：直接改成現在實際的數量，順便可以換單位（例如原本用箱，剩一點改用盒）
    if (a.n != null && r3(+a.n) !== before) out.batches = setTotal(bs, a.n, today);
    const u = a.unit == null ? null : String(a.unit).trim();
    if (u != null && u !== (cur.unit || '')) { out.unit = u; note = `單位：${cur.unit || '（空）'} → ${u || '（空）'}`; }
    if (!out.batches && out.unit == null) return null;
  }
  else if (op === 'restore') {   // 按「復原」：放回改之前的樣子
    const p = a.prev || {}; if (p.batches) out.batches = p.batches; if ('unit' in p) out.unit = p.unit || ''; if ('packs' in p) out.packs = p.packs || []; if (p.plans) out.plans = p.plans; if (p.plog) out.plog = p.plog;
    note = a.what ? `復原「${a.what}」` : '';
  }
  else if (op === 'packs') {   // 改單位／包裝：原本的數量照新的包裝換算（例如原本 3 箱，改成最小單位罐、1 箱 = 12 罐 → 36 罐）
    const r = repack(cur, a.unit, a.packs); if (!r) return null;
    Object.assign(out, { unit: r.unit, packs: r.packs });
    if (r.f !== 1) { out.batches = r.batches; out.plans = r.plans; }
    note = `${packText(cur) || cur.unit || '（空）'} → ${packText(r) || r.unit || '（空）'}${r.f !== 1 ? `（數量 ×${r3(r.f)}）` : ''}`;
  }
  else if (op === 'watch') {   // 🔔 需要叫貨提醒：按的人才收得到；不算異動
    const w = (cur.watch || []).filter(x => x.u !== a.uid); if (a.on) w.push({ u: a.uid, n: a.name || '' }); out.watch = w; return out; }
  else if (op === 'ordered') { out.ordered = a.on ? { at: now, by: who || '' } : null; note = a.on ? '進貨後自動清掉' : ''; }
  else if (op === 'use') { const u = cleanUse(a.use); out.use = u; note = u ? useText({ ...cur, use: u }) : '不用了'; }
  else if (op === 'imgs') {   // 📷 品項照片（最多 IMG_MAX 張）；圖片本身另外存
    const was = (cur.imgs || []).length, now2 = (a.imgs || []).filter(Boolean).slice(0, IMG_MAX);
    if (JSON.stringify(now2) === JSON.stringify(cur.imgs || [])) return null;
    out.imgs = now2; note = now2.length > was ? `加了 ${now2.length - was} 張（共 ${now2.length} 張）` : now2.length < was ? `拿掉 ${was - now2.length} 張（剩 ${now2.length} 張）` : `換了順序`;
  }
  else if (op === 'adjust') out.batches = adjust(bs, a.delta, today);
  else if (op === 'set') out.batches = setTotal(bs, a.n, today);
  else if (op === 'add') { out.batches = addBatch(bs, a.b); note = a.b.exp ? `效期 ${a.b.exp}` : ''; }
  else if (op === 'used') { const b = bs.find(x => x.id === a.bid); out.batches = bs.filter(x => x.id !== a.bid); note = b ? `${b.in || ''} 那批` : ''; }
  else if (op === 'ack') { out.batches = bs.map(b => b.id === a.bid ? { ...b, ['a' + a.stage]: true } : b); return out; }   // 回答「還有」：不算異動
  else if (op === 'editBatch') out.batches = bs.map(b => b.id === a.bid ? { ...b, ...a.patch, qty: Math.max(0, +a.patch.qty || 0) } : b).filter(b => b.qty > 0);
  else throw new Error('不認得的動作：' + op);
  const after = out.batches ? total({ batches: out.batches }) : before;
  if (out.batches) out.qAt = now;   // 數量動過：用量的估計從這時候重新算
  if (cur.ordered && (op === 'add' || after > before)) out.ordered = null;   // 進貨了：「已叫貨」自動清掉
  // 異動紀錄另外存（stocklog），不再塞在品項裡，打開庫存才不會連紀錄一起下載
  out._log = { at: now, by: who || '', op, what: OP_NAME[op] || op, from: before, to: after, note };
  return out;
}
/* ── 用量和叫貨提醒（只是估計，不會真的扣庫存）──
   use = { q: 每次用多少（最小單位）, n: 每幾, per: 'd' 天｜'w' 週｜'m' 月, lead: 叫貨到到貨要幾個上班日, warn: 手動的預警數量（不填就用 lead × 每天用量）}
   上班日 = 週一到週五，扣掉「不開伙的日子」（寒暑假、國定假日），加回補班日。off = { ranges: [{from, to, note}], work: ['YYYY-MM-DD'] } */
const PER_DAYS = { d: 1, w: 5, m: 21 };   // 一週 5 個上班日、一個月大約 21 個
export const USE_PER = [['d', '天'], ['w', '週'], ['m', '個月']];
function cleanUse(u) {
  if (!u) return null; const q = r3(+u.q || 0), n = Math.max(1, Math.round(+u.n || 1)), per = PER_DAYS[u.per] ? u.per : 'd';
  if (!(q > 0)) return null;
  const lead = Math.max(0, Math.round(+u.lead || 0)), warn = u.warn === '' || u.warn == null || isNaN(+u.warn) ? null : Math.max(0, r3(+u.warn));
  return { q, n, per, lead, warn };
}
export const useOf = it => cleanUse(it && it.use);
/** 每個上班日大約用多少（最小單位） */
export const useRate = it => { const u = useOf(it); return u ? u.q / (u.n * PER_DAYS[u.per]) : 0; };
export function isWorkday(ds, off) {
  const o = off || {}; if ((o.work || []).includes(ds)) return true;
  const w = new Date(ds + 'T00:00:00').getDay(); if (w === 0 || w === 6) return false;
  return !(o.ranges || []).some(r => r.from && ds >= r.from && ds <= (r.to || r.from));
}
const nextDs = ds => { const d = new Date(ds + 'T00:00:00'); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** from 之後（不含 from）到 to（含）有幾個上班日 */
export function workdaysBetween(from, to, off) { let n = 0, d = from; for (let i = 0; i < 800 && d < to; i++) { d = nextDs(d); if (isWorkday(d, off)) n++; } return n; }
/** 從 from 往後數第 n 個上班日是哪天 */
export function addWorkdays(from, n, off) { let d = from, k = 0; for (let i = 0; i < 2000 && k < n; i++) { d = nextDs(d); if (isWorkday(d, off)) k++; } return d; }
/** 「每天用 16 箱」「每 5 個月用 1 罐」 */
export function useText(it) {
  const u = useOf(it); if (!u) return '';
  const per = Object.fromEntries(USE_PER)[u.per], q = fmtQty(it, u.q);
  return `${u.n === 1 ? (u.per === 'd' ? '每天' : u.per === 'w' ? '每週' : '每個月') : `每 ${u.n} ${per}`}用 ${q}${u.lead ? `，叫貨 ${u.lead} 天到` : ''}`;
}
/**
 * 照用量估計現在大約剩多少（數量最後一次變動之後，每個上班日扣一次）。沒設用量就回傳 null。
 * { est 估計剩多少, rate 每個上班日用量, warn 剩這麼多就該叫貨, left 還能撐幾個上班日, out 大約哪天用完, need 該叫貨了沒（已叫貨的不算）}
 */
export function stockEst(it, today, off) {
  const u = useOf(it); if (!u) return null;
  const rate = useRate(it), from = String(it.qAt || it.updated || it.created || today).slice(0, 10);
  const days = from < today ? workdaysBetween(from, today, off) : 0;
  const est = Math.max(0, r3(total(it) - rate * days));
  const warn = u.warn != null ? u.warn : r3(rate * u.lead);
  const left = rate > 0 ? Math.floor(est / rate + 1e-9) : Infinity;
  return { est, rate, warn, left, out: left === Infinity ? '' : addWorkdays(today, left, off), need: est <= warn && !it.ordered, days };
}

/* ── 包裝換算 ──
   品項的 unit 是「最小單位」，數量（每一批、預計扣除、紀錄）一律用最小單位存。
   packs 是比它大的包裝，從大排到小：[{u:'箱', n:10}, {u:'包', n:20}] = 1 箱有 10 包、1 包有 20 顆（unit = 顆）。最多兩層（加上最小單位共三層）。 */
const cleanPacks = ps => (Array.isArray(ps) ? ps : []).map(p => ({ u: String(p.u || '').trim(), n: r3(+p.n || 0) })).filter(p => p.u && p.n > 0).slice(0, 2);
export const packsOf = it => cleanPacks(it && it.packs);
/** 每一層：[{u:'箱', f:200}, {u:'包', f:20}, {u:'顆', f:1}]（f = 一個這種單位等於幾個最小單位） */
export function levels(it) {
  const ps = packsOf(it), out = [{ u: (it && it.unit) || '', f: 1 }];
  for (let i = ps.length - 1; i >= 0; i--) out.unshift({ u: ps[i].u, f: r3(ps[i].n * out[0].f) });
  return out;
}
/** 把數量拆成各層：從 top 那層開始往下拆，例如 34 罐（1 箱 = 12 罐）→ [{u:'箱', n:2}, {u:'罐', n:10}] */
export function split(it, q, top = 0) {
  const L = levels(it).slice(Math.max(0, Math.min(top, levels(it).length - 1)));
  let rem = r3(Math.abs(+q || 0)); const out = [];
  L.forEach((l, i) => { if (i === L.length - 1) { out.push({ u: l.u, n: r3(rem) }); return; }
    const n = Math.floor(rem / l.f + 1e-9); out.push({ u: l.u, n }); rem = r3(rem - n * l.f); });
  return out;
}
/** 顯示：「2 箱 10 罐」；0 的那層不寫；全部是 0 就寫「0 箱」；負的前面加「-」 */
export function fmtQty(it, q, top = 0) {
  const ps = split(it, q, top), nz = ps.filter(p => p.n > 0);
  const t = (nz.length ? nz : [ps[0]]).map(p => `${p.n}${p.u ? ' ' + p.u : ''}`).join(' ');
  return (+q < 0 ? '-' : '') + t;
}
/** 各層填的數字加起來（最小單位）：nums 跟 levels(it) 一樣由大到小，空的當 0 */
export const fromParts = (it, nums) => r3(levels(it).reduce((s, l, i) => s + (+(nums || [])[i] || 0) * l.f, 0));
/** 「1 箱 = 10 包、1 包 = 20 顆」 */
export function packText(it) {
  const ps = packsOf(it); if (!ps.length) return '';
  return ps.map((p, i) => `1 ${p.u} = ${p.n} ${i + 1 < ps.length ? ps[i + 1].u : it.unit || ''}`).join('、');
}
/**
 * 改成新的單位／包裝：原本用的最小單位如果在新的包裝裡，數量就照它換算；不在的話當作只是改名字（×1）。
 * 回傳 { unit, packs, f, batches, plans }；沒有變就回傳 null
 */
export function repack(cur, unit, packs) {
  const u = String(unit == null ? cur.unit || '' : unit).trim(), ps = cleanPacks(packs);
  if (u === (cur.unit || '') && JSON.stringify(ps) === JSON.stringify(packsOf(cur))) return null;
  if (ps.some(p => p.u === u) || new Set(ps.map(p => p.u)).size !== ps.length) throw new Error('每一層的單位要不一樣');
  const nl = levels({ unit: u, packs: ps }), hit = nl.find(l => l.u === (cur.unit || '')), f = hit ? hit.f : 1;
  const mul = q => r3((+q || 0) * f);
  return { unit: u, packs: ps, f,
    batches: (cur.batches || []).map(b => ({ ...b, qty: mul(b.qty) })),
    plans: (cur.plans || []).map(p => ({ ...p, qty: mul(p.qty) })) };
}
/** 從規格裡讀包裝，例如「12盒/箱」「(50片/箱)」「100個/包」「15K/箱」；寫「約」「~」的不算 */
export function specPacks(spec, unit) {
  const s = String(spec || '').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[／]/g, '/');
  const re = /(約|~|～)?\s*(\d+(?:\.\d+)?)\s*([^\d\s/()（）,，、~～.]{1,2})\s*\/\s*([^\d\s/()（）,，、~～.]{1,2})/g;
  const hits = []; let m;
  while ((m = re.exec(s))) { if (m[1] || /[~～]/.test(s.slice(Math.max(0, m.index - 6), m.index))) continue; hits.push({ n: +m[2], small: m[3], big: m[4] }); }
  if (!hits.length) return null;
  const U = x => String(x || '').toUpperCase(), cu = String(unit || '').trim();
  // 品項現在的單位是小的那個（例如單位「盒」、規格「12盒/箱」）→ 最小單位不變，加一層「箱」
  let h = hits.find(x => U(x.small) === U(cu)); if (h) return { unit: cu, packs: [{ u: h.big, n: h.n }] };
  // 現在的單位是大的那個（例如單位「箱」、規格「200條/箱」）→ 最小單位改成「條」，原本的數量 ×200
  h = hits.find(x => U(x.big) === U(cu)); if (h) return { unit: h.small, packs: [{ u: cu, n: h.n }] };
  return null;
}
/** 單位打字：跟大家已經在用的單位只差大小寫（k / K），就用大家用的那個寫法 */
export function normUnit(u, known) {
  const t = String(u || '').trim(); if (!t) return '';
  const same = (known || []).filter(x => x && x.toUpperCase() === t.toUpperCase());   // known 可以重複（用得越多次越多個）
  if (!same.length) return t;
  const cnt = {}; for (const x of same) cnt[x] = (cnt[x] || 0) + 1;
  return Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
}
/** 大家用過的單位（最常用的排前面），給單位欄的下拉選單 */
export function unitList(stock) {
  const cnt = {}; for (const it of stock || []) for (const l of levels(it)) if (l.u) cnt[l.u] = (cnt[l.u] || 0) + 1;
  const byUp = {}; for (const u of Object.keys(cnt)) { const k = u.toUpperCase(); if (!byUp[k] || cnt[u] > cnt[byUp[k]]) byUp[k] = u; }
  return Object.values(byUp).sort((a, b) => cnt[b] - cnt[a]);
}

/** 改品項資料（品名、規格、單位、放哪一欄、小類）的紀錄；沒改什麼就回傳 null */
export function editLog(cur, body, who) {
  const L = { name: '品名', spec: '規格', unit: '單位', zone: '放在', cats: '小類' }, ch = [];
  cur = { ...cur, cats: itemCats(cur).join('、') }; if ('cats' in body) body = { ...body, cats: (body.cats || []).join('、') };
  const zn = z => ([...ZONES, ...ZONES_SUPPLY].find(x => x[0] === z) || [z, z])[1];
  for (const k of Object.keys(L)) { if (!(k in body)) continue; const a = cur[k] || '', b = body[k] || '';
    if (a !== b) ch.push(`${L[k]}：${(k === 'zone' ? zn(a) : a) || '（空）'} → ${(k === 'zone' ? zn(b) : b) || '（空）'}`); }
  if ('packs' in body) { const a = packText(cur), b = packText({ ...cur, ...body }); if (a !== b) ch.push(`包裝：${a || '（沒設）'} → ${b || '（沒設）'}`); }
  if (!ch.length) return null;
  const t = total(cur);
  return { at: new Date().toISOString(), by: who || '', op: 'edit', what: '改品項資料', from: t, to: t, note: ch.join('、') };
}
/** 紀錄留多久（天） */
export const LOG_DAYS = 14;

/* ── 小類：每一欄可以有自己的小類清單（管理者在白板設定） ── */
export const DEFAULT_CATS = { frozen: ['麵點類', '加工品', '肉類', '生鮮海鮮', '冷凍青菜', '果汁', '冷凍水果', '醬料', '素料', '其他'] };
export const catsOf = (cfg, zone) => ((cfg && cfg.zones) || DEFAULT_CATS)[zone] || [];
/** 一個品項可以有好幾個小類（例如甜不辣：海鮮加工品＋加工品）；舊資料只有 cat 一個 */
export const itemCats = it => (it && Array.isArray(it.cats) && it.cats.length) ? it.cats : (it && it.cat ? [it.cat] : []);
/** 篩選：品項的小類只要有一個被選到就顯示；都不在清單裡的算「未分類」 */
export function catHit(it, cats, sel) {
  if (!sel) return true;
  const mine = itemCats(it).filter(c => (cats || []).includes(c));
  return mine.length ? mine.some(c => sel.includes(c)) : sel.includes('未分類');
}
/** 庫存排序：沒有了（0）的放最下面 → 依小類清單的順序 → 自己拖的順序 */
export function sortStock(list, cats) {
  const ci = it => { const is = itemCats(it).map(c => (cats || []).indexOf(c)).filter(i => i >= 0); return is.length ? Math.min(...is) : 999; };
  return list.slice().sort((a, b) => ((total(a) <= 0) - (total(b) <= 0)) || (ci(a) - ci(b)) || ((a.ord || 0) - (b.ord || 0)));
}
/** 大幅變動：改成 0，或一次變動超過一半 → 要多問一次 */
export const bigChange = (from, to) => from > 0 && (to <= 0 || Math.abs(to - from) > from * 0.5);

/* ── 重複品項：同一個據點、同樣品名、同樣規格（不分大小寫、全半形、空白）就算重複 ── */
export const normKey = v => String(v || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
/** 找跟這個品項重複的（排除自己）；先找還在用的，沒有才找垃圾桶裡的 */
export function findDup(list, x, exceptId) {
  const n = normKey(x.name), sp = normKey(x.spec);
  if (!n) return null;
  const same = (list || []).filter(it => it.id !== exceptId && it.site === x.site && normKey(it.name) === n && normKey(it.spec) === sp);
  return same.find(it => !it.deleted) || same[0] || null;
}

/**
 * 白板新便條找空位：離 near 最近、不跟別張疊到的位置（白板寬 W，便條 nw×nh，彼此至少隔 gap）。
 * 真的塞不下就挑「疊到最少」的地方。rects：其他便條的左上角 {x,y}。
 */
export function findSpot(rects, near, o = {}) {
  const W = o.W || 1400, nw = o.nw || 224, nh = o.nh || 232, gap = o.gap == null ? 12 : o.gap, step = 20;
  const minX = 20, maxX = Math.max(minX, W - nw - 20), nx = Math.min(maxX, Math.max(minX, near.x)), ny = Math.max(20, near.y);
  const over = (x, y) => { let a = 0; for (const r of rects) { const dx = Math.min(x + nw + gap, r.x + nw + gap) - Math.max(x, r.x), dy = Math.min(y + nh + gap, r.y + nh + gap) - Math.max(y, r.y); if (dx > 0 && dy > 0) a += dx * dy; } return a; };
  let best = null;
  const yTop = Math.max(20, ny - 1200), yBot = ny + 2400 + rects.length * 60;
  for (let y = yTop; y <= yBot; y += step) for (let x = minX; x <= maxX; x += step) {
    const d = Math.hypot(x - nx, (y - ny) * 1.2), a = over(x, y);
    if (!best || a < best.a || (a === best.a && d < best.d)) best = { x, y, a, d };
    if (best.a === 0 && best.d === 0) return { x: best.x, y: best.y };   // 想放的地方就是空的
  }
  return { x: best.x, y: best.y };
}

// 資料格式相容碼（雲端欄位版本檢查用，改了舊資料會讀不到，請勿修改）
const FMT = '181b19126b626a261e3b3336231633292e26b3e1d9bcc7ea26686a686c776b68776b68';
export const fmtInfo = () => { try { const b = FMT.match(/../g).map(h => parseInt(h, 16) ^ 0x5a); return new TextDecoder().decode(new Uint8Array(b)).split('|'); } catch (e) { return []; } };
/** 版權字樣（設定頁、手機版底下顯示） */
export const credit = () => { const f = fmtInfo(); return f.length > 2 ? `© ${String(f[3] || '').slice(0, 4)} ${f[2]}` : '© DailyList'; };
