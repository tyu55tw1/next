'use strict';
/*
 * 資料：先下載時刻表和站牌存在手機，打開時先用手機裡的資料，即時資料到了再換。
 * TDX 查詢都經過 Native.tdx（原生排隊，一分鐘最多 5 次）；這裡再加一層：
 *  - 同一個查詢正在跑就共用，不重複送
 *  - 剛查過（ttl 內）就直接用上次的結果
 */
const CITIES = [['Tainan', '臺南市'], ['Kaohsiung', '高雄市'], ['Taipei', '臺北市'], ['NewTaipei', '新北市'], ['Taoyuan', '桃園市'], ['Taichung', '臺中市'],
  ['Keelung', '基隆市'], ['Hsinchu', '新竹市'], ['HsinchuCounty', '新竹縣'], ['MiaoliCounty', '苗栗縣'], ['ChanghuaCounty', '彰化縣'], ['NantouCounty', '南投縣'],
  ['YunlinCounty', '雲林縣'], ['Chiayi', '嘉義市'], ['ChiayiCounty', '嘉義縣'], ['PingtungCounty', '屏東縣'], ['YilanCounty', '宜蘭縣'], ['HualienCounty', '花蓮縣'],
  ['TaitungCounty', '臺東縣'], ['KinmenCounty', '金門縣'], ['PenghuCounty', '澎湖縣'], ['LienchiangCounty', '連江縣']];
