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
  const db = LS.get('mockdb2', null) || (() => { const a = []; for (let i = 0; i < 6; i++) a.push(mk(i, 'news')); for (let i = 0; i < 4; i++) a.push(mk(i, 'wiki')); return a; })();
  const save = () => LS.set('mockdb2', db);
  let cfg = LS.get('mockcfg', { newsCats: ['科技', '產經', '國際', '生活'], keywords: [], blockWords: [], wikiTopics: ['科學', '歷史', '隨機'], wikiCustom: [],
    sources: { cna: true, pts: true, gnews: false }, newsCount: 10, wikiCount: 5, autoUpdate: true, notify: true, time: '07:00', wifiOnly: false,
    font: 'm', theme: 'auto', spread: 'auto', ai: true, model: 'gemini-3.8-flash', keepDays: 7, capMB: 50, textOnly: false, volumeKeys: true });
  const later = v => new Promise(r => setTimeout(() => r(v), 400));
  return {
    real: false,
    config: () => cfg,
    setConfig: c => { cfg = Object.assign({}, cfg, c); LS.set('mockcfg', cfg); },
    today: () => day,
    list: kind => db.filter(a => kind === 'fav' ? a.fav : kind === 'history' ? a.readAt > 0 : kind === 'all' ? true : a.kind === kind)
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
  };
})();
