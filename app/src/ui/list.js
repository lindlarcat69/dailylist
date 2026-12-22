// 主畫面：主清單、抽屜、任務編輯、稍後提醒
// 這幾個檔案依序載入、共用同一個全域範圍（見 index.html 最下面）
/* ── 主清單 ── */
const chev = '<svg class="chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
const tick = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function greet(){ const h=new Date().getHours(); return h<11?'早安':h<14?'午安':h<18?'午安':'晚安'; }
// 名字太長放不下：像跑馬燈一樣慢慢左右移動
function fitHello(){
  const h = $('#hello'), t = $('#helloT'); if (!h || !t) return;
  h.classList.remove('marq');
  const over = t.scrollWidth - h.clientWidth;
  if (over > 2) { h.style.setProperty('--mq', `-${over + 6}px`); h.style.setProperty('--mqt', `${Math.max(5, over / 18 + 3)}s`); h.classList.add('marq'); }
}
window.addEventListener('resize', () => requestAnimationFrame(fitHello));
function render(){
  const v=S.view, s=S.settings;
  const who = (s.nick || '').trim() || s.name;
  const ht = who ? `${greet()}，${who}` : '每日工作清單';
  if ($('#helloT').textContent !== ht) { $('#helloT').textContent = ht; requestAnimationFrame(fitHello); }
  const [dn, tn] = v.progress;
  $('#date').textContent = v.todayLabel; $('#prog').textContent = `完成 ${dn}/${tn}`;
  $('#lrn').classList.toggle('on', !!(S.learn && S.learn.on)); $('#syncL').textContent = syncLabel();
  $('#barI').style.width = tn ? (dn/tn*100)+'%' : '0';
  $('#tabN').textContent = Math.max(tn-dn,0);
  const lateN = (S.sent||[]).filter(a=>a.people.some(p=>p.state==='late')).length;
  $('#bNote').style.display = (S.cloud && S.cloud.uid && window.Cloud) ? '' : 'none';
  noteDot();
  $('#asgN').style.display = lateN ? '' : 'none'; $('#asgN').textContent = lateN;
  let h = ''; maybeHi();
  const anyItems = v.sections.some(sc=>sc.items.length);
  if (!anyItems) h += `<div class="empty big">${v.weekend?'今天放假，沒有要做的事 🌿':'今天沒有要做的事<br>按右上角 ＋ 新增'}</div>`;
  for (const sec of v.sections){
    const items = sec.items, done = items.filter(i=>i.done).length;
    if (!items.length) continue;   // 空的區塊不顯示，有新的事就會出現
    const open = ui.openSec.has(sec.key);
    let body='';
    if (!items.length) body = `<div class="empty">${sec.key==='daily' ? (v.weekend?'今天放假，沒有每日工作':'還沒有每日工作，按右上角 ＋ 新增') : sec.key==='deadline' ? '沒有期限中的事' : '這週沒有其他的'}</div>`;
    for (const it of items) body += taskHtml(it, sec.key);
    h += `<section class="sec ${open?'open':''}" data-sec="${sec.key}"><button class="sec-h" data-a="sec"><span class="t">${sec.title}</span><span class="c">${done}/${items.length}</span>${chev}</button><div class="fold"><div class="fi">${body}</div></div></section>`;
  }
  h += `<button class="allbtn" data-a="all">📋 看全部任務（所有設過的事、下一次是哪天）</button>`;
  $('#list').innerHTML = h;
}
function taskHtml(it, sec){
  const key = it.id+'|'+it.occ, open = ui.openTask===key;
  const pills = [];
  if (sec==='week') pills.push(`<span class="pill ${it.isToday?'today':''} ${it.past&&!it.done?'late':''}">${it.isToday?'今天':esc(it.dateLabel)}</span>`);
  if (sec==='later') pills.push(it.showOn===it.dateLabel ? `<span class="pill">${esc(it.showOn)} 當天出現</span>` : `<span class="pill">${esc(it.showOn)} 才出現</span><span>期限 ${esc(it.dateLabel)}</span>`);
  if (sec==='deadline' && !it.dueLabel) pills.push(`<span class="pill">沒有期限</span>`);
  if (sec==='deadline' && it.dueLabel) pills.push(`<span class="pill ${it.left<0&&!it.done?'late':'warn'}">${esc(it.dateLabel)}・${esc(it.dueLabel)}</span>`);
  if (sec==='quick') pills.push(`<span class="pill ${it.age>=2&&!it.done?'warn':''}">${esc(it.ageLabel)}</span>`);
  else if (sec!=='deadline' && sec!=='week' && sec!=='later') pills.push(`<span>${esc(it.freq)}</span>`);
  if (it.skipped && !it.done) pills.unshift(`<span class="pill">${it.carriedTo?'移到明天':'今天不用'}</span>`);
  if (it.overdue) pills.unshift(`<span class="pill late">已逾時</span>`);
  if (it.asg && !it.self) pills.unshift(`<span class="pill asg">👤 ${esc(it.from)}</span>`);
  if (it.remind) pills.push(`<span>⏰ ${it.remind==='day'?'當天提醒':esc(it.remind)}</span>`);
  if (it.due) pills.push(`<span>截止 ${esc(it.due)}</span>`);
  if (it.snooze) pills.push(`<span>🔔 ${esc(it.snooze.slice(5).replace('T',' ').replace('-','/'))}</span>`);
  if (it.actionLabel) pills.push(`<span>${esc(it.actionLabel)}</span>`);
  return `<div class="task ${it.done?'done':''} ${open?'open':''} ${it.past?'past':''} ${it.skipped&&!it.done?'skip':''}" data-id="${it.id}" data-occ="${esc(it.occ)}">
    <div class="row" data-a="task"><button class="chk" data-a="done">${tick}</button>
      <div class="tx"><div class="nm">${esc(it.name)}</div><div class="sub">${pills.join('')}</div></div>
      ${it.action?`<button class="go" data-a="open">打開</button>`:''}</div>
    <div class="fold"><div class="fi"><div class="more">
      ${it.note?`<div class="note">${esc(it.note)}</div>`:''}
      <div class="acts">${it.action?`<button class="sb" data-a="openDate">選日期打開</button>`:''}${it.quick&&!it.done?'<button class="sb pri" data-a="promote" title="要去做、做完會打勾的事">✓ 變成任務</button>':''}${it.quick&&S.cloud&&S.cloud.uid?'<button class="sb" data-a="toNote" title="只是要記住、以後會再翻的資料：貼到白板「🔒 我的」，便利貼就收掉">📌 變成便條紙</button>':''}<button class="sb" data-a="snooze">提醒我…</button>${it.asg&&!it.self&&!it.done&&S.cloud&&S.cloud.uid&&!it.delReq?'<button class="sb" data-a="toDaily" title="變成你自己的日常任務，指派的人會收到你排成什麼">🔁 排進我的日常</button>':''}${it.asg&&!it.self&&S.cloud&&S.cloud.uid?(it.delReq?'<button class="sb" data-a="delReq" data-on="0" title="按一下取消請求">⏳ 已請他刪掉（取消）</button>':'<button class="sb" data-a="delReq" data-on="1" title="這件事不用做了：請指派的人刪掉，他同意後就會從你的清單消失">🗑 請他刪掉</button>'):''}${it.asg?`<span class="hint" style="align-self:center">${it.self?'你指派的（在 👤 裡改）':`${esc(it.from)} 指派給你的`}</span>`:'<button class="sb" data-a="edit">編輯</button>'}</div>
    </div></div></div></div>`;
}
$('#list').addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if(!b) return;
  const a=b.dataset.a;
  if (a==='all') return openAll();
  if (a==='sec'){
    const sec=b.closest('.sec'), k=sec.dataset.sec;
    sec.classList.toggle('open'); sec.classList.contains('open')?ui.openSec.add(k):ui.openSec.delete(k);
    try{ localStorage.setItem('openSec', JSON.stringify([...ui.openSec])); }catch(e){}
    return;
  }
  const t=b.closest('.task'); if(!t) return;
  const id=t.dataset.id, occ=t.dataset.occ, key=id+'|'+occ;
  const it = findItem(id, occ);
  if (a==='task'){
    const was = t.classList.contains('open');
    document.querySelectorAll('.task.open').forEach(x=>x.classList.remove('open'));
    if(!was){ t.classList.add('open'); ui.openTask=key; } else ui.openTask=null;
    return;
  }
  e.stopPropagation();
  if (a==='done'){
    const on = !t.classList.contains('done');
    t.classList.toggle('done', on);
    await api('/api/done',{id, occ, done:on}); healthSoon();
    toast((on?'完成：':'改回沒做：')+it.name, false, async()=>{ await api('/api/done',{id, occ, done:!on}); load(); });
    setTimeout(load, 380);
  }
  if (a==='open'){ if (it.askDate) return pickDateThenOpen(it); openTask(id); }
  if (a==='openDate') pickDateThenOpen(it);
  if (a==='edit') openEditor(S.tasks.find(x=>x.id===id));
  if (a==='share') openBoard({ title: it.name });
  if (a==='toNote') openBoard({ title: it.name, mine: true, quickId: id });
  if (a==='promote') toTask(id);
  if (a==='toDaily') asgToDaily(it, id);
  if (a==='delReq'){ const on = b.dataset.on==='1', asgId = String(id).replace(/^as_/,'');
    try { await Cloud.asgDelReq(asgId, on); toast(on ? `已請 ${it.from||'指派的人'} 刪掉，他同意後就會消失` : '取消了，這件事會留著'); } catch(err){ toast('沒送出：'+(err.message||err), true); } }
  if (a==='snooze') openSnooze(it);
});
/* 便利貼 → 正式任務：同一件事改成有日期、會重複或有提醒的任務（用一句話新增的規則或 AI 先幫忙填） */
async function toTask(id){
  const t = S.tasks.find(x=>x.id===id); if (!t) return;
  openEditor(t); $('#shT').textContent = '把便利貼轉成任務';
  ED.quick = false; ED.created = iso(new Date());
  ED._qa = t.name; drawEditor(); await quickFill();
  toast('照這句話先填好了，看一下日期、頻率對不對再儲存');
}
function findItem(id, occ){ for(const s of S.view.sections) for(const i of s.items) if(i.id===id && i.occ===occ) return i; return {id, name:''}; }
async function openTask(id, date){
  const r = await api('/api/open', {id, date});
  toast(r.msg || (r.ok?'已打開':'打不開'), !r.ok);
}

