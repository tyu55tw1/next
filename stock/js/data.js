/* 所有資料來源（抓、解析、快取）。網頁不能直接連外，全部經過 Native.http（Java 代查，只連白名單網站）。
   每個來源抓不到時丟出中文錯誤訊息，畫面顯示「再試一次」，不會整頁空白。
   來源：
   - 台股即時：證交所 mis 即時報價（上市、上櫃都查，約 5 秒一筆）
   - 走勢、K 線：Yahoo 財經 chart（台股 .TW／.TWO、美股、指數）；日 K 備援：證交所 STOCK_DAY
   - 美股報價：Yahoo（免費、可能延遲）；有填 Finnhub 金鑰時用 Finnhub 即時；再不行 Stooq（延遲）
   - 本益比、殖利率、股價淨值比：證交所 OpenAPI BWIBBU_ALL、櫃買 OpenAPI tpex_mainboard_peratio_analysis
   - 全部個股收盤（熱力圖、選股、找名稱）：證交所 OpenAPI STOCK_DAY_ALL、櫃買 tpex_mainboard_daily_close_quotes
   - 產業別：證交所 OpenAPI t187ap03_L（上市公司基本資料）
   - 三大法人：證交所 T86、櫃買 3insti
   - 除權息預告：證交所 TWT48U、櫃買 tpex_exright_prepost（跟生活助手同一套）
   - 法說會：公開資訊觀測站 t100sb02_1；美股財報日：Nasdaq（有 Finnhub 金鑰改用 Finnhub）
   - 個股新聞：Google 新聞 RSS；匯率：臺灣銀行牌告 */
