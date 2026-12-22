// 每日工作清單・手機版（網頁 App）
// © 2026 黃杰（Huang Jie）. All rights reserved. 免費提供團隊內部使用；未經黃杰書面同意，禁止重製、散布、改作或任何商業使用。
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence,
  browserLocalPersistence, browserSessionPersistence } from 'firebase/auth';
import { initializeFirestore, doc, getDoc, setDoc, onSnapshot, runTransaction, persistentLocalCache, collection, query, where, updateDoc, deleteField, FieldPath, addDoc, getDocs, getDocsFromCache, deleteDoc, serverTimestamp } from 'firebase/firestore';
import * as SL from '../../app/scripts/stocklib.js';
import '../../app/src/viewer.js';   // 看照片（可以縮放、左右滑），跟電腦版共用

const CONFIG = {
  apiKey: 'AIzaSyAEscFoeASHRhsvYZw2pLOxltxF0oGRtyM',
  authDomain: 'dailylist-linkou.firebaseapp.com',
  projectId: 'dailylist-linkou',
  storageBucket: 'dailylist-linkou.firebasestorage.app',
  messagingSenderId: '370545909484',
  appId: '1:370545909484:web:c33b607303b0648ed1cfc9',
};
const fb = initializeApp(CONFIG);
const auth = getAuth(fb);
let db;
try { db = initializeFirestore(fb, { localCache: persistentLocalCache() }); } catch (e) { db = initializeFirestore(fb, {}); }

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const d2s = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const s2d = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const wd = d => (d.getDay() + 6) % 7;
const lastDay = d => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
const WEEK = '一二三四五六日';
const mdw = d => `${d.getMonth() + 1}/${d.getDate()}（${WEEK[wd(d)]}）`;
const newId = () => Math.random().toString(16).slice(2, 12);

function nameToEmail(name) {
  const bytes = new TextEncoder().encode(String(name).trim().replace(/\s+/g, ''));
  return 'u' + [...bytes].map(b => b.toString(16).padStart(2, '0')).join('') + '@dailylist-linkou.app';
}

// ───── 判斷今天要做什麼（跟電腦版同一套規則） ─────
function nthLists(t) {
  const nths = Array.isArray(t.nths) && t.nths.length ? t.nths.map(Number) : [+t.nth || 1];
  const wds = Array.isArray(t.nthWds) && t.nthWds.length ? t.nthWds.map(Number) : [+t.nthWd || 0];
  return { nths, wds };
}
function lastWeekdayOfMonth(d) { let x = new Date(d.getFullYear(), d.getMonth(), lastDay(d)); while (wd(x) >= 5) x = addDays(x, -1); return x; }
function isDue(t, d) {
  switch (t.freq) {
    case 'daily': return (t.days || []).includes(wd(d));
    case 'weekly': {
      if (!(t.days || []).includes(wd(d))) return false;
      if (+t.interval !== 2) return true;
      const a = s2d(t.anchor) || s2d(t.created) || d;
      const weeks = Math.round((addDays(d, -wd(d)) - addDays(a, -wd(a))) / 864e5 / 7);
      return ((weeks % 2) + 2) % 2 === 0;
    }
    case 'monthly':
      if (t.monthMode === 'nth') { const { nths, wds } = nthLists(t); if (!wds.includes(wd(d))) return false;
        return nths.includes(Math.ceil(d.getDate() / 7)) || (nths.includes(-1) && d.getDate() + 7 > lastDay(d)); }
      return d.getDate() === Math.min(+t.monthday || 1, lastDay(d));
    case 'yearly': return d.getMonth() + 1 === (+t.yearMonth || 1) && d.getDate() === Math.min(+t.monthday || 1, lastDay(d));
    case 'monthend': return d2s(d) === d2s(lastWeekdayOfMonth(d));
    case 'once': return t.date === d2s(d);
  }
  return false;
}
const has = (U, k, id, occ) => ((U[k] || {})[id] || []).includes(occ);
function todayItems(U) {
  const d = today(), ds = d2s(d), out = { quick: [], today: [], later: 0 };
  for (const t of (U.tasks || [])) {
    if (t.freq === 'once') {
      const occ = t.date || 'once';
      if (has(U, 'skipped', t.id, occ)) continue;
      const done = has(U, 'done', t.id, occ);
      if (done && ((U.doneAt || {})[t.id + '|' + occ] || '').slice(0, 10) !== ds) continue;
      const dd = s2d(t.date);
      const ap = t.appearDays != null && t.appearDays !== '' ? +t.appearDays : null;
      if (t.quick) { out.quick.push({ t, occ, done }); continue; }
      if (dd && dd > d) { if (ap == null || (dd - d) / 864e5 <= ap) out.today.push({ t, occ, done, label: `${mdw(dd)} 前` }); else out.later++; continue; }
      out.today.push({ t, occ, done, label: dd && dd < d ? '已過期限' : '今天' });
    } else if (isDue(t, d) && !has(U, 'skipped', t.id, ds)) {
      out.today.push({ t, occ: ds, done: has(U, 'done', t.id, ds), label: t.remind ? '⏰ ' + (t.remind === 'day' ? '當天提醒' : t.remind) : '', overdue: has(U, 'overdue', t.id, ds) });
    }
  }
  // 別人指派給我的
  for (const a of ASG || []) {
    const t = a.task || {}, mine = (a.st || {})[me.uid] || {}, id = 'as_' + a.id;
    if (mine.plan) continue;   // 已經在電腦上排進自己的日常
    let occ = null, label = '';
    if (t.freq === 'once') { const dd = s2d(t.date); if (!dd) continue; occ = t.date;
      const ap = t.appearDays != null && t.appearDays !== '' ? +t.appearDays : null;
      if (dd > d && ap != null && (dd - d) / 864e5 > ap) { out.later++; continue; }
      if (dd < d && (mine[occ] || {}).s === 'done') continue;
      label = dd > d ? `${mdw(dd)} 前` : dd < d ? '已過期限' : '今天';
    } else if (isDue(t, d)) { occ = ds; label = t.remind ? '⏰ ' + (t.remind === 'day' ? '當天提醒' : t.remind) : ''; } else continue;
    if (has(U, 'skipped', id, occ)) continue;
    const done = (mine[occ] || {}).s === 'done' || has(U, 'done', id, occ);
    out.today.push({ t: { ...t, id }, asg: a.id, occ, done, from: a.from === me.uid ? '' : a.fromName, label: (t.due ? `${t.due} 前　` : '') + label,
      overdue: !done && ((mine[occ] || {}).s === 'overdue' || has(U, 'overdue', id, occ)) });
  }
  out.today.sort((a, b) => a.done - b.done);
  out.quick.sort((a, b) => a.done - b.done);
  return out;
}

// ───── 畫面 ─────
let me = null, U = null, unsub = null, ASG = [], unsubAsg = null, STK = null, unsubStk = null;
let PAGE = new URLSearchParams(location.search).get('p') === 'stock' ? 'stock' : (localStorage.getItem('dl.page') || 'today');
const SK = { site: '', zone: '', q: '', kind: '' };
// 記一筆可以寄給別人：變成指派給他的任務
const SEND = { to: [], names: {}, date: '', due: '', text: '' };
let MEMBERS = null, SENT = [], unsubSent = null;
const params = new URLSearchParams(location.search);
function toast(t, bad, undo) {
  const el = $('#toast'); el.textContent = t; el.className = 'on' + (bad ? ' bad' : '') + (undo ? ' undo' : '');
  if (undo) { const b = document.createElement('button'); b.textContent = '復原'; b.onclick = async () => { el.className = ''; await undo(); }; el.appendChild(b); }
  clearTimeout(toast.t); toast.t = setTimeout(() => el.className = '', undo ? 6000 : 2600);
}

function showLogin(msg) {
  $('#app').innerHTML = `
    <div class="login">
      <img src="icon-192.png" class="logo" alt="">
      <h1>每日工作清單</h1>
      <p class="muted">用你的名字和生日登入（跟電腦同一組）</p>
      <label>名字<input id="lgN" autocomplete="username" value="${esc(localStorage.getItem('dl.lastName') || '')}" placeholder="例如：王小明"></label>
      <label>生日（8 碼）<input id="lgB" inputmode="numeric" maxlength="8" autocomplete="current-password" placeholder="例如：19860312"></label>
      <label class="cb"><input type="checkbox" id="lgR" checked> 記住我</label>
      <div class="err" id="lgE">${esc(msg || '')}</div>
      <button class="pri big" id="lgGo">登入</button>
    </div>`;
  const go = async () => {
    const n = $('#lgN').value.trim(), b = $('#lgB').value.trim(), btn = $('#lgGo');
    if (!n) return $('#lgE').textContent = '請輸入名字';
    if (!/^(19|20)\d{6}$/.test(b)) return $('#lgE').textContent = '生日請打 8 碼，例如 19860312';
    btn.disabled = true; btn.textContent = '登入中…';
    try {
      await setPersistence(auth, $('#lgR').checked ? browserLocalPersistence : browserSessionPersistence);
      await signInWithEmailAndPassword(auth, nameToEmail(n), b);
      localStorage.setItem('dl.lastName', n);
    } catch (e) {
      btn.disabled = false; btn.textContent = '登入';
      $('#lgE').textContent = /invalid|wrong|not-found/.test(e.code || '') ? '名字或生日不對' : /network/.test(e.code || '') ? '連不上網路' : (e.message || '登入失敗');
    }
  };
  $('#lgGo').onclick = go;
  $('#lgB').onkeydown = e => { if (e.key === 'Enter') go(); };
}