/* ── 抽屜 ── */
let sheetClose=null;
function sheet(title, body, foot, onClose){
  $('#shT').textContent=title; $('#shB').innerHTML=body; $('#shF').innerHTML=foot||'';
  $('#shF').classList.toggle('hide', !foot);
  $('#shB').scrollTop=0;
  $('#sheet').classList.add('on'); $('#scrim').classList.add('on'); sheetClose=onClose||null;
}
function closeSheet(){ $('#sheet').classList.remove('on'); $('#scrim').classList.remove('on'); const f=sheetClose; sheetClose=null; f&&f(); }
$('#shX').onclick=closeSheet; $('#scrim').onclick=closeSheet;
document.addEventListener('keydown', e=>{ if(e.key==='Escape' && $('#tour').classList.contains('on')) return endTour(); if(e.key==='Escape'){ if($('#sheet').classList.contains('on')) closeSheet(); } });

/* ── 任務編輯 ── */
let ED=null;
const FREQS=[['daily','每天'],['weekly','每週'],['monthly','每月'],['yearly','每年'],['monthend','月底'],['once','有期限']];
const NTH=[[1,'第一個'],[2,'第二個'],[3,'第三個'],[4,'第四個'],[-1,'最後一個']];
const MODES=[['none','不用開'],['file','固定檔案'],['pattern','依日期找'],['latest','資料夾最新']];
function blankTask(){ return {id:'',name:'',note:'',freq:'daily',days:[0,1,2,3,4],monthday:1,date:'',remind:'',due:'',
  interval:1,anchor:'',monthMode:'day',nths:[1],nthWds:[(new Date().getDay()+6)%7],yearMonth:new Date().getMonth()+1,
  action:{mode:'none',path:'',pattern:'',folder:'',filter:'*',askDate:false}}; }
