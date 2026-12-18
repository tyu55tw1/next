/* 生活助手新版 1.3：第 28 項 每月花費總結（載在 next2.js 後面）
   記帳頁的預算卡下面多一張「📊 X 月總結」，點開是一份這個月的總結：花了多少、跟上個月和預算比、
   花最多的分類和變化、最大的幾筆、哪天花最多、沒花錢的天數；可以一鍵複製成文字。
   每月 1～7 號另外有「上個月總結」的入口。資料只讀記帳（life.v1 的 ledger），不寫入任何東西。 */
"use strict";
(() => {
  if (!window.NEXT || !window.UI || !window.LIFE) return;
  const N = NEXT, {esc} = UI, L = () => window.LIFE;
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const fmt = n => Math.round(+n || 0).toLocaleString("en-US");
  const WD = "日一二三四五六";
  const catName = c => String(c || "").replace(/^[^一-鿿A-Za-z0-9]+/u, "").trim() || "其他";
  const catEmoji = c => (String(c || "").match(/^[^一-鿿A-Za-z0-9\s]+/u) || ["📦"])[0].trim();
  const ledger = () => { const a = L().pref("ledger", []); return Array.isArray(a) ? a : []; };
  const prevYm = ym => { const [y, m] = ym.split("-").map(Number); const t = new Date(Date.UTC(y, m - 2, 1)); return t.toISOString().slice(0, 7); };
  const monOf = ym => +ym.slice(5, 7);
  const pct = (a, b) => (b ? Math.round((a - b) / b * 100) : null);

  function stats(all, ym, cut) {   // cut：只算到這一號（這個月還沒過完時，上個月也只算同一段日子）
    const rows = all.filter(x => x && typeof x.d === "string" && x.d.startsWith(ym) && +x.amt > 0 && (!cut || +x.d.slice(8, 10) <= cut));
    const [y, m] = ym.split("-").map(Number), dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const n = L().twNow(), cur = n.iso.slice(0, 7);
    const passed = cut ? Math.min(cut, dim) : ym === cur ? n.d : ym < cur ? dim : 0;
    const tot = rows.reduce((a, x) => a + (+x.amt || 0), 0);
    const by = {}, day = Array(dim).fill(0), wd = Array(7).fill(0), wdN = Array(7).fill(0);
    rows.forEach(x => { const c = x.cat || "📦 其他"; by[c] = (by[c] || 0) + (+x.amt || 0); day[+x.d.slice(8, 10) - 1] += +x.amt || 0; });
    for (let i = 0; i < passed; i++) { const w = new Date(Date.UTC(y, m - 1, i + 1)).getUTCDay(); wd[w] += day[i]; wdN[w]++; }
    const spentDays = day.slice(0, passed).filter(v => v > 0).length;
    const top = rows.slice().sort((a, b) => (+b.amt || 0) - (+a.amt || 0)).slice(0, 3);
    let maxDay = -1; day.forEach((v, i) => { if (v > 0 && (maxDay < 0 || v > day[maxDay])) maxDay = i; });
    const wdAvg = wd.map((v, i) => (wdN[i] ? v / wdN[i] : 0));
    const wkday = [1, 2, 3, 4, 5].reduce((a, i) => a + wd[i], 0) / Math.max(1, [1, 2, 3, 4, 5].reduce((a, i) => a + wdN[i], 0));
    const wkend = (wd[0] + wd[6]) / Math.max(1, wdN[0] + wdN[6]);
    return {ym, y, m, dim, passed, tot, n: rows.length, by, cats: Object.entries(by).sort((a, b) => b[1] - a[1]), top, maxDay, day,
      spentDays, freeDays: passed - spentDays, avg: passed ? tot / passed : 0, wkday, wkend, hasWk: wdN.some((c, i) => c && (i === 0 || i === 6)) && wdN.some((c, i) => c && i > 0 && i < 6), wdAvg};
  }

  function summary(ym) {
    const isCur = ym === L().twNow().iso.slice(0, 7);
    const all = ledger(), S = stats(all, ym), P = stats(all, prevYm(ym), isCur ? S.passed : 0);
    const pw = isCur ? `${P.m} 月同期（1～${S.passed} 號）` : `${P.m} 月`;
    const budget = +L().pref("budget", 0) || 0;
    const lines = [];   // 重點（也用在複製的文字）
    const dp = pct(S.tot, P.tot);
    if (P.tot) lines.push(S.tot >= P.tot ? `比 ${pw}多花 ${fmt(S.tot - P.tot)} 元（${dp >= 0 ? "+" : ""}${dp}%）` : `比 ${pw}少花 ${fmt(P.tot - S.tot)} 元（${dp}%）`);
    if (budget) lines.push(S.tot <= budget ? `${isCur ? "目前" : ""}在預算內，${isCur ? "還剩" : "省下"} ${fmt(budget - S.tot)} 元` : `超過預算 ${fmt(S.tot - budget)} 元`);
    // 分類變化最大的
    const ch = Object.keys(Object.assign({}, S.by, P.by)).map(c => [c, (S.by[c] || 0) - (P.by[c] || 0)]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    if (P.tot && ch && Math.abs(ch[1]) >= Math.max(300, S.tot * 0.05)) lines.push(`${catName(ch[0])}${ch[1] > 0 ? "多了" : "少了"} ${fmt(Math.abs(ch[1]))} 元，變化最大`);
    if (S.hasWk && S.wkend > S.wkday * 1.3) lines.push(`週末平均一天花 ${fmt(S.wkend)}，比平日的 ${fmt(S.wkday)} 多`);
    if (S.passed && S.freeDays > 0) lines.push(`有 ${S.freeDays} 天沒花錢（沒記帳）`);

    let h = `<div class="ms-hero"><div class="cap" style="margin:0">${S.y} 年 ${S.m} 月${isCur ? `（到 ${S.passed} 號）` : ""}</div>
      <div class="ms-big num">NT$ ${fmt(S.tot)}</div>
      <div class="ms-sub">${S.n} 筆・平均每天 ${fmt(S.avg)} 元</div></div>`;
    h += `<div class="ms-grid">
      <div><small>${isCur ? "上月同期" : "上個月"}</small><b class="num">${P.tot ? fmt(P.tot) : "—"}</b><span class="${dp > 0 ? "upc" : dp < 0 ? "dnc" : ""}">${dp === null ? "沒有紀錄" : (dp > 0 ? "▲ " : dp < 0 ? "▼ " : "") + Math.abs(dp) + "%"}</span></div>
      <div><small>預算</small><b class="num">${budget ? fmt(budget) : "—"}</b><span class="${budget && S.tot > budget ? "upc" : ""}">${budget ? (S.tot > budget ? `超過 ${fmt(S.tot - budget)}` : `${Math.round(S.tot / budget * 100)}%`) : "沒設定"}</span></div>
      <div><small>沒花錢</small><b class="num">${S.passed ? S.freeDays : "—"}</b><span>天</span></div></div>`;
    if (lines.length) h += `<div class="label"><span>重點</span></div><div class="card ms-pts">${lines.map(t => `<div>${esc(t)}</div>`).join("")}</div>`;
    if (S.cats.length) {
      h += `<div class="label"><span>花最多的分類</span><span>${isCur ? "跟上月同期比" : "跟上個月比"}</span></div><div class="card">${S.cats.slice(0, 5).map(([c, v]) => {
        const p0 = P.by[c] || 0, d = v - p0;
        return `<div class="ms-row"><span class="w">${esc(catEmoji(c))} ${esc(catName(c))}<small>${Math.round(v / S.tot * 100)}%</small></span><b class="num">${fmt(v)}</b>
          <span class="ms-d ${P.tot ? (d > 0 ? "upc" : d < 0 ? "dnc" : "") : ""}">${P.tot ? (p0 ? (d > 0 ? "+" : d < 0 ? "−" : "±") + fmt(Math.abs(d)) : "新") : ""}</span></div>`;
      }).join("")}</div>`;
    }
    if (S.top.length) h += `<div class="label"><span>最大的幾筆</span></div><div class="card">${S.top.map(x => `<div class="ms-row"><span class="w">${esc(catName(x.cat))}${x.note ? `・${esc(String(x.note).slice(0, 20))}` : ""}<small>${+x.d.slice(5, 7)}/${+x.d.slice(8, 10)}</small></span><b class="num">${fmt(x.amt)}</b><span class="ms-d"></span></div>`).join("")}
      ${S.maxDay >= 0 ? `<div class="cap" style="margin:8px 0 0;text-align:left">花最多的一天是 ${S.m}/${S.maxDay + 1}（星期${WD[new Date(Date.UTC(S.y, S.m - 1, S.maxDay + 1)).getUTCDay()]}），${fmt(S.day[S.maxDay])} 元</div>` : ""}</div>`;
    if (!S.n) h += `<div class="empty"><div class="big">📊</div><b>這個月沒有記帳</b><p>記了帳，這裡就會有總結。</p></div>`;
    else h += `<button class="btn block press" data-mscopy style="margin-top:14px">複製這份總結</button>`;

    const text = [`📊 ${S.y} 年 ${S.m} 月花費總結${isCur ? `（到 ${S.passed} 號）` : ""}`, `總共 ${fmt(S.tot)} 元・${S.n} 筆・平均每天 ${fmt(S.avg)} 元`,
      ...lines.map(t => "・" + t), "", "花最多的分類：", ...S.cats.slice(0, 5).map(([c, v]) => `${catEmoji(c)} ${catName(c)} ${fmt(v)} 元（${Math.round(v / S.tot * 100)}%）`)].join("\n");
    return {h, text, S};
  }

  async function copy(t) {
    let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { /* 改用舊方法 */ }
    if (!ok && L().copyText) { try { ok = await L().copyText(t); } catch (e) { ok = false; } }
    if (!ok) {
      const ta = document.createElement("textarea"); ta.value = t; ta.style.cssText = "position:fixed;opacity:0;top:0"; document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove();
    }
    UI.toast(ok ? "總結已複製" : "沒辦法自動複製");
  }
  function open(ym) {
    const r = summary(ym);
    const sh = UI.sheet(`${r.S.m} 月花費總結`, r.h);
    const b = $("[data-mscopy]", sh); if (b) b.onclick = () => copy(r.text);
  }

  // 記帳頁：預算卡下面放入口
  const lc = N.ledgerCharts;
  N.ledgerCharts = (all, ym, n, budget) => {
    const cur = n.iso.slice(0, 7), pv = prevYm(cur);
    const has = k => all.some(x => x && typeof x.d === "string" && x.d.startsWith(k));
    let h = "";
    if (ym === cur && n.d <= 7 && has(pv)) h += `<button class="card ms-entry press" data-msum="${pv}"><span class="ms-ic">📊</span><span class="w"><b>${monOf(pv)} 月花費總結出來了</b><span>花了多少、跟之前比、花最多的分類</span></span><span class="ms-chev">›</span></button>`;
    if (has(ym)) h += `<button class="card ms-entry press" data-msum="${ym}"><span class="ms-ic">🧾</span><span class="w"><b>${monOf(ym)} 月總結</b><span>${ym === cur ? "到今天為止" : "整個月"}的重點整理</span></span><span class="ms-chev">›</span></button>`;
    return h + lc(all, ym, n, budget);
  };
  const bl = N.bindLedger;
  N.bindLedger = (body, redraw) => {
    if (bl) bl(body, redraw);
    $$("[data-msum]", body).forEach(b => b.onclick = () => open(b.dataset.msum));
  };
  N.monthSummary = {open, summary, stats};
})();
