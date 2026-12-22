// 看照片：全螢幕、可以縮放拖曳、左右換張（電腦：滾輪／拖曳／方向鍵／Esc；手機：兩指縮放／拖曳／左右滑／點兩下）
// 白板（board.html）和手機版共用。用法：PhotoView.open([{ src, full }], 第幾張)
//   src：先顯示的圖（縮圖也可以）；full：選填，回傳大圖的函式（可以是 Promise）
(function () {
  const CSS = `.pv{position:fixed;inset:0;z-index:500;background:rgba(12,10,6,.94);display:none;touch-action:none;user-select:none;-webkit-user-select:none;overflow:hidden}
.pv.on{display:block}.pv img{position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;max-height:none;will-change:transform;-webkit-user-drag:none;box-shadow:0 8px 40px rgba(0,0,0,.5)}
.pv .pvb{position:absolute;z-index:2;border:0;background:rgba(255,255,255,.14);color:#fff;border-radius:999px;width:46px;height:46px;font-size:1.5rem;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}
.pv .pvb:hover{background:rgba(255,255,255,.26)}.pv .pvx{top:max(14px,env(safe-area-inset-top));right:14px}
.pv .pvl{left:12px;top:50%;margin-top:-23px}.pv .pvr{right:12px;top:50%;margin-top:-23px}
.pv .pvn{position:absolute;z-index:2;left:50%;transform:translateX(-50%);bottom:max(16px,env(safe-area-inset-bottom));color:#fff;font-size:.86rem;opacity:.85;background:rgba(0,0,0,.35);padding:4px 12px;border-radius:999px;white-space:nowrap}
.pv .pvz{position:absolute;z-index:2;right:14px;bottom:max(14px,env(safe-area-inset-bottom));display:flex;gap:8px}.pv .pvz .pvb{position:static;width:40px;height:40px;font-size:1.2rem}
@media (hover:none){.pv .pvl,.pv .pvr,.pv .pvz{display:none}}`;
  let el, img, items = [], at = 0, k = 1, k0 = 1, tx = 0, ty = 0, nw = 1, nh = 1, touched = false;
  const P = new Map(); let g = null, lastTap = 0;
  const vw = () => el.clientWidth, vh = () => el.clientHeight;
  function build() {
    if (el) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    el = document.createElement('div'); el.className = 'pv';
    el.innerHTML = '<img alt=""><button class="pvb pvx" title="關閉（Esc）">✕</button><button class="pvb pvl" title="上一張（←）">‹</button><button class="pvb pvr" title="下一張（→）">›</button><div class="pvz"><button class="pvb" data-z="-1" title="縮小">−</button><button class="pvb" data-z="0" title="原本大小">⤢</button><button class="pvb" data-z="1" title="放大">＋</button></div><div class="pvn"></div>';
    document.body.appendChild(el); img = el.querySelector('img');
    el.querySelector('.pvx').onclick = close; el.querySelector('.pvl').onclick = () => go(-1); el.querySelector('.pvr').onclick = () => go(1);
    el.querySelectorAll('[data-z]').forEach(b => b.onclick = () => { const z = +b.dataset.z; z === 0 ? fit() : zoomAt(vw() / 2, vh() / 2, z > 0 ? 1.5 : 1 / 1.5); });
    img.onload = () => { const ow = nw; nw = img.naturalWidth || 1; nh = img.naturalHeight || 1; const f = fitK();
      if (!touched || ow <= 1) fit(); else { k = k * ow / nw; k0 = f; tx = tx; clamp(); draw(); } };   // 縮圖換成大圖：放大的倍率不變
    el.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0018)); }, { passive: false });
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('dblclick', e => { if (e.target.closest('.pvb')) return; dbl(e.clientX, e.clientY); });
    window.addEventListener('keydown', e => { if (!el.classList.contains('on')) return;   // 開著的時候按鍵只給看圖用（Esc 不會連後面的視窗一起關）
      if (['Escape', 'ArrowLeft', 'ArrowRight', '+', '=', '-', '0'].includes(e.key)) { e.stopImmediatePropagation(); e.preventDefault(); }
      if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1);
      else if (e.key === '+' || e.key === '=') zoomAt(vw() / 2, vh() / 2, 1.4); else if (e.key === '-') zoomAt(vw() / 2, vh() / 2, 1 / 1.4); else if (e.key === '0') fit(); }, true);
    window.addEventListener('resize', () => { if (el.classList.contains('on')) fit(); });
  }
  const fitK = () => Math.min((vw() - 24) / nw, (vh() - 24) / nh, 2);
  function fit() { k0 = k = fitK(); tx = (vw() - nw * k) / 2; ty = (vh() - nh * k) / 2; touched = false; draw(); }
  function clamp() {
    const w = nw * k, h = nh * k;
    tx = w <= vw() ? (vw() - w) / 2 : Math.min(0, Math.max(vw() - w, tx));
    ty = h <= vh() ? (vh() - h) / 2 : Math.min(0, Math.max(vh() - h, ty));
  }
  function draw() { img.style.transform = `translate(${tx}px,${ty}px) scale(${k})`; }
  function zoomAt(px, py, f) {
    const nk = Math.min(k0 * 10, Math.max(k0, k * f)); if (nk === k) return;
    tx = px - (px - tx) * nk / k; ty = py - (py - ty) * nk / k; k = nk; touched = k > k0 * 1.01; clamp(); draw();
  }
  function dbl(x, y) { if (k > k0 * 1.05) fit(); else zoomAt(x, y, 2.5); }
  function down(e) {
    if (e.target.closest('.pvb')) return;
    el.setPointerCapture(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (P.size === 1) { g = { x: e.clientX, y: e.clientY, tx, ty, sx: e.clientX, moved: false, bg: e.target === el };
      const now = Date.now(); if (e.pointerType !== 'mouse' && now - lastTap < 300) { dbl(e.clientX, e.clientY); lastTap = 0; g = null; } else lastTap = now; }
    else if (P.size === 2) { const [a, b] = [...P.values()]; g = { pinch: Math.hypot(a.x - b.x, a.y - b.y), k, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, tx, ty }; }
  }
  function move(e) {
    if (!P.has(e.pointerId) || !g) return; P.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.pinch && P.size >= 2) {
      const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const nk = Math.min(k0 * 10, Math.max(k0 * 0.8, g.k * d / g.pinch));
      tx = mx - (g.mx - g.tx) * nk / g.k; ty = my - (g.my - g.ty) * nk / g.k; k = nk; touched = true; draw(); return;
    }
    const dx = e.clientX - g.x, dy = e.clientY - g.y; if (Math.abs(dx) + Math.abs(dy) > 4) g.moved = true;
    if (k > k0 * 1.01) { tx = g.tx + dx; ty = g.ty + dy; clamp(); draw(); }
    else { tx = g.tx + dx; draw(); }   // 沒放大：跟著手指左右移，放開時決定要不要換張
  }
  function up(e) {
    P.delete(e.pointerId); if (!g) return;
    if (g.pinch) { if (P.size < 2) { if (k < k0) fit(); else { clamp(); draw(); } g = P.size === 1 ? (() => { const [p] = [...P.values()]; return { x: p.x, y: p.y, tx, ty, sx: p.x, moved: true }; })() : null; } return; }
    if (P.size) return;
    const dx = e.clientX - g.sx;
    if (!(k > k0 * 1.01)) { if (dx < -60 && at < items.length - 1) go(1); else if (dx > 60 && at > 0) go(-1); else { clamp(); draw(); } }
    if (!g.moved && g.bg && e.pointerType === 'mouse') close();   // 滑鼠點黑色背景＝關掉
    g = null;
  }
  function show(i) {
    at = Math.max(0, Math.min(items.length - 1, i)); const it = items[at] || {};
    nw = 1; touched = false; img.src = it.src || '';
    if (it.full) Promise.resolve().then(it.full).then(s => { if (s && items[at] === it && s !== img.src) img.src = s; }).catch(() => {});
    el.querySelector('.pvn').textContent = items.length > 1 ? `${at + 1} / ${items.length}　${matchMedia('(hover:none)').matches ? '兩指縮放・左右滑換張' : '滾輪縮放・拖曳移動・← → 換張'}` : (matchMedia('(hover:none)').matches ? '兩指縮放・點兩下放大' : '滾輪縮放・拖曳移動・點兩下放大');
    el.querySelector('.pvl').style.visibility = at > 0 ? '' : 'hidden'; el.querySelector('.pvr').style.visibility = at < items.length - 1 ? '' : 'hidden';
  }
  function go(d) { if (items[at + d]) show(at + d); else { clamp(); draw(); } }
  function open(list, i) { build(); items = (list || []).filter(x => x && (x.src || x.full)); if (!items.length) return; el.classList.add('on'); show(i || 0); }
  function close() { if (el) el.classList.remove('on'); P.clear(); g = null; }
  window.PhotoView = { open, close, isOpen: () => !!(el && el.classList.contains('on')) };
})();
