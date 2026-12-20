'use strict';
/* 開 App：先用手機裡的時刻表把畫面畫出來，再去拿即時資料 */
async function startDemo() {
  await Store.load();
  if (!Store.hasBus()) {
    if (!Home.saved().length) {
      Home.setSaved([
        { t: 'tra', id: 'demo1', o: { id: '4220', name: '臺南' }, d: { id: '4160', name: '善化' } },
        { t: 'bus', id: 'demo2', city: 'Tainan', stop: 'TNN_O3_S005', stopName: '安定區公所', route: 'TNN_O3', routeName: '橘3', dir: 0, dest: '善化轉運站', walk: 8 },
        { t: 'bus', id: 'demo3', city: 'Tainan', stop: 'TNN_R4_S000', stopName: '仁德文賢路口', route: 'TNN_R4', routeName: '紅4', dir: 0, dest: '台南轉運站', walk: 3 },
        { t: 'bus', id: 'demo4', city: 'Tainan', stop: 'TNN_103_S000', stopName: '仁德文賢路口', route: 'TNN_103', routeName: '103', dir: 0, dest: '臺南火車站', walk: 3 }
      ]);
    }
    await DL.all();
  }
  await Home.loadOd();
  Home.live = {};
  Home.firstLive = false;
  UI.go('home');
}
async function boot() {
  UI.theme();
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const f = () => UI.theme();
    if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f);
  }
  fillIcons();
  DL.onChange = () => { if (UI.tab === 'home' && !UI.stack.length) Home.render(); };
  if (isDemo() && !LS.get('demoReady', false) && !NB) LS.set('demo', true);
  await Store.load();
  await Home.loadOd();
  UI.go('home');
  if (isDemo() && !Store.hasBus()) await startDemo();
  else DL.autoUpdate();
  const o = Native.takeOpen();
  if (o) window.appOpen(o);
}
window.appOpen = o => {
  if (o === 'settings') return openSettings();
  const [kind, id] = o.split(':');
  if (kind === 'train' && id) return openTrain(id, ymd(), null);
  if (kind === 'thsr' && /^\w{1,6}$/.test(id || '')) return openTrain(id, ymd(), null, 'thsr');   // 2.6：火車小工具點高鐵那一列
  if (kind === 'stop' && id) {   // 桌面小工具點一列
    const x = Home.saved().find(s => s.id === id);
    if (x && x.t === 'bus') return openRoute(x.city, x.route, x.dir || 0, x.stop);
    return;
  }
  if (kind === 'route' && id) {
    const r = Native.getReminders().find(x => x.id === id);
    if (r && r.kind === 'bus') openRoute(r.city, r.routeUID, r.dir || 0, r.stopUID);
  }
};
let pausedAt = 0;
window.appPause = () => { pausedAt = Date.now(); const t = UI.top(); if (t && t.hide) t.hide(); else UI.pauseTab(); };
window.appResume = async () => {
  UI.theme();
  if (!pausedAt) return;
  pausedAt = 0;
  await Home.loadOd();
  const t = UI.top(); if (t && t.show) t.show(); else UI.resumeTab();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) window.appPause(); else window.appResume(); });
window.addEventListener('resize', () => { if (UI.wide()) $('#sidehint').hidden = UI.stack.length > 0; });
boot();
