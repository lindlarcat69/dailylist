window.__t0 = Date.now();
// 主畫面：載入與事件、帳號與雲端同步、成員管理（最後載入：會開始跑）
// 這幾個檔案依序載入、共用同一個全域範圍（見 index.html 最下面）
/* ── 載入與事件 ── */
async function load(){
  const r = await api('/api/state'); if (!r || !r.view) return;
  S = r; applyLook(); render();
}
/* ── 帳號與雲端同步 ── */
const CS = { state:'off', pushing:false, again:false, started:false };
function syncLabel(){
  if (!S || !S.cloud) return '';
  if (S.cloud.localOnly || !S.cloud.uid) return '';
  return { ok:'☁ 已同步', saving:'☁ 同步中…', off:'☁ 離線', error:'☁ 同步失敗' }[CS.state.split(':')[0]] || '';
}
function setSync(st){ CS.state = st; if (S) $('#syncL').textContent = syncLabel(); }
async function pushNow(){
  if (!window.Cloud || !Cloud.current()) return;
  if (CS.pushing){ CS.again=true; return; }
  CS.pushing=true; setSync('saving');
  try{
    const p = await api('/api/cloud/payload');
    const rev = (p.rev||0)+1;
    await Cloud.push({ ...p.payload, rev }, p.device);
    await api('/api/cloud/pushed', { rev, hash:p.hash });
    setSync('ok');
  }catch(e){ setSync('error'); console.error(e); }
  CS.pushing=false;
  if (CS.again){ CS.again=false; pushNow(); }
}
async function cloudStart(){
  const m = Cloud.current(); if (!m) return;
  const bind = { uid:m.uid, name:m.name, role:m.role||'member' };
  if (CS.remember !== undefined) bind.remember = CS.remember;
  await api('/api/cloud/bind', bind);
  try{
    const remote = await Cloud.startSync();
    const local = await api('/api/cloud/payload');
    if (!local.rev) setTimeout(()=>maybeTeamIntro(m.uid), 2500);   // 這台電腦第一次登入這個帳號：介紹團隊功能
    const localCount = (local.payload.tasks||[]).length, remoteCount = (remote && remote.tasks||[]).length;
    if (!remote) await pushNow();                                   // 雲端還沒有：把這台電腦的資料搬上去
    else if (!local.rev && localCount && remoteCount){              // 這台第一次登入，兩邊都有資料：問要怎麼辦
      const how = await askFirstSync(localCount, remoteCount);
      await api('/api/cloud/backup');
      if (how==='merge'){ await api('/api/cloud/apply',{data:remote, mode:'merge', dedupe:true}); await pushNow(); }
      else if (how==='local'){ await api('/api/cloud/apply',{data:{...local.payload, rev:remote.rev||0}, mode:'replace'}); await api('/api/cloud/touch'); await pushNow(); }
      else await api('/api/cloud/apply',{data:remote, mode:'replace'});
    }
    else if (local.dirty){ if ((remote.rev||0) > local.rev) await api('/api/cloud/apply',{data:remote, mode:'merge'}); await pushNow(); }
    else await api('/api/cloud/apply',{data:remote, mode:'replace'});
    CS.started=true; setSync('ok');
  }catch(e){ console.error(e); setSync('off'); }
  startAsgWatch(); startNotesWatch(); startStockWatch(); startPrefs();
  await load();
  reportHealth();
}
/* ── 雲端的線斷了自動重接 ──
   庫存、指派、便籤、清單同步各有一條線聽雲端。網路小斷線雲端會自己接回來，
   但遇到比較嚴重的錯誤（睡很久醒來、登入憑證過期、管理員改了據點），那條線就停了不會自己回來，
   以前要登出再登入才好。現在：記一筆錯誤（成員管理看得到），等一下自動全部重接；接不上就越等越久再試（最多 5 分鐘）。 */
