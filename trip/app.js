// 行程規劃：AI 旅行規劃（國內外、開車／大眾運輸、重排某一天、拖曳調整）
// 全部資料只存在這支手機（localStorage，key 都是 "yizhan.v1." 開頭）。程式裡沒有任何金鑰或個人資料。
// AI：使用者自己的 Gemini 金鑰（設定頁輸入），透過 App 原生連線串流（AndroidBridge.stream），一邊收一邊畫。
// 地圖：Leaflet（放在 APK 裡）＋ CARTO／OpenStreetMap 圖磚；地名查座標用 Nominatim（一秒最多 1 次、有快取）。
// 導航、訂房搜尋一律開 Google 地圖／訂房網站的網址，不用任何地圖 API。時間都是估計。
"use strict";
const VERSION = "2.6";

/* ===== 設定值 ===== */
const K = {
  key: "yizhan.v1.gemKey",       // Gemini 金鑰（只存手機）
  trips: "yizhan.v1.trips",      // 存起來的行程
  usage: "yizhan.v1.usage",      // 今天呼叫 AI 幾次
  geo: "yizhan.v1.geo",          // 查過的座標快取
  tiles: "yizhan.v1.tiles",      // 地圖樣式 soft／osm
  draft: "yizhan.v1.draft",      // 問答填到一半
  minRate: "yizhan.v1.minRate",  // 住宿最低評分
  tt: "yizhan.v1.tt",            // 大眾運輸查真的班表（開／關）
  ttUse: "yizhan.v1.ttUse",      // 今天查了幾次班表
  homeAir: "yizhan.v1.homeAir",  // 出國從哪個機場出發（auto／TPE／TSA／RMQ／KHH）
};
const RATES = [3.5, 4.0, 4.3, 4.5];
const minRate = () => { const v = Number(load(K.minRate, 4.0)); return RATES.includes(v) ? v : 4.0; };
const WX_API = "https://api.open-meteo.com/v1/forecast";   // 天氣：Open-Meteo，免費、不用金鑰
const TT_API = "https://api.transitous.org/api/";   // 大眾運輸班表：Transitous（免費、不用金鑰、非商業；台灣用 TDX 的資料）
const TT_PER_DAY = 300, TT_GAP = 1200;   // Transitous 請 App 一天不要超過約 720 次；我們最多 300 次、一次間隔 1.2 秒
const MAX_TRIPS = 30;
const AI_PER_DAY = 40;
// AI 模型：先用 gemini-3.8-flash（Flash 等級，地點、店名比 Lite 準），思考調到最少，回得快。
// 忙線、下架或不支援某個參數就換下一個；Lite 最快但比較容易寫錯店名，放最後當備用。
// 工廠改（12/19）：3.8-flash 不支援 minimal（每次都被 400 拒絕）、3.6-flash／flash-latest 免費版常塞車要白等 15 秒，
// 12/19 使用者：不想等，直接用 Lite（實測排 2 天約 4 秒）；Lite 都忙才用 3.8-flash（思考 low）
const AI_MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"];   /* 12/19 實測：3.1 排 2 天 4 次都完整、約 5 秒；3.5 約一半回到一半就斷 */   // 12/19 拿掉 3.8-flash：放最後沒有逾時，Lite 都忙時會卡在它很久（實測塞車時 30 秒以上沒回）
const AI_RETRY = [10, 20, 40];      // Gemini 忙線：自動再試 3 次，間隔秒數
const AI_THINK = {"gemini-3.8-flash": {thinkingLevel: "low"}, "gemini-3.5-flash-lite": {thinkingLevel: "minimal"}, "gemini-3.1-flash-lite": {thinkingLevel: "minimal"}};
const AI_ONE = m => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;
const AI_GONE = new Set();   // 這次開 App 查過不存在（404）的模型，不再試
let AI_LAST = "";            // 最後一次成功回答的模型（設定頁顯示）
const AI_API = m => `https://generativelanguage.googleapis.com/v1beta/models/${m}:streamGenerateContent?alt=sse`;
const FIRST_MS = 6000;             // 前面的模型這麼久還沒開始回就換下一個
const NOMI = "https://nominatim.openstreetmap.org/search?format=jsonv2&accept-language=zh-TW,zh,en";
const GEO_GAP = 1100, GEO_MAX = 800, GEO_FAR = 10;   // Nominatim 一秒 1 次；查到的點離 AI 給的超過 10 公里就不用
// 地圖圖磚：OpenStreetMap 官方圖磚，不用金鑰（CARTO 現在要金鑰了，不用）。
// 在手機上由 App 原生程式代抓，帶上 App 名稱並存在手機裡，照 OSM 的使用規定。柔和、深色用濾鏡做。
const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 貢獻者';
const DEF_START = "09:00", DEF_END = "21:00";
const QUICK_WISH = ["輕鬆一點", "多一點美食", "多逛街購物", "下雨也能玩（室內）", "換掉全部景點", "早點結束"];

/* ===== 小工具 ===== */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const pad = n => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const num = (v, d = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 ? n : d; };
const money = n => Math.round(n).toLocaleString("zh-TW");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const toMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : 540; };
const hhmm = m => { m = Math.round(m); const h = Math.floor(m / 60), r = m % 60; return `${pad(h % 24)}:${pad(r)}` + (h >= 24 ? "+1" : ""); };
const dur = n => n >= 60 ? `${Math.floor(n / 60)} 小時${n % 60 ? ` ${n % 60} 分` : ""}` : `${n} 分`;
const WEEK = "日一二三四五六";
const dateLabel = iso => { const d = new Date(iso + "T00:00:00"); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）`; };
const isDark = () => window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
const dayColor = i => DAY_COLORS[i % DAY_COLORS.length];
const typeOf = t => TYPES[t] || TYPES["景點"];
const isMeal = s => !!typeOf(s.type).meal;
const hasPos = s => s && Number.isFinite(s.lat) && Number.isFinite(s.lng);
const isTW = d => !!d && (/台灣|臺灣|taiwan/i.test(d.country || "") || (hasPos(d) && d.lat > 21.8 && d.lat < 25.4 && d.lng > 119.3 && d.lng < 122.1));
const wholeCountry = d => !!d && !!d.country && d.name === d.country;
function farKm(dest) { return !dest || !hasPos(dest) || wholeCountry(dest) ? Infinity : isTW(dest) ? 80 : 250; }   // 離目的地超過這個距離的站，要再查一次確認
function km(a, b) {
  const R = 6371, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function load(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast("手機空間不夠，沒存起來"); } }
const getKey = () => load(K.key, "");
const getTrips = () => { const t = load(K.trips, []); return Array.isArray(t) ? t : []; };
const ICON = {
  cal: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
  walk: '<svg viewBox="0 0 24 24"><circle cx="13" cy="4.5" r="1.8"/><path d="M10 21l2.2-6.2L15 17v4M8.5 11.5l2-3.5 4 1.5 2 3M12.2 14.8 11 9"/></svg>',
  train: '<svg viewBox="0 0 24 24"><rect x="5" y="3.5" width="14" height="13" rx="3"/><path d="M5 11h14M9 20l-2 2M15 20l2 2M8.5 14h.01M15.5 14h.01"/></svg>',
  car: '<svg viewBox="0 0 24 24"><path d="M5 16V12l2-5h10l2 5v4M5 16h14M5 16v2M19 16v2"/><circle cx="8" cy="13.5" r=".8"/><circle cx="16" cy="13.5" r=".8"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  route: '<svg viewBox="0 0 24 24"><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8 18h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16"/></svg>',
  sort: '<svg viewBox="0 0 24 24"><path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/></svg>',
  nav: '<svg viewBox="0 0 24 24"><path d="M20 4 4 11l7 2 2 7Z"/></svg>',
  grip: '<svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  plane: '<svg viewBox="0 0 64 64"><path d="M6 30 L58 10 L40 54 L30 38 Z"/><path d="M30 38 L58 10"/><path d="M30 38 L28 50 L35 42"/><path d="M4 46 q10 -6 18 -4" stroke-dasharray="3 5"/></svg>',
};

let toastTimer = 0;
function timeSel(id, val) {   // 24 小時制的時間選單，每 30 分一格
  const list = [];
  for (let m = 5 * 60; m <= 23 * 60 + 30; m += 30) list.push(String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"));
  if (val && !list.includes(val)) { list.push(val); list.sort(); }
  return `<select class="inp" id="${id}">${list.map(t => `<option${t === val ? " selected" : ""}>${t}</option>`).join("")}</select>`;
}
function toast(t, act) {   // act＝{label, fn}：例如〔復原〕
  const el = $("#toast");
  el.innerHTML = esc(t) + (act ? ` <button class="linkbtn" style="color:inherit;text-decoration:underline;margin-left:8px">${esc(act.label)}</button>` : "");
  el.style.pointerEvents = act ? "auto" : "none";
  if (act) el.querySelector("button").onclick = () => { el.classList.remove("on"); act.fn(); };
  el.style.bottom = $("#sheet").classList.contains("on") ? "120px" : "";
  el.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.classList.remove("on"); el.style.pointerEvents = "none"; }, act ? 5000 : 2300);
}
function openUrl(url) {
  if (!/^https:\/\//.test(url)) return;
  if (window.AndroidBridge && AndroidBridge.open) AndroidBridge.open(url); else window.open(url, "_blank", "noopener");
}
function usage() { const u = load(K.usage, {}); return u.day === today() ? u.n || 0 : 0; }
function takeUsage() { const n = usage(); if (n >= AI_PER_DAY) return false; save(K.usage, {day: today(), n: n + 1}); return true; }

/* ===== 連線：App 裡走原生（AndroidBridge），在電腦瀏覽器測試時用 fetch ===== */
const NET = {seq: 0, wait: {}};
window.__nativeChunk = (id, text) => { const w = NET.wait[id]; if (w && w.onChunk) try { w.onChunk(text); } catch (e) { w.err = e; } };
window.__nativeResp = (id, status, retry, text) => { const w = NET.wait[id]; if (!w) return; delete NET.wait[id]; w.done({status, retry: +retry || 0, text}); };
function netAbortable(signal, id, rej) {
  if (!signal) return;
  const on = () => { if (NET.wait[id]) { delete NET.wait[id]; try { AndroidBridge.abort(id); } catch (e) { /* 舊版 */ } rej(Object.assign(new Error("aborted"), {name: "AbortError"})); } };
  if (signal.aborted) on(); else signal.addEventListener("abort", on, {once: true});
}
function netRequest(method, url, key, body, signal) {   // → {status, retry, text}
  if (window.AndroidBridge) return new Promise((done, rej) => {
    const id = "r" + (++NET.seq);
    NET.wait[id] = {done};
    netAbortable(signal, id, rej);
    AndroidBridge.request(id, method, url, key || "", body || "");
  });
  const h = {}; if (key) { h["x-goog-api-key"] = key; h["Content-Type"] = "application/json"; }
  return fetch(url, {method, headers: h, body: method === "POST" ? body : undefined, signal})
    .then(async r => ({status: r.status, retry: +r.headers.get("Retry-After") || 0, text: await r.text()}))
    .catch(e => { if (e.name === "AbortError") throw e; return {status: 0, retry: 0, text: ""}; });
}
function netStream(url, key, body, onChunk, signal) {   // 一邊收一邊 onChunk(文字)，收完 → {status, retry, text（錯誤內容）}
  if (window.AndroidBridge) return new Promise((done, rej) => {
    const id = "s" + (++NET.seq);
    NET.wait[id] = {done: r => { const w = r; if (holder.err) rej(holder.err); else done(w); }, onChunk};
    const holder = NET.wait[id];
    netAbortable(signal, id, rej);
    AndroidBridge.stream(id, url, key, body);
  });
  return (async () => {
    let r;
    try { r = await fetch(url, {method: "POST", headers: {"x-goog-api-key": key, "Content-Type": "application/json"}, body, signal}); }
    catch (e) { if (e.name === "AbortError") throw e; return {status: 0, retry: 0, text: ""}; }
    if (!r.ok) return {status: r.status, retry: +r.headers.get("Retry-After") || 0, text: await r.text()};
    try {
      if (r.body && r.body.getReader) {
        const rd = r.body.getReader(), dec = new TextDecoder();
        for (;;) { const {done, value} = await rd.read(); if (done) break; onChunk(dec.decode(value, {stream: true})); }
      } else onChunk(await r.text());
    } catch (e) { if (e.name === "AbortError") throw e; return {status: -1, retry: 0, text: ""}; }
    return {status: 200, retry: 0, text: ""};
  })();
}

/* ===== 狀態、換頁（Android 返回鍵） ===== */
const S = {view: "home", stack: [], form: null, step: 0, trip: null, tab: "plan", day: 0, live: null, abort: null, hotel: false, sel: null, undo: null, saveT: 0};

function show(view) {
  closeMenu();
  S.view = view;
  $$(".view").forEach(v => { v.hidden = v.dataset.view !== view; });
  ({home: renderHome, ask: renderAsk, trip: renderTrip, settings: renderSettings})[view]();
}
function go(view) { S.stack.push(S.view); show(view); }
function back() {
  if (S.view === "trip" && S.live && S.live.kind === "plan" && S.abort) { S.abort.abort(); }
  const prev = S.stack.pop() || "home";
  show(prev === S.view ? "home" : prev);
}
window.appBack = () => {
  if ($("#menu") && !$("#menu").hidden) { closeMenu(); return true; }
  if ($("#sheet").classList.contains("on")) { sheetClose(); return true; }
  if (S.view === "ask" && S.step > 0) { S.step--; renderAsk(); return true; }
  if (S.view !== "home") { back(); return true; }
  return false;
};

/* ===== 首頁 ===== */
function tripEmoji(t) { const p = PLACES.find(x => x.name === t.dest?.name); return t.dest?.ico || (p ? p.ico : "🧭"); }
function renderHome() {
  $('.view[data-view="home"] .doodles').innerHTML = DOODLES;
  const trips = getTrips().sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const key = getKey();
  let h = `<div class="hero"><div class="art">${ICON.plane}</div><h2>下一趟去哪裡？</h2>
    <p>選地點、天數和想怎麼玩，AI 幫你一天一天排好，上地圖、算好時間。</p>
    <button class="btn main" data-act="new">＋ 規劃新旅程</button></div>`;
  if (!key) h += `<div class="notice"><span style="font-size:22px">🔑</span><div class="grow">先在設定貼上你自己的 Gemini 金鑰（免費申請），AI 才能幫你排。</div><button class="btn line small" data-act="go-settings">去設定</button></div>`;
  h += `<div class="sect isect"><h3>我的旅程</h3><small>${trips.length ? trips.length + " 趟" : ""}</small></div>`;
  if (!trips.length) h += `<div class="empty">還沒有旅程。排好的行程會自動存在這裡。</div>`;
  if (trips.length) h += `<div class="ig tlist">`;
  trips.forEach((t, i) => {
    const n = t.days.reduce((a, d) => a + d.stops.length, 0);
    const when = t.date ? `${dateLabel(t.date)} 出發` : "不限日期";
    h += `<div class="tcwrap"><button class="tripcard" data-act="open-trip" data-id="${esc(t.id)}"><span class="em" style="background:${dayColor(i)}55">${esc(tripEmoji(t))}</span>
      <span class="grow" style="min-width:0"><b>${esc(t.title || t.dest?.name || "旅程")}</b><small>${t.days.length} 天 · ${n} 站 · ${t.mode === "drive" ? "開車" : "大眾運輸"} · ${when}</small></span></button><button class="tcmore" data-act="trip-card-menu" data-id="${esc(t.id)}" aria-label="更多">⋯</button></div>`;
  });
  if (trips.length) h += `</div>`;
  h += `<p class="hint" style="text-align:center;margin-top:18px">行程規劃 ${VERSION} · 時間、價格都是估計，出發前以官方資訊為準</p>`;
  $("#home-body").innerHTML = h;
}

/* ===== 問答（一步一張卡） ===== */
const ASK = [
  {lbl: "地點", q: "你要去哪裡？"},
  {lbl: "時間和人數", q: "什麼時候、幾個人去？"},
  {lbl: "交通", q: "怎麼移動？"},
  {lbl: "風格與補充", q: "這趟想怎麼玩？"},
];
const WHO = [   // 同行的人：大人、長輩、小孩、幼兒
  {k: "adults", t: "大人", s: "13～64 歲", ico: "🧑"},
  {k: "elders", t: "長輩", s: "65 歲以上", ico: "👴"},
  {k: "kids", t: "小孩", s: "3～12 歲", ico: "🧒"},
  {k: "babies", t: "幼兒", s: "0～2 歲", ico: "👶"},
];
function headCount(f) { return WHO.reduce((a, w) => a + (f[w.k] || 0), 0); }
function whoText(f, sep) {   // 例如「2 大人 · 1 長輩」
  const parts = WHO.filter(w => f[w.k] > 0).map(w => `${f[w.k]} ${w.t}`);
  return parts.join(sep || " · ") || `${f.people || 1} 人`;
}
function formFrom(src) {   // 舊版只有 people：當成都是大人
  const f = Object.assign(newForm(), src || {});
  if (src && src.adults == null) { f.adults = Math.max(1, num(src.people, 2)); f.elders = f.kids = f.babies = 0; }
  f.people = headCount(f) || 1;
  return f;
}
function newForm() {
  return {dest: null, dateMode: "none", date: addDays(today(), 14), days: 3, people: 2, adults: 2, elders: 0, kids: 0, babies: 0, mode: "transit", start: DEF_START, end: DEF_END, origin: "", styles: [], extra: "", budget: 0};
}
const A = {q: "", results: [], searching: false, timer: 0, region: "abroad", ctl: null};
function askSummary(i) {
  const f = S.form;
  if (i === 0) return f.dest ? `${f.dest.name}${f.dest.country ? "，" + f.dest.country : ""}` : "";
  if (i === 1) return `${f.days} 天 · ${f.dateMode === "date" ? dateLabel(f.date) + " 出發" : "不限日期"} · ${whoText(f)}`;
  if (i === 2) return `${f.mode === "drive" ? "開車" : "大眾運輸"} · ${f.start}–${f.end}`;
  return f.styles.join("、") || "都可以";
}
function renderAsk() {
  $('.view[data-view="ask"] .doodles').innerHTML = DOODLES;
  const f = S.form;
  let h = "";
  for (let i = 0; i < S.step; i++) {
    h += `<button class="qdone" data-act="ask-edit" data-i="${i}"><span class="ck">✓</span><span><small>${ASK[i].lbl}</small><b>${esc(askSummary(i))}</b></span><span class="edit">修改</span></button>`;
  }
  h += `<div class="qcard"><div class="qhead"><span class="qnum">${S.step + 1}</span><div><small>${ASK[S.step].lbl}</small><h2>${ASK[S.step].q}</h2></div></div>${askBody(S.step)}</div>`;
  if (S.step === 0) h = `<div style="height:${S.step === 0 ? "12vh" : 0}"></div>` + h;
  $("#ask-body").innerHTML = h;
  const nx = $("#ask-next");
  nx.textContent = S.step === ASK.length - 1 ? "開始排行程" : "繼續";
  nx.disabled = S.step === 0 && !f.dest;
  if (S.step === 0) { const inp = $("#q-dest"); if (inp && !f.dest) setTimeout(() => inp.focus({preventScroll: true}), 60); }
  const sc = $("#ask-scroll"); requestAnimationFrame(() => { sc.scrollTop = S.step === 0 ? 0 : sc.scrollHeight; });
  save(K.draft, {form: f, step: S.step});
}
function askBody(i) {
  const f = S.form;
  if (i === 0) {
    let h = `<label class="search">${ICON.search}<input id="q-dest" type="search" enterkeyhint="search" placeholder="城市或地區，例如 東京、台南" value="${esc(A.q || (f.dest ? f.dest.name : ""))}" autocomplete="off">${A.q ? `<button class="clr" data-act="q-clear">✕</button>` : ""}</label>`;
    h += `<div id="q-res">${destResults()}</div>`;
    return h;
  }
  if (i === 1) {
    return `<div class="seg"><button class="${f.dateMode === "none" ? "on" : ""}" data-act="date-mode" data-v="none">還沒決定</button><button class="${f.dateMode === "date" ? "on" : ""}" data-act="date-mode" data-v="date">指定日期</button></div>
      ${f.dateMode === "date" ? `<label class="field"><span>出發日</span><input class="inp" type="date" id="q-date" value="${esc(f.date)}" min="${today()}"></label>` : ""}
      <div class="stepper"><button data-act="days" data-d="-1" ${f.days <= 1 ? "disabled" : ""} aria-label="少一天">−</button><div class="val"><b>${f.days}</b><span>天</span></div><button data-act="days" data-d="1" ${f.days >= 10 ? "disabled" : ""} aria-label="多一天">＋</button></div>
      <div class="whohead"><b>誰要去</b><small>共 ${headCount(f)} 人</small></div>
      <div class="whogrid">${WHO.map(w => `<div class="who ${f[w.k] ? "on" : ""}"><div class="wt"><span class="wi">${w.ico}</span><span><b>${w.t}</b><small>${w.s}</small></span></div>
        <div class="stepper sm"><button data-act="who" data-k="${w.k}" data-d="-1" ${f[w.k] <= 0 || (w.k === "adults" || w.k === "elders") && f.adults + f.elders <= 1 && f[w.k] === 1 ? "disabled" : ""} aria-label="少一位${w.t}">−</button><div class="val"><b>${f[w.k]}</b></div><button data-act="who" data-k="${w.k}" data-d="1" ${f[w.k] >= 20 || headCount(f) >= 30 ? "disabled" : ""} aria-label="多一位${w.t}">＋</button></div></div>`).join("")}</div>`;
  }
  if (i === 2) {
    const m = (v, ico, t, s) => `<button class="mode ${f.mode === v ? "on" : ""}" data-act="mode" data-v="${v}"><span class="tick">✓</span><div class="mi">${ico}</div><b>${t}</b><small>${s}</small></button>`;
    return `<div class="modes">${m("transit", "🚇", "大眾運輸", "電車、捷運、公車加走路，排在車站附近、不用找停車")}${m("drive", "🚗", "開車", "自駕或租車，可以去比較遠、車站到不了的地方")}</div>
      <div class="row2" style="margin-top:4px"><label class="field"><span>每天幾點出門</span>${timeSel("q-start", f.start)}</label><label class="field"><span>幾點前回住宿</span>${timeSel("q-end", f.end)}</label></div>
      <label class="field"><span>從哪裡出發（選填）</span><input class="inp" id="q-origin" placeholder="${f.mode === "drive" ? "例如 台北市家裡、那霸機場" : "例如 成田機場、台中車站"}" value="${esc(f.origin)}" maxlength="60"></label>`;
  }
  return `<div class="chips">${STYLES.map(s => `<button class="chip ${f.styles.includes(s) ? "on" : ""}" data-act="style" data-v="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    <p class="hint">挑幾個喜歡的，或都不選，交給 AI 挑。</p>
    <div class="lbl">還有什麼要補充？</div>
    <textarea class="inp" id="q-extra" maxlength="200" placeholder="一定要去的地方、喜歡或想避開的事，例如：想去 teamLab、不吃生食、帶長輩走慢一點">${esc(f.extra)}</textarea>
    <div class="count" id="q-count">${f.extra.length} / 200</div>
    <label class="field"><span>預算（整趟、全部人，新台幣，不含機票；選填）</span><input class="inp" id="q-budget" inputmode="numeric" maxlength="8" placeholder="例如 20000" value="${f.budget ? f.budget : ""}"></label>`;
}
function destResults() {
  const f = S.form, q = A.q.trim().toLowerCase();
  if (!q) {
    const list = (A.region === "tw" ? HOT_TW : HOT_ABROAD).map(n => PLACES.find(p => p.name === n));
    return `<div class="lbl">現在最熱門<span class="seg2"><button class="${A.region === "abroad" ? "on" : ""}" data-act="region" data-v="abroad">國外</button><button class="${A.region === "tw" ? "on" : ""}" data-act="region" data-v="tw">台灣</button></span></div>
      <div class="hotgrid">${list.map(p => `<button class="hot ${f.dest && f.dest.name === p.name ? "on" : ""}" data-act="pick-place" data-n="${esc(p.name)}"><span class="e">${p.ico}</span><span><b>${esc(p.name)}</b><small>${esc(p.country)}</small></span></button>`).join("")}</div>`;
  }
  const local = PLACES.filter(p => (p.name + " " + p.country + " " + p.alias).toLowerCase().includes(q)).slice(0, 4);
  let h = `<div class="results">`;
  local.forEach(p => { h += `<button class="res ${f.dest && f.dest.name === p.name ? "on" : ""}" data-act="pick-place" data-n="${esc(p.name)}"><span class="g">${p.ico}</span><span><b>${esc(p.name)}</b><small>${esc(p.country)}</small></span></button>`; });
  A.results.filter(r => !local.some(p => p.name === r.name && p.country === r.country)).slice(0, 5).forEach((r, i) => {
    h += `<button class="res ${f.dest && f.dest.name === r.name && f.dest.sub === r.sub ? "on" : ""}" data-act="pick-osm" data-i="${A.results.indexOf(r)}"><span class="g">🌐</span><span><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></span></button>`;
  });
  h += `<button class="res ${f.dest && f.dest.free && f.dest.name === A.q.trim() ? "on" : ""}" data-act="pick-free"><span class="g">✏️</span><span><b>就用「${esc(A.q.trim())}」</b><small>直接交給 AI 判斷在哪裡</small></span></button>`;
  h += `</div>`;
  if (A.searching) h += `<p class="hint">搜尋中…</p>`;
  return h;
}
function destInput(v) {
  A.q = v;
  if (S.form.dest && S.form.dest.name !== v.trim()) { S.form.dest = null; $("#ask-next").disabled = true; }
  $("#q-res").innerHTML = destResults();
  clearTimeout(A.timer);
  if (A.ctl) A.ctl.abort();
  A.results = [];
  if (v.trim().length < 2) { A.searching = false; return; }
  A.timer = setTimeout(async () => {
    A.searching = true; $("#q-res").innerHTML = destResults();
    const ctl = new AbortController(); A.ctl = ctl;
    try {
      await geoSlot();
      const r = await netRequest("GET", NOMI + "&limit=6&addressdetails=1&q=" + encodeURIComponent(v.trim()), "", "", ctl.signal);
      const arr = r.status === 200 ? JSON.parse(r.text) : [];
      const seen = new Set();
      A.results = arr.map(o => {
        const a = o.address || {};
        const name = o.name || String(o.display_name || "").split(",")[0];
        const country = a.country || "";
        const sub = String(o.display_name || "").split(",").slice(1, 4).map(s => s.trim()).join("，") || country;
        return {name, country, sub, lat: +o.lat, lng: +o.lon};
      }).filter(o => o.name && !seen.has(o.name + o.sub) && seen.add(o.name + o.sub));
    } catch (e) { A.results = []; }
    if (A.ctl === ctl) { A.searching = false; if (S.view === "ask" && S.step === 0) $("#q-res").innerHTML = destResults(); }
  }, 650);
}
function pickDest(d) {
  S.form.dest = d; A.q = ""; A.results = [];
  S.step = 1; renderAsk();
}
function keepTyped() {
  const f = S.form; if (!f) return;
  const v = id => { const el = $("#" + id); return el ? el.value : null; };
  if (v("q-date") != null && v("q-date")) f.date = v("q-date");
  if (v("q-start") && /^\d\d:\d\d$/.test(v("q-start"))) f.start = v("q-start");
  if (v("q-end") && /^\d\d:\d\d$/.test(v("q-end"))) f.end = v("q-end");
  if (v("q-origin") != null) f.origin = v("q-origin").trim().slice(0, 60);
  if (v("q-extra") != null) f.extra = v("q-extra").slice(0, 200);
  if (v("q-budget") != null) f.budget = Math.min(99999999, +String(v("q-budget")).replace(/\D/g, "") || 0);
}
function askNext() {
  keepTyped();
  const f = S.form;
  if (S.step === 0 && !f.dest) { toast("先選一個地方"); return; }
  if (S.step === 1 && f.dateMode === "date" && !f.date) { toast("選一下出發日"); return; }
  if (S.step === 2 && toMin(f.end) - toMin(f.start) < 180) { toast("每天至少留 3 小時玩"); return; }
  if (S.step < ASK.length - 1) { S.step++; renderAsk(); return; }
  startPlan();
}

/* ===== AI（Gemini 串流：一行一個 JSON，收到一行畫一行） ===== */
const SYSTEM = [
  "你是自由行規劃助手，國內外都能排。只回 JSON Lines（一行一個 JSON 物件），不要任何其他文字。全部用繁體中文（台灣用語）。",
  "一定要遵守：",
  "1. 不知道的不要編。不確定存在、不確定還在營業的店家和景點不要寫。",
  "2. name 寫台灣人常用的繁體中文名稱（Google 地圖搜得到）；國外的站另外在 local 寫當地語言的正式名稱（日本寫日文、韓國寫韓文、泰國寫泰文、歐美寫英文或當地文字），台灣的站 local 留空字串。",
  "3. 吃飯的站（早餐、午餐、晚餐、點心、咖啡）一定寫具體店名，選在地知名、開很多年、你很確定還在營業的店，而且在前後景點附近、順路；why 寫招牌菜；alt 給 1 家附近的備選店名。不是吃飯的站 alt 留空字串。",
  "4. 門票、營業時間可能已經舊了：只寫一般情況，App 會提醒使用者出發前確認。景點和餐廳不要寫評分、幾顆星。",
  "5. 住宿：多天的行程先給住的區域（lodging 行），再給每一晚 2～3 家具體的住宿互相比較（hotel 行，飯店、民宿、旅館都可以）。只選你很確定存在、還在營業、口碑好的；Google 評分低於使用者要的最低分的不要推薦，不確定分數的也不要推薦。價格是全部同行的人住一晚的新台幣範圍（一般價格，不要假裝有即時房價）。有長輩或小孩時選適合的（有電梯、家庭房、好停車或近車站）。同一晚的幾家要有差別（例如便宜一點的、評分最高的、離隔天景點最近的），也要順路：離隔天第一站不要太遠。",
  "6. 每天的站照時間順序，也要照地理位置順路排，不要來回跑；從每天出門時間開始，在回住宿時間前結束；排之前自己算每站幾點到：到的時候已經關門、或會超過回住宿時間的站不要排；早餐在早上、午餐 11:30～13:30、晚餐 17:30～19:30。一天 5～8 站（含三餐），不要排太滿。",
  "7. 每一站都給移動時間（從上一站過去，整數分鐘，一般狀況的估計）：transit_min＝搭大眾運輸（含走路、等車、轉乘）的分鐘，drive_min＝開車的分鐘（含找停車），walk＝距離很近、走路就到（大約 1 公里內）就寫 true。每天第 1 站：第 1 天從出發地（沒寫就從市中心或住宿區）過去，之後從前一晚住宿過去。交通是大眾運輸、而且不是走路就到的站，再給 ride：從上一個點到這站怎麼搭，照順序 1～3 段，每段 m 只能是 rail（火車、台鐵、JR、電車）、hsr（高鐵、新幹線）、metro（捷運、地鐵）、tram（輕軌、路面電車）、bus（市區公車）、coach（客運、高速巴士）、ferry（渡輪）、walk（轉乘走路）；line＝路線名稱（例如 台鐵 區間車、高鐵、捷運板南線、公車 紅3、東京Metro銀座線、JR山手線）；dir＝往哪個方向（終點站）；from／to＝上車、下車的站名（Google 地圖搜得到的正式站名）；min＝搭幾分鐘；every＝大約幾分鐘一班；from_lat、from_lng、to_lat、to_lng＝上下車站的座標（小數 4 位）。不確定公車號碼就不要編，line 寫「往○○的公車」。開車的行程不要 ride。",
  "8. 每一站都給 lat、lng（WGS84 十進位度數，小數 4 位）。stay_min 是建議停留分鐘（整數）。fee＝每人門票，吃飯的站是每人一餐大約多少（新台幣整數，免費寫 0）。open、close＝一般營業時間（例如 09:00、17:00；24 小時或沒有固定時間就空字串），closed＝固定公休日（例如 週一，沒有就空字串）。",
  "9. why 一句話 25 字以內。",
  "11. 每一站都要在目的地這一帶（同一個縣市或附近，開車 1 小時內）；出發地只是起點，不要把站排在出發地附近，除非是順路、在往目的地的路上。",
  "12. 一定要把每一天都排完，從第 1 天排到最後一天，每天都要有站，不要只排第 1 天就停。",
  "13. 每天都要排早餐：那天第 1 站是早餐（type 早餐），選住宿附近或往第一個景點順路、早上有開的在地早餐店（台灣可以是早餐店、豆漿店；日本可以是咖啡廳早餐、定食、麵包店；其他國家選當地人常吃的），stay_min 30～45。只有那天出門時間在 10:30 以後才可以不排早餐。",
  "10. type 只能是：景點、自然、博物館、歷史、購物、市集、夜景、早餐、午餐、晚餐、點心、咖啡。",
  "",
  "輸出格式：JSON Lines。一個物件寫在同一行，寫完換行；不要 [ ]、不要 ```、不要其他文字。每行有 k 欄位，照下面順序輸出：",
  '{"k":"title","title":"行程名稱（12 字以內，例如 東京三日遊）","summary":"關於這趟旅程，2～3 句，說整體安排和亮點"}',
  '{"k":"day","day":1,"title":"這天的主題（20 字以內）"}',
  '{"k":"stop","day":1,"name":"名稱","local":"當地語言名稱","type":"類型","stay_min":90,"why":"一句為什麼去","alt":"","transit_min":20,"drive_min":15,"walk":false,"lat":35.7148,"lng":139.7967,"fee":0,"open":"09:00","close":"17:00","closed":"","ride":[{"m":"metro","line":"東京Metro銀座線","dir":"淺草","from":"上野站","to":"淺草站","min":5,"every":3,"from_lat":35.7113,"from_lng":139.7770,"to_lat":35.7107,"to_lng":139.7977}]}',
  "（先第 1 天的 day 行和它全部的 stop 行，再第 2 天的 day 行和 stop 行…）",
  '{"k":"lodging","area":"建議住的區域","nights":"第 1～2 晚","price_min":每晚最低新台幣,"price_max":每晚最高新台幣,"why":"一句為什麼住這區","lat":緯度,"lng":經度}（每個住宿區域一行；1 天的行程不要這行）',
  '{"k":"hotel","night":1,"name":"住宿名稱（Google 地圖搜得到）","local":"當地語言名稱","kind":"飯店","area":"在哪一區","price_min":2800,"price_max":3600,"rating":4.5,"why":"一句為什麼選這家","elder":true,"kids":true,"lat":緯度,"lng":經度}（每晚 2～3 行，從第 1 晚到最後一晚；rating 是你知道的 Google 評分；elder／kids＝適不適合長輩／小孩；1 天的行程不要這行）',
  '{"k":"food","name":"必吃的店或料理","dish":"招牌","area":"在哪一區","why":"一句"}（4～6 行）',
  '{"k":"notes","notes":["出發前須知 3～5 條：入境／簽證、交通票卡、付款換錢、插頭電壓、天氣穿著、開車規定；台灣行程寫台灣相關的"]}',
  '{"k":"pack","items":["依目的地和季節的打包建議，6～10 項，每項 12 字以內"]}',
  '{"k":"costs","transport":{"min":0,"max":0},"food":{"min":0,"max":0},"tickets":{"min":0,"max":0},"lodging":{"min":0,"max":0},"note":"一句說明"}（全部人、全部天數的合計，新台幣整數，不含機票）',
].join("\n");

function memberTips(f) {   // 有長輩、小孩、幼兒時，排行程要注意的事
  const t = [];
  if (f.elders > 0) t.push("有長輩：步調放慢，每天少 1～2 站；少爬坡、少階梯、少長距離走路；每 1～2 小時安排能坐下休息的地方（咖啡、餐廳、室內景點）；停留時間給寬一點；晚上不要太晚。");
  if (f.kids > 0) t.push("有小孩：多排親子友善的景點（動物、互動、遊樂設施、可以跑跳的公園）；吃飯時間準時，選小孩也能吃的店；下午留一段休息；why 可以提到小孩會喜歡的地方。");
  if (f.babies > 0) t.push("有幼兒：選推車好走、有哺乳室或尿布台的地方；中午到下午留午睡時間；不要排太晚；車程不要太長。");
  return t.length ? ["同行的人要注意：", ...t] : [];
}
function formText(f, mode) {
  return [
    `目的地：${f.dest.name}${f.dest.country ? "（" + f.dest.country + "）" : ""}${f.dest.sub ? "，" + f.dest.sub : ""}`,
    `日期：${f.dateMode === "date" ? f.date + " 出發（考慮那時候的季節和天氣）" : "還沒決定"}`,
    `天數：${f.days} 天`,
    `同行：${whoText(f, "、")}（共 ${headCount(f) || f.people} 人）`,
    ...memberTips(f),
    `交通：${mode === "drive" ? "開車（自駕或租車）。要考慮停車；國外開車要提醒國際駕照和當地交通規則。" : "大眾運輸（電車、捷運、公車、步行）。站跟站之間要搭得到車，不要排只有開車才到得了的地方。"}`,
    `每天 ${f.start} 出門，${f.end} 前回住宿`,
    `出發地：${f.origin || "沒寫"}`,
    `預算：${f.budget ? `整趟大約 NT$${money(f.budget)}（全部人、不含機票），住宿和餐廳照這個挑` : "沒設定"}`,
    `住宿評分：只推薦 Google 評分 ${minRate().toFixed(1)} 以上的`,
    ...(f.wxText ? [f.wxText] : []),
    `想怎麼玩：${f.styles.join("、") || "都可以"}`,
    `補充：${f.extra || "沒有"}`,
  ].join("\n");
}

function parseLine(line) {
  let t = line.trim().replace(/^```(json)?/i, "").replace(/```$/, "").trim().replace(/,$/, "");
  if (!t) return [];
  if (t[0] !== "{" && t[0] !== "[") { const i = t.indexOf("{"); if (i < 0) return []; t = t.slice(i); }
  try { const j = JSON.parse(t); return Array.isArray(j) ? j : [j]; } catch (e) { return []; }
}
function allObjects(text) {   // 備用：AI 沒照一行一個寫，就把全文每個最外層 { } 撈出來
  const out = [];
  let depth = 0, start = -1, inStr = false, escp = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (escp) escp = false; else if (c === "\\") escp = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") { if (depth === 0) start = i; depth++; }
    else if (c === "}" && depth > 0) { depth--; if (depth === 0) { try { out.push(JSON.parse(text.slice(start, i + 1))); } catch (e) { /* 跳過 */ } } }
  }
  return out;
}
function sseReader(onText) {   // 把 Gemini 的 SSE 一段一段餵進來：每個 data: {…} 取出文字
  let buf = "", data = [];
  const st = {fin: ""};
  const flush = () => {
    if (!data.length) return;
    const raw = data.join("\n"); data = [];
    let j; try { j = JSON.parse(raw); } catch (e) { return; }
    if (j.error) throw new Error(j.error.message || "AI 回了錯誤");
    const c = (j.candidates || [])[0] || {};
    const t = (c.content?.parts || []).filter(p => !p.thought).map(p => p.text || "").join("");
    if (t) onText(t);
    if (c.finishReason) st.fin = c.finishReason;
  };
  st.feed = chunk => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      let line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (!line) flush(); else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
  };
  st.end = () => { st.feed("\n"); flush(); };
  return st;
}