const navHtml = () => `<nav class="seg"><button data-pg="today" class="${PAGE === 'today' ? 'on' : ''}">📋 今天</button><button data-pg="stock" class="${PAGE === 'stock' ? 'on' : ''}">📦 庫存</button></nav>`;
function bindNav() { document.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => { PAGE = b.dataset.pg; localStorage.setItem('dl.page', PAGE); window.scrollTo(0, 0); render(); }); }
function render() {
  if (!me) return;
  if (PAGE === 'stock') return renderStock();
  const v = todayItems(U || {});
  const left = v.today.filter(i => !i.done).length + v.quick.filter(i => !i.done).length;
  $('#app').innerHTML = `
    <header>
      <div><div class="date">${mdw(today())}</div><div class="hello">${esc(me.name)}，今天還有 ${left} 件</div></div>
      <button class="ghost" id="bMenu" aria-label="選單">⋯</button>
    </header>
    ${navHtml()}
    <section class="add">
      <textarea id="adT" rows="2" placeholder="${SEND.to.length ? `要請 ${esc(SEND.to.map(u => SEND.names[u]).join('、'))} 做什麼？` : '突然想到的事，記在這裡…（會變成臨時便利貼）'}">${esc(SEND.text)}</textarea>
      <button class="pri" id="adGo">${SEND.to.length ? '寄出' : '記下'}</button>
    </section>
    <div class="to">寄給：<button class="tob ${SEND.to.length ? '' : 'on'}" id="toMe">我自己</button><button class="tob ${SEND.to.length ? 'on' : ''}" id="toPick">${SEND.to.length ? `👥 ${esc(SEND.to.map(u => SEND.names[u]).join('、'))}` : '👥 其他人…'}</button></div>
    ${SEND.to.length ? `<div class="toopt"><label>哪天要做<input type="date" id="toD" value="${SEND.date || d2s(today())}"></label>
      <label>幾點前（選填）<select id="toDue"><option value="">不設定</option>${Array.from({ length: 17 }, (_, i) => i + 6).map(h => `<option value="${pad(h)}:00" ${SEND.due === pad(h) + ':00' ? 'selected' : ''}>${h < 12 ? '上午 ' + h : h === 12 ? '中午 12' : '下午 ' + (h - 12)} 點</option>`).join('')}</select></label></div>
      <p class="muted pad" style="margin:4px 0 0;font-size:.8rem">會出現在對方的清單上（電腦和手機都會），對方打勾你會看到；設了時間，過了還沒做你們都會收到通知。</p>` : ''}
    ${sentHtml()}
    <h2>📝 臨時便利貼</h2>
    ${v.quick.length ? v.quick.map(rowHtml).join('') : '<p class="muted pad">沒有便利貼</p>'}
    <h2>今天要做</h2>
    ${v.today.length ? v.today.map(rowHtml).join('') : '<p class="muted pad">今天沒有排定的工作</p>'}
    ${v.later ? `<p class="muted pad">另有 ${v.later} 件之後才會出現</p>` : ''}
    <p class="muted pad foot">在電腦上打開清單，就能新增、編輯任務<br>${esc(SL.credit())}・程式製作 Claude</p>`;
  $('#adGo').onclick = () => SEND.to.length ? sendTo() : addInbox(); bindNav();
  $('#adT').oninput = e => { SEND.text = e.target.value; };
  $('#toMe').onclick = () => { SEND.to = []; render(); };
  $('#toPick').onclick = pickPeople;
  if ($('#toD')) { $('#toD').onchange = e => { SEND.date = e.target.value; }; $('#toDue').onchange = e => { SEND.due = e.target.value; }; }
  document.querySelectorAll('[data-unsend]').forEach(b => b.onclick = async () => {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '確定收回？'; return; }
    try { await deleteDoc(doc(db, 'assignments', b.dataset.unsend)); toast('收回了，對方清單上也會拿掉'); } catch (e) { toast('收不回來：' + (e.code || e.message), true); } });
  $('#bMenu').onclick = menu;
  document.querySelectorAll('[data-chk]').forEach(b => b.onclick = () => b.dataset.asg ? toggleAsg(b.dataset.asg, b.dataset.occ, !b.classList.contains('on')) : toggleDone(b.dataset.chk, b.dataset.occ, !b.classList.contains('on')));
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => delInbox(b.dataset.del));
  if (params.get('add') && !render.focused) { render.focused = true; setTimeout(() => $('#adT').focus(), 200); }
}
function rowHtml(i) {
  return `<div class="row ${i.done ? 'done' : ''}"><button class="chk ${i.done ? 'on' : ''}" data-chk="${i.t.id}" data-occ="${esc(i.occ)}" data-asg="${i.asg || ''}" aria-label="完成"></button>
    <div class="tx"><span class="nm">${esc(i.t.name)}</span>${i.from ? `<small class="asg">👤 ${esc(i.from)} 指派</small>` : ''}${i.overdue ? '<small class="late">已逾時</small>' : i.label ? `<small>${esc(i.label)}</small>` : ''}</div></div>`;
}

// ───── 📦 庫存（拿著手機盤點）─────
const mySites = () => [...new Set([me.site || '林口', ...(me.sites || [])])];
const SITES_ALL = ['林口', '崇光', '青山', '成功', '蘆洲', '新埔'];
const stkSites = () => me.role === 'admin' ? [...new Set([me.site || '林口', ...SITES_ALL])] : mySites();
const mdS = s => { const [, m, d] = String(s).split('-'); return m ? `${+m}/${+d}` : ''; };
const mdhm = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
let CATCFG = null, unsubCat = null;
function watchStock() {
  if (unsubStk) { unsubStk(); unsubStk = null; }
  if (!unsubCat) unsubCat = onSnapshot(doc(db, 'meta', 'stockcats'), d => { CATCFG = d.exists() ? d.data() : null; if (PAGE === 'stock') render(); }, () => {});
  const col = collection(db, 'stock'), plain = d => ({ id: d.id, ...d.data() });
  const done = list => { STK = list; for (const u of UNDO) if (!u.after) { const it = list.find(q => q.id === u.id); if (it) u.after = usig(it); } autoPlans(list); if (PAGE === 'stock') render(); };
  if (me.role === 'admin') { unsubStk = onSnapshot(col, s => done(s.docs.map(plain)), () => {}); return; }
  const vs = mySites(), parts = {};
  const us = vs.map(v => onSnapshot(query(col, where('site', '==', v)), s => { parts[v] = s.docs.map(plain); if (vs.every(x => parts[x])) done(vs.flatMap(x => parts[x])); }, () => {}));
  unsubStk = () => us.forEach(u => u());
}
const planTried = new Set();
function autoPlans(list) {
  const td = d2s(today());
  for (const it of list || []) {
    if (it.deleted || !SL.duePlans(it, td).length) continue;
    const k = it.id + '|' + td + '|' + (it.plans || []).map(p => p.id).join(','); if (planTried.has(k)) continue; planTried.add(k);
    stockOp(it.id, 'applyPlans', {}, true);
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && STK) autoPlans(STK); });
/** 改庫存都走這裡：同一個交易裡順便寫一筆異動紀錄（stocklog，留 14 天） */
async function stockOp(id, op, a, quiet) {
  try {
    await runTransaction(db, async tx => {
      const ref = doc(db, 'stock', id), cur = await tx.get(ref); if (!cur.exists()) throw new Error('這個品項已經不在了');
      const c = cur.data(), up = SL.applyOp(c, op, a, me.name || '', d2s(today())); if (!up) return;
      const { _log, ...rest } = up;
      tx.update(ref, c.hist ? { ...rest, hist: deleteField() } : rest);
      if (_log) tx.set(doc(collection(db, 'stocklog')), { ..._log, item: id, site: c.site || '', name: c.name || '', unit: rest.unit != null ? rest.unit : (c.unit || '') });
    });
    return true;
  } catch (e) { if (!quiet) toast('沒存到：' + (e.code || e.message), true); return false; }
}
/** 改完跳「復原」：放回改之前的批次、單位、預扣 */
const snap = it => ({ batches: JSON.parse(JSON.stringify(it.batches || [])), unit: it.unit || '', packs: SL.packsOf(it), plans: JSON.parse(JSON.stringify(it.plans || [])) });
/* ── 包裝（例如 1 箱 = 12 罐）：數量用最小單位存；看的人自己選用哪一層顯示（記在這支手機）；輸入時每一層一格 ── */
const hasPk = it => SL.packsOf(it).length > 0;
const lvOf = it => { let n = 0; try { n = +(localStorage.getItem('stkLv|' + it.id) || 0); } catch (e) {} return Math.min(Math.max(0, n), SL.levels(it).length - 1); };
const setLv = (it, n) => { try { localStorage.setItem('stkLv|' + it.id, String(n)); } catch (e) {} };
const fq = (it, q) => SL.fmtQty(it, q, lvOf(it));
const fqH = (it, q) => { const ps = SL.split(it, q, lvOf(it)), nz = ps.filter(p => p.n > 0); return (nz.length ? nz : [ps[0]]).map(p => `${p.n}<small>${esc(p.u)}</small>`).join(' '); };
const normU = v => SL.normUnit(v, STK.filter(x => !x.deleted).flatMap(x => SL.levels(x).map(l => l.u)).filter(Boolean));
const unitDL = () => `<datalist id="unitDL">${SL.unitList(STK.filter(x => !x.deleted)).map(u => `<option value="${esc(u)}">`).join('')}</datalist>`;
function qtyIn(id, it, val, ph) { const L = SL.levels(it), ps = val == null || val === '' ? null : SL.split(it, val, 0);
  if (L.length === 1) return `<input id="${id}" type="number" inputmode="decimal" value="${val == null ? '' : val}" placeholder="${ph || ''}">`;
  return `<span class="qin" id="${id}">${L.map((l, i) => `<label><input type="number" inputmode="decimal" data-qi="${i}" value="${ps && ps[i].n ? ps[i].n : ''}" placeholder="0"><i>${esc(l.u)}</i></label>`).join('')}<em class="qsum"></em></span>`; }
