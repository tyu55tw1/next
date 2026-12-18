'use strict';
/* ====================== 常用（首頁） ====================== */
const BUS_ART = '<svg class="busart" viewBox="0 0 84 50" fill="none" stroke="currentColor" stroke-width="3"><rect x="3" y="3" width="76" height="36" rx="9"/><path d="M3 22h76M30 3v19M56 3v19"/><circle cx="20" cy="42" r="5" fill="var(--bg)"/><circle cx="62" cy="42" r="5" fill="var(--bg)"/></svg>';
const Home = {
  live: {},          // key -> { e, at }
  traDelay: {},      // origin -> { map, at }
  lastAt: 0, err: null, loading: false, firstLive: false,
  saved() { return LS.get('saved', []); },
  setSaved(l) { LS.set('saved', l); },
  key(s) { return `${s.city}|${s.stop}|${s.route}|${s.dir}`; },
  isSaved(city, stop, route, dir) { return Home.saved().some(s => s.t === 'bus' && s.city === city && s.stop === stop && s.route === route && s.dir === dir); },
  toggleBus(city, stop, route, dir) {
    const l = Home.saved();
    const i = l.findIndex(s => s.t === 'bus' && s.city === city && s.stop === stop && s.route === route && s.dir === dir);
    if (i >= 0) { l.splice(i, 1); Home.setSaved(l); toast('已從常用拿掉'); return false; }
    const st = Store.stop(city, stop), ro = Store.route(city, route) || {};
    l.push({ t: 'bus', id: uid(), city, stop, stopName: st ? st[1] : '', route, routeName: ro.n || '', dir, dest: Store.toward(city, route, dir, stop), walk: Cfg.get().walk });
    Home.setSaved(l);
    toast('加到常用了');
    return true;
  },
  toggleRail(kind, o, d) {
    const l = Home.saved();
    const i = l.findIndex(s => s.t === kind && s.o.id === o.id && s.d.id === d.id);
    if (i >= 0) { l.splice(i, 1); Home.setSaved(l); toast('已從常用拿掉'); return false; }
    l.push({ t: kind, id: uid(), o, d });
    Home.setSaved(l);
    toast('加到常用了');
    return true;
  },
  poll: null,
  period() {
    const s = Home.saved();
    const cities = new Set(s.filter(x => x.t === 'bus').map(x => x.city)).size;
    const tra = new Set(s.filter(x => x.t === 'tra').map(x => x.o.id)).size;
    return Math.max(60000, (cities + tra) * 15000);   // 最多用掉一分鐘 4 次，留 1 次
  },
  show() {
    Home.render();
    if (!Home.poll) Home.poll = new Poller(Home.refresh, Home.period);
    if (!Home.tick) Home.tick = new Poller(() => Home.render(), 20000);
    Home.poll.start();
    Home.tick.start(false);
  },
  hide() { if (Home.poll) Home.poll.stop(); if (Home.tick) Home.tick.stop(); },
  async refresh() {
    const s = Home.saved();
    if (!s.length || (!Native.hasTdx() && !isDemo())) { Home.render(); return; }
    Home.loading = true;
    Home.render();
    const byCity = {};
    for (const x of s) if (x.t === 'bus') (byCity[x.city] = byCity[x.city] || []).push(x);
    let err = null;
    for (const [c, list] of Object.entries(byCity)) {
      const r = await Bus.atStops(c, [...new Set(list.map(x => x.stop))]);
      if (r.items.length) {
        for (const x of list) {
          const it = r.items.find(i => i.StopUID === x.stop && i.RouteUID === x.route && (i.Direction == null || i.Direction === x.dir));
          if (it) Home.live[Home.key(x)] = { e: Bus.read(it), at: r.at || Date.now() };
        }
        Home.lastAt = Math.max(Home.lastAt, r.at || 0);
      }
      if (!r.ok) err = r.r;
    }
    // 台鐵：今天的時刻表（手機裡有就不查）＋出發站的誤點
    for (const x of s.filter(x => x.t === 'tra' || x.t === 'thsr')) {
      const od = await Rail.od(x.t, x.o.id, x.d.id, ymd());
      if (x.t !== 'tra' || !od) continue;
      const nm = nowMin();
      if (!od.list.some(t => mod(t[2]) >= nm - 5 && mod(t[2]) <= nm + 120)) continue;
      const b = await Rail.board(x.o.id);
      if (b.ok) Home.traDelay[x.o.id] = { map: b.map, at: Date.now() };
      else if (!err) err = b.r;
    }
    Home.err = err;
    Home.loading = false;
    if (!err) Home.firstLive = true;
    Home.render();
  },
  /** 某個常用站牌現在的狀態：即時優先，沒有就用時刻表 */
  view(x) {
    const lv = Home.live[Home.key(x)];
    const sn = schedNext(x.city, x.route, x.dir, x.stop);
    if (lv && Date.now() - lv.at < 5 * 60000) {
      const age = (Date.now() - lv.at) / 1000;
      const e = lv.e;
      const sec = e.sec == null ? null : Math.max(0, e.sec - age);
      const second = e.second == null ? null : Math.max(0, e.second - age);
      return { live: true, sec, second, status: e.status, next: e.next, sn, last: e.last };
    }
    return { live: false, sn };
  },
  railView(x) {
    const nm = nowMin();
    const file = Home.odCache[`${x.t}_${x.o.id}_${x.d.id}`];
    if (!file) return null;
    const dl = (Home.traDelay[x.o.id] || {}).map || {};
    const live = x.t === 'tra' && !!Home.traDelay[x.o.id];
    const t = file.list.find(t => mod(t[2]) + (dl[t[0]] || 0) >= nm - 0.5);
    if (!t) return { none: true };
    const delay = dl[t[0]] || 0;
    return { t, delay, live, min: Math.max(0, Math.round(mod(t[2]) + delay - nm)), schedMin: Math.max(0, Math.round(mod(t[2]) - nm)) };
  },
  odCache: {},
  async loadOd() {
    for (const x of Home.saved().filter(x => x.t !== 'bus')) {
      const k = `${x.t}_${x.o.id}_${x.d.id}`;
      const f = await Native.readData(`${x.t}_od_${x.o.id}_${x.d.id}_${ymd()}.json`);
      if (f) Home.odCache[k] = f;
      else if (isDemo() || Native.hasTdx()) Rail.od(x.t, x.o.id, x.d.id, ymd(), 20).then(r => { if (r) { Home.odCache[k] = r; if (UI.tab === 'home') Home.render(); } });
    }
  },
  hero() {
    const s = Home.saved().filter(x => x.t === 'bus');
    let best = null;
    for (const x of s) {
      const v = Home.view(x);
      const walk = x.walk || 0;
      let m = null, missed = false, live = v.live;
      if (v.live && v.sec != null) {
        m = v.sec / 60;
        if (m < walk) { if (v.second != null) { m = v.second / 60; missed = true; } else m = null; }
      } else if (v.sn && v.sn.min != null && !v.sn.none && !v.sn.freq) { m = v.sn.min; if (m < walk) m = null; live = false; }
      if (m == null) continue;
      const leave = m - walk;
      if (!best || leave < best.leave) best = { x, m: Math.round(m), leave: Math.max(0, Math.round(leave)), missed, live };
    }
    return best;
  },
  greet() {
    const h = new Date().getHours();
    return h < 5 ? '夜深了，路上小心' : h < 11 ? '早安，今天要去哪？' : h < 14 ? '午安' : h < 18 ? '下午好' : '晚安，今天回家順嗎？';
  },
  render() {
    const el = $('#tab-home');
    if (!el || el.hidden && UI.tab !== 'home') return;
    const s = Home.saved();
    const cfg = Cfg.get();
    const demo = isDemo();
    let h = `<div class="top"><div class="grow"><div class="greet">${esc(Home.greet())}</div><h1>常用</h1></div>${BUS_ART}<button class="roundbtn" data-act="settings" aria-label="設定">${ic('gear')}</button></div>
      <div class="searchrow"><button class="searchbox" data-act="search">${ic('search')}<span>想去哪？</span></button><button class="aibtn" data-act="ai">${ic('spark')}問 AI</button></div>`;
    if (!demo && !Native.hasTdx()) {
      h += `<div class="hero setup"><div class="cap">第一次使用</div><div class="what">先填交通部 TDX 的金鑰</div><p>公車和火車的即時資料都從 TDX 來，金鑰是免費申請的，只存在這支手機裡。</p>
        <div class="btns"><button class="b2" data-act="settings">${ic('key')}去填金鑰</button><button class="b1" data-act="demoOn">先看示範</button></div></div>`;
    } else if (!Store.hasBus() && Cfg.get().cities.length && !DL.running) {
      h += `<div class="status warn">${ic('download')}<div style="flex:1"><b>還沒下載站牌和時刻表</b><small>下載一次之後，沒網路也能先看時刻表</small></div><button class="btn sm main" data-act="dlAll">下載</button></div>`;
    } else if (DL.running) {
      h += `<div class="status">${ic('refresh', 'spin')}<div style="flex:1"><b>下載中：${esc(DL.label)}</b><small>第 ${DL.done + 1}／${DL.total} 項，一分鐘最多查 5 次，要等一下</small></div></div>`;
    }
    // 大卡：該出門了／來不及就改下一班
    const b = Home.hero();
    if (b) {
      const x = b.x;
      h += `<div class="hero"><div class="cap">${b.missed ? '這班來不及，改搭下一班' : b.leave <= 1 ? '現在出門剛好' : '下一班'}${b.live ? '' : '（時刻表）'}</div>
        <div class="what">${busBadge(x.routeName, true)}<span>${esc(x.stopName)} → ${esc(x.dest || '')}</span></div>
        <div class="row"><div class="big num">${b.m}<small>分到站</small></div><div class="side"><span>${ic('walk')}走過去 ${x.walk} 分</span><span>${ic('clock')}<b>${b.leave <= 0 ? '現在就出門' : b.leave + ' 分後出門'}</b></span></div></div>
        <div class="btns"><button class="b1" data-act="leaveRem" data-arg="${esc(x.id)}">${ic('bell')}該出門時叫我</button><button class="b2" data-act="route" data-arg="${esc([x.city, x.route, x.dir, x.stop].join('|'))}">看公車到哪站</button></div></div>`;
    } else {
      const rx = s.filter(x => x.t !== 'bus').map(x => [x, Home.railView(x)]).find(([, v]) => v && v.t);
      if (rx) {
        const [x, v] = rx;
        h += `<div class="hero"><div class="cap">${x.t === 'tra' ? '台鐵' : '高鐵'}下一班${v.live ? '' : '（時刻表）'}</div>
          <div class="what"><span>${esc(x.o.name)} → ${esc(x.d.name)}</span></div>
          <div class="row"><div class="big num">${v.min}<small>分後開</small></div><div class="side"><span>${ic('train')}${esc(v.t[1])} ${esc(v.t[0])} 次</span><span>${ic('clock')}${esc(v.t[2])} 開${v.delay ? ` · <b>晚 ${v.delay} 分</b>` : ''}</span></div></div>
          <div class="btns"><button class="b1" data-act="traRem" data-arg="${esc(x.id + '|' + v.t[0])}">${ic('bell')}誤點時叫我</button><button class="b2" data-act="train" data-arg="${esc(v.t[0] + '|' + ymd() + '|' + x.o.id + ',' + x.d.id)}">看班次</button></div></div>`;
      }
    }
    // 狀態：先顯示時刻表、即時資料到了再換
    const anyLive = Object.keys(Home.live).length > 0;
    if (s.length && Home.loading && !Home.firstLive) {
      h += `<div class="status">${ic('refresh', 'spin')}<div><b>正在拿即時資料…</b><small>先用手機裡的時刻表給你看</small></div></div>`;
    } else if (Home.err && Home.err.status !== -1) {
      h += `<div class="status warn">${ic('clock')}<div><b>${esc(Live.errText(Home.err))}</b><small>${Home.lastAt ? '下面是 ' + hm(new Date(Home.lastAt)) + ' 的資料' : '先顯示時刻表'}</small></div></div>`;
    }
    h += `<div class="sect"><h3>我的站牌</h3><small>${anyLive && Home.lastAt ? '即時 · ' + hm(new Date(Home.lastAt)) + ' 更新' : '時刻表'}</small></div>`;
    if (!s.length) h += `<div class="empty">還沒有常用站牌。<br>到「附近」或「查路線」按 ☆ 加進來。<br><button class="btn sm ghost" data-act="tab" data-arg="near">${ic('pin')}看附近站牌</button></div>`;
    for (const x of s) h += x.t === 'bus' ? Home.busCard(x) : Home.railCard(x);
    el.innerHTML = h;
    fillIcons(el);
  },
  busCard(x) {
    const v = Home.view(x);
    let right = '', sub = `往 ${esc(x.dest || '')}`;
    if (v.live && v.status >= 2 && v.sec == null) {
      const nx = v.next ? `${v.next.getDate() !== new Date().getDate() ? '明天' : ''}首班 ${hm(v.next)}` : (v.sn && v.sn.tomorrow ? `明天首班 ${v.sn.at}` : '');
      right = `<div class="end">${STOP_STATUS[v.status]}</div>${nx ? `<div class="s">${esc(nx)}</div>` : ''}`;
    } else if (v.live && v.sec != null) {
      const m = Math.round(v.sec / 60);
      right = m <= 0 ? `<span class="cap now">進站中</span>` : `<div class="m num${m < (x.walk || 0) ? ' warnc' : m <= 3 ? ' soon' : ''}">${m}<small>分</small></div>${m <= 3 ? '<span class="cap soon">快到站</span>' : '<span class="tag live">即時</span>'}`;
      if (v.second != null) sub += ` · 下一班 ${Math.round(v.second / 60)} 分`;
      if (v.last) sub += ' <span class="lastbus">末班車</span>';
    } else if (v.live && v.status === 1) {
      right = `<div class="end">未發車</div>${v.sn && v.sn.at ? `<div class="s">時刻表 ${esc(v.sn.at)}</div>` : ''}`;
    } else if (v.sn && v.sn.freq) {
      right = `<div class="m num">約${v.sn.min}<small>分</small></div><span class="tag tt">時刻表</span>`;
      sub += ` · 約每 ${v.sn.freq[0] === v.sn.freq[1] ? v.sn.freq[0] : v.sn.freq[0] + '–' + v.sn.freq[1]} 分一班`;
    } else if (v.sn && v.sn.at) {
      right = v.sn.tomorrow ? `<div class="end">末班已過</div><div class="s">明天首班 ${esc(v.sn.at)}</div>` : (v.sn.at && v.sn.min >= 60 ? `<div class="m num">${esc(v.sn.at)}</div><span class="tag tt">時刻表</span>` : `<div class="m num">${v.sn.approx ? '約' : ''}${v.sn.min}<small>分</small></div><span class="tag tt">時刻表</span>`);
    } else {
      right = `<div class="end">—</div><div class="s">${Store.hasBus() ? '沒有時刻表' : '還沒下載時刻表'}</div>`;
    }
    return `<button class="card" data-act="route" data-arg="${esc([x.city, x.route, x.dir, x.stop].join('|'))}">${busBadge(x.routeName)}<div class="txt"><b>${esc(x.stopName)}</b><small>${sub}</small></div><div class="eta">${right}</div></button>`;
  },
  railCard(x) {
    const v = Home.railView(x);
    const kind = x.t === 'tra' ? '台鐵' : '高鐵';
    let right, sub;
    if (!v) { right = `<div class="end">—</div><div class="s">還沒有時刻表</div>`; sub = '點這裡查班次'; }
    else if (v.none) { right = `<div class="end">今天沒車了</div>`; sub = '明天再查'; }
    else {
      const mm = v.live ? v.min : v.schedMin;
      right = `<div class="m num">${mm >= 60 ? esc(fmtMin(mod(v.t[2]) + (v.live ? v.delay : 0))) : mm + '<small>分</small>'}</div><span class="tag ${v.live ? 'live' : 'tt'}">${v.live ? '即時' : '時刻表'}</span>`;
      sub = `${esc(v.t[1])} ${esc(v.t[0])} 次 · ${esc(v.t[2])} 開${v.live && v.delay ? ` <b class="warn">晚 ${v.delay} 分</b>` : ''}`;
    }
    const arg = v && v.t ? `${v.t[0]}|${ymd()}|${x.o.id},${x.d.id}` : '';
    return `<button class="card ${x.t === 'tra' ? 'tra' : ''}" data-act="${arg && x.t === 'tra' ? 'train' : 'railTab'}" data-arg="${esc(arg || x.t + '|' + x.o.id + '|' + x.d.id)}"><span class="badge ${x.t}">${kind}</span><div class="txt"><b>${esc(x.o.name)} → ${esc(x.d.name)}</b><small>${sub}</small></div><div class="eta">${right}</div></button>`;
  }
};
UI.tabs.home = Home;