// 跑一次 AI：take(物件) 每收到一行就呼叫；回傳 {fin, text}；失敗丟出含 wait／needKey／detail 的錯誤（訊息是白話中文）
// Gemini 忙線（503、需求太高）或每分鐘次數到上限：倒數後自動再試 3 次，每次把模型清單再輪一遍；AI 次數只算 1 次
async function runAI(system, prompt, take, signal, maxTok, free) {
  const key = getKey();
  if (!key) throw Object.assign(new Error("還沒輸入 Gemini 金鑰：先到設定貼上。"), {needKey: true});
  if (!free && !takeUsage()) throw Object.assign(new Error(`今天已經用 AI ${AI_PER_DAY} 次了（一天最多 ${AI_PER_DAY} 次，免得把免費額度用光），明天再來。`), {noRetry: true});
  let P;
  for (let n = 0; ; n++) {
    P = await aiPass(key, system, prompt, take, signal, maxTok);
    if (P.ok) return P.ok;
    const k = P.kinds;
    const again = !k.has("key") && (k.has("busy") || k.has("minute")) && n < AI_RETRY.length;
    if (!again) break;
    const sec = Math.min(60, Math.max(AI_RETRY[n], k.has("minute") && !k.has("busy") ? P.wait : 0));
    const r = await aiWait(sec, n + 1, k.has("busy") ? "busy" : "minute", signal);
    if (r === "abort") throw Object.assign(new Error("取消了"), {name: "AbortError"});
    if (r === "cancel") { P.cancelled = true; break; }
  }
  throw aiFail(P);
}
function aiKind(st, txt) {   // 這次失敗是哪一種：busy 忙線、minute 每分鐘上限、day 今天額度用完、net 沒網路、key 金鑰、long／format／other
  const t = String(txt || "");
  if (st === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(t)) return quotaKind(t).day ? "day" : "minute";
  if ([500, 502, 503, 504].includes(st) || /high demand|overload|UNAVAILABLE|try again later|DEADLINE|timed? ?out|INTERNAL|太慢/i.test(t)) return "busy";
  if (st === 0 || /fetch|network|連不上|ERR_|Failed to/i.test(t)) return "net";
  return "other";
}
function aiMsgOf(text) {   // 從 Gemini 的錯誤內容取出英文原文（放在「詳細」）
  try { const j = JSON.parse(text); return (j.error && (j.error.message || j.error.status)) || ""; } catch (e) { return String(text || "").slice(0, 200); }
}
async function aiPass(key, system, prompt, take, signal, maxTok) {   // 把模型清單輪一遍
  const P = {kinds: new Set(), wait: 0, detail: [], last: ""};
  const fail = (m, kind, raw) => { P.kinds.add(kind); P.last = kind; P.detail.push(`${m}：${raw}`); };
  for (const m of AI_MODELS) {
    if (AI_GONE.has(m) && m !== AI_MODELS[AI_MODELS.length - 1]) continue;
    const body = JSON.stringify({
      systemInstruction: {parts: [{text: system}]},
      contents: [{role: "user", parts: [{text: prompt}]}],
      generationConfig: Object.assign({temperature: 0.5, maxOutputTokens: maxTok || 9000}, AI_THINK[m] ? {thinkingConfig: AI_THINK[m]} : {}),
    });
    const ctl = new AbortController(), isLast = m === AI_MODELS[AI_MODELS.length - 1];
    let slow = false, timer = 0, got = 0, text = "", line = "";
    const onOuter = () => ctl.abort();
    if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener("abort", onOuter); }
    if (!isLast) timer = setTimeout(() => { slow = true; ctl.abort(); }, FIRST_MS);
    const sse = sseReader(t => {
      clearTimeout(timer);
      text += t; line += t;
      let i;
      while ((i = line.indexOf("\n")) >= 0) { parseLine(line.slice(0, i)).forEach(o => { if (take(o)) got++; }); line = line.slice(i + 1); }
    });
    try {
      const r = await netStream(AI_API(m), key, body, ch => sse.feed(ch), ctl.signal);
      if (r.status !== 200 && r.status !== -1) {
        const raw = (r.status ? "HTTP " + r.status : "連不上網路") + (aiMsgOf(r.text) ? " " + aiMsgOf(r.text) : "");
        if (r.status === 404) { AI_GONE.add(m); fail(m, "other", raw); continue; }
        if (r.status === 400 && !/API.?key|API_KEY/i.test(r.text || "")) { fail(m, "other", raw); continue; }   // 這個模型不支援某個設定：換下一個
        if (r.status === 400 || r.status === 401 || r.status === 403) throw Object.assign(new Error("Gemini 金鑰不對或沒開權限：到設定重新貼上。"), {needKey: true, detail: raw});
        const k = aiKind(r.status, r.text);
        if (k === "minute") P.wait = Math.max(P.wait, r.retry || quotaKind(r.text).sec || 60);
        fail(m, k, raw);
        continue;
      }
      sse.end();
      if (line.trim()) parseLine(line).forEach(o => { if (take(o)) got++; });
      if (!got && text.trim()) allObjects(text).forEach(o => { if (take(o)) got++; });
      if (got) { AI_LAST = m; P.ok = {fin: r.status === -1 || !sse.fin ? "CUT" : sse.fin, text}   /* 工廠改（12/19）：Lite 常回到一半就斷、連結束原因都沒給，當成斷掉，接著補 */; return P; }
      fail(m, sse.fin === "MAX_TOKENS" ? "long" : text.trim() ? "format" : "busy", sse.fin === "MAX_TOKENS" ? "MAX_TOKENS" : text.trim() ? "格式不對" : "回了空白");
    } catch (e) {
      if (slow && !(signal && signal.aborted) && !got) { fail(m, "busy", `超過 ${FIRST_MS / 1000} 秒沒回應`); continue; }
      if (e.needKey || e.name === "AbortError") throw e;
      if (got) { P.ok = {fin: "CUT", text}; return P; }
      const k = aiKind(0, e.message);
      if (k === "minute") P.wait = Math.max(P.wait, quotaKind(e.message).sec || 60);
      fail(m, k === "net" && !/fetch|network|ERR_|Failed to/i.test(e.message || "") ? "other" : k, e.message || "不明錯誤");
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onOuter);
    }
  }
  return P;
}
function aiFail(P) {   // 白話中文的錯誤；英文原文放 detail
  const k = P.kinds, detail = P.detail.join("\n");
  const msg = P.cancelled && k.has("busy") ? "你取消了自動再試。Gemini 現在很忙，過幾分鐘再按「再試一次」。"
    : k.has("busy") ? "Gemini 現在太忙，過幾分鐘再按「再試一次」。"
    : k.has("minute") ? quotaText({sec: P.wait || 60})
    : k.has("day") ? quotaText({day: true})
    : k.has("long") ? "AI 回的行程太長被截斷了，再試一次，或把天數減少。"
    : k.has("format") ? "AI 回的內容讀不懂，再試一次。"
    : k.has("net") ? "連不到 Gemini：看看有沒有網路。"
    : "AI 這次沒有回應，等一下再按「再試一次」。";
  const wait = !k.has("busy") && k.has("minute") ? Math.min(60, P.wait || 60) : 0;
  return Object.assign(new Error(msg), {wait, detail});
}
function aiWait(sec, n, why, signal) {   // 倒數後自動再試；可以取消 → "go"／"cancel"／"abort"
  return new Promise(done => {
    let el = $("#aiwait");
    if (!el) { el = document.createElement("div"); el.id = "aiwait"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    let left = sec, tm = 0;
    const end = r => { clearInterval(tm); el.classList.remove("on"); if (signal) signal.removeEventListener("abort", onAb); S.aiWait = null; done(r); };
    const onAb = () => end("abort");
    const draw = () => {
      S.aiWait = {left, n, of: AI_RETRY.length, why};
      el.innerHTML = `<span class="ico">⏳</span><span class="tx">${why === "busy" ? "Gemini 有點忙" : "Gemini 每分鐘的次數到上限"}，<b>${left}</b> 秒後自動再試（第 ${n} 次，共 ${AI_RETRY.length} 次）</span><button class="btn line small" type="button">取消</button>`;
      el.querySelector("button").onclick = () => end("cancel");
    };
    if (signal) { if (signal.aborted) return end("abort"); signal.addEventListener("abort", onAb); }
    draw(); el.classList.add("on");
    tm = setInterval(() => { left--; if (left <= 0) end("go"); else { S.aiWait.left = left; const b = el.querySelector("b"); if (b) b.textContent = left; } }, 1000);
  });
}

function quotaKind(text) {   // Gemini 429 的內容：PerDay＝今天額度用完；其他（PerMinute）＝每分鐘次數到了
  const t = String(text || ""), m = /"retryDelay":\s*"([\d.]+)s"/.exec(t);
  return {day: /PerDay/i.test(t), sec: m ? Math.ceil(parseFloat(m[1])) : 0};
}
function quotaText(q) {
  if (q.day) return "Gemini 今天的免費額度用完了，明天再試（台灣時間大約下午 4 點重置，夏天是 3 點）。";
  const s = q.sec || 60;
  return `Gemini 每分鐘能用的次數到上限了，等${s >= 50 && s <= 70 ? "約 1 分鐘" : ` ${s} 秒`}再試。`;
}

/* ===== 行程資料 ===== */
function blankTrip(f) {
  return {id: uid(), created: Date.now(), updated: Date.now(), title: "", summary: "", dest: f.dest, form: JSON.parse(JSON.stringify(f)),
    date: f.dateMode === "date" ? f.date : "", mode: f.mode, people: headCount(f) || f.people, days: [], lodging: [], foods: [], notes: [], pack: [], costs: null, hotels: [], budget: f.budget || 0};
}
function blankDay(t) { return {title: "", mode: t.mode, start: t.form.start, end: t.form.end, stops: []}; }
function makeStop(o, near) {
  const name = String(o.name || "").trim(); if (!name) return null;
  const s = {id: uid(), name: name.slice(0, 60), local: String(o.local || "").trim().slice(0, 80), type: TYPES[o.type] ? o.type : "景點",
    stay: clamp(num(o.stay_min, 60) || 60, 10, 600), why: String(o.why || "").slice(0, 80), alt: String(o.alt || "").trim().slice(0, 40),
    leg: {t: num(o.transit_min, -1), d: num(o.drive_min, -1), w: o.walk === true || o.walk === "true", prev: null, est: false}};
  if (o.fee !== undefined && o.fee !== "" && Number.isFinite(Number(o.fee))) s.fee = Math.min(num(o.fee), 100000);
  const hm = v => /^\d{1,2}:\d{2}$/.test(String(v || "").trim()) ? String(v).trim().padStart(5, "0") : "";
  if (hm(o.open) && hm(o.close)) { s.open = hm(o.open); s.close = hm(o.close); }
  if (o.closed) s.closed = String(o.closed).slice(0, 20);
  const ride = rideFrom(o.ride, near); if (ride) s.leg.ride = ride;
  const lat = Number(o.lat), lng = Number(o.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)
      && (!near || km(near, {lat, lng}) < 400)) { s.lat = Math.round(lat * 1e5) / 1e5; s.lng = Math.round(lng * 1e5) / 1e5; s.geo = "ai"; }
  return s;
}
const RIDE_M = ["walk", "rail", "hsr", "metro", "tram", "bus", "coach", "ferry", "other"];
function rideFrom(arr, near) {   // AI 給的「怎麼搭」：最多 4 段
  if (!Array.isArray(arr)) return null;
  const pt = (n, a, b) => { const lat = Number(a), lng = Number(b), o = {n: String(n || "").trim().slice(0, 40)};
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) && (!near || km(near, {lat, lng}) < 400)) { o.lat = Math.round(lat * 1e5) / 1e5; o.lng = Math.round(lng * 1e5) / 1e5; }
    return o; };
  const out = arr.slice(0, 4).map(r => {
    if (!r || typeof r !== "object") return null;
    const m = RIDE_M.includes(String(r.m).toLowerCase()) ? String(r.m).toLowerCase() : "other";
    const x = {m, line: String(r.line || "").trim().slice(0, 30), dir: String(r.dir || "").trim().slice(0, 24), from: pt(r.from, r.from_lat, r.from_lng), to: pt(r.to, r.to_lat, r.to_lng),
      min: clamp(Math.round(num(r.min, 10)) || 10, 1, 600), every: clamp(Math.round(num(r.every, 0)), 0, 240)};
    if (m !== "walk" && !x.line && !x.from.n) return null;
    return x;
  }).filter(Boolean);
  return out.some(x => x.m !== "walk") ? out : null;
}
function addItem(T, o, maxDay, only) {   // 收到 AI 的一行就放進行程；only＝重排某一天時只收那一天
  if (!o || typeof o !== "object") return false;
  const k = String(o.k || "").trim().toLowerCase();
  const di = Math.min(Math.max(num(o.day, 1), 1), maxDay) - 1;
  const ensure = () => { while (T.days.length <= di) T.days.push(blankDay(T)); return T.days[di]; };
  if (only != null && k !== "stop" && k !== "day") return false;
  if (only != null && di !== only) return false;
  if (k === "title") { const t = String(o.title || "").trim(); if (t) T.title = t.slice(0, 24); T.summary = String(o.summary || "").slice(0, 400); return !!t; }
  if (k === "day") { ensure().title = String(o.title || "").slice(0, 40); return true; }
  if (k === "stop") {
    const s = makeStop(o, T.dest && hasPos(T.dest) ? T.dest : null); if (!s) return false;
    if (T.days.some(x => x && x.stops.some(y => y.name === s.name))) return false;   // 接著排時 AI 重複的站不要
    const d = ensure();
    d.stops.push(s);
    S.lastNew = s.id;
    return true;
  }
  if (k === "lodging") {
    if (!o.area) return false;
    if (T.lodging.some(x => x.area === String(o.area).slice(0, 30))) return false;
    const l = {area: String(o.area).slice(0, 30), nights: String(o.nights || "").slice(0, 20), min: num(o.price_min), max: Math.max(num(o.price_min), num(o.price_max)), why: String(o.why || "").slice(0, 80)};
    const lat = Number(o.lat), lng = Number(o.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) { l.lat = lat; l.lng = lng; }
    T.lodging.push(l); return true;
  }
  if (k === "hotel") {
    const n = num(o.night, 0), name = String(o.name || "").trim().slice(0, 50);
    if (!name || n < 1 || n > maxDay - 1) return false;
    if (!T.hotels) T.hotels = [];
    let H = T.hotels.find(x => x.night === n);
    if (!H) { H = {night: n, opts: [], pick: -1}; T.hotels.push(H); T.hotels.sort((a, b) => a.night - b.night); }
    if (H.opts.length >= 3 || H.opts.some(x => x.name === name)) return false;
    const r = Number(o.rating), h = {id: uid(), name, local: String(o.local || "").trim().slice(0, 60), kind: String(o.kind || "住宿").slice(0, 8), area: String(o.area || "").slice(0, 30),
      min: num(o.price_min), max: Math.max(num(o.price_min), num(o.price_max)), rating: Number.isFinite(r) && r > 0 && r <= 5 ? Math.round(r * 10) / 10 : null,
      why: String(o.why || "").slice(0, 60), elder: o.elder === true || o.elder === "true", kids: o.kids === true || o.kids === "true"};
    const lat = Number(o.lat), lng = Number(o.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) && (!T.dest || !hasPos(T.dest) || km(T.dest, {lat, lng}) < 400)) { h.lat = lat; h.lng = lng; h.geo = "ai"; }
    H.opts.push(h); return true;
  }
  if (k === "flights") { const P = typeof flPlanFrom === "function" ? flPlanFrom(o, T) : null; if (!P || T.flightPlan) return false; T.flightPlan = P; return true; }
  if (k === "food") { if (!o.name || T.foods.length >= 8 || T.foods.some(x => x.name === String(o.name).slice(0, 40))) return false; T.foods.push({name: String(o.name).slice(0, 40), dish: String(o.dish || "").slice(0, 40), area: String(o.area || "").slice(0, 30), why: String(o.why || "").slice(0, 80)}); return true; }
  if (k === "notes") { const a = Array.isArray(o.notes) ? o.notes : []; T.notes = T.notes.concat(a.map(x => String(x).slice(0, 160))).slice(0, 6); return a.length > 0; }
  if (k === "pack") { const a = Array.isArray(o.items) ? o.items : []; a.forEach(x => { const t = String(x).slice(0, 30).trim(); if (t && !T.pack.some(p => p.t === t)) T.pack.push({t, on: false}); }); return a.length > 0; }
  if (k === "costs") {
    const r = c => ({min: num(c?.min), max: Math.max(num(c?.min), num(c?.max))});
    T.costs = {transport: r(o.transport), food: r(o.food), tickets: r(o.tickets), lodging: r(o.lodging), note: String(o.note || "").slice(0, 100)};
    return true;
  }
  return false;
}
function finishTrip(T) {
  T.days = T.days.filter(d => d && d.stops.length);
  if (typeof applyFlights === "function") applyFlights(T);   // 出國：去程、回程航班排進第 1 天第一站和最後一天最後一站
  T.days.forEach((d, i) => { if (!d.title) d.title = `第 ${i + 1} 天`; d.stops.forEach((s, j) => { s.leg.prev = j ? d.stops[j - 1].id : "start"; }); fixLegs(T, i); });
  const extra = [...PACK_BASE, ...(T.dest && !isTW(T.dest) ? PACK_ABROAD : []), ...(T.mode === "drive" ? PACK_DRIVE : PACK_TRANSIT)];
  extra.forEach(t => { if (!T.pack.some(p => p.t === t)) T.pack.push({t, on: false}); });
}

