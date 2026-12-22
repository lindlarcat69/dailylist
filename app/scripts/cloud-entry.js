// 雲端：Firebase 登入與資料同步（打包成 src/cloud.js，在畫面這邊執行）
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut,
  onAuthStateChanged, setPersistence, browserLocalPersistence, browserSessionPersistence,
} from 'firebase/auth';
import {
  initializeFirestore, doc, getDoc, setDoc, onSnapshot, collection, getDocs,
  writeBatch, updateDoc, serverTimestamp, query, where, addDoc, deleteDoc, deleteField, FieldPath, runTransaction,
  getAggregateFromServer, count, sum, limit, persistentLocalCache, persistentSingleTabManager,
} from 'firebase/firestore';
import * as SL from './stocklib.js';
const planTried = new Set();
/** 寫一筆異動紀錄（tx 有給就跟著同一個交易一起寫） */
function writeLog(tx, id, it, lg) {
  if (!lg) return;
  const ref = doc(collection(db, 'stocklog')), body = { ...lg, item: id, site: it.site || '', name: it.name || '', unit: it.unit || '' };
  if (tx) tx.set(ref, body); else setDoc(ref, body).catch(e => console.warn('異動紀錄沒寫到：', e));
}

const CONFIG = {
  apiKey: 'AIzaSyAEscFoeASHRhsvYZw2pLOxltxF0oGRtyM',
  authDomain: 'dailylist-linkou.firebaseapp.com',
  projectId: 'dailylist-linkou',
  storageBucket: 'dailylist-linkou.firebasestorage.app',
  messagingSenderId: '370545909484',
  appId: '1:370545909484:web:c33b607303b0648ed1cfc9',
};
const SITE = '林口';   // 第一個管理者的據點
const SITES = ['林口', '崇光', '青山', '成功', '蘆洲', '新埔', '其他'];
const DOMAIN = 'dailylist-linkou.app';

const app = initializeApp(CONFIG);
const auth = getAuth(app);
// 雲端資料在這台電腦留一份暫存：下次打開只下載有變動的，比較省每天的讀取額度
// 登出時會清掉（換人登入不會看到上一個人的資料）
try { if (localStorage.getItem('fsWipe')) { localStorage.removeItem('fsWipe'); indexedDB.deleteDatabase(`firestore/[DEFAULT]/${CONFIG.projectId}/main`); } } catch (e) {}
let db;
// 有用暫存的監聽：一定要收到「暫存 → 雲端確認過」那一次通知。
// 雲端資料跟暫存一模一樣時，預設不會再通知，程式就會一直等不到雲端的（v4.19.0 指派收不到就是這樣）
const META = { includeMetadataChanges: true };
try { db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true, localCache: persistentLocalCache({ tabManager: persistentSingleTabManager() }) }); }
catch (e) { db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true }); }
setPersistence(auth, browserLocalPersistence).catch(() => {});

// 名字（中文）→ 登入用的 Email：把 UTF-8 轉成 16 進位
function nameToEmail(name) {
  const bytes = new TextEncoder().encode(String(name).trim());
  return 'u' + [...bytes].map(b => b.toString(16).padStart(2, '0')).join('') + '@' + DOMAIN;
}
const cleanName = n => String(n || '').trim().replace(/\s+/g, '');
const validBirthday = b => /^(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(String(b || ''));

function errText(e) {
  const c = (e && e.code) || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(c)) return '名字或生日不對';
  if (/too-many-requests/.test(c)) return '試太多次了，請等幾分鐘再試';
  if (/network-request-failed|unavailable/.test(c)) return '連不上網路';
  if (/email-already-in-use/.test(c)) return '這個名字已經有帳號了';
  if (/permission-denied/.test(c)) return '沒有權限（帳號可能被停用了）';
  return (e && e.message) || '發生錯誤';
}

let me = null;             // { uid, name, site, role, active }
let unsubData = null;
let unsubAsg = [];
let unsubNotes = null;
let unsubPrefs = null;
let unsubStock = null;
let lastRev = 0;
let handlers = { onRemote: null, onMember: null, onStatus: null, onLost: null };
const status = s => handlers.onStatus && handlers.onStatus(s);

// 這個人看得到的據點：主據點＋管理者另外開的
const mySites = () => [...new Set([me.site || '林口', ...((me && me.sites) || [])])];
// 一個欄位有好幾個值：每個值各聽一次再合起來（資料庫規則才驗證得過）
function watchMany(col, field, values, cb, err) {
  const parts = {}, cache = {}, fire = () => { if (values.every(v => parts[v])) cb(values.flatMap(v => parts[v]), values.some(v => cache[v])); };
  const us = values.map(v => onSnapshot(query(col, where(field, '==', v)), META, s => { parts[v] = s.docs; cache[v] = s.metadata.fromCache; fire(); }, err));
  return () => us.forEach(u => u());
}
async function loadMember(uid) {
  const s = await getDoc(doc(db, 'members', uid));
  return s.exists() ? { uid, ...s.data() } : null;
}