/* ====================== 附近 ====================== */
const Near = {
  radius: LS.get('radius', 400), mode: 'list', groups: [], items: {}, pos: null, err: '', at: 0, map: null, sel: null,
  show() {
    Near.render();
    if (!Near.poll) Near.poll = new Poller(Near.refresh, 60000);
    Near.poll.start();
  },
  hide() { if (Near.poll) Near.poll.stop(); },
  async refresh(force) {
    try {
      Near.pos = await Geo.here(force ? 0 : 60000);
      Near.err = '';
    } catch (e) { Near.err = '拿不到目前位置：' + e.message; Near.render(); return; }
    const raw = Geo.nearStops(Near.pos.lat, Near.pos.lon, Near.radius);
    // 同名、很近的站牌（兩個方向）合成一組
    const groups = [];
    for (const s of raw) {
      const g = groups.find(g => g.name === s.name && g.city === s.city && dist(g.lat, g.lon, s.lat, s.lon) < 150);
      if (g) { g.uids.push(s.uid); g.d = Math.min(g.d, s.d); } else groups.push({ ...s, uids: [s.uid] });
    }
    Near.groups = groups.slice(0, 30);
    Near.render();
    const byCity = {};
    for (const g of Near.groups.slice(0, 12)) (byCity[g.city] = byCity[g.city] || []).push(...g.uids);
    for (const [c, u] of Object.entries(byCity)) {
      const r = await Bus.atStops(c, u.slice(0, 20), 40000);
      for (const it of r.items) (Near.items[it.StopUID] = Near.items[it.StopUID] || {})[it.RouteUID + '|' + (it.Direction || 0)] = it;
      if (!r.ok) Near.err = Live.errText(r.r);
      Near.at = r.at || Near.at;
    }
    Near.render();
    const bk = await Bike.near(Near.pos.lat, Near.pos.lon, Math.max(500, Near.radius));
    Near.bikes = bk.list.slice(0, 6);
    Near.bikeErr = bk.list.length ? (bk.r.ok ? '' : (bk.r.stale ? '沒有網路，這是 ' + hm(new Date(bk.at || bk.r.at)) + ' 的車數' : Live.errText(bk.r))) : (bk.r.ok ? '' : Live.errText(bk.r));
    Near.render();
  },
  bikeCards() {
    if (!Near.pos || (!Near.bikes && !Near.bikeErr)) return '';
    let h = `<div class="sect"><h3>附近的 YouBike</h3></div>`;
    if (Near.bikeErr) h += `<div class="small mute" style="padding:0 4px 6px">${esc(Near.bikeErr)}</div>`;
    if (Near.bikes && !Near.bikes.length && !Near.bikeErr) h += `<div class="empty">附近 ${Math.max(500, Near.radius)} 公尺內沒有 YouBike 站。</div>`;
    for (const b of Near.bikes || []) {
      const url = `https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${b.lat},${b.lon}`;
      const n = (v, w) => v == null ? '<b>—</b>' : `<b class="${v === 0 ? 'zero' : v <= 2 ? 'few' : ''}">${v}</b>${w}`;
      h += `<button class="card bike" data-act="openUrl" data-arg="${esc(url)}"><span class="badge bike">${ic('bike')}${b.ver}</span><div class="txt"><b>${esc(b.name)}</b><small>${fmtDist(b.d)} · 走路約 ${walkMin(b.d)} 分${b.off ? ' · 暫停服務' : ''}</small>
        <div class="bk">可借 ${n(b.rent, b.ebike ? `<small>電輔 ${b.ebike}</small>` : '')}<span class="sep"></span>可還 ${n(b.ret, '')}</div></div>${ic('next')}</button>`;
    }
    return h;
  },
  chips(g) {
    const out = [];
    for (const u of g.uids) for (const it of Object.values(Near.items[u] || {})) {
      const e = Bus.read(it);
      const m = e.sec != null ? (e.sec < 60 ? '進站' : Math.round(e.sec / 60) + '分') : (STOP_STATUS[e.status] || '—');
      out.push([e.sec == null ? 9e9 : e.sec, `<span>${esc(zh(it.RouteName))} <b class="${e.sec != null && e.sec < 240 ? 'soon' : ''}">${m}</b>${e.last && e.sec != null ? '<span class="lastbus">末班</span>' : ''}</span>`]);
    }
    if (!out.length) {
      const rs = new Set();
      for (const u of g.uids) for (const [ru] of (Store.stopRoutes[g.city] && Store.stopRoutes[g.city].get(u)) || []) rs.add(Store.route(g.city, ru).n);
      return [...rs].slice(0, 8).map(n => `<span>${esc(n)}</span>`).join('');
    }
    return out.sort((a, b) => a[0] - b[0]).slice(0, 6).map(x => x[1]).join('');
  },
  render() {
    const el = $('#tab-near');
    if (!el || UI.tab !== 'near') return;
    let h = `<div class="top"><div class="grow"><div class="greet">${Near.pos ? '定位誤差約 ' + Math.round(Near.pos.acc || 0) + ' 公尺' : '用手機定位找站牌'}</div><h1>附近</h1></div>
      <button class="roundbtn" data-act="nearMode" aria-label="地圖或列表">${ic(Near.mode === 'map' ? 'list' : 'map')}</button><button class="roundbtn" data-act="nearRefresh" aria-label="重新定位">${ic('locate')}</button></div>
      <div class="chips">${[200, 400, 600, 800].map(r => `<button class="chip${r === Near.radius ? ' on' : ''}" data-act="radius" data-arg="${r}">${r} 公尺</button>`).join('')}</div>`;
    if (Near.err) h += `<div class="status warn">${ic('clock')}<div><b>${esc(Near.err)}</b>${Near.at ? `<small>下面是 ${hm(new Date(Near.at))} 的資料</small>` : ''}</div></div>`;
    if (!Store.hasBus()) h += `<div class="empty">要先下載站牌資料才找得到附近的站。<br><button class="btn sm main" data-act="dlAll">${ic('download')}下載</button></div>`;
    if (Near.mode === 'map') h += `<div class="map" id="nearmap"></div>`;
    if (Near.pos && Store.hasBus() && !Near.groups.length) h += `<div class="empty">${Near.radius} 公尺內沒有站牌，換大一點的範圍試試。</div>`;
    for (const g of Near.groups) {
      h += `<button class="card${Near.sel === g.uid ? ' tra' : ''}" data-act="stop" data-arg="${esc(g.city + '|' + g.name + '|' + g.uids.join(','))}"><div class="txt"><b>${esc(g.name)}</b><small>${fmtDist(g.d)} · 走路約 ${walkMin(g.d)} 分</small><div class="mini">${Near.chips(g)}</div></div>${ic('next')}</button>`;
    }
    h += Near.bikeCards();
    if (Near.pos) {
      const st = Rail.stations('tra').map(s => ({ s, d: dist(Near.pos.lat, Near.pos.lon, s[2], s[3]) })).sort((a, b) => a.d - b.d)[0];
      if (st && st.d < 5000) h += `<div class="sect"><h3>最近的火車站</h3></div><button class="card" data-act="railFrom" data-arg="${esc(st.s[0])}"><span class="badge tra">台鐵</span><div class="txt"><b>${esc(st.s[1])}</b><small>${fmtDist(st.d)}</small></div>${ic('next')}</button>`;
    }
    el.innerHTML = h;
    fillIcons(el);
    if (Near.mode === 'map') Near.drawMap();
  },
  async drawMap() {
    const box = $('#nearmap');
    if (!box) return;
    if (!window.L) { await loadLeaflet(); if (!window.L) { box.innerHTML = '<div class="empty">地圖載入失敗</div>'; return; } }
    if (Near.map) { Near.map.remove(); Near.map = null; }
    const p = Near.pos || { lat: 22.9971, lon: 120.2129 };
    const m = L.map(box, { zoomControl: false, attributionControl: true }).setView([p.lat, p.lon], Near.radius <= 400 ? 17 : 16);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
    if (Near.pos) {
      L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: '<div class="mk me"></div>', iconSize: [20, 20] }) }).addTo(m);
      L.circle([p.lat, p.lon], { radius: Near.radius, color: '#2EAFB4', weight: 1.5, fillOpacity: 0.06 }).addTo(m);
    }
    Near.groups.forEach((g, i) => {
      const mk = L.marker([g.lat, g.lon], { icon: L.divIcon({ className: '', html: `<div class="mk${Near.sel === g.uid ? ' sel' : ''}">${i + 1}</div>`, iconSize: [26, 26] }) }).addTo(m);
      mk.on('click', () => UI.acts.stop(g.city + '|' + g.name + '|' + g.uids.join(',')));
    });
    for (const b of Near.bikes || []) L.marker([b.lat, b.lon], { icon: L.divIcon({ className: '', html: `<div class="mk bk">${b.rent == null ? '·' : b.rent}</div>`, iconSize: [26, 26] }) }).addTo(m);
    Near.map = m;
  }
};
function loadLeaflet() {
  return new Promise(res => {
    if (window.L) return res();
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'vendor/leaflet/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = 'vendor/leaflet/leaflet.js';
    s.onload = () => res();
    s.onerror = () => res();
    document.head.appendChild(s);
  });
}
UI.tabs.near = Near;
UI.on('radius', a => { Near.radius = +a; LS.set('radius', Near.radius); Near.refresh(); });
UI.on('nearMode', () => { Near.mode = Near.mode === 'map' ? 'list' : 'map'; Near.render(); });
UI.on('nearRefresh', () => Near.refresh(true));

