// 一週餐桌 v1.3（加了「冰箱剩的食材」：菜單優先用掉；購物清單可以分享給家人）
// v1.2（加了早餐：問卷可以勾「也排早餐」，內建 35 道台式早餐；菜單畫面多一個「重新回答問題」）
// v1.1 加了「我的食譜」：自己新增的菜存在手機裡，排菜單時一起挑
// 問幾個問題（什麼時候吃、幾個人、預算、過敏、電器）→ 從內建食譜排出一週菜單 → 每道有份數、食材、步驟、購物清單。
// AI（選用）：用使用者自己的 Gemini 免費金鑰，只存在手機上；在 App 裡走原生連線（避開 CORS），429 會倒數。

const VERSION = "1.7";
const STORE = "mt_v1", KEY_STORE = "mt_key";
const DAYS = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
const DAY_SHORT = ["一", "二", "三", "四", "五", "六", "日"];
const MEAL_NAME = {M: "早餐", L: "午餐", D: "晚餐"};
const MEAL_ORDER = ["M", "L", "D"];
// 早餐比較便宜：預算用 0.6 份計（建議一份約 45 元，午晚餐約 75 元）
const MEAL_W = {M: 0.6, L: 1, D: 1};
const WHEN = [
  {id: "workday", emoji: "💼", name: "工作日", sub: "週一到週五的午餐和晚餐", days: [0, 1, 2, 3, 4], meals: ["L", "D"]},
  {id: "lunchbox", emoji: "🍱", name: "帶去上班的午餐", sub: "週一到週五的便當", days: [0, 1, 2, 3, 4], meals: ["L"]},
  {id: "dinner", emoji: "🌙", name: "只吃晚餐", sub: "每天晚餐", days: [0, 1, 2, 3, 4, 5, 6], meals: ["D"]},
  {id: "all", emoji: "🗓️", name: "全部", sub: "每天午餐和晚餐", days: [0, 1, 2, 3, 4, 5, 6], meals: ["L", "D"]},
];
// 工廠改（12/19）：3.5 Flash 實測 10～14 秒，Lite 不到 1 秒 → 先用 Lite
const AI_MODELS = ["gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash-lite"];
const AI_THINK = {"gemini-3.1-flash-lite": {thinkingLevel: "minimal"}};
const AI_PER_DAY = 20;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const money = n => "NT$" + Math.round(n).toLocaleString("en-US");
const r50 = n => Math.max(50, Math.round(n / 50) * 50);
const today = () => new Date().toLocaleDateString("sv-SE");

// ---------- 食譜 ----------
function parseRecipe(r) {
  if (r._p) return r;
  r.ingredients = (r.ing || []).map(s => {
    const [n, q, u, c, p] = s.split("|");
    return {n, q: q === "少許" ? null : +q, u: q === "少許" ? "少許" : (u || ""), c: +c || 0, p: p === "p"};
  });
  // 「少許」寫在數量欄：q=null
  r.ingredients.forEach(i => { if (Number.isNaN(i.q)) { i.q = null; i.u = "少許"; } });
  r.cost = r.ingredients.reduce((s, i) => s + i.c, 0);
  r.needGroups = (r.needs || "").split("+").filter(Boolean).map(g => g.split("|"));
  r.allergenList = (r.allergens || "").split(",").filter(Boolean);
  r._p = true;
  return r;
}
RECIPES.forEach(parseRecipe);
const BY_ID = Object.fromEntries(RECIPES.map(r => [r.id, r]));
const recipe = id => BY_ID[id] || MINE[id] || S.ai.recipes[id] || null;
// 我的食譜：S.mine 存使用者打的原始內容（食材是「整份」的量和價錢），這裡換算成一人份
let MINE = {};
function mineToRecipe(m) {
  const base = Math.max(1, +m.base || 1);
  return parseRecipe({
    id: m.id, source: "mine", name: m.name, emoji: m.emoji || "🍽️", color: "#c58b4e",
    meals: (m.meals || "D") + (m.bento ? "B" : ""), tags: ["我的食譜"],
    needs: (m.appliances || []).join("+"), allergens: (m.allergens || []).join(","),
    min: Math.max(1, +m.min || 30), nut: null,
    ing: (m.ing || []).filter(i => i.n && i.n.trim()).map(i => [i.n.trim().replace(/\|/g, "／"),
      i.q === "" || i.q == null || isNaN(+i.q) || +i.q <= 0 ? "少許" : +i.q / base, (i.u || "").replace(/\|/g, "／"),
      (+i.price || 0) / base, i.p ? "p" : ""].join("|")),
    steps: String(m.steps || "").split("\n").map(x => x.trim()).filter(Boolean),
  });
}
function rebuildMine() { MINE = {}; for (const m of Object.values(S.mine || {})) MINE[m.id] = mineToRecipe(m); }

function fits(r, prefs, meal) {
  if (!r.meals.includes(meal)) return false;
  if (!r.needGroups.every(g => g.some(a => prefs.appliances.includes(a)))) return false;
  if (r.allergenList.some(a => prefs.allergies.includes(a))) return false;
  return true;
}
// ---------- 冰箱剩的食材 ----------
// 食材名稱互相包含就算用得到（「高麗菜」對「高麗菜」、「雞蛋」對「蛋」）
function fridgeHit(name) {
  return (S.fridge || []).find(f => name.includes(f) || (name.length >= 2 && f.includes(name))) || null;
}
function fridgeUses(r) {
  if (!r || !S.fridge || !S.fridge.length) return [];
  return [...new Set(r.ingredients.filter(i => !i.p).map(i => fridgeHit(i.n)).filter(Boolean))];
}
function pool(prefs, meal) {
  const all = RECIPES.concat(Object.values(MINE));
  let list = all.filter(r => fits(r, prefs, meal));
  // 這一餐沒有能做的（例如午餐全被忌口擋掉）→ 借另一餐的菜
  // 早餐不借午晚餐的菜（沒有能做的早餐就不排）
  if (!list.length && meal !== "M") list = all.filter(r => fits(r, prefs, meal === "L" ? "D" : "L"));
  if (prefs.when === "lunchbox" && meal === "L") {   // 帶便當：優先挑適合放便當的
    const b = list.filter(r => r.meals.includes("B"));
    if (b.length >= 3) list = b.concat(list.filter(r => r.source === "mine" && !b.includes(r)));
  }
  if (meal === "D" && typeof wkBentoPrefer === "function" && wkBentoPrefer(prefs)) {   // 便當模式：晚餐優先挑適合帶便當的
    const b = list.filter(r => r.meals.includes("B"));
    if (b.length >= 3) list = b.concat(list.filter(r => r.source === "mine" && !b.includes(r)));
  }
  return list;
}

// ---------- 狀態 ----------
const DEFAULT = () => ({
  prefs: {when: "dinner", people: 1, budget: 600, budgetTouched: false, allergies: [], appliances: [], breakfast: false},
  plan: null, shop: {}, fridge: [], ai: {recipes: {}, day: "", count: 0}, theme: "auto", quizDone: false, mine: {},
});
let S;
try { S = Object.assign(DEFAULT(), JSON.parse(localStorage.getItem(STORE) || "{}")); } catch (e) { S = DEFAULT(); }
S.prefs = Object.assign(DEFAULT().prefs, S.prefs);   // v1.1 的資料沒有 breakfast，補上預設值
const save = () => localStorage.setItem(STORE, JSON.stringify(S));
rebuildMine();
const getKey = () => localStorage.getItem(KEY_STORE) || "";

const whenOf = id => WHEN.find(w => w.id === id) || WHEN[2];
const mealsOf = prefs => MEAL_ORDER.filter(m => m === "M" ? !!prefs.breakfast : whenOf(prefs.when).meals.includes(m));
function slotDefs(prefs) {
  const w = whenOf(prefs.when), ms = mealsOf(prefs), out = [];
  w.days.forEach(d => ms.forEach(m => out.push({day: d, meal: m})));
  return out;
}
const totalServings = prefs => slotDefs(prefs).length * prefs.people;
// 「加權份數」：早餐算 0.6 份，用來算建議預算和每餐的目標價
const weightedServings = prefs => slotDefs(prefs).reduce((a, d) => a + MEAL_W[d.meal], 0) * prefs.people;
const targetFor = (prefs, meal) => prefs.budget * MEAL_W[meal] / Math.max(0.1, weightedServings(prefs));
const suggestBudget = prefs => r50(weightedServings(prefs) * 75);
const budgetRange = prefs => ({min: r50(weightedServings(prefs) * 35), max: r50(weightedServings(prefs) * 220)});

