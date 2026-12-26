// 非公開の置き場（web-tools）から、選んだツールを1つだけ読み、隔離した枠の中で動かす画面。
const REPO = 'web-tools';
const API = 'https://api.github.com';
const CACHE = 'tool-files';
const PREFIX = 'tool-portal:';
const MAX_SAVE = 500_000;
const PATH = /^tools\/\d{4}-\d{2}\/[a-z0-9-]+$/;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };

const store = {
  get(name) { try { return JSON.parse(localStorage.getItem(PREFIX + name)); } catch { return null; } },
  set(name, value) { localStorage.setItem(PREFIX + name, JSON.stringify(value)); },
  drop(name) { localStorage.removeItem(PREFIX + name); },
};
let key = store.get('key');
let owner = store.get('owner');
let tools = store.get('tools') ?? [];
let stars = store.get('stars') ?? [];
let kind = '';
let running = null; // 今動かしているツール

async function github(path, { raw = false, token = key } = {}) {
  let res;
  try { res = await fetch(API + path, { cache: 'no-store', headers: { authorization: `Bearer ${token}`, accept: `application/vnd.github${raw ? '.raw' : ''}+json` } }); }
  catch { throw Object.assign(new Error('GitHubにつながりません。電波を確かめてください。'), { offline: true }); }
  if (res.status === 401) throw Object.assign(new Error('鍵が違うか、期限が切れています。新しい鍵を入れてください。'), { status: 401 });
  if (res.status === 404) throw Object.assign(new Error('見つかりません。'), { status: 404 });
  if (res.status === 403 || res.status === 429) throw new Error('GitHubに断られました。鍵の権限を確かめるか、少し待ってからもう一度試してください。');
  if (!res.ok) throw new Error(`GitHubがエラーを返しました（${res.status}）。`);
  return raw ? res.text() : res.json();
}
const file = (path) => github(`/repos/${owner}/${REPO}/contents/${path}`, { raw: true });

// ---- 最初の設定
function setup(message = '') {
  stop();
  $('home').hidden = true;
  $('tool').hidden = true;
  $('setup').hidden = false;
  $('setup-error').textContent = message;
}
$('setup').onsubmit = async (e) => {
  e.preventDefault();
  const token = $('key').value.trim();
  const button = $('setup').querySelector('button');
  button.disabled = true;
  $('setup-error').textContent = '';
  try {
    if (!/^[\w-]+$/.test(token)) throw new Error('鍵の形が正しくありません。');
    const { login } = await github('/user', { token });
    await github(`/repos/${login}/${REPO}`, { token }).catch((err) => { throw err.status === 404 ? new Error(`この鍵では「${REPO}」が見えません。鍵の対象に入っているか確かめてください。`) : err; });
    key = token; owner = login;
    store.set('key', key); store.set('owner', owner);
    $('key').value = '';
    $('setup').hidden = true;
    route();
    await refresh();
  } catch (err) { $('setup-error').textContent = err.message; } finally { button.disabled = false; }
};

