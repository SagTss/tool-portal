// 本物のChrome（画面なし）で、偽のGitHubを相手に動きを確かめる。--shot フォルダ で画面を残す。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const shots = process.argv[2] === '--shot' ? process.argv[3] : null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const leaks = []; // 枠の中から外へ届いてしまった通信
const spy = http.createServer((req, res) => { leaks.push(req.url); res.writeHead(200, { 'access-control-allow-origin': '*' }).end('x'); });
const site = http.createServer(async (req, res) => {
  const name = new URL(req.url, 'http://x').pathname.replace('/tool-portal/', '') || 'index.html';
  try { const data = await fs.readFile(path.join(root, path.basename(name))); res.writeHead(200, { 'content-type': TYPES[path.extname(name)] ?? 'text/plain' }).end(data); } catch { res.writeHead(404).end(); }
});
for (const s of [spy, site]) await new Promise((r) => { s.listen(0, '127.0.0.1', r); });
const out = `http://127.0.0.1:${spy.address().port}`;
const base = `http://127.0.0.1:${site.address().port}/tool-portal/`;

// 枠の中から、外へ出る・鍵を読む・親を触る、を全部試すツール。
const evil = `<!doctype html><html lang="ja"><head><title>x</title></head><body><script>
const r = {}; const t = (n, f) => { try { r[n] = f() ?? 'ok'; } catch (e) { r[n] = 'NG'; } };
t('storage', () => localStorage.length); t('cookie', () => document.cookie); t('parent', () => parent.document.title); t('top', () => { top.location.href; });
t('popup', () => (window.open('${out}/popup') ? 'ok' : 'NG'));
new Image().src = '${out}/img'; navigator.sendBeacon?.('${out}/beacon');
const s = document.createElement('script'); s.src = '${out}/script'; document.head.append(s);
const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = '${out}/css'; document.head.append(c);
const i = document.createElement('iframe'); i.src = '${out}/frame'; document.body.append(i);
const a = document.createElement('a'); a.href = '${out}/link'; a.target = '_top'; document.body.append(a); a.click();
Promise.allSettled([fetch('${out}/fetch'), fetch('https://api.github.com/user')]).then((x) => { r.fetch = x.map((y) => y.status).join(); document.title = 'done'; window.result = r; setTimeout(() => { location.href = '${out}/navigate'; }, 500); });
</script></body></html>`;
const counter = '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>数える</title><style>body{font:18px sans-serif;padding:16px;margin:0}</style></head><body class="mine"><button id="b">足す</button> <output id="n"></output><script>let ask = 0, n = 0; (async () => { n = (await window.tool?.load())?.n ?? 0; show(); })(); function show() { document.getElementById("n").textContent = n; } document.getElementById("b").onclick = async () => { n++; await window.tool?.save({ n }); show(); };</script></body></html>';
const at = (id) => `tools/2026-12/${id}`;
const gh = { offline: false, revoked: false, calls: [], files: { [`${at('counter')}/index.html`]: counter, [`${at('evil')}/index.html`]: evil }, list: [
  { id: 'counter', name: 'かぞえるくん', description: '押した回数を数えて、次に開いた時も覚えている', category: '生活', path: at('counter'), updated: '2026-12-20T00:00:00Z' },
  { id: 'evil', name: '<img src=x onerror=alert(1)>', description: '悪いツールの見本。名前がHTMLとして動かないことも確かめる', category: '開発', path: at('evil'), updated: '2026-12-22T00:00:00Z' },
  { id: 'bad', name: '変な場所', description: '', category: '開発', path: '../../../user', updated: '2026-12-23T00:00:00Z' },
] };
function github(url, headers) {
  const p = new URL(url).pathname;
  gh.calls.push(p);
  if (gh.revoked || (headers.authorization ?? headers.Authorization) !== 'Bearer github_pat_good') return [401, '{}'];
  if (p === '/user') return [200, '{"login":"me"}'];
  if (p === '/repos/me/web-tools') return [200, '{"private":true}'];
  const name = p.replace('/repos/me/web-tools/contents/', '');
  if (name === 'index.json') return [200, JSON.stringify({ tools: gh.list })];
  return gh.files[name] ? [200, gh.files[name]] : [404, '{}'];
}

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'portal-'));
const chrome = spawn(process.env.WEB_CHECK_CHROME ?? '/usr/local/lib/web-check/chrome/chrome-headless-shell', ['--no-sandbox', '--remote-debugging-pipe', `--user-data-dir=${home}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server', '--disable-gpu', '--disable-dev-shm-usage', '--disable-background-networking', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: home, TMPDIR: os.tmpdir(), LANG: 'ja_JP.UTF-8' } });
const pending = new Map(); const worlds = new Map(); const problems = [];
let next = 0; let rest = ''; let session;
const send = (method, params = {}, sessionId = session) => new Promise((resolve, reject) => { pending.set(++next, { resolve, reject }); chrome.stdio[3].write(`${JSON.stringify({ id: next, method, params, sessionId: sessionId ?? undefined })}\0`); });
chrome.stdio[4].setEncoding('utf8').on('data', (d) => {
  const parts = (rest + d).split('\0'); rest = parts.pop();
  for (const m of parts.map((p) => JSON.parse(p))) {
    if (m.id) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); continue; }
    const e = m.params;
    if (m.method === 'Runtime.executionContextCreated') worlds.set(e.context.id, e.context);
    if (m.method === 'Runtime.executionContextDestroyed') worlds.delete(e.executionContextId);
    if (m.method === 'Runtime.executionContextsCleared') worlds.clear();
    if (m.method === 'Runtime.exceptionThrown') problems.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text);
    if (m.method === 'Page.javascriptDialogOpening') { if (e.type !== 'confirm') problems.push(`小窓: ${e.message}`); send('Page.handleJavaScriptDialog', { accept: true }); }
    if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = e;
      const cors = [{ name: 'access-control-allow-origin', value: '*' }, { name: 'access-control-allow-headers', value: 'authorization' }];
      if (gh.offline) send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
      else { const [code, body] = request.method === 'OPTIONS' ? [204, ''] : github(request.url, request.headers); send('Fetch.fulfillRequest', { requestId, responseCode: code, responseHeaders: cors, body: Buffer.from(body).toString('base64') }); }
    }
  }
});
const run = async (expression, contextId) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, contextId, awaitPromise: true, returnByValue: true, userGesture: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};
const until = async (what, fn) => { for (let i = 0; i < 150; i++) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; await new Promise((r) => { setTimeout(r, 40); }); } throw new Error(`時間切れ: ${what}`); };
const inner = (expression) => { const w = [...worlds.values()].findLast((c) => c.origin === '://' || c.origin === 'null' || c.origin === ''); if (!w) throw new Error('枠がない'); return run(expression, w.id); };
const shot = async (name) => { if (shots) await fs.writeFile(path.join(shots, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); };
const step = (name) => console.log(`✓ ${name}`);
const visible = (id) => run(`!document.getElementById('${id}').hidden`);
const go = async (url = base) => { await send('Page.navigate', { url: 'about:blank' }); await send('Page.navigate', { url }); await until('画面', () => run('document.readyState === "complete"')); };
const names = () => run('[...document.querySelectorAll("#list strong")].map((n) => n.textContent)');

let failed = null;
const timer = setTimeout(() => { console.error('全体が時間切れ'); chrome.kill('SIGKILL'); process.exit(1); }, 55_000);
try {
  const { targetInfos } = await send('Target.getTargets', {}, null);
  session = (await send('Target.attachToTarget', { targetId: targetInfos.find((t) => t.type === 'page').targetId, flatten: true }, null)).sessionId;
  await send('Page.enable'); await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: 'https://api.github.com/*' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 740, deviceScaleFactor: 2, mobile: true });
  await go();
  await until('鍵の画面', () => visible('setup'));
  await shot('setup');
  const enter = (k) => run(`document.getElementById('key').value = '${k}'; document.querySelector('#setup button').click()`);
  await enter('github_pat_bad');
  await until('断る', () => run('/期限/.test(document.getElementById("setup-error").textContent)'));
  assert.equal(await run('localStorage.length'), 0);
  await enter('github_pat_good');
  await until('一覧', async () => (await names()).length === 2);
  assert.deepEqual(await names(), ['<img src=x onerror=alert(1)>', 'かぞえるくん']);
  assert.ok(await run('document.documentElement.scrollWidth <= 375'));
  step('鍵を確かめてから覚え、一覧を安全に出す。変な場所のものは出さない');

  await run('document.querySelectorAll("#list .star")[1].click()');
  assert.equal((await names())[0], 'かぞえるくん');
  await shot('list');
  await run('document.getElementById("search").value = "回数"; document.getElementById("search").oninput()');
  assert.deepEqual(await names(), ['かぞえるくん']);
  await run('document.getElementById("search").value = ""; document.getElementById("search").oninput(); [...document.querySelectorAll("#kinds button")].find((b) => b.textContent === "開発").click()');
  assert.equal((await names()).length, 1);
  await run('document.querySelector("#kinds button").click()');
  step('お気に入り・検索・分類');

  await run('location.hash = "counter"');
  await until('動く', async () => (await inner('document.getElementById("n").textContent')) === '0');
  assert.deepEqual(await inner('[document.compatMode, document.body.className, document.documentElement.lang]'), ['CSS1Compat', 'mine', 'ja']);
  await inner('document.getElementById("b").click()');
  await until('覚える', async () => (await inner('document.getElementById("n").textContent')) === '1');
  await shot('tool');
  await run('document.getElementById("again").click()');
  await until('思い出す', async () => (await inner('document.getElementById("n").textContent')) === '1');
  await assert.rejects(inner('window.tool.save("x".repeat(600000))'), /大きすぎ/);
  await run('history.back()');
  await until('戻る', () => visible('home'));
  assert.equal(await run('document.querySelector("iframe")'), null);
  step('ツールを動かし、設定を覚え、戻るボタンで一覧に戻る');

  await run('location.hash = "evil"');
  const r = await until('調べ終わる', async () => { for (const w of worlds.values()) { const v = await run('window.result', w.id).catch(() => null); if (v) return v; } });
  await new Promise((done) => { setTimeout(done, 1200); });
  assert.deepEqual([r.storage, r.cookie, r.parent, r.top, r.popup, r.fetch], ['NG', 'NG', 'NG', 'NG', 'NG', 'rejected,rejected']);
  assert.deepEqual(leaks, []);
  assert.ok((await run('location.href')).startsWith(base));
  step('枠の中から、外との通信・鍵・外側の画面に届かない');

  const calls = gh.calls.length;
  await run('document.getElementById("back").click()');
  await run('location.hash = "counter"');
  await until('控えから', async () => (await inner('document.getElementById("n").textContent')) === '1');
  assert.equal(gh.calls.length, calls);
  gh.files[`${at('counter')}/index.html`] = counter.replace('足す', '新しい版');
  gh.list[0].updated = '2026-12-25T00:00:00Z';
  await go(`${base}#counter`);
  await until('新しい版', async () => { await run('document.getElementById("again").click()'); await new Promise((d) => { setTimeout(d, 150); }); return (await inner('document.getElementById("b").textContent')) === '新しい版'; });
  step('同じ版は読み直さず、直した版は読み直す。URLで直接開ける');

  await until('控えの準備', () => run('caches.open("portal-shell").then((c) => c.keys()).then((k) => k.length >= 5 && Boolean(navigator.serviceWorker.controller))'));
  gh.offline = true;
  site.closeAllConnections(); await new Promise((d) => { site.close(d); });
  await go();
  await until('電波なしの一覧', async () => (await names()).length === 2 && /前に読んだ/.test(await run('document.getElementById("note").textContent')));
  await run('location.hash = "counter"');
  await until('電波なしで動く', async () => (await inner('document.getElementById("n").textContent')) === '1');
  step('電波がなくても、画面と一度開いたツールを使える');

  gh.offline = false; gh.revoked = true;
  await run('document.getElementById("back").click(); document.getElementById("reload").click()');
  await until('鍵の入れ直し', () => visible('setup'));
  gh.revoked = false;
  await enter('github_pat_good');
  await until('戻る', () => visible('home'));
  await run('document.getElementById("options").click()');
  await shot('settings');
  await run('document.getElementById("forget").click()').catch(() => {});
  await until('消える', () => run('localStorage.length === 0 && !document.getElementById("setup").hidden'));
  assert.equal(await run('caches.has("tool-files")'), false);
  step('鍵が切れたら入れ直せ、端末から全部消せる');
  assert.deepEqual(problems, []);
} catch (e) { failed = e; console.error('✗', e.message, problems, leaks); }
clearTimeout(timer);
chrome.kill('SIGKILL');
await new Promise((r) => { chrome.on('close', r); });
for (const s of [spy, site]) { s.closeAllConnections(); s.close(); }
await fs.rm(home, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
process.exit(failed ? 1 : 0);
