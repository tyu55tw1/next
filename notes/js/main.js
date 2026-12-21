// 讀書筆記：畫面框架（分頁、上一頁、折疊螢幕兩欄、整理排隊、小工具）
import * as db from './db.js';
import { $, $$, esc, toast, sheet, closeTopSheet, hasSheet, blobUrl, debounce } from './util.js';
import { native, isIOS, standalone, widget, persist } from './platform.js';
import { runQueue, onQueue } from './ai.js';
import { widgetData } from './srs.js';
import { recoverRecordings } from './record.js';
import { VIEWS, openCapture } from './views.js';
import { VERSION } from './version.js';
import { startSync, syncNow, onSync } from './sync.js';   // 1.2：雲端同步
import { redirectResult } from './gdrive.js';
import { shouldWelcome, showWelcome } from './welcome.js';

const TABS = [
  { id: 'today', label: '今天', icon: '<path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/>' },
  { id: 'subjects', label: '科目', icon: '<path d="M5 4h4v16H5zM10 4h4v16h-4zM15.2 5.1l3.8-1 3.8 14.6-3.8 1z"/>' },
  { id: 'add', label: '', icon: '' },
  { id: 'review', label: '複習', icon: '<path d="M4 6h12v12H4z"/><path d="M8 3h12v12"/>' },
  { id: 'more', label: '更多', icon: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>' },
];
const stacks = { today: ['today'], subjects: ['subjects'], review: ['review'], more: ['more'] };
let tab = 'today';
const scrolls = new Map();

function top() { const s = stacks[tab]; return s[s.length - 1]; }
function wide() { return window.innerWidth >= 760; }

export function go(route, { replace = false } = {}) {
  const root = route.split('/')[0];
  if (stacks[root] && route === root) { tab = root; stacks[tab] = [root]; return render(); }
  const s = stacks[tab];
  saveScroll();
  if (replace) s[s.length - 1] = route; else if (s[s.length - 1] !== route) s.push(route);
  render();
}
export function back() {
  const s = stacks[tab];
  if (s.length > 1) { s.pop(); render(); return true; }
  if (tab !== 'today') { tab = 'today'; render(); return true; }
  return false;
}
export function switchTab(t) {
  if (t === 'add') { openCapture(ctx); return; }
  if (t === tab) { stacks[t] = [t]; } else tab = t;
  render();
}

function saveScroll() { $$('.pane').forEach(p => { if (p.dataset.route) scrolls.set(p.dataset.route, p.scrollTop); }); }

const ctx = { go, back, switchTab, render: () => render(), get tab() { return tab; } };

async function paint(pane, route) {
  const [name, ...args] = route.split('/');
  const view = VIEWS[name];
  if (!view) { pane.innerHTML = '<p class="empty">找不到這一頁</p>'; return null; }
  let v;
  try { v = await view(args, ctx); }
  catch (e) { console.error(e); pane.innerHTML = `<p class="empty">這一頁打不開：${esc(e.message)}</p>`; return null; }
  if (!v) { pane.innerHTML = '<p class="empty">這篇已經刪掉了</p>'; return null; }
  const same = pane.dataset.route === route;
  const keep = same ? pane.scrollTop : (scrolls.get(route) || 0);
  pane.dataset.route = route;
  pane.innerHTML = `<div class="pane-in">${v.html}</div>`;
  hydrate(pane);
  if (v.mount) v.mount(pane.firstElementChild, ctx);   // 掛在這次的內容上（不是 pane 本身），換頁時舊的事件會跟著消失
  pane.scrollTop = keep;
  return v;
}

/** 把 data-blob 的照片換成真的圖 */
export async function hydrate(el) {
  for (const img of $$('img[data-blob]', el)) {
    const u = await blobUrl(img.dataset.blob, db.getBlob);
    if (u) img.src = u; else if (!img.dataset.opt) img.closest('.thumb, .photo')?.classList.add('missing');
  }
}

let rendering = false, again = false;
async function render() {
  if (rendering) { again = true; return; }
  rendering = true;
  try {
    const s = stacks[tab];
    const two = wide() && s.length > 1;
    const L = $('#pane-l'), R = $('#pane-r');
    document.body.classList.toggle('two', two);
    let v;
    if (two) { await paint(L, s[0]); v = await paint(R, top()); }
    else { L.dataset.route = ''; L.innerHTML = ''; v = await paint(R, top()); }
    const title = v ? v.title : '';
    const canBack = s.length > 1 || tab !== 'today';
    $('#top').innerHTML = `<button class="icon-btn" id="btn-back" ${s.length > 1 ? '' : 'hidden'} aria-label="上一頁"><svg viewBox="0 0 24 24"><path d="M15 5 8 12l7 7"/></svg></button>
      <h1>${esc(title || '')}</h1><div class="top-actions">${v && v.actions ? v.actions : ''}<button class="icon-btn" id="btn-search" aria-label="搜尋"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></button></div>`;
    $('#btn-back').onclick = back;
    $('#btn-search').onclick = () => go('search');
    if (v && v.mountTop) v.mountTop($('#top'), ctx);
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    void canBack;
  } finally {
    rendering = false;
    if (again) { again = false; render(); }
  }
}

// 資料有變就重畫（正在打字的那一欄不重畫，免得打到一半被洗掉）
const rerender = debounce(() => {
  const a = document.activeElement;
  if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.closest('.pane')) { pendingRedraw = true; return; }
  if (document.querySelector('.annot') || document.querySelector('.pane .run') || document.body.classList.contains('busy')) { pendingRedraw = true; return; }
  saveScroll(); render();
}, 250);
let pendingRedraw = false;
document.addEventListener('focusout', () => setTimeout(() => { if (pendingRedraw) { pendingRedraw = false; rerender(); } }, 300));