let healT = 0, healN = 0;
function cloudLost(what, err){
  console.warn(what, err);
  api('/api/log', { m: `雲端連線中斷（${what}）：${err}` }).catch(()=>{});
  healSoon();
}
function healSoon(ms){
  if (healT) return;
  healT = setTimeout(cloudHeal, ms ?? Math.min(30000 * 2 ** healN, 5 * 60000));
}
function healOk(){ healN = 0; }
async function cloudHeal(){
  healT = 0; if (!(window.Cloud && Cloud.current()) || !CS.started) return;
  healN++;
  try {
    await Cloud.refreshMe();                           // 管理員可能改了據點或職務
    const remote = await Cloud.startSync(), local = await api('/api/cloud/payload');
    if (remote && (remote.rev || 0) > (local.rev || 0)) await api('/api/cloud/apply', { data: remote, mode: local.dirty ? 'merge' : 'replace' });
    if (local.dirty) await pushNow();
    if (unsubCat) { try { unsubCat(); } catch(e){} unsubCat = null; }
    startAsgWatch(); startNotesWatch(); startStockWatch(); startPrefs();
    setSync('ok'); await load();
  } catch(e) { console.warn('重接失敗：', e); healSoon(); }
}
/* 回報版本、最後上線和最近的錯誤（只有錯誤訊息，不含清單內容），給管理者在「成員管理」看 */
let healthT = null, healthS = null;
function healthSoon(){ clearTimeout(healthS); healthS = setTimeout(()=>reportHealth(), 60*1000); }   // 打勾後一分鐘回報一次進度
async function reportHealth(){
  clearTimeout(healthT); healthT = setTimeout(reportHealth, 10*60*1000);
  autoBackup();
  teamBackup().catch(e=>console.warn('團隊備份：', e));   // 管理者：3 小時內備過就跳過
  if (!window.Cloud || !Cloud.current()) return;
  try { const h = await api('/api/health/get');
    try { h.info.bg = await Cloud.myBgBytes(); } catch(e){}
    await Cloud.reportHealth('pc', h.info, h.errs); if (h.errs.length) await api('/api/health/ack', { n: h.errs.length });
    // 使用紀錄：開機時傳昨天的，之後每 3 小時傳今天到目前的
    const u = await api('/api/usage/get'); if (u.due) { await Cloud.reportUsage(u.days, u.ver); await api('/api/usage/ack', { dates: Object.keys(u.days) }); } }
  catch(e){ console.warn('回報狀態：', e); }
  // 管理者：一天看一次雲端空間，用到 80% 跳卡片提醒
  try {
    const c = Cloud.current(); if (c.role!=='admin' || !NT.loaded) return;
    const last = +localStorage.getItem('useChk')||0; if (Date.now()-last < 864e5) return;
    localStorage.setItem('useChk', Date.now());
    HL = await Cloud.listHealth(); USE = await cloudUsage();
    if (USE.total/QUOTA >= .8) api('/api/info/card', { tag:'☁ 雲端空間快滿了', name:`用了 ${Math.round(USE.total/QUOTA*100)}%（約 ${mb(USE.total)}／1 GB）`, label:'可以清掉舊便籤的圖片或背景圖片。齒輪 › 管理成員 看得到細節' });
  } catch(e){ console.warn('雲端空間：', e); }
}
if (window.Cloud){
  Cloud.on({
    onRemote: async d => { const local = await api('/api/cloud/payload');
      await api('/api/cloud/apply', { data:d, mode: local.dirty ? 'merge' : 'replace' });
      if (local.dirty) pushNow(); load(); },
    onStatus: st => setSync(st),
    onLost: (what, err) => cloudLost(what, err),
  });
  window.addEventListener('online', () => { if (Cloud.current()) { if (!CS.started) cloudStart(); else { pushNow(); healSoon(5000); } } });
  window.addEventListener('offline', () => setSync('off'));
}
function askFirstSync(nLocal, nRemote){
  return new Promise(res => {
    modal(`<div class="ct">☁ 這台電腦和雲端都有資料</div>
      <div class="cs">這台電腦上有 <b>${nLocal}</b> 件任務，雲端上有 <b>${nRemote}</b> 件。<br>要怎麼處理？（不管選哪個，這台電腦原本的資料都會先備份）</div>
      <button class="opt on" data-h="merge"><b>兩邊合併（建議）</b><span>兩邊的任務都留著，名稱和頻率一樣的只留一個</span></button>
      <button class="opt" data-h="local"><b>用這台電腦的</b><span>雲端改成跟這台一樣（例如：這台是你主要用的電腦）</span></button>
      <button class="opt" data-h="remote"><b>用雲端的</b><span>這台電腦改成跟雲端一樣</span></button>
      <button class="btn pri" id="fsGo" style="flex:none;height:46px">確定</button>`);
    let h='merge';
    $('#card').querySelectorAll('[data-h]').forEach(b=>b.onclick=()=>{ h=b.dataset.h; $('#card').querySelectorAll('[data-h]').forEach(x=>x.classList.toggle('on',x===b)); });
    $('#fsGo').onclick=()=>{ closeModal(); res(h); };
  });
}
function openLogin(msg){
  modal(`<div class="login-logo">✓</div>
    <div class="ct">登入每日工作清單</div>
    <div class="cs">用你的名字和生日登入</div>
    <div><span class="lab">名字</span><input class="inp" id="lgN" placeholder="例如：王小明" value="${esc((S&&S.cloud&&S.cloud.lastName)||'')}"></div>
    <div><span class="lab">生日（8 碼）</span><input class="inp" id="lgB" inputmode="numeric" maxlength="8" placeholder="例如：19860312"></div>
    <label class="cb" style="justify-content:center"><input type="checkbox" id="lgR" checked> 記住我（下次打開自動登入）</label>
    <div class="err" id="lgE">${esc(msg||'')}</div>
    <button class="btn pri" id="lgGo" style="flex:none;height:46px">登入</button>
    <button class="btn" id="lgLocal" style="flex:none;height:38px;background:transparent;font-size:.87rem">先不登入，只用這台電腦</button>`);
  const go = async () => {
    const n=$('#lgN').value, b=$('#lgB').value.trim(), btn=$('#lgGo'); CS.remember=$('#lgR').checked;
    btn.disabled=true; btn.textContent='登入中…'; $('#lgE').textContent='';
    try { await Cloud.login(n,b,CS.remember); closeModal(); await afterLogin(); }
    catch(e){
      if (e.bootstrap){ btn.disabled=false; btn.textContent='登入'; return askBootstrap(n,b,CS.remember); }
      $('#lgE').textContent=e.message; btn.disabled=false; btn.textContent='登入';
    }
  };
  $('#lgGo').onclick=go;
  $('#lgB').onkeydown=e=>{ if(e.key==='Enter') go(); };
  $('#lgLocal').onclick=async()=>{ await api('/api/cloud/localOnly'); closeModal(); await load(); afterReady(); };
  setTimeout(()=>{ const n=$('#lgN'); (n && n.value ? $('#lgB') : n).focus(); }, 300);
}
function askBootstrap(n,b,remember){
  modal(`<div class="ct">建立管理者帳號</div>
    <div class="cs">系統裡還沒有任何帳號。<br>要用「${esc(n)}」和這個生日建立<b>第一個帳號（管理者）</b>嗎？<br>之後其他人的帳號由管理者新增。</div>
    <div class="err" id="bsE"></div>
    <button class="btn pri" id="bsGo" style="flex:none;height:46px">建立，我是管理者</button>
    <button class="btn" id="bsNo" style="flex:none;height:38px;background:transparent">返回</button>`);
  $('#bsNo').onclick=()=>openLogin();
  $('#bsGo').onclick=async()=>{ const btn=$('#bsGo'); btn.disabled=true; btn.textContent='建立中…';
    try{ await Cloud.createAdmin(n,b,remember!==false); closeModal(); toast('管理者帳號建好了！'); await afterLogin(); }
    catch(e){ $('#bsE').textContent=e.message; btn.disabled=false; btn.textContent='建立，我是管理者'; } };
}
async function afterLogin(){ await cloudStart(); afterReady(); }
let readyDone=false;
async function afterReady(){
  if (readyDone) return; readyDone=true;
  await load();
  await showWhatsNew();
  if (!S.firstRun && !S.learn.asked) await askLearn();
  if (S.firstRun) openWelcome();
  else { const st = await api('/api/startup'); if (st.swipe){ if (S.collapsed) await expand(); openSwipe(st.swipe); } else checkPromote(); }
}
async function doLogout(){
  if (!confirmTwice('stLogout','確定登出？這台電腦上的清單會清掉，資料都還在雲端')) return;
  await pushNow().catch(()=>{});
  await Cloud.logout(); await api('/api/cloud/unbind'); readyDone=false; CS.started=false; setSync('off');
  try { localStorage.setItem('fsWipe','1'); } catch(e){}   // 清掉這台的雲端暫存，下一個人登入不會看到
  location.reload();
}
function confirmTwice(id, text){ const b=$('#'+id); if (b.dataset.sure==='1') return true; b.dataset.sure='1'; b.textContent=text; setTimeout(()=>{ if(b){ b.dataset.sure=''; } }, 5000); return false; }

