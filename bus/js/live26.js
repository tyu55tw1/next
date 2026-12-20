'use strict';
/*
 * 2.6：
 * 1 公車路線地圖看車（A1 RealTimeByFrequency，每 20 秒，只在地圖開著、畫面在前景時查）
 * 2 跟車模式（A2 RealTimeNearStop 的站序算站數，分鐘用到站預估）
 * 3 車牌（地圖、路線清單、站牌清單）
 * 4 火車下一班小工具的資料（交給原生 TrainWidget；要新外殼）
 * 5 台鐵誤點排行（TrainLiveBoard 一次查全部）
 * 6、7 火車跟車：清單＋地圖，位置用時刻表＋誤點推算
 * 8 車站小故事：只在火車跟車畫面顯示，資料在 data/stations_trivia.json
 * 不加新網站：資料都走原本的 TDX（Live.get），地圖只用原本的 OSM 圖磚。
 */

/* ---------- 公車：車輛 GPS 位置（A1） ---------- */
Bus.pos = async function (city, ru, name, ttl = 15000) {
  const base = city === 'InterCity' ? 'v2/Bus/RealTimeByFrequency/InterCity' : `v2/Bus/RealTimeByFrequency/City/${city}`;
  const r = await Live.get(`${base}/${q(name)}?$filter=${q(`RouteUID eq '${ru}'`)}`, { ttl });
  return { r, items: arr(r.data) };
};