function qtyVal(id, it) { const box = $('#' + id); if (!box) return null;
  const v = box.matches('input') ? [box.value.trim()] : [...box.querySelectorAll('[data-qi]')].map(x => x.value.trim());
  if (v.every(x => x === '')) return null; if (v.some(x => x !== '' && (isNaN(+x) || +x < 0))) return NaN; return SL.fromParts(it, v); }
function qtyLive(id, it) { const box = $('#' + id); if (!box || box.matches('input')) return; const sm = box.querySelector('.qsum');
  const up = () => { const v = qtyVal(id, it); sm.textContent = v == null || isNaN(v) ? '' : `＝ ${SL.fmtQty(it, v)}（共 ${v} ${it.unit || ''}）`; }; box.addEventListener('input', up); up(); }
/* 復原：一步一步往回（改了 A、B、C → 按一次回 C，再按一次回 B…），最多記 30 步 */
const UNDO = [];
const usig = it => JSON.stringify([it.batches || [], it.unit || '', SL.packsOf(it), it.plans || []]);
function undoToast(msg, it, prev, what) { UNDO.push({ id: it.id, name: it.name, prev, what, after: null }); if (UNDO.length > 30) UNDO.shift(); toast(msg, false, undoLast); if (PAGE === 'stock' && !$('#sheet').classList.contains('on')) render(); }
async function undoLast() {
  if (needUnlock()) return;
  const u = UNDO[UNDO.length - 1]; if (!u) return toast('沒有可以復原的了');
  const it = (STK || []).find(x => x.id === u.id);
  if (!it || it.deleted) { UNDO.pop(); render(); return toast(`「${u.name}」已經不在了，這一步不能復原`, true); }
  if (u.after && usig(it) !== u.after) { UNDO.pop(); render(); return toast(`「${u.name}」後來被別人改過，這一步不能復原`, true); }
  if (await stockOp(u.id, 'restore', { prev: u.prev, what: u.what })) { UNDO.pop(); render(); toast(`復原了：${u.name}（${u.what}）${UNDO.length ? `・還可以再復原 ${UNDO.length} 步` : ''}`, false, UNDO.length ? undoLast : null); }
}
/* 🔒 預設鎖住：要改庫存先按「開始盤點」，10 分鐘沒動作自動鎖回去（手滑點到不會改） */
const LOCK = { until: 0 };
const unlocked = () => Date.now() < LOCK.until;
const touchLock = () => { if (unlocked()) LOCK.until = Date.now() + 10 * 60 * 1000; };
function needUnlock() { if (unlocked()) { touchLock(); return false; } toast('🔒 先按上面的「開始盤點」才能改'); const b = $('#lkGo'); if (b) { b.classList.add('pulse'); setTimeout(() => b.classList.remove('pulse'), 900); } return true; }
setInterval(() => { if (LOCK.until && !unlocked()) { LOCK.until = 0; if (PAGE === 'stock') { render(); toast('🔒 10 分鐘沒動作，鎖回去了'); } } }, 20000);
/** 大幅變動（改成 0、或變超過一半）多問一次 */
const sureBig = (it, to) => !SL.bigChange(SL.total(it), to) || confirm(`${it.name} 要從 ${fq(it, SL.total(it))} 改成 ${fq(it, to)}？\n變動比較大，確定嗎？`);
function renderStock() {
  if (!SK.site || !stkSites().includes(SK.site)) SK.site = me.site || stkSites()[0];
  // 🥬 食材／🧽 資材：營養師平常看食材、總務看資材，按「顯示全部」可以切換
  const mine = SL.kindsFor(me), showAll = mine.length > 1 || localStorage.getItem('stkAll') === '1';
  if (!SK.kind || !(showAll || mine.includes(SK.kind))) SK.kind = mine[0];
  const ZS = SK.kind === 'supply' ? SL.ZONES_SUPPLY : SL.ZONES;
  if (!ZS.some(z => z[0] === SK.zone)) SK.zone = ZS[0][0];
  const all = (STK || []).filter(x => !x.deleted && x.site === SK.site && SL.kindOf(x) === SK.kind);
  const q = SK.q.trim().toLowerCase(), td = d2s(today());
  // 小類：複選篩選（記在這支手機），沒了（0）的放最下面
  const cats = SL.catsOf(CATCFG, SK.zone), zoneItems = all.filter(x => x.zone === SK.zone);
  const hasNone = zoneItems.some(x => !SL.itemCats(x).some(c => cats.includes(c))), allCats = [...cats, ...(hasNone ? ['未分類'] : [])];
  const selKey = 'stkCat|' + SK.zone; let sel = null; try { sel = JSON.parse(localStorage.getItem(selKey) || 'null'); } catch (e) {}
  const list = SL.sortStock(zoneItems.filter(x => (!cats.length || SL.catHit(x, cats, sel)) && (!q || [x.name, x.spec, ...SL.itemCats(x)].join(' ').toLowerCase().includes(q))), cats);
  const warnN = all.filter(x => { const w = SL.expWarn(x, td); return w && w.left <= 7; }).length;
  $('#app').innerHTML = `
    <header><div><div class="date">${mdw(today())}</div><div class="hello">${SK.kind === 'supply' ? '🧽' : '📦'} ${esc(SK.site)}${SK.kind === 'supply' ? '資材' : '食材'}${warnN ? `<small class="late" style="font-size:.85rem;margin-left:8px">⚠ ${warnN} 項快到期</small>` : ''}</div></div>
      <button class="ghost" id="bMenu" aria-label="選單">⋯</button></header>
    ${navHtml()}
    ${stkSites().length > 1 ? `<div class="chips">${stkSites().map(x => `<button data-site="${x}" class="${x === SK.site ? 'on' : ''}">${x}</button>`).join('')}</div>` : ''}
    ${showAll ? `<nav class="seg"><button data-kind="food" class="${SK.kind === 'food' ? 'on' : ''}">🥬 食材</button><button data-kind="supply" class="${SK.kind === 'supply' ? 'on' : ''}">🧽 資材</button></nav>` : ''}
    <nav class="seg zones">${ZS.map(([z, l]) => `<button data-z="${z}" class="${SK.zone === z ? 'on' : ''} z-${z}">${l} <small>${all.filter(x => x.zone === z).length}</small></button>`).join('')}</nav>
    ${cats.length ? `<div class="chips cats"><button id="ctAll" class="${!sel || sel.length === allCats.length ? 'on' : ''}">全選</button>${allCats.map(c => `<button data-ct="${esc(c)}" class="${sel && sel.includes(c) ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>` : ''}
    <input class="srch" id="skQ" placeholder="🔍 找品項" value="${esc(SK.q)}">
    <div class="lockbar ${unlocked() ? 'on' : ''}">${unlocked() ? '🔓 盤點中（10 分鐘沒動作會自動鎖回）' : '🔒 只能看，要改先按'}<span>${UNDO.length ? `<button class="ghost sm" id="unGo">↶ 復原（${UNDO.length}）</button> ` : ''}<button class="ghost sm" id="lkGo">${unlocked() ? '鎖住' : '🔓 開始盤點'}</button></span></div>
    ${STK === null ? '<p class="muted pad">讀取中…</p>' : list.length ? list.map(stkRow).join('') : `<p class="muted pad">${q ? '找不到' : '這裡還沒有品項'}</p>`}
    <button class="pri big" id="skNew">＋ 新增品項</button>
    <p class="muted pad foot">「－」會先扣最早進貨的那批・點數字可以直接改・點品名看每一批和效期${mine.length > 1 ? '' : `<br><button class="ghost sm" id="skAll">${showAll ? `只看${mine[0] === 'supply' ? '資材' : '食材'}` : '顯示全部（食材和資材）'}</button>`}</p>`;
  bindNav(); $('#bMenu').onclick = menu;
  document.querySelectorAll('[data-site]').forEach(b => b.onclick = () => { SK.site = b.dataset.site; render(); });
  document.querySelectorAll('[data-z]').forEach(b => b.onclick = () => { SK.zone = b.dataset.z; render(); });
  document.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { SK.kind = b.dataset.kind; SK.zone = ''; render(); });
  const ska = $('#skAll'); if (ska) ska.onclick = () => { localStorage.setItem('stkAll', showAll ? '0' : '1'); SK.kind = ''; render(); };
  // 搜尋：注音選字中不重畫（重畫會把選字打斷），停手一下才找
  const sq = $('#skQ'); let comp = false;
  const go = () => { const v = sq.value; if (v === SK.q) return; SK.q = v; const pos = sq.selectionStart; render(); const i = $('#skQ'); i.focus(); i.setSelectionRange(pos, pos); };
  sq.addEventListener('compositionstart', () => { comp = true; });
  sq.addEventListener('compositionend', () => { comp = false; clearTimeout(SK.t); SK.t = setTimeout(go, 60); });
  sq.oninput = e => { if (comp || e.isComposing) return; clearTimeout(SK.t); SK.t = setTimeout(go, 200); };
  $('#lkGo').onclick = () => { LOCK.until = unlocked() ? 0 : Date.now() + 10 * 60 * 1000; render(); };
  const ug = $('#unGo'); if (ug) ug.onclick = undoLast;
  const saveSel = v => { if (v && v.length === allCats.length) v = null; localStorage.setItem(selKey, JSON.stringify(v)); render(); };
  const ca = $('#ctAll'); if (ca) ca.onclick = () => saveSel(null);
  // 全部的時候點一個 → 只看那一個；之後再點別的 → 加進來／拿掉
  document.querySelectorAll('[data-ct]').forEach(b => b.onclick = () => { const c = b.dataset.ct;
    if (!sel) return saveSel([c]); const cur = sel.slice(), i = cur.indexOf(c); i < 0 ? cur.push(c) : cur.splice(i, 1); saveSel(cur.length ? cur : null); });
  document.querySelectorAll('[data-sd]').forEach(b => b.onclick = async () => { const it = STK.find(x => x.id === b.dataset.id);
    if (needUnlock()) return;
    const d = +b.dataset.sd, t = SL.total(it); if (d < 0 && t <= 0) return toast('已經是 0 了');
    if (!sureBig(it, Math.max(0, t + d))) return;
    const prev = snap(it); if (navigator.vibrate) navigator.vibrate(12);
    if (await stockOp(it.id, 'adjust', { delta: d })) undoToast(`${it.name} ${d > 0 ? '+1' : '−1'} ${it.unit || ''}`, it, prev, '加減'); });
  document.querySelectorAll('[data-sq]').forEach(b => b.onclick = () => { const it = STK.find(x => x.id === b.dataset.sq);
    if (needUnlock()) return;
    if (hasPk(it)) return stockSheet(it, true);   // 有包裝的：打開來，每一層一格盤點
    const v = prompt(`${it.name} 現在有多少${it.unit || ''}？（盤點）`, SL.total(it)); if (v === null || v.trim() === '' || isNaN(+v)) return;
    if (+v < 0) return toast('數量不能是負的', true);
    if (!sureBig(it, +v)) return;
    const prev = snap(it); stockOp(it.id, 'set', { n: +v }).then(ok => ok && undoToast(`${it.name} 改成 ${fq(it, +v)}`, it, prev, '盤點')); });
  document.querySelectorAll('[data-so]').forEach(b => b.onclick = () => stockSheet(STK.find(x => x.id === b.dataset.so)));
  document.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => { const it = STK.find(x => x.id === b.dataset.ph); if (it) viewImgs(it.imgs, 0); });
  $('#skNew').onclick = () => { if (!needUnlock()) stockNew(); };
}
const CAT_COL = ['#C0504D', '#E08A2E', '#C9A227', '#6A9B3E', '#2E8B7A', '#3A78B5', '#6C5BB5', '#B0559A', '#8A6E4B', '#7A7A7A'];
const colOfCat = (z, c) => { const i = SL.catsOf(CATCFG, z).indexOf(c); return i < 0 ? '#999' : CAT_COL[i % CAT_COL.length]; };
const catTags = it => SL.itemCats(it).filter(c => SL.catsOf(CATCFG, it.zone).includes(c)).map(c => `<i class="ctag" style="--c:${colOfCat(it.zone, c)}">${esc(c)}</i>`).join('');
// ───── 📷 品項照片（跟電腦版存在同一個地方：縮圖 noteimg、大圖 noteimgfull）─────
const IMG = new Map(), FULL = new Map(), IMGW = new Set();
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';
async function imgGet(id, full) {
  const M = full ? FULL : IMG; if (M.has(id)) return M.get(id);
  const x = await getDoc(doc(db, full ? 'noteimgfull' : 'noteimg', id)); const v = x.exists() ? (full ? x.data().d : x.data().t) : ''; if (v) M.set(id, v); return v;
}
function needImg(id) {   // 縮圖：有就回傳，沒有就去拿，拿到自動換上
  if (IMG.has(id)) return IMG.get(id); if (IMGW.has(id)) return '';
  IMGW.add(id); imgGet(id, false).then(v => { if (v) document.querySelectorAll(`img[data-img="${id}"]`).forEach(i => i.src = v); }).catch(() => {}).finally(() => IMGW.delete(id));
  return '';
}
function viewImgs(ids, at) { window.PhotoView.open((ids || []).map(i => ({ src: FULL.get(i) || IMG.get(i) || '', full: () => imgGet(i, true).then(v => v || IMG.get(i) || '') })), at || 0); }
function shrink(file, max, maxLen, q0) {
  return new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image();
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('這不是圖片，或手機的格式讀不到')); };
    im.onload = () => { URL.revokeObjectURL(u); const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      let q = q0, d = c.toDataURL('image/jpeg', q); while (d.length > maxLen && q > .3) { q -= .1; d = c.toDataURL('image/jpeg', q); } res(d); };
    im.src = u; });
}
async function imgPut(site, t, d) {
  const id = doc(collection(db, 'noteimg')).id;
  await setDoc(doc(db, 'noteimg', id), { scope: site, t, owner: me.uid, b: t.length });
  await setDoc(doc(db, 'noteimgfull', id), { scope: site, d, owner: me.uid, b: d.length });
  IMG.set(id, t); FULL.set(id, d); return id;
}
const imgDel = id => Promise.all(['noteimg', 'noteimgfull'].map(c => deleteDoc(doc(db, c, id)).catch(() => {})));
const phThumb = it => (it.imgs || []).length ? `<button class="sph" data-ph="${it.id}" aria-label="看照片"><img data-img="${it.imgs[0]}" src="${needImg(it.imgs[0]) || BLANK}" alt="">${it.imgs.length > 1 ? `<i>${it.imgs.length}</i>` : ''}</button>` : '';

function stkRow(it) {
  const t = SL.total(it), w = SL.expWarn(it, d2s(today()));
  return `<div class="row stk z-${it.zone} ${t <= 0 ? 'zero' : ''}">${phThumb(it)}<div class="tx" data-so="${it.id}"><span class="nm">${catTags(it)}<b>${esc(it.name)}</b> <small style="display:inline">${esc(it.spec || '')}</small></span>
      ${w ? `<small class="${w.left <= 0 ? 'late' : 'amb'}">⚠ ${mdS(w.b.exp)} ${w.expired ? '已過期' : w.today ? '今天到期' : '到期'} ${esc(fq(it, w.b.qty))}</small>` : `<small>${mdhm(it.updated)} 更新</small>`}
      ${(e => e ? `<small style="color:${e.need ? '#B23A1C' : '#3A6A3A'}">📉 估計剩 ${esc(fq(it, e.est))}${e.left !== Infinity ? `・${e.left} 天` : ''}${it.ordered ? '・🛒 已叫貨' : e.need ? '・該叫貨了' : ''}</small>` : '')(SL.stockEst(it, d2s(today()), (CATCFG || {}).off))}
      ${(pl => pl ? `<small style="color:${pl.after < 0 ? '#B23A1C' : '#3A5A8C'}">⏳ ${mdS(pl.first.date)} 預計 -${esc(fq(it, pl.first.qty))}${pl.first.note ? ' ' + esc(pl.first.note) : ''}${pl.n > 1 ? `（共 ${pl.n} 筆）` : ''}</small>` : '')(SL.planLine(it))}</div>
    <button class="qb" data-sd="-1" data-id="${it.id}">－</button><button class="qn ${t <= 0 ? 'zero' : ''} ${hasPk(it) ? 'pk' : ''}" data-sq="${it.id}">${fqH(it, t)}</button><button class="qb" data-sd="1" data-id="${it.id}">＋</button></div>`;
}
function sheetPhotos(it) {
  const box = $('#phG'); if (!box) return;
  const ids = (it.imgs || []).slice(), up = [];
  const draw = () => { box.innerHTML = ids.map((i, j) => `<div class="g" data-pv="${j}"><img data-img="${i}" src="${IMG.get(i) || needImg(i) || BLANK}" alt="">${unlocked() ? `<span class="rm" data-prm="${esc(i)}">✕</span>` : ''}</div>`).join('')
      + up.map(x => `<div class="g up"><img src="${x}" alt=""></div>`).join('');
    box.querySelectorAll('[data-pv]').forEach(g => g.onclick = e => { if (e.target.closest('[data-prm]')) return; viewImgs(ids, +g.dataset.pv); });
    box.querySelectorAll('[data-prm]').forEach(b => b.onclick = async e => { e.stopPropagation(); if (needUnlock()) return; if (!confirm('把這張照片拿掉？')) return;
      const id = b.dataset.prm; if (await stockOp(it.id, 'imgs', { imgs: ids.filter(x => x !== id) })) { ids.splice(ids.indexOf(id), 1); draw(); imgDel(id); toast('拿掉了'); } }); };
  const add = async files => {
    const fs = [...(files || [])]; if (!fs.length) return; if (needUnlock()) return;
    if (ids.length + up.length + fs.length > SL.IMG_MAX) return toast(`每個品項最多 ${SL.IMG_MAX} 張照片`);
    for (const f of fs) {
      let t, d; try { t = await shrink(f, 360, 40000, .7); d = await shrink(f, 1280, 260000, .78); } catch (err) { toast(err.message); continue; }
      up.push(t); draw();
      try { const id = await imgPut(it.site, t, d); if (await stockOp(it.id, 'imgs', { imgs: [...ids, id] })) ids.push(id); else imgDel(id); }
      catch (err) { toast('照片沒傳上去：' + (err.message || err)); }
      up.splice(up.indexOf(t), 1); draw();
    }
    toast('照片加好了'); render();
  };
  draw();
  for (const k of ['phCam', 'phLib']) { const inp = $('#' + k); inp.onchange = e => { add(e.target.files); e.target.value = ''; };
    inp.parentElement.onclick = e => { if (e.target === inp) return; if (needUnlock()) e.preventDefault(); }; }   // 用 label 本身打開相機（iPhone 比較穩），沒解鎖就擋下來
}
function stockSheet(it, focusRecount) {
  if (!it) return;
  const m = $('#sheet'), td = d2s(today());
  const bs = (it.batches || []).slice().sort((a, b) => (a.in || '').localeCompare(b.in || ''));
  const locked = !unlocked();
  m.innerHTML = `<div class="sheet-in ${locked ? 'locked' : ''}">
    <h3 style="margin:4px 0 0">${catTags(it)}${esc(it.name)} <small class="muted">${esc(it.spec || '')}</small></h3>
    ${locked ? `<div class="lockbar">🔒 只能看，要改先按<button class="ghost sm unl" id="shUnl">🔓 開始盤點</button></div>` : ''}
    <div class="ptot"><span class="pq">${fqH(it, SL.total(it))}</span>${hasPk(it) ? `<span class="lvs">${SL.levels(it).map((l, i) => `<button type="button" data-plv="${i}" class="${lvOf(it) === i ? 'on' : ''}">${esc(l.u)}</button>`).join('')}</span>` : ''}</div>
    ${hasPk(it) ? `<div class="muted" style="font-size:.8rem">${esc(SL.packText(it))}，共 ${SL.total(it)} ${esc(it.unit || '')}</div>` : ''}
    ${(e => e ? `<div class="useest ${e.need ? 'neg' : ''}">📉 照用量估計大約剩 <b>${esc(fq(it, e.est))}</b>${e.left !== Infinity ? `，還能用 ${e.left} 個上班日（約 ${mdS(e.out)} 用完）` : ''}<br><small>${esc(SL.useText(it))}；剩 ${esc(fq(it, e.warn))} 時提醒叫貨</small></div>` : '')(SL.stockEst(it, td, (CATCFG || {}).off))}
    ${it.ordered ? `<p class="muted" style="margin:4px 0">🛒 ${esc(it.ordered.by || '')} ${mdS(String(it.ordered.at).slice(0, 10))} 已經叫貨了（進貨後自動清掉）</p>` : ''}
    ${SL.useOf(it) ? `<button class="ghost sm ${(it.watch || []).some(w => w.u === me.uid) ? 'on' : ''}" id="shW8" style="margin:2px 0 6px">${(it.watch || []).some(w => w.u === me.uid) ? '🔔 你會收到叫貨提醒（按一下取消）' : '🔕 需要叫貨提醒嗎？（提醒會跳在電腦版）'}</button>` : ''}
    <div class="muted" style="font-size:.85rem;margin-top:6px">📷 照片 <small>（讓大家一看就知道是哪個東西；最多 ${SL.IMG_MAX} 張）</small></div>
    <div class="phg" id="phG"></div>
    <div class="phb"><label class="ghost sm phbtn">📷 拍照<input type="file" id="phCam" accept="image/*" capture="environment" hidden></label><label class="ghost sm phbtn">🖼 從相簿選<input type="file" id="phLib" accept="image/*" multiple hidden></label></div>
    <div class="muted" style="font-size:.85rem">每一批（用掉時先扣最上面的）</div>
    ${bs.length ? bs.map(b => { const l = b.exp ? SL.daysLeft(b.exp, td) : null;
      return `<div class="row" style="background:#fff;margin:0"><div class="tx"><span class="nm">${mdS(b.in)} 進貨 ${esc(fq(it, b.qty))}</span>
        <small class="${l != null && l <= 0 ? 'late' : l != null && l <= 7 ? 'amb' : ''}">${b.exp ? `效期 ${mdS(b.exp)}・${l < 0 ? `已過期 ${-l} 天` : l === 0 ? '今天到期' : `還有 ${l} 天`}` : '沒填效期'}</small></div>
        <button class="ghost sm" data-used="${b.id}">用完了</button></div>`; }).join('') : '<p class="muted">目前沒有庫存</p>'}
    ${hasPk(it) ? `<div class="muted" style="font-size:.85rem;margin-top:8px" id="rcH">🔢 盤點（直接改成現在實際有多少，填哪一格都可以）</div>
    <div class="form3" style="grid-template-columns:1fr"><label>現在有${qtyIn('rcQ', it, SL.total(it))}</label></div>
    <p class="muted" style="font-size:.75rem;margin:2px 0">要改單位或包裝，請在電腦版的白板改</p>` : `<div class="muted" style="font-size:.85rem;margin-top:8px" id="rcH">🔢 盤點（直接改成現在實際有多少，可以順便換單位）</div>
    <div class="form3" style="grid-template-columns:1fr 1fr"><label>現在有<input id="rcQ" type="number" inputmode="decimal" value="${SL.total(it)}"></label><label>單位<input id="rcU" list="unitDL" value="${esc(it.unit || '')}" placeholder="箱、盒、K、顆"></label></div>${unitDL()}`}
    <button class="pri big" id="rcGo">更新</button>
    <div class="muted" style="font-size:.85rem;margin-top:12px">＋ 進貨</div>
    <div class="form3"><label>數量${qtyIn('siQ', it, null, '3')}</label><label>進貨日<input id="siI" type="date" value="${td}"></label><label>效期（可不填）<input id="siE" type="date"></label></div>
    <button class="pri big" id="siGo">進貨</button>
    <div class="muted" style="font-size:.85rem;margin-top:12px">⏳ 預計扣除（到那天自動從最早那批扣）</div>
    ${SL.planSort(it.plans).map(p => `<div class="row" style="background:#fff;margin:0"><div class="tx"><span class="nm">${mdS(p.date)} 扣 ${esc(fq(it, p.qty))}</span><small>${esc(p.note || '')}${p.by ? `・${esc(p.by)}` : ''}</small></div>
      <button class="ghost sm" data-unplan="${p.id}">取消</button></div>`).join('') || '<p class="muted" style="margin:4px 0">還沒有</p>'}
    ${(pl => pl ? `<p class="muted" style="margin:4px 0;${pl.after < 0 ? 'color:#B23A1C' : ''}">全部扣完會剩 ${esc(fq(it, pl.after))}${pl.after < 0 ? '（不夠扣）' : ''}</p>` : '')(SL.planLine(it))}
    <div class="form3"><label>哪一天<input id="spD" type="date" value="${d2s(new Date(today().getTime() + 864e5))}" min="${td}"></label><label>扣多少${qtyIn('spQ', it, null, '1')}</label><label>原因<input id="spN" placeholder="可不填"></label></div>
    <button class="pri big" id="spGo">＋ 預計扣除</button>
    ${(it.plog || []).length ? `<p class="muted" style="font-size:.8rem">已自動扣過：${it.plog.slice(0, 5).map(l => `${mdS(l.date)} -${esc(fq(it, l.took))}${l.note ? ' ' + esc(l.note) : ''}`).join('・')}</p>` : ''}
    <details id="shLog" style="margin-top:10px"><summary class="muted" style="font-size:.85rem">📜 異動紀錄（最近 14 天，誰在什麼時候改了什麼）</summary><div id="shLogB"><p class="muted">讀取中…</p></div></details>
    <button class="item muted" id="siX" style="margin-top:6px">關閉</button></div>`;
  m.classList.add('on');
  m.onclick = e => { if (e.target === m) m.classList.remove('on'); };
  $('#siX').onclick = () => m.classList.remove('on');
  const w8 = $('#shW8'); if (w8) w8.onclick = async () => { const on = !(it.watch || []).some(w => w.u === me.uid);
    if (await stockOp(it.id, 'watch', { uid: me.uid, name: me.name || '', on })) { toast(on ? '🔔 快沒了會在電腦版提醒你叫貨' : '🔕 不會再提醒你這個品項'); m.classList.remove('on'); } };
  m.querySelectorAll('[data-plv]').forEach(b => b.onclick = () => { setLv(it, +b.dataset.plv); render(); stockSheet(it); });
  ['rcQ', 'siQ', 'spQ'].forEach(id => qtyLive(id, it));
  sheetPhotos(it);
  if (focusRecount) setTimeout(() => { const h = $('#rcH'); if (h) h.scrollIntoView({ block: 'start' }); }, 50);
  const su = $('#shUnl'); if (su) su.onclick = () => { LOCK.until = Date.now() + 10 * 60 * 1000; render(); stockSheet(STK.find(x => x.id === it.id) || it); };
  $('#shLog').ontoggle = async () => { if (!$('#shLog').open || $('#shLog').dataset.ok) return; $('#shLog').dataset.ok = '1';
    try { const qs = await getDocs(query(collection(db, 'stocklog'), where('item', '==', it.id), where('site', '==', it.site)));
      const ls = qs.docs.map(d => d.data()).sort((a, b) => (b.at || '').localeCompare(a.at || ''));
      $('#shLogB').innerHTML = ls.length ? ls.map(h => `<p class="muted" style="font-size:.8rem;margin:4px 0">${mdhm(h.at)}・${esc(h.by || '')}・${esc(h.what)}${h.note ? '・' + esc(h.note) : ''}${h.from === h.to || h.op === 'packs' ? '' : `（${esc(fq(it, h.from))} → ${esc(fq(it, h.to))}）`}</p>`).join('') : '<p class="muted">最近 14 天沒有異動</p>';
    } catch (e) { $('#shLogB').innerHTML = `<p class="muted">讀不到：${esc(e.code || e.message)}</p>`; } };
  m.querySelectorAll('[data-used]').forEach(b => b.onclick = async () => {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '確定？'; return; }
    const prev = snap(it); if (await stockOp(it.id, 'used', { bid: b.dataset.used })) { undoToast('那批清掉了', it, prev, '整批用完'); m.classList.remove('on'); } });
  m.querySelectorAll('[data-unplan]').forEach(b => b.onclick = async () => { if (await stockOp(it.id, 'unplan', { pid: b.dataset.unplan })) { toast('取消了'); m.classList.remove('on'); } });
  $('#spGo').onclick = async () => {
    const q = qtyVal('spQ', it), d = $('#spD').value; if (!d) return toast('請選哪一天', true); if (isNaN(q)) return toast('數字不對', true); if (!(q > 0)) return toast('請填要扣多少', true);
    if (d < td) return toast('不能選過去的日子', true);
    const after = SL.planLine({ ...it, plans: [...(it.plans || []), { id: 'x', date: d, qty: q }] }).after;
    if (after < 0 && !confirm(`${it.name} 現在 ${fq(it, SL.total(it))}，全部預扣加起來會不夠 ${fq(it, -after)}。\n還是要加這筆預扣嗎？（到時候會提醒大家）`)) return;
    if (await stockOp(it.id, 'plan', { p: { date: d, qty: q, note: $('#spN').value.trim() } })) { toast(`${mdS(d)} 會自動扣 ${fq(it, q)}`); m.classList.remove('on'); if (d === td) stockOp(it.id, 'applyPlans', {}, true); }
  };
  $('#rcGo').onclick = async () => {
    if (hasPk(it)) { const n = qtyVal('rcQ', it); if (n == null || isNaN(n)) return toast('請填現在有多少', true);
      if (n === SL.total(it)) return toast('數量沒變');
      if (!sureBig(it, n)) return;
      const prev = snap(it); if (await stockOp(it.id, 'set', { n })) { undoToast(`改好了：${fq(it, n)}`, it, prev, '盤點'); m.classList.remove('on'); } return; }
    const raw = $('#rcQ').value.trim(), n = +raw, u = normU($('#rcU').value);
    if (raw === '' || !(n >= 0)) return toast('請填現在有多少', true);
    if (n === SL.total(it) && u === (it.unit || '')) return toast('數量和單位都沒變');
    if (u !== (it.unit || '') && n === SL.total(it) && !confirmUnit()) return;
    if (n < 0) return toast('數量不能是負的', true);
    if (!sureBig(it, n)) return;
    const prev = snap(it); if (await stockOp(it.id, 'recount', { n, unit: u })) { undoToast(`改好了：${n}${u}`, it, prev, '盤點'); m.classList.remove('on'); }
  };
  // 只換單位、數量沒動時提醒一下（例如 2 箱 → 改成盒，數量通常也要跟著改）
  function confirmUnit() { const b = $('#rcGo'); if (b.dataset.sure === '1') return true; b.dataset.sure = '1'; b.textContent = '數量沒改，確定只換單位？再按一次'; return false; }
  $('#siGo').onclick = async () => {
    const q = qtyVal('siQ', it); if (isNaN(q)) return toast('數字不對', true); if (!(q > 0)) return toast('請填數量', true);
    const inD = $('#siI').value || td, exp = $('#siE').value || '';
    const prev = snap(it); if (await stockOp(it.id, 'add', { b: { in: inD, qty: q, exp } })) { undoToast(`進貨 ${fq(it, q)}`, it, prev, '進貨'); m.classList.remove('on'); }
  };
}
function stockNew() {
  const m = $('#sheet'), z = [...SL.ZONES, ...SL.ZONES_SUPPLY].find(x => x[0] === SK.zone)[1];
  m.innerHTML = `<div class="sheet-in"><h3 style="margin:4px 0">新增到「${esc(SK.site)}・${z}」</h3>
    <label class="fl">品名<input id="snN" placeholder="例如：凍番茄"></label>
    ${SL.catsOf(CATCFG, SK.zone).length ? `<div class="fl">小類（必填，可以選好幾個）<div class="pcats" id="snC">${SL.catsOf(CATCFG, SK.zone).map(c => `<button type="button" data-pc="${esc(c)}" style="--c:${colOfCat(SK.zone, c)}">${esc(c)}</button>`).join('')}</div></div>` : ''}
    <div class="form3" style="grid-template-columns:1fr 1fr"><label>規格（可不填）<input id="snS" placeholder="1kg/包"></label><label>單位<input id="snU" list="unitDL" placeholder="包、箱、K"></label></div>${unitDL()}
    <div class="form3" style="grid-template-columns:1fr 1fr"><label>現在數量<input id="snQ" type="number" inputmode="decimal" placeholder="3"></label><label>效期（可不填）<input id="snE" type="date"></label></div>
    <div id="snDup"></div>
    <button class="pri big" id="snGo">新增</button><button class="item muted" id="snX">取消</button></div>`;
  m.classList.add('on'); m.onclick = e => { if (e.target === m) m.classList.remove('on'); };
  $('#snX').onclick = () => m.classList.remove('on');
  document.querySelectorAll('#snC [data-pc]').forEach(b => b.onclick = () => b.classList.toggle('on'));
  $('#snGo').onclick = async () => {
    const n = $('#snN').value.trim(); if (!n) return toast('品名要寫', true);
    const d = SL.findDup(STK, { site: SK.site, name: n, spec: $('#snS').value }, null);
    if (d) {
      $('#snDup').innerHTML = `<div class="dupw">⚠ ${esc(d.site)}已經有「<b>${esc(d.name)}</b>${d.spec ? `（${esc(d.spec)}）` : '（沒填規格）'}」了${d.deleted ? '，在電腦版的垃圾桶裡' : `，現在 ${SL.total(d)} ${esc(d.unit || '')}`}。同一個東西請不要建兩個，不然庫存會對不起來。${d.deleted ? '' : '要進貨請打開那個品項。'}如果是不同規格，請把規格寫清楚。
        ${d.deleted ? '' : `<button class="ghost sm" id="dupGo" style="margin-top:6px">打開「${esc(d.name)}」</button>`}</div>`;
      const g = $('#dupGo'); if (g) g.onclick = () => { if (SL.kindOf(d) !== SK.kind) SK.kind = SL.kindOf(d); SK.zone = d.zone; render(); stockSheet(d); };
      return;
    }
    const cats = $('#snC') ? [...document.querySelectorAll('#snC [data-pc].on')].map(b => b.dataset.pc) : []; if ($('#snC') && !cats.length) return toast('請至少選一個小類', true);
    const q = +$('#snQ').value || 0, exp = $('#snE').value || '', now = new Date().toISOString();
    if (q < 0) return toast('數量不能是負的', true);
    const ords = (STK || []).filter(x => x.site === SK.site && x.zone === SK.zone).map(x => x.ord || 0);
    try {
      const unit = normU($('#snU').value);
      const r = await addDoc(collection(db, 'stock'), { name: n, spec: $('#snS').value.trim(), unit, zone: SK.zone, cats, cat: cats[0] || '', site: SK.site,
        batches: q > 0 ? [{ id: SL.bid(), in: d2s(today()), qty: q, exp }] : [], ord: (ords.length ? Math.max(...ords) : 0) + 1000, created: now, updated: now, deleted: false });
      setDoc(doc(collection(db, 'stocklog')), { at: now, by: me.name || '', op: 'new', what: '新增品項', from: 0, to: q, note: '', item: r.id, site: SK.site, name: n, unit }).catch(() => {});
      m.classList.remove('on'); toast(`新增了「${n}」`);
    } catch (e) { toast('沒存到：' + (e.code || e.message), true); }
  };
}

// ───── 寫入：用交易，跟電腦同步不打架 ─────
async function mutate(fn) {
  const ref = doc(db, 'userData', me.uid);
  await runTransaction(db, async tx => {
    const s = await tx.get(ref);
    const d = s.exists() ? s.data() : { tasks: [], done: {}, doneAt: {}, rev: 0 };
    fn(d);
    d.rev = (d.rev || 0) + 1; d.device = 'phone'; d.updatedAt = new Date().toISOString();
    tx.set(ref, d);
  });
}
/* 記一筆：直接變成臨時便利貼（電腦、手機都看得到，不用再到電腦確認） */
async function addInbox() {
  const t = $('#adT').value.trim(); if (!t) return;
  if (t === String.fromCharCode(66, 97, 99, 104, 49, 56, 48, 38918)) { $('#adT').value = ''; SEND.text = ''; return toast(`🎹 每日工作清單：黃杰的點子與設計、Claude（AI）製作，黃杰自費開發，免費給大家用 ❤　${SL.credit()}`); }
  const n = new Date(), ds = d2s(today());
  const task = { id: newId(), name: t.slice(0, 300), note: `${n.getMonth() + 1}/${n.getDate()} ${pad(n.getHours())}:${pad(n.getMinutes())} 從手機記的`, freq: 'once', date: ds, quick: true, days: [],
    monthday: 1, remind: '', created: ds, mtime: Date.now(), action: { mode: 'none', path: '', pattern: '', folder: '', filter: '*', askDate: false } };
  // 先清空（存檔時畫面會重畫，要連記住的草稿一起清，不然會被填回去）
  const keep = SEND.text; SEND.text = ''; $('#adT').value = ''; $('#adGo').disabled = true;
  try { await mutate(d => { d.tasks = [...(d.tasks || []), task]; }); toast('記好了，放在臨時便利貼'); }
  catch (e) { SEND.text = keep; const el = $('#adT'); if (el) el.value = keep; toast('沒存到：' + (e.code || e.message), true); }
  const b = $('#adGo'); if (b) b.disabled = false;
}
// 寄給誰的名單：登入後就先在背景準備；手機上有上次的名單就先用（馬上出來），同時跟雲端更新
let membersP = null;
const sortMembers = docs => { const order = ['林口', '崇光', '青山', '成功', '蘆洲', '新埔', '其他'];
  return docs.map(d => ({ uid: d.id, ...d.data() })).filter(m => m.active !== false)
    .sort((a, b) => order.indexOf(a.site) - order.indexOf(b.site) || String(a.name).localeCompare(String(b.name), 'zh-Hant')); };
async function loadMembers() {
  if (MEMBERS) return MEMBERS;
  if (!membersP) membersP = (async () => {
    const fresh = getDocs(collection(db, 'members')).then(qs => (MEMBERS = sortMembers(qs.docs))).finally(() => { membersP = null; });
    try { const c = await getDocsFromCache(collection(db, 'members')); if (c.size) { MEMBERS = sortMembers(c.docs); fresh.catch(() => {}); return MEMBERS; } } catch (e) {}
    return await fresh;
  })();
  return membersP;
}
async function pickPeople() {
  const m = $('#sheet');
  m.innerHTML = `<div class="sheet-in"><h3 style="margin:4px 0">要寄給誰？（可以複選）</h3><p class="muted pad">讀取中…</p></div>`; m.classList.add('on');
  let ms; try { ms = await loadMembers(); } catch (e) { m.innerHTML = `<div class="sheet-in"><p class="err">讀不到成員：${esc(e.code || e.message)}</p><button class="item" id="pkX">關閉</button></div>`; $('#pkX').onclick = () => m.classList.remove('on'); return; }
  const sel = new Set(SEND.to); let last = null;
  const draw = () => {
    m.innerHTML = `<div class="sheet-in"><h3 style="margin:4px 0">要寄給誰？（可以複選）</h3>
      ${ms.filter(x => x.uid !== me.uid).map(x => { const h = x.site !== last ? `<div class="muted" style="font-size:.8rem;margin-top:6px">${esc(x.site || '其他')}</div>` : ''; last = x.site;
        return h + `<button class="item pk ${sel.has(x.uid) ? 'on' : ''}" data-pk="${x.uid}">${sel.has(x.uid) ? '✓ ' : ''}${esc(x.name)}</button>`; }).join('')}
      <button class="pri big" id="pkOk">${sel.size ? `好，寄給 ${sel.size} 人` : '不寄給別人'}</button></div>`;
    last = null;
    m.querySelectorAll('[data-pk]').forEach(b => b.onclick = () => { const u = b.dataset.pk; sel.has(u) ? sel.delete(u) : sel.add(u); const st = m.querySelector('.sheet-in').scrollTop; draw(); m.querySelector('.sheet-in').scrollTop = st; });
    $('#pkOk').onclick = () => { SEND.to = [...sel]; SEND.names = Object.fromEntries(ms.map(x => [x.uid, x.name])); m.classList.remove('on'); render(); };
  };
  draw(); m.onclick = e => { if (e.target === m) m.classList.remove('on'); };
}
async function sendTo() {
  const text = ($('#adT').value || '').trim(); if (!text) return toast('要寫做什麼', true);
  const date = ($('#toD') && $('#toD').value) || d2s(today()), due = ($('#toDue') && $('#toDue').value) || '';
  const toNames = Object.fromEntries(SEND.to.map(u => [u, SEND.names[u] || '?']));
  $('#adGo').disabled = true;
  try {
    await addDoc(collection(db, 'assignments'), { from: me.uid, fromName: me.name || '', fromSite: me.site || '', to: SEND.to, toNames,
      task: { name: text, freq: 'once', date, days: [], due, remind: '', note: '', created: d2s(today()) },
      st: {}, created: new Date().toISOString(), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    toast(`已寄給 ${Object.values(toNames).join('、')}`);
    SEND.text = ''; SEND.to = []; SEND.date = ''; SEND.due = ''; render();
  } catch (e) { toast('沒寄出去：' + (e.code || e.message), true); $('#adGo').disabled = false; }
}
// 我寄給別人的：今天和之後的，看每個人做了沒
function sentHtml() {
  const td = d2s(today()), list = SENT.filter(a => a.task && a.task.freq === 'once' && a.task.date >= d2s(addDays(today(), -1)))
    .sort((a, b) => (a.task.date || '').localeCompare(b.task.date || ''));
  if (!list.length) return '';
  return `<h2>📤 寄給別人的（${list.length}）</h2>` + list.map(a => { const occ = a.task.date;
    const ppl = (a.to || []).map(u => { if (((a.st || {})[u] || {}).plan) return `<span class="pp ok">🔁 ${esc((a.toNames || {})[u] || '?')}</span>`; const ok = (((a.st || {})[u] || {})[occ] || {}).s === 'done', late = !ok && (occ < td || (occ === td && a.task.due && `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}` > a.task.due));
      return `<span class="pp ${ok ? 'ok' : late ? 'late' : ''}">${ok ? '✓' : late ? '⚠' : '⏳'} ${esc((a.toNames || {})[u] || '?')}</span>`; }).join('');
    return `<div class="row sent"><div class="tx"><span class="nm">${esc(a.task.name)}</span><small>${occ === td ? '今天' : mdw(s2d(occ))}${a.task.due ? `・${a.task.due} 前` : ''}</small><div class="ppl">${ppl}</div></div>
      <button class="ghost sm" data-unsend="${a.id}">收回</button></div>`; }).join('');
}
async function delInbox(id) {
  try { await mutate(d => { d.inbox = (d.inbox || []).filter(x => x.id !== id); d.deleted = { ...(d.deleted || {}), [id]: Date.now() }; }); }
  catch (e) { toast('撤回失敗', true); }
}
async function toggleDone(id, occ, on) {
  try {
    await mutate(d => {
      d.done = d.done || {}; d.doneAt = d.doneAt || {};
      const l = new Set(d.done[id] || []); on ? l.add(occ) : l.delete(occ); d.done[id] = [...l];
      if (on) d.doneAt[id + '|' + occ] = new Date().toISOString(); else delete d.doneAt[id + '|' + occ];
    });
    if (on) toast('完成！');
  } catch (e) { toast('沒存到：' + (e.code || e.message), true); }
}

async function toggleAsg(id, occ, on) {
  try {
    await updateDoc(doc(db, 'assignments', id), new FieldPath('st', me.uid, occ), on ? { s: 'done', at: new Date().toISOString() } : deleteField());
    if (on) toast('完成！指派的人會收到通知');
  } catch (e) { toast('沒存到：' + (e.code || e.message), true); }
}
function menu() {
  const m = $('#sheet');
  m.innerHTML = `<div class="sheet-in">
    <button class="item" id="mHelp">📲 加到主畫面／做成小工具</button>
    <button class="item" id="mOut">登出</button>
    <button class="item muted" id="mX">關閉</button></div>`;
  m.classList.add('on');
  $('#mX').onclick = () => m.classList.remove('on');
  $('#mOut').onclick = async () => { m.classList.remove('on'); if (unsub) unsub(); await signOut(auth); };
  $('#mHelp').onclick = () => { m.classList.remove('on'); help(); };
  m.onclick = e => { if (e.target === m) m.classList.remove('on'); };
}
function help() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const m = $('#sheet');
  m.innerHTML = `<div class="sheet-in help">
    <h3>把清單放到手機主畫面</h3>
    ${ios ? `<ol><li>用 <b>Safari</b> 打開這一頁</li><li>按下面中間的「分享」<span class="ic">⬆</span></li><li>往下滑，按「<b>加入主畫面</b>」→「新增」</li></ol>
    <h3>做成主畫面的小工具按鈕（可選）</h3>
    <ol><li>打開 iPhone 內建的「<b>捷徑</b>」App，按右上角「＋」</li><li>搜尋「<b>打開 URL</b>」加進去，網址貼上：<br><code>${esc(location.origin + location.pathname)}?add=1</code></li><li>把捷徑命名為「記一筆」，按完成</li><li>回到主畫面長按空白處 → 左上「＋」→ 選「<b>捷徑</b>」小工具 → 選「記一筆」</li></ol>
    <p class="muted">之後按主畫面的小工具，就直接跳到「記一筆」。</p>`
    : `<ol><li>用 <b>Chrome</b> 打開這一頁</li><li>按右上角「⋮」</li><li>按「<b>加到主畫面</b>」或「<b>安裝應用程式</b>」</li></ol>`}
    <button class="pri big" id="hX">知道了</button></div>`;
  m.classList.add('on');
  $('#hX').onclick = () => m.classList.remove('on');
}

/* 回報手機版最後上線和錯誤（只有錯誤訊息），給管理者在電腦版「成員管理」看 */
const WERR = [];
window.addEventListener('error', e => { WERR.push({ t: new Date().toISOString(), m: String(e.message || e.error || '').slice(0, 300) }); });
window.addEventListener('unhandledrejection', e => { WERR.push({ t: new Date().toISOString(), m: String(e.reason && e.reason.message || e.reason || '').slice(0, 300) }); });
let healthAt = 0;
async function webHealth() {
  if (!me || !me.uid || Date.now() - healthAt < 10 * 60 * 1000 && !WERR.length) return; healthAt = Date.now();
  try {
    const ref = doc(db, 'health', me.uid), c = await getDoc(ref), old = (c.exists() && c.data().web && c.data().web.errs) || [];
    const errs = WERR.splice(0).reverse(), now = new Date().toISOString();
    await setDoc(ref, { name: me.name || '', at: now, web: { at: now, ua: navigator.userAgent.slice(0, 120), errs: [...errs, ...old].slice(0, 30) } }, { merge: true });
  } catch (e) { console.warn(e); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) webHealth(); });
setInterval(() => { if (!document.hidden) webHealth(); }, 10 * 60 * 1000);
onAuthStateChanged(auth, async u => {
  if (unsub) { unsub(); unsub = null; }
  if (unsubAsg) { unsubAsg(); unsubAsg = null; } ASG = [];
  if (unsubStk) { unsubStk(); unsubStk = null; } STK = null;
  if (unsubSent) { unsubSent(); unsubSent = null; } SENT = []; MEMBERS = null; SEND.to = [];
  if (!u) { me = null; U = null; return showLogin(); }
  try {
    const ms = await getDoc(doc(db, 'members', u.uid));
    if (!ms.exists() || ms.data().active === false) { await signOut(auth); return showLogin('這個帳號還沒開通或已停用，請找管理者'); }
    me = { uid: u.uid, ...ms.data() };
  } catch (e) { me = { uid: u.uid, name: localStorage.getItem('dl.lastName') || '' }; }
  $('#app').innerHTML = '<p class="muted pad">讀取中…</p>';
  webHealth();
  unsub = onSnapshot(doc(db, 'userData', u.uid), s => { U = s.exists() ? s.data() : {}; render(); },
    e => { $('#app').innerHTML = `<p class="err pad">讀不到資料：${esc(e.code || e.message)}</p>`; });
  unsubAsg = onSnapshot(query(collection(db, 'assignments'), where('to', 'array-contains', u.uid)),
    s => { ASG = s.docs.map(x => ({ id: x.id, ...x.data() })); if (U) render(); }, () => {});
  watchStock();
  loadMembers().catch(() => {});   // 先在背景準備「寄給其他人」的名單
  unsubSent = onSnapshot(query(collection(db, 'assignments'), where('from', '==', u.uid)),
    s => { SENT = s.docs.map(x => ({ id: x.id, ...x.data() })); if (U && PAGE === 'today') render(); }, () => {});
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// 測試用：不登入直接看畫面
window.__dlPreview = (m, u, a, st, pg, x) => { me = m; U = u; ASG = a || []; if (st) STK = st; if (pg) PAGE = pg; if (x) { Object.assign(SEND, x.send || {}); SENT = x.sent || []; for (const [k, v] of Object.entries(x.imgs || {})) { IMG.set(k, v); FULL.set(k, v); } } render(); };