// ---- 一覧
async function refresh() {
  $('reload').disabled = true;
  if (!tools.length) $('note').textContent = '読み込んでいます…';
  let message = '';
  try {
    const text = await file('index.json').catch((e) => { if (e.status === 404) return '{"tools":[]}'; throw e; });
    let list;
    try { list = JSON.parse(text).tools; } catch { /* 下で断る */ }
    if (!Array.isArray(list)) throw new Error('置き場の一覧を読めません。');
    tools = list.filter((t) => t && typeof t.id === 'string' && PATH.test(t.path)).map((t) => ({ id: t.id, path: t.path, name: String(t.name ?? t.id), description: String(t.description ?? ''), category: String(t.category ?? ''), updated: String(t.updated ?? '') }))
      .sort((a, b) => b.updated.localeCompare(a.updated));
    store.set('tools', tools);
    tidy().catch(() => {});
  } catch (e) {
    if (e.status === 401) { setup(e.message); return; }
    message = tools.length ? `${e.message} 前に読んだ一覧を出しています。` : e.message;
  } finally { $('reload').disabled = false; }
  // 直接開いたツールが、読み終えた一覧にあれば動かす。
  if (!running) route();
  draw(message);
}
function draw(message = '') {
  const kinds = [...new Set(tools.map((t) => t.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
  if (!kinds.includes(kind)) kind = '';
  $('kinds').replaceChildren(...(kinds.length > 1 ? ['', ...kinds].map((k) => {
    const b = el('button', { type: 'button', textContent: k || 'すべて', onclick: () => { kind = k; draw(); } });
    b.setAttribute('aria-pressed', String(k === kind));
    return b;
  }) : []));
  const words = $('search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = tools.filter((t) => (!kind || t.category === kind) && words.every((w) => `${t.name} ${t.description} ${t.category} ${t.id}`.toLowerCase().includes(w)));
  const starred = (t) => stars.includes(t.id);
  $('list').replaceChildren(...[...found.filter(starred), ...found.filter((t) => !starred(t))].map((t) => {
    const star = el('button', { type: 'button', className: 'star', textContent: starred(t) ? '★' : '☆', onclick: () => { stars = starred(t) ? stars.filter((id) => id !== t.id) : [...stars, t.id]; store.set('stars', stars); draw(); } });
    star.setAttribute('aria-label', `${t.name}をお気に入りにする`);
    star.setAttribute('aria-pressed', String(starred(t)));
    return el('li', {}, el('button', { type: 'button', className: 'open', onclick: () => { location.hash = t.id; } }, el('strong', { textContent: t.name }), el('small', { textContent: t.description })), star);
  }));
  $('list').hidden = !found.length;
  $('note').textContent = message || (found.length ? '' : tools.length ? '見つかりません。' : 'まだツールがありません。ハーネスで作って「置いといて」と頼むと、ここに出ます。');
}

// ---- 読んだツールの控え。1つにつき、いちばん新しいものだけ持つ。
const slot = (id) => new URL(`tool-files/${id}`, location.href.split('#')[0]).href;
async function kept(id) {
  const res = await (await caches.open(CACHE)).match(slot(id));
  return res && { updated: res.headers.get('x-updated'), html: await res.text() };
}
async function tidy() {
  const cache = await caches.open(CACHE);
  const have = new Set(tools.map((t) => slot(t.id)));
  for (const req of await cache.keys()) if (!have.has(req.url)) await cache.delete(req);
}
async function load(t) {
  const old = await kept(t.id).catch(() => null);
  if (old?.updated === t.updated) return { html: old.html };
  try {
    const html = await file(`${t.path}/index.html`);
    await caches.open(CACHE).then((c) => c.put(slot(t.id), new Response(html, { headers: { 'x-updated': t.updated } }))).catch(() => {});
    return { html };
  } catch (e) {
    if (e.offline && old) return { html: old.html, note: 'つながらないため、前に読んだ版を開いています。' };
    throw e;
  }
}

// ---- 動かす
// 枠の決まり。外との通信をすべて止める。別のページへ移ることは、外側の frame-src が止める。
const RULES = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' data: blob:; style-src 'unsafe-inline' data: blob:; img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src data: blob:; worker-src data: blob:; base-uri 'none'; form-action 'none'";
// 枠の中に入れる、設定を覚えるための窓口。実際に覚えるのは外側で、ツールごとに分ける。
function bridge() {
  const waiting = new Map();
  let n = 0;
  const outer = window.parent;
  window.addEventListener('message', (e) => {
    if (e.source !== outer || !waiting.has(e.data?.n)) return;
    const { resolve, reject } = waiting.get(e.data.n);
    waiting.delete(e.data.n);
    if (e.data.error) reject(new Error(e.data.error)); else resolve(e.data.value);
  });
  const ask = (body) => new Promise((resolve, reject) => { waiting.set(++n, { resolve, reject }); outer.postMessage({ ...body, n }, '*'); });
  Object.defineProperty(window, 'tool', { value: Object.freeze({ load: () => ask({ do: 'load' }), save: (value) => ask({ do: 'save', text: JSON.stringify(value) }) }) });
}
window.addEventListener('message', (e) => {
  if (!running?.frame || e.source !== running.frame.contentWindow || !e.data) return;
  const answer = (value) => e.source.postMessage({ n: e.data.n, ...value }, '*');
  const name = `data:${running.id}`;
  if (e.data.do === 'load') answer({ value: store.get(name) });
  else if (e.data.do === 'save') {
    try {
      const { text } = e.data;
      if (text === undefined) { store.drop(name); answer({}); return; }
      if (typeof text !== 'string' || text.length > MAX_SAVE) throw new Error('大きすぎて覚えられません。');
      store.set(name, JSON.parse(text));
      answer({});
    } catch (err) { answer({ error: err.name === 'QuotaExceededError' ? 'この端末の空きが足りません。' : err.message }); }
  }
});
function stop() {
  running = null;
  $('stage').replaceChildren();
}
async function start(t) {
  stop();
  const mine = running = { id: t.id, frame: null };
  $('home').hidden = true;
  $('tool').hidden = false;
  $('tool-name').textContent = t.name;
  document.title = t.name;
  $('tool-note').textContent = '読み込んでいます…';
  try {
    const { html, note = '' } = await load(t);
    if (running !== mine) return;
    const frame = el('iframe', { title: t.name, allow: 'clipboard-write; fullscreen; autoplay' });
    frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-downloads allow-pointer-lock');
    frame.srcdoc = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${RULES}"><script>(${bridge})()</script>${html}`;
    mine.frame = frame;
    $('stage').append(frame);
    $('tool-note').textContent = note;
  } catch (e) {
    if (running !== mine) return;
    if (e.status === 401) { setup(e.message); return; }
    $('tool-note').textContent = e.status === 404 ? 'このツールは置き場にありません。一覧を更新してください。' : e.message;
  }
}
function route() {
  if (!key) { setup(); return; }
  const id = decodeURIComponent(location.hash.slice(1));
  const t = id && tools.find((x) => x.id === id);
  if (t) { if (running?.id !== id) start(t); return; }
  stop();
  document.title = 'ツール置き場';
  $('tool').hidden = true;
  $('home').hidden = false;
  draw();
}
window.addEventListener('hashchange', route);
$('back').onclick = () => { history.pushState(null, '', location.pathname); route(); };
$('again').onclick = () => { const t = tools.find((x) => x.id === running?.id); if (t) start(t); };
$('search').oninput = () => draw();
$('reload').onclick = refresh;
$('options').onclick = () => { $('who').textContent = `${owner}/${REPO} につながっています。`; $('settings').showModal(); };
$('forget').onclick = async () => {
  if (!confirm('この端末から、鍵とデータを消しますか？')) return;
  for (const name of Object.keys(localStorage)) if (name.startsWith(PREFIX)) localStorage.removeItem(name);
  await caches.delete(CACHE);
  location.replace(location.pathname);
};

route();
if (key) refresh();
navigator.serviceWorker?.register('sw.js').catch(() => {});
