// 主畫面：設定（齒輪）、備份
// 這幾個檔案依序載入、共用同一個全域範圍（見 index.html 最下面）
/* ── 設定（齒輪） ── */
function sw(id, on){ return `<label class="sw"><input type="checkbox" id="${id}" ${on?'checked':''}><i></i></label>`; }
/* ── 💾 備份：每週自動存一份在這台電腦（自己的清單＋看得到的便籤、庫存、成員），留 12 份 ── */
let STKOK = false;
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
    ${stock.length?`<span class="lab">📦 庫存品項（${stock.length}）</span>${stock.map(x=>row('s',x.id,x.name,`${x.site}・${SLtotal(x)} ${x.unit||''}`)).join('')}`:''}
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
         <div class="line">${c.role==='admin'?'<button class="mini pri" id="stTeamB" style="flex:1">📊 團隊進度</button><button class="mini pri" id="stMembers" style="flex:1">管理成員</button>':''}<button class="mini" id="stLogout" style="flex:1">登出</button></div>`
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
    ${G('backup','💾 備份','每週自動備份、找回刪掉的東西',`<div id="bkBox"><div class="hint">讀取中…</div></div>`)}
    ${G('other','⚙ 其他','開機、手機、更新、說明',`
      <div class="set"><div>開機自動打開</div>${sw('stAuto', s.autostart)}</div>
      <button class="mini pri" id="stPhone">📱 想在手機上用嗎？</button>
      <button class="mini" id="stChk">檢查更新</button>
      <button class="mini" id="stLog">更新紀錄（每一版改了什麼）</button>
      <button class="mini" id="stTour">再看一次新手導覽</button>
      ${c.uid?'<button class="mini" id="stTeam">👥 團隊功能介紹（白板、庫存、派任務）</button>':''}
      ${c.uid?'<button class="mini" id="stLeave">🏖 請假交接（把那幾天的事寄給代理人）</button>':''}
      <div class="line"><button class="mini" id="stData" style="flex:1">打開紀錄資料夾</button><button class="mini" id="stQuit" style="flex:1;color:#8A2F17">結束程式</button></div>`)}
    <div class="hint" style="text-align:center">每日工作清單 v${esc(S.version)}　｜　完成紀錄在「紀錄資料夾」裡的 完成紀錄.csv<br>右下角工作列的圖示按右鍵也能找到選單</div>`, '');
  document.querySelectorAll('details.sg').forEach(d=>d.ontoggle=()=>{ d.open?SETG.add(d.dataset.g):SETG.delete(d.dataset.g); if (d.open && d.dataset.g==='backup') drawBackup(); });
  if (SETG.has('backup')) drawBackup();
  const put = async (k,v)=>{ S.settings[k]=v; applyLook(); await api('/api/settings',{[k]:v}); };
  const sn=$('#stName'); if (sn) sn.onchange=async ev=>{ const v=ev.target.value.trim(); if (c.uid) await put('nick', v===s.name?'':v); else { await put('name', v); await put('nick', ''); } render(); toast(v?`好，之後叫你「${v}」`:'改回用登入的名字'); };
  const sm=$('#stMembers'); if (sm) sm.onclick=()=>openMembers();
  const stb=$('#stTeamB'); if (stb) stb.onclick=()=>openTeamBoard();
  const so=$('#stLogout'); if (so) so.onclick=doLogout;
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
  $('#stPhone').onclick=()=>openPhone();
  const slv=$('#stLeave'); if (slv) slv.onclick=()=>{ closeSheet(); setTimeout(openLeave, 350); };
  const stt=$('#stTeam'); if (stt) stt.onclick=()=>{ closeSheet(); setTimeout(openTeamIntro, 350); };
  $('#stTour').onclick=()=>{ closeSheet(); setTimeout(startTour, 380); };
  $('#stQuit').onclick=async()=>{ closeSheet(); await api('/api/window',{action:'quit'}); };
}

