'use strict';
// 學習模式：觀察「前景視窗標題」和「最近開啟的檔案」，學會每件事通常要用哪個檔案，
// 用完那個檔案就問你是不是做完了。所有資料只存在這台電腦，不會上傳。
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const KEEP_MIN = 45;          // 記憶最近幾分鐘的活動（只放記憶體）
const LOOK_MIN = 30;          // 打勾時往回看幾分鐘
const AWAY_MS = 2 * 60 * 1000; // 離開那個檔案多久算「用完了」
const IGNORE_APPS = new Set(['dailylist', 'electron', 'lockapp', 'searchhost', 'searchapp', 'shellexperiencehost', 'startmenuexperiencehost',
  'applicationframehost', 'textinputhost', 'systemsettings', 'taskmgr', 'powershell', 'conhost', 'idle', '']);
const IGNORE_TITLES = /^(program manager|工作檢視|task switching|新增分頁|new tab|開始|start|搜尋|search|通知中心|action center|line|teams|microsoft teams|outlook|收件匣|inbox|gmail|google|檔案總管|file explorer|本機|this pc|下載|downloads|桌面|desktop|文件|documents|首頁|home|每日工作清單)$/i;

// 名稱標準化：數字都變成 #，去掉副檔名，這樣每天不同日期的檔案會被當成同一個
function normName(s) {
  let x = String(s || '').trim().toLowerCase();
  x = x.replace(/\.(xlsx|xlsm|xls|docx|doc|pdf|csv|pptx|ppt|txt|jpg|jpeg|png|lnk)$/i, '');
  x = x.replace(/\d+/g, '#').replace(/\s+/g, ' ').replace(/^[\s\-_.]+|[\s\-_.]+$/g, '');
  return x;
}
const display = s => String(s || '').replace(/\.(lnk)$/i, '').trim();

// 視窗標題「成本表1205.xlsx - Excel」→ 取「成本表1205.xlsx」
function titleStem(title) {
  let t = String(title || '').replace(/^\*\s*/, '').replace(/\s*[\[(](唯讀|相容模式|read-only|compatibility mode|已儲存|saved)[\])]\s*/gi, ' ').trim();
  const parts = t.split(/\s+[-–—|]\s+/);
  if (parts.length > 1) parts.pop();          // 去掉最後的程式名稱
  t = parts.join(' - ').trim();
  return t;
}

function keysOf(ev) {
  const out = [];
  if (ev.kind === 'file') {
    const full = String(ev.path || ''), base = full.split(/[\\/]/).pop(), dirP = full.slice(0, Math.max(0, full.length - base.length - 1));
    const n = normName(base); if (n.length >= 2) out.push(['n:' + n, display(base)]);
    if (dirP && !ev.isDir) out.push(['d:' + dirP.toLowerCase(), dirP.split(/[\\/]/).pop() + ' 資料夾']);
    if (ev.isDir) out.push(['d:' + full.toLowerCase(), base + ' 資料夾']);
  } else if (ev.kind === 'win') {
    const stem = titleStem(ev.title);
    const n = normName(stem);
    if (n.length >= 2 && !IGNORE_TITLES.test(stem)) out.push(['n:' + n, stem]);
  }
  return out;
}