/* ===== 移動時間、每站時間 ===== */
function estLeg(a, b) {   // 兩點直線距離 → 大約分鐘（換順序、加站時用）
  const k = km(a, b);
  const walk = Math.max(3, Math.round(k * 1.25 / 4.6 * 60));
  const transit = k <= 1.1 ? walk : Math.round(9 + Math.min(k, 10) * 1.3 / 18 * 60 + Math.max(0, k - 10) * 1.3 / 50 * 60);
  const drive = Math.max(5, Math.round(5 + Math.min(k, 6) * 1.35 / 28 * 60 + Math.max(0, k - 6) * 1.25 / 70 * 60));
  return {t: transit, d: drive, w: k <= 1.1, km: k};
}
function prevPoint(T, di, i) {   // 這一站的上一個點：前一站；每天第一站＝前一晚住宿（有座標的話）
  const d = T.days[di];
  if (i > 0) return d.stops[i - 1];
  const L = lodgeFor(T, di - 1);
  if (L && hasPos(L)) return L;
  if (di === 0 && hasPos(T.originPos)) return T.originPos;
  const L0 = di === 0 ? lodgeFor(T, 0) : null;   // 第 1 天沒寫出發地：從第 1 晚住的地方出發（開車、大眾運輸的時間才算得出來）
  return L0 && hasPos(L0) ? L0 : null;
}
function fixLegs(T, di) {   // 前一站換了的站，用直線距離重算移動時間（AI 給的保留）
  const d = T.days[di];
  d.stops.forEach((s, i) => {
    const key = i ? d.stops[i - 1].id : "start";
    const p = prevPoint(T, di, i);
    if (s.leg.prev === key && s.leg.t >= 0 && s.leg.d >= 0) {   // AI 給的時間：跟距離差太多（例如 66 公里寫 20 分）就照距離改
      if (s.leg.est && p && hasPos(p) && hasPos(s)) { const e = estLeg(p, s); Object.assign(s.leg, {t: e.t, d: e.d, w: e.w}); }   // 估的：地圖位置更新後重估
      else if (!s.leg.est && p && hasPos(p) && hasPos(s)) {
        const e = estLeg(p, s);
        const off = (v, x, hi) => v < x * 0.55 - 3 || v > x * hi + 45;
        if (off(s.leg.d, e.d, 2.5)) { s.leg.d = e.d; s.leg.fixed = true; }
        if (off(s.leg.t, e.t, 3)) { s.leg.t = e.t; s.leg.w = e.w; s.leg.fixed = true; }
      }
      return;
    }
    if (s.leg.prev !== key) { delete s.leg.ride; delete s.leg.tr; }   // 上一站換了：原本的搭法不能用
    if (p && hasPos(p) && hasPos(s)) { const e = estLeg(p, s); Object.assign(s.leg, {t: e.t, d: e.d, w: e.w, est: true}); }
    else if (s.leg.prev !== key) Object.assign(s.leg, {t: i ? 25 : 20, d: i ? 20 : 20, w: false, est: true});
    s.leg.prev = key;
  });
}
function legMin(s, mode) {
  let v = mode === "drive" ? s.leg.d : (s.leg.w ? Math.min(s.leg.t, 25) : s.leg.t);
  if (v < 0) v = 20;
  if (mode !== "drive" && !s.leg.w && s.leg.ride) v = Math.max(v, rideSum(s.leg.ride));
  return v;
}
const rideSum = r => r.reduce((a, x, i) => a + x.min + (i && x.m !== "walk" && r[i - 1].m !== "walk" ? 3 : 0), 0);
function dayTimes(T, di) {   // 每站到達、離開的時間（分鐘）；大眾運輸有查到班表就照那班車
  const d = T.days[di]; let t = toMin(d.start), last = t, fl = null;
  const out = d.stops.map((s, i) => {
    if (s.fl && s.fl.dir === "out") {   // 去程航班：落地時間（當地）＋出關、領行李
      const arr = toMin(s.fl.arr), dep = arr + s.stay; t = dep; last = dep; return {arr, dep, go: arr, tr: null, fl: true};
    }
    const tr = d.mode !== "drive" && !s.leg.w ? ttUse(T, di, i, s, t) : null;
    const arr = tr ? Math.max(t + 1, tr.arr) : t + legMin(s, d.mode);
    if (s.fl && s.fl.dir === "back") {   // 回程：到機場的時間，等到起飛
      const fd = toMin(s.fl.dep), dep = Math.max(arr, fd);
      fl = {arr, fd, tight: arr > fd - 120}; const o = {arr, dep, go: t, tr, fl: true}; t = dep; last = Math.max(last, Math.min(arr, fd)); return o;
    }
    const dep = arr + s.stay;
    const o = {arr, dep, go: t, tr}; t = dep; last = dep; return o;
  });
  return {list: out, end: t, late: last > toMin(d.end), fl};
}
function lodgeFor(T, di) {   // 第 di 天晚上住哪（從 nights 文字對應，對不到就用最後一個）
  if (di < 0 || di >= T.days.length - 1) return null;
  const n = di + 1, H = hotelPick(T, n);
  if (H) {   // 選好的那家住宿
    const area = hasPos(H) ? null : T.lodging.find(l => hasPos(l));
    return {area: H.name, nights: `第 ${n} 晚`, lat: hasPos(H) ? H.lat : area ? area.lat : undefined, lng: hasPos(H) ? H.lng : area ? area.lng : undefined, hotel: H};
  }
  if (!T.lodging.length) return null;
  const hit = T.lodging.find(l => { const m = /(\d+)\D+(\d+)/.exec(l.nights || ""), one = /(\d+)/.exec(l.nights || ""); return m ? n >= +m[1] && n <= +m[2] : one ? +one[1] === n : false; });
  return hit || T.lodging[Math.min(T.lodging.length - 1, Math.floor(di * T.lodging.length / Math.max(1, T.days.length - 1)))];
}

/* ===== 住宿比較 ===== */
function hotelShown(T, night) {   // 這晚可以列的住宿：評分到最低分以上的；回傳 {list, hidden}
  const H = (T.hotels || []).find(x => x.night === night); if (!H) return {H: null, list: [], hidden: 0};
  const min = minRate(), list = H.opts.filter(h => h.rating != null && h.rating >= min - 1e-9);
  return {H, list, hidden: H.opts.length - list.length};
}
function hotelPick(T, night) {   // 這晚選的那家（沒選就用評分最高、一樣就便宜的）
  const {H, list} = hotelShown(T, night); if (!H || !list.length) return null;
  const chosen = H.opts[H.pick];
  if (chosen && list.includes(chosen)) return chosen;
  return list.slice().sort((a, b) => b.rating - a.rating || mid(a) - mid(b))[0];
}
const mid = h => h.max ? (h.min + h.max) / 2 : h.min || 0;
function nextStart(T, night) { const d = T.days[night]; return d && d.stops.find(s => hasPos(s)) || null; }   // 第 night 晚住完，隔天第一個有位置的站
function hotelUrlOne(T, h, night) {   // Booking：搜這家，帶日期、人數，只看 8 分以上
  const ss = `${h.local || h.name} ${T.dest && !isTW(T.dest) ? T.dest.name : ""}`.trim();
  let u = "https://www.booking.com/searchresults.zh-tw.html?ss=" + encodeURIComponent(ss) + "&no_rooms=1&nflt=" + encodeURIComponent("review_score=80");
  const f = formFrom(T.form);
  u += "&group_adults=" + Math.max(1, f.adults + f.elders) + "&group_children=" + (f.kids + f.babies);
  for (let i = 0; i < f.kids; i++) u += "&age=8";
  for (let i = 0; i < f.babies; i++) u += "&age=1";
  if (T.date) u += "&checkin=" + addDays(T.date, night - 1) + "&checkout=" + addDays(T.date, night);
  return u;
}

/* ===== 預算 ===== */
function payers(T) { const f = formFrom(T.form || {}); const n = f.adults + f.elders + f.kids * 0.5; return n > 0 ? n : (T.people || 2); }
function dayCost(T, di) {   // 這天大概花多少：交通、門票、吃、住（新台幣）
  const d = T.days[di], tw = isTW(T.dest), pay = payers(T), nd = T.days.length || 1;
  let move = 0, tickets = 0, food = 0, tGuess = false, fGuess = false;
  d.stops.forEach((s, i) => {
    if (s.fl && s.fl.dir === "out") return;   // 去程航班：機票另外算
    const p = prevPoint(T, di, i), k = p && hasPos(p) && hasPos(s) ? km(p, s) : (i ? 3 : 8);
    if (d.mode === "drive") move += k * 1.3 * (tw ? 3 : 4) + (isMeal(s) ? 0 : tw ? 30 : 100);
    else if (!s.leg.w) move += (tw ? Math.max(20, 15 + k * 2) : Math.max(60, 50 + k * 5)) * pay;
    const avg = c => c ? (c.min + c.max) / 2 / nd : null;
    if (s.fl) return;   // 回程航班：只算去機場的車資
    if (isMeal(s)) { if (s.fee != null) food += s.fee * pay; else { fGuess = true; food += (/早餐|點心|咖啡/.test(s.type) ? (tw ? 120 : 250) : (tw ? 300 : 500)) * pay; } }
    else if (s.fee != null) tickets += s.fee * pay;
    else { tGuess = true; tickets += T.costs ? (avg(T.costs.tickets) || 0) / Math.max(1, d.stops.filter(x => !isMeal(x) && !x.fl).length) : 0; }
  });
  let stay = 0;
  if (di < T.days.length - 1) { const H = hotelPick(T, di + 1), L2 = lodgeFor(T, di); stay = H ? mid(H) : L2 && L2.max ? (L2.min + L2.max) / 2 : 0; }
  const r = x => Math.round(x / 10) * 10;
  const c = {move: r(move), tickets: r(tickets), food: r(food), stay: r(stay), guess: tGuess || fGuess};
  c.total = c.move + c.tickets + c.food + c.stay;
  return c;
}
function seats(T) { const f = formFrom(T.form || {}); const n = f.adults + f.elders + f.kids + f.babies * 0.1; return n > 0 ? n : (T.people || 2); }
function flightCost(T) {   // 選了的機票：每人來回 × 人數（幼兒算 1 成）
  const F = T.flights, x = F && F.items && F.items[F.pick];
  return x ? Math.round(mid({min: x.min, max: x.max}) * seats(T) / 10) * 10 : 0;
}
function tripCost(T) {
  const days = T.days.map((_, i) => dayCost(T, i));
  const tot = days.reduce((a, c) => ({move: a.move + c.move, tickets: a.tickets + c.tickets, food: a.food + c.food, stay: a.stay + c.stay, total: a.total + c.total}), {move: 0, tickets: 0, food: 0, stay: 0, total: 0});
  let save = 0;   // 每晚都選最便宜的可以省多少
  (T.hotels || []).forEach(H => { const {list} = hotelShown(T, H.night), p = hotelPick(T, H.night); if (p && list.length) save += mid(p) - Math.min(...list.map(mid)); });
  tot.flight = flightCost(T); tot.total += tot.flight;
  return {days, tot, save: Math.round(save / 10) * 10, budget: T.budget || (T.form && T.form.budget) || 0};
}

/* ===== 營業時間 ===== */
const OSM_D = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
function osmHours(oh, wd) {   // 解析常見的 OSM opening_hours；看不懂回 undefined，那天沒開回 {off:true}
  if (!oh) return undefined;
  oh = String(oh).trim();
  if (oh === "24/7") return {spans: [[0, 1440]]};
  let res = null;
  for (const raw of oh.split(";")) {
    const r = raw.trim(); if (!r) continue;
    const m = /^((?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:\s*[-,]\s*(?:Mo|Tu|We|Th|Fr|Sa|Su|PH))*)?\s*(off|closed|\d\d:\d\d-\d\d:\d\d(?:\s*,\s*\d\d:\d\d-\d\d:\d\d)*)$/.exec(r);
    if (!m) return undefined;
    let hit = !m[1];
    if (m[1]) m[1].split(",").forEach(part => {
      const [a, b] = part.split("-").map(x => x.trim());
      if (a === "PH") return;
      const ia = OSM_D.indexOf(a), ib = b ? OSM_D.indexOf(b) : ia;
      if (ia < 0 || ib < 0) return;
      for (let k = 0, i = ia; k < 7; k++, i = (i + 1) % 7) { if (i === wd) hit = true; if (i === ib) break; }
    });
    if (!hit) continue;
    if (/^(off|closed)$/.test(m[2])) res = {off: true};
    else res = {spans: m[2].split(",").map(x => { const [o, c] = x.trim().split("-").map(toMin); return [o, c <= o ? c + 1440 : c]; })};
  }
  return res || {off: true};
}
function hoursOf(T, s, di) {   // → {off, open, close, src} 或 null（不知道）
  const wd = T.date ? new Date(addDays(T.date, di) + "T00:00:00").getDay() : -1;
  if (s.oh && wd >= 0) {
    const r = osmHours(s.oh, wd);
    if (r) return r.off ? {off: true, src: "OSM"} : {open: r.spans[0][0], close: r.spans[r.spans.length - 1][1], src: "OSM"};
  }
  if (s.closed && wd >= 0 && /[日一二三四五六天]/.test(s.closed) && s.closed.replace(/天/g, "日").includes(WEEK[wd]) && !/除|不|至|到|~|～|-/.test(s.closed)) return {off: true, src: "AI"};
  if (s.open && s.close) { const o = toMin(s.open), c = toMin(s.close); return {open: o, close: c <= o ? c + 1440 : c, src: "AI"}; }
  return null;
}
// 工廠改（12/19）：AI 排好、地圖位置對好後，到的時候已經關門（或那天公休）、或超過回住宿時間的站拿掉（航班不動）；
// 拿掉的記在 d.dropped，那天最下面列出來，想去可以自己加回去。只在 AI 剛排完時跑，使用者自己加的站不會被拿掉。
function pruneLate(T, only) {
  const gone = [];
  T.days.forEach((d, di) => {
    if (only != null && di !== only) return;
    for (let n = 0; n < 30; n++) {
      const tm = dayTimes(T, di), end = toMin(d.end);
      let bad = -1, why = "";
      d.stops.some((s, i) => {
        if (s.fl) return false;
        const t = tm.list[i], h = hoursOf(T, s, di);
        if (t.arr >= end || t.dep > end + 30) { bad = i; why = `超過 ${d.end}`; return true; }
        if (h && h.off) { bad = i; why = "那天公休"; return true; }
        if (h && t.arr >= h.close - 15) { bad = i; why = `到的時候已關門，${hhmm(h.close)} 關`; return true; }
        return false;
      });
      if (bad < 0) break;
      const [s] = d.stops.splice(bad, 1);
      (d.dropped = d.dropped || []).push({name: s.name, why});
      gone.push(s.name);
      fixLegs(T, di);
    }
  });
  return gone;
}
function hoursWarn(T, di, s, arr, dep) {   // 這站時間對不上營業時間就回一句提醒
  const h = hoursOf(T, s, di); if (!h) return "";
  if (h.off) return `這天（週${WEEK[new Date(addDays(T.date, di) + "T00:00:00").getDay()]}）公休`;
  if (arr < h.open - 5) return `到的時候還沒開門（${hhmm(h.open)} 開）`;
  if (arr >= h.close) return `到的時候已經關門（${hhmm(h.close)} 關）`;
  if (dep > h.close + 10) return `${hhmm(h.close)} 就關門，停留時間不夠`;
  return "";
}

/* ===== 天氣（Open-Meteo） ===== */
const WXC = c => c === 0 ? ["☀️", "晴"] : c <= 2 ? ["🌤️", "晴時多雲"] : c === 3 ? ["☁️", "陰"] : c <= 48 ? ["🌫️", "有霧"] : c <= 57 ? ["🌦️", "毛毛雨"] : c <= 67 ? ["🌧️", "下雨"] : c <= 77 ? ["❄️", "下雪"] : c <= 82 ? ["🌧️", "陣雨"] : c <= 86 ? ["🌨️", "陣雪"] : ["⛈️", "雷雨"];
const isRain = w => !!w && ((w.pop >= 60) || (w.code >= 61 && w.code <= 99 && w.pop >= 40) || (w.code >= 95));
async function wxGet(pos, start, days) {   // 回傳 {日期: {code,max,min,pop}}；太遠的日子沒有預報
  const last = addDays(today(), 15), end = addDays(start, days - 1);
  if (start > last || end < today()) return {};
  const a = start < today() ? today() : start, b = end > last ? last : end;
  const u = `${WX_API}?latitude=${pos.lat.toFixed(3)}&longitude=${pos.lng.toFixed(3)}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&start_date=${a}&end_date=${b}`;
  const r = await netRequest("GET", u, "", "");
  if (r.status !== 200) throw new Error("wx " + r.status);
  const j = JSON.parse(r.text), d = j.daily || {}, out = {};
  (d.time || []).forEach((t, i) => { out[t] = {code: num(d.weather_code[i]), max: Math.round(d.temperature_2m_max[i]), min: Math.round(d.temperature_2m_min[i]), pop: num(d.precipitation_probability_max[i])}; });
  return out;
}
const wxFor = (T, di) => T.date && T.wx && T.wx.list ? T.wx.list[addDays(T.date, di)] || null : null;
async function wxRefresh(T, force) {   // 打開行程時更新天氣（3 小時內查過就不再查）
  if (!T.date || !hasPos(T.dest) || !navigator.onLine) return;
  if (!force && T.wx && T.wx.date === T.date && Date.now() - T.wx.at < 3 * 3600e3) return;
  try {
    const list = await wxGet(T.dest, T.date, T.days.length);
    T.wx = {at: Date.now(), date: T.date, list};
    if (S.trip === T) { persist(T); if (S.view === "trip" && !S.live) renderTrip(); }
  } catch (e) { /* 沒網路或查不到：保留上次的 */ }
}
function wxPrompt(list, start, days) {   // 排行程前：把天氣告訴 AI
  const lines = [];
  for (let i = 0; i < days; i++) { const w = list[addDays(start, i)]; if (w) lines.push(`第 ${i + 1} 天 ${WXC(w.code)[1]} ${w.min}～${w.max}°C 降雨機率 ${w.pop}%`); }
  return lines.length ? `天氣預報：${lines.join("；")}。降雨機率高的那天多排室內景點（博物館、購物中心、室內景點），少排戶外。` : "";
}