function openEditor(t){
  ED = JSON.parse(JSON.stringify(t || blankTask()));
  if (!ED.days) ED.days=[0,1,2,3,4];
  if (!Array.isArray(ED.nths) || !ED.nths.length) ED.nths = ED.nth!=null ? [+ED.nth] : [1];
  if (!Array.isArray(ED.nthWds) || !ED.nthWds.length) ED.nthWds = ED.nthWd!=null ? [+ED.nthWd] : [(new Date().getDay()+6)%7];
  const bt=blankTask(); for (const k of ['interval','monthMode','yearMonth']) if (ED[k]==null) ED[k]=bt[k];
  sheet(ED._asgId?'修改指派':t?'編輯任務':'新增任務', '<div id="edBody" style="display:flex;flex-direction:column;gap:14px"></div>',
    `${t&&!ED._asgId?'<button class="btn del" id="edDel">刪除</button>':''}<button class="btn" id="edCancel">取消</button><button class="btn pri" id="edSave">儲存</button>`);
  drawEditor();
  $('#edCancel').onclick=closeSheet;
  $('#edSave').onclick=saveEditor;
  const del=$('#edDel');
  if (del) del.onclick = async ()=>{
    if (del.dataset.sure!=='1'){ del.dataset.sure='1'; del.textContent='確定刪除？'; return; }
    const snap = await api('/api/task/delete',{id:ED.id}); if (snap && snap.ok===false) return toast(snap.msg||'刪不掉', true); closeSheet(); load();
    toast('已刪除', false, snap && snap.snap ? async()=>{ await api('/api/task/restore', snap.snap); load(); toast('復原了'); } : null);
  };
  setTimeout(()=>{ const n=$('#edName'); n && !ED.name && n.focus(); }, 350);
}
function isNextWeekAnchor(e){ if(!e.anchor) return false; const a=fromIso(e.anchor), t=new Date(); const mon=d=>{const x=new Date(d.getFullYear(),d.getMonth(),d.getDate()); x.setDate(x.getDate()-((x.getDay()+6)%7)); return x;};
  return Math.round((mon(a)-mon(t))/864e5/7)%2!==0; }
function nextNth(e){
  const t=new Date(); t.setHours(0,0,0,0); const out=[];
  for(let k=0;k<3 && out.length<4;k++){ const y=t.getFullYear(), m=t.getMonth()+k, last=new Date(y,m+1,0).getDate();
    for(let d=1; d<=last && out.length<4; d++){ const x=new Date(y,m,d); if(!e.nthWds.includes((x.getDay()+6)%7)) continue;
      const ok = e.nths.includes(Math.ceil(d/7)) || (e.nths.includes(-1) && d+7>last); if(ok && x>=t) out.push(nice(iso(x))); } }
  return out.join('、') || '（這個組合找不到日期）'; }
