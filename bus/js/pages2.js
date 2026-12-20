'use strict';
/* ====================== 火車（台鐵、高鐵、捷運） ====================== */
const TrainTab = {
  seg: LS.get('trainSeg', 'tra'), tok: 0, liveErr: '', day: 0, from: null, asked: false, list: null, board: {}, err: '', showPast: false, busy: false,
  metro: LS.get('metro', { op: 'KRTC', st: null }), mlist: null,
  od(kind) {
    const def = kind === 'thsr' ? { o: { id: '1060', name: '台南' }, d: { id: '1000', name: '台北' } }   // 2.6：1070 其實是左營，台南是 1060
      : { o: { id: '4220', name: '臺南' }, d: { id: '4160', name: '善化' } };
    return LS.get('od_' + kind, def);
  },
  setOd(kind, v) { LS.set('od_' + kind, v); },
  show() { TrainTab.render(); if (TrainTab.asked || TrainTab.seg === 'metro') TrainTab.load(); if (!TrainTab.poll) TrainTab.poll = new Poller(() => TrainTab.load(true), 60000); TrainTab.poll.start(false); },
  hide() { if (TrainTab.poll) TrainTab.poll.stop(); },
  async load(quiet) {
    const k = TrainTab.seg;
    if (k === 'metro') return TrainTab.loadMetro();
    if (!TrainTab.asked) return;
    const { o, d } = TrainTab.od(k);
    const date = ymd(addDays(new Date(), TrainTab.day));
    const tok = ++TrainTab.tok;
    // 1) 手機裡有就馬上顯示（整天時刻表一天只下載一次）
    const quick = await Rail.odQuick(k, o.id, d.id, date);
    if (tok !== TrainTab.tok) return;
    if (quick) { TrainTab.list = quick.list; TrainTab.err = ''; TrainTab.busy = false; }
    else if (!quiet) { TrainTab.list = null; TrainTab.busy = true; TrainTab.err = ''; }
    TrainTab.render();
    // 2) 沒有才下載
    if (!quick) {
      const od = await Rail.od(k, o.id, d.id, date);
      if (tok !== TrainTab.tok) return;
      TrainTab.list = od ? od.list : (TrainTab.list || []);
      TrainTab.err = od ? '' : Live.errText(Live.lastErr) || '查不到時刻表';
      TrainTab.busy = false;
      TrainTab.render();
    }
    // 3) 誤點：全台列車一次查（一分鐘最多一次，停靠站頁也共用）
    if (k === 'tra' && TrainTab.day === 0 && TrainTab.list && TrainTab.list.length) {
      const b = await Rail.board(o.id);
      if (tok !== TrainTab.tok) return;
      TrainTab.board = b.map;
      TrainTab.liveErr = b.ok ? '' : Live.errText(b.r);
    } else { TrainTab.board = {}; TrainTab.liveErr = ''; }
    TrainTab.render();
  },
  async loadMetro() {
    const m = TrainTab.metro;
    const tok = ++TrainTab.tok;
    TrainTab.err = '';
    // 1) 車站清單：手機裡有就直接用；沒有先畫畫面（不會空白），再查
    if (!TrainTab.mst || TrainTab.mst.op !== m.op) {
      const st = await Native.readData(`metro_${m.op}.json`);
      TrainTab.mst = { op: m.op, list: st || [], loading: !st };
    }
    // 2) 這站的時刻表手機裡有就先顯示
    const ttName = m.st ? `metro_tt_${m.op}_${m.st}.json` : '';
    const stored = ttName ? await Native.readData(ttName) : null;
    if (tok !== TrainTab.tok) return;
    TrainTab.mlist = stored && stored.length ? TrainTab.metroRows(stored) : null;
    TrainTab.render();
    if (TrainTab.mst.loading) {
      const r = await Live.get(`v2/Rail/Metro/Station/${m.op}?$select=StationID,StationName`, { ttl: 86400000 });
      if (r.ok) { const st = arr(r.data).map(s => [s.StationID, zh(s.StationName)]); Native.writeData(`metro_${m.op}.json`, st); TrainTab.mst = { op: m.op, list: st }; }
      else { TrainTab.mst.loading = false; TrainTab.err = Live.errText(r); }
      if (tok !== TrainTab.tok) return;
      TrainTab.render();
    }
    if (!m.st) return;
    // 3) 即時（有的話換掉時刻表）
    const r = await Live.get(`v2/Rail/Metro/LiveBoard/${m.op}?$filter=${q(`StationID eq '${m.st}'`)}`, { ttl: 25000 });
    if (tok !== TrainTab.tok) return;
    const rows = arr(r.data).map(x => ({ head: x.TripHeadSign || ('往' + zh(x.DestinationStationName)), min: x.EstimateTime, live: true }));
    if (rows.length) { TrainTab.mlist = rows; TrainTab.render(); return; }
    // 4) 沒有即時就用時刻表（存手機，下次馬上有）
    if (!stored) {
      const t = await Live.get(`v2/Rail/Metro/StationTimeTable/${m.op}?$filter=${q(`StationID eq '${m.st}'`)}`, { ttl: 3600000 });
      if (tok !== TrainTab.tok) return;
      if (t.ok) {
        const keep = arr(t.data).map(x => ({ ServiceDay: x.ServiceDay, DestinationStationName: x.DestinationStationName, Timetables: (x.Timetables || []).map(y => ({ DepartureTime: y.DepartureTime || y.ArrivalTime })) }));
        Native.writeData(ttName, keep);
        TrainTab.mlist = TrainTab.metroRows(keep);
      } else { TrainTab.mlist = TrainTab.mlist || []; TrainTab.err = Live.errText(t); }
    } else if (!r.ok) TrainTab.err = Live.errText(r);
    TrainTab.render();
  },
  /** 時刻表 → 各方向接下來三班 */
  metroRows(tt) {
    const day = DAYKEYS[new Date().getDay()];
    const nm = nowMin(), rows = [];
    for (const s of arr(tt)) {
      if (s.ServiceDay && s.ServiceDay[day] === 0) continue;
      const next = (s.Timetables || []).map(x => mod(x.DepartureTime || x.ArrivalTime)).filter(x => x >= nm).sort((a, b) => a - b).slice(0, 3);
      if (next.length) rows.push({ head: '往' + zh(s.DestinationStationName), times: next.map(fmtMin), live: false });
    }
    return rows;
  },
  render() {
    const el = $('#tab-train');
    if (!el || UI.tab !== 'train') return;
    const k = TrainTab.seg;
    let h = `<div class="top"><div class="grow"><h1>火車</h1></div>`;
    if (k !== 'metro') {
      const { o, d } = TrainTab.od(k);
      const saved = Home.saved().some(s => s.t === k && s.o.id === o.id && s.d.id === d.id);
      h += `<button class="roundbtn${saved ? ' on' : ''}" data-act="saveOd" aria-label="加到常用">${ic(saved ? 'starf' : 'star')}</button>`;
    }
    h += `</div><div class="seg">${[['tra', '台鐵'], ['thsr', '高鐵'], ['metro', '捷運']].map(([a, n]) => `<button class="${k === a ? 'on' : ''}" data-act="tseg" data-arg="${a}">${n}</button>`).join('')}</div>`;
    if (k === 'metro') {
      const m = TrainTab.metro;
      h += `<div class="chips">${METROS.map(([a, n]) => `<button class="chip${m.op === a ? ' on' : ''}" data-act="mop" data-arg="${a}">${n}</button>`).join('')}</div><div style="height:10px"></div>`;
      const st = (TrainTab.mst && TrainTab.mst.list) || [];
      const cur = st.find(s => s[0] === m.st);
      h += `<button class="odf" data-act="mstPick"><small>車站</small><b>${cur ? esc(cur[1]) : m.st ? esc(m.st) : TrainTab.mst && TrainTab.mst.loading ? '車站清單下載中…' : '點這裡選車站'}</b></button>`;
      if (TrainTab.err) h += `<div style="height:10px"></div><div class="status warn">${ic('clock')}<div><b>${esc(TrainTab.err)}</b></div></div>`;
      if (!m.st) h += `<div class="hint">選車站後顯示各方向下一班還有幾分到。</div>`;
      else if (!TrainTab.mlist) h += `<div style="height:12px"></div><div class="loadcard"><div class="spin"></div><div><b>查這站的班次</b><small>沒有即時資料的話會改用時刻表，並存在手機</small></div></div>${'<div class="skel"></div>'.repeat(3)}`;
      else h += '<div style="height:12px"></div>' + (TrainTab.mlist.length ? `<div class="box">${TrainTab.mlist.map(r => `<div class="row">${ic('metro')}<div class="txt"><b>${esc(r.head)}</b><small>${r.live ? '即時' : '時刻表'}</small></div><div class="r">${r.live ? `<b>${r.min <= 0 ? '進站' : r.min + ' 分'}</b>` : `<b>${esc(r.times[0])}</b><div class="small mute">${esc(r.times.slice(1).join('、'))}</div>`}</div></div>`).join('')}</div>` : `<div class="hint">這站現在查不到班次。</div>`);
      el.innerHTML = h;
      fillIcons(el);
      return;
    }
    const { o, d } = TrainTab.od(k);
    if (k === 'tra') h += `<div class="chips"><button class="chip" data-act="delayRank">${ic('clock')}誤點排行（現在最多的 20 班）</button></div><div style="height:10px"></div>`;
    h += `<div class="od"><button class="odf" data-act="pickSt" data-arg="o"><small>起站</small><b>${esc(o.name)}</b></button><button class="swapbtn" data-act="swapOd" aria-label="對調">${ic('swaph')}</button><button class="odf" data-act="pickSt" data-arg="d"><small>迄站</small><b>${esc(d.name)}</b></button></div>
      <div class="lbl">日期</div><div class="chips">${['今天', '明天', '後天'].map((n, i) => `<button class="chip${TrainTab.day === i ? ' on' : ''}" data-act="tday" data-arg="${i}">${n}</button>`).join('')}</div>
      <div class="lbl">幾點以後</div><div class="chips"><button class="chip${TrainTab.from == null ? ' on' : ''}" data-act="tfrom" data-arg="now">現在</button><button class="chip${TrainTab.from != null ? ' on' : ''}" data-act="tfrom" data-arg="pick">${TrainTab.from != null ? esc(fmtMin(TrainTab.from)) + ' 以後' : '指定時間'}</button></div>
      <div style="height:14px"></div><button class="btn main big" data-act="tquery">${TrainTab.busy ? '查詢中…' : '查詢時刻表'}</button>`;
    if (!TrainTab.asked) {
      h += `<div class="hint">選好起訖站按「查詢時刻表」。點某一班可以看停靠站和現在到哪。</div>`;
      el.innerHTML = h;
      fillIcons(el);
      return;
    }
    h += '<div style="height:14px"></div>';
    if (TrainTab.err) h += `<div class="status warn">${ic('clock')}<div><b>${esc(TrainTab.err)}</b><small>${TrainTab.list && TrainTab.list.length ? '先顯示時刻表' : '等一下會自動再查'}</small></div></div>`;
    else if (TrainTab.liveErr && TrainTab.list && TrainTab.list.length) h += `<div class="small mute" style="padding:0 2px 8px">誤點資料還沒拿到（${esc(TrainTab.liveErr)}），先顯示時刻表</div>`;
    if (!TrainTab.list) h += `<div class="loadcard"><div class="spin"></div><div><b>下載${TrainTab.day ? (TrainTab.day === 1 ? '明天' : '後天') : '今天'}的${k === 'thsr' ? '高鐵' : '台鐵'}時刻表</b><small>${k === 'tra' ? '用台鐵開放資料，不佔 TDX 次數；' : ''}下載一次，之後打開就馬上有</small></div></div>${'<div class="skel"></div>'.repeat(4)}`;
    else if (!TrainTab.list.length) h += `<div class="hint">沒有班次。</div>`;
    else {
      const nm = TrainTab.from != null ? TrainTab.from : TrainTab.day === 0 ? nowMin() : -1;
      const past = TrainTab.list.filter(t => mod(t[2]) + (TrainTab.board[t[0]] || 0) < nm);
      const rest = TrainTab.list.filter(t => mod(t[2]) + (TrainTab.board[t[0]] || 0) >= nm);
      if (past.length) h += `<button class="fold" data-act="tpast">${TrainTab.showPast ? '收起' : `${TrainTab.from != null ? fmtMin(TrainTab.from) + ' 以前' : '已經開走'}的 ${past.length} 班`}</button>`;
      const rows = (TrainTab.showPast ? past : []).concat(rest);
      const rems = Native.getReminders();
      h += rows.length ? `<div class="box">${rows.map(t => {
        const dl = TrainTab.board[t[0]];
        const dur = (mod(t[3]) - mod(t[2]) + 1440) % 1440;
        const isRem = rems.some(r => r.kind === 'tra' && r.trainNo === t[0] && r.once && r.once.to > Date.now());
        const arg = `${t[0]}|${ymd(addDays(new Date(), TrainTab.day))}|${o.id},${d.id}|${k}`;
        // 整列都可以點（台鐵、高鐵都能看停靠站），鈴鐺另外算
        return `<div class="row trow" data-act="train" data-arg="${esc(arg)}"><button class="txt" style="text-align:left" data-act="train" data-arg="${esc(arg)}"><div class="train"><span class="tm num">${esc(t[2])}</span><span class="arrow">→</span><span class="tm num">${esc(t[3])}</span><span class="mute small">${Math.floor(dur / 60) ? Math.floor(dur / 60) + ' 小時 ' : ''}${dur % 60} 分</span></div>
          <small>${esc(t[1])} ${esc(t[0])} 次${t[4] ? ' · 往' + esc(t[4]) : ''} ${dl == null ? '' : dl > 0 ? `<span class="delay">晚 ${dl} 分</span>` : '<span class="ontime">準點</span>'}</small></button>
          ${k === 'tra' && TrainTab.day === 0 ? `<button class="iconbtn${isRem ? ' on' : ''}" data-act="traRemOne" data-arg="${esc([t[0], t[2], o.id, o.name, t[1]].join('|'))}" aria-label="誤點通知">${ic(isRem ? 'bellf' : 'bell')}</button>` : ''}</div>`;
      }).join('')}</div>` : `<div class="hint">這個時間以後沒有班次了。</div>`;
      h += `<div class="hint">${k === 'tra' ? `點某一班可以看停靠站和現在到哪。${TrainTab.day === 0 ? `按鈴鐺的班次，晚 ${Cfg.get().threshold} 分以上會通知你。` : ''}` : '點某一班可以看停靠站。高鐵的班次是時刻表。'}</div>`;
    }
    el.innerHTML = h;
    fillIcons(el);
  }
};
UI.tabs.train = TrainTab;
UI.on('tseg', a => { TrainTab.seg = a; LS.set('trainSeg', a); TrainTab.err = ''; TrainTab.render(); TrainTab.load(); });
UI.on('tday', a => { TrainTab.day = +a; if (TrainTab.asked) TrainTab.load(); else TrainTab.render(); });
UI.on('tquery', () => { TrainTab.asked = true; TrainTab.showPast = false; TrainTab.load(); });
UI.on('tfrom', a => {
  if (a === 'now') { TrainTab.from = null; TrainTab.render(); return; }
  pickWhen('幾點以後', null, (dt, v) => { TrainTab.from = mod(v); TrainTab.render(); }, { noDay: true });
});
UI.on('mstPick', () => {
  const st = (TrainTab.mst && TrainTab.mst.list) || [];
  UI.sheet(`<div class="sheethead"><h2>選車站</h2><button class="roundbtn" data-act="close" aria-label="關閉">${ic('x')}</button></div><div class="sbox">${ic('search')}<input id="mq" placeholder="打站名" autocomplete="off"></div><div style="height:10px"></div><div class="box" id="ml"></div>`, s => {
    const inp = $('#mq', s);
    const show = () => {
      const t = inp.value.trim();
      const f = st.filter(x => !t || x[1].includes(t) || x[0].toUpperCase().includes(t.toUpperCase())).slice(0, 80);
      $('#ml', s).innerHTML = f.length ? f.map(x => `<button class="row" data-act="mstSet" data-arg="${esc(x[0])}"><div class="txt"><b>${esc(x[1])}</b><small>${esc(x[0])}</small></div></button>`).join('') : `<div class="row mute">${st.length ? '找不到' : '車站資料還沒拿到，等一下再試'}</div>`;
    };
    inp.addEventListener('input', show);
    show();
  });
});
UI.on('mstSet', id => { TrainTab.metro.st = id; LS.set('metro', TrainTab.metro); UI.closeSheet(); TrainTab.loadMetro(); });
UI.on('tpast', () => { TrainTab.showPast = !TrainTab.showPast; TrainTab.render(); });
UI.on('mop', a => { TrainTab.metro = { op: a, st: null }; LS.set('metro', TrainTab.metro); TrainTab.err = ''; TrainTab.loadMetro(); });
UI.on('swapOd', () => { const k = TrainTab.seg, v = TrainTab.od(k); TrainTab.setOd(k, { o: v.d, d: v.o }); if (TrainTab.asked) TrainTab.load(); else TrainTab.render(); });
UI.on('saveOd', () => { const k = TrainTab.seg, v = TrainTab.od(k); Home.toggleRail(k, v.o, v.d); TrainTab.render(); DL.all({ only: j => j[0] === 'od' }); });
UI.on('pickSt', which => {
  const k = TrainTab.seg;
  const list = Rail.stations(k);
  UI.sheet(`<div class="sheethead"><h2>${which === 'o' ? '起站' : '迄站'}</h2><button class="roundbtn" data-act="close" aria-label="關閉">${ic('x')}</button></div><div class="sbox">${ic('search')}<input id="stq" placeholder="打站名，例如：台南" autocomplete="off"></div><div style="height:10px"></div><div class="box" id="stl"></div>`, s => {
    const inp = $('#stq', s);
    const show = () => {
      const t = inp.value.trim().replace('台', '臺');
      const f = list.filter(x => !t || x[1].includes(t) || x[1].includes(inp.value.trim())).slice(0, 60);
      $('#stl', s).innerHTML = f.length ? f.map(x => `<button class="row" data-act="stPick" data-arg="${esc(which + '|' + x[0] + '|' + x[1])}"><div class="txt"><b>${esc(x[1])}</b></div></button>`).join('') : `<div class="row mute">${list.length ? '找不到' : '還沒下載車站資料（設定 → 下載）'}</div>`;
    };
    inp.addEventListener('input', show);
    show();
  });
});
UI.on('stPick', a => {
  const [which, id, name] = a.split('|');
  const k = TrainTab.seg, v = TrainTab.od(k);
  v[which] = { id, name };
  TrainTab.setOd(k, v);
  UI.closeSheet();
  if (TrainTab.asked) TrainTab.load(); else TrainTab.render();
});
UI.on('railTab', a => {
  const [kind, o, d] = a.split('|');
  if (o && d) TrainTab.setOd(kind, { o: { id: o, name: Rail.stName(kind, o) }, d: { id: d, name: Rail.stName(kind, d) } });
  TrainTab.seg = kind;
  TrainTab.asked = true;
  UI.acts.tab('train');
});
UI.on('railFrom', id => { const v = TrainTab.od('tra'); v.o = { id, name: Rail.stName('tra', id) }; TrainTab.setOd('tra', v); TrainTab.seg = 'tra'; TrainTab.asked = false; UI.acts.tab('train'); });

