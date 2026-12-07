// 日期和「哪一天要做」的計算（不碰視窗、檔案，方便自動測試）
'use strict';
const WEEK = '一二三四五六日';
const pad = n => String(n).padStart(2, '0');
const d2s = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const s2d = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const wd = d => (d.getDay() + 6) % 7;                 // 0 = 週一
const lastDay = d => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
const sameDay = (a, b) => a && b && d2s(a) === d2s(b);
function lastWeekdayOfMonth(d) { let x = new Date(d.getFullYear(), d.getMonth(), lastDay(d)); while (wd(x) >= 5) x = addDays(x, -1); return x; }
function nextWorkday(d) { let x = addDays(d, 1); while (wd(x) >= 5) x = addDays(x, 1); return x; }
const md = d => `${d.getMonth() + 1}/${d.getDate()}`;
const mdw = d => `${d.getMonth() + 1}/${d.getDate()}（${WEEK[wd(d)]}）`;
const daysBetween = (a, b) => Math.round((b - a) / 86400000);
// 每月第幾個星期幾：可以複選（舊資料只有一個 nth / nthWd）
function nthLists(t) {
  const nths = Array.isArray(t.nths) && t.nths.length ? t.nths.map(Number) : [+t.nth || 1];
  const wds = Array.isArray(t.nthWds) && t.nthWds.length ? t.nthWds.map(Number) : [+t.nthWd || 0];
  return { nths, wds };
}
function isDue(t, d) {
  switch (t.freq) {
    case 'daily': return (t.days || []).includes(wd(d));
    case 'weekly': {
      if (!(t.days || []).includes(wd(d))) return false;
      if (+t.interval !== 2) return true;
      const a = s2d(t.anchor) || s2d(t.created) || d;
      const weeks = Math.round(daysBetween(addDays(a, -wd(a)), addDays(d, -wd(d))) / 7);
      return ((weeks % 2) + 2) % 2 === 0;
    }
    case 'monthly':
      if (t.monthMode === 'nth') {
        const { nths, wds } = nthLists(t);
        if (!wds.includes(wd(d))) return false;
        return nths.includes(Math.ceil(d.getDate() / 7)) || (nths.includes(-1) && d.getDate() + 7 > lastDay(d));
      }
      return d.getDate() === Math.min(+t.monthday || 1, lastDay(d));
    case 'yearly': return d.getMonth() + 1 === (+t.yearMonth || 1) && d.getDate() === Math.min(+t.monthday || 1, lastDay(d));
    case 'monthend': return sameDay(d, lastWeekdayOfMonth(d));
    case 'once': return t.date === d2s(d);
  }
  return false;
}
module.exports = { pad, d2s, s2d, today, addDays, wd, lastDay, sameDay, lastWeekdayOfMonth, nextWorkday, md, mdw, daysBetween, nthLists, isDue, WEEK };