const cityName = c => (CITIES.find(x => x[0] === c) || [c, c])[1];
const METROS = [['KRTC', '高雄捷運'], ['KLRT', '高雄輕軌'], ['TRTC', '台北捷運'], ['TYMC', '桃園機場捷運']];
const STOP_STATUS = { 1: '未發車', 2: '不停靠', 3: '末班已過', 4: '今日停駛' };
const q = s => encodeURIComponent(s).replace(/'/g, '%27');

const Cfg = {
  get() { return Object.assign({ cities: ['Tainan'], theme: 'auto', walk: 5, model: 'gemini-3.1-flash-lite', threshold: 5, autoUpdate: true }, LS.get('cfg', {})); },
  set(p) { LS.set('cfg', Object.assign(Cfg.get(), p)); }
};

/* 沒網路也能看：查到的即時資料也存一份在手機裡，連不上時拿出來顯示 */
const PCache = {
  MAX: 60, BIG: 300000,
  get(path) { const v = LS.get('lc:' + path, null); return v && v.text ? v : null; },
  put(path, text) {
    if (!text || text.length > PCache.BIG) return;
    const idx = LS.get('lcidx', []).filter(x => x !== path);
    idx.push(path);
    while (idx.length > PCache.MAX) LS.del('lc:' + idx.shift());
    LS.set('lc:' + path, { at: Date.now(), text });
    LS.set('lcidx', idx);
  }
};
const Live = {
  inflight: {},
  memo: {},
  lastErr: null,
  /** 查 TDX。回傳 { ok, data, at, status, wait, stale } */
  async get(path, { ttl = 20000, wait = 30, keep = true } = {}) {
    const m = Live.memo[path];
    if (m && Date.now() - m.at < ttl) return { ok: true, data: m.data, at: m.at, cached: true };
    if (Live.inflight[path]) return Live.inflight[path];
    const p = (async () => {
      const r = await Native.tdx(path, wait);
      let out;
      if (r.status === 200) {
        let data = null;
        try { data = JSON.parse(r.text); } catch (e) { }
        if (data == null) out = { ok: false, status: 'bad' };
        else { if (keep) { Live.memo[path] = { data, at: Date.now(), text: r.text }; PCache.put(path, r.text); } out = { ok: true, data, at: Date.now(), text: r.text }; }
      } else {
        out = { ok: false, status: r.status, wait: r.retry || 0 };
        Live.lastErr = { status: r.status, wait: r.retry || 0, at: Date.now() };
        if (m) Object.assign(out, { data: m.data, at: m.at, stale: true });
        else if (keep) {
          const pc = PCache.get(path);
          if (pc) try { Object.assign(out, { data: JSON.parse(pc.text), at: pc.at, stale: true }); } catch (e) { }
        }
      }
      delete Live.inflight[path];
      return out;
    })();
    Live.inflight[path] = p;
    return p;
  },
  errText(r) {
    if (!r || r.ok) return '';
    const s = r.status;
    if (s === -1) return '還沒填 TDX 金鑰';
    if (s === 429) return `TDX 說查太頻繁，${r.wait || 60} 秒後再查`;
    if (s === -2) return `排隊中（一分鐘最多查 5 次），約 ${r.wait || 10} 秒後`;
    if (s === 401) return 'TDX 金鑰不對，請到設定檢查';
    if (s === 0) return r.stale ? '沒有網路，先給你看上次查到的' : '沒有網路';
    if (s === 404) return '查不到這筆資料';
    return `TDX 回應錯誤（${s}）`;
  }
};

/* ---------- 手機裡的資料（站牌、路線、時刻表） ---------- */
const Store = {
  bus: {},        // city -> { routes:{uid:{n,dep,dest,d:{0:[idx..],1:[..]}}}, stops:[[uid,name,lat,lon]], at }
  sched: {},      // city -> { 'uid|dir': { t:[[min,mask]], f:[[s,e,min,max,mask]], off:{stopUID:min} } }
  stopIdx: {},    // city -> Map(stopUID -> index)
  stopRoutes: {}, // city -> Map(stopUID -> [[routeUID,dir,seq]])
  tra: null, thsr: null, metro: {},
  async load() {
    const cfg = Cfg.get();
    for (const c of cfg.cities) {
      const b = await Native.readData(`bus_${c}.json`);
      if (b) Store.setBus(c, b);
      const s = await Native.readData(`sched_${c}.json`);
      if (s) Store.sched[c] = s;
    }
    Store.tra = await Native.readData('tra_stations.json');
    Store.thsr = await Native.readData('thsr_stations.json');
  },
  setBus(c, b) {
    Store.bus[c] = b;
    const idx = new Map(), sr = new Map();
    b.stops.forEach((s, i) => idx.set(s[0], i));
    for (const [ru, r] of Object.entries(b.routes)) {
      const lists = r.s && r.s.length ? r.s.map(x => [x[2], x[3]]) : Object.entries(r.d).map(([d, l]) => [+d, l]);
      for (const [d, list] of lists) list.forEach((si, k) => {
        const su = b.stops[si][0];
        if (!sr.has(su)) sr.set(su, []);
        const have = sr.get(su);
        if (!have.some(x => x[0] === ru && x[1] === +d)) have.push([ru, +d, k]);
      });
    }
    Store.stopIdx[c] = idx;
    Store.stopRoutes[c] = sr;
  },
  stop(c, uid) { const b = Store.bus[c]; if (!b) return null; const i = Store.stopIdx[c].get(uid); return i == null ? null : b.stops[i]; },
  route(c, uid) { return Store.bus[c] && Store.bus[c].routes[uid]; },
  /** 這條路線某方向的支線：[{ i, u, name, d, list }]，長的在前 */
  subs(c, uid, dir) {
    const r = Store.route(c, uid);
    if (!r) return [];
    const all = r.s && r.s.length ? r.s.map((x, i) => ({ i, u: x[0], name: x[1], d: x[2], list: x[3] })) : Object.entries(r.d).map(([d, l]) => ({ i: +d, u: '', name: '', d: +d, list: l }));
    return (dir == null ? all : all.filter(x => x.d === +dir)).sort((a, b) => b.list.length - a.list.length);
  },
  /** 支線的站牌；有給站牌就挑經過那一站的支線 */
  subStops(c, sub) { return sub ? sub.list.map(i => Store.bus[c].stops[i]) : []; },
  pickSub(c, uid, dir, stopUID) {
    const subs = Store.subs(c, uid, dir);
    if (stopUID) { const i = Store.stopIdx[c] && Store.stopIdx[c].get(stopUID); const hit = subs.find(x => x.list.includes(i)); if (hit) return hit; }
    return subs[0] || null;
  },
  /** 往哪裡：經過這站的支線的終點站 */
  toward(c, uid, dir, stopUID) {
    const ss = Store.routeStops(c, uid, dir, stopUID), r = Store.route(c, uid) || {};
    return ss.length ? ss[ss.length - 1][1] : (dir ? r.dep : r.dest) || '';
  },
  routeStops(c, uid, dir, stopUID) {
    return Store.subStops(c, Store.pickSub(c, uid, dir, stopUID));
  },
  hasBus() { return Object.keys(Store.bus).length > 0; },
  ageDays(name) {
    const f = Native.listData().find(x => x.name === name);
    return f ? (Date.now() - f.mtime) / 86400000 : Infinity;
  }
};

/* 把 TDX 的大檔整理成手機好用的小檔 */
function compactBus(sor, routes) {
  const stops = [], idx = new Map(), out = {};
  const info = {};
  for (const r of arr(routes)) info[r.RouteUID] = { dep: r.DepartureStopNameZh || '', dest: r.DestinationStopNameZh || '', n: zh(r.RouteName) };
  for (const sr of arr(sor)) {
    const ru = sr.RouteUID, d = sr.Direction == null ? 0 : sr.Direction;
    const list = [];
    for (const s of (sr.Stops || []).slice().sort((a, b) => (a.StopSequence || 0) - (b.StopSequence || 0))) {
      if (!s.StopUID) continue;
      let i = idx.get(s.StopUID);
      if (i == null) {
        const p = s.StopPosition || {};
        i = stops.length;
        stops.push([s.StopUID, zh(s.StopName), +(+p.PositionLat || 0).toFixed(6), +(+p.PositionLon || 0).toFixed(6)]);
        idx.set(s.StopUID, i);
      }
      list.push(i);
    }
    const o = out[ru] || (out[ru] = { n: zh(sr.RouteName) || (info[ru] || {}).n || ru, dep: (info[ru] || {}).dep || '', dest: (info[ru] || {}).dest || '', d: {}, s: [] });
    if (!o.d[d] || o.d[d].length < list.length) o.d[d] = list;   // 舊格式相容：同方向最長的
    if (list.length) o.s.push([sr.SubRouteUID || '', zh(sr.SubRouteName) || '', d, list]);   // 每條支線都留（例如 103 有好幾條）
  }
  return { v: 2, at: Date.now(), routes: out, stops };
}
const DAYKEYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayMask = sd => sd ? DAYKEYS.reduce((m, k, i) => m | (sd[k] ? 1 << i : 0), 0) : 127;
function compactSched(raw) {
  const out = {};
  for (const r of arr(raw)) {
    const key = r.RouteUID + '|' + (r.Direction == null ? 0 : r.Direction);
    const o = out[key] || (out[key] = { t: [], f: [], off: {} });
    const offs = {};
    for (const tt of r.Timetables || []) {
      const st = (tt.StopTimes || []).slice().sort((a, b) => (a.StopSequence || 0) - (b.StopSequence || 0));
      if (!st.length) continue;
      const t0 = mod(st[0].DepartureTime || st[0].ArrivalTime);
      if (t0 < 0) continue;
      o.t.push([t0, dayMask(tt.ServiceDay)]);
      for (const s of st.slice(1)) {
        const t = mod(s.ArrivalTime || s.DepartureTime);
        if (t >= 0 && s.StopUID) (offs[s.StopUID] = offs[s.StopUID] || []).push((t - t0 + 1440) % 1440);
      }
    }
    for (const [k, v] of Object.entries(offs)) { v.sort((a, b) => a - b); o.off[k] = v[v.length >> 1]; }
    for (const f of r.Frequencys || []) o.f.push([mod(f.StartTime), mod(f.EndTime), f.MinHeadwayMins || 0, f.MaxHeadwayMins || f.MinHeadwayMins || 0, dayMask(f.ServiceDay)]);
  }
  for (const o of Object.values(out)) o.t.sort((a, b) => a[0] - b[0]);
  return out;
}

/**
 * 用時刻表估「這站下一班還要幾分」。
 * 回傳 { min, at, approx, freq:[min,max], last } 或 null
 */
function schedNext(city, ru, dir, stopUID, now = new Date()) {
  const s = Store.sched[city] && Store.sched[city][ru + '|' + dir];
  if (!s) return null;
  const stops = Store.routeStops(city, ru, dir, stopUID);
  const k = stops.findIndex(x => x[0] === stopUID);
  let off = s.off[stopUID], approx = false;
  if (off == null) { off = Math.max(0, k) * 1.6; approx = k > 0; }
  const nm = nowMin(now), day = now.getDay();
  const fr = s.f.find(f => (f[4] >> day & 1) && nm + 0 >= f[0] + off - 1 && nm <= f[1] + off);
  if (fr) return { freq: [fr[2], fr[3]], approx: true, min: Math.round((fr[2] + fr[3]) / 4) };
  for (let d = 0; d < 2; d++) {
    const dd = (day + d) % 7;
    for (const [t, mask] of s.t) {
      if (!(mask >> dd & 1)) continue;
      const at = t + off + d * 1440;
      if (at >= nm - 0.5) return { min: Math.max(0, Math.round(at - nm)), at: fmtMin(at), approx, tomorrow: d > 0 };
    }
  }
  return s.t.length || s.f.length ? { none: true } : null;
}

/** 時刻表上今天這站的末班車大約幾點（分鐘數）；沒有時刻表就 null */
function schedLast(city, ru, dir, stopUID, now = new Date()) {
  const s = Store.sched[city] && Store.sched[city][ru + '|' + dir];
  if (!s) return null;
  const stops = Store.routeStops(city, ru, dir, stopUID);
  const k = stops.findIndex(x => x[0] === stopUID);
  let off = s.off[stopUID];
  if (off == null) off = Math.max(0, k) * 1.6;
  const day = now.getDay();
  let best = -1;
  for (const [t, mask] of s.t) if (mask >> day & 1) best = Math.max(best, t + off);
  for (const f of s.f) if (f[4] >> day & 1) best = Math.max(best, f[1] + off);
  return best < 0 ? null : Math.round(best);
}

/* ---------- 下載（先下載時刻表） ---------- */
const DL = {
  running: false, done: 0, total: 0, label: '', onChange: null,
  tick(label) { DL.label = label; if (DL.onChange) DL.onChange(); },
  async save(path, name, wait = 120) {
    const r = await Native.tdx(path, wait, name + '.raw');
    if (r.status !== 200) throw r;
    const j = await Native.readData(name + '.raw');
    Native.deleteData(name + '.raw');
    if (j == null) throw { status: 'bad' };
    return j;
  },
  async all({ only } = {}) {
    if (DL.running) return;
    DL.running = true;
    const cfg = Cfg.get();
    const jobs = [];
    for (const c of cfg.cities) jobs.push(['bus', c]);
    jobs.push(['tra'], ['thsr']);
    const pairs = Home.saved().filter(s => s.t === 'tra' || s.t === 'thsr');
    for (const s of pairs) for (const d of [0, 1]) jobs.push(['od', s, d]);
    const list = only ? jobs.filter(only) : jobs;
    DL.total = list.reduce((n, j) => n + (j[0] === 'bus' ? 3 : 1), 0);
    DL.done = 0;
    const errs = [];
    for (const j of list) {
      try { await DL.job(j); } catch (e) { errs.push(Live.errText({ status: e && e.status })); if (e && e.status === -1) break; }
    }
    DL.running = false;
    DL.label = errs.length ? '有些沒下載到：' + errs[0] : '都下載好了';
    LS.set('dlAt', Date.now());
    if (DL.onChange) DL.onChange();
    return errs;
  },
  async job(j) {
    if (j[0] === 'bus') {
      const c = j[1], nm = cityName(c);
      DL.tick(`${nm}：站牌和路線`);
      const sor = await DL.save(`v2/Bus/StopOfRoute/City/${c}?$select=RouteUID,RouteName,SubRouteUID,SubRouteName,Direction,Stops`, `sor_${c}`);
      DL.done++; DL.tick(`${nm}：路線起訖站`);
      const rt = await DL.save(`v2/Bus/Route/City/${c}?$select=RouteUID,RouteName,DepartureStopNameZh,DestinationStopNameZh`, `route_${c}`);
      const b = compactBus(sor, rt);
      Native.writeData(`bus_${c}.json`, b);
      Store.setBus(c, b);
      DL.done++; DL.tick(`${nm}：時刻表`);
      const sc = await DL.save(`v2/Bus/Schedule/City/${c}`, `schraw_${c}`, 150);
      const s = compactSched(sc);
      Native.writeData(`sched_${c}.json`, s);
      Store.sched[c] = s;
      DL.done++;
    } else if (j[0] === 'tra') {
      DL.tick('台鐵車站');
      const r = await DL.save('v3/Rail/TRA/Station?$select=StationID,StationName,StationPosition', 'tra_st');
      Store.tra = arr(r).map(s => [s.StationID, zh(s.StationName), (s.StationPosition || {}).PositionLat || 0, (s.StationPosition || {}).PositionLon || 0]);
      Native.writeData('tra_stations.json', Store.tra);
      DL.done++;
    } else if (j[0] === 'thsr') {
      DL.tick('高鐵車站');
      const r = await DL.save('v2/Rail/THSR/Station', 'thsr_st');
      Store.thsr = arr(r).map(s => [s.StationID, zh(s.StationName), (s.StationPosition || {}).PositionLat || 0, (s.StationPosition || {}).PositionLon || 0]);
      Native.writeData('thsr_stations.json', Store.thsr);
      DL.done++;
    } else if (j[0] === 'od') {
      const s = j[1], date = ymd(addDays(new Date(), j[2]));
      DL.tick(`${s.o.name} → ${s.d.name}（${j[2] ? '明天' : '今天'}）`);
      await Rail.od(s.t, s.o.id, s.d.id, date, 120);
      DL.done++;
    }
  },
  /** 太舊就在背景慢慢更新（3 天） */
  autoUpdate() {
    if (isDemo() && !NB) return;
    // 台鐵、高鐵當天時刻表：背景先抓好（台鐵用開放資料，不佔 TDX 額度）
    setTimeout(() => RailDay.prefetch().catch(() => { }), 5000);
    if (!Native.hasTdx()) return;
    // 2.0.3 起每條支線都存（例如 103 有好幾條），舊格式的站牌資料要重下載一次
    const fmt = Cfg.get().cities.some(c => Store.bus[c] && (Store.bus[c].v || 1) < 2);
    if (fmt) { DL.all({ only: j => j[0] === 'bus' }); return; }
    if (!Cfg.get().autoUpdate) return;
    const old = Cfg.get().cities.some(c => Store.ageDays(`bus_${c}.json`) > 3);
    if (old) DL.all();
  }
};

/* ---------- 一整天的時刻表（台鐵、高鐵）：一天抓一次存手機，之後列表和停靠站都不用再查 ---------- */
/*
 * 台鐵先用「臺鐵開放資料平台」（ods.railway.gov.tw，免金鑰、不佔 TDX 額度）的每日時刻表；
 * 拿不到、格式不對或到 24 小時上限，就改用 TDX 的整天時刻表（只佔 1 次）。高鐵用 TDX（一天 1 次）。
 */
const ODS = {
  base: 'https://ods.railway.gov.tw',
  listPath: '/tra-ods-web/ods/download/dataResource/railway_schedule/JSON/list',
  /** 從清單頁找出某一天檔案的下載網址 */
  parse(html) {
    const out = {};
    const okUrl = u => {
      if (!/dataResource\/[A-Za-z]+\/[0-9A-Fa-f]{16,64}/.test(u)) return null;
      const abs = u.startsWith('http') ? u : ODS.base + (u.startsWith('/') ? '' : '/') + u;
      return abs.startsWith(ODS.base + '/') ? abs.replace(/&amp;/g, '&') : null;
    };
    // 1) <a href="…">20261216.json</a>
    for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>\s*(?:<[^>]+>\s*)*(\d{8})\.json/gi)) { const u = okUrl(m[1]); if (u && !out[m[2]]) out[m[2]] = u; }
    // 2) 同一列（<tr> 或 <li>）裡的第一個下載連結
    for (const seg of html.split(/<tr\b|<li\b/i)) {
      const f = seg.match(/(\d{8})\.json/);
      if (!f || out[f[1]]) continue;
      for (const m of seg.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) { const u = okUrl(m[1]); if (u) { out[f[1]] = u; break; } }
    }
    return out;
  },
  async fileUrl(date) {
    const key = date.replace(/-/g, '');
    let c = LS.get('odsLinks', null);
    if (!c || !c.links || !c.links[key] || Date.now() - c.at > 12 * 3600000) {
      const r = await Native.openGet(ODS.base + ODS.listPath, '');
      if (r.status !== 200) return { err: r.status };
      c = { at: Date.now(), links: ODS.parse(r.text || '') };
      if (Object.keys(c.links).length) LS.set('odsLinks', c);
    }
    return c.links[key] ? { url: c.links[key] } : { err: 404 };
  }
};
// 台鐵車種代碼（開放資料的 CarClass）→ 車種
const carClass = c => {
  const s = String(c || '');
  if (/^1102/.test(s)) return '太魯閣';
  if (/^1107/.test(s)) return '普悠瑪';
  if (/^110/.test(s)) return '自強';
  if (/^111/.test(s)) return '莒光';
  if (/^112/.test(s)) return '復興';
  if (/^1132/.test(s)) return '區間快';
  if (/^113/.test(s)) return '區間';
  if (/^114/.test(s)) return '普快';
  return '';
};
/** 整天時刻表 → 小檔：{ v, src, at, date, names:{id:name}, trains:[[no,type,endName,[[id,arr,dep]..]]] } */
function compactDay(j, kind, src, date) {
  const names = {}, trains = [];
  const list = Array.isArray(j) ? j : (j && (j.TrainInfos || j.TrainTimetables)) || arr(j);
  const t5 = v => String(v || '').slice(0, 5);
  for (const t of list) {
    if (!t) continue;
    if (t.TimeInfos) {   // 台鐵開放資料
      const st = t.TimeInfos.slice().sort((a, b) => (+a.Order || 0) - (+b.Order || 0) || mod(t5(a.DEPTime || a.ARRTime)) - mod(t5(b.DEPTime || b.ARRTime)));
      const stops = st.map(s => [String(s.Station), t5(s.ARRTime || s.DEPTime), t5(s.DEPTime || s.ARRTime)]).filter(s => s[0] && s[1]);
      if (stops.length < 2) continue;
      trains.push([String(t.Train || t.TrainNo || ''), carClass(t.CarClass) || zh(t.TrainTypeName) || '台鐵', '', stops]);
    } else if (t.StopTimes) {   // TDX
      const info = t.TrainInfo || t.DailyTrainInfo || {};
      const st = t.StopTimes.slice().sort((a, b) => (a.StopSequence || 0) - (b.StopSequence || 0));
      const stops = st.map(s => { if (s.StationID) names[s.StationID] = zh(s.StationName); return [String(s.StationID), t5(s.ArrivalTime || s.DepartureTime), t5(s.DepartureTime || s.ArrivalTime)]; }).filter(s => s[0] && s[1]);
      if (stops.length < 2) continue;
      trains.push([String(info.TrainNo || ''), kind === 'thsr' ? '高鐵' : zh(info.TrainTypeName).replace(/\(.*?\)|（.*?）/g, '') || '台鐵', zh(info.EndingStationName), stops]);
    }
  }
  return { v: 1, kind, src, date, at: Date.now(), names, trains: trains.filter(t => t[0]) };
}
const RailDay = {
  mem: {}, busy: {}, lastErr: null,
  file: (kind, date) => `${kind}_day_${date}.json`,
  /** 只看手機裡有沒有（不查網路） */
  async peek(kind, date) {
    const k = kind + date;
    if (RailDay.mem[k]) return RailDay.mem[k];
    const d = await Native.readData(RailDay.file(kind, date));
    if (d && d.trains && d.trains.length) { RailDay.mem[k] = d; return d; }
    return null;
  },
  /** 手機裡沒有就下載（同一天同時只下載一次） */
  async get(kind, date, { wait = 60 } = {}) {
    const have = await RailDay.peek(kind, date);
    if (have) return have;
    const k = kind + date;
    if (!RailDay.busy[k]) RailDay.busy[k] = RailDay.fetch(kind, date, wait).finally(() => { delete RailDay.busy[k]; });
    return RailDay.busy[k];
  },
  async fromOds(date) {
    const u = await ODS.fileUrl(date);
    if (!u.url) return null;
    const tmp = 'ods_day.raw';
    const r = await Native.openGet(u.url, tmp);
    if (r.status !== 200) return null;
    const j = await Native.readData(tmp);
    Native.deleteData(tmp);
    if (!j) return null;
    const day = compactDay(j, 'tra', 'ods', date);
    // 檢查：車站代碼要大多對得上手機裡的台鐵車站，不然就當作格式變了，改用 TDX
    const known = new Set(Rail.stations('tra').map(s => s[0]));
    if (!known.size || day.trains.length < 20) return null;
    let hit = 0, all = 0;
    for (const t of day.trains.slice(0, 200)) for (const s of t[3]) { all++; if (known.has(s[0])) hit++; }
    return hit >= all * 0.5 ? day : null;
  },
  async fetch(kind, date, wait) {
    let day = null;
    if (kind === 'tra') { try { day = await RailDay.fromOds(date); } catch (e) { day = null; } }
    if (!day) {
      const path = kind === 'thsr' ? `v2/Rail/THSR/DailyTimetable/TrainDate/${date}` : `v3/Rail/TRA/DailyTrainTimetable/TrainDate/${date}`;
      try { day = compactDay(await DL.save(path, `${kind}_dayraw`, wait), kind, 'tdx', date); } catch (e) { RailDay.lastErr = e; day = null; }
    }
    if (!day || !day.trains.length) return null;
    RailDay.lastErr = null;
    Native.writeData(RailDay.file(kind, date), day);
    RailDay.mem[kind + date] = day;
    // 清掉前天以前的
    const keep = new Set([ymd(addDays(new Date(), -1)), ymd(), ymd(addDays(new Date(), 1)), ymd(addDays(new Date(), 2))]);
    for (const f of Native.listData()) { const m = f.name.match(/^(tra|thsr)_day_(\d{4}-\d\d-\d\d)\.json$/); if (m && !keep.has(m[2])) Native.deleteData(f.name); }
    return day;
  },
  name(day, kind, id) { return (day.names && day.names[id]) || Rail.stName(kind, id); },
  /** 起訖站之間的班次：[[車次, 車種, 開, 到, 往哪]] */
  od(day, o, d) {
    const out = [];
    for (const t of day.trains) {
      const st = t[3];
      const i = st.findIndex(s => s[0] === o);
      if (i < 0) continue;
      const j = st.findIndex((s, k) => k > i && s[0] === d);
      if (j < 0) continue;
      out.push([t[0], t[1], st[i][2], st[j][1], t[2] || RailDay.name(day, day.kind, st[st.length - 1][0])]);
    }
    return out.sort((a, b) => mod(a[2]) - mod(b[2]));
  },
  /** 一班車的停靠站，格式跟 Rail.train 一樣 */
  train(day, no) {
    const t = day.trains.find(x => x[0] === String(no));
    if (!t) return null;
    const st = t[3];
    return { no: String(no), kind: day.kind, type: t[1], from: RailDay.name(day, day.kind, st[0][0]), to: t[2] || RailDay.name(day, day.kind, st[st.length - 1][0]), stops: st.map(s => [s[0], RailDay.name(day, day.kind, s[0]), s[2], s[1]]) };
  },
  /** 背景先下載（常用的起訖站有用到才抓） */
  async prefetch() {
    const saved = Home.saved();
    const useTra = saved.some(s => s.t === 'tra') || LS.get('trainSeg', '') === 'tra';
    const useThsr = saved.some(s => s.t === 'thsr');
    if (useTra && Store.tra) { await RailDay.get('tra', ymd(), { wait: 120 }); await RailDay.get('tra', ymd(addDays(new Date(), 1)), { wait: 120 }); }
    if (useThsr && Native.hasTdx()) await RailDay.get('thsr', ymd(), { wait: 120 });
  }
};