/* ---------- 公車路線地圖 ---------- */
const RMap = {
  STALE: 120000,   // GPS 超過 2 分鐘沒更新 → 灰色
  age(b) { const t = Date.parse(b.GPSTime || b.UpdateTime || ''); return isNaN(t) ? Infinity : Date.now() - t; },
  ll(b) { const p = b.BusPosition || {}; const lat = +p.PositionLat, lon = +p.PositionLon; return lat && lon && isFinite(lat) && isFinite(lon) ? [lat, lon] : null; },
  arrow: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 3l7 17-7-4-7 4z" fill="currentColor"/></svg>',
  /** 畫或更新地圖。opt = { key, stops, mine, buses, follow, onStop, onBus } */
  async draw(pg, box, opt) {
    if (!window.L) { await loadLeaflet(); if (!window.L) { box.innerHTML = '<div class="empty">地圖載入失敗</div>'; return; } }
    if (!box.isConnected) return;
    let m = pg.rmap;
    if (m && m.getContainer() !== box) { m.remove(); m = pg.rmap = null; }
    if (!m) {
      m = pg.rmap = L.map(box, { zoomControl: false, attributionControl: true }).setView([23.0, 120.21], 14);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
      pg.rl = { line: L.layerGroup().addTo(m), bus: L.layerGroup().addTo(m) };
      pg.rkey = null;
      m.on('dragstart', () => { pg.rdrag = Date.now(); });
      setTimeout(() => m.invalidateSize(), 60);
    }
    const pts = opt.stops.filter(s => s[2] && s[3]).map(s => [s[2], s[3]]);
    if (pg.rkey !== opt.key) {
      pg.rkey = opt.key;
      pg.rl.line.clearLayers();
      if (pts.length > 1) L.polyline(pts, { color: '#2EA88A', weight: 5, opacity: 0.75 }).addTo(pg.rl.line);
      opt.stops.forEach((s, i) => {
        if (!s[2] || !s[3]) return;
        const mine = i === opt.mine;
        const c = L.circleMarker([s[2], s[3]], { radius: mine ? 8 : 5, color: mine ? '#C2571B' : '#1D7C64', weight: 2, fillColor: mine ? '#F39A3D' : '#FFFFFF', fillOpacity: 1 }).addTo(pg.rl.line);
        c.bindTooltip(esc(s[1]) + (mine ? '（你的站）' : ''), { direction: 'top' });
        c.on('click', () => opt.onStop && opt.onStop(s[0]));
      });
      if (pts.length && !opt.follow) m.fitBounds(L.latLngBounds(pts), { padding: [24, 24], maxZoom: 16 });
    }
    pg.rl.bus.clearLayers();
    let fol = null;
    for (const b of opt.buses) {
      const p = RMap.ll(b);
      if (!p) continue;
      const old = RMap.age(b) > RMap.STALE, plate = b.PlateNumb || '';
      const on = !!plate && plate === opt.follow;
      const az = isFinite(+b.Azimuth) ? +b.Azimuth : 0;
      const html = `<div class="bmk${old ? ' old' : ''}${on ? ' fol' : ''}"><i style="transform:rotate(${az}deg)">${RMap.arrow}</i><span>${esc(plate || '車')}</span></div>`;
      const mk = L.marker(p, { icon: L.divIcon({ className: '', html, iconSize: [34, 34], iconAnchor: [17, 17] }), zIndexOffset: on ? 1000 : 0 }).addTo(pg.rl.bus);
      mk.on('click', () => opt.onBus && opt.onBus(plate));
      if (on) fol = p;
    }
    // 跟車：畫面跟著車移動（使用者剛拖過地圖就先不要搶）
    if (fol && !(pg.rdrag && Date.now() - pg.rdrag < 15000)) {
      if (pg.rfolFirst !== opt.follow) { pg.rfolFirst = opt.follow; m.setView(fol, Math.max(m.getZoom(), 16)); }
      else m.panTo(fol);
    }
  },
  destroy(pg) { if (pg.rmap) { pg.rmap.remove(); pg.rmap = null; pg.rkey = null; pg.rfolFirst = null; } },
  /**
   * 跟車的那一行：「離你的站還有 N 站、預估 M 分」。
   * stops 是這條支線的站牌，k 是「你的站」的位置，near 是 A2 的資料，pos 是 A1，ek(uid) 拿到站預估。
   */
  followText({ plate, stops, k, near, pos, ek, age, sched }) {
    const b = near.find(x => x.PlateNumb === plate);
    let bi = -1, how = '';
    if (b) {
      bi = stops.findIndex(s => s[0] === b.StopUID);
      if (bi < 0 && b.StopSequence) bi = clamp(b.StopSequence - 1, 0, stops.length - 1);
      how = b.A2EventType === 0 ? `剛離開 ${stops[bi] ? stops[bi][1] : ''}` : `在 ${stops[bi] ? stops[bi][1] : ''}`;
    } else {
      // 還沒有 A2：用 GPS 找最近的站（只拿來估站數）
      const g = pos.find(x => x.PlateNumb === plate), p = g && RMap.ll(g);
      if (p) {
        let best = Infinity;
        stops.forEach((s, i) => { if (!s[2]) return; const d = dist(p[0], p[1], s[2], s[3]); if (d < best) { best = d; bi = i; } });
        if (bi >= 0) how = `在 ${stops[bi][1]} 附近`;
      }
    }
    if (bi < 0) return { line: '這台車的位置還沒拿到，等一下會更新', how: '' };
    if (k < 0) return { line: '在清單點一站設成「你的站」，就會算離你還有幾站', how };
    const left = b && b.A2EventType === 0;
    if (bi > k || (bi === k && left)) return { line: '這台車已經過了你的站', how };
    const n = k - bi;
    if (n === 0) return { line: '這台車就在你的站', how };
    // 分鐘：你的站的到站預估是這台車的就直接用；中間沒有別台車也用；不然用時刻表的站間時間推算
    const e = ek(stops[k][0]);
    const between = near.some(x => x.PlateNumb !== plate && (() => { const j = stops.findIndex(s => s[0] === x.StopUID); return j > bi && j <= k; })());
    let min = null, approx = false;
    if (e && e.sec != null && (e.plate === plate || (!between && !e.plate))) min = Math.max(0, Math.round((e.sec - age) / 60));
    else if (e && e.sec != null && !between) { min = Math.max(0, Math.round((e.sec - age) / 60)); approx = true; }
    else {
      const off = sched && sched.off, a = off && off[stops[bi][0]], z = off && off[stops[k][0]];
      min = a != null && z != null && z > a ? Math.round(z - a) : Math.round(n * 1.6);
      approx = true;
    }
    return { line: `離你的站還有 ${n} 站、${approx ? '約' : '預估'} ${min} 分`, how };
  }
};

