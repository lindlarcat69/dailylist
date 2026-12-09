// 開發測試用：DL_SHOT=資料夾 DL_SHOT_SCRIPT=test/smoke.js electron . 
// 把主畫面每個畫面都打開一次，抓「找不到函式」這類錯誤（畫面拆成好幾個檔案後特別需要）
module.exports = async function smoke(dir, T) {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const log = (...a) => { console.log('SMOKE', ...a); };
  T.win.webContents.on('console-message', (e, lvl, msg) => { if (lvl >= 3) log('錯誤', msg); });
  await wait(3500);
  const js = c => T.win.webContents.executeJavaScript(c).catch(e => log('錯誤', c.slice(0, 50), e.message));
  await js(`closeModal(); api('/api/init',{name:'測試',template:'tpl',autostart:false}).then(load); 1`); await wait(2000);
  for (const s of [
    `closeModal(); openSettings(); document.querySelectorAll('details.sg').forEach(d=>d.open=true); 1`,
    `closeSheet(); document.querySelector('#bAdd').click(); 1`,
    `closeSheet(); openAll(); 1`, `closeSheet(); openChangelog(); 1`, `closeModal(); openTeamIntro(); 1`,
    `closeModal(); startTour(); 1`, `endTour(); openLearn(); 1`, `closeSheet(); 1`,
    `document.querySelector('.task .chk').click(); 1`, `document.querySelector('.task .tx').click(); 1`,
    `document.querySelector('#bOff').click(); 1`, `closeModal(); 1`,
  ]) { await js(s); await wait(500); }
  // 白板也打開一次（便籤、庫存），抓語法錯誤
  T.API['board/notes']({ notes: [], stock: [{ id: 's1', name: '凍番茄', zone: 'frozen', site: '林口', cat: '加工品', batches: [{ id: 'b', qty: 2 }] }], me: { uid: 'me', name: '測試', site: '林口', role: 'admin', sites: [] }, sites: ['林口'] });
  T.openBoard({ mode: 'stock' }); T.boardWin.webContents.on('console-message', (e, lvl, msg) => { if (lvl >= 3) log('白板錯誤', msg); });
  await wait(2500); await T.boardWin.webContents.executeJavaScript(`document.querySelector('[data-m=notes]') && 1`).catch(e => log('白板錯誤', e.message));
  const ok = await T.boardWin.webContents.executeJavaScript(`!!document.querySelector('.sc')`).catch(() => false); if (!ok) log('錯誤', '白板庫存沒畫出來');
  require('fs').writeFileSync(dir + '/smoke.png', (await T.win.capturePage()).toPNG());
  log('完成'); T.quit();
};