const PHONE_URL = 'https://lindlarcat69.github.io/dailylist/';
function openPhone(){
  let qr=''; try{ qr = window.QR ? '' : ''; }catch(e){}
  sheet('在手機上用', `
    <div class="cs" style="text-align:left">手機也能看今天的事、打勾、隨手記。記下來的會傳到這台電腦，跳出來讓你確認。<b>iPhone、Android 都可以</b>，不用下載 App。</div>
    <div class="qrbox" id="qr"></div>
    <div class="hint" style="text-align:center">用手機相機掃這個，或打開：<br><b style="user-select:text">${PHONE_URL}</b></div>
    <div><span class="lab">登入</span><div class="hint">用跟電腦一樣的名字和 8 碼生日。</div></div>
    <div><span class="lab">iPhone：放到主畫面</span><div class="hint">1. 用 <b>Safari</b> 打開　2. 按下面中間的「分享」　3. 選「加入主畫面」<br>
      想要小工具按鈕：打開「捷徑」App →「＋」→ 加「打開 URL」，網址填 ${PHONE_URL}?add=1 → 命名「記一筆」→ 主畫面長按 →「＋」→ 選「捷徑」小工具。</div></div>
    <div><span class="lab">Android：放到主畫面</span><div class="hint">用 <b>Chrome</b> 打開 → 右上角「⋮」→「加到主畫面」或「安裝應用程式」。</div></div>`, '');
  if (window.QR) window.QR(PHONE_URL).then(svg=>{ const el=$('#qr'); if (el) el.innerHTML=svg; });
}

/* 指派任務 */
const MEMBERS = { list:null, at:0 };
async function loadMembers(){
  if (MEMBERS.list && Date.now()-MEMBERS.at < 5*60*1000) return MEMBERS.list;
  try { MEMBERS.list = await Cloud.listMembers(); MEMBERS.at=Date.now(); }
  catch(e){ MEMBERS.list = MEMBERS.list || []; toast('讀不到成員名單：'+e.message,true); }
  if (ED && Array.isArray(ED._to) && $('#edBody')) drawEditor();
  return MEMBERS.list;
}
function startAsgWatch(){
  const m = window.Cloud && Cloud.current(); if (!m) return;
  Cloud.watchAssignments(async x => {
    const r = await api('/api/asg/sync', { ...x, uid:m.uid });
    for (const p of (r.push||[])) Cloud.setAsgStatus(p.id, p.occ, p.s).catch(()=>{});
    for (const p of (r.pruneAsg||[])) Cloud.pruneAsg(p.id, p.paths).catch(()=>{});
    healOk();
    for (const f of (r.fresh||[])) toast(`📋 ${f.from} 指派給你：${f.name}`);
    if ($('#sheet').classList.contains('on') && $('#asgBody')) { await load(); drawAssign(); }
  }, err => cloudLost('指派', err));
}
function openAssign(){
  sheet('👤 我指派的任務', '<div id="asgBody" style="display:flex;flex-direction:column;gap:10px"></div>', '<button class="btn pri" id="asgNew">＋ 指派新任務</button>');
  $('#asgNew').onclick=()=>{ openEditor(null); ED._to=[]; loadMembers(); drawEditor(); };
  drawAssign();
}
function drawAssign(){
  const list = S.sent||[], box=$('#asgBody'); if (!box) return;
  const st = { done:'✓', wait:'⏳', late:'⚠', plan:'🔁' };
  box.innerHTML = (list.length ? list.map(a=>{ const late=a.people.some(p=>p.state==='late'), dn=a.people.filter(p=>p.state==='done'||p.state==='plan').length;
    return `<div class="asc ${late?'late':''}"><div class="an">${esc(a.name)}</div>
      <div class="hint">${esc(a.freq)}${a.remind?`　⏰ ${a.remind==='day'?'當天':esc(a.remind)}`:''}${a.due?`　截止 ${esc(a.due)}`:''}</div>
      ${a.last?`<div class="hint">${esc(a.lastLabel)}：完成 ${dn}/${a.people.length}${a.next?`　下一次 ${esc(a.next)}`:''}</div>
      <div class="ppl">${a.people.map(p=>`<span class="pp ${p.state}" title="${p.state==='done'?esc(p.at)+' 完成':p.state==='plan'?'排進他自己的日常：'+esc(p.at):p.state==='late'?'逾時還沒完成':'還沒完成'}">${st[p.state]} ${esc(p.name)}${p.state==='done'&&p.at?` <small>${esc(p.at.split(' ')[1]||'')}</small>`:''}${p.state==='plan'?` <small>排進日常：${esc(p.at)}</small>`:''}</span>`).join('')}</div>`
      : `<div class="hint">還沒到時間${a.next?`，第一次是 ${esc(a.next)}`:''}</div><div class="ppl">${a.people.map(p=>`<span class="pp">${esc(p.name)}</span>`).join('')}</div>`}
      <div class="acts"><button class="sb" data-ae="${a.id}">修改</button><button class="sb" data-ad="${a.id}" style="color:#8A2F17">刪除</button></div></div>`; }).join('')
    : `<div class="hint" style="text-align:center;padding:18px 0">還沒有指派任何任務。<br>按下面「＋ 指派新任務」，或在新增任務時選「👥 指派給別人」。</div>`)
    + `<div class="hint">✓ 完成　⏳ 還沒做　⚠ 過了截止時間還沒做　🔁 他排進自己的日常了。指派給你的任務，會直接出現在你的清單裡，標著 👤 和指派人的名字。</div>`;
  box.querySelectorAll('[data-ae]').forEach(b=>b.onclick=()=>{ const a=list.find(x=>x.id===b.dataset.ae); if(!a) return;
    openEditor({ ...blankTask(), ...a.task, id:'', _asgId:a.id, _to:[...a.to] }); loadMembers(); });
  box.querySelectorAll('[data-ad]').forEach(b=>b.onclick=async()=>{
    if (b.dataset.sure!=='1'){ b.dataset.sure='1'; b.textContent='確定刪除？'; return; }
    try{ await Cloud.unassign(b.dataset.ad); toast('已刪除，大家的清單上也會拿掉'); }catch(e){ toast('刪不掉：'+e.message,true); } });
}
$('#bMore').onclick=openMenu;