// ---------- 排菜單 ----------
// 實際要煮的份數（便當模式會多煮，見 week.js）
const cookServ = s => s.servings + (typeof wkBentoExtra === "function" ? wkBentoExtra(s) : 0);
function slotCost(s) { const r = recipe(s.rid); return r ? r.cost * cookServ(s) : 0; }
function planCost(plan) { return plan ? plan.slots.reduce((a, s) => a + slotCost(s), 0) : 0; }

function buildPlan(prefs, old) {
  const defs = slotDefs(prefs);
  const keep = {};
  // 鎖住的菜：還符合新的電器、忌口才留（重新回答問題之後也一樣）
  if (old) old.slots.forEach(s => { const r = recipe(s.rid); if (s.locked && r && fits(r, prefs, s.meal)) keep[s.day + s.meal] = s; });
  const slots = defs.map(d => keep[d.day + d.meal] ? {...keep[d.day + d.meal]} :
    {day: d.day, meal: d.meal, rid: null, servings: prefs.people, locked: false, done: false, rating: 0});
  const used = new Set(slots.filter(s => s.rid).map(s => s.rid));
  const pools = {M: pool(prefs, "M"), L: pool(prefs, "L"), D: pool(prefs, "D")};
  if (!defs.some(d => pools[d.meal].length)) return {slots: [], empty: true};

  const sameDay = (s, rid) => slots.some(o => o !== s && o.day === s.day && o.rid === rid);
  for (const s of slots) {
    if (s.rid) continue;
    const p = pools[s.meal], target = targetFor(prefs, s.meal);
    if (!p.length) continue;
    let cand = p.filter(r => !used.has(r.id) && !sameDay(s, r.id));
    if (!cand.length) cand = p.filter(r => !sameDay(s, r.id));
    if (!cand.length) cand = p;
    // 便宜的機會大一點，但也會有幾道比較豐盛的
    // 自己加的食譜機會多一倍
    // 用得到冰箱剩的食材：每用到一樣機會多 2.5 倍（最多算 3 樣）
    const w = cand.map(r => (r.cost <= target * 1.1 ? 4 : r.cost <= target * 1.6 ? 1.5 : 0.5) * (r.source === "mine" ? 2 : 1) *
      (1 + 2.5 * Math.min(3, fridgeUses(r).length)));
    let x = Math.random() * w.reduce((a, b) => a + b, 0), pick = cand[cand.length - 1];
    for (let i = 0; i < cand.length; i++) { x -= w[i]; if (x <= 0) { pick = cand[i]; break; } }
    s.rid = pick.id; used.add(pick.id);
  }
  // 沒有能做的早餐（例如只有果汁機又不吃麩質）→ 那幾格就不排
  for (let i = slots.length - 1; i >= 0; i--) if (!slots[i].rid) slots.splice(i, 1);
  // 用了幾次
  const uses = () => { const c = {}; slots.forEach(s => { if (s.rid) c[s.rid] = (c[s.rid] || 0) + 1; }); return c; };
  let total = slots.reduce((a, s) => a + slotCost(s), 0);
  // 超出預算：把沒鎖的換成更便宜的，省最多的先換；但同一道菜用越多次越不想再選它
  for (let guard = 0; guard < 200 && total > prefs.budget; guard++) {
    const cnt = uses();
    let best = null;
    for (const s of slots) {
      if (s.locked || !s.rid) continue;
      const cur = recipe(s.rid);
      for (const alt of pools[s.meal]) {
        if (alt.cost >= cur.cost || sameDay(s, alt.id)) continue;
        const save = (cur.cost - alt.cost) * s.servings;
        const score = save - (cnt[alt.id] || 0) * 6 * s.servings - (fridgeUses(cur).length - fridgeUses(alt).length) * 8 * s.servings;
        if (!best || score > best.score) best = {s, alt, save, score};
      }
    }
    if (!best) break;
    best.s.rid = best.alt.id; total -= best.save;
  }
  // 重複太多：在不超出預算的前提下，把重複的換成還沒用過的菜
  for (let pass = 0; pass < 2; pass++) {
    for (const s of slots) {
      const cnt = uses();
      if (s.locked || !s.rid || cnt[s.rid] < 2) continue;
      const cur = recipe(s.rid);
      const room = prefs.budget - total;
      const alt = pools[s.meal].filter(r => !cnt[r.id] && !sameDay(s, r.id) && (r.cost - cur.cost) * s.servings <= room && fridgeUses(r).length >= fridgeUses(cur).length)
        .sort((a, b) => Math.abs(a.cost - cur.cost) - Math.abs(b.cost - cur.cost))[0];
      if (!alt) continue;
      total += (alt.cost - cur.cost) * s.servings; s.rid = alt.id;
    }
  }
  // 同一道菜盡量不要連續兩天出現在同一餐
  for (const s of slots) {
    if (s.locked) continue;
    const prev = slots.find(o => o.meal === s.meal && o.day === s.day - 1);
    if (!prev || prev.rid !== s.rid) continue;
    const other = slots.find(o => o !== s && !o.locked && o.meal === s.meal && o.rid !== s.rid && Math.abs(o.day - s.day) > 1 &&
      !slots.some(x => x.meal === s.meal && Math.abs(x.day - o.day) === 1 && x.rid === s.rid) &&
      !slots.some(x => x.meal === s.meal && Math.abs(x.day - s.day) === 1 && x !== prev && x.rid === o.rid) &&
      o.servings === s.servings && !sameDay(o, s.rid) && !sameDay(s, o.rid));
    if (other) { const t = other.rid; other.rid = s.rid; s.rid = t; }
  }
  return {slots, created: Date.now(), over: total > prefs.budget, noBreakfast: !!prefs.breakfast && !slots.some(s => s.meal === "M")};
}

// ---------- 購物清單 ----------
function fmtQty(q, u) {
  if (q == null) return "少許";
  let v;
  if (u === "g" || u === "ml") v = q >= 200 ? Math.round(q / 10) * 10 : Math.round(q / 5) * 5 || q;
  else v = Math.round(q * 4) / 4;
  const frac = {0.25: "¼", 0.5: "½", 0.75: "¾"};
  const whole = Math.floor(v), f = +(v - whole).toFixed(2);
  const txt = (u === "g" || u === "ml") ? String(v) : (frac[f] ? (whole ? whole : "") + frac[f] : String(v));
  return txt + " " + u;
}
function shoppingList() {
  const m = new Map();
  if (!S.plan) return [];
  for (const s of S.plan.slots) {
    const r = recipe(s.rid); if (!r) continue;
    for (const i of r.ingredients) {
      const k = i.n + "|" + i.u;
      const e = m.get(k) || {n: i.n, u: i.u, q: 0, c: 0, p: i.p, f: !i.p && !!fridgeHit(i.n), from: new Set(), some: false};
      if (i.q == null) e.some = true; else e.q += i.q * cookServ(s);
      e.c += i.c * cookServ(s); e.from.add(r.name);
      m.set(k, e);
    }
  }
  return [...m.values()].sort((a, b) => a.p - b.p || a.n.localeCompare(b.n, "zh-Hant"));
}
function shopCount() {
  const l = shoppingList().filter(i => !i.p && !i.f);
  return {done: l.filter(i => S.shop[i.n + "|" + i.u]).length, total: l.length};
}

// ---------- 畫面 ----------
let view = {name: "quiz", step: 0}, stack = [];
function go(v, push = true) { if (push) stack.push(view); view = v; render(); window.scrollTo(0, 0); }
window.appBack = function () {   // Android 返回鍵：App 裡能退就退，退不了就交給系統
  if (aiBusy) return true;
  if (view.name === "quiz" && view.step > 0) { view = {name: "quiz", step: view.step - 1}; render(); return true; }
  if (stack.length) { view = stack.pop(); render(); return true; }
  return false;
};