const pushWidget = debounce(async () => widget(await widgetData()), 1500);
db.onChange(set => {
  rerender();
  if (set.has('cards') || set.has('subjects')) pushWidget();
});
onQueue(() => rerender());

// ---- Android 外殼呼叫的 ----
window.appBack = () => {
  if (window.__annotClose) { window.__annotClose(); return true; }
  if (hasSheet()) { closeTopSheet(); return true; }
  return back();
};
window.appResume = () => { runQueue(); pushWidget(); rerender(); };
window.appPause = () => { syncNow(); };   // 1.2：離開 App 前把剛寫的傳上去
window.appTheme = () => applyTheme();
window.setInsets = (t, r, b, l) => { const s = document.documentElement.style; s.setProperty('--it', t + 'px'); s.setProperty('--ir', r + 'px'); s.setProperty('--ib', b + 'px'); s.setProperty('--il', l + 'px'); };

async function applyTheme() {
  const t = await db.meta('theme', 'auto');
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name=theme-color]').setAttribute('content', dark ? '#121417' : '#f6f7f9');
  document.documentElement.style.setProperty('--fs', (await db.meta('fontScale', 1)) + '');
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// 有 data-go 的地方點下去就換頁；折疊螢幕兩欄時，點左欄是換右欄的內容
document.addEventListener('click', e => {
  const a = e.target.closest('[data-go]');
  if (!a || e.defaultPrevented) return;
  e.preventDefault();
  const route = a.dataset.go;
  if (wide() && a.closest('#pane-l')) { saveScroll(); stacks[tab] = [stacks[tab][0], route]; render(); }
  else go(route);
});

// 1.2：iPhone 自動換權杖會整頁轉去 Google 再回來，先記下在哪一頁，回來時打開同一頁
window.__saveNav = () => sessionStorage.setItem('notes.nav', JSON.stringify({ tab, stacks, at: Date.now() }));
function restoreNav() {
  try {
    const n = JSON.parse(sessionStorage.getItem('notes.nav') || 'null');
    sessionStorage.removeItem('notes.nav');
    if (!n || Date.now() - n.at > 5 * 60 * 1000 || !stacks[n.tab]) return;
    for (const k of Object.keys(stacks)) if (Array.isArray(n.stacks[k]) && n.stacks[k][0] === k) stacks[k] = n.stacks[k].filter(r => typeof r === 'string').slice(0, 20);
    tab = n.tab;
  } catch (e) { }
}

async function start() {
  restoreNav();
  document.body.classList.toggle('native', native);
  document.body.classList.toggle('ios', isIOS);
  $('#tabs').innerHTML = TABS.map(t => t.id === 'add'
    ? `<button data-tab="add" class="add" aria-label="拍照收進來"><svg viewBox="0 0 24 24"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg></button>`
    : `<button data-tab="${t.id}"><svg viewBox="0 0 24 24">${t.icon}</svg><span>${t.label}</span></button>`).join('');
  $('#tabs').onclick = e => { const b = e.target.closest('button'); if (b) switchTab(b.dataset.tab); };
  await applyTheme();
  window.addEventListener('resize', debounce(() => render(), 150));
  window.addEventListener('online', () => runQueue());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { runQueue(); rerender(); } });
  await render();
  await recoverRecordings();
  // 1.2：雲端同步（有登入才會做事）。正在打字、錄音、畫註記時，iPhone 不會自動轉去 Google 換權杖
  startSync({ busyNow: () => hasSheet() || !!document.querySelector('.annot') || document.body.classList.contains('busy') || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '') });
  window.addEventListener('sync-auth', e => { const d = e.detail || {}; toast(d.ok ? '已連上 Google 雲端硬碟，開始同步' : d.error || '登入沒有成功', 3500); rerender(); });
  onSync(st => { if (!st.running || /^(settings|backup)/.test(top())) rerender(); });
  if (redirectResult && !(redirectResult.ok && redirectResult.silent)) toast(redirectResult.ok ? '已連上 Google 雲端硬碟，開始同步' : redirectResult.error, 3500);
  // 1.2：iPhone、iPad 第一次打開先用 Google 帳號登入（還沒加到主畫面時先教加到主畫面，因為 Safari 分頁和主畫面的資料是分開的）
  if (!native && !(isIOS && !standalone) && (await shouldWelcome())) showWelcome({ error: redirectResult && !redirectResult.ok && !redirectResult.silent ? redirectResult.error : '' });
  runQueue();
  pushWidget();
  setTimeout(() => db.compact().catch(() => { }), 8000);
  if (!native && 'serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(reg); });
      });
    }).catch(() => { });
  }
  // iPhone 還沒加到主畫面：第一次打開教一下
  if (isIOS && !standalone && !(await db.meta('iosTip'))) {
    db.setMeta('iosTip', 1);
    sheet(`<h3>加到主畫面</h3><p class="sheet-msg">在 Safari 按下方的「分享」按鈕，選「加入主畫面」。之後從主畫面的「讀書筆記」打開，就像 App 一樣，資料也比較不會被清掉。打開後再用 Google 帳號登入（Safari 分頁和主畫面的資料是分開的，要在主畫面那個登入）。</p><div class="row end"><button class="btn primary" data-close="">知道了</button></div>`);
  }
  persist();
  console.log('讀書筆記 ' + VERSION);
}

function showUpdate(reg) {
  const b = document.createElement('button');
  b.className = 'update-bar';
  b.textContent = '畫面有新版，點一下更新';
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload());
  b.onclick = () => { if (reg.waiting) reg.waiting.postMessage('skip'); else location.reload(); };
  document.body.appendChild(b);
}

export { ctx };
start();
