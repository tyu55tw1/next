'use strict';
/* 畫面框架：分頁、往右疊的頁面、底部彈出、按鈕動作 */
const UI = {
  tab: 'home',
  stack: [],
  acts: {},
  tabs: {},
  on(name, fn) { UI.acts[name] = fn; },
  wide() { return window.innerWidth >= 720; },
  go(tab) {
    if (!UI.tabs[tab]) return;
    const prev = UI.tabs[UI.tab];
    if (prev && prev.hide) prev.hide();
    UI.tab = tab;
    $$('.tab').forEach(t => { t.hidden = t.id !== 'tab-' + tab; });
    $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.arg === tab));
    const t = UI.tabs[tab];
    t.el = $('#tab-' + tab);
    t.show();
    fillIcons(t.el);
    LT.tab();
  },
  /** 疊一頁上去。page = { key, title, render(body, page), hide(), show(), back } */
  push(page, { deep = false } = {}) {
    if (UI.wide() && !deep) while (UI.stack.length) UI.pop(true);   // 寬螢幕右邊一次只放一頁
    const top = UI.stack[UI.stack.length - 1];
    if (top && top.hide) top.hide();
    const el = document.createElement('div');
    el.className = 'page' + (UI.stack.length ? ' deep' : '');
    el.innerHTML = `<div class="pagetop"><button class="back" data-act="back">${ic('back')}<span>${esc(page.backText || '返回')}</span></button><div class="title">${esc(page.title || '')}</div>${page.right || '<span class="sp"></span>'}</div><div class="body"></div>`;
    page.el = el;
    page.body = $('.body', el);
    if (page.title && !page.small) LT.page(page);   // iOS 大標題：往下捲縮成上面置中的小標題
    else el.classList.add('lt-off');
    $('#stack').appendChild(el);
    $('#sidehint').hidden = true;
    UI.stack.push(page);
    UI.pauseTab();
    page.render(page.body, page);
    fillIcons(el);
    if (page.show) page.show();
    return page;
  },
  pop(silent) {
    const p = UI.stack.pop();
    if (!p) return false;
    if (p.hide) p.hide();
    if (p.destroy) p.destroy();
    p.el.remove();
    const top = UI.stack[UI.stack.length - 1];
    if (top) { if (top.show) top.show(); }
    else { $('#sidehint').hidden = false; if (!silent) UI.resumeTab(); }
    return true;
  },
  top() { return UI.stack[UI.stack.length - 1]; },
  pauseTab() { const t = UI.tabs[UI.tab]; if (t && t.hide) t.hide(); },
  resumeTab() { const t = UI.tabs[UI.tab]; if (t && t.show) t.show(); },
  setTitle(page, title) { page.title = title; const t = $('.title', page.el); if (t) t.textContent = title; const l = $('.lt', page.el); if (l) l.textContent = title; },
  sheet(html, mount) {
    const s = $('#sheet');
    s.innerHTML = '<div class="grab"></div>' + html;
    s.hidden = false;
    $('#sheetbg').hidden = false;
    fillIcons(s);
    if (mount) mount(s);
    return s;
  },
  closeSheet() { $('#sheet').hidden = true; $('#sheetbg').hidden = true; $('#sheet').innerHTML = ''; },
  sheetOpen() { return !$('#sheet').hidden; },
  /* 深色模式：跟著手機，或自己選 */
  theme() {
    const t = Cfg.get().theme;
    const dark = t === 'dark' || (t === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    Native.setDark(dark);
  },
  back() {
    if (UI.sheetOpen()) { UI.closeSheet(); return true; }
    if (UI.stack.length) { UI.pop(); return true; }
    if (UI.tab !== 'home') { UI.go('home'); return true; }
    return false;
  }
};