/* 成員管理（管理者） */
let MBX = '', HL = {}, MBE = '', USE = null;
/* ☁ 雲端空間：免費方案 1 GB。圖片佔大部分，文字資料很小 */
const QUOTA = 1024**3;
const mb = n => n >= 1024**3 ? (n/1024**3).toFixed(2)+' GB' : (n/1024**2).toFixed(n < 10*1024**2 ? 1 : 0)+' MB';
async function cloudUsage(){
  const img = await Cloud.imgUsage();
  let bg = 0, bgN = 0; for (const h of Object.values(HL)) if (h.pc && h.pc.bg) { bg += h.pc.bg.bytes||0; bgN += h.pc.bg.n||0; }
  const text = ((NT.list||[]).length*3 + (STK||[]).length*4 + Object.keys(HL).length*30) * 1024;   // 便籤、庫存、每人清單：粗估
  return { img, bg, bgN, text, total: img.bytes + bg + text, at: Date.now() };
}
async function drawUsage(){
  const el = $('#mbUse'); if (!el) return;
  try { if (!USE || Date.now()-USE.at > 10*60*1000) USE = await cloudUsage(); } catch(e){ el.innerHTML = `<div class="hint">雲端空間讀不到：${esc(e.message)}</div>`; return; }
  const p = USE.total / QUOTA, pc = Math.max(1, Math.round(p*100));
  el.innerHTML = `<div class="qa use ${p>=.8?'bad':p>=.6?'amb':''}"><div class="set"><div>☁ 雲端空間（免費方案 1 GB）<small>約 ${mb(USE.total)}，用了 ${pc}%${p>=.8?'・快滿了，可以清掉舊便籤的圖片或背景圖片':p>=.6?'・用了一半以上，留意一下':''}</small></div></div>
    <div class="bar"><i style="width:${Math.min(100,pc)}%"></i></div>
    <div class="hint">便籤圖片 ${USE.img.n} 張 ${mb(USE.img.bytes)}・背景圖片 ${USE.bgN} 張 ${mb(USE.bg)}・文字資料約 ${mb(USE.text)}<br>是估計值；背景圖片只算到已經更新到新版、打開過清單的人。</div></div>`;
}
const verNum = v => String(v||'').split('.').map(Number).reduce((a,x)=>a*1000+(x||0),0);
function agoText(iso){ const m = Math.round((Date.now()-new Date(iso))/60000); if (!(m>=0)) return ''; if (m<2) return '剛剛'; if (m<60) return m+' 分鐘前'; const h=Math.round(m/60); if (h<24) return h+' 小時前'; return Math.round(h/24)+' 天前'; }
const UPD_EV = { dl:'下載好', start:'剛打開就裝', click:'按了更新', quit:'關掉時裝', skip:'⚠ 關機時跳過不裝', ok:'✓ 新版開好了', manual:'手動重裝' };
function healthLine(m, h){
  if (!h) return `<div class="hl"><span class="hint">還沒有回報（他更新到 4.12 以後打開清單就會出現）</span></div>`;
  const pc = h.pc, web = h.web, errs = [...(pc&&pc.errs||[]).map(x=>({...x,k:'pc'})), ...(web&&web.errs||[]).map(x=>({...x,k:'web'}))];
  const old = pc && verNum(pc.ver) < verNum(S.version);
  const stale = pc && Date.now()-new Date(pc.at) > 3*864e5;
  return `<div class="hl">
    ${pc?`<span class="${old?'bad':''}" title="${esc(pc.os||'')}">💻 v${esc(pc.ver)}${pc.portable?'（免安裝版）':''}${old?' ・舊版':''}</span><span class="${stale?'bad':''}">最後上線 ${agoText(pc.at)}</span>`:'<span>💻 沒有用電腦版</span>'}
    ${web?`<span>📱 ${agoText(web.at)}</span>`:''}
    ${errs.length?`<button class="sb errb" data-me="${m.uid}">⚠ ${errs.length} 筆錯誤</button>`:''}</div>
    ${pc&&(pc.upd||[]).length?`<div class="hl updlog" title="更新紀錄（最近幾次）">🔄 ${pc.upd.map(x=>`${esc(new Date(x.t).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}))} ${esc(UPD_EV[x.e]||x.e)}${x.v?' v'+esc(x.v):''}`).join(' → ')}</div>`:''}
    ${MBE===m.uid&&errs.length?`<div class="qa errlist">${errs.map(e=>`<div><b>${esc(new Date(e.t).toLocaleString('zh-TW',{hour12:false}))}</b> ${e.k==='web'?'📱':'💻'} ${esc(e.m)}</div>`).join('')}
      <div style="display:flex;gap:6px;justify-content:flex-end"><button class="mini" data-mecopy="${m.uid}">複製（貼給 Claude 看）</button><button class="mini" data-meclr="${m.uid}">清除</button></div></div>`:''}`;
}
async function openMembers(){
  sheet('管理成員', '<div id="mbBody" style="display:flex;flex-direction:column;gap:8px"><div class="hint">讀取中…</div></div>', '');
  drawMembers();
}
/* 📊 大家的使用狀況（管理者）：每台電腦每天一筆，放在 health/{uid}.use */
const USE_NAME = { 'app.start':'打開程式', done:'打勾完成', task:'新增／修改任務', 'task/delete':'刪掉任務', 'task/restore':'復原刪掉的任務', snooze:'延後', settings:'改設定',
  'quick/add':'快速新增', promote:'臨時便利貼轉任務', 'board/open':'打開白板', 'leave/preview':'看請假交接', 'leave/handoff':'請假交接', 'tasks/all':'看全部任務', test:'試跑任務的動作',
  'backup/save':'手動備份', 'backup/restoreTask':'從備份找回任務', 'backup/read':'看備份', 'teambk/read':'看團隊總備份', 'teambk/folder':'打開團隊備份資料夾', 'backup/folder':'打開備份資料夾',
  'ai/guide':'AI 金鑰教學', 'learn/ack':'學習模式回答', 'learn/auto':'學習模式自動', 'learn/forget':'學習模式忘記', 'cloud/backup':'雲端備份', folder:'打開資料夾', 'update/install':'裝更新', window:'視窗操作',
  seen:'看過說明', 'prefs/bgSave':'換背景圖', 'ime/set':'輸入法相容模式',
  'stock.adjust':'庫存 ＋／－', 'stock.set':'盤點', 'stock.recount':'盤點（換單位）', 'stock.add':'進貨', 'stock.used':'整批用完', 'stock.plan':'新增預計扣除', 'stock.unplan':'取消預計扣除',
  'stock.packs':'改單位／包裝', 'stock.use':'設每天用量', 'stock.watch':'訂／取消叫貨提醒', 'stock.ordered':'按「已叫貨」', 'stock.restore':'庫存復原', 'stock.editBatch':'改某一批', 'stock.ack':'到期回答「還有」',
  'board.saveNote':'存便籤', 'board.stockSave':'新增／修改品項', 'board.trashNote':'丟便籤', 'board.moveNote':'移動便籤', 'board.confirmNote':'確認便籤', 'board.stockMove':'品項換欄', 'board.stockTrash':'丟品項',
  'board.saveStockCats':'改小類', 'board.saveOffDays':'改不開伙的日子', 'board.stockLog':'看異動紀錄', 'board.noteImgPut':'貼圖片',
  'ui.board.search':'白板搜尋', 'ui.board.undo':'白板復原', 'ui.board.level':'換包裝顯示層', 'ui.board.catFilter':'小類篩選', 'ui.board.kind.food':'切到食材', 'ui.board.kind.supply':'切到資材',
  'ui.board.mode.notes':'切到便籤', 'ui.board.mode.stock':'切到庫存',
  'ui.menu.board':'選單：便籤白板', 'ui.menu.stock':'選單：庫存', 'ui.menu.asg':'選單：指派任務', 'ui.menu.all':'選單：全部任務', 'ui.menu.leave':'選單：請假交接', 'ui.menu.team':'選單：團隊進度', 'ui.menu.backup':'選單：備份', 'ui.menu.phone':'選單：手機版', 'ui.menu.intro':'選單：功能介紹' };
