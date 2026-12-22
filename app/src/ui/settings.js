// 主畫面：設定（齒輪）、備份
// 這幾個檔案依序載入、共用同一個全域範圍（見 index.html 最下面）
/* ── 設定（齒輪） ── */
function sw(id, on){ return `<label class="sw"><input type="checkbox" id="${id}" ${on?'checked':''}><i></i></label>`; }
/* ── 💾 備份：每週自動存一份在這台電腦（自己的清單＋看得到的便籤、庫存、成員），留 12 份 ── */
let STKOK = false;
window.IMEC = false; api('/api/ime/get').then(r=>{ window.IMEC = !!r.on; }).catch(()=>{});
async function backupNow(){
  const c = Cloud.current && Cloud.current();
  let members = []; if (c && c.role==='admin') try { members = await Cloud.listMembers(); } catch(e){}
  return api('/api/backup/save', { by: c ? c.name : '', notes: NT.list, stock: STK, members });
}
async function autoBackup(){
  try {
    if (window.Cloud && Cloud.current() && !(NT.loaded && STKOK)) return;   // 雲端資料還沒讀進來，等一下
    const st = await api('/api/backup/status');
    if (st.last && Date.now() - new Date(st.last) < 7*864e5) return;
    const r = await backupNow(); if (!r.ok) console.warn('備份：', r.msg);
  } catch(e){ console.warn(e); }
}
setTimeout(autoBackup, 90*1000); setInterval(autoBackup, 3*3600*1000);   // 沒登入的也會備份自己的清單
let BKV = null;   // 正在看的那份備份
/* 🔔 我訂的叫貨提醒：在白板的品項裡按「需要叫貨提醒」的，都列在這裡，可以一次取消 */
function drawWatch(){
  const box = $('#wtBox'); if (!box) return; const me = Cloud.current() || {}, td = todayStr(), off = (STKCAT || {}).off;
  const mine = (STK || []).filter(x => !x.deleted && (x.watch || []).some(w => w.u === me.uid));
  box.innerHTML = mine.length ? mine.map(x => { const e = SL.stockEst(x, td, off);
      return `<div class="set"><div>${esc(x.name)}${x.spec?` <small style="display:inline">${esc(x.spec)}</small>`:''}<small>${esc(x.site)}・${e ? `估計剩 ${esc(SL.fmtQty(x, e.est))}${e.need ? '・該叫貨了' : ''}${x.ordered ? '・🛒 已叫貨' : ''}` : '還沒設每天用量（不會提醒）'}</small></div><button class="mini" data-unw="${esc(x.id)}">取消提醒</button></div>`; }).join('')
    : '<div class="hint">還沒有。在白板的庫存打開品項，按「🔕 需要叫貨提醒嗎？」就會加到這裡。</div>';
  box.querySelectorAll('[data-unw]').forEach(b => b.onclick = async () => { b.disabled = true;
    try { await Cloud.stockOp(b.dataset.unw, 'watch', { uid: me.uid, on: false, today: td }); toast('取消了'); } catch(e){ toast('沒取消到：' + e.message, true); b.disabled = false; return; }
    setTimeout(drawWatch, 600); });
}
/* ── 🗂 團隊總備份（只有管理者）：打開時、之後每 3 小時、關掉前各備一次，跟上一份一樣就不存，留 30 天 ──
   庫存、便籤本來就在管理者這台（0 次讀取）；每個人的清單、指派、成員一天讀一次；圖片每張只下載一次 */
