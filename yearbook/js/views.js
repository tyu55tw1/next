// 畫面：年鑑（書架、翻頁書、月份照片）、那天的照片、看大圖、年份轉盤、那年今日、我的書
(function () {
  const V = window.Views = {};
  const ws = () => (store.get('opt', {}).weekMon ? 1 : 0);

  // ───────── 頁面內容 ─────────

  V.coverPage = function (box, o) {
    // o: {img, top, title, sub}
    box.innerHTML = `<div class="pg cover">${o.img ? `<img class="cv-img" src="${esc(thumb(o.img, 640))}" alt="">` : '<div class="cv-img empty"></div>'}
      <div class="cv-band"></div>
      <div class="cv-txt"><div class="cv-y">${esc(o.top)}</div><div class="cv-t">${esc(o.title)}</div><div class="cv-n">${esc(o.sub)}</div></div></div>`;
  };

  V.monthPage = function (box, y, m, onDay) {
    const ym = `${y}-${pad(m)}`, all = DB.month(ym);
    const days = new Date(y, m, 0).getDate();
    const start = (new Date(y, m - 1, 1).getDay() - ws() + 7) % 7;
    const wk = [...Array(7)].map((_, i) => `<i>${WEEK[(i + ws()) % 7]}</i>`).join('');
    let cells = '';
    for (let i = 0; i < start; i++) cells += '<span class="c out"></span>';
    for (let d = 1; d <= days; d++) {
      const key = `${ym}-${pad(d)}`, a = DB.day(key);
      if (a.length) {
        const cv = DB.dayCover(key);
        cells += `<button class="c has" data-day="${key}"><img loading="lazy" src="${esc(thumb(cv.k, 160))}" alt=""><span class="dn">${d}</span>${a.length > 1 ? `<span class="cnt">${a.length}</span>` : ''}</button>`;
      } else cells += `<span class="c"><span class="dn">${d}</span></span>`;
    }
    const tot = start + days, rows = Math.ceil(tot / 7);
    for (let i = tot; i < rows * 7; i++) cells += '<span class="c out"></span>';
    const done = DB.done()[ym];
    box.innerHTML = `<div class="pg month">
      <div class="mh"><b>${MON[m - 1]}</b><span class="my">${y}</span><em>${all.length ? fmtN(all.length) + ' 張' : '這個月沒有照片'}</em>${done ? '<span class="mini-stamp">已清理</span>' : ''}</div>
      <div class="wk">${wk}</div><div class="cal r${rows}">${cells}</div></div>`;
    if (onDay) box.addEventListener('click', e => { const c = e.target.closest('[data-day]'); if (c) onDay(c.dataset.day); });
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
      <div class="stats"><div><b>${fmtN(yi.photos)}</b><span>張照片</span></div><div><b>${fmtN(yi.videos)}</b><span>支影片</span></div><div><b>${fmtBytes(yi.bytes)}</b><span>占用空間</span></div></div>
      ${bm ? `<p>拍最多的月份：<b>${bm} 月</b>（${fmtN(yi.months[bm])} 張）</p>` : ''}
      ${bd ? `<p>拍最多的一天：<b>${+bd.slice(5, 7)}/${+bd.slice(8)}</b>（${bn} 張）</p>${cv ? `<button class="bd-img" data-day="${bd}"><img src="${esc(thumb(cv.k, 640))}" alt=""></button>` : ''}` : ''}
      <p>已清理 <b>${done}</b> 個月</p>
      <div class="end">— 完 —</div></div>`;
  };

  // 年鑑：0 封面、1～12 月、13 封底
  V.yearRender = (y, onDay) => (i, box) => {
    if (i === 0) {
      const yi = DB.yearInfo.get(y), cv = DB.yearCover(y);
      const months = yi ? yi.months.filter(x => x > 0).length : 0;
      V.coverPage(box, { img: cv && cv.k, top: String(y), title: DB.yearTitle(y), sub: `${fmtN(yi ? yi.n : 0)} 張・${months} 個月` });
    } else if (i <= 12) V.monthPage(box, y, i, onDay);
    else { V.backPage(box, y); if (onDay) box.addEventListener('click', e => { const c = e.target.closest('[data-day]'); if (c) onDay(c.dataset.day); }); }
  };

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

  V.year = function (main) {
    if (!DB.years.length) { main.innerHTML = '<div class="empty-big">相簿裡還沒有照片</div>'; return; }
    if (!Y.year || !DB.yearInfo.has(Y.year)) Y.year = DB.years[0];
    if (isWide()) return V.yearWide(main);
    // 窄（外螢幕）：書架
    main.innerHTML = `<div class="shelf">${DB.years.map(y => {
      const yi = DB.yearInfo.get(y), cv = DB.yearCover(y);
      return `<button class="ybook" data-y="${y}" style="--bc:${esc(DB.yearColor(y))}">
        <div class="yb-3d">${cv ? `<img loading="lazy" src="${esc(thumb(cv.k, 320))}" alt="">` : ''}<span class="yb-y">${y}</span></div>
        <div class="yb-cap"><b>${esc(DB.yearTitle(y))}</b><span>${fmtN(yi.n)} 張</span></div></button>`;
    }).join('')}</div>`;
    main.querySelector('.shelf').addEventListener('click', e => { const b = e.target.closest('[data-y]'); if (b) V.openYear(+b.dataset.y, 0); });
  };

  /** 窄螢幕：打開一年的翻頁書（全螢幕） */
  V.openYear = function (y, page, day) {
    Y.year = y;
    const n = el(`<div class="pagewrap"><div class="bar"><button class="back">‹</button><h2>${esc(DB.yearTitle(y))}</h2><button class="more">⋯</button></div>
      <div class="bookbox"></div>${chipsHtml(page || 0)}<p class="hint">左右滑動翻頁・點有照片的日子看那天</p></div>`);
    const L = Layers.push(n);
    const onDay = k => V.openDay(k);
    const book = new FlipBook($('.bookbox', n), {
      pages: 14, start: page || 0, color: DB.yearColor(y), render: V.yearRender(y, onDay),
      onPage: i => { Y.page = i; syncChips(n, i); }
    });
    bindChips(n, book);
    $('.back', n).onclick = () => Layers.close(L);
    $('.more', n).onclick = () => V.yearMenu(y, () => { $('h2', n).textContent = DB.yearTitle(y); book.setColor(DB.yearColor(y)); book.refresh(); });
    n.addEventListener('click', e => { if (e.target.closest('.mh')) { const p = book.i; if (p >= 1 && p <= 12) V.openMonth(`${y}-${pad(p)}`); } });
    setTimeout(() => syncChips(n, page || 0), 50);
    if (day) setTimeout(() => V.openDay(day), 380);
  };

  /** 打開大螢幕：左邊翻頁書、右邊那個月的照片 */
  V.yearWide = function (main) {
    const y = Y.year;
    main.innerHTML = `<div class="wide">
      <section class="wl">
        <div class="yrow">${DB.years.map(x => `<button data-y="${x}" class="${x === y ? 'on' : ''}">${x}</button>`).join('')}</div>
        <div class="wl-head"><b>${esc(DB.yearTitle(y))}</b><button class="more">⋯</button></div>
        <div class="bookbox"></div>${chipsHtml(Y.page)}
      </section>
      <section class="wr"><div class="mp"></div></section></div>`;
    const right = $('.mp', main);
    const showRight = (i, hiDay) => {
      if (i >= 1 && i <= 12) V.monthPanel(right, `${y}-${pad(i)}`, hiDay);
      else V.yearPanel(right, y, m => book.go(m));
    };
    const book = V.Y.book = new FlipBook($('.bookbox', main), {
      pages: 14, start: Y.page, color: DB.yearColor(y),
      render: V.yearRender(y, k => { const m = +k.slice(5, 7); if (book.i !== m) book.go(m); showRight(m, k); }),
      onPage: i => { Y.page = i; syncChips(main, i); showRight(i); }
    });
    bindChips(main, book);
    $('.yrow', main).addEventListener('click', e => { const b = e.target.closest('[data-y]'); if (b) { Y.year = +b.dataset.y; App.render(); } });
    $('.wl-head .more', main).onclick = () => V.yearMenu(y, () => App.render());
    showRight(Y.page, Y.hiDay); Y.hiDay = null;
    setTimeout(() => { syncChips(main, Y.page); const on = $('.yrow .on', main); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' }); }, 50);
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
      { t: '換封面', f: async () => { const k = await V.pickPhoto(`挑 ${y} 年的封面`, yearDayCovers(y)); if (k) { DB.setYearCfg(y, { cover: k }); after(); } } },
      { t: '換顏色', f: async () => { const c = await V.pickColor(DB.yearColor(y)); if (c) { DB.setYearCfg(y, { color: c }); after(); } } },
      { t: '恢復原本的書名、封面、顏色', f: () => { const all = store.get('years', {}); delete all[y]; store.set('years', all); after(); } }
    ]);
  };
  function yearDayCovers(y) {
    const out = [];
    for (const [k] of DB.byDay) if (k.startsWith(y + '-')) { const c = DB.dayCover(k); if (c && !c.v) out.push(c); }
    return out;
  }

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
    if (isWide()) { Y.hiDay = day; App.render(); }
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
      const n = el(`<div class="pagewrap"><div class="bar"><button class="back">‹</button><h2></h2><button class="more">⋯</button></div><div class="bookbox"></div><p class="hint">左右滑動翻頁</p></div>`);
      const L = Layers.push(n);
      let book;
      const draw = () => {
        b = Books.all().find(x => x.id === b.id) || b;
        const items = Books.items(b), per = 4, pages = 2 + Math.ceil(items.length / per);
        $('h2', n).textContent = b.title;
        $('.bookbox', n).innerHTML = '';
        book = new FlipBook($('.bookbox', n), {
          pages, start: book ? Math.min(book.i, pages - 1) : 0, color: b.color,
          render: (i, box) => {
            if (i === 0) {
              const cv = (b.cover && DB.byKey.get(b.cover)) || items.find(x => !x.v) || items[0];
              const span = items.length ? (items[0].day === items[items.length - 1].day ? fmtDay(items[0].y, items[0].m, items[0].dd) : `${items[0].y}/${items[0].m}/${items[0].dd} ～ ${items[items.length - 1].y}/${items[items.length - 1].m}/${items[items.length - 1].dd}`) : '';
              V.coverPage(box, { img: cv && cv.k, top: '', title: b.title, sub: `${items.length} 張・${span}` });
            } else if (i === pages - 1) {
              box.innerHTML = `<div class="pg back"><h3>${esc(b.title)}</h3><p>${items.length} 張照片</p><div class="end">— 完 —</div></div>`;
            } else {
              const part = items.slice((i - 1) * per, i * per);
              const d0 = part[0], d1 = part[part.length - 1];
              box.innerHTML = `<div class="pg photos n${part.length}"><div class="ph">${part.map(it => `<button class="pp" data-k="${it.k}"><img loading="lazy" src="${esc(thumb(it.k, 640))}" alt="">${it.v ? '<span class="vd">▶</span>' : ''}</button>`).join('')}</div>
                <div class="pcap">${d0 ? esc(d0.day === d1.day ? fmtDay(d0.y, d0.m, d0.dd) : `${d0.m}/${d0.dd} ～ ${d1.m}/${d1.dd}`) : ''}<span>${i}</span></div></div>`;
              box.addEventListener('click', e => { const p = e.target.closest('[data-k]'); if (!p) return; const idx = items.findIndex(x => x.k === p.dataset.k); V.viewer(items, idx, { book: b, onChange: draw }); });
            }
          }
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