/* ====================== 查路線 ====================== */
const RouteTab = {
  pick: null,
  seg: 'bus', text: '', from: null, to: null, pref: LS.get('pref', 'balance'), modes: LS.get('modes', ['thsr', 'tra', 'bus', 'metro']), when: null, result: null, busy: false, rain: LS.get('rainMode', false),
  city: null,
  show() { RouteTab.render(); },
  hide() { },
  curCity() { const l = Cfg.get().cities; return l.includes(RouteTab.city) ? RouteTab.city : l[0] || 'Tainan'; },
  render() {
    const el = $('#tab-route');
    if (!el || UI.tab !== 'route') return;
    let h = `<div class="top"><div class="grow"><h1>查路線</h1></div></div>
      <div class="seg"><button class="${RouteTab.seg === 'bus' ? 'on' : ''}" data-act="rseg" data-arg="bus">公車路線</button><button class="${RouteTab.seg === 'plan' ? 'on' : ''}" data-act="rseg" data-arg="plan">路線規劃（A 到 B）</button></div>`;
    if (RouteTab.seg === 'bus') {
      const c = RouteTab.curCity();
      h += `<div class="chiprow"><button class="chip on" data-act="rcity">${esc(cityName(c))} ▾</button><span class="small mute">點這裡換縣市</span></div>
        <div class="sbox">${ic('search')}<input id="rq" placeholder="打號碼或名字，例如：綠、紅3、藍幹" value="${esc(RouteTab.text)}" autocomplete="off"></div><div id="rlist"></div>`;
    } else {
      const pl = p => p ? esc(p.name) : '點這裡選';
      const ready = RouteTab.from && RouteTab.to;
      h += OdFav.chips() + `<div class="od"><button class="odf" data-act="pickPlace" data-arg="from"><small>起點</small><b>${pl(RouteTab.from)}</b></button><button class="swapbtn" data-act="swapPlan" aria-label="對調">${ic('swaph')}</button><button class="odf" data-act="pickPlace" data-arg="to"><small>終點</small><b>${pl(RouteTab.to)}</b></button></div>
        <div class="lbl">搭什麼</div><div class="chips">${[['thsr', '高鐵'], ['tra', '台鐵'], ['bus', '公車'], ['metro', '捷運']].map(([k, n]) => `<button class="chip${RouteTab.modes.includes(k) ? ' on' : ''}" data-act="pmode" data-arg="${k}">${n}</button>`).join('')}</div>
        <div class="lbl">偏好</div><div class="seg">${[['fast', '最快'], ['balance', '平衡'], ['cheap', '最省錢']].map(([k, n]) => `<button class="${RouteTab.pref === k ? 'on' : ''}" data-act="pref" data-arg="${k}">${n}</button>`).join('')}</div>
        <div class="chips" style="margin-top:4px"><button class="chip${RouteTab.rain ? ' on' : ''}" data-act="rainMode">☔ 下雨少走路${RouteTab.rain ? '（開）' : ''}</button></div>${RouteTab.rain ? '<div class="small mute" style="margin:-2px 2px 8px">兩頭走路限制在 8 分鐘內，結果照走路時間由少到多排。</div>' : (window.RainAuto ? RainAuto.note() : '')}
        <div class="lbl" style="margin-top:4px">出發時間</div><div class="chips"><button class="chip${RouteTab.when ? '' : ' on'}" data-act="pwhen" data-arg="now">現在</button><button class="chip${RouteTab.when ? ' on' : ''}" data-act="pwhen" data-arg="pick">${RouteTab.when ? esc(whenText(RouteTab.when)) : '指定時間'}</button></div>
        <div style="height:14px"></div><button class="btn main big${ready ? '' : ' dim'}" data-act="doPlan">${RouteTab.busy ? '規劃中…' : '規劃路線'}</button>
        <div class="hint">選好起點和終點後按「規劃路線」。用的是交通部 TDX 的路線規劃。</div><div id="plist"></div>`;
    }
    el.innerHTML = h;
    fillIcons(el);
    if (RouteTab.seg === 'bus') {
      const inp = $('#rq');
      inp.addEventListener('input', () => { RouteTab.text = inp.value; RouteTab.list(); });
      RouteTab.list();
    } else RouteTab.showPlan();
  },
  list() {
    const box = $('#rlist');
    if (!box) return;
    const t = RouteTab.text.trim();
    const c = RouteTab.curCity();
    const all = Store.bus[c] ? Object.keys(Store.bus[c].routes).length : 0;
    let h = '';
    if (!t) {
      h += `<div class="hint">${all ? `${esc(cityName(c))}有 ${all} 條路線，打號碼或名字找` : (Store.hasBus() ? `${esc(cityName(c))}的路線還沒下載（設定 → 時刻表和站牌）` : '先下載站牌和路線資料才能查（設定 → 時刻表和站牌）')}</div>`;
      const rec = LS.get('recentRoutes', []).filter(r => r.city === c);
      if (rec.length) h += `<div class="lbl">最近看過</div>` + rec.map(r => RouteTab.row(r)).join('');
    } else {
      const rs = Geo.search(t).routes.filter(r => r.city === c);
      h += rs.length ? '<div style="height:12px"></div>' + rs.map(r => RouteTab.row({ city: r.city, uid: r.uid, n: r.n, dep: r.dep, dest: r.dest })).join('') : `<div class="hint">${esc(cityName(c))}找不到「${esc(t)}」。要找別的縣市，點上面的縣市換。</div>`;
    }
    box.innerHTML = h;
    fillIcons(box);
  },
  row(r) { return `<button class="card" data-act="route" data-arg="${esc(r.city + '|' + r.uid + '|0|')}">${busBadge(r.n)}<div class="txt"><b>${esc(r.dep || '')} ↔ ${esc(r.dest || '')}</b><small>${esc(cityName(r.city))}</small></div>${ic('next')}</button>`; },
  async plan() {
    if (!RouteTab.from || !RouteTab.to) { toast(!RouteTab.from ? '先選起點' : '先選終點'); return; }
    if (!RouteTab.modes.length) { toast('搭什麼至少選一個'); return; }
    if (RouteTab.busy) return;
    RouteTab.busy = true;
    RouteTab.result = null;
    RouteTab.render();
    RouteTab.autoRain = null;
    if (!RouteTab.rain && window.RainAuto) { try { RouteTab.autoRain = await RainAuto.check(RouteTab.from); } catch (e) { } }
    const rainy = RouteTab.rain || !!(RouteTab.autoRain && RouteTab.autoRain.rain);
    const r = await Plan.maas(RouteTab.from, RouteTab.to, RouteTab.pref, { modes: RouteTab.modes, depart: RouteTab.when, rain: rainy });
    RouteTab.result = { maas: r, direct: Plan.direct(RouteTab.from, RouteTab.to) };
    RouteTab.busy = false;
    RouteTab.pick = null;
    RouteTab.render();
    // 打開兩欄（摺疊機、平板）時，右邊直接顯示第一個結果怎麼走
    if (UI.wide() && r.list && r.list.length) openPlan(0);
  },
  showPlan() {
    const box = $('#plist');
    if (!box || !RouteTab.result) return;
    const { maas, direct } = RouteTab.result;
    let h = '';
    const t = s => s ? hm(new Date(s)) : '';
    if (maas.list && maas.list.length) {
      maas.list.forEach((p, i) => {
        const legs = p.legs.map(l => legChip(l)).join(`<span class="legsep">${ic('next')}</span>`);
        const ride = p.legs.filter(l => l.kind !== 'walk' && l.kind !== 'wait');
        h += `<button class="plan pcard${RouteTab.pick === i ? ' on' : ''}" data-act="planDetail" data-arg="${i}"><div class="ph"><b>${p.min} 分</b><span class="mute">${t(p.start)}–${t(p.end)}</span>${p.price ? `<span class="mute">· ${p.price} 元</span>` : ''}<span class="mute">· ${ride.length > 1 ? `轉 ${ride.length - 1} 次` : '不用轉車'}</span>${RouteTab.rain ? `<span class="mute">· 走路 ${OdFav.walkMin(p)} 分</span>` : ''}</div><div class="legs">${legs}</div>
          <div class="steps">${ride.map(l => `<div>${esc(t(l.dep))} ${esc(l.from)} 搭 <b>${esc(l.label)}</b>${l.head ? '（往' + esc(l.head) + '）' : ''} → ${esc(l.to)}</div>`).join('')}</div><div class="more">看每一段怎麼走 ${ic('next')}</div></button>`;
      });
    } else {
      h += `<div class="status warn">${ic('clock')}<div><b>交通部的路線規劃這次沒有結果</b><small>${esc(Live.errText(maas.err && maas.err) || '可能是距離太近或太遠')}，下面是用手機裡的站牌找的直達公車</small></div></div>`;
    }
    if (direct.length) {
      h += `<div class="sect"><h3>一班公車直達</h3><small>用手機裡的資料</small></div>`;
      for (const d of direct) h += `<button class="plan" style="width:100%;text-align:left" data-act="route" data-arg="${esc([d.city, d.ru, d.dir, d.a.uid].join('|'))}"><div class="ph"><b>約 ${d.min} 分</b>${busBadge(d.name, true)}</div>
        <div class="steps"><div>走 ${walkMin(d.a.d)} 分到「${esc(d.a.name)}」</div><div>搭 ${esc(d.name)} 坐 ${d.n} 站到「${esc(d.b.name)}」</div><div>再走 ${walkMin(d.b.d)} 分到目的地</div></div></button>`;
    } else if (!(maas.list && maas.list.length)) h += `<div class="empty">附近沒有直達的公車。</div>`;
    box.innerHTML = h;
    fillIcons(box);
  }
};
UI.tabs.route = RouteTab;
UI.on('rseg', a => { RouteTab.seg = a; RouteTab.render(); });
UI.on('pref', a => { RouteTab.pref = a; LS.set('pref', a); RouteTab.render(); });
UI.on('pmode', a => { const m = RouteTab.modes; const i = m.indexOf(a); if (i >= 0) m.splice(i, 1); else m.push(a); LS.set('modes', m); RouteTab.render(); });
UI.on('swapPlan', () => { const f = RouteTab.from; RouteTab.from = RouteTab.to; RouteTab.to = f; RouteTab.result = null; RouteTab.render(); });
UI.on('pwhen', a => {
  if (a === 'now') { RouteTab.when = null; RouteTab.render(); return; }
  pickWhen('出發時間', RouteTab.when, d => { RouteTab.when = d; RouteTab.render(); });
});
UI.on('rcity', () => {
  const l = Cfg.get().cities;
  UI.sheet(`<div class="sheethead"><h2>換縣市</h2><button class="roundbtn" data-act="close" aria-label="關閉">${ic('x')}</button></div><div class="chips">${l.map(c => `<button class="chip${c === RouteTab.curCity() ? ' on' : ''}" data-act="rcityPick" data-arg="${c}">${esc(cityName(c))}</button>`).join('')}</div><div class="hint">要別的縣市，到設定 → 縣市加。</div>`);
});
UI.on('rcityPick', c => { RouteTab.city = c; UI.closeSheet(); RouteTab.render(); });
UI.on('doPlan', () => RouteTab.plan());
UI.on('pickPlace', which => pickPlace(which === 'from' ? '起點' : '終點', p => { RouteTab[which] = p; RouteTab.result = null; RouteTab.render(); }));

