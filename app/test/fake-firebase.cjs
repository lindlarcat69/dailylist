// 假的 Firebase（只給自動測試用）：照真的雲端的規則——先給暫存的，資料一樣時「雲端確認過」那次只有要求 includeMetadataChanges 才會通知
const L = []; let MODE = process.env.FAKE_MODE || 'same';
const snap = (docs, fromCache) => ({ docs: docs.map(d => ({ id: d.id, data: () => d })), size: docs.length, metadata: { fromCache, hasPendingWrites: false } });
const api = {
  initializeApp: () => ({}), deleteApp: async () => {},
  getAuth: () => ({}), setPersistence: async () => {}, browserLocalPersistence: {}, onAuthStateChanged: (a, cb) => { setTimeout(() => cb({ uid: 'u2' })); return () => {}; },
  initializeFirestore: () => ({}), persistentLocalCache: () => ({}), persistentSingleTabManager: () => ({}),
  doc: (...a) => ({ path: a.slice(1).join('/') }), collection: (db, n) => ({ n }), query: (c, w) => ({ n: c.n, w }), where: (f, op, v) => ({ f, op, v }),
  getDoc: async r => ({ exists: () => true, data: () => ({ name: '小美', role: 'member', active: true, site: '林口' }) }),
  onSnapshot(q, a, b, c) {
    const opts = typeof a === 'object' && !a.f && typeof b === 'function' ? a : {}, next = typeof a === 'function' ? a : b;
    const docs = q.w && q.w.f === 'to' ? [{ id: 'a1', from: 'boss', to: ['u2'], task: { name: '清冷凍庫' } }] : [];
    const tag = q.w ? q.w.f : q.n;
    L.push(tag);
    setTimeout(() => next(snap(MODE === 'stale' && tag === 'to' ? [] : docs, true)), 5);            // 先給暫存的
    setTimeout(() => { if (MODE === 'never') return;
      if (MODE === 'same' && !opts.includeMetadataChanges) return;                                  // 資料跟暫存一樣：沒要求就不通知
      next(snap(docs, false)); }, 50);
    return () => {};
  },
};
module.exports = new Proxy(api, { get: (t, k) => k === '__setMode' ? (m => { MODE = m; }) : k in t ? t[k] : (() => ({})) });
