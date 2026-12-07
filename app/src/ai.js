'use strict';
// AI 小幫手：一句話變成任務設定。Gemini 有金鑰就用，沒有或失敗就用規則。
const { net } = require('electron');

const pad = n => String(n).padStart(2, '0');
const d2s = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const wd = d => (d.getDay() + 6) % 7;
const WEEK = '一二三四五六日';

// ───────── 規則版 ─────────
const CN = { '零': 0, '〇': 0, '一': 1, '二': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
function cnNum(s) {
  if (s == null) return NaN;
  if (/^\d+$/.test(s)) return +s;
  if (s.length === 1 && s in CN) return CN[s];
  const m = /^([一二兩三四五六七八九])?十([一二三四五六七八九])?$/.exec(s);
  if (m) return (m[1] ? CN[m[1]] : 1) * 10 + (m[2] ? CN[m[2]] : 0);
  return NaN;
}
const NUM = '(\\d{1,2}|[一二兩三四五六七八九十]{1,3})';
const wdIdx = c => c === '日' || c === '天' ? 6 : '一二三四五六'.indexOf(c);

function ruleParse(text, base) {
  let s = String(text || '').replace(/\s+/g, '');
  const r = { freq: null, days: null, monthday: null, date: null, remind: null, interval: 1, monthMode: 'day', nths: [1], nthWds: [0], yearMonth: 1 };
  const take = (re, fn) => { const m = re.exec(s); if (!m) return false; const ok = fn(m); if (ok !== false) s = s.replace(m[0], '　'); return ok !== false; };

  // 時間
  take(new RegExp(`(?<![週周期拜第])(早上|上午|中午|下午|晚上|傍晚)?${NUM}(?:點|:|：)(半|${NUM}分?)?(之前|以前|前)?`), m => {
    let h = cnNum(m[2]), mi = 0;
    if (m[3]) mi = m[3] === '半' ? 30 : (cnNum(m[3].replace('分', '')) || 0);
    if (/下午|晚上|傍晚/.test(m[1] || '') && h < 12) h += 12;
    if (m[1] === '中午' && h < 6) h += 12;
    if (!m[1] && h >= 1 && h <= 6) h += 12;   // 上班時間說「三點」通常是下午
    if (!(h >= 0 && h < 24 && mi >= 0 && mi < 60)) return false;
    if (m[5]) r.due = `${pad(h)}:${pad(mi)}`; else r.remind = `${pad(h)}:${pad(mi)}`;
  });
  // 「12點前」之外如果又有一個時間，前面那個已經抓走了，這裡再抓一次提醒時間
  if (r.due && !r.remind) take(new RegExp(`(?<![週周期拜第])(早上|上午|中午|下午|晚上|傍晚)?${NUM}(?:點|:|：)(半|${NUM}分?)?`), m => {
    let h = cnNum(m[2]), mi = m[3] ? (m[3] === '半' ? 30 : (cnNum(m[3].replace('分', '')) || 0)) : 0;
    if (/下午|晚上|傍晚/.test(m[1] || '') && h < 12) h += 12;
    if (!m[1] && h >= 1 && h <= 6) h += 12;
    if (!(h >= 0 && h < 24)) return false; r.remind = `${pad(h)}:${pad(mi)}`;
  });
  if (/當天(就)?(要)?提醒|當天跳出來|當天通知/.test(text) && !r.remind) { r.remind = 'day'; }
  // 只說「下午」「早上」沒講幾點 → 給個預設提醒時間
  if (!r.remind && !r.due) take(/(早上|上午|中午|下午|傍晚|晚上)/, m => { r.remind = { '早上': '08:00', '上午': '09:00', '中午': '12:00', '下午': '13:00', '傍晚': '17:00', '晚上': '18:00' }[m[1]]; });
  // 週期
  const WDS = '(?:週|周|星期|禮拜)';
  // 每月第一、三個週二、四／每月最後一個週五／每月第一和最後一個週一
  if (!take(new RegExp(`每(?:個)?月(?:的)?((?:第?[一二三四1-4]|最後一?)(?:[、和及跟,，]?(?:第?[一二三四1-4]|最後一?))*)個?${WDS}([一二三四五六日天](?:[、和及跟,，]?(?:${WDS})?[一二三四五六日天])*)`), m => {
    const ns = [...m[1].replace(/最後一?/g, 'L')].map(c => c === 'L' ? -1 : cnNum(c)).filter(n => n === -1 || (n >= 1 && n <= 4));
    const ws = [...m[2]].map(wdIdx).filter(i => i >= 0);
    if (!ns.length || !ws.length) return false;
    r.freq = 'monthly'; r.monthMode = 'nth'; r.nths = [...new Set(ns)]; r.nthWds = [...new Set(ws)].sort();
  }))
  if (!take(new RegExp(`(?:隔週|隔周|每兩週|每兩周|每隔一週|每隔一周|雙週|雙周)(?:的)?${WDS}?([一二三四五六日天、和及跟]+)`), m => { r.freq = 'weekly'; r.interval = 2; r.days = [...new Set([...m[1]].map(wdIdx).filter(i => i >= 0))].sort(); }))
  if (!take(new RegExp(`每年(?:的)?${NUM}月${NUM}(?:號|日)?`), m => { const mo = cnNum(m[1]), dd = cnNum(m[2]); if (!(mo >= 1 && mo <= 12 && dd >= 1 && dd <= 31)) return false; r.freq = 'yearly'; r.yearMonth = mo; r.monthday = dd; }))
  if (!take(/每(?:個)?(?:週|周|星期|禮拜)([一二三四五六日天、和及跟]+)/, m => { r.freq = 'weekly'; r.days = [...new Set([...m[1]].map(wdIdx).filter(i => i >= 0))].sort(); }))
  if (!take(/(每天|每日|天天|每一天)/, m => { r.freq = 'daily'; r.days = m[1] === '天天' ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4]; }))
  if (!take(/(平日|上班日|週一到週五|周一到周五)/, () => { r.freq = 'daily'; r.days = [0, 1, 2, 3, 4]; }))
  if (!take(/(每(?:個)?月)?(?:的)?(月底|月末|最後一天)/, () => { r.freq = 'monthend'; }))
  take(new RegExp(`每(?:個)?月(?:的)?${NUM}(?:號|日)`), m => { const n = cnNum(m[1]); if (!(n >= 1 && n <= 31)) return false; r.freq = 'monthly'; r.monthday = n; });

  // 期限
  if (!r.freq) {
    const setDate = d => { r.date = d2s(d); };
    take(/(大後天|後天|明天|今天)/, m => setDate(addDays(base, { '今天': 0, '明天': 1, '後天': 2, '大後天': 3 }[m[1]])))
    || take(/(下下|下|這|本)?(?:個)?(?:週|周|星期|禮拜)([一二三四五六日天])/, m => {
      const target = wdIdx(m[2]); const mon = addDays(base, -wd(base));
      let d = addDays(mon, target + ({ '下下': 14, '下': 7, '這': 0, '本': 0 }[m[1]] || 0));
      if (!m[1] && d < base) d = addDays(d, 7);
      setDate(d);
    })
    || take(new RegExp(`(?:下個?月)${NUM}(?:號|日)`), m => { const n = cnNum(m[1]); setDate(new Date(base.getFullYear(), base.getMonth() + 1, n)); })
    || take(new RegExp(`${NUM}月${NUM}(?:號|日)?`), m => {
      const mo = cnNum(m[1]), dd = cnNum(m[2]); if (!(mo >= 1 && mo <= 12 && dd >= 1 && dd <= 31)) return false;
      let d = new Date(base.getFullYear(), mo - 1, dd); if (d < addDays(base, -30)) d = new Date(base.getFullYear() + 1, mo - 1, dd); setDate(d);
    })
    || take(/(\d{1,2})\/(\d{1,2})/, m => {
      const mo = +m[1], dd = +m[2]; if (!(mo >= 1 && mo <= 12 && dd >= 1 && dd <= 31)) return false;
      let d = new Date(base.getFullYear(), mo - 1, dd); if (d < addDays(base, -30)) d = new Date(base.getFullYear() + 1, mo - 1, dd); setDate(d);
    })
    || take(new RegExp(`${NUM}天(?:後|以後|之後)`), m => setDate(addDays(base, cnNum(m[1]))));
    if (r.date) r.freq = 'once';
  }
  // 當天才出現／提前幾天
  let appearDays = null;
  if (r.freq === 'once' || !r.freq) {
    const pm = /(?:提前|提早|前)([一二兩三四五六七\d]{1,2})天/.exec(s);
    if (pm) appearDays = cnNum(pm[1]);
    else if (/(當天|那天|當日|到時候|到時)/.test(s)) appearDays = 0;
  }
  // 名稱：拿掉日期時間和贅字
  let name = s.replace(/(提前|提早|前)[一二兩三四五\d]天/g, '　').replace(/　(之前|以前|前|截止|為止)/g, '　')
    .replace(/(當天|那天|當日|到時候|到時|再)/g, '　')
    .replace(/(記得|提醒我|提醒|幫我|一下)/g, '　')
    .replace(/(^|　)(我們|我|基本上|基本|通常|大概|固定|都要|都|請|需要|要|得)+/g, '$1')
    .replace(/[　，,。、]+/g, ' ').trim()
    .replace(/^(的|把|在)+|(的|了)+$/g, '').trim();
  if (!name) name = String(text || '').trim();
  const understood = !!(r.freq || r.remind);
  return { name, freq: r.freq || 'once', days: r.days, monthday: r.monthday, date: r.date || '', remind: r.remind || '', due: r.due || '', note: '', tip: '', understood,
    interval: r.interval, monthMode: r.monthMode, nths: r.nths, nthWds: r.nthWds, yearMonth: r.yearMonth, appearDays };
}

