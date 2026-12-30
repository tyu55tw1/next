// 畫面：年鑑（書架、翻頁書、月份照片）、那天的照片、看大圖、年份轉盤、那年今日、我的書
(function () {
  const V = window.Views = {};
  const ws = () => (store.get('opt', {}).weekMon ? 1 : 0);

  // ───────── 頁面內容 ─────────

  // 封面：照片滿版，上面大大的襯線字年份，下面書名和名字
  V.coverPage = function (box, o) {
    const name = store.get('opt', {}).name || '';
    box.innerHTML = `<div class="pg cover">${o.img ? `<img class="cv-img" src="${esc(thumb(o.img, 640))}" alt="">` : '<div class="cv-img empty"></div>'}
      <div class="cv-shade"></div>
      ${o.top ? `<div class="cv-y">${esc(o.top)}</div>` : ''}
      <div class="cv-txt"><div class="cv-t">${esc(o.title)}</div><div class="cv-n">${esc(o.sub)}</div>${name ? `<div class="cv-name">${esc(name)}</div>` : ''}</div></div>`;
  };

  /** 一個月的月曆格子（7 欄），回傳每格的 HTML 和列數 */
  function calCells(y, m) {
    const ym = `${y}-${pad(m)}`;
    const days = new Date(y, m, 0).getDate();
    const start = (new Date(y, m - 1, 1).getDay() - ws() + 7) % 7;
    const done = DB.done()[ym];
    const cells = [];
    for (let i = 0; i < start; i++) cells.push('<span class="c out"></span>');
    for (let d = 1; d <= days; d++) {
      const key = `${ym}-${pad(d)}`, a = DB.day(key);
      if (a.length) {
        const cv = DB.dayCover(key);
        cells.push(`<button class="c has" data-day="${key}"><img loading="lazy" src="${esc(thumb(cv.k, 160))}" alt=""><span class="dn">${d}</span>${done ? '<span class="star">★</span>' : a.length > 1 ? `<span class="cnt">${a.length}</span>` : ''}</button>`);
      } else cells.push(`<span class="c"><span class="dn">${d}</span></span>`);
    }
    const rows = Math.ceil(cells.length / 7);
    while (cells.length < rows * 7) cells.push('<span class="c out"></span>');
    return { cells, rows, done, n: DB.month(ym).length };
  }
  const wkHead = (from, to) => [...Array(to - from)].map((_, i) => `<i>${WEEK[(from + i + ws()) % 7]}</i>`).join('');
  const colsOf = (cells, rows, from, to) => { let h = ''; for (let r = 0; r < rows; r++) for (let c = from; c < to; c++) h += cells[r * 7 + c]; return h; };

  /** 月份跨頁：左頁＝月名＋前三天（日一二），右頁＝大大的月份數字＋後四天 */
  V.monthL = function (box, y, m, onDay) {
    const C = calCells(y, m);
    box.innerHTML = `<div class="pg month L"><div class="mh"><b>${MON[m - 1]}</b><span class="my">${y}</span></div>
      <div class="msub">${C.n ? fmtN(C.n) + ' 張' : '沒有照片'}${C.done ? '・<span class="done-t">★ 已清理</span>' : ''}</div>
      <div class="wk w3">${wkHead(0, 3)}</div><div class="cal c3 r${C.rows}">${colsOf(C.cells, C.rows, 0, 3)}</div></div>`;
    if (onDay) box.addEventListener('click', e => { const c = e.target.closest('[data-day]'); if (c) onDay(c.dataset.day); });
  };
  V.monthR = function (box, y, m, onDay) {
    const C = calCells(y, m);
    box.innerHTML = `<div class="pg month R"><div class="mstrip">${MON.map((t, i) => `<span class="${i === m - 1 ? 'on' : ''}">${i + 1}</span>`).join('')}</div><div class="mnum">${pad(m)}</div>
      <div class="msub r">&nbsp;</div>
      <div class="wk w4">${wkHead(3, 7)}</div><div class="cal c4 r${C.rows}">${colsOf(C.cells, C.rows, 3, 7)}</div></div>`;
    if (onDay) box.addEventListener('click', e => { const c = e.target.closest('[data-day]'); if (c) onDay(c.dataset.day); });
  };
  // 舊的單頁月曆（蓋章畫面用）
  V.monthPage = function (box, y, m, onDay) {
    const C = calCells(y, m);
    box.innerHTML = `<div class="pg month one"><div class="mnum">${pad(m)}</div><div class="mh"><b>${MON[m - 1]}</b><span class="my">${y}</span></div>
      <div class="wk">${wkHead(0, 7)}</div><div class="cal r${C.rows}">${C.cells.join('')}</div></div>`;
    if (onDay) box.addEventListener('click', e => { const c = e.target.closest('[data-day]'); if (c) onDay(c.dataset.day); });
  };

  /** 封面右邊那頁：這一年 12 個月的目錄，點了翻到那個月 */
  V.indexPage = function (box, y) {
    const yi = DB.yearInfo.get(y) || { n: 0, months: [] };
    box.innerHTML = `<div class="pg toc"><h3>${y}</h3><p class="sub">${fmtN(yi.n)} 張・點月份翻過去</p><div class="toc-l">${[...Array(12)].map((_, i) => {
      const m = i + 1, a = DB.month(`${y}-${pad(m)}`), cv = a.length ? a[Math.floor(a.length / 2)] : null;
      return `<button class="toc-i ${a.length ? '' : 'none'}" data-jump="${m}">${cv ? `<img loading="lazy" src="${esc(thumb(cv.k, 160))}" alt="">` : '<i></i>'}<b>${MON[i]}</b><span>${a.length ? fmtN(a.length) : '—'}</span>${DB.done()[`${y}-${pad(m)}`] ? '<em>★</em>' : ''}</button>`;
    }).join('')}</div></div>`;
  };

  V.backPage = function (box, y) {
    const yi = DB.yearInfo.get(y) || { n: 0, photos: 0, videos: 0, months: [], bytes: 0 };
    let bm = 0; for (let m = 1; m <= 12; m++) if ((yi.months[m] || 0) > (yi.months[bm] || 0)) bm = m;
    let bd = null, bn = 0;
    for (const [k, a] of DB.byDay) if (k.startsWith(y + '-') && a.length > bn) { bn = a.length; bd = k; }
    const done = Object.keys(DB.done()).filter(k => k.startsWith(y + '-')).length;
    const cv = bd ? DB.dayCover(bd) : null;
    box.innerHTML = `<div class="pg back">
      <h3>${y} 這一年</h3>
      <div class="stats"><div><b>${fmtN(yi.photos)}</b><span>照片</span></div><div><b>${fmtN(yi.videos)}</b><span>影片</span></div></div>
      <p class="sub">占用 ${fmtBytes(yi.bytes)}</p>
      ${bm ? `<p>拍最多：<b>${MON[bm - 1]}</b>（${fmtN(yi.months[bm])} 張）</p>` : ''}
      ${bd ? `<p>最多的一天：<b>${+bd.slice(5, 7)}/${+bd.slice(8)}</b>（${bn} 張）</p>${cv ? `<button class="bd-img" data-day="${bd}"><img src="${esc(thumb(cv.k, 320))}" alt=""></button>` : ''}` : ''}
      <p>已清理 <b>${done}</b> 個月</p></div>`;
  };
  V.backCover = function (box, title) {
    box.innerHTML = `<div class="pg bcover"><div class="bc-t">${esc(title)}</div><div class="end">— 完 —</div></div>`;
  };

  /** 年鑑的 14 個跨頁：0 封面｜目錄、1～12 月、13 這一年｜封底 */
  V.yearSpreads = (y, onDay, onJump) => ({
    spreads: 14,
    renderL: (s, box) => {
      if (s === 0) {
        const yi = DB.yearInfo.get(y), cv = DB.yearCover(y);
        const months = yi ? yi.months.filter(x => x > 0).length : 0;
        V.coverPage(box, { img: cv && cv.k, top: String(y), title: DB.yearTitle(y), sub: `${fmtN(yi ? yi.n : 0)} 張・${months} 個月` });
      } else if (s <= 12) V.monthL(box, y, s, onDay);
      else { V.backPage(box, y); box.addEventListener('click', e => { const c = e.target.closest('[data-day]'); if (c) onDay(c.dataset.day); }); }
    },
    renderR: (s, box) => {
      if (s === 0) { V.indexPage(box, y); box.addEventListener('click', e => { const c = e.target.closest('[data-jump]'); if (c && !c.classList.contains('none')) onJump(+c.dataset.jump); }); }
      else if (s <= 12) V.monthR(box, y, s, onDay);
      else V.backCover(box, DB.yearTitle(y));
    },
    labelR: s => (s >= 1 && s <= 12 ? pad(s) : '')
  });

  V.yearLabel = j => j === 0 ? '封面' : j <= 12 ? pad(j) : '';
  const chipsHtml = (cur) => `<div class="mchips">${['封面', ...[...Array(12)].map((_, i) => (i + 1) + '月'), '封底'].map((t, i) => `<button data-p="${i}" class="${i === cur ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  function bindChips(host, book) {
    host.addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) book.go(+b.dataset.p); });
  }
  function syncChips(host, i) {
    $$('.mchips button', host).forEach(b => b.classList.toggle('on', +b.dataset.p === i));
    const on = $('.mchips button.on', host); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }

  // ───────── 年鑑分頁 ─────────
  const Y = V.Y = { year: null, page: 0 };

  /** 年份轉盤書架：一年一本厚厚的書，沿著弧線斜斜地疊；上下轉動，正中間那本放大、左邊年份前面有 ▶ */
  V.wheelShelf = function (host, o) {
    const years = DB.years.slice().sort((a, b) => a - b);     // 上面舊、下面新
    const n = years.length;
    const box = el(`<div class="wshelf"><div class="ws-view"></div>${years.map(() => '<div class="ws-snap"></div>').join('')}</div>`);
    host.appendChild(box);
    const view = $('.ws-view', box);
    view.innerHTML = years.map((y, i) => {
      const yi = DB.yearInfo.get(y), cv = DB.yearCover(y);
      return `<div class="ws-item" data-i="${i}" style="--bc:${esc(DB.yearColor(y))}">
        <div class="ws-year"><span class="tri">▶</span>${y}</div>
        <button class="tbook" data-y="${y}"><div class="tb-cover">${cv ? `<img loading="lazy" src="${esc(thumb(cv.k, 640))}" alt="">` : ''}<span class="tb-y">${y}</span><span class="tb-n">${fmtN(yi.n)} 張</span></div><i class="tb-pages"></i><i class="tb-strip"></i></button>
        <button class="tb-clean" data-clean="${y}">✦ 清理</button></div>`;
    }).join('');
    const items = $$('.ws-item', view);
    let S = 100, H = 600, cur = -1, timer;
    const geom = () => {
      H = box.clientHeight; S = Math.max(80, Math.round(Math.min(box.clientWidth * 0.36, H * 0.24)));
      box.style.setProperty('--S', S + 'px'); box.style.setProperty('--H', H + 'px');
      box.style.setProperty('--BW', Math.round(Math.min(box.clientWidth * 0.52, H * 0.4)) + 'px');
    };
    const paint = () => {
      const pos = box.scrollTop / S;
      items.forEach((it, i) => {
        const d = i - pos, a = Math.abs(d);
        if (a > 4) { it.style.visibility = 'hidden'; return; }
        it.style.visibility = '';
        const y = d * S * 0.9 - Math.sign(d) * a * a * S * 0.04;
        const x = Math.pow(a, 1.3) * S * 0.22;
        const rot = d * 9;
        const sc = 1 - Math.min(a, 3) * 0.1;
        it.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        it.style.zIndex = String(100 - Math.round(a * 10));
        it.style.opacity = String(Math.max(0, 1 - Math.max(0, a - 1.2) * 0.35));
        const b = it.querySelector('.tbook'); b.style.transform = `rotate(${rot.toFixed(1)}deg) scale(${sc.toFixed(3)})`;
        const lb = it.querySelector('.ws-year'); lb.style.transform = `rotate(${(rot * 0.6).toFixed(1)}deg) scale(${(1 - Math.min(a, 2) * 0.12).toFixed(3)})`;
      });
      const c = Math.max(0, Math.min(n - 1, Math.round(pos)));
      if (c !== cur) {
        if (cur >= 0) haptic();
        cur = c; items.forEach((it, i) => it.classList.toggle('on', i === c));
        clearTimeout(timer); timer = setTimeout(() => { if (o.onPick) o.onPick(years[cur]); }, 160);
      }
    };
    geom();
    const start = Math.max(0, years.indexOf(o.year));
    requestAnimationFrame(() => { geom(); box.scrollTop = start * S; paint(); });
    box.addEventListener('scroll', () => requestAnimationFrame(paint), { passive: true });
    if (window.ResizeObserver) new ResizeObserver(() => { const p = box.scrollTop / S; geom(); box.scrollTop = p * S; paint(); }).observe(box);
    box.addEventListener('click', e => {
      const cl = e.target.closest('[data-clean]'); if (cl) { o.onClean(+cl.dataset.clean); return; }
      const b = e.target.closest('.tbook'); if (!b) return;
      const i = years.indexOf(+b.dataset.y);
      if (i !== cur) box.scrollTo({ top: i * S, behavior: 'smooth' });
      else o.onOpen(+b.dataset.y);
    });
    return { scrollTo: y => { const i = years.indexOf(y); if (i >= 0) box.scrollTo({ top: i * S, behavior: 'smooth' }); } };
  };

  const cleanYear = y => {
    App.tab('clean');
    setTimeout(() => { const h = document.getElementById('yh-' + y); if (h) h.scrollIntoView({ block: 'start' }); }, 60);
  };

  V.year = function (main) {
    if (!DB.years.length) { main.innerHTML = '<div class="empty-big">相簿裡還沒有照片</div>'; return; }
    if (!Y.year || !DB.yearInfo.has(Y.year)) Y.year = DB.years[0];
    if (isWide()) return V.yearWide(main);
    main.innerHTML = '';
    V.wheelShelf(main, { year: Y.year, onPick: y => { Y.year = y; }, onOpen: y => V.openYear(y, 0), onClean: cleanYear });
  };

  /** 書上方的工具列：自動翻頁、清理這個月 */
  const bookTools = () => `<div class="btools"><button data-t="auto">▶ 自動翻頁</button><button data-t="clean" class="pill">✦ 清理這個月</button></div>`;
  function bindTools(host, getBook, getY) {
    host.addEventListener('click', e => {
      const t = e.target.closest('[data-t]'); if (!t) return;
      const book = getBook(); if (!book) return;
      if (t.dataset.t === 'auto') book.auto(!book.autoOn);
      else { const s = book.i; if (s >= 1 && s <= 12) Clean.open(`${getY()}-${pad(s)}`); else toast('先翻到要清的月份'); }
    });
  }
  function syncTools(host, book) {
    const a = $('[data-t=auto]', host); if (a) a.textContent = book.autoOn ? '❚❚ 停止' : '▶ 自動翻頁';
    const c = $('[data-t=clean]', host); if (c) c.style.visibility = book.i >= 1 && book.i <= 12 ? '' : 'hidden';
  }

  /** 打開一年：跨頁翻頁書（全螢幕，黑底） */
  V.openYear = function (y, page, day) {
    Y.year = y;
    const n = el(`<div class="pagewrap bookpage" style="--bc:${esc(DB.yearColor(y))}"><div class="bar"><button class="back">‹</button><h2 class="ttl">${esc(DB.yearTitle(y))}</h2><button class="more">⋯</button></div>
      ${bookTools()}<div class="bookbox"></div>${chipsHtml(page || 0)}<p class="hint">左右滑動翻頁・點有照片的日子看那天・點書名可以改</p></div>`);
    const L = Layers.push(n, { kind: 'page dark', onClose: () => book.auto(false) });
    const onDay = k => V.openDay(k);
    const book = new FlipBook($('.bookbox', n), Object.assign(V.yearSpreads(y, onDay, m => book.go(m)), {
      start: page || 0, color: DB.yearColor(y),
      onPage: i => { Y.page = i; syncChips(n, i); syncTools(n, book); }, onAuto: () => syncTools(n, book)
    }));
    bindChips(n, book);
    bindTools(n, () => book, () => y);
    syncTools(n, book);
    const after = () => { $('h2', n).textContent = DB.yearTitle(y); n.style.setProperty('--bc', DB.yearColor(y)); book.setColor(DB.yearColor(y)); book.refresh(); };
    $('.back', n).onclick = () => Layers.close(L);
    $('.more', n).onclick = () => V.yearMenu(y, after);
    $('.ttl', n).onclick = async () => { const t = await prompt1('書名', DB.yearTitle(y), `${y} 年鑑`); if (t != null) { DB.setYearCfg(y, { title: t || '' }); after(); } };
    n.addEventListener('click', e => { if (e.target.closest('.leaf .mh')) { const p = book.i; if (p >= 1 && p <= 12) V.openMonth(`${y}-${pad(p)}`); } });
    setTimeout(() => syncChips(n, page || 0), 50);
    if (day) setTimeout(() => V.openDay(day), 380);
  };

  /** 打開大螢幕：左邊年份轉盤、右邊那一年的跨頁翻頁書 */
  V.yearWide = function (main) {
    main.innerHTML = `<div class="wide"><section class="wl"></section><section class="wr"><div class="wr-head"><b class="ttl"></b><button class="more">⋯</button></div>${bookTools()}<div class="bookbox"></div><div class="chipsbox"></div><p class="hint">左右滑動翻頁・點有照片的日子看那天・點月份標題看整個月</p></section></div>`;
    const wr = $('.wr', main);
    let book = null, shownY = null;
    const showBook = (y, page) => {
      if (shownY === y && book) return;
      if (book) book.auto(false);
      shownY = y; Y.year = y;
      wr.style.setProperty('--bc', DB.yearColor(y));
      $('.wr-head b', wr).textContent = DB.yearTitle(y);
      $('.bookbox', wr).innerHTML = '';
      $('.chipsbox', wr).innerHTML = chipsHtml(page || 0);
      const bk = book = new FlipBook($('.bookbox', wr), Object.assign(V.yearSpreads(y, k => V.openDay(k), m => bk.go(m)), {
        start: page || 0, color: DB.yearColor(y),
        onPage: i => { Y.page = i; syncChips(wr, i); syncTools(wr, bk); }, onAuto: () => syncTools(wr, bk)
      }));
      Y.page = page || 0;
      syncTools(wr, bk);
      setTimeout(() => syncChips(wr, page || 0), 50);
    };
    $('.chipsbox', wr).addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b && book) book.go(+b.dataset.p); });
    bindTools(wr, () => book, () => shownY);
    wr.addEventListener('click', e => { if (e.target.closest('.leaf .mh') && book) { const p = book.i; if (p >= 1 && p <= 12) V.openMonth(`${shownY}-${pad(p)}`); } });
    const again = () => { const p = Y.page; shownY = null; showBook(Y.year, p); };
    $('.wr-head .more', wr).onclick = () => V.yearMenu(shownY, again);
    $('.wr-head .ttl', wr).onclick = async () => { const t = await prompt1('書名', DB.yearTitle(shownY), `${shownY} 年鑑`); if (t != null) { DB.setYearCfg(shownY, { title: t || '' }); again(); } };
    showBook(Y.year, Y.page);
    V.wheelShelf($('.wl', main), { year: Y.year, onPick: y => showBook(y, 0), onOpen: () => { if (book) book.go(1); }, onClean: cleanYear });
    if (Y.hiDay) { const k = Y.hiDay; Y.hiDay = null; setTimeout(() => V.openDay(k), 400); }
  };

  /** 右邊：封面／封底時列出 12 個月 */
  V.yearPanel = function (host, y, goMonth) {
    const yi = DB.yearInfo.get(y);
    host.innerHTML = `<div class="ypanel"><h3>${y} 年・${fmtN(yi.n)} 張</h3><div class="mlist">${[...Array(12)].map((_, i) => {
      const m = i + 1, a = DB.month(`${y}-${pad(m)}`), cv = a.length ? a[Math.floor(a.length / 2)] : null;
      return `<button class="mcard ${a.length ? '' : 'none'}" data-m="${m}">${cv ? `<img loading="lazy" src="${esc(thumb(cv.k, 320))}" alt="">` : '<div class="noimg"></div>'}<b>${m} 月</b><span>${a.length ? fmtN(a.length) + ' 張' : '沒有照片'}</span>${DB.done()[`${y}-${pad(m)}`] ? '<i class="mini-stamp">已清理</i>' : ''}</button>`;
    }).join('')}</div></div>`;
    host.firstChild.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b && !b.classList.contains('none')) goMonth(+b.dataset.m); });
  };

  // ───────── 月份照片清單（照天分段） ─────────

  const thHtml = (it) => `<button class="th${Sel.has(it.k) ? ' sel' : ''}" data-k="${it.k}"><img loading="lazy" src="${esc(thumb(it.k, 320))}" alt="">${it.v ? `<span class="vd">▶ ${fmtDur(it.d)}</span>` : ''}${it.f ? '<span class="fv">♥</span>' : ''}<span class="ck"></span></button>`;
  V.thHtml = thHtml;

  /** 照片格子：點了看大圖（挑照片模式時是勾選） */
  V.bindGrid = function (host, getList) {
    host.addEventListener('click', e => {
      const b = e.target.closest('.th[data-k]'); if (!b) return;
      const k = b.dataset.k;
      if (Sel.on) { Sel.toggle(k); b.classList.toggle('sel', Sel.has(k)); return; }
      const list = getList(); const i = list.findIndex(x => x.k === k);
      V.viewer(list, Math.max(0, i));
    });
  };

  V.monthPanel = function (host, ym, hiDay) {
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7), all = DB.month(ym);
    const days = {};
    for (const it of all) (days[it.day] = days[it.day] || []).push(it);
    const done = DB.done()[ym];
    host.innerHTML = `<div class="mpanel">
      <div class="mp-head"><h3>${y} 年 ${m} 月</h3><span>${fmtN(all.length)} 張・${fmtBytes(all.reduce((s, x) => s + x.s, 0))}</span>
        <div class="mp-acts"><button class="btn sm" data-a="pick">${Sel.on ? '挑照片中' : '挑照片做書'}</button><button class="btn sm ${done ? 'ghost' : 'primary'}" data-a="clean">${done ? '再清一次' : '清理這個月'}</button></div></div>
      ${Object.keys(days).map(k => `<div class="dsec" id="d-${k}"><h4>${fmtDay(y, m, +k.slice(8))}<span>${days[k].length} 張</span></h4><div class="grid">${days[k].map(thHtml).join('')}</div></div>`).join('') || '<div class="empty">這個月沒有照片</div>'}
    </div>`;
    const p = host.firstChild;
    V.bindGrid(p, () => all);
    $('[data-a=pick]', p).onclick = () => { Sel.start(); };
    $('[data-a=clean]', p).onclick = () => Clean.open(ym);
    if (hiDay) {
      const d = document.getElementById('d-' + hiDay);
      if (d) { d.scrollIntoView({ block: 'start' }); d.classList.add('hi'); setTimeout(() => d.classList.remove('hi'), 1600); }
    } else host.scrollTop = 0;
  };

  V.openMonth = function (ym, hiDay) {
    const n = el(`<div class="pagewrap"><div class="bar"><button class="back">‹</button><h2>${+ym.slice(0, 4)} 年 ${+ym.slice(5)} 月</h2><span></span></div><div class="scroll"></div></div>`);
    const L = Layers.push(n);
    $('.back', n).onclick = () => Layers.close(L);
    V.monthPanel($('.scroll', n), ym, hiDay);
  };

  V.openDay = function (key) {
    const a = DB.day(key); const y = +key.slice(0, 4), m = +key.slice(5, 7), d = +key.slice(8);
    const n = el(`<div class="pagewrap"><div class="bar"><button class="back">‹</button><h2>${fmtDay(y, m, d)}</h2><button class="tomonth">整個月</button></div>
      <div class="scroll"><p class="sub">${a.length} 張</p><div class="grid big">${a.map(thHtml).join('')}</div></div></div>`);
    const L = Layers.push(n);
    $('.back', n).onclick = () => Layers.close(L);
    $('.tomonth', n).onclick = () => { Layers.close(L); V.openMonth(key.slice(0, 7), key); };
    V.bindGrid($('.scroll', n), () => a);
  };

  // ───────── 看大圖 ─────────

  V.viewer = function (list, idx, ctx) {
    ctx = ctx || {};
    let i = idx;
    const n = el(`<div class="viewer"><div class="vbar"><button class="back">‹</button><div class="vinfo"></div><button class="more">⋯</button></div>
      <div class="vstage"><img class="vimg" alt=""><button class="vplay">▶</button></div>
      <div class="vfoot"><button data-a="out">用相簿打開</button><button data-a="del" class="danger">刪除</button></div></div>`);
    const L = Layers.push(n, { kind: 'page dark', onClose: () => { if (ctx.onClose) setTimeout(ctx.onClose, 0); } });
    const img = $('.vimg', n), info = $('.vinfo', n), play = $('.vplay', n);
    const show = () => {
      const it = list[i]; if (!it) { Layers.close(L); return; }
      img.src = thumb(it.k, 640);
      if (!it.v) { const b = new Image(); b.onload = () => { if (list[i] === it) img.src = b.src; }; b.src = big(it.k); }
      play.style.display = it.v ? '' : 'none';
      info.innerHTML = `<b>${esc(fmtTime(it.t))}</b><span>${i + 1} / ${list.length}・${fmtBytes(it.s)}${it.w ? `・${it.w}×${it.h}` : ''}${it.v ? '・影片 ' + fmtDur(it.d) : ''}</span>`;
    };
    show();
    $('.back', n).onclick = () => Layers.close(L);
    play.onclick = () => YB.play(list[i].k);
    $('[data-a=out]', n).onclick = () => YB.openOutside(list[i].k);
    $('[data-a=del]', n).onclick = async () => {
      const it = list[i];
      const r = await call('trash', JSON.stringify([it.k]));
      if (r && r.ok) {
        DB.remove([it.k]); list.splice(i, 1); $$(`.th[data-k="${it.k}"]`).forEach(x => x.remove()); toast('已移到垃圾桶（30 天內可以救回來）');
        if (i >= list.length) i = list.length - 1;
        if (!list.length) Layers.close(L); else show();
        App.render();
      }
    };
    $('.more', n).onclick = () => {
      const it = list[i], items = [];
      if (!it.v) items.push({ t: `設成 ${it.y} 年鑑的封面`, f: () => { DB.setYearCfg(it.y, { cover: it.k }); toast('封面換好了'); App.render(); } });
      if (ctx.book) items.push({ t: '設成這本書的封面', f: () => { Books.update(ctx.book.id, { cover: it.k }); toast('封面換好了'); if (ctx.onChange) ctx.onChange(); } });
      items.push({ t: '在年鑑裡看這天', f: () => { Layers.clear(); V.goDate(it.y, it.m, it.dd); } });
      menu('', items);
    };
    // 左右滑換張
    let sx = 0, sy = 0, on = false;
    const st = $('.vstage', n);
    st.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; on = true; });
    st.addEventListener('pointermove', e => { if (on) img.style.transform = `translateX(${e.clientX - sx}px)`; });
    st.addEventListener('pointerup', e => {
      if (!on) return; on = false; const dx = e.clientX - sx, dy = e.clientY - sy;
      img.style.transform = '';
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0 && i < list.length - 1) { i++; show(); } else if (dx > 0 && i > 0) { i--; show(); }
      } else if (dy > 120) Layers.close(L);
    });
    st.addEventListener('pointercancel', () => { on = false; img.style.transform = ''; });
  };

  // ───────── 年鑑選單（書名、封面、顏色）─────────

  V.yearMenu = function (y, after) {
    menu(DB.yearTitle(y), [
      { t: '改書名', f: async () => { const t = await prompt1('書名', DB.yearTitle(y), `${y} 年鑑`); if (t != null) { DB.setYearCfg(y, { title: t || '' }); after(); } } },
      { t: '換封面', f: async () => { const k = await V.pickCover(y); if (k) { DB.setYearCfg(y, { cover: k }); after(); } } },
      { t: '換顏色', f: async () => { const c = await V.pickColor(DB.yearColor(y)); if (c) { DB.setYearCfg(y, { color: c }); after(); } } },
      { t: '恢復原本的書名、封面、顏色', f: () => { const all = store.get('years', {}); delete all[y]; store.set('years', all); after(); } }
    ]);
  };
  function yearDayCovers(y) {
    const out = [];
    for (const [k] of DB.byDay) if (k.startsWith(y + '-')) { const c = DB.dayCover(k); if (c && !c.v) out.push(c); }
    return out;
  }

  /** 選封面：一次 8 張候選（我的最愛、拍很多的日子優先），照片上疊著年份，看起來就是封面的樣子；可以換一批 */
  V.pickCover = (y) => new Promise(res => {
    const all = yearDayCovers(y);
    const score = it => (it.f ? 1e6 : 0) + DB.day(it.day).length;
    const ranked = all.slice().sort((a, b) => score(b) - score(a));
    let page = 0, chosen = DB.yearCover(y) ? DB.yearCover(y).k : null;
    const n = el(`<div class="picker cover-pick"><div class="cp-bar"><h3>選 ${y} 的封面</h3><button class="btn sm ghost" data-a="more">↻ 換一批</button><button class="btn sm primary" data-a="ok">✓ 好了</button></div><div class="cp-grid"></div><p class="sub center">全部 ${all.length} 天，每天一張代表照</p></div>`);
    const grid = $('.cp-grid', n);
    const drawGrid = () => {
      const part = ranked.slice(page * 8, page * 8 + 8);
      grid.innerHTML = part.map(it => `<button class="cp ${it.k === chosen ? 'on' : ''}" data-k="${it.k}"><img loading="lazy" src="${esc(thumb(it.k, 320))}" alt=""><span class="cp-y">${y}</span><i class="cp-ck"></i></button>`).join('');
    };
    drawGrid();
    let done = false;
    const L = Layers.push(n, { kind: 'sheet', onClose: () => { if (!done) res(null); } });
    n.addEventListener('click', e => {
      const a = e.target.closest('[data-a]');
      if (a && a.dataset.a === 'more') { page = (page + 1) * 8 >= ranked.length ? 0 : page + 1; drawGrid(); return; }
      if (a && a.dataset.a === 'ok') { done = true; Layers.close(L); res(chosen); return; }
      const c = e.target.closest('.cp'); if (!c) return;
      chosen = c.dataset.k; $$('.cp', grid).forEach(x => x.classList.toggle('on', x === c)); haptic();
    });
  });

  V.pickPhoto = (title, list) => new Promise(res => {
    const n = el(`<div class="picker"><h3>${esc(title)}</h3><p class="sub">每天一張代表照，點一張就好</p><div class="grid">${list.map(it => `<button class="th" data-k="${it.k}"><img loading="lazy" src="${esc(thumb(it.k, 320))}" alt=""></button>`).join('')}</div></div>`);
    let done = false;
    const L = Layers.push(n, { kind: 'sheet', onClose: () => { if (!done) res(null); } });
    n.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; done = true; Layers.close(L); res(b.dataset.k); });
  });

  V.pickColor = (cur) => new Promise(res => {
    const n = el(`<div class="ask"><h3>書的顏色</h3><div class="colors">${COLORS.map(c => `<button data-c="${c}" style="background:${c}" class="${c === cur ? 'on' : ''}"></button>`).join('')}</div></div>`);
    let done = false;
    const L = Layers.push(n, { kind: 'sheet', onClose: () => { if (!done) res(null); } });
    n.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; done = true; Layers.close(L); res(b.dataset.c); });
  });

  // ───────── 年份轉盤 ─────────

  V.wheel = function () {
    const years = DB.years.slice().sort((a, b) => a - b);
    if (!years.length) return;
    const H = 44;
    const n = el(`<div class="wheel"><h3>轉到哪一天？</h3>
      <div class="wcols"><div class="wcol" data-c="y"></div><div class="wcol" data-c="m"></div><div class="wcol" data-c="d"></div><div class="wsel"></div></div>
      <p class="wsum"></p><div class="row"><button class="btn ghost" data-a="no">取消</button><button class="btn primary" data-a="go">跳過去</button></div></div>`);
    const L = Layers.push(n, { kind: 'sheet' });
    const col = c => $(`.wcol[data-c=${c}]`, n);
    let y = Y.year || years[years.length - 1], m = 0, d = 0;
    const fill = (c, arr, cur) => {
      const box = col(c);
      box.innerHTML = '<div class="pad"></div>' + arr.map(o => `<div class="wi ${o.n ? '' : 'none'}" data-v="${o.v}">${esc(o.t)}${o.n ? `<small>${fmtN(o.n)}</small>` : ''}</div>`).join('') + '<div class="pad"></div>';
      const i = Math.max(0, arr.findIndex(o => o.v === cur));
      box.scrollTop = i * H;
      return arr;
    };
    let lists = {};
    const mList = () => [{ v: 0, t: '整年', n: DB.yearInfo.get(y).n }, ...[...Array(12)].map((_, i) => ({ v: i + 1, t: (i + 1) + ' 月', n: DB.yearInfo.get(y).months[i + 1] }))];
    const dList = () => {
      if (!m) return [{ v: 0, t: '—', n: 0 }];
      const nd = new Date(y, m, 0).getDate();
      return [{ v: 0, t: '整月', n: DB.month(`${y}-${pad(m)}`).length }, ...[...Array(nd)].map((_, i) => ({ v: i + 1, t: `${i + 1} 日`, n: DB.day(`${y}-${pad(m)}-${pad(i + 1)}`).length }))];
    };
    const sum = () => {
      const c = !m ? DB.yearInfo.get(y).n : !d ? DB.month(`${y}-${pad(m)}`).length : DB.day(`${y}-${pad(m)}-${pad(d)}`).length;
      $('.wsum', n).textContent = `${y} 年${m ? ` ${m} 月` : ''}${d ? ` ${d} 日` : ''}：${fmtN(c)} 張`;
    };
    lists.y = fill('y', years.map(v => ({ v, t: v + ' 年', n: DB.yearInfo.get(v).n })), y);
    lists.m = fill('m', mList(), m);
    lists.d = fill('d', dList(), d);
    sum();
    const tm = {};
    ['y', 'm', 'd'].forEach(c => col(c).addEventListener('scroll', () => {
      clearTimeout(tm[c]);
      tm[c] = setTimeout(() => {
        const i = Math.round(col(c).scrollTop / H), arr = lists[c], o = arr[Math.max(0, Math.min(arr.length - 1, i))];
        if (c === 'y' && o.v !== y) { y = o.v; m = 0; d = 0; lists.m = fill('m', mList(), 0); lists.d = fill('d', dList(), 0); haptic(); }
        else if (c === 'm' && o.v !== m) { m = o.v; d = 0; lists.d = fill('d', dList(), 0); haptic(); }
        else if (c === 'd' && o.v !== d) { d = o.v; haptic(); }
        sum();
      }, 110);
    }));
    n.addEventListener('click', e => {
      const wi = e.target.closest('.wi'); if (wi) { const box = wi.parentElement; const idx = [...box.querySelectorAll('.wi')].indexOf(wi); box.scrollTo({ top: idx * H, behavior: 'smooth' }); return; }
      const a = e.target.closest('[data-a]'); if (!a) return;
      Layers.close(L);
      if (a.dataset.a === 'go') V.goDate(y, m, d);
    });
  };

  /** 跳到某年（某月、某天） */
  V.goDate = function (y, m, d) {
    Layers.clear();
    App.tab('year', true);
    Y.year = y; Y.page = m || 0;
    const day = m && d ? `${y}-${pad(m)}-${pad(d)}` : null;
    if (isWide()) { Y.hiDay = day && DB.day(day).length ? day : null; App.render(); }
    else { App.render(); V.openYear(y, m || 0, day && DB.day(day).length ? day : null); }
  };

  // ───────── 那年今日 ─────────
  const O = { date: null };
  V.otd = function (main) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const dt = O.date || today;
    const mm = dt.getMonth() + 1, dd = dt.getDate(), nowY = today.getFullYear();
    const isToday = dt.getTime() === today.getTime();
    const secs = [];
    for (const y of DB.years) {
      if (y >= nowY) continue;
      const a = DB.day(`${y}-${pad(mm)}-${pad(dd)}`);
      if (a.length) secs.push({ y, a });
    }
    main.innerHTML = `<div class="otd">
      <div class="otd-head"><button data-a="prev">‹</button><div><b>${mm} 月 ${dd} 日</b><span>${isToday ? '今天' : '往年的這一天'}</span></div><button data-a="next">›</button></div>
      ${isToday ? '' : '<button class="btn sm ghost today" data-a="today">回到今天</button>'}
      ${secs.length ? secs.map(s => `<div class="dsec"><h4>${nowY - s.y} 年前<span>${fmtDay(s.y, mm, dd)}・${s.a.length} 張</span></h4><div class="grid">${s.a.map(thHtml).join('')}</div></div>`).join('')
        : `<div class="empty">往年的 ${mm}/${dd} 沒有照片<br><small>左右換一天看看</small></div>`}
    </div>`;
    const box = main.firstChild;
    box.addEventListener('click', e => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      const t = new Date(dt);
      if (a.dataset.a === 'prev') t.setDate(t.getDate() - 1);
      else if (a.dataset.a === 'next') t.setDate(t.getDate() + 1);
      else { O.date = null; return App.render(); }
      O.date = t; App.render();
    });
    V.bindGrid(box, () => secs.flatMap(s => s.a));
  };

  // ───────── 挑照片（做成一本書） ─────────
  const Sel = window.Sel = {
    on: false, keys: new Set(),
    has: k => Sel.keys.has(k),
    start() {
      if (Sel.on) return; Sel.on = true; Sel.keys.clear();
      const bar = el(`<div class="selbar"><span class="sn">點照片勾選，可以跨好幾天、好幾個月</span><button class="btn ghost sm" data-a="x">取消</button><button class="btn primary sm" data-a="ok">做成一本書</button></div>`);
      document.body.appendChild(bar);
      bar.addEventListener('click', async e => {
        const a = e.target.closest('[data-a]'); if (!a) return;
        if (a.dataset.a === 'x') return Sel.stop();
        if (!Sel.keys.size) return toast('還沒挑照片');
        const t = await prompt1('這本書叫什麼？', '', '例如：花蓮三天兩夜');
        if (t == null) return;
        const b = Books.create(t || '我的相簿書', [...Sel.keys]);
        Sel.stop(); toast('做好了，在「我的書」');
        Layers.clear(); App.tab('books'); Books.open(b);
      });
      $$('.mp-acts [data-a=pick]').forEach(b => b.textContent = '挑照片中');
    },
    toggle(k) { if (Sel.keys.has(k)) Sel.keys.delete(k); else Sel.keys.add(k); const sn = $('.selbar .sn'); if (sn) sn.textContent = `已挑 ${Sel.keys.size} 張`; },
    stop() { Sel.on = false; Sel.keys.clear(); const b = $('.selbar'); if (b) b.remove(); $$('.th.sel').forEach(x => x.classList.remove('sel')); $$('.mp-acts [data-a=pick]').forEach(b => b.textContent = '挑照片做書'); }
  };

  // ───────── 我的書（自訂相簿書） ─────────
  const Books = window.Books = {
    all: () => store.get('books', []),
    save: a => store.set('books', a),
    create(title, keys, range) {
      const a = Books.all();
      const b = { id: 'b' + Date.now().toString(36), title, keys: keys.slice(0, 2000), color: COLORS[a.length % COLORS.length], created: Date.now(), range: range || null };
      a.unshift(b); Books.save(a); return b;
    },
    update(id, patch) { const a = Books.all(); const b = a.find(x => x.id === id); if (b) Object.assign(b, patch); Books.save(a); return b; },
    remove(id) { Books.save(Books.all().filter(x => x.id !== id)); },
    items(b) { return b.keys.map(k => DB.byKey.get(k)).filter(Boolean).sort((x, y) => x.t - y.t); },
    open(b) {
      const n = el(`<div class="pagewrap bookpage"><div class="bar"><button class="back">‹</button><h2></h2><button class="more">⋯</button></div><div class="btools"><button data-t="auto">▶ 自動翻頁</button></div><div class="bookbox"></div><p class="hint">左右滑動翻頁・一張照片一個跨頁</p></div>`);
      const L = Layers.push(n, { kind: 'page dark', onClose: () => book && book.auto(false) });
      n.querySelector('.btools').addEventListener('click', e => { if (e.target.closest('[data-t=auto]') && book) book.auto(!book.autoOn); });
      let book;
      const draw = () => {
        b = Books.all().find(x => x.id === b.id) || b;
        const items = Books.items(b), N = items.length, spreads = N + 2;
        $('h2', n).textContent = b.title;
        n.style.setProperty('--bc', b.color);
        $('.bookbox', n).innerHTML = '';
        const cv = (b.cover && DB.byKey.get(b.cover)) || items.find(x => !x.v) || items[0];
        const span = N ? (items[0].day === items[N - 1].day ? fmtDay(items[0].y, items[0].m, items[0].dd) : `${items[0].y}/${items[0].m}/${items[0].dd} ～ ${items[N - 1].y}/${items[N - 1].m}/${items[N - 1].dd}`) : '';
        const half = (it, side, num) => `<div class="pg photo ${side}"><div class="half"><img loading="lazy" src="${esc(thumb(it.k, 1080))}" alt="" data-k="${it.k}"></div>${it.v ? '<span class="vd">▶</span>' : ''}<span class="pnum">${num}</span>${side === 'R' ? `<span class="pdate">${esc(fmtDay(it.y, it.m, it.dd))}</span>` : ''}</div>`;
        const open = e => { const im = e.target.closest('[data-k]'); if (!im) return; const idx = items.findIndex(x => x.k === im.dataset.k); V.viewer(items, idx, { book: b, onChange: draw }); };
        book = new FlipBook($('.bookbox', n), {
          spreads, start: book ? Math.min(book.i, spreads - 1) : 0, color: b.color,
          renderL: (s, box) => {
            if (s === 0) V.coverPage(box, { img: cv && cv.k, top: '', title: b.title, sub: `${N} 張` });
            else if (s <= N) { box.innerHTML = half(items[s - 1], 'L', s * 2 - 1); box.addEventListener('click', open); }
            else box.innerHTML = `<div class="pg back"><h3>${esc(b.title)}</h3><p>${N} 張照片</p><p class="sub">${esc(span)}</p></div>`;
          },
          renderR: (s, box) => {
            if (s === 0) box.innerHTML = `<div class="pg toc title"><h3>${esc(b.title)}</h3><p class="sub">${esc(span)}</p><p class="sub">${N} 張・往左翻開始看</p></div>`;
            else if (s <= N) { box.innerHTML = half(items[s - 1], 'R', s * 2); box.addEventListener('click', open); }
            else V.backCover(box, b.title);
          },
          labelR: s => (s >= 1 && s <= N ? String(s) : ''),
          onAuto: () => { const a = $('[data-t=auto]', n); if (a) a.textContent = book.autoOn ? '❚❚ 停止' : '▶ 自動翻頁'; }
        });
      };
      draw();
      $('.back', n).onclick = () => Layers.close(L);
      $('.more', n).onclick = () => menu(b.title, [
        { t: '改書名', f: async () => { const t = await prompt1('書名', b.title); if (t) { Books.update(b.id, { title: t }); draw(); App.render(); } } },
        { t: '換封面', f: async () => { const k = await V.pickPhoto('挑封面', Books.items(b).filter(x => !x.v)); if (k) { Books.update(b.id, { cover: k }); draw(); App.render(); } } },
        { t: '換顏色', f: async () => { const c = await V.pickColor(b.color); if (c) { Books.update(b.id, { color: c }); draw(); App.render(); } } },
        { t: '刪除這本書（照片不會被刪）', danger: true, f: async () => { if (await ask('刪除這本書？', '只刪掉這本書，照片都還在相簿裡。', '刪除', true)) { Books.remove(b.id); Layers.close(L); App.render(); } } }
      ]);
    }
  };

  V.books = function (main) {
    const a = Books.all();
    main.innerHTML = `<div class="books">
      <div class="bk-new"><button class="btn primary" data-a="range">＋ 用日期做一本書</button><button class="btn ghost" data-a="pick">＋ 自己挑照片</button></div>
      <div class="shelf">${a.map(b => {
        const items = Books.items(b), cv = (b.cover && DB.byKey.get(b.cover)) || items.find(x => !x.v) || items[0];
        return `<button class="ybook" data-id="${b.id}" style="--bc:${esc(b.color)}"><div class="yb-3d">${cv ? `<img loading="lazy" src="${esc(thumb(cv.k, 320))}" alt="">` : ''}<span class="yb-t">${esc(b.title)}</span></div><div class="yb-cap"><b>${esc(b.title)}</b><span>${items.length} 張</span></div></button>`;
      }).join('')}</div>
      ${a.length ? '' : '<div class="empty">還沒有自己的書<br><small>例如一趟旅行：選出發和回來的日期，就做成一本</small></div>'}</div>`;
    const box = main.firstChild;
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-id]'); if (b) { const bk = Books.all().find(x => x.id === b.dataset.id); if (bk) Books.open(bk); return; }
      const x = e.target.closest('[data-a]'); if (!x) return;
      if (x.dataset.a === 'range') V.rangeBook();
      else { toast('到年鑑打開一個月，點照片勾選'); Sel.start(); App.tab('year'); if (isWide()) { /* 右邊就是照片 */ } else V.openMonth(DB.items[0] ? DB.items[0].mon : monKey(new Date())); }
    });
  };

  V.rangeBook = function () {
    const t = dayKey(new Date());
    const n = el(`<div class="ask"><h3>用日期做一本書</h3>
      <label class="fld">書名<input class="inp" data-f="t" maxlength="40" placeholder="例如：花蓮三天兩夜"></label>
      <div class="two"><label class="fld">從<input class="inp" type="date" data-f="a" value="${t}"></label><label class="fld">到<input class="inp" type="date" data-f="b" value="${t}"></label></div>
      <p class="sub cnt"></p>
      <div class="row"><button class="btn ghost" data-a="no">取消</button><button class="btn primary" data-a="ok">做成書</button></div></div>`);
    const L = Layers.push(n, { kind: 'sheet' });
    const pick = () => {
      const a = $('[data-f=a]', n).value, b = $('[data-f=b]', n).value;
      const lo = a <= b ? a : b, hi = a <= b ? b : a;
      return DB.vis(DB.items.filter(it => it.day >= lo && it.day <= hi));
    };
    const upd = () => { $('.cnt', n).textContent = `這段時間有 ${pick().length} 張`; };
    n.addEventListener('input', upd); upd();
    n.addEventListener('click', e => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'no') return Layers.close(L);
      const list = pick(); if (!list.length) return toast('這段時間沒有照片');
      const b = Books.create($('[data-f=t]', n).value.trim() || '我的相簿書', list.map(x => x.k), { from: $('[data-f=a]', n).value, to: $('[data-f=b]', n).value });
      Layers.close(L); App.render(); Books.open(b);
    });
  };
})();