const AL_PH = { remind:'提醒', final:'最後提醒', overdue:'逾時', stock:'到期', order:'叫貨', info:'通知', update:'更新', detect:'做完了嗎', updfail:'更新失敗' };
const AL_ACT = { done:'往右滑', snooze:'延後', quiet:'先不要吵', dismiss:'知道了', notyet:'還沒', ack:'還有', later:'晚點', open:'打開' };
const SET_NAME = { name:'名字', opacity:'透明度', bgClear:'背景清晰度', fontScale:'字體大小', bgOn:'背景圖', bgInterval:'背景換圖時間', onTop:'視窗在最上層', autostart:'開機自動開',
  width:'寬度', heightPct:'高度', shutdownCheck:'關機前檢查', toast:'小提示', learn:'學習模式', snoozeMin:'延後幾分鐘', nick:'暱稱' };
const useName = k => USE_NAME[k] || (k.startsWith('alarm.') ? (([, p, a]) => `卡片「${AL_PH[p] || p}」${AL_ACT[a] || a}`)(k.split('.')) : k.startsWith('ui.menu.') ? '選單：' + k.slice(8) : k);
function openUsage(list){
  const names = Object.fromEntries(list.map(m => [m.uid, m.name])), days = [7, 14];
  let N = 7;
  const draw = () => {
    const cut = new Date(Date.now() - N * 864e5).toISOString().slice(0, 10);
    const tot = {}, who = {}, hours = Array(24).fill(0), sets = [], errs = [], people = [];
    for (const [uid, h] of Object.entries(HL)) {
      const u = Object.entries(h.use || {}).filter(([d]) => d >= cut); if (!u.length) continue;
      let n = 0, e = 0; const mine = {};
      for (const [d, x] of u) { for (const [k, c] of Object.entries(x.c || {})) { tot[k] = (tot[k] || 0) + c; mine[k] = (mine[k] || 0) + c; (who[k] = who[k] || new Set()).add(uid); n += c; }
        (x.h || []).forEach((c, i) => hours[i] += c); e += x.err || 0;
        for (const st of x.set || []) sets.push({ ...st, uid }); for (const m of x.errs || []) errs.push({ d, m, uid }); }
      people.push({ uid, name: names[uid] || h.name || '?', days: u.length, n, e, ver: (u[u.length - 1][1] || {}).ver || (h.pc || {}).ver || '', top: Object.entries(mine).filter(([k]) => k !== 'app.start').sort((a, b) => b[1] - a[1]).slice(0, 3) });
    }
    people.sort((a, b) => b.n - a.n);
    const rank = Object.entries(tot).sort((a, b) => b[1] - a[1]), mx = Math.max(1, ...hours);
    const unused = Object.keys(USE_NAME).filter(k => !tot[k]);
    sets.sort((a, b) => (b.t || '').localeCompare(a.t || ''));
    $('#usgBody').innerHTML = `
      <div class="line">${days.map(d => `<button class="mini ${d === N ? 'pri' : ''}" data-un="${d}">最近 ${d} 天</button>`).join('')}</div>
      ${!people.length ? '<div class="hint">還沒有資料。大家更新到新版之後，隔天開機會傳前一天的，之後每 3 小時更新一次。</div>' : `
      <span class="lab">👥 每個人（${people.length} 人有資料）</span>
      ${people.map(p => `<div class="set"><div>${esc(p.name)}<small>用了 ${p.days} 天・操作 ${p.n} 次${p.e ? `・<b style="color:#B23A1C">出錯 ${p.e} 次</b>` : ''}${p.ver ? `・v${esc(p.ver)}` : ''}${p.top.length ? `<br>最常用：${p.top.map(([k, c]) => `${esc(useName(k))} ${c}`).join('、')}` : ''}</small></div></div>`).join('')}
      <span class="lab">🏆 功能排行（全部人加起來）</span>
      ${rank.slice(0, 25).map(([k, c]) => `<div class="urow"><span>${esc(useName(k))}</span><span class="ubar" style="width:${Math.max(4, c / rank[0][1] * 100)}%"></span><b>${c}</b><small>${who[k].size} 人</small></div>`).join('')}
      ${unused.length ? `<span class="lab">💤 最近 ${N} 天沒人用過的功能</span><div class="hint" style="text-align:left">${unused.map(k => esc(USE_NAME[k])).join('、')}</div>` : ''}
      <span class="lab">🕘 什麼時候在用（每小時的操作次數）</span>
      <div class="uhrs">${hours.map((c, i) => `<div title="${i} 點：${c} 次"><i style="height:${Math.round(c / mx * 100)}%"></i><small>${i % 3 === 0 ? i : ''}</small></div>`).join('')}</div>
      ${sets.length ? `<span class="lab">⚙ 最近改過的設定</span>${sets.slice(0, 30).map(st => `<div class="hint" style="text-align:left">${esc((st.t || '').slice(5, 16).replace('T', ' '))}・${esc(names[st.uid] || '?')}・${esc(SET_NAME[st.k] || st.k)}：${esc(st.from)} → ${esc(st.to)}</div>`).join('')}` : ''}
      ${errs.length ? `<span class="lab">⚠ 錯誤訊息</span>${errs.slice(0, 20).map(x => `<div class="hint" style="text-align:left">${esc(x.d.slice(5))}・${esc(names[x.uid] || '?')}：${esc(x.m)}</div>`).join('')}` : ''}`}`;
    $('#usgBody').querySelectorAll('[data-un]').forEach(b => b.onclick = () => { N = +b.dataset.un; draw(); });
  };
  sheet('📊 大家的使用狀況', '<div id="usgBody" style="display:flex;flex-direction:column;gap:6px"></div>', ''); draw();
}
async function drawMembers(){
  let list=[];
  try { list = await Cloud.listMembers(); } catch(e){ $('#mbBody').innerHTML=`<div class="err">${esc(e.message)}</div>`; return; }
  try { HL = await Cloud.listHealth(); } catch(e){ HL = {}; }
  const meId = Cloud.current() && Cloud.current().uid;
  $('#mbBody').innerHTML = `
    <div class="qa"><span class="lab">新增成員</span>
      <select class="inp" id="mbS">${Cloud.SITES.map(x=>`<option value="${x}" ${x===Cloud.site()?'selected':''}>${x==='其他'?'其他（不屬於任何據點）':x+'據點'}</option>`).join('')}</select>
      <input class="inp" id="mbN" placeholder="名字，例如：王小明">
      <input class="inp" id="mbB" inputmode="numeric" maxlength="8" placeholder="生日 8 碼，例如：19860312（也是他的密碼）">
      <label class="cb"><input type="checkbox" id="mbA"> 也設成管理者（可以新增、停用別人）</label>
      <button class="mini pri" id="mbGo">新增</button><div class="err" id="mbE" style="text-align:left"></div></div>
    <div id="mbUse"></div>
    <button class="mini" id="mbStat">📊 大家的使用狀況（哪些功能常用、沒人用、誰常出錯、改了什麼設定）</button>
    <span class="lab" style="margin:4px 0 0">目前 ${list.length} 人</span>
    ${list.map((m,i)=>`${i===0||list[i-1].site!==m.site?`<span class="lab" style="margin:6px 0 0">${esc(m.site||'其他')}</span>`:''}<div class="mrow ${m.active===false?'off':''}"><span class="mn">${esc(m.name)}</span>
      <select class="sb" data-ms="${m.uid}" style="height:30px;border:none" title="改據點">${Cloud.SITES.map(x=>`<option ${x===(m.site||'其他')?'selected':''}>${x}</option>`).join('')}</select>
      ${m.role==='admin'?'':`<button class="sb job ${m.job==='總務'?'g':''}" data-mj="${m.uid}" title="職務：決定庫存平常看食材還是資材（點一下切換）">${m.job==='總務'?'🧽 總務':'🥬 營養師'}</button>`}
      ${m.role==='admin'?'<span class="tag">管理者</span>':`<button class="sb" data-mx="${m.uid}" title="另外也看得到哪些據點">${(m.sites||[]).length?'也看：'+esc(m.sites.join('、')):'＋據點'}</button>`}${m.active===false?'<span class="tag" style="background:#FBE3DC;color:#8A2F17">已停用</span>':''}
      ${m.uid===meId?'<span class="hint">（你）</span>':`<button class="sb" data-mt="${m.uid}" data-on="${m.active!==false?'0':'1'}">${m.active!==false?'停用':'恢復'}</button>`}</div>
      ${healthLine(m, HL[m.uid])}
      ${MBX===m.uid?`<div class="qa" style="padding:10px 12px"><span class="hint">${esc(m.name)} 的主據點是 ${esc(m.site||'其他')}，另外也看得到（可以複選）：</span>
        <div class="chips">${Cloud.SITES.filter(x=>x!=='其他'&&x!==m.site).map(x=>`<button class="chip ${(m.sites||[]).includes(x)?'on':''}" data-mxs="${m.uid}" data-site="${x}">${x}</button>`).join('')}</div>
        <span class="hint">看得到＝那個據點的便籤白板和庫存表，他都能看、能改。</span></div>`:''}`).join('')}
    <div class="hint">登入方式：名字＋8 碼生日。停用的人登不進來，資料會保留，可以隨時恢復。<br>「＋據點」：讓他另外也看得到其他據點的便籤和庫存（例如林口的人也會去青山）。改了之後，他重開清單才會生效。</div>`;
  drawUsage();
  $('#mbStat').onclick=()=>openUsage(list);
  $('#mbGo').onclick=async()=>{ const b=$('#mbGo'); b.disabled=true; b.textContent='新增中…'; $('#mbE').textContent='';
    try{ await Cloud.addMember($('#mbN').value, $('#mbB').value.trim(), $('#mbA').checked?'admin':'member', $('#mbS').value); toast('新增好了'); drawMembers(); }
    catch(e){ $('#mbE').textContent=e.message; b.disabled=false; b.textContent='新增'; } };
  $('#mbBody').querySelectorAll('[data-ms]').forEach(sel=>sel.onchange=async()=>{
    try{ await Cloud.setMember(sel.dataset.ms,{site:sel.value}); toast('已改成 '+sel.value); drawMembers(); }catch(e){ toast(e.message,true); } });
  $('#mbBody').querySelectorAll('[data-mx]').forEach(b=>b.onclick=()=>{ MBX = MBX===b.dataset.mx ? '' : b.dataset.mx; drawMembers(); });
  $('#mbBody').querySelectorAll('[data-mj]').forEach(b=>b.onclick=async()=>{ const m=list.find(x=>x.uid===b.dataset.mj), job = m.job==='總務' ? '營養師' : '總務';
    try{ await Cloud.setMember(m.uid,{job}); m.job=job; toast(`${m.name} 改成${job}：庫存平常看${job==='總務'?'資材':'食材'}`); drawMembers(); }catch(e){ toast(e.message,true); } });
  $('#mbBody').querySelectorAll('[data-me]').forEach(b=>b.onclick=()=>{ MBE = MBE===b.dataset.me ? '' : b.dataset.me; drawMembers(); });
  $('#mbBody').querySelectorAll('[data-mecopy]').forEach(b=>b.onclick=()=>{ const h=HL[b.dataset.mecopy]||{}, m=list.find(x=>x.uid===b.dataset.mecopy);
    const t=[`${m.name}（${h.pc?'v'+h.pc.ver+' '+(h.pc.os||''):'沒有電腦版'}）`, ...[...(h.pc&&h.pc.errs||[]),...(h.web&&h.web.errs||[])].map(e=>`[${new Date(e.t).toLocaleString('zh-TW',{hour12:false})}] ${e.m}`)].join('\n');
    navigator.clipboard.writeText(t).then(()=>toast('複製好了')); });
  $('#mbBody').querySelectorAll('[data-meclr]').forEach(b=>b.onclick=async()=>{ try{ const h=HL[b.dataset.meclr]||{}; if (h.pc) await Cloud.clearHealthErrs(b.dataset.meclr,'pc'); if (h.web) await Cloud.clearHealthErrs(b.dataset.meclr,'web'); MBE=''; drawMembers(); }catch(e){ toast(e.message,true); } });
  $('#mbBody').querySelectorAll('[data-mxs]').forEach(b=>b.onclick=async()=>{
    const m = list.find(x=>x.uid===b.dataset.mxs), x = b.dataset.site, cur = m.sites||[];
    const sites = cur.includes(x) ? cur.filter(y=>y!==x) : [...cur, x];
    try{ await Cloud.setMember(m.uid,{sites}); toast(sites.length?`${m.name} 也看得到：${sites.join('、')}`:`${m.name} 只看得到 ${m.site}`); drawMembers(); }catch(e){ toast(e.message,true); } });
  $('#mbBody').querySelectorAll('[data-mt]').forEach(b=>b.onclick=async()=>{
    try{ await Cloud.setMember(b.dataset.mt,{active:b.dataset.on==='1'}); drawMembers(); }catch(e){ toast(e.message,true); } });
}

