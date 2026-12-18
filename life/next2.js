/* 1.2：手機條碼載具發票匯入／同步（在最後面）
   生活助手新版 1.1 加的 10 項（載在 next.js 後面，背景 runner 不載）：
   1 錯誤紀錄一鍵複製　2 提醒試跑、背景紀錄　3 掃發票自動記帳　4 分類預算超支提醒　5 垃圾車位置地圖
   6 固定支出自動記帳　7 今天頁「稍後再說」　8 第二種小工具（外殼）　9 自選股到價通知　10 油價調整預告（提醒在 next.js 的 JOBS） */
"use strict";
(() => {
  if (!window.NEXT || !NEXT._i) return;
  const N = NEXT, I = N._i, {esc, store} = UI, B = () => window.LifeBridge, L = () => window.LIFE;
  const {tw, twMs, addDay, fmt, z2, cfg, setCfg, notify} = I;
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const sw = (k, on, label) => `<button class="switch" role="switch" aria-checked="${!!on}" data-nx="${k}" aria-label="${esc(label)}"></button>`;
  const chev = t => `<span class="v">${t}<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px;opacity:.5"><path d="M9 6l6 6-6 6"/></svg></span>`;
  const ago = ts => { const t = tw(ts); return `${t.m}/${t.d} ${t.hm}`; };
  const CATS = () => { const m = L().M, mm = typeof m === "function" ? m() : m; return (mm && mm.cats) || (window.LIFE_META || {}).cats || dflt; };
  const dflt = ["🍱 餐飲", "🛒 日用", "🚌 交通", "🎮 娛樂", "👕 服飾", "🏠 居家", "💊 醫療", "📚 學習", "🎁 人情", "💡 帳單", "📦 其他"];
  const ledger = () => L().pref("ledger", []) || [];
  const saveLedger = rows => { rows.sort((a, b) => String(a.d).localeCompare(String(b.d))); L().setPref("ledger", rows); };
  const nowMs = () => Date.now();

  // ════════════ 1. 錯誤紀錄 ════════════
  function errText() {
    const e = window.ERRLOG ? ERRLOG.list() : [], jl = store.get("next.joblog", []) || [], t = tw();
    const head = [`生活助手新版 ${B() && B().ver ? B().ver() : ""}（${t.iso} ${t.hm}）`, navigator.userAgent.replace(/^Mozilla\/5\.0 /, "").slice(0, 160), `畫面 ${innerWidth}×${innerHeight}・深色 ${document.documentElement.dataset.theme || "auto"}`];
    const er = e.length ? e.map(x => `[${x.at}] ${x.k}${x.w ? "・" + x.w : ""}：${x.m}${x.x ? "（" + x.x + "）" : ""}`) : ["（沒有錯誤紀錄）"];
    const jb = jl.slice(0, 15).map(x => `[${ago(x.at)}] ${I.JOB_NAME[x.job] || (x.job === "wake" ? "背景醒來" : x.job)}・${x.r}${x.late ? `・晚 ${x.late} 分` : ""}：${x.msg || ""}`);
    return [...head, "", `── 錯誤紀錄（${e.length} 筆）──`, ...er, "", "── 最近的背景紀錄 ──", ...(jb.length ? jb : ["（還沒有）"])].join("\n");
  }
  async function copyErr() {
    const t = errText();
    let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { /* 改用舊方法 */ }
    if (!ok) { try { ok = await L().copyText(t); } catch (e) { ok = false; } }
    if (!ok) {
      const ta = document.createElement("textarea"); ta.value = t; ta.style.cssText = "position:fixed;opacity:0;top:0"; document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove();
    }
    UI.toast(ok ? "已複製，貼給 Claude 就好" : "沒辦法自動複製，請打開「看錯誤紀錄」長按全選");
  }
  function errSheet() {
    const e = window.ERRLOG ? ERRLOG.list() : [];
    const sh = UI.sheet(`錯誤紀錄（${e.length} 筆）`, `${e.length ? `<div class="cardlist nx-log">${e.slice(0, 40).map(x => `<div class="nx-logrow"><b>${esc(x.at)}・${esc(x.k)}${x.w ? "・" + esc(x.w) : ""}</b><span>${esc(x.m)}</span>${x.x ? `<small>${esc(x.x)}</small>` : ""}</div>`).join("")}</div>`
      : `<div class="card allok">✅ 目前沒有錯誤紀錄</div>`}
      <textarea class="inl" data-t readonly style="height:90px;font-size:11px;margin-top:10px">${esc(errText())}</textarea>
      <div class="row" style="margin-top:10px"><button class="btn ghost press" style="flex:1" data-clr>清掉紀錄</button><button class="btn press" style="flex:1" data-cp>一鍵複製</button></div>`);
    $("[data-cp]", sh).onclick = copyErr;
    $("[data-clr]", sh).onclick = () => { if (window.ERRLOG) ERRLOG.clear(); UI.closeSheet(); UI.toast("清掉了"); };
  }
  // 畫面上出現的錯誤也記
  const eh0 = UI.errHtml;
  UI.errHtml = (e, retry) => { try { if (window.ERRLOG) ERRLOG.add("畫面", (e && e.message) || e); } catch (x) { /* 算了 */ } return eh0(e, retry); };

  // ════════════ 2. 提醒試跑、背景紀錄 ════════════
  const TESTABLE = ["rain", "dues", "garbage", "truck", "outage", "invoice", "lotto", "budget", "recur", "price", "oil", "summary"];
  function testSheet() {
    const sh = UI.sheet("提醒試跑", `<div class="cap" style="text-align:left;margin:0 0 8px">按「試跑」會馬上照平常的方式查一次，條件有到就跳通知，沒到也會跳一則說明，不會影響正常的提醒。</div>
      <div class="cardlist">${TESTABLE.map(k => `<div class="setrow"><span class="w"><b>${esc(I.JOB_NAME[k])}</b><span data-res="${k}">${cfg()[k] && cfg()[k].on === false ? "（現在關著，也可以試）" : ""}</span></span>
        <button class="btn sm press" data-run="${k}">試跑</button></div>`).join("")}</div>`);
    $$("[data-run]", sh).forEach(b => b.onclick = async () => {
      const k = b.dataset.run, out = $(`[data-res="${k}"]`, sh);
      if (B() && B().notifyOk && !B().notifyOk()) { B().askNotify(); out.textContent = "通知還沒開，先允許通知再試"; return; }
      b.disabled = true; out.innerHTML = `<span class="spin"></span>查詢中…`;
      const r = await I.testJob(k);
      out.textContent = r.err ? `沒跑成：${r.err}` : r.sent.length ? `✅ 跳了通知：${r.sent.join("、")}` : `✅ 跑完了：${r.notes.join("；") || "條件沒到，平常不會通知"}`;
      b.disabled = false;
    });
  }
  function logSheet() {
    const a = store.get("next.joblog", []) || [], st = (() => { try { return JSON.parse(B().sumState()); } catch (e) { return null; } })();
    const plan = (() => { try { return JSON.parse(localStorage.getItem("next.planview") || "[]"); } catch (e) { return []; } })();
    const sh = UI.sheet("背景紀錄", `<div class="cap" style="text-align:left;margin:0 0 8px">App 關著的時候，每次被叫醒做了什麼。「晚幾分」是比排定時間晚多少（手機省電會延後）。${st && !st.battery ? "<br><b>常常晚很多的話：</b>把電池設成不受限制。" : ""}</div>
      ${plan.length ? `<div class="label"><span>接下來排好的</span></div><div class="cardlist nx-log">${plan.slice(0, 6).map(x => `<div class="nx-logrow"><b>${esc(ago(x.t))}</b><span>${esc(I.JOB_NAME[x.name] || x.name)}</span></div>`).join("")}</div>` : ""}
      <div class="label"><span>最近做過的（${a.length}）</span></div>
      ${a.length ? `<div class="cardlist nx-log">${a.slice(0, 50).map(x => `<div class="nx-logrow ${x.r === "錯誤" ? "bad" : ""}"><b>${esc(ago(x.at))}・${esc(I.JOB_NAME[x.job] || (x.job === "wake" ? "背景醒來" : x.job))}・${esc(x.r)}${x.late ? `・晚 ${x.late} 分` : ""}</b><span>${esc(x.msg || "")}</span></div>`).join("")}</div>`
      : `<div class="note">還沒有紀錄。提醒到時間跑過一次之後就會出現。</div>`}
      <div class="row" style="margin-top:10px"><button class="btn ghost press" style="flex:1" data-clr>清掉紀錄</button><button class="btn press" style="flex:1" data-test>提醒試跑</button></div>`);
    $("[data-clr]", sh).onclick = () => { store.set("next.joblog", []); UI.closeSheet(); UI.toast("清掉了"); };
    $("[data-test]", sh).onclick = () => { UI.closeSheet(); setTimeout(testSheet, 300); };
  }
  // 把接下來排好的時間存一份給「背景紀錄」看
  function savePlan() {
    try { const now = nowMs(); localStorage.setItem("next.planview", JSON.stringify(N._t.allSlots(now, now + 48 * 3600e3).filter(s => s.name !== "widget").slice(0, 10))); } catch (e) { /* 算了 */ }
  }

  // ════════════ 3. 掃發票自動記帳 ════════════
  function guessCat(item) {
    const cats = CATS(), r = I.parseSpeech(String(item || ""), cats);
    return /\S/.test(item || "") && r.cat ? r.cat : cats[cats.length - 1];
  }
  N.invAuto = found => {
    if (!cfg().invauto.on) return 0;
    const all = ledger();
    let n = 0;
    for (const x of found || []) {
      if (!x.amount || all.some(y => y.inv === x.track + x.number)) continue;
      all.push({d: x.date, amt: x.amount, cat: guessCat(x.item), note: x.item || "發票", inv: x.track + x.number});
      n++;
    }
    if (n) { saveLedger(all); N.afterLedger(); }
    return n;
  };

  // ════════════ 4. 分類預算 ════════════
  N.afterLedger = () => {   // 記一筆之後：分類快超過／超過就提醒（同一個月同一級只講一次）
    const res = I.budgetCheck(ledger()), ym = tw().iso.slice(0, 7), all = store.get("next.budgetwarn", {}) || {}, warned = all[ym] || {};
    const fresh = res.filter(x => x.level > (warned[x.cat] || 0));
    if (!fresh.length) return;
    const x = fresh[0];
    UI.toast(x.level >= 2 ? `💸 ${x.name}超過這個月預算了（${fmt(x.spent)} / ${fmt(x.budget)}）` : `💸 ${x.name}已經用了 ${Math.round(x.spent / x.budget * 100)}% 預算`);
    if (cfg().budget.on) notify("budget", x.level >= 2 ? `💸 ${x.name}超過預算了` : `💸 ${x.name}快用完預算`, `這個月已花 ${fmt(x.spent)} / ${fmt(x.budget)} 元`, "ledger");
    fresh.forEach(y => { warned[y.cat] = y.level; });
    store.set("next.budgetwarn", {[ym]: warned});
  };
  function catBudgetSheet(after) {
    const cats = CATS().filter(c => !/其他/.test(c)), b = Object.assign({}, I.catBudget()), ym = tw().iso.slice(0, 7), sp = {};
    for (const x of ledger()) if (x && String(x.d).startsWith(ym)) sp[x.cat] = (sp[x.cat] || 0) + (+x.amt || 0);
    const sh = UI.sheet("分類預算", `<div class="cap" style="text-align:left;margin:0 0 8px">每個分類每月想花多少。用到 80% 和超過的時候會提醒你（記帳當下和晚上 ${esc(cfg().budget.time)}）。留空＝不設。</div>
      <div class="cardlist">${cats.map(c => `<div class="setrow"><span class="w"><b>${esc(c)}</b><span>這個月已花 ${fmt(sp[c] || 0)}</span></span>
        <input class="inl num nx-catin" inputmode="numeric" data-cb="${esc(c)}" value="${+b[c] || ""}" placeholder="不設" style="max-width:110px;text-align:right"></div>`).join("")}</div>
      <button class="btn block press" data-save style="margin-top:12px">存分類預算</button>`);
    $("[data-save]", sh).onclick = () => {
      const o = {};
      $$("[data-cb]", sh).forEach(i => { const v = Math.round(+i.value.replace(/\D/g, "")) || 0; if (v > 0) o[i.dataset.cb] = v; });
      L().setPref("catBudget", o);
      const all = store.get("next.budgetwarn", {}) || {}; delete all[ym]; store.set("next.budgetwarn", all);   // 改了預算，重新算要不要提醒
      UI.closeSheet(); UI.toast(Object.keys(o).length ? `設好 ${Object.keys(o).length} 個分類的預算` : "已取消分類預算");
      I.setCfg("budget", {}); N.afterLedger(); if (after) after();
    };
  }
  function catBudgetHtml(all, ym) {
    const b = I.catBudget(), keys = Object.keys(b).filter(k => +b[k] > 0);
    if (!keys.length) return `<div class="label"><span>分類預算</span><button data-catbud>設定</button></div><button class="card nx-empty press" data-catbud>🎯 幫餐飲、交通這些分類各設一個預算，快超過會提醒你</button>`;
    const sp = {};
    for (const x of all) if (x && String(x.d).startsWith(ym)) sp[x.cat] = (sp[x.cat] || 0) + (+x.amt || 0);
    return `<div class="label"><span>分類預算</span><button data-catbud>修改</button></div><div class="card nx-cb">${keys.map(k => {
      const v = sp[k] || 0, pct = v / b[k] * 100;
      return `<div class="nx-cbrow"><div class="t"><b>${esc(k)}</b><span class="${pct >= 100 ? "upc" : ""}">${fmt(v)} / ${fmt(b[k])}</span></div>
        <div class="nx-meter ${pct >= 100 ? "over" : pct >= 80 ? "warn" : ""}"><i style="width:${Math.min(100, pct)}%"></i></div></div>`;
    }).join("")}</div>`;
  }
  const lc0 = N.ledgerCharts;
  N.ledgerCharts = (all, ym, n, budget) => lc0(all, ym, n, budget) + catBudgetHtml(all, ym) + recurHtml() +
    `<div class="label"><span>載具發票</span><button data-einv>設定</button></div><button class="card nx-empty press" data-einv>🧾 手機條碼載具的發票，同步或匯入檔案就記進帳本</button>`;
  // 記帳頁畫完之後綁按鈕（money.js 打補丁呼叫）
  N.bindLedger = (body, redraw) => {
    $$("[data-catbud]", body).forEach(b => b.onclick = () => catBudgetSheet(redraw));
    $$("[data-recur]", body).forEach(b => b.onclick = () => recurSheet(redraw));
    $$("[data-einv]", body).forEach(b => b.onclick = () => N.einvSheet(redraw));
  };

  // ════════════ 6. 固定支出 ════════════
  function recurHtml() {
    const r = I.recurList();
    if (!r.length) return `<div class="label"><span>固定支出</span><button data-recur>設定</button></div><button class="card nx-empty press" data-recur>🔁 房租、手機費、訂閱這種每月固定的，設好就每月自動記帳</button>`;
    return `<div class="label"><span>固定支出</span><button data-recur>修改</button></div><div class="cardlist">${r.map(x => `<div class="rowi" style="grid-template-columns:1fr auto"><span class="w"><b>${esc(x.name)}</b><span>每月 ${+x.day >= 31 ? "月底" : x.day + " 號"}・${esc(x.cat)}${x.on === false ? "・暫停" : ""}</span></span><span class="m num">${fmt(x.amt)}</span></div>`).join("")}</div>`;
  }
  function recurSheet(after) {
    const list = I.recurList().map(x => Object.assign({}, x));
    const t = tw();
    const draw = () => {
      const sh = UI.sheet("固定支出自動記帳", `<div class="cap" style="text-align:left;margin:0 0 8px">每月到那一天，打開生活助手就會自動記一筆（那天早上 8 點也會先通知你）。</div>
        ${list.length ? `<div class="cardlist">${list.map((x, i) => `<div class="setrow"><span class="w"><b>${esc(x.name)}　${fmt(x.amt)} 元</b><span>每月 ${+x.day >= 31 ? "月底" : x.day + " 號"}・${esc(x.cat)}</span></span>
          <span class="row" style="gap:6px"><button class="switch" role="switch" aria-checked="${x.on !== false}" data-rc="${i}" aria-label="開關"></button><button class="textbtn" data-del="${i}">刪</button></span></div>`).join("")}</div>` : ""}
        <div class="label"><span>新增一項</span></div>
        <div class="card"><input class="inl" data-n placeholder="名稱，例如 房租、手機費" style="margin-bottom:8px">
          <div class="row" style="gap:8px;margin-bottom:8px"><input class="inl num" data-a inputmode="numeric" placeholder="金額" style="flex:1"><select class="inl" data-day style="flex:1">${Array.from({length: 31}, (_, k) => k + 1).map(d => `<option value="${d}"${d === t.d ? " selected" : ""}>${d === 31 ? "每月月底" : `每月 ${d} 號`}</option>`).join("")}</select></div>
          <div class="chips" data-cats style="gap:6px">${CATS().map((c, i) => `<button class="chip press" aria-pressed="${/帳單/.test(c) || (i === 0 && !CATS().some(y => /帳單/.test(y)))}" data-c="${esc(c)}">${esc(c)}</button>`).join("")}</div>
          <label class="row" style="gap:8px;margin-top:10px;font-size:13px"><input type="checkbox" data-now> 這個月的也記（如果那天已經過了）</label>
          <button class="btn block press" data-add style="margin-top:10px">加入</button></div>`);
      let cat = (CATS().find(c => /帳單/.test(c)) || CATS()[0]);
      $$("[data-c]", sh).forEach(b => b.onclick = () => { cat = b.dataset.c; $$("[data-c]", sh).forEach(y => y.setAttribute("aria-pressed", y === b)); });
      $$("[data-del]", sh).forEach(b => b.onclick = () => { list.splice(+b.dataset.del, 1); save(); draw(); });
      $$("[data-rc]", sh).forEach(b => b.onclick = () => { const i = +b.dataset.rc; list[i].on = list[i].on === false; save(); draw(); });
      $("[data-add]", sh).onclick = () => {
        const name = $("[data-n]", sh).value.trim().slice(0, 20), amt = Math.round(+$("[data-a]", sh).value.replace(/\D/g, "")) || 0, day = +$("[data-day]", sh).value;
        if (!name || amt <= 0) return UI.toast("名稱和金額都要填");
        const thisDay = Math.min(day, new Date(Date.UTC(t.y, t.m, 0)).getUTCDate()), now = $("[data-now]", sh).checked;
        // 從哪一天開始記：還沒到這個月那天 → 這個月；過了 → 勾了就這個月，沒勾就下個月
        const from = thisDay >= t.d || now ? `${t.y}-${z2(t.m)}-01` : (() => { const n = new Date(Date.UTC(t.y, t.m, 1)); return n.toISOString().slice(0, 10); })();
        list.push({id: "r" + nowMs().toString(36), name, amt, day, cat, on: true, from});
        save(); applyRecur(true); draw();
      };
    };
    const save = () => { store.set("next.recur", list); I.setCfg("budget", {}); if (after) after(); };
    draw();
  }
  // 到期的固定支出補記（打開 App、回到 App 時跑）
  function applyRecur(quiet) {
    const list = I.recurList(), t = tw(), all = ledger(), add = [];
    for (const r of list) {
      if (r.on === false || !r.from) continue;
      let y = +r.from.slice(0, 4), m = +r.from.slice(5, 7);
      for (let k = 0; k < 24 && (y < t.y || (y === t.y && m <= t.m)); k++) {
        const d = Math.min(Math.max(1, +r.day || 1), new Date(Date.UTC(y, m, 0)).getUTCDate()), iso = `${y}-${z2(m)}-${z2(d)}`;
        if (iso <= t.iso && !all.some(x => x.recur === r.id && x.d === iso)) add.push({d: iso, amt: +r.amt, cat: r.cat, note: `${r.name}（固定）`, recur: r.id});
        m++; if (m > 12) { m = 1; y++; }
      }
    }
    if (!add.length) return 0;
    saveLedger(all.concat(add));
    if (!quiet || add.length) UI.toast(`已自動記上固定支出 ${add.length} 筆（${add.map(x => x.note.replace("（固定）", "")).slice(0, 3).join("、")}）`);
    N.afterLedger();
    return add.length;
  }

  // ════════════ 7. 今天頁「稍後再說」 ════════════
  const keyOf = x => `${x.go}|${x.t}`;
  let hidden = [];
  N.unsnoozed = list => {
    const sz = I.snoozes(), now = nowMs();
    hidden = list.filter(x => sz[keyOf(x)] && sz[keyOf(x)].until > now);
    return list.filter(x => !(sz[keyOf(x)] && sz[keyOf(x)].until > now));
  };
  function snoozeSheet(x) {
    const t = tw(), opts = [["1 小時後", nowMs() + 3600e3, true], ["3 小時後", nowMs() + 3 * 3600e3, true]];
    if (t.h < 19) opts.push(["今晚 8 點", twMs(t.y, t.m, t.d, 20), true]);
    const tm = addDay(t, 1);
    opts.push(["明天早上 8 點", twMs(tm.y, tm.m, tm.d, 8), true], ["今天不用再提", twMs(tm.y, tm.m, tm.d, 0, 1), false]);
    const sh = UI.sheet("稍後再說", `<div class="cap" style="text-align:left;margin:0 0 10px">「${esc(x.t)}」先從今天頁收起來，時間到再提醒你。</div>
      <div class="tiles">${opts.map((o, i) => `<button class="tile press" data-o="${i}">${o[0]}</button>`).join("")}</div>`);
    $$("[data-o]", sh).forEach(b => b.onclick = () => {
      const o = opts[+b.dataset.o], sz = I.snoozes();
      sz[keyOf(x)] = {until: o[1], ping: o[2], t: x.t, s: x.s, go: x.go};
      store.set("next.snooze", sz);
      UI.closeSheet(); UI.toast(o[2] ? `好，${o[0]}再提醒你` : "好，今天不再提");
      N.replan(true); L().renderToday();
    });
  }
  function bindToday(list) {
    const body = document.getElementById("today-body");
    if (!body) return;
    $$("[data-snz]", body).forEach(b => b.onclick = e => { e.stopPropagation(); snoozeSheet(list[+b.dataset.snz]); });
    if (hidden.length && !$("[data-unsnz]", body)) {
      const lst = $(".list", body) || $(".allok", body);
      if (lst) lst.insertAdjacentHTML("afterend", `<button class="nx-snzcap press" data-unsnz>還有 ${hidden.length} 項稍後再說（${esc(hidden.map(h => h.t).slice(0, 2).join("、"))}）・全部顯示</button>`);
      const u = $("[data-unsnz]", body);
      if (u) u.onclick = () => { const sz = I.snoozes(); hidden.forEach(h => delete sz[keyOf(h)]); store.set("next.snooze", sz); N.replan(true); L().renderToday(); };
    }
  }
  const te0 = N.todayExtra;
  N.todayExtra = list => { te0(list); bindToday(list); greet(); };

  // ════════════ 5. 垃圾車位置地圖（OpenStreetMap 圖磚，經 App 存在手機） ════════════
  const MAPV = {};
  const lon2x = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
  const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 256 * 2 ** z; };
  const tileUrl = (z, x, y) => { const u = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`; return B() ? "/img?u=" + encodeURIComponent(u) : u; };
  N.truckMap = (el, me, trucks, fav, reload) => {
    if (!el || !me) return;
    const pts = [{lat: me.lat, lon: me.lon, k: "me", label: "你"}];
    if (fav && fav.lat && fav.lon && Math.abs(fav.lat - me.lat) + Math.abs(fav.lon - me.lon) > 1e-4) pts.push({lat: +fav.lat, lon: +fav.lon, k: "fav", label: fav.name || "清運點"});
    for (const t of trucks || []) pts.push({lat: t.lat, lon: t.lon, k: "truck", label: String(t.time || ""), dist: t.dist});
    el.innerHTML = `<div class="nx-map"><div class="nx-mapin"></div>
      <div class="nx-mapbtn"><button class="press" data-z="1" aria-label="放大">＋</button><button class="press" data-z="-1" aria-label="縮小">－</button><button class="press" data-fit aria-label="回到全部">◎</button></div>
      <button class="nx-mapre press" data-re>🔄 更新位置</button><div class="nx-attr">© OpenStreetMap</div></div>
      <div class="cap" style="margin-top:6px">🏠 你的位置${pts.some(p => p.k === "fav") ? "・⭐ 我的清運點" : ""}・🚛 路上的垃圾車（${(trucks || []).length} 台，數字是回報時間）</div>`;
    const box = $(".nx-map", el), inner = $(".nx-mapin", el), W = () => box.clientWidth || 360, Hh = () => box.clientHeight || 260;
    const key = `${me.lat.toFixed(3)},${me.lon.toFixed(3)}`;
    function fit() {
      let z = 17;
      for (; z > 11; z--) {
        const xs = pts.map(p => lon2x(p.lon, z)), ys = pts.map(p => lat2y(p.lat, z));
        if (Math.max(...xs) - Math.min(...xs) < W() - 60 && Math.max(...ys) - Math.min(...ys) < Hh() - 60) break;
      }
      const lat = pts.reduce((a, p) => a + p.lat, 0) / pts.length, lon = pts.reduce((a, p) => a + p.lon, 0) / pts.length;
      return {z, cx: lon2x(lon, z), cy: lat2y(lat, z)};
    }
    let v = MAPV[key] && MAPV[key].n === pts.length ? MAPV[key] : Object.assign(fit(), {n: pts.length});
    function draw() {
      MAPV[key] = v;
      const w = W(), h = Hh(), x0 = v.cx - w / 2, y0 = v.cy - h / 2, n = 2 ** v.z;
      let hh = "";
      for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + h) / 256); ty++) for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + w) / 256); tx++) {
        if (ty < 0 || ty >= n) continue;
        hh += `<img alt="" draggable="false" onerror="this.style.visibility='hidden'" src="${tileUrl(v.z, ((tx % n) + n) % n, ty)}" style="left:${Math.round(tx * 256 - x0)}px;top:${Math.round(ty * 256 - y0)}px">`;
      }
      for (const p of pts) {
        const px = lon2x(p.lon, v.z) - x0, py = lat2y(p.lat, v.z) - y0;
        if (px < -20 || py < -20 || px > w + 20 || py > h + 20) continue;
        hh += `<span class="nx-pin ${p.k}" style="left:${px}px;top:${py}px"><i>${p.k === "me" ? "🏠" : p.k === "fav" ? "⭐" : "🚛"}</i>${p.k === "truck" && p.label ? `<em>${esc(p.label.trim())}</em>` : ""}</span>`;
      }
      inner.innerHTML = hh;
    }
    const zoom = (d, ax = W() / 2, ay = Hh() / 2) => {
      const nz = Math.max(11, Math.min(18, v.z + d)); if (nz === v.z) return;
      const k = 2 ** (nz - v.z), wx = v.cx - W() / 2 + ax, wy = v.cy - Hh() / 2 + ay;
      v = {z: nz, cx: wx * k - ax + W() / 2, cy: wy * k - ay + Hh() / 2, n: v.n}; draw();
    };
    $$("[data-z]", el).forEach(b => b.onclick = () => zoom(+b.dataset.z));
    $("[data-fit]", el).onclick = () => { v = Object.assign(fit(), {n: pts.length}); draw(); };
    $("[data-re]", el).onclick = () => reload && reload();
    let drag = null, lastTap = 0;
    box.addEventListener("pointerdown", e => { if (e.target.closest("button")) return; drag = {x: e.clientX, y: e.clientY, cx: v.cx, cy: v.cy}; box.setPointerCapture(e.pointerId); });
    box.addEventListener("pointermove", e => { if (!drag) return; v.cx = drag.cx - (e.clientX - drag.x); v.cy = drag.cy - (e.clientY - drag.y); draw(); });
    box.addEventListener("pointerup", e => {
      if (drag && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 6) { const now = nowMs(); if (now - lastTap < 350) { const r = box.getBoundingClientRect(); zoom(1, e.clientX - r.left, e.clientY - r.top); } lastTap = now; }
      drag = null;
    });
    box.addEventListener("touchmove", e => e.stopPropagation(), {passive: true});   // 不要被往下拉重新整理吃掉
    draw();
  };

  // ════════════ 9. 自選股到價通知 ════════════
  N.pxHtml = (code, price) => {
    const a = I.priceAlerts()[code];
    return `<div class="label"><span>到價通知</span><button data-px>${a ? "修改" : "＋ 設定"}</button></div>
      ${a ? `<div class="card nx-px"><span>🔔 ${a.hi ? `漲到 <b>${a.hi}</b> 以上` : ""}${a.hi && a.lo ? "、" : ""}${a.lo ? `跌到 <b>${a.lo}</b> 以下` : ""} 通知你</span><span class="small muted">盤中每 20 分鐘看一次</span></div>`
      : `<div class="cap" style="margin-top:0;text-align:left">設一個價錢，漲到或跌到的時候跳通知（盤中每 20 分鐘看一次，同一天只通知一次）</div>`}`;
  };
  N.bindPx = (body, code, price, redraw) => {
    const b = $("[data-px]", body);
    if (!b) return;
    b.onclick = () => {
      const all = store.get("next.pxalert", {}) || {}, a = all[code] || {}, p = +price || 0, r = v => +(Math.round(v * 100) / 100).toFixed(2);
      const sh = UI.sheet("到價通知", `<div class="cap" style="text-align:left;margin:0 0 8px">現在 ${p || "—"}。留空＝不通知。</div>
        <div class="card"><div class="setrow"><span class="w"><b>漲到多少以上</b></span><input class="inl num" data-hi inputmode="decimal" value="${a.hi || ""}" placeholder="${p ? r(p * 1.05) : ""}" style="max-width:120px;text-align:right"></div>
        <div class="setrow"><span class="w"><b>跌到多少以下</b></span><input class="inl num" data-lo inputmode="decimal" value="${a.lo || ""}" placeholder="${p ? r(p * .95) : ""}" style="max-width:120px;text-align:right"></div></div>
        ${p ? `<div class="chips" style="margin-top:8px;gap:6px">${[3, 5, 10].map(k => `<button class="chip press" data-pct="${k}">±${k}%</button>`).join("")}</div>` : ""}
        <div class="row" style="margin-top:12px"><button class="btn ghost press" style="flex:1" data-off>不通知</button><button class="btn press" style="flex:1" data-ok>存起來</button></div>`);
      $$("[data-pct]", sh).forEach(c => c.onclick = () => { const k = +c.dataset.pct / 100; $("[data-hi]", sh).value = r(p * (1 + k)); $("[data-lo]", sh).value = r(p * (1 - k)); });
      const done = msg => { store.set("next.pxalert", all); I.setCfg("budget", {}); UI.closeSheet(); UI.toast(msg); if (redraw) redraw(); };
      $("[data-off]", sh).onclick = () => { delete all[code]; done("已取消到價通知"); };
      $("[data-ok]", sh).onclick = () => {
        const hi = +$("[data-hi]", sh).value || 0, lo = +$("[data-lo]", sh).value || 0;
        if (!hi && !lo) { delete all[code]; return done("已取消到價通知"); }
        if (hi && lo && lo >= hi) return UI.toast("「跌到」要比「漲到」低");
        all[code] = {hi, lo};
        if (B() && B().notifyOk && !B().notifyOk()) B().askNotify();
        done("設好了，到價會通知你");
      };
    };
  };

  // ════════════ 除權息：自選股一律顯示這一塊 ════════════
  N.divBlock = (DIV, err, wset) => {
    const today = tw().iso;
    if (!DIV) return `<div class="label"><span>自選股快要除權息</span></div><div class="note">${err ? "除權息資料暫時抓不到，往下拉再試一次。" : "讀除權息資料中…"}</div>`;
    const dv = DIV.filter(x => wset.has(x.code) && x.date >= today);
    return dv.length ? "" : `<div class="label"><span>自選股快要除權息</span></div><div class="card nx-empty">最近公告的除權息裡沒有你的自選股（證交所、櫃買中心通常在除權息日前一、兩週公告）</div>`;
  };

  // ════════════ 設定：新增的開關、試跑、紀錄、自選股貼上 ════════════
  const sh0 = N.settingsHtml;
  N.settingsHtml = v => {
    const c = cfg(), px = Object.keys(I.priceAlerts()).length, rc = I.recurList().length, cb = Object.keys(I.catBudget()).length, e = window.ERRLOG ? ERRLOG.list().length : 0, jl = (store.get("next.joblog", []) || [])[0];
    let h = sh0(v);
    const add = `<div class="setrow"><span class="w"><b>分類預算超支</b><span>${cb ? `${cb} 個分類有預算，用到 80%、超過時提醒（記帳當下和晚上 ${esc(c.budget.time)}）` : "到記帳頁最下面設分類預算"}</span></span>${sw("budget", c.budget.on, "分類預算超支提醒")}</div>
      <div class="setrow"><span class="w"><b>油價調整預告</b><span>每週日中午後中油公告下週油價，跳通知告訴你漲還是降</span></span>${sw("oil", c.oil.on, "油價調整預告")}</div>
      <div class="setrow"><span class="w"><b>掃發票自動記帳</b><span>相機掃到有金額的發票，直接記一筆（類別照品名猜）</span></span>${sw("invauto", c.invauto.on, "掃發票自動記帳")}</div>
      <button class="setrow press" data-nx2="px"><span class="w"><b>自選股到價通知</b><span>${px ? `${px} 支有設，盤中每 20 分鐘看一次` : "到股票頁點一支股票，往下有「到價通知」"}</span></span>${chev("")}</button>
      <button class="setrow press" data-nx2="einv"><span class="w"><b>手機條碼載具發票</b><span>${apiReady() ? (c.einv.on ? "打開 App 時自動同步" : "已填金鑰，自動同步關著") : "匯入財政部明細檔，或填金鑰自動同步"}</span></span>${chev("")}</button>
      <button class="setrow press" data-nx2="recur"><span class="w"><b>固定支出自動記帳</b><span>${rc ? `${rc} 項，每月到那天自動記` : "房租、手機費這種每月固定的"}</span></span>${chev("")}</button>
      <button class="setrow press" data-nx2="testrun"><span class="w"><b>提醒試跑</b><span>每一項提醒都可以馬上跑一次看看</span></span>${chev("")}</button>
      <button class="setrow press" data-nx2="joblog"><span class="w"><b>背景紀錄</b><span>App 關著時每次做了什麼、晚了幾分鐘</span></span>${chev(jl ? ago(jl.at) : "")}</button>
      `;
    h = h.replace(`<button class="setrow press" data-nxk="test">`, add + `<button class="setrow press" data-nxk="test">`);
    h = h.replace(`<div class="label"><span>主畫面小工具</span></div>`, `<div class="cardlist" style="margin-top:10px"><button class="setrow press" data-nx2="watch"><span class="w"><b>貼上自選股代號</b><span>從舊版抄過來，例如：00878 00919 0056</span></span>${chev("")}</button></div>
      <div class="label"><span>主畫面小工具</span></div>`);
    h = h.replace(`會顯示天氣、這個月花多少、今天要注意的事，一天自己更新幾次，打開 App 也會更新。</div>`,
      `有兩種：<b>生活助手新版</b>（4×2，天氣、這個月花多少、今天要注意的事）和<b>生活助手記帳</b>（2×2，今天和這個月花多少，按 🎤 直接講話記帳）。一天自己更新幾次，打開 App 也會更新。</div>`);
    h += `<div class="label" data-nxsec="report"><span>問題回報</span></div><div class="cardlist">
      <button class="setrow press" data-nx2="copyerr"><span class="w"><b>一鍵複製錯誤紀錄</b><span>App 出問題時按這個，貼給 Claude 就知道哪裡壞</span></span>${chev(e ? e + " 筆" : "沒有錯誤")}</button>
      <button class="setrow press" data-nx2="seeerr"><span class="w"><b>看錯誤紀錄</b><span>最近 60 筆，含畫面上出現的錯誤和背景提醒的錯誤</span></span>${chev("")}</button></div>`;
    return h;
  };
  const bs0 = N.bindSettings;
  N.bindSettings = (body, draw) => {
    bs0(body, draw);
    const on = (k, f) => { const el = $(`[data-nx2=${k}]`, body); if (el) el.onclick = f; };
    on("px", () => L().openFeature("stock", "設定"));
    on("recur", () => recurSheet(draw));
    on("einv", () => N.einvSheet(draw));
    on("testrun", testSheet);
    on("joblog", logSheet);
    on("copyerr", copyErr);
    on("seeerr", errSheet);
    on("watch", () => {
      const sh = UI.sheet("貼上自選股代號", `<div class="cap" style="text-align:left;margin:0 0 8px">一次貼好幾支，用空白、逗號或換行分開都可以。會加在現在的自選股後面。</div>
        <textarea class="inl" data-t style="height:110px" placeholder="00878 00919 00881 0056"></textarea><button class="btn block press" data-ok style="margin-top:10px">加進自選股</button>`);
      $("[data-ok]", sh).onclick = () => {
        const codes = [...new Set(($("[data-t]", sh).value.toUpperCase().match(/\b[0-9]{4,6}[A-Z]?\b/g) || []))];
        if (!codes.length) return UI.toast("沒看到股票代號");
        const w = L().pref("watch", null) || ["0050", "2330", "00878"], add = codes.filter(c => !w.includes(c));
        L().setPref("watch", [...w, ...add]);
        UI.closeSheet(); UI.toast(add.length ? `加了 ${add.length} 支：${add.join("、")}` : "這些都已經在自選股裡了");
      };
    });
  };

  // ════════════ 新外觀：今天頁打招呼 ════════════
  function greet() {
    const el = document.getElementById("today-date");
    if (!el) return;
    const t = tw(), g = t.h < 5 ? "夜深了" : t.h < 11 ? "早安" : t.h < 14 ? "午安" : t.h < 18 ? "午後好" : "晚安";
    const top = el.closest(".top");
    if (top && !top.classList.contains("nx-hello")) top.classList.add("nx-hello");
    const h1 = top && top.querySelector("h1");
    if (h1 && h1.dataset.g !== g) { h1.dataset.g = g; h1.textContent = g; }
  }

  // ════════════ 通知點進來：記帳小工具的 🎤、股票 ════════════
  const ao0 = window.appOpen;
  window.appOpen = p => {
    if (p === "voice") {
      ao0("ledger");
      setTimeout(() => { const b = document.querySelector("[data-voice]"); if (b) b.click(); }, 700);
      return;
    }
    return ao0(p);
  };
  const ar0 = window.appResume;
  window.appResume = () => { ar0(); try { applyRecur(true); } catch (e) { /* 算了 */ } savePlan(); setTimeout(() => autoSync(), 1500); };

  // ════════════ 主畫面重點：理財頁多一張「固定支出／分類預算」 ════════════
  const ge0 = N.groupExtra;
  N.groupExtra = (g, el) => {
    ge0(g, el);
    if (g !== "money") return;
    const res = I.budgetCheck(ledger()), keys = $(".nx-keys", el);
    if (!keys) return;
    const px = Object.keys(I.priceAlerts()).length;
    let h = "";
    if (res.length) h += `<button class="card todo press nx-key" data-nxgo2="ledger"><span class="ic c4">超</span><span class="w"><b>${esc(res.map(x => x.name).slice(0, 3).join("、"))}${res.some(x => x.level >= 2) ? "超過預算" : "快用完預算"}</b><span>${esc(res.slice(0, 2).map(x => `${x.name} ${fmt(x.spent)}/${fmt(x.budget)}`).join("・"))}</span></span></button>`;
    if (px) h += `<button class="card todo press nx-key" data-nxgo2="stock"><span class="ic c5">價</span><span class="w"><b>到價通知 ${px} 支</b><span>盤中每 20 分鐘幫你看一次</span></span></button>`;
    if (h) { keys.insertAdjacentHTML("beforeend", h); $$("[data-nxgo2]", keys).forEach(b => b.onclick = () => L().openFeature(b.dataset.nxgo2, "理財")); }
  };

  // 新外觀：天氣卡依天氣、早晚換顏色
  N.wxCls = w => {
    const d = String((w && (w.desc || "") + (w.icon || "")) || ""), h = tw().h, night = h >= 18 || h < 6;
    const k = /雷|雨|🌧|⛈|☔/.test(d) ? "rain" : /晴|☀/.test(d) && !/雲|陰/.test(d) ? "sun" : /陰|雲|霧|☁|🌫/.test(d) ? "cloud" : "sun";
    return `nx-wx-${night ? "night" : k}`;
  };

  // 啟動：補記固定支出、存排程給背景紀錄看
  setTimeout(() => { try { applyRecur(true); } catch (e) { if (window.ERRLOG) ERRLOG.add("程式", "固定支出：" + e.message); } savePlan(); greet(); setTimeout(() => autoSync(), 3000); }, 900);
  // ════════════ 1.2　手機條碼載具發票 → 記帳 ════════════
  // 兩條路：(1) 從財政部電子發票平台下載的明細檔匯入（不用申請什麼）；(2) 填了財政部給的 appID、API 金鑰，打開 App 自動同步
  const EKEYS = [["einvCard", "手機條碼", "例如 /ABC1234"], ["einvCode", "驗證碼", "手機條碼的驗證碼"],
    ["einvAppId", "appID", "財政部核發的 appID"], ["einvApiKey", "API 金鑰", "財政部核發的 API Key"]];
  const ekeys = () => { try { return JSON.parse(B().keyState()); } catch (e) { return {}; } };
  const apiReady = () => { const k = ekeys(); return !!(k.einvCard && k.einvCode && k.einvAppId && k.einvApiKey); };
  function einvDate(v) {
    if (v && typeof v === "object") {
      if (typeof v.time === "number") { const t = tw(v.time); return t.iso; }
      let y = +v.year; const now = +tw().iso.slice(0, 4);
      if (y < 300) y = Math.abs(y + 1900 - now) <= 1 ? y + 1900 : y + 1911;
      return `${y}-${z2(+v.month + (v.year < 300 && Math.abs(+v.year + 1900 - now) <= 1 ? 1 : 0))}-${z2(+v.date)}`;
    }
    const s = String(v || "").trim();
    let m = s.match(/^(\d{4})[\/\-.]?(\d{1,2})[\/\-.]?(\d{1,2})/);
    if (m && +m[1] > 1990) return `${m[1]}-${z2(+m[2])}-${z2(+m[3])}`;
    m = s.match(/^(\d{2,3})[\/\-.]?(\d{2})[\/\-.]?(\d{2})$/);
    if (m && +m[1] > 90) return `${+m[1] + 1911}-${m[2]}-${m[3]}`;
    return "";
  }
  const isInv = s => /^[A-Z]{2}-?\d{8}$/.test(String(s || "").trim().toUpperCase());
  const invId = s => String(s || "").trim().toUpperCase().replace("-", "");
  const money = s => { const n = Math.round(parseFloat(String(s || "").replace(/[,$\s元]/g, ""))); return isFinite(n) ? n : 0; };
  // 財政部明細檔（M|…／D|…）或一般 CSV（有表頭：發票號碼、日期、金額、店名）
  function parseInvFile(text) {
    const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const out = {}, items = {};
    let head = null, sep = "|";
    const col = (h, re) => h.findIndex(x => re.test(x));
    for (const ln of lines) {
      if (/^(表頭=)?M\|/.test(ln) && /發票號碼/.test(ln)) { head = ln.replace(/^表頭=/, "").split("|").map(x => x.trim()); sep = "|"; continue; }
      if (/^(明細=)?D\|/.test(ln) && /品項|品名/.test(ln)) continue;
      if (!head && /發票號碼/.test(ln) && /[,\t]/.test(ln)) { sep = ln.includes("\t") ? "\t" : ","; head = ln.split(sep).map(x => x.replace(/^"|"$/g, "").trim()); continue; }
      const f = ln.split(sep === "|" && ln.includes("|") ? "|" : sep).map(x => x.replace(/^"|"$/g, "").trim());
      if (f[0] === "D") { const n = invId(f[1]); if (isInv(n) && f[3] && !items[n]) items[n] = f[3]; continue; }
      const h = head || ["M", "載具名稱", "載具號碼", "發票日期", "商店統編", "商店店名", "發票號碼", "總金額", "發票狀態"];
      const iN = col(h, /發票號碼/), iD = col(h, /日期/), iA = col(h, /總金額|金額|消費/), iS = col(h, /店名|商店名稱|賣方/), iX = col(h, /狀態/), iI = col(h, /品項|品名/);
      let num = iN >= 0 ? invId(f[iN]) : "";
      if (!isInv(num)) { const g = f.find(isInv); num = g ? invId(g) : ""; }
      if (!num) continue;
      const d = einvDate(iD >= 0 ? f[iD] : ""), amt = money(iA >= 0 ? f[iA] : "");
      if (!d || !(amt > 0) || (iX >= 0 && /作廢|註銷/.test(f[iX] || ""))) continue;
      out[num] = {inv: num, d, amt, store: iS >= 0 ? f[iS] || "" : "", item: iI >= 0 ? f[iI] || "" : ""};
    }
    return Object.values(out).map(r => Object.assign(r, {item: r.item || items[r.inv] || ""}));
  }
  const rowNote = r => [r.store, r.item].filter(Boolean).join("・") || "發票";
  const SHOP_CAT = [[/鮮奶|飯糰|便當|麵|飯|餐|咖啡|茶|飲|麥當勞|摩斯|肯德基|星巴克|路易莎|超商|便利|全家|萊爾富|OK|7-?ELEVEN|統一超商/i, "餐飲"],
    [/中油|台塑石化|加油|汽油|柴油|捷運|高鐵|台鐵|臺鐵|客運|停車|悠遊卡|一卡通/, "交通"], [/全聯|家樂福|好市多|COSTCO|屈臣氏|康是美|寶雅|大創|IKEA|日用/i, "日用"],
    [/中華電信|台灣大哥大|遠傳|台電|台灣電力|自來水|瓦斯|電信/, "帳單"], [/藥局|藥妝|診所|醫院|藥/, "醫療"], [/書局|誠品|金石堂|博客來|文具/, "學習"], [/影城|電影|遊戲|KTV/i, "娛樂"]];
  const invCat = r => {   // 先用品名、店名對照常見店家，對不到再用講話記帳的猜法
    const t = `${r.item || ""} ${r.store || ""}`, cats = CATS();
    for (const [re, nm] of SHOP_CAT) if (re.test(t)) { const c = cats.find(x => x.includes(nm)); if (c) return c; }
    return guessCat(r.item || r.store);
  };
  function addInv(rows) {   // 依發票號碼去重（跟掃發票共用），回傳新增幾筆
    const all = ledger(), have = new Set(all.map(y => y.inv).filter(Boolean));
    let n = 0;
    for (const r of rows) {
      if (have.has(r.inv)) continue;
      all.push({d: r.d, amt: r.amt, cat: invCat(r), note: rowNote(r), inv: r.inv});
      have.add(r.inv); n++;
    }
    if (n) { saveLedger(all); N.afterLedger(); }
    return n;
  }
  function previewSheet(rows, redraw, from) {
    const have = new Set(ledger().map(y => y.inv).filter(Boolean)), fresh = rows.filter(r => !have.has(r.inv)).sort((a, b) => b.d.localeCompare(a.d));
    const tot = fresh.reduce((s, r) => s + r.amt, 0);
    const list = fresh.slice(0, 30).map(r => `<div class="setrow"><span class="w"><b>${esc(rowNote(r))}</b><span>${r.d.slice(5).replace("-", "/")}・${esc(invCat(r))}</span></span><span class="v">${fmt(r.amt)} 元</span></div>`).join("");
    const sh = UI.sheet("載具發票", `<div class="cap" style="text-align:left;margin:0 0 8px">${esc(from)}找到 ${rows.length} 張，${fresh.length ? `其中 <b>${fresh.length} 張還沒記</b>，共 ${fmt(tot)} 元。類別照店名和品名猜，記完可以到記帳頁改。` : "都已經記過了。"}</div>
      ${fresh.length ? `<div class="cardlist">${list}</div>${fresh.length > 30 ? `<div class="cap">還有 ${fresh.length - 30} 張沒列出來</div>` : ""}<button class="btn block press" data-ok style="margin-top:10px">記進帳本（${fresh.length} 筆）</button>` : ""}`);
    const ok = $("[data-ok]", sh);
    if (ok) ok.onclick = () => { const n = addInv(fresh); UI.closeSheet(); UI.toast(`記了 ${n} 筆載具發票`); if (redraw) redraw(); };
  }
  async function importFile(redraw) {
    if (!(B() && B().openFile)) return UI.toast("要在 App 裡才能選檔案");
    const r = await I.shell(id => B().openFile(id, "text/*,*/*"));
    if (!r || !r[1]) return;
    const u = Uint8Array.from(atob(r[1]), c => c.charCodeAt(0));
    let text;
    try { text = new TextDecoder("utf-8", {fatal: true}).decode(u); } catch (e) { try { text = new TextDecoder("big5").decode(u); } catch (e2) { text = new TextDecoder().decode(u); } }
    const rows = parseInvFile(text);
    if (!rows.length) return UI.toast("這個檔案裡沒看到發票（要財政部平台下載的消費明細檔）");
    previewSheet(rows, redraw, `檔案「${r[0] || ""}」裡`);
  }
  // 財政部 API：外殼簽章後送出，回呼 window.onEinv(id, 文字, 錯誤)
  let eseq = 0;
  const ewait = {};
  window.onEinv = (id, text, err) => { const w = ewait[id]; if (!w) return; delete ewait[id]; w(text, err); };
  function einvCall(action, params) {
    return new Promise((res, rej) => {
      const id = "e" + (++eseq), t = setTimeout(() => { delete ewait[id]; rej(new Error("財政部網站等太久沒有回應")); }, 50000);
      ewait[id] = (text, err) => {
        clearTimeout(t);
        if (err) return rej(new Error(err));
        let j; try { j = JSON.parse(text); } catch (e) { return rej(new Error("財政部回的資料看不懂")); }
        if (String(j.code) !== "200") return rej(new Error(`財政部回應：${j.msg || "錯誤"}（代碼 ${j.code}）`));
        res(j);
      };
      B().einv(id, action, JSON.stringify(params));
    });
  }
  async function syncApi(quiet) {
    if (!(B() && B().einv)) throw new Error("要在 App 裡才能同步");
    if (!apiReady()) throw new Error("要先填手機條碼、驗證碼、appID 和 API 金鑰");
    const t = tw(), y = +t.iso.slice(0, 4), m = +t.iso.slice(5, 7), rows = [];
    const months = [[m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1], [y, m]];
    for (const [yy, mm] of months) {   // 一次只查一個月
      const last = yy === y && mm === m ? +t.iso.slice(8, 10) : new Date(yy, mm, 0).getDate();
      const j = await einvCall("carrierInvChk", {startDate: `${yy}/${z2(mm)}/01`, endDate: `${yy}/${z2(mm)}/${z2(last)}`, onlyWinningInv: "N"});
      for (const x of j.details || []) {
        const d = einvDate(x.invDate), amt = money(x.amount);
        if (x.invNum && d && amt > 0 && !/作廢|註銷/.test(x.invStatus || "")) rows.push({inv: invId(x.invNum), d, amt, store: x.sellerName || "", item: ""});
      }
    }
    const have = new Set(ledger().map(y2 => y2.inv).filter(Boolean)), fresh = rows.filter(r => !have.has(r.inv));
    for (const r of fresh.slice(0, 15)) {   // 新的才查第一個品名（猜類別用），查不到就算了
      try {
        const j = await einvCall("carrierInvDetail", {invNum: r.inv, invDate: r.d.replace(/-/g, "/"), sellerName: r.store, amount: String(r.amt)});
        const it = (j.details || [])[0]; if (it && it.description) r.item = it.description;
      } catch (e) { /* 品名不重要 */ }
    }
    store.set("next.einv.last", nowMs());
    return {rows, fresh};
  }
  async function autoSync() {
    if (!(B() && B().einv) || !cfg().einv.on || !apiReady()) return;
    if (nowMs() - (store.get("next.einv.last", 0) || 0) < 12 * 3600e3) return;
    try { const {fresh} = await syncApi(true); const n = addInv(fresh); if (n) UI.toast(`🧾 載具發票自動記了 ${n} 筆`); store.set("next.einv.err", ""); }
    catch (e) { store.set("next.einv.err", e.message); store.set("next.einv.last", nowMs()); if (window.ERRLOG) ERRLOG.add("程式", "載具同步：" + e.message); }
  }
  function einvSheet(redraw) {
    const k = ekeys(), c = cfg(), last = store.get("next.einv.last", 0), er = store.get("next.einv.err", "");
    const sh = UI.sheet("手機條碼載具發票", `<div class="cap" style="text-align:left;margin:0 0 8px">把載具裡的發票記進帳本。同一張發票只記一次（跟相機掃發票共用）。</div>
      <button class="btn block press" data-imp>從檔案匯入</button>
      <div class="cap" style="text-align:left;margin:6px 0 14px">到財政部電子發票整合服務平台登入，查「手機條碼／載具」消費發票，下載明細檔，再選那個檔案。不用申請任何東西。</div>
      <div class="label"><span>自動同步（要先向財政部申請）</span></div>
      <div class="cap" style="text-align:left;margin:0 0 8px">要財政部核發的 <b>appID</b> 和 <b>API 金鑰</b>，加上你的手機條碼和驗證碼。全部加密存在手機裡，只在送出查詢時用。${last ? `<br>上次同步：${ago(last)}${er ? `・<span style="color:var(--bad,#c33)">${esc(er)}</span>` : ""}` : ""}</div>
      ${EKEYS.map(([n, lb, ph]) => `<div style="margin:0 0 8px"><b style="font-size:14px">${lb}</b>${k[n] ? `<span class="cap">　已存（${esc(k[n])}）</span>` : ""}<input class="inl" data-ek="${n}" type="${n === "einvCard" ? "text" : "password"}" autocomplete="off" placeholder="${esc(k[n] ? "不改就留空" : ph)}" style="width:100%;margin-top:4px"></div>`).join("")}
      <div style="display:flex;gap:8px"><button class="btn press" data-save style="flex:1">存起來</button><button class="btn press" data-clr style="flex:1;opacity:.75">清除</button></div>
      <div class="setrow" style="margin-top:10px"><span class="w"><b>打開 App 時自動同步</b><span>半天最多一次，查這個月和上個月</span></span>${sw("einv", c.einv.on, "載具發票自動同步")}</div>
      <button class="btn block press" data-sync style="margin-top:8px">現在同步</button>`);
    $("[data-imp]", sh).onclick = () => { UI.closeSheet(); importFile(redraw); };
    $("[data-save]", sh).onclick = () => {
      let n = 0;
      $$("[data-ek]", sh).forEach(i => { const v = i.value.trim(); if (v) { if (B() && B().setKey && B().setKey(i.dataset.ek, v)) n++; } });
      UI.toast(n ? `存好了 ${n} 項` : "沒有要改的"); einvSheet(redraw);
    };
    $("[data-clr]", sh).onclick = () => { if (!confirm("清掉載具的四個欄位？")) return; EKEYS.forEach(([n]) => B() && B().setKey && B().setKey(n, "")); UI.toast("已清除"); einvSheet(redraw); };
    const s = $("[data-nx=einv]", sh);
    if (s) s.onclick = () => { const on = s.getAttribute("aria-checked") !== "true"; s.setAttribute("aria-checked", on); setCfg("einv", {on}); };
    $("[data-sync]", sh).onclick = async e => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "同步中…";
      try { const {rows} = await syncApi(false); store.set("next.einv.err", ""); previewSheet(rows, redraw, "財政部載具"); }
      catch (err) { store.set("next.einv.err", err.message); b.disabled = false; b.textContent = "現在同步"; UI.toast(err.message); }
    };
  }
  N.einvSheet = einvSheet;
  N._t2 = {applyRecur, guessCat, errText, catBudgetSheet, recurSheet, snoozeSheet, testSheet, logSheet, errSheet, parseInvFile, addInv, einvDate, syncApi, autoSync};
})();