/** 「今天 18:30」「明天 07:00」 */
function whenText(d) {
  const day = Math.round((new Date(ymd(d)) - new Date(ymd())) / 86400000);
  return `${['今天', '明天', '後天'][day] || `${d.getMonth() + 1}/${d.getDate()}`} ${hm(d)}`;
}
/** 選時間：今天／明天／後天 + 幾點 */
function pickWhen(title, cur, done, opt = {}) {
  let day = cur ? Math.max(0, Math.round((new Date(ymd(cur)) - new Date(ymd())) / 86400000)) : 0;
  const t0 = cur ? hm(cur) : hm(new Date(Date.now() + 30 * 60000));
  const days = () => (opt.noDay ? [] : ['今天', '明天', '後天']).map((n, i) => `<button class="chip${day === i ? ' on' : ''}" data-act="pwDay" data-arg="${i}">${n}</button>`).join('');
  UI.sheet(`<div class="sheethead"><h2>${esc(title)}</h2><button class="roundbtn" data-act="close" aria-label="關閉">${ic('x')}</button></div>
    <div class="chips" id="pwDays">${days()}</div><div class="field"><input id="pwT" type="time" value="${t0}"></div>
    <button class="btn main big" data-act="pwOk">確定</button>`, s => {
    UI.acts.pwDay = a => { day = +a; $('#pwDays', s).innerHTML = days(); };
    UI.acts.pwOk = () => {
      const v = $('#pwT', s).value || t0;
      const d = new Date(`${ymd(addDays(new Date(), day))}T${v}:00`);
      UI.closeSheet();
      done(d, v);
    };
  });
}