/* iOS 大標題：每頁最上面是大標題，往下捲到大標題看不到時，上面的列出現置中的小標題 */
const LT = {
  /** 分頁（常用、附近…）：大標題是 .top 裡的 h1，小標題列是 #navsm */
  tab() {
    const t = $('#tab-' + UI.tab), bar = $('#navsm');
    if (!t || !bar) return;
    if (!t.ltBound) { t.ltBound = true; t.addEventListener('scroll', LT.tab, { passive: true }); }
    const h1 = $('.top h1', t);
    const on = !!h1 && h1.offsetHeight > 0 && t.scrollTop > h1.offsetTop + h1.offsetHeight - 8;
    $('b', bar).textContent = h1 ? h1.textContent : '';
    bar.classList.toggle('on', on);
    t.classList.toggle('scrolled', t.scrollTop > 2);
  },
  /** 疊上來的頁：在內容最上面放大標題，頁面重畫時自己補回去 */
  page(page) {
    const body = page.body, el = page.el;
    el.classList.add('lt-on');
    const put = () => {
      if (body.firstElementChild && body.firstElementChild.classList.contains('lt')) return;
      const h = document.createElement('h1');
      h.className = 'lt';
      h.textContent = page.title || '';
      body.prepend(h);
    };
    put();
    new MutationObserver(put).observe(body, { childList: true });
    const on = () => {
      const h = $('.lt', body);
      el.classList.toggle('small', !!h && h.offsetHeight > 0 && body.scrollTop > h.offsetTop + h.offsetHeight - 8);
      el.classList.toggle('scrolled', body.scrollTop > 2);
    };
    body.addEventListener('scroll', on, { passive: true });
  }
};

/* 定時更新：畫面看不到就停，避免浪費 TDX 次數 */
class Poller {
  constructor(fn, ms) { this.fn = fn; this.ms = ms; this.t = 0; this.on = false; }
  start(now = true) { if (this.on) return; this.on = true; if (now) this.run(); else this.later(); }
  later() { clearTimeout(this.t); if (this.on) this.t = setTimeout(() => this.run(), typeof this.ms === 'function' ? this.ms() : this.ms); }
  async run() { clearTimeout(this.t); if (!this.on) return; try { await this.fn(); } catch (e) { console.error(e); } this.later(); }
  stop() { this.on = false; clearTimeout(this.t); }
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const fn = UI.acts[t.dataset.act];
  if (fn) { e.preventDefault(); fn(t.dataset.arg, t, e); }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const t = e.target.closest('[data-enter]');
  if (t && UI.acts[t.dataset.enter]) { e.preventDefault(); UI.acts[t.dataset.enter](t.value, t, e); }
});
UI.on('back', () => UI.back());
UI.on('tab', a => { while (UI.stack.length) UI.pop(true); UI.go(a); });
UI.on('close', () => UI.closeSheet());
$('#sheetbg').addEventListener('click', () => UI.closeSheet());
window.appBack = () => UI.back();

/* 排隊倒數：TDX 一分鐘最多 5 次，排隊時在畫面上方顯示「排隊中，約 N 秒」，秒數會倒數 */
const QPill = {
  t: null, el: null,
  start() { if (!QPill.t) { QPill.t = setInterval(QPill.tick, 500); QPill.tick(); } },
  tick() {
    let sec = 0;
    if (Native.waiting > 0) {
      const b = Native.budget() || {};
      if (b.left === 0 || b.wait > 0) sec = Math.max(b.next || 0, b.wait || 0);
    }
    if (!QPill.el) { QPill.el = document.createElement('div'); QPill.el.className = 'qpill'; QPill.el.hidden = true; document.body.appendChild(QPill.el); }
    if (sec > 0) {
      QPill.el.innerHTML = `<span class="spin sm"></span><b>排隊中，約 <span class="num">${sec}</span> 秒</b><small>一分鐘最多查 5 次，先顯示手機裡的資料</small>`;
      QPill.el.hidden = false;
    } else QPill.el.hidden = true;
    if (Native.waiting <= 0) { clearInterval(QPill.t); QPill.t = null; QPill.el.hidden = true; }
  }
};
