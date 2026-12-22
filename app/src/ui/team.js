// 主畫面：據點便籤、全部任務、學習模式
// 這幾個檔案依序載入、共用同一個全域範圍（見 index.html 最下面）
/* ── 據點便籤 ── */
const NT = { list:[], fresh:new Set(), seen:(()=>{ try{ return JSON.parse(localStorage.getItem('noteSeen')||'{}'); }catch(e){ return {}; } })() };
function myUid(){ const m = window.Cloud && Cloud.current(); return m ? m.uid : ''; }
function noteChanged(n){ const u=myUid(); return n.author===u && n.updatedBy && n.updatedBy!==u && !n.deleted && (n.updated||'') > (NT.seen[n.id]||n.created||''); }
function noteDot(){ const d=$('#noteDot'); if (d) d.style.display = NT.list.some(noteChanged) ? 'block' : 'none'; }
function startNotesWatch(){
  if (!(window.Cloud && Cloud.current())) return;
  Cloud.watchNotes(list => {
    // 個人便條（u:某人）只有本人看得到；管理者讀得到別人的只是為了團隊總備份，畫面上不顯示
    NT.all = list; NT.list = list.filter(n => !String(n.scope||'').startsWith('u:') || n.scope === 'u:'+myUid()); NT.loaded = true;
    const cut = Date.now() - 30*864e5;
    for (const n of list) if (n.deleted && n.deletedAt && new Date(n.deletedAt).getTime() < cut) { for (const i of (n.imgs||[])) Cloud.noteImgDel(i); Cloud.purgeNote(n.id).catch(()=>{}); }
    noteDot();
    pushBoard();
    // 別人改了我寫的便條 → Windows 通知（每次修改只通知一次）
    let nf = {}; try { nf = JSON.parse(localStorage.getItem('noteNotified')||'{}'); } catch(e){}
    const first = !localStorage.getItem('noteNotified');
    for (const n of list) if (noteChanged(n) && nf[n.id] !== n.updated) { nf[n.id] = n.updated; if (!first) api('/api/notify', { title: `✏ ${n.updatedByName} 修改了你的便條`, body: n.title }); }
    try { localStorage.setItem('noteNotified', JSON.stringify(nf)); } catch(e){}
  }, err => cloudLost('便籤', err));
}
let stkLate = 0;
function pushBoard(cache){
  const m = window.Cloud && Cloud.current(); if (!m) return;
  api('/api/board/notes', { notes: NT.list, stock: STK, me: { uid:m.uid, name:m.name||'', site:Cloud.site(), role:m.role||'', job:m.job||'', sites: Cloud.mySites() }, sites: Cloud.SITES||[], cache: !!cache, fresh: [...NT.fresh], cats: STKCAT });
}
// 庫存表：聽雲端，交給主程式（提醒到期）和白板
let STK = [];
let STKCAT = null, unsubCat = null;
function startStockWatch(){
  if (!(window.Cloud && Cloud.current())) return;
  if (!unsubCat) unsubCat = Cloud.watchStockCats(c => { STKCAT = c; pushBoard(); });
  Cloud.watchStock((list, fromCache) => {
    STK = list; STKOK = true; healOk();
    clearTimeout(stkLate); stkLate = 0;
    if (fromCache) { pushBoard(true);   // 先顯示這台暫存的；雲端的到了才自動扣、提醒、清垃圾桶
      stkLate = setTimeout(()=>{ stkLate = 0; Cloud.autoPlans(STK); pushBoard(); stockHousekeep(STK); }, 10000);   // 10 秒等不到雲端的，就先用暫存的照常處理
      return; }
    Cloud.autoPlans(list);
    const cut = Date.now() - 30*864e5;
    for (const it of list) if (it.deleted && it.deletedAt && new Date(it.deletedAt).getTime() < cut) Cloud.stockPurge(it.id).catch(()=>{});
    pushBoard();
    stockHousekeep(list);
  }, err => cloudLost('庫存', err));
}
/* 管理者一天一次：舊版塞在品項裡的紀錄搬出去（只做一次）、刪掉 14 天以前的異動紀錄 */
async function stockHousekeep(list){
  const c = Cloud.current(); if (!c || c.role !== 'admin') return;
  const td = todayStr(); if (localStorage.getItem('stkHK') === td) return; localStorage.setItem('stkHK', td);
  try { const n = await Cloud.migrateStockHist(list); if (n) console.log('紀錄搬家：', n); } catch(e){ console.warn('紀錄搬家：', e); }
  try { let k = 0, n; do { n = await Cloud.pruneStockLog(); k += n; } while (n === 400 && k < 4000); if (k) console.log('刪掉舊紀錄：', k); } catch(e){ console.warn('刪舊紀錄：', e); }
}
setInterval(() => { if (window.Cloud && Cloud.current() && STK.length) Cloud.autoPlans(STK); }, 10*60*1000);
function openBoard(prefill){
  NT.fresh = new Set(NT.list.filter(noteChanged).map(n=>n.id));
  for (const n of NT.list) if (NT.fresh.has(n.id)) NT.seen[n.id] = n.updated;
  try{ localStorage.setItem('noteSeen', JSON.stringify(NT.seen)); }catch(e){}
  noteDot(); pushBoard();
  api('/api/board/open', { prefill: prefill||null });
}
// 白板視窗要做的雲端動作，由這裡（已登入）代為執行
const RPC_OK = ['asgDelAnswer','saveOffDays','purgeNoteFull','stockPurgeLog','stockLog','saveStockCats','saveNote','confirmNote','trashNote','moveNote','readNote','stockSave','stockMove','stockOp','stockTrash','noteImgPut','noteImgGet','noteImgCopy','noteImgDel'];
async function doRpc(e){
  let res;
  try { if (!RPC_OK.includes(e.fn) || !Cloud.current()) throw new Error('請先在清單登入'); res = { ok:true, val: await Cloud[e.fn](...e.args) }; }
  catch(err){ res = { ok:false, msg: err.message||String(err) }; }
  api('/api/rpc/result', { id:e.id, res });
}
$('#bNote').onclick = () => openBoard();