/* ---------- 火車：用時刻表＋誤點推算現在在哪 ---------- */
const TrainPos = {
  /** stops：[[id, name, dep, arr]]；回傳每站的到、開（分鐘，跨午夜會一直往上加） */
  times(stops) {
    let prev = -1, add = 0;
    return stops.map(s => {
      let a = mod(s[3] || s[2]), d = mod(s[2] || s[3]);
      if (a < 0) a = d; if (d < 0) d = a;
      if (prev >= 0 && a + add < prev - 600) add += 1440;
      a += add; if (d + add < a) d += 1440; d += add;
      prev = d;
      return [a, d];
    });
  },
  /**
   * 現在位置。live：台鐵 TrainLiveBoard 的一筆（可以沒有）。delay：分鐘。
   * 回傳 { state: 'before'|'at'|'move'|'done', i, j, frac, live }：move 代表在 i 和 j=i+1 之間
   */
  calc(D, date, delay = 0, live = null, now = Date.now()) {
    const st = D.stops, T = TrainPos.times(st), last = st.length - 1;
    const base = new Date(date + 'T00:00:00').getTime();
    const nm = (now - base) / 60000;
    const at = i => T[i][0] + delay, dp = i => T[i][1] + delay;
    const frac = i => i < last ? clamp((nm - dp(i)) / Math.max(1, at(i + 1) - dp(i)), 0.03, 0.97) : 0;
    if (live) {
      const cur = st.findIndex(s => s[0] === live.StationID || s[1] === zh(live.StationName));
      if (cur >= 0) {
        const s = live.TrainStationStatus;
        if (s === 1) return { state: 'at', i: cur, live: true };
        if (s === 2) return cur < last ? { state: 'move', i: cur, j: cur + 1, frac: frac(cur), live: true } : { state: 'done', i: last, live: true };
        // 0 = 進站中
        return cur > 0 ? { state: 'move', i: cur - 1, j: cur, frac: Math.max(0.85, frac(cur - 1)), live: true } : { state: 'at', i: 0, live: true };
      }
    }
    if (nm < dp(0)) return { state: 'before', i: 0, min: Math.round(dp(0) - nm) };
    if (nm >= at(last)) return { state: 'done', i: last };
    for (let i = 0; i <= last; i++) {
      if (nm >= at(i) && nm <= dp(i)) return { state: 'at', i };
      if (i < last && nm > dp(i) && nm < at(i + 1)) return { state: 'move', i, j: i + 1, frac: frac(i) };
    }
    return { state: 'done', i: last };
  },
  /** 快到站：離下一站 3 分鐘內或走了七成 */
  near(p, D, date, delay) {
    if (p.state !== 'move') return false;
    const T = TrainPos.times(D.stops), base = new Date(date + 'T00:00:00').getTime();
    const left = T[p.j][0] + delay - (Date.now() - base) / 60000;
    return left <= 3 || p.frac >= 0.7;
  },
  /** 推算的經緯度（兩站之間照比例） */
  latlon(p, D, kind) {
    const sts = Rail.stations(kind);
    const c = id => { const s = sts.find(x => x[0] === id); return s && s[2] && s[3] ? [+s[2], +s[3]] : null; };
    const a = c(D.stops[p.i][0]);
    if (p.state !== 'move') return a;
    const b = c(D.stops[p.j][0]);
    if (!a || !b) return a || b;
    return [a[0] + (b[0] - a[0]) * p.frac, a[1] + (b[1] - a[1]) * p.frac];
  }
};