const D = (() => {
  const { num, cache, isTw } = U;
  const S = () => U.S;

  class DataError extends Error { }
  async function http(url, opts) {
    const r = await Native.http(url, opts);
    if (r.err) throw new DataError(r.err.includes('連') || r.err.includes('清單') ? r.err : '連不上（' + r.err + '）');
    if (r.status === 429) throw new DataError('對方說查太多次了，等一下再試（429）');
    if (r.status >= 400) throw new DataError(`對方網站暫時有問題（HTTP ${r.status}）`);
    return r.body || '';
  }
  async function json(url, opts) {
    const t = await http(url, opts);
    try { return JSON.parse(t); } catch (e) { throw new DataError('資料格式看不懂（可能網站改版了）'); }
  }
  /** 同時最多 n 個。 */
  async function limit(items, n, fn) {
    const out = new Array(items.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch (e) { out[k] = { __err: e }; } }
    }));
    return out;
  }
  const hasFinnhub = () => !!Native.secretHint('finnhub');
  const dateKey = iso => iso.replace(/-/g, '');
  const rocDate = s => {   // 「115年10月15日」「1151015」「115/10/15」「2026/12/21」→ "YYYY-MM-DD"
    s = String(s == null ? '' : s).trim();
    let y, mo, d;
    if (/^\d{7}$/.test(s)) { y = +s.slice(0, 3); mo = +s.slice(3, 5); d = +s.slice(5, 7); }
    else if (/^\d{8}$/.test(s)) { y = +s.slice(0, 4); mo = +s.slice(4, 6); d = +s.slice(6, 8); }
    else { const m = /(\d{2,4})\D+(\d{1,2})\D+(\d{1,2})/.exec(s); if (!m) return null; [y, mo, d] = [+m[1], +m[2], +m[3]]; }
    if (y < 1911) y += 1911;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
  };
  const strip = s => String(s || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).trim();

  // ════════════ 台股即時（證交所 mis） ════════════
  const MIS = 'https://mis.twse.com.tw/stock/api/getStockInfo.jsp';
  const IDX_TW = { t00: 'tse_t00.tw', o00: 'otc_o00.tw' };
  const exch = {};   // 代號 → tse / otc（查過一次就知道，下次只查那一邊）
  try { Object.assign(exch, JSON.parse(localStorage.getItem('exch') || '{}')); } catch (e) { /* 沒有就算了 */ }
  // 工廠改（12/20）：證交所代號要大寫（00406A 小寫查不到）
  const misKey = c => IDX_TW[c] || (exch[c] ? `${exch[c]}_${c.toUpperCase()}.tw` : `tse_${c.toUpperCase()}.tw|otc_${c.toUpperCase()}.tw`);
  const splitLv = (p, v) => { const ps = String(p || '').split('_').filter(Boolean), vs = String(v || '').split('_'); return ps.map((x, i) => [num(x), num(vs[i])]).filter(x => x[0] !== null).slice(0, 5); };
  function parseMis(arr) {
    const out = {};
    for (const it of arr || []) {
      let code = String(it.c || '').toUpperCase();
      if (code === 'T00' || code === 'O00') code = code.toLowerCase();   // 指數
      if (!code || !it.n) continue;
      const prev = num(it.y);
      let price = num(it.z), noTrade = false;
      const bids = splitLv(it.b, it.g), asks = splitLv(it.a, it.f);
      if (price === null) { noTrade = true; price = (bids[0] && bids[0][0]) || (asks[0] && asks[0][0]) || prev; }   // 這一盤沒成交：用最佳買價
      if (price === null) continue;
      if ((it.ex === 'tse' || it.ex === 'otc') && /^\d/.test(code)) exch[code] = it.ex;
      const d = String(it.d || '');
      out[code] = {
        code, name: it.n, price, prev: prev ?? price, open: num(it.o), high: num(it.h), low: num(it.l), vol: num(it.v),
        bids, asks, up: num(it.u), dn: num(it.w), noTrade, market: it.ex === 'otc' ? '上櫃' : '上市', ex: it.ex,
        day: d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : '', time: it.t || '', t: Date.now(), src: '證交所即時',
      };
    }
    return out;
  }
  async function misBatch(codes) {
    const ex = codes.map(misKey).join('|');
    let arr = [];
    for (let i = 0; i < 2 && !arr.length; i++) {   // 偶爾會回空的 → 再試一次
      const j = await json(`${MIS}?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${Date.now()}`, { headers: { Referer: 'https://mis.twse.com.tw/stock/index' } });
      arr = j.msgArray || [];
    }
    return parseMis(arr);
  }
  async function twQuotes(codes) {
    codes = [...new Set(codes)];
    const out = {};
    const parts = [];
    for (let i = 0; i < codes.length; i += 20) parts.push(codes.slice(i, i + 20));
    const res = await limit(parts, 3, misBatch);
    let err = null;
    for (const r of res) { if (r && r.__err) err = r.__err; else Object.assign(out, r); }
    try { localStorage.setItem('exch', JSON.stringify(exch)); } catch (e) { /* 不重要 */ }
    if (!Object.keys(out).length && err) throw err;
    return out;
  }

  // ════════════ Yahoo chart（走勢、K 線、美股報價） ════════════
  const ysym = c => c === 't00' ? '^TWII' : c === 'o00' ? '^TWOII' : isTw(c) ? `${c}${exch[c] === 'otc' ? '.TWO' : '.TW'}` : c;
  function parseYahoo(j) {
    const r = j && j.chart && j.chart.result && j.chart.result[0];
    if (!r) { const e = j && j.chart && j.chart.error; throw new DataError(e && e.code === 'Not Found' ? '查不到這個代號' : '走勢資料暫時抓不到'); }
    const meta = r.meta || {}, ts = r.timestamp || [], q = ((r.indicators || {}).quote || [{}])[0] || {};
    const pts = [];
    ts.forEach((t, i) => {
      const c = q.close ? q.close[i] : null;
      if (c === null || c === undefined) return;
      pts.push({ t: t * 1000, o: q.open ? q.open[i] ?? c : c, h: q.high ? q.high[i] ?? c : c, l: q.low ? q.low[i] ?? c : c, c, v: q.volume ? q.volume[i] || 0 : 0 });
    });
    return { meta, pts, off: (meta.gmtoffset ?? 0) * 1000 };
  }
  async function yahoo(sym, range, interval) {
    const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false`;
    return parseYahoo(await json(u));
  }
  const CHART = { day: ['1d', null], D: ['1y', '1d'], W: ['5y', '1wk'], M: ['max', '1mo'] };
  /** 走勢圖：mode = day（當天）/ D / W / M。回傳 {pts, prev, off, src}。 */
  async function chart(code, mode) {
    const key = `ch.${code}.${mode}`;
    const fresh = mode === 'day' ? (U.open(code) ? 60e3 : 30 * 60e3) : (U.open(code) ? 10 * 60e3 : 6 * 3600e3);
    const hit = cache.get(key, fresh);
    if (hit) return hit;
    const [range, iv0] = CHART[mode] || CHART.D;
    const iv = iv0 || (isTw(code) ? '1m' : '2m');
    let r, err;
    const tries = isTw(code) && code !== 't00' && code !== 'o00' && !exch[code] ? [`${code}.TW`, `${code}.TWO`] : [ysym(code)];
    for (const s of tries) {
      try { r = await yahoo(s, range, iv); if (r.pts.length) { if (s.endsWith('.TWO')) exch[code] = 'otc'; break; } } catch (e) { err = e; }
    }
    if ((!r || !r.pts.length) && mode === 'D' && isTw(code)) r = await twseDay(code).catch(e => { err = err || e; return null; });
    if (!r || !r.pts.length) throw err || new DataError('這個區間沒有走勢資料');
    let pts = r.pts;
    if (mode !== 'day') pts = pts.slice(-160);
    const out = { pts, prev: r.meta ? (r.meta.chartPreviousClose ?? r.meta.previousClose ?? null) : null, off: r.off || 8 * 3600e3,
      hi52: r.meta ? r.meta.fiftyTwoWeekHigh ?? null : null, lo52: r.meta ? r.meta.fiftyTwoWeekLow ?? null : null,
      name: r.meta ? r.meta.longName || r.meta.shortName || '' : '', src: r.src || 'Yahoo 財經' + (mode === 'day' && isTw(code) ? '（可能延遲幾分鐘）' : '') };
    if (mode === 'day' && out.prev === null && pts.length) out.prev = pts[0].o;
    cache.set(key, out);
    return out;
  }
  /** 證交所日成交（近 3 個月）：Yahoo 抓不到上市股的日 K 時用。 */
  async function twseDay(code) {
    const t = U.tw();
    let y = t.y, m = t.m;
    const pts = [];
    for (let i = 0; i < 3; i++) {
      const j = await json(`https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date=${y}${U.z(m)}01&stockNo=${code}&response=json`);
      for (const row of (j.stat === 'OK' && j.data) || []) {
        const d = rocDate(row[0]), c = num(row[6]);
        if (!d || c === null) continue;
        pts.push({ t: Date.parse(d + 'T13:30:00+08:00'), o: num(row[3]) ?? c, h: num(row[4]) ?? c, l: num(row[5]) ?? c, c, v: num(row[1]) || 0 });
      }
      if (--m === 0) { y--; m = 12; }
    }
    pts.sort((a, b) => a.t - b.t);
    return { pts, meta: null, off: 8 * 3600e3, src: '證交所日成交' };
  }

  // ════════════ 美股報價 ════════════
  async function usOne(sym) {
    if (hasFinnhub() && S().settings.usRealtime) {
      try {
        const j = await json(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym.replace('-', '.'))}`, { auth: 'finnhub' });
        if (j && j.c) return { code: sym, price: j.c, prev: j.pc || j.c, open: j.o, high: j.h, low: j.l, t: Date.now(), src: 'Finnhub 即時', at: (j.t || 0) * 1000 };
      } catch (e) { /* 改用 Yahoo */ }
    }
    try {
      const r = await yahoo(sym, '1d', '1d');
      const m = r.meta;
      if (m.regularMarketPrice != null) return { code: sym, it: m.instrumentType || '', name: m.longName || m.shortName || '', price: m.regularMarketPrice, prev: m.previousClose ?? m.chartPreviousClose ?? m.regularMarketPrice,
        high: m.regularMarketDayHigh ?? null, low: m.regularMarketDayLow ?? null, vol: m.regularMarketVolume ?? null, hi52: m.fiftyTwoWeekHigh ?? null, lo52: m.fiftyTwoWeekLow ?? null,
        t: Date.now(), at: (m.regularMarketTime || 0) * 1000, src: 'Yahoo（免費，可能延遲）' };
    } catch (e) { /* 改用 Stooq */ }
    const t = await http(`https://stooq.com/q/l/?s=${encodeURIComponent(sym.toLowerCase().replace('.', '-'))}.us&f=sd2t2ohlcp&h&e=csv`);
    const c = (t.trim().split(/\r?\n/)[1] || '').split(',');
    const p = num(c[6]);
    if (p === null) throw new DataError(`查不到 ${sym}`);
    return { code: sym, price: p, prev: num(c[7]) ?? p, open: num(c[3]), high: num(c[4]), low: num(c[5]), t: Date.now(), src: 'Stooq（延遲）' };
  }
  async function usQuotes(syms) {
    const out = {};
    const res = await limit([...new Set(syms)], 4, usOne);
    let err = null;
    res.forEach(r => { if (r && r.__err) err = r.__err; else if (r) out[r.code] = r; });
    if (!Object.keys(out).length && err) throw err;
    return out;
  }

  // ════════════ 自選股報價（台股＋美股），存一份給小工具 ════════════
  const Q = cache.get('quotes', null) || {};
  async function quotes(codes, which) {
    const tw = codes.filter(isTw), us = codes.filter(c => !isTw(c));
    const jobs = [];
    if (tw.length && which !== 'us') jobs.push(twQuotes(tw).then(r => Object.assign(Q, r)));
    if (us.length && which !== 'tw') jobs.push(usQuotes(us).then(r => { for (const [k, v] of Object.entries(r)) Q[k] = Object.assign({}, Q[k] || {}, v, { name: v.name || (Q[k] || {}).name || US_ZH[k] || '' }); }));
    const res = await Promise.allSettled(jobs);
    cache.set('quotes', Q);
    const slim = {};
    for (const c of S().watch.concat(S().holdings.map(h => h.code))) if (Q[c]) slim[c] = { name: isTw(c) ? Q[c].name : c, price: Q[c].price, prev: Q[c].prev, t: Q[c].t, src: Q[c].src, day: Q[c].day || '' };
    if (Date.now() - (quotes.saved || 0) > 30e3) { quotes.saved = Date.now(); Native.set('quotes', slim); }   // 給小工具：最多 30 秒存一次
    const bad = res.find(r => r.status === 'rejected');
    if (bad && res.every(r => r.status === 'rejected')) throw bad.reason;
    return Q;
  }

  // ════════════ 匯率（臺灣銀行牌告） ════════════
  async function fx() {
    const hit = cache.get('fx', 30 * 60e3);
    if (hit) return hit;
    const t = (await http('https://rate.bot.com.tw/xrt/flcsv/0/day')).replace(/^\uFEFF/, '');
    for (const line of t.split(/\r?\n/)) {
      const c = line.split(',');
      if ((c[0] || '').trim() !== 'USD' || c.length < 14) continue;
      let sellAt = c.findIndex((x, i) => i > 0 && x.includes('賣出'));
      if (sellAt < 0) sellAt = 11;
      const buy = num(c[3]), sell = num(c[sellAt + 2]);
      if (buy && sell) { const o = { buy, sell, mid: (buy + sell) / 2, t: Date.now(), src: '臺灣銀行即期' }; cache.set('fx', o); return o; }
    }
    throw new DataError('匯率暫時抓不到');
  }
  const fxOld = () => cache.get('fx', null);

  // ════════════ 全部個股（收盤、本益比、產業）：熱力圖、選股、找名稱 ════════════
  const IND = { '01': '水泥', '02': '食品', '03': '塑膠', '04': '紡織', '05': '電機機械', '06': '電器電纜', '08': '玻璃陶瓷', '09': '造紙', '10': '鋼鐵', '11': '橡膠',
    '12': '汽車', '14': '建材營造', '15': '航運', '16': '觀光餐旅', '17': '金融保險', '18': '貿易百貨', '19': '綜合', '20': '其他', '21': '化學', '22': '生技醫療',
    '23': '油電燃氣', '24': '半導體', '25': '電腦週邊', '26': '光電', '27': '通信網路', '28': '電子零組件', '29': '電子通路', '30': '資訊服務', '31': '其他電子',
    '32': '文化創意', '33': '農業科技', '35': '綠能環保', '36': '數位雲端', '37': '運動休閒', '38': '居家生活' };
  const OA = 'https://openapi.twse.com.tw/v1/';
  const TPX = 'https://www.tpex.org.tw/openapi/v1/';
  const pick = (o, ...ks) => { for (const k of ks) if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k]; return null; };
  /** {rows:[{code,name,market,close,chg,pct,vol(張),value(元),pe,yld,pb,ind}], date} */
  async function allTw(force) {
    const hit = !force && cache.get('alltw', U.twOpen() ? 3 * 3600e3 : 8 * 3600e3);
    if (hit) return hit;
    const [a, b, c, d, e] = await Promise.allSettled([
      json(OA + 'exchangeReport/STOCK_DAY_ALL', { max: 6e6 }), json(OA + 'exchangeReport/BWIBBU_ALL', { max: 4e6 }),
      json(TPX + 'tpex_mainboard_daily_close_quotes', { max: 6e6 }), json(TPX + 'tpex_mainboard_peratio_analysis', { max: 4e6 }),
      industries(),
    ]);
    const rows = {};
    let date = '';
    if (a.status === 'fulfilled') for (const x of a.value || []) {
      const code = String(pick(x, 'Code') || '').trim(), close = num(pick(x, 'ClosingPrice')), ch = num(pick(x, 'Change'));
      if (!code || close === null) continue;
      if (!date && x.Date) date = rocDate(x.Date) || '';
      const prev = ch !== null ? close - ch : null;
      rows[code] = { code, name: String(pick(x, 'Name') || '').trim(), market: '上市', close, chg: ch, pct: prev ? ch / prev * 100 : null,
        vol: (num(pick(x, 'TradeVolume')) || 0) / 1000, value: num(pick(x, 'TradeValue')) || 0 };
    }
    if (c.status === 'fulfilled') for (const x of c.value || []) {
      const code = String(pick(x, 'SecuritiesCompanyCode') || '').trim(), close = num(pick(x, 'Close')), ch = num(pick(x, 'Change'));
      if (!code || close === null || rows[code]) continue;
      const prev = ch !== null ? close - ch : null;
      rows[code] = { code, name: String(pick(x, 'CompanyName') || '').trim(), market: '上櫃', close, chg: ch, pct: prev ? ch / prev * 100 : null,
        vol: (num(pick(x, 'TradingShares')) || 0) / 1000, value: num(pick(x, 'TransactionAmount', 'TradingAmount')) || 0 };
    }
    if (b.status === 'fulfilled') for (const x of b.value || []) {
      const r = rows[String(x.Code || '').trim()];
      if (r) Object.assign(r, { pe: num(x.PEratio), yld: num(x.DividendYield), pb: num(x.PBratio) });
    }
    if (d.status === 'fulfilled') for (const x of d.value || []) {
      const r = rows[String(x.SecuritiesCompanyCode || '').trim()];
      if (r) Object.assign(r, { pe: num(x.PriceEarningRatio), yld: num(x.YieldRatio), pb: num(x.PriceBookRatio) });
    }
    if (e.status === 'fulfilled') for (const [k, v] of Object.entries(e.value)) if (rows[k]) rows[k].ind = v;
    const list = Object.values(rows);
    if (!list.length) throw (a.reason || c.reason || new DataError('全部個股的資料暫時抓不到'));
    const out = { rows: list, date, partial: [a, b, c, d].some(x => x.status === 'rejected'), noInd: e.status === 'rejected' };
    cache.set('alltw', out);
    return out;
  }
  /** 上市公司產業別（一週抓一次）：{代號: 產業名}。 */
  async function industries() {
    const hit = cache.get('ind', 7 * 864e5);
    if (hit) return hit;
    const j = await json(OA + 'opendata/t187ap03_L', { max: 6e6 });
    const o = {};
    for (const x of j || []) {
      const code = String(pick(x, '公司代號', 'Code') || '').trim(), ind = String(pick(x, '產業別', 'Industry') || '').trim();
      if (code && ind) o[code] = IND[ind.padStart(2, '0')] || ind;
    }
    if (!Object.keys(o).length) throw new DataError('產業別資料看不懂');
    cache.set('ind', o);
    return o;
  }
  /** 代號 → 中文名稱（找股票用，用快取的全部個股；沒有就用內建的熱門清單）。 */
  function names() {
    const o = {};
    for (const [c, n] of POPULAR_TW) o[c] = n;
    const a = cache.get('alltw', null);
    if (a) for (const r of a.rows) o[r.code] = r.name;
    return o;
  }

  // ════════════ 本益比、殖利率、淨值比（單一支） ════════════
  async function fundamentals(code) {
    if (isTw(code)) {
      const a = await allTw();
      const r = a.rows.find(x => x.code === code);
      return r ? { pe: r.pe ?? null, yld: r.yld ?? null, pb: r.pb ?? null, ind: r.ind || '', market: r.market, src: r.market === '上櫃' ? '櫃買中心' : '證交所', date: a.date } : {};
    }
    if (!hasFinnhub()) return { needKey: true };
    const key = 'fund.' + code, hit = cache.get(key, 12 * 3600e3);
    if (hit) return hit;
    const j = await json(`https://finnhub.io/api/v1/stock/metric?symbol=${encodeURIComponent(code.replace('-', '.'))}&metric=all`, { auth: 'finnhub' });
    const m = (j && j.metric) || {};
    const o = { pe: m.peTTM ?? m.peBasicExclExtraTTM ?? null, yld: m.currentDividendYieldTTM ?? m.dividendYieldIndicatedAnnual ?? null, pb: m.pbQuarterly ?? m.pbAnnual ?? null,
      cap: m.marketCapitalization ? m.marketCapitalization * 1e6 : null, hi52: m['52WeekHigh'] ?? null, lo52: m['52WeekLow'] ?? null, src: 'Finnhub' };
    cache.set(key, o);
    return o;
  }

  // ════════════ 三大法人（台股，最近 5 個交易日，單位：張） ════════════
  async function t86(iso) {   // 上市：一天一份全部股票
    const key = 't86.' + iso, hit = cache.get(key, null);
    if (hit) return hit;
    const j = await json(`https://www.twse.com.tw/rwd/zh/fund/T86?date=${dateKey(iso)}&selectType=ALLBUT0999&response=json`, { max: 6e6 });
    if (j.stat !== 'OK' || !j.data) return null;   // 沒開盤或還沒公布
    const f = j.fields || [];
    const at = (...need) => f.findIndex(x => need.every(n => x.includes(n)));
    let iF = at('外陸資買賣超股數', '不含'), iT = at('投信買賣超股數'), iD = f.findIndex(x => x.trim() === '自營商買賣超股數'), iS = at('三大法人買賣超股數');
    if (iF < 0) iF = 4; if (iT < 0) iT = 10; if (iD < 0) iD = 11; if (iS < 0) iS = f.length - 1;
    const m = {};
    for (const r of j.data) m[String(r[0]).trim()] = [num(r[iF]), num(r[iT]), num(r[iD]), num(r[iS])].map(v => v === null ? null : Math.round(v / 1000));
    cache.set(key, m);
    return m;
  }
  async function tpexInst(iso) {   // 上櫃
    const key = 'tpi.' + iso, hit = cache.get(key, null);
    if (hit) return hit;
    let rows = null, fields = null;
    try {
      const j = await json(`https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date=${iso.replace(/-/g, '/')}&response=json`, { max: 6e6 });
      const tb = (j.tables || [])[0];
      if (tb && tb.data && tb.data.length) { rows = tb.data; fields = tb.fields; }
    } catch (e) { /* 改用舊網址 */ }
    if (!rows) {
      const roc = `${+iso.slice(0, 4) - 1911}/${iso.slice(5, 7)}/${iso.slice(8, 10)}`;
      const j = await json(`https://www.tpex.org.tw/web/stock/3insti/daily_trade/3itrade_hedge_result.php?l=zh-tw&o=json&se=EW&t=D&d=${roc}`, { max: 6e6 });
      rows = j.aaData || [];
    }
    if (!rows.length) return null;
    // 欄位：代號, 名稱, 外資(不含外資自營商)買,賣,超, 外資自營商買,賣,超, 外資合計買,賣,超, 投信買,賣,超, 自營(自行)買,賣,超, 自營(避險)買,賣,超, 自營合計買,賣,超, 三大法人合計
    let iF = 10, iT = 13, iD = 22, iS = 23;
    if (fields && fields.length) {
      const fi = (...n) => fields.findIndex(x => n.every(k => String(x).includes(k)));
      const a = fi('外資及陸資', '買賣超'), b = fi('投信', '買賣超'), c = fi('自營商', '合計', '買賣超'), d = fi('三大法人');
      if (a >= 0) iF = a; if (b >= 0) iT = b; if (c >= 0) iD = c; if (d >= 0) iS = d;
    }
    const m = {};
    for (const r of rows) m[strip(r[0])] = [num(strip(r[iF])), num(strip(r[iT])), num(strip(r[iD])), num(strip(r[iS]))].map(v => v === null ? null : Math.round(v / 1000));
    cache.set(key, m);
    return m;
  }
  /** [{date, f, t, d, s}]（新的在前）；國定假日、還沒公布的那天自動跳過。 */
  async function inst(code, market) {
    const t = U.tw();
    let iso = t.min < 15 * 60 + 30 ? U.addDays(t.iso, -1) : t.iso;   // 法人資料大約 15:00～16:00 公布
    const out = [];
    const otc = market === '上櫃' || exch[code] === 'otc';
    for (let k = 0; k < 14 && out.length < 5; k++, iso = U.addDays(iso, -1)) {
      const wd = new Date(iso + 'T00:00:00Z').getUTCDay();
      if (wd === 0 || wd === 6) continue;
      const m = await (otc ? tpexInst(iso) : t86(iso)).catch(e => { if (!out.length && k < 3) throw e; return null; });
      if (!m) continue;
      const r = m[code];
      out.push(r ? { date: iso, f: r[0], t: r[1], d: r[2], s: r[3] } : { date: iso, f: 0, t: 0, d: 0, s: 0, none: true });
    }
    return out;
  }

  // ════════════ 除權息預告（跟生活助手同一套） ════════════
  async function dividends() {
    const hit = cache.get('div', 6 * 3600e3);
    if (hit) return hit;
    const out = [], errs = [];
    try {
      const j = await json('https://www.twse.com.tw/rwd/zh/exRight/TWT48U?response=json'), f = j.fields || [];
      for (const row of j.data || []) {
        const r = {};
        f.forEach((k, i) => { r[k] = row[i]; });
        const d = rocDate(r['除權除息日期'] || '');
        if (d) out.push({ date: d, code: String(r['股票代號'] ?? '').trim(), name: String(r['名稱'] ?? '').trim(), kind: '除' + String(r['除權息'] ?? '權息').trim(),
          cash: num(r['現金股利']) || 0, stock: num(r['無償配股率']) || 0, market: '上市' });
      }
    } catch (e) { errs.push(e); }
    try {
      for (const r of (await json('https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost')) || []) {
        const d = rocDate(r.ExRrightsExDividendDate || '');
        if (d) out.push({ date: d, code: String(r.SecuritiesCompanyCode ?? '').trim(), name: String(r.CompanyName ?? '').trim(),
          kind: '除' + String(r.ExRrightsExDividend || '權息').replace(/除/g, ''), cash: num(r.CashDividend) || 0, stock: num(r.StockDividendRatio) || 0, market: '上櫃' });
      }
    } catch (e) { errs.push(e); }
    if (!out.length && errs.length) throw errs[0];
    out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    cache.set('div', out);
    return out;
  }

  // ════════════ 個股新聞（Google 新聞 RSS） ════════════
  function parseRss(t) {
    const out = [];
    for (const blk of String(t).split(/<item[\s>]/).slice(1)) {
      const g = re => { const m = re.exec(blk); return m ? strip(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')) : ''; };
      const title = g(/<title>([\s\S]*?)<\/title>/), link = g(/<link>([\s\S]*?)<\/link>/), pub = Date.parse(g(/<pubDate>([\s\S]*?)<\/pubDate>/)) || 0;
      const source = g(/<source[^>]*>([\s\S]*?)<\/source>/);
      if (!title || !/^https:\/\//.test(link)) continue;
      out.push({ title: source && title.endsWith(' - ' + source) ? title.slice(0, -(source.length + 3)) : title, link, pub, source });
    }
    return out.sort((a, b) => b.pub - a.pub);
  }
  async function news(code, name) {
    const key = 'news.' + code, hit = cache.get(key, 20 * 60e3);
    if (hit) return hit;
    const q = isTw(code) ? `${name || code} ${code}` : `${code} ${name ? name.split(/[ ,]/)[0] : ''} 股價 OR 美股`;
    let list = parseRss(await http(`https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:14d')}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`));
    if (list.length < 3 && !isTw(code)) {
      try { list = list.concat(parseRss(await http(`https://news.google.com/rss/search?q=${encodeURIComponent(code + ' stock when:7d')}&hl=en-US&gl=US&ceid=US:en`))); } catch (e) { /* 有中文的就好 */ }
    }
    const seen = new Set();
    list = list.filter(x => !seen.has(x.title) && seen.add(x.title)).slice(0, 20);
    cache.set(key, list);
    return list;
  }

  // ════════════ 行事曆：除權息、法說會、財報（台股法定期限、美股財報日） ════════════
  async function conferences() {   // 公開資訊觀測站「法人說明會一覽表」，這個月和下個月，上市＋上櫃
    const hit = cache.get('conf', 12 * 3600e3);
    if (hit) return hit;
    const t = U.tw(), out = [];
    const months = [[t.y, t.m], t.m === 12 ? [t.y + 1, 1] : [t.y, t.m + 1]];
    let err = null, okAny = false;
    await limit(months.flatMap(([y, m]) => ['sii', 'otc'].map(typ => [y, m, typ])), 2, async ([y, m, typ]) => {
      try {
        const body = `encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=${typ}&year=${y - 1911}&month=${U.z(m)}&co_id=`;
        const h = await http('https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: 'https://mopsov.twse.com.tw/mops/web/t100sb02_1' } });
        okAny = true;
        for (const tr of h.split(/<tr[\s>]/i).slice(1)) {
          const td = tr.split(/<td[^>]*>/i).slice(1).map(x => strip(x.split(/<\/td>/i)[0]));
          if (td.length < 3 || !/^\d{4,6}$/.test(td[0])) continue;
          const d = rocDate(td[2]);
          if (d) out.push({ date: d, code: td[0], name: td[1], kind: '法說會', k: 'conf', text: [td[3], td[4]].filter(Boolean).join('・').slice(0, 60) });
        }
      } catch (e) { err = e; }
    });
    if (!okAny && err) throw err;
    cache.set('conf', out);
    return out;
  }
  // ---- 美股財報日 ----
  // 工廠改（12/26）：Nasdaq 常常掛著不回應（一頁要等 20 秒），以前會把整個行事曆卡住。
  // 現在台股先顯示，美股在背景查；查不到就用之前查到的，12 小時內不再自動試（手動按重新整理才試）。
  const US_ETF = new Set(('SPY QQQ VOO VTI IVV VT VXUS VEA VWO VUG VTV VYM VIG VNQ VGT SOXX SMH TLT IEF SHY BND AGG LQD HYG IWM DIA SCHD SCHB SCHG JEPI JEPQ QQQM QLD TQQQ SQQQ SOXL SOXS UPRO SPXL '
    + 'ARKK GLD IAU SLV USO XLK XLC XLY XLF XLV XLI XLP XLE XLU XLRE XLB EWT EWJ EEM EFA IEMG IEFA ACWI SGOV BIL RSP MGK IBIT').split(' '));
  /** ETF、基金、指數沒有財報，不用查。Yahoo 報價會說它是什麼（EQUITY＝股票）。 */
  const hasReport = c => !US_ETF.has(c) && !/^\^/.test(c) && !((Q[c] || {}).it && Q[c].it !== 'EQUITY');
  const NQ_FRESH = 12 * 3600e3, NQ_PAUSE = 12 * 3600e3, NQ_WAIT = 10e3;
  const usRow = (date, code, when) => ({ date, code, kind: '財報', k: 'earn', text: when === 'pre' ? '開盤前' : when === 'post' ? '收盤後' : '' });
  const usDays = () => {   // 接下來 30 個平日
    const out = [];
    for (let i = 0, d = U.tw().iso; i < 42 && out.length < 30; i++, d = U.addDays(d, 1)) { const wd = new Date(d + 'T00:00:00Z').getUTCDay(); if (wd && wd !== 6) out.push(d); }
    return out;
  };
  /** 手機裡已經有的（不連網路）。miss＝還有幾格沒有資料，old＝有用到過期的。 */
  function usSaved(syms) {
    const ev = [];
    let miss = 0, old = false;
    if (hasFinnhub()) {
      for (const s of syms) {
        const v = cache.get('ef.' + s, null);
        if (!v) { miss++; continue; }
        if (Date.now() - cache.at('ef.' + s) >= NQ_FRESH) old = true;
        for (const [d, w] of v) ev.push(usRow(d, s, w));
      }
      return { ev, miss, old, n: syms.length };
    }
    const days = usDays();
    for (const d of days) {
      const v = cache.get('nq.' + d, null);
      if (!v) { miss++; continue; }
      if (Date.now() - cache.at('nq.' + d) >= NQ_FRESH) old = true;
      for (const [s, tm] of v) if (syms.includes(s)) ev.push(usRow(d, s, /pre/.test(tm || '') ? 'pre' : /after/.test(tm || '') ? 'post' : ''));
    }
    return { ev, miss, old, n: days.length };
  }
  const waitMax = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new DataError('等太久沒回應')), ms); })]).finally(() => clearTimeout(t)); };
  /** Nasdaq 一天一頁。就算我們先不等了，晚一點真的回來還是會存起來下次用。 */
  function nasdaqDay(d) {
    const p = json(`https://api.nasdaq.com/api/calendar/earnings?date=${d}`, { headers: { Accept: 'application/json, text/plain, */*', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' } })
      .then(j => { if (!j || !j.data) throw new DataError('沒有資料'); cache.set('nq.' + d, (j.data.rows || []).map(x => [String(x.symbol || '').replace('.', '-'), x.time])); });
    p.catch(() => {});
    return waitMax(p, NQ_WAIT);
  }
  /** 完全連不上（1）停 12 小時；查到一半斷掉（2）停 1 小時就再補。 */
  const nqPaused = () => { const v = cache.get('nqDown', null); return !!v && Date.now() - cache.at('nqDown') < (v === 2 ? 3600e3 : NQ_PAUSE); };
  let usJob = null, usTried = 0;   // 同時只跑一個；手動重試至少隔 2 分鐘
  /** 背景更新美股財報日（存進快取）。沒有要更新、暫停中都直接回來。 */
  function usUpdate(syms, force) {
    if (usJob) return usJob.catch(() => {}).then(() => usUpdate(syms));   // 等前一個做完再看還缺什麼
    usJob = (async () => {
      if (hasFinnhub()) {   // 有金鑰：一支一支查（一次查全部會被截掉一部分）
        const today = U.tw().iso, to = U.addDays(today, 45);
        const todo = syms.filter(s => !cache.get('ef.' + s, force ? 10 * 60e3 : NQ_FRESH)).slice(0, 50);
        const res = await limit(todo, 2, async s => {
          const j = await waitMax(json(`https://finnhub.io/api/v1/calendar/earnings?from=${today}&to=${to}&symbol=${encodeURIComponent(s.replace('-', '.'))}`, { auth: 'finnhub' }), 15e3);
          if (!j || !Array.isArray(j.earningsCalendar)) throw new DataError('資料格式看不懂');
          cache.set('ef.' + s, j.earningsCalendar.filter(x => rocDate(x.date)).map(x => [x.date, /^bm/.test(x.hour || '') ? 'pre' : x.hour === 'amc' ? 'post' : '']));   // bmo＝開盤前、amc＝收盤後
        });
        const bad = res.find(r => r && r.__err);
        if (bad) throw bad.__err;
        return;
      }
      const todo = usDays().filter(d => !cache.get('nq.' + d, NQ_FRESH));
      if (!todo.length) return;
      if (nqPaused() && !(force && Date.now() - usTried > 120e3)) throw new DataError('Nasdaq 沒有回應');
      usTried = Date.now();
      let got = 0, bad = 0;
      try {
        await nasdaqDay(todo.shift());   // 先試一頁，不通就不浪費時間
        got = 1;
        await limit(todo, 2, async d => { if (bad) return; try { await nasdaqDay(d); } catch (e) { bad++; } });
        if (bad) throw new DataError('Nasdaq 有幾天沒有回應');
        localStorage.removeItem('c.nqDown');
      } catch (e) { cache.set('nqDown', got ? 2 : 1); throw e; }
      finally {   // 過去的日子用不到了
        const t = U.tw().iso;
        Object.keys(localStorage).filter(k => /^c\.nq\.\d{4}-/.test(k) && k.slice(5) < t).forEach(k => localStorage.removeItem(k));
      }
    })().finally(() => { usJob = null; });
    usJob.catch(() => {});
    return usJob;
  }
  /** 台股財報、月營收的法定最晚公布日（不是每家公司的實際日期）。 */
  function lawDates(fromIso, toIso) {
    const out = [];
    const y0 = +fromIso.slice(0, 4);
    for (const y of [y0, y0 + 1]) {
      for (let m = 1; m <= 12; m++) out.push({ date: `${y}-${U.z(m)}-10`, kind: '月營收', k: 'law', text: `上市櫃公司公布 ${m === 1 ? 12 : m - 1} 月營收的最後一天`, code: '' });
      out.push({ date: `${y}-03-31`, kind: '年報', k: 'law', text: `去年全年財報公布期限`, code: '' });
      out.push({ date: `${y}-05-15`, kind: '財報', k: 'law', text: `第 1 季財報公布期限`, code: '' });
      out.push({ date: `${y}-08-14`, kind: '財報', k: 'law', text: `第 2 季財報公布期限`, code: '' });
      out.push({ date: `${y}-11-14`, kind: '財報', k: 'law', text: `第 3 季財報公布期限`, code: '' });
    }
    return out.filter(e => e.date >= fromIso && e.date <= toIso);
  }
  const calMine = () => [...new Set(S().watch.concat(S().holdings.map(h => h.code)))];
  const calKey = () => calMine().sort().join(',') + (hasFinnhub() ? '|f' : '');
  /** 你的自選股和持股接下來 45 天的事。台股查完就先給畫面（onUpd），美股財報日在背景查、好了再給一次。
      回傳 {events, errs, us, key, at}；us＝none 不用查／wait 查詢中／ok／old 用之前查到的／fail 沒查到。同時存一份給背景工作（前一天提醒）。 */
  async function calendar(onUpd, force) {
    const mine = calMine(), key = calKey();
    const tw = mine.filter(isTw), us = mine.filter(c => !isTw(c) && hasReport(c));
    const today = U.tw().iso, to = U.addDays(today, 45);
    const errs = [];
    let usErr = '';
    const usP = us.length ? usUpdate(us, force).then(() => true, e => { usErr = e.message; return false; }) : null;
    const [dv, cf] = await Promise.all([
      tw.length ? dividends().catch(e => { errs.push('除權息：' + e.message); return []; }) : [],
      tw.length ? conferences().catch(e => { errs.push('法說會：' + e.message); return []; }) : [],
    ]);
    const nm = names();
    const twEv = []
      .concat(dv.filter(x => tw.includes(x.code)).map(x => Object.assign({}, x, { k: 'div', text: [x.cash ? `現金股利 ${+(+x.cash).toFixed(4)} 元` : '', x.stock ? `每張配 ${+(x.stock * 1000).toFixed(2)} 股` : ''].filter(Boolean).join('・') })))
      .concat(cf.filter(x => tw.includes(x.code)));
    const build = state => {
      const sv = us.length ? usSaved(us) : { ev: [], miss: 0, old: false, n: 0 };
      const seen = new Set();
      const uniq = twEv.concat(sv.ev.map(x => Object.assign({ name: US_ZH[x.code] || '' }, x)))
        .filter(x => x.date >= today && x.date <= to)
        .map(x => Object.assign({ name: nm[x.code] || (Q[x.code] || {}).name || '' }, x))
        .filter(x => { const k = x.date + x.code + x.kind; return !seen.has(k) && seen.add(k); });
      Native.set('calendar', uniq.map(x => ({ date: x.date, code: x.code, name: x.name, kind: x.kind, text: x.text || '', cash: x.cash || 0 })));
      const all = uniq.concat(tw.length ? lawDates(today, to) : []).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.code || '~') < (b.code || '~') ? -1 : 1));
      const st = !us.length ? 'none' : state !== 'fail' ? state : sv.miss === sv.n ? 'fail' : 'old';
      const out = { events: all, errs, us: st, usErr, key, at: Date.now() };
      if (st !== 'wait') cache.set('calview', out);
      return out;
    };
    if (usP) {
      const quick = await Promise.race([usP, new Promise(r => setTimeout(() => r(null), 30))]);   // 不用連網路的（已經有、暫停中）馬上就知道
      if (quick !== null) return give(build(quick ? 'ok' : 'fail'));
      give(build('wait'));
      return give(build(await usP ? 'ok' : 'fail'));
    }
    return give(build('none'));
    function give(o) { if (onUpd) onUpd(o); return o; }
  }

  // ════════════ 大盤 ════════════
  const US_IDX = [['^DJI', '道瓊工業'], ['^GSPC', 'S&P 500'], ['^IXIC', '那斯達克'], ['^SOX', '費城半導體']];
  async function indices() {
    const out = {};
    const [tw, ...us] = await Promise.allSettled([twQuotes(['t00', 'o00'])].concat(US_IDX.map(([s]) => yahoo(s, '1d', '1d'))));
    if (tw.status === 'fulfilled') {
      if (tw.value.t00) out.t00 = Object.assign(tw.value.t00, { code: 't00', name: '加權指數' });
      if (tw.value.o00) out.o00 = Object.assign(tw.value.o00, { code: 'o00', name: '櫃買指數' });
    }
    us.forEach((r, i) => {
      if (r.status !== 'fulfilled') return;
      const m = r.value.meta;
      out[US_IDX[i][0]] = { code: US_IDX[i][0], name: US_IDX[i][1], price: m.regularMarketPrice, prev: m.previousClose ?? m.chartPreviousClose, t: Date.now() };
    });
    if (!Object.keys(out).length) throw (tw.reason || new DataError('大盤指數暫時抓不到'));
    return out;
  }

  // ════════════ 熱力圖 ════════════
  /** 台股（上市）類股：大小＝成交值，顏色＝成交值加權的漲跌幅。盤中用每類成交值最大的 6 支即時報價估算。 */
  async function heatTw(live) {
    const a = await allTw();
    const by = {};
    for (const r of a.rows) {
      if (r.market !== '上市' || !r.ind || !r.value || r.pct === null) continue;
      (by[r.ind] = by[r.ind] || []).push(Object.assign({}, r));
    }
    let liveOk = false;
    if (live) {
      const codes = [];
      for (const ms of Object.values(by)) ms.sort((x, y) => y.value - x.value).slice(0, 6).forEach(m => codes.push(m.code));
      try {
        const q = await twQuotes(codes);
        for (const ms of Object.values(by)) for (const m of ms) {
          const x = q[m.code];
          if (x && x.prev) { m.pct = (x.price - x.prev) / x.prev * 100; m.live = true; m.close = x.price; }
        }
        liveOk = Object.keys(q).length > 0;
      } catch (e) { /* 用收盤 */ }
    }
    const sectors = Object.entries(by).map(([name, ms]) => {
      ms.sort((x, y) => y.value - x.value);
      const use = liveOk ? ms.filter(m => m.live) : ms;
      const w = use.reduce((s, m) => s + m.value, 0) || 1;
      return { name, value: ms.reduce((s, m) => s + m.value, 0), pct: use.reduce((s, m) => s + m.pct * m.value, 0) / w, members: ms };
    }).sort((x, y) => y.value - x.value);
    if (!sectors.length) throw new DataError(a.noInd ? '產業別資料抓不到，熱力圖排不出來' : '收盤資料抓不到');
    return { sectors, date: a.date, live: liveOk };
  }
  const US_SECT = [
    ['XLK', '科技', ['AAPL', 'MSFT', 'NVDA', 'AVGO', 'ORCL', 'AMD', 'CRM', 'ADBE']], ['XLC', '通訊', ['GOOGL', 'META', 'NFLX', 'TMUS', 'DIS', 'VZ']],
    ['XLY', '非必需消費', ['AMZN', 'TSLA', 'HD', 'MCD', 'NKE', 'SBUX']], ['XLF', '金融', ['BRK-B', 'JPM', 'V', 'MA', 'BAC', 'GS']],
    ['XLV', '醫療保健', ['LLY', 'UNH', 'JNJ', 'ABBV', 'MRK', 'PFE']], ['XLI', '工業', ['GE', 'CAT', 'RTX', 'UBER', 'BA', 'HON']],
    ['XLP', '必需消費', ['WMT', 'COST', 'PG', 'KO', 'PEP', 'PM']], ['XLE', '能源', ['XOM', 'CVX', 'COP', 'EOG', 'SLB', 'OXY']],
    ['XLU', '公用事業', ['NEE', 'SO', 'DUK', 'CEG', 'AEP', 'D']], ['XLRE', '房地產', ['PLD', 'AMT', 'EQIX', 'WELL', 'SPG', 'O']],
    ['XLB', '原物料', ['LIN', 'SHW', 'APD', 'FCX', 'ECL', 'NEM']],
  ];
  const US_W = { XLK: 31, XLC: 9, XLY: 10, XLF: 13, XLV: 10, XLI: 8, XLP: 6, XLE: 3.5, XLU: 2.5, XLRE: 2.2, XLB: 2 };   // 大約的市值比重（%），決定方塊大小
  async function heatUs() {
    const q = await usQuotes(US_SECT.map(x => x[0]));
    return { sectors: US_SECT.map(([etf, name, members]) => { const x = q[etf]; return { name, etf, value: US_W[etf], pct: x && x.prev ? (x.price - x.prev) / x.prev * 100 : null, members }; }).filter(s => s.pct !== null), live: U.usOpen() };
  }
  async function heatUsMembers(syms) {
    const q = await usQuotes(syms);
    return syms.filter(s => q[s]).map((s, i) => ({ code: s, name: US_ZH[s] || s, value: syms.length - i, pct: q[s].prev ? (q[s].price - q[s].prev) / q[s].prev * 100 : 0, close: q[s].price }));
  }

  // ════════════ 選股（台股） ════════════
  async function screen(f) {
    const a = await allTw();
    let rows = a.rows.filter(r => !/^0/.test(r.code) || f.etf);   // 預設不含 ETF（本益比、殖利率的意思不一樣）
    if (f.market) rows = rows.filter(r => r.market === f.market);
    if (f.ind) rows = rows.filter(r => r.ind === f.ind);
    const has = v => v !== null && v !== undefined && v !== '';
    if (has(f.yldMin)) rows = rows.filter(r => r.yld !== null && r.yld !== undefined && r.yld >= +f.yldMin);
    if (has(f.peMax)) rows = rows.filter(r => r.pe && r.pe > 0 && r.pe <= +f.peMax);
    if (has(f.pbMax)) rows = rows.filter(r => r.pb && r.pb > 0 && r.pb <= +f.pbMax);
    if (has(f.pxMin)) rows = rows.filter(r => r.close >= +f.pxMin);
    if (has(f.pxMax)) rows = rows.filter(r => r.close <= +f.pxMax);
    if (has(f.volMin)) rows = rows.filter(r => r.vol >= +f.volMin);
    const key = f.sort || 'yld', dir = key === 'pe' || key === 'pb' ? 1 : -1;
    rows.sort((x, y) => ((x[key] ?? (dir > 0 ? 1e9 : -1e9)) - (y[key] ?? (dir > 0 ? 1e9 : -1e9))) * dir);
    return { rows, total: rows.length, date: a.date, partial: a.partial };
  }

  // ════════════ 找股票 ════════════
  const POPULAR_TW = [['0050', '元大台灣50'], ['006208', '富邦台50'], ['0056', '元大高股息'], ['00878', '國泰永續高股息'], ['00919', '群益台灣精選高息'], ['00929', '復華台灣科技優息'],
    ['00940', '元大台灣價值高息'], ['00713', '元大台灣高息低波'], ['00881', '國泰台灣5G+'], ['00646', '元大S&P500'], ['00662', '富邦NASDAQ'], ['00679B', '元大美債20年'],
    ['2330', '台積電'], ['2317', '鴻海'], ['2454', '聯發科'], ['2308', '台達電'], ['2382', '廣達'], ['3711', '日月光投控'], ['2303', '聯電'], ['2412', '中華電'],
    ['2881', '富邦金'], ['2882', '國泰金'], ['2891', '中信金'], ['2886', '兆豐金'], ['2884', '玉山金'], ['2892', '第一金'], ['5880', '合庫金'], ['2002', '中鋼'],
    ['1301', '台塑'], ['2603', '長榮'], ['2609', '陽明'], ['3008', '大立光'], ['2357', '華碩'], ['2379', '瑞昱'], ['3034', '聯詠'], ['2345', '智邦'], ['3231', '緯創'],
    ['6669', '緯穎'], ['1216', '統一'], ['2912', '統一超'], ['2207', '和泰車']];
  const US_ZH = { AAPL: '蘋果', MSFT: '微軟', NVDA: '輝達', GOOGL: 'Alphabet', GOOG: 'Alphabet', AMZN: '亞馬遜', META: 'Meta', TSLA: '特斯拉', AVGO: '博通',
    TSM: '台積電ADR', AMD: '超微', INTC: '英特爾', NFLX: 'Netflix', ORCL: '甲骨文', QCOM: '高通', MU: '美光', ASML: '艾司摩爾', 'BRK-B': '波克夏',
    JPM: '摩根大通', V: 'Visa', MA: '萬事達', KO: '可口可樂', COST: '好市多', WMT: '沃爾瑪', DIS: '迪士尼', NKE: 'Nike', SBUX: '星巴克', PLTR: 'Palantir',
    SPY: 'S&P500 ETF', QQQ: '那斯達克100 ETF', VOO: 'Vanguard S&P500', VTI: '美股全市場ETF', SOXX: '半導體ETF', SMH: '半導體ETF', TLT: '20年美債ETF',
    LLY: '禮來', UNH: '聯合健康', XOM: '埃克森美孚', CVX: '雪佛龍', CRM: 'Salesforce', ADBE: 'Adobe', ARM: 'ARM', SMCI: '美超微', DELL: '戴爾' };
  function search(q) {
    q = String(q || '').trim().toUpperCase();
    if (!q) return [];
    const nm = names(), out = [];
    for (const [c, n] of Object.entries(nm)) if (c.startsWith(q) || String(n).toUpperCase().includes(q)) out.push([c, n]);
    for (const [c, n] of Object.entries(US_ZH)) if (c.startsWith(q) || n.toUpperCase().includes(q)) out.push([c, n]);
    const seen = new Set();
    const cjk = /[\u4e00-\u9fff]/.test(q);
    const rank = ([c]) => (c === q ? 0 : c.startsWith(q) ? 1 : 2) * 10 + (cjk && !isTw(c) ? 5 : 0);
    const res = out.filter(([c]) => !seen.has(c) && seen.add(c)).sort((a, b) => rank(a) - rank(b) || a[0].length - b[0].length).slice(0, 30);
    const qq = q.replace('.', '-');
    if (!seen.has(qq) && /^(\d{4,6}[A-Z]?|[A-Z][A-Z\-]{0,6})$/.test(qq)) res.unshift([qq, '']);
    return res;
  }
  /** 貼上的代號清單 → 代號陣列（跟生活助手「貼上自選股代號」同一個格式：空白、逗號、換行分開）。 */
  function parseCodes(text) {
    const t = String(text || '').toUpperCase();
    const tw = t.match(/\b[0-9]{4,6}[A-Z]?\b/g) || [];
    const us = (t.replace(/\b[0-9]{4,6}[A-Z]?\b/g, ' ').match(/\b[A-Z][A-Z]{0,4}(?:[.\-][A-Z])?\b/g) || []).filter(x => !/^(TW|TWO|US|ETF|OR|AND)$/.test(x)).map(x => x.replace('.', '-'));   // BRK.B → BRK-B（Yahoo 的寫法）
    return [...new Set(tw.concat(us))];
  }

  return { DataError, http, json, limit, rocDate, strip, parseMis, parseYahoo, parseRss, twQuotes, usQuotes, quotes, Q, chart, fx, fxOld, allTw, industries, names,
    fundamentals, inst, t86, dividends, news, conferences, usUpdate, usSaved, hasReport, lawDates, calendar, calKey, indices, heatTw, heatUs, heatUsMembers, US_SECT, screen, search, parseCodes,
    POPULAR_TW, US_ZH, IND, hasFinnhub, exch, ysym };
})();
if (typeof module !== 'undefined') module.exports = D;
