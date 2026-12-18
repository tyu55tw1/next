/* v2.1：第 12 項 每站出發提醒、第 26 項 照片變旅遊日記
 * 出發提醒：出發前 15 分鐘的一般通知（Android 的 AlarmManager 非精準排程，可能晚幾分鐘），
 *   另外每一站都可以「加到手機時鐘」（系統時鐘 App 建鬧鐘）。
 * 旅遊日記：用系統的照片挑選器選照片（不需要相簿權限），照片縮小後只存在這支手機。 */
(function () {
  const AB = () => window.AndroidBridge;
  const has = f => !!(AB() && typeof AB()[f] === "function");
  const BEFORE = 15;   // 提早幾分鐘

  /* ---------- 時間 ---------- */
  function tzOf(T) { const c = typeof ctryOf === "function" ? ctryOf(T) : null; return c && c.tz || "Asia/Taipei"; }
  function zonedMs(iso, min, tz) {   // 行程當地的「某天 幾分」→ 毫秒
    const [y, mo, d] = iso.split("-").map(Number);
    const guess = Date.UTC(y, mo - 1, d, 0, 0) + min * 60000;
    try {
      const p = {}; new Intl.DateTimeFormat("en-US", {timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"})
        .formatToParts(new Date(guess)).forEach(x => p[x.type] = x.value);
      const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
      return guess - (asUtc - guess);
    } catch (e) { return guess - 8 * 3600000; }
  }
  function departs(T, di) {   // 這天每一站：幾點出發去那站
    const d = T.days[di]; if (!d || !d.stops.length) return [];
    let tm; try { tm = dayTimes(T, di); } catch (e) { return []; }
    return d.stops.map((s, i) => ({i, s, go: tm.list[i].go, skip: !!(s.fl && s.fl.dir === "out")})).filter(x => !x.skip);
  }

  /* ---------- 出發提醒：把所有開著的行程算成一張清單交給 App ---------- */
  function alertList() {
    const out = [], now = Date.now(), until = now + 62 * 864e5;
    (typeof getTrips === "function" ? getTrips() : []).forEach(T0 => {
      const T = S.trip && S.trip.id === T0.id ? S.trip : T0;
      if (!T.alert || !T.date) return;
      const tz = tzOf(T);
      T.days.forEach((d, di) => departs(T, di).forEach(x => {
        const at = zonedMs(addDays(T.date, di), x.go - BEFORE, tz);
        if (at < now || at > until) return;
        out.push({at, trip: T.id, title: `🧳 ${BEFORE} 分鐘後出發：${x.s.name}`.slice(0, 80),
          text: `${hhmm(x.go)} 出發去第 ${x.i + 1} 站「${x.s.name}」（${T.title || "行程"}・第 ${di + 1} 天）`.slice(0, 160)});
      }));
    });
    return out.sort((a, b) => a.at - b.at).slice(0, 300);
  }
  let syncT = 0;
  function syncAlerts(now) {
    if (!has("setAlerts")) return;
    clearTimeout(syncT);
    const run = () => { try { AB().setAlerts(JSON.stringify(alertList())); } catch (e) { } };
    if (now) run(); else syncT = setTimeout(run, 1200);
  }
  window.syncAlerts = syncAlerts;
  if (typeof persist === "function") {   // 行程一改（時間、順序、班表）就重排提醒
    const p0 = persist;
    persist = function (T, quiet) { const r = p0.apply(this, arguments); syncAlerts(); return r; };
  }
  function alertState() { try { return JSON.parse(AB().alertState()); } catch (e) { return {}; } }

  function clockAt(T, di, x) {   // 加到手機時鐘：出發前 15 分鐘
    const m = ((x.go - BEFORE) % 1440 + 1440) % 1440;
    return {h: Math.floor(m / 60), m: m % 60, label: `🧳 出發去 ${x.s.name}`.slice(0, 60)};
  }
  function addClock(T, di, i) {
    const x = departs(T, di).find(y => y.i === i); if (!x) return;
    const c = clockAt(T, di, x);
    if (!has("setAlarm")) { toast("要在手機 App 裡才能加到時鐘"); return; }
    if (!AB().setAlarm(c.h, c.m, c.label)) toast("這支手機找不到時鐘 App");
  }
  window.goClockItem = function (di, i) {   // 每站「⋯」選單多一個
    const T = S.trip, x = T && departs(T, di).find(y => y.i === i);
    if (!x || !has("setAlarm")) return [];
    const c = clockAt(T, di, x);
    return [{t: `加到手機時鐘（${pad(c.h)}:${pad(c.m)}）`, ico: "⏰", fn: () => addClock(T, di, i)}];
  };

  function alertSheet(di) {
    const T = S.trip; if (!T) return;
    if (di == null) di = Math.max(0, Math.min(T.days.length - 1, S.day || 0));
    const st = has("alertState") ? alertState() : null;
    const list = departs(T, di);
    let h = `<div class="tg-row"><div class="grow"><b>出發前 ${BEFORE} 分鐘提醒</b><p class="hint" style="margin:2px 0 0">每一站要出發前跳通知，手機省電時可能晚幾分鐘。</p></div>
      <button class="tg-sw ${T.alert ? "on" : ""}" data-act="tg-alert" role="switch" aria-checked="${!!T.alert}" aria-label="出發提醒"><i></i></button></div>`;
    if (!T.date) h += `<div class="warnbox">這趟還沒有出發日期，選好日期提醒才知道哪天發。<button class="btn line small" data-act="set-date">選日期</button></div>`;
    if (T.alert && st && st.notify === false) h += `<div class="warnbox">通知目前被關掉了，提醒不會出現。<button class="btn line small" data-act="tg-notify">打開通知</button></div>`;
    if (!has("setAlerts")) h += `<p class="hint">提醒要在手機 App 裡才能用。</p>`;
    h += `<h4 class="tg-h">⏰ 加到手機時鐘</h4><p class="hint">怕通知沒看到，可以在手機時鐘 App 設鬧鐘（出發前 ${BEFORE} 分鐘響）。時鐘會設在最近的那個時間，所以建議出發當天或前一天晚上再按。</p>`;
    if (T.days.length > 1) h += `<div class="tg-days">${T.days.map((d, k) => `<button class="${k === di ? "on" : ""}" data-act="tg-aday" data-v="${k}">第${k + 1}天</button>`).join("")}</div>`;
    h += list.length ? list.map(x => { const c = clockAt(T, di, x); return `<div class="tg-stop"><div class="grow"><b>${esc(x.s.name)}</b><small>${hhmm(x.go)} 出發去第 ${x.i + 1} 站</small></div>
      <button class="btn line small" data-act="tg-clock" data-d="${di}" data-i="${x.i}" ${has("setAlarm") ? "" : "disabled"}>⏰ ${pad(c.h)}:${pad(c.m)}</button></div>`; }).join("")
      : `<p class="hint">這天還沒有站。</p>`;
    sheetOpen("🔔 出發提醒", h);
  }

  /* ---------- 旅遊日記 ---------- */
  function diaryOf(T) { const k = T.diary = T.diary || {}; k.ph = k.ph || []; k.txt = k.txt || {}; return k; }
  const IMG = {};
  function imgOf(id) { if (IMG[id] == null && has("photo")) IMG[id] = AB().photo(id) || ""; return IMG[id] || ""; }
  function dayOfPhoto(T, t) {   // 照片拍攝時間 → 第幾天、哪一站附近
    if (!t || !T.date) return null;
    const [ds, tm] = t.split(" "), di = Math.round((new Date(ds + "T00:00:00") - new Date(T.date + "T00:00:00")) / 864e5);
    if (!(di >= 0 && di < T.days.length)) return null;
    const m = toMin(tm); let si = null;
    try {
      const L = dayTimes(T, di).list; let best = 1e9;
      L.forEach((x, i) => { const dd = m < x.arr ? x.arr - m : m > x.dep ? m - x.dep : 0; if (dd < best) { best = dd; si = i; } });
    } catch (e) { }
    return {di, si};
  }
  let pickDay = 0;
  window.onPhotosBusy = n => toast(`正在整理 ${n} 張照片…`);
  window.onPhotos = function (id, json) {
    const T = S.trip; if (!T || id !== T.id) return;
    let arr = []; try { arr = JSON.parse(json); } catch (e) { }
    if (!arr.length) return;
    const k = diaryOf(T); let off = 0;
    arr.forEach(p => {
      const w = dayOfPhoto(T, p.t);
      if (!w) off++;
      k.ph.push({id: p.id, t: p.t || "", w: p.w, h: p.h, di: w ? w.di : pickDay, si: w ? w.si : null, cap: ""});
    });
    k.ph.sort((a, b) => a.di - b.di || (a.t || "~").localeCompare(b.t || "~"));
    persist(T, true);
    toast(`加了 ${arr.length} 張${off ? `，${off} 張看不出拍攝日期，放在第 ${pickDay + 1} 天` : "，照拍攝時間排好了"}`);
    diarySheet(pickDay);
  };
  function autoText(T, di) {   // 不用 AI：照行程和照片說明寫一段草稿
    const d = T.days[di], k = diaryOf(T); let tm = null; try { tm = dayTimes(T, di); } catch (e) { }
    const stops = d.stops.filter(s => !s.fl);
    if (!stops.length) return "";
    const caps = k.ph.filter(p => p.di === di && p.cap).map(p => p.cap);
    const first = d.stops.indexOf(stops[0]);
    let t = `${tm ? hhmm(tm.list[first].go) + " " : ""}出門，先到了${stops[0].name}`;
    if (stops.length > 2) t += `，接著去${stops.slice(1, -1).map(s => s.name).join("、")}`;
    if (stops.length > 1) t += `，最後在${stops[stops.length - 1].name}結束這一天`;
    t += "。";
    if (caps.length) t += caps.slice(0, 4).join("；") + "。";
    const L = typeof lodgeFor === "function" ? lodgeFor(T, di) : null;
    if (L) t += `晚上住${L.area}。`;
    return t;
  }
  function diarySheet(di) {
    const T = S.trip; if (!T) return;
    const k = diaryOf(T);
    if (di == null) di = Math.max(0, Math.min(T.days.length - 1, S.day || 0));
    pickDay = di;
    const ph = k.ph.filter(p => p.di === di), d = T.days[di];
    let h = "";
    if (T.days.length > 1) h += `<div class="tg-days">${T.days.map((x, j) => `<button class="${j === di ? "on" : ""}" data-act="tg-dday" data-v="${j}">第${j + 1}天${k.ph.some(p => p.di === j) ? " 📷" : ""}</button>`).join("")}</div>`;
    h += `<h4 class="tg-h">第 ${di + 1} 天${T.date ? "・" + esc(dateLabel(addDays(T.date, di))) : ""}${d.title ? "・" + esc(d.title) : ""}</h4>`;
    h += `<div class="tg-grid">${ph.map(p => `<button class="tg-ph" data-act="tg-ph" data-id="${esc(p.id)}" aria-label="照片"><img alt="" src="${imgOf(p.id)}">${p.cap ? `<span>${esc(p.cap)}</span>` : ""}</button>`).join("")}
      <button class="tg-add" data-act="tg-pick" ${has("pickPhotos") ? "" : "disabled"}>＋<small>加照片</small></button></div>`;
    if (!has("pickPhotos")) h += `<p class="hint">加照片要在手機 App 裡用。</p>`;
    else if (!ph.length) h += `<p class="hint">選這趟拍的照片，會照拍攝時間排到每一天、每一站。照片縮小後只存在這支手機，不會上傳。</p>`;
    h += `<textarea class="inp note tg-txt" id="tg-txt" maxlength="3000" placeholder="今天的日記…">${esc(k.txt[di] || "")}</textarea>
      <div class="acts"><button class="btn line small" data-act="tg-auto">✍️ 照行程寫草稿</button><button class="btn main small" data-act="tg-share" ${k.ph.length || Object.values(k.txt).some(Boolean) ? "" : "disabled"}>分享成一張圖</button></div>`;
    sheetOpen("📔 旅遊日記", h, box => {
      const ta = box.querySelector("#tg-txt");
      ta.addEventListener("input", () => { k.txt[di] = ta.value; persist(T, true); });
    });
  }
  function photoSheet(id) {
    const T = S.trip, k = diaryOf(T), p = k.ph.find(x => x.id === id); if (!p) return;
    const back = p.di;
    let h = `<img class="tg-big" alt="" src="${imgOf(id)}">${p.t ? `<p class="hint">拍攝：${esc(p.t)}</p>` : ""}
      <input class="inp" id="tg-cap" maxlength="60" placeholder="一句話說明（會寫進日記草稿）" value="${esc(p.cap || "")}">`;
    if (T.days.length > 1) h += `<p class="hint">放在哪一天</p><div class="tg-days">${T.days.map((x, j) => `<button class="${j === p.di ? "on" : ""}" data-act="tg-pday" data-id="${esc(id)}" data-v="${j}">第${j + 1}天</button>`).join("")}</div>`;
    h += `<div class="acts"><button class="btn main small" data-act="tg-capok" data-id="${esc(id)}">好</button><button class="btn danger small" data-act="tg-pdel" data-id="${esc(id)}">刪除這張</button></div>`;
    sheetOpen("照片", h);
    photoSheet.back = back;
  }
  function loadImg(src) { return new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; }); }
  function wrap(ctx, text, x, y, w, lh, maxLines) {
    let line = "", n = 0;
    for (const ch of text.replace(/\n/g, " ")) {
      if (ctx.measureText(line + ch).width > w) { ctx.fillText(line, x, y + n * lh); n++; line = ch; if (n >= maxLines) return n; } else line += ch;
    }
    if (line) { ctx.fillText(line, x, y + n * lh); n++; }
    return n;
  }
  async function shareDiary() {
    const T = S.trip, k = diaryOf(T), W = 1080, P = 56;
    toast("正在做日記圖…");
    const days = T.days.map((d, di) => ({di, ph: k.ph.filter(p => p.di === di).slice(0, 4), txt: (k.txt[di] || "").trim()})).filter(x => x.ph.length || x.txt);
    if (!days.length) return;
    const imgs = {};
    for (const x of days) for (const p of x.ph) imgs[p.id] = await loadImg(imgOf(p.id));
    const c = document.createElement("canvas"), ctx = c.getContext("2d");
    const font = (sz, b) => `${b ? "600 " : ""}${sz}px -apple-system, "Noto Sans TC", "PingFang TC", sans-serif`;
    // 先量高度
    const cell = (W - P * 2 - 16) / 2;
    ctx.font = font(34);
    const lines = x => { let n = 0, line = ""; for (const ch of x.txt.replace(/\n/g, " ")) { if (ctx.measureText(line + ch).width > W - P * 2) { n++; line = ch; } else line += ch; } return Math.min(14, n + (line ? 1 : 0)); };
    let H = P + 120;
    days.forEach(x => { H += 70 + lines(x) * 50 + (x.ph.length ? Math.ceil(x.ph.length / 2) * (cell + 16) : 0) + 40; });
    H += 60;
    c.width = W; c.height = Math.min(H, 16000);
    ctx.fillStyle = "#FBF8F3"; ctx.fillRect(0, 0, W, c.height);
    ctx.fillStyle = "#1C1C1E"; ctx.font = font(56, 1); ctx.fillText(`📔 ${T.title || "旅遊日記"}`.slice(0, 22), P, P + 56);
    ctx.fillStyle = "#6E6E73"; ctx.font = font(30); ctx.fillText(`${T.date ? dateLabel(T.date) + " 出發・" : ""}${T.days.length} 天`, P, P + 104);
    let y = P + 170;
    for (const x of days) {
      ctx.fillStyle = "#007AFF"; ctx.font = font(38, 1); ctx.fillText(`第 ${x.di + 1} 天${T.days[x.di].title ? "・" + T.days[x.di].title : ""}`.slice(0, 26), P, y); y += 30;
      if (x.txt) { ctx.fillStyle = "#1C1C1E"; ctx.font = font(34); y += 20; y += wrap(ctx, x.txt, P, y + 20, W - P * 2, 50, 14) * 50; }
      y += 10;
      x.ph.forEach((p, j) => {
        const im = imgs[p.id]; if (!im) return;
        const cx = P + (j % 2) * (cell + 16), cy = y + Math.floor(j / 2) * (cell + 16);
        const s = Math.max(cell / im.width, cell / im.height), sw = cell / s, sh = cell / s;
        ctx.save(); ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(cx, cy, cell, cell, 24); else ctx.rect(cx, cy, cell, cell); ctx.clip();
        ctx.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, cx, cy, cell, cell); ctx.restore();
      });
      y += (x.ph.length ? Math.ceil(x.ph.length / 2) * (cell + 16) : 0) + 50;
      if (y > c.height - 100) break;
    }
    ctx.fillStyle = "#AEAEB2"; ctx.font = font(26); ctx.fillText("用 行程規劃 App 做的旅遊日記", P, c.height - 30);
    const url = c.toDataURL("image/jpeg", 0.86);
    if (has("shareImage") && AB().shareImage(url.split(",")[1], T.title || "旅遊日記")) return;
    const a = document.createElement("a"); a.href = url; a.download = "旅遊日記.jpg"; a.click();
  }
  function cleanPhotos() {   // 刪掉已經沒有行程用到的照片檔
    if (!has("photoIds") || !has("delPhoto")) return;
    let ids = []; try { ids = JSON.parse(AB().photoIds()); } catch (e) { return; }
    const used = new Set(); getTrips().forEach(T => (T.diary && T.diary.ph || []).forEach(p => used.add(p.id)));
    if (S.trip && S.trip.diary) S.trip.diary.ph.forEach(p => used.add(p.id));
    ids.filter(id => !used.has(id)).forEach(id => AB().delPhoto(id));
  }

  /* ---------- 「旅途中」多兩格 ---------- */
  window.goExtraTiles = function (T) {
    const n = diaryOf(T).ph.length;
    return `<button class="ktile" data-act="tg-alerts"><span class="ke">🔔</span><b>出發提醒</b><small>${T.alert ? `出發前 ${BEFORE} 分鐘・開著` : "每站出發前提醒你"}</small></button>
      <button class="ktile" data-act="tg-diary"><span class="ke">📔</span><b>旅遊日記</b><small>${n ? `${n} 張照片` : "照片排成每天的日記"}</small></button>`;
  };

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const a = b.dataset.act; if (!a.startsWith("tg-")) return;
    const T = S.trip; if (!T) return;
    const k = diaryOf(T);
    switch (a) {
      case "tg-alerts": alertSheet(); break;
      case "tg-alert": T.alert = !T.alert; persist(T, true); syncAlerts(true);
        if (T.alert && has("alertState") && alertState().notify === false && has("askNotify")) AB().askNotify();
        alertSheet(); if (S.tab === "go") renderTrip(); toast(T.alert ? `每站出發前 ${BEFORE} 分鐘提醒你` : "出發提醒關掉了"); break;
      case "tg-notify": if (has("askNotify")) AB().askNotify(); break;
      case "tg-aday": alertSheet(+b.dataset.v); break;
      case "tg-clock": addClock(T, +b.dataset.d, +b.dataset.i); break;
      case "tg-diary": diarySheet(); break;
      case "tg-dday": diarySheet(+b.dataset.v); break;
      case "tg-pick": if (has("pickPhotos")) AB().pickPhotos(T.id); break;
      case "tg-ph": photoSheet(b.dataset.id); break;
      case "tg-pday": { const p = k.ph.find(x => x.id === b.dataset.id); if (p) { p.di = +b.dataset.v; p.si = null; persist(T, true); photoSheet(p.id); } break; }
      case "tg-capok": { const p = k.ph.find(x => x.id === b.dataset.id), v = document.getElementById("tg-cap"); if (p && v) { p.cap = v.value.trim().slice(0, 60); persist(T, true); } diarySheet(p ? p.di : photoSheet.back); break; }
      case "tg-pdel": { const p = k.ph.find(x => x.id === b.dataset.id); if (!p) break; k.ph = k.ph.filter(x => x !== p); if (has("delPhoto")) AB().delPhoto(p.id); delete IMG[p.id]; persist(T, true); diarySheet(p.di); toast("刪掉了"); break; }
      case "tg-auto": { const ta = document.getElementById("tg-txt"), t = autoText(T, pickDay); if (!t) { toast("這天還沒有站"); break; }
        ta.value = ta.value.trim() ? ta.value.trim() + "\n" + t : t; k.txt[pickDay] = ta.value; persist(T, true); break; }
      case "tg-share": shareDiary(); break;
    }
  });

  /* ---------- 點通知打開那趟行程的「旅途中」 ---------- */
  window.appOpen = function (p) {
    const m = /^go:(.+)$/.exec(p || ""); if (!m) return;
    const t = getTrips().find(x => x.id === m[1]); if (!t) return;
    if (!(S.trip && S.trip.id === t.id)) { S.trip = t; S.day = 0; S.sel = null; S.undo = null; S.live = null; }
    S.tab = "go";
    if (S.view !== "trip") { go("trip"); if (typeof setMapH === "function") setMapH(0.42); } else renderTrip();
  };
  window.appResume = function () { if ($("#sheet").classList.contains("on") && $("#sh-title").textContent.includes("出發提醒")) alertSheet(); };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) syncAlerts(); });
  setTimeout(() => {
    syncAlerts(true); cleanPhotos();
    try { const p = has("takeOpen") && AB().takeOpen(); if (p) window.appOpen(p); } catch (e) { }
  }, 400);
})();
