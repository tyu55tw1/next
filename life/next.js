/* 生活助手新版（tw.tyu55.lifenext）新加的東西，載在 phone.js、app.js、money.js、fun.js 後面。
   - 備援資料來源（天氣 Open-Meteo、彩券官方、台南路上垃圾車）：NEXT_FB
   - 手機上做：大頭照裁切、發票 QR（jsQR）、拍照比價（Gemini）、AI 下注顧問解說（Gemini）
   - 提醒（帶傘、繳費、垃圾車、停水停電、發票、樂透、早上摘要、每週備份）：App 外殼到時間開 runner.html → runDue()
   - 備份還原（含電腦版 state.json、舊版匯出的記帳文字）、Excel 匯出、講話記帳、記帳圖表、分頁重點、主畫面小工具 */
"use strict";
(() => {
  const B = () => window.LifeBridge;
  const RUNNER = !!(B() && B().isRunner && B().isRunner());
  const {store, esc} = UI;
  const PH = window.PHONE, H = PH.H, {http, getJson, cached, PhoneError} = PH;
  const META = () => window.LIFE_META || {};
  const z2 = n => String(n).padStart(2, "0");
  const fmt = n => Math.round(+n || 0).toLocaleString("en-US");
  // 台灣時間：tw().y/m/d/h/mi/wd/iso；twMs(年,月,日,時,分) → 毫秒
  const tw = (ms = Date.now()) => { const t = new Date(ms + 8 * 3600e3); return {y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), wd: t.getUTCDay(), iso: t.toISOString().slice(0, 10), hm: `${z2(t.getUTCHours())}:${z2(t.getUTCMinutes())}`}; };
  const twMs = (y, m, d, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi) - 8 * 3600e3;
  const hmMs = (day, hm) => { const [h, mi] = String(hm || "00:00").split(":").map(Number); return twMs(day.y, day.m, day.d, h || 0, mi || 0); };
  const addDay = (t, n) => tw(twMs(t.y, t.m, t.d, 12) + n * 86400e3);

  // ── 外殼回呼：存檔、開檔、選資料夾、講話 ──
  let seq = 0;
  const waits = {};
  function shell(start, ms = 600000) {
    const id = "n" + (++seq);
    return new Promise(res => {
      const t = setTimeout(() => { delete waits[id]; res(null); }, ms);
      waits[id] = (...a) => { clearTimeout(t); delete waits[id]; res(a); };
      start(id);
    });
  }
  const back = (id, ...a) => { if (waits[id]) waits[id](...a); };
  window.onSaved = back; window.onOpened = back; window.onFolder = back; window.onVoice = back; window.onCloud = back;
  const b64utf8 = s => { const u = new TextEncoder().encode(s); let o = ""; for (let i = 0; i < u.length; i += 0x8000) o += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(o); };
  const b64bytes = u => { let o = ""; for (let i = 0; i < u.length; i += 0x8000) o += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(o); };
  const utf8b64 = b => new TextDecoder().decode(Uint8Array.from(atob(b), c => c.charCodeAt(0)));
  async function saveFile(name, mime, b64) {
    if (!(B() && B().saveFile)) { UI.toast("要在 App 裡才能存檔"); return false; }
    const r = await shell(id => B().saveFile(id, name, mime, b64));
    return !!(r && r[0]);
  }

  // 網頁裡的「下載」連結（大頭照、其他 data: 網址）→ 改成存檔
  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a[download]");
    if (!a || !B() || !B().saveFile) return;
    const href = a.getAttribute("href") || "", m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(href);
    if (!m) return;
    e.preventDefault();
    const b64 = m[2] ? m[3] : b64utf8(decodeURIComponent(m[3]));
    saveFile(a.getAttribute("download") || "檔案", m[1], b64).then(ok => UI.toast(ok ? "存好了" : "沒有存"));
  }, true);

  // ════════════════════════════════════════════════════════════════════
  //  備援資料來源
  // ════════════════════════════════════════════════════════════════════
  // ── 天氣：氣象署、wttr.in 都查不到 → Open-Meteo ──
  const WMO = {0: "晴朗", 1: "大致晴朗", 2: "局部多雲", 3: "陰天", 45: "有霧", 48: "有霧", 51: "毛毛雨", 53: "毛毛雨", 55: "毛毛雨", 56: "凍毛毛雨", 57: "凍毛毛雨",
    61: "小雨", 63: "中雨", 65: "大雨", 66: "凍雨", 67: "凍雨", 71: "小雪", 73: "中雪", 75: "大雪", 77: "冰霰", 80: "小陣雨", 81: "陣雨", 82: "大陣雨",
    85: "陣雪", 86: "陣雪", 95: "雷雨", 96: "雷雨", 99: "雷雨"};
  const wmoIcon = c => (c >= 95 ? "⛈️" : c >= 71 && c <= 86 && !(c >= 80 && c <= 82) ? "❄️" : c >= 51 ? "🌧️" : c >= 45 ? "🌫️" : c === 0 ? "☀️" : c <= 2 ? "⛅" : "☁️");
  function advice(feel, rain, uv) {
    let s = feel >= 30 ? "🔥 非常炎熱!穿短袖短褲,多喝水、注意防曬與中暑。" : feel >= 25 ? "😎 天氣偏熱,建議透氣的短袖或薄衫。" :
      feel >= 20 ? "😊 舒適宜人,短袖搭配薄外套即可。" : feel >= 15 ? "🍃 有點涼意,建議長袖、帽T或夾克。" :
      feel >= 10 ? "🧥 天氣寒冷,請穿厚外套或毛衣,注意保暖。" : "🥶 極冷!羽絨衣、圍巾、手套全副武裝。";
    if (rain >= 40) s += "\n☔ 降雨機率偏高,出門記得帶傘。";
    if (uv >= 6) s += "\n🧴 紫外線強,外出請擦防曬、戴帽子。";
    return s;
  }
  async function placeXY(en) {
    const zh = (META().area_zh || {})[en] || en, xy = META().county_xy || {};
    const k = Object.keys(xy).find(c => c.replace(/臺/g, "台").startsWith(zh.replace(/臺/g, "台")));
    if (k) return {lat: xy[k][0], lon: xy[k][1], name: zh};
    const g = await cached("geo:" + en, 30 * 86400, () => getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(en)}&count=1&language=zh`, {timeout: 15000}), {persist: true});
    const r = (g.results || [])[0];
    if (!r) throw new PhoneError("找不到這個城市");
    return {lat: r.latitude, lon: r.longitude, name: zh};
  }
  async function omWeather(q) {
    const p = await placeXY(((q.q || "Taipei") + "").trim() || "Taipei");
    const j = await cached(`om:${p.lat},${p.lon}`, 600, () => getJson(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}` +
      "&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,uv_index" +
      "&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max" +
      "&timezone=Asia%2FTaipei&forecast_days=3", {timeout: 20000}));
    const c = j.current || {}, dl = j.daily || {}, hr = j.hourly || {};
    const days = (dl.time || []).map((t, i) => {
      const dt = new Date(t + "T00:00:00Z"), code = (dl.weather_code || [])[i], desc = WMO[code] || "";
      return {label: `${dt.getUTCMonth() + 1}/${dt.getUTCDate()} (${"日一二三四五六"[dt.getUTCDay()]})`, hi: Math.round((dl.temperature_2m_max || [])[i]), lo: Math.round((dl.temperature_2m_min || [])[i]),
        rain: Math.round((dl.precipitation_probability_max || [])[i] || 0), desc, icon: wmoIcon(code)};
    });
    const nowIso = (c.time || "").slice(0, 13), i0 = Math.max(0, (hr.time || []).findIndex(t => t.slice(0, 13) >= nowIso)), hours = [];
    for (let i = i0; i < (hr.time || []).length && hours.length < 9; i += 3) {
      const code = hr.weather_code[i], d = WMO[code] || "";
      hours.push({t: hours.length ? `${hr.time[i].slice(11, 13)}時` : "現在", day: hr.time[i].slice(0, 10) !== nowIso.slice(0, 10), temp: Math.round(hr.temperature_2m[i]), rain: Math.round(hr.precipitation_probability[i] || 0), desc: d, icon: wmoIcon(code)});
    }
    const desc = WMO[c.weather_code] || "", feel = Math.round(c.apparent_temperature), rain = days.length ? days[0].rain : 0, uv = Math.round(c.uv_index ?? (dl.uv_index_max || [0])[0] ?? 0);
    const d = {area: p.name, temp: Math.round(c.temperature_2m), feel, humid: Math.round(c.relative_humidity_2m), wind: Math.round(c.wind_speed_10m), uv: String(uv), vis: "-",
      desc, icon: wmoIcon(c.weather_code), rain, days, hours, src: "Open-Meteo（備援）"};
    d.advice = advice(feel, rain, uv);
    if (j.stale) d.stale = true;
    return d;
  }

  // ── 彩券：pilio 抓不到 → 台灣彩券官方 ──
  const TL = "https://api.taiwanlottery.com/TLCAPIWeB/Lottery/";
  const TL_EP = {"大樂透": ["Lotto649Result", "lotto649Res"], "威力彩": ["SuperLotto638Result", "superLotto638Res"], "今彩539": ["Daily539Result", "daily539Res"]};
  const ymOf = t => `${t.y}-${z2(t.m)}`;
  function findArrays(o, out = [], depth = 0) {
    if (!o || typeof o !== "object" || depth > 5) return out;
    if (Array.isArray(o)) { if (o.length && typeof o[0] === "object") out.push(o); o.forEach(x => findArrays(x, out, depth + 1)); }
    else Object.values(o).forEach(v => findArrays(v, out, depth + 1));
    return out;
  }
  async function tlLotto(kind) {
    const ep = TL_EP[kind], t = tw(), p = tw(Date.now() - 32 * 86400e3);
    const j = await getJson(`${TL}${ep[0]}?period&month=${ymOf(p)}&endMonth=${ymOf(t)}&pageNum=1&pageSize=50`, {timeout: 20000});
    const arr = ((j.content || {})[ep[1]]) || findArrays(j).find(a => a[0] && (a[0].drawNumberSize || a[0].drawNumberAppear)) || [];
    const n = kind === "今彩539" ? 5 : 7;
    return arr.map(x => {
      const nums = (x.drawNumberSize || x.drawNumberAppear || []).map(v => z2(+v)), dt = String(x.lotteryDate || x.drawDate || "").slice(0, 10).replace(/-/g, "/");
      if (nums.length < n || !/^\d{4}\/\d\d\/\d\d$/.test(dt)) return null;
      return kind === "今彩539" ? {d: dt, nums: nums.slice(0, 5), sp: null} : {d: dt, nums: nums.slice(0, 6), sp: nums[6]};
    }).filter(Boolean).sort((a, b) => (a.d < b.d ? 1 : -1));
  }
  async function tlBingo() {
    const out = [], seen = new Set();
    for (const off of [0, 1]) {
      const t = tw(Date.now() - off * 86400e3);
      let j;
      try { j = await getJson(`${TL}BingoResult?openDate=${t.iso}&pageNum=1&pageSize=200`, {timeout: 20000}); } catch (e) { if (off) break; throw e; }
      for (const a of findArrays(j)) for (const x of a) {
        let id = null, nums = null;
        for (const v of Object.values(x || {})) {
          if (id === null && /^1\d{8}$/.test(String(v))) id = +v;
          const ns = Array.isArray(v) ? v.map(Number) : typeof v === "string" && /\d/.test(v) && /[,\s]/.test(v) ? v.split(/[^\d]+/).filter(Boolean).map(Number) : null;
          if (ns && ns.length >= 20 && ns.every(n => n >= 1 && n <= 80) && !nums) nums = ns.slice(0, 20);
        }
        if (id && nums && !seen.has(id)) { seen.add(id); out.push({id, nums}); }
      }
      if (out.length >= 30) break;
    }
    return out.sort((a, b) => b.id - a.id);
  }

  // ── 台南路上的垃圾車：官方即時資料（格式沒辦法先測，欄位名稱寬鬆比對）──
  function parseTwTime(s) {
    s = String(s || "").trim();
    let m = /^(\d{2,4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})[ T]+(上午|下午)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i.exec(s);
    if (m) {
      let y = +m[1]; if (y < 1911) y += 1911;
      let h = +m[5]; const pm = m[4] === "下午" || /pm/i.test(m[8] || ""), am = m[4] === "上午" || /am/i.test(m[8] || "");
      if (pm && h < 12) h += 12; if (am && h === 12) h = 0;
      return Date.UTC(y, m[2] - 1, +m[3], h, +m[6], +(m[7] || 0));
    }
    m = /^(\d{4})(\d\d)(\d\d)T?(\d\d)(\d\d)(\d\d)?$/.exec(s);
    if (m) return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (/^\d{12,13}$/.test(s)) return +s + 8 * 3600e3;   // 毫秒時間戳記 → 台灣當地
    if (/^\d{10}$/.test(s)) return +s * 1000 + 8 * 3600e3;
    return null;
  }
  function tainanTrucks(j) {
    if (typeof j === "string") { try { j = JSON.parse(j); } catch (e) { return []; } }
    const arrs = findArrays(j), out = [];
    const pick = (o, re) => { for (const [k, v] of Object.entries(o)) if (re.test(k) && v !== null && v !== "") return v; return undefined; };
    for (const a of arrs) for (const x of a) {
      if (!x || typeof x !== "object" || Array.isArray(x)) continue;
      let lat = parseFloat(pick(x, /^(lat|latitude|緯度|gps_?lat|wgs84_?lat|y|wgs84y|posy)$/i)), lon = parseFloat(pick(x, /^(lon|lng|long|longitude|經度|gps_?lon|wgs84_?lon|x|wgs84x|posx)$/i));
      if (!isFinite(lat) || !isFinite(lon)) continue;
      if (lat > 90 && lon < 90) [lat, lon] = [lon, lat];
      if (lat < 21 || lat > 26.5 || lon < 118 || lon > 123) continue;
      const tv = pick(x, /(gps_?time|time|時間|日期|update|date)/i), t = tv === undefined ? Date.now() + 8 * 3600e3 : parseTwTime(tv);
      if (t === null) continue;
      out.push({car: String(pick(x, /(car|車號|plate|vehicle|車牌)/i) || ""), line: String(pick(x, /(line|路線|route|線別)/i) || ""),
        where: String(pick(x, /(location|地點|地址|address|位置|place|站)/i) || ""), lat, lon, t});
    }
    return out;
  }

  // ── 早上摘要：存最後一份，抓不到時用 ──
  const SUMSAVE = "next.sumlast";
  function saveSum(wl, items) {
    const t = tw(), d = store.get(SUMSAVE, {}) || {};
    if (!/暫時抓不到|上次存的/.test(wl)) d.wx = {line: wl, at: `${t.m}/${t.d} ${t.hm}`};
    d.items = (items || []).slice(0, 5).map(x => x[1]); d.at = Date.now();
    store.set(SUMSAVE, d);
  }
  function lastWx(place) {
    const d = (store.get(SUMSAVE, {}) || {}).wx;
    return d ? `${d.line}（現在抓不到，這是 ${d.at} 的資料）` : "";
  }
  function sumFallback() {
    const d = store.get(SUMSAVE, {}) || {}, ctx = store.get("next.ctx", {}) || {}, lines = [];
    if (d.wx) lines.push(`${d.wx.line}（${d.wx.at} 的資料）`);
    const todo = (ctx.todos && ctx.todos.length ? ctx.todos : d.items) || [];
    if (todo.length) { lines.push("上次看到要注意的："); todo.slice(0, 3).forEach((t, i) => lines.push(`${i + 1}. ${t}`)); }
    lines.push("今天的資料暫時抓不到，打開生活助手看最新的");
    return lines.join("\n");
  }
  window.NEXT_FB = {weather: omWeather, lotto: tlLotto, bingo: tlBingo, tainanTrucks, saveSum, lastWx, sumFallback};

  // ════════════════════════════════════════════════════════════════════
  //  手機上做：大頭照、發票 QR、Gemini
  // ════════════════════════════════════════════════════════════════════
  const loadImg = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new PhoneError("讀不到這張照片")); im.src = src; });
  const PHOTO_PX = [[331, 413], [413, 531], [496, 555]];
  H.photo = async (q, b) => {
    b = b || {};
    const im = await loadImg(b.img), [W, Hh] = PHOTO_PX[+b.size] || PHOTO_PX[1];
    const sw = im.naturalWidth, sh = im.naturalHeight, ar = W / Hh;
    let cw = sw, ch = sw / ar;
    if (ch > sh) { ch = sh; cw = sh * ar; }
    const cx = Math.max(0, Math.min(1, +b.cx || .5)), cy = Math.max(0, Math.min(1, b.cy === undefined ? .4 : +b.cy));
    const x0 = Math.max(0, Math.min(sw - cw, cx * sw - cw / 2)), y0 = Math.max(0, Math.min(sh - ch, cy * sh - ch / 2));
    const one = document.createElement("canvas"); one.width = W; one.height = Hh;
    const g = one.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, W, Hh); g.imageSmoothingQuality = "high";
    g.drawImage(im, x0, y0, cw, ch, 0, 0, W, Hh);
    let c = one, info = `${W} × ${Hh} px（300 dpi，${(W / 300 * 2.54).toFixed(1)} × ${(Hh / 300 * 2.54).toFixed(1)} 公分）`;
    if (b.sheet) {   // 4×6 吋相紙（1800×1200），排滿、留裁切線
      const S = document.createElement("canvas"); S.width = 1800; S.height = 1200;
      const s = S.getContext("2d"); s.fillStyle = "#fff"; s.fillRect(0, 0, 1800, 1200);
      const gap = 24, cols = Math.max(1, Math.floor((1800 - gap) / (W + gap))), rows = Math.max(1, Math.floor((1200 - gap) / (Hh + gap)));
      const ox = (1800 - cols * W - (cols - 1) * gap) / 2, oy = (1200 - rows * Hh - (rows - 1) * gap) / 2;
      s.strokeStyle = "#bbb"; s.lineWidth = 1;
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
        const x = ox + k * (W + gap), y = oy + r * (Hh + gap);
        s.drawImage(one, x, y); s.strokeRect(x - .5, y - .5, W + 1, Hh + 1);
      }
      c = S; info = `4×6 吋相紙排 ${cols * rows} 張（每張 ${W} × ${Hh} px），可以直接拿去沖印`;
    }
    const png = String(b.fmt || "").toUpperCase() === "PNG";
    return {img: c.toDataURL(png ? "image/png" : "image/jpeg", .95), info};
  };

  // ── 發票 QR Code：jsQR，左邊那個才有發票號碼 ──
  let qrLib = null;
  const needQR = () => qrLib || (qrLib = new Promise((res, rej) => {
    if (window.jsQR) return res(window.jsQR);
    const s = document.createElement("script"); s.src = "lib/jsQR.js"; s.onload = () => res(window.jsQR); s.onerror = () => rej(new PhoneError("讀 QR Code 的程式載不進來")); document.head.appendChild(s);
  }));
  function parseInvQR(t) {
    const m = /^([A-Z]{2})(\d{8})(\d{3})(\d\d)(\d\d)(\w{4})([0-9A-Fa-f]{8})([0-9A-Fa-f]{8})/.exec(t || "");
    if (!m) return null;
    const y = +m[3] + 1911, parts = t.slice(77).split(":");
    return {track: m[1], number: m[2], date: `${y}-${m[4]}-${m[5]}`, amount: parseInt(m[8], 16) || parseInt(m[7], 16) || 0, item: (parts[5] || "").trim().slice(0, 30)};
  }
  H.inv_scan = async (q, b) => {
    const jsQR = await needQR(), im = await loadImg(b && b.img), found = [];
    const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext("2d", {willReadFrequently: true}); g.drawImage(im, 0, 0);
    const tryArea = (x, y, w, h) => {
      for (let k = 0; k < 4; k++) {
        const d = g.getImageData(x, y, w, h), r = jsQR(d.data, w, h, {inversionAttempts: "attemptBoth"});
        if (!r) return;
        const inv = parseInvQR(r.data);
        if (inv && !found.some(f => f.track + f.number === inv.track + inv.number)) found.push(inv);
        const p = r.location, xs = [p.topLeftCorner.x, p.topRightCorner.x, p.bottomLeftCorner.x, p.bottomRightCorner.x], ys = [p.topLeftCorner.y, p.topRightCorner.y, p.bottomLeftCorner.y, p.bottomRightCorner.y];
        g.fillStyle = "#fff"; g.fillRect(x + Math.min(...xs) - 6, y + Math.min(...ys) - 6, Math.max(...xs) - Math.min(...xs) + 12, Math.max(...ys) - Math.min(...ys) + 12);   // 塗掉再找下一個
      }
    };
    tryArea(0, 0, c.width, c.height);
    if (!found.length) { g.drawImage(im, 0, 0); tryArea(0, 0, Math.ceil(c.width / 2), c.height); }   // 只看左半邊
    if (!found.length) {   // 照片太大太小：縮放再試一次
      const k = Math.min(1, 1000 / Math.max(c.width, c.height));
      if (k < 1) { const w = Math.round(c.width * k), h = Math.round(c.height * k); c.width = w; c.height = h; g.drawImage(im, 0, 0, w, h); tryArea(0, 0, w, h); }
    }
    return {found};
  };

  // ── Gemini：金鑰不經過網頁，App 送出時才放進 x-goog-api-key ──
  const GEM = "https://generativelanguage.googleapis.com/v1beta/";
  const GEM_HDR = {"Content-Type": "application/json", "x-goog-api-key": "{{KEY:gemini}}"};
  async function gemModel() {
    return cached("gem:model:lite", 3 * 86400, async () => {   // 工廠改（12/19）：換快取名稱，舊的存了 3.8 Flash
      let names = [];
      try {
        const r = await http(GEM + "models?pageSize=200", {headers: GEM_HDR, timeout: 20000});
        if (r.status === 400 || r.status === 403) throw new PhoneError("Gemini 金鑰不對，請到設定重新輸入");
        names = (JSON.parse(r.body).models || []).filter(m => (m.supportedGenerationMethods || []).includes("generateContent")).map(m => m.name.replace(/^models\//, ""));
      } catch (e) { if (e instanceof PhoneError && /金鑰/.test(e.message)) throw e; }
      const ok = names.filter(n => /^gemini-[\d.]+-flash(-lite)?(-latest|-\d+)?$/.test(n));
      const ver = n => parseFloat((/gemini-([\d.]+)/.exec(n) || [0, 0])[1]);
      // 工廠改（12/19）：免費版 Flash 常塞車（實測 40 秒以上沒回），先用 Lite（3.1 Flash-Lite 實測最快最穩）
      if (names.includes("gemini-3.1-flash-lite")) return "gemini-3.1-flash-lite";
      ok.sort((a, b) => (/lite/.test(b) ? 1 : 0) - (/lite/.test(a) ? 1 : 0) || ver(b) - ver(a));
      return ok[0] || (names.includes("gemini-flash-latest") ? "gemini-flash-latest" : "gemini-2.5-flash");
    }, {persist: true});
  }
  async function gemini(parts, json) {
    if (!PH.keys().gemini) throw new PhoneError("要先到設定輸入 Gemini 金鑰");
    const model = await gemModel();
    const r = await http(`${GEM}models/${model}:generateContent`, {method: "POST", headers: GEM_HDR, timeout: 90000,
      body: JSON.stringify({contents: [{role: "user", parts}], generationConfig: Object.assign({temperature: .3}, json ? {responseMimeType: "application/json"} : {})})});
    if (r.status === 400 || r.status === 403) throw new PhoneError("Gemini 金鑰不對或沒有權限，請到設定重新輸入");
    if (r.status === 429) throw new PhoneError("Gemini 今天的免費額度用完了，或查太頻繁，等一下再試", 1);
    if (r.status >= 400) throw new PhoneError(`Gemini 暫時有問題（HTTP ${r.status}），等一下再試`);
    let t = "";
    try { t = JSON.parse(r.body).candidates[0].content.parts.map(p => p.text || "").join(""); } catch (e) { throw new PhoneError("Gemini 這次沒有回答，換張照片或等一下再試"); }
    if (!json) return t.trim();
    try { return JSON.parse(t.replace(/^```(json)?|```$/g, "").trim()); } catch (e) { throw new PhoneError("Gemini 回的內容看不懂，再試一次"); }
  }
  H.shop_photo = async (q, b) => {
    const m = /^data:([^;]+);base64,(.*)$/s.exec((b && b.img) || "");
    if (!m) throw new PhoneError("照片讀不到");
    const j = await gemini([{inlineData: {mimeType: m[1], data: m[2]}}, {text:
      "這是台灣使用者為了網購比價拍的商品照片。請辨識商品，只回 JSON：{\"kw\": \"拿去購物網站搜尋最準的關鍵字（品牌＋型號，繁體中文或原文，沒把握就空字串）\", \"name\": \"商品是什麼（繁體中文，一句）\", \"sure\": true 或 false（型號有沒有把握）}"}], true);
    return {kw: String(j.kw || "").slice(0, 60), name: String(j.name || "看不出來").slice(0, 80), sure: !!j.sure};
  };
  // AI 下注顧問：數學照舊在手機算，Gemini 只負責用白話解說
  const advBtn = () => `<button class="btn ghost block press" data-gem style="margin-top:8px">🤖 請 Gemini 用白話解說</button><div data-gemout></div>`;
  function bindAdv(body, d, st) {
    const b = body.querySelector("[data-gem]"), out = body.querySelector("[data-gemout]");
    if (!b) return;
    b.onclick = async () => {
      if (!PH.keys().gemini) { out.innerHTML = `<div class="note">要先到設定 → 金鑰 輸入 Gemini 金鑰（免費申請）。</div>`; return; }
      b.disabled = true; out.innerHTML = `<div class="cap"><span class="spin"></span>Gemini 解說中…</div>`;
      try {
        const x = d.b, facts = {預算: d.bud, 目標: d.goal_label, 建議玩法: x.name, 注數或期數: x.n, 花費: x.cost, 平均拿回: x.ev_total, 回收率: x.rtp, 至少中一次機率: x.p_any, 淨賺機率: x.p_gain,
          各玩法比較: (d.rows || []).map(r => ({玩法: r.name, 至少中: r.p_any, 回收率: r.rtp})), 理由: d.reasons};
        const t = await gemini([{text: `你是理性、誠實的彩券顧問，用繁體中文（台灣用語）跟一般人說明。下面是已經用精確數學算好的方案，數字不要改、不要自己預測號碼，也不要鼓勵多買。
請用 4～6 句白話說明：這個方案在做什麼、為什麼適合這個目標、實際上大概會怎樣（長期一定虧）、提醒預算控管。不要用條列、不要用 Markdown。\n${JSON.stringify(facts)}`}]);
        out.innerHTML = `<div class="card" style="margin-top:8px"><div class="sub">🤖 Gemini 解說</div><p style="margin:6px 0 0;white-space:pre-wrap">${esc(t)}</p></div>`;
      } catch (e) { out.innerHTML = UI.errHtml(e); }
      b.disabled = false;
    };
  }

  // ════════════════════════════════════════════════════════════════════
  //  講話記帳
  // ════════════════════════════════════════════════════════════════════
  const CN = {零: 0, 〇: 0, 一: 1, 壹: 1, 二: 2, 兩: 2, 貳: 2, 三: 3, 參: 3, 四: 4, 肆: 4, 五: 5, 伍: 5, 六: 6, 陸: 6, 七: 7, 柒: 7, 八: 8, 捌: 8, 九: 9, 玖: 9};
  const UNIT = {十: 10, 拾: 10, 百: 100, 佰: 100, 千: 1000, 仟: 1000, 萬: 10000};
  function cnNum(s) {   // 一百二十、兩千五（＝2500）、八十五、一百零五
    let total = 0, sec = 0, num = 0, lastUnit = 0, zero = false;
    for (const ch of s) {
      if (ch in CN) { num = CN[ch]; if (ch === "零" || ch === "〇") zero = true; }
      else if (ch in UNIT) {
        const u = UNIT[ch];
        if (u === 10000) { total += (sec + num) * u; sec = 0; num = 0; lastUnit = u; }
        else { sec += (num || (u === 10 ? 1 : 0)) * u; num = 0; lastUnit = u; }
        zero = false;
      }
    }
    if (num) sec += !zero && lastUnit >= 100 && lastUnit < 10000 ? num * lastUnit / 10 : !zero && lastUnit === 10000 ? num * 1000 : num;
    return total + sec;
  }
  const EXTRA_CAT = [[/便當|飯|麵|吃|餐|早午|點心|飲|茶|咖啡|宵夜|小吃|滷味|雞排/, "餐飲"], [/捷運|公車|高鐵|火車|客運|計程|uber|油|停車|機車|汽車|悠遊/i, "交通"],
    [/電影|遊戲|唱歌|ktv|演唱會|門票|點數/i, "娛樂"], [/衣|褲|鞋|帽|包/, "服飾"], [/房租|家具|清潔|修理/, "居家"], [/藥|醫|診所|掛號|牙/, "醫療"],
    [/書|課|補習|學費|文具/, "學習"], [/禮|紅包|白包|喜酒/, "人情"], [/水費|電費|瓦斯|電話|網路|手機費|帳單|保險|稅/, "帳單"], [/超市|全聯|日用|衛生紙|洗|家樂福|好市多|便利商店|7-?11|全家/i, "日用"]];
  function parseSpeech(t, cats) {
    t = String(t || "").replace(/\s+/g, "");
    const today = tw();
    let day = today, rest = t;
    const dw = [[/前天/, -2], [/昨天|昨晚/, -1], [/今天|今晚/, 0]].find(([re]) => re.test(t));
    if (dw) { day = addDay(today, dw[1]); rest = rest.replace(dw[0], ""); }
    let amt = 0;
    const md = /(\d[\d,]*(?:\.\d+)?)\s*(元|塊|块|圓)?/.exec(rest);
    if (md) { amt = Math.round(parseFloat(md[1].replace(/,/g, ""))); rest = rest.replace(md[0], ""); }
    else {
      const mc = /([零〇一二兩三四五六七八九十百千萬壹貳參肆伍陸柒捌玖拾佰仟]+)\s*(元|塊|块|圓)?/.exec(rest);
      if (mc) { amt = cnNum(mc[1]); rest = rest.replace(mc[0], ""); }
    }
    const note = rest.replace(/^(記|記帳|花了|花|買了|買)|(花了|花|元|塊)$/g, "").replace(/[，。,.!！]/g, "").slice(0, 20);
    const nc = META().note_cats || {};
    let cat = "";
    for (const [k, v] of Object.entries(nc)) if (t.includes(k)) { cat = v; break; }
    if (!cat) for (const c of cats) { const nm = c.replace(/^[^一-鿿A-Za-z0-9]+/u, "").trim(); if (nm && t.includes(nm)) { cat = c; break; } }
    if (!cat) { const e = EXTRA_CAT.find(([re]) => re.test(t)); if (e) cat = cats.find(c => c.includes(e[1])) || ""; }
    return {d: day.iso, amt, cat: cat || cats[cats.length - 1], note};
  }
  async function voice(o) {
    if (!(B() && B().voice)) return UI.toast("要在 App 裡才能用講話記帳");
    const r = await shell(id => B().voice(id, "說說看：午餐 120 元"), 120000);
    if (!r || !r[0]) { if (r && r[1]) UI.toast(r[1]); return; }
    const alts = r[0], pick = alts.map(t => ({t, x: parseSpeech(t, o.cats)})).find(a => a.x.amt > 0) || {t: alts[0], x: parseSpeech(alts[0], o.cats)};
    const x = pick.x;
    const sh = UI.sheet("講話記帳", `<div class="cap" style="text-align:left;margin:0 0 8px">聽到：「${esc(pick.t)}」</div>
      <div class="amt"><span>NT$</span><input class="inl num" data-amt inputmode="numeric" value="${x.amt || ""}" style="font-size:34px;text-align:center;max-width:180px"></div>
      <div class="chips" data-cats style="justify-content:center;gap:6px;margin:8px 0">${o.cats.map(c => `<button class="chip press" aria-pressed="${c === x.cat}" data-c="${esc(c)}">${esc(c)}</button>`).join("")}</div>
      <input class="inl" data-note placeholder="備註" value="${esc(x.note)}" style="margin-bottom:8px">
      <div class="seg sm" style="margin-bottom:10px">${[[0, "今天"], [-1, "昨天"], [-2, "前天"]].map(([k, l]) => { const d = addDay(tw(), k).iso; return `<button aria-pressed="${d === x.d}" data-d="${d}">${l}</button>`; }).join("")}</div>
      <div class="row"><button class="btn ghost press" style="flex:1" data-again>🎤 再說一次</button><button class="btn press" style="flex:1" data-ok>記下來</button></div>`);
    sh.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { x.cat = b.dataset.c; sh.querySelectorAll("[data-c]").forEach(y => y.setAttribute("aria-pressed", y === b)); });
    sh.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { x.d = b.dataset.d; sh.querySelectorAll("[data-d]").forEach(y => y.setAttribute("aria-pressed", y === b)); });
    sh.querySelector("[data-again]").onclick = () => { UI.closeSheet(); setTimeout(() => voice(o), 300); };
    sh.querySelector("[data-ok]").onclick = () => {
      const amt = Math.round(+sh.querySelector("[data-amt]").value.replace(/\D/g, "")) || 0;
      if (amt <= 0) { UI.toast("金額要大於 0"); return; }
      UI.closeSheet();
      o.add({d: x.d, amt, cat: x.cat, note: sh.querySelector("[data-note]").value.trim().slice(0, 30)});
    };
  }

  // ════════════════════════════════════════════════════════════════════
  //  記帳圖表、Excel
  // ════════════════════════════════════════════════════════════════════
  function ledgerCharts(all, ym, n, budget) {
    const [y, m] = ym.split("-").map(Number), dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const per = Array(dim).fill(0);
    for (const x of all) if (x && typeof x.d === "string" && x.d.startsWith(ym)) per[+x.d.slice(8, 10) - 1] += +x.amt || 0;
    const tot = per.reduce((a, v) => a + v, 0);
    let h = "";
    if (tot) {
      const mx = Math.max(...per, budget ? budget / dim : 0), pace = budget ? budget / dim : 0, isCur = ym === n.iso.slice(0, 7);
      h += `<div class="label"><span>每天花多少</span><span>${pace ? `虛線＝預算每天 ${fmt(pace)}` : "點分類看細項"}</span></div>
        <div class="card nx-chart"><div class="nx-bars d${dim}">${pace ? `<i class="nx-pace" style="bottom:${pace / mx * 100}%"></i>` : ""}${per.map((v, i) =>
          `<span class="${isCur && i + 1 === n.d ? "today" : ""}${pace && v > pace ? " over" : ""}" title="${m}/${i + 1} ${fmt(v)}"><i style="height:${v ? Math.max(3, v / mx * 100) : 0}%"></i></span>`).join("")}</div>
        <div class="nx-axis"><span>1</span><span>${Math.round(dim / 2)}</span><span>${dim}</span></div></div>`;
    }
    const months = [];
    for (let k = 5; k >= 0; k--) { const t = new Date(Date.UTC(y, m - 1 - k, 1)), key = t.toISOString().slice(0, 7); months.push([key, t.getUTCMonth() + 1, 0]); }
    for (const x of all) { if (!x || typeof x.d !== "string") continue; const mm = months.find(r => x.d.startsWith(r[0])); if (mm) mm[2] += +x.amt || 0; }
    if (months.filter(r => r[2]).length >= 2) {
      const mx = Math.max(...months.map(r => r[2]), budget || 0);
      h += `<div class="label"><span>近 6 個月</span><span>${budget ? `虛線＝預算 ${fmt(budget)}` : ""}</span></div>
        <div class="card nx-chart"><div class="nx-bars mon">${budget ? `<i class="nx-pace" style="bottom:${budget / mx * 100}%"></i>` : ""}${months.map(([k, mo, v]) =>
          `<span class="${k === ym ? "today" : ""}${budget && v > budget ? " over" : ""}"><b>${v ? fmt(v) : ""}</b><i style="height:${v ? Math.max(3, v / mx * 100) : 0}%"></i></span>`).join("")}</div>
        <div class="nx-axis mon">${months.map(([, mo]) => `<span>${mo} 月</span>`).join("")}</div></div>`;
    }
    return h;
  }
  // ── 最小的 xlsx（zip 不壓縮）──
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {   // [[名稱, Uint8Array]]
    const enc = new TextEncoder(), parts = [], cen = [];
    let off = 0;
    const d = new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF, dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
    for (const [name, data] of files) {
      const nm = enc.encode(name), crc = crc32(data), h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), nm, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      cen.push(new Uint8Array(c.buffer), nm);
      off += 30 + nm.length + data.length;
    }
    const cs = cen.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
    const all = [...parts, ...cen, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((a, x) => a + x.length, 0));
    let p = 0; for (const x of all) { out.set(x, p); p += x.length; }
    return out;
  }
  const xesc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c])).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
  const colName = i => { let s = ""; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
  function sheetXml(rows, widths) {
    const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      const ref = colName(ci) + (ri + 1);
      if (typeof v === "number" && isFinite(v)) return `<c r="${ref}"${ri === 0 ? ' s="1"' : ""}><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
    }).join("")}</row>`).join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData></worksheet>`;
  }
  function xlsx(sheets) {   // [[名稱, rows, widths]]
    const enc = s => new TextEncoder().encode(s);
    const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`;
    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
    const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xesc(s[0])}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
    const wbr = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
    const st = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    return zip([["[Content_Types].xml", enc(ct)], ["_rels/.rels", enc(rels)], ["xl/workbook.xml", enc(wb)], ["xl/_rels/workbook.xml.rels", enc(wbr)], ["xl/styles.xml", enc(st)],
      ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, enc(sheetXml(s[1], s[2]))])]);
  }
  function ledgerXlsx(rows) {
    rows = (rows || []).filter(x => x && x.d).slice().sort((a, b) => String(a.d).localeCompare(String(b.d)));
    const list = [["日期", "金額", "類別", "備註", "發票"], ...rows.map(x => [String(x.d).slice(0, 10), +x.amt || 0, String(x.cat || "").replace(/^[^一-鿿A-Za-z0-9]+/u, "").trim(), x.note || "", x.inv || ""])];
    const by = {}, cats = new Set();
    for (const x of rows) { const k = String(x.d).slice(0, 7), c = String(x.cat || "其他").replace(/^[^一-鿿A-Za-z0-9]+/u, "").trim(); cats.add(c); by[k] = by[k] || {_: 0}; by[k][c] = (by[k][c] || 0) + (+x.amt || 0); by[k]._ += +x.amt || 0; }
    const cl = [...cats], mon = [["月份", "合計", ...cl], ...Object.keys(by).sort().map(k => [k, by[k]._, ...cl.map(c => by[k][c] || 0)])];
    return xlsx([["記帳", list, [12, 10, 10, 28, 14]], ["每月合計", mon, [10, 10, ...cl.map(() => 9)]]]);
  }
  async function exportXlsx() {
    const rows = (LIFE.pref("ledger", []) || []);
    if (!rows.length) return UI.toast("還沒有記帳");
    const t = tw(), ok = await saveFile(`記帳-${t.iso.replace(/-/g, "")}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", b64bytes(ledgerXlsx(rows)));
    UI.toast(ok ? `存好了（${rows.length} 筆）` : "沒有存");
  }

  // ════════════════════════════════════════════════════════════════════
  //  備份、還原、搬家
  // ════════════════════════════════════════════════════════════════════
  const SKIP = k => k === "lifephone.keys" || k === "lifephone.cache" || k.startsWith("ledger.backup.");
  function backupJson() {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!SKIP(k)) data[k] = localStorage.getItem(k); }
    return JSON.stringify({app: "生活助手新版", kind: "backup", ver: 1, at: new Date().toISOString(), data});
  }
  const backupName = () => { const t = tw(); return `生活助手備份-${t.iso.replace(/-/g, "")}-${t.hm.replace(":", "")}.json`; };
  async function backupNow() {
    const ok = await saveFile(backupName(), "application/json", b64utf8(backupJson()));
    if (ok) store.set("next.backup.last", {at: Date.now(), how: "手動"});
    UI.toast(ok ? "備份存好了" : "沒有存");
    return ok;
  }
  // 還原：本 App 的備份檔、電腦版 state.json（{data, rev}）、或直接是 life.v1 的內容
  function restoreFrom(text, name) {
    let j;
    try { j = JSON.parse(text.replace(/^\uFEFF/, "")); } catch (e) {
      if (/日期\s*,\s*金額/.test(text)) return pasteLedger(text);
      return UI.toast("看不懂這個檔案（要選生活助手的備份檔 .json）");
    }
    const L = window.LIFE;
    if (j && j.app === "生活助手新版" && j.data && typeof j.data === "object") {
      const n = Object.keys(j.data).length;
      return L.askSheet("用這份備份還原？", `<div class="note bad"><b>會用備份檔裡的資料蓋掉這支手機現在的</b><br>檔案：${esc(name || "")}<br>備份時間：${esc(String(j.at || "").replace("T", " ").slice(0, 16))}（${n} 項資料）</div>
        <div class="cap" style="text-align:left">金鑰不在備份檔裡，還原後要再到設定輸入一次。</div>`, "還原", () => {
        L.backupLedger("從備份檔還原前");
        for (const [k, v] of Object.entries(j.data)) if (!SKIP(k) && typeof v === "string") localStorage.setItem(k, v);
        UI.toast("還原好了，重新打開畫面…");
        setTimeout(() => location.reload(), 700);
      }, true);
    }
    const st = j && j.data && j.data.p ? j.data : j && j.p ? j : j && j["life.v1"] ? (typeof j["life.v1"] === "string" ? JSON.parse(j["life.v1"]) : j["life.v1"]) : null;
    if (st && typeof st === "object" && st.p) {
      const p = st.p, cnt = (k, u) => (Array.isArray(p[k]) ? `${p[k].length} ${u}` : p[k] && typeof p[k] === "object" ? `${Object.keys(p[k]).length} ${u}` : "沒有");
      return L.askSheet("搬電腦版的資料過來？", `<div class="note"><b>會把電腦版的設定和資料合併進來</b><br>記帳 ${cnt("ledger", "筆")}、自選股 ${cnt("watch", "支")}、持股 ${cnt("holdings", "筆")}、繳費 ${cnt("dues", "項")}、
        家和常用功能等設定。同一項兩邊都有的，用電腦版那份。</div><div class="cap" style="text-align:left">搬之前會先把這支手機的記帳備份一份。電腦版不會被改到。</div>`, "搬過來", () => {
        L.backupLedger("搬電腦版資料前");
        const S = L.S, cur = JSON.parse(JSON.stringify(S));
        const merged = Object.assign({}, cur, st, {p: Object.assign({}, cur.p || {}, p)});
        if (Array.isArray(cur.p && cur.p.ledger) && Array.isArray(p.ledger)) {   // 記帳合併：同一天同金額同類別同備註算同一筆
          const key = x => [x.d, x.amt, x.cat, x.note || "", x.inv || ""].join("|"), seen = new Set(p.ledger.map(key));
          merged.p.ledger = [...p.ledger, ...cur.p.ledger.filter(x => !seen.has(key(x)))].sort((a, b) => String(a.d).localeCompare(String(b.d)));
        }
        merged.fromPc = Date.now();
        if (j.photo || st.photo) store.set("photo.v1", j.photo || st.photo);
        L.putState(merged);
        UI.toast("搬好了");
        setTimeout(() => location.reload(), 700);
      });
    }
    UI.toast("這個檔案裡找不到生活助手的資料");
  }
  async function restorePick() {
    if (!(B() && B().openFile)) return UI.toast("要在 App 裡才能選檔案");
    const r = await shell(id => B().openFile(id, "application/json,text/*,*/*"));
    if (!r || !r[1]) return;
    let text;
    try { text = utf8b64(r[1]); } catch (e) { return UI.toast("檔案讀不到"); }
    restoreFrom(text, r[0]);
  }
  function pasteLedger(pre) {
    const L = window.LIFE;
    const sh = UI.sheet("貼上舊版匯出的記帳", `<div class="cap" style="text-align:left;margin:0 0 8px">舊版生活助手：設定 → 匯出記帳 → 複製，再貼到這裡。重複的會略過。</div>
      <textarea class="inl" data-t placeholder="日期,金額,類別,備註,發票" style="min-height:160px;font-size:13px">${esc(pre || "")}</textarea><button class="btn block press" data-go>加進記帳</button>`);
    sh.querySelector("[data-go]").onclick = () => {
      const rows = csvRows(sh.querySelector("[data-t]").value), add = [];
      for (const r of rows) {
        const d = String(r[0] || "").trim().replace(/\//g, "-"), amt = Math.round(parseFloat(String(r[1] || "").replace(/,/g, "")));
        if (!/^\d{4}-\d\d-\d\d/.test(d) || !(amt > 0)) continue;
        add.push({d: d.slice(0, 10), amt, cat: r[2] || "📦 其他", note: r[3] || "", ...(r[4] ? {inv: r[4]} : {})});
      }
      if (!add.length) return UI.toast("沒有讀到記帳（第一行要是「日期,金額,類別,備註,發票」那種格式）");
      L.backupLedger("貼上舊版記帳前");
      const cur = L.pref("ledger", []) || [], key = x => [x.d, x.amt, x.cat, x.note || "", x.inv || ""].join("|"), seen = new Set(cur.map(key));
      const fresh = add.filter(x => !seen.has(key(x)));
      L.setPref("ledger", [...cur, ...fresh].sort((a, b) => String(a.d).localeCompare(String(b.d))));
      UI.closeSheet(); UI.toast(`加了 ${fresh.length} 筆（${add.length - fresh.length} 筆重複略過）`);
    };
  }
  function csvRows(t) {
    const out = [];
    let row = [], cell = "", q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    return out;
  }
  // 每週自動備份（存到選好的資料夾，留最近幾份）
  //   1.4：也寫進雲端備份檔（Google 雲端硬碟等，設定 → 備份到雲端）
  const cloudInfo = () => { try { return B() && B().cloud ? JSON.parse(B().cloud() || "null") : null; } catch (e) { return null; } };
  function cloudBackup(data) {
    const e = B().writeCloud(data || b64utf8(backupJson()));
    if (!e) store.set("next.cloud.last", Date.now());
    return e;
  }
  function autoBackup() {
    if (!(B() && B().writeFolder)) return "這個 App 版本不能自動備份";
    const hasF = !!(B().folder && B().folder()), hasC = !!cloudInfo();
    if (!hasF && !hasC) return "還沒選備份資料夾或雲端備份檔";
    const data = b64utf8(backupJson()), errs = [];
    if (hasF) { const e = B().writeFolder(backupName(), "application/json", data, "生活助手備份-", cfg().backup.keep || 8); if (e) errs.push((hasC ? "資料夾：" : "") + e); }
    if (hasC) { const e = cloudBackup(data); if (e) errs.push((hasF ? "雲端：" : "") + e); }
    if (errs.length < (hasF ? 1 : 0) + (hasC ? 1 : 0)) store.set("next.backup.last", {at: Date.now(), how: "自動"});
    return errs.join("；");
  }
  const b64text = b => { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new TextDecoder().decode(u); };
  async function cloudSheet(draw) {
    const ci = cloudInfo();
    if (!ci) {
      if (!(B() && B().pickCloud)) return UI.toast("要更新到新版生活助手 App 才能備份到雲端");
      UI.toast("在下一個畫面左上角選「雲端硬碟」，再選要放的資料夾，按儲存");
      const r = await shell(id => B().pickCloud(id));
      if (!r || !r[0]) { draw(); return UI.toast("沒有選，沒設定雲端備份"); }
      const e = cloudBackup();
      if (!cfg().backup.on) setCfg("backup", {on: true});
      UI.toast(e ? "選好了，但這次沒寫成：" + e : `備份到${r[0]}了，之後每週自動更新`);
      draw();
      return;
    }
    const last = store.get("next.cloud.last", 0), d = last ? new Date(last) : null;
    const w = UI.sheet("備份到雲端", `<div class="cap" style="text-align:left;margin-top:0">存在 ${esc(ci.where)} 的「${esc(ci.name)}」${d ? `，上次更新 ${d.getMonth() + 1}/${d.getDate()} ${z2(d.getHours())}:${z2(d.getMinutes())}` : ""}。
      每週自動備份時會一起更新這個檔（整個蓋掉，所以雲端只有一份最新的）。App 自己不連雲端、不用金鑰，由${esc(ci.where)} App 負責上傳。</div>
      <button class="btn block press" data-c="now">現在備份到雲端</button>
      <button class="btn ghost block press" data-c="restore" style="margin-top:8px">從雲端備份還原</button>
      <button class="btn ghost block press" data-c="change" style="margin-top:8px">換一個位置</button>
      <button class="btn danger block press" data-c="off" style="margin-top:8px">不要備份到雲端</button>`);
    w.querySelectorAll("[data-c]").forEach(b => b.onclick = async () => {
      const k = b.dataset.c;
      if (k === "now") { const e = cloudBackup(); UI.closeSheet(); UI.toast(e || `備份到${ci.where}了`); if (!e) store.set("next.backup.last", {at: Date.now(), how: "雲端"}); draw(); }
      if (k === "restore") { const b6 = B().readCloud(); UI.closeSheet(); if (!b6) return UI.toast("讀不到雲端備份檔（可能被刪掉或搬走了）"); restoreFrom(b64text(b6), ci.name); }
      if (k === "change") { UI.closeSheet(); B().clearCloud(); cloudSheet(draw); }
      if (k === "off") { B().clearCloud(); UI.closeSheet(); UI.toast("不再備份到雲端（雲端上的檔案還在）"); draw(); }
    });
  }

  // ════════════════════════════════════════════════════════════════════
  //  提醒（App 外殼到時間開 runner.html 跑 runDue；時間由 plan() 算好交給外殼）
  // ════════════════════════════════════════════════════════════════════
  const CFG_DEF = {rain: {on: true, time: "07:00", min: 50}, dues: {on: true, time: "09:00"}, garbage: {on: false, before: 10}, truck: {on: false, r: 500},
    outage: {on: true, time: "20:00"}, invoice: {on: true}, lotto: {on: true}, backup: {on: false, wd: 0, time: "03:30", keep: 8},
    budget: {on: true, time: "20:30"}, oil: {on: true}, invauto: {on: true}, einv: {on: true}};
  function cfg() { const c = store.get("next.cfg", {}) || {}, o = {}; for (const k of Object.keys(CFG_DEF)) o[k] = Object.assign({}, CFG_DEF[k], c[k] || {}); return o; }
  const setCfg = (k, v) => { const c = store.get("next.cfg", {}) || {}; c[k] = Object.assign({}, cfg()[k], v); store.set("next.cfg", c); replan(true); };
  const ctx = () => store.get("next.ctx", {}) || {};
  const sumCfgStored = () => ((store.get("lifephone.sum", {}) || {}).cfg) || {};
  const DRAW_WD = {"大樂透": [2, 5], "威力彩": [1, 4], "今彩539": [1, 2, 3, 4, 5, 6]};
  const LOTTO_N = {"大樂透": 6, "威力彩": 6, "今彩539": 5};
  const myLotto = () => Object.keys(LOTTO_N).filter(k => { const m = store.get(`lotto.mine.${k}`, []) || []; return m.length === LOTTO_N[k] && (k !== "威力彩" || store.get(`lotto.second.${k}`, 0)); });
  const TRUCK_CITIES = ["臺南市", "新北市", "臺中市"];
  // 每一項提醒：slots(第幾天) → [[時間毫秒, 鍵]]；run(鍵) → true＝做完，"retry"＝等下一個時段再試
  const JOBS = {
    summary: {slots: day => { const c = sumCfgStored(); return c.on !== false && c.synced ? [[hmMs(day, c.time || "07:00"), "sum:" + day.iso]] : []; },
      run: async () => { await PH.runSummary(); return true; }},
    rain: {slots: day => { const c = cfg().rain, s = sumCfgStored(); if (!c.on || (s.on !== false && s.synced && (s.time || "07:00") === c.time)) return []; return [[hmMs(day, c.time), "rain:" + day.iso]]; },
      run: async () => {
        const x = ctx(), w = await H.weather({q: (x.wx && x.wx.en) || "Tainan"}), d0 = (w.days || [])[0] || {}, rain = Math.max(+d0.rain || 0, +w.rain || 0);
        if (rain < cfg().rain.min) note(`今天降雨機率 ${rain}%，沒到 ${cfg().rain.min}%，平常不會通知`);
        if (rain >= cfg().rain.min) notify("rain", `☔ 今天降雨機率 ${rain}%`, `${(x.wx && x.wx.zh) || w.area || ""} ${w.icon || ""}${w.desc || ""}，${d0.lo ?? "—"}～${d0.hi ?? "—"}°，出門記得帶傘`, "weather");
        return true;
      }},
    dues: {slots: day => cfg().dues.on && ((ctx().mine || {}).dues || []).length + ((ctx().mine || {}).subs || []).length ? [[hmMs(day, cfg().dues.time), "dues:" + day.iso]] : [],
      run: async () => {
        const m = ctx().mine || {}, r = await H.mine({}, {dues: m.dues, subs: m.subs}), items = (r.dues || []).filter(x => x.color);
        if (!items.length) note("最近沒有快到期的繳費");
        if (items.length) notify("dues", `💳 繳費提醒：${items.length} 項`, items.slice(0, 4).map(x => `${String(x.name).replace(/^🔁 /, "")}（${x.left < 0 ? `過期 ${-x.left} 天` : x.left === 0 ? "今天到期" : `${x.md} 到期，剩 ${x.left} 天`}）`).join("\n"), "dues");
        return true;
      }},
    outage: {slots: day => cfg().outage.on && (ctx().mine || {}).out_county ? [[hmMs(day, cfg().outage.time), "out:" + day.iso]] : [],
      run: async () => {
        const m = ctx().mine || {}, r = await H.mine({}, {out_county: m.out_county, out_district: m.out_district, out_kw: m.out_kw});
        if (r.outage === null) return "retry";
        const seen = TEST ? {} : store.get("next.outseen", {}) || {}, fresh = (r.outage || []).filter(x => /^(今天|明天)/.test(x.text || "") && !seen[x.text]);
        if (!fresh.length) note("你那區今天、明天沒有新的停水停電");
        if (fresh.length) {
          fresh.forEach(x => { seen[x.text] = Date.now(); });
          for (const k of Object.keys(seen)) if (Date.now() - seen[k] > 7 * 86400e3) delete seen[k];
          if (!TEST) store.set("next.outseen", seen);
          notify("outage", `🚱 停水停電：${fresh.length} 則`, fresh.slice(0, 3).map(x => x.text).join("\n"), "outage");
        }
        return true;
      }},
    garbage: {slots: day => {
        const gf = (ctx().mine || {}).garbage_fav, c = cfg().garbage;
        if (!c.on || !gf || !gf.time) return [];
        const days = gf.garbage && gf.garbage.length ? gf.garbage : [0, 1, 2, 3, 4, 5, 6];
        return days.includes(day.wd) ? [[hmMs(day, gf.time) - c.before * 60000, "gb:" + day.iso]] : [];
      },
      run: async () => {
        const m = ctx().mine || {}, gf = m.garbage_fav, r = await H.mine({}, {garbage_fav: gf, garbage_city: m.garbage_city}), g = r.garbage;
        if (!g) return "retry";
        if (g.today === "stop") notify("garbage", "🗑️ 垃圾車今天停收", `${gf.name || ""}（今天停止上班，垃圾車不收）`, "garbage");
        else if (g.today !== "yes") note(`今天不是 ${gf.name || "清運點"} 收垃圾的日子`);
        else if (g.today === "yes") notify("garbage", `🗑️ 垃圾車 ${gf.time} 到`, `${gf.name || ""}${g.recycle ? "，今天有收資源回收" : ""}，再 ${cfg().garbage.before} 分鐘`, "garbage");
        return true;
      }},
    truck: {slots: day => {
        const x = ctx(), gf = (x.mine || {}).garbage_fav, c = cfg().truck, city = (gf && gf.city) || (x.mine || {}).garbage_city || x.county;
        if (!c.on || !gf || !gf.time || !TRUCK_CITIES.includes(city)) return [];
        const days = gf.garbage && gf.garbage.length ? gf.garbage : [0, 1, 2, 3, 4, 5, 6];
        if (!days.includes(day.wd)) return [];
        const t0 = hmMs(day, gf.time), out = [];
        for (let k = -40; k <= 20; k += 10) out.push([t0 + k * 60000, `tk:${day.iso}:${k}`]);
        return out;
      }, fresh: 12 * 60000,
      run: async key => {
        const x = ctx(), gf = (x.mine || {}).garbage_fav, day = key.split(":")[1];
        if (!TEST && (store.get("next.truckday", "") || "") === day) return true;   // 今天通知過了
        if (!gf) { note("還沒設我的清運點"); return true; }
        const city = gf.city || (x.mine || {}).garbage_city || x.county, lat = gf.lat ?? (x.home || {}).lat, lon = gf.lon ?? (x.home || {}).lon;
        const r = await H.garbage({city, lat, lon, r: 500}), near = (r.trucks || []).filter(t => t.dist * 1000 <= cfg().truck.r);
        if (near.length) {
          const t = near[0];
          if (!TEST) store.set("next.truckday", day);
          notify("truck", `🚛 垃圾車快到了（約 ${Math.round(t.dist * 1000 / 10) * 10} 公尺）`, `${t.where || t.line || "附近"}・${t.time} 回報的位置，準備出門倒垃圾`, "garbage");
        } else note(`現在 ${cfg().truck.r} 公尺內沒有垃圾車（附近有 ${(r.trucks || []).length} 台在路上）`);
        return true;
      }},
    invoice: {slots: day => cfg().invoice.on && day.m % 2 === 1 && day.d === 25 ? [[hmMs(day, "15:00"), "inv:" + day.iso + ":1"], [hmMs(day, "19:00"), "inv:" + day.iso + ":2"]]
        : cfg().invoice.on && day.m % 2 === 1 && day.d === 26 ? [[hmMs(day, "09:00"), "inv:" + day.iso + ":3"]] : [],
      run: async key => {
        const t = tw(), drawDay = t.d === 26 ? addDay(t, -1) : t, em = drawDay.m > 1 ? drawDay.m - 1 : 12, ey = drawDay.m > 1 ? drawDay.y : drawDay.y - 1, roc = ey - 1911;
        if (!TEST && (store.get("next.invdone", "") || "") === `${roc}-${em}`) return true;
        PH.force(60000);
        const ps = await H.invoice(), p = (ps || []).find(x => x.roc === roc && x.m_end === em);
        if (!p) { note(`${roc} 年 ${em - 1}-${em} 月的發票還沒開獎`); return key.endsWith(":3") || TEST ? true : "retry"; }
        store.set("inv.last", ps);
        const mine = [];
        for (const x of LIFE_led()) if (x.inv && x.d && inPeriod(x.d, roc, em)) mine.push({no: String(x.inv), note: x.note || ""});
        for (const x of store.get("next.scanned", []) || []) if (x.date && inPeriod(x.date, roc, em) && !mine.some(y => y.no === x.track + x.number)) mine.push({no: x.track + x.number, note: x.item || ""});
        if (!TEST) store.set("next.invdone", `${roc}-${em}`);
        if (!mine.length) { notify("invoice", `🧾 今天發票開獎（${roc} 年 ${em - 1}-${em} 月）`, "這支手機沒有記到這期的發票；可以打開發票對獎用相機掃", "invoice"); return true; }
        const wins = mine.map(x => ({...x, r: checkInv(x.no.slice(-8), p)})).filter(x => x.r.ok);
        notify("invoice", wins.length ? `🎉 發票中獎 ${wins.length} 張！` : `🧾 發票對獎：${mine.length} 張都沒中`,
          wins.length ? wins.slice(0, 4).map(w => `${w.no} ${w.r.prize} ${fmt(w.r.amount)} 元${w.note ? "（" + w.note + "）" : ""}`).join("\n") + `\n領獎期間到 ${p.claim_end}` : `${roc} 年 ${em - 1}-${em} 月，記帳和掃過的發票都對過了`, "invoice");
        return true;
      }},
    lotto: {slots: day => {
        if (!cfg().lotto.on) return [];
        const ks = myLotto().filter(k => DRAW_WD[k].includes(day.wd));
        return ks.length ? [[hmMs(day, "21:40"), "lt:" + day.iso + ":1"], [hmMs(day, "23:10"), "lt:" + day.iso + ":2"]] : [];
      },
      run: async key => {
        const t = tw(), ymd = t.iso.replace(/-/g, "/"), done = TEST ? {} : store.get("next.lottodone", {}) || {};
        if (TEST && !myLotto().length) note("還沒存樂透號碼");
        let pending = 0;
        PH.force(60000);
        for (const k of myLotto().filter(k => TEST || DRAW_WD[k].includes(t.wd))) {
          if (done[k] === ymd) continue;
          const mine = store.get(`lotto.mine.${k}`, []), second = store.get(`lotto.second.${k}`, 0);
          const r = await H.lotto_check({kind: k, nums: mine.join(","), second}), row = (r.rows || [])[0];
          if (TEST && row) { notify("lotto:" + k, `🎱 ${k} ${row.date} 那期`, `你的號碼中 ${(row.hit || []).length} 個${row.prize ? "，" + row.prize : ""}`, "lotto"); continue; }
          if (!row || row.date !== ymd) { pending++; continue; }
          done[k] = ymd;
          const hit = (row.hit || []).length;
          notify("lotto:" + k, row.prize ? `🎉 ${k}中了${row.prize}！` : `🎱 ${k} ${t.m}/${t.d} 開獎：沒中`,
            `開出 ${row.nums.map(z2).join(" ")}${row.sp ? ` 特別號/第二區 ${z2(row.sp)}` : ""}\n你的號碼中 ${hit} 個${row.sp_hit ? "＋特別號/第二區" : ""}${row.prize ? `，${typeof row.amount === "number" ? fmt(row.amount) + " 元" : "獎金浮動，看官方公告"}` : ""}`, "lotto");
        }
        if (!TEST) store.set("next.lottodone", done);
        return pending && key.endsWith(":1") ? "retry" : true;
      }},
    backup: {slots: day => { const c = cfg().backup; return c.on && day.wd === +c.wd ? [[hmMs(day, c.time), "bk:" + day.iso]] : []; },
      run: async () => {
        const e = autoBackup();
        if (e) notify("backup", "⚠️ 每週自動備份沒有存成", `${e}。打開設定 → 備份與搬家 重新選資料夾`, "settings");
        return true;
      }},
    budget: {slots: day => cfg().budget.on && Object.keys(catBudget()).length ? [[hmMs(day, cfg().budget.time), "bg:" + day.iso]] : [],
      run: async () => {
        const res = budgetCheck(), ym = tw().iso.slice(0, 7), warned = TEST ? {} : (store.get("next.budgetwarn", {}) || {})[ym] || {}, fresh = res.filter(x => x.level > (warned[x.cat] || 0));
        if (!res.length) note("這個月每個分類都還在預算 80% 以內");
        if (fresh.length) {
          notify("budget", fresh.some(x => x.level >= 2) ? `💸 ${fresh.filter(x => x.level >= 2).map(x => x.name).join("、")} 超過預算了` : `💸 ${fresh.map(x => x.name).join("、")} 快用完預算`,
            fresh.slice(0, 4).map(x => `${x.name}：已花 ${fmt(x.spent)} / ${fmt(x.budget)}（${Math.round(x.spent / x.budget * 100)}%）`).join("\n"), "ledger");
          if (!TEST) { fresh.forEach(x => { warned[x.cat] = x.level; }); store.set("next.budgetwarn", {[ym]: warned}); }
        } else if (res.length) note("快超過的分類今天已經通知過了");
        return true;
      }},
    recur: {slots: day => recurList().some(r => r.on !== false && (!r.from || day.iso >= r.from) && recurDay(r, day) === day.d) ? [[hmMs(day, "08:00"), "rc:" + day.iso]] : [],
      run: async () => {
        const t = tw(), on = recurList().filter(r => r.on !== false), due = on.filter(r => (!r.from || t.iso >= r.from) && recurDay(r, t) === t.d);
        if (!on.length) { note("還沒設定固定支出（記帳頁最下面）"); return true; }
        if (!due.length) {
          const nx = on.map(r => { let d = t; for (let k = 1; k <= 31; k++) { d = addDay(t, k); if (recurDay(r, d) === d.d) break; } return {r, d}; }).sort((a, b) => a.d.iso.localeCompare(b.d.iso))[0];
          note(`今天沒有固定支出要記；下一筆是 ${nx.d.m}/${nx.d.d} ${nx.r.name} ${fmt(nx.r.amt)} 元，那天早上 8 點會通知`); return true;
        }
        notify("recur", `🔁 今天的固定支出：${due.length} 項`, due.slice(0, 4).map(r => `${r.name} ${fmt(r.amt)} 元`).join("\n") + "\n打開生活助手就會自動記上", "ledger");
        return true;
      }},
    snooze: {slots: day => Object.entries(snoozes()).filter(([, v]) => v.until && v.ping && tw(v.until).iso === day.iso).map(([k, v]) => [v.until, "sz:" + day.iso + ":" + v.until + ":" + hash(k)]),
      fresh: 6 * 3600e3,
      run: async key => {
        const until = +key.split(":")[2], hit = Object.entries(snoozes()).filter(([, v]) => v.until === until);
        for (const [, v] of hit) notify("snooze", `⏰ 提醒你：${v.t}`, v.s || "你按了「稍後再說」，現在再提醒一次", v.go || "today");
        if (!hit.length) note("沒有稍後再說的事");
        return true;
      }},
    price: {slots: day => {
        const a = priceAlerts();
        if (!Object.keys(a).length || day.wd === 0 || day.wd === 6) return [];
        const out = [];
        for (let m = 9 * 60 + 10; m <= 13 * 60 + 30; m += 20) out.push([twMs(day.y, day.m, day.d, Math.floor(m / 60), m % 60), `px:${day.iso}:${m}`]);
        return out;
      }, fresh: 25 * 60000,
      run: async () => {
        const a = priceAlerts(), codes = Object.keys(a);
        if (!codes.length) { note("還沒設到價通知"); return true; }
        PH.force(60000);
        const q = (await H.quotes({codes: codes.join(",")})).quotes || {}, day = tw().iso, sent = TEST ? {} : store.get("next.pxsent", {}) || {}, hits = [];
        for (const c of codes) {
          const x = q[c], s = a[c];
          if (!x || !x.price) continue;
          if (s.hi && x.price >= s.hi && sent[c + ":hi"] !== day) { hits.push(`${x.name || c} ${c} 漲到 ${x.price}（你設 ${s.hi} 以上）`); sent[c + ":hi"] = day; }
          if (s.lo && x.price <= s.lo && sent[c + ":lo"] !== day) { hits.push(`${x.name || c} ${c} 跌到 ${x.price}（你設 ${s.lo} 以下）`); sent[c + ":lo"] = day; }
        }
        if (hits.length) notify("price", `📈 自選股到價：${hits.length} 支`, hits.slice(0, 4).join("\n"), "stock");
        else note(codes.map(c => `${(q[c] || {}).name || c} 現在 ${(q[c] || {}).price ?? "查不到"}`).join("、") + "，都還沒到你設的價");
        if (!TEST) store.set("next.pxsent", Object.fromEntries(Object.entries(sent).filter(([, d]) => d === day)));
        return true;
      }},
    oil: {slots: day => cfg().oil.on && day.wd === 0 ? [[hmMs(day, "13:10"), "oil:" + day.iso + ":1"], [hmMs(day, "15:40"), "oil:" + day.iso + ":2"], [hmMs(day, "19:30"), "oil:" + day.iso + ":3"]] : [],
      run: async key => {
        PH.force(60000);
        const d = await H.oil(), last = store.get("next.oillast", "");
        const iso = String(d.date || "").replace(/\//g, "-").slice(0, 10), tomorrow = addDay(tw(), 1).iso;
        if (!TEST && (iso === last || iso < tomorrow)) { note("中油還沒公告下週油價"); return key.endsWith(":3") ? true : "retry"; }
        const names = ["92", "95", "98", "柴油"], prev = d.prev || null;
        const diff = prev ? d.prices.map((p, i) => Math.round((p - prev[i]) * 10) / 10) : null;
        const same = diff && diff.every(x => x === 0);
        const head = !diff ? `⛽ 中油公告 ${iso.slice(5).replace("-", "/")} 起的油價` : same ? "⛽ 下週油價不調整" :
          `⛽ 下週油價：汽油${diff[0] > 0 ? "漲" : diff[0] < 0 ? "降" : "不變"}${diff[0] ? " " + Math.abs(diff[0]) + " 元" : ""}，柴油${diff[3] > 0 ? "漲" : diff[3] < 0 ? "降" : "不變"}${diff[3] ? " " + Math.abs(diff[3]) + " 元" : ""}`;
        notify("oil", (TEST ? "（試跑）" : "") + head, `${iso.slice(5).replace("-", "/")} 起 ` + names.map((n, i) => `${n} ${d.prices[i]}`).join("、") + (same || !diff ? "" : "\n想加油的話，" + (diff[0] > 0 ? "今天加比較划算" : "明天再加比較划算")), "oil");
        if (!TEST) store.set("next.oillast", iso);
        return true;
      }},
    widget: {slots: day => [[hmMs(day, "06:10"), "wg:" + day.iso + ":1"], [hmMs(day, "12:10"), "wg:" + day.iso + ":2"], [hmMs(day, "17:10"), "wg:" + day.iso + ":3"]],
      run: async () => { await widgetRefresh(); return true; }},
  };
  // 生活助手 1.4：remind.js（生日紀念日、喝水）在 next.js 前面載入，把它的提醒加進來（App 畫面和背景 runner 都會加）
  for (const f of window.EXTRA_JOBS || []) { try { Object.assign(JOBS, f({notify, note, tw, twMs, hmMs, addDay, store, hash: s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return (h >>> 0).toString(36); }, test: () => !!TEST})); } catch (e) { /* 這一項壞了不影響其他提醒 */ } }
  const LIFE_led = () => { try { const s = JSON.parse(localStorage.getItem("life.v1") || "{}"); return Array.isArray(s.p && s.p.ledger) ? s.p.ledger : []; } catch (e) { return []; } };

  // 1.1：分類預算、固定支出、稍後再說、到價通知（資料存在 life.v1 的 p 或 next.*）
  const lifeP = () => { try { return JSON.parse(localStorage.getItem("life.v1") || "{}").p || {}; } catch (e) { return {}; } };
  const catBudget = () => { const b = (window.LIFE && LIFE.pref) ? LIFE.pref("catBudget", {}) : lifeP().catBudget; return b && typeof b === "object" ? b : {}; };
  const catNm = c => String(c || "").replace(/^[^一-鿿A-Za-z0-9]+/u, "").trim() || "其他";
  function budgetCheck(all) {   // 這個月超過 80%（level 1）、100%（level 2）的分類
    const led = all || ((window.LIFE && LIFE.pref) ? LIFE.pref("ledger", []) : LIFE_led()) || [], ym = tw().iso.slice(0, 7), b = catBudget(), sp = {};
    for (const x of led) if (x && String(x.d).startsWith(ym)) sp[x.cat] = (sp[x.cat] || 0) + (+x.amt || 0);
    return Object.entries(b).filter(([, v]) => +v > 0).map(([cat, v]) => ({cat, name: catNm(cat), budget: +v, spent: sp[cat] || 0}))
      .map(x => ({...x, level: x.spent >= x.budget ? 2 : x.spent >= x.budget * .8 ? 1 : 0})).filter(x => x.level).sort((a, b) => b.spent / b.budget - a.spent / a.budget);
  }
  const recurList = () => { const r = store.get("next.recur", []); return Array.isArray(r) ? r : []; };
  const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const recurDay = (r, t) => Math.min(Math.max(1, +r.day || 1), dim(t.y, t.m));   // 31 號在小月份就是月底
  const snoozes = () => { const o = store.get("next.snooze", {}) || {}, now = Date.now(); for (const k of Object.keys(o)) if (!o[k] || o[k].until < now - 6 * 3600e3) delete o[k]; return o; };
  const hash = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };
  const priceAlerts = () => { const a = store.get("next.pxalert", {}) || {}; for (const k of Object.keys(a)) if (!a[k] || !(+a[k].hi > 0 || +a[k].lo > 0)) delete a[k]; return a; };
  function inPeriod(iso, roc, em) { const y = +String(iso).slice(0, 4), m = +String(iso).slice(5, 7); return y - 1911 === roc && (m === em || m === em - 1); }
  const TIERS = [[8, "頭獎", 200000], [7, "二獎", 40000], [6, "三獎", 10000], [5, "四獎", 4000], [4, "五獎", 1000], [3, "六獎", 200]];
  function checkInv(d, p) {   // 跟 money.js 的 checkInv（8 碼）一樣
    if ((p.special || []).includes(d)) return {ok: true, prize: "特別獎", amount: 10000000};
    if ((p.grand || []).includes(d)) return {ok: true, prize: "特獎", amount: 2000000};
    let best = null;
    for (const f of p.first || []) for (const [k, name, amt] of TIERS) if (d.slice(-k) === f.slice(-k)) { if (!best || amt > best[1]) best = [name, amt]; break; }
    if ((p.extra || []).includes(d.slice(-3)) && (!best || best[1] < 200)) best = ["增開六獎", 200];
    return best ? {ok: true, prize: best[0], amount: best[1]} : {ok: false};
  }
  let TEST = null;   // 試跑：保護「今天通知過了」的紀錄不改，條件沒到也會說明
  function notify(key, title, text, page) {
    if (TEST) { TEST.sent.push(title); if (!/^（試跑）/.test(title)) title = "（試跑）" + title; }
    if (RUN) RUN.sent.push(title);
    if (B() && B().notify) B().notify(key, title, String(text || ""), page || "today");
  }
  function note(t) { if (TEST) TEST.notes.push(t); if (RUN) RUN.notes.push(t); }
  let RUN = null;
  // 背景紀錄：每次醒來做了什麼（最近 80 筆）
  function jobLog(o) { const a = store.get("next.joblog", []) || []; a.unshift(Object.assign({at: Date.now()}, o)); store.set("next.joblog", a.slice(0, 80)); }
  const JOB_NAME = {summary: "早上摘要", rain: "出門帶傘", dues: "繳費提醒", outage: "停水停電", garbage: "垃圾車", truck: "垃圾車快到了", invoice: "發票對獎", lotto: "樂透對獎",
    backup: "每週備份", widget: "更新小工具", anniv: "生日紀念日", water: "喝水", budget: "分類預算", recur: "固定支出", snooze: "稍後再說", price: "到價通知", oil: "油價預告"};
  async function testJob(name) {
    const j = JOBS[name];
    if (!j) return {err: "沒有這項"};
    TEST = {sent: [], notes: []};
    let err = "";
    const t = tw();
    try { PH.force(60000); await Promise.race([j.run(`${name}:${t.iso}:test`), new Promise((_, rej) => setTimeout(() => rej(new Error("查太久，超過 60 秒")), 60000))]); }
    catch (e) { err = e.message || String(e); }
    const r = TEST;
    TEST = null;
    if (!r.sent.length) notify("test", `（試跑）${JOB_NAME[name] || name}`, err ? `沒跑成：${err}` : (r.notes.join("\n") || "條件沒到，平常這時候不會通知"), "settings");
    jobLog({job: name, r: err ? "錯誤" : "試跑", msg: err || (r.sent.length ? "通知：" + r.sent.join("、") : r.notes.join("；") || "條件沒到")});
    return {sent: r.sent, notes: r.notes, err};
  }

  const DONE = "next.jobs";
  const STALE = 3 * 3600e3;
  function allSlots(from, to) {
    const out = [];
    for (let k = -1; k <= 2; k++) {
      const day = addDay(tw(), k);
      for (const [name, j] of Object.entries(JOBS)) { let s = []; try { s = j.slots(day) || []; } catch (e) { s = []; } for (const [t, key] of s) if (t >= from && t <= to) out.push({t, key, name}); }
    }
    return out.sort((a, b) => a.t - b.t);
  }
  let planT = 0, planKey = "";
  function replan(force) {
    if (!(B() && B().plan)) return;
    const now = Date.now(), ts = [...new Set(allSlots(now + 30000, now + 50 * 3600e3).map(s => s.t))];
    const key = ts.join(",");
    if (!force && key === planKey && now - planT < 3600e3) return;
    planKey = key; planT = now;
    B().plan(JSON.stringify(ts.slice(0, 120)));
  }
  async function runDue() {
    const now = Date.now(), done = store.get(DONE, {}) || {}, log = [];
    let ran = 0;
    for (const s of allSlots(now - STALE, now + 60000)) {
      const j = JOBS[s.name];
      if (done[s.key] || s.t > now + 60000 || now - s.t > (j.fresh || STALE)) continue;
      // 同一項的較早時段已經做完（例如重試）就不再做
      if (s.key.includes(":") && /:(2|3)$/.test(s.key) && Object.keys(done).some(k => k.startsWith(s.key.replace(/:\d$/, ":")) && done[k] === "ok")) { done[s.key] = "skip"; continue; }
      let r, err = "";
      RUN = {sent: [], notes: []};
      try { r = await Promise.race([j.run(s.key), new Promise(res => setTimeout(() => res("retry"), 60000))]); } catch (e) { r = "retry"; err = e.message || String(e); log.push(`${s.key} ${err}`); if (window.ERRLOG) ERRLOG.add("提醒", `${JOB_NAME[s.name] || s.name}：${err}`); }
      if (s.name !== "widget" || err) jobLog({job: s.name, late: Math.max(0, Math.round((now - s.t) / 60000)), r: err ? "錯誤" : r === "retry" ? "等下次" : "完成",
        msg: err || (RUN.sent.length ? "通知：" + RUN.sent.join("、") : RUN.notes.join("；") || (r === "retry" ? "資料還沒出來" : "沒有要通知的"))});
      RUN = null;
      ran++;
      done[s.key] = r === "retry" ? "retry" : "ok";
      store.set(DONE, done);
    }
    for (const k of Object.keys(done)) { const m = /:(\d{4}-\d\d-\d\d)/.exec(":" + k.split(":").slice(1).join(":")); if (m && Date.parse(m[1]) < now - 4 * 86400e3) delete done[k]; }
    store.set(DONE, done);
    store.set("next.runlast", {at: now, log: log.slice(0, 5)});
    if (RUNNER && !ran) jobLog({job: "wake", r: "醒來", msg: "沒有到時間的提醒（可能是系統提早叫醒，或上一次已經做完）"});
  }

  // ── 主畫面小工具 ──
  function widgetData(w, lines) {
    const t = tw(), led = LIFE_led(), ym = t.iso.slice(0, 7), spent = led.filter(x => x && String(x.d).startsWith(ym)).reduce((a, x) => a + (+x.amt || 0), 0);
    const x = ctx(), budget = (() => { try { return +JSON.parse(localStorage.getItem("life.v1") || "{}").p.budget || 0; } catch (e) { return 0; } })();
    return {temp: w ? `${w.temp}°` : "--°", wx: w ? `${w.icon || ""} ${w.desc || ""}・降雨 ${w.rain ?? "—"}%` : "打開 App 更新", place: (x.wx && x.wx.zh) || (w && w.area) || "生活助手",
      money: `本月已花 $${fmt(spent)}${budget ? ` / ${fmt(budget)}` : ""}`, lines: (lines || []).slice(0, 3), at: `${t.m}/${t.d} ${t.hm} 更新`,
      // 第二種小工具（記帳 2×2）
      m_title: `${t.m} 月已花`, m_spent: `$${fmt(spent)}`, m_today: `今天 $${fmt(led.filter(x => x && x.d === t.iso).reduce((a, x) => a + (+x.amt || 0), 0))}`,
      m_left: budget ? (spent <= budget ? `預算剩 $${fmt(budget - spent)}` : `超過 $${fmt(spent - budget)}`) : "還沒設預算", m_pct: budget ? Math.min(100, Math.round(spent / budget * 100)) : -1};
  }
  async function widgetRefresh() {
    if (!(B() && B().setWidget)) return;
    const x = ctx();
    let w = null;
    try { w = await H.weather({q: (x.wx && x.wx.en) || "Tainan"}); } catch (e) { w = null; }
    B().setWidget(JSON.stringify(widgetData(w, x.todos || [])));
  }

  // ════════════ runner（看不見的 WebView）════════════
  if (RUNNER) {
    const end = () => { try { replan(true); } catch (e) { /* 算了 */ } B().done(); };
    const guard = setTimeout(end, 150000);
    runDue().catch(() => {}).finally(() => { clearTimeout(guard); end(); });
    window.NEXT = {runDue};
    return;
  }

  // ════════════════════════════════════════════════════════════════════
  //  主畫面：分頁重點、設定、今天頁接點
  // ════════════════════════════════════════════════════════════════════
  const L = () => window.LIFE;
  const card = (go, ic, col, title, sub, right) => `<button class="card todo press nx-key" data-nxgo="${esc(go)}"><span class="ic ${col}">${esc(ic)}</span><span class="w"><b>${esc(title)}</b><span>${esc(sub)}</span></span>${right ? `<span class="r">${esc(right)}</span>` : ""}</button>`;
  function groupExtra(g, el) {
    const T = L().T || {}, t = tw(), cards = [];
    if (g === "life") {
      const w = T.w;
      if (w) cards.push(card("weather", "天", "c1", `${w.icon || ""} ${w.desc || ""}，${(w.days && w.days[0] && w.days[0].lo) ?? "—"}～${(w.days && w.days[0] && w.days[0].hi) ?? "—"}°`, `${(L().wxCity() || {}).zh || w.area || ""}・降雨機率 ${w.rain}%${w.rain >= 50 ? "・記得帶傘" : ""}`, `${w.temp}°`));
      const gm = T.mine && T.mine.garbage, gf = L().pref("garbage_fav");
      if (gf) cards.push(card("garbage", "垃", "c3", gm ? `垃圾車 ${gm.today === "stop" ? "今天停收" : gm.when}` : `垃圾車 ${gf.time || ""}`, gf.name || "", gm && gm.recycle ? "資源回收" : ""));
      else cards.push(card("garbage", "垃", "c3", "還沒設我的清運點", "到垃圾車頁按 ☆，就會提醒你"));
      const out = T.mine && T.mine.outage;
      if (out && out.length) cards.push(card("outage", "水", "c7", `停水停電 ${out.length} 則`, out[0].text || ""));
    } else if (g === "money") {
      const led = L().pref("ledger", []) || [], ym = t.iso.slice(0, 7), spent = led.filter(x => x && String(x.d).startsWith(ym)).reduce((a, x) => a + (+x.amt || 0), 0), bud = +L().pref("budget", 0) || 0;
      cards.push(card("ledger", "帳", "c2", `${t.m} 月已花 ${fmt(spent)} 元`, bud ? (spent <= bud ? `預算還剩 ${fmt(bud - spent)} 元` : `超過預算 ${fmt(spent - bud)} 元`) : "還沒設預算（記帳頁右上角）", bud ? `${Math.round(spent / bud * 100)}%` : ""));
      const dues = (T.mine && T.mine.dues) || [];
      if (dues.length) cards.push(card("dues", "費", "c4", String(dues[0].name).replace(/^🔁 /, ""), `${dues[0].md} 到期`, dues[0].text || ""));
      const inv = L().nextInvoiceDraw({y: t.y, m: t.m, d: t.d}), dd = Math.round((inv.date.getTime() - Date.UTC(t.y, t.m - 1, t.d)) / 86400e3);
      cards.push(card("invoice", "獎", "c6", dd === 0 ? "今天發票開獎" : `發票 ${dd} 天後開獎`, `${inv.period}${cfg().invoice.on ? "・會自動幫你對獎" : ""}`));
    } else if (g === "fun") {
      const ks = myLotto();
      const nextDraw = k => { for (let i = 0; i < 8; i++) { const d = addDay(t, i); if (DRAW_WD[k].includes(d.wd) && (i || t.h < 21)) return i === 0 ? "今晚" : i === 1 ? "明晚" : `${d.m}/${d.d}（${"日一二三四五六"[d.wd]}）`; } return ""; };
      if (ks.length) for (const k of ks) cards.push(card("lotto", "樂", "c4", `${k} ${nextDraw(k)}開獎`, `存好的號碼 ${(store.get(`lotto.mine.${k}`, []) || []).map(z2).join(" ")}`, cfg().lotto.on ? "自動對獎" : ""));
      else cards.push(card("lotto", "樂", "c4", "樂透存號碼，開獎自動對", "到樂透 →「對獎」選好號碼就會存起來"));
      cards.push(card("advisor", "AI", "c5", "AI 下注顧問", PH.keys().gemini ? "可以請 Gemini 用白話解說" : "輸入 Gemini 金鑰後可以請 AI 解說"));
    } else if (g === "tools") {
      const bk = store.get("next.backup.last", null), c = cfg(), on = ["rain", "dues", "garbage", "truck", "outage", "invoice", "lotto"].filter(k => c[k].on).length;
      cards.push(card("settings:backup", "備", "c7", bk ? `上次備份 ${(d => `${d.getMonth() + 1}/${d.getDate()}`)(new Date(bk.at))}（${bk.how}）` : "還沒有備份", c.backup.on ? "每週自動備份開著" : "可以開每週自動備份"));
      cards.push(card("settings:remind", "醒", "c1", `提醒開了 ${on} 項`, "帶傘、繳費、垃圾車、停水停電、發票、樂透"));
    }
    if (cards.length) el.insertAdjacentHTML("beforeend", `<div class="label"><span>重點</span></div><div class="list nx-keys">${cards.join("")}</div>`);
    el.querySelectorAll("[data-nxgo]").forEach(b => b.onclick = () => {
      const go = b.dataset.nxgo;
      if (go.startsWith("settings")) { L().openSettings(); setTimeout(() => { const t2 = document.querySelector(`[data-nxsec="${go.split(":")[1]}"]`); if (t2) t2.scrollIntoView({block: "start"}); }, 450); }
      else L().openFeature(go, {life: "生活", money: "理財", fun: "娛樂", tools: "工具"}[g]);
    });
  }
  let lastCtx = "", lastWidget = "";
  function todayExtra(list) {
    const x = {wx: L().wxCity(), county: L().myCounty(), home: L().home(), mine: L().mineBody(), todos: (list || []).slice(0, 5).map(t => t.t + (t.s ? "：" + t.s : "")), at: Date.now()};
    const k = JSON.stringify({...x, at: 0});
    if (k !== lastCtx) { lastCtx = k; store.set("next.ctx", x); replan(); }
    const wj = JSON.stringify(widgetData((L().T || {}).w, x.todos));
    if (B() && B().setWidget && wj.replace(/"at":"[^"]*"/, "") !== lastWidget) { lastWidget = wj.replace(/"at":"[^"]*"/, ""); B().setWidget(wj); }
  }
  const sw = (k, on, label) => `<button class="switch" role="switch" aria-checked="${!!on}" data-nx="${k}" aria-label="${esc(label)}"></button>`;
  const tiles = (k, list, cur) => `<div class="tiles four">${list.map(t => `<button class="tile press" aria-pressed="${t === cur}" data-nxt="${k}" data-v="${t}">${t}</button>`).join("")}</div>`;
  function settingsHtml(v) {
    const c = cfg(), x = ctx(), gf = (x.mine || {}).garbage_fav, st = (() => { try { return JSON.parse(B().sumState()); } catch (e) { return null; } })();
    const city = (gf && gf.city) || x.county, bk = store.get("next.backup.last", null), folder = B() && B().folder ? B().folder() : "", ci = cloudInfo(), cl = store.get("next.cloud.last", 0);
    const ago = ts => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()} ${z2(d.getHours())}:${z2(d.getMinutes())}`; };
    const img = B() && B().imgCache ? +B().imgCache() : 0;
    return `<div class="label" data-nxsec="remind"><span>提醒</span><span>App 自己到時間查、跳通知</span></div><div class="cardlist">
      <div class="setrow"><span class="w"><b>出門帶傘</b><span>降雨機率 ${c.rain.min}% 以上，早上跳通知（跟早上摘要同時間就併在摘要裡）</span></span>${sw("rain", c.rain.on, "出門帶傘提醒")}</div>
      ${c.rain.on ? `<div class="setrow sumtime"><span class="w"><b>幾點提醒</b></span>${tiles("rain", ["06:30", "07:00", "07:30", "08:00"], c.rain.time)}</div>` : ""}
      <div class="setrow"><span class="w"><b>繳費提醒</b><span>快到期的繳費、訂閱扣款，每天早上 9 點跳通知</span></span>${sw("dues", c.dues.on, "繳費提醒")}</div>
      <div class="setrow"><span class="w"><b>垃圾車提醒</b><span>${gf ? `${esc(gf.name || "")} ${esc(gf.time || "")}，提早 ${c.garbage.before} 分鐘` : "先到垃圾車頁按 ☆ 設我的清運點"}</span></span>${sw("garbage", c.garbage.on, "垃圾車提醒")}</div>
      <div class="setrow"><span class="w"><b>垃圾車快到了</b><span>${TRUCK_CITIES.includes(city) ? `用${esc(String(city || "").replace("臺", "台"))}的路上垃圾車即時位置，車子離清運點 ${c.truck.r} 公尺內跳通知（班表時間前後一小時，每 10 分鐘看一次）` : "目前只有台南、新北、台中有路上垃圾車的即時位置"}</span></span>${sw("truck", c.truck.on, "垃圾車快到了")}</div>
      <div class="setrow"><span class="w"><b>停水停電</b><span>${(x.mine || {}).out_county ? "你那區今天、明天有停水停電，晚上 8 點跳通知" : "先到設定把「家」設好，或在停水停電頁選地區"}</span></span>${sw("outage", c.outage.on, "停水停電提醒")}</div>
      <div class="setrow"><span class="w"><b>發票自動對獎</b><span>單數月 25 日開獎後，記帳和掃過的發票自動對，跳通知告訴你</span></span>${sw("invoice", c.invoice.on, "發票自動對獎")}</div>
      <div class="setrow"><span class="w"><b>樂透自動對獎</b><span>${myLotto().length ? `存好的號碼（${myLotto().join("、")}）開獎當晚自動對` : "到樂透 →「對獎」選好號碼就會存起來"}</span></span>${sw("lotto", c.lotto.on, "樂透自動對獎")}</div>
      <button class="setrow press" data-nxk="test"><span class="w"><b>送一則測試通知</b><span>確認通知會跳出來</span></span>${v("")}</button>
      </div>
      <div class="cap" style="text-align:left">提醒是手機自己排時間的，可能晚幾分鐘；手機很省電的時候會晚更多。${st && !st.notify ? "<br><b>通知還沒開：按上面任何一個開關會問你。</b>" : ""}${st && !st.battery ? `<br><b>想準時一點：</b><button class="textbtn" style="padding:0" data-nxk="battery">把電池設成不受限制</button>` : ""}</div>
      <div class="label" data-nxsec="backup"><span>備份與搬家</span></div><div class="cardlist">
      <button class="setrow press" data-nxk="bk"><span class="w"><b>立刻備份</b><span>所有設定和資料存成一個備份檔（金鑰不會放進去）</span></span>${v(bk ? ago(bk.at) : "還沒備份")}</button>
      <button class="setrow press" data-nxk="cloud"><span class="w"><b>☁️ 備份到雲端</b><span>${ci ? `存在 ${esc(ci.where)} 的「${esc(ci.name)}」，每週自動更新` : "在 Google 雲端硬碟（或 OneDrive、Dropbox）放一個備份檔，每週自動更新，換手機也拿得回來"}</span></span>${v(ci ? (cl ? ago(cl) : "已設定") : "開始")}</button>
      <button class="setrow press" data-nxk="rs"><span class="w"><b>從備份檔還原／搬電腦版資料</b><span>選這個 App 的備份檔，或電腦版生活助手的 state.json（記帳、自選股、持股、繳費、設定）</span></span>${v("")}</button>
      <button class="setrow press" data-nxk="paste"><span class="w"><b>貼上舊版匯出的記帳</b><span>舊版：設定 → 匯出記帳 → 複製，再貼過來</span></span>${v("")}</button>
      <div class="setrow"><span class="w"><b>每週自動備份</b><span>每週日 ${c.backup.time} 存到${ci ? "雲端備份檔" : ""}${ci && folder ? "和" : ""}${folder || !ci ? `選好的資料夾，留最近 ${c.backup.keep} 份` : ""}</span></span>${sw("backup", c.backup.on, "每週自動備份")}</div>
      ${(c.backup.on && !ci) || folder ? `<button class="setrow press" data-nxk="folder"><span class="w"><b>備份資料夾</b><span>存在手機的資料夾（建議選「下載」）</span></span>${v(esc(folder || "還沒選"))}</button>` : ""}
      </div>
      <div class="label"><span>主畫面小工具</span></div>
      <div class="cap" style="text-align:left">長按手機主畫面空白處 → 小工具 → 找「生活助手新版」拖到主畫面。會顯示天氣、這個月花多少、今天要注意的事，一天自己更新幾次，打開 App 也會更新。</div>
      <div class="label"><span>圖片</span></div><div class="cardlist">
      <button class="setrow press" data-nxk="img"><span class="w"><b>清掉存在手機的封面和海報</b><span>漫畫封面、電影海報、商品圖存 30 天，沒網路也看得到</span></span>${v((img / 1048576).toFixed(1) + " MB")}</button></div>`;
  }
  function bindSettings(body, draw) {
    const q = s => body.querySelector(s);
    body.querySelectorAll("[data-nx]").forEach(b => b.onclick = async () => {
      const k = b.dataset.nx, c = cfg()[k], on = !c.on;
      if (k === "backup" && on && !(B() && B().folder && B().folder()) && !cloudInfo()) {
        const r = await shell(id => B().pickFolder(id));
        if (!r || !r[0]) return UI.toast("要先選一個資料夾才能自動備份");
      }
      if (k === "truck" && on && !cfg().garbage.on) setCfg("garbage", {on: true});
      setCfg(k, {on});
      if (on && B() && B().askNotify && !B().notifyOk()) B().askNotify();
      draw();
    });
    body.querySelectorAll("[data-nxt]").forEach(b => b.onclick = () => { setCfg(b.dataset.nxt, {time: b.dataset.v}); draw(); });
    const on = (k, f) => { const e = q(`[data-nxk=${k}]`); if (e) e.onclick = f; };
    on("test", () => { if (!B() || !B().notify) return UI.toast("要在 App 裡才有通知"); if (!B().notifyOk()) { B().askNotify(); return; } notify("test", "🔔 測試通知", "看到這則就表示提醒會跳出來", "today"); UI.toast("送出了"); });
    on("battery", () => B() && B().openBattery && B().openBattery());
    on("bk", async () => { await backupNow(); draw(); });
    on("rs", restorePick);
    on("cloud", () => cloudSheet(draw));
    on("paste", () => pasteLedger(""));
    on("folder", async () => { const r = await shell(id => B().pickFolder(id)); if (r && r[0]) UI.toast("選好了：" + r[0]); draw(); });
    on("img", () => L().askSheet("清掉存在手機的圖片？", `<div class="cap" style="text-align:left">下次看到會再上網抓。</div>`, "清掉", () => { if (B() && B().clearImg) B().clearImg(); UI.toast("清掉了"); draw(); }));
  }
  function keysChanged() { try { if (L().M) L().M.has_claude = !!PH.keys().gemini; } catch (e) { /* 算了 */ } }

  // ── 跟外殼的接點：通知點進來、深色、回到前景 ──
  const sw0 = H.summary_sync;
  H.summary_sync = async (q, b) => { const r = await sw0(q, b); replan(true); return r; };
  function openPage(p) {
    if (!p) return;
    const LL = L();
    if (!LL || !LL.tabs) return;
    if (p === "today") return LL.tabs.show("today");
    if (p === "settings") return LL.openSettings();
    if (LL.F && LL.F[p]) { while (UI.topScreen() && !UI.topScreen().classList.contains("base")) UI.pop(true); LL.openFeature(p, "今天"); }
  }
  window.appOpen = openPage;
  window.appResume = () => { replan(); };
  const darkNow = () => { const t = store.get("ui.theme", "auto"); return t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches); };
  const th0 = UI.theme;
  UI.theme = v => { const r = th0(v); if (B() && B().setDark) B().setDark(darkNow()); return r; };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => B() && B().setDark && B().setDark(darkNow()));

  window.NEXT = {groupExtra, todayExtra, settingsHtml, bindSettings, keysChanged, voice, ledgerCharts, exportXlsx, advBtn, bindAdv, replan, runDue,
    _t: {parseSpeech, cnNum, parseInvQR, tainanTrucks, parseTwTime, ledgerXlsx, tlBingo, tlLotto, checkInv, allSlots, backupJson, restoreFrom},
    // 1.1 的 next2.js 用
    _i: {JOBS, JOB_NAME, cfg, setCfg, testJob, jobLog, notify, budgetCheck, catBudget, catNm, recurList, recurDay, snoozes, priceAlerts, hash, tw, twMs, addDay, fmt, z2,
      saveFile, b64utf8, parseSpeech, openPage, widgetData, ctx, store, shell}};

  // 啟動
  keysChanged();
  if (B() && B().setDark) B().setDark(darkNow());
  setTimeout(() => {
    replan(true);
    const p = B() && B().takeOpen ? B().takeOpen() : "";
    if (p) openPage(p);
    if (L() && L().tabs && L().tabs.current !== "today") L().tabs.show(L().tabs.current);   // 重畫一次，帶出重點卡片
  }, 300);
})();
