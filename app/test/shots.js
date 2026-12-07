// 開發測試用：DL_SHOT=資料夾 electron . 會跑這裡，截圖到那個資料夾（不會打包進安裝檔）
module.exports = async function shots(dir, T) {
  const { fs, path } = T;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const shot = async (w, n) => fs.writeFileSync(path.join(dir, n), (await w.capturePage()).toPNG());
  await wait(3000);
  const js = c => T.win.webContents.executeJavaScript(c);
  T.win.setSize(420, 980); await wait(300);
  // 成員管理（假資料）：版本、錯誤、雲端空間
  await js(`(() => { const ago = m => new Date(Date.now() - m*60000).toISOString();
    Cloud.current = () => ({ uid: 'me', name: '黃杰', role: 'admin' });
    Cloud.listMembers = async () => [{ uid: 'me', name: '黃杰', site: '林口', role: 'admin', active: true }, { uid: 'a', name: '王小明', site: '林口', role: 'member', active: true }];
    Cloud.listHealth = async () => ({ me: { pc: { ver: S.version, at: ago(1), os: 'Windows 10', errs: [], bg: { n: 3, bytes: 2.4e6 } } },
      a: { pc: { ver: '4.10.1', at: ago(60*24*4), os: 'Windows 10', errs: [{ t: ago(60), m: '更新：spawn EPERM' }] } } });
    Cloud.imgUsage = async () => ({ n: 42, bytes: 180e6 });
    closeModal&&closeModal(); openMembers(); return 1; })()`); await wait(1500);
  await shot(T.win, 'm1.png');
  // 團隊功能介紹
  await js(`closeSheet(); openTeamIntro(); 1`); await wait(700); await shot(T.win, 't1.png');
  await js(`document.querySelector('#tmN').click(); 1`); await wait(500); await shot(T.win, 't2.png');
  T.quit();
};