/* ===== 存檔、復原 ===== */
function persist(T, quiet) {
  T = T || S.trip; if (!T) return;
  T.updated = Date.now();
  if (!quiet && S.trip === T) { clearTimeout(S.ttT); S.ttT = setTimeout(() => ttFix(T), 900); }   // 改過行程：背後重查班表
  clearTimeout(S.saveT);
  S.saveT = setTimeout(() => {
    let all = getTrips().filter(x => x.id !== T.id);
    all.unshift(T);
    all = all.sort((a, b) => b.updated - a.updated).slice(0, MAX_TRIPS);
    save(K.trips, all);
  }, 250);
}
function snapshot(label) { S.undo = {id: S.trip.id, days: JSON.stringify(S.trip.days), label}; }
function edited(msg, opts) {   // 改完：重算、存檔、重畫，出現〔復原〕
  const T = S.trip;
  if (typeof pinFl === "function") pinFl(T);   // 航班固定在第 1 天第一站、最後一天最後一站
  T.days.forEach((_, i) => fixLegs(T, i));
  persist(T);
  renderTrip(opts && opts.fit);
  if (msg) toast(msg, S.undo ? {label: "復原", fn: undoEdit} : null);
}
function undoEdit() {
  const u = S.undo; if (!u || !S.trip || u.id !== S.trip.id) return;
  S.trip.days = JSON.parse(u.days); S.undo = null;
  S.day = Math.min(S.day, S.trip.days.length - 1);
  persist(); renderTrip(true); toast("已復原");
}

/* ===== 開始排行程 ===== */
function planGap(T, want, fin) {   // 還沒排完的第一天（0 起算）；都排好了回 -1
  const cut = fin === "CUT" || fin === "MAX_TOKENS";
  for (let i = 0; i < want; i++) if (!T.days[i] || !T.days[i].stops.length) return cut && i > 0 && (T.days[i - 1].stops.length < 5 || !T.days[i - 1].stops.some(s => s.type === "晚餐")) ? i - 1 : i;   // 斷在半天：那天也接著補
  const last = T.days[want - 1];
  if (cut) {   // 斷在最後一天：那天站太少，或該有的總覽、吃住、打包都還沒出來
    if (last.stops.length < 3 || T.costs == null || !T.pack.length || (want > 1 && !(T.hotels || []).length)) return want - 1;
  }
  return -1;
}
function morePrompt(T, f, from) {   // 接著排：告訴 AI 前面排了什麼，從第 from+1 天接下去
  const done = T.days.slice(0, from + 1).map((d, i) => {
    if (!d || !d.stops.length) return "";
    const end = hhmm(dayTimes(T, i).end);
    return `第 ${i + 1} 天${d.title ? "（" + d.title + "）" : ""}：${d.stops.map(s => s.name).join("、")}（大約 ${end} 結束）`;
  }).filter(Boolean).join("\n");
  const d = T.days[from], part = d && d.stops.length;
  const left = [];
  if (!T.lodging.length && f.days > 1) left.push("lodging");
  if (!(T.hotels || []).length && f.days > 1) left.push("hotel（每晚 2～3 家）");
  if (T.foods.length < 4) left.push("food");
  if (!T.notes.length) left.push("notes");
  if (!T.pack.length) left.push("pack");
  if (T.costs == null) left.push("costs");
  return formText(f, f.mode) + `\n\n整趟要排 ${f.days} 天。前面已經排好（不要重複這些地方、不要改）：\n${done || "（還沒有）"}\n` +
    (T.lodging.length ? `已經建議的住宿：${T.lodging.map(l => l.area + "（" + l.nights + "）").join("、")}\n` : "") +
    `\n請接著排：` + (part ? `第 ${from + 1} 天從最後一站之後接著排到 ${d.end || f.end}（還要的話；day 填 ${from + 1}，不用再輸出這天的 day 行）` : `第 ${from + 1} 天`) +
    (from + 1 < f.days ? `，然後${from + 2 === f.days ? `第 ${f.days} 天` : `第 ${from + 2} 天到第 ${f.days} 天`}，每天先 {"k":"day"} 行再 {"k":"stop"} 行` : "") +
    `。不要輸出 title 行。` + (left.length ? `站都排完後，再輸出這幾種行：${left.join("、")}。` : "");
}

async function startPlan(again) {
  keepTyped();
  const f = S.form;
  if (S.abort) return;
  const T = blankTrip(f);
  if (again && S.trip) { T.id = S.trip.id; T.created = S.trip.created; }
  S.trip = T; S.tab = "plan"; S.day = 0; S.sel = null; S.undo = null;
  S.live = {kind: "plan", err: null, cut: ""};
  if (S.view !== "trip") { S.stack = ["home"]; show("trip"); } else renderTrip(true);
  const ac = new AbortController(); S.abort = ac;
  if (f.dateMode === "date" && f.date && hasPos(f.dest) && navigator.onLine) {   // 出發前 16 天內：先看天氣，下雨的日子請 AI 多排室內
    try {
      const list = await Promise.race([wxGet(f.dest, f.date, f.days), sleep(2500).then(() => null)]);   // 工廠改（12/19）：6 秒→2.5 秒，天氣慢就先排，不要讓人等
      if (list) { T.wx = {at: Date.now(), date: f.date, list}; f.wxText = wxPrompt(list, f.date, f.days); }
    } catch (e) { /* 查不到天氣就照常排 */ }
  }
  try {
    const take = o => {
      const ok = addItem(T, o, f.days);
      if (ok && S.view === "trip" && S.trip === T) liveUpdate();
      return ok;
    };
    const flyAsk = f.dest && !isTW(f.dest) && typeof flightAsk === "function" ? "\n\n" + flightAsk(f) : "";
    let r = await runAI(SYSTEM, formText(f, f.mode) + flyAsk + `\n請規劃 ${f.days} 天的行程，第 1 天到第 ${f.days} 天每天都要排。`, take, ac.signal, 16000);
    for (let pass = 0; pass < 3; pass++) {   // AI 沒排完（斷線、太長、只排了前幾天）：自動接著排，最多再問 3 次
      const from = planGap(T, f.days, r.fin);
      if (from < 0 || ac.signal.aborted) break;
      S.live.more = from + 1; liveUpdate();
      const had = T.days.reduce((a, d) => a + d.stops.length, 0);
      try {
        r = await runAI(SYSTEM, morePrompt(T, f, from), o => {
          if (o && o.k === "title" && T.title) return false;
          if (o && o.k === "day" && T.days[num(o.day, 1) - 1] && T.days[num(o.day, 1) - 1].title) return false;
          return take(o);
        }, ac.signal, 12000, true);
      } catch (e) { if (ac.signal.aborted) throw e; break; }
      if (T.days.reduce((a, d) => a + d.stops.length, 0) === had) break;   // 這次沒有多排出站：不再問
    }
    S.live.more = 0;
    if (planGap(T, f.days, "STOP") >= 0) S.live.cut = "SHORT";
    delete f.wxText; delete T.form.wxText;
  } catch (e) {
    if (ac.signal.aborted) { S.abort = null; S.live = null; return; }
    if (!T.days.some(d => d.stops.length)) S.live.err = {msg: e.message, needKey: !!e.needKey, wait: e.wait || 0, noRetry: !!e.noRetry, detail: e.detail || ""};
    else S.live.cut = "SHORT";
  }
  S.abort = null;
  if (S.live && S.live.err) { renderTrip(); return; }
  if (!T.days.some(d => d.stops.length)) { S.live.err = {msg: "AI 沒有排出任何一站，再試一次。"}; renderTrip(); return; }
  const cut = S.live.cut;
  finishTrip(T);
  const gone0 = pruneLate(T); T.pruneNext = true;
  if (!T.title) T.title = `${f.dest.name}${f.days}日遊`;
  S.live = null; S.tab = "plan"; S.day = 0;
  save(K.draft, null);
  persist(T);
  if (S.view === "trip" && S.trip === T) { renderTrip(true); $("#trip-scroll").scrollTop = 0; }
  if (cut) toast(T.days.length < f.days ? `AI 只排出 ${T.days.length} 天，可以按「重新排整趟」再試一次` : "最後一天沒排完，可以重排那一天");
  else toast(gone0.length ? `排好了！${gone0.length} 站到的時候會關門或太晚，沒排進去（列在那天最下面）` : "排好了！可以拖曳調整，也能重排某一天");
  geoFix(T);
}

/* ===== 重新規劃某一天 ===== */
function replanPrompt(T, di, wish) {
  const f = T.form, d = T.days[di];
  const others = T.days.map((x, i) => i === di ? "" : `第 ${i + 1} 天：${x.stops.filter(s => !s.fl).map(s => s.name).join("、")}`).filter(Boolean).join("\n");
  const before = lodgeFor(T, di - 1), after = lodgeFor(T, di);
  return formText(Object.assign({}, f, {start: d.start, end: d.end}), d.mode) + "\n\n" +
    `這次只要重新規劃第 ${di + 1} 天（整趟 ${T.days.length} 天）。只輸出第 ${di + 1} 天的 {"k":"day"} 一行和它的 {"k":"stop"} 行，day 都填 ${di + 1}，不要輸出其他種類的行。\n` +
    `其他天已經排好，不要重複這些地方：\n${others || "（沒有）"}\n` +
    `原本這天：${d.stops.filter(s => !s.fl).map(s => s.name).join("、") || "（空的）"}\n` +
    (before ? `前一晚住：${before.area}（這天第 1 站從這裡出發）\n` : di === 0 ? `這天是第 1 天，從出發地出發\n` : "") +
    (after ? `這晚住：${after.area}（最後一站要順路回得去）\n` : "") +
    `這天的交通：${d.mode === "drive" ? "開車" : "大眾運輸"}；${d.start} 出門，${d.end} 前結束。\n` +
    (typeof flReplanNote === "function" ? flReplanNote(T, di) : "") +
    `使用者對這天的要求：${wish || "換一個不一樣的排法，一樣順路好玩"}`;
}
async function replanDay(di, wish) {
  const T = S.trip; if (!T || S.abort) return;
  snapshot("重排");
  const old = T.days[di];
  const nd = Object.assign(blankDay(T), {mode: old.mode, start: old.start, end: old.end, title: old.title});
  const tmp = {days: T.days.map((x, i) => i === di ? nd : {stops: []}), dest: T.dest, lodging: [], foods: [], notes: [], pack: []};
  tmp.days[di] = nd; tmp.days.length = T.days.length;
  T.days[di] = nd;
  S.tab = "plan"; S.day = di; S.live = {kind: "day", di};
  const ac = new AbortController(); S.abort = ac;
  renderTrip(true);
  let fail = null;
  try {
    await runAI(SYSTEM, replanPrompt(Object.assign({}, T, {days: T.days.map((x, i) => i === di ? old : x)}), di, wish), o => {
      const ok = addItem(tmp, Object.assign({}, o, {day: di + 1}), T.days.length, di);
      if (ok && S.trip === T && S.view === "trip") liveUpdate();
      return ok;
    }, ac.signal, 4000);
  } catch (e) { fail = e; }
  S.abort = null; S.live = null;
  if (!nd.stops.length) {
    T.days[di] = old; S.undo = null;
    renderTrip(true);
    if (!(fail && fail.name === "AbortError")) toast(fail ? fail.message : "AI 沒排出新的，保留原本的");
    return;
  }
  old.stops.filter(s => s.fl).forEach(s => { if (s.fl.dir === "out") nd.stops.unshift(s); else nd.stops.push(s); });   // 航班留著
  nd.stops.forEach((s, j) => { s.leg.prev = j ? nd.stops[j - 1].id : "start"; });
  if (!nd.title) nd.title = old.title;
  fixLegs(T, di);
  const gone1 = pruneLate(T, di); T.pruneNext = di;
  edited(gone1.length ? `第 ${di + 1} 天重新排好了，${gone1.length} 站太晚沒排進去` : `第 ${di + 1} 天重新排好了`, {fit: true});
  $("#trip-scroll").scrollTop = 0;
  geoFix(T);
}

/* ===== 找住宿（舊行程或想重找） ===== */
async function findHotels() {
  const T = S.trip; if (!T || S.abort || T.days.length < 2) return;
  const ac = new AbortController(); S.abort = ac; S.hbusy = true;
  const old = T.hotels || [], keepLodging = T.lodging.length;
  T.hotels = [];
  renderTrip();
  const f = formFrom(T.form || {});
  const plan = T.days.map((d, i) => `第 ${i + 1} 天：${d.stops.map(x => x.name).join("、")}`).join("\n");
  const prompt = formText(f, T.mode) + `\n\n行程已經排好：\n${plan}\n\n這次只要找住宿，住 ${T.days.length - 1} 晚。${keepLodging ? "" : "先輸出 lodging 行，"}再輸出每一晚 2～3 行 hotel（night 從 1 到 ${T.days.length - 1}），第 n 晚要離第 n 天最後一站和第 n+1 天第一站都順路。${old.length ? `上次找過的不要再給：${old.flatMap(H => H.opts.map(x => x.name)).join("、")}。` : ""}不要輸出其他種類的行。`;
  let err = null;
  try { await runAI(SYSTEM, prompt, o => o && (o.k === "hotel" || (o.k === "lodging" && !keepLodging)) ? addItem(T, o, T.days.length) : false, ac.signal, 5000); }
  catch (e) { err = e; }
  S.abort = null; S.hbusy = false;
  if (!T.hotels.length) T.hotels = old;
  persist(T);
  if (S.trip === T && S.view === "trip") renderTrip();
  if (err && err.name !== "AbortError") toast(err.message);
  else if (!err) { const n = T.hotels.reduce((a, H) => a + hotelShown(T, H.night).list.length, 0); toast(n ? `找到 ${n} 家 ${minRate().toFixed(1)} 分以上的住宿可以比較` : `AI 找到的都不到 ${minRate().toFixed(1)} 分，可以再找一次`); }
  geoFix(T);
}
function budgetSheet() {
  const T = S.trip, cur = T.budget || (T.form && T.form.budget) || 0;
  sheetOpen("整趟預算", `<label class="field"><span>全部人、不含機票，新台幣（清空＝不設定）</span><input class="inp" id="bd" inputmode="numeric" maxlength="8" value="${cur || ""}" placeholder="例如 20000"></label><button class="btn main" id="bd-go">好了</button>`, box => {
    box.querySelector("#bd-go").addEventListener("click", () => { const v = Math.min(99999999, +String(box.querySelector("#bd").value).replace(/\D/g, "") || 0); T.budget = v; if (T.form) T.form.budget = v; sheetClose(); persist(); renderTrip(); toast(v ? `預算設成 NT$${money(v)}` : "預算拿掉了"); });
  });
}
function shareSheet() {
  sheetOpen("分享行程", `<p class="s" style="margin:0 0 12px">傳給一起去的人：圖片一眼看完每天的行程，文字可以貼到 LINE 或記事本。</p>
    <div class="sharebtns"><button class="btn main" data-act="share-img">🖼️ 傳圖片</button><button class="btn line" data-act="share-text">💬 傳文字</button><button class="btn ghost small" data-act="share-copy">只複製文字</button></div><div id="share-prev"></div>`);
}
function fitText(x, t, w) { if (x.measureText(t).width <= w) return t; while (t.length > 1 && x.measureText(t + "…").width > w) t = t.slice(0, -1); return t + "…"; }
function tripImage(T) {   // 整趟行程畫成一張直式圖（1080 寬）
  const W = 1080, P = 60, rows = [], f = T.form && T.form.adults != null ? whoText(T.form) : T.people + " 人";
  rows.push({k: "title", h: 96}, {k: "sub", h: 64});
  T.days.forEach((d, di) => {
    const tm = dayTimes(T, di);
    rows.push({k: "day", di, h: 112, tm});
    d.stops.forEach((s, i) => rows.push({k: "stop", di, i, s, t: tm.list[i], h: 70}));
    const L2 = lodgeFor(T, di); if (L2) rows.push({k: "stay", t: L2.area, h: 62});
    rows.push({k: "gap", h: 26});
  });
  rows.push({k: "foot", h: 110});
  const H = Math.min(16000, rows.reduce((a, r) => a + r.h, 0) + P * 2);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d"), F = "'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif";
  x.fillStyle = "#F6F1E8"; x.fillRect(0, 0, W, H);
  let y = P;
  const circle = (cx, cy, r, col) => { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = col; x.fill(); };
  for (const r of rows) {
    if (y + r.h > H - 10) break;
    if (r.k === "title") { x.fillStyle = "#1F2A27"; x.font = `800 60px ${F}`; x.fillText(fitText(x, T.title || "我的行程", W - P * 2), P, y + 64); }
    if (r.k === "sub") { x.fillStyle = "#6B736F"; x.font = `500 32px ${F}`; x.fillText(fitText(x, `${T.days.length} 天 · ${f}${T.date ? " · " + dateLabel(T.date) + " 出發" : ""} · ${T.mode === "drive" ? "開車" : "大眾運輸"}`, W - P * 2), P, y + 40); }
    if (r.k === "day") {
      const d = T.days[r.di], w = wxFor(T, r.di);
      x.fillStyle = dayColor(r.di); x.beginPath(); x.roundRect ? x.roundRect(P, y + 20, 150, 60, 30) : x.rect(P, y + 20, 150, 60); x.fill();
      x.fillStyle = "#1F2A27"; x.font = `800 34px ${F}`; x.fillText(`第 ${r.di + 1} 天`, P + 22, y + 62);
      x.font = `700 36px ${F}`; x.fillText(fitText(x, d.title || "", W - P * 2 - 190 - (w ? 190 : 0)), P + 172, y + 62);
      x.fillStyle = "#6B736F"; x.font = `500 28px ${F}`;
      const side = [T.date ? dateLabel(addDays(T.date, r.di)) : "", w ? `${WXC(w.code)[0]} ${w.min}–${w.max}°` : ""].filter(Boolean).join("  ");
      if (side) { const tw = x.measureText(side).width; x.fillText(side, W - P - tw, y + 62); }
    }
    if (r.k === "stop") {
      circle(P + 26, y + 34, 24, dayColor(r.di)); x.fillStyle = "#1F2A27"; x.font = `800 26px ${F}`; const n = String(r.i + 1); x.fillText(n, P + 26 - x.measureText(n).width / 2, y + 43);
      x.fillStyle = "#3C4743"; x.font = `600 30px ${F}`; x.fillText(hhmm(r.t.arr), P + 70, y + 45);
      x.fillStyle = "#1F2A27"; x.font = `700 34px ${F}`; x.fillText(fitText(x, r.s.name, W - P * 2 - 260), P + 175, y + 45);
      x.fillStyle = "#8A928E"; x.font = `500 24px ${F}`; const ty = r.s.type; x.fillText(ty, W - P - x.measureText(ty).width, y + 44);
    }
    if (r.k === "stay") { x.fillStyle = "#5B4E8C"; x.font = `600 30px ${F}`; x.fillText(fitText(x, `🛏️ 住：${r.t}`, W - P * 2 - 70), P + 70, y + 40); }
    if (r.k === "foot") {
      x.strokeStyle = "#D9D1C3"; x.lineWidth = 2; x.beginPath(); x.moveTo(P, y + 20); x.lineTo(W - P, y + 20); x.stroke();
      const C = tripCost(T); x.fillStyle = "#1F2A27"; x.font = `700 32px ${F}`; x.fillText(`大約花費 NT$${money(C.tot.total)}（估計，${C.tot.flight ? "含機票" : "不含機票"}）`, P, y + 68);
      x.fillStyle = "#8A928E"; x.font = `500 24px ${F}`; x.fillText("用「行程規劃」App 排的 · 時間和價格出發前再確認", P, y + 102);
    }
    y += r.h;
  }
  return c.toDataURL("image/png");
}
function shareImg() {
  const T = S.trip; if (!T) return;
  let url; try { url = tripImage(T); } catch (e) { toast("圖片做不出來，改傳文字看看"); return; }
  if (window.AndroidBridge && AndroidBridge.shareImage) {
    const ok = AndroidBridge.shareImage(url.split(",")[1], T.title);
    if (ok) { sheetClose(); return; }
  }
  const pv = $("#share-prev"); if (pv) pv.innerHTML = `<img class="shimg" src="${url}" alt="行程圖片"><p class="hint">長按圖片可以存起來。</p>`;
}

/* ===== 手動調整：移動、刪除、加站、換天、排順路 ===== */
function moveStop(di, from, to) {
  const st = S.trip.days[di].stops;
  if (from === to || from < 0 || to < 0 || from >= st.length || to >= st.length) { renderTrip(); return; }
  snapshot("換順序");
  const [s] = st.splice(from, 1); st.splice(to, 0, s);
  S.sel = s.id;
  edited("順序換好了，時間已重算");
}
function deleteStop(di, i) {
  const d = S.trip.days[di]; const s = d.stops[i]; if (!s) return;
  snapshot("刪除");
  d.stops.splice(i, 1);
  if (S.sel === s.id) S.sel = null;
  edited(`刪掉「${s.name}」，時間已重算`);
}
function moveToDay(di, i, to) {
  const T = S.trip, s = T.days[di].stops[i]; if (!s || to === di) return;
  if (s.fl) { toast("航班固定在第 1 天和最後一天，可以點航班改時間"); return; }
  snapshot("換天");
  T.days[di].stops.splice(i, 1);
  T.days[to].stops.push(s);
  S.day = to; S.sel = s.id;
  edited(`「${s.name}」移到第 ${to + 1} 天最後`);
}
function insertStop(di, pos, s) {
  const d = S.trip.days[di];
  snapshot("加站");
  s.leg = {t: -1, d: -1, w: false, prev: null, est: true};
  d.stops.splice(clamp(pos, 0, d.stops.length), 0, s);
  S.sel = s.id;
  edited(`加了「${s.name}」，時間已重算`);
  if (!hasPos(s)) geoFix(S.trip);
}
function pathKm(pts) { let t = 0; for (let i = 1; i < pts.length; i++) t += km(pts[i - 1], pts[i]); return t; }
function smartOrder(di) {   // 排順路：吃飯的站位置不動，中間的景點用最近鄰＋2-opt 重排，短 10% 以上才換
  const T = S.trip, d = T.days[di], st = d.stops;
  if (st.length < 3) { toast("站太少，不用排"); return; }
  if (st.some(s => !hasPos(s))) { toast("有站還沒有位置，等地圖查完再試"); return; }
  const start = prevPoint(T, di, 0);
  const out = st.slice();
  let i = 0;
  while (i < out.length) {
    if (isMeal(out[i]) || out[i].fl) { i++; continue; }
    let j = i; while (j < out.length && !isMeal(out[j]) && !out[j].fl) j++;
    const seg = out.slice(i, j), head = i > 0 ? out[i - 1] : start, tail = j < out.length ? out[j] : null;
    if (seg.length >= 2) {
      const left = seg.slice(), order = [];
      let cur = head || left.shift(); if (!head) order.push(cur);
      while (left.length) { let b = 0; left.forEach((s, k) => { if (km(cur, s) < km(cur, left[b])) b = k; }); cur = left.splice(b, 1)[0]; order.push(cur); }
      const cost = arr => pathKm([...(head ? [head] : []), ...arr, ...(tail ? [tail] : [])]);
      let best = order, improved = true;
      while (improved) {   // 2-opt
        improved = false;
        for (let a = head ? 0 : 1; a < best.length - 1; a++) for (let b = a + 1; b < best.length; b++) {
          const cand = best.slice(0, a).concat(best.slice(a, b + 1).reverse(), best.slice(b + 1));
          if (cost(cand) < cost(best) - 0.01) { best = cand; improved = true; }
        }
      }
      if (cost(best) < cost(seg) * 0.9) best.forEach((s, k) => { out[i + k] = s; });
    }
    i = j;
  }
  if (out.every((s, k) => s === st[k])) { toast("已經是最順路的順序了"); return; }
  const before = pathKm([...(start ? [start] : []), ...st]), after = pathKm([...(start ? [start] : []), ...out]);
  snapshot("排順路");
  d.stops = out;
  edited(`照順路排好了，少走約 ${Math.max(1, Math.round(before - after))} 公里`, {fit: true});
}
function setDayMode(di, mode) {
  const T = S.trip; T.days[di].mode = mode;
  if (T.days.every(d => d.mode === mode)) T.mode = mode;
  persist(); renderTrip(); toast(mode === "drive" ? "這天改成開車，時間已重算" : "這天改成大眾運輸，時間已重算");
}

