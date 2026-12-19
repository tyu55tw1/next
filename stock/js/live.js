/* 報價自動更新：畫面上正在看的股票才抓。
   - 台股盤中：每 5 秒（設定可改 5／10／30 秒）查一次證交所即時報價。
   - 美股盤中：免費的 Yahoo 每 60 秒；有 Finnhub 金鑰每 15 秒（免費方案一分鐘 60 次，自選股多時自動放慢）。
   - 沒開盤：打開時抓一次，之後每 5 分鐘。
   App 縮到背景、螢幕關掉就停（背景只有每 15 分鐘的到價提醒）。 */
const Live = (() => {
  const subs = new Map();   // id → {codes: () => [], cb: () => void}
  const last = { tw: 0, us: 0 };
  const busy = { tw: false, us: false };
  let paused = false, timer = null;
  const errs = { tw: null, us: null };

  function want(id, codes, cb) { subs.set(id, { codes, cb }); kick(); }
  function stop(id) { subs.delete(id); }
  function all() {
    const s = new Set();
    for (const v of subs.values()) for (const c of v.codes() || []) if (c) s.add(c);
    return [...s];
  }
  const every = (which, n) => {
    const open = which === 'tw' ? U.twOpen() : U.usOpen();
    if (!open) return 5 * 60e3;
    if (which === 'tw') return Math.max(5, +U.S.settings.twEvery || 5) * 1000;
    return D.hasFinnhub() && U.S.settings.usRealtime ? Math.max(15e3, n * 1100) : 60e3;
  };
  async function run(which, force) {
    if (busy[which] || paused) return;
    const codes = all().filter(c => (which === 'tw') === U.isTw(c));
    if (!codes.length) return;
    if (!force && Date.now() - last[which] < every(which, codes.length)) return;
    busy[which] = true;
    last[which] = Date.now();
    try { await D.quotes(codes, which); errs[which] = null; } catch (e) { errs[which] = e.message || '報價暫時抓不到'; }
    busy[which] = false;
    for (const v of subs.values()) { try { v.cb(which); } catch (e) { console.error(e); } }
  }
  function tick() { run('tw'); run('us'); }
  /** 馬上更新一次（新加的股票、下拉重新整理）。 */
  function kick(force) {
    if (force) { last.tw = 0; last.us = 0; }
    const cs = all();
    if (cs.some(c => U.isTw(c) && !D.Q[c])) last.tw = 0;
    if (cs.some(c => !U.isTw(c) && !D.Q[c])) last.us = 0;
    tick();
  }
  function start() { if (!timer) timer = setInterval(tick, 1000); }
  window.appPause = () => { paused = true; };
  window.appResume = () => { paused = false; kick(); };
  document.addEventListener('visibilitychange', () => { paused = document.visibilityState !== 'visible'; if (!paused) kick(); });
  window.onBackgroundQuotes = () => { for (const v of subs.values()) { try { v.cb('bg'); } catch (e) { /* 下次再畫 */ } } };
  /** 狀態列：「台股盤中・每 5 秒更新」之類。 */
  function line(codes) {
    const hasTw = codes.some(U.isTw), hasUs = codes.some(c => !U.isTw(c));
    const out = [];
    if (hasTw) {
      const o = U.twOpen();
      const t = codes.filter(U.isTw).map(c => D.Q[c]).filter(Boolean).sort((a, b) => b.t - a.t)[0];
      out.push(`<span class="dot ${o ? 'live' : ''}"></span>台股${o ? `盤中・每 ${U.S.settings.twEvery || 5} 秒` : '收盤'}${t && t.time ? '・' + t.time.slice(0, 5) : ''}`);
    }
    if (hasUs) {
      const o = U.usOpen();
      out.push(`<span class="dot ${o ? 'live' : ''}"></span>美股${o ? (D.hasFinnhub() && U.S.settings.usRealtime ? '盤中・即時' : '盤中・免費報價可能延遲') : '收盤'}`);
    }
    const e = errs.tw || errs.us;
    return out.join('　') + (e ? `<span style="color:var(--red)">　${U.esc(e)}</span>` : '');
  }
  return { want, stop, kick, start, line, errs, last };
})();