window.dl.onEvent(async e => {
  if (e.kind==='syncNeeded') pushNow();
  if (e.kind==='beforeQuit') (async()=>{   // 要關掉了：管理者再備份一次（最多等 7 秒），然後告訴主程式可以關了
    try { await Promise.race([teamBackup(true), new Promise(r=>setTimeout(r,7000))]); } catch(err){}
    api('/api/quit/ready');
  })();
  if (e.kind==='wake' && window.Cloud && Cloud.current() && CS.started) healSoon(15000);   // 電腦睡醒：把雲端的線全部重接一次
  if (e.kind==='boardWant') pushBoard();
  if (e.kind==='prefsDirty') pushPrefs();
  if (e.kind==='rpc') doRpc(e);
  if (e.kind==='news'){ if (document.body.classList.contains('collapsed')) await expand();
    const t = x => { const d=new Date(x.at); return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; };
    modal(`<div class="ct">📬 新消息（${e.items.length}）</div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow:auto">${e.items.map(x=>`<div class="res" style="flex-direction:column;align-items:flex-start;gap:2px"><span style="font-size:.78rem;color:var(--ink3)">${t(x)}　${esc(x.tag)}</span><b>${esc(x.name)}</b>${x.label?`<span class="hint">${esc(x.label)}</span>`:''}</div>`).join('')}</div>
      <button class="btn pri" id="nwOk" style="flex:none">都知道了</button>`);
    $('#nwOk').onclick=closeModal; }
  if (e.kind==='asgStatus' && window.Cloud && Cloud.current()) Cloud.setAsgStatus(e.id, e.occ, e.s).catch(err=>console.warn(err));
  if (e.kind==='updating'){ if (document.body.classList.contains('collapsed')) await expand();
    modal(`<div class="ct">⬇ 正在更新到 v${esc(e.version)}</div><div class="cs">下載好會自動重新打開，大約一分鐘，不用做任何事</div>
      <div class="bar" style="margin:4px 0"><i id="upBar" style="width:2%"></i></div><div class="hint" id="upPct" style="text-align:center">準備下載…</div>`); }
  if (e.kind==='updatingProgress'){ const b=$('#upBar'); if (b){ b.style.width=e.percent+'%'; $('#upPct').textContent=`已下載 ${e.percent}%`; } }
  if (e.kind==='updatingRestart'){ const p=$('#upPct'); if (p) p.textContent='下載完成，馬上重新打開…'; const b=$('#upBar'); if (b) b.style.width='100%'; }
  if (e.kind==='updatingFailed'){ if ($('#upBar')){ closeModal(); toast('這次更新沒成功，下次打開會再試', true); } }
  if (e.kind==='update') toast(`新版本 ${e.version} 已經下載好了，下次打開清單會自動更新（也可以到齒輪按「立刻更新」）`);
  if (e.kind==='swipe'){ await expand(); openSwipe(e); }
  if (e.kind==='remind'){ await expand(); openRemind(e.task); load(); }
  if (e.kind==='refresh'){ load(); healthSoon(); }
  if (e.kind==='newday'){ await load(); checkPromote(); }
  if (e.kind==='expand') expand();
  if (e.kind==='collapse') collapse();
  if (e.kind==='add'){ await expand(); openEditor(null); }
  if (e.kind==='msg') toast(e.text, e.bad);
});
(async function start(){
  await load();
  if (!S) return;
  if (S.collapsed){ document.body.classList.add('collapsed'); $('#panel').classList.add('away'); }
  if (S.firstRun && S.collapsed) await expand();
  if (!window.Cloud || S.cloud.localOnly){ afterReady(); }
  else {
    const m = await Cloud.ready();
    if (m && !m.offline) { await cloudStart(); afterReady(); }
    else if (m && m.offline) { setSync('off'); afterReady(); }      // 之前登入過、現在沒網路：先用這台的資料
    else if (S.cloud.uid && S.cloud.remember === false) { await api('/api/cloud/unbind'); await load(); if (S.collapsed) await expand(); openLogin(); }
    else if (S.cloud.uid) { afterReady(); setTimeout(()=>toast('登入過期了，請到齒輪重新登入，才能同步', true), 2500); }
    else { if (S.collapsed) await expand(); openLogin(); }
  }
  setInterval(()=>{ if (!$('#sheet').classList.contains('on')) load(); }, 60000);
})();