/* ── 📋 全部任務 ── */
const ALLG = [['daily','每天'],['weekly','每週／隔週'],['monthly','每月'],['monthend','月底'],['yearly','每年'],['once','有期限'],['asg','別人指派給我的']];
async function openAll(){
  const r = await api('/api/tasks/all'), list = r.list || [];
  sheet(`📋 全部任務（${list.length}）`, `<input class="inp" id="alQ" placeholder="🔍 找任務" style="margin-bottom:4px"><div id="alB"></div>
    <div class="hint" style="margin-top:10px">點一下可以編輯。別人指派的只能看，要改請找指派的人。已經完成的「有期限」任務不會列在這裡。</div>`, '');
  const draw = q => {
    q = (q||'').trim().toLowerCase();
    const f = list.filter(t => !q || (t.name + ' ' + t.note + ' ' + t.freqLabel).toLowerCase().includes(q));
    $('#alB').innerHTML = ALLG.map(([k, l]) => {
      const g = f.filter(t => k === 'asg' ? (t.asg && !t.self) : !(t.asg && !t.self) && t.freq === k).sort((a, b) => (a.next || '9').localeCompare(b.next || '9'));
      if (!g.length) return '';
      return `<div class="at-g">${l}<span style="font-weight:400">${g.length}</span></div>` + g.map(t => `<div class="at" data-at="${esc(t.id)}">
        <div class="an"><b>${esc(t.name)}</b><small>${esc(t.freqLabel)}${t.remind ? `・⏰ ${t.remind === 'day' ? '當天' : esc(t.remind)}` : ''}${t.due ? `・${esc(t.due)} 前` : ''}${t.asg && !t.self ? `・👤 ${esc(t.from)}` : ''}${t.open ? '・📂' : ''}</small></div>
        <div class="nx ${t.nextLabel === '今天' ? 'today' : ''}">${t.next ? (t.nextLabel === '今天' ? '今天' : '下次 ' + esc(t.nextLabel)) : ''}</div></div>`).join('');
    }).join('') || `<div class="empty" style="padding:24px 0">${q ? '找不到' : '還沒有任務，按右上角 ＋ 新增'}</div>`;
    $('#alB').querySelectorAll('[data-at]').forEach(el => el.onclick = () => {
      const t = list.find(x => x.id === el.dataset.at);
      if (t.asg) return toast(t.self ? '這是你指派的，到右上角 👤 裡修改' : `這是 ${t.from} 指派給你的，只有他能改`);
      const full = S.tasks.find(x => x.id === t.id); if (full) openEditor(full); else toast('找不到這個任務', true);
    });
  };
  draw(''); $('#alQ').oninput = e => draw(e.target.value); setTimeout(() => $('#alQ').focus(), 200);
}

