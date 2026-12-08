// 主畫面：基本工具：日期、月曆元件、背景輪播
// 這幾個檔案依序載入、共用同一個全域範圍（見 index.html 最下面）
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const WK = '日一二三四五六';          // 月曆用（週日開始）
const WKM = '一二三四五六日';         // 任務的星期（0=週一）
let S = null;                       // 伺服器回來的狀態
const ui = { openSec: new Set(['quick','daily','deadline','week']), openTask: null };  // 「之後才出現」預設收起來
try { const o = JSON.parse(localStorage.getItem('openSec')||'null'); if (Array.isArray(o)) ui.openSec = new Set(o); } catch(e){}
ui.openSec.add('quick');

async function api(path, body){
  try{ return await window.dl.api(path, body||{}); }
  catch(e){ toast('程式出錯了：'+e.message, true); return {ok:false}; }
}
let toastT;
function toast(t, bad, undo){
  const el=$('#toast'); el.textContent=t; el.className='on'+(bad?' bad':'')+(undo?' undo':'');
  if (undo){ const b=document.createElement('button'); b.textContent='復原'; b.onclick=async()=>{ el.className=''; clearTimeout(toastT); try{ await undo(); }catch(e){ toast('沒復原成功：'+e.message, true); } }; el.appendChild(b); }
  clearTimeout(toastT); toastT=setTimeout(()=>el.className=bad?'bad':'', undo?6000:bad?4200:2400);
}

/* ── 日期 ── */
const pad = n => String(n).padStart(2,'0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const fromIso = s => { const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d); };
function parseDateText(t){
  t = (t||'').trim().replace(/[年月\.]/g,'/').replace(/日/g,'').replace(/-/g,'/');
  const p = t.split('/').filter(Boolean).map(Number);
  const now = new Date();
  let y,m,d;
  if (p.length===3){ [y,m,d]=p; if (y<1000) y+=1911; }
  else if (p.length===2){ y=now.getFullYear(); [m,d]=p; }
  else if (p.length===1 && String(p[0]).length===7){ const s=String(p[0]); y=+s.slice(0,3)+1911; m=+s.slice(3,5); d=+s.slice(5); }
  else return null;
  const x = new Date(y,m-1,d);
  return (x.getMonth()===m-1 && x.getDate()===d) ? iso(x) : null;
}
const nice = s => { if(!s) return ''; const d=fromIso(s); return `${d.getMonth()+1}/${d.getDate()}（${WK[d.getDay()]}）`; };

/* ── 月曆元件 ── */
function calendar(el, value, onPick){
  let sel = value || '';
  let base = sel ? fromIso(sel) : new Date(); base = new Date(base.getFullYear(), base.getMonth(), 1);
  function draw(){
    const y=base.getFullYear(), m=base.getMonth(), first=new Date(y,m,1).getDay(), days=new Date(y,m+1,0).getDate();
    const td = iso(new Date());
    let h = `<div class="cal-h"><button data-c="-1">‹</button><b>${y} 年 ${m+1} 月</b><button data-c="1">›</button></div><div class="cal-g">`;
    for (const w of WK) h += `<span class="w">${w}</span>`;
    for (let i=0;i<first;i++) h += '<span></span>';
    for (let d=1; d<=days; d++){
      const s = `${y}-${pad(m+1)}-${pad(d)}`, wd = new Date(y,m,d).getDay();
      h += `<button data-d="${s}" class="${s===td?'td':''} ${s===sel?'sel':''} ${(wd===0||wd===6)?'we':''}">${d}</button>`;
    }
    el.innerHTML = h + '</div>';
  }
  el.onclick = e => {
    const b = e.target.closest('button'); if(!b) return;
    if (b.dataset.c){ base = new Date(base.getFullYear(), base.getMonth()+ +b.dataset.c, 1); draw(); }
    if (b.dataset.d){ sel=b.dataset.d; draw(); onPick && onPick(sel); }
  };
  draw();
  return { set(v){ sel=v; if(v){ const d=fromIso(v); base=new Date(d.getFullYear(), d.getMonth(), 1);} draw(); } };
}

/* ── 背景輪播 ── */
let bgTimer=null, bgIdx=0, bgFlip=false, bgKey='';
function setupBg(){
  const s=S.settings, list=(s.bgOn ? S.bgs : []);
  const key = list.join('|')+'#'+s.bgInterval+'#'+s.bgOn;
  if (key===bgKey) return; bgKey=key;
  clearInterval(bgTimer);
  const A=$('#bgA'), B=$('#bgB');
  if (!list.length){ A.classList.remove('on'); B.classList.remove('on'); return; }
  const show = () => {
    const name = list[bgIdx % list.length];
    const el = bgFlip ? B : A, other = bgFlip ? A : B;
    bgFlip=!bgFlip; bgIdx++;
    window.dl.bgUrl(name).then(url => {
      const img = new Image();
      img.onload = () => { el.style.backgroundImage = `url("${url}")`; el.classList.add('on'); other.classList.remove('on'); };
      img.src = url;
    });
  };
  show();
  if (list.length>1) bgTimer = setInterval(show, Math.max(5, +s.bgInterval||30)*1000);
}
function applyLook(){
  const s=S.settings;
  const op = +s.opacity, hasImg = s.bgOn && S.bgs.length > 0, st = document.documentElement.style;
  // 有背景圖：「底色濃淡」管圖片蓋住桌面的程度，「背景圖片清楚程度」管圖片上那層霧（白色＋模糊）有多厚
  const clr = s.bgClear==null ? .7 : +s.bgClear;
  st.setProperty('--glass', `rgba(255,251,240,${hasImg ? (1-clr)*0.6 : op})`);
  st.setProperty('--blur', hasImg ? `${Math.round((1-clr)*18)}px` : '18px');
  st.setProperty('--imgOp', hasImg ? op : 1);
  document.body.classList.toggle('hasimg', hasImg);
  st.setProperty('--cardA', hasImg ? Math.min(.9, .42 + (1-clr)*.45) : Math.min(.9, .35 + op*.5));
  document.documentElement.style.fontSize = (15*(+s.fontScale||1))+'px';
  setupBg();
}