/* ====================== 公車到哪站（路線即時） ====================== */
function openRoute(city, ru, dir, stop) {
  const r = Store.route(city, ru);
  if (!r) { toast('手機裡沒有這條路線，先到設定下載站牌資料'); return; }
  const rec = LS.get('recentRoutes', []).filter(x => !(x.uid === ru && x.city === city));
  rec.unshift({ city, uid: ru, n: r.n, dep: r.dep, dest: r.dest });
  LS.set('recentRoutes', rec.slice(0, 8));
  const pg = {
    title: '', backText: UI.tab === 'home' ? '常用' : '返回', st: { dir: +dir || 0, stop, sub: null, eta: {}, buses: [], at: 0, err: null, n: 0, live: false, mode: LS.get('rmode', 'list'), pos: [], posAt: 0, posErr: null, follow: null },
    get right() { return `<button class="roundbtn" data-act="rstar" aria-label="加到常用">${ic('star')}</button>`; },
    render(body) { pg.draw(); },
    async load() {
      const st = pg.st;
      const e = await Bus.route(city, ru, r.n);
      st.eta = {};
      for (const it of e.items) {
        const v = Bus.read(it), k = it.StopUID + '|' + (it.Direction || 0);
        if (it.SubRouteUID) st.eta[it.SubRouteUID + '|' + k] = v;
        const o = st.eta[k];   // 沒有支線資料時，同一站取最快的那班
        if (!o || o.sec == null || (v.sec != null && v.sec < o.sec)) st.eta[k] = v;
      }
      st.err = e.r.ok ? null : e.r;
      if (e.items.length) { st.live = true; st.at = e.r.at || Date.now(); }
      // 清單：公車位置每 60 秒查一次，到站時間每 30 秒。
      // 地圖（2.6）：車的 GPS 另外每 20 秒查；到站時間改成每 60 秒，跟車時才查 A2（算站數），一分鐘最多 5 次
      const needNear = st.mode === 'map' ? !!st.follow : (st.n++ % 2 === 0 || !e.r.ok);
      if (needNear) {
        const nb = await Bus.near(city, ru, r.n);
        if (nb.r.ok || nb.items.length) st.buses = nb.items;
      }
      pg.draw();
    },
    async loadPos() {
      const st = pg.st;
      if (st.mode !== 'map') return;
      const p = await Bus.pos(city, ru, r.n);
      if (p.r.ok || p.items.length) { st.pos = p.items; st.posAt = p.r.at || Date.now(); }
      st.posErr = p.r.ok ? null : p.r;
      pg.draw();
    },
    show() {
      if (!pg.poll) pg.poll = new Poller(pg.load, () => pg.st.mode === 'map' ? 60000 : 30000);
      pg.poll.start();
      if (pg.st.mode === 'map') { if (!pg.mpoll) pg.mpoll = new Poller(pg.loadPos, 20000); pg.mpoll.start(); }
    },
    hide() { if (pg.poll) pg.poll.stop(); if (pg.mpoll) pg.mpoll.stop(); },
    destroy() { RMap.destroy(pg); },
    draw() {
      const st = pg.st;
      const all = Store.subs(city, ru);
      let sub = all.find(x => x.i === st.sub);
      if (!sub) { sub = Store.pickSub(city, ru, st.dir, st.stop) || all[0]; if (sub) st.sub = sub.i; }
      const d = sub ? sub.d : st.dir;
      st.dir = d;
      const stops = Store.subStops(city, sub);
      const ek = s => (sub && sub.u && st.eta[sub.u + '|' + s + '|' + d]) || st.eta[s + '|' + d];
      const dest = stops.length ? stops[stops.length - 1][1] : (d ? r.dep : r.dest);
      const k = stops.findIndex(s => s[0] === st.stop);
      const saved = st.stop && Home.isSaved(city, st.stop, ru, d);
      const star = $('[data-act="rstar"]', pg.el);
      if (star) { star.innerHTML = ic(saved ? 'starf' : 'star'); star.classList.toggle('on', !!saved); star.hidden = k < 0; }
      // 公車在哪：即時位置（每 60 秒）＋到站時間 1 分內的站
      const at = new Map(), plates = new Map();
      for (const b of st.buses) if ((b.Direction || 0) === d) { const i = stops.findIndex(s => s[0] === b.StopUID); if (i >= 0) { at.set(i, b.A2EventType === 0 ? 'left' : 'at'); if (b.PlateNumb) plates.set(i, (plates.get(i) || []).concat(b.PlateNumb)); } }
      stops.forEach((s, i) => { const e = ek(s[0]); if (e && e.sec != null && e.sec <= 45 && !at.has(i)) at.set(i, 'at'); });
      let bi = -1;
      for (const i of at.keys()) if (i <= k && i > bi) bi = i;
      const age = st.at ? (Date.now() - st.at) / 1000 : 0;
      let h = `<div class="rhead">${busBadge(r.n)}<div><b>往 ${esc(dest)}</b><small>${st.live ? `即時 · 每 30 秒更新${st.at ? ' · ' + hm(new Date(st.at)) : ''}` : '時刻表'} · ${esc(cityName(city))}</small></div></div>`;
      if (st.err) h += `<div class="status warn">${ic('clock')}<div><b>${esc(Live.errText(st.err))}</b><small>${st.at ? '顯示 ' + hm(new Date(st.at)) + ' 的資料' : '旁邊先顯示時刻表的時間'}</small></div></div>`;
      if (k >= 0) {
        const e = ek(stops[k][0]);
        let line;
        if (e && e.sec != null) line = (bi >= 0 && bi <= k ? `公車還有 ${k - bi} 站、` : '') + `約 ${Math.max(0, Math.round((e.sec - age) / 60))} 分到`;
        else if (e && e.status) line = STOP_STATUS[e.status];
        else { const sn = schedNext(city, ru, d, stops[k][0]); line = sn && sn.freq ? `約每 ${sn.freq[0]} 分一班` : sn && sn.at ? `時刻表：${sn.tomorrow ? '明天 ' : ''}${sn.at}` : '還沒有到站時間'; }
        h += `<div class="yours"><b>你的站：${esc(stops[k][1])}</b><span>${esc(line)}${e && e.sec != null && e.plate ? ` · ${esc(e.plate)}` : ''}</span></div>`;
      }
      if (all.length > 1) {
        // 支線（例如 103 有好幾條）：照方向排，名字用 TDX 的支線名稱，沒有就用起訖站
        const label = x => {
          const ss = Store.subStops(city, x);
          let nm = String(x.name || '').replace(new RegExp('^' + r.n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '路?\\s*'), '').trim();
          if (!nm || nm === r.n) nm = ss.length ? ss[0][1] + '→' + ss[ss.length - 1][1] : '往 ' + (x.d ? r.dep : r.dest);
          return nm;
        };
        const ord = all.slice().sort((a, b) => a.d - b.d || a.i - b.i);
        h += `<div class="subsw">${ord.map(x => `<button class="chip${x === sub ? ' on' : ''}" data-act="rsub" data-arg="${x.i}">${esc(label(x))}</button>`).join('')}</div>`;
      }
      h += `<div class="seg rmseg"><button class="${st.mode !== 'map' ? 'on' : ''}" data-act="rmode" data-arg="list">清單</button><button class="${st.mode === 'map' ? 'on' : ''}" data-act="rmode" data-arg="map">地圖看車</button></div>`;
      // 跟車那一行（清單、地圖都有）
      const sched = Store.sched[city] && Store.sched[city][ru + '|' + d];
      const fbar = () => {
        if (!st.follow) return '';
        const f = RMap.followText({ plate: st.follow, stops, k, near: st.buses.filter(b => (b.Direction || 0) === d), pos: st.pos.filter(b => (b.Direction || 0) === d), ek, age, sched });
        return `<div class="followbar"><div class="txt"><b>跟車中 ${esc(st.follow)}</b><span>${esc(f.line)}</span>${f.how ? `<small>${esc(f.how)}</small>` : ''}</div><button class="btn" data-act="rfollowStop">停止跟車</button></div>`;
      };
      if (st.mode === 'map') {
        const mine = st.pos.filter(b => (b.Direction || 0) === d), other = st.pos.length - mine.length;
        const dirs = [...new Set(all.map(x => x.d))].sort();
        let top = h;
        if (dirs.length > 1) top += `<div class="seg rmseg sm">${dirs.map(x => { const ss = Store.subStops(city, Store.subs(city, ru, x)[0]); return `<button class="${x === d ? 'on' : ''}" data-act="rdir" data-arg="${x}">${x ? '返程' : '去程'} · 往 ${esc(ss.length ? ss[ss.length - 1][1] : (x ? r.dep : r.dest))}</button>`; }).join('')}</div>`;
        if (st.posErr) top += `<div class="status warn">${ic('clock')}<div><b>${esc(Live.errText(st.posErr))}</b>${st.posAt ? `<small>顯示 ${hm(new Date(st.posAt))} 的位置</small>` : ''}</div></div>`;
        let foot = `<div class="small mute" style="padding:2px 2px 8px">${st.posAt ? `車的位置更新於 ${hm(new Date(st.posAt))} · 每 20 秒更新` : '查車的位置中…'}${other ? ` · 另一個方向 ${other} 台` : ''}</div>`;
        if (mine.length) foot += `<div class="chips platechips">${mine.map(b => { const old = RMap.age(b) > RMap.STALE; return `<button class="chip${b.PlateNumb === st.follow ? ' on' : ''}${old ? ' old' : ''}" data-act="rfollow" data-arg="${esc(b.PlateNumb || '')}">${ic('bus')}${esc(b.PlateNumb || '車')}${old ? '（GPS 舊）' : ''}</button>`; }).join('')}</div>`;
        else if (st.posAt) foot += '<div class="hint">這個方向現在地圖上沒有車。</div>';
        foot += `<p class="small mute">點地圖上的車或上面的車牌可以跟車；點站可以設成「你的站」。灰色的車代表 GPS 超過 2 分鐘沒更新。</p>` + fbar();
        let box = $('.r26map', pg.body);
        if (!box) { pg.body.innerHTML = '<div class="r26head"></div><div class="map r26map"></div><div class="r26foot"></div>'; box = $('.r26map', pg.body); }
        $('.r26head', pg.body).innerHTML = top;
        $('.r26foot', pg.body).innerHTML = foot;
        fillIcons(pg.body);
        RMap.draw(pg, box, { key: (sub ? sub.i : d) + '|' + st.stop, stops, mine: k, buses: mine, follow: st.follow, onStop: u => UI.acts.rpick(u), onBus: p => UI.acts.rfollow(p) });
        return;
      }
      RMap.destroy(pg);
      let folIdx = -1;
      if (st.follow) for (const [i, l] of plates) if (l.includes(st.follow)) folIdx = i;
      h += '<div class="strip">';
      stops.forEach((s, i) => {
        const e = ek(s[0]);
        const past = k >= 0 && bi >= 0 && i < bi;
        let t;
        if (past) t = '<span class="t muted">已過站</span>';
        else if (e && e.sec != null) { const m = Math.round((e.sec - age) / 60); t = m <= 0 ? '<span class="t cap now">進站中</span>' : `<span class="t num${m <= 3 ? ' soon' : ''}">${m} 分</span>`; }
        else if (e && e.status) t = `<span class="t muted">${STOP_STATUS[e.status]}</span>`;
        else { const sn = schedNext(city, ru, d, s[0]); t = `<span class="t muted">${sn && sn.freq ? '約 ' + sn.freq[0] + ' 分一班' : sn && sn.at ? (sn.tomorrow ? '明 ' : '') + sn.at : sn && sn.none ? '今天沒車' : '—'}</span>`; }
        const bus = at.get(i);
        const cls = ['stop', past ? 'past' : '', i === k ? 'mine' : '', bus === 'at' ? 'here' : '', i === folIdx ? 'fol' : ''].join(' ');
        const pl = (plates.get(i) || []).map(p => `<span class="plate${p === st.follow ? ' on' : ''}" data-act="rfollow" data-arg="${esc(p)}">${esc(p)}</span>`).join('');
        h += `<button class="${cls}" style="width:100%;text-align:left" data-act="rpick" data-arg="${esc(s[0])}"><span class="dot"></span>${bus ? `<span class="busic${bus === 'left' ? ' between' : ''}">${ic('bus')}</span>` : ''}<span class="nm">${esc(s[1])}${pl}</span>${bus === 'at' && i !== k && !pl ? '<span class="pill">公車在這</span>' : ''}${t}</button>`;
      });
      h += '</div>';
      if (!stops.length) h += '<div class="empty">這個方向沒有站牌資料。</div>';
      h += `<p class="small mute">點一站設成「你的站」，再按右上角 ☆ 加到常用。點站旁的車牌可以跟車。</p>` + fbar();
      pg.body.innerHTML = h;
      fillIcons(pg.body);
      if (!pg.scrolled && k > 2) { pg.scrolled = true; const m = $('.stop.mine', pg.body); if (m && m.scrollIntoView) m.scrollIntoView({ block: 'center' }); }
      if (st.follow && folIdx >= 0 && pg.folIdx !== folIdx) { pg.folIdx = folIdx; const m = $('.stop.fol', pg.body); if (m && m.scrollIntoView) m.scrollIntoView({ block: 'center' }); }
    }
  };
  UI.push(pg);
  UI.acts.rdir = a => { pg.st.dir = +a; pg.st.sub = null; pg.draw(); };
  UI.acts.rsub = a => { pg.st.sub = +a; pg.scrolled = false; pg.draw(); const c = $('.subsw .chip.on', pg.body); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest', inline: 'center' }); };
  UI.acts.rpick = a => { pg.st.stop = a; pg.draw(); };
  UI.acts.rstar = () => { if (pg.st.stop) { Home.toggleBus(city, pg.st.stop, ru, pg.st.dir); pg.draw(); } };
  UI.acts.rmode = a => {
    const st = pg.st;
    if (st.mode === a) return;
    st.mode = a === 'map' ? 'map' : 'list';
    LS.set('rmode', st.mode);
    if (st.mode === 'map') { if (!pg.mpoll) pg.mpoll = new Poller(pg.loadPos, 20000); pg.mpoll.start(); }
    else if (pg.mpoll) pg.mpoll.stop();
    if (pg.poll && pg.poll.on) pg.poll.later();   // 換更新間隔
    pg.draw();
  };
  UI.acts.rfollow = p => {
    if (!p) return;
    pg.st.follow = p; pg.rfolFirst = null; pg.folIdx = -1; pg.rdrag = 0;
    pg.draw();
    if (pg.st.mode === 'map' && pg.poll && pg.poll.on) pg.poll.run();   // 馬上拿 A2 算站數
  };
  UI.acts.rfollowStop = () => { pg.st.follow = null; pg.draw(); };
}
UI.on('route', a => { const [c, ru, d, s] = a.split('|'); openRoute(c, ru, +d || 0, s || null); });

/* ====================== 火車班次詳細 ====================== */
function openTrain(no, date, marks, kind = 'tra', opt = {}) {
  const today = date === ymd();
  const isTra = kind !== 'thsr';
  const follow = !!opt.follow && today;   // 2.6：跟車（清單＋地圖＋車站小故事）
  const key = no + date + (follow ? 'f' : '');
  if (UI.stack.length && UI.stack[UI.stack.length - 1].trainKey === key) return;   // 連點兩下只開一次
  const pg = {
    title: '', trainKey: key, backText: follow ? '返回' : '火車', st: { data: null, live: null, err: null, openBefore: false, openAfter: false, mode: LS.get('tmode', 'list') },
    render() { UI.setTitle(pg, ''); pg.draw(); },
    async load() {
      if (!pg.st.data) { const qk = await Rail.trainQuick(no, date, kind); if (qk) { pg.st.data = qk; pg.draw(); } }   // 手機裡有就先畫
      if (!pg.st.data) { pg.st.err = null; pg.draw(); const d = await Rail.train(no, date, kind); if (d.err) pg.st.err = d.err; else { pg.st.data = d; pg.st.err = null; } pg.draw(); }
      if (today && isTra) { const l = await Rail.live(no); pg.st.live = l.b || null; pg.st.liveOk = l.r.ok; pg.st.err = l.r.ok ? null : l.r; if (l.r.ok) pg.st.at = l.r.at || Date.now(); }
      pg.draw();
    },
    show() {
      if (pg.bind) pg.bind();
      if (!pg.poll) pg.poll = new Poller(pg.load, 60000);
      if (today && isTra) pg.poll.start(); else pg.load();
      if (follow) {   // 位置用時刻表推算：每 20 秒重畫一次（不查網路）
        Trivia.load().then(() => pg.draw());
        if (!pg.tick) pg.tick = new Poller(() => pg.draw(), 20000);
        pg.tick.start(false);
      }
    },
    hide() { if (pg.poll) pg.poll.stop(); if (pg.tick) pg.tick.stop(); },
    destroy() { TMap.destroy(pg); },
    /** 跟車畫面：台鐵有即時位置就用，沒有（或高鐵）就用時刻表推算 */
    drawFollow() {
      const st = pg.st, D = st.data;
      const live = isTra ? st.live : null, delay = live ? live.DelayTime || 0 : 0;
      const stops = D.stops, last = stops.length - 1;
      const p = TrainPos.calc(D, date, delay, live);
      const arrT = s => s[3] || s[2], depT = s => s[2] || s[3];
      const plus = t => fmtMin(mod(t) + delay);
      const late = isTra && live ? (delay ? ` · 晚 ${delay} 分` : ' · 準點') : '';
      UI.setTitle(pg, `跟車：${D.type} ${D.no} 次`);
      const note = !isTra ? '高鐵沒有即時資料，位置依時刻表推算' : live ? '車站是即時資料；兩站之間的位置為推算' : '還沒有即時位置，依時刻表推算';
      let now;
      if (p.state === 'before') now = `還沒發車，${stops[0][1]} ${depT(stops[0])} 開`;
      else if (p.state === 'done') now = '這班已經到終點了';
      else if (p.state === 'at') now = `${live ? '' : '推算：'}停在 ${stops[p.i][1]}`;
      else now = `${live ? '' : '推算：'}${stops[p.i][1]} → ${stops[p.j][1]} 途中`;
      let head = `<div class="tinfo">${esc(D.from)} → ${esc(D.to)} · 往 ${esc(D.to)}</div>`;
      head += `<div class="tnow"><b>現在：</b>${esc(now + late)}</div><div class="small mute" style="padding:0 2px 8px">${esc(note)}${isTra && st.at ? ` · 更新於 ${hm(new Date(st.at))}` : ''}</div>`;
      if (st.err && st.err.status !== -1) head += `<div class="status warn">${ic('clock')}<div><b>${esc(Live.errText(st.err))}</b></div></div>`;
      head += `<div class="seg rmseg"><button class="${st.mode !== 'map' ? 'on' : ''}" data-act="tmode" data-arg="list">清單</button><button class="${st.mode === 'map' ? 'on' : ''}" data-act="tmode" data-arg="map">地圖</button></div>`;
      // 車站小故事：停在某站、快到某站時才顯示
      let tv = '';
      if (p.state === 'at') tv = Trivia.html(kind, stops[p.i], D.no, '停在');
      else if (p.state === 'move' && TrainPos.near(p, D, date, delay)) tv = Trivia.html(kind, stops[p.j], D.no, '快到');
      else if (p.state === 'before' && p.min <= 10) tv = Trivia.html(kind, stops[0], D.no, '發車站');
      const bar = `<div class="followbar"><div class="txt"><b>跟車中 ${esc(D.no)} 次</b><span>${esc(now)}</span></div><button class="btn" data-act="tfollowStop">停止跟車</button></div>`;
      if (st.mode === 'map') {
        let box = $('.t26map', pg.body);
        if (!box) { pg.body.innerHTML = '<div class="t26head"></div><div class="map t26map"></div><div class="t26foot"></div>'; box = $('.t26map', pg.body); }
        $('.t26head', pg.body).innerHTML = head;
        $('.t26foot', pg.body).innerHTML = `<div class="small mute" style="padding:2px 2px 8px">地圖上的位置為推算${isTra ? '（用時刻表和誤點算兩站之間在哪）' : '（依時刻表推算，沒有即時資料）'}；虛線只是車站連線，不是實際的軌道。</div>` + tv + bar;
        fillIcons(pg.body);
        TMap.draw(pg, box, D, kind, p);
        return;
      }
      TMap.destroy(pg);
      const tt = (i, a, b) => i === 0 ? `${b} 開` : i === last ? `${a} 到` : a === b ? a : `${a} 到 · ${b} 開`;
      const passed = i => p.state === 'done' || (p.state !== 'before' && (i < p.i || (p.state === 'move' && i === p.i)));
      const mark = txt => `<div class="tmark"><span class="tbadge">車</span><b>${esc(txt)}</b></div>`;
      let h = head + '<div class="strip tstrip">';
      stops.forEach((s, i) => {
        if (p.state === 'at' && p.i === i) h += mark(`${live ? '' : '推算：'}停在 ${s[1]}${late}`);
        const past = passed(i);
        const a = arrT(s), b = depT(s);
        const times = past || !delay ? `<span class="tt"><span class="tp num">${esc(tt(i, a, b))}</span></span>` : `<span class="tt"><span class="te num">預計 ${esc(tt(i, plus(a), plus(b)))}</span><span class="to num">原 ${esc(tt(i, a, b))}</span></span>`;
        h += `<div class="stop${past ? ' past' : ''}${p.i === i && p.state !== 'done' ? ' cur' : ''}"><span class="dot"></span><span class="nm">${esc(s[1])}</span>${times}</div>`;
        if (p.state === 'move' && p.i === i) h += mark(`${live ? '' : '推算：'}往 ${stops[i + 1][1]} 途中${late}`);
      });
      h += '</div>' + tv + bar;
      pg.body.innerHTML = h;
      fillIcons(pg.body);
      const at = p.state + p.i;
      if (pg.folAt !== at) { pg.folAt = at; const t = $('.tmark', pg.body); if (t && t.scrollIntoView) t.scrollIntoView({ block: 'center' }); }
    },
    draw() {
      const st = pg.st, D = st.data;
      if (follow && D) return pg.drawFollow();
      if (!D) {
        UI.setTitle(pg, `${no} 次`);
        const why = st.err && st.err.status === 404 ? 'TDX 查不到這班車的停靠站' : st.err ? Live.errText(st.err) : '';
        const row = (TrainTab.list || []).find(t => t[0] === String(no));
        const head = row ? `<div class="tinfo"><b>${esc(row[1])} ${esc(no)} 次</b> · ${esc(row[2])} 開 → ${esc(row[3])} 到${row[4] ? ' · 往' + esc(row[4]) : ''}</div>` : '';
        pg.body.innerHTML = head + (st.err ? `<div class="status warn">${ic('clock')}<div><b>${esc(why)}</b><small>可以再查一次，或回上一頁看時刻表。</small></div></div><button class="btn main big" data-act="tretry">再查一次</button>` : `<div class="loadcard"><div class="spin"></div><div><b>拿停靠站中</b><small>第一次要下載這天的時刻表，之後點每一班都馬上有</small></div></div>${'<div class="skel"></div>'.repeat(6)}`);
        fillIcons(pg.body); return;
      }
      UI.setTitle(pg, `${D.type} ${D.no} 次`);
      const live = st.live, delay = live ? live.DelayTime || 0 : 0;
      const stops = D.stops, last = stops.length - 1;
      const myIds = marks && marks.length ? marks : Home.saved().filter(s => s.t === kind).flatMap(s => [s.o.id, s.d.id]);
      const mine = stops.map((s, i) => myIds.includes(s[0]) || myIds.includes(s[1]) ? i : -1).filter(i => i >= 0);
      const on = mine.length ? mine[0] : -1, off = mine.length > 1 ? mine[mine.length - 1] : -1;
      let cur = -1, state = -1;
      if (live) { cur = stops.findIndex(s => s[0] === live.StationID || s[1] === zh(live.StationName)); state = live.TrainStationStatus; }
      // 每站的到、開時間（跟舊版一樣）
      const arrT = s => s[3] || s[2], depT = s => s[2] || s[3];
      const tt = (i, a, b) => i === 0 ? `${b} 開` : i === last ? `${a} 到` : a === b ? a : `${a} 到 · ${b} 開`;
      const plus = t => fmtMin(mod(t) + delay);
      const late = delay ? ` · 晚 ${delay} 分` : ' · 準點';
      const dt = new Date(date + 'T00:00:00');
      // 上面兩行：日期、你搭的那段、往哪；更新時間和重新整理
      const leg = on >= 0 && off > on ? `${depT(stops[on])} 開 → ${arrT(stops[off])} 到` : `${depT(stops[0])} 開 → ${arrT(stops[last])} 到`;
      let h = `<div class="tinfo">${dt.getMonth() + 1}/${dt.getDate()}（${WEEK[dt.getDay()]}）· ${esc(leg)} · 往 ${esc(D.to)}</div>`;
      if (today && isTra) h += `<div class="tupd"><span>${st.at ? `更新於 ${hm(new Date(st.at))} · ` : ''}每分鐘自動更新</span><button class="lnk" data-act="treload">${ic('refresh')}重新整理</button></div>`;
      if (today) h += `<button class="btn big tfollowbtn" data-act="tfollow">${ic('map')}跟車（看地圖和車站小故事）</button>`;
      // 現在在哪
      const nm = nowMin();
      let now = '';
      if (live && cur >= 0) {
        const nx = cur < last ? stops[cur + 1][1] : '';
        now = state === 2 ? `${stops[cur][1]} 已離站${nx ? `，下一站 ${nx}` : ''}` : state === 1 ? `停在 ${stops[cur][1]}` : `快到 ${stops[cur][1]}`;
        now += late;
      } else if (today) {
        const first = mod(depT(stops[0])), end = mod(arrT(stops[last]));
        now = nm < first ? `還沒發車，${stops[0][1]} ${depT(stops[0])} 開` : nm > end + 10 ? '這班已經到終點了' : !isTra ? '高鐵沒有即時位置，下面是時刻表' : st.liveOk === false ? '現在查不到即時位置，下面是時刻表' : '還沒有即時位置，下面是時刻表';
      }
      if (now) h += `<div class="tnow"><b>現在：</b>${esc(now)}</div>`;
      if (st.err && st.err.status !== -1) h += `<div class="status warn">${ic('clock')}<div><b>${esc(Live.errText(st.err))}</b></div></div>`;
      // 停靠站：全部列出，開過的變淡，車子的位置插一列
      const pastIdx = i => cur >= 0 && (i < cur || (i === cur && state === 2));
      const mark = txt => `<div class="tmark"><span class="tbadge">車</span><b>${esc(txt)}</b></div>`;
      h += '<div class="strip tstrip">';
      stops.forEach((s, i) => {
        if (live && cur === i && state !== 2) h += mark(`${state === 1 ? '停在 ' + s[1] : '快到 ' + s[1]}${late}`);
        const past = pastIdx(i);
        const a = arrT(s), b = depT(s);
        let times;
        if (past || !live || !delay) times = `<span class="tt"><span class="tp num">${esc(tt(i, a, b))}</span></span>`;
        else times = `<span class="tt"><span class="te num">預計 ${esc(tt(i, plus(a), plus(b)))}</span><span class="to num">原 ${esc(tt(i, a, b))}</span></span>`;
        const tag = i === on ? '<small class="tag">上車</small>' : i === off ? '<small class="tag">下車</small>' : '';
        h += `<div class="stop${past ? ' past' : ''}${i === on || i === off ? ' mine' : ''}${live && cur === i ? ' cur' : ''}"><span class="dot"></span><span class="nm">${esc(s[1])}${tag}</span>${times}</div>`;
        if (live && cur === i && state === 2 && i < last) h += mark(`往 ${stops[i + 1][1]} 途中${late}`);
      });
      h += '</div>';
      pg.body.innerHTML = h;
      fillIcons(pg.body);
      if (!pg.scrolled) {
        const t = $('.tmark', pg.body) || $('.stop.mine', pg.body);
        if (t && t.scrollIntoView) { pg.scrolled = true; t.scrollIntoView({ block: 'center' }); }
      }
    }
  };
  // 按鈕動作綁在這一頁；疊上跟車頁再返回時要重新綁回來（show 會再呼叫）
  pg.bind = () => {
    UI.acts.treload = () => { pg.load(); toast('重新整理中…'); };
    UI.acts.tretry = () => { pg.st.err = null; pg.draw(); pg.load(); };
    UI.acts.tfold = a => { if (a === 'b') pg.st.openBefore = true; else pg.st.openAfter = true; pg.draw(); };
    if (follow) {
      UI.acts.tmode = a => { pg.st.mode = a === 'map' ? 'map' : 'list'; LS.set('tmode', pg.st.mode); pg.folAt = null; pg.draw(); };
      UI.acts.tfollowStop = () => UI.back();
    } else UI.acts.tfollow = () => openTrain(no, date, marks, kind, { follow: true });
  };
  pg.bind();
  UI.push(pg, { deep: follow && UI.stack.length > 0 });
}
UI.on('train', a => { const [no, date, m, k] = a.split('|'); openTrain(no, date || ymd(), m ? m.split(',') : null, k || 'tra'); });

/* ====================== 站牌（附近、搜尋點進來） ====================== */
function openStop(city, name, uids) {
  const pg = {
    title: name, st: { items: [], at: 0, err: null },
    render() { pg.draw(); },
    async load() { const r = await Bus.atStops(city, uids); pg.st.items = r.items; pg.st.at = r.at; pg.st.err = r.ok ? null : r.r; pg.draw(); },
    show() { if (!pg.poll) pg.poll = new Poller(pg.load, 40000); pg.poll.start(); },
    hide() { if (pg.poll) pg.poll.stop(); },
    draw() {
      const rows = [];
      for (const u of uids) for (const [ru, d] of (Store.stopRoutes[city] && Store.stopRoutes[city].get(u)) || []) {
        const ro = Store.route(city, ru);
        const it = pg.st.items.find(i => i.StopUID === u && i.RouteUID === ru && (i.Direction || 0) === d);
        const e = Bus.read(it);
        rows.push({ u, ru, d, ro, e, sort: e && e.sec != null ? e.sec : 9e9 });
      }
      rows.sort((a, b) => a.sort - b.sort);
      let h = `<div class="sect"><h3>經過這站的公車</h3><small>${pg.st.at ? '即時 · ' + hm(new Date(pg.st.at)) : '查詢中'}</small></div>`;
      if (pg.st.err && pg.st.err.status !== -1) h += `<div class="status warn">${ic('clock')}<div><b>${esc(Live.errText(pg.st.err))}</b></div></div>`;
      for (const x of rows) {
        const saved = Home.isSaved(city, x.u, x.ru, x.d);
        let right;
        if (x.e && x.e.sec != null) right = `${x.e.sec < 60 ? '<span class="cap now">進站中</span>' : `<div class="m num${x.e.sec < 240 ? ' soon' : ''}">${Math.round(x.e.sec / 60)}<small>分</small></div>${x.e.sec < 240 ? '<span class="cap soon">快到站</span>' : ''}`}${x.e.last ? '<span class="lastbus">末班車</span>' : ''}`;
        else if (x.e && x.e.status) right = `<div class="end">${STOP_STATUS[x.e.status]}</div>`;
        else { const sn = schedNext(city, x.ru, x.d, x.u); right = sn && sn.freq ? `<div class="s">約每 ${sn.freq[0]} 分</div>` : sn && sn.at ? `<div class="s">時刻表 ${sn.at}</div>` : '<div class="end">—</div>'; }
        h += `<div class="card"><button class="txt" style="display:flex;gap:12px;align-items:center;text-align:left" data-act="route" data-arg="${esc([city, x.ru, x.d, x.u].join('|'))}">${busBadge(x.ro.n)}<div style="min-width:0"><b>往 ${esc(Store.toward(city, x.ru, x.d, x.u))}</b><small>${esc(x.ro.n)}${x.e && x.e.sec != null && x.e.plate ? ` · <span class="plate">${esc(x.e.plate)}</span>` : ''}</small></div></button><div class="eta">${right}</div><button class="iconbtn${saved ? ' on' : ''}" data-act="sstar" data-arg="${esc([x.u, x.ru, x.d].join('|'))}" aria-label="加到常用">${ic(saved ? 'starf' : 'star')}</button></div>`;
      }
      if (!rows.length) h += '<div class="empty">手機裡沒有經過這站的路線資料。</div>';
      pg.body.innerHTML = h;
      fillIcons(pg.body);
    }
  };
  UI.push(pg);
  UI.acts.sstar = a => { const [u, ru, d] = a.split('|'); Home.toggleBus(city, u, ru, +d); pg.draw(); };
}
UI.on('stop', a => { const [c, n, u] = a.split('|'); openStop(c, n, u.split(',')); });

/* ====================== 想去哪（搜尋） ====================== */
UI.on('search', () => {
  const pg = {
    title: '想去哪？', text: '', from: 'here', when: null,
    render(body) {
      body.innerHTML = `<div style="height:6px"></div><div class="sbox hot">${ic('search')}<input id="sq" placeholder="地名、店名或地址，例如：家樂福" autocomplete="off" data-enter="sgeo"><button class="go" data-act="sgeo">搜尋</button></div><div id="sres"></div>`;
      const inp = $('#sq', body);
      inp.addEventListener('input', () => { pg.text = inp.value; pg.geo = null; pg.draw(); });
      setTimeout(() => inp.focus(), 50);
      pg.draw();
    },
    fromRow() {
      const pl = LS.get('places', {});
      const f = pg.from;
      const other = typeof f === 'object' && f ? f : null;
      return `<div class="chiprow"><span class="lb">從</span><button class="chip${f === 'here' ? ' on' : ''}" data-act="sFrom" data-arg="here">📍 目前位置</button><button class="chip${f === 'home' ? ' on' : ''}" data-act="sFrom" data-arg="home">🏠 家</button><button class="chip${f === 'school' ? ' on' : ''}" data-act="sFrom" data-arg="school">🏢 公司</button><button class="chip${other ? ' on' : ''}" data-act="sFrom" data-arg="other">🔍 ${other ? esc(other.name) : '其他'}</button></div>
        <div class="chiprow"><span class="lb">時間</span><button class="chip${pg.when ? '' : ' on'}" data-act="sWhen" data-arg="now">現在出發</button><button class="chip${pg.when ? ' on' : ''}" data-act="sWhen" data-arg="pick">${pg.when ? esc(whenText(pg.when)) + ' 出發' : '指定出發時間'}</button></div>`;
    },
    draw(geo) {
      if (geo !== undefined) pg.geo = geo; else geo = pg.geo;
      const t = pg.text.trim();
      const box = $('#sres', pg.body);
      let h = `<button class="tipline" data-act="sAI">💬 也可以打一句話問 AI，例如「回程最晚幾點？」</button>` + pg.fromRow();
      if (!t) {
        h += `<div class="tiles"><button class="tile" data-act="sGo" data-arg="home">🏠 回家</button><button class="tile" data-act="sGo" data-arg="school">🏢 去公司</button></div>`;
        const fav = favPlaces();
        if (fav.length) h += `<div class="lbl">常去地點</div><div class="box">${fav.map((p, i) => `<div class="row"><button class="txt" data-act="sGo" data-arg="fav:${i}"><b>${esc(p.name)}</b><small>${esc(p.sub || '')}</small></button><button class="iconbtn on" data-act="sFav" data-arg="${esc(JSON.stringify(p))}" aria-label="拿掉">${ic('starf')}</button></div>`).join('')}</div>`;
        h += `<div class="hint" style="text-align:left">在搜尋結果按 ☆ 存成常去地點，再按一次拿掉。只存在這支手機。</div>`;
        box.innerHTML = h;
        fillIcons(box);
        return;
      }
      const r = Geo.search(t);
      const favs = favPlaces();
      const star = p => { const on = favs.some(x => x.name === p.name && Math.abs(x.lat - p.lat) < 1e-4); return `<button class="iconbtn${on ? ' on' : ''}" data-act="sFav" data-arg="${esc(JSON.stringify(p))}" aria-label="常去地點">${ic(on ? 'starf' : 'star')}</button>`; };
      const placeRow = (p, icon, sub) => `<div class="row">${ic(icon)}<button class="txt" data-act="sGo" data-arg="${esc(JSON.stringify(p))}"><b>${esc(p.name)}</b><small>${esc(sub)}</small></button>${star(p)}</div>`;
      h += `<div class="lbl">地點</div><div class="box">${(geo || []).map(g => placeRow({ name: g.name, sub: g.addr, lat: g.lat, lon: g.lon }, 'pin', g.addr)).join('')}<button class="row" data-act="sgeo">${ic('search')}<div class="txt"><b>${geo ? '再找一次' : `用地址或地標找「${esc(t)}」`}</b><small>交通部的地址資料</small></div>${ic('next')}</button></div>`;
      if (r.routes.length) h += `<div class="lbl">公車路線</div>` + r.routes.slice(0, 6).map(x => RouteTab.row({ city: x.city, uid: x.uid, n: x.n, dep: x.dep, dest: x.dest })).join('');
      if (r.stops.length) {
        h += `<div class="lbl">站牌</div><div class="box">`;
        for (const s of r.stops.slice(0, 10)) {
          const uids = Store.bus[s.city].stops.filter(x => x[1] === s.name && dist(x[2], x[3], s.lat, s.lon) < 200).map(x => x[0]);
          h += `<button class="row" data-act="stop" data-arg="${esc(s.city + '|' + s.name + '|' + uids.join(','))}">${ic('bus')}<div class="txt"><b>${esc(s.name)}</b><small>${esc(cityName(s.city))} · 看到站時間</small></div>${ic('next')}</button>`;
        }
        h += '</div>';
      }
      if (r.stations.length) h += `<div class="lbl">車站</div><div class="box">` + r.stations.slice(0, 6).map(s => `<button class="row" data-act="${s.kind === 'tra' ? 'railFrom' : 'railTab'}" data-arg="${esc(s.kind === 'tra' ? s.id : 'thsr|' + s.id + '|' + TrainTab.od('thsr').d.id)}">${ic(s.kind === 'tra' ? 'train' : 'hsr')}<div class="txt"><b>${esc(s.name)}</b><small>${s.kind === 'tra' ? '台鐵' : '高鐵'} · 查時刻表</small></div>${ic('next')}</button>`).join('') + '</div>';
      box.innerHTML = h;
      fillIcons(box);
    }
  };
  UI.push(pg);
  UI.acts.sgeo = async () => {
    if (!pg.text.trim()) { toast('先打地名、店名或地址'); return; }
    toast('查詢中…');
    const g = await Geo.geocode(pg.text.trim());
    if (!g.length) toast('找不到這個地方');
    pg.draw(g);
  };
  UI.acts.sFrom = a => {
    if (a === 'other') { pickPlace('從哪裡出發', p => { pg.from = p; pg.draw(); }); return; }
    pg.from = a; pg.draw();
  };
  UI.acts.sWhen = a => {
    if (a === 'now') { pg.when = null; pg.draw(); return; }
    pickWhen('出發時間', pg.when, d => { pg.when = d; pg.draw(); });
  };
  UI.acts.sFav = a => { let p = null; try { p = JSON.parse(a); } catch (e) { return; } toast(toggleFav(p) ? '存成常去地點了' : '從常去地點拿掉了'); pg.draw(); };
  UI.acts.sAI = () => { UI.pop(true); UI.acts.ai(); };
  UI.acts.sGo = async a => {
    const pl = LS.get('places', {});
    let to = null;
    if (a === 'home' || a === 'school') { to = pl[a]; if (!to) { toast(a === 'home' ? '還沒設定家，到設定 → 我的地點' : '還沒設定公司，到設定 → 我的地點'); return; } }
    else if (a.startsWith('fav:')) to = favPlaces()[+a.slice(4)];
    else try { to = JSON.parse(a); } catch (e) { }
    if (!to) return;
    let from = null;
    if (pg.from === 'here') { try { const g = await Geo.here(); from = { name: '目前位置', lat: g.lat, lon: g.lon }; } catch (e) { } }
    else if (typeof pg.from === 'string') from = pl[pg.from] || null;
    else from = pg.from;
    goPlan(from, { name: to.name, lat: to.lat, lon: to.lon }, pg.when);
  };
});
function goPlan(from, to, when) {
  while (UI.stack.length) UI.pop(true);
  RouteTab.seg = 'plan'; RouteTab.to = to; RouteTab.from = from; RouteTab.when = when || null; RouteTab.result = null;
  UI.go('route');
  if (from) RouteTab.plan(); else toast('拿不到出發地，請選起點');
}
UI.on('goPlace', async a => {
  const pl = LS.get('places', {});
  let to = pl[a];
  if (!to) try { to = JSON.parse(a); } catch (e) { return; }
  let from = null;
  try { const g = await Geo.here(); from = { name: '目前位置', lat: g.lat, lon: g.lon }; } catch (e) { }
  goPlan(from, to, null);
});

/* ====================== 問 AI ====================== */
UI.on('ai', first => {
  const pg = {
    title: '問 AI', small: true, busy: false, steps: [],
    right: `<button class="roundbtn" data-act="aiClear" aria-label="清除對話">${ic('trash')}</button>`,
    render(body) {
      pg.el.style.display = 'flex';
      body.innerHTML = '<div class="chat" id="chat"></div>';
      const bar = document.createElement('div');
      bar.className = 'askbar';
      bar.innerHTML = `<input id="aiq" placeholder="想問什麼？例如：去成大醫院" data-enter="aiSend" autocomplete="off"><button class="btn main" data-act="aiSend">送出</button>`;
      pg.el.appendChild(bar);
      fillIcons(bar);
      pg.draw();
    },
    draw() {
      const box = $('#chat', pg.body);
      let h = '';
      const shown = AI.history.filter(m => m.parts.some(p => p.text));
      h += `<div class="intro">用說的查怎麼去：AI 會幫你查路線、公車幾分到、火車有沒有誤點。查到的數字都是 TDX 真的資料。</div>`;
      if (!shown.length) {
        h += `<div class="sugg">${['明天早上 8 點要到成大醫院，幾點出門？', '去最近的家樂福', '下一班 紅3 幾點', '台南到善化下一班火車', '回家最晚幾點？', '記住我不喜歡轉車'].map(s => `<button class="chip" data-act="aiSugg" data-arg="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
        if (!isDemo() && !Native.hasGemini()) h += `<div class="status warn">${ic('key')}<div><b>還沒填 Gemini 金鑰</b><small>設定 → 金鑰，到 Google AI Studio 免費申請</small></div><button class="btn sm ghost" data-act="settings">設定</button></div>`;
      }
      for (const m of shown) h += `<div class="msg ${m.role === 'user' ? 'me' : 'ai'}">${m.role === 'user' ? esc(m.parts.map(p => p.text || '').join('')) : mdLite(m.parts.map(p => p.text || '').join(''))}</div>`;
      for (const s of pg.steps) h += `<div class="msg tool">· ${esc(s)}</div>`;
      if (pg.busy) h += `<div class="msg tool">思考中…</div>`;
      if (pg.err) h += `<div class="status warn">${ic('clock')}<div><b>${esc(pg.err)}</b></div></div>`;
      box.innerHTML = h;
      fillIcons(box);
      pg.body.scrollTop = pg.body.scrollHeight;
    },
    async send(text) {
      if (!text || pg.busy) return;
      pg.busy = true; pg.err = ''; pg.steps = [];
      AI.pending = text;
      const tmp = { role: 'user', parts: [{ text }] };
      AI.history.push(tmp);
      pg.draw();
      AI.history.pop();
      const r = await AI.ask(text, s => { pg.steps.push(s); pg.draw(); });
      pg.busy = false; pg.steps = [];
      if (r.err) pg.err = r.err;
      pg.draw();
    }
  };
  UI.push(pg);
  UI.acts.aiSend = () => { const i = $('#aiq'); const t = i.value.trim(); i.value = ''; pg.send(t); };
  UI.acts.aiSugg = a => pg.send(a);
  if (typeof first === 'string' && first) setTimeout(() => { const i = $('#aiq'); if (i) { i.value = first; i.focus(); } }, 50);
  UI.acts.aiClear = () => { AI.clear(); pg.err = ''; pg.draw(); };
});
