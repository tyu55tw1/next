// 相簿資料：從 Java 拿全部照片清單，整理成「哪一年、哪個月、哪一天有哪些照片」
(function () {
  const DB = window.DB = {
    items: [], byKey: new Map(), byDay: new Map(), byMonth: new Map(), years: [], yearInfo: new Map(),
    loaded: false, loadedAt: 0, perm: 'none'
  };

  function opt() { return store.get('opt', {}); }
  DB.withVideo = () => opt().video !== false;

  DB.load = async function () {
    const r = await call('index');
    if (!r || !r.ok) return r || { ok: false };
    build(r.items);
    DB.loaded = true; DB.loadedAt = Date.now();
    return { ok: true };
  };

  function build(rows) {
    const items = rows.map(a => ({ k: a[0], t: a[1], s: a[2], w: a[3], h: a[4], d: a[5], f: a[6], kind: a[7] || 0, v: a[0][0] === 'v' }));
    items.sort((a, b) => b.t - a.t);
    const byKey = new Map(), byDay = new Map(), byMonth = new Map(), yearInfo = new Map();
    for (const it of items) {
      const d = new Date(it.t);
      it.y = d.getFullYear(); it.m = d.getMonth() + 1; it.dd = d.getDate();
      it.day = dayKey(d); it.mon = monKey(d);
      byKey.set(it.k, it);
      if (!byDay.has(it.day)) byDay.set(it.day, []);
      byDay.get(it.day).push(it);
      if (!byMonth.has(it.mon)) byMonth.set(it.mon, []);
      byMonth.get(it.mon).push(it);
      if (!yearInfo.has(it.y)) yearInfo.set(it.y, { y: it.y, n: 0, bytes: 0, photos: 0, videos: 0, months: new Array(13).fill(0) });
      const yi = yearInfo.get(it.y);
      yi.n++; yi.bytes += it.s; yi.months[it.m]++;
      if (it.v) yi.videos++; else yi.photos++;
    }
    // 每天、每月裡照時間先後排（舊到新）
    for (const a of byDay.values()) a.reverse();
    for (const a of byMonth.values()) a.reverse();
    Object.assign(DB, { items, byKey, byDay, byMonth, yearInfo, years: [...yearInfo.keys()].sort((a, b) => b - a) });
  }
  DB._build = build;

  /** 刪掉之後從清單拿掉（不用整個重讀）。 */
  DB.remove = function (keys) {
    const set = new Set(keys);
    const rows = DB.items.filter(it => !set.has(it.k)).map(it => [it.k, it.t, it.s, it.w, it.h, it.d, it.f, it.kind]);
    build(rows);
  };

  /** 依設定過濾影片 */
  DB.vis = arr => DB.withVideo() ? arr : arr.filter(it => !it.v);
  DB.day = key => DB.vis(DB.byDay.get(key) || []);
  DB.month = key => DB.vis(DB.byMonth.get(key) || []);

  /** 一天的代表照：我的最愛優先，其次是照片（不是影片），再來是當天中間那張 */
  DB.dayCover = function (key) {
    const a = DB.day(key); if (!a.length) return null;
    const fav = a.find(x => x.f && !x.v); if (fav) return fav;
    const ph = a.filter(x => !x.v);
    return (ph.length ? ph : a)[Math.floor((ph.length ? ph : a).length / 2)];
  };

  /** 年鑑的設定（書名、封面、顏色），使用者改過才有 */
  DB.yearCfg = y => (store.get('years', {})[y] || {});
  DB.setYearCfg = (y, patch) => { const all = store.get('years', {}); all[y] = Object.assign(all[y] || {}, patch); store.set('years', all); };
  DB.yearColor = y => DB.yearCfg(y).color || COLORS[((y % COLORS.length) + COLORS.length) % COLORS.length];
  DB.yearTitle = y => DB.yearCfg(y).title || `${y} 年鑑`;
  DB.yearCover = function (y) {
    const c = DB.yearCfg(y).cover;
    if (c && DB.byKey.has(c)) return DB.byKey.get(c);
    // 沒選過：挑那年照片最多的那天的代表照
    let best = null, bn = 0;
    for (let m = 1; m <= 12; m++) {
      const a = DB.month(`${y}-${pad(m)}`);
      const cnt = {};
      for (const it of a) cnt[it.day] = (cnt[it.day] || 0) + 1;
      for (const k in cnt) if (cnt[k] > bn) { bn = cnt[k]; best = k; }
    }
    return best ? DB.dayCover(best) : null;
  };

  // ── 已清理的月份 ──
  DB.done = () => store.get('done', {});
  DB.markDone = (ym, info) => { const d = DB.done(); d[ym] = Object.assign({ at: Date.now() }, info); store.set('done', d); };

  DB.monthBytes = ym => (DB.byMonth.get(ym) || []).reduce((s, x) => s + x.s, 0);

  /** 標籤：截圖、螢幕錄影、長影片（1 分鐘以上） */
  DB.tag = it => it.kind === 1 ? '截圖' : it.kind === 2 ? '螢幕錄影' : it.v && it.d >= 60 ? '長影片' : '';

  /** 大約可以省多少：長影片＋連拍（2 秒內連著拍的，只留一張）＋截圖和螢幕錄影。只是估計。 */
  DB.freeUp = function (list) {
    list = list || DB.items;
    let vid = 0, burst = 0, shot = 0;
    const asc = list.slice().sort((a, b) => a.t - b.t);
    let prev = null;
    for (const it of asc) {
      if (it.kind) shot += it.s;
      else if (it.v && it.d >= 60) vid += it.s;
      else if (!it.v && prev && !prev.v && it.t - prev.t <= 2000) burst += it.s;
      if (!it.v) prev = it;
    }
    return { vid, burst, shot, total: vid + burst + shot };
  };

  /** 平均一張照片多大（算「省下的空間還能再拍幾張」） */
  DB.avgPhoto = function () {
    const ph = DB.items.filter(x => !x.v).slice(0, 500);
    return ph.length ? ph.reduce((s, x) => s + x.s, 0) / ph.length : 3e6;
  };

  /** 建議先清的月份：還沒清過、照片最多的那個月（不含這個月，這個月還在拍） */
  DB.suggest = function () {
    const done = DB.done(); const now = monKey(new Date());
    let best = null;
    for (const [ym, a] of DB.byMonth) {
      if (done[ym] || ym === now) continue;
      if (!best || a.length > best.n) best = { ym, n: a.length };
    }
    return best;
  };
})();
