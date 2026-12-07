// 主畫面：對話框、滑動決定、提醒、第一次打開、更新紀錄、個人設定同步
// 這幾個檔案依序載入、共用同一個全域範圍（見 index.html 最下面）
/* ── 對話框 ── */
function modal(html){ $('#card').innerHTML=html; $('#modal').classList.add('on'); }
function closeModal(){ $('#modal').classList.remove('on'); }

/* 今天還沒做完：左右滑 */
let SW=null;
function openSwipe(p){
  closeSheet();
  SW = {p, i:0, res:[], busy:false};
  drawSwipe();
}
function swipeTitle(){ const p=SW.p, n=p.cards.length-SW.i;
  if (p.mode==='promote') return `有 ${n} 張便利貼放超過兩天了`;
  return p.isToday ? `今天還有 ${n} 件沒做完` : `${p.dateLabel} 還有 ${n} 件沒做完`; }
function lbl(p){ return { keep: p.rightLabel || (p.isToday ? '移到明天' : '移到今天'), skip: p.leftLabel || (p.isToday ? '今天不用' : '不用補'),
  hint: p.hint || `往右滑：${p.isToday?'移到明天':'移到今天'}　往左滑：${p.isToday?'今天不用做':'不用補了'}` }; }
function drawSwipe(){
  const p=SW.p, L=lbl(p), keepTxt = L.keep;
  if (SW.i >= p.cards.length) return drawSwipeDone();
  const c=p.cards[SW.i], nx=p.cards[SW.i+1];
  modal(`<div class="ct">${swipeTitle()}</div><div class="cs">${esc(L.hint)}</div>
    <div class="stack">${nx?`<div class="sc back"><span class="tag">${esc(nx.tag)}</span><span class="n">${esc(nx.name)}</span></div>`:''}
      <div class="sc" id="swC"><span class="stamp r" id="stR">${keepTxt}</span><span class="stamp l" id="stL">${esc(L.skip)}</span>
      <span class="tag">${esc(c.tag)}</span><span class="n">${esc(c.name)}</span>${c.note?`<span class="nt">${esc(c.note)}</span>`:''}</div></div>
    <div class="line"><button class="btn" id="swL" style="background:var(--warn-bg);color:var(--warn);border:1px solid var(--warn-line)">← ${esc(L.skip)}</button><button class="btn pri" id="swR">${keepTxt} →</button></div>
    <button class="btn" id="swBack" style="flex:none;height:38px;background:transparent">${(p.mode==='startup'||p.mode==='promote')?'等一下再說':'先不關，我回去做'}</button>`);
  const el=$('#swC'), sR=$('#stR'), sL=$('#stL');
  let x0=0, dx=0, drag=false;
  const setX = (v, anim) => { el.style.transition = anim ? 'transform .3s var(--ease)' : 'none'; el.style.transform=`translateX(${v}px) rotate(${v/18}deg)`;
    sR.style.opacity=Math.max(0,Math.min(1,v/100)); sL.style.opacity=Math.max(0,Math.min(1,-v/100)); };
  el.onpointerdown = e => { if(SW.busy) return; drag=true; x0=e.clientX; el.setPointerCapture(e.pointerId); el.style.cursor='grabbing'; };
  el.onpointermove = e => { if(!drag) return; dx=e.clientX-x0; setX(dx,false); };
  el.onpointerup = el.onpointercancel = () => { if(!drag) return; drag=false; el.style.cursor='';
    if (dx>100) decide(true); else if (dx<-100) decide(false); else setX(0,true); dx=0; };
  $('#swL').onclick=()=>decide(false); $('#swR').onclick=()=>decide(true);
  $('#swBack').onclick=async()=>{ closeModal(); await api('/api/swipe/cancel'); SW=null; };
  function decide(keep){
    if (SW.busy) return; SW.busy=true;
    setX(keep?560:-560, true);
    SW.res.push({id:c.id, occ:c.occ, keep, name:c.name});
    setTimeout(()=>{ SW.i++; SW.busy=false; drawSwipe(); }, 260);
  }
}
function drawSwipeDone(){
  const p=SW.p, L=lbl(p), keepTxt = L.keep;
  const goTxt = {shutdown:'好了，可以關機了', close:'確定，關掉清單', startup:'好', manual:'好'}[p.mode] || '好';
  modal(`<div class="ct">都處理好了</div>
    ${SW.res.map(r=>`<div class="res"><span>${esc(r.name)}</span><span style="color:${r.keep?'var(--accent)':'var(--warn)'};font-size:.85rem">${r.keep?keepTxt:L.skip}</span></div>`).join('')}
    <button class="btn pri" id="swGo" style="flex:none">${goTxt}</button>
    <button class="btn" id="swRe" style="flex:none;height:36px;background:transparent;text-decoration:underline">重來一次</button>`);
  $('#swRe').onclick=()=>{ SW.i=0; SW.res=[]; drawSwipe(); };
  $('#swGo').onclick=async()=>{
    const r = await api('/api/swipe/finish',{date:p.date, mode:p.mode, decisions:SW.res});
    closeModal(); SW=null;
    if (p.mode==='shutdown') toast('好了，現在可以再按一次關機');
    if (p.mode==='promote' && r.made) toast(`已經把 ${r.made} 件加入清單，點開可以再調整`);
    await load();
    if (p.mode==='startup' || p.mode==='manual') checkPromote();
  };
}

