// 只在電腦上的瀏覽器測試用：手機上有 window.YB（Java），這個檔案什麼都不做。
(function () {
  if (window.YB) return;
  window.MOCK = true;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const items = [];
  let id = 1000;
  const now = Date.now();
  // 假相簿：2021～今年，每月幾十到幾百張，有些天特別多（出遊），每天有幾組連拍
  for (let t = now - 5 * 365 * 864e5; t < now; t += 864e5) {
    const d = new Date(t);
    const busy = rnd() < 0.08 ? 25 + Math.floor(rnd() * 40) : rnd() < 0.45 ? Math.floor(rnd() * 6) : 0;
    for (let i = 0; i < busy; i++) {
      const tt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 8 + Math.floor(rnd() * 14), Math.floor(rnd() * 60)).getTime() + i * (rnd() < 0.3 ? 900 : 60000);
      if (tt > now) continue;
      const v = rnd() < 0.06;
      const port = rnd() < 0.7;
      const kind = v ? (rnd() < 0.1 ? 2 : 0) : (rnd() < 0.06 ? 1 : 0);
      items.push([(v ? 'v' : 'i') + (id++), tt, Math.floor((v ? 20e6 : 2.5e6) * (0.4 + rnd())), port ? 3000 : 4000, port ? 4000 : 3000, v ? 5 + Math.floor(rnd() * (rnd() < 0.2 ? 200 : 50)) : 0, rnd() < 0.03 ? 1 : 0, kind]);
    }
  }
  items.sort((a, b) => b[1] - a[1]);
  const trash = [];
  const later = (cb, v, ms) => setTimeout(() => window.__cb(cb, v), ms || 60);
  window.YB = {
    ver: () => '1.0（電腦測試）', sdk: () => 35,
    perm: () => 'full', askPerm: cb => later(cb, 'full'), openAppSettings() {},
    index: cb => later(cb, { ok: true, items: items.slice() }, 150),
    trashed: cb => later(cb, { ok: true, items: trash.map(r => r.concat(Math.floor(now / 1000) + 20 * 86400)) }),
    similar(json, cb) {
      const list = JSON.parse(json).filter(r => r[0][0] === 'i').sort((a, b) => a[1] - b[1]);
      const groups = []; let cur = [];
      list.forEach((r, i) => {
        if (cur.length && r[1] - cur[cur.length - 1][1] > 2000) { if (cur.length > 1) groups.push(cur.map(x => x[0])); cur = []; }
        cur.push(r);
        if (i === list.length - 1 && cur.length > 1) groups.push(cur.map(x => x[0]));
      });
      let n = 0; const tick = setInterval(() => { n += 40; window.onSimProgress && window.onSimProgress(Math.min(n, list.length), list.length); if (n >= list.length) { clearInterval(tick); window.__cb(cb, { groups }); } }, 30);
    },
    trash(json, cb) { const ks = JSON.parse(json); ks.forEach(k => { const i = items.findIndex(r => r[0] === k); if (i >= 0) trash.push(items.splice(i, 1)[0]); }); later(cb, { ok: true }, 300); },
    restore(json, cb) { const ks = JSON.parse(json); ks.forEach(k => { const i = trash.findIndex(r => r[0] === k); if (i >= 0) items.push(trash.splice(i, 1)[0]); }); items.sort((a, b) => b[1] - a[1]); later(cb, { ok: true }); },
    deleteForever(json, cb) { const ks = JSON.parse(json); ks.forEach(k => { const i = trash.findIndex(r => r[0] === k); if (i >= 0) trash.splice(i, 1); }); later(cb, { ok: true }); },
    play() { window.toast('（電腦測試）播放影片'); }, openOutside() { window.toast('（電腦測試）用相簿打開'); },
    shareImage: (b, n, cb) => { window.__lastCard = b; later(cb, true); }, saveImage: (b, n, cb) => { window.__lastCard = b; later(cb, true); },
    shake() {}, haptic() {}, bars() {},
    reminder: () => JSON.stringify(window.__rem || { on: false, h: 21, m: 0 }),
    setReminder(on, h, m, msg) { window.__rem = { on, h, m, msg }; },
    notif: () => 'granted', askNotif: cb => later(cb, 'granted'), widget() {}
  };
  // 電腦上沒有真的照片：用顏色方塊代替
  window.mockImg = function (k) {
    let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},55%,62%)"/><stop offset="1" stop-color="hsl(${(h + 50) % 360},50%,40%)"/></linearGradient></defs><rect width="60" height="60" fill="url(#g)"/><circle cx="44" cy="16" r="6" fill="rgba(255,255,255,.7)"/><path d="M0 60 L20 34 L32 48 L40 40 L60 60Z" fill="rgba(0,0,0,.25)"/></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  };
})();
