/* 主畫面：自選、大盤、持股、行事曆、更多 五個分頁。Fold8 打開時左邊清單、右邊個股。 */
const App = (() => {
  const { $, $$, esc, px, chg, pct, cls, arrow, int, big, S, save, isTw } = U;
  const TABS = [['watch', '自選', 'list'], ['market', '大盤', 'market'], ['hold', '持股', 'bag'], ['cal', '行事曆', 'cal'], ['more', '更多', 'more']];
  let tab = localStorage.getItem('tab') || 'watch';
  let sel = null;

  function applyLook() {
    const t = S.settings.theme === 'auto' ? (Native.night() ? 'dark' : 'light') : S.settings.theme;
    document.documentElement.dataset.theme = t;
    document.documentElement.dataset.updown = S.settings.updown === 'green' ? 'green' : 'red';
    Native.bars(t === 'dark');
  }
  window.appTheme = applyLook;
  window.setInsets = (t, r, b, l) => {
    const s = document.documentElement.style;
    s.setProperty('--st', t + 'px'); s.setProperty('--sr', r + 'px'); s.setProperty('--sb', b + 'px'); s.setProperty('--sl', l + 'px');
  };
  window.appBack = () => {
    if (U.sheetOpen()) { U.closeSheet(); return true; }
    if (U.top()) { U.pop(); return true; }
    if (tab !== 'watch') { show('watch'); return true; }
    return false;
  };
  window.openFromNative = o => {
    if (!o) return;
    if (o.code) Detail.open(o.code);
    else if (o.page === 'cal') show('cal');
  };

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
    localStorage.setItem('tab', t);
    while (U.top()) U.pop();
    TABS.forEach(([k]) => { $('#v-' + k).hidden = k !== t; });
    tabbar();
    Live.stop('market'); Live.stop('hold');
    ({ watch: Watch.draw, market: Market.enter, hold: Hold.enter, cal: Cal.enter, more: MoreTab.draw })[t]();
  }
  function markSel(code) {
    sel = code;
    $$('.qrow[data-code]').forEach(r => r.classList.toggle('sel', U.wide() && r.dataset.code === code));
  }
  const bigHead = (title, sub, btns) => `<div class="big"><div><div class="sub">${sub || ''}</div><h1>${esc(title)}</h1></div><div style="display:flex;gap:8px">${btns || ''}</div></div>`;
  const qName = c => Detail.nameOf(c) || Detail.label(c);

  // ════════════ 自選股 ════════════
  const Watch = (() => {
    let filter = localStorage.getItem('wf') || 'all', edit = false, showPct = localStorage.getItem('wpct') !== '0';
    const prevPx = {};
    const el = () => $('#v-watch');
    function rowHtml(c, i, n) {
      const q = D.Q[c];
      const nm = qName(c);
      if (edit) return `<div class="qrow" data-code="${esc(c)}"><span class="nm"><b>${esc(nm || c)}</b><small>${esc(c)}</small></span>
        <span class="acts"><button data-mv="${i}|-1" aria-label="往上移"${i ? '' : ' disabled'}>${IC.up}</button><button data-mv="${i}|1" aria-label="往下移"${i < n - 1 ? '' : ' disabled'}>${IC.down}</button><button class="del" data-rm="${esc(c)}" aria-label="拿掉">${IC.trash}</button></span></div>`;
      if (!q) return `<button class="qrow" data-code="${esc(c)}"><span class="nm"><b>${esc(nm || c)}</b><small>${esc(c)}${isTw(c) ? '' : '・美股'}</small></span><span class="px"><span class="spin"></span></span></button>`;
      const d = q.price - q.prev, p = q.prev ? d / q.prev * 100 : 0;
      const fx = !isTw(c) && S.settings.showTwd ? D.fxOld() : null;
      const fl = prevPx[c] !== undefined && prevPx[c] !== q.price ? (q.price > prevPx[c] ? ' flash-up' : ' flash-down') : '';
      prevPx[c] = q.price;
      const sub = isTw(c) ? `${c}${q.market ? '・' + q.market : ''}${q.vol ? '・' + int(q.vol) + ' 張' : ''}` : `${c}・美股${fx ? '・約 NT$' + U.comma((q.price * fx.mid).toFixed(0)) : ''}`;
      return `<button class="qrow${fl}${sel === c && U.wide() ? ' sel' : ''}" data-code="${esc(c)}"><span class="nm"><b>${esc(isTw(c) ? (q.name || nm || c) : (nm || c))}</b><small>${esc(sub)}</small></span>
        <span class="px"><b>${px(q.price, c)}</b><small class="${cls(d)}">${q.noTrade ? '未成交 ' : ''}${chg(d, c)}</small></span>
        <span class="pill bg-${cls(d)}" data-pill>${showPct ? pct(p) : chg(d, c)}</span></button>`;
    }
    function list() { return S.watch.filter(c => filter === 'all' || (filter === 'tw') === isTw(c)); }
    function draw() {
      const L = list();
      const tw = S.watch.filter(isTw).length, us = S.watch.length - tw;
      el().innerHTML = `<div class="wrap">${bigHead('自選股', '', `<button class="roundbtn" data-ed aria-label="編輯">${edit ? IC.x : IC.edit}</button><button class="roundbtn" data-add aria-label="加自選股">${IC.plus}</button>`)}
        <div class="toprow"><div class="seg">${[['all', `全部 ${S.watch.length}`], ['tw', `台股 ${tw}`], ['us', `美股 ${us}`]].map(([k, n]) => `<button data-f="${k}" class="${k === filter ? 'on' : ''}">${n}</button>`).join('')}</div></div>
        ${!localStorage.getItem('intro') ? `<div class="intro"><b>要沿用生活助手的自選股嗎？</b><br>兩個 App 不能互相讀資料。到生活助手看自選股的代號，在這裡一次貼上就好（下面先放了幾支範例）。<div class="btns"><button class="btn" data-imp>貼上代號</button><button class="btn gray" data-intro>先不用</button></div></div>` : ''}
        ${L.length ? `<div class="grp" data-list>${L.map((c, i) => rowHtml(c, S.watch.indexOf(c), S.watch.length)).join('')}</div>` : `<div class="empty"><i>${IC.list}</i>還沒有${filter === 'tw' ? '台股' : filter === 'us' ? '美股' : ''}自選股<br><button class="btn" data-add>＋ 加股票</button><br><button class="btn gray" data-imp style="margin-top:10px">貼上代號（從生活助手抄過來）</button></div>`}
        <div class="liveline" data-live>${Live.line(L)}</div>
        ${edit ? `<div class="grp" style="margin-top:14px"><button class="ir blue" data-imp><span class="tx">貼上自選股代號</span></button><button class="ir blue" data-exp><span class="tx">複製自選股代號（貼到生活助手）</span></button></div>` : ''}
        <div class="disc">漲${S.settings.updown === 'green' ? '綠跌紅' : '紅跌綠'}・點右邊的漲跌可以切換 % 和元・點一支看走勢、法人、新聞</div></div>`;
      bind();
    }
    function bind() {
      const v = el();
      v.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; localStorage.setItem('wf', filter); draw(); });
      v.querySelectorAll('[data-add]').forEach(b => b.onclick = addSheet);
      v.querySelectorAll('[data-imp]').forEach(b => b.onclick = () => More.importWatch(() => { localStorage.setItem('intro', '1'); draw(); }));
      const it = v.querySelector('[data-intro]'); if (it) it.onclick = () => { localStorage.setItem('intro', '1'); draw(); };
      const ex = v.querySelector('[data-exp]'); if (ex) ex.onclick = More.exportWatch;
      v.querySelector('[data-ed]').onclick = () => { edit = !edit; draw(); };
      v.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const [i, d] = b.dataset.mv.split('|').map(Number); const a = S.watch; if (a[i + d] === undefined) return; [a[i], a[i + d]] = [a[i + d], a[i]]; save('watch'); draw(); });
      v.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { S.watch = S.watch.filter(c => c !== b.dataset.rm); save('watch'); U.toast('已拿掉 ' + b.dataset.rm); draw(); });
      v.querySelectorAll('button.qrow[data-code]').forEach(b => b.onclick = e => {
        if (e.target.closest('[data-pill]')) { showPct = !showPct; localStorage.setItem('wpct', showPct ? '1' : '0'); draw(); return; }
        Detail.open(b.dataset.code, { from: '自選' });
      });
    }
    function update() { if (tab === 'watch' && !edit) draw(); }
    function addSheet() {
      const card = U.sheet('加自選股', `<div class="addrow" style="padding:0 0 10px"><input class="inp" data-q type="search" placeholder="代號或名稱：2330、台積電、AAPL" enterkeyhint="search" autocomplete="off"></div><div data-res></div>`);
      const inp = card.querySelector('[data-q]'), res = card.querySelector('[data-res]');
      function drawRes() {
        const q = inp.value.trim();
        const list = q ? D.search(q) : D.POPULAR_TW.slice(0, 14).concat(Object.entries(D.US_ZH).slice(0, 10));
        res.innerHTML = `${q ? '' : '<div class="gh" style="padding-top:4px">熱門</div>'}<div class="grp">${list.map(([c, n]) => `<button class="ir" data-c="${esc(c)}"><span class="tx">${esc(c)}　${esc(n || (U.isTw(c) ? '' : '美股代號'))}<small>${U.isTw(c) ? '台股' : '美股'}</small></span><span class="val">${S.watch.includes(c) ? '✓ 已加' : '＋'}</span></button>`).join('') || '<div class="ir"><span class="tx muted">找不到，可以直接打代號（台股 4～6 碼數字、美股英文代號）</span></div>'}</div>`;
        res.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
          const c = b.dataset.c;
          if (S.watch.includes(c)) { S.watch = S.watch.filter(x => x !== c); U.toast('已拿掉 ' + c); }
          else { S.watch.push(c); U.toast('已加入 ' + c); }
          save('watch'); drawRes(); draw(); Live.kick();
        });
      }
      inp.oninput = drawRes;
      drawRes();
      setTimeout(() => inp.focus(), 250);
      if (!U.cache.get('alltw', null)) D.allTw().then(() => { if (U.sheetOpen()) drawRes(); }, () => {});   // 載入全部台股名稱，才找得到名稱
    }
    Live.want('watch', () => (tab === 'watch' || U.wide() ? S.watch : []), update);
    return { draw, update };
  })();

  // ════════════ 大盤：指數＋類股熱力圖 ════════════
  const Market = (() => {
    let idx = null, idxErr = null, heat = null, heatErr = null, mode = localStorage.getItem('hm') || 'tw', sector = null, members = null, memErr = null, lastHeat = 0;
    const el = () => $('#v-market');
    const IDX = ['t00', 'o00', '^DJI', '^GSPC', '^IXIC', '^SOX'];
    function draw() {
      const fx = D.fxOld();
      const cards = IDX.map(c => {
        const q = idx && idx[c];
        if (!q) return `<button data-ix="${c}"><small>${esc(Detail.label(c))}</small><b>${idx || idxErr ? '—' : '<span class="spin"></span>'}</b></button>`;
        const d = q.price - q.prev;
        return `<button data-ix="${c}"><small>${esc(q.name)}</small><b class="${cls(d)}">${U.comma(q.price.toFixed(2))}</b><span class="${cls(d)}">${arrow(d)} ${U.comma(Math.abs(d).toFixed(2))}　${pct(q.prev ? d / q.prev * 100 : 0)}</span></button>`;
      }).join('') + `<button data-fx><small>美元／台幣（臺銀即期）</small><b>${fx ? fx.mid.toFixed(3) : '—'}</b><span class="muted">${fx ? `買 ${fx.buy}・賣 ${fx.sell}` : ''}</span></button>`;
      let hm;
      if (heatErr) hm = U.errBox(heatErr, 'heat');
      else if (!heat) hm = '<div class="heat"></div>';
      else hm = heatHtml(sector ? members : heat.sectors, !!sector);
      el().innerHTML = `<div class="wrap">${bigHead('大盤', '', `<button class="roundbtn" data-rf aria-label="重新整理">${IC.refresh}</button>`)}
        <div class="idx">${cards}</div>${idxErr ? U.errBox(idxErr, 'idx') : ''}
        <div class="sec-h"><b>${sector ? esc(sector.name) + (mode === 'tw' ? '類股' : '') : '類股熱力圖'}</b>${sector ? '<button data-up>‹ 全部類股</button>' : ''}</div>
        <div class="seg" style="margin-bottom:8px">${[['tw', '台股（上市）'], ['us', '美股']].map(([k, n]) => `<button data-hm="${k}" class="${k === mode ? 'on' : ''}">${n}</button>`).join('')}</div>
        ${memErr && sector ? U.errBox(memErr, 'mem') : ''}${hm}
        <div class="scale">${[-3, -2, -1, -.3, 0, .3, 1, 2, 3].map(p => `<i style="background:${CH.heatColor(p)}"></i>`).join('')}</div><div class="scalelbl"><span>−3%</span><span>0</span><span>+3%</span></div>
        <div class="src">${heatNote()}</div></div>`;
      bind();
    }
    function heatNote() {
      if (!heat) return '';
      if (mode === 'tw') return sector ? `方塊大小＝成交值，點一支看個股${heat.live ? '・盤中即時' : `・${esc(heat.date || '上個交易日')}收盤`}` :
        `方塊大小＝類股成交值，顏色＝漲跌幅${heat.live ? '（盤中用每類成交值最大的 6 支即時報價估算，約每分鐘更新）' : `（${esc(heat.date || '上個交易日')}收盤；開盤後換成即時估算）`}・點方塊看類股裡的個股`;
      return sector ? '每支的漲跌，點一支看個股' : '方塊大小＝大約的市值比重，顏色＝類股 ETF（XLK、XLF…）的漲跌・點方塊看裡面的大型股' + (U.usOpen() ? '' : '・美股收盤中');
    }
    function heatHtml(items, isMembers) {
      if (!items) return '<div class="heat"><div class="emptyright"><span class="spin"></span></div></div>';
      const list = items.slice(0, isMembers ? 20 : 36);
      const rects = CH.treemap(list.map(x => ({ value: Math.max(x.value, 1e-6) })), 100, 100);
      return `<div class="heat">${list.map((x, i) => {
        const r = rects[i], sz = r.w * r.h;
        return `<button class="tile${sz < 90 ? ' xs' : sz < 230 ? ' sm' : ''}" data-ti="${i}" style="left:${r.x}%;top:${r.y}%;width:${r.w}%;height:${r.h}%;background:${CH.heatColor(x.pct)}">
          <b>${esc(isMembers ? (x.name || x.code) : x.name)}</b><span>${x.pct === null || x.pct === undefined ? '' : pct(x.pct)}</span></button>`;
      }).join('')}</div>`;
    }
    function bind() {
      const v = el();
      v.querySelectorAll('[data-ix]').forEach(b => b.onclick = () => Detail.open(b.dataset.ix, { from: '大盤' }));
      v.querySelector('[data-rf]').onclick = () => { load(true); };
      v.querySelectorAll('[data-hm]').forEach(b => b.onclick = () => { mode = b.dataset.hm; localStorage.setItem('hm', mode); sector = null; heat = null; heatErr = null; draw(); loadHeat(); });
      const up = v.querySelector('[data-up]'); if (up) up.onclick = () => { sector = null; members = null; draw(); };
      v.querySelectorAll('[data-retry]').forEach(b => b.onclick = () => (b.dataset.retry === 'mem' ? openSector(sector) : load(true)));
      v.querySelectorAll('[data-ti]').forEach(b => b.onclick = () => {
        const i = +b.dataset.ti;
        if (sector) { const m = members[i]; if (m) Detail.open(m.code, { from: '大盤' }); return; }
        openSector(heat.sectors[i]);
      });
    }
    async function openSector(s) {
      sector = s; members = null; memErr = null; draw();
      try {
        if (mode === 'tw') {
          members = s.members.slice(0, 20).map(m => Object.assign({}, m));
          draw();
          if (U.twOpen()) {
            const q = await D.twQuotes(members.map(m => m.code));
            members.forEach(m => { const x = q[m.code]; if (x && x.prev) { m.pct = (x.price - x.prev) / x.prev * 100; m.close = x.price; } });
          }
        } else members = await D.heatUsMembers(s.members);
      } catch (e) { memErr = e.message; }
      if (sector === s) draw();
    }
    async function loadIdx() {
      try { idx = await D.indices(); idxErr = null; Object.assign(D.Q, idx); } catch (e) { idxErr = e.message; }
      if (tab === 'market') draw();
    }
    async function loadHeat(force) {
      lastHeat = Date.now();
      const m = mode;
      try {
        const h = m === 'tw' ? await D.heatTw(U.twOpen()) : await D.heatUs();
        if (m === mode) { heat = h; heatErr = null; if (sector && !members) sector = null; }
      } catch (e) { if (m === mode) heatErr = e.message; }
      if (tab === 'market' && !sector) draw();
    }
    function load(force) {
      loadIdx(); D.fx().then(() => tab === 'market' && draw(), () => {});
      if (force || !heat || Date.now() - lastHeat > 60e3) loadHeat(force);
    }
    function enter() { draw(); load(); clearInterval(enter.t); enter.t = setInterval(() => { if (tab !== 'market' || document.hidden) return; if (U.twOpen() || U.usOpen()) load(); }, 60e3); }
    return { enter, draw };
  })();

  // ════════════ 持股 ════════════
  const Hold = (() => {
    const el = () => $('#v-hold');
    function draw() {
      const fx = D.fxOld();
      const rate = fx ? fx.mid : null;
      let val = 0, cost = 0, today = 0, miss = 0, usNoFx = false;
      const rows = S.holdings.map(h => {
        const q = D.Q[h.code], tw = isTw(h.code), k = tw ? 1 : rate;
        if (!q) { miss++; return { h }; }
        const v = q.price * h.shares, c = h.cost * h.shares, td = (q.price - q.prev) * h.shares;
        if (k) { val += v * k; cost += c * k; today += td * k; } else usNoFx = true;
        return { h, q, v, c, pnl: v - c, td };
      });
      const pnl = val - cost;
      el().innerHTML = `<div class="wrap">${bigHead('我的持股', '', `<button class="roundbtn" data-add aria-label="加持股">${IC.plus}</button>`)}
        ${S.holdings.length ? `<div class="sum"><div class="muted small">總市值（台幣${S.holdings.some(h => !isTw(h.code)) ? '，美股用臺銀匯率換算' : ''}）</div><div class="big2">NT$ ${int(val)}</div>
          <div class="row"><span>未實現損益 <b class="${cls(pnl)}">${pnl > 0 ? '+' : ''}${int(pnl)}</b> <span class="${cls(pnl)}">${cost ? pct(pnl / cost * 100) : ''}</span></span><span>今天 <b class="${cls(today)}">${today > 0 ? '+' : ''}${int(today)}</b></span></div>
          ${miss ? `<div class="small muted" style="margin-top:6px">有 ${miss} 支還沒拿到報價，沒算進去</div>` : ''}${usNoFx ? '<div class="small muted">匯率還沒抓到，美股沒算進總數</div>' : ''}</div>
          <div class="grp" style="margin-top:12px">${rows.map(({ h, q, v, pnl: p, c, td }) => {
            const tw = isTw(h.code), nm = qName(h.code) || h.name || h.code;
            if (!q) return `<button class="qrow" data-code="${esc(h.code)}"><span class="nm"><b>${esc(nm)}</b><small>${esc(h.code)}・${int(h.shares)} 股</small></span><span class="px"><span class="spin"></span></span></button>`;
            return `<button class="qrow" data-code="${esc(h.code)}"><span class="nm"><b>${esc(nm)}</b><small>${esc(h.code)}・${int(h.shares)} 股・成本 ${px(h.cost, h.code)}</small><small>現價 ${px(q.price, h.code)}　今天 <span class="${cls(td)}">${td > 0 ? '+' : ''}${int(td)}</span></small></span>
              <span class="px"><b>${tw ? '' : '$'}${int(v)}</b><small class="${cls(p)}">${p > 0 ? '+' : ''}${int(p)}（${c ? pct(p / c * 100) : '—'}）</small>${!tw && rate ? `<small class="muted">約 NT$${int(v * rate)}</small>` : ''}</span></button>`;
          }).join('')}</div>
          <div class="disc">損益沒有扣手續費和稅（個股頁有「扣稅費入袋」）。資料只存在這支手機。${fx ? `匯率：${esc(fx.src)} ${fx.mid.toFixed(3)}（${U.ago(fx.t)}）。` : ''}</div>`
        : `<div class="empty"><i>${IC.bag}</i>還沒有持股<br>填買進價和股數，自動算損益。資料只存在這支手機。<br><button class="btn" data-add>＋ 加持股</button></div>`}</div>`;
      el().querySelectorAll('[data-add]').forEach(b => b.onclick = pickSheet);
      el().querySelectorAll('[data-code]').forEach(b => b.onclick = () => Detail.open(b.dataset.code, { from: '持股' }));
    }
    function pickSheet() {
      const card = U.sheet('哪一支？', `<div class="addrow" style="padding:0 0 10px"><input class="inp" data-q type="search" placeholder="代號或名稱" autocomplete="off"></div><div data-res></div>`);
      const inp = card.querySelector('[data-q]'), res = card.querySelector('[data-res]');
      const drawRes = () => {
        const q = inp.value.trim();
        const held = S.holdings.map(h => h.code);
        const list = q ? D.search(q) : S.watch.filter(c => !held.includes(c)).map(c => [c, qName(c)]);
        const btn = ([c, n]) => `<button class="ir" data-c="${esc(c)}"><span class="tx">${esc(c)}　${esc(n || '')}</span><i class="chev">${IC.chev}</i></button>`;
        // 工廠加（12/20）：沒打字時，已經有的持股排最上面（點了可以「買進一筆」加進去）
        res.innerHTML = q ? `<div class="grp">${list.map(btn).join('')}</div>`
          : `${held.length ? `<div class="gh" style="padding-top:4px">我的持股（點了可以再買進一筆）</div><div class="grp">${S.holdings.map(h => btn([h.code, qName(h.code) || h.name])).join('')}</div>` : ''}${list.length ? `<div class="gh" style="padding-top:4px">自選股</div><div class="grp">${list.map(btn).join('')}</div>` : ''}`;
        res.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { U.closeSheet(); setTimeout(() => Detail.holdSheet(b.dataset.c, draw), 50); });
      };
      inp.oninput = drawRes; drawRes();
    }
    function enter() {
      draw();
      Live.want('hold', () => (tab === 'hold' ? S.holdings.map(h => h.code) : []), () => tab === 'hold' && draw());
      if (S.holdings.some(h => !isTw(h.code))) D.fx().then(() => tab === 'hold' && draw(), () => {});
    }
    return { enter, draw };
  })();

  // ════════════ 行事曆 ════════════
  const Cal = (() => {
    let data = null, err = null, busy = false, seq = 0;
    const el = () => $('#v-cal');
    /** 美股財報日的狀況：放在最下面，不擋台股。 */
    function usLine() {
      const s = data && data.us;
      if (s === 'wait') return '<div class="usnote"><i class="spin"></i>美股財報日查詢中，查到會自己補上。</div>';
      if (s !== 'old' && s !== 'fail') return '';
      const t = s === 'old' ? '美股財報日有些沒查到，先列手機裡有的，日期可能變動。' : '美股財報日沒查到。';
      if (D.hasFinnhub() && /HTTP 40[13]/.test(data.usErr || '')) return '<div class="usnote">美股財報日沒查到：Finnhub 說金鑰不對，請重貼一次。<button data-fh>去設定</button></div>';
      return `<div class="usnote">${t}${D.hasFinnhub() ? '晚點再按右上角重新整理。' : 'Nasdaq 常常不回應，填 Finnhub 免費金鑰就能查。<button data-fh>去設定</button>'}</div>`;
    }
    const K = { div: ['k-div', '除權息'], earn: ['k-earn', '財報'], conf: ['k-conf', '法說會'], law: ['k-law', '期限'] };
    function draw() {
      const today = U.tw().iso;
      let inner;
      if (!data && busy) inner = '<div class="skel"></div><div class="skel"></div>';
      else if (!data && err) inner = U.errBox(err, 'cal');
      else if (data) {
        const by = {};
        for (const e of data.events) if (e.date >= today) (by[e.date] = by[e.date] || []).push(e);
        const days = Object.keys(by).sort();
        inner = (data.errs.length ? `<div class="warn">有些沒抓到：${data.errs.map(esc).join('；')}</div>` : '')
          + (days.length ? days.map(d => {
            const n = U.diffDays(d, today);
            return `<div class="calday">${U.md(d)}（${U.wdOf(d)}）${n === 0 ? '<span class="badge">今天</span>' : n === 1 ? '<span class="badge">明天</span>' : `<span class="muted small">${n} 天後</span>`}</div>
              <div class="grp">${by[d].map(e => `<button class="ir" ${e.code ? `data-code="${esc(e.code)}"` : ''}><span class="ev"><span class="k ${K[e.k] ? K[e.k][0] : 'k-law'}">${esc(e.kind)}</span><span class="tx">${e.code ? `${esc(e.code)} ${esc(e.name || '')}` : '全部上市櫃公司'}<small>${esc(e.text || '')}</small></span></span></button>`).join('')}</div>`;
          }).join('') : '<div class="empty">接下來 45 天，自選股和持股沒有除權息、財報、法說會。</div>') + usLine();
      } else inner = '';
      el().innerHTML = `<div class="wrap">${bigHead('行事曆', '自選股和持股・45 天內', `<button class="roundbtn${busy ? ' spin' : ''}" data-rf aria-label="重新整理">${IC.refresh}</button>`)}
        <div class="grp"><div class="ir"><span class="tx">前一天晚上提醒<small>${S.settings.calOn ? `每天 ${U.z(Math.floor((S.settings.calAt || 1200) / 60))}:${U.z((S.settings.calAt || 1200) % 60)} 之後通知明天的事（週五提醒到下週一）` : '已關閉'}</small></span><button class="sw${S.settings.calOn ? ' on' : ''}" data-on></button></div></div>
        ${inner}
        <div class="disc">台股：除權息（證交所、櫃買預告）、法說會（公開資訊觀測站）；「期限」是法規規定最晚公布的日子，不是每家公司的實際日期。美股財報日：${D.hasFinnhub() ? 'Finnhub' : 'Nasdaq'}。日期以公告為準，可能變動。</div></div>`;
      el().querySelector('[data-rf]').onclick = () => load(true);
      el().querySelector('[data-on]').onclick = async e => {
        U.setting('calOn', !S.settings.calOn); e.currentTarget.classList.toggle('on', S.settings.calOn);
        if (S.settings.calOn && Native.notifState() !== 'granted') await Native.askNotif();
        draw();
      };
      const fh = el().querySelector('[data-fh]'); if (fh) fh.onclick = () => More.settings();
      el().querySelectorAll('[data-code]').forEach(b => b.onclick = () => Detail.open(b.dataset.code, { from: '行事曆' }));
      el().querySelectorAll('[data-retry]').forEach(b => b.onclick = () => load(true));
    }
    async function load(force) {
      const key = D.calKey();
      if (!data) { const v = U.cache.get('calview', 7 * 864e5); if (v && v.key === key) data = v; }   // 先畫上次的，再更新
      if (data && data.key !== key) data = null;   // 自選股、持股改過
      if (busy === key) return;
      if (data && data.us !== 'wait' && !force && Date.now() - (data.at || 0) < 30 * 60e3) { draw(); return; }
      const me = ++seq;
      busy = key; err = null; draw();
      const show = d => { if (me !== seq) return; data = d; busy = false; if (tab === 'cal') draw(); };   // 台股好了就先畫，美股好了再補
      try { await D.calendar(show, force); } catch (e) { if (me === seq) err = e.message; }
      if (me === seq && busy) { busy = false; if (tab === 'cal') draw(); }
    }
    function enter() { load(); }
    return { enter, load };
  })();

  // ════════════ 更多 ════════════
  const MoreTab = (() => {
    const el = () => $('#v-more');
    function draw() {
      const nNotes = Object.values(S.notes).reduce((s, a) => s + a.length, 0);
      const it = (k, ic, c, t, sub) => `<button class="ir" data-go="${k}"><span class="ico ${c}">${IC[ic]}</span><span class="tx">${t}${sub ? `<small>${sub}</small>` : ''}</span><i class="chev">${IC.chev}</i></button>`;
      el().innerHTML = `<div class="wrap">${bigHead('更多')}
        <div class="grp">${it('scr', 'filter', 'c-indigo', '選股篩選', '殖利率、本益比、淨值比條件（台股）')}${it('al', 'bell', 'c-red', '到價提醒', S.alerts.length ? `${S.alerts.length} 個` : '還沒設')}${it('nt', 'note', 'c-orange', '看盤筆記', nNotes ? `${nNotes} 筆` : '')}</div>
        <div class="gh">自選股</div><div class="grp">${it('imp', 'plus', 'c-green', '貼上自選股代號', '從生活助手抄過來')}${it('exp', 'copy', 'c-teal', '複製自選股代號', '貼到生活助手')}${it('bk', 'bag', 'c-gray', '備份與還原', '自選股、持股、提醒、筆記')}</div>
        <div class="gh">App</div><div class="grp">${it('set', 'gear', 'c-gray', '設定', 'AI 金鑰、美股即時、更新頻率、顏色')}${it('src', 'link', 'c-blue', '資料來源')}</div>
        <div class="disc">看股票只看行情和整理資料，沒有任何下單、交易、連券商的功能。資料、AI 看法都只是參考，不是投資建議。</div></div>`;
      el().querySelectorAll('[data-go]').forEach(b => b.onclick = () => ({ scr: More.screener, al: More.alerts, nt: More.notes, imp: () => More.importWatch(Watch.draw), exp: More.exportWatch, bk: More.backup, set: More.settings, src: More.sources })[b.dataset.go]());
    }
    return { draw };
  })();

  function refreshAll() { show(tab); }
  function refreshWatch() { if (tab === 'watch') Watch.draw(); Live.kick(); }
  function refreshHold() { if (tab === 'hold') Hold.draw(); }

  // ---------- 開始 ----------
  function boot() {
    U.load();
    applyLook();
    tabbar();
    show(tab);
    Live.start();
    Live.kick(true);
    if (S.watch.some(c => !isTw(c)) || S.holdings.some(h => !isTw(h.code))) D.fx().then(() => tab === 'watch' && Watch.draw(), () => {});
    // 一天一次：更新行事曆給背景工作（前一天提醒要用）
    if (U.cache.at('calsync') < Date.now() - 20 * 3600e3) setTimeout(() => D.calendar().then(() => U.cache.set('calsync', 1), () => {}), 4000);
    if (window.__pendingOpen) { window.openFromNative(window.__pendingOpen); window.__pendingOpen = null; }
    addEventListener('resize', () => markSel(sel));
  }
  return { boot, show, markSel, applyLook, refreshAll, refreshWatch, refreshHold };
})();
App.boot();