/* ---------- 火車地圖 ---------- */
const TMap = {
  async draw(pg, box, D, kind, p) {
    if (!window.L) { await loadLeaflet(); if (!window.L) { box.innerHTML = '<div class="empty">地圖載入失敗</div>'; return; } }
    if (!box.isConnected) return;
    let m = pg.tmap;
    if (m && m.getContainer() !== box) { m.remove(); m = pg.tmap = null; }
    const sts = Rail.stations(kind);
    const c = id => { const s = sts.find(x => x[0] === id); return s && s[2] && s[3] ? [+s[2], +s[3]] : null; };
    if (!m) {
      m = pg.tmap = L.map(box, { zoomControl: false, attributionControl: true }).setView([23.5, 120.6], 8);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
      const pts = D.stops.map(s => c(s[0])).filter(Boolean);
      const color = kind === 'thsr' ? '#E46E2E' : '#5B6CC9';
      if (pts.length > 1) L.polyline(pts, { color, weight: 4, opacity: 0.7, dashArray: '6 6' }).addTo(m);
      D.stops.forEach(s => { const x = c(s[0]); if (x) L.circleMarker(x, { radius: 4, color, weight: 2, fillColor: '#FFFFFF', fillOpacity: 1 }).bindTooltip(esc(s[1]), { direction: 'top' }).addTo(m); });
      pg.tl = L.layerGroup().addTo(m);
      m.on('dragstart', () => { pg.tdrag = Date.now(); });
      if (pts.length) m.fitBounds(L.latLngBounds(pts), { padding: [24, 24] });
      setTimeout(() => m.invalidateSize(), 60);
      pg.tfirst = true;
    }
    pg.tl.clearLayers();
    const here = p && p.state !== 'before' && p.state !== 'done' ? TrainPos.latlon(p, D, kind) : null;
    if (here) {
      L.marker(here, { icon: L.divIcon({ className: '', html: `<div class="tmk ${kind}">${kind === 'thsr' ? '高鐵' : '車'}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }), zIndexOffset: 1000 }).addTo(pg.tl);
      if (!(pg.tdrag && Date.now() - pg.tdrag < 15000)) { if (pg.tfirst) { pg.tfirst = false; m.setView(here, 12); } else m.panTo(here); }
    }
  },
  destroy(pg) { if (pg.tmap) { pg.tmap.remove(); pg.tmap = null; } }
};

/* ---------- 車站小故事（固定的檔案，不用 AI 生成） ---------- */
const Trivia = {
  data: null, loading: null,
  load() {
    if (Trivia.data) return Promise.resolve(Trivia.data);
    if (!Trivia.loading) Trivia.loading = fetch('data/stations_trivia.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({}))
      .then(j => { Trivia.data = j && typeof j === 'object' ? j : {}; return Trivia.data; });
    return Trivia.loading;
  },
  /** 高鐵、台鐵的站號會重複（例如 1000），所以 key 前面加 THSR- / TRA- */
  pick(kind, id, seed) {
    const l = Trivia.data && Trivia.data[(kind === 'thsr' ? 'THSR-' : 'TRA-') + id];
    if (!Array.isArray(l) || !l.length) return null;
    const x = l[Math.abs(seed | 0) % l.length];
    return x && x.text && x.source ? x : null;
  },
  html(kind, st, train, why) {
    const x = Trivia.pick(kind, st[0], (+train || 0) + new Date().getDate());
    if (!x) return '';
    const url = /^https:\/\//.test(x.source) ? x.source : '';
    return `<div class="trivia"><small>${esc(why)}・${esc(st[1])}站小故事</small><p>${esc(x.text)}</p>${url ? `<button class="lnk" data-act="openSrc" data-arg="${esc(url)}">出處</button>` : `<small class="mute">出處：${esc(x.source)}</small>`}</div>`;
  }
};

/* ---------- 台鐵誤點排行 ---------- */
const TRA_STATUS = { 0: '快到', 1: '停在', 2: '剛離開' };
function openDelayRank() {
  const pg = {
    title: '台鐵誤點排行', backText: '火車', st: { list: null, at: 0, err: null },
    render() { pg.draw(); },
    async load() {
      const { r } = await Rail.liveAll(55000);
      pg.st.err = r.ok ? null : r;
      if (r.data) {
        pg.st.list = arr(r.data).filter(b => (b.DelayTime || 0) > 0).sort((a, b) => (b.DelayTime || 0) - (a.DelayTime || 0)).slice(0, 20);
        pg.st.at = r.at || Date.now();
      } else if (!pg.st.list) pg.st.list = [];
      pg.draw();
    },
    show() { if (!pg.poll) pg.poll = new Poller(pg.load, 60000); pg.poll.start(); },
    hide() { if (pg.poll) pg.poll.stop(); },
    draw() {
      const st = pg.st;
      let h = `<div class="small mute" style="padding:0 2px 10px">現在誤點最多的 20 班${st.at ? ` · 更新於 ${hm(new Date(st.at))}` : ''} · 每分鐘自動更新</div>`;
      if (st.err) h += `<div class="status warn">${ic('clock')}<div><b>${esc(Live.errText(st.err))}</b>${st.list && st.list.length ? '<small>先顯示上次查到的</small>' : ''}</div></div>`;
      if (!st.list) h += `<div class="loadcard"><div class="spin"></div><div><b>查全台列車</b><small>一次查全部，一分鐘最多一次</small></div></div>${'<div class="skel"></div>'.repeat(5)}`;
      else if (!st.list.length) h += '<div class="hint">現在沒有誤點的列車。</div>';
      else h += `<div class="box">${st.list.map((b, i) => {
        const type = zh(b.TrainTypeName).replace(/\(.*?\)|（.*?）/g, '') || '台鐵';
        const where = `${TRA_STATUS[b.TrainStationStatus] || '在'} ${zh(b.StationName)}`;
        return `<button class="row" data-act="followTra" data-arg="${esc(String(b.TrainNo))}"><span class="rank num">${i + 1}</span><div class="txt"><b>${esc(type)} ${esc(b.TrainNo)} 次</b><small>${esc(where)}</small></div><div class="r"><b class="delay">晚 ${+b.DelayTime || 0} 分</b></div>${ic('next')}</button>`;
      }).join('')}</div><div class="hint">點一班可以跟車，看它開到哪、後面各站預計幾點。</div>`;
      pg.body.innerHTML = h;
      fillIcons(pg.body);
    }
  };
  UI.push(pg, { deep: UI.stack.length > 0 });
}
UI.on('delayRank', () => openDelayRank());
UI.on('followTra', no => openTrain(no, ymd(), null, 'tra', { follow: true }));
// 出處：只開小故事檔案裡寫的那幾個網址（其他網址一律不開）
UI.on('openSrc', u => { const ok = Trivia.data && Object.values(Trivia.data).some(l => Array.isArray(l) && l.some(x => x && x.source === u)); if (ok && /^https:\/\//.test(u)) Native.open(u); });

/* ---------- 火車下一班小工具（第 4 項；要新外殼的 setTrainWidget） ---------- */
const TWidget = {
  busy: false,
  async push() {
    if (!NB || isDemo() || typeof NB.setTrainWidget !== 'function' || TWidget.busy) return;
    TWidget.busy = true;
    try {
      const saved = Home.saved().filter(s => s.t === 'tra' || s.t === 'thsr').slice(0, 3);
      const lb = Live.memo['v3/Rail/TRA/TrainLiveBoard'];
      const delay = {};
      if (lb && Date.now() - lb.at < 15 * 60000) for (const b of arr(lb.data)) delay[String(b.TrainNo)] = b.DelayTime || 0;
      const rows = [];
      for (const s of saved) {
        const deps = [];
        for (const add of [0, 1]) {
          const date = ymd(addDays(new Date(), add));
          const od = await Rail.odQuick(s.t, s.o.id, s.d.id, date);
          for (const t of (od && od.list) || []) {
            const at = new Date(`${date}T${t[2]}:00`).getTime();
            if (!isFinite(at) || at < Date.now() - 30 * 60000) continue;
            deps.push({ at, no: String(t[0]), type: String(t[1] || ''), arr: String(t[3] || ''), delay: s.t === 'tra' && delay[t[0]] != null ? delay[t[0]] : -1 });
          }
          if (deps.length >= 8) break;
        }
        deps.sort((a, b) => a.at - b.at);
        rows.push({ id: s.id, kind: s.t, o: s.o.name, d: s.d.name, deps: deps.slice(0, 8) });
      }
      NB.setTrainWidget(JSON.stringify({ rows, at: Date.now(), delayAt: lb ? lb.at : 0 }));
    } catch (e) { } finally { TWidget.busy = false; }
  }
};
(() => {
  const set = Home.setSaved, ref = Home.refresh;
  Home.setSaved = function (l) { set.call(Home, l); TWidget.push(); };
  Home.refresh = async function () { try { return await ref.apply(Home, arguments); } finally { TWidget.push(); } };
  const tl = TrainTab.load;
  TrainTab.load = async function () { try { return await tl.apply(TrainTab, arguments); } finally { TWidget.push(); } };
})();