/* ===== 行程頁 ===== */
function renderTrip(fit) {
  const T = S.trip; if (!T) { show("home"); return; }
  $("#panel").classList.toggle("live", !!S.live);
  renderHead();
  const box = $("#trip-body");
  if (S.live && S.live.kind === "plan") box.innerHTML = liveHtml();
  else if (S.tab === "over") box.innerHTML = overHtml();
  else if (S.tab === "eat") box.innerHTML = eatHtml();
  else if (S.tab === "pack") box.innerHTML = packHtml();
  else if (S.tab === "go") box.innerHTML = goHtml();
  else box.innerHTML = planHtml();
  $("#mc-hotel").classList.toggle("on", S.hotel);
  $("#mc-hotel").hidden = !T.lodging.length;
  ensureMap(); drawMap(fit);
}
function renderHead() {
  const T = S.trip, n = T.days.reduce((a, d) => a + d.stops.length, 0);
  if (S.live && S.live.kind === "plan") {
    $("#phead").innerHTML = `<div class="ptitle"><button class="iconbtn" data-act="back" aria-label="返回">${ICON.back}</button><div class="mid"><h1>排每一天</h1><small>${esc(T.form.dest.name)} · ${T.form.days} 天</small></div><span class="iconbtn ghostspace"></span></div>`;
    return;
  }
  const tabs = [["over", "總覽"], ["eat", "吃住"], ["plan", "行程"], ["go", "旅途中"], ["pack", "打包"]];
  $("#phead").innerHTML = `<div class="ptitle"><button class="iconbtn" data-act="back" aria-label="返回">${ICON.back}</button>
    <div class="mid"><h1>${esc(T.title)}</h1><small>${T.days.length} 天 · ${n} 站${T.date ? " · " + dateLabel(T.date) + " 出發" : ""}</small></div>
    <button class="iconbtn" data-act="trip-menu" aria-label="更多">${ICON.dots}</button></div>
    ${navigator.onLine ? "" : `<div class="offbar">📴 沒有網路：行程和看過的地圖都存在手機，可以照常看；AI、找地點、天氣要有網路。</div>`}
    <div class="tabs">${tabs.map(([k, t]) => `<button class="${S.tab === k ? "on" : ""}" data-act="tab" data-v="${k}">${t}</button>`).join("")}</div>`;
}
function tileHtml(s) { const ty = typeOf(s.type); return `<div class="tile" style="background:${ty.tint}"><span>${ty.ico}</span></div>`; }
function liveHtml() {
  const T = S.trip, L = S.live;
  if (L.err) {
    return `<div class="errbox"><div class="big">${L.err.needKey ? "🔑" : L.err.wait ? "⏳" : "😵"}</div><p>${esc(L.err.msg)}</p>
      ${L.err.needKey ? `<button class="btn main" data-act="go-settings">去設定</button>` : L.err.noRetry ? "" : `<button class="btn main" id="retry" data-act="retry" ${L.err.wait ? "disabled" : ""}>${L.err.wait ? `再試一次（${L.err.wait}）` : "再試一次"}</button>`}
      <div style="margin-top:12px"><button class="btn ghost small" data-act="ask-edit-from-trip">修改條件</button></div>
      ${L.err.detail ? `<details class="errdet"><summary>詳細</summary><pre>${esc(L.err.detail)}</pre></details>` : ""}</div>`;
  }
  const cur = T.days.length;
  let h = `<div class="live"><h2>${T.title ? esc(T.title) : "正在幫你排行程"}</h2><div class="lsub"><span class="dots"><i></i><i></i><i></i></span>${L.more ? `接著排第 ${L.more} 天，共 ${T.form.days} 天` : cur ? `正在排第 ${cur} 天，共 ${T.form.days} 天` : "AI 正在想要去哪些地方"}</div>`;
  T.days.forEach((d, di) => {
    h += `<div class="lday"><span class="pill" style="background:${dayColor(di)}">第${di + 1}天</span><small>${d.stops.length} 站${d.title ? " · " + esc(d.title) : ""}</small></div>`;
    d.stops.forEach((s, i) => {
      h += `<div class="lrow${S.lastNew === s.id ? " new" : ""}"><span class="n" style="background:${dayColor(di)}">${i + 1}</span>${tileHtml(s)}<div class="tx"><small>${esc(s.type)}</small><b>${esc(s.name)}</b></div></div>`;
    });
  });
  h += `<div class="skel"></div><div class="skel" style="width:70%"></div></div>`;
  return h;
}
function liveUpdate() {   // 排的時候：面板和地圖跟著長
  if (S.live && S.live.kind === "plan") {
    const sc = $("#trip-scroll"), atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 40;
    $("#trip-body").innerHTML = liveHtml();
    if (atEnd) sc.scrollTop = sc.scrollHeight;
  } else renderTrip();
  drawMap(true);
}
function legHtml(T, di, i, s, tt) {
  const d = T.days[di], mode = d.mode;
  if (s.fl && s.fl.dir === "out") return "";   // 去程航班：卡片自己寫起飛、落地
  const p = prevPoint(T, di, i);
  const k = p && hasPos(p) && hasPos(s) ? km(p, s) : null;
  const walk = mode !== "drive" && s.leg.w;
  const tr = tt && tt.tr, m = tr ? Math.max(1, Math.round(tr.arr - tt.go)) : legMin(s, mode);
  const ico = mode === "drive" ? ICON.car : walk ? ICON.walk : ICON.train;
  const lab = mode === "drive" ? "開車" : walk ? "步行" : "大眾運輸";
  const from = i === 1 && d.stops[0].fl ? "從機場出發 · " : i === 0 ? (lodgeFor(T, di - 1) ? "從住宿出發 · " : di === 0 && T.form.origin ? `從${esc(T.form.origin)}出發 · ` : di === 0 && p && p !== T.originPos ? "從住宿出發 · " : "出門 · ") : "";
  const top = `${ico}<span class="grow">${from}<b>${lab}</b> 約 ${dur(m)}${k != null ? ` · ${k < 1 ? Math.round(k * 1000) + " 公尺" : k.toFixed(1) + " 公里"}` : ""}</span>`;
  if (mode === "drive" || walk) return `<div class="leg ${i === 0 ? "start" : ""}">${top}</div>`;
  const steps = tr ? tr.steps : s.leg.ride ? aiSteps(s.leg.ride, tt ? tt.go : 0, legMin(s, mode)) : null;
  if (!steps) return `<div class="leg ${i === 0 ? "start" : ""}">${top}<button class="lbtn" data-act="leg-map" data-i="${i}">怎麼搭</button></div>`;
  const badge = tr ? `<span class="ttb ok">🕒 班表</span>` : `<span class="ttb est">估計</span>`;
  let h = `<div class="leg ride ${i === 0 ? "start" : ""}"><div class="lhead">${top}${badge}</div><div class="rides">`;
  steps.forEach((x, j) => {
    if (x.m === "walk") {
      const nx = steps[j + 1], to = nx && nx.from && nx.from.n ? `到「${esc(nx.from.n)}」` : j === steps.length - 1 ? `到${esc(s.name)}` : "轉乘";
      if (x.min >= 1) h += `<div class="rw">🚶 走 ${x.min} 分${to}</div>`;
      return;
    }
    const R = rideMode(T, x.m), col = x.color ? "#" + x.color : R[2];
    const stn = (pt, w) => pt && pt.n ? (pt.lat != null ? `<button class="stn" data-act="stn" data-lat="${pt.lat}" data-lng="${pt.lng}">${esc(pt.n)}</button>` : `<b>${esc(pt.n)}</b>`) + ` ${w}` : "";
    const wait = j > 0 && x.dep != null && steps[j - 1].arr != null ? Math.round(x.dep - steps[j - 1].arr) : null;
    h += `<div class="rt"><div class="rl"><span class="lchip" style="--lc:${col}">${R[0]} ${esc(x.line || R[1])}</span>${x.dir ? `<span class="dir">往 ${esc(x.dir)}</span>` : ""}${x.ag && !(x.line || "").includes(x.ag) ? `<span class="ag">${esc(x.ag)}</span>` : ""}</div>
      <div class="rs"><b class="tt">${x.dep != null ? (tr ? "" : "約 ") + hhmm(x.dep) : ""}</b> ${stn(x.from, "上車")}${x.track ? ` · 第 ${esc(x.track)} 月台` : ""}</div>
      <div class="rs"><b class="tt">${x.arr != null ? (tr ? "" : "約 ") + hhmm(x.arr) : ""}</b> ${stn(x.to, "下車")}${x.n ? ` · 坐 ${x.n} 站` : ` · 坐 ${x.min} 分`}${!tr && x.every ? ` · 大約每 ${x.every} 分一班` : ""}${wait != null && wait >= 5 ? ` · 轉乘等 ${wait} 分` : ""}</div></div>`;
  });
  h += `</div><div class="lfoot"><small>${tr ? `依 ${esc(dateLabel(tr.date))} 的班表${T.date ? "" : "（還沒定出發日，先用這天的班表）"}，當天以車站公告為準` : `AI 估的搭法和時間，${ttOn() ? (navigator.onLine ? "這段查不到班表" : "沒網路，連上後會查班表") : "班表查詢在設定裡關掉了"}；出發前請確認`}</small><button class="lbtn" data-act="leg-map" data-i="${i}">Google 地圖</button></div></div>`;
  return h;
}
function rideMode(T, m) {   // [圖示, 名稱, 顏色]
  const tw = T.dest && isTW(T.dest);
  return ({walk: ["🚶", "步行", "#8a8f8c"], rail: ["🚆", tw ? "火車" : "電車", "#3F6FB5"], hsr: ["🚄", tw ? "高鐵" : "新幹線", "#E07B39"], metro: ["🚇", tw ? "捷運" : "地鐵", "#2C9C8F"],
    tram: ["🚊", "輕軌", "#8C5BB5"], bus: ["🚌", "公車", "#3E9B4F"], coach: ["🚍", "客運", "#B5873F"], ferry: ["⛴️", "渡輪", "#2E7FB8"], other: ["🚐", "接駁", "#6d6d6d"]})[m] || ["🚐", "接駁", "#6d6d6d"];
}
function aiSteps(ride, go, total) {   // AI 的搭法排上時間：多出來的時間算在等第一班車
  const slack = Math.max(0, total - rideSum(ride));
  let cur = go, first = true;
  return ride.map((x, j) => {
    const y = Object.assign({}, x);
    if (x.m === "walk") { y.dep = cur; y.arr = cur + x.min; }
    else { y.dep = cur + (first ? slack : j && ride[j - 1].m !== "walk" ? 3 : 0); y.arr = y.dep + x.min; first = false; }
    cur = y.arr; return y;
  });
}

/* ===== 大眾運輸班表（Transitous：搭哪班車、幾點、哪站上下車） ===== */
const TT = {busy: false, again: false, last: 0, ver: "v6"};
const ttOn = () => load(K.tt, true) !== false;
function ttUsed() { const u = load(K.ttUse, null); return u && u.d === today() ? u.n : 0; }
function ttDate(T, di) {   // 查哪一天的班表：有出發日就用那天；沒定就用明天起
  if (T.date) { const x = addDays(T.date, di); return x < today() ? null : x; }
  return addDays(today(), 1 + di);
}
const p4 = x => x.lat.toFixed(4) + "," + x.lng.toFixed(4);
function ttKey(T, di, i, s) { const p = prevPoint(T, di, i), dt = ttDate(T, di); return p && hasPos(p) && hasPos(s) && dt ? `${p4(p)}>${p4(s)}@${dt}` : null; }
function ttUse(T, di, i, s, go) {   // 這段查到的班表還能用嗎（出發時間沒變太多、還趕得上）
  const tr = s.leg.tr; if (!tr || tr.src !== "tt") return null;
  if (tr.key !== ttKey(T, di, i, s)) return null;
  return (go === tr.q || go <= tr.start + 1) && go >= tr.q - 30 ? tr : null;
}
const TZ_GUESS = {"台灣": 480, "臺灣": 480, "日本": 540, "韓國": 540, "南韓": 540, "泰國": 420, "越南": 420, "香港": 480, "澳門": 480, "新加坡": 480, "馬來西亞": 480, "菲律賓": 480, "中國": 480, "印尼": 420};
function tzOff(tz, date) {   // 這個時區在那天跟 UTC 差幾分鐘
  try {
    const d = new Date(date + "T12:00:00Z");
    const p = {}; new Intl.DateTimeFormat("en-US", {timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"}).formatToParts(d).forEach(x => { p[x.type] = x.value; });
    return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - d.getTime()) / 60000);
  } catch (e) { return null; }
}
function ttOffset(T, date) {
  if (T.tz) { const o = tzOff(T.tz, date); if (o != null) return o; }
  const c = T.dest && T.dest.country || ""; if (TZ_GUESS[c] != null) return TZ_GUESS[c];
  if (T.dest && isTW(T.dest)) return 480;
  return T.dest && hasPos(T.dest) ? Math.round(T.dest.lng / 15) * 60 : 480;
}
function ttNext(T) {   // 下一段要查的：照每天、每站順序，一次一段（前面變了後面的出發時間才會對）
  for (let di = 0; di < T.days.length; di++) {
    const d = T.days[di]; if (d.mode === "drive") continue;
    const tm = dayTimes(T, di);
    for (let i = 0; i < d.stops.length; i++) {
      const s = d.stops[i]; if (s.leg.w) continue;
      const key = ttKey(T, di, i, s); if (!key) continue;
      const p = prevPoint(T, di, i), k = km(p, s); if (k < 0.4 || k > 400) continue;
      const go = tm.list[i].go, tr = s.leg.tr;
      if (tr && tr.key === key) {
        if (tr.src === "tt" && ttUse(T, di, i, s, go)) continue;
        if (tr.src === "none" && (tr.err ? Date.now() - tr.at < 30 * 60e3 : Math.abs(go - tr.q) < 120)) continue;
      }
      return {di, i, s, key, go, p, date: ttDate(T, di)};
    }
  }
  return null;
}
function polyDec(str, prec) {   // Google polyline 解碼
  const f = Math.pow(10, prec || 6), out = []; let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const w of [0, 1]) { let r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32 && i < str.length); const v = r & 1 ? ~(r >> 1) : r >> 1; if (w) lng += v; else lat += v; }
    out.push([lat / f, lng / f]);
  }
  return out;
}
const MOTIS_M = {HIGHSPEED_RAIL: "hsr", RAIL: "rail", REGIONAL_RAIL: "rail", REGIONAL_FAST_RAIL: "rail", LONG_DISTANCE: "rail", NIGHT_RAIL: "rail", SUBURBAN: "rail",
  SUBWAY: "metro", METRO: "metro", TRAM: "tram", BUS: "bus", COACH: "coach", FERRY: "ferry", WALK: "walk"};
