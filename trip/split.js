/* 行程規劃 2.0：多人分帳（第 11 項）
   記帳時可以選「誰付的」和「哪些人分」，分帳頁算出每個人付了多少、該付多少，列出最少次數的「誰給誰多少」。
   金額都換成台幣算（當地幣用記帳頁的匯率；還沒有匯率的筆數會另外提醒）。資料存在這趟行程裡，只在這支手機。 */
function splitPeople(T) {
  const k = kitOf(T);
  if (!Array.isArray(k.ppl) || !k.ppl.length) {
    const n = Math.max(1, Math.min(12, +(T.people || (T.form && (T.form.adults || 0) + (T.form.kids || 0)) || 1)));
    k.ppl = ["我"].concat(Array.from({length: n - 1}, (_, i) => "旅伴" + (i + 1)));
  }
  return k.ppl;
}
function splitOn(T) { return splitPeople(T).length >= 2; }
function splitOf(T, e) {   // 這筆是誰付、哪些人分（舊的記帳沒選＝我付、大家分）
  const P = splitPeople(T);
  const by = P.includes(e.by) ? e.by : P[0];
  const f = Array.isArray(e.for) ? e.for.filter(x => P.includes(x)) : [];
  return {by, for: f.length ? f : P.slice()};
}
function splitFields(T, E) {
  if (!splitOn(T)) return "";
  const P = splitPeople(T), sp = E.id ? splitOf(T, E) : {by: P.includes(S.expBy) ? S.expBy : P[0], for: P.slice()};
  return `<div class="exsplit"><div class="lbl2">誰付的</div><div class="chips sm" id="ex-by">${P.map(x => `<button class="chip ${sp.by === x ? "on" : ""}" data-v="${esc(x)}">${esc(x)}</button>`).join("")}</div>
    <div class="lbl2">哪些人分 <small>（可以多選）</small></div><div class="chips sm" id="ex-for">${P.map(x => `<button class="chip ${sp.for.includes(x) ? "on" : ""}" data-v="${esc(x)}">${esc(x)}</button>`).join("")}</div></div>`;
}
function splitMount(box) {
  const by = box.querySelectorAll("#ex-by .chip");
  by.forEach(b => b.addEventListener("click", () => { by.forEach(x => x.classList.remove("on")); b.classList.add("on"); }));
  box.querySelectorAll("#ex-for .chip").forEach(b => b.addEventListener("click", () => b.classList.toggle("on")));
}
function splitRead(box, o) {
  if (!box.querySelector("#ex-by")) return true;
  o.by = box.querySelector("#ex-by .chip.on")?.dataset.v || "";
  o.for = [...box.querySelectorAll("#ex-for .chip.on")].map(b => b.dataset.v);
  if (!o.for.length) { toast("至少選一個人分"); return false; }
  S.expBy = o.by;
  return true;
}
function splitLine(T, e) {
  if (!splitOn(T)) return "";
  const sp = splitOf(T, e), P = splitPeople(T);
  return ` · ${sp.by} 付${sp.for.length === P.length ? "，大家分" : "，" + sp.for.join("、") + " 分"}`;
}
function splitCalc(T) {
  const P = splitPeople(T), k = kitOf(T);
  const paid = {}, owe = {}; P.forEach(x => { paid[x] = 0; owe[x] = 0; });
  let miss = 0, total = 0;
  k.exp.forEach(e => {
    const v = toNT(T, e); if (v == null) { miss++; return; }
    const sp = splitOf(T, e);
    paid[sp.by] += v; total += v;
    sp.for.forEach(x => { owe[x] += v / sp.for.length; });
  });
  const bal = P.map(x => ({n: x, b: Math.round(paid[x] - owe[x])}));
  const cr = bal.filter(x => x.b > 0).map(x => ({...x})).sort((a, b) => b.b - a.b), db = bal.filter(x => x.b < 0).map(x => ({...x, b: -x.b})).sort((a, b) => b.b - a.b);
  const moves = [];
  let i = 0, j = 0;
  while (i < db.length && j < cr.length) {
    const m = Math.min(db[i].b, cr[j].b);
    if (m >= 1) moves.push({from: db[i].n, to: cr[j].n, a: m});
    db[i].b -= m; cr[j].b -= m;
    if (db[i].b < 1) i++; if (cr[j].b < 1) j++;
  }
  return {P, paid, owe, bal, moves, miss, total};
}
function splitTileText(T) {
  if (!splitOn(T)) return "誰付了、誰該給誰";
  const r = splitCalc(T);
  return r.moves.length ? `${r.moves.length} 筆要轉` : kitOf(T).exp.length ? "已經平了" : `${r.P.length} 個人`;
}
function splitText(T) {
  const r = splitCalc(T);
  let t = `${T.title} 分帳（台幣，四捨五入到元）\n合計 NT$${money(Math.round(r.total))}，${r.P.length} 個人\n`;
  r.P.forEach(x => { t += `${x}：付了 ${money(Math.round(r.paid[x]))}，該付 ${money(Math.round(r.owe[x]))}\n`; });
  t += r.moves.length ? "\n要轉的錢：\n" + r.moves.map(m => `${m.from} → ${m.to}　NT$${money(m.a)}`).join("\n") : "\n大家都平了，不用轉錢。";
  if (r.miss) t += `\n（有 ${r.miss} 筆當地幣還沒有匯率，沒算進來）`;
  return t + "\n（用「行程規劃」記的帳）";
}
function splitSheet() {
  const T = S.trip, k = kitOf(T), P = splitPeople(T);
  const r = splitCalc(T);
  let h = `<div class="dl-h" style="margin-top:0">一起去的人</div><div class="dl-chips" style="flex-wrap:wrap">${P.map((x, i) => `<span class="dl-chip"><button class="nm" data-ren="${i}" style="border:0;background:none;color:inherit;font:inherit;padding:0">${esc(x)}</button>${P.length > 1 ? `<button class="x" data-del="${i}" aria-label="拿掉 ${esc(x)}" style="border:0;background:none;color:inherit;font:inherit;padding:0 0 0 4px">✕</button>` : ""}</span>`).join("")}</div>
    <div class="addline"><input class="inp" id="sp-new" maxlength="10" placeholder="加一個人，例如 小美" enterkeyhint="done"><button class="btn main small" id="sp-add">加入</button></div>
    ${splitSheet.ren != null && P[splitSheet.ren] != null ? `<div class="addline"><input class="inp" id="sp-ren" maxlength="10" value="${esc(P[splitSheet.ren])}"><button class="btn main small" id="sp-ren-ok">改名</button></div>` : ""}
    <p class="hint">點名字可以改名。只有一個人時，記帳不會問誰付的。</p>`;
  if (P.length >= 2) {
    if (!k.exp.length) h += `<p class="s">還沒有記帳。到「💰 記帳」記一筆時，選誰付的、哪些人分就好。</p>`;
    else {
      h += `<div class="dl-h">每個人</div><div class="dl-group">${P.map(x => { const b = Math.round(r.paid[x] - r.owe[x]); return `<div class="dl-row"><div class="dl-grow"><b>${esc(x)}</b><small>付了 NT$${money(Math.round(r.paid[x]))} · 該付 NT$${money(Math.round(r.owe[x]))}</small></div><span class="dl-pill ${b > 0 ? "green" : b < 0 ? "red" : ""}">${b > 0 ? "要收 " + money(b) : b < 0 ? "要給 " + money(-b) : "平了"}</span></div>`; }).join("")}</div>`;
      h += `<div class="dl-h">要轉的錢（最少次數）</div><div class="dl-group">${r.moves.length ? r.moves.map(m => `<div class="dl-row"><div class="dl-grow"><b>${esc(m.from)} → ${esc(m.to)}</b></div><b>NT$${money(m.a)}</b></div>`).join("") : `<div class="dl-row">大家都平了，不用轉錢。</div>`}</div>`;
      if (r.miss) h += `<p class="hint">有 ${r.miss} 筆當地幣還沒有匯率，沒算進來。到「💱 匯率」更新或自己輸入就會算。</p>`;
      h += `<button class="btn main wide" id="sp-share" style="margin-top:8px">${window.AndroidBridge && AndroidBridge.shareText ? "分享結算給大家" : "複製結算"}</button>`;
    }
  }
  sheetOpen("👥 多人分帳", h, box => {
    const add = () => {
      const v = box.querySelector("#sp-new").value.trim().slice(0, 10);
      if (!v) return; if (P.includes(v)) { toast("已經有這個名字了"); return; }
      if (P.length >= 12) { toast("最多 12 個人"); return; }
      k.ppl = P.concat(v); persist(T, true); splitSheet(); if (S.tab === "go") keepScroll();
    };
    box.querySelector("#sp-add").addEventListener("click", add);
    box.querySelector("#sp-new").addEventListener("keydown", e => { if (e.key === "Enter") add(); });
    box.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", () => {
      const n = P[+b.dataset.del];
      if (k.exp.some(e => e.by === n || (Array.isArray(e.for) && e.for.includes(n)))) { toast(`${n} 有記帳，先把那幾筆改掉再拿掉`); return; }
      k.ppl = P.filter(x => x !== n); persist(T, true); splitSheet(); if (S.tab === "go") keepScroll();
    }));
    box.querySelectorAll("[data-ren]").forEach(b => b.addEventListener("click", () => { splitSheet.ren = +b.dataset.ren; splitSheet(); setTimeout(() => { const i = $("#sp-ren"); if (i) i.focus(); }, 50); }));
    const ok = box.querySelector("#sp-ren-ok");
    if (ok) ok.addEventListener("click", () => {
      const old = P[splitSheet.ren], v = box.querySelector("#sp-ren").value.trim().slice(0, 10);
      splitSheet.ren = null;
      if (!v || v === old) { splitSheet(); return; }
      if (P.includes(v)) { toast("已經有這個名字了"); splitSheet(); return; }
      k.ppl = P.map(x => x === old ? v : x);
      k.exp.forEach(e => { if (e.by === old) e.by = v; if (Array.isArray(e.for)) e.for = e.for.map(x => x === old ? v : x); });
      if (S.expBy === old) S.expBy = v;
      persist(T, true); splitSheet(); if (S.tab === "go") keepScroll();
    });
    const sh = box.querySelector("#sp-share");
    if (sh) sh.addEventListener("click", () => {
      const t = splitText(T);
      if (window.AndroidBridge && AndroidBridge.shareText) AndroidBridge.shareText(T.title + " 分帳", t);
      else copyText(t).then(ok => toast(ok ? "結算複製好了，可以貼給大家" : "這支手機不讓複製"));
    });
  });
}