function applyTheme() {
  document.documentElement.dataset.theme = S.theme;
  const dark = S.theme === "dark" || (S.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  try { window.AndroidBridge?.setDark?.(dark); } catch (e) { /* 瀏覽器測試時沒有 */ }
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);

function render() {
  const app = $("#app");
  if (view.name === "quiz") app.innerHTML = quizHTML();
  else if (view.name === "loading") app.innerHTML = loadingHTML();
  else if (view.name === "plan") app.innerHTML = planHTML();
  else if (view.name === "recipe") app.innerHTML = recipeHTML(view.i);
  else if (view.name === "shop") app.innerHTML = shopHTML();
  else if (view.name === "settings") app.innerHTML = settingsHTML();
  else if (view.name === "mine") app.innerHTML = mineListHTML();
  else if (view.name === "edit") app.innerHTML = editHTML();
  else if (view.name === "fridge") app.innerHTML = fridgeHTML();
  else if (typeof wkRender === "function") wkRender(view, app);
  if (view.name === "quiz" && view.step === 2) bindSlider();
  if (window.IOS && IOS.ltCheck) IOS.ltCheck(document);   // 換頁後大標題回到正常大小
}

// iOS 樣子：上面一條置中的小標題（往下捲才出現），內容最上面是大標題
const topbar = (title, back = true, right = "") =>
  `<header class="top nav">${back ? `<button class="icon press nback" data-act="back" aria-label="返回">‹</button>` : `<span class="icon ghost"></span>`}
   <h1>${title}</h1>${right || `<span class="icon ghost"></span>`}</header><h1 class="lt mlt">${title}</h1>`;
const CHEV = () => (window.IOS ? IOS.CHEV : "›");

// ---- 問卷 ----
const QUIZ_STEPS = 5;
function quizHTML() {
  const p = S.prefs, st = view.step;
  const prog = `<div class="prog"><i style="width:${((st + 1) / QUIZ_STEPS) * 100}%"></i></div>`;
  const head = `<header class="top">${st > 0 || S.plan ? `<button class="icon press" data-act="${st > 0 ? "qprev" : "back"}" aria-label="返回">‹</button>` : `<span class="icon ghost"></span>`}${prog}<span class="icon ghost"></span></header>`;
  let body = "", ok = true, extra = "";
  if (st === 0) {
    const w = whenOf(p.when);
    body = `<h2>你什麼時候在家吃飯？</h2><p class="sub">選一個最接近的，之後隨時可以改。</p>
      <div class="opts">${WHEN.map(o => `<button class="opt press ${p.when === o.id ? "on" : ""}" data-act="when" data-v="${o.id}">
        <span class="oe">${o.emoji}</span><span><b>${o.name}</b><small>${o.sub}</small></span><span class="ck">✓</span></button>`).join("")}</div>
      <button class="opt press bfast ${p.breakfast ? "on" : ""}" data-act="bfast"><span class="oe">☀️</span><span><b>也排早餐</b><small>同樣的日子多排一份早餐，像蛋餅、飯糰、燕麥</small></span><span class="ck">✓</span></button>
      <div class="week card">
        <div class="wrow"><span></span>${DAY_SHORT.map(d => `<span class="wd">${d}</span>`).join("")}</div>
        ${MEAL_ORDER.map(m => `<div class="wrow"><span class="wl">${MEAL_NAME[m]}</span>${DAY_SHORT.map((d, i) =>
          `<span class="dot ${w.days.includes(i) && mealsOf(p).includes(m) ? "on" : ""}"></span>`).join("")}</div>`).join("")}
        <p class="sub center">一週 ${slotDefs(p).length} 餐</p></div>`;
  } else if (st === 1) {
    body = `<h2>家裡有幾個人一起吃？</h2><p class="sub">我們會照人數調整份量和預算。</p>
      <div class="people"><div class="ptile">🍽️</div>
      <div class="stepper"><button class="round press" data-act="ppl" data-v="-1" ${p.people <= 1 ? "disabled" : ""}>−</button>
      <b class="big">${p.people}</b><button class="round press on" data-act="ppl" data-v="1" ${p.people >= 8 ? "disabled" : ""}>＋</button></div>
      <p class="sub center">${p.people} 人 × ${slotDefs(p).length} 餐 = 一週 ${totalServings(p)} 份</p></div>`;
  } else if (st === 2) {
    const rg = budgetRange(p), sug = suggestBudget(p);
    if (!p.budgetTouched) p.budget = sug;
    p.budget = Math.min(rg.max, Math.max(rg.min, p.budget));
    const pct = x => ((x - rg.min) / (rg.max - rg.min)) * 100;
    body = `<h2>你每週的伙食預算是多少？</h2><p class="sub">拉到你願意花在買菜的金額。</p>
      <div class="budget"><b class="huge" id="bval">${money(p.budget)}</b><span class="sub">每週・每份約 <span id="bper">${money(p.budget / totalServings(p))}</span></span>
      <input type="range" id="bslider" min="${rg.min}" max="${rg.max}" step="50" value="${p.budget}">
      <div class="sugmark" style="left:${pct(sug)}%">▲<small>建議 ${money(sug)}</small></div>
      <div class="rg"><span>${money(rg.min)}</span><span>${money(rg.max)}</span></div>
      <p class="warn" id="bwarn" ${p.budget < weightedServings(p) * 60 ? "" : "hidden"}>⚠️ 這個金額可能只排得出幾道最便宜的菜，會一直重複。</p></div>`;
  } else if (st === 3) {
    const none = !p.allergies.length;
    body = `<h2>有食物過敏或不吃的嗎？</h2><p class="sub">可以多選。過敏的話買之前還是要看包裝標示。</p>
      <div class="grid2"><button class="tile press ${none ? "on" : ""}" data-act="allergy" data-v="none"><span class="te">🚫</span>沒有</button>
      ${ALLERGENS.map(a => `<button class="tile press ${p.allergies.includes(a.id) ? "on" : ""}" data-act="allergy" data-v="${a.id}"><span class="te">${a.emoji}</span>${a.name}</button>`).join("")}</div>`;
  } else if (st === 4) {
    ok = p.appliances.length > 0;
    const n = new Set(mealsOf(p).filter(m => m !== "M").flatMap(m => pool(p, m))).size;
    const nb = p.breakfast ? pool(p, "M").length : 0;
    body = `<h2>你有哪些廚房電器？</h2><p class="sub">至少選一個，我們只挑做得出來的菜。</p>
      <div class="grid3">${APPLIANCES.map(a => `<button class="tile press ${p.appliances.includes(a.id) ? "on" : ""}" data-act="appl" data-v="${a.id}"><span class="te">${a.emoji}</span>${a.name}</button>`).join("")}</div>
      <button class="link press" data-act="applall">${p.appliances.length === APPLIANCES.length ? "全部取消" : "全部加入"}</button>
      ${ok ? `<p class="sub center">${n ? `有 ${n} 道食譜可以挑${p.breakfast ? (nb ? `，早餐 ${nb} 道` : "；早餐找不到能做的，會先不排") : ""}` : "⚠️ 用這些電器、又要避開你的忌口，找不到能做的菜。再多選一樣電器（例如爐檯或電鍋）。"}</p>` : ""}`;
    if (ok && !n) ok = false;
  }
  extra = `<footer class="bottom"><button class="btn press" data-act="qnext" ${ok ? "" : "disabled"}>${st === QUIZ_STEPS - 1 ? "排出我的菜單" : "繼續"}</button></footer>`;
  return head + `<main class="quiz">${body}</main>` + extra;
}
function bindSlider() {
  const sl = $("#bslider"); if (!sl) return;
  sl.oninput = () => {
    const p = S.prefs; p.budget = +sl.value; p.budgetTouched = true;
    $("#bval").textContent = money(p.budget);
    $("#bper").textContent = money(p.budget / totalServings(p));
    $("#bwarn").hidden = p.budget >= weightedServings(p) * 60;
    save();
  };
}

// ---- 載入 ----
function loadingHTML() {
  return `<main class="loading"><div class="spin">${["🥕", "🍳", "🐟", "🥬", "🍚"].map((e, i) => `<span style="animation-delay:${i * 0.15}s">${e}</span>`).join("")}</div>
    <h2>正在幫你排一週菜單…</h2><p class="sub">從 ${RECIPES.length + Object.keys(MINE).length} 道食譜裡挑你做得出來、又在預算內的。</p></main>`;
}
function startPlanning(keepLocked) {
  go({name: "loading"}, false);
  setTimeout(() => {
    S.plan = buildPlan(S.prefs, keepLocked ? S.plan : null);
    S.shop = {};
    S.quizDone = true; save();
    stack = [];
    go({name: "plan"}, false);
  }, 1100);
}

// ---- 菜單 ----
function tagHTML(r, s) {
  return `<span class="tag">${MEAL_NAME[s.meal]}</span>${(r.tags || []).slice(0, 1).map(t => `<span class="tag soft">${esc(t)}</span>`).join("")}${r.source === "ai" ? `<span class="tag ai">✨ AI</span>` : ""}`;
}
function planHTML() {
  const p = S.prefs, pl = S.plan;
  const gear = `<button class="icon press ngear" data-act="settings" aria-label="設定">${window.IOS ? IOS.ic("gear") : "⚙️"}</button>`;
  if (!pl || pl.empty) return topbar("一週餐桌", false, gear) +
    `<main class="pad"><div class="card center"><p>😢 找不到符合條件的食譜。</p><p class="sub">試試多選一些電器，或少勾幾個過敏項目。</p>
     <button class="btn press" data-act="requiz">重新回答問題</button></div></main>`;
  const cost = planCost(pl), sc = shopCount(), pct = Math.min(100, cost / p.budget * 100);
  const over = cost > p.budget;
  const days = [...new Set(pl.slots.map(s => s.day))];
  return topbar("你的一週菜單", false, gear) + `<main class="pad">
    <div class="summary">
      <div class="card sumc"><span class="sub">預計花費</span><b class="mid ${over ? "bad" : ""}">≈ ${money(cost)}</b>
        <span class="sub">預算 ${money(p.budget)}</span><div class="bar ${over ? "bad" : ""}"><i style="width:${pct}%"></i></div></div>
      <button class="card sumc press" data-act="shop"><span class="sub">購物清單</span><b class="mid">${sc.done} / ${sc.total}</b><span class="sub">已買的項目 ›</span></button>
    </div>
    ${typeof wkCards === "function" ? wkCards() : ""}
    ${over ? `<p class="warn">⚠️ 用你選的電器和忌口，最省也要 ${money(cost)}，超過預算 ${money(cost - p.budget)}。可以調高預算或多選電器。</p>` : ""}
    ${!over && new Set(pl.slots.map(s => s.rid)).size < pl.slots.length / 2 ? `<p class="warn">預算比較緊，所以有幾道菜會重複。按「重新回答問題」調高預算，菜色會多一點。</p>` : ""}
    ${pl.noBreakfast ? `<p class="warn">用你選的電器和忌口找不到能做的早餐，所以這週先不排早餐。多選一樣電器就有了。</p>` : ""}
    <button class="card fridgebar press" data-act="fridge"><span class="fe">🧊</span><span><b>冰箱剩的食材</b><small class="sub">${S.fridge.length ? esc(S.fridge.slice(0, 6).join("、")) + (S.fridge.length > 6 ? " 等" : "") + "・排菜單會優先用" : "加進來，排菜單會優先用掉"}</small></span><span class="icon ghost-arrow">›</span></button>
    <div class="acts"><button class="btn sec press" data-act="requiz">📝 重新回答問題</button><button class="btn sec press" data-act="mine">📒 我的食譜（${Object.keys(S.mine).length}）</button></div>
    <p class="sub">${whenOf(p.when).name}${p.breakfast ? "＋早餐" : ""}・${p.people} 人・點 🔒 可以把喜歡的菜鎖住，重排時不會換掉。</p>
    <div class="days">${days.map(d => `<section class="day"><div class="isect"><h3>${DAYS[d]}</h3></div><div class="ig mlist">${pl.slots.map((s, i) => s.day !== d ? "" : mealCard(s, i)).join("")}</div></section>`).join("")}</div>
    </main>
    <footer class="bottom two"><button class="btn sec press" data-act="reroll">🔄 重排</button><button class="btn press" data-act="shop">🛒 購物清單</button></footer>`;
}
function mealCard(s, i) {
  const r = recipe(s.rid); if (!r) return "";
  return `<div class="meal ir press ${s.done ? "done" : ""}" data-act="open" data-i="${i}">
    <div class="thumb" style="--c:${esc(r.color || "#999")}">${esc(r.emoji || "🍽️")}</div>
    <div class="mi"><b>${esc(r.name)}</b><div class="tags">${tagHTML(r, s)}</div>
      <small class="sub">👤 ${s.servings}・${money(slotCost(s))}・${r.min >= 120 ? Math.round(r.min / 60) + " 小時" : r.min + " 分鐘"}${s.done ? "・✅ 做過了" : ""}${typeof wkBentoNote === "function" ? wkBentoNote(s) : ""}${(u => u.length ? "・🧊 用到 " + esc(u.join("、")) : "")(fridgeUses(r))}</small></div>
    <button class="icon lock press ${s.locked ? "on" : ""}" data-act="lock" data-i="${i}" aria-label="鎖住">${s.locked ? "🔒" : "🔓"}</button>${CHEV()}</div>`;
}

// ---- 食譜 ----
function recipeHTML(i) {
  const s = S.plan.slots[i], r = recipe(s.rid);
  if (!r) return topbar("食譜") + `<main class="pad"><p>找不到這道菜。</p></main>`;
  const n = r.nut || [0, 0, 0, 0];
  const mineFit = Object.values(MINE).filter(m => m.id !== r.id && m.meals.includes(s.meal));
  const allergenNames = r.allergenList.map(a => (ALLERGENS.find(x => x.id === a)?.name || a).replace("不含", "")).join("、");
  const needNames = r.needGroups.map(g => g.map(a => APPLIANCES.find(x => x.id === a)?.name || a).join(" 或 ")).join("＋");
  return topbar(`${DAYS[s.day]}・${MEAL_NAME[s.meal]}`) + `<main class="pad recipe">
    <div class="hero" style="--c:${esc(r.color || "#999")}">${esc(r.emoji || "🍽️")}</div>
    <h2 class="center">${esc(r.name)}</h2>
    <div class="tags center">${tagHTML(r, s)}<span class="tag soft">⏱ ${r.min >= 120 ? Math.round(r.min / 60) + " 小時" : r.min + " 分鐘"}</span></div>
    ${r.nut ? `<div class="nut card">${[["大卡", n[0]], ["蛋白質", n[1] + "g"], ["碳水", n[2] + "g"], ["脂肪", n[3] + "g"]].map(([k, v]) => `<div><b>${esc(v)}</b><small>${k}</small></div>`).join("")}<p class="sub nutnote">每份粗估</p></div>` : ""}
    <div class="row card"><span>份數</span><div class="stepper sm"><button class="round press" data-act="serv" data-v="-1" ${s.servings <= 1 ? "disabled" : ""}>−</button><b>${s.servings} 份</b><button class="round press on" data-act="serv" data-v="1" ${s.servings >= 12 ? "disabled" : ""}>＋</button></div><b>${money(slotCost(s))}</b></div>
    ${typeof wkBentoTip === "function" ? wkBentoTip(s, r) : ""}
    <div class="cols">
      <section class="card"><h3>食材</h3><ul class="ing">${r.ingredients.map(x => `<li class="${x.p ? "pantry" : ""}"><span>${esc(x.n)}</span><span>${esc(fmtQty(x.q == null ? null : x.q * cookServ(s), x.u))}</span></li>`).join("")}</ul>
        <p class="sub">灰字是家裡常備的調味料。用到的電器：${esc(needNames)}${allergenNames ? `。含有：${esc(allergenNames)}` : ""}${r.source === "ai" ? "。這道是 AI 想的，過敏原和份量請自己再確認" : ""}${r.source === "mine" ? "。這是你自己加的食譜" : ""}</p></section>
      <section class="card"><h3>步驟</h3><ol class="steps">${(r.steps || []).map(t => `<li>${esc(t)}</li>`).join("")}</ol></section>
    </div>
    <section class="card center"><h3>做完了嗎？</h3><div class="stars">${[1, 2, 3, 4, 5].map(k => `<button class="press ${s.rating >= k ? "on" : ""}" data-act="rate" data-v="${k}" aria-label="${k} 顆星">${s.rating >= k ? "★" : "☆"}</button>`).join("")}</div>
      <p class="sub">${s.done ? "已標記做過了。" : "點星星就會標記成做過了。"}</p></section>
    <div class="acts"><button class="btn sec press" data-act="swap">🔁 換一道</button><button class="btn sec press" data-act="ai" id="ai-btn">✨ AI 想一道新的</button></div>
    <p class="sub center" id="ai-msg"></p>
    ${r.source === "mine" ? `<button class="btn sec press" data-act="editmine" data-id="${esc(r.id)}">✏️ 編輯這道食譜</button>` : ""}
    ${r.source === "ai" ? `<button class="btn sec press" data-act="aisave">📒 存到我的食譜</button>` : ""}
    ${mineFit.length ? `<section class="card"><h3>換成我的食譜</h3><div class="minepick">${mineFit.map(m =>
      `<button class="chip press" data-act="usemine" data-id="${esc(m.id)}">${esc(m.emoji)} ${esc(m.name)}</button>`).join("")}</div></section>` : ""}
    </main>`;
}

// ---- 購物清單 ----
function shopHTML() {
  const l = shoppingList(), buy = l.filter(i => !i.p && !i.f), pantry = l.filter(i => i.p), fr = l.filter(i => i.f);
  const sc = shopCount();
  const item = i => { const k = i.n + "|" + i.u; return `<li class="press ${S.shop[k] ? "got" : ""}" data-act="tick" data-k="${esc(k)}">
    <span class="cb">${S.shop[k] ? "✓" : ""}</span><span class="nm">${esc(i.n)}<small>${esc([...i.from].slice(0, 2).join("、"))}${i.from.size > 2 ? " 等" : ""}</small></span>
    <span class="qt">${esc(i.q ? fmtQty(i.q, i.u) : "少許")}${i.some && i.q ? "＋少許" : ""}</span></li>`; };
  return topbar("購物清單") + `<main class="pad">
    <p class="sub">已買 ${sc.done} / ${sc.total} 樣・食材粗估 ${money(buy.reduce((a, i) => a + i.c, 0))}</p>
    <button class="btn sec press" data-act="share">📤 分享清單給家人</button>
    ${typeof wkShopSpend === "function" ? wkShopSpend() : ""}
    <p class="sub" id="share-msg">會用 LINE 等 App 傳一份文字清單，☐ 是還沒買、✅ 是買好了。家人那邊不會跟著更新，買完一輪可以再傳一次。</p>
    <ul class="shop ig">${buy.map(item).join("")}</ul>
    ${fr.length ? `<h3 class="ih">🧊 冰箱已經有（看看夠不夠）</h3><ul class="shop ig">${fr.map(item).join("")}</ul>` : ""}
    ${pantry.length ? `<h3 class="ih">家裡常備（沒有再買）</h3><ul class="shop ig">${pantry.map(item).join("")}</ul>` : ""}
    <p class="sub">價格是台灣超市、傳統市場的粗估，實際以店裡為準。</p></main>`;
}

function shareText() {
  const l = shoppingList(), q = i => (i.q ? fmtQty(i.q, i.u) : "少許") + (i.some && i.q ? "＋少許" : "");
  const buy = l.filter(i => !i.p && !i.f), todo = buy.filter(i => !S.shop[i.n + "|" + i.u]), got = buy.filter(i => S.shop[i.n + "|" + i.u]);
  const fr = l.filter(i => i.f);
  const d = new Date();
  let t = `🛒 一週餐桌 購物清單（${d.getMonth() + 1}/${d.getDate()}）\n`;
  t += `\n還要買 ${todo.length} 樣：\n` + (todo.length ? todo.map(i => `☐ ${i.n} ${q(i)}`).join("\n") : "（都買好了）");
  if (got.length) t += `\n\n已經買了：\n` + got.map(i => `✅ ${i.n}`).join("\n");
  if (fr.length) t += `\n\n冰箱已經有：\n` + fr.map(i => `🧊 ${i.n}`).join("\n");
  return t;
}
async function shareList() {
  const t = shareText(), msg = $("#share-msg");
  try {
    if (window.AndroidBridge?.share) { window.AndroidBridge.share(t); return; }
    if (navigator.share) { await navigator.share({text: t}); return; }
    await navigator.clipboard.writeText(t); if (msg) msg.textContent = "📋 已複製清單，貼到 LINE 就能傳。";
  } catch (e) { if (msg) msg.textContent = "這裡沒辦法分享，請在 App 裡再試一次。"; }
}

// ---- 冰箱 ----
const FRIDGE_HINTS = ["雞蛋", "高麗菜", "豬肉", "雞胸肉", "豆腐", "番茄", "洋蔥", "紅蘿蔔", "青菜", "吐司", "牛奶", "白飯"];
function fridgeHTML() {
  const f = S.fridge, p = S.prefs, ms = mealsOf(p);
  const fit = [...new Set(ms.flatMap(m => pool(p, m)))].map(r => ({r, u: fridgeUses(r)})).filter(x => x.u.length)
    .sort((a, b) => b.u.length - a.u.length || a.r.cost - b.r.cost).slice(0, 12);
  return topbar("冰箱剩的食材") + `<main class="pad">
    <section class="card"><p class="sub">把冰箱裡想先用掉的食材加進來，排菜單時會優先挑用得到的菜，購物清單也會把它們分開列。</p>
      <div class="frow"><input type="text" id="fr-in" maxlength="40" placeholder="例如：雞蛋、高麗菜（可以一次打好幾樣）"><button class="btn press" data-act="fr-add">加入</button></div>
      <div class="chips">${f.length ? f.map((x, i) => `<button class="chip press on" data-act="fr-del" data-v="${i}">${esc(x)} ✕</button>`).join("") : `<span class="sub">還沒有加任何食材。</span>`}</div>
      <div class="lbl">常見的</div><div class="chips">${FRIDGE_HINTS.filter(h => !f.includes(h)).map(h => `<button class="chip press" data-act="fr-hint" data-v="${h}">＋ ${h}</button>`).join("")}</div>
      ${f.length ? `<button class="link press left" data-act="fr-clear">全部清掉</button>` : ""}</section>
    ${f.length ? `<section class="card"><h3>用得到這些食材的菜</h3>${fit.length ? fit.map(x => `<div class="frec"><span class="fe">${esc(x.r.emoji || "🍽️")}</span><span><b>${esc(x.r.name)}</b><small class="sub">用到 ${x.u.map(esc).join("、")}・一人份約 ${money(x.r.cost)}</small></span></div>`).join("")
      : `<p class="sub">用你的電器和忌口，找不到用得到這些食材的菜。</p>`}</section>` : ""}
    </main><footer class="bottom"><button class="btn press" data-act="fr-plan" ${S.plan || S.quizDone ? "" : "disabled"}>🔄 用這些食材重排菜單</button></footer>`;
}
function fridgeAdd(txt) {
  const items = String(txt || "").split(/[,，、\s]+/).map(x => x.trim().slice(0, 12)).filter(Boolean);
  for (const x of items) if (!S.fridge.includes(x) && S.fridge.length < 30) S.fridge.push(x);
  save(); render();
}

// ---- 設定 ----
function settingsHTML() {
  const k = getKey(), I = window.IOS;
  const seg = `<div class="seg">${[["auto", "跟系統"], ["light", "淺色"], ["dark", "深色"]].map(([v, t]) =>
      `<button class="press ${S.theme === v ? "on" : ""}" data-act="theme" data-v="${v}">${t}</button>`).join("")}</div>`;
  return topbar("設定") + `<main class="pad set">
    ${I.group("外觀", `<div class="ir col">${seg}</div>`)}
    ${I.group("字體大小", `<div class="ir col"><div data-textsize></div></div>`, "整個 App 的字一起放大或縮小，會記住你的選擇。")}
    ${typeof menuRemHTML === "function" ? menuRemHTML() : ""}
    ${I.group("菜單", I.row({icon: I.ic("calendar"), color: "orange", title: "重新回答問題", sub: `${esc(whenOf(S.prefs.when).name)}・${S.prefs.people} 人・預算 ${money(S.prefs.budget)}`, attrs: 'data-act="requiz"', cls: "press"}) +
      I.row({icon: I.ic("book"), color: "brown", title: "我的食譜", value: Object.keys(S.mine).length, attrs: 'data-act="mine"', cls: "press"}))}
    ${I.group("✨ AI 新食譜（選用）", `<div class="ir col"><div class="ir0"><span class="ii c-purple">${I.ic("key")}</span><span class="it"><b>Gemini API 金鑰</b><small id="keymsg">${k ? "已存金鑰。" : "還沒有金鑰，內建食譜一樣能用。"}</small></span></div>
      <input id="key" type="password" autocomplete="off" placeholder="貼上 Gemini API 金鑰" value="${esc(k)}">
      <div class="acts"><button class="btn press" data-act="keysave">儲存並測試</button>${k ? `<button class="btn sec press" data-act="keydel">刪除金鑰</button>` : ""}</div></div>`,
      `在食譜頁按「AI 想一道新的」會用 Gemini 照你的電器、忌口和預算想一道菜。需要你自己的 Gemini 免費金鑰（到 Google AI Studio 申請），金鑰只存在這支手機裡。一天最多 ${AI_PER_DAY} 次。`)}
    ${I.group("資料", I.row({icon: I.ic("trash"), color: "red", title: `<span class="ilink red">清除所有資料</span>`, attrs: 'data-act="reset"', chev: false, cls: "press"}) +
      I.row({icon: I.ic("info"), color: "gray", title: "版本", value: "v" + VERSION}) + (window.webUpdHTML ? webUpdHTML() : ""), "價格和營養都是粗估。")}
    </main>`;
}


// ---- 我的食譜 ----
const EMOJIS = ["🍛", "🍜", "🍲", "🍗", "🐟", "🥩", "🍳", "🥗", "🍝", "🥟", "🍱", "🍚", "🥘", "🥪", "🍤", "🥬"];
function mineListHTML() {
  const list = Object.values(S.mine).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  return topbar("我的食譜") + `<main class="pad">
    <p class="sub">自己加的菜會存在這支手機裡，排菜單時會跟內建的一起挑（機會多一倍）。電器和忌口不合的不會被排進去。</p>
    ${list.length ? `<div class="ig mlist">` + list.map(m => { const r = MINE[m.id]; return `<div class="meal ir press" data-act="editmine" data-id="${esc(m.id)}">
      <div class="thumb" style="--c:#c58b4e">${esc(m.emoji || "🍽️")}</div>
      <div class="mi"><b>${esc(m.name)}</b><small class="sub">${(m.meals || "").split("").map(x => MEAL_NAME[x]).filter(Boolean).join("、")}・一人份約 ${money(r ? r.cost : 0)}・${r ? r.ingredients.length : 0} 樣食材</small></div>
      ${CHEV()}</div>`; }).join("") + `</div>` : `<div class="card center"><p>還沒有自己的食譜。</p><p class="sub">把家裡常吃的菜加進來，菜單就會排到它。</p></div>`}
    </main><footer class="bottom"><button class="btn press" data-act="newmine">＋ 新增食譜</button></footer>`;
}
function blankDraft() {
  return {id: "", name: "", emoji: "🍛", meals: "LD", bento: false, appliances: ["stove"], allergens: [], min: 30, base: 1,
    ing: [{n: "", q: "", u: "", price: "", p: false}, {n: "", q: "", u: "", price: "", p: false}, {n: "", q: "", u: "", price: "", p: false}], steps: ""};
}
function editHTML() {
  const d = view.draft;
  const chip = (act, v, on, label) => `<button class="chip press ${on ? "on" : ""}" data-act="${act}" data-v="${esc(v)}">${label}</button>`;
  return topbar(d.id ? "編輯食譜" : "新增食譜") + `<main class="pad edit">
    <section class="card">
      <label>菜名<input type="text" data-f="name" maxlength="30" placeholder="例如：媽媽的滷肉" value="${esc(d.name)}"></label>
      <div class="lbl">圖示</div><div class="chips">${EMOJIS.map(e => chip("d-emoji", e, d.emoji === e, e)).join("")}</div>
      <div class="lbl">哪一餐</div><div class="chips">${chip("d-meal", "M", d.meals.includes("M"), "早餐")}${chip("d-meal", "L", d.meals.includes("L"), "午餐")}${chip("d-meal", "D", d.meals.includes("D"), "晚餐")}${chip("d-bento", "1", d.bento, "🍱 適合帶便當")}</div>
      <div class="two">
        <label>大約幾分鐘<input type="number" inputmode="numeric" min="1" max="600" data-f="min" value="${esc(d.min)}"></label>
        <label>這份食譜是幾人份<input type="number" inputmode="numeric" min="1" max="20" data-f="base" value="${esc(d.base)}"></label>
      </div>
    </section>
    <section class="card"><h3>要用到的電器</h3><p class="sub">選的都要有才會排進菜單；都不選表示不用電器。</p>
      <div class="chips">${APPLIANCES.map(a => chip("d-appl", a.id, d.appliances.includes(a.id), a.emoji + " " + a.name)).join("")}</div></section>
    <section class="card"><h3>含有哪些過敏原</h3><p class="sub">勾了的話，有這項忌口時就不會排到。</p>
      <div class="chips">${ALLERGENS.map(a => chip("d-allg", a.id, d.allergens.includes(a.id), a.emoji + " " + a.name.replace("不含", ""))).join("")}</div></section>
    <section class="card"><h3>食材（${esc(d.base)} 人份的量）</h3><p class="sub">數量空白就當作「少許」。價錢是這個量大約多少錢，用來算預算，可以不填。</p>
      ${d.ing.map((i, k) => `<div class="ingrow">
        <input type="text" data-f="ing.${k}.n" placeholder="食材" maxlength="20" value="${esc(i.n)}">
        <input type="number" inputmode="decimal" step="any" min="0" data-f="ing.${k}.q" placeholder="數量" value="${esc(i.q)}">
        <input type="text" data-f="ing.${k}.u" placeholder="單位" maxlength="6" value="${esc(i.u)}">
        <input type="number" inputmode="numeric" min="0" data-f="ing.${k}.price" placeholder="NT$" value="${esc(i.price)}">
        <button class="chip press ${i.p ? "on" : ""}" data-act="d-pantry" data-v="${k}" title="家裡常備">常備</button>
        <button class="icon sm press" data-act="d-delrow" data-v="${k}" aria-label="刪掉這一列">✕</button></div>`).join("")}
      <button class="link press" data-act="d-addrow">＋ 再加一樣食材</button></section>
    <section class="card"><h3>步驟</h3><p class="sub">一行一個步驟。</p>
      <textarea data-f="steps" rows="7" placeholder="豬肉切塊…&#10;下鍋炒香…">${esc(d.steps)}</textarea></section>
    <p class="warn" id="edit-err" hidden></p>
    ${d.id ? `<button class="btn danger press" data-act="d-delete">刪除這道食譜</button>` : ""}
    </main><footer class="bottom"><button class="btn press" data-act="d-save">儲存</button></footer>`;
}
function setDraftField(path, val) {
  const d = view.draft, k = path.split(".");
  if (k[0] === "ing") d.ing[+k[1]][k[2]] = val; else d[k[0]] = val;
}
document.addEventListener("input", e => {
  const f = e.target.dataset?.f;
  if (f && view.name === "edit") setDraftField(f, e.target.value);
});
function saveDraft() {
  const d = view.draft, err = $("#edit-err");
  const fail = t => { err.textContent = "⚠️ " + t; err.hidden = false; err.scrollIntoView?.({block: "center"}); };
  if (!d.name.trim()) return fail("請填菜名。");
  if (!d.meals) return fail("至少選一餐（早餐、午餐或晚餐）。");
  if (!d.ing.some(i => i.n.trim())) return fail("至少填一樣食材。");
  if (!d.steps.trim()) return fail("請寫至少一個步驟。");
  const id = d.id || "mine-" + Date.now();
  S.mine[id] = {...d, id, name: d.name.trim().slice(0, 30), ing: d.ing.filter(i => i.n.trim()),
    min: Math.max(1, Math.min(600, parseInt(d.min) || 30)), base: Math.max(1, Math.min(20, parseInt(d.base) || 1)), updated: Date.now()};
  save(); rebuildMine();
  window.appBack();
}
function deleteMine(id) {
  delete S.mine[id];
  rebuildMine();
  if (S.plan) S.plan.slots.forEach((s, i) => { if (s.rid === id) swapMeal(i, true); });
  save();
}

// ---------- 動作 ----------
document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]"); if (!el || el.disabled) return;
  if (el.tagName === "A") e.preventDefault();
  const a = el.dataset.act, v = el.dataset.v, p = S.prefs;
  if (a === "lock") e.stopPropagation();
  switch (a) {
    case "back": window.appBack(); break;
    case "qprev": view = {name: "quiz", step: view.step - 1}; render(); break;
    case "qnext":
      if (view.step < QUIZ_STEPS - 1) { view = {name: "quiz", step: view.step + 1}; render(); window.scrollTo(0, 0); }
      else startPlanning(!!S.plan);   // 重新回答問題：還符合新條件的鎖住菜色會留著
      break;
    case "when": p.when = v; save(); render(); break;
    case "bfast": p.breakfast = !p.breakfast; save(); render(); break;
    case "fridge": go({name: "fridge"}); break;
    case "fr-add": fridgeAdd($("#fr-in").value); break;
    case "fr-hint": fridgeAdd(v); break;
    case "fr-del": S.fridge.splice(+v, 1); save(); render(); break;
    case "fr-clear": S.fridge = []; save(); render(); break;
    case "fr-plan": startPlanning(true); break;
    case "share": shareList(); break;
    case "ppl": p.people = Math.min(8, Math.max(1, p.people + +v)); save(); render(); break;
    case "allergy":
      if (v === "none") p.allergies = [];
      else p.allergies = p.allergies.includes(v) ? p.allergies.filter(x => x !== v) : [...p.allergies, v];
      save(); render(); break;
    case "appl": p.appliances = p.appliances.includes(v) ? p.appliances.filter(x => x !== v) : [...p.appliances, v]; save(); render(); break;
    case "applall": p.appliances = p.appliances.length === APPLIANCES.length ? [] : APPLIANCES.map(x => x.id); save(); render(); break;
    case "open": go({name: "recipe", i: +el.dataset.i}); break;
    case "lock": { const s = S.plan.slots[+el.dataset.i]; s.locked = !s.locked; save(); render(); break; }
    case "reroll": startPlanning(true); break;
    case "shop": go({name: "shop"}); break;
    case "tick": { const k = el.dataset.k; if (S.shop[k]) delete S.shop[k]; else S.shop[k] = true; save(); render(); break; }
    case "settings": go({name: "settings"}); break;
    case "requiz": stack = S.plan ? [{name: "plan"}] : []; view = {name: "quiz", step: 0}; render(); break;
    case "serv": { const s = S.plan.slots[view.i]; s.servings = Math.min(12, Math.max(1, s.servings + +v)); save(); render(); break; }
    case "rate": { const s = S.plan.slots[view.i]; s.rating = +v; s.done = true; save(); render(); break; }
    case "swap": swapMeal(view.i); break;
    case "ai": aiMeal(view.i); break;
    case "theme": S.theme = v; save(); applyTheme(); render(); break;
    case "mine": go({name: "mine"}); break;
    case "newmine": go({name: "edit", draft: blankDraft()}); break;
    case "editmine": { const m = S.mine[el.dataset.id]; if (m) go({name: "edit", draft: JSON.parse(JSON.stringify({...blankDraft(), ...m}))}); break; }
    case "usemine": { const s = S.plan.slots[view.i]; s.rid = el.dataset.id; s.locked = false; s.done = false; s.rating = 0; save(); render(); break; }
    case "aisave": {
      const r = recipe(S.plan.slots[view.i].rid); if (!r) break;
      const id = "mine-" + Date.now();
      S.mine[id] = {id, name: r.name, emoji: r.emoji, meals: r.meals.replace("B", ""), bento: r.meals.includes("B"), appliances: r.needGroups.map(g => g[0]),
        allergens: r.allergenList, min: r.min, base: 1, steps: r.steps.join("\n"), updated: Date.now(),
        ing: r.ingredients.map(i => ({n: i.n, q: i.q == null ? "" : i.q, u: i.u === "少許" ? "" : i.u, price: i.c || "", p: i.p}))};
      save(); rebuildMine();
      S.plan.slots[view.i].rid = id; save(); render();
      $("#ai-msg").textContent = "📒 存好了，之後排菜單也會排到它。";
      break;
    }
    case "d-emoji": view.draft.emoji = v; render(); break;
    case "d-meal": { const d = view.draft; d.meals = MEAL_ORDER.filter(m => m === v ? !d.meals.includes(m) : d.meals.includes(m)).join(""); render(); break; }
    case "d-bento": view.draft.bento = !view.draft.bento; render(); break;
    case "d-appl": { const d = view.draft; d.appliances = d.appliances.includes(v) ? d.appliances.filter(x => x !== v) : [...d.appliances, v]; render(); break; }
    case "d-allg": { const d = view.draft; d.allergens = d.allergens.includes(v) ? d.allergens.filter(x => x !== v) : [...d.allergens, v]; render(); break; }
    case "d-pantry": { const i = view.draft.ing[+v]; i.p = !i.p; render(); break; }
    case "d-addrow": view.draft.ing.push({n: "", q: "", u: "", price: "", p: false}); render(); break;
    case "d-delrow": view.draft.ing.splice(+v, 1); if (!view.draft.ing.length) view.draft.ing.push({n: "", q: "", u: "", price: "", p: false}); render(); break;
    case "d-save": saveDraft(); break;
    case "d-delete": if (confirm("要刪除「" + view.draft.name + "」嗎？菜單裡用到它的會換成別的菜。")) { deleteMine(view.draft.id); stack = stack.filter(x => x.name !== "recipe"); view = stack.pop() || {name: "mine"}; render(); } break;
    case "keysave": saveKey(); break;
    case "keydel": localStorage.removeItem(KEY_STORE); render(); break;
    case "reset":
      if (confirm("要清除菜單、設定和金鑰嗎？")) { localStorage.removeItem(STORE); localStorage.removeItem(KEY_STORE); S = DEFAULT(); stack = []; view = {name: "quiz", step: 0}; applyTheme(); render(); }
      break;
  }
});