/* ── 學習模式 ── */
function askLearn(){
  modal(`<div class="ct">🔍 學習模式</div>
    <div class="cs" style="text-align:left;line-height:1.75">清單會在旁邊<b>觀察你用了哪些檔案</b>，慢慢學會每件事通常要開哪個檔。<br>
      之後你用完那個檔案，右下角會跳一張小卡問你：<b>「做完了嗎？」</b>往右滑就打勾。</div>
    <div class="tip" style="text-align:left"><span>🔒</span><span>它只看兩樣東西：<b>最上層視窗的標題</b>和<b>最近開過的檔案名稱</b>，不看檔案內容、不打字、不截圖。<br>
      學到的東西<b>只存在這台電腦</b>，不會上傳。雲端只會同步「打勾了沒」，跟平常一樣。</span></div>
    <div class="set"><div>開啟學習模式<small>隨時可以在齒輪裡關掉，或清掉學到的東西</small></div>${sw('alOn', true)}</div>
    <button class="btn pri" id="alGo" style="flex:none;height:46px">好，開始</button>`);
  return new Promise(res => $('#alGo').onclick = async () => {
    const on = $('#alOn').checked; await api('/api/learn/ack',{on}); closeModal(); await load();
    toast(on ? '學習模式開始了，標題下面會看到「🔍 學習中」' : '好的，學習模式先不開。想用的時候到齒輪打開'); res();
  });
}
async function openLearn(){
  const r = await api('/api/learn/view');
  const list = r.list.filter(x=>x.sig.length||x.cand.length||x.n);
  sheet('🔍 學習模式', `<div id="lrBody" style="display:flex;flex-direction:column;gap:10px">
    <div class="set"><div>學習模式${r.on?'：開啟中':'：關閉'}<small>${!r.win?'（只有 Windows 電腦能偵測）':r.on?(r.blocked?'這台電腦的安全設定不讓清單讀取視窗標題，只用「最近開啟的檔案」學習':'在背景觀察你用了哪些檔案'):'不會觀察，也不會跳出「做完了嗎」'}</small></div>${sw('lrOn', r.on)}</div>
    <div class="hint">怎麼學：你每次打勾時，它會記下前 30 分鐘用過的檔案。同一個檔案出現兩次以上，就變成這件事的「線索」。有設定「打開」檔案的，一開始就有線索。之後你用完線索裡的檔案 2 分鐘，就會問你做完了沒。</div>
    ${list.length ? list.map(x=>`<div class="lk"><div style="display:flex;align-items:center;gap:8px"><b style="flex:1;font-weight:600">${esc(x.name)}</b><span class="hint">學過 ${x.n} 次</span></div>
      <div>${x.sig.length ? x.sig.map(k=>`<span class="kc">${k.from==='action'?'📂':'✓'} ${esc(k.label)}${k.from==='learn'?`<button data-fg="${esc(x.id)}" data-k="${esc(k.k)}" title="這個不準，忘掉">×</button>`:''}</span>`).join('') : '<span class="hint">還沒有線索</span>'}
        ${x.cand.map(k=>`<span class="kc cand" title="再出現一次就會變成線索">觀察中：${esc(k.label)}（${k.c} 次）</span>`).join('')}</div>
      ${x.sig.length?`<label class="cb" style="font-size:.85rem"><input type="checkbox" data-au="${esc(x.id)}" ${x.auto?'checked':''}> 偵測到就直接打勾（不用問我）</label>`:''}</div>`).join('')
      : `<div class="hint" style="text-align:center;padding:14px 0">${r.on?'還沒學到東西。照平常一樣做事、打勾，幾天後這裡就會出現。':'學習模式關閉中。'}</div>`}
    <div class="hint">📂＝你設定的「打開」檔案　✓＝學到的線索　按 × 可以叫它忘掉不準的線索。</div>
    <button class="mini" id="lrClr" style="color:#8A2F17">清掉所有學到的東西</button></div>`, '');
  $('#lrOn').onchange=async ev=>{ if (!r.asked) await api('/api/learn/ack',{on:ev.target.checked}); else await api('/api/settings',{learn:ev.target.checked}); await load(); openLearn(); };
  document.querySelectorAll('[data-fg]').forEach(b=>b.onclick=async()=>{ await api('/api/learn/forget',{id:b.dataset.fg,k:b.dataset.k}); openLearn(); });
  document.querySelectorAll('[data-au]').forEach(c=>c.onchange=async()=>{ await api('/api/learn/auto',{id:c.dataset.au,on:c.checked}); toast(c.checked?'之後偵測到會直接幫你打勾，並通知你':'之後偵測到會先問你'); });
  $('#lrClr').onclick=async()=>{ const b=$('#lrClr'); if (b.dataset.sure!=='1'){ b.dataset.sure='1'; b.textContent='確定全部清掉？'; return; } await api('/api/learn/clear'); toast('已清掉'); openLearn(); };
}
$('#lrn').onclick=()=>openLearn();


