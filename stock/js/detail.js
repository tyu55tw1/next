/* 個股頁：報價、走勢圖（當天／日 K／週 K／月 K）、五檔、基本資料、三大法人、我的持股、到價提醒、AI 看法、新聞、看盤筆記。
   Fold8 打開時放右欄；外螢幕蓋在清單上面。 */
const Detail = (() => {
  const { esc, px, chg, pct, cls, arrow, int, big, S, save, isTw } = U;
  let cur = null;   // 正在看的那一支 {code, page}
  const nameOf = c => (D.Q[c] && D.Q[c].name) || D.names()[c] || D.US_ZH[c] || '';
  const label = c => c === 't00' ? '加權指數' : c === 'o00' ? '櫃買指數' : c.startsWith('^') ? ({ '^DJI': '道瓊工業', '^GSPC': 'S&P 500', '^IXIC': '那斯達克', '^SOX': '費城半導體' }[c] || c) : '';
  const isIdx = c => c === 't00' || c === 'o00' || c.startsWith('^');
  const lot = c => (isTw(c) ? 1000 : 1);   // 台股成交量用張

  function open(code, opts) {
    code = String(code || '').trim();
    if (!code) return;
    if (/^[a-z]/.test(code) && !/^(t00|o00)$/.test(code)) code = code.toUpperCase();
    const inWatch = () => S.watch.includes(code);
    const acts = isIdx(code) ? '' : `<button class="ib" data-bell aria-label="到價提醒">${IC.bell}</button><button class="ib" data-star aria-label="自選股"></button>`;
    const pg = U.push(nameOf(code) || label(code) || code, { right: !(opts && opts.over), acts, backLabel: (opts && opts.from) || '返回',
      onPop: () => { Live.stop('detail'); if (cur && cur.code === code) cur = null; App.markSel(null); } });
    cur = { code, pg };
    App.markSel(code);
    const st = { mode: U.cache.get('chmode', null) || 'day', chart: null, chErr: null, fund: null, inst: null, instErr: null, news: null, newsErr: null, ai: U.cache.get(aiKey(code), null), aiBusy: false, aiErr: null, div: null };
    const body = pg.body;
    const drawStar = () => {
      const b = pg.nav.querySelector('[data-star]');
      if (!b) return;
      b.innerHTML = inWatch() ? IC.star : IC.starO;
      b.classList.toggle('on', inWatch());
      b.setAttribute('aria-label', inWatch() ? '從自選股拿掉' : '加入自選股');
    };
    drawStar();
    const sb = pg.nav.querySelector('[data-star]');
    if (sb) sb.onclick = () => {
      if (inWatch()) { S.watch = S.watch.filter(c => c !== code); U.toast('已從自選股拿掉'); }
      else { S.watch.push(code); U.toast('已加入自選股'); }
      save('watch'); drawStar(); App.refreshWatch();
    };
    const bb = pg.nav.querySelector('[data-bell]');
    if (bb) bb.onclick = () => alertSheet(code, null, draw);

    function head() {
      const q = D.Q[code] || (isIdx(code) ? null : null);
      const nm = nameOf(code) || label(code);
      if (!q) return `<div class="qhead"><div class="code">${esc(code)}</div><div class="price"><b><span class="spin"></span></b></div></div>`;
      const d = q.price - q.prev, p = q.prev ? d / q.prev * 100 : 0;
      const fx = !isTw(code) && !isIdx(code) && S.settings.showTwd ? D.fxOld() : null;
      return `<div class="qhead"><div class="code">${esc(isIdx(code) ? nm : code)}${q.market ? '・' + q.market : ''}${!isTw(code) && !isIdx(code) ? '・美股' : ''}</div>
        <div class="price"><b class="${cls(d)}">${px(q.price, code)}</b><span class="${cls(d)}">${arrow(d)} ${chg(d, code)}（${pct(p)}）</span></div>
        <div class="meta">${q.noTrade ? '這一盤還沒成交，顯示最佳買價・' : ''}${fx ? `約 NT$ ${U.comma((q.price * fx.mid).toFixed(1))}・` : ''}${esc(q.src || '')}${q.time ? '・' + esc(q.time) : q.t ? '・' + U.hmOf(q.t) : ''}</div></div>
        <div class="kv">${[['開盤', px(q.open, code)], ['最高', px(q.high, code)], ['最低', px(q.low, code)], ['昨收', px(q.prev, code)],
          ['成交量', q.vol ? (isTw(code) ? int(q.vol) + '<i> 張</i>' : big(q.vol)) : '—'], isTw(code) && q.up ? ['漲停／跌停', `${px(q.up, code)}／${px(q.dn, code)}`] : ['52 週高／低', st.chart && st.chart.hi52 ? `${px(st.chart.hi52, code)}／${px(st.chart.lo52, code)}` : (q.hi52 ? `${px(q.hi52, code)}／${px(q.lo52, code)}` : '—')]]
          .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
    }
    function chartHtml() {
      const modes = [['day', '當天'], ['D', '日K'], ['W', '週K'], ['M', '月K']];
      let inner;
      if (st.chErr) inner = U.errBox(st.chErr, 'chart');
      else if (!st.chart) inner = '<div class="skel" style="height:200px"></div>';
      else inner = '<div data-svg></div>';
      return `<div class="chartbox"><div class="seg">${modes.map(([k, n]) => `<button data-mode="${k}" class="${k === st.mode ? 'on' : ''}">${n}</button>`).join('')}</div>${inner}<div class="tip" data-tip></div><div data-leg></div></div>
        ${st.chart ? `<div class="src">走勢：${esc(st.chart.src)}・按住圖左右滑可以看每一點</div>` : ''}`;
    }
    function bookHtml() {
      const q = D.Q[code];
      if (!q || !isTw(code) || !q.bids || (!q.bids.length && !q.asks.length)) return '';
      const rows = [];
      for (let i = 0; i < 5; i++) {
        const b = q.bids[i], a = q.asks[i];
        rows.push(`<div><span class="up">${b ? px(b[0], code) : ''}</span><span>${b && b[1] !== null ? int(b[1]) : ''}</span></div><div><span class="down">${a ? px(a[0], code) : ''}</span><span>${a && a[1] !== null ? int(a[1]) : ''}</span></div>`);
      }
      return `<div class="sec-h"><b>五檔</b><span>左買右賣・張</span></div><div class="box"><div class="book">${rows.join('')}</div></div>`;
    }
    function fundHtml() {
      if (isIdx(code)) return '';
      const f = st.fund;
      let inner;
      if (f === null) inner = '<div class="skel"></div>';
      else if (f.needKey) inner = `<div class="note">美股的本益比、殖利率要有 Finnhub 金鑰（免費申請）才查得到。到「更多 → 設定」填。</div>`;
      else if (f.err) inner = U.errBox(f.err, 'fund');
      else {
        const nextDiv = (st.div || []).find(x => x.code === code && x.date >= U.tw().iso);
        const kv = [['本益比', f.pe ? f.pe.toFixed(2) : '—'], ['殖利率', f.yld !== null && f.yld !== undefined ? (+f.yld).toFixed(2) + '<i> %</i>' : '—'], ['股價淨值比', f.pb ? f.pb.toFixed(2) : '—']];
        if (isTw(code)) kv.push(['產業', esc(f.ind || (code.startsWith('0') ? 'ETF' : '—'))], ['下次除權息', nextDiv ? `${U.md(nextDiv.date)}<i> ${esc(nextDiv.kind)}</i>` : (st.div ? '還沒公告' : '…')],
          ['現金股利', nextDiv && nextDiv.cash ? +(+nextDiv.cash).toFixed(4) + '<i> 元</i>' : '—']);
        else kv.push(['市值', f.cap ? '$' + big(f.cap) : '—'], ['52 週高', px(f.hi52, code)], ['52 週低', px(f.lo52, code)]);
        inner = `<div class="kv">${kv.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
          <div class="src">${esc(f.src || '')}${f.date ? '・' + esc(f.date) : ''}${isTw(code) ? '・本益比、殖利率是每天收盤後公布的' : ''}</div>`;
      }
      return `<div class="sec-h"><b>基本資料</b></div>${inner}`;
    }
    function instHtml() {
      if (!isTw(code) || code.startsWith('0') && code.length > 4 && false) return '';
      if (!isTw(code)) return '';
      let inner;
      if (st.instErr) inner = U.errBox(st.instErr, 'inst');
      else if (!st.inst) inner = '<div class="skel"></div>';
      else if (!st.inst.length) inner = '<div class="note">最近沒有法人買賣資料。</div>';
      else inner = `<div class="box" style="padding:6px 10px"><table class="t"><tr><th>日期</th><th>外資</th><th>投信</th><th>自營商</th><th>合計</th></tr>
        ${st.inst.map(r => `<tr><td>${U.md(r.date)}</td>${[r.f, r.t, r.d, r.s].map(v => `<td class="${cls(v)}">${v === null ? '—' : (v > 0 ? '+' : '') + int(v)}</td>`).join('')}</tr>`).join('')}</table></div>
        <div class="src">單位：張・${D.exch[code] === 'otc' ? '櫃買中心' : '證交所'}・每天下午 3、4 點公布當天的</div>`;
      return `<div class="sec-h"><b>三大法人買賣超</b><span>最近 5 天</span></div>${inner}`;
    }
    function holdHtml() {
      if (isIdx(code)) return '';
      const h = S.holdings.find(x => x.code === code);
      const q = D.Q[code];
      let inner = '<div class="note">填股數和平均成本，自動算損益。資料只存在這支手機。</div>';
      if (h && q) {
        const val = q.price * h.shares, cost = h.cost * h.shares, pnl = val - cost, today = (q.price - q.prev) * h.shares;
        const fee = isTw(code) ? sellCost(code, val) : 0;
        const fx = !isTw(code) && D.fxOld();
        inner = `<div class="kv"><div><span>股數</span><b>${int(h.shares)}</b>${isTw(code) && h.shares >= 1000 ? `<i>${U.trim((h.shares / 1000).toFixed(3))} 張</i>` : ''}</div>
          <div><span>平均成本</span><b>${px(h.cost, code)}</b></div><div><span>市值</span><b>${isTw(code) ? '' : '$'}${int(val)}</b>${fx ? `<i>NT$ ${int(val * fx.mid)}</i>` : ''}</div>
          <div><span>未實現損益</span><b class="${cls(pnl)}">${pnl > 0 ? '+' : ''}${int(pnl)}</b><i class="${cls(pnl)}">${cost ? pct(pnl / cost * 100) : ''}</i></div>
          <div><span>今天</span><b class="${cls(today)}">${today > 0 ? '+' : ''}${int(today)}</b></div>
          <div><span>${isTw(code) ? '扣稅費入袋' : '換算台幣損益'}</span><b class="${cls(isTw(code) ? pnl - fee : pnl)}">${isTw(code) ? int(pnl - fee) : fx ? int(pnl * fx.mid) : '—'}</b></div></div>
          ${isTw(code) ? '<div class="src">「扣稅費入袋」＝賣掉要付手續費 0.1425%（最低 20 元，沒算折扣）和證交稅（ETF 0.1%、股票 0.3%）後</div>' : fx ? `<div class="src">匯率：${esc(fx.src)} ${fx.mid.toFixed(3)}</div>` : ''}`;
      } else if (h) inner = `<div class="note">${int(h.shares)} 股，平均成本 ${px(h.cost, code)}（等報價）</div>`;
      return `<div class="sec-h"><b>我的持股</b><button data-hold>${h ? '修改' : '＋ 設定'}</button></div>${inner}`;
    }
    function alertHtml() {
      if (isIdx(code)) return '';
      const list = S.alerts.filter(a => a.code === code);
      const rows = list.map(a => `<button class="ir" data-al="${esc(a.id)}"><span class="tx">${alertText(a)}${a.note ? `<small>${esc(a.note)}</small>` : ''}</span><span class="val">${a.on === false ? '關' : '開'}</span><i class="chev">${IC.chev}</i></button>`).join('');
      return `<div class="sec-h"><b>到價提醒</b><button data-newal>＋ 新增</button></div>${rows ? `<div class="grp">${rows}</div>` : '<div class="note">漲到、跌到你設的價格，或漲跌超過幾 % 時通知你。開盤時大約每 15 分鐘檢查一次。</div>'}`;
    }
    function aiHtml() {
      if (isIdx(code)) return '';
      let inner;
      if (st.aiBusy) inner = '<div class="box"><span class="spin"></span>　AI 正在看走勢、籌碼和新聞，大約 10～30 秒…</div>';
      else if (st.aiErr) inner = U.errBox(st.aiErr, 'ai');
      else if (st.ai) inner = AI.render(st.ai);
      else inner = `<div class="note">用你自己的 Gemini 金鑰，把這支的走勢、${isTw(code) ? '法人籌碼、' : ''}基本資料和最近新聞，整理成看多和看空的理由，最後列出要留意的風險。只是幫你整理資料，不會叫你買或賣。</div>
        <button class="btn wide" data-runai style="margin-top:10px">${IC.spark.replace('<svg', '<svg style="width:18px;height:18px;display:inline-block;vertical-align:-3px;margin-right:6px"')}產生 AI 看法</button>`;
      return `<div class="sec-h"><b>AI 看法</b>${st.ai && !st.aiBusy ? '<button data-runai>重新分析</button>' : ''}</div>${inner}`;
    }
    function newsHtml() {
      let inner;
      if (st.newsErr) inner = U.errBox(st.newsErr, 'news');
      else if (!st.news) inner = '<div class="skel"></div>';
      else if (!st.news.length) inner = '<div class="note">最近兩週沒找到相關新聞。</div>';
      else inner = `<div class="box">${st.news.slice(0, 10).map((n, i) => `<button class="newsrow" data-news="${i}"><b>${esc(n.title)}</b><small>${esc(n.source || '')}${n.pub ? '・' + U.ago(n.pub) : ''}</small></button>`).join('')}</div>
        <div class="src">Google 新聞・點了用瀏覽器打開原文</div>`;
      return `<div class="sec-h"><b>個股新聞</b></div>${inner}`;
    }
    function notesHtml() {
      if (isIdx(code)) return '';
      const ns = (S.notes[code] || []).slice().sort((a, b) => b.t - a.t);
      return `<div class="sec-h"><b>看盤筆記</b><button data-newnote>＋ 寫一筆</button></div>${ns.length ? `<div class="box notes">${ns.map(n => `<div class="n" data-note="${n.t}"><small>${fmtDate(n.t)}${n.px ? '・當時 ' + px(n.px, code) : ''}</small>${esc(n.text)}</div>`).join('')}</div>`
        : '<div class="note">記下當初為什麼關注這支、在等什麼，日後回頭看。只存在這支手機。</div>'}`;
    }

    function draw() {
      if (!body.isConnected) return;
      const sc = body.parentElement.scrollTop;
      body.innerHTML = head() + chartHtml() + bookHtml() + holdHtml() + alertHtml() + fundHtml() + instHtml() + aiHtml() + newsHtml() + notesHtml()
        + `<div class="disc">${isTw(code) || isIdx(code) ? '台股報價：證交所公開資訊，約 5 秒更新。' : ''}這個 App 只看行情和整理資料，沒有下單功能，裡面的內容都不是投資建議。</div>`;
      body.parentElement.scrollTop = sc;
      paintChart();
      bind();
    }
    function paintChart() {
      const box = body.querySelector('[data-svg]');
      if (!box || !st.chart) return;
      const tip = body.querySelector('[data-tip]'), leg = body.querySelector('[data-leg]');
      try {
        let c;
        if (st.mode === 'day') c = CH.line(st.chart, { session: isTw(code) ? [540, 810] : [570, 960], lot: lot(code) });
        else c = CH.kline(st.chart, st.mode, { bars: U.wide() ? 120 : 80, lot: lot(code) });
        box.innerHTML = c.svg;
        leg.innerHTML = c.legend || '';
        tip.dataset.def = st.mode === 'day' ? '' : '';
        CH.bind(box, c, tip);
      } catch (e) { box.innerHTML = U.errBox('畫不出走勢圖'); }
    }
    function bind() {
      body.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { st.mode = b.dataset.mode; U.cache.set('chmode', st.mode); st.chart = null; st.chErr = null; draw(); loadChart(); });
      body.querySelectorAll('[data-retry]').forEach(b => b.onclick = () => ({ chart: loadChart, fund: loadFund, inst: loadInst, news: loadNews, ai: runAi })[b.dataset.retry]());
      const h = body.querySelector('[data-hold]'); if (h) h.onclick = () => holdSheet(code, draw);
      const na = body.querySelector('[data-newal]'); if (na) na.onclick = () => alertSheet(code, null, draw);
      body.querySelectorAll('[data-al]').forEach(b => b.onclick = () => alertSheet(code, S.alerts.find(a => a.id === b.dataset.al), draw));
      body.querySelectorAll('[data-runai]').forEach(b => b.onclick = runAi);
      body.querySelectorAll('[data-news]').forEach(b => b.onclick = () => Native.openUrl(st.news[+b.dataset.news].link));
      const nn = body.querySelector('[data-newnote]'); if (nn) nn.onclick = () => noteSheet(code, null, draw);
      body.querySelectorAll('[data-note]').forEach(b => b.onclick = () => noteSheet(code, (S.notes[code] || []).find(n => n.t === +b.dataset.note), draw));
    }

    async function loadChart() {
      const mode = st.mode;
      try { const c = await D.chart(code, mode); if (st.mode === mode) { st.chart = c; st.chErr = null; } }
      catch (e) { if (st.mode === mode) st.chErr = e.message || '走勢抓不到'; }
      draw();
    }
    async function loadFund() {
      st.fund = null;
      try { st.fund = await D.fundamentals(code); } catch (e) { st.fund = { err: e.message || '基本資料抓不到' }; }
      if (isTw(code)) try { st.div = await D.dividends(); } catch (e) { st.div = []; }
      draw();
    }
    async function loadInst() {
      st.instErr = null; st.inst = null;
      try { st.inst = await D.inst(code, (D.Q[code] || {}).market); } catch (e) { st.instErr = e.message || '法人資料抓不到'; }
      draw();
    }
    async function loadNews() {
      st.newsErr = null;
      try { st.news = await D.news(code, nameOf(code) || label(code)); } catch (e) { st.newsErr = e.message || '新聞抓不到'; }
      draw();
    }
    async function runAi() {
      if (!Native.secretHint('gemini')) { U.toast('先到「更多 → 設定」填 Gemini 金鑰'); More.settings(); return; }
      st.aiBusy = true; st.aiErr = null; draw();
      try {
        const r = await AI.analyze(code, nameOf(code), { fund: st.fund, inst: st.inst, news: st.news });
        st.ai = r; U.cache.set(aiKey(code), r);
      } catch (e) { st.aiErr = e.message || 'AI 看法產生失敗'; }
      st.aiBusy = false; draw();
    }

    draw();
    Live.want('detail', () => [code], () => { if (body.isConnected) { const t = body.querySelector('.qhead'); if (t) draw(); } });
    loadChart();
    if (!isIdx(code)) { loadFund(); loadInst(); }
    loadNews();
    if (!isTw(code) && S.settings.showTwd && !D.fxOld()) D.fx().then(draw, () => {});
    cur.redraw = draw;
  }
  const aiKey = code => `ai.${code}.${U.tw().iso}`;
  const fmtDate = t => { const d = new Date(t + 8 * 3600e3); return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()} ${U.z(d.getUTCHours())}:${U.z(d.getUTCMinutes())}`; };
  const FEE = 0.001425;
  const sellCost = (code, v) => (v <= 0 ? 0 : Math.max(v * FEE, 20) + v * (String(code).startsWith('00') ? 0.001 : 0.003));
  const alertText = a => [a.above != null ? `漲到 ${px(a.above, a.code)} 以上` : '', a.below != null ? `跌到 ${px(a.below, a.code)} 以下` : '', a.pct ? `漲跌超過 ${a.pct}%` : ''].filter(Boolean).join('、') || '（沒有條件）';

  // ---------------- 底部選單：持股、到價提醒、筆記 ----------------
  function numIn(card, sel) { const v = U.num(card.querySelector(sel).value); return v; }
  function holdSheet(code, after) {
    const i = S.holdings.findIndex(x => x.code === code), h = i >= 0 ? S.holdings[i] : null;
    const tw = isTw(code);
    const nowPx = D.Q[code] ? D.Q[code].price : null;
    // 工廠加（12/20）：已經有持股時，可以直接「買進一筆」（股數＋價格），自動加進去、重算平均成本
    const buyHtml = h ? `<div class="gh" style="padding-top:0">買進一筆（加到現有的 ${int(h.shares)} 股）</div>
      <div class="frow"><label>買了幾股</label><input class="inp" data-bsh inputmode="decimal" placeholder="${tw ? '例如 2' : '例如 1'}"></div>
      ${tw ? '<div class="chips" style="padding:0 0 4px"><button class="chip" data-badd="1000">＋1 張</button><button class="chip" data-badd="100">＋100 股</button><button class="chip" data-badd="1">＋1 股</button><button class="chip" data-badd="0">清空</button></div>' : ''}
      <div class="frow"><label>買進價格（每股${tw ? '，元' : '，美元'}）</label><input class="inp" data-bpx inputmode="decimal" value="${nowPx != null ? nowPx : ''}"></div>
      <div class="note" data-bpv style="margin:4px 0 0"></div>
      <button class="btn wide" data-buy style="margin-top:10px">加進去</button>
      <div class="gh" style="margin-top:18px">或直接改總數</div>` : '';
    const card = U.sheet(`我的持股・${code} ${nameOf(code)}`, `${buyHtml}
      <div class="frow"><label>${tw ? '股數（1 張＝1000 股）' : '股數'}</label><input class="inp" data-sh inputmode="decimal" value="${h ? h.shares : ''}" placeholder="${tw ? '例如 1000' : '例如 10'}"></div>
      ${tw ? '<div class="chips" style="padding:0 0 4px"><button class="chip" data-add="1000">＋1 張</button><button class="chip" data-add="100">＋100 股</button><button class="chip" data-add="0">清空</button></div>' : ''}
      <div class="frow"><label>平均成本（每股${tw ? '，元' : '，美元'}）</label><input class="inp" data-co inputmode="decimal" value="${h ? h.cost : ''}" placeholder="${D.Q[code] ? px(D.Q[code].price, code) : ''}"></div>
      <button class="btn wide" data-ok style="margin-top:12px">存起來</button>${h ? '<button class="btn wide gray" data-del style="margin-top:8px;color:var(--red)">拿掉這筆持股</button>' : ''}
      <div class="disc">只存在這支手機，不會送到任何地方。</div>`);
    card.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const e = card.querySelector('[data-sh]'); e.value = +b.dataset.add ? (U.num(e.value) || 0) + +b.dataset.add : ''; });
    if (h) {
      const bsh = card.querySelector('[data-bsh]'), bpx = card.querySelector('[data-bpx]'), pv = card.querySelector('[data-bpv]');
      const calc = () => {
        const b = U.num(bsh.value), p = U.num(bpx.value);
        if (!b || b <= 0 || p === null || p <= 0) return null;
        const n = h.shares + b;
        return { n, cost: Math.round((h.shares * h.cost + b * p) / n * 10000) / 10000, b, p };
      };
      const show = () => { const r = calc(); pv.textContent = r ? `加進去後：${int(r.n)} 股，平均成本 ${px(h.cost, code)} → ${px(r.cost, code)}（這筆 ${tw ? '' : '$'}${int(r.b * r.p)}）` : '填股數和價格，這裡會先算給你看'; };
      bsh.oninput = show; bpx.oninput = show; show();
      card.querySelectorAll('[data-badd]').forEach(b => b.onclick = () => { bsh.value = +b.dataset.badd ? (U.num(bsh.value) || 0) + +b.dataset.badd : ''; show(); });
      card.querySelector('[data-buy]').onclick = () => {
        const r = calc();
        if (!r) return U.toast('股數和價格都要填大於 0 的數字');
        S.holdings[i] = Object.assign({}, h, { shares: r.n, cost: r.cost, name: nameOf(code) || h.name });
        save('holdings'); U.closeSheet(); U.toast(`加好了：${int(r.n)} 股`); after && after(); App.refreshHold();
      };
    }
    card.querySelector('[data-ok]').onclick = () => {
      const sh = numIn(card, '[data-sh]'), co = numIn(card, '[data-co]');
      if (!sh || sh <= 0) return U.toast('股數要填大於 0 的數字');
      if (co === null || co < 0) return U.toast('平均成本要填數字');
      const o = { code, shares: sh, cost: co, name: nameOf(code) };
      if (i >= 0) S.holdings[i] = o; else S.holdings.push(o);
      save('holdings'); U.closeSheet(); U.toast('存好了'); after && after(); App.refreshHold();
    };
    const del = card.querySelector('[data-del]');
    if (del) del.onclick = () => { S.holdings.splice(i, 1); save('holdings'); U.closeSheet(); U.toast('已拿掉'); after && after(); App.refreshHold(); };
  }
  function alertSheet(code, a, after) {
    const q = D.Q[code];
    const card = U.sheet(`到價提醒・${code} ${nameOf(code)}`, `
      ${q ? `<div class="note" style="margin-bottom:8px">現在 ${px(q.price, code)}（${pct(q.prev ? (q.price - q.prev) / q.prev * 100 : 0)}）</div>` : ''}
      <div class="frow"><label>漲到（以上）</label><input class="inp" data-ab inputmode="decimal" value="${a && a.above != null ? a.above : ''}" placeholder="不設就空著"></div>
      <div class="frow"><label>跌到（以下）</label><input class="inp" data-be inputmode="decimal" value="${a && a.below != null ? a.below : ''}" placeholder="不設就空著"></div>
      <div class="frow"><label>漲跌超過（%）</label><input class="inp" data-pc inputmode="decimal" value="${a && a.pct ? a.pct : ''}" placeholder="例如 5"></div>
      <div class="frow"><label>備註</label><input class="inp" data-nt value="${a ? esc(a.note || '') : ''}" placeholder="例如：跌到這裡想再看看財報" maxlength="60"></div>
      <button class="btn wide" data-ok style="margin-top:12px">${a ? '存起來' : '設定提醒'}</button>
      ${a ? `<button class="btn wide gray" data-tg style="margin-top:8px">${a.on === false ? '打開這個提醒' : '先關掉（不刪除）'}</button><button class="btn wide gray" data-del style="margin-top:8px;color:var(--red)">刪除這個提醒</button>` : ''}
      <div class="disc">開盤時背景大約每 15 分鐘檢查一次（Android 允許的最短間隔，系統省電時可能更晚），不是每秒盯盤。同一個條件一天只通知一次。</div>`);
    card.querySelector('[data-ok]').onclick = async () => {
      const ab = numIn(card, '[data-ab]'), be = numIn(card, '[data-be]'), pc = numIn(card, '[data-pc]');
      if (ab === null && be === null && !pc) return U.toast('至少填一個條件');
      const o = { id: a ? a.id : 'a' + Date.now().toString(36), code, name: nameOf(code), above: ab, below: be, pct: pc && pc > 0 ? pc : null, note: card.querySelector('[data-nt]').value.trim(), on: a ? a.on !== false : true };
      const k = S.alerts.findIndex(x => x.id === o.id);
      if (k >= 0) S.alerts[k] = o; else S.alerts.push(o);
      save('alerts');
      if (!U.S.settings.alertsOn) U.setting('alertsOn', true);
      U.closeSheet();
      if (Native.notifState() !== 'granted') { const r = await Native.askNotif(); if (r !== 'granted') U.toast('沒有通知權限：到手機設定 → 應用程式 → 看股票 → 通知 打開'); }
      else U.toast('設好了');
      after && after();
    };
    const tg = card.querySelector('[data-tg]');
    if (tg) tg.onclick = () => { a.on = a.on === false; save('alerts'); U.closeSheet(); after && after(); };
    const del = card.querySelector('[data-del]');
    if (del) del.onclick = () => { S.alerts = S.alerts.filter(x => x.id !== a.id); save('alerts'); U.closeSheet(); U.toast('已刪除'); after && after(); };
  }
  function noteSheet(code, n, after) {
    const card = U.sheet(`看盤筆記・${code} ${nameOf(code)}`, `<textarea class="inp" data-tx rows="6" maxlength="2000" placeholder="例如：AI 伺服器需求、等月營收；跌破季線要重新想">${n ? esc(n.text) : ''}</textarea>
      <button class="btn wide" data-ok style="margin-top:10px">存起來</button>${n ? '<button class="btn wide gray" data-del style="margin-top:8px;color:var(--red)">刪除這筆</button>' : ''}`);
    const tx = card.querySelector('[data-tx]');
    setTimeout(() => tx.focus(), 250);
    card.querySelector('[data-ok]').onclick = () => {
      const v = tx.value.trim();
      if (!v) return U.toast('還沒寫內容');
      const list = S.notes[code] || (S.notes[code] = []);
      if (n) n.text = v; else list.push({ t: Date.now(), text: v, px: D.Q[code] ? D.Q[code].price : null });
      save('notes'); U.closeSheet(); after && after();
    };
    const del = card.querySelector('[data-del]');
    if (del) del.onclick = () => { S.notes[code] = (S.notes[code] || []).filter(x => x !== n); if (!S.notes[code].length) delete S.notes[code]; save('notes'); U.closeSheet(); after && after(); };
  }

  return { open, holdSheet, alertSheet, noteSheet, alertText, nameOf, label, sellCost, cur: () => cur, fmtDate };
})();