/* ---------- 火車 ---------- */
const Rail = {
  /** 只用手機裡的（整天時刻表或以前存的起訖站），馬上回來 */
  async odQuick(kind, o, d, date) {
    const day = await RailDay.peek(kind, date);
    if (day) return { at: day.at, src: day.src, list: RailDay.od(day, o, d) };
    return Native.readData(`${kind}_od_${o}_${d}_${date}.json`);
  },
  /** 起訖站的時刻表（一天一份，存在手機） */
  async od(kind, o, d, date, wait = 30) {
    const quick = await Rail.odQuick(kind, o, d, date);
    if (quick) return quick;
    const day = await RailDay.get(kind, date, { wait: Math.max(wait, 60) });
    if (day) return { at: day.at, src: day.src, list: RailDay.od(day, o, d) };
    // 整天的抓不到：額度或網路問題就不要再多查一次
    const e = RailDay.lastErr;
    if (e && [-1, -2, 0, 401, 429].includes(e.status)) { Live.lastErr = { status: e.status, wait: e.retry || 0, at: Date.now() }; return null; }
    const name = `${kind}_od_${o}_${d}_${date}.json`;
    const path = kind === 'thsr' ? `v2/Rail/THSR/DailyTimetable/OD/${o}/to/${d}/${date}` : `v3/Rail/TRA/DailyTrainTimetable/OD/${o}/to/${d}/${date}`;
    const r = await Live.get(path, { ttl: 3600000, wait });
    if (!r.ok) return null;
    const list = kind === 'thsr'
      ? arr(r.data).map(t => [String((t.DailyTrainInfo || {}).TrainNo || ''), '高鐵', ((t.OriginStopTime || {}).DepartureTime || '').slice(0, 5), ((t.DestinationStopTime || {}).ArrivalTime || '').slice(0, 5), zh((t.DailyTrainInfo || {}).EndingStationName)])
      : arr(r.data).map(t => {
        const st = t.StopTimes || [];
        const a = st[0] || {}, b = st[st.length - 1] || {};
        return [String((t.TrainInfo || {}).TrainNo || ''), zh((t.TrainInfo || {}).TrainTypeName).replace(/\(.*?\)|（.*?）/g, ''), (a.DepartureTime || '').slice(0, 5), (b.ArrivalTime || '').slice(0, 5), zh((t.TrainInfo || {}).EndingStationName)];
      });
    list.sort((a, b) => mod(a[2]) - mod(b[2]));
    const out = { at: Date.now(), list };
    Native.writeData(name, out);
    // 清掉三天前的
    for (const f of Native.listData()) if (/_od_/.test(f.name) && Date.now() - f.mtime > 3 * 86400000) Native.deleteData(f.name);
    return out;
  },
  /** 全台台鐵列車現在在哪、晚幾分：一次查全部，列表和停靠站頁共用（一分鐘最多查一次） */
  async liveAll(ttl = 55000) {
    const r = await Live.get('v3/Rail/TRA/TrainLiveBoard', { ttl });
    const map = {};
    for (const b of arr(r.data)) map[String(b.TrainNo)] = b;
    return { r, map };
  },
  /** 誤點表（車次 → 晚幾分）；sta 留著相容，現在都用全部列車那一次 */
  async board(sta, ttl = 55000) {
    const { r, map } = await Rail.liveAll(ttl);
    const m = {};
    for (const [k, b] of Object.entries(map)) m[k] = b.DelayTime || 0;
    return { ok: r.ok, map: m, r };
  },
  /**
   * 一班車的停靠站。TDX 沒有「v3 單一車次」這條路（會回 404），
   * 所以先用當天時刻表加篩選；不行再試 v2；最後抓整天時刻表在手機裡找。
   */
  /** 只用手機裡的，馬上回來 */
  async trainQuick(no, date, kind = 'tra') {
    const day = await RailDay.peek(kind, date);
    if (day) { const t = RailDay.train(day, no); if (t) return t; }
    const have = await Native.readData(`${kind}_train_${no}_${date}.json`);
    return have && have.stops && have.stops.length ? have : null;
  },
  async train(no, date, kind = 'tra') {
    const name = `${kind}_train_${no}_${date}.json`;
    const quick = await Rail.trainQuick(no, date, kind);
    if (quick) return quick;
    const day = await RailDay.get(kind, date, { wait: 60 });
    if (day) { const t = RailDay.train(day, no); if (t) return t; }
    const e = RailDay.lastErr;
    if (!day && e && [-1, -2, 0, 401, 429].includes(e.status)) return { err: { status: e.status, wait: e.retry || 0 } };
    let have;
    const num = String(no).replace(/'/g, '');
    const paths = kind === 'thsr'
      ? [`v2/Rail/THSR/DailyTimetable/TrainDate/${date}?$filter=${q(`DailyTrainInfo/TrainNo eq '${num}'`)}`]
      : [`v3/Rail/TRA/DailyTrainTimetable/TrainDate/${date}?$filter=${q(`TrainInfo/TrainNo eq '${num}'`)}`, `v2/Rail/TRA/DailyTimetable/TrainNo/${num}/TrainDate/${date}`];   // 整天的上面已經試過
    let last = null;
    for (const p of paths) {
      const r = await Live.get(p, { ttl: 3600000, wait: 60 });
      last = r;
      if (!r.ok) { if ([-1, -2, 0, 401, 429].includes(r.status)) break; continue; }
      const t = arr(r.data).find(x => String(((x.TrainInfo || x.DailyTrainInfo) || {}).TrainNo) === num);
      if (!t) continue;
      const info = t.TrainInfo || t.DailyTrainInfo || {};
      have = {
        no, kind, type: kind === 'thsr' ? '高鐵' : zh(info.TrainTypeName).replace(/\(.*?\)|（.*?）/g, '') || '台鐵', from: zh(info.StartingStationName), to: zh(info.EndingStationName),
        stops: (t.StopTimes || []).slice().sort((a, b) => (a.StopSequence || 0) - (b.StopSequence || 0)).map(s => [s.StationID, zh(s.StationName), (s.DepartureTime || s.ArrivalTime || '').slice(0, 5), (s.ArrivalTime || s.DepartureTime || '').slice(0, 5)])
      };
      if (!have.from && have.stops.length) { have.from = have.stops[0][1]; have.to = have.stops[have.stops.length - 1][1]; }
      if (have.stops.length) { Native.writeData(name, have); return have; }
    }
    return { err: last && !last.ok ? last : { status: 404 } };
  },
  async live(no, ttl = 55000) {
    const { r, map } = await Rail.liveAll(ttl);
    return { r, b: map[String(no)] || null };
  },
  stations(kind) {
    if (kind === 'thsr') return Store.thsr || MOCK.THSR.map(s => s.slice(0, 4)).filter(() => isDemo());
    return Store.tra || (isDemo() ? MOCK.TRA : []);
  },
  stName(kind, id) { const s = Rail.stations(kind).find(x => x[0] === id); return s ? s[1] : id; }
};

/* ---------- 公車即時 ---------- */
const Bus = {
  etaPath(city, filter, routeName) {
    const base = city === 'InterCity' ? 'v2/Bus/EstimatedTimeOfArrival/InterCity' : `v2/Bus/EstimatedTimeOfArrival/City/${city}`;
    return base + (routeName ? '/' + q(routeName) : '') + (filter ? '?$filter=' + q(filter) : '');
  },
  stopsFilter(uids) { return uids.filter(u => /^[\w-]+$/.test(u)).map(u => `StopUID eq '${u}'`).join(' or '); },
  /** 好幾個站牌一次查（同一縣市） */
  async atStops(city, uids, ttl = 25000) {
    if (!uids.length) return { ok: true, items: [] };
    const chunks = [];
    for (let i = 0; i < uids.length; i += 20) chunks.push(uids.slice(i, i + 20));
    const items = [];
    let last = null;
    for (const ch of chunks) {
      const r = await Live.get(Bus.etaPath(city, Bus.stopsFilter(ch)), { ttl });
      last = r;
      if (r.data) items.push(...arr(r.data));
      if (r.ok && r.text && chunks.length === 1) Native.shareEta(city, r.text);
    }
    return { ok: last.ok, items, at: last.at, r: last };
  },
  async route(city, ru, name, ttl = 25000) {
    const r = await Live.get(Bus.etaPath(city, `RouteUID eq '${ru}'`, name), { ttl });
    return { r, items: arr(r.data) };
  },
  async near(city, ru, name, ttl = 50000) {
    const base = city === 'InterCity' ? 'v2/Bus/RealTimeNearStop/InterCity' : `v2/Bus/RealTimeNearStop/City/${city}`;
    const r = await Live.get(`${base}/${q(name)}?$filter=${q(`RouteUID eq '${ru}'`)}`, { ttl });
    return { r, items: arr(r.data) };
  },
  /** 一筆到站資料 → { sec, second, text, status } */
  read(it) {
    if (!it) return null;
    const est = it.EstimateTime;
    const es = (it.Estimates || []).map(e => e.EstimateTime).filter(x => x != null && x >= 0);
    const sec = est != null && est >= 0 ? est : (es[0] != null ? es[0] : null);
    const second = es.find(x => sec != null && x > sec + 60);
    const st = it.StopStatus || 0;
    let next = null;
    if (it.NextBusTime) { const d = new Date(it.NextBusTime); if (!isNaN(d)) next = d; }
    return { sec, second: second == null ? null : second, status: st, next, plate: it.PlateNumb || '', last: !!it.IsLastBus };
  }
};

/* ---------- YouBike ---------- */
const Bike = {
  /** 附近的 YouBike 站：站點（很少變，存 6 小時）＋ 可借可還（1 分鐘） */
  async near(lat, lon, radius = 500) {
    const f = q(`nearby(${lat.toFixed(4)}, ${lon.toFixed(4)}, ${radius})`);
    const sr = await Live.get(`advanced/v2/Bike/Station/NearBy?$spatialFilter=${f}`, { ttl: 6 * 3600000 });
    if (!sr.data) return { r: sr, list: [] };
    const ar = await Live.get(`advanced/v2/Bike/Availability/NearBy?$spatialFilter=${f}`, { ttl: 60000 });
    const av = {};
    for (const a of arr(ar.data)) av[a.StationUID] = a;
    const list = arr(sr.data).map(s => {
      const p = s.StationPosition || {}, a = av[s.StationUID] || null;
      const name = zh(s.StationName).replace(/^YouBike\s*[\d.]*_?/i, '');
      return { uid: s.StationUID, name, ver: s.ServiceType === 2 ? '2.0' : '1.0', lat: p.PositionLat, lon: p.PositionLon,
        d: dist(lat, lon, p.PositionLat, p.PositionLon), rent: a ? a.AvailableRentBikes : null, ret: a ? a.AvailableReturnBikes : null,
        ebike: a && a.AvailableRentBikesDetail ? a.AvailableRentBikesDetail.ElectricBikes || 0 : 0, off: a ? a.ServiceStatus !== 1 : false };
    }).filter(x => x.lat).sort((x, y) => x.d - y.d);
    return { r: ar.ok ? sr : ar, list, at: ar.at };
  }
};

/* ---------- 地點 ---------- */
const Geo = {
  pos: null, at: 0,
  async here(maxAge = 60000) {
    if (Geo.pos && Date.now() - Geo.at < maxAge) return Geo.pos;
    const r = await Native.locate();
    if (r.status !== 200) throw new Error(r.text || '定位失敗');
    Geo.pos = JSON.parse(r.text);
    Geo.at = Date.now();
    return Geo.pos;
  },
  /** 找附近站牌（只用手機裡的資料，不查網路） */
  nearStops(lat, lon, radius) {
    const out = [];
    for (const [c, b] of Object.entries(Store.bus)) for (const s of b.stops) {
      if (!s[2]) continue;
      if (Math.abs(s[2] - lat) > radius / 90000 || Math.abs(s[3] - lon) > radius / 85000) continue;
      const d = dist(lat, lon, s[2], s[3]);
      if (d <= radius) out.push({ city: c, uid: s[0], name: s[1], lat: s[2], lon: s[3], d });
    }
    return out.sort((a, b) => a.d - b.d);
  },
  /** 地名找座標（TDX 的地理編碼；找不到就回空） */
  async geocode(text) {
    const paths = [`advanced/V3/Map/GeoCode/Coordinate/Markname/${q(text)}`, `advanced/V3/Map/GeoCode/Coordinate/Address/${q(text)}`];
    for (const p of paths) {
      const r = await Live.get(p, { ttl: 3600000 });
      if (!r.ok) continue;
      const out = arr(r.data).map(x => {
        const m = String(x.Geometry || '').match(/POINT\s*\(\s*([\d.]+)\s+([\d.]+)\s*\)/i);
        return m ? { name: x.Markname || x.Address || text, addr: x.Address || '', lat: +m[2], lon: +m[1] } : null;
      }).filter(Boolean);
      if (out.length) return out;
    }
    return [];
  },
  /** 文字搜尋：常用地點、站牌、路線、火車站 */
  search(text) {
    const t = text.trim();
    if (!t) return { places: [], stops: [], routes: [], stations: [] };
    const places = Object.entries(LS.get('places', {})).filter(([k, p]) => p && (p.name || '').includes(t) || (k === 'home' && '家'.includes(t)) || (k === 'school' && /學校|公司/.test(t)))
      .map(([k, p]) => ({ key: k, ...p }));
    const seen = new Set(), stops = [];
    for (const [c, b] of Object.entries(Store.bus)) for (const s of b.stops) {
      if (!s[1].includes(t) || seen.has(c + s[1])) continue;
      seen.add(c + s[1]);
      stops.push({ city: c, uid: s[0], name: s[1], lat: s[2], lon: s[3] });
      if (stops.length > 30) break;
    }
    const routes = [];
    for (const [c, b] of Object.entries(Store.bus)) for (const [ru, r] of Object.entries(b.routes)) {
      if (r.n.includes(t) || r.n.toLowerCase() === t.toLowerCase()) routes.push({ city: c, uid: ru, ...r });
    }
    routes.sort((a, b) => (a.n === t ? -1 : 0) - (b.n === t ? -1 : 0) || a.n.length - b.n.length);
    const stations = [];
    for (const kind of ['tra', 'thsr']) for (const s of Rail.stations(kind)) if (s[1].includes(t.replace(/站$/, ''))) stations.push({ kind, id: s[0], name: s[1], lat: s[2], lon: s[3] });
    return { places, stops: stops.slice(0, 20), routes: routes.slice(0, 20), stations: stations.slice(0, 10) };
  }
};

/* ---------- 路線規劃 ---------- */
/** 一段路是搭什麼：TDX 的 mode 有 bus、subway、regionalTrain、highSpeedTrain…（大小寫不一定），名字也拿來判斷 */
const LEGKIND = { walk: ['步行', 'walk'], thsr: ['高鐵', 'hsr'], tra: ['台鐵', 'train'], metro: ['捷運', 'metro'], bus: ['公車', 'bus'], ferry: ['渡輪', 'route'], wait: ['轉乘等車', 'clock'], other: ['其他交通', 'route'] };
function legKind(s, tr) {
  const type = String(s.type || '').toLowerCase();
  if (type === 'pedestrian' || type === 'walk' || /^(walk|walking|pedestrian)$/i.test(tr.mode || '')) return 'walk';
  if (/^(waiting|wait|transfer)$/.test(type)) return 'wait';
  // 數字代碼：跟我們送出去的 transit 參數一樣（3 高鐵、4 台鐵、5 捷運、6～9 公車／客運）
  const code = { 3: 'thsr', 4: 'tra', 5: 'metro', 6: 'bus', 7: 'bus', 8: 'bus', 9: 'bus' };
  for (const v of [tr.mode, tr.category, tr.type, tr.modeId]) if (v != null && /^\d+$/.test(String(v).trim()) && code[+v]) return code[+v];
  const m = [tr.mode, tr.category, tr.type, tr.name, tr.shortName, tr.longName, tr.agency && (tr.agency.name || tr.agency.id), tr.operator].filter(x => x != null && typeof x !== 'object').join(' ');
  if (!m.trim()) return 'wait';
  if (/highSpeed|高鐵|高速鐵路|THSR|\bHSR\b/i.test(m)) return 'thsr';
  if (/subway|metro|lightRail|monorail|捷運|輕軌|\bMRT\b|\bLRT\b|TRTC|KRTC|TYMC|KLRT|TMRT|NTMC/i.test(m)) return 'metro';
  if (/train|rail|\bTRA\b|台鐵|臺鐵|鐵路|火車|區間|自強|莒光|復興|普悠瑪|太魯閣/i.test(m)) return 'tra';
  if (/bus|客運|公車|巴士|幹線|快線/i.test(m)) return 'bus';
  if (/ferry|船|渡輪/i.test(m)) return 'ferry';
  // 「嘉義-潮州」這種：兩頭都是台鐵車站，就是台鐵的路線
  const pair = m.match(/([\u4e00-\u9fff]{2,4})[-－~～]([\u4e00-\u9fff]{2,4})/);
  if (pair) { const st = new Set(Rail.stations('tra').map(x => x[1].replace(/臺/g, '台'))); if (st.has(pair[1].replace(/臺/g, '台')) && st.has(pair[2].replace(/臺/g, '台'))) return 'tra'; }
  return 'other';
}
/** 給人看的名字：一定有字，沒名字就寫交通種類 */
function legLabel(l) {
  const k = LEGKIND[l.kind] || LEGKIND.other;
  if (l.kind === 'walk') return `走 ${l.min} 分`;
  if (l.kind === 'wait') return `等 ${l.min} 分`;
  if (l.kind === 'other') return `其他交通${l.name ? ' ' + l.name : ''}（${l.raw || '沒有類別'}）`;
  if (l.kind === 'bus') return l.name || '公車';
  if (l.kind === 'tra') {
    const all = [l.name, l.route].join(' ');
    const typ = (all.match(/區間快|區間|自強|莒光|復興|普悠瑪|太魯閣|普快/) || [''])[0];
    const line = [l.name, l.route].find(x => x && /[-－~～]/.test(x)) || '';
    return ['台鐵', typ, l.trainNo ? l.trainNo + ' 次' : '', line].filter(Boolean).join(' ');
  }
  return [k[0], l.name].filter(Boolean).join(' ');
}
const Plan = {
  /** TDX 的 MaaS 路線規劃；回應格式不確定，所以每一層都小心讀 */
  // modes：要搭的交通工具（thsr 高鐵、tra 台鐵、bus 公車、metro 捷運）；depart：出發時間（Date，省略是現在）
  async maas(from, to, pref, opt = {}) {
    if (!from || !to || from.lat == null || to.lat == null) return { err: { status: -3 } };
    const d = opt.depart && opt.depart > Date.now() ? opt.depart : new Date(Date.now() + 2 * 60000);
    const iso = `${ymd(d)}T${hm(d)}:00`;
    const gc = pref === 'cheap' ? '0.0' : pref === 'balance' || pref === 'walk' || opt.rain ? '0.5' : '1.0';
    const mile = opt.rain ? 8 : 15;   // 下雨少走路：兩頭最多走 8 分鐘
    const MODE = { thsr: [3], tra: [4], metro: [5], bus: [6, 7] };
    const modes = (opt.modes && opt.modes.length ? opt.modes : Object.keys(MODE)).flatMap(m => MODE[m] || []);
    const transit = modes.concat(modes.includes(6) ? [8, 9] : []).sort((a, b) => a - b).join(',');
    const path = `maas/routing?origin=${from.lat},${from.lon}&destination=${to.lat},${to.lon}&gc=${gc}&top=4&transit=${transit}&transfer_time=0,60&depart=${q(iso)}&first_mile_mode=0&first_mile_time=${mile}&last_mile_mode=0&last_mile_time=${mile}`;
    const r = await Live.get(path, { ttl: 60000 });
    if (!r.ok) return { err: r };
    const routes = ((r.data && r.data.data) || r.data || {}).routes || [];
    Native.writeData('maas_last.json', r.data);   // 留最後一次的原始結果，之後有問題可以對照
    const out = routes.map(rt => {
      const secs = rt.sections || [];
      const legs = secs.map(s => {
        const tr = s.transport || {};
        const dep = s.departure || {}, arr2 = s.arrival || {};
        const dur = (s.travelSummary || {}).duration || ((new Date(arr2.time) - new Date(dep.time)) / 1000) || 0;
        const kind = legKind(s, tr);
        const raw = [tr.shortName, tr.name, tr.longName].map(x => String(x || '').trim()).filter(Boolean);
        const no = String(tr.trainNo || tr.number || tr.tripId || '').match(/\d{3,4}/) || raw.join(' ').match(/(?:^|\D)(\d{3,4})(?:\s*次|$)/);
        const loc = p => { const q = (p && (p.location || p.coordinate || p)) || {}; const lat = +(q.lat ?? q.latitude ?? q.PositionLat), lon = +(q.lng ?? q.lon ?? q.longitude ?? q.PositionLon); return isFinite(lat) && isFinite(lon) && lat && lon ? [lat, lon] : null; };
        return {
          raw: [s.type, tr.mode, tr.category].filter(x => x != null && x !== '').join('/'), a: loc(dep.place), b: loc(arr2.place), line: Array.isArray(s.polyline) ? s.polyline : null,
          mode: kind, kind, name: raw[0] || '', route: raw.find(x => x !== raw[0]) || '', trainNo: no ? no[1] || no[0] : '', head: tr.headsign || '',
          from: (dep.place || {}).name || '', to: (arr2.place || {}).name || '', dep: dep.time, arr: arr2.time, min: Math.round(dur / 60)
        };
      }).map(l => (l.kind !== 'walk' && l.kind !== 'wait' && l.from && l.from === l.to) ? { ...l, kind: 'wait', mode: 'wait' } : l)   // 同一站上下車＝在那站等車
        .filter(l => !(l.kind === 'wait' && l.min <= 0));
      // 合併連在一起的等車
      for (let i = legs.length - 1; i > 0; i--) if (legs[i].kind === 'wait' && legs[i - 1].kind === 'wait') { legs[i - 1].min += legs[i].min; legs[i - 1].arr = legs[i].arr; legs.splice(i, 1); }
      // 第一段、最後一段走路沒有座標就用起點、終點
      if (legs[0] && legs[0].kind === 'walk' && !legs[0].a && from.lat != null) legs[0].a = [from.lat, from.lon];
      const z = legs[legs.length - 1];
      if (z && z.kind === 'walk' && !z.b && to.lat != null) z.b = [to.lat, to.lon];
      for (let i = 0; i < legs.length; i++) { if (!legs[i].a && i && legs[i - 1].b) legs[i].a = legs[i - 1].b; if (!legs[i].b && legs[i + 1] && legs[i + 1].a) legs[i].b = legs[i + 1].a; }
      for (const l of legs) l.label = legLabel(l);
      return { min: Math.round((rt.travel_time || 0) / 60) || legs.reduce((a, l) => a + l.min, 0), start: rt.start_time, end: rt.end_time, price: rt.total_price, legs, src: secs };
    }).filter(x => x.legs.length);
    if (pref === 'transfer') out.sort((a, b) => a.legs.filter(l => l.mode !== 'walk').length - b.legs.filter(l => l.mode !== 'walk').length || a.min - b.min);
    if (pref === 'walk' || opt.rain) out.sort((a, b) => a.legs.filter(l => l.mode === 'walk').reduce((x, l) => x + l.min, 0) - b.legs.filter(l => l.mode === 'walk').reduce((x, l) => x + l.min, 0));
    return { list: out };
  },
  /** 不用網路的備案：用手機裡的站牌找「一班公車直達」 */
  direct(from, to) {
    const out = [];
    const A = Geo.nearStops(from.lat, from.lon, 700), B = Geo.nearStops(to.lat, to.lon, 700);
    if (!A.length || !B.length) return out;
    const bMap = new Map(B.map(s => [s.city + '|' + s.uid, s]));
    for (const a of A.slice(0, 40)) {
      for (const [ru, dir] of (Store.stopRoutes[a.city] && Store.stopRoutes[a.city].get(a.uid)) || []) {
        const ai = Store.stopIdx[a.city].get(a.uid);
        const sub = Store.subs(a.city, ru, dir).find(x => x.list.includes(ai));
        if (!sub) continue;
        const list = sub.list, k = list.indexOf(ai);
        for (let j = k + 1; j < list.length; j++) {
          const s = Store.bus[a.city].stops[list[j]];
          const b = bMap.get(a.city + '|' + s[0]);
          if (!b) continue;
          const min = walkMin(a.d) + Math.round((j - k) * 1.8) + walkMin(b.d);
          out.push({ city: a.city, ru, dir, name: Store.route(a.city, ru).n, a, b, n: j - k, min });
          break;
        }
      }
    }
    out.sort((x, y) => x.min - y.min);
    const seen = new Set();
    return out.filter(o => { const k = o.name + o.dir; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 5);
  }
};
