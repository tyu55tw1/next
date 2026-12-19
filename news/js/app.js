/* 主畫面：書櫃、舊聞櫃、更新、紀錄、設定五個分頁；點一本書打開它的目錄頁（像漫畫 App）。
   第2版：書櫃只放最新一批（最上面固定 ☀️ 大整理、⚡ 即時），昨天以前的在「舊聞櫃」；常看的往前排、長按拖曳固定順序；
   每類先顯示最重要的 8 則，其他按「更多」；搜尋標題和內文；進度顯示抓到哪一家；通知點進來直接打開那一篇。 */
const App = (() => {
  let cfg = Native.config();
  let tab = localStorage.getItem('tab11') || 'shelf';
  let updating = false, updWhat = '', prog = { stage: '', done: 0, total: 0 };
  let bookKey = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = s => document.querySelector(s);
  const TABS = [['shelf', '書櫃', 'shelf'], ['old', '舊聞櫃', 'archive'], ['updates', '更新', 'updates'], ['history', '紀錄', 'history'], ['set', '設定', 'gear']];
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const okSrc = s => /^img\/[0-9a-f]{6,40}\/\d+\.jpg$/.test(s || '');

  // ---------- 外觀、小工具 ----------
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
  function sheet(title, html, onClick, raw) {
    const s = $('#sheet');
    s.querySelector('.sheet-card').innerHTML = `<div class="grab"></div><h4>${esc(title)}</h4>${raw ? html : `<div class="grp">${html}</div>`}`;
    s.hidden = false;
    s.onclick = async e => {
      if (e.target.classList.contains('sheet-bg')) { s.hidden = true; return; }
      if (onClick && await onClick(e.target)) s.hidden = true;
    };
    return s.querySelector('.sheet-card');
  }
  const closeSheet = () => { $('#sheet').hidden = true; };
  const saveCfg = part => { cfg = Object.assign({}, cfg, part); Native.setConfig(part); };

  const fmtDay = d => {
    const today = Native.today();
    if (d === today) return '今天';
    const y = new Date(today + 'T00:00:00'); y.setDate(y.getDate() - 1);
    const ys = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
    if (d === ys) return '昨天';
    const x = new Date(d + 'T00:00:00');
    return `${x.getMonth() + 1}月${x.getDate()}日 星期${WD[x.getDay()]}`;
  };
  const dayOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const hm = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const md = ms => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const ago = ms => {
    if (!ms) return '';
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 60) return Math.max(1, m) + ' 分鐘前';
    if (m < 60 * 24) return Math.round(m / 60) + ' 小時前';
    return md(ms);
  };
  const thumbStyle = it => okSrc(it.thumb) ? `style="--cv:url('${it.thumb}')"` : '';

  // ---------- 分頁列 ----------
  function tabbar() {
    $('#tabbar').innerHTML = TABS.map(([k, n, ic]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}"><i>${IC[ic]}</i>${n}</button>`).join('');
  }
  $('#tabbar').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    if (b.dataset.tab === tab) { $('#v-' + tab).scrollTo({ top: 0, behavior: 'smooth' }); return; }
    show(b.dataset.tab);
  });
  function show(t) {
    tab = t;
    localStorage.setItem('tab11', t);
    for (const [k] of TABS) $('#v-' + k).hidden = k !== t;
    tabbar();
    draw();
  }

  function head(title, sub, right) {
    return `<div class="navsm">${esc(title)}</div><div class="big"><div><div class="sub">${esc(sub || '')}</div><h1>${esc(title)}</h1></div>${right ? `<div class="topacts">${right}</div>` : ''}</div>`;
  }
  function statusBox() {
    if (!updating) return '';
    const pct = prog.total ? Math.round(prog.done / prog.total * 100) : 8;
    // 第2版（第 29 項）：顯示抓到哪一家，例如「RSS：自由時報」「全文：中央社 12/48」
    const txt = !prog.stage ? '正在更新…' : prog.stage === '找新聞' ? '正在找新聞…'
      : prog.total ? `正在抓 ${prog.stage}　${Math.min(prog.done + 1, prog.total)}/${prog.total}` : `正在抓 ${prog.stage}…`;
    return `<div class="status"><span>${esc(txt)}</span><div class="bar"><i style="width:${pct}%"></i></div></div>`;
  }
  const btn = (act, icon, label, extra) => `<button class="roundbtn ${extra || ''}" data-act="${act}" aria-label="${label}">${IC[icon]}</button>`;
  const ptr = () => `<div class="ptr"><i>${IC.refresh}</i></div>`;

  // ---------- 書櫃 ----------
  function shelfBooks() {
    let bs = Books.shelf(cfg);
    const sort = localStorage.getItem('shelfSort') || 'default';
    if (localStorage.getItem('shelfUnread') === '1') bs = bs.filter(b => b.unread || b.fixed);
    const fixed = bs.filter(b => b.fixed), rest = bs.filter(b => !b.fixed);
    if (sort === 'unread') rest.sort((a, b) => b.unread - a.unread);
    return fixed.concat(rest);
  }

  const capOf = b => b.kind === 'digest' ? (b.items.length ? (b.items[0].read ? '看過了' : '今天的整理好了') : '還沒做好')
    : b.items.length ? `${b.items.length} 則${b.unread ? ` · ${b.unread} 則沒看` : ''}` : '還沒有內容';

  function drawShelf() {
    const bs = shelfBooks();
    const D = Books.data(cfg);
    const seen = new Set(), un = [];
    for (const b of bs) if (b.kind !== 'fav' && b.kind !== 'digest') for (const it of b.items) if (!seen.has(it.id)) { seen.add(it.id); if (!it.read) un.push(it); }
    const sub = (D.latest === D.today ? '今天' : fmtDay(D.latest)) + (un.length ? ` · ${un.length} 篇還沒看` : ' · 都看完了');
    let h = '<div class="wrap">' + ptr() + head('書櫃', sub,
      btn('search', 'search', '搜尋') + btn('filter', 'filter', '篩選') + btn('refresh', 'refresh', '更新', updating ? 'spin' : '')) + statusBox();
    // 第 6 項：早上 +90 分鐘還沒抓到 → 這裡有〔重抓〕
    const [th, tm] = (cfg.time || '06:00').split(':').map(Number), nowM = new Date().getHours() * 60 + new Date().getMinutes();
    if (cfg.autoUpdate !== false && Native.real && !Native.dailyDone() && !D.digests.some(x => x.day === D.today) && nowM >= th * 60 + tm + 90 && !updating)
      h += `<div class="warnbox"><span>今天的大整理沒抓到（可能早上沒網路）。</span><button class="btn" data-act="refetchDaily">重抓</button></div>`;
    if (bs.length <= 1 && !bs.some(b => b.items.length)) {
      h += `<div class="empty"><i>${IC.shelf}</i>書櫃是空的。<br>到「設定」選想看的新聞類別和知識主題。<br><button class="btn" data-act="refresh">現在抓一次</button></div>`;
    } else {
      // 工廠改（12/20）：分兩區——新聞在上、知識在下
      const bkHtml = b => `<button class="bk ${b.fixed ? 'fixed' : ''}" data-book="${esc(b.key)}">${Books.coverHtml(b)}<span class="cap">${esc(capOf(b))}</span></button>`;
      const wk = bs.filter(b => b.kind === 'wiki'), nw = bs.filter(b => b.kind !== 'wiki');
      h += '<div class="shelf" id="shelfgrid">' + nw.map(bkHtml).join('') + '</div>';
      if (wk.length) h += '<div class="gh" style="padding-left:2px">知識</div><div class="shelf" id="shelfgrid2">' + wk.map(bkHtml).join('') + '</div>';
      h += '<div class="gf" style="text-align:center;padding-bottom:10px">常看的會自動往前排；長按一本可以拖曳固定位置。昨天以前的在「舊聞櫃」。</div>';
    }
    $('#v-shelf').innerHTML = h + '</div>';
  }

  // ---------- 舊聞櫃（第 2 項）----------
  function drawOld() {
    const rows = Books.oldShelf(cfg);
    let h = '<div class="wrap">' + head('舊聞櫃', `大整理留 30 天，一般新聞留 ${cfg.keepDays || 7} 天，收藏永遠留著`, btn('search', 'search', '搜尋'));
    if (!rows.length) h += `<div class="empty"><i>${IC.archive}</i>還沒有舊聞。<br>昨天以前抓的會照日期一天一排放在這裡。</div>`;
    for (const r of rows) {
      h += `<div class="daylbl">${esc(r.label)}</div><div class="oldrow">` + r.books.map(b => `<button class="bk" data-book="${esc(b.key)}">${Books.coverHtml(b)}<span class="cap">${esc(b.kind === 'digest' ? '那天的大整理' : b.items.length + ' 則')}</span></button>`).join('') + '</div>';
    }
    $('#v-old').innerHTML = h + '</div>';
  }

  function shelfFilter() {
    const sort = localStorage.getItem('shelfSort') || 'default', un = localStorage.getItem('shelfUnread') === '1';
    const opt = (v, n) => `<button class="ir" data-sort="${v}"><span class="tx">${n}</span>${sort === v ? `<i class="chev" style="width:18px;height:18px;color:var(--blue)">${IC.check}</i>` : ''}</button>`;
    const hasPins = Books.pins().length > 0;
    sheet('書櫃怎麼排', `${opt('default', '固定的、常看的在前面')}${opt('unread', '沒看的多的在前面')}`
      + `<div class="ir"><span class="tx">只顯示還有沒看的</span><button class="sw ${un ? 'on' : ''}" data-unr></button></div>`
      + (hasPins ? '<button class="ir blue" data-unpin><span class="tx">取消固定的順序（改回照常看的排）</span></button>' : ''), el => {
      const s = el.closest('[data-sort]');
      if (s) { localStorage.setItem('shelfSort', s.dataset.sort); drawShelf(); return true; }
      if (el.closest('[data-unr]')) { localStorage.setItem('shelfUnread', un ? '0' : '1'); drawShelf(); return true; }
      if (el.closest('[data-unpin]')) { Books.setPins([]); toast('改回照常看的排'); drawShelf(); return true; }
      return false;
    });
  }

  function search() {
    const card = sheet('搜尋文章', `<div class="search"><i>${IC.search}</i><input id="q" placeholder="標題裡的字" enterkeyhint="search"></div><div class="rows" id="qres"></div>`, el => {
      const r = el.closest('[data-qid]');
      if (!r) return false;
      const list = JSON.parse(card.dataset.res || '[]');
      openList(list, list.findIndex(x => x.id === r.dataset.qid), -1, '搜尋結果');
      return true;
    }, true);
    const inp = card.querySelector('#q');
    inp.placeholder = '標題或內文裡的字（書櫃、舊聞櫃、收藏）';
    let qt = 0;
    // 第2版（第 25 項）：書櫃＋舊聞櫃＋收藏一起搜，標題和內文都找（在手機裡的資料庫找，不用連網）
    inp.oninput = () => {
      clearTimeout(qt);
      qt = setTimeout(() => {
        const q = inp.value.trim();
        const res = q ? Native.search(q).slice(0, 80) : [];
        card.dataset.res = JSON.stringify(res);
        card.querySelector('#qres').innerHTML = res.map(it => `<button class="urow ${it.read ? 'read' : ''}" data-qid="${it.id}"><div class="tx"><div class="t0">${esc(it.cat)} · ${esc(it.source)} · ${esc(fmtDay(it.day))}${it.fav ? ' · 收藏' : ''}</div><div class="t1">${esc(it.title)}</div>`
          + (it.snip ? `<div class="t2">${esc(it.snip)}</div>` : '') + '</div></button>').join('')
          || (q ? '<div class="empty" style="padding:24px">找不到</div>' : '');
      }, 250);
    };
    setTimeout(() => inp.focus(), 200);
  }

  // ---------- 書的目錄頁 ----------
  const sortKey = b => 'sort:' + b.key.replace(/@.*$/, '');
  const defSort = b => b.kind === 'news' || b.kind === 'kw' || b.kind === 'local' ? 'imp' : 'new';
  const SORTS = { imp: '重要的在前', new: '新的在前', old: '舊的在前' };
  function ordered(b) {
    const sort = localStorage.getItem(sortKey(b)) || defSort(b);
    let list = b.items.slice();
    if (sort === 'imp') list.sort(Books.byImp);
    else if (sort === 'new') list.sort((x, y) => (y.pub || y.fetched || 0) - (x.pub || x.fetched || 0));
    else list.sort((x, y) => (x.pub || x.fetched || 0) - (y.pub || y.fetched || 0));
    if (localStorage.getItem('unr:' + b.key) === '1') list = list.filter(x => !x.read);
    return list;
  }
  const moreOpen = new Set();   // 按過「更多」的書

  /** 右下角按鈕：接著上次那篇那頁；不然從第一篇還沒看的開始。 */
  function continueTarget(list) {
    if (!list.length) return null;
    let last = null;
    for (const it of list) if (it.readAt && (!last || it.readAt > last.readAt)) last = it;
    if (last && !last.read) return { i: list.indexOf(last), page: -1, label: '繼續' };
    const from = last ? list.indexOf(last) + 1 : 0;
    for (let k = from; k < list.length; k++) if (!list[k].read) return { i: k, page: 0, label: last ? '繼續' : '開始' };
    const any = list.findIndex(x => !x.read);
    if (any >= 0) return { i: any, page: 0, label: last ? '繼續' : '開始' };
    return { i: 0, page: 0, label: '重看' };
  }

  function openBook(key) {
    if (key === 'digest' || key.startsWith('digest@')) {
      const b = Books.find(cfg, key);
      if (b && b.digestId) { Digest.open(b.digestId); return; }
      sheet('今天的大整理還沒做好', `<button class="ir blue" data-y="1"><span class="tx">現在做一份（會抓天氣、市場、AI 新工具…）</span></button><button class="ir" data-y="0"><span class="tx">先不要</span></button>`, el => {
        const y = el.closest('[data-y]');
        if (!y) return false;
        if (y.dataset.y === '1') update('digest');
        return true;
      });
      return;
    }
    bookKey = key;
    drawBook();
    $('#book').hidden = false;
    $('#book').scrollTop = 0;
  }
  function closeBook() { bookKey = null; $('#book').hidden = true; $('#book').innerHTML = ''; draw(); }

  function drawBook() {
    const el = $('#book');
    const b = Books.find(cfg, bookKey);
    if (!b) { closeBook(); return; }
    const list = ordered(b);
    const sort = localStorage.getItem(sortKey(b)) || defSort(b);
    const unrOnly = localStorage.getItem('unr:' + b.key) === '1';
    const cont = continueTarget(list);
    const canFollow = b.kind === 'news' || b.kind === 'wiki';
    const canUpdate = canFollow && b.followed;
    let h = `<div class="bkbar" id="bkbar"><button class="rb" data-bk="back" aria-label="返回">${IC.back}</button><div class="ttl">${esc(b.name)}</div>`
      + (canUpdate ? `<button class="rb ${updating ? 'spin' : ''}" data-bk="update" aria-label="更新這本">${IC.refresh}</button>` : '')
      + `<button class="rb" data-bk="filter" aria-label="篩選">${IC.filter}</button><button class="rb" data-bk="more" aria-label="更多">${IC.more}</button></div>`;
    h += `<div class="bkhero" style="--cv:${b.cv}"><div class="bkinfo">${Books.coverHtml(b)}<div><h2>${esc(b.name)}</h2>`
      + `<div class="ln"><i>${IC.person}</i>${esc(b.author)}</div><div class="ln"><i>${IC.clock}</i>${esc(b.status)}</div></div></div>`
      + '<div class="bkacts">'
      + (canFollow ? `<button class="${b.followed ? 'on' : ''}" data-bk="follow"><i>${b.followed ? IC.heartf : IC.heart}</i>${b.followed ? '在書櫃中' : '加到書櫃'}</button>` : '')
      + `<button data-bk="allread"><i>${IC.done}</i>全部已讀</button>`
      + `<button class="${unrOnly ? 'on' : ''}" data-bk="unread"><i>${IC.eye}</i>只看沒看的</button>`
      + (canUpdate ? `<button data-bk="update"><i>${IC.download}</i>抓新的</button>` : '')
      + '</div></div>';
    h += `<div class="bkdesc" id="bkdesc">${esc(b.desc)}</div><button class="moretg" data-bk="desc" aria-label="展開">${IC.chevd}</button>`;
    if (b.tags && b.tags.length) h += '<div class="tags">' + b.tags.map(t => `<span>${esc(t)}</span>`).join('') + '</div>';
    if (updating && (updWhat === 'all' || updWhat.endsWith(':' + b.name))) h += `<div style="padding:12px 16px 0">${statusBox()}</div>`;
    h += `<div class="chhead"><b>共 ${b.items.length} 則${unrOnly ? `（顯示 ${list.length} 則沒看的）` : ''}</b><button data-bk="sort"><i>${IC.sort}</i>${SORTS[sort]}</button></div>`;
    // 第 13 項：每類先顯示最重要的 8 則，其他按「更多」
    const limit = b.kind === 'fav' || b.kind === 'rt' || b.kind === 'wiki' || moreOpen.has(b.key) ? list.length : Books.SHOW_TOP;
    const hidden = Math.max(0, list.length - limit);
    if (!list.length) {
      h += `<div class="empty" style="padding:30px 20px">${b.items.length ? '都看完了' : canUpdate ? '還沒有內容，按「抓新的」現在抓。' : '沒有內容'}</div>`;
    } else {
      h += '<div class="chs">' + list.slice(0, limit).map((it, k) => {
        const reading = it.readAt && !it.read && it.pages > 1;
        const when = b.kind === 'rt' ? hm(it.pub || it.fetched) : fmtDay(it.day) === '今天' || fmtDay(it.day) === '昨天' ? fmtDay(it.day) : md(new Date(it.day + 'T00:00:00'));
        const t2 = [b.kind === 'fav' || b.kind === 'kw' || b.kind === 'rt' || b.kind === 'local' ? it.cat : '', when, it.source].filter(Boolean).join(' · ');
        const badge = (Books.hasTag(it, 'alert') ? '<span class="tg red">特報</span>' : Books.hasTag(it, 'flash') ? '<span class="tg red">快訊</span>' : '')
          + (it.thread ? '<span class="tg">🧵 事件串</span>' : '');
        return `<button class="ch ${it.read ? 'read' : ''}" data-ch="${k}"><div class="tx"><div class="t1">${badge}${esc(it.title)}</div>`
          + `<div class="t2">${esc(t2)}${reading ? ` · <em>第 ${it.page + 1} / ${it.pages} 頁</em>` : ''}${it.full ? '' : it.lazy ? ' · 點開才抓全文' : ' · 只有前言'}</div></div>`
          + `<span class="dl ${it.full ? 'ok' : ''}" data-dl="${it.id}" aria-label="${it.full ? '已經存在手機' : '抓全文'}">${it.full ? IC.done : IC.download}</span></button>`;
      }).join('') + '</div>';
      if (hidden) h += `<button class="btn wide gray morebtn" data-bk="more8">更多（還有 ${hidden} 則）</button>`;
    }
    h += '<div class="bkpad"></div>';
    if (cont) h += `<button class="fab" data-bk="cont"><i>${IC.play}</i>${cont.label}</button>`;
    el.innerHTML = h;
    el.onscroll = () => $('#bkbar').classList.toggle('solid', el.scrollTop > 120);
    el.onscroll();
  }

  async function bookAction(act, target) {
    const b = Books.find(cfg, bookKey);
    if (!b) return;
    const list = ordered(b);
    if (act === 'back') { closeBook(); return; }
    if (act === 'desc') { $('#bkdesc').classList.toggle('open'); target.classList.toggle('open'); return; }
    if (act === 'cont') { const c = continueTarget(list); if (c) openList(list, c.i, c.page, b.name); return; }
    if (act === 'sort') {
      const order = defSort(b) === 'imp' ? ['imp', 'new', 'old'] : ['new', 'old'];
      const cur = localStorage.getItem(sortKey(b)) || defSort(b);
      localStorage.setItem(sortKey(b), order[(order.indexOf(cur) + 1) % order.length]);
      drawBook();
      return;
    }
    if (act === 'more8') { moreOpen.add(b.key); drawBook(); return; }
    if (act === 'unread') { localStorage.setItem('unr:' + b.key, localStorage.getItem('unr:' + b.key) === '1' ? '0' : '1'); drawBook(); return; }
    if (act === 'filter') {
      sheet('目錄', `<button class="ir" data-o="sort"><span class="tx">換排法（現在：${SORTS[localStorage.getItem(sortKey(b)) || defSort(b)]}）</span></button>`
        + `<button class="ir" data-o="unread"><span class="tx">${localStorage.getItem('unr:' + b.key) === '1' ? '顯示全部' : '只看沒看的'}</span></button>`, el => {
        const o = el.closest('[data-o]');
        if (!o) return false;
        bookAction(o.dataset.o);
        return true;
      });
      return;
    }
    if (act === 'allread') {
      if (!b.items.length) return;
      Native.markAll(b.items.map(x => x.id), true);
      toast(`「${b.name}」全部標成已讀`);
      drawBook();
      return;
    }
    if (act === 'more') {
      sheet(b.name, `<button class="ir" data-o="allread"><span class="tx">全部標成已讀</span></button>`
        + `<button class="ir" data-o="allunread"><span class="tx">全部標成沒看</span></button>`
        + ((b.kind === 'news' || b.kind === 'wiki') && b.followed ? `<button class="ir" data-o="update"><span class="tx">現在抓這本的新文章</span></button>` : '')
        + `<button class="ir blue" data-o="set"><span class="tx">到設定改類別、主題和關鍵字</span></button>`, el => {
        const o = el.closest('[data-o]');
        if (!o) return false;
        if (o.dataset.o === 'allunread') { Native.markAll(b.items.map(x => x.id), false); toast('全部標成沒看'); drawBook(); }
        else if (o.dataset.o === 'set') { closeBook(); show('set'); }
        else bookAction(o.dataset.o);
        return true;
      });
      return;
    }
    if (act === 'update') {
      if (b.kind === 'news') update('cat:' + b.name);
      else if (b.kind === 'wiki') update('topic:' + b.name);
      return;
    }
    if (act === 'follow') {
      const field = b.kind === 'wiki' ? ((cfg.wikiTopics || []).includes(b.name) || ['科學', '歷史', '天文', '生物', '地理', '醫學', '藝術', '科技', '人物', '台灣', '食物', '隨機'].includes(b.name) ? 'wikiTopics' : 'wikiCustom') : 'newsCats';
      const cur = (cfg[field] || []).slice();
      if (b.followed) {
        const others = b.kind === 'wiki' ? (cfg.wikiTopics || []).length + (cfg.wikiCustom || []).length : cur.length;
        if (others <= 1) { toast('至少要留一本'); return; }
        sheet(`不再追蹤「${b.name}」？`, `<button class="ir danger" data-y="1"><span class="tx">不再追蹤（已經抓的文章留到期滿）</span></button><button class="ir blue" data-y="0"><span class="tx">不要</span></button>`, el => {
          const y = el.closest('[data-y]');
          if (!y) return false;
          if (y.dataset.y === '1') { saveCfg({ [field]: cur.filter(x => x !== b.name) }); toast(`以後不會再抓「${b.name}」`); drawBook(); }
          return true;
        });
      } else {
        cur.push(b.name);
        saveCfg({ [field]: cur });
        toast(`「${b.name}」加回書櫃，每天會抓`);
        drawBook();
      }
    }
  }

  $('#book').addEventListener('click', e => {
    const dl = e.target.closest('[data-dl]');
    if (dl) { e.stopPropagation(); refetch(dl.dataset.dl); return; }
    const a = e.target.closest('[data-bk]');
    if (a) { bookAction(a.dataset.bk, a); return; }
    const c = e.target.closest('[data-ch]');
    if (c && !longFired) {
      const b = Books.find(cfg, bookKey);
      const list = ordered(b);
      openList(list, +c.dataset.ch, -1, b.name);
    }
  });

  async function refetch(id) {
    toast('正在重新抓這一篇…');
    const a = await Native.refetch(id);
    toast(a && a.full ? '抓到全文了，存在手機裡' : '還是只拿得到前言（可能要付費或網站擋住）');
    if (bookKey) drawBook(); else draw();
  }

  // 長按一章：標已讀、收藏、重抓、刪除
  let pressT = 0, longFired = false;
  document.addEventListener('pointerdown', e => {
    const c = e.target.closest('#book [data-ch], #v-updates [data-uid], #v-history [data-hid]');
    longFired = false;
    if (!c) return;
    pressT = setTimeout(() => { pressT = 0; longFired = true; chapterMenu(c); }, 550);
  });
  const noPress = () => { if (pressT) clearTimeout(pressT); pressT = 0; };
  document.addEventListener('pointerup', noPress);
  document.addEventListener('pointercancel', noPress);
  document.addEventListener('scroll', noPress, true);
  document.addEventListener('contextmenu', e => e.preventDefault());

  function itemFromEl(c) {
    if (c.dataset.ch != null) { const b = Books.find(cfg, bookKey); return ordered(b)[+c.dataset.ch]; }
    const id = c.dataset.uid || c.dataset.hid;
    return Native.list('all', 60).concat(Native.list('fav')).find(x => x.id === id);
  }

  function chapterMenu(c) {
    const it = itemFromEl(c);
    if (!it) return;
    sheet(it.title.length > 26 ? it.title.slice(0, 25) + '…' : it.title,
      `<button class="ir" data-m="read"><span class="tx">${it.read ? '標成沒看' : '標成已讀'}</span></button>`
      + `<button class="ir" data-m="fav"><span class="tx">${it.fav ? '取消收藏' : '加到收藏（不會被自動刪掉）'}</span></button>`
      + `<button class="ir" data-m="refetch"><span class="tx">重新抓這一篇</span></button>`
      + (it.readAt ? `<button class="ir" data-m="unhist"><span class="tx">從紀錄拿掉</span></button>` : '')
      + `<button class="ir danger" data-m="del"><span class="tx">刪掉這一篇</span></button>`, el => {
      const m = el.closest('[data-m]');
      if (!m) return false;
      const k = m.dataset.m;
      if (k === 'read') Native.markAll([it.id], !it.read);
      if (k === 'fav') { Native.setFlag(it.id, 'fav', !it.fav); toast(it.fav ? '取消收藏了' : '加到收藏了'); }
      if (k === 'refetch') { closeSheet(); refetch(it.id); return true; }
      if (k === 'unhist') Native.clearHistory(it.id);
      if (k === 'del') { Native.deleteItem(it.id); toast('刪掉了'); }
      if (bookKey) drawBook(); else draw();
      return true;
    });
  }

  // ---------- 更新 ----------
  const bookName = it => it.kind === 'wiki' ? '知識 · ' + it.cat : it.cat;
  function drawUpdates() {
    const list = Native.list('all', (cfg.keepDays || 7) + 1);
    let h = '<div class="wrap">' + ptr() + head('更新', '每天早上自動抓的新文章', btn('refresh', 'refresh', '更新', updating ? 'spin' : '')) + statusBox();
    if (!list.length) {
      h += `<div class="empty"><i>${IC.updates}</i>還沒有文章。<br>每天早上 ${esc(cfg.time || '06:00')} 前後會自動抓，也可以現在抓。<br><button class="btn" data-act="refresh">現在抓</button></div>`;
    } else {
      const groups = [];
      for (const it of list) {
        let g = groups[groups.length - 1];
        if (!g || g.day !== it.day) { g = { day: it.day, items: [] }; groups.push(g); }
        g.items.push(it);
      }
      for (const g of groups) {
        const un = g.items.filter(x => !x.read).length;
        h += `<div class="daylbl">${esc(fmtDay(g.day))}<span class="badge" style="margin-left:8px">${g.items.length} 篇${un ? '，' + un + ' 篇沒看' : ''}</span></div>`;
        h += `<button class="btn wide startbtn" data-start="${g.day}" style="margin-bottom:10px"><i>${IC.book}</i>從第一篇開始翻</button>`;
        h += '<div class="rows">' + g.items.map(it => `<button class="urow ${it.read ? 'read' : ''}" data-uid="${it.id}">`
          + `<div class="cover sm" ${thumbStyle(it)}>${okSrc(it.thumb) ? '' : `<i class="gl">${it.kind === 'wiki' ? IC.bulb : IC.news}</i>`}</div>`
          + `<div class="tx"><div class="t0">${esc(bookName(it))} · ${esc(it.source)}</div><div class="t1">${esc(it.title)}</div>`
          + `<div class="t2">${esc(it.kind === 'wiki' ? '維基百科' : ago(it.pub))}${it.full ? '' : ' · 只有前言'}${it.read ? ' · 讀過' : ''}</div></div>`
          + `<span class="side" data-dl="${it.id}" style="color:${it.full ? 'var(--green)' : 'var(--sec)'}">${it.full ? IC.done : IC.download}</span></button>`).join('') + '</div>';
      }
    }
    $('#v-updates').innerHTML = h + '</div>';
  }

  // ---------- 紀錄 ----------
  function drawHistory() {
    const list = Native.list('history');
    let h = '<div class="wrap">' + head('紀錄', '最近讀過的文章', list.length ? btn('clearhist', 'trash', '清除紀錄') : '');
    if (!list.length) {
      h += `<div class="empty"><i>${IC.history}</i>還沒有閱讀紀錄。<br>讀過的文章會照時間排在這裡，點一下接著上次那頁看。</div>`;
    } else {
      let last = '';
      let open = false;
      for (const it of list) {
        const d = dayOf(it.readAt);
        if (d !== last) { if (open) h += '</div>'; h += `<div class="daylbl">${esc(fmtDay(d))}</div><div class="rows">`; last = d; open = true; }
        const pct = it.pages ? Math.round((it.read ? 1 : (it.page + 1) / it.pages) * 100) : 0;
        h += `<button class="urow" data-hid="${it.id}"><div class="cover sm" ${thumbStyle(it)}>${okSrc(it.thumb) ? '' : `<i class="gl">${it.kind === 'wiki' ? IC.bulb : IC.news}</i>`}</div>`
          + `<div class="tx"><div class="t0">${esc(bookName(it))}</div><div class="t1">${esc(it.title)}</div>`
          + `<div class="t2">${it.read ? '讀完了' : `讀到第 ${it.page + 1} / ${it.pages || 1} 頁`} · ${hm(it.readAt)}</div><div class="prog"><i style="width:${pct}%"></i></div></div>`
          + `<span class="side" data-unhist="${it.id}" aria-label="從紀錄拿掉">${IC.trash}</span></button>`;
      }
      if (open) h += '</div>';
    }
    $('#v-history').innerHTML = h + '</div>';
  }

  function draw() {
    cfg = Native.config();
    Books.invalidate();
    if (tab === 'shelf') drawShelf();
    else if (tab === 'old') drawOld();
    else if (tab === 'updates') drawUpdates();
    else if (tab === 'history') drawHistory();
    else Settings.draw($('#v-set'));
    const v = $('#v-' + tab), sm = v.querySelector('.navsm');
    if (sm) { v.onscroll = () => sm.classList.toggle('on', v.scrollTop > 46); v.onscroll(); }
    if (bookKey && !$('#book').hidden) drawBook();
  }

  // ---------- 打開閱讀器 ----------
  function openList(list, i, page, label) {
    if (!list.length || i < 0) return;
    const bk = bookKey;
    Reader.open(list, i, page, () => { Books.invalidate(); draw(); }, label, it => Books.countRead(it, bk));
  }

  document.addEventListener('click', e => {
    if (!$('#reader').hidden || !$('#sheet').hidden && e.target.closest('#sheet')) return;
    if (longFired) { longFired = false; return; }
    const inViews = e.target.closest('#views');
    if (!inViews) return;
    let el;
    if ((el = e.target.closest('[data-book]'))) { if (!dragJustEnded) openBook(el.dataset.book); return; }
    if ((el = e.target.closest('[data-unhist]'))) { Native.clearHistory(el.dataset.unhist); drawHistory(); return; }
    if ((el = e.target.closest('#v-updates [data-dl]'))) { refetch(el.dataset.dl); return; }
    if ((el = e.target.closest('[data-uid]'))) {
      const day = Native.list('all', (cfg.keepDays || 7) + 1).filter(x => x.day === (Native.list('all', 60).find(y => y.id === el.dataset.uid) || {}).day);
      openList(day, day.findIndex(x => x.id === el.dataset.uid), -1, fmtDay(day.length ? day[0].day : '') + '的文章');
      return;
    }
    if ((el = e.target.closest('[data-start]'))) {
      const day = Native.list('all', (cfg.keepDays || 7) + 1).filter(x => x.day === el.dataset.start);
      openList(day, 0, 0, fmtDay(el.dataset.start) + '的文章');
      return;
    }
    if ((el = e.target.closest('[data-hid]'))) {
      // 接著上次那頁；前後是同一本書的其他章
      const it = Native.list('history').find(x => x.id === el.dataset.hid);
      if (!it) return;
      const b = Books.find(cfg, Books.keyOf(it));
      const list = b ? ordered(Object.assign({}, b, { key: b.key })) : [it];
      let i = list.findIndex(x => x.id === it.id);
      if (i < 0) { list.unshift(it); i = 0; }
      openList(list, i, it.read ? 0 : -1, b ? b.name : '紀錄');
      return;
    }
    if ((el = e.target.closest('[data-act]'))) {
      const a = el.dataset.act;
      if (a === 'refresh') update('all');
      if (a === 'refetchDaily') update('daily');
      if (a === 'search') search();
      if (a === 'filter') shelfFilter();
      if (a === 'clearhist') {
        sheet('清除閱讀紀錄？', '<button class="ir danger" data-y="1"><span class="tx">清除（讀過的標記會留著）</span></button><button class="ir blue" data-y="0"><span class="tx">不要</span></button>', x => {
          const y = x.closest('[data-y]');
          if (!y) return false;
          if (y.dataset.y === '1') { Native.clearHistory(''); drawHistory(); }
          return true;
        });
      }
    }
  });

  // ---------- 下拉更新 ----------
  let pull = null;
  document.addEventListener('touchstart', e => {
    const v = e.target.closest('#v-shelf, #v-updates');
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
    if (pull.d > 110) update('all');
    pull = null;
  });

  // ---------- 更新 ----------
  async function update(what) {
    if (updating || Native.updating()) { toast('已經在更新了'); return; }
    updating = true;
    updWhat = what;
    prog = { stage: '', done: 0, total: 0 };
    draw();
    const r = await Native.update(what);
    updating = false;
    done(r);
  }
  function done(r) {
    Books.invalidate();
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
    for (const box of document.querySelectorAll('#views .status, #book .status')) box.outerHTML = statusBox();
  };
  window.onUpdateDone = r => { if (!updating && r && (r.ok || r.added)) { Books.invalidate(); if (!Reader.isOpen() && !Digest.isOpen()) draw(); } };
  window.appResume = () => { cfg = Native.config(); theme(); if (Reader.isOpen() || Digest.isOpen()) return; draw(); autoUpdate(); };
  window.appBack = () => {
    if (!$('#sheet').hidden) { closeSheet(); return true; }
    if (Reader.back()) return true;
    if (Digest.back()) return true;
    if (bookKey) { closeBook(); return true; }
    if (tab !== 'shelf') { show('shelf'); return true; }
    return false;
  };

  /** 打開 App 時，過了每天的更新時間、今天卻還沒有內容（例如背景被系統擋掉），就自動抓。 */
  function autoUpdate() {
    if (!cfg.autoUpdate || updating || Native.updating() || !Native.real) return;
    const today = Native.today();
    if (Native.list('all', 1).some(x => x.day === today)) return;
    const [hh, mm] = (cfg.time || '06:00').split(':').map(Number);
    const n = new Date();
    if (n.getHours() * 60 + n.getMinutes() >= hh * 60 + mm - 10) update('daily');
  }

  // ---------- 第 11 項：通知點進來 ----------
  window.openFromNotif = async o => {
    if (!o) return;
    closeSheet();
    if (o.digest) {
      const d = Native.list('digest').find(x => x.day === o.digest) || Native.list('digest')[0];
      if (d) { if (Reader.isOpen()) Reader.close(); Digest.open(d.id); }
      return;
    }
    if (o.refetchDaily) { show('shelf'); update('daily'); return; }
    if (o.open) {
      const it = Native.item(o.open);
      if (!it) { toast('這篇已經刪掉了'); return; }
      if (Digest.isOpen()) Digest.close();
      if (Reader.isOpen()) Reader.close();
      const row = Native.list('all', 2).find(x => x.id === o.open) || it;
      // 前後是同一天的即時新聞
      const day = Native.list('all', 2).filter(x => x.day === row.day && Books.hasTag(x, 'rt')).sort((a, b) => (b.fetched || 0) - (a.fetched || 0));
      const list = day.some(x => x.id === row.id) ? day : [row];
      openList(list, list.findIndex(x => x.id === row.id), 0, '⚡ 即時');
    }
  };

  // ---------- 第 4 項：書櫃長按拖曳固定順序 ----------
  let drag = null, dragJustEnded = false;
  document.addEventListener('pointerdown', e => {
    const bk = e.target.closest('.shelf .bk:not(.fixed)');
    if (!bk || drag) return;
    const t = setTimeout(() => {
      drag = { el: bk, id: e.pointerId, x0: e.clientX, y0: e.clientY };
      bk.classList.add('dragging');
      pull = null;
      if (navigator.vibrate) try { navigator.vibrate(20); } catch (_) { }
    }, 450);
    const cancel = ev => {
      if (!drag && (ev.type !== 'pointermove' || Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 10)) { clearTimeout(t); off(); }
    };
    const off = () => { document.removeEventListener('pointermove', cancel); document.removeEventListener('pointerup', cancel); document.removeEventListener('pointercancel', cancel); };
    document.addEventListener('pointermove', cancel);
    document.addEventListener('pointerup', cancel);
    document.addEventListener('pointercancel', cancel);
  });
  document.addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { passive: false });
  document.addEventListener('pointermove', e => {
    if (!drag) return;
    drag.el.style.transform = `translate(${e.clientX - drag.x0}px, ${e.clientY - drag.y0}px) scale(1.06)`;
    drag.el.style.pointerEvents = 'none';
    const over = document.elementFromPoint(e.clientX, e.clientY);
    const tgt = over && over.closest('.shelf .bk:not(.fixed)');
    drag.el.style.pointerEvents = '';
    if (tgt && tgt !== drag.el && tgt.parentElement === drag.el.parentElement) {   // 只能在同一區裡拖
      const grid = drag.el.parentElement, kids = [...grid.children];
      const a = kids.indexOf(drag.el), b = kids.indexOf(tgt);
      const r0 = drag.el.getBoundingClientRect();
      if (a < b) grid.insertBefore(drag.el, tgt.nextSibling); else grid.insertBefore(drag.el, tgt);
      const r1 = drag.el.getBoundingClientRect();
      drag.x0 += r1.left - r0.left; drag.y0 += r1.top - r0.top;
      drag.el.style.transform = `translate(${e.clientX - drag.x0}px, ${e.clientY - drag.y0}px) scale(1.06)`;
    }
  });
  const endDrag = () => {
    if (!drag) return;
    drag.el.classList.remove('dragging');
    drag.el.style.transform = '';
    const keys = [...document.querySelectorAll('#shelfgrid .bk:not(.fixed), #shelfgrid2 .bk:not(.fixed)')].map(x => x.dataset.book);
    Books.setPins(keys);
    drag = null;
    dragJustEnded = true;
    setTimeout(() => { dragJustEnded = false; }, 400);
    toast('順序固定了（篩選裡可以取消）');
  };
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);

  theme();
  tabbar();
  show(TABS.some(t => t[0] === tab) ? tab : 'shelf');
  setTimeout(autoUpdate, 600);
  // 第一次打開：問一次通知權限（早上抓好時通知你）
  if (cfg.notify !== false && !localStorage.getItem('askedNotif') && Native.notifState() !== 'granted') {
    localStorage.setItem('askedNotif', '1');
    setTimeout(() => Native.askNotif(), 1500);
  }
  if (window.__pendingOpen) setTimeout(() => window.openFromNotif(window.__pendingOpen), 400);
  return { cfg: () => cfg, saveCfg, toast, sheet, draw, update, theme, esc, openList, fmtDay };
})();