async function bootstrapDone() {
  try { return (await getDoc(doc(db, 'meta', 'bootstrap'))).exists(); } catch (e) { return true; }
}

import QRCode from 'qrcode';
window.QR = text => QRCode.toString(text, { type: 'svg', margin: 1, color: { dark: '#1A1608', light: '#FFFFFF' } });
const Cloud = {
  SITE, SITES,
  mySites() { return me ? mySites() : []; },
  site() { return (me && me.site) || SITE; },
  on(h) { handlers = { ...handlers, ...h }; },
  current() { return me; },
  /** 重新讀自己的成員資料（管理員改了據點、職務，重接時用新的） */
  async refreshMe() { if (!me || me.offline) return me; try { const m = await loadMember(me.uid); if (m && m.active !== false) me = m; } catch (e) {} return me; },
  /** 等 Firebase 確認目前的登入狀態 */
  ready() {
    return new Promise(res => {
      const off = onAuthStateChanged(auth, async u => {
        off();
        if (!u) return res(null);
        try {
          me = await loadMember(u.uid);
          if (!me || me.active === false) { await signOut(auth); me = null; return res(null); }
          res(me);
        } catch (e) { res(me = { uid: u.uid, name: '', offline: true }); }
      });
    });
  },
  async login(name, birthday, remember = true) {
    name = cleanName(name);
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence).catch(() => {});
    if (!name) throw new Error('請輸入名字');
    if (!validBirthday(birthday)) throw new Error('生日請打 8 碼，例如 19860312');
    try {
      const cr = await signInWithEmailAndPassword(auth, nameToEmail(name), birthday);
      const m = await loadMember(cr.user.uid);
      if (!m) { await signOut(auth); throw Object.assign(new Error('這個帳號還沒被加入，請找管理者'), { code: 'x' }); }
      if (m.active === false) { await signOut(auth); throw Object.assign(new Error('這個帳號已經停用了'), { code: 'x' }); }
      me = m;
      return me;
    } catch (e) {
      if (e.code === 'x') throw e;
      // 還沒有任何管理者：讓第一個人建立管理者帳號
      if (/invalid-credential|user-not-found/.test(e.code || '') && !(await bootstrapDone())) {
        const err = new Error('還沒有任何帳號。要用這個名字和生日建立「管理者」帳號嗎？');
        err.bootstrap = true; throw err;
      }
      throw new Error(errText(e));
    }
  },
  async createAdmin(name, birthday, remember = true) {
    name = cleanName(name);
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence).catch(() => {});
    if (!validBirthday(birthday)) throw new Error('生日請打 8 碼，例如 19860312');
    let cr;
    try { cr = await createUserWithEmailAndPassword(auth, nameToEmail(name), birthday); }
    catch (e) { throw new Error(errText(e)); }
    const uid = cr.user.uid;
    const b = writeBatch(db);
    b.set(doc(db, 'members', uid), { name, site: SITE, role: 'admin', active: true, createdAt: serverTimestamp() });
    b.set(doc(db, 'meta', 'bootstrap'), { admin: uid, at: serverTimestamp() });
    try { await b.commit(); } catch (e) { await signOut(auth); throw new Error('建立管理者失敗：' + errText(e)); }
    me = { uid, name, site: SITE, role: 'admin', active: true };
    return me;
  },
  async logout() {
    if (unsubData) { unsubData(); unsubData = null; }
    if (unsubPrefs) { unsubPrefs(); unsubPrefs = null; }
    if (unsubStock) { unsubStock(); unsubStock = null; }
    Cloud.stopAssignments(); if (unsubNotes) { unsubNotes(); unsubNotes = null; }
    await signOut(auth); me = null; lastRev = 0;
  },

  // ───── 成員管理（管理者） ─────
  async listMembers() {
    const qs = await getDocs(collection(db, 'members'));
    return qs.docs.map(d => ({ uid: d.id, ...d.data(), createdAt: null }))
      .sort((a, b) => SITES.indexOf(a.site) - SITES.indexOf(b.site) || (a.role === 'admin' ? -1 : 0) - (b.role === 'admin' ? -1 : 0) || a.name.localeCompare(b.name, 'zh-Hant'));
  },
  /** 回報這台的狀態（版本、最後上線、最近的錯誤），給管理者在「成員管理」看。kind：'pc' 或 'web' */
  async reportHealth(kind, info, errs) {
    if (!me) return;
    const ref = doc(db, 'health', me.uid);
    let old = []; try { const c = await getDoc(ref); old = (c.exists() && c.data()[kind] && c.data()[kind].errs) || []; } catch (e) {}
    const now = new Date().toISOString();
    await setDoc(ref, { name: me.name || '', at: now, [kind]: { ...info, at: now, errs: [...(errs || []), ...old].slice(0, 30) } }, { merge: true });
  },
  /** 使用紀錄：一天一筆放在 health/{uid}.use（只有管理員讀得到）；超過 15 天的刪掉 */
  async reportUsage(days, ver) {
    if (!me) return;
    const ref = doc(db, 'health', me.uid), cut = new Date(Date.now() - 15 * 864e5).toISOString().slice(0, 10);
    const cur = await getDoc(ref); if (!cur.exists()) return;
    const args = [];
    for (const [d, v] of Object.entries(days || {})) args.push(new FieldPath('use', d), { ...v, ver: ver || '' });
    for (const d of Object.keys(cur.data().use || {})) if (d < cut) args.push(new FieldPath('use', d), deleteField());
    if (args.length) await updateDoc(ref, ...args);
  },
  async listHealth() {
    const qs = await getDocs(collection(db, 'health')); const m = {};
    qs.docs.forEach(d => { m[d.id] = d.data(); }); return m;
  },
  async clearHealthErrs(uid, kind) { await updateDoc(doc(db, 'health', uid), { [kind + '.errs']: [] }); },
  async addMember(name, birthday, role = 'member', site = SITE) {
    if (!SITES.includes(site)) site = '其他';
    name = cleanName(name);
    if (!name) throw new Error('請輸入名字');
    if (!validBirthday(birthday)) throw new Error('生日請打 8 碼，例如 19860312');
    // 用第二個連線建帳號，才不會把管理者自己登出
    const tmp = initializeApp(CONFIG, 'add-' + Date.now());
    try {
      const a2 = getAuth(tmp);
      let cr;
      try { cr = await createUserWithEmailAndPassword(a2, nameToEmail(name), birthday); }
      catch (e) { throw new Error(errText(e)); }
      await setDoc(doc(db, 'members', cr.user.uid), { name, site, role, active: true, createdAt: serverTimestamp() });
      await signOut(a2);
      return cr.user.uid;
    } finally { deleteApp(tmp).catch(() => {}); }
  },
  async setMember(uid, patch) {
    const ok = {};
    for (const k of ['active', 'role', 'site', 'sites', 'job']) if (k in patch) ok[k] = patch[k];
    await updateDoc(doc(db, 'members', uid), ok);
  },

  // ───── 個人資料同步 ─────
  /** 開始同步：回傳雲端目前的資料（沒有的話是 null） */
  async startSync() {
    if (!me) return null;
    const ref = doc(db, 'userData', me.uid);
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : null;
    lastRev = data ? (data.rev || 0) : 0;
    if (unsubData) unsubData();
    unsubData = onSnapshot(ref, s => {
      status(s.metadata.hasPendingWrites ? 'saving' : 'ok');
      if (!s.exists() || s.metadata.hasPendingWrites) return;
      const d = s.data();
      if ((d.rev || 0) > lastRev) { lastRev = d.rev || 0; handlers.onRemote && handlers.onRemote(d); }
    }, e => { status('error:' + errText(e)); handlers.onLost && handlers.onLost('清單同步', errText(e)); });
    return data;
  },
  async push(payload, device) {
    if (!me) return { ok: false };
    lastRev = Math.max(lastRev, payload.rev || 0);
    await setDoc(doc(db, 'userData', me.uid), { ...payload, device, updatedAt: serverTimestamp() });
    return { ok: true, rev: payload.rev };
  },

  // ───── 指派任務 ─────
  /** 同時聽「指派給我的」和「我指派出去的」，有變化就呼叫 cb({ toMe, sent }) */
  watchAssignments(cb, onErr) {
    Cloud.stopAssignments();
    if (!me) return;
    const col = collection(db, 'assignments');
    const plain = d => { const x = d.data(); return { id: d.id, from: x.from, fromName: x.fromName || '', to: x.to || [], toNames: x.toNames || {},
      task: x.task || {}, st: x.st || {}, created: x.created || '' }; };
    let A = null, B = null;
    const fire = () => { if (A && B) cb({ toMe: A, sent: B }); };
    const err = e => onErr && onErr(errText(e));
    // 先等雲端確認過的；10 秒內等不到（網路很慢、或雲端沒再通知），就先用這台的暫存，不要一直卡住
    const late = set => { let t = null; return s => {
      if (!s.metadata.fromCache) { clearTimeout(t); t = null; set(s.docs.map(plain)); fire(); return; }
      clearTimeout(t); const docs = s.docs.map(plain); t = setTimeout(() => { t = null; set(docs); fire(); }, 10000);
    }; };
    unsubAsg = [
      onSnapshot(query(col, where('to', 'array-contains', me.uid)), META, late(v => { A = v; }), err),
      onSnapshot(query(col, where('from', '==', me.uid)), META, late(v => { B = v; }), err),
    ];
  },
  stopAssignments() { for (const u of unsubAsg) try { u(); } catch (e) {} unsubAsg = []; },
  /** 新增或修改一個指派（id 有給就是修改） */
  async assign(task, to, toNames, id) {
    if (!me) throw new Error('請先登入');
    if (!to.length) throw new Error('請選要指派給誰');
    const t = JSON.parse(JSON.stringify(task));
    if (id) { await updateDoc(doc(db, 'assignments', id), { task: t, to, toNames, updatedAt: serverTimestamp() }); return id; }
    const r = await addDoc(collection(db, 'assignments'), { from: me.uid, fromName: me.name || '', fromSite: me.site || '', to, toNames, task: t,
      st: {}, created: new Date().toISOString(), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    return r.id;
  },
  /** 指派的人整理舊的完成紀錄 */
  async pruneAsg(id, paths) {
    if (!paths.length) return;
    const args = []; for (const [u, occ] of paths) args.push(new FieldPath('st', u, occ), deleteField());
    await updateDoc(doc(db, 'assignments', id), ...args);
  },
  async unassign(id) { await deleteDoc(doc(db, 'assignments', id)); },
  /** 被指派的人：請指派的人把這件事刪掉（on = false 取消請求） */
  async asgDelReq(id, on) {
    if (!me) throw new Error('請先登入');
    await updateDoc(doc(db, 'assignments', id), new FieldPath('st', me.uid, 'del'), on ? { at: new Date().toISOString() } : deleteField(), new FieldPath('st', me.uid, 'delNo'), deleteField());
  },
  /** 指派的人回答刪除請求：同意 → 把這個人拿掉（只剩他一個就整筆刪掉）；不同意 → 告訴他 */
  async asgDelAnswer(id, uid, ok) {
    if (!me) throw new Error('請先登入');
    const ref = doc(db, 'assignments', id);
    await runTransaction(db, async tx => {
      const s = await tx.get(ref); if (!s.exists()) return;
      const d = s.data(); if (d.from !== me.uid) throw new Error('只有指派的人可以決定');
      if (!((d.st || {})[uid] || {}).del) return;   // 他已經取消請求了
      if (ok) {
        const to = (d.to || []).filter(u => u !== uid); if (!to.length) { tx.delete(ref); return; }
        const toNames = { ...(d.toNames || {}) }, st = { ...(d.st || {}) }; delete toNames[uid]; delete st[uid];
        tx.update(ref, { to, toNames, st });
      } else tx.update(ref, new FieldPath('st', uid, 'del'), deleteField(), new FieldPath('st', uid, 'delNo'), { at: new Date().toISOString() });
    });
  },
  /** 被指派的人回報：完成／逾時／取消（s = null） */
  async setAsgStatus(id, occ, s) {
    if (!me) return;
    await updateDoc(doc(db, 'assignments', id), new FieldPath('st', me.uid, occ), s ? { s, at: new Date().toISOString() } : deleteField());
  },

  // ───── 個人設定（金鑰、背景、外觀）：只有自己讀寫 ─────
  watchPrefs(cb, onErr) {
    if (unsubPrefs) { unsubPrefs(); unsubPrefs = null; }
    if (!me) return;
    unsubPrefs = onSnapshot(doc(db, 'prefs', me.uid), META, d => { if (d.metadata.fromCache) return; cb(d.exists() ? d.data() : null, d.metadata.hasPendingWrites); }, e => onErr && onErr(errText(e)));
  },
  async savePrefs(p, dev) { await setDoc(doc(db, 'prefs', me.uid), { s: p.s || {}, k: p.k || '', bgs: p.bgs || [], dev: dev || '', at: new Date().toISOString() }); },
  async getBg(h) { const d = await getDoc(doc(db, 'bgimg', me.uid + '_' + h)); return d.exists() ? d.data() : null; },
  async saveBg(h, n, data) { await setDoc(doc(db, 'bgimg', me.uid + '_' + h), { owner: me.uid, n, d: data, b: (data || '').length }); },
  /** 自己的背景圖片在雲端佔多少 */
  async myBgBytes() {
    const q = query(collection(db, 'bgimg'), where('owner', '==', me.uid));
    const a = (await getAggregateFromServer(q, { n: count(), s: sum('b') })).data();
    return { n: a.n, bytes: a.s ? a.s : a.n * 300 * 1024 };   // 4.13 以前上傳的沒記大小：每張用 300KB 估
  },
  /** 管理者：便籤圖片在雲端佔多少（舊的沒記大小，縮圖用 40KB、原圖用 400KB 估） */
  async imgUsage() {
    const one = async (c, guess) => { const col = collection(db, c);
      const a = (await getAggregateFromServer(col, { n: count(), s: sum('b') })).data();
      const k = (await getAggregateFromServer(query(col, where('b', '>', 0)), { n: count() })).data().n;
      return { n: a.n, bytes: (a.s || 0) + (a.n - k) * guess }; };
    const t = await one('noteimg', 40 * 1024), f = await one('noteimgfull', 400 * 1024);
    return { n: f.n, bytes: t.bytes + f.bytes };
  },
  async delBg(h) { try { await deleteDoc(doc(db, 'bgimg', me.uid + '_' + h)); } catch (e) {} },

  // ───── 庫存表（各據點分開）─────
  watchStock(cb, onErr) {
    if (unsubStock) { unsubStock(); unsubStock = null; }
    if (!me) return;
    const plain = d => ({ id: d.id, ...d.data() }), err = e => onErr && onErr(errText(e));
    if (me.role === 'admin') { unsubStock = onSnapshot(collection(db, 'stock'), META, s => cb(s.docs.map(plain), s.metadata.fromCache), err); return; }
    unsubStock = watchMany(collection(db, 'stock'), 'site', mySites(), (docs, fc) => cb(docs.map(plain), fc), err);
  },
  async stockSave(it, id) {
    if (!me) throw new Error('請先登入');
    const now = new Date().toISOString();
    const cats = Array.isArray(it.cats) ? it.cats : (it.cat ? [it.cat] : []);
    const body = { name: it.name || '', spec: it.spec || '', zone: it.zone || 'dry', cats, cat: cats[0] || '', updated: now };
    // 單位、包裝：有給才改（改包裝要換算數量，走 stockOp 的 'packs'）
    if (!id || 'unit' in it) body.unit = it.unit || '';
    if (!id || 'packs' in it) body.packs = SL.packsOf(it);
    if (!id) {
      const site = it.site || me.site || '林口', bs = it.batches || [];
      const r = await addDoc(collection(db, 'stock'), { ...body, site, batches: bs, ord: it.ord || Date.now(), created: now, deleted: false });
      writeLog(null, r.id, { site, name: body.name, unit: body.unit }, { at: now, by: me.name || '', op: 'new', what: '新增品項', from: 0, to: SL.total({ batches: bs }), note: '' });
      return r.id;
    }
    const ref = doc(db, 'stock', id);
    await runTransaction(db, async tx => { const cur = await tx.get(ref); if (!cur.exists()) throw new Error('這個品項已經不在了');
      const c = cur.data(), lg = SL.editLog(c, body, me.name || '');
      tx.update(ref, { ...body, hist: deleteField() }); if (lg) writeLog(tx, id, { ...c, ...body }, lg); });
    return id;
  },
  async stockMove(id, zone, ord) {
    const ref = doc(db, 'stock', id);
    await runTransaction(db, async tx => { const cur = await tx.get(ref); if (!cur.exists()) return; const c = cur.data();
      tx.update(ref, { zone, ord });
      if (c.zone !== zone) writeLog(tx, id, c, SL.editLog(c, { zone }, me.name || '')); });
  },
  /** 改批次（加減、盤點、進貨、用完、回答還有、復原）都走這裡，避免兩個人同時改打架；同時記一筆異動紀錄 */
  async stockOp(id, op, a) {
    const ref = doc(db, 'stock', id);
    await runTransaction(db, async tx => {
      const cur = await tx.get(ref); if (!cur.exists()) throw new Error('這個品項已經不在了');
      const c = cur.data(), up = SL.applyOp(c, op, a, me.name || '', a.today); if (!up) return;
      const { _log, ...rest } = up;
      tx.update(ref, c.hist ? { ...rest, hist: deleteField() } : rest);
      if (_log) writeLog(tx, id, { ...c, ...rest }, _log);
    });
  },
  /** 某個品項最近 14 天的完整異動紀錄（只有點開時才讀，不會一直下載） */
  async stockLog(id, site) {
    const qs = await getDocs(query(collection(db, 'stocklog'), where('item', '==', id), where('site', '==', site)));
    return qs.docs.map(d => d.data()).sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  },
  /** 管理者：刪掉 14 天以前的異動紀錄（一天做一次，每次最多 400 筆） */
  async pruneStockLog() {
    if (!me || me.role !== 'admin') return 0;
    const cut = new Date(Date.now() - SL.LOG_DAYS * 864e5).toISOString();
    const qs = await getDocs(query(collection(db, 'stocklog'), where('at', '<', cut), limit(400)));
    if (!qs.size) return 0;
    const b = writeBatch(db); qs.docs.forEach(d => b.delete(d.ref)); await b.commit(); return qs.size;
  },
  /** 管理者：舊版塞在品項裡的紀錄（hist）搬到 stocklog，再從品項拿掉（只做一次） */
  async migrateStockHist(list) {
    if (!me || me.role !== 'admin') return 0;
    const cut = new Date(Date.now() - SL.LOG_DAYS * 864e5).toISOString(); let n = 0;
    for (const it of list || []) {
      if (!it.hist) continue;
      const b = writeBatch(db);
      for (const h of it.hist) if ((h.at || '') >= cut) b.set(doc(collection(db, 'stocklog')), { ...h, item: it.id, site: it.site, name: it.name || '', unit: it.unit || '' });
      b.update(doc(db, 'stock', it.id), { hist: deleteField() }); await b.commit(); n++;
    }
    return n;
  },
  /** 小類設定（每一欄的小類清單） */
  watchStockCats(cb) { return onSnapshot(doc(db, 'meta', 'stockcats'), d => cb(d.exists() ? d.data() : null), () => cb(null)); },
  async saveStockCats(zones) { await setDoc(doc(db, 'meta', 'stockcats'), { zones, updated: new Date().toISOString(), by: me.name || '' }, { mergeFields: ['zones', 'updated', 'by'] }); },
  /** 不開伙的日子（寒暑假、國定假日、補班日）：用量估計不算這些天。所有據點共用，只有管理員能改 */
  async saveOffDays(off) {
    const ranges = (off.ranges || []).filter(r => /^\d{4}-\d\d-\d\d$/.test(r.from || '')).map(r => ({ from: r.from, to: r.to && r.to >= r.from ? r.to : r.from, note: String(r.note || '').slice(0, 30) }));
    const work = [...new Set((off.work || []).filter(d => /^\d{4}-\d\d-\d\d$/.test(d)))].sort();
    await setDoc(doc(db, 'meta', 'stockcats'), { off: { ranges, work }, offAt: new Date().toISOString(), offBy: me.name || '' }, { mergeFields: ['off', 'offAt', 'offBy'] });
  },
  /** 到了預計扣除的日子就自動扣（交易保證只扣一次，誰先看到誰扣） */
  autoPlans(list) {
    const d = new Date(), td = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    for (const it of list || []) {
      if (it.deleted || !SL.duePlans(it, td).length) continue;
      const k = it.id + '|' + td + '|' + (it.plans || []).map(p => p.id).join(',');
      if (planTried.has(k)) continue; planTried.add(k);
      Cloud.stockOp(it.id, 'applyPlans', { today: td }).catch(e => console.warn('預計扣除：', e));
    }
  },
  async stockTrash(id, on) {
    const ref = doc(db, 'stock', id);
    await runTransaction(db, async tx => { const cur = await tx.get(ref); if (!cur.exists()) return; const c = cur.data(), t = SL.total(c);
      tx.update(ref, on ? { deleted: true, deletedAt: new Date().toISOString(), deletedByName: me.name || '' } : { deleted: false, deletedAt: deleteField(), deletedByName: deleteField() });
      writeLog(tx, id, c, { at: new Date().toISOString(), by: me.name || '', op: on ? 'trash' : 'untrash', what: on ? '丟到垃圾桶' : '從垃圾桶救回來', from: t, to: t, note: '' }); });
  },
  async stockPurge(id) { try { const d = await getDoc(doc(db, 'stock', id)); for (const i of ((d.exists() && d.data().imgs) || [])) await Cloud.noteImgDel(i).catch(() => {}); } catch (e) {} await deleteDoc(doc(db, 'stock', id)); },

  /** 把別人指派給我的事排進自己的日常：告訴指派的人排成什麼，這筆指派就收起來 */
  async asgPlan(id, label) {
    if (!me) throw new Error('請先登入');
    await updateDoc(doc(db, 'assignments', id), new FieldPath('st', me.uid, 'plan'), { label: String(label || ''), at: new Date().toISOString() });
  },
  // ───── 管理者的團隊總備份 ─────
  /** 所有人的清單和所有指派（資料庫規則要允許管理者讀；還沒改規則的話會回報錯誤、其他照樣備份） */
  async teamDump() {
    if (!me || me.role !== 'admin') throw new Error('只有管理者可以');
    const out = { users: [], asg: [], errs: [] }, ts = o => { for (const k of Object.keys(o)) if (o[k] && typeof o[k].toDate === 'function') o[k] = o[k].toDate().toISOString(); return o; };
    try { out.users = (await getDocs(collection(db, 'userData'))).docs.map(d => ts({ uid: d.id, ...d.data() })); } catch (e) { out.errs.push('個人清單：' + errText(e)); }
    try { out.asg = (await getDocs(collection(db, 'assignments'))).docs.map(d => ts({ id: d.id, ...d.data() })); } catch (e) { out.errs.push('指派：' + errText(e)); }
    return out;
  },
  async userData(uid) { if (!me || me.role !== 'admin') throw new Error('只有管理者可以'); const s = await getDoc(doc(db, 'userData', uid)); return s.exists() ? s.data() : null; },
  /** 把備份裡的一件事放回某個人的清單（他的電腦會自動收到）；放完隔幾秒再讀一次確認沒被蓋掉 */
  async restoreUserTask(uid, task) {
    if (!me || me.role !== 'admin') throw new Error('只有管理者可以');
    const ref = doc(db, 'userData', uid), t = { ...JSON.parse(JSON.stringify(task)), mtime: Date.now() };
    const put = () => runTransaction(db, async tx => {
      const s = await tx.get(ref); if (!s.exists()) throw new Error('這個人的雲端清單不見了');
      const d = s.data(), tasks = d.tasks || [];
      if (tasks.some(x => x.id === t.id)) return false;
      tx.update(ref, { tasks: [...tasks, t], rev: (d.rev || 0) + 1, updatedAt: serverTimestamp() }); return true;
    });
    if (!(await put())) throw new Error('這件事還在他的清單上');
    for (let i = 0; i < 2; i++) {   // 對方剛好在同一秒存檔的話，可能把它蓋掉：再補一次
      await new Promise(r => setTimeout(r, 6000));
      const s = await getDoc(ref); if ((s.data().tasks || []).some(x => x.id === t.id)) return true;
      await put();
    }
    return true;
  },
  /** 便籤整張從備份放回去（圖片重新上傳）；還在的話用備份的內容蓋過去（舊內容會留在修改紀錄裡） */
  async restoreNote(n, imgs) {
    if (!me || me.role !== 'admin') throw new Error('只有管理者可以');
    const ids = []; for (const x of imgs || []) ids.push(await Cloud.noteImgPut(n.scope || 'all', x.t, x.d));
    const cur = await getDoc(doc(db, 'notes', n.id));
    const body = { title: n.title || '', cond: n.cond || '', cat: n.cat || '其他', tags: n.tags || [], scope: n.scope || 'all', color: n.color || '', imgs: ids };
    if (cur.exists()) { await Cloud.saveNote(body, n.id); if (cur.data().deleted) await Cloud.trashNote(n.id, false); return n.id; }
    return await Cloud.saveNote({ ...body, x: n.x != null ? n.x : 40, y: n.y != null ? n.y : 40, rot: n.rot || 0 });
  },

  // ───── 據點便籤（大家共用）─────
  watchNotes(cb, onErr) {
    if (unsubNotes) { unsubNotes(); unsubNotes = null; }
    if (!me) return;
    const plain = d => { const x = d.data(); delete x.createdAt; delete x.updatedAt; return { id: d.id, ...x }; };
    const err = e => onErr && onErr(errText(e));
    if (me.role === 'admin') { unsubNotes = onSnapshot(collection(db, 'notes'), s => cb(s.docs.map(plain)), err); return; }
    // 一般成員：只拿「公司」和自己看得到的據點（資料庫規則也只允許這些）
    unsubNotes = watchMany(collection(db, 'notes'), 'scope', ['all', ...mySites(), 'u:' + me.uid], docs => cb(docs.map(plain)), err);
  },
  /** 新增或修改；修改時把舊版本存進 hist（最多 20 筆） */
  async saveNote(n, id) {
    if (!me) throw new Error('請先登入');
    const now = new Date().toISOString();
    const body = { title: n.title || '', cond: n.cond || '', cat: n.cat || '其他', tags: n.tags || [], scope: n.scope || 'all', color: n.color || '', imgs: n.imgs || [] };
    if (n.copyFrom) body.copyFrom = n.copyFrom;
    if (!id && n.x != null) Object.assign(body, { x: n.x, y: n.y, rot: n.rot || 0, z: Date.now() });
    if (!id) {
      const r = await addDoc(collection(db, 'notes'), { ...body, author: me.uid, authorName: me.name || '', authorSite: me.site || '',
        created: now, updated: now, updatedBy: me.uid, updatedByName: me.name || '', confirms: {}, deleted: false, hist: [], createdAt: serverTimestamp() });
      return r.id;
    }
    const ref = doc(db, 'notes', id);
    await runTransaction(db, async tx => {
      const cur = await tx.get(ref); if (!cur.exists()) throw new Error('這張便籤已經不在了');
      const o = cur.data();
      const old = { at: o.updated, by: o.updatedByName || '', title: o.title, cond: o.cond, cat: o.cat, tags: o.tags || [], scope: o.scope, color: o.color || '', imgs: o.imgs || [] };
      tx.update(ref, { ...body, updated: now, updatedBy: me.uid, updatedByName: me.name || '', hist: [old, ...(o.hist || [])].slice(0, 20), updatedAt: serverTimestamp() });
    });
    return id;
  },
  async confirmNote(id, on) {
    if (!me) return;
    await updateDoc(doc(db, 'notes', id), new FieldPath('confirms', me.uid), on ? { name: me.name || '', site: me.site || '', at: new Date().toISOString() } : deleteField());
  },
  async trashNote(id, on, pos) {
    if (!me) return;
    await updateDoc(doc(db, 'notes', id), on ? { deleted: true, deletedAt: new Date().toISOString(), deletedByName: me.name || '' } : { deleted: false, deletedAt: deleteField(), deletedByName: deleteField(), ...(pos || {}), z: Date.now() });
  },
  /** 便條圖片：小圖（貼在便條上）和大圖（點開看）分開存，打開白板只要下載小圖 */
  async noteImgPut(scope, t, d) {
    const id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    await setDoc(doc(db, 'noteimg', id), { scope, t, owner: me.uid, b: (t || '').length });
    await setDoc(doc(db, 'noteimgfull', id), { scope, d, owner: me.uid, b: (d || '').length });
    return id;
  },
  async noteImgGet(id, full) { const x = await getDoc(doc(db, full ? 'noteimgfull' : 'noteimg', id)); return x.exists() ? (full ? x.data().d : x.data().t) : ''; },
  async noteImgCopy(ids, scope) {
    const out = [];
    for (const id of ids || []) { const t = await Cloud.noteImgGet(id, false), d = await Cloud.noteImgGet(id, true); if (t) out.push(await Cloud.noteImgPut(scope, t, d || t)); }
    return out;
  },
  async noteImgDel(id) { for (const c of ['noteimg', 'noteimgfull']) { try { await deleteDoc(doc(db, c, id)); } catch (e) {} } },
  /** 已閱：第一次點開時記下來（之後再看不會改時間） */
  async readNote(id) {
    if (!me) return;
    await updateDoc(doc(db, 'notes', id), new FieldPath('reads', me.uid), { name: me.name || '', site: me.site || '', at: new Date().toISOString() });
  },
  /** 只移動位置（不算修改，不留紀錄） */
  async moveNote(id, x, y, rot) { await updateDoc(doc(db, 'notes', id), { x: Math.round(x), y: Math.round(y), rot: rot || 0, z: Date.now() }); },
  async purgeNote(id) { await deleteDoc(doc(db, 'notes', id)); },
  /** 垃圾桶裡按「永久刪除」：便籤連圖片一起刪 */
  async purgeNoteFull(id) {
    const d = await getDoc(doc(db, 'notes', id)); if (!d.exists()) return;
    for (const i of (d.data().imgs || [])) await Cloud.noteImgDel(i).catch(() => {});
    await deleteDoc(doc(db, 'notes', id));
  },
  /** 垃圾桶裡按「永久刪除」：庫存品項（留一筆紀錄） */
  async stockPurgeLog(id) {
    const d = await getDoc(doc(db, 'stock', id)); if (!d.exists()) return; const c = d.data(), t = SL.total(c);
    writeLog(null, id, c, { at: new Date().toISOString(), by: me.name || '', op: 'purge', what: '永久刪除', from: t, to: 0, note: '' });
    for (const i of (c.imgs || [])) await Cloud.noteImgDel(i).catch(() => {});
    await deleteDoc(doc(db, 'stock', id));
  },
  nameToEmail,
};

window.Cloud = Cloud;