/** 選地點：我的位置、家、公司，或打地址、地標搜尋 */
function pickPlace(title, done) {
  UI.sheet(`<div class="sheethead"><h2>${esc(title)}</h2><button class="roundbtn" data-act="close" aria-label="關閉">${ic('x')}</button></div>
    <div class="chips"><button class="chip" data-act="pp" data-arg="here">📍 我的位置</button><button class="chip" data-act="pp" data-arg="home">🏠 家</button><button class="chip" data-act="pp" data-arg="school">🏢 公司</button></div>
    <div style="height:10px"></div><div class="sbox">${ic('search')}<input id="ppq" placeholder="打地址或地標，例如：台南火車站" data-enter="ppgeo" autocomplete="off"><button class="go" data-act="ppgeo">搜尋</button></div><div id="ppres"></div>`, s => {
    const inp = $('#ppq', s);
    const show = () => {
      const r = Geo.search(inp.value);
      let h = '';
      for (const p of favPlaces().filter(p => inp.value.trim() && p.name.includes(inp.value.trim()))) h += `<button class="row" data-act="pp" data-arg="${esc(JSON.stringify(p))}">${ic('starf')}<div class="txt"><b>${esc(p.name)}</b><small>常去地點</small></div></button>`;
      for (const st of r.stops.slice(0, 8)) h += `<button class="row" data-act="pp" data-arg="${esc(JSON.stringify({ name: st.name, lat: st.lat, lon: st.lon }))}">${ic('bus')}<div class="txt"><b>${esc(st.name)}</b><small>公車站牌 · ${esc(cityName(st.city))}</small></div></button>`;
      for (const st of r.stations.slice(0, 5)) h += `<button class="row" data-act="pp" data-arg="${esc(JSON.stringify({ name: st.name + (st.kind === 'thsr' ? '高鐵站' : '車站'), lat: st.lat, lon: st.lon }))}">${ic('train')}<div class="txt"><b>${esc(st.name)}</b><small>${st.kind === 'thsr' ? '高鐵' : '台鐵'}</small></div></button>`;
      if (inp.value.trim()) h += `<button class="row" data-act="ppgeo">${ic('search')}<div class="txt"><b>用地址或地標找「${esc(inp.value.trim())}」</b><small>查交通部的地址資料</small></div></button>`;
      else if (favPlaces().length) h += favPlaces().map(p => `<button class="row" data-act="pp" data-arg="${esc(JSON.stringify(p))}">${ic('starf')}<div class="txt"><b>${esc(p.name)}</b><small>常去地點</small></div></button>`).join('');
      $('#ppres', s).innerHTML = h ? `<div style="height:10px"></div><div class="box">${h}</div>` : '';
      fillIcons($('#ppres', s));
    };
    inp.addEventListener('input', show);
    show();
    UI._pp = done;
  });
}
UI.on('pp', async a => {
  const done = UI._pp;
  let p = null;
  const pl = LS.get('places', {});
  if (a === 'here') { try { const g = await Geo.here(); p = { name: '目前位置', lat: g.lat, lon: g.lon }; } catch (e) { toast('拿不到目前位置'); return; } }
  else if (a === 'home' || a === 'school') { p = pl[a]; if (!p) { toast(a === 'home' ? '還沒設定家（設定 → 我的地點）' : '還沒設定公司（設定 → 我的地點）'); return; } }
  else try { p = JSON.parse(a); } catch (e) { }
  UI.closeSheet();
  if (p && done) done(p);
});
UI.on('ppgeo', async () => {
  const inp = $('#ppq');
  if (!inp || !inp.value.trim()) return;
  $('#ppres').innerHTML = '<div class="hint">查詢中…</div>';
  const r = await Geo.geocode(inp.value.trim());
  $('#ppres').innerHTML = `<div style="height:10px"></div><div class="box">${r.length ? r.slice(0, 8).map(g => `<button class="row" data-act="pp" data-arg="${esc(JSON.stringify({ name: g.name, lat: g.lat, lon: g.lon }))}">${ic('pin')}<div class="txt"><b>${esc(g.name)}</b><small>${esc(g.addr)}</small></div></button>`).join('') : '<div class="row mute">找不到這個地方</div>'}</div>`;
  fillIcons($('#ppres'));
});
/** 常去地點（在搜尋結果按 ☆ 存的） */
function favPlaces() { return LS.get('favPlaces', []); }
function toggleFav(p) {
  const l = favPlaces();
  const i = l.findIndex(x => x.name === p.name && Math.abs(x.lat - p.lat) < 1e-4);
  if (i >= 0) l.splice(i, 1); else l.unshift({ name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon });
  LS.set('favPlaces', l.slice(0, 30));
  return i < 0;
}