/* 時間選單：時＋分，預設整點 */
function timePick(id, val, allowNone){
  const noneLabel = id==='edD' ? '不設定' : '不提醒';
  const isDay = val==='day', [h,m] = isDay ? ['',''] : (val||'').split(':');
  const hours=[]; for(let i=6;i<=22;i++) hours.push(i);
  if (h && !hours.includes(+h)) hours.push(+h), hours.sort((a,b)=>a-b);
  const mins=['00','10','15','20','30','40','45','50']; if (m && !mins.includes(m)) mins.push(m), mins.sort();
  const lab = x => x<12 ? `上午 ${x} 點` : x===12 ? '中午 12 點' : `下午 ${x-12} 點`;
  return `<div class="line"><select class="inp" id="${id}H" style="flex:1.4">${allowNone?`<option value="">${noneLabel}</option>`:''}${id==='edR'?`<option value="day" ${isDay?'selected':''}>📅 當天一開就提醒</option>`:''}${hours.map(x=>`<option value="${x}" ${h!==undefined&&h!==''&&+h===x?'selected':''}>${lab(x)}</option>`).join('')}</select>
    <select class="inp" id="${id}M" style="flex:1" ${val&&!isDay?'':'disabled'}>${mins.map(x=>`<option value="${x}" ${(m||'00')===x?'selected':''}>${x} 分</option>`).join('')}</select></div>`;
}
function bindTimePick(id, cb){
  const H=$('#'+id+'H'), M=$('#'+id+'M');
  const fire=()=>{ if(!H.value){ M.disabled=true; cb(''); } else if(H.value==='day'){ M.disabled=true; cb('day'); } else { M.disabled=false; cb(`${pad(+H.value)}:${M.value}`); } };
  H.onchange=()=>{ if(H.value && H.value!=='day') M.value='00'; fire(); }; M.onchange=fire;
}
function tokenChips(p){
  if(!p) return '<span class="hint">還沒有設定</span>';
  const names = {desktop:'桌面',yyyy:'西元年',roc:'民國年',mm:'月',m:'月',dd:'日',d:'日'};
  return p.split(/[\\\/]/).map(seg => esc(seg).replace(/\{(desktop|yyyy|roc|mm|m|dd|d)\}/g, (_,k)=>`<span class="tk" title="${names[k]}">${k==='desktop'?'桌面':names[k]}</span>`)).join('<span class="sep"> › </span>');
}
function drawEditor(){
  const e=ED, a=e.action, box=$('#edBody');
  const dayChips = `<div class="chips">${[0,1,2,3,4,5,6].map(i=>`<button class="chip ${e.days.includes(i)?'on':''}" data-day="${i}">${WKM[i]}</button>`).join('')}</div>`;
  let freqExtra='';
  if (e.freq==='daily') freqExtra = `<div><span class="lab">哪幾天要做</span>${dayChips}</div>`;
  if (e.freq==='weekly') freqExtra = `<div><span class="lab">哪天</span>${dayChips}</div>
    <div><span class="lab">多久一次</span><div class="seg" id="edIv"><button data-iv="1" class="${+e.interval!==2?'on':''}">每週</button><button data-iv="2" class="${+e.interval===2?'on':''}">隔週（兩週一次）</button></div>
    ${+e.interval===2?`<div class="line" style="margin-top:8px"><span class="hint" style="flex:none">從哪週開始</span><div class="seg" id="edAnc" style="flex:1"><button data-anc="0" class="${!isNextWeekAnchor(e)?'on':''}">這週</button><button data-anc="1" class="${isNextWeekAnchor(e)?'on':''}">下週</button></div></div>`:''}</div>`;
  if (e.freq==='monthly') freqExtra = `<div><span class="lab">怎麼算</span><div class="seg" id="edMm"><button data-mm="day" class="${e.monthMode!=='nth'?'on':''}">每月幾號</button><button data-mm="nth" class="${e.monthMode==='nth'?'on':''}">第幾個星期幾</button></div></div>
    ${e.monthMode==='nth'
      ? `<div><span class="lab">每月的第幾個（可以複選）</span><div class="chips" id="edNth">${NTH.map(([v,l])=>`<button class="chip ${e.nths.includes(v)?'on':''}" data-nth="${v}">${l}</button>`).join('')}</div>
         <span class="lab" style="margin-top:10px">星期幾（可以複選）</span>
         <div class="chips" id="edNwd">${[0,1,2,3,4,5,6].map(i=>`<button class="chip ${e.nthWds.includes(i)?'on':''}" data-nwd="${i}">週${WKM[i]}</button>`).join('')}</div>
         <div class="hint" style="margin-top:6px">接下來：${esc(nextNth(e))}</div></div>`
      : `<div><span class="lab">每月幾號</span><input class="inp" id="edMd" type="number" min="1" max="31" value="${e.monthday||1}" style="width:110px"><div class="hint" style="margin-top:4px">月份沒有那天時，會在當月最後一天出現</div></div>`}`;
  if (e.freq==='yearly') freqExtra = `<div><span class="lab">每年的哪一天</span><div class="line"><select class="inp" id="edYm" style="width:110px">${[1,2,3,4,5,6,7,8,9,10,11,12].map(m=>`<option value="${m}" ${+e.yearMonth===m?'selected':''}>${m} 月</option>`).join('')}</select><input class="inp" id="edYd" type="number" min="1" max="31" value="${e.monthday||1}" style="width:90px"><span class="hint" style="flex:none">號</span></div></div>`;
  if (e.freq==='monthend') freqExtra = `<div class="hint">每個月最後一個上班日（遇到週末會往前提）</div>`;
  if (e.freq==='once') {
    const ap = (e.appearDays==null || e.appearDays==='') ? 'now' : +e.appearDays===0 ? 'day' : 'pre';
    freqExtra = `<div><span class="lab">日期（點月曆，或直接打 12/11、115/12/11）</span><input class="inp" id="edDateTxt" placeholder="例如 12/11" value="${e.date?nice(e.date):''}"><div id="edCal" style="margin-top:8px"></div></div>
    <div><span class="lab">什麼時候出現在清單上</span><div class="seg" id="edAp"><button data-ap="now" class="${ap==='now'?'on':''}">現在就顯示</button><button data-ap="day" class="${ap==='day'?'on':''}">當天才出現</button><button data-ap="pre" class="${ap==='pre'?'on':''}">提前幾天</button></div>
    ${ap==='pre'?`<div class="chips" style="margin-top:8px">${[1,2,3,5,7,14].map(n=>`<button class="chip ${+e.appearDays===n?'on':''}" data-apn="${n}">${n} 天前</button>`).join('')}</div>`:''}
    <div class="hint" style="margin-top:6px">${ap==='now'?'從現在開始放在「有期限」，每天倒數。':ap==='day'?'平常收在最下面「之後才出現」，到了那天才跳出來（有設提醒時間會準時通知）。':`期限前 ${e.appearDays} 天才放進清單。`}</div></div>`;
  }
  if (['weekly','monthly','yearly','monthend'].includes(e.freq)) {
    const ap = (e.appearDays==null || e.appearDays==='') ? 'now' : +e.appearDays===0 ? 'day' : 'pre';
    freqExtra += `<div><span class="lab">什麼時候出現在清單上</span><div class="seg" id="edAp"><button data-ap="now" class="${ap==='now'?'on':''}">這週就顯示</button><button data-ap="day" class="${ap==='day'?'on':''}">當天才出現</button><button data-ap="pre" class="${ap==='pre'?'on':''}">提前幾天</button></div>
    ${ap==='pre'?`<div class="chips" style="margin-top:8px">${[1,2,3].map(n=>`<button class="chip ${+e.appearDays===n?'on':''}" data-apn="${n}">${n} 天前</button>`).join('')}</div>`:''}
    <div class="hint" style="margin-top:6px">${ap==='now'?'那一週一開始就放在「本週其他」，可以先看到、提早做。':ap==='day'?'平常收在最下面「之後才出現」，到了那天才跳進清單（有設提醒時間會準時通知）。':`那天的前 ${e.appearDays} 天才放進清單。`}</div></div>`;
  }
  let act='';
  if (a.mode==='file') act = `<div class="line"><input class="inp" id="edPath" placeholder="貼上檔案、資料夾或網址" value="${esc(a.path)}"><button class="mini" data-pick="file">選檔案</button><button class="mini" data-pick="folder">資料夾</button></div>
    <div class="line"><span class="hint" style="flex:1">網址也可以，直接貼上 https:// 開頭的連結</span><button class="mini" id="edTest" style="height:34px">找找看</button></div><div class="hint" id="edTestR"></div>`;
  if (a.mode==='pattern') act = `
    <button class="mini" data-pick="sample" style="width:100%">選一個「某一天」的檔案當範例</button>
    <div class="hint">我會找出檔名和資料夾裡的日期，之後每天自動換成當天的。網址也行：到「手動修改規則」貼上網址，把日期換成 {yyyy}、{mm}、{dd}。</div>
    <div class="path" id="edChips">${tokenChips(a.pattern)}</div>
    <div class="line"><span class="hint" style="flex:none">測試日期</span><input class="inp" id="edTestDate" placeholder="今天" style="height:34px"><button class="mini" id="edTest" style="height:34px">找找看</button></div>
    <div class="hint" id="edTestR"></div>
    <details class="adv"><summary>手動修改規則</summary><input class="inp" id="edPat" value="${esc(a.pattern)}" style="margin-top:6px"><div class="hint" style="margin-top:4px">{desktop}=桌面　{yyyy}=2026　{roc}=115　{mm}=09　{m}=9　{dd}=05　{d}=5　也可以用 * 代表任意字</div></details>`;
  if (a.mode==='latest') act = `<div class="line"><input class="inp" id="edFolder" placeholder="資料夾路徑" value="${esc(a.folder)}"><button class="mini" data-pick="folder2">選資料夾</button></div>
    <div class="line"><span class="hint" style="flex:none">只找</span><input class="inp" id="edFilter" value="${esc(a.filter||'*')}" placeholder="* 或 *.xlsx" style="height:34px"><button class="mini" id="edTest" style="height:34px">找找看</button></div><div class="hint" id="edTestR"></div>`;
  const isXl = a.mode!=='none';
  const qa = e.id ? '' : `<div class="qa"><span class="lab">${S.aiOn?'✨ 用一句話說要做什麼，AI 幫你填':'用一句話說要做什麼，幫你填好'}</span>
      <div class="line"><input class="inp" id="qaT" value="${esc(e._qa||'')}" placeholder="例如：下週三前交內部稽核，早上九點提醒我"><button class="mini pri" id="qaGo">幫我填</button></div>
      ${e._qaMsg?`<div class="hint">${e._qaMsg}</div>`:''}${e._tip?`<div class="hint tip">💡 ${esc(e._tip)}</div>`:''}</div>`;
  const canAsg = !!(window.Cloud && Cloud.current() && S.cloud && S.cloud.uid);
  const asgOn = Array.isArray(e._to);
  let who = '';
  if (canAsg && (!e.id || e._asgId) && !e._fromAsg) {
    who = `<div class="who"><span class="lab" style="margin:0">誰要做</span>
      <div class="seg" id="edWho"><button data-who="me" class="${asgOn?'':'on'}">我自己</button><button data-who="asg" class="${asgOn?'on':''}">👥 指派給別人</button></div>`;
    if (asgOn) {
      const ms = MEMBERS.list;
      if (!ms) who += `<div class="hint">讀取成員中…</div>`;
      else {
        const meId = Cloud.current().uid; let last = null;
        who += ms.filter(m=>m.active!==false).map(m=>{ const head = m.site!==last ? `${last!==null?'</div>':''}<span class="hint" style="margin-top:2px">${esc(m.site||'其他')}</span><div class="chips">` : ''; last=m.site;
          return head + `<button class="chip ${e._to.includes(m.uid)?'on':''}" data-to="${m.uid}">${esc(m.name)}${m.uid===meId?'（我）':''}</button>`; }).join('') + (ms.length?'</div>':'');
      }
      who += `<div class="hint">${e._to.length?`已選 ${e._to.length} 人。`:''}對方的清單會出現這件事，到時間一樣會跳提醒卡。他打勾你會收到通知；過了截止時間還沒做，你們兩個都會被通知。</div>`;
    }
    who += `</div>`;
  }
  const fromAsg = e._fromAsg ? `<div class="hint" style="background:#FFF6DA;border-radius:10px;padding:8px 10px">👤 這是 ${esc(e._fromName||'別人')} 指派給你的。選好多久做一次、幾點提醒，按儲存後會變成你自己的任務；${esc(e._fromName||'他')}會收到你排成什麼，原本那筆指派就收起來。</div>` : '';
  box.innerHTML = fromAsg + qa + who + `
    <div><span class="lab">任務名稱</span><input class="inp" id="edName" value="${esc(e.name)}" placeholder="例如：日食材比對"></div>
    <div><span class="lab">多久做一次</span><div class="seg" id="edFreq">${FREQS.map(([k,l])=>`<button data-f="${k}" class="${e.freq===k?'on':''}">${l}</button>`).join('')}</div></div>
    ${freqExtra}
    <div><span class="lab">提醒時間（到了會在右下角跳出提醒卡）</span>${timePick('edR', e.remind, true)}</div>
    <div><span class="lab">截止時間（選填）</span>${timePick('edD', e.due, true)}
      <div class="hint" style="margin-top:4px">截止前 5 分鐘會再提醒最後一次；過了還沒完成，會標成「已逾時」</div></div>
    ${asgOn?'':`<div><span class="lab">按「打開」時要開什麼</span><div class="seg" id="edMode">${MODES.map(([k,l])=>`<button data-m="${k}" class="${a.mode===k?'on':''}">${l}</button>`).join('')}</div></div>
    ${act}`}
    ${isXl?`<label class="cb"><input type="checkbox" id="edAsk" ${a.askDate?'checked':''}> 按下去時先讓我選日期</label>
`:''}
    <div><span class="lab">備註（選填）</span><textarea class="inp" id="edNote" placeholder="例如：LINE 傳到營養師群組">${esc(e.note)}</textarea></div>`;
  // 綁定
  $('#edName').oninput = ev => e.name = ev.target.value;
  const qaT=$('#qaT');
  if (qaT){
    qaT.oninput = ev => e._qa = ev.target.value;
    qaT.onkeydown = ev => { if (ev.key==='Enter') quickFill(); };
    $('#qaGo').onclick = quickFill;
  }
  $('#edNote').oninput = ev => e.note = ev.target.value;
  bindTimePick('edR', v => e.remind = v);
  bindTimePick('edD', v => e.due = v);
  box.querySelectorAll('[data-iv]').forEach(b=>b.onclick=()=>{ e.interval=+b.dataset.iv; if(e.interval===2 && !e.anchor) e.anchor=iso(new Date()); drawEditor(); });
  box.querySelectorAll('[data-anc]').forEach(b=>b.onclick=()=>{ const d=new Date(); if(b.dataset.anc==='1') d.setDate(d.getDate()+7); e.anchor=iso(d); drawEditor(); });
  box.querySelectorAll('[data-ap]').forEach(b=>b.onclick=()=>{ const v=b.dataset.ap; e.appearDays = v==='now' ? null : v==='day' ? 0 : (+e.appearDays>0 ? e.appearDays : 1); drawEditor(); });
  box.querySelectorAll('[data-apn]').forEach(b=>b.onclick=()=>{ e.appearDays=+b.dataset.apn; drawEditor(); });
  box.querySelectorAll('[data-mm]').forEach(b=>b.onclick=()=>{ e.monthMode=b.dataset.mm; drawEditor(); });
  const tog=(arr,v)=>arr.includes(v)?arr.filter(x=>x!==v):[...arr,v];
  box.querySelectorAll('[data-nth]').forEach(b=>b.onclick=()=>{ const n=tog(e.nths,+b.dataset.nth); if(!n.length) return toast('至少要選一個',true); e.nths=n; drawEditor(); });
  box.querySelectorAll('[data-nwd]').forEach(b=>b.onclick=()=>{ const n=tog(e.nthWds,+b.dataset.nwd); if(!n.length) return toast('至少要選一天',true); e.nthWds=n.sort(); drawEditor(); });
  const ym=$('#edYm'); if(ym) ym.onchange=ev=>e.yearMonth=+ev.target.value;
  const yd=$('#edYd'); if(yd) yd.oninput=ev=>e.monthday=Math.min(31,Math.max(1,+ev.target.value||1));
  $('#edFreq').onclick = ev => { const b=ev.target.closest('[data-f]'); if(!b) return; e.freq=b.dataset.f;
    if (e.freq==='weekly' && e.days.length>1) e.days=[e.days[0] ?? 0];
    if (e.freq==='daily' && e.days.length<2) e.days=[0,1,2,3,4];
    drawEditor(); };
  box.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>{ const i=+b.dataset.day;
    e.days = e.days.includes(i) ? e.days.filter(x=>x!==i) : [...e.days, i].sort();
    b.classList.toggle('on', e.days.includes(i)); });
  const mdI=$('#edMd'); if(mdI) mdI.oninput=ev=>e.monthday=Math.min(31,Math.max(1,+ev.target.value||1));
  if (e.freq==='once'){
    const c = calendar($('#edCal'), e.date, v=>{ e.date=v; $('#edDateTxt').value=nice(v); });
    $('#edDateTxt').onchange = ev => { const v=parseDateText(ev.target.value); if(v){ e.date=v; ev.target.value=nice(v); c.set(v);} else if(ev.target.value) toast('看不懂這個日期，試試 12/11',true); };
  }
  box.querySelectorAll('[data-who]').forEach(b=>b.onclick=()=>{ if (b.dataset.who==='asg'){ if(!asgOn){ e._to=[]; loadMembers(); } } else { if (e._asgId) return toast('這是指派出去的任務，要取消請到 👤 刪掉',true); delete e._to; } drawEditor(); });
  box.querySelectorAll('[data-to]').forEach(b=>b.onclick=()=>{ const u=b.dataset.to; e._to = e._to.includes(u) ? e._to.filter(x=>x!==u) : [...e._to, u]; drawEditor(); });
  if ($('#edMode')) $('#edMode').onclick = ev => { const b=ev.target.closest('[data-m]'); if(!b) return; a.mode=b.dataset.m; drawEditor(); };
  const p=$('#edPath'); if(p) p.oninput=ev=>a.path=ev.target.value.trim().replace(/^"|"$/g,'');
  const pt=$('#edPat'); if(pt) pt.oninput=ev=>{ a.pattern=ev.target.value; $('#edChips').innerHTML=tokenChips(a.pattern); };
  const fo=$('#edFolder'); if(fo) fo.oninput=ev=>a.folder=ev.target.value.trim().replace(/^"|"$/g,'');
  const fi=$('#edFilter'); if(fi) fi.oninput=ev=>a.filter=ev.target.value.trim()||'*';
  const ask=$('#edAsk'); if(ask) ask.onchange=ev=>a.askDate=ev.target.checked;
  box.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>pick(b.dataset.pick));
  const te=$('#edTest'); if(te) te.onclick=testAction;
}
async function quickFill(){
  const e=ED, b=$('#qaGo'), text=(e._qa||'').trim();
  if (!text){ toast('先打一句話，例如：下週三前交內部稽核',true); return; }
  if (b){ b.disabled=true; b.textContent = S.aiOn ? '想一下…' : '處理中…'; }
  const r = await api('/api/ai/parse',{text});
  if (b){ b.disabled=false; b.textContent='幫我填'; }
  if (!r.ok){ toast(r.msg||'沒辦法處理',true); return; }
  const x=r.result;
  e.name = x.name || e.name; e.freq = x.freq || e.freq;
  if (Array.isArray(x.days) && x.days.length) e.days = x.days;
  if (x.monthday) e.monthday = x.monthday;
  const bt=blankTask(); for (const k of ['interval','monthMode','nths','nthWds','yearMonth']) e[k] = x[k]!=null ? x[k] : bt[k];
  e.appearDays = (x.appearDays==null || x.appearDays==='') ? null : +x.appearDays;
  if (+e.interval===2 && !e.anchor) e.anchor=iso(new Date());
  e.date = x.date || (e.freq==='once' ? e.date : '');
  e.remind = x.remind || ''; e.due = x.due || '';
  if (x.note && !e.note) e.note = x.note;
  e._tip = x.tip || '';
  const parts=[];
  if (r.source==='ai') parts.push('✨ AI 填好了，看一下對不對再儲存');
  else if (x.understood) parts.push('依常見說法填好了，看一下對不對');
  else parts.push('看不太出日期或頻率，下面請自己選');
  if (e.freq==='once' && !e.date) parts.push('期限還沒填');
  if (r.warn) parts.push(esc(r.warn));
  e._qaMsg = parts.join('　');
  drawEditor();
}
async function pick(kind){
  const a=ED.action;
  const start = kind==='folder2' ? a.folder : kind==='sample' ? '' : a.path;
  const r = await api('/api/pick', {kind: (kind==='folder'||kind==='folder2')?'folder':'file', start: (start||'').replace('{desktop}', S.desktop)});
  if (!r.ok){ if(r.msg) toast(r.msg,true); return; }
  if (kind==='file'||kind==='folder') { a.path=r.path; }
  if (kind==='folder2') { a.folder=r.path; }
  if (kind==='sample'){
    const t = await api('/api/tokenize', {path:r.path});
    a.pattern = t.pattern;
    if (!t.date) toast('檔名裡找不到日期，請在「手動修改規則」自己改', true);
    else toast('找到日期：'+nice(t.date));
    if (!ED.name){ ED.name = r.path.split(/[\\\/]/).pop().replace(/\.[^.]+$/,'').replace(/\d{7}.*$/,'').replace(/[-_ ]+$/,''); }
  }
  drawEditor();
}
async function testAction(){
  const dt = $('#edTestDate') ? parseDateText($('#edTestDate').value) : null;
  const r = await api('/api/test', {action:ED.action, date:dt});
  const el=$('#edTestR');
  el.innerHTML = r.url ? `<span class="ok">🌐 這是網址，按「打開」會用瀏覽器開：</span>${esc(r.path)}` : r.ok ? `<span class="ok">✓ 找到：</span>${esc(r.path)}` : `<span class="bad">✗ 找不到：</span>${esc(r.path||'')}`;
}
async function saveEditor(){
  const e=ED;
  if (!e.name.trim()){ toast('請填任務名稱',true); $('#edName').focus(); return; }
  if (e.name.trim()===String.fromCharCode(66,97,99,104,49,56,48,38918)) return openAbout();
  if ((e.freq==='daily'||e.freq==='weekly') && !e.days.length){ toast('請至少選一天',true); return; }
  if (e.freq==='once' && !e.date){ toast('請選期限',true); return; }
  if (e.action.mode==='pattern' && !e.action.pattern){ toast('請先選一個範例檔',true); return; }
  e.name=e.name.trim();
  const out = {...e}; delete out._qa; delete out._qaMsg; delete out._tip; delete out._fromAsg; delete out._fromName;
  if (Array.isArray(e._to)){
    if (!e._to.length){ toast('請選要指派給誰',true); return; }
    const names = {}; for (const u of e._to){ const m=(MEMBERS.list||[]).find(x=>x.uid===u); names[u] = m ? m.name : '?'; }
    const t = {}; for (const k of ['name','note','freq','days','interval','anchor','monthMode','nths','nthWds','monthday','yearMonth','date','appearDays','remind','due']) if (out[k]!==undefined) t[k]=out[k];
    if (!e._asgId) t.created = iso(new Date());
    const b=$('#edSave'); b.disabled=true; b.textContent='送出中…';
    try { await Cloud.assign(t, e._to, names, e._asgId); closeSheet(); toast(e._asgId?'已更新指派':`已指派給 ${Object.values(names).join('、')}`); }
    catch(err){ toast('沒送出去：'+(err.message||err),true); b.disabled=false; b.textContent='儲存'; }
    return;
  }
  const r = await api('/api/task',{task:out}); if (r && r.ok===false){ toast(r.msg||'沒存到',true); return; }
  closeSheet();
  if (e._fromAsg){   // 從別人的指派排進自己的日常：告訴指派的人，那筆指派就收起來
    try { const { label } = await api('/api/task/planLabel',{ id:r.id }); await Cloud.asgPlan(e._fromAsg, label); toast(`排好了，${e._fromName||'指派的人'}會收到你排成「${label}」`); }
    catch(err){ toast('自己的任務存好了，但沒通知到指派的人：'+(err.message||err), true); }
  } else toast('已儲存');
  load();
}
/* 👤 別人指派給我的 → 排進我自己的日常（他會收到我排成什麼） */
function asgToDaily(it, id){
  openEditor(null);
  Object.assign(ED, { name: it.name, note: it.note||'', remind: it.remind||'', due: it.due||'', freq: 'daily', days: [0,1,2,3,4],
    _fromAsg: String(id).replace(/^as_/, ''), _fromName: it.from || '' });
  $('#shT').textContent = '排進我的日常';
  drawEditor();
}