function ttParse(j, job, off) {   // Transitous 的回應 → 我們的格式
  const its = (j.itineraries || []).filter(it => (it.legs || []).some(l => l.mode !== "WALK"));
  if (!its.length) return null;
  const tz = (its[0].legs.find(l => l.from && l.from.tz) || {from: {}}).from.tz;
  if (tz) { const o = tzOff(tz, job.date); if (o != null) off = o; }
  const base = Date.UTC(+job.date.slice(0, 4), +job.date.slice(5, 7) - 1, +job.date.slice(8, 10)) - off * 60000;
  const lm = iso => Math.round((Date.parse(iso) - base) / 60000);
  its.sort((a, b) => Date.parse(a.endTime) - Date.parse(b.endTime) || a.transfers - b.transfers);
  const it = its[0];
  const pt = x => x ? {n: String(x.name || "").slice(0, 40), lat: Math.round(x.lat * 1e5) / 1e5, lng: Math.round(x.lon * 1e5) / 1e5} : {n: ""};
  const steps = it.legs.map(l => {
    const m = MOTIS_M[l.mode] || "other";
    if (m === "walk") return {m, min: Math.max(0, Math.round(l.duration / 60)), dep: lm(l.startTime), arr: lm(l.endTime)};
    const line = String(l.displayName || [l.routeShortName, l.tripShortName].filter(Boolean).join(" ") || l.routeLongName || "").trim().slice(0, 30);
    const x = {m, line, dir: String(l.headsign || "").slice(0, 24), ag: String(l.agencyName || "").slice(0, 20), from: pt(l.from), to: pt(l.to),
      dep: lm(l.startTime), arr: lm(l.endTime), min: Math.round(l.duration / 60), n: (l.intermediateStops || []).length + 1};
    if (/^[0-9a-f]{6}$/i.test(l.routeColor || "") && !/^(ffffff|000000)$/i.test(l.routeColor)) x.color = l.routeColor;
    const tk = l.from && (l.from.track || l.from.scheduledTrack); if (tk) x.track = String(tk).slice(0, 6);
    if (l.legGeometry && l.legGeometry.points && l.legGeometry.points.length < 8000) x.geo = [l.legGeometry.points, l.legGeometry.precision || 6];
    return x;
  });
  return {tz, steps, start: lm(it.startTime), arr: lm(it.endTime)};
}
async function ttGet(job, T) {
  const off = ttOffset(T, job.date);
  const iso = new Date(Date.UTC(+job.date.slice(0, 4), +job.date.slice(5, 7) - 1, +job.date.slice(8, 10)) + (job.go - off) * 60000).toISOString().replace(/\.\d+Z$/, "Z");
  const q = `fromPlace=${p4(job.p)}&toPlace=${p4(job.s)}&time=${encodeURIComponent(iso)}&timetableView=false&detailedTransfers=false&maxPreTransitTime=1200&maxPostTransitTime=1200&language=zh-TW`;
  let r = await netRequest("GET", `${TT_API}${TT.ver}/plan?${q}`, "", "");
  if (r.status === 404 && TT.ver === "v6") { TT.ver = "v5"; r = await netRequest("GET", `${TT_API}v5/plan?${q}`, "", ""); }
  if (r.status !== 200) throw new Error("tt " + r.status);
  return ttParse(JSON.parse(r.text), job, off);
}
async function ttFix(T) {   // 背後一段一段查班表（一次間隔 1.2 秒），查到就重算時間、重畫
  if (!T || !ttOn()) return;
  if (TT.busy) { TT.again = true; return; }
  TT.busy = true;
  try {
    for (let n = 0; n < 120; n++) {
      if (S.trip !== T || S.live || !navigator.onLine) break;
      const job = ttNext(T); if (!job) break;
      if (ttUsed() >= TT_PER_DAY) break;
      const w = TT.last + TT_GAP - Date.now(); if (w > 0) await sleep(w);
      if (S.trip !== T || S.live) break;
      TT.last = Date.now();
      save(K.ttUse, {d: today(), n: ttUsed() + 1});
      let res = null, err = false;
      try { res = await ttGet(job, T); } catch (e) { err = true; }
      if (S.trip !== T || !getTrips().some(x => x.id === T.id)) break;   // 等的時候行程被關掉或刪掉了
      const s = job.s;
      if (!T.days[job.di] || T.days[job.di].stops[job.i] !== s) continue;   // 等的時候行程被改了
      if (res) { if (res.tz) T.tz = res.tz; s.leg.tr = {src: "tt", key: job.key, q: job.go, date: job.date, start: res.start, arr: res.arr, steps: res.steps, at: Date.now()}; }
      else s.leg.tr = {src: "none", key: job.key, q: job.go, at: Date.now(), err};
      persist(T, true);
      // 使用者正在拖曳、開選單或看確認視窗時先不重畫，等關掉再畫，免得點到一半畫面跳掉
      for (let w = 0; w < 600 && (D.on || $("#sheet").classList.contains("on") || ($("#menu") && !$("#menu").hidden)); w++) await sleep(500);
      if (S.trip !== T || !getTrips().some(x => x.id === T.id)) break;
      if (S.view === "trip" && !S.live && !D.on && (S.tab === "plan" || S.tab === "over")) { const sc = $("#trip-scroll"), y = sc ? sc.scrollTop : 0; renderTrip(); if (sc) sc.scrollTop = y; }
    }
  } finally {
    TT.busy = false;
    if (TT.again) { TT.again = false; setTimeout(() => ttFix(T), 400); }
  }
}
function planHtml() {
  const T = S.trip; S.day = clamp(S.day, 0, T.days.length - 1);
  const di = S.day, d = T.days[di];
  const live = S.live && S.live.kind === "day" && S.live.di === di;
  let h = `<div class="daybar"><span class="cal">${ICON.cal}</span>${T.days.map((x, i) => `<button class="dchip ${i === di ? "on" : ""}" data-act="day" data-i="${i}"><i style="background:${dayColor(i)}"></i>第${i + 1}天${wxFor(T, i) ? " " + WXC(wxFor(T, i).code)[0] : ""}${T.date ? ` <small style="font-weight:600;color:var(--mute)">${dateLabel(addDays(T.date, i)).replace(/（.）/, "")}</small>` : ""}</button>`).join("")}</div>`;
  const W = wxFor(T, di);
  h += `<div class="dtitle">${esc(d.title || `第 ${di + 1} 天`)}${T.date ? `<small>${dateLabel(addDays(T.date, di))}${W ? ` · ${WXC(W.code)[0]} ${WXC(W.code)[1]} ${W.min}～${W.max}° · 降雨 ${W.pop}%` : ""}</small>` : ""}</div>`;
  const tm = dayTimes(T, di);
  h += `<div class="tools">
    <button class="tool" data-act="day-mode">${d.mode === "drive" ? ICON.car + "開車" : ICON.walk + "大眾運輸"}</button>
    <button class="tool" data-act="day-time">${ICON.clock}${esc(d.start)}–${esc(d.end)}</button>
    <button class="tool teal" data-act="replan" ${S.abort ? "disabled" : ""}>${ICON.spark}重排這天</button>
    <button class="tool" data-act="smart">${ICON.sort}排順路</button>
    <button class="tool" data-act="day-route">${ICON.route}整天路線</button></div>`;
  if (live) {
    h += `<div class="okbox"><span class="dots"><i></i><i></i><i></i></span>&nbsp; AI 正在重新規劃第 ${di + 1} 天…</div>`;
    d.stops.forEach((s, i) => { h += `<div class="lrow${S.lastNew === s.id ? " new" : ""}"><span class="n" style="background:${dayColor(di)}">${i + 1}</span>${tileHtml(s)}<div class="tx"><small>${esc(s.type)}</small><b>${esc(s.name)}</b></div></div>`; });
    return h + `<div class="skel"></div><div class="skel" style="width:70%"></div>`;
  }
  if (!live && d.stops.length && typeof flAddBox === "function") h += flAddBox(T, di);
  if (!live && d.stops.length && !d.stops.some(s => s.type === "早餐") && !(d.stops[0] && d.stops[0].fl) && toMin(d.start) < 630) h += `<div class="okbox bk"><span>🥐 這天還沒排早餐</span><button class="btn line small" data-act="add-bk" ${S.abort ? "disabled" : ""}>${S.bkbusy ? "AI 正在找…" : "幫我加早餐"}</button></div>`;
  if (!live && d.stops.length) { const c = dayCost(T, di); h += `<div class="dcost"><b>💰 這天約 NT$${money(c.total)}</b><small>${d.mode === "drive" ? "油錢停車" : "車資"} ${money(c.move)} · 門票 ${money(c.tickets)} · 吃 ${money(c.food)}${c.stay ? ` · 住 ${money(c.stay)}` : ""}</small></div>`; }
  if (!live && T.date && !W && d.stops.length) { const ahead = Math.round((new Date(addDays(T.date, di) + "T00:00:00") - new Date(new Date().toDateString())) / 864e5); if (ahead > 15) h += `<div class="hnote" style="margin:0 0 12px">🌤️ 出發前 16 天內會顯示這天的天氣，下雨會提醒你換室內景點。</div>`; }
  if (!live && isRain(W)) h += `<div class="warnbox rain"><span>🌧️ 這天降雨機率 ${W.pop}%，戶外的站可能會淋雨。</span><button class="btn line small" data-act="wx-indoor" ${S.abort ? "disabled" : ""}>換成室內景點</button></div>`;
  if (tm.fl && tm.fl.tight) h += `<div class="warnbox">✈️ 約 ${hhmm(tm.fl.arr)} 才到機場，離 ${hhmm(tm.fl.fd)} 起飛不到 2 小時（國際線建議 2～3 小時前到）：可以刪一站或縮短停留。</div>`;
  if (tm.late) h += `<div class="warnbox">⏰ 這天排到 ${hhmm(tm.end)}，超過 ${esc(d.end)}：可以刪一站、縮短停留，或重排這天。</div>`;
  const hw = d.stops.map((s, i) => hoursWarn(T, di, s, tm.list[i].arr, tm.list[i].dep));
  const nw = hw.filter(Boolean).length;
  if (nw) h += `<div class="warnbox">🕘 有 ${nw} 站的時間對不上營業時間，看一下標橘色的站，可以換順序或換一站。</div>`;
  h += `<div id="stops">`;
  d.stops.forEach((s, i) => {
    const t = tm.list[i], ty = typeOf(s.type);
    h += legHtml(T, di, i, s, t);
    if (s.fl && typeof flCardHtml === "function") { h += flCardHtml(T, di, i, s, t); return; }
    h += `<div class="stopwrap ${S.flash === s.id ? "flash" : ""}" data-i="${i}" data-id="${s.id}"><div class="stop ${ty.meal ? "meal" : ""}" data-act="card" data-i="${i}">
      <span class="num" style="background:${dayColor(di)}">${i + 1}</span>
      ${tileHtml(s)}
      <div class="body"><div class="kind">${esc(s.type)}${s.local && s.local !== s.name ? ` · ${esc(s.local)}` : ""}</div><div class="nm">${esc(s.name)}</div>
        <div class="tm ${t.dep > toMin(d.end) ? "late" : ""}">${hhmm(t.arr)} – ${hhmm(t.dep)} <span style="color:var(--mute);font-size:12px">· 停留 ${dur(s.stay)}</span></div>
        ${hw[i] ? `<div class="hwarn">⚠️ ${esc(hw[i])}${hoursOf(T, s, di)?.src === "AI" ? "（AI 估的營業時間）" : ""}</div>` : !T.date && s.closed ? `<div class="hnote">🕘 固定公休：${esc(s.closed)}</div>` : ""}
        ${s.why ? `<div class="why">${esc(s.why)}</div>` : ""}${s.alt ? `<div class="alt">備選：${esc(s.alt)}</div>` : ""}</div>
      <div class="side"><span class="handle" data-drag="${i}" aria-label="拖曳換順序">${ICON.grip}</span><button class="more" data-act="stop-menu" data-i="${i}" aria-label="更多">⋯</button><button class="nav" data-act="nav" data-i="${i}" aria-label="導航">${ICON.nav}</button></div>
    </div></div>`;
  });
  h += `</div>`;
  if (!d.stops.length) h += `<div class="empty">這天還沒有站，可以加一站或讓 AI 重排。</div>`;
  if (!live && d.dropped && d.dropped.length) h += `<div class="hnote" style="margin:4px 0 12px">🚫 時間來不及、沒排進去：${d.dropped.map(x => `${esc(x.name)}（${esc(x.why)}）`).join("、")}</div>`;
  const L = lodgeFor(T, di);
  if (L && L.hotel) {
    const n = hotelShown(T, di + 1).list.length, open = S.hcmp === di + 1;
    h += `<div class="dayend"><span class="e">🛏️</span><span class="grow">約 ${hhmm(tm.end)} 結束，第 ${di + 1} 晚住 <b>${esc(L.area)}</b><br><small>★ ${L.hotel.rating.toFixed(1)} · NT$${money(L.hotel.min)}～${money(L.hotel.max)}／晚</small></span>${n > 1 ? `<button class="btn line small" data-act="hcmp" data-n="${di + 1}">${open ? "收起" : `比較 ${n} 家`}</button>` : ""}</div>`;
    if (open) h += hotelCompare(T, di + 1);
  } else if (L) h += `<div class="dayend"><span class="e">🛏️</span><span>約 ${hhmm(tm.end)} 結束，晚上住 <b>${esc(L.area)}</b></span></div>`;
  else if (di === T.days.length - 1 && d.stops.length) { const B = d.stops[d.stops.length - 1].fl; h += `<div class="dayend"><span class="e">🏁</span><span>${B && B.dir === "back" ? `${esc(B.dep)} 起飛，約 ${esc(B.arr)} 回到${esc(B.toName)}（台灣時間）` : `約 ${hhmm(tm.end)} 結束這趟旅程`}</span></div>`; }
  h += `<div class="addrow"><button class="btn line small" data-act="add-stop">${ICON.plus} 加一站</button></div>`;
  h += `<p class="hint">按住右邊的 ⠿ 拖曳可以換順序；時間會自動重算。移動時間是估計。</p>`;
  return h;
}
function hotelCompare(T, night) {   // 這晚的住宿比較卡
  const {H, list, hidden} = hotelShown(T, night), pick = hotelPick(T, night), nx = nextStart(T, night), f = formFrom(T.form || {});
  let h = `<div class="hcmp">`;
  if (!list.length) h += `<div class="s">這晚 AI 推薦的住宿都不到 ${minRate().toFixed(1)} 分或沒有分數，所以沒列出。可以按「重新找住宿」再找一次。</div>`;
  const dist = x => nx && hasPos(x) ? km(x, nx) : null;
  const cheap = list.length > 1 ? Math.min(...list.map(mid)) : null, best = list.length > 1 ? Math.max(...list.map(x => x.rating)) : null;
  const ds = list.map(dist).filter(v => v != null), near = list.length > 1 && ds.length > 1 ? Math.min(...ds) : null;
  list.forEach(x => {
    const on = x === pick, k = dist(x);
    const tags = [];
    if (cheap != null && mid(x) === cheap) tags.push(["最便宜", "g"]);
    if (best != null && x.rating === best) tags.push(["評分最高", "y"]);
    if (near != null && k === near) tags.push(["離隔天最近", "b"]);
    if (f.elders && x.elder) tags.push(["適合長輩", ""]);
    if ((f.kids || f.babies) && x.kids) tags.push(["親子友善", ""]);
    h += `<div class="hopt ${on ? "on" : ""}"><div class="hh"><b>${esc(x.name)}</b><small>${esc([x.kind, x.area].filter(Boolean).join(" · "))}</small></div>
      <div class="hf"><span class="star">★ ${x.rating.toFixed(1)}</span><span>NT$${money(x.min)}${x.max > x.min ? "～" + money(x.max) : ""}／晚</span>${k != null ? `<span>離隔天第一站 ${k < 1 ? Math.round(k * 1000) + " 公尺" : k.toFixed(1) + " 公里"}</span>` : ""}</div>
      ${tags.length ? `<div class="htags">${tags.map(([t, c]) => `<span class="tag ${c}">${t}</span>`).join("")}</div>` : ""}
      ${x.why ? `<div class="m">${esc(x.why)}</div>` : ""}
      <div class="acts"><button class="btn ${on ? "main" : "line"} small" data-act="hotel-pick" data-n="${night}" data-id="${x.id}">${on ? "✓ 住這家" : "選這家"}</button><button class="btn line small" data-act="hotel-rev" data-n="${night}" data-id="${x.id}">看評價</button><button class="btn line small" data-act="hotel-book" data-n="${night}" data-id="${x.id}">訂房</button></div></div>`;
  });
  h += `<p class="hint">★ 是 AI 知道的 Google 評分，不是即時的；只列 ${minRate().toFixed(1)} 分以上${hidden ? `，另外 ${hidden} 家不到或沒分數，沒列出` : ""}。訂之前按「看評價」確認最新分數和評論；「訂房」打開 Booking，只列 8 分以上。</p></div>`;
  return h;
}
function budgetHtml(T) {   // 預算：每天和整趟
  if (!T.days.length) return "";
  const C = tripCost(T), b = C.budget;
  let h = `<div class="blk"><h3>預算估計<small>${T.form && T.form.adults != null ? whoText(T.form, "、") : T.people + " 人"}合計 · ${C.tot.flight ? "含選的機票" : "不含機票"}${T.mode === "drive" ? "、不含租車" : ""}</small></h3><div class="box">`;
  if (b) {
    const over = C.tot.total - b, pct = Math.min(100, C.tot.total / b * 100);
    h += `<div class="budbar ${over > 0 ? "over" : ""}"><i style="width:${pct}%"></i></div><div class="s" style="margin:6px 0 10px">預算 NT$${money(b)}，估計 NT$${money(C.tot.total)}${over > 0 ? `，<b class="red">超過約 NT$${money(over)}</b>` : `，還剩約 NT$${money(-over)}`}</div>`;
    if (over > 0) h += `<div class="warnbox">💸 超過預算了。${C.save > 0 ? `每晚都選最便宜的住宿可以省約 NT$${money(C.save)}；` : ""}也可以少排要門票的景點${T.mode === "drive" ? "，或改大眾運輸" : ""}。</div>`;
  }
  h += `<div class="cost">`;
  C.days.forEach((c, i) => { h += `<span class="k">第 ${i + 1} 天<small>交通 ${money(c.move)} · 門票 ${money(c.tickets)} · 吃 ${money(c.food)}${c.stay ? ` · 住 ${money(c.stay)}` : ""}</small></span><span class="v">NT$${money(c.total)}</span>`; });
  if (C.tot.flight) h += `<span class="k">機票<small>${esc(T.flights.items[T.flights.pick].airline)} · 每人來回約 NT$${money(mid(T.flights.items[T.flights.pick]))}</small></span><span class="v">NT$${money(C.tot.flight)}</span>`;
  h += `<span class="k tot">整趟</span><span class="v tot">NT$${money(C.tot.total)}</span></div>`;
  h += `<div class="acts"><button class="btn line small" data-act="budget-set">${b ? "改預算" : "設定預算"}</button></div>`;
  h += `<p class="hint">照每站的門票和餐費（AI 估的）、選的住宿、站跟站的距離算的，只是大概。${C.days.some(c => c.guess) ? "有些站沒有價格，用一般價格補。" : ""}</p></div></div>`;
  return h;
}
function hoursClashes(T) {   // 整趟：哪幾站那天公休或時間對不上
  const out = [];
  if (!T.date) return out;
  T.days.forEach((d, di) => { const tm = dayTimes(T, di); d.stops.forEach((s, i) => { const w = hoursWarn(T, di, s, tm.list[i].arr, tm.list[i].dep); if (w) out.push({di, s, w}); }); });
  return out;
}
function overHtml() {
  const T = S.trip;
  let h = "";
  const hc = S.live ? [] : hoursClashes(T);
  if (hc.length) h += `<div class="blk"><h3>🕘 營業時間要注意<small>${hc.length} 站 · 公休或時間對不上</small></h3>${hc.slice(0, 8).map(x => `<div class="hcrow"><div class="grow"><b>第 ${x.di + 1} 天 · ${esc(x.s.name)}</b><small>${esc(x.w)}</small></div><button class="btn line small" data-act="day" data-i="${x.di}" data-go="plan">去看</button></div>`).join("")}</div>`;
  else if (!S.live && !T.date && T.days.some(d => d.stops.some(s => s.closed))) h += `<div class="box dash" style="margin-bottom:12px"><div class="lodge"><div class="grow s">🕘 有些景點有固定公休日。加上旅行日期，就會幫你檢查有沒有排到公休那天。</div><button class="btn line small" data-act="set-date">選日期</button></div></div>`;
  if ((T.hotels || []).length) {
    h += `<div class="blk"><h3>住哪裡<small>${T.days.length - 1} 晚 · 每晚比較 2～3 家 · 都還沒訂</small></h3>`;
    T.hotels.forEach(H => { h += `<div class="nightlbl">第 ${H.night} 晚${T.date ? ` · ${dateLabel(addDays(T.date, H.night - 1))}` : ""}</div>` + hotelCompare(T, H.night); });
    h += `<button class="btn line small" data-act="find-hotels" ${S.abort ? "disabled" : ""}>${S.hbusy ? "AI 正在找住宿…" : "重新找住宿"}</button>`;
    if (!T.date) h += `<div class="box dash" style="margin-top:10px"><div class="lodge"><div class="grow s">加上旅行日期，訂房連結會帶入每一晚的日期。</div><button class="btn line small" data-act="set-date">選日期</button></div></div>`;
    h += `</div>`;
  } else if (T.days.length > 1) {
    h += `<div class="box dash"><div class="lodge"><div class="bed"><span>🛏️</span></div><div class="grow"><div class="t">還沒比較住宿</div><div class="s">讓 AI 每晚找 2～3 家評分 ${minRate().toFixed(1)} 以上的住宿，比價格、評分、離隔天景點多遠。</div></div></div><div class="acts"><button class="btn main small" data-act="find-hotels" ${S.abort ? "disabled" : ""}>${S.hbusy ? "AI 正在找住宿…" : "幫我找住宿"}</button></div></div>`;
  }
  if (T.lodging.length && !(T.hotels || []).length) {
    h += `<div class="blk"><h3>住哪裡<small>${Math.max(0, T.days.length - 1)} 晚 · 都還沒訂</small></h3>`;
    T.lodging.forEach((l, i) => {
      h += `<div class="box"><div class="lodge"><div class="bed"><span>🛏️</span></div><div class="grow"><div class="t">${esc(l.area)}</div><div class="s">${esc(l.nights)}${l.max ? ` · 每晚約 NT$${money(l.min)}～${money(l.max)}` : ""}</div>${l.why ? `<div class="m">${esc(l.why)}</div>` : ""}</div></div>
        <div class="acts"><button class="btn line small" data-act="hotel-search" data-i="${i}">找住宿</button><button class="btn line small" data-act="hotel-map" data-i="${i}">在地圖看</button></div></div>`;
    });
    if (!T.date) h += `<div class="box dash"><div class="lodge"><div class="grow s">加上旅行日期，找住宿的連結會帶入對的日期。</div><button class="btn line small" data-act="set-date">選日期</button></div></div>`;
    h += `</div>`;
  }
  if (T.dest && !isTW(T.dest)) h += flightHtml(T);
  if (T.summary) h += `<div class="blk"><h3>關於這趟旅程</h3><p class="about">${esc(T.summary)}</p></div>`;
  h += `<div class="blk"><h3>每天一覽<small>點一下看那天</small></h3><div class="box">`;
  T.days.forEach((d, i) => {
    const tm = dayTimes(T, i);
    h += `<button class="dayov" data-act="goto-day" data-i="${i}"><span class="dn" style="background:${dayColor(i)}">第<b>${i + 1}</b>天</span><span class="grow"><div class="dt">${esc(d.title)}</div><div class="ds">${d.stops.map(s => esc(s.name)).join(" → ")}</div><div class="ds">${d.mode === "drive" ? "🚗 開車" : "🚇 大眾運輸"} · ${esc(d.start)}–${hhmm(tm.end)}</div></span></button>`;
  });
  h += `</div></div>`;
  h += budgetHtml(T);
  if (T.notes.length) h += `<div class="blk"><h3>出發前須知</h3><div class="box"><ul class="notes">${T.notes.map((n, i) => `<li><span class="i">${i + 1}</span><span>${esc(n)}</span></li>`).join("")}</ul></div></div>`;
  h += `<p class="hint">時間、價格、營業狀況都是 AI 的估計，出發前以官方資訊為準。</p>`;
  return h;
}
function eatHtml() {
  const T = S.trip;
  let h = `<div class="blk"><h3>必吃推薦<small>${T.foods.length} 個</small></h3><div class="box">`;
  if (!T.foods.length) h += `<div class="s">這趟沒有推薦清單；行程裡的吃飯站在「行程」看。</div>`;
  T.foods.forEach((f, i) => {
    h += `<div class="food"><div class="fe"><span>${["🍜", "🍣", "🥟", "🍰", "🍢", "🍛"][i % 6]}</span></div><div class="grow"><b>${esc(f.name)}</b>${f.dish ? `<div class="s">招牌：${esc(f.dish)}</div>` : ""}<div class="m">${esc([f.area, f.why].filter(Boolean).join(" · "))}</div>
      <button class="linkbtn" data-act="food-map" data-i="${i}">在 Google 地圖找 ›</button></div></div>`;
  });
  h += `</div></div>`;
  const meals = [];
  T.days.forEach((d, di) => d.stops.forEach((s, i) => { if (isMeal(s)) meals.push({s, di, i}); }));
  if (meals.length) {
    h += `<div class="blk"><h3>行程裡的餐廳<small>${meals.length} 家</small></h3><div class="box">`;
    meals.forEach(({s, di, i}) => {
      h += `<button class="dayov" data-act="goto-stop" data-d="${di}" data-i="${i}"><span class="dn" style="background:${dayColor(di)}">第<b>${di + 1}</b>天</span><span class="grow"><div class="dt">${esc(s.name)}</div><div class="ds">${esc(s.type)}${s.why ? " · " + esc(s.why) : ""}${s.alt ? `　備選：${esc(s.alt)}` : ""}</div></span></button>`;
    });
    h += `</div></div>`;
  }
  if (T.lodging.length) {
    h += `<div class="blk"><h3>住宿區域</h3>`;
    T.lodging.forEach((l, i) => { h += `<div class="box"><div class="lodge"><div class="bed"><span>🛏️</span></div><div class="grow"><div class="t">${esc(l.area)}</div><div class="s">${esc(l.nights)}${l.max ? ` · 每晚約 NT$${money(l.min)}～${money(l.max)}` : ""}</div><div class="m">${esc(l.why)}</div></div><button class="btn line small" data-act="hotel-search" data-i="${i}">找住宿</button></div></div>`; });
    h += `</div>`;
  }
  return h;
}
function packHtml() {
  const T = S.trip, n = T.pack.filter(p => p.on).length;
  let h = `<div class="blk"><h3>打包清單<small>${n} / ${T.pack.length}</small></h3><div class="packbar"><i style="width:${T.pack.length ? n / T.pack.length * 100 : 0}%"></i></div>`;
  T.pack.forEach((p, i) => { h += `<button class="pack ${p.on ? "on" : ""}" data-act="pack" data-i="${i}"><span class="cb">✓</span><span class="tx">${esc(p.t)}</span><span class="x" data-act="pack-del" data-i="${i}" aria-label="刪除">✕</span></button>`; });
  h += `<div class="addline"><input class="inp" id="pack-new" maxlength="30" placeholder="加一項，例如 自拍棒" enterkeyhint="done"><button class="btn main small" data-act="pack-add">加入</button></div></div>`;
  return h;
}

/* ===== 地圖 ===== */
const M = {map: null, tiles: null, layer: null, markers: {}, style: "", err: 0, ok: false};
function ensureMap() {
  const off = $("#mapoff");
  if (!window.L || !navigator.onLine) { off.hidden = false; return false; }
  off.hidden = true;
  if (!M.map) {
    M.map = L.map("map", {zoomControl: false, attributionControl: false, tap: true}).setView([25.03, 121.56], 11);
    M.layer = L.layerGroup().addTo(M.map);
    M.map.on("zoomend", declutter);
  }
  const look = load(K.tiles, "soft") === "osm" ? "osm" : "soft";
  $("#map").classList.toggle("m-soft", look === "soft");
  $("#map").classList.toggle("m-dark", isDark());
  if (!M.tiles) {
    M.tiles = L.tileLayer(TILE_URL, {maxZoom: 19, detectRetina: false, crossOrigin: false});
    M.tiles.on("tileload", () => { M.ok = true; });
    M.tiles.addTo(M.map);
    $("#attr").innerHTML = TILE_ATTR;
    $$("#attr a").forEach(a => a.addEventListener("click", e => { e.preventDefault(); openUrl(a.href); }));
  }
  return true;
}
function declutter() {   // 疊在一起的點錯開一點；字會壓到別的點或字就先不顯示
  if (!M.map || !M.pins || !M.pins.length) return;
  const items = M.pins.map(p => ({p, el: p.mk.getElement(), at: M.map.latLngToContainerPoint(p.mk.getLatLng())})).filter(o => o.el);
  const placed = [];
  items.forEach(o => {   // 先錯開
    let dx = 0, dy = 0, k = 0;
    while (k < 8 && placed.some(q => Math.hypot(q.x - (o.at.x + dx), q.y - (o.at.y + dy)) < 22)) { k++; const a = -Math.PI / 4 + k * Math.PI / 3; dx = Math.round(Math.cos(a) * 24 * Math.ceil(k / 6)); dy = Math.round(Math.sin(a) * 24 * Math.ceil(k / 6)); }
    o.dx = dx; o.dy = dy; o.x = o.at.x + dx; o.y = o.at.y + dy; placed.push({x: o.x, y: o.y});
    o.el.querySelectorAll(".pn, .pl").forEach(c => { c.style.marginLeft = dx + "px"; c.style.marginTop = dy + "px"; });
  });
  const boxes = items.map(o => ({l: o.x - 15, t: o.y - 15, r: o.x + 15, b: o.y + 15}));
  const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const order = items.slice().sort((a, b) => (b.p.sel ? 1 : 0) - (a.p.sel ? 1 : 0));
  order.forEach(o => {
    const pl = o.el.querySelector(".pl"); if (!pl) return;
    o.el.classList.remove("nolab", "lableft");
    const w = pl.offsetWidth || pl.textContent.length * 12;
    const free = bx => !boxes.some((q, i) => items[i] !== o && hit(bx, q));
    const right = {l: o.x + 17, t: o.y - 10, r: o.x + 17 + w, b: o.y + 7}, left = {l: o.x - 17 - w, t: o.y - 10, r: o.x - 17, b: o.y + 7};
    if (free(right)) boxes.push(right);
    else if (free(left)) { o.el.classList.add("lableft"); boxes.push(left); }
    else o.el.classList.add("nolab");
  });
}
function pinIcon(n, color, label, cls) {
  return L.divIcon({className: "pin " + (cls || ""), html: `<div class="pn" style="background:${color}">${n}</div>${label ? `<div class="pl">${esc(label)}</div>` : ""}`, iconSize: [0, 0]});
}
function drawMap(fit) {
  if (!M.map || !S.trip) return;
  const T = S.trip;
  M.layer.clearLayers(); M.markers = {}; M.pins = [];
  const all = S.live && S.live.kind === "plan" || S.tab === "over" || S.tab === "eat" || S.tab === "pack";
  const days = all ? T.days.map((_, i) => i) : [S.day];
  const pts = [];
  days.forEach(di => {
    const d = T.days[di]; if (!d) return;
    const line = [];
    const start = prevPoint(T, di, 0); if (start && !all && !(d.stops[0] && d.stops[0].fl)) line.push([start.lat, start.lng]);
    d.stops.forEach((s, i) => {
      if (!hasPos(s)) return;
      const cls = (S.lastNew === s.id ? "new " : "") + (S.sel === s.id ? "sel" : "");
      const label = S.live && S.live.kind === "plan" ? (di === T.days.length - 1 ? s.name : "") : all ? "" : s.name;
      const mk = L.marker([s.lat, s.lng], {icon: pinIcon(i + 1, dayColor(di), label, cls), zIndexOffset: S.sel === s.id ? 1000 : 0, keyboard: false});
      mk.on("click", () => focusCard(di, i));
      mk.addTo(M.layer); M.markers[s.id] = mk; M.pins.push({mk, sel: S.sel === s.id});
      line.push([s.lat, s.lng]); pts.push([s.lat, s.lng]);
    });
    const L2 = lodgeFor(T, di); if (L2 && hasPos(L2) && !all) line.push([L2.lat, L2.lng]);
    if (line.length > 1) L.polyline(line, {color: isDark() ? "#9fb5ae" : "#22302C", weight: 2.5, opacity: .55, dashArray: "2 7", lineCap: "round"}).addTo(M.layer);
  });
  if (!all) drawRides(T, S.day);
  S.lastNew = null;
  const hp = [];
  if (all) (T.hotels || []).forEach(H => { const x = hotelPick(T, H.night); if (x && hasPos(x)) hp.push([x, `第${H.night}晚`]); });
  else { const x = hotelPick(T, S.day + 1); if (x && hasPos(x)) hp.push([x, x.name]); }
  hp.forEach(([x, lab]) => {
    const hm = L.marker([x.lat, x.lng], {icon: pinIcon("🛏", "#fff", lab, "hotel"), keyboard: false, zIndexOffset: 500}).on("click", () => { S.tab = "over"; renderTrip(); }).addTo(M.layer);
    M.pins.push({mk: hm, sel: false});
    if (!all) pts.push([x.lat, x.lng]);
  });
  if (S.hotel) T.lodging.forEach((l, i) => {
    if (!hasPos(l)) return;
    const hm = L.marker([l.lat, l.lng], {icon: pinIcon("🛏", "#fff", l.area, "hotel"), keyboard: false}).on("click", () => { S.tab = "over"; renderTrip(); }).addTo(M.layer);
    M.pins.push({mk: hm, sel: false});
    pts.push([l.lat, l.lng]);
  });
  const doFit = anim => {
    if (pts.length > 1) M.map.fitBounds(L.latLngBounds(pts).pad(0.12), {animate: anim, maxZoom: 15, paddingTopLeft: [24, 70], paddingBottomRight: [24, 40]});
    else if (pts.length === 1) M.map.setView(pts[0], 14, {animate: anim});
    else if (T.dest && hasPos(T.dest)) M.map.setView([T.dest.lat, T.dest.lng], 11, {animate: anim});
  };
  M.map.invalidateSize({pan: false});
  if (fit) { doFit(true); M.needFit = true; }
  declutter();
  clearTimeout(M.fitT);   // 面板高度動畫跑完再對一次，免得點擠在角落
  M.fitT = setTimeout(() => { if (!M.map) return; M.map.invalidateSize({pan: false}); if (M.needFit) { M.needFit = false; doFit(false); } declutter(); }, 340);
}
function drawRides(T, di) {   // 這天大眾運輸：路線畫上地圖，上車站、下車站標小圓點（選到的站標名字）
  const d = T.days[di]; if (!d || d.mode === "drive") return;
  const tm = dayTimes(T, di), dark = isDark();
  d.stops.forEach((s, i) => {
    if (s.leg.w) return;
    const tr = tm.list[i].tr, steps = tr ? tr.steps : s.leg.ride; if (!steps) return;
    const sel = S.sel === s.id;
    steps.forEach(x => {
      if (x.m === "walk") return;
      const col = x.color ? "#" + x.color : rideMode(T, x.m)[2];
      const a = x.from && x.from.lat != null ? [x.from.lat, x.from.lng] : null, b = x.to && x.to.lat != null ? [x.to.lat, x.to.lng] : null;
      const path = x.geo ? polyDec(x.geo[0], x.geo[1]) : a && b ? [a, b] : null;
      if (path && path.length > 1) L.polyline(path, {color: col, weight: sel ? 6 : 4, opacity: sel ? .95 : .7, dashArray: x.geo ? null : "6 6", lineCap: "round", interactive: false}).addTo(M.layer);
      [[a, x.from, "上車", x.dep], [b, x.to, "下車", x.arr]].forEach(([ll, pt, w, tmn]) => {
        if (!ll) return;
        const c = L.circleMarker(ll, {radius: sel ? 7 : 5, color: col, weight: 3, fillColor: dark ? "#1b2422" : "#fff", fillOpacity: 1}).addTo(M.layer);
        const tip = `${esc(pt.n)} ${w}${tmn != null ? " " + hhmm(tmn) : ""}`;
        c.bindTooltip(tip, {permanent: sel, direction: "top", offset: [0, -6], className: "stntip"});
        c.on("click", () => c.openTooltip());
      });
    });
  });
}
function focusCard(di, i) {   // 點地圖上的點：切到那天、捲到卡片
  if (S.live) return;
  const s = S.trip.days[di].stops[i];
  S.tab = "plan"; S.day = di; S.sel = s.id; S.flash = s.id;
  renderTrip();
  const el = document.querySelector(`.stopwrap[data-id="${s.id}"]`);
  if (el) el.scrollIntoView({block: "center", behavior: "smooth"});
  setTimeout(() => { S.flash = null; }, 1300);
}
function focusStop(di, i) {   // 點卡片：地圖移到那一點
  const s = S.trip.days[di].stops[i]; if (!s) return;
  S.sel = s.id;
  if (M.map && hasPos(s)) { drawMap(false); M.map.panTo([s.lat, s.lng], {animate: true}); }
  if (setMapH.r < 0.3) setMapH(0.42);
}
window.addEventListener("online", () => { if (S.view === "trip") { ensureMap(); drawMap(true); if (!S.live) renderHead(); if (S.trip) { wxRefresh(S.trip); geoFix(S.trip); ttFix(S.trip); } } });
window.addEventListener("offline", () => { if (S.view === "trip") { ensureMap(); if (!S.live) renderHead(); } });

