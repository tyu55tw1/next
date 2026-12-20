'use strict';
/* 小工具 */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mod = (t) => { if (!t) return -1; const m = String(t).match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : -1; };
const fmtMin = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
const nowMin = (d = new Date()) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const zh = v => v && typeof v === 'object' ? (v.Zh_tw || v.Zh || v.En || '') : (v == null ? '' : String(v));
const arr = j => Array.isArray(j) ? j : (j && typeof j === 'object' ? (Object.values(j).find(Array.isArray) || []) : []);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function dist(a, b, c, d) {
  const R = 6371000, r = Math.PI / 180;
  const x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r;
  return Math.sqrt(x * x + y * y) * R;
}
const fmtDist = m => m < 1000 ? Math.round(m / 10) * 10 + ' 公尺' : (m / 1000).toFixed(1) + ' 公里';
const walkMin = m => Math.max(1, Math.round(m / 70));   // 一分鐘約走 70 公尺

/* 本機儲存（設定、常用站牌、地點、對話） */
const LS = {
  get(k, d) { try { const v = localStorage.getItem('bn.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('bn.' + k, JSON.stringify(v)); } catch (e) { } },
  del(k) { try { localStorage.removeItem('bn.' + k); } catch (e) { } }
};

/* 線條圖示 */
const IC = {
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7h-7M14 6h2.5"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8L3.6 9.6l5.8-.8z"/>',
  starf: '<path fill="currentColor" d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8L3.6 9.6l5.8-.8z"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18H15a3 3 0 000-6H9a3 3 0 010-6h6.8"/>',
  train: '<rect x="5.5" y="3" width="13" height="14" rx="3.5"/><path d="M5.5 10.5h13M9 21l1.5-3.5M15 21l-1.5-3.5"/><circle cx="9" cy="13.8" r=".6" fill="currentColor"/><circle cx="15" cy="13.8" r=".6" fill="currentColor"/>',
  bus: '<rect x="4.5" y="3.5" width="15" height="14" rx="3"/><path d="M4.5 10.5h15M7.5 17.5v2.5M16.5 17.5v2.5M12 3.5v7"/><circle cx="8" cy="14" r=".7" fill="currentColor"/><circle cx="16" cy="14" r=".7" fill="currentColor"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  spark: '<path d="M12 3.5c.7 4.2 2.6 6.3 7.5 7.5-4.9 1.2-6.8 3.3-7.5 7.5-.7-4.2-2.6-6.3-7.5-7.5 4.9-1.2 6.8-3.3 7.5-7.5z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M10.5 21l2-6.5-2.5-2.5 1-4.5 3.5 3 3 1M9.5 9.5L7 12M12.5 14.5l2.5 6.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
  bellf: '<path fill="currentColor" d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 11-2.2-5.3M19.5 4.5v4.2h-4.2"/>',
  map: '<path d="M3.5 6.5l5.5-2.5 6 2.5 5.5-2.5v13.5l-5.5 2.5-6-2.5-5.5 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  list: '<path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11"/><circle cx="4.5" cy="6.5" r=".8" fill="currentColor"/><circle cx="4.5" cy="12" r=".8" fill="currentColor"/><circle cx="4.5" cy="17.5" r=".8" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  swap: '<path d="M7 4.5v15M4 7.5l3-3 3 3M17 19.5v-15M14 16.5l3 3 3-3"/>',
  swaph: '<path d="M4 8h15M16 5l3 3-3 3M20 16H5M8 13l-3 3 3 3"/>',
  locate: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22"/>',
  home: '<path d="M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
  school: '<path d="M3 9l9-4.5 9 4.5-9 4.5z"/><path d="M7 11v5c3 2 7 2 10 0v-5M21 9v5"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  upload: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19.5h14"/>',
  shield: '<path d="M12 3.5l7 2.5v5.5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6z"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 119.5 5a6 6 0 009.5 9.5z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
  aa: '<path d="M3 18l4.5-12L12 18M4.6 14h5.8M14 18l3-8 3 8M15 15.5h4"/>',
  gauge: '<path d="M4 17a8 8 0 1116 0"/><path d="M12 17l4-5"/>',
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  send: '<path d="M4 12l16-7.5-6 16.5-2.5-6.5z"/>',
  key: '<circle cx="8" cy="14" r="4"/><path d="M11 11l8.5-8.5M16 6l2.5 2.5M14 8l2 2"/>',
  cloud: '<path d="M7 17a4 4 0 0 1-.6-7.95A6 6 0 0 1 17.7 8.2 4.5 4.5 0 0 1 17.5 17z"/><path d="M8 20l-1 2M12 20l-1 2M16 20l-1 2"/>',
  metro: '<rect x="5" y="3.5" width="14" height="13.5" rx="4"/><path d="M5 11h14M8 21l2-4M16 21l-2-4"/><circle cx="9" cy="14" r=".7" fill="currentColor"/><circle cx="15" cy="14" r=".7" fill="currentColor"/>',
  hsr: '<path d="M4 15.5c0-5 3.5-9.5 10-9.5h2.5c2 0 3.5 1.5 3.5 3.5v6z"/><path d="M4 15.5h16M7 19.5l2-4M17 19.5l-2-4M13.5 6v5h6.5"/>'
};
/** iOS 分組清單的一列：左邊彩色小圖示、中間標題（下面可有灰色說明）、右邊值，可以點的有灰色 > */
function irow({ icon, color = 'gray', title, sub = '', value = '', act = '', arg = '', chev, cls = '' }) {
  const tag = act ? 'button' : 'div';
  const a = act ? ` data-act="${act}"${arg !== '' ? ` data-arg="${esc(arg)}"` : ''}` : '';
  const c = chev === undefined ? !!act : chev;
  return `<${tag} class="ir ${cls}"${a}>${icon ? `<span class="ii c-${color}">${ic(icon)}</span>` : ''}<span class="it"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${value !== '' ? `<span class="iv">${value}</span>` : ''}${c ? `<span class="ichev">${ic('next')}</span>` : ''}</${tag}>`;
}
/** iOS 開關 */
const iswitch = (on, act, arg = '', label = '') => `<button class="isw${on ? ' on' : ''}" data-act="${act}"${arg !== '' ? ` data-arg="${esc(arg)}"` : ''} role="switch" aria-checked="${!!on}"${label ? ` aria-label="${esc(label)}"` : ''}><i></i></button>`;
/** 一組：上面灰色小標、白色圓角群組、下面灰色說明 */
const igroup = (head, rows, foot = '', cls = '') => `${head ? `<div class="ih">${head}</div>` : ''}<div class="ig ${cls}">${rows}</div>${foot ? `<div class="if">${foot}</div>` : ''}`;
const ic = (n, cls = '') => `<i data-ic="${n}"${cls ? ` class="${cls}"` : ''}><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[n] || ''}</svg></i>`;
function fillIcons(root = document) {
  $$('i[data-ic]', root).forEach(el => { if (!el.firstChild) el.innerHTML = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[el.dataset.ic] || ''}</svg>`; });
}

/* 路線編號的顏色（台南的「橘3」「紅4」…；其他看第一個字） */
function routeColor(name) {
  const n = String(name || '');
  const map = [['橘', 'org'], ['紅', 'red'], ['綠', 'grn'], ['藍', 'blu'], ['黃', 'ylw'], ['棕', 'brn'], ['粉', 'pnk'], ['紫', 'pur'], ['幹', 'blu'], ['快', 'red'], ['捷', 'blu']];
  for (const [k, c] of map) if (n.startsWith(k)) return c;
  if (/^\d/.test(n)) return 'grn';
  return 'gry';
}
function busBadge(name, sm) { return `<span class="badge ${routeColor(name)}${sm ? ' sm' : ''}">${esc(name)}</span>`; }

let toastT = 0;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, ms);
}

/* 很小的 Markdown：只處理粗體和換行，其他都當文字 */
function mdLite(s) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[-*]\s+/gm, '• ');
}

window.WEB_VER = '2.6';
