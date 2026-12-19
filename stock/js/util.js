/* 共用的小工具：時間（台北、紐約）、數字格式、你的資料（存在手機）、快取、底部選單、推進來的頁 */
const U = (() => {
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const z = n => String(n).padStart(2, '0');

  // ---------- 時間 ----------
  const parts = tz => {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hour12: false });
    const o = {};
    for (const p of f.formatToParts(new Date())) o[p.type] = p.value;
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday);
    const h = +o.hour % 24;
    return { y: +o.year, m: +o.month, d: +o.day, h, mi: +o.minute, s: +o.second, wd, iso: `${o.year}-${o.month}-${o.day}`, hm: `${z(h)}:${o.minute}`, min: h * 60 + +o.minute };
  };
  const tw = () => parts('Asia/Taipei');
  const ny = () => parts('America/New_York');
  const weekday = p => p.wd >= 1 && p.wd <= 5;
  /** 台股 09:00～13:30（多看 5 分鐘拿最後一盤）；美股 09:30～16:00 紐約時間。國定假日看報價日期。 */
  const twOpen = () => { const t = tw(); return weekday(t) && t.min >= 540 && t.min <= 815; };
  const usOpen = () => { const t = ny(); return weekday(t) && t.min >= 570 && t.min <= 965; };
  const isTw = c => /^\d/.test(String(c || '')) || c === 't00' || c === 'o00';   // t00、o00 是加權、櫃買指數
  const open = c => (isTw(c) ? twOpen() : usOpen());
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const wdOf = iso => WD[new Date(iso + 'T00:00:00Z').getUTCDay()];
  const md = iso => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;
  const diffDays = (a, b) => Math.round((new Date(a + 'T00:00:00Z') - new Date(b + 'T00:00:00Z')) / 864e5);
  const hmOf = ms => { const d = new Date(ms + 8 * 3600e3); return `${z(d.getUTCHours())}:${z(d.getUTCMinutes())}`; };
  const ago = ms => {
    if (!ms) return '';
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 60) return `${Math.max(1, s)} 秒前`;
    if (s < 3600) return `${Math.round(s / 60)} 分鐘前`;
    if (s < 86400) return `${Math.round(s / 3600)} 小時前`;
    const d = new Date(ms + 8 * 3600e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  };

  // ---------- 數字 ----------
  const ok = v => typeof v === 'number' && isFinite(v);
  const trim = s => s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  const comma = s => { const [a, b] = String(s).split('.'); return a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b !== undefined ? '.' + b : ''); };
  /** 價格：台股去掉多餘的 0（1085、58.3、12.35），美股和指數固定 2 位。 */
  const px = (v, code) => !ok(v) ? '—' : comma(code && isTw(code) ? trim(v.toFixed(2)) : v.toFixed(2));
  const chg = (v, code) => !ok(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + px(Math.abs(v), code);
  const pct = v => !ok(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';
  const cls = v => !ok(v) || Math.abs(v) < 1e-9 ? 'flat' : v > 0 ? 'up' : 'down';
  const arrow = v => !ok(v) || Math.abs(v) < 1e-9 ? '' : v > 0 ? '▲' : '▼';
  const int = v => !ok(v) ? '—' : comma(Math.round(v).toString());
  const big = v => {
    if (!ok(v)) return '—';
    const a = Math.abs(v), sg = v < 0 ? '−' : '';
    if (a >= 1e12) return sg + trim((a / 1e12).toFixed(2)) + ' 兆';
    if (a >= 1e8) return sg + trim((a / 1e8).toFixed(2)) + ' 億';
    if (a >= 1e4) return sg + comma(trim((a / 1e4).toFixed(1))) + ' 萬';
    return sg + comma(Math.round(a).toString());
  };
  const num = s => {
    if (s == null) return null;
    const t = String(s).replace(/<[^>]*>/g, '').replace(/[,\s+]/g, '').replace(/^−/, '-');
    if (t === '' || /^-+$/.test(t) || t === 'N/A') return null;
    const v = Number(t);
    return isFinite(v) ? v : null;
  };

  // ---------- 你的資料（存在手機：Java 的 files/data，背景工作也讀得到） ----------
  const DEF = {
    watch: ['0050', '2330', '00878', 'AAPL', 'NVDA'],
    holdings: [], alerts: [], notes: {},
    settings: { twEvery: 5, usRealtime: true, alertsOn: true, calOn: true, calAt: 1200, updown: 'red', theme: 'auto', model: 'gemini-3.1-flash-lite', showTwd: true },
  };
  const S = {};
  function load() {
    for (const k of Object.keys(DEF)) {
      const v = Native.get(k);
      S[k] = v == null ? JSON.parse(JSON.stringify(DEF[k])) : v;
    }
    S.settings = Object.assign({}, DEF.settings, S.settings);
    if (!Array.isArray(S.watch)) S.watch = [];
    if (!Array.isArray(S.holdings)) S.holdings = [];
    if (!Array.isArray(S.alerts)) S.alerts = [];
    if (!S.notes || typeof S.notes !== 'object') S.notes = {};
  }
  const save = k => Native.set(k, S[k]);
  const setting = (k, v) => { S.settings[k] = v; save('settings'); };

  // ---------- 快取（localStorage，有時效） ----------
  const cache = {
    get(k, maxMs) {
      try { const o = JSON.parse(localStorage.getItem('c.' + k)); if (o && (maxMs == null || Date.now() - o.t < maxMs)) return o.v; } catch (e) { /* 壞了就重抓 */ }
      return null;
    },
    at(k) { try { return (JSON.parse(localStorage.getItem('c.' + k)) || {}).t || 0; } catch (e) { return 0; } },
    set(k, v) {
      const put = () => localStorage.setItem('c.' + k, JSON.stringify({ t: Date.now(), v }));
      try { put(); } catch (e) {
        // 手機上的快取空間滿了：清掉最舊的一半再試
        const ks = Object.keys(localStorage).filter(x => x.startsWith('c.')).map(x => [x, cache.at(x.slice(2))]).sort((a, b) => a[1] - b[1]);
        ks.slice(0, Math.ceil(ks.length / 2)).forEach(([x]) => localStorage.removeItem(x));
        try { put(); } catch (e2) { /* 放棄，下次重抓 */ }
      }
    },
  };

  // ---------- 畫面小元件 ----------
  function toast(s) {
    const t = $('#toast');
    t.textContent = s;
    t.classList.add('on');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('on'), 2400);
  }
  /** 底部選單：回傳卡片元素。 */
  function sheet(title, html) {
    const s = $('#sheet');
    const card = s.querySelector('.sheet-card');
    card.innerHTML = `<div class="grab"></div><h4>${esc(title)}</h4>${html}`;
    s.hidden = false;
    s.querySelector('.sheet-bg').onclick = closeSheet;
    return card;
  }
  const closeSheet = () => { $('#sheet').hidden = true; };
  const sheetOpen = () => !$('#sheet').hidden;

  // 推進來的頁：窄螢幕蓋在上面；打開大螢幕時，個股頁放右欄
  const stack = [];
  const wide = () => innerWidth >= 720;
  function push(title, opts) {
    opts = opts || {};
    const right = !!opts.right && wide();
    const el = document.createElement('div');
    el.className = 'page';
    el.innerHTML = `<div class="pnav"><button class="back"><i>${IC.back}</i><span>${esc(opts.backLabel || '返回')}</span></button><div class="tt">${esc(title)}</div><div class="acts">${opts.acts || ''}</div></div>
      <div class="pbody"><div class="wrap"></div></div>`;
    if (right) {
      const r = $('#right');
      $$('.page', r).forEach(p => { if (p._onPop) p._onPop(); p.remove(); });
      const er = r.querySelector('.emptyright');
      if (er) er.hidden = true;
      r.appendChild(el);
    } else {
      document.body.appendChild(el);
      stack.push(el);
    }
    el._onPop = opts.onPop;
    el.querySelector('.back').onclick = () => pop(el);
    return { el, body: el.querySelector('.wrap'), nav: el.querySelector('.pnav'), right };
  }
  function pop(el) {
    el = el || stack[stack.length - 1];
    if (!el) return false;
    const i = stack.indexOf(el);
    if (i >= 0) stack.splice(i, 1);
    if (el._onPop) el._onPop();
    el._onPop = null;
    el.classList.add('out');
    setTimeout(() => el.remove(), 180);
    return true;
  }
  const top = () => stack[stack.length - 1] || null;
  const errBox = (msg, retryId) => `<div class="err">${esc(msg)}${retryId ? `<button data-retry="${retryId}">再試一次</button>` : ''}</div>`;

  return { $, $$, esc, z, tw, ny, twOpen, usOpen, isTw, open, addDays, wdOf, md, diffDays, hmOf, ago, ok, px, chg, pct, cls, arrow, int, big, num, comma, trim,
    S, load, save, setting, cache, toast, sheet, closeSheet, sheetOpen, push, pop, top, wide, stack, errBox };
})();
if (typeof module !== 'undefined') module.exports = U;
