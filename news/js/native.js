/* 和手機（Java）溝通。window.NB 是 MainActivity.Bridge；在電腦瀏覽器打開時用假的資料，方便看版面。 */
const Native = (() => {
  const pending = {};
  let seq = 0;
  window.__cb = (id, v) => { const f = pending[id]; delete pending[id]; if (f) f(v); };
  const nb = window.NB || null;
  const call = (fn, ...args) => new Promise(res => { const id = 'c' + (++seq); pending[id] = res; nb[fn](id, ...args); });
  const J = s => { try { return JSON.parse(s); } catch (e) { return null; } };

  if (nb) {
    return {
      real: true,
      config: () => J(nb.config()) || {},
      setConfig: c => nb.setConfig(JSON.stringify(c)),
      today: () => nb.today(),
      list: (kind, days) => J(nb.list(kind, days || 7)) || [],
      item: id => J(nb.item(id)),
      setFlag: (id, col, on) => nb.setFlag(id, col, !!on),
      progress: (id, p, n, done) => nb.progress(id, p | 0, n | 0, !!done),
      clearHistory: id => nb.clearHistory(id || ''),
      markAll: (ids, read) => nb.markAll(JSON.stringify(ids), !!read),
      deleteItem: id => nb.deleteItem(id),
      updating: () => nb.updating(),
      update: what => call('update', what || 'all'),
      refetch: id => call('refetch', id),
      stats: () => J(nb.stats()) || {},
      cleanupNow: () => call('cleanupNow'),
      clearAll: keepFav => call('clearAll', !!keepFav),
      setKey: v => nb.setKey(v),
      keyHint: () => nb.keyHint(),
      testKey: () => call('testKey'),
      notifState: () => nb.notifState(),
      askNotif: () => call('askNotif'),
      openUrl: u => nb.openUrl(u),
      bars: dark => nb.bars(!!dark),
      immersive: on => nb.immersive(!!on),
      readerOpen: on => nb.readerOpen(!!on),
      version: () => nb.version(),
      night: () => nb.nightMode(),
      // ---- 第2版 ----
      search: q => J(nb.search(q)) || [],
      sources: () => J(nb.sources()) || { list: [], health: {} },
      towns: () => J(nb.towns()) || {},
      aqiSites: () => J(nb.aqiSites()) || [],
      aiStatus: () => J(nb.aiStatus()) || {},
      setSecret: (n, v) => nb.setSecret(n, v),
      secretHint: n => nb.secretHint(n),
      covers: () => J(nb.covers()) || [],
      alt: (url, source, title) => call('alt', url, source, title),
      terms: id => call('terms', id),
      wikiSummary: t => call('wikiSummary', t),
      ttsPlay: (list, from) => nb.ttsPlay(JSON.stringify(list), from | 0),
      ttsPause: () => nb.ttsPause(),
      ttsResume: () => nb.ttsResume(),
      ttsNext: () => nb.ttsNext(),
      ttsStop: () => nb.ttsStop(),
      ttsState: () => J(nb.ttsState()) || {},
      exportFavs: () => call('exportFavs'),
      importFavs: () => call('importFavs'),
      share: (t, u) => nb.share(t || '', u || ''),
      dailyDone: () => nb.dailyDone(),
    };
  }

  // ---------- 電腦上預覽用的假資料 ----------
  const LS = { get: (k, d) => J(localStorage.getItem(k)) ?? d, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };
  const day = new Date().toISOString().slice(0, 10);
  const para = '這是一段示範內文，用來看翻頁的版面和斷頁。實際的 App 會在早上抓整篇報導，存在手機裡，打開時不用再連網。'
    + '每一頁的高度剛好塞滿螢幕，字體大小改變時會重新分頁，翻到最後一頁再往下翻就是下一則。';
  const mk = (i, kind) => {
    const blocks = [];
    for (let k = 0; k < 14; k++) {
      if (k === 4) blocks.push({ t: 'h', x: '小標：事情的來龍去脈' });
      if (k === 7) blocks.push({ t: 'q', x: '「這是一段引言，會用不一樣的樣式顯示。」' });
      blocks.push({ t: 'p', x: para + (k % 3 ? para : '') });
    }
    return {
      id: kind + i, kind, day, rank: i, cat: kind === 'wiki' ? ['科學', '歷史', '天文'][i % 3] : ['科技', '產經', '國際', '生活'][i % 4],
      source: kind === 'wiki' ? '維基百科' : (i % 2 ? '公視' : '中央社'), title: (kind === 'wiki' ? '知識卡示範條目 ' : '示範新聞標題，長度大概二十個字左右 ') + (i + 1),
      url: 'https://example.com/', pub: Date.now() - i * 3600e3, full: i !== 3, fav: false, read: false, thumb: '', readAt: 0, page: 0, pages: 0, fetched: Date.now(),
      summary: ['第一點重點，用一句話說完。', '第二點重點，用一句話說完。', '第三點重點，用一句話說完。'], sumBy: 'lead',
      minutes: 3, blocks: i === 3 ? [{ t: 'p', x: '這篇只拿得到前言。' }] : blocks,
      license: kind === 'wiki' ? '內容取自中文維基百科，依 CC BY-SA 4.0 授權使用。' : '',
    };
  };
  const mkDigest = () => ({ id: 'dg' + day.replace(/-/g, ''), kind: 'digest', day, title: '今日大整理', cat: '大整理', source: '新聞知識', full: true, fav: false, read: false, fetched: Date.now(),
    weather: { area: '臺南市東區', temp: '23', feel: '24', desc: '多雲時晴', hi: 27, lo: 19, rain: 20, umbrella: '不用帶傘', tomorrow: { label: '明天', desc: '晴時多雲', hi: '28', lo: '19' } },
    aqiKey: false, highlights: ['第一句今天最重要的事。', '第二句今天最重要的事。', '第三句今天最重要的事。'], hlBy: 'lead',
    top: [0, 1, 2, 4, 5].map(i => ({ id: 'news' + i, title: '示範新聞標題，長度大概二十個字左右 ' + (i + 1), source: i % 2 ? '公視' : '中央社', cat: '科技', sum: ['第一點重點。', '第二點重點。', '第三點重點。'], thumb: '' })),
    market: { taiex: { points: [['12/11', 41000], ['12/12', 41200], ['12/15', 40900], ['12/16', 41500], ['12/17', 41620], ['12/18', 41480], ['12/19', 41810]], last: 41810, change: 330, date: '115/12/19', src: '臺灣證券交易所' },
      fx: { USD: { buy: 32.9, sell: 33.05 }, JPY: { buy: 0.2022, sell: 0.2072 }, time: '12/19 09:30', src: '臺灣銀行牌告' },
      oil: { p92: 27.5, p95: 29, p98: 31, diesel: 25.9, d92: -0.2, d95: -0.2, ddiesel: -0.1, date: '2026/12/15', src: '台灣中油' }, oilPreview: '', news: [] },
    tools: [{ title: '某公司推出新的 AI 工具', source: '科技新報', line: '一句說明這個工具能做什麼。', url: 'https://example.com/' }],
    cards: [{ term: '半導體', title: '半導體', text: '半導體是導電性介於導體和絕緣體之間的材料。', url: 'https://zh.wikipedia.org/' }],
    history: ['1941年：示範的歷史事件。', '1984年：另一件示範的歷史事件。'], license: '知識卡、歷史上的今天取自中文維基百科，依 CC BY-SA 4.0 授權使用。' });
  const db = LS.get('mockdb3', null) || (() => { const a = []; for (let i = 0; i < 6; i++) a.push(Object.assign(mk(i, 'news'), { tags: i === 0 ? 'rt,flash' : i === 2 ? 'local' : '', imp: 10 - i, alts: i === 1 ? [{ source: '自由時報', title: '另一家的標題', url: 'https://example.com/a' }] : [] }));
    for (let i = 0; i < 4; i++) a.push(mk(i, 'wiki')); a.push(mkDigest());
    // 舊聞櫃的示範：昨天的兩則和昨天的大整理
    const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    for (let i = 6; i < 8; i++) a.push(Object.assign(mk(i, 'news'), { day: y, imp: 3 }));
    a.push(Object.assign(mkDigest(), { id: 'dgy', day: y }));
    return a; })();
  const save = () => LS.set('mockdb3', db);
  let cfg = LS.get('mockcfg', { newsCats: ['科技', '產經', '國際', '生活'], keywords: [], blockWords: [], wikiTopics: ['科學', '歷史', '隨機'], wikiCustom: [],
    sources: { cna: true, pts: true, gnews: false }, newsCount: 10, wikiCount: 5, autoUpdate: true, notify: true, time: '06:00', wifiOnly: false,
    font: 'm', theme: 'auto', spread: 'auto', ai: true, model: 'gemini-3.1-flash-lite', keepDays: 7, capMB: 300, textOnly: false, volumeKeys: true,
    perCat: 10, rtEvery: 30, rtWifiFull: true, ruleFlash: true, ruleKw: true, ruleAlert: true, alertBypassQuiet: true, quakeMin: 3, quietOn: true, quietFrom: '23:00', quietTo: '07:00',
    notifMax: 5, digestOn: true, digestNotify: true, town: '6703200', townName: '臺南市東區', localOn: true, localName: '台南', aqiSite: '', aiMax: 15, aiReserve: 2, ttsRate: 1 });
  const later = v => new Promise(r => setTimeout(() => r(v), 400));
  return {
    real: false,
    config: () => cfg,
    setConfig: c => { cfg = Object.assign({}, cfg, c); LS.set('mockcfg', cfg); },
    today: () => day,
    list: kind => db.filter(a => kind === 'digest' ? a.kind === 'digest' : a.kind === 'digest' ? false : kind.startsWith('thread:') ? a.thread === kind.slice(7)
      : kind === 'fav' ? a.fav : kind === 'history' ? a.readAt > 0 : kind === 'all' ? true : a.kind === kind)
      .sort((x, y) => kind === 'history' ? y.readAt - x.readAt : 0).map(a => Object.assign({}, a, { blocks: undefined })),
    progress: (id, p, n, done) => { const a = db.find(x => x.id === id); if (a) { a.page = p; a.pages = n; a.readAt = Date.now(); if (done) a.read = true; save(); } },
    clearHistory: id => { for (const a of db) if (!id || a.id === id) a.readAt = 0; save(); },
    markAll: (ids, read) => { for (const a of db) if (ids.includes(a.id)) { a.read = read; if (!read) a.page = 0; } save(); },
    item: id => db.find(a => a.id === id) || null,
    setFlag: (id, col, on) => { const a = db.find(x => x.id === id); if (a) { a[col] = on; save(); } },
    deleteItem: id => { const i = db.findIndex(x => x.id === id); if (i >= 0) db.splice(i, 1); save(); },
    updating: () => false,
    update: () => later({ ok: true, news: 0, wiki: 0, errors: [] }),
    refetch: id => later(db.find(a => a.id === id)),
    stats: () => ({ items: db.length, bytes: 3.2e6, favs: db.filter(a => a.fav).length, favBytes: 0, imgBytes: 2.8e6, dbBytes: 4e5 }),
    cleanupNow: () => later(0),
    clearAll: () => later(0),
    setKey: () => true,
    keyHint: () => '',
    testKey: () => later('還沒填金鑰'),
    notifState: () => 'granted',
    askNotif: () => later('granted'),
    openUrl: () => {},
    bars: () => {},
    immersive: () => {},
    readerOpen: () => {},
    version: () => '1.0',
    night: () => matchMedia('(prefers-color-scheme: dark)').matches,
    search: q => db.filter(a => a.kind !== 'digest' && (a.title.includes(q) || JSON.stringify(a.blocks || []).includes(q))).map(a => Object.assign({}, a, { blocks: undefined, snip: '' })),
    sources: () => ({ list: [['cna', '中央社', '原有'], ['pts', '公視新聞網', '原有'], ['ltn', '自由時報', '綜合'], ['udn', '聯合新聞網', '綜合'], ['bbc', 'BBC 中文', '國際中文'], ['cwa', '氣象署特報', '官方'], ['gnews', 'Google 新聞（關鍵字）', '原有']]
      .map(([id, name, group]) => ({ id, name, group })), health: { udn: { failDays: 3, via: '' }, bbc: { failDays: 0, via: 'gnews' } } }),
    towns: () => ({ '臺南市': [['東區', '6703200'], ['永康區', '6703100']], '臺北市': [['信義區', '6300500']] }),
    aqiSites: () => [['臺南', '臺南市'], ['安南', '臺南市']],
    aiStatus: () => ({ used: 2, max: 15, out: false }),
    setSecret: () => true,
    secretHint: () => '',
    covers: () => [],
    alt: () => later({ source: '自由時報', title: '另一家的標題', url: 'https://example.com/a', full: true, blocks: [{ t: 'p', x: '另一家的寫法，第一段。' }, { t: 'p', x: '第二段。' }] }),
    terms: () => later({ '半導體': '半導體' }),
    wikiSummary: t => later({ title: t, text: t + '是一個示範的維基說明。', url: 'https://zh.wikipedia.org/' }),
    ttsPlay: () => {}, ttsPause: () => {}, ttsResume: () => {}, ttsNext: () => {}, ttsStop: () => {}, ttsState: () => ({}),
    exportFavs: () => later('匯出好了：0 篇收藏'),
    importFavs: () => later('cancel'),
    share: () => {},
    dailyDone: () => true,
  };
})();
