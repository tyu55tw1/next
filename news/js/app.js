/* 主畫面：今天（新聞）、知識、收藏、設定四個分頁 */
const App = (() => {
  let cfg = Native.config();
  let tab = localStorage.getItem('tab') || 'today';
  let updating = false, prog = { stage: '', done: 0, total: 0 };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = s => document.querySelector(s);
  const TABS = [['today', '今天', 'news'], ['know', '知識', 'bulb'], ['fav', '收藏', 'bookmark'], ['set', '設定', 'gear']];
  const WD = ['日', '一', '二', '三', '四', '五', '六'];

  // ---------- 外觀 ----------
  function theme() {
    const t = cfg.theme === 'auto' ? (Native.night() ? 'dark' : 'light') : cfg.theme;
    document.documentElement.dataset.theme = t;
    Native.bars(t === 'dark');
  }
  window.appTheme = theme;
  window.setInsets = (t, r, b, l) => {
    const s = document.documentElement.style;
    s.setProperty('--st', t + 'px'); s.setProperty('--sr', r + 'px'); s.setProperty('--sb', b + 'px'); s.setProperty('--sl', l + 'px');
  };

  function toast(s) {
    const t = $('#toast');
    t.textContent = s;
    t.classList.add('on');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('on'), 2200);
  }

  /** 底部選單。onClick(el) 回傳 true 就關掉。 */
  function sheet(title, html, onClick) {
    const s = $('#sheet');
    s.querySelector('.sheet-card').innerHTML = `<div class="grab"></div><h4>${esc(title)}</h4><div class="grp">${html}</div>`;
    s.hidden = false;
    s.onclick = e => {
      if (e.target.classList.contains('sheet-bg')) { s.hidden = true; return; }
      if (onClick && onClick(e.target)) s.hidden = true;
    };
  }

  const saveCfg = part => { cfg = Object.assign({}, cfg, part); Native.setConfig(part); };

  // ---------- 分頁列 ----------
  function tabbar() {
    $('#tabbar').innerHTML = TABS.map(([k, n, ic]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}"><i>${IC[ic]}</i>${n}</button>`).join('');
  }
  $('#tabbar').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    if (b.dataset.tab === tab) { const v = $('#v-' + tab); v.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    show(b.dataset.tab);
  });
  function show(t) {
    tab = t;
    localStorage.setItem('tab', t);
    for (const [k] of TABS) $('#v-' + k).hidden = k !== t;
    tabbar();
    draw();
  }

  // ---------- 清單 ----------
  const fmtDay = d => {
    const today = Native.today();
    if (d === today) return '今天';
    const y = new Date(today + 'T00:00:00'); y.setDate(y.getDate() - 1);
    const ys = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
    if (d === ys) return '昨天';
    const x = new Date(d + 'T00:00:00');
    return `${x.getMonth() + 1}月${x.getDate()}日 星期${WD[x.getDay()]}`;
  };
  const ago = ms => {
    if (!ms) return '';
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 60) return Math.max(1, m) + ' 分鐘前';
    if (m < 60 * 24) return Math.round(m / 60) + ' 小時前';
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  const bg = src => /^img\/[0-9a-f]{6,40}\/\d+\.jpg$/.test(src || '') ? `style="background-image:url('${src}')"` : '';

  function head(title, sub, right) {
    return `<div class="navsm">${esc(title)}</div><div class="big"><div><div class="sub">${esc(sub || '')}</div><h1>${esc(title)}</h1></div>${right || ''}</div>`;
  }
  function statusBox() {
    if (!updating) return '';
    const pct = prog.total ? Math.round(prog.done / prog.total * 100) : 8;
    const txt = prog.stage === '找新聞' ? '正在找新聞…' : prog.total ? `正在抓${prog.stage} ${prog.done + 1}/${prog.total}` : '正在更新…';
    return `<div class="status"><span>${esc(txt)}</span><div class="bar"><i style="width:${pct}%"></i></div></div>`;
  }
  const refreshBtn = () => `<button class="roundbtn ${updating ? 'spin' : ''}" data-act="refresh" aria-label="更新">${IC.refresh}</button>`;

  function groups(list) {
    const g = [];
    for (const it of list) {
      let last = g[g.length - 1];
      if (!last || last.day !== it.day) { last = { day: it.day, items: [] }; g.push(last); }
      last.items.push(it);
    }
    return g;
  }

  function drawToday() {
    const v = $('#v-today');
    const list = Native.list('news', cfg.keepDays || 7);
    const now = new Date();
    let h = '<div class="wrap"><div class="ptr"><i>' + IC.refresh + '</i></div>' + head('今天', `${now.getMonth() + 1}月${now.getDate()}日 星期${WD[now.getDay()]}`, refreshBtn()) + statusBox();
    if (!list.length) {
      h += `<div class="empty"><i>${IC.news}</i>還沒有新聞。<br>到「設定」選好想看的類別，或現在就抓一次。<br><button class="btn" data-act="refresh">現在抓</button></div>`;
    } else {
      for (const g of groups(list)) {
        const unread = g.items.filter(x => !x.read).length;
        h += `<div class="daylbl">${esc(fmtDay(g.day))}<span class="badge" style="margin-left:8px">${g.items.length} 則${unread ? '，' + unread + ' 則沒看' : ''}</span></div>`;
        h += `<button class="btn wide startbtn" data-start="news" data-day="${g.day}" style="margin-bottom:10px"><i>${IC.book}</i>從第一則開始翻</button>`;
        const [first, ...rest] = g.items;
        h += `<button class="hero ${first.read ? 'read' : ''}" data-open="${first.id}" data-kind="news">${first.thumb ? `<div class="img" ${bg(first.thumb)}></div>` : ''}<div class="t">`
          + `<div class="kick"><span class="cat">${esc(first.cat)}</span>${esc(first.source)} · ${esc(ago(first.pub))}${first.full ? '' : ' <span class="badge">只有前言</span>'}</div><h2>${esc(first.title)}</h2></div></button>`;
        if (rest.length) {
          h += '<div class="cards">' + rest.map(it => `<button class="card ${it.read ? 'read' : ''}" data-open="${it.id}" data-kind="news"><div class="t">`
            + `<div class="kick"><span class="cat">${esc(it.cat)}</span>${esc(it.source)} · ${esc(ago(it.pub))}${it.full ? '' : ' <span class="badge">只有前言</span>'}</div><h3>${esc(it.title)}</h3></div>`
            + `${it.thumb ? `<div class="th" ${bg(it.thumb)}></div>` : ''}</button>`).join('') + '</div>';
        }
      }
    }
    v.innerHTML = h + '</div>';
  }

  function drawKnow() {
    const v = $('#v-know');
    const list = Native.list('wiki', cfg.keepDays || 7);
    let h = '<div class="wrap"><div class="ptr"><i>' + IC.refresh + '</i></div>' + head('知識', '每天幾篇維基百科', refreshBtn()) + statusBox();
    if (!list.length) {
      h += `<div class="empty"><i>${IC.bulb}</i>還沒有知識卡。<br>到「設定」選主題，或現在就抓一次。<br><button class="btn" data-act="refresh-wiki">現在抓</button></div>`;
    } else {
      for (const g of groups(list)) {
        h += `<div class="daylbl">${esc(fmtDay(g.day))}<span class="badge" style="margin-left:8px">${g.items.length} 篇</span></div>`;
        h += `<button class="btn wide startbtn" data-start="wiki" data-day="${g.day}" style="margin-bottom:10px"><i>${IC.book}</i>從第一篇開始翻</button>`;
        h += '<div class="kgrid">' + g.items.map(it => `<button class="kcard ${it.read ? 'read' : ''}" data-open="${it.id}" data-kind="wiki">`
          + `<div class="img" ${bg(it.thumb)}>${it.thumb ? '' : `<i>${IC.bulb}</i>`}</div><div class="t"><div class="kick"><span class="cat">${esc(it.cat)}</span>維基百科</div><h3>${esc(it.title)}</h3></div></button>`).join('') + '</div>';
      }
    }
    v.innerHTML = h + '</div>';
  }

  function drawFav() {
    const v = $('#v-fav');
    const list = Native.list('fav');
    let h = '<div class="wrap">' + head('收藏', '收藏的不會被自動刪掉');
    if (!list.length) h += `<div class="empty"><i>${IC.bookmark}</i>還沒有收藏。<br>看文章時點一下中間叫出選單，再按右上的書籤。</div>`;
    else h += '<div class="cards">' + list.map(it => `<button class="card" data-open="${it.id}" data-kind="fav"><div class="t">`
      + `<div class="kick"><span class="cat">${esc(it.cat)}</span>${esc(it.source)} · ${esc(fmtDay(it.day))}</div><h3>${esc(it.title)}</h3></div>`
      + `${it.thumb ? `<div class="th" ${bg(it.thumb)}></div>` : ''}</button>`).join('') + '</div>'
      + '<div class="gf">長按一則可以取消收藏。</div>';
    v.innerHTML = h + '</div>';
  }

  function draw() {
    if (tab === 'today') drawToday();
    else if (tab === 'know') drawKnow();
    else if (tab === 'fav') drawFav();
    else Settings.draw($('#v-set'));
    bindScroll();
  }

  // 往下捲出現小標題
  function bindScroll() {
    const v = $('#v-' + tab);
    const sm = v.querySelector('.navsm');
    if (!sm) return;
    v.onscroll = () => sm.classList.toggle('on', v.scrollTop > 46);
    v.onscroll();
  }

  // ---------- 打開閱讀器 ----------
  function openReader(kind, id, day) {
    let list;
    if (kind === 'fav') list = Native.list('fav');
    else {
      const all = Native.list(kind, cfg.keepDays || 7);
      const d = day || (all.find(x => x.id === id) || {}).day;
      list = all.filter(x => x.day === d);
    }
    const i = id ? Math.max(0, list.findIndex(x => x.id === id)) : 0;
    if (!list.length) return;
    Reader.open(list, i, () => draw());
  }

  document.addEventListener('click', e => {
    if (!$('#reader').hidden) return;
    const o = e.target.closest('[data-open]');
    if (o) { openReader(o.dataset.kind, o.dataset.open); return; }
    const s = e.target.closest('[data-start]');
    if (s) { openReader(s.dataset.start, null, s.dataset.day); return; }
    const a = e.target.closest('[data-act]');
    if (a && a.closest('#views')) {
      if (a.dataset.act === 'refresh') update(tab === 'know' ? 'wiki' : 'news');
      if (a.dataset.act === 'refresh-wiki') update('wiki');
    }
  });

  // 收藏頁長按取消收藏
  let press = 0;
  document.addEventListener('pointerdown', e => {
    const c = e.target.closest('#v-fav [data-open]');
    if (!c) return;
    press = setTimeout(() => {
      press = 0;
      sheet('取消收藏？', `<button class="ir danger" data-un="${c.dataset.open}"><span class="tx">取消收藏「${esc(c.querySelector('h3').textContent)}」</span></button>`
        + '<button class="ir blue" data-un=""><span class="tx">不要</span></button>', el => {
        const b = el.closest('[data-un]');
        if (!b) return false;
        if (b.dataset.un) { Native.setFlag(b.dataset.un, 'fav', false); toast('已取消收藏，7 天後會自動刪掉'); draw(); }
        return true;
      });
    }, 550);
  });
  const noPress = () => { if (press) clearTimeout(press); press = 0; };
  document.addEventListener('pointerup', noPress);
  document.addEventListener('pointermove', noPress);
  document.addEventListener('contextmenu', e => e.preventDefault());

  // ---------- 下拉更新 ----------
  let pull = null;
  document.addEventListener('touchstart', e => {
    const v = e.target.closest('#v-today, #v-know');
    if (!v || v.scrollTop > 0 || updating) return;
    pull = { v, y: e.touches[0].clientY, d: 0 };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!pull) return;
    pull.d = Math.max(0, e.touches[0].clientY - pull.y);
    const p = pull.v.querySelector('.ptr');
    if (p) { p.style.height = Math.min(70, pull.d * 0.5) + 'px'; p.querySelector('i').style.transform = `rotate(${pull.d * 2}deg)`; }
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!pull) return;
    const p = pull.v.querySelector('.ptr');
    if (p) p.style.height = '0';
    if (pull.d > 110) update(pull.v.id === 'v-know' ? 'wiki' : 'news');
    pull = null;
  });

  // ---------- 更新 ----------
  async function update(what) {
    if (updating || Native.updating()) { toast('已經在更新了'); return; }
    updating = true;
    prog = { stage: '', done: 0, total: 0 };
    draw();
    const r = await Native.update(what);
    updating = false;
    done(r);
  }
  function done(r) {
    if (!r) { draw(); return; }
    if (r.busy) toast('背景正在更新，等一下再看');
    else if (!r.ok) toast('更新失敗，請檢查網路');
    else {
      const parts = [];
      if (r.news) parts.push(r.news + ' 則新聞');
      if (r.wiki) parts.push(r.wiki + ' 篇知識');
      toast(parts.length ? '多了 ' + parts.join('、') : '暫時沒有新的內容');
      if (r.errors && r.errors.length) setTimeout(() => toast('這些來源暫時抓不到：' + r.errors.slice(0, 3).join('、')), 2400);
    }
    draw();
  }
  window.onUpdateProgress = (stage, d, t) => {
    prog = { stage, done: d, total: t };
    const box = document.querySelector('#v-' + tab + ' .status');
    if (box && (tab === 'today' || tab === 'know')) box.outerHTML = statusBox();
  };
  window.onUpdateDone = r => { if (!updating) { if (r && r.ok) draw(); } };
  window.appResume = () => { cfg = Native.config(); theme(); if (Reader.isOpen()) return; draw(); autoUpdate(); };
  window.appBack = () => {
    const s = $('#sheet');
    if (!s.hidden) { s.hidden = true; return true; }
    if (Reader.back()) return true;
    if (tab !== 'today') { show('today'); return true; }
    return false;
  };

  /** 打開 App 時，過了每天的更新時間、今天卻還沒有內容（例如背景被系統擋掉），就自動抓。 */
  function autoUpdate() {
    if (!cfg.autoUpdate || updating || Native.updating() || !Native.real) return;
    const today = Native.today();
    const has = Native.list('news', 1).some(x => x.day === today) || Native.list('wiki', 1).some(x => x.day === today);
    if (has) return;
    const [hh, mm] = (cfg.time || '07:00').split(':').map(Number);
    const n = new Date();
    if (n.getHours() * 60 + n.getMinutes() >= hh * 60 + mm - 10) update('all');
  }

  theme();
  tabbar();
  show(tab);
  setTimeout(autoUpdate, 600);
  // 第一次打開：問一次通知權限（早上抓好時通知你）
  if (cfg.notify !== false && !localStorage.getItem('askedNotif') && Native.notifState() !== 'granted') {
    localStorage.setItem('askedNotif', '1');
    setTimeout(() => Native.askNotif(), 1500);
  }
  return { cfg: () => cfg, saveCfg, toast, sheet, draw, update, theme, esc };
})();