/* ── 🏖 請假交接：把請假那幾天自己清單上的事，寄給代理人（不常用，收在 齒輪 › 其他） ── */
const LV = { from:'', to:'', items:[], pick:new Set(), who:'' };
async function openLeave(){
  if (!(window.Cloud && Cloud.current())) return toast('要先登入才能交接給別人', true);
  const t = new Date(); t.setDate(t.getDate()+1);
  LV.from = LV.to = `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;   // 預設明天
  LV.who = ''; await leavePreview(); drawLeave();
}
async function leavePreview(){
  const r = await api('/api/leave/preview', { from: LV.from, to: LV.to < LV.from ? LV.from : LV.to });
  LV.items = r.items || []; LV.pick = new Set(LV.items.map((x,i)=>i));
}
async function drawLeave(){
  const me = Cloud.current(), ms = (await loadMembers()).filter(m=>m.uid!==me.uid && m.active!==false);
  const byDate = {}; LV.items.forEach((x,i)=>{ (byDate[x.date] = byDate[x.date]||[]).push([x,i]); });
  sheet('🏖 請假交接', `
    <div class="hint">請假的時候，把那幾天清單上要做的事寄給代理人。對方清單上會出現，標著「代 ${esc(me.name)}」，做完你會收到通知。你自己的清單那幾天就不會再提醒這幾件。</div>
    <div class="line"><label class="lab" style="flex:1">從哪天<input class="inp" type="date" id="lvA" value="${LV.from}"></label><label class="lab" style="flex:1">到哪天<input class="inp" type="date" id="lvZ" value="${LV.to}"></label></div>
    <span class="lab">要交出去的（${LV.pick.size}／${LV.items.length}）</span>
    ${LV.items.length ? Object.entries(byDate).map(([d,arr])=>`<div class="hint" style="margin-top:4px"><b>${esc(d)}</b></div>${arr.map(([x,i])=>`<label class="cb lvi"><input type="checkbox" data-lv="${i}" ${LV.pick.has(i)?'checked':''}> <span>${esc(x.name)}<small>${esc(x.freq)}${x.remind?'・'+esc(x.remind==='day'?'當天提醒':x.remind+' 提醒'):''}${x.due?'・'+esc(x.due)+' 前':''}</small></span></label>`).join('')}`).join('') : '<div class="hint">這幾天清單上沒有要做的事</div>'}
    <span class="lab">交給誰（代理人）</span>
    <div class="chips">${ms.map(m=>`<button class="chip ${LV.who===m.uid?'on':''}" data-lw="${m.uid}">${esc(m.name)}<small style="opacity:.6"> ${esc(m.site||'')}</small></button>`).join('') || '<span class="hint">沒有其他成員</span>'}</div>
    <button class="btn pri" id="lvGo" style="flex:none;height:46px" ${LV.pick.size&&LV.who?'':'disabled'}>寄出 ${LV.pick.size} 件給代理人</button>
    <div class="hint">寄出去之後，想收回可以按清單上方的人像（我指派的），把那件收回。</div>`, '');
  const re = async () => { LV.from = $('#lvA').value; LV.to = $('#lvZ').value || LV.from; if (LV.to < LV.from) LV.to = LV.from; await leavePreview(); drawLeave(); };
  $('#lvA').onchange = re; $('#lvZ').onchange = re;
  document.querySelectorAll('[data-lv]').forEach(c=>c.onchange=()=>{ const i=+c.dataset.lv; c.checked?LV.pick.add(i):LV.pick.delete(i); drawLeave(); });
  document.querySelectorAll('[data-lw]').forEach(b=>b.onclick=()=>{ LV.who = LV.who===b.dataset.lw ? '' : b.dataset.lw; drawLeave(); });
  $('#lvGo').onclick = async () => {
    const who = ms.find(m=>m.uid===LV.who); if (!who) return;
    const pick = LV.items.filter((x,i)=>LV.pick.has(i)), b = $('#lvGo'); b.disabled = true; b.textContent = '寄出中…';
    try {
      for (const x of pick) await Cloud.assign({ name: x.name, freq: 'once', date: x.occ, days: [], due: x.due, remind: x.remind, created: todayStr(),
        note: `代 ${me.name} 的工作（請假）${x.note ? '：' + x.note : ''}`, leaveOf: me.name }, [who.uid], { [who.uid]: who.name });
      await api('/api/leave/handoff', { items: pick.map(x=>({ id:x.id, occ:x.occ })), from: LV.from, to: LV.to, toName: who.name });
      closeSheet(); await load(); toast(`已經把 ${pick.length} 件交給 ${who.name}，好好休息 🏖`);
    } catch(e){ b.disabled = false; b.textContent = '再試一次'; toast('沒寄出去：'+e.message, true); }
  };
}
