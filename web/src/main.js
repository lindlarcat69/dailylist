// 每日工作清單・手機版（網頁 App）
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence,
  browserLocalPersistence, browserSessionPersistence } from 'firebase/auth';
import { initializeFirestore, doc, getDoc, onSnapshot, runTransaction, persistentLocalCache, collection, query, where, updateDoc, deleteField, FieldPath } from 'firebase/firestore';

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
      out.today.push({ t, occ: ds, done: has(U, 'done', t.id, ds), label: t.remind ? '⏰ ' + t.remind : '', overdue: has(U, 'overdue', t.id, ds) });
    }
  }
  // 別人指派給我的
  for (const a of ASG || []) {
    const t = a.task || {}, mine = (a.st || {})[me.uid] || {}, id = 'as_' + a.id;
    let occ = null, label = '';
    if (t.freq === 'once') { const dd = s2d(t.date); if (!dd) continue; occ = t.date;
      const ap = t.appearDays != null && t.appearDays !== '' ? +t.appearDays : null;
      if (dd > d && ap != null && (dd - d) / 864e5 > ap) { out.later++; continue; }
      if (dd < d && (mine[occ] || {}).s === 'done') continue;
      label = dd > d ? `${mdw(dd)} 前` : dd < d ? '已過期限' : '今天';
    } else if (isDue(t, d)) { occ = ds; label = t.remind ? '⏰ ' + t.remind : ''; } else continue;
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
let me = null, U = null, unsub = null, ASG = [], unsubAsg = null;
const params = new URLSearchParams(location.search);
function toast(t, bad) { const el = $('#toast'); el.textContent = t; el.className = 'on' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => el.className = '', 2600); }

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

function render() {
  if (!me) return;
  const v = todayItems(U || {});
  const inbox = (U && U.inbox) || [];
  const left = v.today.filter(i => !i.done).length + v.quick.filter(i => !i.done).length;
  $('#app').innerHTML = `
    <header>
      <div><div class="date">${mdw(today())}</div><div class="hello">${esc(me.name)}，今天還有 ${left} 件</div></div>
      <button class="ghost" id="bMenu" aria-label="選單">⋯</button>
    </header>
    <section class="add">
      <textarea id="adT" rows="2" placeholder="突然想到的事，記在這裡…（會送到電腦）"></textarea>
      <button class="pri" id="adGo">送出</button>
    </section>
    ${inbox.length ? `<h2>📨 已送出，等電腦確認（${inbox.length}）</h2>
      ${inbox.map(x => `<div class="row inbox"><div class="tx">${esc(x.text)}<small>${esc(x.atLabel || '')}</small></div><button class="ghost sm" data-del="${x.id}">撤回</button></div>`).join('')}` : ''}
    <h2>📝 臨時便利貼</h2>
    ${v.quick.length ? v.quick.map(rowHtml).join('') : '<p class="muted pad">沒有便利貼</p>'}
    <h2>今天要做</h2>
    ${v.today.length ? v.today.map(rowHtml).join('') : '<p class="muted pad">今天沒有排定的工作</p>'}
    ${v.later ? `<p class="muted pad">另有 ${v.later} 件之後才會出現</p>` : ''}
    <p class="muted pad foot">在電腦上打開清單，就能新增、編輯任務</p>`;
  $('#adGo').onclick = addInbox;
  $('#bMenu').onclick = menu;
  document.querySelectorAll('[data-chk]').forEach(b => b.onclick = () => b.dataset.asg ? toggleAsg(b.dataset.asg, b.dataset.occ, !b.classList.contains('on')) : toggleDone(b.dataset.chk, b.dataset.occ, !b.classList.contains('on')));
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => delInbox(b.dataset.del));
  if (params.get('add') && !render.focused) { render.focused = true; setTimeout(() => $('#adT').focus(), 200); }
}
function rowHtml(i) {
  return `<div class="row ${i.done ? 'done' : ''}"><button class="chk ${i.done ? 'on' : ''}" data-chk="${i.t.id}" data-occ="${esc(i.occ)}" data-asg="${i.asg || ''}" aria-label="完成"></button>
    <div class="tx"><span class="nm">${esc(i.t.name)}</span>${i.from ? `<small class="asg">👤 ${esc(i.from)} 指派</small>` : ''}${i.overdue ? '<small class="late">已逾時</small>' : i.label ? `<small>${esc(i.label)}</small>` : ''}</div></div>`;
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
async function addInbox() {
  const t = $('#adT').value.trim(); if (!t) return;
  const n = new Date();
  const item = { id: newId(), text: t.slice(0, 300), at: n.toISOString(), atLabel: `${n.getMonth() + 1}/${n.getDate()} ${pad(n.getHours())}:${pad(n.getMinutes())} 從手機`, from: 'phone' };
  $('#adGo').disabled = true;
  try { await mutate(d => { d.inbox = [...(d.inbox || []), item]; }); $('#adT').value = ''; toast('已送出，電腦會跳出來讓你確認'); }
  catch (e) { toast('沒送出去：' + (e.code || e.message), true); }
  $('#adGo').disabled = false;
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

onAuthStateChanged(auth, async u => {
  if (unsub) { unsub(); unsub = null; }
  if (unsubAsg) { unsubAsg(); unsubAsg = null; } ASG = [];
  if (!u) { me = null; U = null; return showLogin(); }
  try {
    const ms = await getDoc(doc(db, 'members', u.uid));
    if (!ms.exists() || ms.data().active === false) { await signOut(auth); return showLogin('這個帳號還沒開通或已停用，請找管理者'); }
    me = { uid: u.uid, ...ms.data() };
  } catch (e) { me = { uid: u.uid, name: localStorage.getItem('dl.lastName') || '' }; }
  $('#app').innerHTML = '<p class="muted pad">讀取中…</p>';
  unsub = onSnapshot(doc(db, 'userData', u.uid), s => { U = s.exists() ? s.data() : {}; render(); },
    e => { $('#app').innerHTML = `<p class="err pad">讀不到資料：${esc(e.code || e.message)}</p>`; });
  unsubAsg = onSnapshot(query(collection(db, 'assignments'), where('to', 'array-contains', u.uid)),
    s => { ASG = s.docs.map(x => ({ id: x.id, ...x.data() })); if (U) render(); }, () => {});
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// 測試用：不登入直接看畫面
window.__dlPreview = (m, u, a) => { me = m; U = u; ASG = a || []; render(); };
