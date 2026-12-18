'use strict';
/*
 * 第二批：
 * 2  桌面小工具：把首頁「常用」裡前 4 個公車站牌（含剛查到的到站時間）交給原生小工具。
 * 25 自動判斷下雨：規劃路線前，用中央氣象署自動雨量站（使用者自己的金鑰）看起點附近有沒有在下雨，
 *    有就自動用「下雨少走路」規劃。手動的開關照舊；設定裡可以關掉自動判斷。
 */
const pad2 = n => String(n).padStart(2, '0');
const Widget = {
  push() {
    if (!NB || isDemo() || typeof NB.setWidget !== 'function') return;
    const items = Home.saved().filter(x => x.t === 'bus').slice(0, 4).map(x => {
      const l = Home.live[Home.key(x)], e = l && l.e;
      const age = l ? (Date.now() - l.at) / 1000 : 0;
      const n = e && e.next instanceof Date ? e.next : null;
      return {
        id: x.id, city: x.city, stop: x.stop, route: x.route, dir: x.dir,
        routeName: x.routeName || '', stopName: x.stopName || '', dest: typeof x.dest === 'string' ? x.dest : '',
        sec: e && e.sec != null ? Math.max(0, Math.round(e.sec - age)) : -1,
        status: e ? e.status : -1,
        next: n ? `${n.getFullYear()}-${pad2(n.getMonth() + 1)}-${pad2(n.getDate())}T${pad2(n.getHours())}:${pad2(n.getMinutes())}` : ''
      };
    });
    try { NB.setWidget(JSON.stringify({ items, at: Home.lastAt || Date.now() })); } catch (e) { }
  }
};
(() => {
  const set = Home.setSaved, ref = Home.refresh;
  Home.setSaved = function (l) { set.call(Home, l); Widget.push(); };
  Home.refresh = async function () { try { return await ref.apply(Home, arguments); } finally { Widget.push(); } };
})();

const RainAuto = {
  memo: {},
  on() { return LS.get('rainAuto', true); },
  has() { return !!(NB && typeof NB.cwaRain === 'function' && Native.secrets().cwa); },
  /** 回傳 { rain:true/false, name, km, p10, p1h } 或 null（沒金鑰、沒位置、查不到） */
  async check(p) {
    if (!RainAuto.on() || !RainAuto.has() || isDemo() || !p || p.lat == null || p.lon == null) return null;
    const k = (+p.lat).toFixed(2) + ',' + (+p.lon).toFixed(2), m = RainAuto.memo[k];
    if (m && Date.now() - m.at < 10 * 60000) return m.v;
    const r = await nCall('cwaRain', +p.lat, +p.lon);
    let o = null; try { o = JSON.parse(r.text || '{}'); } catch (e) { }
    if (!o || o.status !== 200) { RainAuto.last = o ? o.status : 0; return null; }
    const v = { rain: o.km <= 10 && (o.now > 0 || o.p10 > 0 || o.p1h >= 0.5), name: o.name || '', km: o.km, p10: o.p10, p1h: o.p1h };
    RainAuto.memo[k] = { at: Date.now(), v };
    return v;
  },
  note() {
    const a = RouteTab.autoRain;
    if (!a) return '';
    return a.rain
      ? `<div class="small mute" style="margin:-2px 2px 8px">☔ 氣象署「${esc(a.name)}」雨量站（離起點 ${a.km} 公里）過去 1 小時 ${a.p1h} 毫米，這次自動用下雨少走路規劃。</div>`
      : `<div class="small mute" style="margin:-2px 2px 8px">氣象署「${esc(a.name)}」雨量站：現在沒在下雨。</div>`;
  },
  status() {
    if (!RainAuto.has()) return '要先填氣象署金鑰';
    const s = RainAuto.last;
    return s === 401 ? '金鑰不對，請檢查' : s === -4 ? '今天查太多次了' : RainAuto.on() ? '開著' : '關著';
  }
};
UI.on('rainAuto', () => { LS.set('rainAuto', !RainAuto.on()); const t = UI.top(); if (t && t.draw) t.draw(); });
window.RainAuto = RainAuto; window.Widget = Widget;