/* 面板高度：拉上拉下（三段） */
function setMapH(r) {
  setMapH.r = r;
  $("#rbody").style.setProperty("--maph", (r * 100).toFixed(1) + "%");
  clearTimeout(setMapH.t); setMapH.t = setTimeout(() => M.map && M.map.invalidateSize(), 320);
}
setMapH.r = 0.42;
(function panelDrag() {
  const grab = $("#grab"); let y0 = 0, r0 = 0, h = 1, on = false;
  grab.addEventListener("pointerdown", e => { on = true; y0 = e.clientY; r0 = setMapH.r; h = $("#rbody").clientHeight; grab.setPointerCapture(e.pointerId); $("#panel").classList.add("nodrag"); $("#mapbox").classList.add("nodrag"); });
  grab.addEventListener("pointermove", e => { if (on) setMapH(clamp(r0 + (e.clientY - y0) / h, 0.08, 0.85)); });
  const end = e => {
    if (!on) return; on = false;
    $("#panel").classList.remove("nodrag"); $("#mapbox").classList.remove("nodrag");
    const moved = Math.abs(e.clientY - y0) > 6, r = setMapH.r;
    const snaps = [0.12, 0.42, 0.72];
    let tgt = snaps.reduce((a, b) => Math.abs(b - r) < Math.abs(a - r) ? b : a);
    if (!moved) tgt = r0 < 0.3 ? 0.42 : r0 > 0.6 ? 0.42 : 0.12;
    setMapH(tgt);
  };
  grab.addEventListener("pointerup", end); grab.addEventListener("pointercancel", end);
})();

/* ===== 拖曳換順序（按住 ⠿） ===== */
const D = {on: false};
document.addEventListener("pointerdown", e => {
  const hd = e.target.closest && e.target.closest(".handle"); if (!hd || S.abort) return;
  const wrap = hd.closest(".stopwrap"), list = $("#stops"); if (!wrap || !list) return;
  e.preventDefault();
  const r = wrap.getBoundingClientRect();
  const ph = document.createElement("div"); ph.className = "ph"; ph.style.height = r.height + "px";
  list.classList.add("dragmode");
  $$("#stops .leg").forEach(l => { l.style.display = "none"; });
  const r2 = wrap.getBoundingClientRect();
  wrap.parentNode.insertBefore(ph, wrap);
  Object.assign(wrap.style, {position: "fixed", left: r2.left + "px", top: r2.top + "px", width: r2.width + "px", zIndex: 900, margin: 0});
  wrap.classList.add("dragwrap"); wrap.querySelector(".stop").classList.add("dragging");
  wrap.querySelector(".stop").style.position = "relative";
  D.on = true; D.wrap = wrap; D.ph = ph; D.from = +wrap.dataset.i; D.dy = e.clientY - r2.top; D.y = e.clientY; D.id = e.pointerId;
  D.sc = $("#trip-scroll");
  try { hd.setPointerCapture(e.pointerId); } catch (x) { /* 沒關係 */ }
  if (navigator.vibrate) navigator.vibrate(12);
  const tick = () => {   // 拖到上下邊緣自動捲動
    if (!D.on) return;
    const b = D.sc.getBoundingClientRect();
    if (D.y < b.top + 50) D.sc.scrollTop -= 8; else if (D.y > b.bottom - 50) D.sc.scrollTop += 8;
    placePh();
    D.raf = requestAnimationFrame(tick);
  };
  D.raf = requestAnimationFrame(tick);
}, {passive: false});
function placePh() {
  const items = $$("#stops .stopwrap").filter(w => w !== D.wrap);
  let before = null;
  for (const w of items) { const r = w.getBoundingClientRect(); if (D.y < r.top + r.height / 2) { before = w; break; } }
  const list = $("#stops");
  if (before) { if (D.ph.nextSibling !== before) list.insertBefore(D.ph, before); }
  else if (list.lastChild !== D.ph) list.appendChild(D.ph);
}
document.addEventListener("pointermove", e => {
  if (!D.on || e.pointerId !== D.id) return;
  e.preventDefault();
  D.y = e.clientY;
  D.wrap.style.top = (e.clientY - D.dy) + "px";
}, {passive: false});
function dragEnd(e) {
  if (!D.on || (e && e.pointerId !== D.id)) return;
  D.on = false; cancelAnimationFrame(D.raf);
  const kids = $$("#stops > .stopwrap, #stops > .ph").filter(w => w !== D.wrap);
  const to = kids.indexOf(D.ph);
  moveStop(S.day, D.from, to < 0 ? D.from : to);
}
document.addEventListener("pointerup", dragEnd);
document.addEventListener("pointercancel", dragEnd);

/* ===== 確認、刪除整個行程 ===== */
function askSheet(title, text, okLabel, fn) {
  sheetOpen(title, `<p class="asktx">${esc(text)}</p><div class="askbtns"><button class="btn line" id="ask-no">取消</button><button class="btn danger" id="ask-ok">${esc(okLabel)}</button></div>`, box => {
    box.querySelector("#ask-no").addEventListener("click", sheetClose);
    box.querySelector("#ask-ok").addEventListener("click", () => { sheetClose(); fn(); });
  });
}
function delTripAsk(id) {
  const list = getTrips(), t = list.find(x => x.id === id); if (!t) return;
  const n = t.days.reduce((a, d) => a + d.stops.length, 0);
  askSheet(`刪除「${t.title || "這趟旅程"}」？`, `${t.days.length} 天、${n} 站和打包清單都會一起刪掉。`, "刪除整個行程", () => {
    const before = getTrips(), idx = before.findIndex(x => x.id === id), gone = before[idx];
    if (idx < 0) return;
    save(K.trips, before.filter(x => x.id !== id));
    if (S.trip && S.trip.id === id) { S.abort && S.abort.abort && S.abort.abort(); S.trip = null; S.live = null; S.stack = []; show("home"); } else if (S.view === "home") renderHome();
    toast("行程刪掉了", {label: "復原", fn: () => { const now = getTrips(); if (now.some(x => x.id === id)) return; now.splice(Math.min(idx, now.length), 0, gone); save(K.trips, now); if (S.view === "home") renderHome(); toast("救回來了"); }});
  });
}

/* ===== 底部面板、選單 ===== */
function sheetOpen(title, html, mount) {
  closeMenu();
  $("#sh-title").textContent = title;
  $("#sh-body").innerHTML = html;
  $("#sheet").classList.add("on"); $("#dim").classList.add("on"); $("#sheet").setAttribute("aria-hidden", "false");
  if (mount) mount($("#sh-body"));
}
function sheetClose() { $("#sheet").classList.remove("on"); $("#dim").classList.remove("on"); $("#sheet").setAttribute("aria-hidden", "true"); SH.ctl && SH.ctl.abort(); }
function openMenu(anchor, items) {
  const m = $("#menu");
  m.innerHTML = items.map((it, i) => `<button data-mi="${i}" class="${it.danger ? "danger" : ""}">${it.ico || ""}<span>${esc(it.t)}</span></button>`).join("");
  m.hidden = false;
  const r = anchor.getBoundingClientRect(), mw = 210;
  const mh = m.offsetHeight;
  m.style.left = clamp(r.right - mw, 8, innerWidth - mw - 8) + "px";
  m.style.top = (r.bottom + mh + 8 > innerHeight ? Math.max(8, r.top - mh - 6) : r.bottom + 6) + "px";
  m.style.minWidth = mw + "px";
  m.onclick = e => { const b = e.target.closest("[data-mi]"); if (!b) return; closeMenu(); items[+b.dataset.mi].fn(); };
  setTimeout(() => document.addEventListener("pointerdown", menuOut, true), 0);
}
function menuOut(e) { if (!e.target.closest("#menu")) closeMenu(); }
function closeMenu() { const m = $("#menu"); if (m) m.hidden = true; document.removeEventListener("pointerdown", menuOut, true); }

const SH = {ctl: null, res: [], pick: null};
function addStopSheet(pos) {
  const T = S.trip, di = S.day, d = T.days[di];
  const st = {type: "景點", stay: 60, pos: pos == null ? d.stops.length : pos};
  SH.res = []; SH.pick = null;
  const posBtns = () => {
    const opts = [[0, "最前面"], ...d.stops.map((s, i) => [i + 1, `${i + 1}. ${s.name} 後`])];
    return opts.map(([v, t]) => `<button class="chip ${st.pos === v ? "on" : ""}" data-pos="${v}">${esc(t.length > 14 ? t.slice(0, 13) + "…" : t)}</button>`).join("");
  };
  const html = `<label class="search">${ICON.search}<input id="as-q" type="search" placeholder="地點或店名，例如 晴空塔" maxlength="60" enterkeyhint="search"></label>
    <div id="as-res" class="results"></div>
    <div class="lbl">類型</div><div class="chips" id="as-type">${TYPE_LIST.map(t => `<button class="chip ${t === st.type ? "on" : ""}" data-t="${t}">${TYPES[t].ico} ${t}</button>`).join("")}</div>
    <div class="lbl">停留多久</div><div class="stepper" style="padding:4px 0"><button data-st="-15">−</button><div class="val"><b id="as-stay" style="font-size:28px">${dur(st.stay)}</b></div><button data-st="15">＋</button></div>
    <div class="lbl">放在哪裡</div><div class="chips posgrid" id="as-pos">${posBtns()}</div>
    <button class="btn main" id="as-go" disabled>加到第 ${di + 1} 天</button>`;
  sheetOpen("加一站", html, box => {
    const q = box.querySelector("#as-q"), res = box.querySelector("#as-res"), go = box.querySelector("#as-go");
    const drawRes = () => {
      const t = q.value.trim();
      let h = SH.res.map((r, i) => `<button class="res ${SH.pick === r ? "on" : ""}" data-r="${i}"><span class="g">📍</span><span><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></span></button>`).join("");
      if (t) h += `<button class="res ${SH.pick && SH.pick.free ? "on" : ""}" data-r="free"><span class="g">✏️</span><span><b>就用「${esc(t)}」</b><small>${SH.res.length ? "" : SH.busy ? "搜尋中…" : "沒找到位置也可以加，之後會再查"}</small></span></button>`;
      res.innerHTML = h;
      go.disabled = !SH.pick;
    };
    let timer = 0;
    q.addEventListener("input", () => {
      SH.pick = null; clearTimeout(timer); drawRes();
      if (q.value.trim().length < 2) return;
      timer = setTimeout(async () => {
        SH.ctl && SH.ctl.abort(); const ctl = new AbortController(); SH.ctl = ctl; SH.busy = true; drawRes();
        try { SH.res = await searchNear(q.value.trim(), T, di, ctl.signal); } catch (e) { SH.res = []; }
        if (SH.ctl === ctl) { SH.busy = false; drawRes(); }
      }, 650);
    });
    res.addEventListener("click", e => {
      const b = e.target.closest("[data-r]"); if (!b) return;
      SH.pick = b.dataset.r === "free" ? {free: true, name: q.value.trim()} : SH.res[+b.dataset.r];
      drawRes();
    });
    box.querySelector("#as-type").addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (!b) return; st.type = b.dataset.t; box.querySelectorAll("#as-type .chip").forEach(c => c.classList.toggle("on", c === b)); if (TYPES[st.type].meal && st.stay === 60) { st.stay = 60; } });
    box.querySelectorAll("[data-st]").forEach(b => b.addEventListener("click", () => { st.stay = clamp(st.stay + +b.dataset.st, 15, 480); box.querySelector("#as-stay").textContent = dur(st.stay); }));
    box.querySelector("#as-pos").addEventListener("click", e => { const b = e.target.closest("[data-pos]"); if (!b) return; st.pos = +b.dataset.pos; box.querySelector("#as-pos").innerHTML = posBtns(); });
    go.addEventListener("click", () => {
      const p = SH.pick; if (!p) return;
      const s = {id: uid(), name: (p.name || "").slice(0, 60), local: "", type: st.type, stay: st.stay, why: "", alt: ""};
      if (!p.free && Number.isFinite(p.lat)) { s.lat = p.lat; s.lng = p.lng; s.geo = "osm"; }
      sheetClose();
      insertStop(di, st.pos, s);
    });
    setTimeout(() => q.focus(), 280);
  });
}
async function searchNear(q, T, di, signal) {   // 加一站：在這天的範圍附近找
  const pts = T.days[di].stops.filter(hasPos);
  const c = pts.length ? {lat: pts.reduce((a, s) => a + s.lat, 0) / pts.length, lng: pts.reduce((a, s) => a + s.lng, 0) / pts.length} : hasPos(T.dest) ? T.dest : null;
  let vb = "";
  if (c) { const dl = 0.35; vb = `&viewbox=${c.lng - dl},${c.lat + dl},${c.lng + dl},${c.lat - dl}`; }
  await geoSlot();
  const r = await netRequest("GET", NOMI + "&limit=6" + vb + "&q=" + encodeURIComponent(q), "", "", signal);
  const arr = r.status === 200 ? JSON.parse(r.text) : [];
  return arr.map(o => ({name: o.name || String(o.display_name || "").split(",")[0], sub: String(o.display_name || "").split(",").slice(1, 4).map(x => x.trim()).join("，"), lat: +o.lat, lng: +o.lon}))
    .filter(o => o.name && Number.isFinite(o.lat)).sort((a, b) => c ? km(c, a) - km(c, b) : 0);
}
function replanSheet() {
  const di = S.day, d = S.trip.days[di];
  let wish = "";
  sheetOpen(`重新規劃第 ${di + 1} 天`, `<p class="hint" style="margin-top:0">AI 會照你的要求重排這一天，其他天不動、不會重複。排完不滿意可以按〔復原〕。</p>
    <div class="chips" id="rp-chips">${QUICK_WISH.map(w => `<button class="chip" data-w="${esc(w)}">${esc(w)}</button>`).join("")}</div>
    <div class="lbl">還想怎麼改？（選填）</div><textarea class="inp" id="rp-t" maxlength="150" placeholder="例如：下午想去 ${esc(d.stops[0] ? d.stops[0].name : "某個地方")} 附近逛逛、晚餐想吃燒肉"></textarea>
    <button class="btn main" id="rp-go">${ICON.spark.replace("<svg", '<svg style="width:18px;height:18px"')} 重新規劃這天</button>`, box => {
    const sel = new Set();
    box.querySelector("#rp-chips").addEventListener("click", e => { const b = e.target.closest("[data-w]"); if (!b) return; const w = b.dataset.w; if (sel.has(w)) sel.delete(w); else sel.add(w); b.classList.toggle("on"); });
    box.querySelector("#rp-go").addEventListener("click", () => {
      wish = [...sel, box.querySelector("#rp-t").value.trim()].filter(Boolean).join("；");
      sheetClose(); replanDay(di, wish);
    });
  });
}
function timeSheet() {
  const T = S.trip, di = S.day, d = T.days[di];
  sheetOpen(`第 ${di + 1} 天的時間`, `<div class="row2"><label class="field"><span>出門</span>${timeSel("tm-s", d.start)}</label><label class="field"><span>回住宿</span>${timeSel("tm-e", d.end)}</label></div>
    <label class="pack" style="border:0;margin-top:8px" id="tm-all-l"><span class="cb" id="tm-all">✓</span><span>每天都用這個時間</span></label>
    <button class="btn main" id="tm-go">好了</button>`, box => {
    let all = false;
    box.querySelector("#tm-all-l").addEventListener("click", () => { all = !all; box.querySelector("#tm-all-l").classList.toggle("on", all); });
    box.querySelector("#tm-go").addEventListener("click", () => {
      const s = box.querySelector("#tm-s").value, e = box.querySelector("#tm-e").value;
      if (!/^\d\d:\d\d$/.test(s) || !/^\d\d:\d\d$/.test(e)) { toast("時間格式不對"); return; }
      (all ? T.days : [d]).forEach(x => { x.start = s; x.end = e; });
      sheetClose(); persist(); renderTrip(); toast("時間改好了，每站時間已重算");
    });
  });
}
function staySheet(di, i) {
  const s = S.trip.days[di].stops[i]; let v = s.stay;
  sheetOpen(`在「${s.name}」停留多久`, `<div class="stepper"><button data-st="-15">−</button><div class="val"><b id="sv" style="font-size:34px">${dur(v)}</b></div><button data-st="15">＋</button></div><button class="btn main" id="sv-go">好了</button>`, box => {
    box.querySelectorAll("[data-st]").forEach(b => b.addEventListener("click", () => { v = clamp(v + +b.dataset.st, 10, 600); box.querySelector("#sv").textContent = dur(v); }));
    box.querySelector("#sv-go").addEventListener("click", () => { snapshot("停留"); s.stay = v; sheetClose(); edited("停留時間改好了，後面的時間已重算"); });
  });
}
function moveDaySheet(di, i) {
  const T = S.trip, s = T.days[di].stops[i];
  sheetOpen(`把「${s.name}」移到…`, `<div class="chips">${T.days.map((d, k) => k === di ? "" : `<button class="chip" data-k="${k}"><i style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${dayColor(k)};border:1.3px solid var(--line)"></i>第 ${k + 1} 天</button>`).join("")}</div><p class="hint">會放在那天最後面，再拖曳到想要的位置。</p>`, box => {
    box.addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (!b) return; sheetClose(); moveToDay(di, i, +b.dataset.k); });
  });
}
function dateSheet() {
  const T = S.trip;
  sheetOpen("旅行日期", `<label class="field"><span>出發日</span><input class="inp" type="date" id="dt" value="${esc(T.date || addDays(today(), 14))}"></label><button class="btn main" id="dt-go">好了</button>`, box => {
    box.querySelector("#dt-go").addEventListener("click", () => { const v = box.querySelector("#dt").value; if (!v) return; T.date = v; sheetClose(); persist(); renderTrip(); toast("日期加好了"); wxRefresh(T, true); });
  });
}
function renameSheet() {
  const T = S.trip;
  sheetOpen("改名字", `<input class="inp" id="rn" maxlength="24" value="${esc(T.title)}"><button class="btn main" id="rn-go">好了</button>`, box => {
    box.querySelector("#rn-go").addEventListener("click", () => { const v = box.querySelector("#rn").value.trim(); if (v) T.title = v; sheetClose(); persist(); renderTrip(); });
  });
}