// ───────── Gemini ─────────
const API = 'https://generativelanguage.googleapis.com/v1beta';
let MODELS = null;   // 候選模型，快的排前面

async function gfetch(url, key, opt = {}, ms = 0) {
  let ctl = null, timer = null;
  if (ms) { ctl = new AbortController(); timer = setTimeout(() => ctl.abort(), ms); opt = { ...opt, signal: ctl.signal }; }
  let res;
  try { res = await net.fetch(url, { ...opt, headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  } catch (e) { clearTimeout(timer); if (ctl && ctl.signal.aborted) return { status: 'timeout', body: null }; throw e; }
  clearTimeout(timer);
  let body = null; try { body = await res.json(); } catch (e) {}
  return { status: res.status, body };
}
function errMsg(status, body) {
  const m = (body && body.error && body.error.message) || '';
  if (status === 400 && /API key/i.test(m)) return '金鑰不對，請重新複製一次';
  if (status === 401 && /ACCESS_TOKEN_TYPE_UNSUPPORTED/.test(JSON.stringify(body || ''))) return 'Google 暫時不接受這把新格式（AQ.）金鑰，請到 AI Studio 刪掉它再建立一把新的試試';
  if (status === 401) return '金鑰沒有通過 Google 驗證，請重新複製一次';
  if (status === 403) return '這把金鑰沒有權限使用 Gemini';
  if (status === 429) return '今天的免費額度用完了（明天會恢復）';
  if (status === 0) return '連不上網路';
  if (status === 'timeout') return 'Gemini 想太久了';
  if (status === 503 || status === 500) return 'Gemini 現在太忙';
  return `Gemini 回應錯誤（${status}）`;
}
async function testKey(key) {
  try {
    const r = await gfetch(`${API}/models?pageSize=100`, key);
    if (r.status === 200) { MODELS = pickModels(r.body); return { ok: true }; }
    return { ok: false, msg: errMsg(r.status, r.body) };
  } catch (e) { return { ok: false, msg: '連不上 Google：' + e.message }; }
}
function pickModels(body) {
  const list = ((body && body.models) || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace(/^models\//, ''))
    .filter(n => /^gemini/.test(n) && /flash/.test(n) && !/(preview|exp|image|tts|live|audio|embed|thinking|computer|\d{3}$)/.test(n));
  const ver = n => parseFloat((/gemini-(\d+(?:\.\d+)?)/.exec(n) || [])[1] || 0);
  // 輕量版（lite）最快，排最前面；同一類再挑新的
  list.sort((a, b) => ((/lite/.test(b) ? 1 : 0) - (/lite/.test(a) ? 1 : 0)) || (ver(b) - ver(a)) || (a.length - b.length));
  const out = list.slice(0, 3);
  for (const f of ['gemini-flash-lite-latest', 'gemini-flash-latest']) if (!out.includes(f)) out.push(f);
  return out;
}

function prompt(text, base) {
  return `你是「每日工作清單」的輸入小幫手，使用者是學校團膳廚房的行政人員。
今天是 ${d2s(base)}（星期${WEEK[wd(base)]}）。
把使用者的一句話轉成任務設定，只回傳 JSON，欄位：
- name：任務名稱，簡短，例如「每週六下午基本都要去薈萃」→「去薈萃」，拿掉日期、時間、頻率和「我」「記得」「提醒我」「都要」這類說法
- freq："daily" 每天｜"weekly" 每週固定幾天｜"monthly" 每月｜"yearly" 每年｜"monthend" 每月最後一個上班日｜"once" 一次性
- days：星期幾陣列，0=週一…6=週日（daily 沒特別說用 [0,1,2,3,4]；weekly 填那幾天；其他給 []）
- interval：weekly 才用，每週=1、隔週/每兩週=2，其他給 1
- monthMode：monthly 才用，"day"=每月固定幾號，"nth"=每月第幾個星期幾
- monthday：monthly(day) 或 yearly 的幾號，沒有給 1
- nths：monthly(nth) 的第幾個（可多個），1~4，最後一個用 -1，例如「第一和第三個」=[1,3]
- nthWds：monthly(nth) 的星期幾（可多個），0=週一…6=週日
  「每月除了第二週以外的週四」= nths [1,3,4]、nthWds [3]
- yearMonth：yearly 的月份 1~12，沒有給 1
- date：once 的期限 YYYY-MM-DD，沒說給 ""
- remind："HH:MM" 24 小時制的提醒時間，沒說給 ""；上班時間說「三點」指 15:00
- due："HH:MM" 截止時間，說「12點前要交」這種給 "12:00"，沒說給 ""
- appearDays：once 才用。說「當天／那天／到時候再提醒」給 0；「提前 N 天／前 N 天提醒」給 N；沒說給 null
- note：句子裡額外的細節，沒有給 ""
- tip：值得提醒的話給一句 25 字以內建議，沒有給 ""
有「每週X」「每個禮拜X」「每星期X」一定是 weekly（不是 once、也不是 monthly）；例：「每週六下午去薈萃」= freq "weekly"、days [5]、remind "13:00"。
只說「早上／上午／中午／下午／傍晚／晚上」沒講幾點，remind 分別給 08:00／09:00／12:00／13:00／17:00／18:00。
「前」「之前」「截止」表示期限；「下週三」是下一個星期的星期三。
使用者說：「${String(text).slice(0, 300)}」`;
}
function clean(x, text) {
  const out = { name: String(x.name || text).slice(0, 60), freq: ['daily', 'weekly', 'monthly', 'yearly', 'monthend', 'once'].includes(x.freq) ? x.freq : 'once',
    days: Array.isArray(x.days) ? [...new Set(x.days.map(Number).filter(i => i >= 0 && i <= 6))].sort() : [],
    monthday: Math.min(31, Math.max(1, parseInt(x.monthday) || 1)),
    date: /^\d{4}-\d{2}-\d{2}$/.test(x.date || '') ? x.date : '',
    remind: /^\d{2}:\d{2}$/.test(x.remind || '') ? x.remind : '',
    due: /^\d{2}:\d{2}$/.test(x.due || '') ? x.due : '',
    note: String(x.note || '').slice(0, 200), tip: String(x.tip || '').slice(0, 60),
    interval: +x.interval === 2 ? 2 : 1, monthMode: x.monthMode === 'nth' ? 'nth' : 'day',
    nths: (Array.isArray(x.nths) ? x.nths : [x.nth]).map(Number).filter(n => [1, 2, 3, 4, -1].includes(n)),
    nthWds: (Array.isArray(x.nthWds) ? x.nthWds : [x.nthWd]).map(Number).filter(n => n >= 0 && n <= 6),
    yearMonth: Math.min(12, Math.max(1, parseInt(x.yearMonth) || 1)),
    appearDays: x.appearDays == null || x.appearDays === '' || isNaN(+x.appearDays) ? null : Math.max(0, Math.min(60, +x.appearDays)) };
  if (x.freq === 'yearly') out.freq = 'yearly';
  if (!out.nths.length) out.nths = [1];
  out.nthWds = [...new Set(out.nthWds)].sort(); if (!out.nthWds.length) out.nthWds = [wd(new Date())];
  if (out.freq === 'daily' && !out.days.length) out.days = [0, 1, 2, 3, 4];
  if (out.freq === 'weekly' && !out.days.length) out.days = [wd(new Date())];
  return out;
}
// AI（尤其輕量模型）偶爾會把「每週六」當成一次性；規則能確定的部分以規則為準
function fixWithRules(out, text, base) {
  const r = ruleParse(text, base);
  if (r.freq && r.freq !== 'once' && out.freq !== r.freq) {
    Object.assign(out, { freq: r.freq, interval: r.interval || 1, date: '', appearDays: null });
    if (r.days) out.days = r.days;
    if (r.freq === 'monthly') { out.monthMode = r.monthMode; out.nths = r.nths; out.nthWds = r.nthWds; if (r.monthday) out.monthday = r.monthday; }
    if (r.freq === 'yearly') { out.yearMonth = r.yearMonth; out.monthday = r.monthday; }
  } else if (r.freq === 'weekly' && r.days && r.days.length && out.freq === 'weekly') { out.days = r.days; out.interval = r.interval || 1; }
  if (!out.remind && r.remind) out.remind = r.remind;
  if (!out.due && r.due) out.due = r.due;
  if (/^(每|隔)|基本|通常/.test(out.name) && r.name) out.name = r.name;
  return out;
}
async function aiParse(text, key, base) {
  if (!MODELS) { const t = await testKey(key); if (!t.ok) throw new Error(t.msg); }
  const body = JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt(text, base) }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 400 } });
  let last = null;
  // 最多試兩個模型，每個最多等 8 秒；忙線或太慢就換下一個
  for (const m of MODELS.slice(0, 2)) {
    const r = await gfetch(`${API}/models/${m}:generateContent`, key, { method: 'POST', body }, 8000);
    if (r.status === 200) {
      if (MODELS[0] !== m) MODELS = [m, ...MODELS.filter(x => x !== m)];   // 下次直接用這個
      const parts = (((r.body.candidates || [])[0] || {}).content || {}).parts || [];
      const txt = parts.filter(p => !p.thought).map(p => p.text || '').join('').trim().replace(/^```(?:json)?|```$/g, '');
      return fixWithRules(clean(JSON.parse(txt), text), text, base);
    }
    last = r;
    if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 429) break;
  }
  throw new Error(errMsg(last.status, last.body));
}
function warmUp(key) { if (key && !MODELS) testKey(key).catch(() => {}); }

module.exports = { ruleParse, aiParse, fixWithRules, testKey, warmUp };
