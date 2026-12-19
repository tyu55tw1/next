/* 第2版（第 1 項）：☀️ 今日大整理，一頁一頁翻（左右滑或點兩邊）。
   Fold8 外螢幕（窄）一欄、重點在最上面；打開大螢幕（約 720px 以上）兩欄：左邊新聞，右邊天氣、市場、AI 新工具。
   所有抓來的文字都經過 esc()；圖片只用本機 img/ 路徑。不寫投資建議，不放個人持股。 */
const Digest = (() => {
  const el = document.getElementById('digest');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const okSrc = s => /^img\/[0-9a-f]{6,40}\/\d+\.jpg$/.test(s || '');
  const num = (v, d) => (v == null || isNaN(v)) ? '-' : Number(v).toLocaleString('zh-TW', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const sign = (v, d) => v == null || isNaN(v) ? '' : (v > 0 ? '▲ ' : v < 0 ? '▼ ' : '') + num(Math.abs(v), d);
  let d = null, wide = false, pageCount = 1;

  const WIDE = 720;

  function sparkline(points) {
    if (!points || points.length < 2) return '';
    const vs = points.map(p => +p[1]), lo = Math.min(...vs), hi = Math.max(...vs), W = 260, H = 64, pad = 4;
    const x = i => pad + i * (W - 2 * pad) / (vs.length - 1), y = v => hi === lo ? H / 2 : pad + (hi - v) * (H - 2 * pad) / (hi - lo);
    const path = vs.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
    const up = vs[vs.length - 1] >= vs[0];
    return `<svg class="spark ${up ? 'up' : 'down'}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${path}" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<circle cx="${x(vs.length - 1).toFixed(1)}" cy="${y(vs[vs.length - 1]).toFixed(1)}" r="3.5"/></svg>`
      + `<div class="sparklbl"><span>${esc(points[0][0])}</span><span>近 7 個交易日</span><span>${esc(points[points.length - 1][0])}</span></div>`;
  }

  // ---------- 每一塊 ----------
  function weatherBox() {
    const w = d.weather;
    if (!w) return `<div class="dcard"><h3>☀️ 天氣</h3><p class="muted">天氣暫時抓不到。</p></div>`;
    const aq = d.aqi;
    let h = `<div class="dcard wx"><h3>☀️ ${esc(w.area || '天氣')}</h3><div class="wxrow"><div class="wxt">${esc(w.temp)}°</div><div class="wxd"><b>${esc(w.desc)}</b>`
      + `${w.hi != null ? `<span>今天 ${esc(w.lo)}～${esc(w.hi)}°</span>` : ''}<span>降雨機率 ${esc(w.rain)}%</span></div></div>`
      + `<div class="umb ${w.rain >= 50 ? 'yes' : w.rain >= 30 ? 'maybe' : ''}">☂️ ${esc(w.umbrella)}</div>`;
    if (w.tomorrow) h += `<div class="muted small">明天 ${esc(w.tomorrow.desc)} ${esc(w.tomorrow.lo)}～${esc(w.tomorrow.hi)}°</div>`;
    if (aq) h += `<div class="aqi"><span class="dot lv${aqLv(+aq.aqi)}"></span>空氣品質 ${esc(aq.status || '')} AQI ${esc(aq.aqi)}<small>（${esc(aq.site)}站${aq.pm25 ? ' · PM2.5 ' + esc(aq.pm25) : ''}）</small></div>`;
    h += `<div class="src">資料：${esc(w.src || '中央氣象署')}${aq ? '、環境部' : ''}</div></div>`;
    return h;
  }
  const aqLv = v => isNaN(v) ? 0 : v <= 50 ? 1 : v <= 100 ? 2 : v <= 150 ? 3 : v <= 200 ? 4 : 5;

  function highlightsBox() {
    const hl = d.highlights || [];
    let h = `<div class="dcard hl"><h3>今天 3 句重點</h3><ol>${hl.map(s => `<li>${esc(s)}</li>`).join('')}</ol>`;
    if (d.hlBy === 'quota') h += '<div class="muted small">今天 AI 額度用完，重點改用頭條標題。</div>';
    else if (d.hlBy !== 'ai') h += '<div class="muted small">沒有用 AI，重點取自頭條標題。</div>';
    return h + '</div>';
  }

  function newsBox() {
    const top = d.top || [];
    if (!top.length) return `<div class="dcard"><h3>📰 今日要聞</h3><p class="muted">今天還沒有新聞。</p></div>`;
    return `<div class="dcard"><h3>📰 今日要聞</h3>` + top.map((n, i) => `<button class="dnews" data-n="${i}">`
      + (okSrc(n.thumb) ? `<img src="${n.thumb}" alt="">` : '')
      + `<div><div class="dt">${esc(n.title)}</div><div class="ds">${(n.sum || []).slice(0, 3).map(s => `<div>${esc(s)}</div>`).join('')}</div>`
      + `<div class="dm">${esc(n.cat)} · ${esc(n.source)}${n.alts ? ` · 另有 ${n.alts} 家報導` : ''}</div></div></button>`).join('') + '</div>';
  }

  function weekBox() {
    if (!d.week || !d.week.length) return '';
    return `<div class="dcard"><h3>🗓️ 本週 10 件大事</h3><ol>${d.week.map(s => `<li>${esc(s)}</li>`).join('')}</ol></div>`;
  }

  function marketBox() {
    const m = d.market || {};
    let h = `<div class="dcard mk"><h3>📈 市場</h3>`;
    const t = m.taiex;
    if (t) h += `<div class="mrow"><span>台股加權指數</span><b>${num(t.last, 2)}</b><em class="${t.change >= 0 ? 'up' : 'down'}">${sign(t.change, 2)}</em></div>${sparkline(t.points)}`;
    else h += '<div class="muted">台股指數暫時抓不到</div>';
    const fx = m.fx;
    if (fx) {
      h += '<div class="mgrid">';
      if (fx.USD) h += `<div><small>美元（即期）</small><b>${num(fx.USD.buy, 3)} / ${num(fx.USD.sell, 3)}</b></div>`;
      if (fx.JPY) h += `<div><small>日圓（即期）</small><b>${num(fx.JPY.buy, 4)} / ${num(fx.JPY.sell, 4)}</b></div>`;
      h += `</div><div class="muted small">台銀牌告 買入／賣出 ${esc(fx.time || '')}</div>`;
    }
    const o = m.oil;
    if (o) {
      const od = v => v == null ? '' : `<em class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${num(v, 1)}</em>`;
      h += `<div class="mgrid four"><div><small>92 無鉛</small><b>${num(o.p92, 1)}</b>${od(o.d92)}</div><div><small>95 無鉛</small><b>${num(o.p95, 1)}</b>${od(o.d95)}</div>`
        + `<div><small>98 無鉛</small><b>${num(o.p98, 1)}</b></div><div><small>超級柴油</small><b>${num(o.diesel, 1)}</b>${od(o.ddiesel)}</div></div>`
        + `<div class="muted small">中油牌價（元／公升）${o.date ? '，' + esc(o.date) + ' 起' : ''}</div>`;
    }
    if (m.oilPreview) h += `<div class="oilpre">⛽ ${esc(m.oilPreview)}</div>`;
    if (m.news && m.news.length) h += '<div class="mnews">' + m.news.map(n => `<button class="link" data-id="${esc(n.id)}">${esc(n.title)}<small> · ${esc(n.source)}</small></button>`).join('') + '</div>';
    h += '<div class="muted small">只列數字和新聞，不是投資建議。</div></div>';
    return h;
  }

  function toolsBox() {
    const t = d.tools || [];
    if (!t.length) return `<div class="dcard"><h3>🤖 AI 新工具</h3><p class="muted">這週沒找到。</p></div>`;
    return `<div class="dcard"><h3>🤖 這週的 AI 新工具</h3>` + t.map((x, i) => `<div class="tool"><b>${esc(x.title)}</b>${x.line ? `<div>${esc(x.line)}</div>` : ''}`
      + `<small>${esc(x.source)} · <button class="link" data-tool="${i}">看原文</button></small></div>`).join('') + '</div>';
  }

  function cardsBox() {
    const c = d.cards || [];
    if (!c.length) return '';
    return `<div class="dcard"><h3>💡 知識卡：今天新聞裡的名詞</h3>` + c.map(x => `<div class="kcard"><b>${esc(x.title)}</b><div>${esc(x.text)}</div></div>`).join('') + '</div>';
  }

  function historyBox() {
    const h = d.history || [];
    if (!h.length) return '';
    return `<div class="dcard"><h3>📜 歷史上的今天</h3><ul class="hist">${h.map(s => `<li>${esc(s)}</li>`).join('')}</ul><div class="src">${esc(d.license || '')}</div></div>`;
  }

  // ---------- 一頁一頁 ----------
  function pages() {
    const ps = [];
    const date = Books.md(d.day) + ' ' + Books.wd(d.day);
    const coverHead = `<div class="dhead"><small>今日大整理</small><h1>${esc(date)}</h1></div>`;
    if (wide) {
      ps.push(coverHead + `<div class="dcols"><div>${highlightsBox()}${newsBox()}</div><div>${weatherBox()}${marketBox()}${toolsBox()}</div></div>`);
      const p2 = weekBox() + cardsBox() + historyBox();
      if (p2) ps.push(`<div class="dcols"><div>${weekBox()}${cardsBox()}</div><div>${historyBox()}</div></div>`);
    } else {
      ps.push(coverHead + highlightsBox() + weatherBox());
      ps.push(newsBox());
      if (d.week && d.week.length) ps.push(weekBox());
      ps.push(marketBox());
      ps.push(toolsBox());
      if ((d.cards || []).length) ps.push(cardsBox());
      if ((d.history || []).length) ps.push(historyBox());
      ps[ps.length - 1] += '<div class="dend">今天的大整理到這裡。往左滑回到第一頁，或按左上角關閉。</div>';
    }
    return ps;
  }

  function render(keepPage) {
    wide = innerWidth >= WIDE;
    const ps = pages();
    pageCount = ps.length;
    const cur = keepPage ? curPage() : 0;
    el.innerHTML = `<div class="dbar"><button class="rb" data-d="close" aria-label="關閉">${IC.close}</button><div class="ttl">今日大整理</div>`
      + `<button class="rb" data-d="tts" aria-label="唸給我聽">${IC.speaker}</button><button class="rb" data-d="refresh" aria-label="重做">${IC.refresh}</button></div>`
      + `<div class="dpages ${wide ? 'wide' : ''}" id="dpages">${ps.map((p, i) => `<section class="dpage" data-p="${i}"><div class="dinner">${p}</div></section>`).join('')}</div>`
      + `<div class="ddots">${ps.map((_, i) => `<i class="${i === cur ? 'on' : ''}"></i>`).join('')}</div>`;
    const sc = el.querySelector('#dpages');
    if (cur) sc.scrollLeft = cur * sc.clientWidth;
    sc.onscroll = () => {
      const p = curPage();
      el.querySelectorAll('.ddots i').forEach((x, i) => x.classList.toggle('on', i === p));
    };
  }
  const curPage = () => { const sc = el.querySelector('#dpages'); return sc ? Math.round(sc.scrollLeft / Math.max(1, sc.clientWidth)) : 0; };
  function goPage(p) {
    const sc = el.querySelector('#dpages');
    if (!sc) return;
    p = Math.max(0, Math.min(pageCount - 1, p));
    sc.scrollTo({ left: p * sc.clientWidth, behavior: 'smooth' });
  }

  function open(id) {
    const x = Native.item(id);
    if (!x) { App.toast('這份大整理已經刪掉了'); return; }
    d = x;
    el.hidden = false;
    render(false);
    Native.setFlag(d.id, 'read', true);
    Native.immersive(false);
  }

  function close() {
    el.hidden = true;
    el.innerHTML = '';
    d = null;
    App.draw();
  }

  function speak() {
    const q = [];
    const w = d.weather;
    let first = (d.highlights || []).join('。');
    if (w) first = `${w.area}現在 ${w.temp} 度，${w.desc}，降雨機率百分之 ${w.rain}，${w.umbrella}。` + first;
    q.push({ id: d.id, title: '今日大整理', text: first });
    for (const n of d.top || []) q.push({ id: n.id, title: n.title, text: (n.sum || []).join('。') });
    TTS.playRaw(q);
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('[data-d]');
    if (b) {
      if (b.dataset.d === 'close') close();
      if (b.dataset.d === 'tts') speak();
      if (b.dataset.d === 'refresh') { close(); App.update('digest'); }
      return;
    }
    const n = e.target.closest('[data-n]');
    if (n) {
      // 點了跳進那篇全文；前後是今天的要聞
      const list = (d.top || []).map(x => Native.list('all', 31).find(y => y.id === x.id)).filter(Boolean);
      const id = (d.top[+n.dataset.n] || {}).id;
      const i = list.findIndex(x => x.id === id);
      if (i < 0) { App.toast('這篇已經過期刪掉了'); return; }
      App.openList(list, i, 0, '今日要聞');
      return;
    }
    const m = e.target.closest('[data-id]');
    if (m) {
      const row = Native.list('all', 31).find(y => y.id === m.dataset.id);
      if (row) App.openList([row], 0, 0, '市場新聞'); else App.toast('這篇已經過期刪掉了');
      return;
    }
    const t = e.target.closest('[data-tool]');
    if (t) { const x = (d.tools || [])[+t.dataset.tool]; if (x && x.url) Native.openUrl(x.url); return; }
    // 點畫面兩邊翻頁（窄螢幕）
    if (!wide && !e.target.closest('button, a') && e.target.closest('.dpage')) {
      if (e.clientX > innerWidth * 0.8) goPage(curPage() + 1);
      else if (e.clientX < innerWidth * 0.2) goPage(curPage() - 1);
    }
  });

  let rz = 0;
  addEventListener('resize', () => { if (el.hidden || !d) return; clearTimeout(rz); rz = setTimeout(() => render(true), 150); });

  function back() {
    if (el.hidden) return false;
    close();
    return true;
  }

  return { open, close, back, isOpen: () => !el.hidden };
})();