function createLearn(o) {
  // o: { dir, enabled(), dueTasks() -> [{id,name,occ,action,keys:[[k,label]]}], onDetect(task, label), log }
  const FILE = path.join(o.dir, 'learn.json');
  let L = { tasks: {}, auto: {}, block: {} };
  try { if (fs.existsSync(FILE)) L = Object.assign(L, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) {}
  let saveT = null;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { fs.writeFileSync(FILE, JSON.stringify(L)); } catch (e) {} }, 800); };

  let EV = [];                 // 最近的活動（只在記憶體）
  let cur = null;              // 現在前景的視窗
  const SESS = new Map();      // taskId|occ → { start, last, label }
  const asked = new Map();     // taskId|occ → { n, until }
  let ps = null, recentT = null, loopT = null, lastRecent = Date.now();

  function push(ev) {
    ev.at = ev.at || Date.now();
    ev.keys = keysOf(ev);
    if (ev.kind === 'win') cur = ev;          // 沒有線索的視窗也算「換到別的地方了」
    if (!ev.keys.length) return;
    EV.push(ev);
    const cut = Date.now() - KEEP_MIN * 60000; while (EV.length && EV[0].at < cut) EV.shift();
    match(ev);
  }

  // 每件事的「線索」：設定好的開檔路徑 ＋ 學到的（至少出現 2 次、一半以上的時候都有用到、而且不是大家都會用到的）
  function signature(id, actionKeys) {
    const sig = new Map();
    for (const [k, lab] of actionKeys || []) sig.set(k, { label: lab, from: 'action' });
    const t = L.tasks[id]; if (!t) return sig;
    const df = {};
    for (const x of Object.values(L.tasks)) for (const [k, c] of Object.entries(x.keys || {})) if (c >= 2) df[k] = (df[k] || 0) + 1;
    const tot = L.total || 0;
    for (const [k, c] of Object.entries(t.keys || {})) {
      if ((L.block[id] || []).includes(k) || !k.startsWith('n:')) continue;
      if (tot >= 6 && ((L.all || {})[k] || 0) / tot > 0.6) continue;   // 做什麼事都會開的（像聊天視窗），不算線索
      if (c >= 2 && c / Math.max(1, t.n) >= 0.5 && (df[k] || 0) <= 2) sig.set(k, { label: (t.label || {})[k] || k.slice(2), from: 'learn', c, n: t.n });
    }
    return sig;
  }

  function match(ev) {
    if (!o.enabled()) return;
    for (const t of o.dueTasks()) {
      const sig = signature(t.id, t.keys);
      const hit = ev.keys.find(([k]) => sig.has(k));
      if (!hit) continue;
      const sk = t.id + '|' + t.occ, now = Date.now();
      const s = SESS.get(sk) || { start: now, last: now, label: hit[1] };
      s.last = now; s.label = hit[1]; SESS.set(sk, s);
    }
  }

  function loop() {
    if (!o.enabled()) { SESS.clear(); return; }
    const now = Date.now();
    // 還開在前面的檔案，就算「還在用」
    if (cur) {
      const due = o.dueTasks();
      for (const t of due) {
        const sk = t.id + '|' + t.occ, s = SESS.get(sk); if (!s) continue;
        const sig = signature(t.id, t.keys);
        if (cur.keys.some(([k]) => sig.has(k))) s.last = now;
      }
    }
    for (const [sk, s] of [...SESS]) {
      if (now - s.last < AWAY_MS) continue;
      SESS.delete(sk);
      const [id, occ] = [sk.slice(0, sk.lastIndexOf('|')), sk.slice(sk.lastIndexOf('|') + 1)];
      const t = o.dueTasks().find(x => x.id === id && x.occ === occ); if (!t) continue;   // 已經做完或不是今天的
      const a = asked.get(sk) || { n: 0, until: 0 };
      if (now < a.until || a.n >= 3) continue;
      a.n++; a.until = now + 20 * 60000; asked.set(sk, a);
      o.onDetect(t, s.label, !!L.auto[id]);
    }
  }

  // 打勾時：把最近 30 分鐘用過的東西記下來
  function onDone(id) {
    const cut = Date.now() - LOOK_MIN * 60000;
    const seen = new Map();
    for (const ev of EV) if (ev.at >= cut) for (const [k, lab] of ev.keys) seen.set(k, lab);
    const t = L.tasks[id] = L.tasks[id] || { n: 0, keys: {}, label: {} };
    t.n++; L.total = (L.total || 0) + 1; L.all = L.all || {};
    for (const [k] of seen) if (k.startsWith('n:')) L.all[k] = (L.all[k] || 0) + 1;
    if (Object.keys(L.all).length > 800) for (const [k, c] of Object.entries(L.all)) if (c <= 1) delete L.all[k];
    for (const [k, lab] of seen) { if (!k.startsWith('n:')) continue; t.keys[k] = (t.keys[k] || 0) + 1; t.label[k] = lab; }
    // 太久沒出現的線索慢慢淡掉，避免越存越多
    const ks = Object.entries(t.keys).sort((a, b) => b[1] - a[1]);
    if (ks.length > 60) for (const [k] of ks.slice(60)) { delete t.keys[k]; delete t.label[k]; }
    for (const [sk] of [...SESS]) if (sk.startsWith(id + '|')) SESS.delete(sk);
    save();
  }
  function notYet(id, occ) { const sk = id + '|' + occ; const a = asked.get(sk) || { n: 0 }; a.until = Date.now() + 30 * 60000; asked.set(sk, a); }

  // ── Windows：前景視窗（PowerShell 每 3 秒看一次，只有換視窗才回報）＋「最近使用的檔案」資料夾
  let blocked = false;   // 這台電腦不允許開 PowerShell（安全設定）：就不要一直重試
  function startWatch() {
    if (process.platform !== 'win32' || ps || blocked) return;
    const script = `
$ErrorActionPreference='SilentlyContinue'
Add-Type @"
using System;using System.Runtime.InteropServices;using System.Text;
public class DLFW{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);}
"@
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$last=''
while($true){
  if(-not (Get-Process -Id ${process.pid})){exit}
  $h=[DLFW]::GetForegroundWindow();$sb=New-Object Text.StringBuilder 512;[void][DLFW]::GetWindowText($h,$sb,512)
  $p=0;[void][DLFW]::GetWindowThreadProcessId($h,[ref]$p);$n='';try{$n=(Get-Process -Id $p).ProcessName}catch{}
  $t=$sb.ToString();$k="$n|$t"
  if($k -ne $last){$last=$k;[Console]::WriteLine((@{p=$n;t=$t}|ConvertTo-Json -Compress))}
  Start-Sleep -Seconds 3
}`;
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    try {
      ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', enc], { windowsHide: true });
      let buf = ''; const dec = new (require('string_decoder').StringDecoder)('utf8');
      ps.stdout.on('data', d => {
        buf += dec.write(d); let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          try { const x = JSON.parse(line); if (!IGNORE_APPS.has(String(x.p || '').toLowerCase()) && x.t) push({ kind: 'win', app: x.p, title: x.t }); } catch (e) {}
        }
      });
      ps.on('error', e => { if (/EPERM|EACCES|ENOENT/.test(String(e))) { if (!blocked) o.log && o.log('學習模式：這台電腦不允許讀取視窗標題（' + e.code + '），只用「最近開啟的檔案」學習'); blocked = true; } ps = null; });
      ps.on('exit', () => { ps = null; });
    } catch (e) { if (/EPERM|EACCES/.test(String(e))) blocked = true; o.log && o.log('學習模式：' + e); ps = null; }
    const RECENT = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Recent');
    const { shell } = require('electron');
    recentT = setInterval(() => {
      try {
        const since = lastRecent; lastRecent = Date.now();
        for (const f of fs.readdirSync(RECENT)) {
          if (!f.toLowerCase().endsWith('.lnk')) continue;
          const st = fs.statSync(path.join(RECENT, f)); if (st.mtimeMs < since - 2000) continue;
          let target = ''; try { target = shell.readShortcutLink(path.join(RECENT, f)).target; } catch (e) {}
          if (!target) continue;
          let isDir = false; try { isDir = fs.statSync(target).isDirectory(); } catch (e) {}
          push({ kind: 'file', path: target, isDir, at: st.mtimeMs });
        }
      } catch (e) {}
    }, 20000);
  }
  function stopWatch() {
    if (ps) { try { ps.kill(); } catch (e) {} ps = null; }
    clearInterval(recentT); recentT = null; cur = null; EV = []; SESS.clear();
  }
  function sync() { if (o.enabled()) startWatch(); else stopWatch(); }
  loopT = setInterval(loop, 15000);

  return {
    push, loop, onDone, notYet, sync, stopWatch, keysOf, signature,
    get running() { return !!ps || process.platform !== 'win32'; },
    get blocked() { return blocked; },
    isAuto: id => !!L.auto[id],
    setAuto(id, on) { if (on) L.auto[id] = 1; else delete L.auto[id]; save(); },
    // 給「學習模式」面板看：每件事學到了什麼
    view(tasks) {
      return tasks.map(t => {
        const sig = signature(t.id, t.keys), x = L.tasks[t.id] || { n: 0, keys: {} };
        const cand = Object.entries(x.keys || {}).filter(([k, c]) => !sig.has(k) && !(L.block[t.id] || []).includes(k) && c >= 1).sort((a, b) => b[1] - a[1]).slice(0, 3)
          .map(([k, c]) => ({ k, label: (x.label || {})[k] || k.slice(2), c }));
        return { id: t.id, name: t.name, n: x.n || 0, auto: !!L.auto[t.id],
          sig: [...sig].map(([k, v]) => ({ k, label: v.label, from: v.from, c: v.c || 0 })), cand };
      });
    },
    forget(id, k) { if (k) { L.block[id] = [...new Set([...(L.block[id] || []), k])]; } else { delete L.tasks[id]; delete L.block[id]; } save(); },
    clearAll() { L = { tasks: {}, auto: {}, block: {}, total: 0, all: {} }; EV = []; SESS.clear(); save(); },
    recent() { return EV.slice(-20).map(e => ({ at: e.at, kind: e.kind, label: e.keys[0] && e.keys[0][1] })); },
  };
}

module.exports = { createLearn, normName, titleStem, keysOf };
