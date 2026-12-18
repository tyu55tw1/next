/* 一週餐桌 1.4：
   第 16 項 實際花費對比預算：每次買完菜記一筆，跟這週的預算、菜單估計比。過去幾週也看得到。
   第 17 項 一週營養總覽：把菜單上每餐的熱量、蛋白質、碳水、脂肪加起來，看每天和整週（一個人的份量）。
   第 27 項 便當模式：週日到週四的晚餐多煮幾份，隔天帶去上班當午餐；份量、花費、購物清單都會一起算。
   資料都存在 S（這支手機的 localStorage），清除所有資料時會一起清掉。
   這個檔案在 app.js 前面載入，只放函式；app.js 裡用 typeof 檢查後才呼叫。 */

/* ---------- 共用 ---------- */
function wkKey(d) {   // 這週一的日期，當作這週的名字
  const x = d ? new Date(d) : new Date();
  x.setHours(12, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x.toLocaleDateString("sv-SE");
}
function wkLabel(k) { const [, m, d] = k.split("-"); return `${+m}/${+d} 那週`; }
function wkSpend() {
  if (!S.spend || typeof S.spend !== "object") S.spend = {};
  return S.spend;
}
function wkWeek(k) {
  const all = wkSpend(), key = k || wkKey();
  if (!all[key]) all[key] = {b: S.prefs.budget, items: []};
  return all[key];
}
function wkSum(w) { return (w && w.items || []).reduce((a, i) => a + (+i.a || 0), 0); }

/* ---------- 便當模式 ---------- */
function wkBento() { if (!S.bento || typeof S.bento !== "object") S.bento = {on: false, n: 1}; return S.bento; }
function wkHasLunch(day) { return !!(S.plan && S.plan.slots && S.plan.slots.some(x => x.day === day && x.meal === "L")); }
// 這一餐要多煮幾份帶便當（只算晚餐、隔天是週一到週五、隔天沒有排午餐、菜適合放便當）
function wkBentoExtra(s) {
  const b = S.bento;
  if (!b || !b.on || !s || s.meal !== "D") return 0;
  const next = (s.day + 1) % 7;
  if (next > 4 || wkHasLunch(next)) return 0;
  const r = recipe(s.rid);
  if (!r || !String(r.meals || "").includes("B")) return 0;
  return Math.max(1, Math.min(6, +b.n || 1));
}
function wkBentoStats() {
  const out = {days: 0, packed: 0, skip: [], cost: 0};
  if (!S.plan || !S.plan.slots) return out;
  S.plan.slots.forEach(s => {
    if (s.meal !== "D") return;
    const next = (s.day + 1) % 7;
    if (next > 4 || wkHasLunch(next)) return;
    out.days++;
    const x = wkBentoExtra(s), r = recipe(s.rid);
    if (x) { out.packed++; out.cost += (r ? r.cost : 0) * x; }
    else if (r) out.skip.push(DAY_SHORT[next]);
  });
  return out;
}
// 便當模式開著、而且平日沒排午餐時，排晚餐優先挑適合帶便當的菜
function wkBentoPrefer(prefs) { return !!(S.bento && S.bento.on) && !whenOf(prefs.when).meals.includes("L"); }
function wkBentoNote(s) {
  const x = wkBentoExtra(s);
  if (x) return `・🍱 多煮 ${x} 份帶星期${DAY_SHORT[(s.day + 1) % 7]}`;
  const b = S.bento;
  if (b && b.on && s.meal === "D" && (s.day + 1) % 7 <= 4 && !wkHasLunch((s.day + 1) % 7)) return "・🍱 這道不適合帶便當";
  return "";
}
function wkBentoTip(s, r) {
  const x = wkBentoExtra(s);
  if (!x) return "";
  return `<section class="card bentotip"><h3>🍱 便當：多煮 ${x} 份</h3>
    <p class="sub">上面的食材已經算進便當的份量。煮好先把便當盛出來，放涼後蓋好冰冷藏，星期${DAY_SHORT[(s.day + 1) % 7]}早上帶出門，吃之前微波到整個熱透。</p></section>`;
}

/* ---------- 菜單頁的卡片 ---------- */
function wkCards() {
  if (!S.plan || S.plan.empty) return "";
  const p = S.prefs, w = wkWeek(), spent = wkSum(w), est = planCost(S.plan);
  const pct = Math.min(100, spent / Math.max(1, p.budget) * 100), over = spent > p.budget;
  const nt = wkNutri(), b = wkBento(), bs = wkBentoStats();
  const bentoSub = !bs.days ? "你的菜單隔天都已經排了午餐，用不到" :
    b.on ? `${bs.packed} 天有便當${bs.skip.length ? `・星期${bs.skip.join("、")}的菜不適合帶` : ""}・多花 ${money(bs.cost)}` :
    "晚餐多煮一份，隔天帶去上班";
  return `<div class="summary wkrow">
      <div class="card sumc press" role="button" tabindex="0" data-act="wk-spend"><span class="sub">這週實際花了</span><b class="mid ${over ? "bad" : ""}">${money(spent)}</b>
        <span class="sub">${w.items.length ? `預算剩 ${money(p.budget - spent)}${over ? "（超過了）" : ""}` : "買完菜記一筆 ›"}</span><div class="bar ${over ? "bad" : ""}"><i style="width:${pct}%"></i></div></div>
      <div class="card sumc press" role="button" tabindex="0" data-act="wk-nutri"><span class="sub">營養總覽</span><b class="mid">${nt.n ? Math.round(nt.avg[0]).toLocaleString("en-US") : "–"}</b><span class="sub">每人每天大卡 ›</span></div>
    </div>
    <div class="card bentorow"><span class="fe">🍱</span><span class="grow"><b>便當模式</b><small class="sub">${bentoSub}</small></span>
      ${bs.days ? `<button class="switch press ${b.on ? "on" : ""}" data-act="wk-bento" aria-label="便當模式" role="switch" aria-checked="${b.on}"><i></i></button>` : ""}</div>
    ${b.on && bs.days ? `<div class="card bentorow"><span class="grow"><b>每天帶幾個便當</b><small class="sub">晚餐多煮這麼多份</small></span>
      <div class="stepper sm"><button class="round press" data-act="wk-bn" data-v="-1" ${b.n <= 1 ? "disabled" : ""}>−</button><b>${b.n}</b><button class="round press on" data-act="wk-bn" data-v="1" ${b.n >= 6 ? "disabled" : ""}>＋</button></div></div>` : ""}
    ${b.on && bs.skip.length ? `<p class="warn">星期${bs.skip.join("、")}要帶的便當，前一晚的菜不適合放便當。按「🔄 重排」會改挑適合帶便當的菜（鎖住的不會換）。</p>` : ""}
    ${b.on && bs.days && est > p.budget ? `<p class="warn">加上便當，菜單估計要 ${money(est)}，超過預算 ${money(est - p.budget)}。按「🔄 重排」會挑便宜一點的菜。</p>` : ""}`;
}

/* ---------- 實際花費 ---------- */
function wkSpendHTML() {
  const p = S.prefs, k = wkKey(), w = wkWeek(k), spent = wkSum(w), est = S.plan ? planCost(S.plan) : 0;
  const over = spent > w.b;
  const past = Object.keys(wkSpend()).filter(x => x !== k && wkSum(S.spend[x]) > 0).sort().reverse().slice(0, 8);
  const maxv = Math.max(1, ...past.map(x => Math.max(wkSum(S.spend[x]), S.spend[x].b || 0)));
  const items = w.items.slice().sort((a, b) => (b.t || 0) - (a.t || 0));
  return topbar("實際花費") + `<main class="pad">
    <section class="card"><span class="sub">這週（${wkLabel(k).replace(" 那週", " 起")}）實際花了</span>
      <b class="huge ${over ? "bad" : ""}">${money(spent)}</b>
      <div class="cmp">
        <div><small class="sub">預算</small><b>${money(w.b)}</b></div>
        <div><small class="sub">菜單估計</small><b>${est ? money(est) : "–"}</b></div>
        <div><small class="sub">${over ? "超過" : "還剩"}</small><b class="${over ? "bad" : "good"}">${money(Math.abs(w.b - spent))}</b></div>
      </div>
      <div class="bar ${over ? "bad" : ""}"><i style="width:${Math.min(100, spent / Math.max(1, w.b) * 100)}%"></i></div>
      ${est && spent ? `<p class="sub">${spent > est ? `比菜單估計多花 ${money(spent - est)}，估計是超市的粗估價，可能偏低。` : `比菜單估計少 ${money(est - spent)}。`}</p>` : ""}
    </section>
    <section class="card"><h3>記一筆</h3>
      <div class="frow"><input type="number" id="wk-a" inputmode="numeric" min="1" max="99999" placeholder="金額（元）"><input type="text" id="wk-n" maxlength="20" placeholder="在哪買（可不填）"></div>
      <button class="btn press" data-act="wk-add">記下來</button>
      <p class="sub" id="wk-msg">看收據上的總額就好，算進這週。</p></section>
    ${items.length ? `<section class="card"><h3>這週的紀錄</h3><ul class="wklist">${items.map(i => `<li><span>${esc(i.n || "買菜")}<small class="sub">${i.t ? new Date(i.t).toLocaleDateString("zh-TW", {month: "numeric", day: "numeric", weekday: "short"}) : ""}</small></span><b>${money(i.a)}</b><button class="x press" data-act="wk-del" data-v="${esc(i.id)}" aria-label="刪除">✕</button></li>`).join("")}</ul></section>` : ""}
    ${past.length ? `<section class="card"><h3>前幾週</h3>${past.map(x => { const s = wkSum(S.spend[x]), b = S.spend[x].b || p.budget; return `<div class="wkpast"><span>${wkLabel(x)}</span>
        <div class="wkbars"><div class="bar ${s > b ? "bad" : ""}"><i style="width:${s / maxv * 100}%"></i></div></div><b class="${s > b ? "bad" : ""}">${money(s)}</b><small class="sub">/ ${money(b)}</small></div>`; }).join("")}</section>` : ""}
    <p class="sub center">預算以當週記第一筆時的預算為準。</p></main>`;
}
function wkAdd() {
  const a = Math.round(+document.getElementById("wk-a").value || 0), n = document.getElementById("wk-n").value.trim().slice(0, 20);
  const msg = document.getElementById("wk-msg");
  if (!(a > 0) || a > 99999) { if (msg) msg.textContent = "請輸入 1 到 99,999 元的金額。"; return; }
  const w = wkWeek();
  if (!w.items.length) w.b = S.prefs.budget;
  w.items.push({id: "s" + Date.now().toString(36), a, n, t: Date.now()});
  const keys = Object.keys(S.spend).sort();   // 只留最近 26 週
  while (keys.length > 26) delete S.spend[keys.shift()];
  save(); render();
}
// 購物清單頁：買完直接記
function wkShopSpend() {
  const w = wkWeek(), s = wkSum(w);
  return `<button class="card fridgebar press" data-act="wk-spend"><span class="fe">🧾</span><span><b>買完了？記下實際花了多少</b><small class="sub">這週記了 ${money(s)}・預算 ${money(S.prefs.budget)}</small></span><span class="chev">›</span></button>`;
}

/* ---------- 營養總覽 ---------- */
function wkNutri() {
  const days = {}, miss = new Set();
  let n = 0;
  if (S.plan && S.plan.slots) S.plan.slots.forEach(s => {
    const r = recipe(s.rid); if (!r) return;
    const d = days[s.day] || (days[s.day] = {v: [0, 0, 0, 0], meals: []});
    d.meals.push(MEAL_NAME[s.meal]);
    if (!Array.isArray(r.nut) || !r.nut.some(x => +x > 0)) { miss.add(r.name); return; }
    r.nut.forEach((x, i) => { d.v[i] += +x || 0; });
    n++;
  });
  const ks = Object.keys(days).map(Number).sort((a, b) => a - b);
  const tot = [0, 0, 0, 0]; ks.forEach(k => days[k].v.forEach((x, i) => { tot[i] += x; }));
  const avg = tot.map(x => ks.length ? x / ks.length : 0);
  return {days, ks, tot, avg, n, miss: [...miss]};
}
function wkNutriHTML() {
  const N = wkNutri(), p = S.prefs;
  if (!N.ks.length) return topbar("營養總覽") + `<main class="pad"><p class="sub">還沒有菜單。</p></main>`;
  const kc = N.tot[1] * 4 + N.tot[2] * 4 + N.tot[3] * 9 || 1;
  const pc = [N.tot[1] * 4 / kc, N.tot[2] * 4 / kc, N.tot[3] * 9 / kc].map(x => Math.round(x * 100));
  const maxk = Math.max(1, ...N.ks.map(k => N.days[k].v[0]));
  const meals = mealsOf(p).map(m => MEAL_NAME[m]).join("、");
  return topbar("營養總覽") + `<main class="pad">
    <p class="sub">只算菜單上排的${esc(meals)}，一個人的份量${p.people > 1 ? `（${p.people} 人一起吃，每個人都一樣）` : ""}。數字是每道菜的粗估，參考就好。</p>
    <section class="card"><span class="sub">平均每天（有排菜的 ${N.ks.length} 天）</span>
      <div class="cmp four">
        <div><small class="sub">大卡</small><b>${Math.round(N.avg[0]).toLocaleString("en-US")}</b></div>
        <div><small class="sub">蛋白質</small><b>${Math.round(N.avg[1])} g</b></div>
        <div><small class="sub">碳水</small><b>${Math.round(N.avg[2])} g</b></div>
        <div><small class="sub">脂肪</small><b>${Math.round(N.avg[3])} g</b></div>
      </div>
      <div class="macro" aria-label="熱量來源"><i class="p" style="width:${pc[0]}%"></i><i class="c" style="width:${pc[1]}%"></i><i class="f" style="width:${pc[2]}%"></i></div>
      <p class="sub macrokey"><span class="k p"></span>蛋白質 ${pc[0]}%　<span class="k c"></span>碳水 ${pc[1]}%　<span class="k f"></span>脂肪 ${pc[2]}%（熱量來源）</p>
    </section>
    <section class="card"><h3>每一天</h3>${N.ks.map(k => { const v = N.days[k].v; return `<div class="nday"><b class="dn">${DAY_SHORT[k]}</b>
        <div class="grow"><div class="bar"><i style="width:${v[0] / maxk * 100}%"></i></div><small class="sub">${N.days[k].meals.join("＋")}・蛋白質 ${Math.round(v[1])}g・碳水 ${Math.round(v[2])}g・脂肪 ${Math.round(v[3])}g</small></div>
        <b class="kc">${Math.round(v[0]).toLocaleString("en-US")}<small class="sub"> 大卡</small></b></div>`; }).join("")}</section>
    <section class="card"><h3>整週合計（一個人）</h3><p class="sub">${Math.round(N.tot[0]).toLocaleString("en-US")} 大卡・蛋白質 ${Math.round(N.tot[1])}g・碳水 ${Math.round(N.tot[2])}g・脂肪 ${Math.round(N.tot[3])}g</p></section>
    ${N.miss.length ? `<p class="sub">「${esc(N.miss.slice(0, 4).join("」「"))}」${N.miss.length > 4 ? ` 等 ${N.miss.length} 道` : ""}沒有營養資料（多半是自己加的食譜），沒算進來。</p>` : ""}
    </main>`;
}

/* ---------- 畫面和按鈕 ---------- */
function wkRender(v, app) {
  if (v.name === "wk-spend") app.innerHTML = wkSpendHTML();
  else if (v.name === "wk-nutri") app.innerHTML = wkNutriHTML();
}
document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]"); if (!el || el.disabled) return;
  const a = el.dataset.act;
  if (!a.startsWith("wk-")) return;
  switch (a) {
    case "wk-spend": go({name: "wk-spend"}); break;
    case "wk-nutri": go({name: "wk-nutri"}); break;
    case "wk-add": wkAdd(); break;
    case "wk-del": { const w = wkWeek(); w.items = w.items.filter(i => i.id !== el.dataset.v); save(); render(); break; }
    case "wk-bento": { const b = wkBento(); b.on = !b.on; save(); render(); break; }
    case "wk-bn": { const b = wkBento(); b.n = Math.max(1, Math.min(6, (+b.n || 1) + +el.dataset.v)); save(); render(); break; }
  }
});
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target && (e.target.id === "wk-a" || e.target.id === "wk-n")) wkAdd();
});
