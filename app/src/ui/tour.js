// 主畫面：新手導覽、團隊功能介紹、收到旁邊
// 這幾個檔案依序載入、共用同一個全域範圍（見 index.html 最下面）
/* ── 新手導覽 ── */
/* ── 👥 團隊功能介紹（新成員第一次登入時；齒輪 › 其他 也能再看） ── */
const TEAM = [
  { i:'📌', t:'據點便籤白板', p:'清單上方的 📌 會打開一個大白板。「🏢 公司」大家都看得到，各據點的只有那個據點的人看得到。<br>・便條可以拖來拖去，拖到上面別的分頁會複製一份過去<br>・點開可以蓋「已閱」、按「我也確認過」<br>・看到寫錯可以直接「建議修改」，原作者會收到通知<br>・可以放圖片，拖到右下角垃圾桶就揉掉（30 天內拉得回來）' },
  { i:'📦', t:'庫存表', p:'白板左上角切到「📦 庫存」。營養師看🥬 食材（乾貨、冷凍、冷藏），總務看🧽 資材（清潔用品、包材耗材、文具雜項），想看另一種按「顯示全部」。<br>・平常鎖住只能看，要改先按左上角「🔓 開始盤點」，改錯了可以按「復原」<br>・＋／－ 加減數量，扣的時候先扣最早進貨的那批<br>・點數字可以直接改（盤點）<br>・進貨時填效期，到期前 7 天和當天會提醒據點的所有人<br>・可以「預計扣除」：選哪天要用多少，到了自動扣<br>・冷凍可以用小類篩選（可以複選），沒了的會排到最下面<br>・誰在什麼時候改了什麼都記在「異動紀錄」（留 14 天）' },
  { i:'👥', t:'派任務給別人', p:'新增任務時選「👥 指派給別人」，可以多選、跨據點，也能設固定時間（例如每週五中午）。<br>・對方清單上會出現，標著 👤 和你的名字<br>・對方打勾，你右下角會收到通知<br>・按清單上方的人像，看每個人做了沒' },
  { i:'🔔', t:'右下角的卡片', p:'提醒、別人指派的事、庫存快到期、新版本，都會在螢幕右下角跳一張卡片。<br>・<b>往右滑</b>：完成／好<br>・<b>往左滑</b>：晚點再說（可以選幾分鐘後）<br>・設了截止時間的，過了還沒做會變成「已逾時」' },
  { i:'📱', t:'手機也能用', p:'齒輪 › 其他 › 「📱 想在手機上用嗎？」掃 QR Code，用同一組名字和生日登入。<br>・在現場想到的事「記一筆」，會直接變成臨時便利貼，電腦上也看得到<br>・也能直接派給別人<br>・庫存表手機也能看、能改' },
];
let TMI = 0;
function maybeTeamIntro(uid){ const k='teamIntro|'+uid; if (localStorage.getItem(k)) return; if ($('#modal').classList.contains('on') || $('#tour').classList.contains('on')) return setTimeout(()=>maybeTeamIntro(uid), 5000); localStorage.setItem(k, '1'); openTeamIntro(); }
function openTeamIntro(){ TMI = 0; drawTeam(); }
function drawTeam(){
  const c = TEAM[TMI], last = TMI === TEAM.length-1;
  modal(`<div class="hint">👥 團隊功能介紹　${TMI+1}／${TEAM.length}</div>
    <div class="tmi"><span>${c.i}</span><b>${c.t}</b></div>
    <div class="cs tmp">${c.p}</div>
    <div class="dots">${TEAM.map((_,i)=>`<i class="${i===TMI?'on':''}"></i>`).join('')}</div>
    <div class="line">${TMI?'<button class="btn" id="tmB">← 上一張</button>':'<button class="btn" id="tmX">略過</button>'}<button class="btn pri" id="tmN">${last?'開始用吧':'下一張 →'}</button></div>
    ${TMI<2?`<button class="btn" id="tmO" style="flex:none;height:38px;background:transparent;text-decoration:underline">直接打開白板看看</button>`:''}`);
  const b=$('#tmB'); if (b) b.onclick=()=>{ TMI--; drawTeam(); };
  const x=$('#tmX'); if (x) x.onclick=()=>{ closeModal(); toast('之後可以在 齒輪 › 其他 再看一次'); };
  $('#tmN').onclick=()=>{ if (last){ closeModal(); toast('之後可以在 齒輪 › 其他 再看一次'); } else { TMI++; drawTeam(); } };
  const o=$('#tmO'); if (o) o.onclick=()=>{ closeModal(); openBoard(TMI===1?{mode:'stock'}:undefined); };
}
function askTour(){
  modal(`<div class="ct">👋 要我帶你看一下嗎？</div>
    <div class="cs">大概一分鐘，一個一個指給你看這個清單可以做什麼。<br>之後也可以在齒輪裡「再看一次新手導覽」。</div>
    <button class="btn pri" id="atYes" style="flex:none;height:46px">好，帶我看</button>
    <button class="btn" id="atNo" style="flex:none;height:40px;background:transparent">不用，我自己來</button>`);
  $('#atYes').onclick=()=>{ closeModal(); setTimeout(startTour, 300); };
  $('#atNo').onclick=()=>{ closeModal(); toast('好的！有問題可以按齒輪 › 再看一次新手導覽'); };
}
const TOUR = [
  { sel:'.drag', t:'這是你的每日清單', p:'它會一直待在桌面旁邊。抓住這一排標題可以拖到你想要的位置。上面會顯示今天完成了幾件。' },
  { sel:'.task .chk', t:'做完了就點圓圈', p:'點一下打勾，再點一次可以取消。按錯了，下面的提示有「復原」可以按。每件事幾點做完都會自動記錄下來。' },
  { sel:'.task .chk', t:'提醒卡片在右下角', p:'設了提醒時間的事，時間到會在螢幕右下角跳出一張小卡片：往右滑＝完成，往左滑＝晚點再提醒（可以選幾分鐘後，或「先不要吵我」）。有截止時間的，截止前 5 分鐘會最後提醒一次，過了還沒做會變成「已逾時」。好幾則通知同時來，會合成一張「N 則新消息」。' },
  { sel:'.task .tx', t:'點名字可以展開', p:'會看到備註，還有「提醒我…」（選幾分鐘後、明天或任何一天幾點再提醒）和「編輯」。' },
  { sel:'.task .go', t:'「打開」一鍵開檔', p:'設定好之後，按這裡就會打開這件事要用的檔案、資料夾或網址，連「今天日期的檔案」都會自己找。' },
  { sel:'.sec-h', t:'區塊可以收起來', p:'「每日」「有期限」「本週其他」的標題點一下就會收合，再點一次打開。沒有事的區塊會自己藏起來，有新的事就會出現。' },
  { sel:'#bAdd', t:'新增任務', p:'可以設定：每天、每週或隔週、每月幾號或「第幾個星期幾」（可以複選，例如第一、三個週四）、每年、月底，或有期限的一次性工作。' },
  { sel:'#bAdd', t:'一句話就能新增', p:'新增畫面最上面可以直接打一句話，例如「下週三前交稽核，前一天早上九點提醒我」，按「幫我填」會自動把欄位填好，你看過再儲存。在齒輪裡設定 AI 小幫手後會更聰明。' },
  { sel:'#bAdd', t:'未來的事，當天才出現', p:'有期限的任務可以選「當天才出現」或「提前幾天出現」，平常不佔位置，時間到了才跳進清單、準時提醒。還沒到的會收在最下面「之後才出現」。' },
  { sel:'.sec[data-sec="later"] .sec-h', t:'之後才出現', p:'設定「當天才出現」的任務會先放在這裡，點開可以看到哪天出現、也能編輯。' },
  { sel:'.qn', t:'臨時便利貼', p:'突然想到的小事打在這裡按 Enter 就好，例如「等等拿衛生紙」。手機上「記一筆」也會放到這裡。點開便利貼按「📋 轉成任務」，就能變成有日期、會重複或有提醒的正式任務；放超過兩天沒做，也會問你要不要轉。' },
  { sel:'.offrow', t:'下班前', p:'「檢查一下」會把還沒做完的事一張一張拿出來：往右滑＝移到明天，往左滑＝今天不用。「下班了」會先檢查，再關掉清單。關機時也會自動問。' },
  { sel:'#bNote', t:'📌 據點便籤白板', p:'點這裡打開大白板。「🏢 公司」大家都看得到，各據點的只有那個據點的人看得到。便條可以拖來拖去，拖到上面別的分頁會複製一份過去，拖到右下角垃圾桶就揉掉（30 天內拉得回來）。點開可以蓋「已閱」、按「我也確認過」，看到寫錯可以直接「建議修改」。左上角切到「📦 庫存」就是據點的庫存表。' },
  { sel:'#lrn', t:'🔍 學習模式', p:'清單會觀察你用了哪些檔案（只看視窗標題和檔名，不看內容），學會每件事要開哪個檔。用完那個檔案 2 分鐘，右下角會問你「做完了嗎？」，往右滑就打勾。點這個小標籤可以看它學到什麼、叫它忘掉不準的，也能設定「偵測到就直接打勾」。資料只存在這台電腦。' },
  { sel:'#bMore', t:'更多功能', p:'按「⋯」打開選單：便籤白板、庫存表、我指派的（誰做了沒）、全部任務、請假交接、找回刪掉的東西、手機版（掃 QR Code 在手機上用）。有人過了時間還沒做你指派的事，這裡會出現紅色數字。' },
  { sel:'.pill.asg', t:'別人指派給你的', p:'標著 👤 的是別人指派給你的，跟自己的任務一樣打勾、一樣會跳提醒。只有指派的人能修改或刪除。' },
  { sel:'#bGear', t:'齒輪：自己調', p:'齒輪裡只放設定，分成幾組：⏰ 提醒、🎨 外觀（透明度、字大小、背景圖片和清楚程度）、✨ AI 小幫手、💾 備份、⚙ 其他。不知道怎麼拿 AI 金鑰，在 AI 小幫手按「不知道在哪？點我」會一步一步帶你。' },
  { sel:'#bFold', t:'收到旁邊', p:'按這個會縮成螢幕右邊的一條小把手：點一下就回來，按住可以上下拖到你喜歡的位置。右下角工作列的小圖示按右鍵，也找得到選單。' },
  { sel:'.drag', t:'每天早上', p:'每天第一次打開清單，會跳出一張小卡打招呼，只講「每天例行以外」的事：別人指派的、今天輪到的每週工作、快到期的、庫存快過期的。看完按「知道了」就好。導覽到這裡結束，之後可以在 齒輪 › 其他 再看一次。' },
];
let TI=0;
function startTour(){
  closeSheet(); closeModal();
  document.querySelectorAll('.sec').forEach(x=>x.classList.add('open'));
  $('#tour').classList.add('on'); TI=0; drawTour(0);
}
function endTour(){ $('#tour').classList.remove('on'); toast('導覽結束，開始用吧！'); }
function drawTour(dir){
  // 找不到的元素（例如沒有任何任務）就跳過
  // 看不到的也跳過（沒登入時藏起來的按鈕、空的區塊）
  const seen = sel => { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  while (TI>=0 && TI<TOUR.length && !seen(TOUR[TI].sel)) TI += dir>=0 ? 1 : -1;
  if (TI<0) TI=0;
  if (TI>=TOUR.length) return endTour();
  const st=TOUR[TI], el=document.querySelector(st.sel);
  el.scrollIntoView({block:'nearest'});
  const pr=$('#panel').getBoundingClientRect(), r=el.getBoundingClientRect(), pad=6;
  const h=$('#tourHole');
  h.style.left=(r.left-pr.left-pad)+'px'; h.style.top=(r.top-pr.top-pad)+'px';
  h.style.width=(r.width+pad*2)+'px'; h.style.height=(r.height+pad*2)+'px';
  const c=$('#tourCard');
  c.innerHTML=`<h4>${st.t}</h4><p>${st.p}</p><div class="tf"><span class="tn">${TOUR.slice(0,TI+1).filter(x=>document.querySelector(x.sel)).length} / ${TOUR.filter(x=>document.querySelector(x.sel)).length}</span>
    <button class="tb" id="tSkip">${TI===0?'跳過':'上一步'}</button><button class="tb pri" id="tNext">${TOUR.slice(TI+1).some(x=>{ const e=document.querySelector(x.sel); if(!e) return false; const r=e.getBoundingClientRect(); return r.width>0&&r.height>0; })?'下一步':'完成'}</button></div>`;
  const below = (r.top-pr.top) < pr.height*0.5;
  requestAnimationFrame(()=>{ const ch=c.offsetHeight; c.style.top = below ? Math.min(pr.height-ch-12, r.bottom-pr.top+pad+12)+'px' : Math.max(12, r.top-pr.top-pad-12-ch)+'px'; });
  $('#tSkip').onclick=()=>{ if(TI===0) return endTour(); TI--; drawTour(-1); };
  $('#tNext').onclick=()=>{ TI++; drawTour(1); };
}

/* ── 收到旁邊 ── */
let collapsing=false;
async function collapse(){
  if (collapsing || document.body.classList.contains('collapsed')) return;
  collapsing=true; closeSheet();
  $('#panel').classList.add('away');
  await new Promise(r=>setTimeout(r,300));
  document.body.classList.add('collapsed');
  await api('/api/window',{action:'collapse'});
  collapsing=false;
}
async function expand(){
  if (!document.body.classList.contains('collapsed')) return;
  $('#panel').classList.add('away');
  await api('/api/window',{action:'expand'});
  document.body.classList.remove('collapsed');
  await new Promise(r=>setTimeout(r,40));
  requestAnimationFrame(()=>requestAnimationFrame(()=>$('#panel').classList.remove('away')));
}
$('#bFold').onclick=collapse;
// 側邊把手：點一下展開；按住上下拖可以換位置
(()=>{ const tab=$('#tab'); let y0=0, moved=false, down=false;
  tab.addEventListener('pointerdown', e=>{ down=true; moved=false; y0=e.screenY; tab.setPointerCapture(e.pointerId); });
  tab.addEventListener('pointermove', e=>{ if(!down) return;
    if(!moved && Math.abs(e.screenY-y0)>4){ moved=true; tab.classList.add('dragging'); api('/api/window',{action:'tabDrag', on:true}); } });
  const end=e=>{ if(!down) return; down=false; tab.classList.remove('dragging');
    if(moved) api('/api/window',{action:'tabDrag', on:false}); else expand(); };
  tab.addEventListener('pointerup', end); tab.addEventListener('pointercancel', end);
})();
$('#bAdd').onclick=()=>openEditor(null);
$('#bBye').onclick=async()=>{ closeSheet(); const r=await api('/api/window',{action:'quit'}); if (r && r.asked===false) toast('辛苦了，明天見！'); };
$('#qnT').addEventListener('keydown', async ev => {
  if (ev.key!=='Enter' || ev.isComposing) return;
  const t = ev.target.value.trim(); if (!t) return;
  ev.target.value='';
  const r = await api('/api/quick/add',{text:t});
  if (r.ok){ ui.openSec.add('quick'); await load(); const el=document.querySelector(`.task[data-id="${r.id}"]`); if(el){ el.classList.add('new'); el.scrollIntoView({block:'nearest',behavior:'smooth'}); } toast('貼上了：'+t); }
});
$('#bGear').onclick=openSettings;
$('#bOff').onclick=async()=>{ const r=await api('/api/swipe/check',{mode:'manual'}); if (r.swipe) openSwipe(r.swipe); else toast('今天的都做完了，辛苦了！'); };