/* ---------- 路線規劃：每一段的圖示、名字和詳細 ---------- */
function legChip(l) {
  const k = LEGKIND[l.kind] || LEGKIND.other;
  return `<span class="leg k-${l.kind}">${ic(k[1])}<span>${esc(l.label)}</span></span>`;
}
/** 這段公車在手機裡找得到的話，回傳可以開「公車到哪站」的參數 */
function legBusArg(l) {
  if (l.kind !== 'bus' || !l.name) return '';
  for (const [c, b] of Object.entries(Store.bus)) for (const [ru, r] of Object.entries(b.routes)) {
    if (r.n !== l.name) continue;
    for (const sub of Store.subs(c, ru)) {
      const names = sub.list.map(i => b.stops[i][1]);
      const a = names.indexOf(l.from), z = names.lastIndexOf(l.to);
      if (a >= 0 && z > a) return [c, ru, sub.d, b.stops[sub.list[a]][0]].join('|');
    }
    return [c, ru, 0, ''].join('|');
  }
  return '';
}
function openPlan(i) {
  const p = RouteTab.result && RouteTab.result.maas.list && RouteTab.result.maas.list[i];
  if (!p) return;
  RouteTab.pick = i;
  $$('#plist .pcard').forEach((el, k) => el.classList.toggle('on', k === i));
  const t = s => s ? hm(new Date(s)) : '';
  const ride = p.legs.filter(l => l.kind !== 'walk' && l.kind !== 'wait');
  const pg = {
    title: `路線 ${i + 1}`, backText: '查路線',
    render(body) {
      let h = `<div class="phead"><b>${p.min} 分</b><span>${esc(t(p.start))} 出發 → ${esc(t(p.end))} 到</span><small>${ride.length > 1 ? `轉 ${ride.length - 1} 次` : '不用轉車'}${p.price ? ` · ${p.price} 元` : ''} · ${esc((RouteTab.from || {}).name || '')} → ${esc((RouteTab.to || {}).name || '')}</small></div><div class="ptl">`;
      for (const l of p.legs) {
        const k = LEGKIND[l.kind] || LEGKIND.other;
        let main, sub, btn = '';
        const j = p.legs.indexOf(l);
        if (l.kind === 'walk') {
          main = `走路 ${l.min} 分`; sub = `${l.from ? esc(l.from) + ' → ' : ''}${l.to ? esc(l.to) : '目的地'}`;
          btn = `<button class="chip" data-act="walkMap" data-arg="${j}">${ic('map')}看步行地圖</button><div class="wmap" id="wmap${j}" hidden></div>`;
        }
        else if (l.kind === 'wait') { main = `在 ${esc(l.from || '車站')} 等車 ${l.min} 分`; sub = `${esc(t(l.dep))} 到站，${esc(t(l.arr))} 搭下一段`; }
        else {
          main = `搭 ${esc(l.label)}${l.head ? `<span class="mute">（往${esc(l.head)}）</span>` : ''}`;
          sub = `${esc(t(l.dep))} ${esc(l.from)} 上車 → ${esc(t(l.arr))} ${esc(l.to)} 下車 · ${l.min} 分${l.kind === 'tra' && l.route && l.route !== l.name ? ' · ' + esc(l.route) : ''}`;
          const ba = legBusArg(l);
          if (ba) btn = `<button class="chip" data-act="route" data-arg="${esc(ba)}">${ic('bus')}看公車到哪</button>`;
          if (l.kind === 'tra' && l.trainNo && l.dep) btn = `<button class="chip" data-act="train" data-arg="${esc(`${l.trainNo}|${ymd(new Date(l.dep))}||tra`)}">${ic('train')}看這班車到哪</button>`;
        }
        h += `<div class="pstep k-${l.kind}"><div class="pdot">${ic(k[1])}</div><div class="ptxt"><span class="ptag">${esc(k[0])}</span><b>${main}</b><small>${sub}</small>${btn ? `<div style="margin-top:6px">${btn}</div>` : ''}</div></div>`;
      }
      h += `<div class="pstep k-end"><div class="pdot">${ic('pin')}</div><div class="ptxt"><b>到了 ${esc((RouteTab.to || {}).name || '目的地')}</b><small>${esc(t(p.end))}</small></div></div></div>
        <div class="hint">時間是交通部 TDX 路線規劃給的預估，公車實際到站以即時為準。</div>
        <div style="text-align:center"><button class="lnk" data-act="planRaw">看交通部給的原始資料</button></div>`;
      body.innerHTML = h;
      fillIcons(body);
    }
  };
  if (UI.stack.length && UI.stack[UI.stack.length - 1].planIdx != null) UI.pop(true);
  pg.planIdx = i;
  UI.push(pg);
  pg.maps = {};
  UI.acts.walkMap = a => drawWalkMap(pg, p.legs[+a], +a);
  UI.acts.planRaw = () => {
    const txt = JSON.stringify((p.src || []).map(x => ({ type: x.type, transport: x.transport, from: ((x.departure || {}).place || {}).name, to: ((x.arrival || {}).place || {}).name, dep: (x.departure || {}).time, arr: (x.arrival || {}).time })), null, 1);
    UI.sheet(`<div class="sheethead"><h2>原始資料</h2><button class="roundbtn" data-act="close" aria-label="關閉">${ic('x')}</button></div><div class="small mute" style="margin-bottom:8px">這條路線交通部回傳的每一段。哪裡顯示不對，按下面的按鈕就能整段複製給我。</div><button class="btn main wide" data-act="planReport" style="margin-bottom:10px">${ic('upload')}一鍵複製回報</button><textarea readonly style="width:100%;height:46vh;font:12px/1.4 monospace">${esc(txt)}</textarea>`);
    UI.acts.planReport = () => Report.copy('路線規劃：' + (RouteTab.from ? RouteTab.from.name : '') + ' → ' + (RouteTab.to ? RouteTab.to.name : '') + '，第 ' + (i + 1) + ' 個結果\n' + txt);
  };
}
/** 步行那段的地圖：起點、終點，有路線座標就畫路線；另外可以開 Google 地圖走路導航 */
async function drawWalkMap(pg, l, j) {
  const box = $('#wmap' + j, pg.body);
  if (!box) return;
  if (!box.hidden) { box.hidden = true; return; }
  box.hidden = false;
  const g = (a, b) => `https://www.google.com/maps/dir/?api=1&travelmode=walking&origin=${encodeURIComponent(a)}&destination=${encodeURIComponent(b)}`;
  const nav = l.a && l.b ? g(l.a.join(','), l.b.join(',')) : g(l.from || '', l.to || '');
  if (!l.a || !l.b) { box.innerHTML = `<div class="small mute" style="padding:8px 0">交通部這段沒有給座標。</div><button class="chip" data-act="openUrl" data-arg="${esc(nav)}">${ic('map')}用 Google 地圖看走路路線</button>`; fillIcons(box); return; }
  box.innerHTML = `<div class="wmapbox"></div><div class="small mute" style="padding:6px 0">直線距離約 ${Math.round(dist(l.a[0], l.a[1], l.b[0], l.b[1]))} 公尺${l.line ? '' : '（虛線只是方向，實際照路走）'}</div><button class="chip" data-act="openUrl" data-arg="${esc(nav)}">${ic('map')}用 Google 地圖走路導航</button>`;
  fillIcons(box);
  if (!window.L) await loadLeaflet();
  const el = $('.wmapbox', box);
  if (!window.L || !el) { if (el) el.innerHTML = '<div class="empty">地圖載入失敗</div>'; return; }
  const m = L.map(el, { zoomControl: false, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
  const pts = l.line && l.line.length > 1 ? l.line.map(x => Array.isArray(x) ? x : [x.lat, x.lng ?? x.lon]) : [l.a, l.b];
  L.polyline(pts, { color: '#2EA88A', weight: 5, dashArray: l.line ? null : '8 8' }).addTo(m);
  L.marker(l.a, { icon: L.divIcon({ className: '', html: '<div class="mk">起</div>', iconSize: [26, 26] }) }).addTo(m);
  L.marker(l.b, { icon: L.divIcon({ className: '', html: '<div class="mk end">到</div>', iconSize: [26, 26] }) }).addTo(m);
  m.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 18 });
  pg.maps[j] = m;
}
UI.on('planDetail', a => openPlan(+a));