function swapMeal(i, silent) {
  const s = S.plan.slots[i], cur = recipe(s.rid);
  const inPlan = new Set(S.plan.slots.map(x => x.rid));
  const target = targetFor(S.prefs, s.meal);
  let cand = pool(S.prefs, s.meal).filter(r => r.id !== s.rid && !inPlan.has(r.id));
  if (!cand.length) cand = pool(S.prefs, s.meal).filter(r => r.id !== s.rid);
  if (!cand.length) { if (!silent) $("#ai-msg").textContent = "沒有其他符合條件的菜可以換了。"; return; }
  const cheap = cand.filter(r => r.cost <= Math.max(target * 1.2, cur ? cur.cost : 0));
  const list = cheap.length ? cheap : cand;
  s.rid = list[Math.floor(Math.random() * list.length)].id;
  s.locked = false; s.done = false; s.rating = 0; save();
  if (!silent) render();
}

// ---------- Gemini ----------
let aiBusy = false, waitTimer = null;
const nativeCbs = {};
window.__nativeResp = (id, status, retryAfter, text) => { const f = nativeCbs[id]; delete nativeCbs[id]; f && f({status, retryAfter, text}); };
function http(method, url, key, body) {
  if (window.AndroidBridge?.request) {   // App 裡：原生連線，不受 CORS 限制
    return new Promise(res => {
      const id = "r" + Date.now() + Math.random().toString(36).slice(2);
      nativeCbs[id] = res;
      window.AndroidBridge.request(id, method, url, key, body ? JSON.stringify(body) : "");
    });
  }
  return fetch(url, {method, headers: {"x-goog-api-key": key, "Content-Type": "application/json"}, body: body ? JSON.stringify(body) : undefined})
    .then(async r => ({status: r.status, retryAfter: r.headers.get("Retry-After") || "", text: await r.text()}))
    .catch(() => ({status: 0, retryAfter: "", text: ""}));
}
async function saveKey() {
  const k = $("#key").value.trim(), msg = $("#keymsg");
  if (!k) { msg.textContent = "請先貼上金鑰。"; return; }
  localStorage.setItem(KEY_STORE, k);
  msg.textContent = "測試中…";
  const r = await http("GET", "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", k);
  msg.textContent = r.status === 200 ? "✅ 金鑰可以用。" : r.status === 429 ? "⏳ 金鑰是對的，但現在太頻繁，等一下再用。"
    : r.status === 0 ? "📡 連不上網路，金鑰先存起來了。" : `❌ 金鑰好像不對（HTTP ${r.status}）。`;
}
function retrySecs(r) {
  let s = parseInt(r.retryAfter) || 0;
  if (!s) { const m = (r.text || "").match(/"retryDelay":\s*"([\d.]+)s"/); if (m) s = Math.ceil(parseFloat(m[1])); }
  return s || 60;
}
async function aiMeal(i) {
  const msg = $("#ai-msg"), btn = $("#ai-btn");
  const key = getKey();
  if (!key) { msg.innerHTML = `要先到 <a href="#" data-act="settings">設定</a> 貼上你的 Gemini 金鑰。`; return; }
  if (S.ai.day !== today()) { S.ai.day = today(); S.ai.count = 0; }
  if (S.ai.count >= AI_PER_DAY) { msg.textContent = `今天已經用了 ${AI_PER_DAY} 次，明天再來（免得把免費額度用光）。`; return; }
  if (aiBusy) return;
  const s = S.plan.slots[i], p = S.prefs;
  const cap = Math.max(s.meal === "M" ? 20 : 30, Math.round(targetFor(p, s.meal) * 1.2));
  const appl = p.appliances.map(a => APPLIANCES.find(x => x.id === a)?.name).join("、");
  const avoid = p.allergies.map(a => ALLERGENS.find(x => x.id === a)?.name.replace("不含", "")).join("、") || "無";
  const others = [...new Set(S.plan.slots.map(x => recipe(x.rid)?.name).filter(Boolean))].join("、");
  const prompt = `你是台灣的家常菜顧問。請設計一道${MEAL_NAME[s.meal]}${s.meal === "M" ? "（台式家常早餐，早上 15 分鐘內做得完）" : p.when === "lunchbox" && s.meal === "L" ? "（要能帶便當、隔餐微波還好吃）" : ""}，給一個人吃的份量。
限制：
- 只能用這些廚房電器：${appl}
- 絕對不能含有這些過敏原：${avoid}
- 一人份食材在台灣超市買約 NT$${cap} 以內
- 不要和這些菜重複：${others}
- 用繁體中文（台灣用語）
只回 JSON，格式：
{"name":"菜名","emoji":"一個食物 emoji","minutes":整數分鐘,"tags":["快速簡單"或"家庭最愛"或"健康"],"appliances":["用到的電器，從上面挑"],"allergens":["含有的過敏原，從 麩質 乳製品 堅果 蛋 貝類及甲殼類 芝麻 大豆 挑，沒有就空陣列"],"nutrition":{"kcal":整數,"protein":整數,"carbs":整數,"fat":整數},"ingredients":[{"name":"食材","qty":一人份數字或null,"unit":"單位","price":這份量的新台幣整數,"pantry":是否為家裡常備調味料}],"steps":["步驟1","步驟2"]}`;
  aiBusy = true; btn.disabled = true; msg.textContent = "✨ AI 想菜中…";
  try {
    let wait = 0;
    for (const m of AI_MODELS) {
      const body = {contents: [{role: "user", parts: [{text: prompt}]}],
        generationConfig: {responseMimeType: "application/json", temperature: 0.9, ...(AI_THINK[m] ? {thinkingConfig: AI_THINK[m]} : {})}};
      const r = await http("POST", `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, key, body);
      if (r.status === 429) { wait = Math.max(wait, retrySecs(r)); continue; }
      if (r.status === 400 && /thinking/i.test(r.text)) {   // 這個模型不吃思考設定 → 拿掉再試一次
        delete body.generationConfig.thinkingConfig;
        const r2 = await http("POST", `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, key, body);
        if (r2.status === 200) { if (useAI(r2.text, s)) return done("✅ 換成 AI 想的新菜了。"); continue; }
        continue;
      }
      if (r.status === 0) { done("📡 連不上網路，等一下再試。"); return; }
      if (r.status === 400 || r.status === 403) { done(`❌ 金鑰好像不能用（HTTP ${r.status}），到設定檢查一下。`); return; }
      if (r.status !== 200) continue;
      if (useAI(r.text, s)) return done("✅ 換成 AI 想的新菜了。");
    }
    if (wait) { done(""); countdown(wait); return; }
    done("😵 AI 這次沒給出能用的食譜，再按一次試試。");
  } catch (e) { done("😵 出了點問題，再按一次試試。"); }

  function done(t) {
    aiBusy = false;
    if (view.name !== "recipe") return;
    render();
    const m2 = $("#ai-msg"); if (m2) m2.textContent = t;
  }
}
function useAI(text, s) {
  let j;
  try {
    const outer = JSON.parse(text);
    const t = outer.candidates?.[0]?.content?.parts?.map(x => x.text || "").join("") || "";
    j = JSON.parse(t.replace(/^```(json)?|```$/g, "").trim());
  } catch (e) { return false; }
  if (!j || !j.name || !Array.isArray(j.ingredients) || !Array.isArray(j.steps) || !j.ingredients.length) return false;
  const nameToId = Object.fromEntries(ALLERGENS.map(a => [a.name.replace("不含", ""), a.id]));
  const allergenIds = (j.allergens || []).map(a => nameToId[String(a).trim()]).filter(Boolean);
  if (allergenIds.some(a => S.prefs.allergies.includes(a))) return false;   // AI 自己說含有忌口 → 不用
  const applIds = (j.appliances || []).map(a => APPLIANCES.find(x => x.name === String(a).trim())?.id).filter(Boolean);
  const n = j.nutrition || {};
  const id = "ai-" + Date.now();
  const clip = (x, l) => String(x ?? "").slice(0, l);
  const r = parseRecipe({
    id, source: "ai", name: clip(j.name, 30), emoji: clip(j.emoji || "🍽️", 4), color: "#8e7cc3",
    meals: s.meal + "B", tags: (j.tags || []).slice(0, 2).map(t => clip(t, 6)),
    needs: applIds.length ? applIds.join("+") : S.prefs.appliances[0], allergens: allergenIds.join(","),
    min: Math.max(5, Math.min(600, parseInt(j.minutes) || 30)),
    nut: [n.kcal, n.protein, n.carbs, n.fat].map(x => Math.max(0, Math.round(+x || 0))),
    ing: [], steps: j.steps.slice(0, 12).map(x => clip(x, 200)),
  });
  r.ingredients = j.ingredients.slice(0, 20).map(x => ({
    n: clip(x.name, 20), q: x.qty == null || isNaN(+x.qty) ? null : +x.qty, u: x.qty == null ? "少許" : clip(x.unit, 6),
    c: Math.max(0, Math.min(1000, Math.round(+x.price || 0))), p: !!x.pantry,
  }));
  r.cost = r.ingredients.reduce((a, i) => a + i.c, 0);
  // 只留目前菜單有用到的 AI 食譜
  const inUse = new Set(S.plan.slots.map(x => x.rid));
  for (const k of Object.keys(S.ai.recipes)) if (!inUse.has(k)) delete S.ai.recipes[k];
  S.ai.recipes[id] = r;
  s.rid = id; s.locked = false; s.done = false; s.rating = 0;
  S.ai.count++;
  save();
  return true;
}
function countdown(sec) {   // 429：按鈕倒數
  clearInterval(waitTimer);
  let left = sec;
  const tick = () => {
    const b = $("#ai-btn"), m = $("#ai-msg");
    if (!b || view.name !== "recipe") { clearInterval(waitTimer); return; }
    if (left <= 0) { clearInterval(waitTimer); b.disabled = false; b.textContent = "✨ AI 想一道新的"; m.textContent = "可以再試一次了。"; return; }
    b.disabled = true; b.textContent = `⏳ ${left} 秒後再試`;
    m.textContent = "Gemini 免費額度現在忙線，等倒數結束再按。"; left--;
  };
  tick(); waitTimer = setInterval(tick, 1000);
}

// ---------- 開始 ----------
applyTheme();
if (S.quizDone && S.plan) view = {name: "plan"};
render();
// 冰箱頁：在輸入框按 Enter 也能加入
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target && e.target.id === "fr-in") { e.preventDefault(); fridgeAdd(e.target.value); } });