/* AI 看法：概念參考開源專案 TradingAgents（幾位分析師各看一面 → 多空研究員辯論 → 風險把關），
   但只整理資料，不產生任何買賣指令、目標價、部位建議。用你自己在設定填的 Gemini 金鑰。 */
const AI = (() => {
  const { esc } = U;
  const BAN = /(建議|可以|應該|不妨|宜)?(買進|賣出|加碼|減碼|進場|出場|停損|停利|目標價|抄底|逢低布局|逢高調節|空單|做多|做空)/;
  const clean = s => { s = String(s || '').trim(); return BAN.test(s) ? '（這句含買賣建議，已拿掉）' : s; };

  function stats(pts) {
    if (!pts || pts.length < 5) return null;
    const c = pts.map(p => p.c), n = c.length, last = c[n - 1];
    const ch = k => n > k ? ((last - c[n - 1 - k]) / c[n - 1 - k] * 100).toFixed(2) + '%' : '資料不足';
    const ma = k => n >= k ? c.slice(-k).reduce((a, b) => a + b, 0) / k : null;
    const rets = c.slice(-21).map((v, i, a) => (i ? Math.log(v / a[i - 1]) : 0)).slice(1);
    const sd = rets.length ? Math.sqrt(rets.reduce((s, r) => s + r * r, 0) / rets.length) * Math.sqrt(252) * 100 : null;
    const vols = pts.map(p => p.v || 0), v20 = vols.slice(-21, -1).reduce((a, b) => a + b, 0) / 20;
    const hi = Math.max(...c.slice(-250)), lo = Math.min(...c.slice(-250));
    return { last, ch5: ch(5), ch20: ch(20), ch60: ch(60), ch120: ch(120), ma5: ma(5), ma20: ma(20), ma60: ma(60),
      vol: sd ? sd.toFixed(1) + '%' : '資料不足', volRatio: v20 ? (vols[n - 1] / v20).toFixed(2) : '資料不足', hi, lo,
      fromHi: ((last - hi) / hi * 100).toFixed(1) + '%', fromLo: ((last - lo) / lo * 100).toFixed(1) + '%',
      recent: pts.slice(-10).map(p => +p.c.toFixed(2)) };
  }

  async function analyze(code, name, have) {
    const tw = U.isTw(code);
    const q = D.Q[code];
    const [daily, fund, inst, news] = await Promise.all([
      D.chart(code, 'D').catch(() => null),
      have.fund && !have.fund.err ? have.fund : D.fundamentals(code).catch(() => null),
      tw ? (have.inst || D.inst(code, (q || {}).market).catch(() => null)) : null,
      have.news || D.news(code, name).catch(() => []),
    ]);
    const s = stats(daily && daily.pts);
    const f2 = v => (v === null || v === undefined ? '無資料' : (+v).toFixed(2));
    const lines = [];
    lines.push(`股票：${code} ${name || ''}（${tw ? '台股' : '美股'}）`);
    if (q) lines.push(`最新價 ${q.price}，昨收 ${q.prev}，今天 ${((q.price - q.prev) / q.prev * 100).toFixed(2)}%，資料來源 ${q.src}`);
    if (s) lines.push(`日線：近 5 日 ${s.ch5}、20 日 ${s.ch20}、60 日 ${s.ch60}、120 日 ${s.ch120}；MA5 ${f2(s.ma5)}、MA20 ${f2(s.ma20)}、MA60 ${f2(s.ma60)}；`
      + `一年高點 ${f2(s.hi)}（距離 ${s.fromHi}）、低點 ${f2(s.lo)}（距離 ${s.fromLo}）；20 日年化波動 ${s.vol}；最新量是 20 日均量的 ${s.volRatio} 倍；最近 10 天收盤 ${s.recent.join(', ')}`);
    else lines.push('日線：資料不足');
    if (fund && !fund.needKey && !fund.err) lines.push(`本益比 ${f2(fund.pe)}、殖利率 ${f2(fund.yld)}%、股價淨值比 ${f2(fund.pb)}${fund.ind ? '、產業 ' + fund.ind : ''}`);
    else lines.push('基本面：沒有本益比等資料');
    if (inst && inst.length) lines.push('三大法人買賣超（張，新的在前）：' + inst.map(r => `${r.date} 外資 ${r.f} 投信 ${r.t} 自營 ${r.d} 合計 ${r.s}`).join('；'));
    if (news && news.length) lines.push('最近新聞標題：\n' + news.slice(0, 10).map(n => `- ${n.title}（${n.source || ''}，${n.pub ? new Date(n.pub).toISOString().slice(0, 10) : ''}）`).join('\n'));
    else lines.push('最近新聞：沒有找到');
    const prompt = `你是一個投資研究小組，成員有：技術面分析師、${tw ? '籌碼面分析師、' : ''}基本面分析師、新聞情緒分析師、多方研究員、空方研究員、風險觀察員。
請用台灣繁體中文，只根據下面提供的資料（不要用你自己知道的其他資訊、不要編造數字），幫使用者整理這支股票目前的多空論點。
嚴格規則：
1. 絕對不要給任何買進、賣出、持有、加碼、減碼、進出場時機、停損停利、目標價、部位大小的建議或暗示。
2. 不要預測股價一定會漲或跌，用「如果…可能…」的方式描述。
3. 資料不足的地方直接寫「資料不足」。每一點 45 字以內，用一般人看得懂的話。
4. 只輸出 JSON，格式：
{"summary":"一句話描述目前狀況（60 字以內）",
 "analysts":[{"role":"技術面","text":"..."}${tw ? ',{"role":"籌碼面","text":"..."}' : ''},{"role":"基本面","text":"..."},{"role":"新聞","text":"..."}],
 "bull":[{"point":"看多理由","basis":"根據哪一項資料"}],
 "bear":[{"point":"看空理由","basis":"根據哪一項資料"}],
 "debate":[{"side":"多方","text":"..."},{"side":"空方","text":"反駁多方"},{"side":"多方","text":"再回應"},{"side":"空方","text":"再回應"}],
 "risks":["要留意的風險"],
 "watch":["接下來可以觀察的數字或事件"]}
bull、bear 各 2～4 點，risks 2～4 點，watch 2～4 點。

資料（${U.tw().iso} ${U.tw().hm} 台北時間整理）：
${lines.join('\n')}`;
    const r = await Native.ai(prompt);
    if (!r || !r.ok) throw new Error((r && r.err) || 'AI 沒有回應');
    let j;
    try { const t = r.text, a = t.indexOf('{'), b = t.lastIndexOf('}'); j = JSON.parse(t.slice(a, b + 1)); } catch (e) { throw new Error('AI 回來的格式看不懂，再試一次'); }
    return { j, at: Date.now(), model: r.model || '', basis: lines };
  }

  function render(r) {
    const j = r.j || {};
    const li = arr => (Array.isArray(arr) ? arr : []).slice(0, 5).map(x => typeof x === 'string' ? `<li>${esc(clean(x))}</li>` : `<li>${esc(clean(x.point || x.text))}${x.basis ? `<small>根據：${esc(clean(x.basis))}</small>` : ''}</li>`).join('');
    return `<div class="box ai">
      ${j.summary ? `<h5>一句話</h5><div style="font-size:15px;line-height:1.55">${esc(clean(j.summary))}</div>` : ''}
      ${(j.analysts || []).length ? `<h5>分析師各看一面</h5><ul>${(j.analysts || []).slice(0, 5).map(a => `<li><b>${esc(a.role)}：</b>${esc(clean(a.text))}</li>`).join('')}</ul>` : ''}
      <div class="bull"><h5>▲ 看多的理由</h5><ul>${li(j.bull) || '<li>資料不足</li>'}</ul></div>
      <div class="bear"><h5>▼ 看空的理由</h5><ul>${li(j.bear) || '<li>資料不足</li>'}</ul></div>
      ${(j.debate || []).length ? `<h5>多空辯論</h5>${(j.debate || []).slice(0, 6).map(d => `<div class="deb ${/多/.test(d.side) ? 'b' : 's'}"><b>${esc(d.side)}：</b>${esc(clean(d.text))}</div>`).join('')}` : ''}
      <h5>⚠️ 風險</h5><ul>${li(j.risks) || '<li>資料不足</li>'}</ul>
      ${(j.watch || []).length ? `<h5>接下來可以觀察</h5><ul>${li(j.watch)}</ul>` : ''}
    </div>
    <div class="warn" style="margin-top:8px">這是 AI 根據公開資料整理的參考，<b>不是投資建議</b>，也不保證正確。AI 會出錯，決定前請自己查證。</div>
    <div class="src">${U.ago(r.at)}產生${r.model ? '・' + esc(r.model) : ''}・同一天再打開會直接顯示這份（按「重新分析」才會再用一次額度）</div>`;
  }
  return { analyze, render, stats, clean };
})();
