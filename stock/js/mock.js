/* 只有在電腦瀏覽器（沒有 App 外殼）打開時才會載入：用假的回應測試畫面和解析。手機上不會用到。
   格式照各網站真正的回應寫（欄位名稱一樣），數字是假的。 */
(() => {
  const rnd = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(42);
  const BASE = { '2330': ['台積電', 1085, 'tse'], '0050': ['元大台灣50', 196.5, 'tse'], '00878': ['國泰永續高股息', 22.35, 'tse'], '2317': ['鴻海', 228, 'tse'],
    '6488': ['環球晶', 412, 'otc'], '2454': ['聯發科', 1390, 'tse'], '2882': ['國泰金', 66.8, 'tse'], '0056': ['元大高股息', 36.1, 'tse'], t00: ['發行量加權股價指數', 27815.2, 'tse'], o00: ['櫃買指數', 268.4, 'otc'] };
  const US = { AAPL: 251.3, NVDA: 182.4, MSFT: 488.2, TSLA: 412.7, '^DJI': 48120.5, '^GSPC': 6812.3, '^IXIC': 23410.8, '^SOX': 7120.4,
    XLK: 290, XLC: 115, XLY: 230, XLF: 54, XLV: 145, XLI: 150, XLP: 80, XLE: 92, XLU: 83, XLRE: 42, XLB: 90 };
  const drift = {};
  const quoteOf = c => { drift[c] = (drift[c] || 0) + (rnd() - 0.5) * 0.004; return drift[c]; };
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
  const ok = (body) => ({ status: 200, body: typeof body === 'string' ? body : JSON.stringify(body) });

  function mis(url) {
    const ex = decodeURIComponent(/ex_ch=([^&]+)/.exec(url)[1]).split('|');
    const arr = [];
    for (const e of ex) {
      const m = /^(tse|otc)_([0-9a-z]+)\.tw$/.exec(e);
      if (!m) continue;
      const code = m[2].toUpperCase(), b = BASE[m[2]] || BASE[code];
      if (!b || b[2] !== m[1]) continue;
      const y = b[1], z = +(y * (1 + 0.01 + quoteOf(code))).toFixed(2);
      arr.push({ c: m[2], n: b[0], ex: m[1], z: String(z), y: String(y), o: String(y), h: String(+(z * 1.01).toFixed(2)), l: String(+(y * 0.99).toFixed(2)), v: String(Math.round(rnd() * 30000)),
        b: `${(z - 0.5).toFixed(2)}_${(z - 1).toFixed(2)}_${(z - 1.5).toFixed(2)}_${(z - 2).toFixed(2)}_${(z - 2.5).toFixed(2)}_`, g: '120_88_301_45_77_',
        a: `${(z + 0.5).toFixed(2)}_${(z + 1).toFixed(2)}_${(z + 1.5).toFixed(2)}_${(z + 2).toFixed(2)}_${(z + 2.5).toFixed(2)}_`, f: '56_99_12_400_31_',
        u: String(+(y * 1.1).toFixed(2)), w: String(+(y * 0.9).toFixed(2)), d: today, t: '13:30:00' });
    }
    return ok({ msgArray: arr, rtcode: '0000' });
  }
  function chart(url) {
    const sym = decodeURIComponent(/chart\/([^?]+)/.exec(url)[1]);
    const iv = /interval=([^&]+)/.exec(url)[1], range = /range=([^&]+)/.exec(url)[1];
    const code = sym.replace(/\.TWO?$/, '');
    const b = BASE[code] ? BASE[code][1] : US[sym] || US[code];
    if (!b || (sym.endsWith('.TWO') && BASE[code] && BASE[code][2] !== 'otc') || (sym.endsWith('.TW') && BASE[code] && BASE[code][2] !== 'tse'))
      return { status: 404, body: JSON.stringify({ chart: { result: null, error: { code: 'Not Found' } } }) };
    const n = range === '1d' ? (iv === '1d' ? 1 : 270) : iv === '1d' ? 250 : iv === '1wk' ? 260 : 200;
    const step = iv === '1m' ? 60 : iv === '2m' ? 120 : iv === '1d' ? 86400 : iv === '1wk' ? 604800 : 2592000;
    const d0 = new Date(); d0.setUTCHours(0, 0, 0, 0);
    const start = range === '1d' ? (BASE[code] ? d0 / 1000 + 3600 : d0 / 1000 - 86400 + 14.5 * 3600) : Math.floor(Date.now() / 1000) - n * step;
    const ts = [], o = [], h = [], l = [], c = [], v = [];
    let p = b * (range === '1d' ? 1 : 0.75);
    for (let i = 0; i < n; i++) {
      const np = p * (1 + (rnd() - 0.48) * (range === '1d' ? 0.002 : 0.025));
      ts.push(start + i * step); o.push(p); c.push(np); h.push(Math.max(p, np) * 1.004); l.push(Math.min(p, np) * 0.996); v.push(Math.round(rnd() * 3e7)); p = np;
    }
    return ok({ chart: { result: [{ meta: { symbol: sym, regularMarketPrice: c[c.length - 1], chartPreviousClose: b * 0.995, previousClose: b * 0.995, gmtoffset: BASE[code] ? 28800 : -18000,
      fiftyTwoWeekHigh: b * 1.3, fiftyTwoWeekLow: b * 0.7, longName: sym === 'AAPL' ? 'Apple Inc.' : sym, regularMarketDayHigh: b * 1.02, regularMarketDayLow: b * 0.98, regularMarketVolume: 51234567 },
      timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null } });
  }
  const IND = ['24', '24', '25', '17', '28', '26', '15', '03', '02', '27'];
  function dayAll() {
    const out = [];
    for (let i = 0; i < 300; i++) {
      const code = String(1101 + i * 17).slice(0, 4), close = 20 + rnd() * 500, ch = (rnd() - 0.45) * close * 0.05;
      out.push({ Date: '1151219', Code: code, Name: '公司' + code, TradeVolume: String(Math.round(rnd() * 5e7)), TradeValue: String(Math.round(rnd() * 5e9)), OpeningPrice: close.toFixed(2),
        HighestPrice: (close * 1.02).toFixed(2), LowestPrice: (close * 0.98).toFixed(2), ClosingPrice: close.toFixed(2), Change: ch.toFixed(4), Transaction: '1234' });
    }
    out.push({ Date: '1151219', Code: '2330', Name: '台積電', TradeVolume: '35123456', TradeValue: '38000000000', ClosingPrice: '1085.00', Change: '15.0000' });
    out.push({ Date: '1151219', Code: '0050', Name: '元大台灣50', TradeVolume: '12123456', TradeValue: '2400000000', ClosingPrice: '196.50', Change: '1.2000' });
    return out;
  }
  const RSS = `<?xml version="1.0"?><rss><channel><item><title>台積電法說會釋利多 外資連三買 - 經濟日報</title><link>https://news.google.com/rss/articles/abc</link><pubDate>${new Date(Date.now() - 3600e3).toUTCString()}</pubDate><source url="https://money.udn.com">經濟日報</source></item>
    <item><title><![CDATA[AI 需求強勁，半導體族群走揚 &amp; 創高]]></title><link>https://news.google.com/rss/articles/def</link><pubDate>${new Date(Date.now() - 7200e3).toUTCString()}</pubDate><source url="https://www.cna.com.tw">中央社</source></item></channel></rss>`;
  window.MOCK_HTTP = (url, opts) => {
    if (url.includes('mis.twse.com.tw')) return mis(url);
    if (url.includes('finance.yahoo.com/v8/finance/chart')) return chart(url);
    if (url.includes('STOCK_DAY_ALL')) return ok(dayAll());
    if (url.includes('BWIBBU_ALL')) return ok(dayAll().map(x => ({ Code: x.Code, Name: x.Name, PEratio: (5 + rnd() * 30).toFixed(2), DividendYield: (rnd() * 8).toFixed(2), PBratio: (0.5 + rnd() * 4).toFixed(2) })));
    if (url.includes('t187ap03_L')) return ok(dayAll().map((x, i) => ({ 公司代號: x.Code, 公司簡稱: x.Name, 產業別: x.Code === '2330' ? '24' : IND[i % IND.length] })));
    if (url.includes('tpex_mainboard_daily_close_quotes')) return ok([{ Date: '1151219', SecuritiesCompanyCode: '6488', CompanyName: '環球晶', Close: '412.00', Change: '-3.50', TradingShares: '1234000', TransactionAmount: '500000000' }]);
    if (url.includes('tpex_mainboard_peratio_analysis')) return ok([{ SecuritiesCompanyCode: '6488', CompanyName: '環球晶', PriceEarningRatio: '18.5', YieldRatio: '3.2', PriceBookRatio: '2.1' }]);
    if (url.includes('/fund/T86')) {
      const d = /date=(\d+)/.exec(url)[1];
      const wd = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00Z`).getUTCDay();
      if (wd === 0 || wd === 6) return ok({ stat: '很抱歉，沒有符合條件的資料!' });
      return ok({ stat: 'OK', fields: ['證券代號', '證券名稱', '外陸資買進股數(不含外資自營商)', '外陸資賣出股數(不含外資自營商)', '外陸資買賣超股數(不含外資自營商)', '外資自營商買進股數', '外資自營商賣出股數', '外資自營商買賣超股數', '投信買進股數', '投信賣出股數', '投信買賣超股數', '自營商買賣超股數', '自營商買進股數(自行買賣)', '自營商賣出股數(自行買賣)', '自營商買賣超股數(自行買賣)', '自營商買進股數(避險)', '自營商賣出股數(避險)', '自營商買賣超股數(避險)', '三大法人買賣超股數'],
        data: [['2330', '台積電', '1', '1', String(Math.round((rnd() - 0.4) * 2e7)), '0', '0', '0', '1', '1', String(Math.round((rnd() - 0.5) * 2e6)), String(Math.round((rnd() - 0.5) * 1e6)), '0', '0', '0', '0', '0', '0', '12,345,000'], ['0050', '元大台灣50', '1', '1', '-2,000,000', '0', '0', '0', '1', '1', '300,000', '-50,000', '0', '0', '0', '0', '0', '0', '-1,750,000']] });
    }
    if (url.includes('TWT48U')) return ok({ stat: 'OK', fields: ['除權除息日期', '股票代號', '名稱', '除權息', '無償配股率', '現金增資配股率', '現金增資認購價', '現金股利'], data: [['115年12月22日', '2330', '台積電', '息', '', '', '', '5.0'], ['115年12月30日', '00878', '國泰永續高股息', '息', '', '', '', '0.4']] });
    if (url.includes('tpex_exright_prepost')) return ok([]);
    if (url.includes('news.google.com')) return ok(RSS);
    if (url.includes('rate.bot.com.tw')) return ok('\uFEFF幣別,匯率,現金,即期,遠期10天,遠期30天,遠期60天,遠期90天,遠期120天,遠期150天,遠期180天,匯率,現金,即期,遠期10天\nUSD,本行買入,31.93,32.255,32.2,32.1,32.0,31.9,31.8,31.7,31.6,本行賣出,32.6,32.405,32.35');
    if (url.includes('api.nasdaq.com')) return ok({ data: { rows: url.includes('date=' + new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10)) ? [{ symbol: 'NVDA', name: 'NVIDIA', time: 'time-after-hours' }] : [] } });
    if (url.includes('mopsov.twse.com.tw')) return ok(`<table><tr class='even'><td>2330</td><td>台積電</td><td>115/12/26</td><td>14:00</td><td>台北君悅</td><td>說明營運狀況</td></tr></table>`);
    return { err: '電腦預覽沒有這個網址的假資料' };
  };
  window.MOCK_AI = () => ({ ok: true, model: 'mock', text: JSON.stringify({ summary: '近期站上月線，法人偏買，但股價接近一年高點。', analysts: [{ role: '技術面', text: '收盤在 MA20 之上，60 日漲幅 12%。' }, { role: '籌碼面', text: '外資連 3 天買超。' }],
    bull: [{ point: '外資連續買超', basis: '三大法人表' }, { point: '新聞提到 AI 需求強', basis: '新聞標題' }], bear: [{ point: '距一年高點只差 2%', basis: '日線' }, { point: '建議逢高調節', basis: '測試過濾' }],
    debate: [{ side: '多方', text: '法人買盤延續' }, { side: '空方', text: '高檔量縮要小心' }], risks: ['美股科技股回檔'], watch: ['下個月營收'] }) });
})();
