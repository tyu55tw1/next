// 共用小工具：跳脫、提示、對話框、日期、圖片壓縮、簡單 Markdown
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const DAY = 864e5;
export function startOfDay(t = Date.now()) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
export function endOfDay(t = Date.now()) { return startOfDay(t) + DAY - 1; }
export function ymd(t = Date.now()) { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
export function parseYmd(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null; }
export function daysUntil(s) { const t = parseYmd(s); return t == null ? null : Math.round((t - startOfDay()) / DAY); }
const WD = '日一二三四五六';
export function fmtDate(t) { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; }
export function fmtTime(t) { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
export function fmtWhen(t) {
  const diff = startOfDay() - startOfDay(t);
  if (diff === 0) return '今天 ' + fmtTime(t);
  if (diff === DAY) return '昨天 ' + fmtTime(t);
  return fmtDate(t);
}
export function fmtMin(m) { m = Math.round(m); return m < 60 ? `${m} 分` : `${Math.floor(m / 60)} 小時${m % 60 ? ' ' + (m % 60) + ' 分' : ''}`; }
export function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
export function weekdayName(n) { return '星期' + WD[n % 7]; }

// ---- 提示訊息 ----
let toastTimer;
export function toast(msg, ms = 2600) {
  let t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---- 底部彈出視窗 ----
const sheetStack = [];
export function sheet(html, { onMount, wide } = {}) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet${wide ? ' wide' : ''}" role="dialog">${html}</div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
    const close = v => {
      if (!wrap.isConnected) return;
      wrap.classList.remove('open');
      setTimeout(() => wrap.remove(), 200);
      const i = sheetStack.indexOf(api); if (i >= 0) sheetStack.splice(i, 1);
      resolve(v);
    };
    const api = { el: wrap.firstChild, close };
    sheetStack.push(api);
    wrap.addEventListener('click', e => { if (e.target === wrap) close(null); const c = e.target.closest('[data-close]'); if (c) close(c.dataset.close || null); });
    if (onMount) onMount(api.el, close);
  });
}
export function closeTopSheet() { const s = sheetStack[sheetStack.length - 1]; if (s) { s.close(null); return true; } return false; }
export function hasSheet() { return sheetStack.length > 0; }

export function confirmBox(msg, { ok = '確定', cancel = '取消', danger = false } = {}) {
  return sheet(`<p class="sheet-msg">${esc(msg)}</p><div class="row end"><button class="btn ghost" data-close="">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-close="ok">${esc(ok)}</button></div>`).then(v => v === 'ok');
}