/* ── 📊 團隊進度（管理者）：每個人今天做了幾件、哪些過了時間還沒做 ── */
async function openTeamBoard(){
  sheet('📊 團隊進度', '<div id="tbBody" style="display:flex;flex-direction:column;gap:8px"><div class="hint">讀取中…</div></div>', '');
  let list=[], hl={};
  try { [list, hl] = await Promise.all([Cloud.listMembers(), Cloud.listHealth()]); } catch(e){ $('#tbBody').innerHTML=`<div class="err">${esc(e.message)}</div>`; return; }
  const td = todayStr(), act = list.filter(m=>m.active!==false);
  const row = m => { const h = hl[m.uid]||{}, t = h.pc && h.pc.today, fresh = t && t.date===td;
    if (!fresh) return `<div class="tbr off"><b>${esc(m.name)}</b><span class="hint">${h.pc?`今天還沒打開電腦版${h.pc.at?'（最後上線 '+agoText(h.pc.at)+'）':''}`:'還沒有回報（要更新到 4.14 以後）'}</span></div>`;
    const p = t.total ? Math.round(t.done/t.total*100) : 100;
    return `<div class="tbr ${t.late.length?'late':''}"><div class="tbh"><b>${esc(m.name)}</b><span>${t.done}／${t.total}</span><span class="hint">${agoText(h.pc.at)}</span></div>
      <div class="bar"><i style="width:${p}%"></i></div>
      ${t.late.length?`<div class="tbl">⚠ 過了時間還沒做：${t.late.map(esc).join('、')}</div>`:''}
      ${t.left.length?`<details><summary class="hint">還沒做 ${t.left.length} 件</summary><div class="hint">${t.left.map(esc).join('、')}</div></details>`:''}</div>`; };
  const sites = [...new Set(act.map(m=>m.site||'其他'))];
  $('#tbBody').innerHTML = `<div class="hint">每個人電腦上「今天」那一區的進度，打勾後大約一分鐘會更新。只看得到件數和事情的名字，看不到備註和檔案。</div>
    ${sites.map(st=>`<span class="lab" style="margin:6px 0 0">${esc(st)}</span>${act.filter(m=>(m.site||'其他')===st).map(row).join('')}`).join('')}
    <button class="mini" id="tbAsg">👤 我指派出去的，誰做了沒</button>
    <button class="mini" id="tbRe">重新整理</button>`;
  $('#tbAsg').onclick=()=>{ closeSheet(); setTimeout(openAssign, 350); };
  $('#tbRe').onclick=()=>openTeamBoard();
}
