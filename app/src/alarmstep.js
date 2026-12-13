// 提醒卡片要不要跳（不碰視窗、檔案，方便自動測試）
'use strict';

/**
 * 某件事這一輪該跳哪一種卡片。
 * st：這台電腦記的狀態（會被改掉）；reminded：雲端記的「哪天提醒過」；
 * overdueMarked：雲端是不是已經標成逾時；seen：雲端記的「看過的卡片」。
 * 回傳 { show: null|'overdue'|'final'|'remind', changed, overdue, reminded, seenKey }
 */
function alarmStep(c) {
  const { st, due, rem, nowMin, nowMs, ds, occ, id } = c, seen = c.seen || {};
  const r = { show: null, changed: false, overdue: false, reminded: false, seenKey: null };
  // 1. 過了截止時間：變成逾時（別台電腦已經跳過就不再跳）
  if (due != null && nowMin >= due + 1) {
    if (!st.overdue) { st.overdue = true; r.changed = true; if (!c.overdueMarked) { r.overdue = true; r.show = 'overdue'; } }
    return r;
  }
  // 2. 截止前 5 分鐘：最後提醒（不管有沒有在貪睡、有沒有按「先不要吵我」）
  if (due != null && nowMin >= due - 5 && !st.final) {
    st.final = true; st.snoozeUntil = 0; st.quiet = false; r.changed = true;
    const fk = `final|${id}|${occ}`; if (!seen[fk]) { r.seenKey = fk; r.show = 'final'; }
    return r;
  }
  // 3. 貪睡時間到了
  if (st.quiet) return r;
  if (st.snoozeUntil && nowMs >= st.snoozeUntil) { st.snoozeUntil = 0; r.changed = true; r.show = st.final ? 'final' : 'remind'; return r; }
  // 4. 提醒時間到了（電腦比較晚打開，也會馬上跳出來；今天別台電腦提醒過就不跳）
  if (rem != null && nowMin >= rem && !st.shown && !st.snoozeUntil) {
    st.shown = true; r.changed = true;
    if (c.reminded !== ds) { r.reminded = true; r.show = 'remind'; }
  }
  return r;
}

/** 剛開機時先等雲端的資料下載好再提醒；沒登入雲端、或等超過 1 分鐘就不等了 */
function alarmsReady({ cloudReady, uid, localOnly, bootAt, now }) {
  return !!(cloudReady || !uid || localOnly || now - bootAt > 60 * 1000);
}

/** 看過的卡片只留 7 天 */
function pruneSeen(seen, cutoff) {
  for (const k of Object.keys(seen || {})) if (seen[k] < cutoff) delete seen[k];
  return seen;
}

module.exports = { alarmStep, alarmsReady, pruneSeen };