let TBV = null, TBK = 'n';
async function teamBackup(force){
  const c = window.Cloud && Cloud.current();
  if (!c || c.role!=='admin') return { ok:false, msg:'只有管理者可以' };
  if (!(NT.loaded && STKOK)) return { ok:false, msg:'雲端資料還沒讀進來，等一下再試' };
  if (!force && Date.now() - (+localStorage.getItem('teamBkAt') || 0) < 3*3600e3) return { ok:true, skip:true };   // 3 小時內備過了
  const dump = await Cloud.teamDump();
  let members = []; try { members = await Cloud.listMembers(); } catch(e){ dump.errs.push('成員：'+e.message); }
  const owner = new Map(); for (const n of (NT.all||NT.list)) for (const i of (n.imgs||[])) owner.set(i, n.scope);
  for (const x of (STK||[])) for (const i of (x.imgs||[])) owner.set(i, x.site);   // 庫存品項的照片
  const need = (await api('/api/teambk/needImgs', { ids:[...owner.keys()] })).need || [];
  for (const id of need) { try { const t = await Cloud.noteImgGet(id,false), d = await Cloud.noteImgGet(id,true);
    if (t || d) await api('/api/teambk/putImg', { id, t, d, scope: owner.get(id) }); } catch(e){} }
  const r = await api('/api/teambk/save', { notes:(NT.all||NT.list), stock:STK, members, users:dump.users, asg:dump.asg, cats:STKCAT, by:c.name||'', errs:dump.errs });
  if (r.ok) localStorage.setItem('teamBkAt', String(Date.now()));
  if (dump.errs.length) api('/api/log', { m:'團隊備份：'+dump.errs.join('；') });
  return { ...r, errs: dump.errs };
}
async function drawTeamBk(){
  const box = $('#tbBox'); if (!box) return;
  const st = await api('/api/teambk/status');
  const fmt = f => f.name.replace(/^團隊備份-|\.json\.gz$/g,'').replace(/-(\d\d)(\d\d)$/,' $1:$2');
  box.innerHTML = `<div class="hint">自動把全團隊的庫存、便籤（含圖片）、每個人的清單、指派存一份在這台電腦：打開程式時、之後每 3 小時、關掉程式前各一次，跟上一份一樣就不多存，留 30 天。雲端自動清掉的東西（垃圾桶、舊紀錄），這裡照樣留到放滿 30 天。</div>
    <div class="set"><div>上次備份<small>${esc(st.last?agoText(st.last):'還沒備份過')}・${st.files.length} 份・圖片 ${st.imgs} 張</small></div><button class="mini pri" id="tbNow">現在備份</button></div>
    <button class="mini" id="tbDir">打開團隊備份資料夾</button>
    ${st.files.length?`<span class="lab" style="margin:4px 0 0">從團隊備份找回</span>
      <div class="line"><select class="inp" id="tbSel" style="flex:1;height:36px">${st.files.map(f=>`<option value="${esc(f.name)}" ${TBV&&TBV.name===f.name?'selected':''}>${esc(fmt(f))}</option>`).join('')}</select><button class="mini" id="tbOpen">打開</button></div>
      <div id="tbList"></div>`:''}`;
  $('#tbNow').onclick=async()=>{ const b=$('#tbNow'); b.disabled=true; b.textContent='備份中…';
    try { const r=await teamBackup(true); toast(!r.ok?'備份失敗：'+(r.msg||''):r.same?'跟上一份一樣，不用多存':(r.errs&&r.errs.length?'備份好了（'+r.errs.join('；')+'）':'備份好了'), !r.ok); } catch(e){ toast('備份失敗：'+e.message,true); }
    drawTeamBk(); };
  $('#tbDir').onclick=()=>api('/api/teambk/folder');
  const bo=$('#tbOpen'); if (bo) bo.onclick=async()=>{ const name=$('#tbSel').value; const r=await api('/api/teambk/read',{name}); if(!r.ok) return toast('打不開：'+(r.msg||''),true); TBV={name,data:r.data}; TBK='n'; drawTbList(); };
  if (TBV) drawTbList();
}
async function drawTbList(){
  const el = $('#tbList'); if (!el || !TBV) return;
  const d = TBV.data, when = new Date(d.at).toLocaleString('zh-TW',{hour12:false}), tag = `團隊備份 ${d.at.slice(5,10).replace('-','/')}`;
  const nm = new Map((d.members||[]).map(m=>[m.uid,m.name]));
  const kinds = [['n','📌 便籤'],['s','📦 庫存'],...(d.users||[]).map(u=>['u:'+u.uid,'📋 '+(nm.get(u.uid)||'（不明）')+' 的清單'])];
  let rows = '', hint = '';
  const row = (id, label, sub, btn) => `<div class="set"><div>${esc(label)}<small>${esc(sub)}</small></div><button class="mini" data-tb="${esc(id)}">${btn}</button></div>`;
  const sameN = (a,b) => a.title===b.title && (a.cond||'')===(b.cond||'') && JSON.stringify(a.imgs||[])===JSON.stringify(b.imgs||[]);
  const sameS = (a,b) => JSON.stringify([a.batches||[],a.unit||'',SL.packsOf(a),a.plans||[],a.name,a.spec||'',a.zone,a.cats||[]])===JSON.stringify([b.batches||[],b.unit||'',SL.packsOf(b),b.plans||[],b.name,b.spec||'',b.zone,b.cats||[]]);
  if (TBK==='n'){
    const now = new Map((NT.all||NT.list).map(n=>[n.id,n])), myU = 'u:'+((Cloud.current()||{}).uid||'');
    for (const n of (d.notes||[]).filter(n=>!n.deleted)) { const c = now.get(n.id), priv = String(n.scope||'').startsWith('u:') && n.scope !== myU;   // 別人的個人便條：只顯示是誰的，不顯示內容
      const t = priv ? '🔒 個人便條' : n.title.split('\n')[0].slice(0,40), sub = `${n.scope==='all'?'公司':priv?'個人':n.scope==='u:'+((Cloud.current()||{}).uid||'')?'我的':n.scope}・${n.authorName||''}${(n.imgs||[]).length?`・${n.imgs.length} 張圖`:''}`;
      if (!c || c.deleted) rows += row(n.id, t, sub+'・現在不見了', '找回');
      else if (!sameN(n,c)) rows += row(n.id, t, sub+'・後來被改過', '換回這版'); }
    hint = '「後來被改過」的換回去時，現在的內容會留在那張便籤的修改紀錄裡。';
  } else if (TBK==='s'){
    const now = new Map((STK||[]).map(x=>[x.id,x]));
    for (const x of (d.stock||[]).filter(x=>!x.deleted)) { const c = now.get(x.id), sub = `${x.site}・那時 ${SL.fmtQty(x, SLtotal(x))}`;
      if (!c || c.deleted) rows += row(x.id, x.name+(x.spec?' '+x.spec:''), sub+'・現在不見了', '找回');
      else if (!sameS(x,c)) rows += row(x.id, x.name+(x.spec?' '+x.spec:''), `${sub}・現在 ${SL.fmtQty(c, SLtotal(c))}`, '換回這版'); }
    hint = '換回的品項會在異動紀錄寫「復原「'+tag+'」」，看得到是誰從備份改回來的。';
  } else {
    const uid = TBK.slice(2), u = (d.users||[]).find(x=>x.uid===uid) || {};
    el.innerHTML = '<div class="hint">讀取他現在的清單…</div>';
    let cur = null; try { cur = await Cloud.userData(uid); } catch(e){ el.innerHTML = `<div class="hint">讀不到他現在的清單：${esc(e.message)}</div>`; return; }
    const has = new Set(((cur&&cur.tasks)||[]).map(t=>t.id)), td = todayStr();
    for (const t of (u.tasks||[])) if (!has.has(t.id) && (t.freq!=='once' || (t.date||'') >= td)) rows += row(t.id, t.name, t.freq==='once'?'單次 '+(t.date||''):'重複的工作', '找回');
    hint = '找回的事會直接出現在他的清單上（他的電腦開著的話幾秒內就看得到）。';
  }
  el.innerHTML = `<div class="hint">這份是 ${esc(when)} 備份的。</div>
    <div class="line"><select class="inp" id="tbKind" style="flex:1;height:36px">${kinds.map(([k,l])=>`<option value="${esc(k)}" ${k===TBK?'selected':''}>${esc(l)}</option>`).join('')}</select></div>
    ${(d.errs||[]).length?`<div class="hint">⚠ 這份有些沒備到：${esc(d.errs.join('；'))}</div>`:''}
    ${rows || '<div class="hint">跟現在一樣，沒有要找回的 👍</div>'}${rows&&hint?`<div class="hint">${esc(hint)}</div>`:''}`;
  $('#tbKind').onchange = e => { TBK = e.target.value; drawTbList(); };
  el.querySelectorAll('[data-tb]').forEach(b=>b.onclick=async()=>{
    b.disabled=true; const id=b.dataset.tb, old=b.textContent; b.textContent='處理中…';
    try{
      if (TBK==='n'){ const n=d.notes.find(x=>x.id===id), imgs=[];
        for (const i of (n.imgs||[])) { const x=await api('/api/teambk/img',{id:i}); if (x.ok) imgs.push(x); }
        await Cloud.restoreNote(n, imgs);
        if (imgs.length < (n.imgs||[]).length) toast(`找回了，但有 ${(n.imgs||[]).length-imgs.length} 張圖片備份裡沒有`, true); }
      else if (TBK==='s'){ const x=d.stock.find(y=>y.id===id), c=(STK||[]).find(y=>y.id===id);
        if (c && c.deleted) await Cloud.stockTrash(id,false);
        if (!c) { const nid = await Cloud.stockSave({...x}); if ((x.plans||[]).length) await Cloud.stockOp(nid,'restore',{ prev:{ plans:x.plans }, what:tag }); }
        else { await Cloud.stockSave({...x}, id); await Cloud.stockOp(id,'restore',{ prev:{ batches:x.batches||[], unit:x.unit||'', packs:SL.packsOf(x), plans:x.plans||[] }, what:tag }); } }
      else { const u=d.users.find(x=>x.uid===TBK.slice(2)), t=u.tasks.find(x=>x.id===id); await Cloud.restoreUserTask(u.uid, t); }
      b.textContent='找回了 ✓'; toast('找回來了');
    }catch(e){ b.disabled=false; b.textContent=old; toast(e.message,true); }
  });
}
async function drawBackup(){
  const box = $('#bkBox'); if (!box) return;
  const st = await api('/api/backup/status');
  const ago = st.last ? agoText(st.last) : '還沒備份過';
  box.innerHTML = `<div class="hint">每 7 天自動備份一次，存在這台電腦（不佔雲端空間），留最近 12 份，大約三個月。備份裡有：你自己的清單、看得到的便籤和庫存${Cloud.current&&Cloud.current()&&Cloud.current().role==='admin'?'、成員名單':''}。便籤的圖片不會備份。</div>
    <div class="set"><div>上次備份<small>${esc(ago)}</small></div><button class="mini pri" id="bkNow">現在備份</button></div>
    <button class="mini" id="bkDir">打開備份資料夾</button>
    ${st.files.length?`<span class="lab" style="margin:4px 0 0">找回刪掉的東西</span>
      <div class="line"><select class="inp" id="bkSel" style="flex:1;height:36px">${st.files.map(f=>`<option value="${esc(f.name)}" ${BKV&&BKV.name===f.name?'selected':''}>${esc(f.name.replace(/^週備份-|\.json$/g,'').replace(/-(\d\d)(\d\d)$/,' $1:$2'))}</option>`).join('')}</select><button class="mini" id="bkOpen">打開這份</button></div>
      <div id="bkList"></div>`:''}`;
  $('#bkNow').onclick=async()=>{ const b=$('#bkNow'); b.disabled=true; b.textContent='備份中…'; const r=await backupNow(); toast(r.ok?'備份好了':'備份失敗：'+(r.msg||''), !r.ok); drawBackup(); };
  $('#bkDir').onclick=()=>api('/api/backup/folder');
  const bo=$('#bkOpen'); if (bo) bo.onclick=async()=>{ const name=$('#bkSel').value; const r=await api('/api/backup/read',{name}); if(!r.ok) return toast('打不開：'+(r.msg||''),true); BKV={name,data:r.data}; drawBkList(); };
  if (BKV) drawBkList();
}
function drawBkList(){
  const el = $('#bkList'); if (!el || !BKV) return;
  const d = BKV.data, nowN = new Map(NT.list.map(n=>[n.id,n])), nowS = new Map((STK||[]).map(x=>[x.id,x])), nowT = new Set((S.tasks||[]).map(t=>t.id));
  const gone = (m, x) => !m.has(x.id) || (m.get(x.id).deleted && !x.deleted);
  const notes = (d.notes||[]).filter(n=>!n.deleted && gone(nowN, n));
  const stock = (d.stock||[]).filter(x=>!x.deleted && gone(nowS, x));
  const tasks = ((d.mine&&d.mine.tasks)||[]).filter(t=>!nowT.has(t.id) && t.freq!=='once' || (!nowT.has(t.id) && t.freq==='once' && t.date >= todayStr()));
  const row = (k, id, label, sub) => `<div class="set"><div>${esc(label)}<small>${esc(sub)}</small></div><button class="mini" data-bk="${k}" data-id="${esc(id)}">找回</button></div>`;
  el.innerHTML = `<div class="hint">這份是 ${esc(new Date(d.at).toLocaleString('zh-TW',{hour12:false}))} 備份的。下面是「那時候有、現在不見了」的東西：</div>
    ${tasks.length?`<span class="lab">📋 我的清單（${tasks.length}）</span>${tasks.map(t=>row('t',t.id,t.name,t.freq==='once'?'單次 '+(t.date||''):'重複的工作')).join('')}`:''}
    ${notes.length?`<span class="lab">📌 便籤（${notes.length}）</span>${notes.map(n=>row('n',n.id,n.title.split('\n')[0].slice(0,40),`${n.scope==='all'?'公司':n.scope}・${n.authorName||''}${(n.imgs||[]).length?'・圖片無法找回':''}`)).join('')}`:''}
    ${stock.length?`<span class="lab">📦 庫存品項（${stock.length}）</span>${stock.map(x=>row('s',x.id,x.name,`${x.site}・${SL.fmtQty(x, SLtotal(x))}`)).join('')}`:''}
    ${!tasks.length&&!notes.length&&!stock.length?'<div class="hint">沒有不見的東西 👍</div>':''}`;
  el.querySelectorAll('[data-bk]').forEach(b=>b.onclick=async()=>{
    b.disabled=true; const id=b.dataset.id, k=b.dataset.bk;
    try{
      if (k==='t'){ const t=d.mine.tasks.find(x=>x.id===id); const r=await api('/api/backup/restoreTask',{task:t}); if(!r.ok) throw new Error(r.msg||'沒找回來'); await load(); }
      if (k==='n'){ const n=d.notes.find(x=>x.id===id), cur=nowN.get(id);
        if (cur) await Cloud.trashNote(id,false); else await Cloud.saveNote({...n, imgs:[]}); }
      if (k==='s'){ const x=d.stock.find(y=>y.id===id), cur=nowS.get(id);
        if (cur) await Cloud.stockTrash(id,false); else await Cloud.stockSave({...x}); }
      b.textContent='找回了 ✓'; toast('找回來了');
    }catch(e){ b.disabled=false; toast(e.message,true); }
  });
}
const SLtotal = it => Math.round((it.batches||[]).reduce((s,b)=>s+(+b.qty||0),0)*1000)/1000;
const todayStr = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const SETG = new Set();   // 設定裡哪幾組是打開的（記住到關掉清單為止）
function openSettings(){
  const s=S.settings;
  const c=S.cloud||{};
  const G = (k, title, sub, body) => `<details class="sg" data-g="${k}" ${SETG.has(k)?'open':''}><summary><b>${title}</b><small>${sub}</small></summary><div class="sgb">${body}</div></details>`;
  sheet('設定', `
    <div class="qa" style="gap:6px">${c.uid
      ? `<div class="set"><div>👤 ${esc(c.name)}${c.role==='admin'?'（管理者）':''}<small>${esc(window.Cloud?Cloud.site():'')}・${esc(syncLabel()||'☁')}・資料存在雲端，換電腦登入也看得到</small></div></div>
         <div class="line">${c.role==='admin'?'<button class="mini pri" id="stMembers" style="flex:1">管理成員</button>':''}<button class="mini" id="stReconn" style="flex:1" title="庫存、指派看不到或不會更新的時候按">🔄 重新連線</button><button class="mini" id="stLogout" style="flex:1">登出</button></div>`
      : `<div class="set"><div>👤 還沒登入<small>現在資料只存在這台電腦</small></div></div><button class="mini pri" id="stLogin">登入</button>`}</div>
    ${S.updateReady?`<button class="mini pri" id="stUpd">新版本 ${esc(S.updateReady)} 已下載，立刻更新</button>`:''}
    <div><span class="lab">怎麼稱呼你${c.uid?'<span class="hint">　只改清單上打招呼的稱呼，登入用的名字不會變</span>':''}</span><input class="inp" id="stName" value="${esc((s.nick||'').trim()||s.name||'')}" placeholder="${esc(s.name||'例如：小杰')}"></div>
    ${G('remind','⏰ 提醒','通知、稍後提醒、關機檢查、學習模式',`
      <div class="set"><div>Windows 右下角通知</div>${sw('stToast', s.toast)}</div>
      <div class="set"><div>提醒卡片「稍後提醒」預設<small>往左滑時預設選這個，也可以每次自己挑</small></div><select class="inp" id="stSnz" style="width:auto;height:34px">${[[5,'5 分鐘'],[10,'10 分鐘'],[15,'15 分鐘'],[30,'30 分鐘'],[60,'1 小時'],[120,'2 小時']].map(([m,l])=>`<option value="${m}" ${(+s.snoozeMin||10)===m?'selected':''}>${l}</option>`).join('')}</select></div>
      <div class="set"><div>關機前檢查沒做完的<small>還有沒做完的會先跳出來問</small></div>${sw('stShut', s.shutdownCheck)}</div>
      <div class="set"><div>🔍 學習模式<small>學會每件事要用哪個檔案，用完會問你做完了沒。只存在這台電腦</small></div>${sw('stLearn', S.learn && S.learn.on)}</div>
      <button class="mini" id="stLearnV">看學習模式學到了什麼</button>`)}
    ${G('look','🎨 外觀','透明度、字、大小、背景圖片',`
      <div><span class="lab">底色濃淡 <span id="stOpV">${Math.round(s.opacity*100)}%</span><span class="hint">　越低越透明，看得到後面的桌面${S.bgs.length&&s.bgOn?'（有背景圖片時：圖片蓋住桌面的程度）':''}</span></span><input type="range" id="stOp" min="0.1" max="1" step="0.01" value="${s.opacity}"></div>
      <div><span class="lab">字的大小 <span id="stFsV">${Math.round(s.fontScale*100)}%</span></span><input type="range" id="stFs" min="0.85" max="1.3" step="0.05" value="${s.fontScale}"></div>
      <div><span class="lab">清單寬度 <span id="stWV">${s.width}</span></span><input type="range" id="stW" min="300" max="440" step="10" value="${s.width}"></div>
      <div><span class="lab">清單高度 <span id="stHV">${s.heightPct}%</span></span><input type="range" id="stH" min="40" max="100" step="5" value="${s.heightPct}"></div>
      <button class="mini" id="stPos">清單位置回到右上角</button>
      <div class="set"><div>永遠在最上層<small>不會被其他視窗蓋住</small></div>${sw('stTop', s.onTop)}</div>
      <div class="set"><div>背景圖片<small>${S.bgs.length?`資料夾裡有 ${S.bgs.length} 張`:'「背景圖片」資料夾是空的'}</small></div>${sw('stBg', s.bgOn)}</div>
      <div><span class="lab">背景圖片清楚程度 <span id="stClV">${Math.round((s.bgClear==null?.7:+s.bgClear)*100)}%</span><span class="hint">　越高圖片越清楚；字看不清楚就調低一點</span></span><input type="range" id="stCl" min="0" max="1" step="0.05" value="${s.bgClear==null?.7:s.bgClear}"></div>
      <div class="set"><div>多張圖片時，幾秒換一張</div><select class="inp" id="stBgI" style="width:110px;height:36px">${[10,30,60,300,900].map(v=>`<option value="${v}" ${+s.bgInterval===v?'selected':''}>${v<60?v+' 秒':(v/60)+' 分鐘'}</option>`).join('')}</select></div>
      <button class="mini" id="stBgF">打開「背景圖片」資料夾</button>
      ${S.cloud&&S.cloud.uid?'<div class="hint">☁ 外觀、背景圖片、Gemini 金鑰會跟著你的帳號：換電腦登入會自動帶過來，換別人登入會換成他的。</div>':''}`)}
    ${G('ai','✨ AI 小幫手',S.aiOn?`已設定（${esc(S.aiMask)}）`:'還沒設定',`
      <div class="set"><div>✨ AI 小幫手<small>${S.aiOn?`已設定（${esc(S.aiMask)}）`:'用一句話新增任務。需要你自己的 Gemini 金鑰，免費'}</small></div></div>
      ${S.aiOn?`<button class="mini" id="stKeyX">移除金鑰</button>`:`<div class="line"><input class="inp" id="stKey" type="password" placeholder="貼上個人 Gemini 金鑰（AIza 或 AQ. 開頭）"><button class="mini pri" id="stKeyGo">儲存</button></div>
      <button class="mini" id="stGuide">不知道在哪？點我，一步一步帶你拿</button>`}
      <div class="hint">金鑰用的是你自己 Google 帳號的免費額度。輸入的句子會送到 Google 處理，請不要打學生或同事的個資。</div>`)}
    ${(window.Cloud&&Cloud.current()) ? G('watch','🔔 我訂的叫貨提醒','快沒了會問你「叫貨了嗎？」的品項',`<div id="wtBox"></div>`) : ''}
    ${G('backup','💾 備份','每週自動備份、找回刪掉的東西',`<div id="bkBox"><div class="hint">讀取中…</div></div>`)}
    ${((window.Cloud&&Cloud.current())||{}).role==='admin' ? G('teambk','🗂 團隊總備份','全團隊每天一份，只有管理者看得到',`<div id="tbBox"><div class="hint">讀取中…</div></div>`) : ''}
    ${G('other','⚙ 其他','開機、更新、說明',`
      <div class="set"><div>開機自動打開</div>${sw('stAuto', s.autostart)}</div>
      <div class="set"><div>輸入法相容模式<small>注音每點一格就跳回英文的話，打開試試看（清單會自己重開一次）</small></div>${sw('stIme', window.IMEC)}</div>
      <button class="mini" id="stChk">檢查更新</button>
      <button class="mini" id="stLog">更新紀錄（每一版改了什麼）</button>
      <button class="mini" id="stTour">再看一次新手導覽</button>
      <div class="line"><button class="mini" id="stData" style="flex:1">打開紀錄資料夾</button><button class="mini" id="stQuit" style="flex:1;color:#8A2F17">結束程式</button></div>`)}
    <div class="hint" style="text-align:center">每日工作清單 v${esc(S.version)}　${esc(S.credit||'')}・程式製作 Claude${S.ab?`（${String.fromCharCode(21407,20316,32773)}：${esc(S.ab)}）`:''}　｜　完成紀錄在「紀錄資料夾」裡的 完成紀錄.csv<br>白板、庫存、指派、請假交接這些功能在上面的「⋯」</div>`, '');
  document.querySelectorAll('details.sg').forEach(d=>d.ontoggle=()=>{ d.open?SETG.add(d.dataset.g):SETG.delete(d.dataset.g); if (d.open && d.dataset.g==='backup') drawBackup(); if (d.open && d.dataset.g==='teambk') drawTeamBk(); if (d.open && d.dataset.g==='watch') drawWatch(); });
  if (SETG.has('backup')) drawBackup(); if (SETG.has('teambk')) drawTeamBk(); if (SETG.has('watch')) drawWatch();
  const put = async (k,v)=>{ S.settings[k]=v; applyLook(); await api('/api/settings',{[k]:v}); };
  const sn=$('#stName'); if (sn) sn.onchange=async ev=>{ const v=ev.target.value.trim(); if (c.uid) await put('nick', v===s.name?'':v); else { await put('name', v); await put('nick', ''); } render(); toast(v?`好，之後叫你「${v}」`:'改回用登入的名字'); };
  { const si=$('#stIme'); if (si) si.onclick=async()=>{ const on=!window.IMEC; toast(on?'打開輸入法相容模式，清單會重開一次…':'關掉輸入法相容模式，清單會重開一次…'); await api('/api/ime/set',{on}); }; }
  const sm=$('#stMembers'); if (sm) sm.onclick=()=>openMembers();
  const so=$('#stLogout'); if (so) so.onclick=doLogout;
  const sr=$('#stReconn'); if (sr) sr.onclick=async()=>{ sr.disabled=true; sr.textContent='連線中…'; clearTimeout(healT); healT=0; healN=0; await cloudHeal(); toast('重新連線好了'); sr.disabled=false; sr.textContent='🔄 重新連線'; };
  const sl=$('#stLogin'); if (sl) sl.onclick=()=>{ closeSheet(); readyDone=true; openLogin(); };
  const su=$('#stUpd'); if (su) su.onclick=()=>api('/api/update/install');
  const sc=$('#stChk'); if (sc) sc.onclick=async()=>{ sc.textContent='檢查中…'; const r=await api('/api/update/check'); sc.textContent = r.ok ? (r.newer?`有新版 ${r.latest}，下載中…`:'已經是最新版') : (r.msg||'檢查失敗'); };
  $('#stOp').oninput=ev=>{ $('#stOpV').textContent=Math.round(ev.target.value*100)+'%'; S.settings.opacity=+ev.target.value; applyLook(); };
  $('#stOp').onchange=ev=>put('opacity', +ev.target.value);
  $('#stCl').oninput=ev=>{ $('#stClV').textContent=Math.round(ev.target.value*100)+'%'; S.settings.bgClear=+ev.target.value; applyLook(); };
  $('#stCl').onchange=ev=>put('bgClear', +ev.target.value);
  $('#stFs').oninput=ev=>{ $('#stFsV').textContent=Math.round(ev.target.value*100)+'%'; S.settings.fontScale=+ev.target.value; applyLook(); };
  $('#stFs').onchange=ev=>put('fontScale', +ev.target.value);
  $('#stW').oninput=ev=>$('#stWV').textContent=ev.target.value;
  $('#stW').onchange=ev=>put('width', +ev.target.value);
  $('#stH').oninput=ev=>$('#stHV').textContent=ev.target.value+'%';
  $('#stH').onchange=ev=>put('heightPct', +ev.target.value);
  $('#stPos').onclick=()=>api('/api/window',{action:'resetPos'});
  $('#stBg').onchange=ev=>put('bgOn', ev.target.checked);
  $('#stBgI').onchange=ev=>put('bgInterval', +ev.target.value);
  $('#stTop').onchange=ev=>put('onTop', ev.target.checked);
  $('#stAuto').onchange=ev=>put('autostart', ev.target.checked);
  $('#stShut').onchange=ev=>put('shutdownCheck', ev.target.checked);
  $('#stToast').onchange=ev=>put('toast', ev.target.checked);
  $('#stSnz').onchange=ev=>put('snoozeMin', +ev.target.value);
  $('#stLearn').onchange=async ev=>{ if (!S.learn.asked) await api('/api/learn/ack',{on:ev.target.checked}); else await put('learn', ev.target.checked); await load(); toast(ev.target.checked?'學習模式開啟了':'學習模式關掉了'); };
  $('#stLearnV').onclick=()=>openLearn();
  $('#stBgF').onclick=()=>api('/api/folder',{which:'bg'});
  const kx=$('#stKeyX'); if(kx) kx.onclick=async()=>{ await api('/api/ai/clearKey'); await load(); openSettings(); toast('已移除金鑰'); };
  const kg=$('#stKeyGo'); if(kg) kg.onclick=async()=>{ kg.disabled=true; kg.textContent='檢查中…'; const r=await api('/api/ai/setKey',{key:$('#stKey').value}); kg.disabled=false; kg.textContent='儲存';
    if(r.ok){ await load(); openSettings(); toast('AI 小幫手設定好了！'); } else toast(r.msg||'這把金鑰不能用',true); };
  const gd=$('#stGuide'); if(gd) gd.onclick=()=>{ closeSheet(); api('/api/ai/guide'); };
  $('#stData').onclick=()=>api('/api/folder',{which:'data'});
  $('#stLog').onclick=()=>openChangelog();
  $('#stTour').onclick=()=>{ closeSheet(); setTimeout(startTour, 380); };
  $('#stQuit').onclick=async()=>{ closeSheet(); await api('/api/window',{action:'quit'}); };
}