async function checkPromote(){
  if (SW || $('#modal').classList.contains('on')) return;
  const r = await api('/api/promote/check');
  if (r && r.swipe){ await expand(); openSwipe(r.swipe); }
}

/* 提醒 */
function openRemind(it){
  modal(`<div class="ct">⏰ ${esc(it.name)}</div>${it.note?`<div class="cs">${esc(it.note)}</div>`:''}
    <div class="line">${it.action?'<button class="btn pri" id="rmOpen">打開</button>':''}<button class="btn" id="rmDone">做好了</button></div>
    <div class="line"><button class="btn" id="rmLater">晚點再提醒…</button><button class="btn" id="rmOk">知道了</button></div>`);
  $('#rmOk').onclick=closeModal;
  $('#rmDone').onclick=async()=>{ await api('/api/done',{id:it.id, occ:it.occ, done:true}); closeModal(); toast('完成：'+it.name); load(); };
  $('#rmLater').onclick=()=>{ closeModal(); openSnooze(it); };
  const o=$('#rmOpen'); if(o) o.onclick=()=>{ closeModal(); it.askDate?pickDateThenOpen(it):openTask(it.id); };
}

/* 第一次打開 */
function openWelcome(){
  let mode='tpl';
  const tpl=[['食登＋驗收表列印','每天'],['日食材比對','每天'],['傳食登給營養師','每天'],['印下週體溫表','每週四'],['月底報表列印','月底']];
  modal(`<div><div class="hint">第一次使用</div><div style="font-size:1.35rem;font-weight:500">歡迎使用每日工作清單</div></div>
    <div><span class="lab">怎麼稱呼你？</span><input class="inp" id="wcN" placeholder="例如：小林" value="${esc(S.settings.name||'')}"></div>
    <div style="display:flex;flex-direction:column;gap:8px"><span class="lab" style="margin:0">要怎麼開始？</span>
      <button class="opt on" data-w="tpl"><b>團膳範本</b><span>先放好常見的每日、每週、月底工作</span></button>
      <button class="opt" data-w="blank"><b>空白開始</b><span>清單是空的，自己一項一項加</span></button></div>
    <div class="open" id="wcT"><div class="fold"><div class="fi"><div class="hint">範本會先放這些，之後都能改：</div>${tpl.map(([a,b])=>`<div class="tpl"><span>${a}</span><span>${b}</span></div>`).join('')}</div></div></div>
    <div class="tip"><span>🖼</span><span>想換背景？右上角齒輪 › 打開「背景圖片」資料夾，把圖片丟進去就好。放多張會自動輪播，速度也在齒輪裡調。</span></div>
    <label class="cb"><input type="checkbox" id="wcA" checked> 開機時自動打開</label>
    <button class="btn pri" id="wcGo" style="flex:none;height:48px">開始</button>`);
  $('#card').querySelectorAll('[data-w]').forEach(b=>b.onclick=()=>{ mode=b.dataset.w;
    $('#card').querySelectorAll('[data-w]').forEach(x=>x.classList.toggle('on', x===b));
    $('#wcT').classList.toggle('open', mode==='tpl'); });
  setTimeout(()=>$('#wcN').focus(), 300);
  $('#wcGo').onclick=async()=>{ await api('/api/init',{name:$('#wcN').value, template:mode, autostart:$('#wcA').checked}); closeModal(); await load(); if (!S.learn.asked) { await new Promise(r=>setTimeout(r,300)); await askLearn(); } setTimeout(askTour, 350); };
}