export function promptBox(title, value = '', { placeholder = '', multiline = false, ok = '好', type = 'text' } = {}) {
  return sheet(`<h3>${esc(title)}</h3>${multiline ? `<textarea class="inp" rows="5" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input class="inp" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}">`}
    <div class="row end"><button class="btn ghost" data-close="">取消</button><button class="btn primary" data-act="ok">${esc(ok)}</button></div>`,
    { onMount(el, close) {
      const i = el.querySelector('.inp');
      setTimeout(() => i.focus(), 120);
      el.querySelector('[data-act=ok]').onclick = () => close(i.value);
      if (!multiline) i.addEventListener('keydown', e => { if (e.key === 'Enter') close(i.value); });
    } }).then(v => v == null ? null : String(v));
}

export function choose(title, options) {
  // options: [{v, label, sub}]
  return sheet(`<h3>${esc(title)}</h3><div class="list">${options.map(o => `<button class="li" data-close="${esc(o.v)}"><span>${esc(o.label)}</span>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</button>`).join('')}</div><div class="row end"><button class="btn ghost" data-close="">取消</button></div>`);
}

// ---- 圖片：縮到最長邊 1800、JPEG，存之前先縮小 ----
export async function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('讀不到這張圖')); img.src = url; });
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
export async function compressImage(file, max = 1800, q = 0.82) {
  const img = await loadImage(file);
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
  return { blob, w, h };
}
export function blobToB64(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}
export function b64ToBlob(b64, type) { const s = atob(b64); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Blob([a], { type }); }

// 照片網址快取（object URL）
const urlCache = new Map();
export async function blobUrl(id, getBlob) {
  if (urlCache.has(id)) return urlCache.get(id);
  const b = await getBlob(id);
  if (!b) return null;
  const u = URL.createObjectURL(b.blob);
  urlCache.set(id, u);
  if (urlCache.size > 300) { const [k, v] = urlCache.entries().next().value; URL.revokeObjectURL(v); urlCache.delete(k); }
  return u;
}
export function dropUrl(id) { const u = urlCache.get(id); if (u) { URL.revokeObjectURL(u); urlCache.delete(id); } }

// ---- 螢光筆：[[y|文字]] → <mark>；顏色 y 黃 g 綠 b 藍 r 紅 p 紫 ----
export const HL = { y: '黃', g: '綠', b: '藍', r: '紅', p: '紫' };
export function renderMarked(text) {
  return esc(text).replace(/\[\[([ygbrp])\|([\s\S]+?)\]\]/g, (_, c, t) => `<mark class="m-${c}">${t}</mark>`).replace(/\n/g, '<br>');
}
export function stripMarks(text) { return String(text || '').replace(/\[\[[ygbrp]\|([\s\S]+?)\]\]/g, '$1'); }

// ---- 很小的 Markdown（考前講義用）：標題、條列、粗體、表格、引用 ----
export function md(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  let out = '', list = null, table = null;
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>');
  const endList = () => { if (list) { out += `</${list}>`; list = null; } };
  const endTable = () => {
    if (!table) return;
    const rows = table.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r));
    out += '<table>' + rows.map((r, i) => '<tr>' + r.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(c => i === 0 ? `<th>${inline(c.trim())}</th>` : `<td>${inline(c.trim())}</td>`).join('') + '</tr>').join('') + '</table>';
    table = null;
  };
  for (const l of lines) {
    if (/^\s*\|.*\|\s*$/.test(l)) { endList(); (table = table || []).push(l); continue; }
    endTable();
    let m;
    if ((m = /^(#{1,4})\s+(.*)/.exec(l))) { endList(); const n = Math.min(4, m[1].length + 1); out += `<h${n}>${inline(m[2])}</h${n}>`; }
    else if ((m = /^\s*[-*•]\s+(.*)/.exec(l))) { if (list !== 'ul') { endList(); out += '<ul>'; list = 'ul'; } out += `<li>${inline(m[1])}</li>`; }
    else if ((m = /^\s*\d+[.)]\s+(.*)/.exec(l))) { if (list !== 'ol') { endList(); out += '<ol>'; list = 'ol'; } out += `<li>${inline(m[1])}</li>`; }
    else if ((m = /^>\s?(.*)/.exec(l))) { endList(); out += `<blockquote>${inline(m[1])}</blockquote>`; }
    else if (!l.trim()) { endList(); }
    else { endList(); out += `<p>${inline(l)}</p>`; }
  }
  endList(); endTable();
  return out;
}

// ---- 搜尋、問筆記用：把文字切成中文兩字一組和英文單字 ----
export function grams(s) {
  s = String(s || '').toLowerCase();
  const out = new Set();
  (s.match(/[a-z0-9][a-z0-9\-]{1,}/g) || []).forEach(w => out.add(w));
  const han = s.replace(/[^\u3400-\u9fff]+/g, ' ').split(' ');
  for (const seg of han) { if (seg.length === 1) out.add(seg); for (let i = 0; i < seg.length - 1; i++) out.add(seg.slice(i, i + 2)); }
  return out;
}

export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

export const COLORS = ['#1E6FD9', '#2BB3A3', '#E0663D', '#8E5BD8', '#D9468F', '#3D9A4B', '#C9922B', '#4E79A7', '#B5534E', '#2E8FB8', '#7A8B2C', '#A0629B'];
