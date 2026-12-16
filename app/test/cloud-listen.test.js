// 收指派：電腦上有暫存時，雲端資料跟暫存一模一樣也要收得到（v4.19.0 收不到別人寄來的指派就是這個）
const test = require('node:test'), assert = require('node:assert/strict');
const path = require('path'), fs = require('fs'), os = require('os'), { execFileSync } = require('child_process');

const fake = path.join(__dirname, 'fake-firebase.cjs');
const out = path.join(os.tmpdir(), 'dl-cloud-listen-test.js');
require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '..', 'scripts', 'cloud-entry.js')], bundle: true, format: 'iife', platform: 'node',
  outfile: out, logLevel: 'error', alias: { 'firebase/app': fake, 'firebase/auth': fake, 'firebase/firestore': fake } });

const run = mode => JSON.parse(execFileSync(process.execPath, ['-e', `
  global.window = global; global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; global.indexedDB = { deleteDatabase() {} };
  require(${JSON.stringify(out)});
  (async () => { await Cloud.ready(); const t0 = Date.now(); let got = null;
    Cloud.watchAssignments(r => { if (!got) got = { ms: Date.now() - t0, names: r.toMe.map(a => a.task.name) }; });
    await new Promise(r => setTimeout(r, 11000)); console.log(JSON.stringify(got)); process.exit(0); })();`], { env: { ...process.env, FAKE_MODE: mode } }).toString());

test('雲端資料跟暫存一樣：馬上收到別人寄來的指派', () => {
  const r = run('same'); assert.ok(r, '一直沒收到'); assert.deepEqual(r.names, ['清冷凍庫']); assert.ok(r.ms < 2000);
});
test('暫存是舊的：用雲端的', () => {
  const r = run('stale'); assert.ok(r); assert.deepEqual(r.names, ['清冷凍庫']);
});
test('雲端一直沒回：10 秒後先用暫存的，不會一直卡住', () => {
  const r = run('never'); assert.ok(r, '一直沒收到'); assert.deepEqual(r.names, ['清冷凍庫']); assert.ok(r.ms >= 9000 && r.ms < 11000);
});
