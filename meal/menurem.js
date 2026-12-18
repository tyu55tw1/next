// 每週提醒排菜單（第 15 項）：一般通知，不用精準鬧鐘，晚幾分鐘沒關係
(function () {
  const B = () => window.AndroidBridge;
  const WD = ["日", "一", "二", "三", "四", "五", "六"];
  const HM = ["08:00", "12:00", "18:00", "20:00", "21:00"];
  function st() {
    try { const s = B() && B().menuReminderState && JSON.parse(B().menuReminderState()); if (s) return s; } catch (e) {}
    return null;
  }
  window.menuRemHTML = function () {
    const s = st();
    if (!s) return "";
    const nf = s.notify !== false;
    const next = s.on && s.next ? new Date(s.next) : null;
    const nextTxt = next ? `下次提醒：${next.getMonth() + 1}/${next.getDate()}（${WD[next.getDay()]}）${s.hm}` : "";
    const sw = `<button class="switch press ${s.on ? "on" : ""}" data-act="mr-on" role="switch" aria-checked="${!!s.on}" aria-label="每週提醒排菜單"><i></i></button>`;
    const opts = s.on ? `<div class="ir col"><span class="mr-l">星期幾</span><div class="seg">${WD.map((w, i) => `<button class="press ${s.wd === i ? "on" : ""}" data-act="mr-wd" data-v="${i}">${w}</button>`).join("")}</div>
      <span class="mr-l">幾點</span><div class="chips">${HM.map(h => `<button class="chip press ${s.hm === h ? "on" : ""}" data-act="mr-hm" data-v="${h}">${h}</button>`).join("")}</div>
      ${nextTxt ? `<span class="mr-l">${nextTxt}</span>` : ""}
      ${nf ? "" : `<span class="mr-l">通知目前被關掉了，提醒不會出現。</span><div class="acts"><button class="btn sec press" data-act="mr-ask">打開通知</button></div>`}</div>` : "";
    const row = `<div class="ir"><span class="ii c-red">${window.IOS ? IOS.ic("bell") : "🔔"}</span><span class="it"><b>每週提醒排菜單</b></span>${sw}</div>`;
    return window.IOS ? IOS.group("提醒", row + opts, "每週固定一天跳通知提醒你排下週的菜，可能晚幾分鐘。")
      : `<section class="card">${row}${opts}</section>`;
  };
  function set(ch) {
    const s = st(); if (!s) return;
    const n = Object.assign({on: false, wd: 0, hm: "20:00"}, s, ch);
    B().menuReminder(!!n.on, n.wd, n.hm);
    if (ch.on && !s.on && s.notify === false && B().askNotify) B().askNotify();
    if (typeof render === "function") render();
  }
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-act]"); if (!el) return;
    const a = el.dataset.act; if (!a.startsWith("mr-")) return;
    const s = st() || {};
    if (a === "mr-on") set({on: !s.on});
    else if (a === "mr-wd") set({wd: +el.dataset.v});
    else if (a === "mr-hm") set({hm: el.dataset.v});
    else if (a === "mr-ask") B().askNotify && B().askNotify();
  });
  // 點通知打開「這週菜單」
  window.appOpen = function (p) {
    if (p !== "plan" || typeof go !== "function") return;
    if (S && S.plan) { if (view.name !== "plan") go({name: "plan"}); }
  };
  window.appResume = function () { if (view && view.name === "settings") render(); };
  try { const p = B() && B().takeOpen && B().takeOpen(); if (p) window.appOpen(p); } catch (e) {}
})();
