/* 生活助手 1.5：第 19 項 生日紀念日提醒、第 20 項 吃藥喝水提醒
   - 生日紀念日：國曆或農曆，當天和提早幾天用一般通知提醒（不是精準鬧鐘，可能晚幾分鐘）。
   - 喝水：白天每隔一段時間用一般通知提醒，今天喝夠了就不再提醒。
   - 吃藥：每個吃藥時間有「加到手機時鐘」按鈕，交給手機的時鐘 App 建鬧鐘（標籤是藥名，可以每天重複），App 自己不排鬧鐘。
   資料存在手機（localStorage）：rem.anniv、rem.meds、rem.water、rem.water.log、rem.time。
   這個檔案在 next.js 前面載入：App 畫面（index.html）和背景提醒（runner.html）都會用到它的提醒（window.EXTRA_JOBS）。 */
"use strict";
(() => {
  const B = () => window.LifeBridge;
  const store = UI.store;
  const z2 = n => String(n).padStart(2, "0");
  const todayIso = (ms = Date.now()) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
  const isoAdd = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400e3).toISOString().slice(0, 10);
  const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400e3);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ── 資料 ──
  const arr = k => { const v = store.get(k, []); return Array.isArray(v) ? v.filter(x => x && typeof x === "object") : []; };
  const annivs = () => arr("rem.anniv");
  const meds = () => arr("rem.meds");
  const WATER_DEF = {on: false, from: "09:00", to: "21:00", every: 120, goal: 8};
  const water = () => Object.assign({}, WATER_DEF, store.get("rem.water", {}) || {});
  const remTime = () => { const t = store.get("rem.time", "09:00"); return /^\d\d:\d\d$/.test(t) ? t : "09:00"; };
  const cups = iso => +((store.get("rem.water.log", {}) || {})[iso] || 0);
  function setCups(iso, n) {
    const o = store.get("rem.water.log", {}) || {};
    o[iso] = Math.max(0, Math.min(30, n));
    for (const k of Object.keys(o)) if (daysBetween(k, iso) > 30) delete o[k];   // 只留 30 天
    store.set("rem.water.log", o);
  }
  const hm2min = hm => { const [h, m] = String(hm || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };

  // ── 農曆：2000～2100 年每年的正月初一（距 2000/1/1 幾天）、閏幾月、每個月大小月（30 天是 1）。
  //    用的是香港天文台／萬年曆的資料算好的表（瀏覽器內建的農曆在 2027 年等少數年份會差一天，所以不用它）。
  const LT = "000z02hi00at459100lh02mi00vb02p10156228l01fu012i01po747v020d00gt02a701t902k154yz02up0239034j028a03ed44h603p1025103yw9245049k00xm04je021n04t9621j053x010r05dr023705nl42vp05y901be0683025106hy21x106sm00xi072g643207d4021a07my02li07ws55ra087g02mr08hb014a08r532ne091t01v109bob1ul09mc00x909w602190a60656z0ago02lh0aqi02mq0b0c55ec0bb0028q0bkv012l0buq21uj0c5e00wr0cf8742f0cpw02170czq023p0d9k54h10dk801ci0du202560e3x32460eel01tj0eog81tb0ez400wn0f8y018r0fis62mi0ftf02w50g3a01bm0gd4448c0gns023y0gxn01ta0h7h34z20hi502hi0hrz75910i2n02mi0ich02p10imc528l0ix0012i0j6u02250jgp421p0jrd010t0k17846j0kbv02390klp028a0kvj64h60l6702510lg201220lpw443e0m0k021n0maf010r0mk9346f0mux01ar0n4r72tv0nff01be0np902510nz451x10o9s00xi0ojm021j0oth421a0p4402l20pdy85ra0pom02mq0pyg02p60q8b62ne0qiz012l0qsu00xa0r2o442l0rdc020d0rn602l10rx025d10s7o02mq";
  function lunarMonths(y) {
    const i = (y - 2000) * 8;
    if (i < 0 || i + 8 > LT.length) return [];
    const d0 = parseInt(LT.substr(i, 4), 36), lp = parseInt(LT[i + 4], 16), b = parseInt(LT.substr(i + 5, 3), 36), n = lp ? 13 : 12, out = [];
    for (let k = 0, d = d0; k < n; k++) { const len = (b >> (n - 1 - k)) & 1 ? 30 : 29; out.push({m: lp && k === lp ? -lp : lp && k > lp ? k : k + 1, d, len}); d += len; }
    return out;
  }
  const dayIso = n => new Date(Date.UTC(2000, 0, 1) + n * 86400e3).toISOString().slice(0, 10);
  /** 從 from 這天（含）起，下一次的國曆日期；找不到回 null */
  function nextDate(a, from) {
    const m = +a.m, d = +a.d;
    if (a.cal === "lunar") {
      for (let y = +from.slice(0, 4) - 1; y <= +from.slice(0, 4) + 1; y++) {
        for (const x of lunarMonths(y)) if (x.m === m) { const iso = dayIso(x.d + Math.min(d, x.len) - 1); if (iso >= from) return iso; }   // 那年這個月只有 29 天，30 號就算 29 號
      }
      return null;
    }
    const y0 = +from.slice(0, 4);
    for (let y = y0; y <= y0 + 1; y++) {
      const dim = new Date(Date.UTC(y, m, 0)).getUTCDate(), iso = `${y}-${z2(m)}-${z2(Math.min(d, dim))}`;   // 2/29 在平年算 2/28
      if (iso >= from) return iso;
    }
    return null;
  }
  const KIND_IC = {"生日": "🎂", "紀念日": "💍", "其他": "📅"};
  /** 一筆生日紀念日的下一次：{iso, left, nth}（nth：幾歲、第幾年，不知道年份就是 0） */
  function upcoming(a, from = todayIso()) {
    const iso = nextDate(a, from);
    if (!iso) return null;
    const nth = +a.y > 1900 ? +iso.slice(0, 4) - +a.y : 0;
    return {iso, left: daysBetween(from, iso), nth: nth > 0 ? nth : 0};
  }
  const nthText = (a, nth) => (!nth ? "" : a.kind === "生日" ? `${nth} 歲` : `第 ${nth} 年`);
  const dateText = a => `${a.cal === "lunar" ? "農曆" : "國曆"} ${+a.m}/${+a.d}`;
  /** 這天要提醒的：當天，或「提早幾天」剛好是這天 */
  function dueOn(iso) {
    const out = [];
    for (const a of annivs()) {
      const u = upcoming(a, iso);
      if (!u) continue;
      if (u.left === 0 || (+a.before > 0 && u.left === +a.before)) out.push({a, ...u});
    }
    return out;
  }
  const annivLine = x => {
    const when = x.left === 0 ? "今天" : x.left === 1 ? "明天" : `${x.left} 天後（${+x.iso.slice(5, 7)}/${+x.iso.slice(8, 10)}）`;
    const n = nthText(x.a, x.nth);
    return `${KIND_IC[x.a.kind] || "📅"} ${when}是${x.a.name}${x.a.kind === "生日" ? "的生日" : x.a.kind === "紀念日" && !/紀念日$/.test(x.a.name) ? "紀念日" : ""}${n ? `（${n}）` : ""}`;
  };

  // ── 背景提醒（next.js 收進它的提醒清單；I 是 next.js 給的工具） ──
  window.EXTRA_JOBS = (window.EXTRA_JOBS || []).concat([I => ({
    anniv: {
      slots: day => (annivs().length && dueOn(day.iso).length ? [[I.hmMs(day, remTime()), "av:" + day.iso]] : []),
      run: async () => {
        const t = I.tw(), hits = dueOn(t.iso);
        if (I.test() && !hits.length) {
          const nx = annivs().map(a => ({a, ...(upcoming(a, t.iso) || {left: 9999})})).sort((x, y) => x.left - y.left)[0];
          if (nx && nx.left < 9999) I.notify("anniv", "（試跑）" + annivLine(nx), "到時候會像這樣提醒你", "anniv");
          else I.note("還沒加生日或紀念日");
          return true;
        }
        if (!hits.length) { I.note("今天沒有要提醒的生日或紀念日"); return true; }
        hits.sort((x, y) => x.left - y.left);
        const h0 = hits[0], more = hits.slice(1, 5).map(annivLine).join("\n");
        I.notify("anniv", annivLine(h0), more || (h0.left > 0 ? "還有時間準備禮物或訂位" : h0.a.kind === "生日" ? "記得說聲生日快樂" : "記得安排一下"), "anniv");
        return true;
      }},
    water: {
      slots: day => {
        const w = water();
        if (!w.on) return [];
        const a = hm2min(w.from), b = hm2min(w.to), step = Math.max(30, +w.every || 120), out = [];
        for (let m = a; m <= b; m += step) out.push([I.twMs(day.y, day.m, day.d, Math.floor(m / 60), m % 60), `wt:${day.iso}:${m}`]);
        return out;
      },
      fresh: 45 * 60000,   // 晚太久就不提醒了，等下一次
      run: async () => {
        const w = water(), iso = I.tw().iso, n = cups(iso);
        if (n >= w.goal && !I.test()) { I.note(`今天已經記了 ${n} 杯，達到 ${w.goal} 杯了`); return true; }
        I.notify("water", "💧 該喝水了", `今天記了 ${n} / ${w.goal} 杯，喝完點這裡記一杯`, "health");
        return true;
      }},
  })]);

  // ── 畫面（背景 runner 沒有畫面，到這裡就好） ──
  const L = window.LIFE;
  if (!L || !L.F || (B() && B().isRunner && B().isRunner())) return;
  const {$, $$, esc, icon} = UI;
  const replan = () => { if (window.NEXT && NEXT.replan) NEXT.replan(true); };
  const inApp = () => !!(B() && B().notify);
  function askNotifyIfNeeded() { if (B() && B().askNotify && B().notifyOk && !B().notifyOk()) B().askNotify(); }
  const notifyHint = () => (inApp() && B().notifyOk && !B().notifyOk()
    ? `<button class="card press rm-warn" data-asknotify><b>通知還沒開</b><span>點這裡開，不然到時候不會跳提醒</span></button>` : "");
  const bindNotifyHint = (root, draw) => { const e = $("[data-asknotify]", root); if (e) e.onclick = () => { B().askNotify(); setTimeout(draw, 1500); }; };

  L.F.anniv = ["生日紀念日", "生", "c8"];
  L.F.health = ["吃藥喝水", "藥", "c2"];
  if (L.GROUPS && L.GROUPS.life && !L.GROUPS.life.includes("anniv")) L.GROUPS.life.push("anniv", "health");
  Object.assign(L.PAGES, {anniv: openAnniv, health: openHealth});

  // ════════ 生日紀念日 ════════
  function openAnniv(from) {
    const s = UI.push(L.pageHtml("生日紀念日", from, `<button class="iconbtn press" data-add aria-label="新增">${icon("plus")}</button>`));
    const body = $("[data-body]", s);
    $("[data-add]", s).onclick = () => annivSheet(null, draw);
    function draw() {
      const t = todayIso(), list = annivs().map((a, i) => ({a, i, u: upcoming(a, t)})).sort((x, y) => (x.u ? x.u.left : 9999) - (y.u ? y.u.left : 9999));
      let h = notifyHint();
      if (!list.length) h += `<div class="empty"><div class="big">🎂</div><b>還沒有生日或紀念日</b><p>右上 ＋ 新增。可以選國曆或農曆，當天和提早幾天會跳通知。</p></div>`;
      else h += `<div class="list">${list.map(({a, i, u}) => {
        const big = !u ? "—" : u.left === 0 ? "今天" : `${u.left}<small>天後</small>`;
        const n = u ? nthText(a, u.nth) : "";
        return `<div class="card duecard ${u && u.left <= 1 ? "red" : u && u.left <= 7 ? "amber" : ""}" role="button" tabindex="0" data-it="${i}"><span class="left">${big}</span>
          <span class="w"><b>${KIND_IC[a.kind] || "📅"} ${esc(a.name)}${n ? `・${n}` : ""}</b>
          <span>${dateText(a)}${u && a.cal === "lunar" ? `（今年是國曆 ${+u.iso.slice(5, 7)}/${+u.iso.slice(8, 10)}）` : ""}・${+a.before ? `提早 ${+a.before} 天和當天提醒` : "當天提醒"}</span></span></div>`;
      }).join("")}</div>`;
      h += `<div class="label"><span>幾點提醒</span></div><div class="tiles four">${["08:00", "09:00", "12:00", "20:00"].map(v => `<button class="tile press" aria-pressed="${v === remTime()}" data-tm="${v}">${v}</button>`).join("")}</div>
        <div class="cap">用一般通知提醒，可能晚幾分鐘。農曆生日每年會自己換算成國曆日期（算到 2100 年）。</div>`;
      body.innerHTML = h;
      bindNotifyHint(body, draw);
      $$("[data-it]", body).forEach(b => b.onclick = () => annivSheet(+b.dataset.it, draw));
      $$("[data-tm]", body).forEach(b => b.onclick = () => { store.set("rem.time", b.dataset.tm); replan(); draw(); });
    }
    draw();
  }
  function annivSheet(idx, done) {
    const all = annivs(), e = idx === null ? null : all[idx];
    const f = e ? {...e} : {name: "", kind: "生日", cal: "solar", m: 1, d: 1, y: "", before: 3};
    const w = UI.sheet(e ? "修改" : "新增生日或紀念日", `<div data-w></div>`);
    function draw2() {
      const maxD = f.cal === "lunar" ? 30 : 31;
      if (+f.d > maxD) f.d = maxD;
      w.innerHTML = `<div class="grouph" style="margin-top:0">名字</div>
        <input class="inl" data-name maxlength="30" placeholder="${f.kind === "生日" ? "例如：媽媽、小美" : "例如：結婚紀念日、交往紀念日"}" value="${esc(f.name)}">
        <div class="grouph">種類</div><div class="seg">${["生日", "紀念日", "其他"].map(k => `<button aria-pressed="${f.kind === k}" data-kind="${k}">${KIND_IC[k]} ${k}</button>`).join("")}</div>
        <div class="grouph">曆法</div><div class="seg">${[["solar", "國曆"], ["lunar", "農曆"]].map(([k, t]) => `<button aria-pressed="${f.cal === k}" data-cal="${k}">${t}</button>`).join("")}</div>
        <div class="grouph">幾月</div><div class="daygrid">${Array.from({length: 12}, (_, k) => `<button aria-pressed="${+f.m === k + 1}" data-mo="${k + 1}">${k + 1}</button>`).join("")}</div>
        <div class="grouph">幾號</div><div class="daygrid">${Array.from({length: maxD}, (_, k) => `<button aria-pressed="${+f.d === k + 1}" data-dy="${k + 1}">${k + 1}</button>`).join("")}</div>
        <div class="grouph">${f.kind === "生日" ? "出生年（國曆，可以不填，填了會顯示幾歲）" : "從哪一年開始（國曆，可以不填，填了會顯示第幾年）"}</div>
        <input class="inl" data-year inputmode="numeric" maxlength="4" placeholder="例如：1990" value="${esc(String(f.y || ""))}">
        <div class="grouph">提早提醒</div><div class="chips">${[0, 1, 3, 7, 14].map(v => `<button class="chip press" aria-pressed="${+f.before === v}" data-bf="${v}">${v ? `提早 ${v} 天` : "只有當天"}</button>`).join("")}</div>
        <button class="btn block press" data-save style="margin-top:16px">${e ? "儲存修改" : "新增"}</button>
        ${e ? `<button class="btn danger block press" data-del style="margin-top:8px">${icon("trash")}刪除</button>` : ""}`;
      const keep = () => { f.name = $("[data-name]", w).value.trim(); f.y = $("[data-year]", w).value.replace(/\D/g, ""); };
      const pick = (sel, k, num) => $$(sel, w).forEach(b => b.onclick = () => { keep(); f[k] = num ? +b.dataset[Object.keys(b.dataset)[0]] : b.dataset[Object.keys(b.dataset)[0]]; draw2(); });
      pick("[data-kind]", "kind"); pick("[data-cal]", "cal"); pick("[data-mo]", "m", 1); pick("[data-dy]", "d", 1); pick("[data-bf]", "before", 1);
      $("[data-save]", w).onclick = () => {
        keep();
        if (!f.name) return UI.toast("請打名字");
        if (f.y && (+f.y < 1900 || +f.y > +todayIso().slice(0, 4))) return UI.toast("年份不對");
        const it = {id: (e && e.id) || uid(), name: f.name.slice(0, 30), kind: f.kind, cal: f.cal === "lunar" ? "lunar" : "solar", m: +f.m, d: +f.d, before: +f.before};
        if (f.y) it.y = +f.y;
        const list = annivs();
        if (e) list[idx] = it; else list.push(it);
        store.set("rem.anniv", list);
        replan(); askNotifyIfNeeded();
        const u = upcoming(it);
        UI.closeSheet(); UI.toast(u ? `存好了，下次是 ${+u.iso.slice(5, 7)}/${+u.iso.slice(8, 10)}（${u.left ? u.left + " 天後" : "今天"}）` : "存好了");
        done();
      };
      const del = $("[data-del]", w);
      if (del) del.onclick = () => { const list = annivs(); list.splice(idx, 1); store.set("rem.anniv", list); replan(); UI.closeSheet(); UI.toast("刪掉了"); done(); };
    }
    draw2();
  }

  // ════════ 吃藥喝水 ════════
  const MED_TIMES = [["早餐後", "08:00"], ["午餐後", "12:30"], ["晚餐後", "18:30"], ["睡前", "22:00"]];
  function addToClock(med, hm) {
    if (!(B() && B().setAlarm)) return UI.toast("要在生活助手手機 App 裡才能加到手機時鐘");
    const [h, m] = hm.split(":").map(Number);
    const err = B().setAlarm(h, m, `💊 吃藥：${med.name}`, med.daily !== false);
    if (err) return UI.toast(err);
    const list = meds(), x = list.find(y => y.id === med.id);
    if (x) { x.clock = Object.assign({}, x.clock || {}, {[hm]: todayIso()}); store.set("rem.meds", list); }
    UI.toast("已打開時鐘 App，確認後鬧鐘就設好了");
  }
  function openHealth(from) {
    const s = UI.push(L.pageHtml("吃藥喝水", from));
    const body = $("[data-body]", s);
    function draw() {
      const t = todayIso(), w = water(), n = cups(t), ms = meds();
      let h = notifyHint();
      // 喝水
      h += `<div class="label"><span>💧 喝水</span><span>今天 ${n} / ${w.goal} 杯</span></div>
        <div class="card rm-water"><div class="rm-cups">${Array.from({length: Math.max(w.goal, n)}, (_, k) => `<span class="${k < n ? "on" : ""}">💧</span>`).join("")}</div>
        <div class="rm-wbtn"><button class="btn ghost press" data-cup="-1" ${n ? "" : "disabled"}>－</button><button class="btn press" data-cup="1">＋ 喝了一杯</button></div></div>
        <div class="cardlist"><div class="setrow"><span class="w"><b>喝水提醒</b><span>${w.on ? `${w.from}～${w.to}，每 ${w.every / 60} 小時一次，喝夠 ${w.goal} 杯就不提醒` : "白天固定時間跳通知提醒你喝水"}</span></span>
          <button class="switch" role="switch" aria-checked="${w.on}" data-won aria-label="喝水提醒"></button></div>
        ${w.on ? `<div class="setrow"><span class="w"><b>從幾點</b></span><input class="inl rm-time" type="time" data-wfrom value="${w.from}"></div>
          <div class="setrow"><span class="w"><b>到幾點</b></span><input class="inl rm-time" type="time" data-wto value="${w.to}"></div>
          <div class="setrow"><span class="w"><b>多久一次</b></span></div><div class="tiles four" style="padding:0 12px 12px">${[60, 90, 120, 180].map(v => `<button class="tile press" aria-pressed="${+w.every === v}" data-wev="${v}">${v / 60} 小時</button>`).join("")}</div>
          <div class="setrow"><span class="w"><b>一天幾杯</b><span>一杯大約 250 毫升</span></span></div><div class="tiles four" style="padding:0 12px 12px">${[6, 8, 10, 12].map(v => `<button class="tile press" aria-pressed="${+w.goal === v}" data-wgoal="${v}">${v} 杯</button>`).join("")}</div>` : ""}</div>`;
      // 吃藥
      h += `<div class="label"><span>💊 吃藥</span><button data-addmed>＋ 加藥</button></div>`;
      if (!ms.length) h += `<div class="cap" style="text-align:left;margin-top:0">加上藥名和吃藥時間，按「加到手機時鐘」就會在手機的時鐘 App 建一個鬧鐘，標籤是藥名，可以每天重複。</div>`;
      else h += `<div class="cardlist">${ms.map((m, i) => `<div class="rm-med"><button class="rowlink press" data-med="${i}"><span class="w"><b>💊 ${esc(m.name)}</b><span>${m.daily !== false ? "每天" : "只響一次"}${m.note ? "・" + esc(m.note) : ""}</span></span><span class="muted">修改</span></button>
          ${(m.times || []).map(hm => `<div class="setrow"><span class="w"><b class="num">${esc(hm)}</b><span>${m.clock && m.clock[hm] ? `已加到時鐘（${+m.clock[hm].slice(5, 7)}/${+m.clock[hm].slice(8, 10)}）` : "還沒加到時鐘"}</span></span>
            <button class="btn ${m.clock && m.clock[hm] ? "ghost" : ""} sm press" data-clk="${i}|${esc(hm)}">⏰ 加到手機時鐘</button></div>`).join("")}</div>`).join("")}</div>
        <div class="cap" style="text-align:left">鬧鐘建在手機的時鐘 App，要改時間或刪掉請到時鐘 App。在這裡刪掉藥，時鐘裡的鬧鐘不會跟著刪。</div>`;
      body.innerHTML = h;
      bindNotifyHint(body, draw);
      $$("[data-cup]", body).forEach(b => b.onclick = () => { setCups(t, cups(t) + +b.dataset.cup); draw(); if (+b.dataset.cup > 0 && cups(t) === water().goal) UI.toast(`今天喝夠 ${water().goal} 杯了 👍`); });
      const setW = v => { store.set("rem.water", Object.assign(water(), v)); replan(); draw(); };
      $("[data-won]", body).onclick = () => { const on = !water().on; setW({on}); if (on) askNotifyIfNeeded(); };
      const wf = $("[data-wfrom]", body), wt = $("[data-wto]", body);
      if (wf) wf.onchange = () => { if (wf.value && hm2min(wf.value) < hm2min(water().to)) setW({from: wf.value}); else { UI.toast("開始要比結束早"); draw(); } };
      if (wt) wt.onchange = () => { if (wt.value && hm2min(wt.value) > hm2min(water().from)) setW({to: wt.value}); else { UI.toast("結束要比開始晚"); draw(); } };
      $$("[data-wev]", body).forEach(b => b.onclick = () => setW({every: +b.dataset.wev}));
      $$("[data-wgoal]", body).forEach(b => b.onclick = () => setW({goal: +b.dataset.wgoal}));
      $("[data-addmed]", body).onclick = () => medSheet(null, draw);
      $$("[data-med]", body).forEach(b => b.onclick = () => medSheet(+b.dataset.med, draw));
      $$("[data-clk]", body).forEach(b => b.onclick = () => { const [i, hm] = b.dataset.clk.split("|"); addToClock(meds()[+i], hm); setTimeout(draw, 300); });
    }
    draw();
  }
  function medSheet(idx, done) {
    const all = meds(), e = idx === null ? null : all[idx];
    const f = e ? {...e, times: (e.times || []).slice()} : {name: "", times: ["08:00"], daily: true, note: ""};
    const w = UI.sheet(e ? "修改" : "加藥", `<div data-w></div>`);
    function draw2() {
      f.times = [...new Set(f.times.filter(x => /^\d\d:\d\d$/.test(x)))].sort();
      w.innerHTML = `<div class="grouph" style="margin-top:0">藥名</div>
        <input class="inl" data-name maxlength="24" placeholder="例如：血壓藥、維他命" value="${esc(f.name)}">
        <div class="grouph">吃藥時間（可以選好幾個）</div>
        <div class="chips">${MED_TIMES.map(([t, hm]) => `<button class="chip press" aria-pressed="${f.times.includes(hm)}" data-pre="${hm}">${t} ${hm}</button>`).join("")}</div>
        ${f.times.length ? `<div class="chips" style="margin-top:8px">${f.times.map(hm => `<button class="chip press" aria-pressed="true" data-rm="${hm}">${hm} ✕</button>`).join("")}</div>` : ""}
        <div class="fieldrow" style="margin-top:8px;display:flex;gap:8px"><input class="inl" type="time" data-t value="07:30" style="flex:1"><button class="btn ghost press" data-addt>加這個時間</button></div>
        <div class="setrow" style="padding:12px 2px"><span class="w"><b>每天重複</b><span>關掉的話時鐘鬧鐘只響一次</span></span><button class="switch" role="switch" aria-checked="${f.daily !== false}" data-daily aria-label="每天重複"></button></div>
        <div class="grouph">備註（可以不填）</div><input class="inl" data-note maxlength="30" placeholder="例如：飯後、一次一顆" value="${esc(f.note || "")}">
        <button class="btn block press" data-save style="margin-top:16px">${e ? "儲存修改" : "加入"}</button>
        ${e ? `<button class="btn danger block press" data-del style="margin-top:8px">${icon("trash")}刪除</button>` : ""}`;
      const keep = () => { f.name = $("[data-name]", w).value.trim(); f.note = $("[data-note]", w).value.trim(); };
      $$("[data-pre]", w).forEach(b => b.onclick = () => { keep(); const hm = b.dataset.pre; f.times = f.times.includes(hm) ? f.times.filter(x => x !== hm) : f.times.concat(hm); draw2(); });
      $$("[data-rm]", w).forEach(b => b.onclick = () => { keep(); f.times = f.times.filter(x => x !== b.dataset.rm); draw2(); });
      $("[data-addt]", w).onclick = () => { keep(); const v = $("[data-t]", w).value; if (!v) return; f.times.push(v); draw2(); };
      $("[data-daily]", w).onclick = () => { keep(); f.daily = f.daily === false; draw2(); };
      $("[data-save]", w).onclick = () => {
        keep();
        if (!f.name) return UI.toast("請打藥名");
        if (!f.times.length) return UI.toast("請至少選一個時間");
        const it = {id: (e && e.id) || uid(), name: f.name.slice(0, 24), times: f.times.slice(0, 8), daily: f.daily !== false, note: f.note.slice(0, 30)};
        if (e && e.clock) { it.clock = {}; for (const hm of it.times) if (e.clock[hm] && e.daily === it.daily && e.name === it.name) it.clock[hm] = e.clock[hm]; }
        const list = meds();
        if (e) list[idx] = it; else list.push(it);
        store.set("rem.meds", list);
        UI.closeSheet(); UI.toast("存好了，按每個時間旁邊的「加到手機時鐘」設鬧鐘"); done();
      };
      const del = $("[data-del]", w);
      if (del) del.onclick = () => { const list = meds(); list.splice(idx, 1); store.set("rem.meds", list); UI.closeSheet(); UI.toast("刪掉了（時鐘 App 裡的鬧鐘要自己刪）"); done(); };
    }
    draw2();
  }

  window.REMIND = {_t: {nextDate, upcoming, dueOn, annivLine, lunarMonths, cups, setCups}};
})();