/* ── 更新紀錄 ── */
const vNum = v => String(v||'0').split('.').map(Number).reduce((a,n)=>a*1000+(n||0),0);
const logHtml = list => list.map(e=>`<div><b style="font-weight:500">v${esc(e.v)}</b> <span class="hint">${esc(e.date||'')}</span>
  <ul style="margin:6px 0 0;padding-left:20px;font-size:.9rem;color:var(--ink2);line-height:1.7">${e.items.map(i=>`<li>${esc(i)}</li>`).join('')}</ul></div>`).join('');
function openChangelog(){ sheet('更新紀錄', logHtml(window.CHANGELOG||[]), ''); }
async function showWhatsNew(){
  if (S.firstRun){ await api('/api/seen',{v:S.version}); return false; }
  const seen = S.settings.seenVersion || S.seenVersion || '4.0.0';   // 還沒有這個功能的舊版，當作是從 4.0.0 更新上來
  if (vNum(seen) >= vNum(S.version)) return false;
  const news = (window.CHANGELOG||[]).filter(e => vNum(e.v) > vNum(seen) && vNum(e.v) <= vNum(S.version));
  await api('/api/seen',{v:S.version});
  if (!news.length) return false;
  modal(`<div class="ct">🎉 已更新到 v${esc(S.version)}</div><div class="cs">這次更新了這些：</div>
    <div style="display:flex;flex-direction:column;gap:12px">${logHtml(news)}</div>
    <button class="btn pri" id="wnOk" style="flex:none;height:44px">知道了</button>`);
  return new Promise(res => $('#wnOk').onclick = () => { closeModal(); res(true); });
}

/* ── 個人設定跟著帳號走（金鑰、背景、外觀）── */
const PF = { busy:false, again:false, remote:[] };
function shrinkImg(url){
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => {
    const k = Math.min(1, 1920 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    let q = .82, d = c.toDataURL('image/jpeg', q);
    while (d.length > 900000 && q > .35) { q -= .1; d = c.toDataURL('image/jpeg', q); }
    if (d.length > 1000000) { c.width = Math.round(c.width * .6); c.height = Math.round(c.height * .6); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); d = c.toDataURL('image/jpeg', .7); }
    res(d); }; im.onerror = () => rej(new Error('圖片讀不到')); im.src = url; });
}
async function pushPrefs(){
  if (!(window.Cloud && Cloud.current())) return;
  if (PF.busy) { PF.again = true; return; } PF.busy = true;
  try {
    const p = await api('/api/prefs/payload');
    for (const b of p.bgs) if (!PF.remote.includes(b.h)) {
      const f = await api('/api/prefs/bgFile', { h:b.h }); if (!f || !f.ok) continue;
      await Cloud.saveBg(b.h, b.n, await shrinkImg(f.url)); PF.remote.push(b.h);
    }
    for (const h of PF.remote.filter(h => !p.bgs.some(b => b.h === h))) Cloud.delBg(h);
    PF.remote = p.bgs.map(b => b.h);
    await Cloud.savePrefs(p, S.cloud.device || '');
    await api('/api/prefs/pushed');
  } catch(e){ console.warn('設定上傳失敗：', e); }
  finally { PF.busy = false; if (PF.again) { PF.again = false; pushPrefs(); } }
}
function startPrefs(){
  if (!(window.Cloud && Cloud.current())) return;
  let first = true;
  Cloud.watchPrefs(async (p, pending) => {
    if (pending) return;
    const isFirst = first; first = false;
    if (!p) { if (isFirst) pushPrefs(); return; }          // 雲端還沒有：用這台的
    PF.remote = (p.bgs || []).map(b => b.h);
    if (p.dev && p.dev === S.cloud.device) { if (isFirst) pushPrefs(); return; }   // 上次就是這台存的
    const r = await api('/api/prefs/apply', { p });
    const need = r.need || [];
    if (need.length) toast(`正在從雲端帶入你的背景（${need.length} 張）…`);
    for (let i = 0; i < need.length; i++) {
      const b = need[i], x = await Cloud.getBg(b.h).catch(() => null), last = i === need.length - 1;
      if (x && x.d) await api('/api/prefs/bgSave', { h:b.h, n:x.n || b.n, d:x.d, last });
      else if (last) await api('/api/prefs/pushed');
    }
    await load();
    if (isFirst && (p.k || need.length)) toast('已帶入你帳號的設定' + (p.k ? '、Gemini 金鑰' : '') + (need.length ? '、背景' : ''));
  }, err => console.warn('設定同步：', err));
}

