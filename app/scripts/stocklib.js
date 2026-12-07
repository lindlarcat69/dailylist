// 庫存表共用的計算（電腦版和手機版都用這份）
// 一個品項 = 好幾批（batches），每批：{ id, in: 進貨日, qty: 數量, exp: 效期（可空白）, a1/a2: 已回答「還有」}
export const ZONES = [['dry', '乾貨'], ['frozen', '冷凍'], ['chill', '冷藏']];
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