/* ── 選日期再打開 ── */
function pickDateThenOpen(it){
  let sel = iso(new Date());
  sheet('要開哪一天的？', `<input class="inp" id="pdT" value="${nice(sel)}" placeholder="例如 12/2"><div id="pdC"></div>`,
    `<button class="btn" id="pdX">取消</button><button class="btn pri" id="pdGo">打開</button>`);
  const c = calendar($('#pdC'), sel, v=>{ sel=v; $('#pdT').value=nice(v); });
  $('#pdT').onchange = ev => { const v=parseDateText(ev.target.value); if(v){ sel=v; c.set(v); ev.target.value=nice(v);} };
  $('#pdX').onclick=closeSheet;
  $('#pdGo').onclick=()=>{ closeSheet(); openTask(it.id, sel); };
}

/* ── 稍後提醒 ── */
function openSnooze(it){
  const now=new Date();
  let sel = iso(now), tm = pad(Math.min(22, Math.max(6, now.getHours()+1)))+':00';
  const quick = [['10 分鐘後',10],['30 分鐘後',30],['1 小時後',60],['明天早上 8 點','tm']];
  sheet('什麼時候再提醒？', `
    <div class="chips">${quick.map(([l,v])=>`<button class="chip" data-q="${v}">${l}</button>`).join('')}</div>
    <div><span class="lab">或自己選</span><div id="snC"></div></div>
    <div><span class="lab">時間</span>${timePick('snT', tm, false)}</div>
    ${it.snooze?`<button class="mini" id="snX">取消這個提醒（${esc(it.snooze.replace('T',' '))}）</button>`:''}`,
    `<button class="btn" id="snCancel">取消</button><button class="btn pri" id="snGo">設定提醒</button>`);
  calendar($('#snC'), sel, v=>sel=v);
  bindTimePick('snT', v => tm = v);
  const set = async at => { await api('/api/snooze',{id:it.id, at}); closeSheet(); toast(at?'會在 '+at.slice(5).replace('T',' ').replace('-','/')+' 提醒你':'已取消提醒'); load(); };
  $('#shB').querySelectorAll('[data-q]').forEach(b=>b.onclick=()=>{
    let d=new Date();
    if (b.dataset.q==='tm'){ d.setDate(d.getDate()+1); d.setHours(8,0,0,0); } else d=new Date(d.getTime()+ +b.dataset.q*60000);
    set(`${iso(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
  });
  $('#snCancel').onclick=closeSheet;
  $('#snGo').onclick=()=>set(`${sel}T${tm||'08:00'}`);
  const x=$('#snX'); if(x) x.onclick=()=>set('');
}


/* ── ☀ 早安卡片：每天第一次打開時，只講「每天例行以外」的事；按 × 今天就不再出現 ── */
function hiItems(){
  const v = S.view, out = [], sec = k => (v.sections.find(x=>x.key===k)||{items:[]}).items;
  for (const it of [...sec('daily'), ...sec('week'), ...sec('deadline'), ...sec('quick')]) if (it.asg && !it.self && !it.done && !out.some(o=>o.k===it.id)) out.push({ k:it.id, i:'👤', t:`${it.from} 指派的「${it.name}」` });
  for (const it of sec('week')) if (it.isToday && !it.done && !it.asg) out.push({ k:it.id, i:'📅', t:`今天是「${it.name}」的日子（${it.freq}）` });
  for (const it of sec('deadline')) if (!it.done && !it.asg && it.dueLabel && it.left <= 7) out.push({ k:it.id, i:it.left<0?'⚠':'⏳', t:`「${it.name}」${it.left<0?`已經過了 ${-it.left} 天`:it.left===0?'今天要完成':`${it.dateLabel} 前（還有 ${it.left} 天）`}` });
  const old = sec('quick').filter(it=>!it.done && it.age>=2).length; if (old) out.push({ k:'q', i:'📝', t:`臨時便利貼有 ${old} 張放超過兩天了` });
  try {   // 庫存：這週到期的、今天預計扣除的（只看自己的據點）
    const mine = new Set([Cloud.site(), ...((Cloud.current()||{}).sites||[])].filter(Boolean)), td = todayStr();
    const lim = new Date(); lim.setDate(lim.getDate()+7); const ls = `${lim.getFullYear()}-${String(lim.getMonth()+1).padStart(2,'0')}-${String(lim.getDate()).padStart(2,'0')}`;
    const c = Cloud.current()||{}, sup = z => ['clean','pack','misc'].includes(z), kinds = c.role==='admin' ? ['food','supply'] : c.job==='總務' ? ['supply'] : ['food'];
    for (const x of STK||[]) { if (x.deleted || !mine.has(x.site) || !kinds.includes(sup(x.zone)?'supply':'food')) continue;
      const b = (x.batches||[]).filter(b=>b.exp && +b.qty>0 && b.exp<=ls).sort((a,b)=>a.exp.localeCompare(b.exp))[0];
      if (b) out.push({ k:'s'+x.id, i:'📦', t:`${x.site}的${x.name} ${b.exp<td?'已經過期':b.exp===td?'今天到期':b.exp.slice(5).replace('-','/')+' 到期'}` });
      for (const p of x.plans||[]) if (p.date===td) out.push({ k:'p'+p.id, i:'📦', t:`今天會自動扣 ${x.name} ${SL.fmtQty(x, p.qty)}${p.note?'（'+p.note+'）':''}` });
    }
  } catch(e){}
  return out;
}
/* 每天第一次打開清單時跳出來（像新手導覽那樣），看完按「知道了」今天就不再出現 */
let hiWait = 0;
function maybeHi(){
  const td = todayStr(); if (localStorage.getItem('hiX') === td || hiWait) return;
  hiWait = setTimeout(async ()=>{ hiWait = 0;
    if (localStorage.getItem('hiX') === td) return;
    const busy = $('#modal').classList.contains('on') || $('#tour').classList.contains('on') || $('#sheet').classList.contains('on') || document.body.classList.contains('collapsed');
    const cloudWait = window.Cloud && Cloud.current() && !(NT.loaded && STKOK) && (Date.now() - (window.__t0||0) < 15000);   // 雲端的庫存還沒讀進來就再等一下
    if (busy || cloudWait) return maybeHi();
    try { if ((await api('/api/seen/check', { k:'hi|'+td, mark:true })).seen) { localStorage.setItem('hiX', td); return; } } catch(e){}   // 今天在別台電腦看過了
    openHi();
  }, 1500);
}
function openHi(){
  localStorage.setItem('hiX', todayStr());
  const s = S.settings, who = (s.nick||'').trim() || s.name || '', its = hiItems();
  modal(`<div class="hit">${esc(greet())}${who?'，'+esc(who):''}</div>
    ${its.length ? `<div class="hint" style="font-size:.88rem">今天除了例行的，還有：</div>
      <ul class="hil">${its.slice(0,8).map(x=>`<li><span>${x.i}</span>${esc(x.t)}</li>`).join('')}</ul>${its.length>8?`<div class="hint">還有 ${its.length-8} 件，在清單裡</div>`:''}`
      : `<div class="hint" style="font-size:.9rem;text-align:center;padding:4px 0 6px">今天只有例行的事，照平常做就好 👍</div>`}
    <button class="btn pri" id="hiOk" style="flex:none">知道了</button>`);
  $('#hiOk').onclick = closeModal;
}
/* ── ⋯ 更多功能選單 ── */
function openMenu(){
  const m = $('#menu'); if (m.classList.contains('on')) return closeMenu();
  const c = (window.Cloud && Cloud.current()) || {}, on = !!c.uid, lateN = (S.sent||[]).filter(a=>a.people.some(p=>p.state==='late')).length;
  const it = (id, i, t, sub, show=true) => show ? `<button data-m="${id}"><span>${i}</span><b>${t}${sub?`<small>${sub}</small>`:''}</b></button>` : '';
  m.innerHTML = `
    ${it('board','📌','據點便籤白板','',on)}${it('stock','📦','庫存表','',on)}
    ${it('asg','👤','我指派的，誰做了沒', lateN?`<em>${lateN} 件過了時間還沒做</em>`:'',on)}
    ${it('all','📋','全部任務','所有設過的事、下一次是哪天')}
    <hr>
    ${it('leave','🏖','請假交接','把那幾天的事寄給代理人',on)}
    ${it('team','📊','團隊進度','每個人今天做了幾件',c.role==='admin')}
    ${it('backup','💾','找回刪掉的東西','從每週備份找回來')}
    <hr>
    ${it('phone','📱','手機版','掃 QR Code 在手機上用')}
    ${it('intro','👥','團隊功能介紹','',on)}
    ${!on?'<div class="hint" style="padding:6px 10px">登入之後還有白板、庫存、指派、請假交接</div>':''}`;
  m.classList.add('on');
  m.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>{ closeMenu(); const k=b.dataset.m; api('/api/usage/hit',{k:'menu.'+k});
    if (k==='board') openBoard(); if (k==='stock') openBoard({mode:'stock'}); if (k==='asg') openAssign(); if (k==='all') openAll();
    if (k==='leave') openLeave(); if (k==='team') openTeamBoard(); if (k==='phone') openPhone(); if (k==='intro') openTeamIntro();
    if (k==='backup'){ SETG.add('backup'); openSettings(); setTimeout(()=>{ const d=document.querySelector('details[data-g=backup]'); if (d) d.scrollIntoView({behavior:'smooth'}); }, 400); } });
  setTimeout(()=>document.addEventListener('pointerdown', menuAway, true), 0);
}
function menuAway(e){ if (!e.target.closest('#menu') && !e.target.closest('#bMore')) closeMenu(); }
function closeMenu(){ $('#menu').classList.remove('on'); document.removeEventListener('pointerdown', menuAway, true); }

/* 🎹 */
function openAbout(){
  modal(`<div class="hit">🎹 每日工作清單</div>
    <div class="cs" style="text-align:center;line-height:1.9">點子與設計：<b>黃杰</b>　程式製作：<b>Claude</b>（Anthropic 的 AI）<br>由黃杰自費開發、免費給大家使用<br>謝謝你每天認真做好每一件事 ❤<br><span class="hint">${esc(S.credit||'')}　v${esc(S.version)}</span></div>
    <button class="btn pri" id="abOk" style="flex:none">好</button>`);
  $('#abOk').onclick = closeModal;
}