/* ===== 連結（Google 地圖網址、訂房搜尋） ===== */
const placeQ = (T, s) => `${s.local || s.name} ${T.dest && !isTW(T.dest) ? T.dest.name : ""}`.trim();
const mapSearch = q => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
function legUrl(T, di, i, transit) {
  const d = T.days[di], s = d.stops[i], p = prevPoint(T, di, i);
  const mode = d.mode === "drive" ? "driving" : s.leg.w && !transit ? "walking" : "transit";
  const dest = hasPos(s) ? `${s.lat},${s.lng}` : placeQ(T, s);
  let u = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(dest) + "&travelmode=" + mode;
  if (p) u += "&origin=" + encodeURIComponent(p.area ? `${p.lat},${p.lng}` : hasPos(p) ? `${p.lat},${p.lng}` : placeQ(T, p));
  return u;
}
function dayRouteUrl(T, di) {   // 整天路線：地圖自己的多站格式 /maps/dir/起點/站1/…（最多 10 個點）
  const d = T.days[di], pts = d.stops.map(s => hasPos(s) ? `${s.lat},${s.lng}` : placeQ(T, s));
  const st = prevPoint(T, di, 0); if (st) pts.unshift(`${st.lat},${st.lng}`);
  const pick = pts.length <= 10 ? pts : [...pts.slice(0, 9), pts[pts.length - 1]];
  return "https://www.google.com/maps/dir/" + pick.map(x => encodeURIComponent(String(x).replace(/\//g, " "))).join("/") + "/";
}
function hotelUrl(T, l) {
  const ss = `${l.area} ${T.dest && !isTW(T.dest) ? T.dest.name : ""}`.trim();
  let u = "https://www.booking.com/searchresults.zh-tw.html?ss=" + encodeURIComponent(ss) + "&no_rooms=1";
  const f = formFrom(T.form);
  u += "&group_adults=" + Math.max(1, f.adults + f.elders) + "&group_children=" + (f.kids + f.babies);
  for (let i = 0; i < f.kids; i++) u += "&age=8";
  for (let i = 0; i < f.babies; i++) u += "&age=1";
  if (T.date) u += "&checkin=" + T.date + "&checkout=" + addDays(T.date, Math.max(1, T.days.length - 1));
  return u;
}

/* ===== 地名查座標（Nominatim，背後慢慢查、一秒最多 1 次） ===== */
const G = {busy: false, last: 0};
async function geoSlot() { const w = G.last + GEO_GAP - Date.now(); if (w > 0) await sleep(w); G.last = Date.now(); }
function geoCache() { const c = load(K.geo, {}); return c && typeof c === "object" && !Array.isArray(c) ? c : {}; }
function geoPut(k, v) { const c = geoCache(); c[k] = v; const ks = Object.keys(c); if (ks.length > GEO_MAX) ks.slice(0, ks.length - GEO_MAX).forEach(x => delete c[x]); save(K.geo, c); }
async function geoQuery(q, vb) {   // 查一次 Nominatim；回傳 [{lat,lng,area}]，查不到回 []，連不上回 null
  await geoSlot();
  let r;
  try { r = await netRequest("GET", NOMI + "&limit=3&extratags=1" + (vb || "") + "&q=" + encodeURIComponent(q), "", ""); } catch (e) { r = {status: 0}; }
  if (r.status !== 200) return r.status === 0 ? null : [];
  let arr = []; try { arr = JSON.parse(r.text); } catch (e) { /* 不管 */ }
  const AREA = /^(country|state|province|region|county|city|town|municipality|city_district|district|suburb|borough|administrative|postcode)$/;   // 只查到整個城市或區的結果
  return (Array.isArray(arr) ? arr : []).map(o => ({lat: +o.lat, lng: +o.lon, area: AREA.test(o.addresstype || "") || AREA.test(o.type || ""), oh: o.extratags && o.extratags.opening_hours ? String(o.extratags.opening_hours).slice(0, 200) : ""})).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
}
const geoBox = (c, d) => `&viewbox=${c.lng - d},${c.lat + d},${c.lng + d},${c.lat - d}`;
function dayMid(d, not) {   // 同一天其他有位置的站的中位數位置
  const pts = d.stops.filter(x => x !== not && hasPos(x) && x.geo !== "far");
  if (!pts.length) return null;
  const med = a => { a = a.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
  return {lat: med(pts.map(x => x.lat)), lng: med(pts.map(x => x.lng))};
}
async function geoOne(T, s, d, center, far, dn) {   // 查一個點（站或住宿）；連不上回 false
  const q = s.local || s.name, ck = dn + "|" + q;
  let hit = geoCache()[ck];
  if (hit === undefined) {
    const farAI = hasPos(s) && center && km(center, s) > far;   // AI 給的位置離目的地太遠，可能是錯的
    let ok = [];
    if (hasPos(s)) {   // 先在 AI 給的位置附近確認
      const a = await geoQuery(q, geoBox(s, 0.3)); if (a === null) return false;
      ok = a.filter(p => !p.area && km(s, p) < GEO_FAR);
    } else {
      const ref = d && dayMid(d, s) || center, lim = d && dayMid(d, s) ? 30 : 60;
      const a = await geoQuery(q, ref ? geoBox(ref, lim / 100) : ""); if (a === null) return false;
      ok = a.filter(p => !p.area && (!ref || km(ref, p) < lim));
    }
    if (!ok.length && farAI && center) {   // 太遠又確認不到：改在目的地附近找同名的地方
      const a = await geoQuery(q, geoBox(center, 0.8) + "&bounded=1"); if (a === null) return false;
      ok = a.filter(p => !p.area && km(center, p) < far);
      if (!ok.length) ok = [{lat: NaN}];   // 找不到：不要用 AI 那個錯的位置
    }
    hit = ok.length ? (Number.isFinite(ok[0].lat) ? [ok[0].lat, ok[0].lng, ok[0].oh || ""] : "far") : null;
    geoPut(ck, hit);
  }
  if (hit === "far") { delete s.lat; delete s.lng; s.geo = "fail"; }
  else if (hit) { s.lat = hit[0]; s.lng = hit[1]; s.geo = "osm"; if (hit[2]) s.oh = hit[2]; }
  else if (!hasPos(s)) s.geo = "fail";
  return true;
}
async function geoFix(T) {
  if (G.busy || !navigator.onLine) return;
  G.busy = true;
  try {
    const center = hasPos(T.dest) ? T.dest : null, far = farKm(T.dest), dn = T.dest ? T.dest.name : "";
    if (T.originPos === undefined && T.form && T.form.origin) {   // 出發地：算第 1 天第 1 站的車程用（太遠的，例如搭飛機來，就不算）
      const ck = "origin|" + T.form.origin;
      let hit = geoCache()[ck];
      if (hit === undefined) { const a = await geoQuery(T.form.origin, center ? geoBox(center, 3) : ""); if (a === null) return; hit = a.length ? [a[0].lat, a[0].lng] : null; geoPut(ck, hit); }
      T.originPos = hit && (!center || km(center, {lat: hit[0], lng: hit[1]}) < 300) ? {lat: hit[0], lng: hit[1]} : null;
    }
    const todo = [];
    T.days.forEach(d => d.stops.forEach(s => todo.push([s, d])));
    (T.hotels || []).forEach(H => H.opts.forEach(h => todo.push([h, T.days[H.night] || T.days[H.night - 1]])));
    for (const [s, d] of todo) {
      if (s.geo === "osm" || s.geo === "fail") continue;
      if (S.trip !== T) return;
      if (!await geoOne(T, s, d, center, far, dn)) break;
      if (S.trip === T && S.view === "trip" && !S.live) { drawMap(false); }
    }
    T.days.forEach((_, i) => fixLegs(T, i));
    if (T.pruneNext != null) { const g = pruneLate(T, T.pruneNext === true ? null : T.pruneNext); delete T.pruneNext; if (g.length) toast(`地圖位置對好後，${g.length} 站到的時候會關門或太晚，已經拿掉（列在那天最下面）`); }
    if (S.trip === T) { persist(T); if (S.view === "trip" && !S.live && !D.on && (S.tab === "plan" || S.tab === "over")) { const sc = $("#trip-scroll"), y = sc ? sc.scrollTop : 0; renderTrip(); if (sc) sc.scrollTop = y; } }
  } finally { G.busy = false; }
}

function webUpdRow() {   // 工廠加（12/19）：線上更新狀態，沒更新時看得出卡在哪
  if (!(window.AndroidBridge && AndroidBridge.webUpdateInfo)) return "";
  let w = {}; try { w = JSON.parse(AndroidBridge.webUpdateInfo()) || {}; } catch (e) { }
  const t = ms => { if (!ms) return "還沒有"; const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const v = `${w.ver ? "線上 " + w.ver.slice(0, 6) : "用安裝時的"}・檢查 ${t(w.checked)}${w.err ? "・失敗：" + w.err : ""}`;
  return IOS.row({icon: IOS.ic("clock"), color: "gray", title: "畫面更新", value: esc(v)});
}

/* ===== 設定 ===== */
function renderSettings() {   // iOS 分組清單：每個設定一組，說明放在組的下面
  const k = getKey(), I = IOS, ic = IOS.ic, tiles = load(K.tiles, "soft");
  const seg = (items) => `<div class="seg">${items}</div>`;
  $("#set-body").innerHTML = `<h1 class="lt">設定</h1>` +
    I.group("Gemini 金鑰",
      I.row({icon: ic("key"), color: "blue", title: "金鑰", value: k ? `已設定（結尾 ${esc(k.slice(-4))}）` : "還沒設定"}) +
      `<div class="ir col"><input class="inp" id="set-key" type="password" autocomplete="off" placeholder="${k ? "貼上新的金鑰來更換" : "貼上金鑰（AIza 開頭）"}"><button class="btn main small" data-act="key-save">儲存</button></div>` +
      I.row({icon: ic("check"), color: "green", title: "測試金鑰", attrs: `data-act="key-test" ${k ? "" : "disabled"}`}) +
      I.row({icon: ic("link"), color: "gray", title: "去申請金鑰", attrs: `data-act="key-get"`}) +
      I.row({icon: ic("gauge"), color: "orange", title: "今天用了", value: `${usage()} / ${AI_PER_DAY} 次`}) +
      (k ? I.row({title: `<span class="ilink red">刪除金鑰</span>`, attrs: `data-act="key-del"`, chev: false}) : ""),
      "AI 排行程用你自己的 Google Gemini 免費金鑰。金鑰只存在這支手機，App 只會把它送給 Google 的 Gemini。") +
    I.group("AI 模型",
      I.row({icon: ic("spark"), color: "purple", title: "使用的模型", value: esc(AI_MODELS[0])}) +
      I.row({icon: ic("clock"), color: "gray", title: "剛剛回答的", value: AI_LAST ? esc(AI_LAST) : "這次還沒用過"}),
      `用最快的 Lite 版，幾秒就排好（店名偶爾不準，出發前看一下地圖）。它忙線時自動改用 ${AI_MODELS.slice(1).join("、")}；全部都忙時，倒數後自動再試 ${AI_RETRY.length} 次（不多算 AI 次數）。`) +
    (typeof homeAirCard === "function" ? homeAirCard() : "") +
    I.group("字體大小", `<div data-textsize></div>`, "整個 App 的字一起放大或縮小，會記住你的選擇。", "pad") +
    I.group("地圖樣式", seg(`<button class="${tiles === "soft" ? "on" : ""}" data-act="tiles" data-v="soft">柔和</button><button class="${tiles === "osm" ? "on" : ""}" data-act="tiles" data-v="osm">標準</button>`),
      "柔和：顏色淡一點，地圖上的站比較清楚；標準：OpenStreetMap 原本的顏色。深色模式會自動調暗。", "pad") +
    I.group("住宿最低評分", seg(RATES.map(r => `<button class="${minRate() === r ? "on" : ""}" data-act="min-rate" data-v="${r}">${r.toFixed(1)}</button>`).join("")),
      "AI 推薦住宿時，Google 評分低於這個分數的不列出。分數是 AI 知道的，不是即時的，訂之前點「看評價」確認。", "pad") +
    I.group("大眾運輸班表",
      I.row({icon: ic("bus"), color: "green", title: "查真的班表", value: I.sw(ttOn(), `data-act="tt-on" data-v="${ttOn() ? 0 : 1}"`, "查真的班表")}) +
      I.row({icon: ic("gauge"), color: "orange", title: "今天查了", value: `${ttUsed()} / ${TT_PER_DAY} 次`}),
      "大眾運輸的每一段，App 會用 Transitous（免費、不用金鑰的開放資料服務；台灣的資料來自交通部 TDX）查真的班表：搭哪一班車、幾點、在哪一站上下車，時間照那班車重算。查不到（那裡沒有資料、日期太遠、沒網路）就顯示 AI 估的搭法，標「估計」。") +
    I.group("資料和離線",
      I.row({icon: ic("trash"), color: "red", title: `<span class="ilink red">刪除全部行程</span>`, attrs: `data-act="clear-trips"`, chev: false}),
      "行程、打包清單、天氣都只存在這支手機；看過的地圖也會存起來（最多約 200MB），沒網路時一樣能看。刪掉 App 就會一起不見。") +
    I.group("關於", I.row({icon: ic("info"), color: "gray", title: "版本", value: `行程規劃 ${VERSION}`}) + webUpdRow(),
      "地圖和地名資料 © OpenStreetMap 貢獻者（ODbL）· 地名查詢 Nominatim · 天氣 Open-Meteo · 班表 Transitous（transitous.org）· 匯率 Rates By Exchange Rate API（open.er-api.com）· 地圖程式 Leaflet");
}
async function testKey() {
  const k = getKey(); if (!k) return;
  toast("測試中…");
  const r = await netRequest("GET", "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", k, "");
  toast(r.status === 200 ? "金鑰可以用 ✓" : r.status === 429 ? "金鑰可以用，但額度暫時用完" : r.status ? `金鑰不能用（${r.status}）` : "連不到 Gemini，看看網路");
}

/* ===== 分享（複製成文字） ===== */
function rideText(T, d, s, x) {   // 分享文字：每段怎麼搭
  if (d.mode === "drive" || s.leg.w) return "";
  const steps = x.tr ? x.tr.steps : s.leg.ride ? aiSteps(s.leg.ride, x.go, legMin(s, d.mode)) : null; if (!steps) return "";
  return steps.filter(y => y.m !== "walk").map(y => `　↳ ${x.tr ? "" : "約"}${hhmm(y.dep)} ${y.from.n || "?"} 搭 ${y.line || rideMode(T, y.m)[1]}${y.dir ? `（往${y.dir}）` : ""} → ${hhmm(y.arr)} ${y.to.n || "?"}${x.tr ? "" : "（估計）"}\n`).join("");
}
function tripText(T) {
  let t = `${T.title}（${T.days.length} 天${T.date ? "，" + dateLabel(T.date) + " 出發" : ""}）\n`;
  T.days.forEach((d, di) => {
    const tm = dayTimes(T, di);
    const w = wxFor(T, di);
    t += `\n第 ${di + 1} 天｜${d.title}｜${d.mode === "drive" ? "開車" : "大眾運輸"}${T.date ? "｜" + dateLabel(addDays(T.date, di)) : ""}${w ? `｜${WXC(w.code)[1]} ${w.min}～${w.max}°C` : ""}\n`;
    d.stops.forEach((s, i) => { t += rideText(T, d, s, tm.list[i]); t += `${hhmm(tm.list[i].arr)}–${hhmm(tm.list[i].dep)}  ${s.name}${s.why ? "：" + s.why : ""}\n`; });
    const L2 = lodgeFor(T, di); if (L2) t += `住：${L2.area}\n`;
  });
  const C = tripCost(T);
  t += `\n大約花費：NT$${money(C.tot.total)}（${T.form && T.form.adults != null ? whoText(T.form, "、") : T.people + " 人"}，不含機票）`;
  return t + "\n（時間、價格是估計，用「行程規劃」排的）";
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {
    const ta = document.createElement("textarea"); ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch (x) { /* 不行 */ } ta.remove(); return ok;
  }
}

/* ===== 點擊 ===== */
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b || b.disabled) return;
  const a = b.dataset.act, i = +b.dataset.i;
  const T = S.trip;
  switch (a) {
    case "back": back(); break;
    case "go-settings": go("settings"); break;
    case "new": {
      const dr = load(K.draft, null);
      S.form = dr && dr.form && dr.form.dest !== undefined ? formFrom(dr.form) : newForm();
      S.step = dr && dr.form ? clamp(dr.step || 0, 0, 3) : 0;
      if (!S.form.dest) S.step = 0;
      A.q = ""; A.results = []; go("ask"); break;
    }
    case "open-trip": { const t = getTrips().find(x => x.id === b.dataset.id); if (!t) return; S.trip = t; S.tab = "plan"; S.day = 0; S.sel = null; S.undo = null; S.live = null; go("trip"); setMapH(0.42); geoFix(t); wxRefresh(t); ttFix(t); break; }
    case "ask-edit": keepTyped(); S.step = i; renderAsk(); break;
    case "ask-next": askNext(); break;
    case "ask-clear": S.form = newForm(); S.step = 0; A.q = ""; A.results = []; save(K.draft, null); renderAsk(); break;
    case "ask-edit-from-trip": S.form = formFrom(S.trip.form); S.step = 3; S.live = null; S.stack = ["home"]; show("ask"); break;
    case "region": A.region = b.dataset.v; $("#q-res").innerHTML = destResults(); break;
    case "q-clear": A.q = ""; A.results = []; S.form.dest = null; renderAsk(); break;
    case "pick-place": { const p = PLACES.find(x => x.name === b.dataset.n); if (p) pickDest({name: p.name, country: p.country, lat: p.lat, lng: p.lng, ico: p.ico}); break; }
    case "pick-osm": { const r = A.results[i]; if (r) pickDest({name: r.name, country: r.country, sub: r.sub, lat: r.lat, lng: r.lng}); break; }
    case "pick-free": if (A.q.trim()) pickDest({name: A.q.trim().slice(0, 40), country: "", free: true}); break;
    case "date-mode": keepTyped(); S.form.dateMode = b.dataset.v; renderAsk(); break;
    case "days": keepTyped(); S.form.days = clamp(S.form.days + +b.dataset.d, 1, 10); renderAsk(); break;
    case "who": { keepTyped(); const f = S.form, k = b.dataset.k; f[k] = clamp((f[k] || 0) + +b.dataset.d, 0, 20); if (f.adults + f.elders < 1) f[k] = 1; f.people = headCount(f); renderAsk(); break; }
    case "mode": keepTyped(); S.form.mode = b.dataset.v; renderAsk(); break;
    case "style": { keepTyped(); const st = S.form.styles, v = b.dataset.v; const k = st.indexOf(v); if (k >= 0) st.splice(k, 1); else st.push(v); b.classList.toggle("on"); save(K.draft, {form: S.form, step: S.step}); break; }
    case "retry": if (S.trip) { S.form = formFrom(S.trip.form); startPlan(true); } break;
    case "tab": S.tab = b.dataset.v; renderTrip(S.tab !== "plan"); $("#trip-scroll").scrollTop = 0; break;
    case "day": S.day = i; S.sel = null; if (b.dataset.go) S.tab = b.dataset.go; renderTrip(true); $("#trip-scroll").scrollTop = 0; break;
    case "goto-day": S.tab = "plan"; S.day = i; renderTrip(true); $("#trip-scroll").scrollTop = 0; break;
    case "goto-stop": focusCard(+b.dataset.d, i); break;
    case "card": if (!e.target.closest(".side")) focusStop(S.day, i); break;
    case "nav": openUrl(legUrl(T, S.day, i)); break;
    case "leg-map": openUrl(legUrl(T, S.day, i, true)); break;
    case "stn": { const lat = +b.dataset.lat, lng = +b.dataset.lng; if (!Number.isFinite(lat) || !M.map) break; if (setMapH.r < 0.3) setMapH(0.42); setTimeout(() => { M.map.setView([lat, lng], 16, {animate: true}); }, 330); break; }
    case "tt-on": save(K.tt, b.dataset.v === "1"); renderSettings(); break;
    case "stop-menu": {
      const s = T.days[S.day].stops[i];
      if (s && s.fl && typeof flMenu === "function") { flMenu(b, i); break; }
      openMenu(b, [
        {t: "改停留時間", ico: "⏱️", fn: () => staySheet(S.day, i)},
        ...(T.days.length > 1 ? [{t: "移到別天", ico: "📅", fn: () => moveDaySheet(S.day, i)}] : []),
        {t: "在這站後面加一站", ico: "➕", fn: () => addStopSheet(i + 1)},
        {t: "在 Google 地圖看", ico: "🗺️", fn: () => openUrl(mapSearch(placeQ(T, s)))},
        ...(typeof goClockItem === "function" ? goClockItem(S.day, i) : []),
        {t: "刪除這站", ico: "🗑️", danger: true, fn: () => deleteStop(S.day, i)},
      ]);
      break;
    }
    case "add-stop": addStopSheet(); break;
    case "replan": replanSheet(); break;
    case "smart": smartOrder(S.day); break;
    case "day-mode": setDayMode(S.day, T.days[S.day].mode === "drive" ? "transit" : "drive"); break;
    case "day-time": timeSheet(); break;
    case "day-route": if (T.days[S.day].stops.length) openUrl(dayRouteUrl(T, S.day)); break;
    case "toggle-hotel": S.hotel = !S.hotel; $("#mc-hotel").classList.toggle("on", S.hotel); drawMap(true); break;
    case "fit": drawMap(true); break;
    case "hotel-search": openUrl(hotelUrl(T, T.lodging[i])); break;
    case "hotel-map": { const l = T.lodging[i]; if (hasPos(l) && M.map) { S.hotel = true; drawMap(false); M.map.setView([l.lat, l.lng], 14); if (setMapH.r < 0.3) setMapH(0.42); } else openUrl(mapSearch(l.area + " " + (T.dest ? T.dest.name : ""))); break; }
    case "food-map": { const f = T.foods[i]; openUrl(mapSearch(`${f.name} ${f.area || ""} ${T.dest ? T.dest.name : ""}`.trim())); break; }
    case "set-date": dateSheet(); break;
    case "pack-del": e.stopPropagation(); T.pack.splice(i, 1); persist(); renderTrip(); break;
    case "pack": if (e.target.closest(".x")) return; T.pack[i].on = !T.pack[i].on; persist(); renderTrip(); break;
    case "pack-add": { const v = $("#pack-new").value.trim(); if (!v) return; T.pack.push({t: v.slice(0, 30), on: false}); persist(); renderTrip(); setTimeout(() => $("#pack-new") && $("#pack-new").focus(), 30); break; }
    case "trip-menu":
      openMenu(b, [
        {t: "改名字", ico: "✏️", fn: renameSheet},
        {t: T.date ? "改旅行日期" : "加上旅行日期", ico: "📅", fn: dateSheet},
        {t: "全部改成" + (T.mode === "drive" ? "大眾運輸" : "開車"), ico: T.mode === "drive" ? "🚇" : "🚗", fn: () => { const m = T.mode === "drive" ? "transit" : "drive"; T.mode = m; T.days.forEach(d => { d.mode = m; }); persist(); renderTrip(); toast("每天的移動時間已重算"); }},
        {t: "分享行程（圖片或文字）", ico: "📤", fn: shareSheet},
        {t: "用同樣條件重新排整趟", ico: "🔄", fn: () => { S.form = formFrom(T.form); startPlan(true); }},
        {t: "刪除整個行程", ico: "🗑️", danger: true, fn: () => delTripAsk(T.id)},
      ]);
      break;
    case "sheet-close": sheetClose(); break;
    case "hcmp": { const n = +b.dataset.n; S.hcmp = S.hcmp === n ? 0 : n; renderTrip(); break; }
    case "hotel-pick": { const n = +b.dataset.n, H = (T.hotels || []).find(x => x.night === n); if (!H) break; const k = H.opts.findIndex(x => x.id === b.dataset.id); if (k < 0) break; H.pick = k; T.days.forEach((_, j) => fixLegs(T, j)); persist(); const sc = $("#trip-scroll"), y = sc.scrollTop; renderTrip(); sc.scrollTop = y; toast(`第 ${n} 晚住「${H.opts[k].name}」，隔天的時間和預算已重算`); break; }
    case "hotel-rev": case "hotel-book": { const n = +b.dataset.n, H = (T.hotels || []).find(x => x.night === n), x = H && H.opts.find(o => o.id === b.dataset.id); if (!x) break; openUrl(a === "hotel-book" ? hotelUrlOne(T, x, n) : mapSearch(`${x.local || x.name} ${x.area || ""} ${T.dest && !isTW(T.dest) ? T.dest.name : ""}`.trim())); break; }
    case "find-hotels": findHotels(); break;
    case "wx-indoor": replanDay(S.day, "這天可能下雨：把戶外的景點換成室內的（博物館、美術館、購物中心、室內景點、老街有騎樓的），吃飯的站可以保留"); break;
    case "budget-set": budgetSheet(); break;
    case "share-img": shareImg(); break;
    case "share-text": if (window.AndroidBridge && AndroidBridge.shareText) { AndroidBridge.shareText(T.title, tripText(T)); sheetClose(); } else copyText(tripText(T)).then(ok => toast(ok ? "行程複製好了，可以貼給朋友" : "這支手機不讓複製")); break;
    case "share-copy": copyText(tripText(T)).then(ok => { sheetClose(); toast(ok ? "行程複製好了，可以貼給朋友" : "這支手機不讓複製"); }); break;
    case "min-rate": save(K.minRate, +b.dataset.v); renderSettings(); break;
    case "key-save": { const v = $("#set-key").value.trim(); if (!v) { toast("先貼上金鑰"); return; } if (!/^[\w-]{20,}$/.test(v)) { toast("看起來不像金鑰，再檢查一下"); return; } save(K.key, v); renderSettings(); toast("存好了"); testKey(); break; }
    case "key-test": testKey(); break;
    case "key-get": openUrl("https://aistudio.google.com/apikey"); break;
    case "key-del": askSheet("刪除金鑰？", "刪掉後要再貼一次金鑰，AI 才能排行程。", "刪除金鑰", () => { save(K.key, ""); renderSettings(); toast("金鑰刪掉了"); }); break;
    case "tiles": save(K.tiles, b.dataset.v); renderSettings(); break;
    case "clear-trips": { const n = getTrips().length; if (!n) { toast("目前沒有行程"); break; } askSheet(`刪除全部 ${n} 趟行程？`, "行程、打包清單都會一起刪掉，刪了就救不回來。", "全部刪除", () => { save(K.trips, []); toast("全部刪掉了"); }); break; }
    case "trip-card-menu": { const id = b.dataset.id; openMenu(b, [{t: "刪除整個行程", ico: "🗑️", danger: true, fn: () => delTripAsk(id)}]); break; }
    default: if (typeof kitAct === "function") kitAct(a, b, e);
  }
});
document.addEventListener("input", e => {
  if (e.target.id === "q-dest") destInput(e.target.value);
  if (e.target.id === "q-extra") { const c = $("#q-count"); if (c) c.textContent = `${e.target.value.length} / 200`; }
});
document.addEventListener("keydown", e => {
  if (e.key !== "Enter") return;
  if (e.target.id === "q-dest") { e.preventDefault(); const first = document.querySelector("#q-res [data-act^='pick']"); if (first) first.click(); }
  if (e.target.id === "pack-new") { e.preventDefault(); $('[data-act="pack-add"]').click(); }
});

/* ===== 開始 ===== */
function syncDark() { if (window.AndroidBridge && AndroidBridge.setDark) AndroidBridge.setDark(isDark()); if (S.view === "trip" && M.map) { ensureMap(); drawMap(false); } }
if (window.matchMedia) { const mq = matchMedia("(prefers-color-scheme: dark)"); (mq.addEventListener ? mq.addEventListener("change", syncDark) : mq.addListener(syncDark)); }
window.addEventListener("resize", () => { if (M.map) setTimeout(() => M.map.invalidateSize(), 100); });
syncDark();
show("home");
