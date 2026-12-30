// 清理相簿（1.1 改版，照 FlipYear 的樣子）：
// 一個月的照片照日子排成一條弧線（左邊寫日期和大小，右邊是斜斜的照片），上下轉動；
// 正中間那張往右拖就「放一邊」（右邊紅色那條），相似照和連拍疊成一疊、最好的在上面，往右拖一疊＝只留最好的。
// 下面的「刪除」按鈕寫著可以省多少，按了系統會再確認一次，照片進系統垃圾桶（30 天內救得回來）。
// 看完一個月蓋「○月 已清理」章，留下的照片排回月曆、每天亮一顆星，可以存成卡片。
(function () {
  const C = window.Clean = {};
  const opt = () => store.get('opt', {});
  const V = () => window.Views;

  const coverOf = ym => { const a = DB.byMonth.get(ym) || []; const ph = a.filter(x => !x.v); const it = (ph.length ? ph : a)[Math.floor((ph.length ? ph : a).length / 2)]; return it ? thumb(it.k, 320) : ''; };

  // ───────── 清理分頁 ─────────
  C.tab = function (main) {
    const done = DB.done();
    const sug = DB.suggest();
    let saved = 0, nDone = 0;
    for (const k in done) { nDone++; saved += done[k].bytes || 0; }
    const months = [...DB.byMonth.keys()].sort().reverse();
    const byYear = {};
    for (const ym of months) (byYear[ym.slice(0, 4)] = byYear[ym.slice(0, 4)] || []).push(ym);
    const fu = DB.freeUp();
    const big = fmtBytes(fu.total).split(' ');
    const seg = (v, cls) => fu.total ? `<i class="${cls}" style="flex:${Math.max(0.04, v / fu.total).toFixed(3)}"></i>` : '';
    main.innerHTML = `<div class="clean">
      <div class="hero"><div class="h1">✦ 清理相簿</div><div class="h2">邊回憶 <span class="spark">✦</span></div><div class="h3">邊騰空間</div></div>
      ${fu.total ? `<div class="freeup"><p>大約可以省下</p><div class="fu-n"><b>${esc(big[0])}</b><em>${esc(big[1] || '')}</em></div>
        <div class="fu-bar">${seg(fu.vid, 'g')}${seg(fu.burst, 'y')}${seg(fu.shot, 'o')}</div>
        <div class="fu-l"><span class="g">長影片 ${fmtBytes(fu.vid)}</span><span class="y">連拍 ${fmtBytes(fu.burst)}</span><span class="o">截圖 ${fmtBytes(fu.shot)}</span></div></div>` : ''}
      ${sug ? `<button class="sug" data-ym="${sug.ym}"><img class="sug-bg" src="${esc(coverOf(sug.ym))}" alt=""><div class="sug-t"><small>建議先清</small><b>${+sug.ym.slice(0, 4)} 年 ${MON[+sug.ym.slice(5) - 1]}</b><span>${fmtN(sug.n)} 張・${fmtBytes(DB.monthBytes(sug.ym))}</span></div><span class="sug-go">✦ 清理</span></button>`
        : '<div class="sug"><div class="sug-t"><b>都清完了</b><span>這個月拍的，下個月再來清</span></div></div>'}
      <div class="cstat"><span>已清理 <b>${nDone}</b> 個月・省下 <b>${fmtBytes(saved)}</b></span><button class="btn sm ghost" data-a="trash">🗑 垃圾桶</button></div>
      ${Object.keys(byYear).sort().reverse().map(y => `<h4 class="yh" id="yh-${y}">${y}</h4><div class="mrows">${byYear[y].map(ym => {
        const a = DB.byMonth.get(ym), s = store.get('cs.' + ym), d = done[ym];
        let right = '';
        if (d) right = '<span class="mini-stamp">已清理</span>';
        else if (s && s.seen) right = `<span class="prog"><i style="width:${Math.round(100 * Math.min(1, s.seen / a.length))}%"></i></span>`;
        return `<button class="mrow ${d ? 'isdone' : ''}" data-ym="${ym}"><img loading="lazy" src="${esc(coverOf(ym))}" alt=""><div><b>${MON[+ym.slice(5) - 1]}</b><span>${fmtN(a.length)} 張・${fmtBytes(a.reduce((x, i) => x + i.s, 0))}</span></div>${right}</button>`;
      }).join('')}</div>`).join('')}
    </div>`;
    main.firstChild.addEventListener('click', e => {
      const t = e.target.closest('[data-a=trash]'); if (t) return C.trashView();
      const b = e.target.closest('[data-ym]'); if (b) C.open(b.dataset.ym);
    });
  };

  // ───────── 一個月的清理 ─────────
  C.open = function (ym) {
    const all = () => DB.byMonth.get(ym) || [];
    if (!all().length) return toast('這個月沒有照片');
    const key = 'cs.' + ym;
    const S = Object.assign({ dec: {}, simDone: false, groups: null, deleted: 0, saved: 0, seen: 0, sort: 'date' }, store.get(key, {}));
    const nPhoto = () => all().filter(it => !it.v).length;
    // 工廠加：1.0 清到一半的（沒存相似照）、或這個月又多拍了照片，重新找一次相似照（找過的會記得，很快）
    if (S.simDone && (!Array.isArray(S.groups) || nPhoto() > (S.simN == null ? 1e9 : S.simN))) S.simDone = false;
    for (const k in S.dec) if (!DB.byKey.has(k)) delete S.dec[k];
    const hist = [];
    const save = () => store.set(key, S);
    const y = +ym.slice(0, 4), m = +ym.slice(5);

    const n = el(`<div class="pagewrap cs"><div class="bar"><button class="back">‹ ${y}</button><h2>${MON[m - 1]}</h2><button class="ib" data-a="undo" title="復原">↶</button><button class="ib" data-a="sort" title="排序">⇅</button></div><div class="cs-body"></div></div>`);
    const L = Layers.push(n, { kind: 'page dark', onClose: () => { YB.shake(false); window.onShake = null; window.onSimProgress = null; App.render(); } });
    const body = $('.cs-body', n);
    $('.back', n).onclick = () => Layers.close(L);
    if (opt().shake !== false) YB.shake(true);
    window.onShake = () => { if (Layers.top() === L) undo(true); };
    $('[data-a=undo]', n).onclick = () => undo(false);
    $('[data-a=sort]', n).onclick = () => menu('排序', [
      { t: (S.sort === 'date' ? '✓ ' : '') + '照日期', f: () => { S.sort = 'date'; save(); wheel(); } },
      { t: (S.sort === 'size' ? '✓ ' : '') + '照大小（大的先）', f: () => { S.sort = 'size'; save(); wheel(); } },
      { t: (S.sort === 'sug' ? '✓ ' : '') + '建議（相似照、截圖、長影片先）', f: () => { S.sort = 'sug'; save(); wheel(); } }
    ]);

    const pending = () => all().filter(it => S.dec[it.k] === 'd');
    function undo(byShake) {
      const h = hist.pop();
      if (!h) { if (!byShake) toast('沒有可以復原的'); return; }
      for (const x of h) { if (x.prev) S.dec[x.k] = x.prev; else delete S.dec[x.k]; }
      save(); haptic(); toast(byShake ? '搖一搖：救回來了' : '復原了');
      if (ready) wheel(h[0] && h[0].k);
    }
    const setMany = (pairs) => { hist.push(pairs.map(([k]) => ({ k, prev: S.dec[k] }))); pairs.forEach(([k, v]) => { if (v) S.dec[k] = v; else delete S.dec[k]; }); save(); };

    let ready = false;

    // ── 先找相似照和連拍（存起來，下次不用再找）──
    async function sim() {
      body.innerHTML = `<div class="simload"><div class="spin"></div><p>正在找相似照和連拍…</p><p class="sub sp">0 / 0</p><button class="btn ghost sm" data-a="skip">先跳過</button></div>`;
      let skipped = false;
      $('[data-a=skip]', body).onclick = () => { skipped = true; S.simDone = true; S.groups = []; S.simN = nPhoto(); save(); ready = true; wheel(); };
      window.onSimProgress = (d, t) => { const s = $('.sp', body); if (s) s.textContent = `${d} / ${t}`; };
      const list = all().filter(it => !it.v).map(it => [it.k, it.t, it.w, it.h, it.f]);
      const r = await call('similar', JSON.stringify(list));
      if (skipped || !n.isConnected) return;
      S.groups = (r && r.groups || []).filter(g => g.length > 1);
      S.simDone = true; S.simN = nPhoto(); save();
      ready = true; wheel();
    }

    /** 這個月要轉的清單：單張照片和「一疊」相似照 */
    function entries() {
      const list = all();
      const inGroup = new Map();
      (S.groups || []).forEach((g, gi) => g.forEach(k => inGroup.set(k, gi)));
      const out = [], usedG = new Set();
      for (const it of list) {
        if (S.dec[it.k] === 'd') continue;
        const gi = inGroup.get(it.k);
        if (gi != null) {
          if (usedG.has(gi)) continue;
          const g = S.groups[gi].map(k => DB.byKey.get(k)).filter(x => x && S.dec[x.k] !== 'd');
          const resolved = S.groups[gi].every(k => S.dec[k]);
          if (g.length >= 2 && !resolved) { usedG.add(gi); out.push({ stack: true, gi, items: g, t: g[0].t, s: g.reduce((a, x) => a + x.s, 0) }); continue; }
        }
        out.push({ stack: false, it, items: [it], t: it.t, s: it.s });
      }
      if (S.sort === 'size') out.sort((a, b) => b.s - a.s);
      else if (S.sort === 'sug') {
        const rank = e => e.stack ? 0 : e.it.kind ? 1 : (e.it.v && e.it.d >= 60) ? 2 : 3;
        out.sort((a, b) => rank(a) - rank(b) || b.s - a.s);
      }
      return out;
    }

    let curIdx = 0;
    function wheel(focusKey) {
      const list = entries();
      const p = pending(), pb = p.reduce((s, x) => s + x.s, 0);
      body.innerHTML = `<div class="cwheel">
        <div class="cw-scroll"><div class="cw-view"></div>${list.map(() => '<div class="cw-snap"></div>').join('')}</div>
        <div class="gutter ${p.length ? 'has' : ''}"><span>放<br>一<br>邊</span><b>${p.length}</b></div>
        <div class="cw-foot">
          <button class="btn delbtn" data-a="rev" ${p.length ? '' : 'disabled'}>${p.length ? `刪除 ${fmtN(p.length)} 張・可省 ${fmtBytes(pb)}` : '往右拖照片＝放一邊'}</button>
          <button class="btn ghost sm" data-a="fin">這個月看完了</button>
        </div></div>`;
      const sc = $('.cw-scroll', body), view = $('.cw-view', body);
      if (!list.length) { view.innerHTML = '<div class="empty">這個月都整理好了<br><small>按「這個月看完了」蓋章</small></div>'; bindFoot(); return; }
      view.innerHTML = list.map((e, i) => {
        const it = e.items[0];
        const tag = e.stack ? `${e.items.length} 張相似` : DB.tag(it) || fmtBytes(it.s);
        const badge = e.stack ? `<span class="stk">⧉ ${e.items.length}</span>${it.f ? '' : '<span class="best">★</span>'}` : (DB.tag(it) ? `<span class="tg">${esc(DB.tag(it))}</span>` : '');
        return `<div class="cw-item" data-i="${i}">
          <div class="cw-date"><span class="tri">▶</span><b>${it.m}.${it.dd}</b><small>${esc(tag)}</small></div>
          <div class="cw-card ${e.stack ? 'stack' : ''}" data-i="${i}">${e.stack ? '<i class="s2"></i><i class="s1"></i>' : ''}<div class="cw-ph"><img data-src="${esc(thumb(it.k, 640))}" alt="">${it.v ? `<span class="vd">▶ ${fmtDur(it.d)}</span>` : ''}${it.f ? '<span class="fv">♥</span>' : ''}${badge}</div></div></div>`;
      }).join('');
      const items = $$('.cw-item', view);
      let SZ = 120, cur = -1;
      const geom = () => { SZ = Math.max(110, Math.round(Math.min(sc.clientHeight * 0.26, sc.clientWidth * 0.5))); sc.style.setProperty('--S', SZ + 'px'); sc.style.setProperty('--H', sc.clientHeight + 'px'); };
      const paint = () => {
        const pos = sc.scrollTop / SZ;
        items.forEach((it, i) => {
          const d = i - pos, a = Math.abs(d), im = it._im || (it._im = it.querySelector('img'));
          // 工廠加：只載入附近的照片，轉遠了就放掉（一個月上千張也不會把記憶體吃光）
          if (a <= 7) { if (!im.hasAttribute('src')) im.src = im.dataset.src; } else if (a > 16 && im.hasAttribute('src')) im.removeAttribute('src');
          if (a > 4) { it.style.visibility = 'hidden'; return; }
          it.style.visibility = '';
          const yy = d * SZ * 1.2 - Math.sign(d) * a * a * SZ * 0.04;
          it.style.transform = `translateY(${yy.toFixed(1)}px)`;
          it.style.zIndex = String(100 - Math.round(a * 10));
          it.style.opacity = String(Math.max(0, 1 - Math.max(0, a - 1) * 0.3));
          const c = it.querySelector('.cw-card');
          if (!c._drag) c.style.transform = `translateX(${(Math.pow(a, 1.25) * SZ * 0.2).toFixed(1)}px) rotate(${(d * 10).toFixed(1)}deg) scale(${(1 - Math.min(a, 3) * 0.12).toFixed(3)})`;
          it.querySelector('.cw-date').style.transform = `translateX(${(a * 10).toFixed(1)}px) rotate(${(d * 6).toFixed(1)}deg)`;
        });
        const c = Math.max(0, Math.min(list.length - 1, Math.round(pos)));
        if (c !== cur) {
          if (cur >= 0) haptic();
          cur = c; curIdx = c;
          items.forEach((it, i) => it.classList.toggle('on', i === c));
          // 看到哪裡（只在照日期排時算進度）
          if (S.sort === 'date') { const seen = all().filter(x => x.t <= list[c].t).length; if (seen > (S.seen || 0)) { S.seen = seen; save(); } }
        }
      };
      geom();
      let start = Math.min(curIdx, list.length - 1);
      if (focusKey) { const f = list.findIndex(e => e.items.some(x => x.k === focusKey)); if (f >= 0) start = f; }
      requestAnimationFrame(() => { geom(); sc.scrollTop = start * SZ; paint(); });
      sc.addEventListener('scroll', () => requestAnimationFrame(paint), { passive: true });

      // 往右拖正中間那張＝放一邊；點一下看大圖（一疊的話打開來挑）
      items.forEach((row, i) => {
        const card = row.querySelector('.cw-card');
        let sx = 0, sy = 0, on = false, mv = false, horiz = false, w = 1;
        card.addEventListener('pointerdown', e => { if (i !== cur) return; sx = e.clientX; sy = e.clientY; on = true; mv = false; horiz = false; w = sc.clientWidth; });
        card.addEventListener('pointermove', e => {
          if (!on) return;
          const dx = e.clientX - sx, dy = e.clientY - sy;
          if (!mv) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            mv = true; horiz = Math.abs(dx) > Math.abs(dy) && dx > 0;
            if (horiz) { card._drag = true; try { card.setPointerCapture(e.pointerId); } catch (x) { } } else { on = false; return; }
          }
          if (!horiz) return;
          card.style.transition = 'none';
          card.style.transform = `translateX(${Math.max(0, dx)}px) rotate(${Math.max(0, dx) / 25}deg)`;
          $('.gutter', body).classList.toggle('hot', dx > w * 0.25);
        });
        const end = e => {
          if (!on) return; on = false;
          const dx = e.clientX - sx;
          $('.gutter', body).classList.remove('hot');
          if (horiz && dx > w * 0.25) {
            card.style.transition = 'transform .22s ease-in, opacity .22s';
            card.style.transform = `translateX(${w}px) rotate(20deg) scale(.6)`; card.style.opacity = '0';
            const en = list[i];
            if (en.stack) setMany(en.items.map((x, j) => [x.k, j === 0 ? 'k' : 'd']));
            else setMany([[en.it.k, 'd']]);
            haptic();
            setTimeout(() => wheel(), 230);
            return;
          }
          card._drag = false; card.style.transition = 'transform .2s'; paint();
          setTimeout(() => card.style.transition = '', 220);
        };
        card.addEventListener('pointerup', end);
        card.addEventListener('pointercancel', () => { on = false; card._drag = false; paint(); });
        card.addEventListener('click', () => {
          if (mv) { mv = false; return; }
          if (i !== cur) { sc.scrollTo({ top: i * SZ, behavior: 'smooth' }); return; }
          const en = list[i];
          if (en.stack) stackSheet(en); else {
            const vl = list.filter(x => !x.stack).map(x => x.it), keys = vl.map(x => x.k);
            V().viewer(vl, keys.indexOf(en.it.k), { onClose: () => { if (n.isConnected && ready && keys.some(k => !DB.byKey.has(k))) wheel(); } });   // 工廠加：看大圖時刪掉的，轉盤上也拿掉
          }
        });
      });
      bindFoot();
    }
    function bindFoot() {
      const r = $('[data-a=rev]', body); if (r) r.onclick = () => { if (pending().length) review(); };
      const f = $('[data-a=fin]', body); if (f) f.onclick = () => { if (pending().length) review(true); else finishMonth(); };
    }

    /** 打開一疊：最好的在第一張（綠框），點別張改留那張 */
    function stackSheet(en) {
      let keep = en.items[0].k;
      const sn = el(`<div class="stack-sheet"><h3>${en.items.length} 張相似照</h3><p class="sub">建議留第一張（我的最愛、看得到臉、比較清楚的優先）。點一張改留那張。</p>
        <div class="grid">${en.items.map((x, j) => `<button class="th ${j === 0 ? 'keep' : ''}" data-k="${x.k}"><img src="${esc(thumb(x.k, 320))}" alt="">${j === 0 ? '<span class="best">最好的</span>' : ''}</button>`).join('')}</div>
        <div class="row"><button class="btn ghost" data-a="all">都留下</button><button class="btn primary" data-a="one">只留這張</button></div></div>`);
      const SL = Layers.push(sn, { kind: 'sheet' });
      sn.addEventListener('click', e => {
        const t = e.target.closest('.th[data-k]');
        if (t) { keep = t.dataset.k; $$('.th', sn).forEach(x => x.classList.toggle('keep', x === t)); haptic(); return; }
        const a = e.target.closest('[data-a]'); if (!a) return;
        if (a.dataset.a === 'all') setMany(en.items.map(x => [x.k, 'k']));
        else setMany(en.items.map(x => [x.k, x.k === keep ? 'k' : 'd']));
        Layers.close(SL); wheel(keep);
      });
    }

    // ── 確認要丟的 → 系統移到垃圾桶 ──
    function review(thenFinish) {
      const p = pending();
      const rn = el(`<div class="pagewrap"><div class="bar"><button class="back">‹</button><h2>放一邊的 ${p.length} 張</h2><span></span></div>
        <div class="scroll"><p class="sub">點一張可以改成留下。</p><div class="grid">${p.map(it => `<button class="th sel-del" data-k="${it.k}"><img loading="lazy" src="${esc(thumb(it.k, 320))}" alt="">${it.v ? `<span class="vd">▶ ${fmtDur(it.d)}</span>` : ''}<span class="x">✕</span></button>`).join('')}</div></div>
        <div class="rv-foot"><p class="sub">按下去手機會再跳一次系統確認。刪掉的照片 30 天內都救得回來（清理頁的「垃圾桶」）。</p><button class="btn danger big" data-a="go"></button></div></div>`);
      let fin = false;
      const RL = Layers.push(rn, { kind: 'page dark', onClose: () => { if (!fin) setTimeout(() => { if (n.isConnected && ready) wheel(); }, 0); } });   // 工廠改：按手機返回鍵也要重畫
      const upd = () => { const q = pending(); $('[data-a=go]', rn).textContent = q.length ? `刪除 ${q.length} 張・可省 ${fmtBytes(q.reduce((s, x) => s + x.s, 0))}` : '沒有要刪的'; $('h2', rn).textContent = `放一邊的 ${q.length} 張`; };
      upd();
      $('.back', rn).onclick = () => Layers.close(RL);
      $('.grid', rn).addEventListener('click', e => {
        const t = e.target.closest('[data-k]'); if (!t) return;
        const k = t.dataset.k;
        if (S.dec[k] === 'd') { setMany([[k, 'k']]); t.classList.remove('sel-del'); t.classList.add('kept'); }
        else { setMany([[k, 'd']]); t.classList.add('sel-del'); t.classList.remove('kept'); }
        upd();
      });
      $('[data-a=go]', rn).onclick = async () => {
        const q = pending(); if (!q.length) { fin = !!thenFinish; Layers.close(RL); if (thenFinish) finishMonth(); return; }
        const r = await mediaCall('trash', q.map(x => x.k));
        if (!r.ok) { if (r.why !== 'cancel') toast('沒有刪成功，照片都還在'); return; }
        const keys = r.done, ok = new Set(keys), bytes = q.reduce((s, x) => s + (ok.has(x.k) ? x.s : 0), 0);
        DB.remove(keys);
        keys.forEach(k => delete S.dec[k]);
        S.deleted = (S.deleted || 0) + keys.length; S.saved = (S.saved || 0) + bytes; save();
        hist.length = 0;
        fin = !!thenFinish && !pending().length;      // 分批時中途按取消：還有沒刪的，先不蓋章
        Layers.close(RL);
        if (fin) finishMonth(); else toast(`刪好了，省下 ${fmtBytes(bytes)}`);
      };
    }

    function finishMonth() {
      const list = all();
      const info = { seen: list.length + (S.deleted || 0), del: S.deleted || 0, bytes: S.saved || 0 };
      DB.markDone(ym, info);
      store.del(key);
      Layers.close(L);
      C.stamp(ym, info);
    }

    if (!S.simDone) sim(); else { ready = true; wheel(); }
  };

  // ───────── 「○月 已清理」章＋卡片 ─────────
  C.stamp = async function (ym, info) {
    const y = +ym.slice(0, 4), m = +ym.slice(5);
    const more = Math.floor((info.bytes || 0) / DB.avgPhoto());
    const n = el(`<div class="pagewrap stampwrap"><div class="bar"><button class="back">‹</button><h2></h2><span></span></div>
      <div class="scroll center"><div class="stamp-anim"><b>${MON[m - 1]}</b><span>已清理</span><small>${y}</small></div>
      <p class="big-p">${y} 年 ${MON[m - 1]}整理好了</p>
      <p class="sub">看過 ${fmtN(info.seen)} 張・刪掉 ${fmtN(info.del)} 張・省下 ${fmtBytes(info.bytes)}${more > 0 ? `<br>省下來的空間還能再拍大約 ${fmtN(more)} 張照片` : ''}</p>
      <div class="stamp-cal"></div>
      <img class="cardimg" alt="">
      <div class="row"><button class="btn ghost" data-a="save">存到相簿</button><button class="btn primary" data-a="share">分享卡片</button></div>
      <button class="btn ghost" data-a="ok">完成</button></div></div>`);
    const L = Layers.push(n, { kind: 'page dark' });
    haptic();
    // 留下來的照片排回這個月的月曆，每天亮一顆星
    V().monthPage($('.stamp-cal', n), y, m);
    $('.back', n).onclick = () => Layers.close(L);
    $('[data-a=ok]', n).onclick = () => Layers.close(L);
    let data = null;
    try { data = await C.card(ym, info); $('.cardimg', n).src = data; } catch (e) { }
    const name = `已清理_${y}_${pad(m)}.jpg`;
    $('[data-a=save]', n).onclick = async () => { if (!data) return toast('卡片還沒做好'); toast(await call('saveImage', data, name) ? '存到相簿了（圖片／年年相簿）' : '存不了'); };
    $('[data-a=share]', n).onclick = async () => { if (!data) return toast('卡片還沒做好'); if (!await call('shareImage', data, name)) toast('分享不了'); };
  };

  const loadImg = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

  /** 卡片：1080×1350 JPEG，黑底，上面月曆頁、紅色章、省下多少 */
  C.card = async function (ym, info) {
    const y = +ym.slice(0, 4), m = +ym.slice(5);
    const W = 1080, H = 1350;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    // 彩色大字
    g.textBaseline = 'top';
    const grad = g.createLinearGradient(80, 0, 700, 0); grad.addColorStop(0, '#FFC93C'); grad.addColorStop(0.5, '#7BD36B'); grad.addColorStop(1, '#6EC6FF');
    g.fillStyle = grad; g.font = '900 92px sans-serif'; g.fillText(`${MON[m - 1]}已清理`, 80, 70);
    g.fillStyle = '#fff'; g.font = '700 44px serif'; g.fillText(`${y}`, 84, 182);
    // 白色月曆頁
    const px = 80, py = 270, pw = 920, ph = 720;
    g.fillStyle = '#e9e5df'; g.beginPath(); g.roundRect ? g.roundRect(px + 22, py + 10, pw, ph, 32) : g.rect(px + 22, py + 10, pw, ph); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.roundRect ? g.roundRect(px, py, pw, ph, 32) : g.rect(px, py, pw, ph); g.fill();
    const accent = COLORS[m % COLORS.length];
    g.fillStyle = accent; g.font = '900 64px serif'; g.fillText(MON[m - 1], px + 40, py + 34);
    g.font = '900 72px serif'; g.textAlign = 'right'; g.fillText(pad(m), px + pw - 40, py + 26); g.textAlign = 'left';
    const days = new Date(y, m, 0).getDate(), start = new Date(y, m - 1, 1).getDay(), rows = Math.ceil((start + days) / 7);
    const gx = px + 36, gy = py + 150, cw = (pw - 72) / 7, ch = (ph - 190) / rows;
    g.fillStyle = '#999'; g.font = '28px sans-serif';
    for (let i = 0; i < 7; i++) g.fillText(WEEK[i], gx + i * cw + cw / 2 - 14, gy - 40);
    const covers = [];
    for (let d = 1; d <= days; d++) { const c = DB.dayCover(`${ym}-${pad(d)}`); covers.push(c && !c.v ? c : null); }
    const imgs = await Promise.all(covers.map(c => c ? loadImg(thumb(c.k, 160)) : Promise.resolve(null)));
    for (let d = 1; d <= days; d++) {
      const idx = start + d - 1, x = gx + (idx % 7) * cw + 3, yy = gy + Math.floor(idx / 7) * ch + 3, w = cw - 6, h = ch - 6;
      g.save(); g.beginPath(); g.roundRect ? g.roundRect(x, yy, w, h, 10) : g.rect(x, yy, w, h); g.clip();
      g.fillStyle = '#f0eee9'; g.fillRect(x, yy, w, h);
      const im = imgs[d - 1];
      if (im) { const s = Math.max(w / im.width, h / im.height); g.drawImage(im, x + (w - im.width * s) / 2, yy + (h - im.height * s) / 2, im.width * s, im.height * s); }
      g.restore();
      g.fillStyle = im ? '#fff' : '#999'; g.font = 'bold 22px sans-serif'; g.fillText(String(d), x + 7, yy + 6);
      if (im) { g.fillStyle = '#FFD23F'; g.font = '24px sans-serif'; g.fillText('★', x + w - 28, yy + h - 30); }
    }
    // 章
    g.save(); g.translate(860, 1120); g.rotate(-0.22);
    g.strokeStyle = 'rgba(230,50,50,.95)'; g.fillStyle = 'rgba(230,50,50,.95)';
    g.lineWidth = 10; g.beginPath(); g.arc(0, 0, 118, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 98, 0, Math.PI * 2); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 40px sans-serif'; g.fillText(MON[m - 1], 0, -44);
    g.font = 'bold 50px sans-serif'; g.fillText('已清理', 0, 8);
    g.font = 'bold 26px sans-serif'; g.fillText(String(y), 0, 56);
    g.restore();
    g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillStyle = '#fff'; g.font = 'bold 54px sans-serif'; g.fillText(`省下 ${fmtBytes(info.bytes)}`, 80, 1040);
    g.fillStyle = '#aaa'; g.font = '32px sans-serif'; g.fillText(`看過 ${fmtN(info.seen)} 張・刪掉 ${fmtN(info.del)} 張`, 80, 1112);
    g.fillStyle = '#777'; g.font = '30px sans-serif'; g.fillText('年年相簿', 80, H - 80);
    return cv.toDataURL('image/jpeg', 0.9);
  };

  // ───────── 垃圾桶（系統的最近刪除） ─────────
  C.trashView = async function () {
    const n = el(`<div class="pagewrap"><div class="bar"><button class="back">‹</button><h2>垃圾桶</h2><button class="selall">全選</button></div>
      <div class="scroll"><p class="sub">這裡是手機系統的垃圾桶：從這個 App 刪掉的都在這裡，時間到了系統會自動永久刪除。點照片勾選。</p><div class="tlist"><div class="spin"></div></div></div>
      <div class="rv-foot row"><button class="btn ghost" data-a="restore">救回來</button><button class="btn danger" data-a="kill">永久刪除</button></div></div>`);
    const L = Layers.push(n);
    $('.back', n).onclick = () => Layers.close(L);
    const sel = new Set();
    let rows = [];
    const host = $('.tlist', n);
    host.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.classList.add('broken'); }, true);
    const load = async () => {
      const r = await call('trashed');
      rows = (r && r.ok ? r.items : []).map(a => ({ k: a[0], t: a[1], s: a[2], v: a[0][0] === 'v', d: a[5], exp: a[8] }));
      sel.clear();
      const now = Date.now() / 1000;
      host.innerHTML = rows.length ? `<div class="grid">${rows.map(it => `<button class="th" data-k="${it.k}"><img loading="lazy" src="${esc(thumb(it.k, 320))}" alt="">${it.v ? '<span class="vd">▶</span>' : ''}<span class="exp">${it.exp ? Math.max(0, Math.ceil((it.exp - now) / 86400)) + ' 天' : ''}</span><span class="ck"></span></button>`).join('')}</div>`
        : '<div class="empty">垃圾桶是空的</div>';
      foot();
    };
    const foot = () => {
      const b = rows.filter(x => sel.has(x.k)).reduce((s, x) => s + x.s, 0);
      $('[data-a=restore]', n).textContent = sel.size ? `救回來（${sel.size}）` : '救回來';
      $('[data-a=kill]', n).textContent = sel.size ? `永久刪除（${fmtBytes(b)}）` : '永久刪除';
    };
    host.addEventListener('click', e => { const t = e.target.closest('[data-k]'); if (!t) return; const k = t.dataset.k; if (sel.has(k)) sel.delete(k); else sel.add(k); t.classList.toggle('sel', sel.has(k)); foot(); });
    $('.selall', n).onclick = () => { const all = sel.size < rows.length; sel.clear(); if (all) rows.forEach(x => sel.add(x.k)); $$('.th', host).forEach(t => t.classList.toggle('sel', sel.has(t.dataset.k))); foot(); };
    $('[data-a=restore]', n).onclick = async () => {
      if (!sel.size) return toast('先點照片勾選');
      const r = await mediaCall('restore', [...sel]);
      if (r && r.ok) { toast(`救回 ${r.done.length} 張`); await DB.load(); load(); App.render(); }
    };
    $('[data-a=kill]', n).onclick = async () => {
      if (!sel.size) return toast('先點照片勾選');
      if (!await ask(`永久刪除 ${sel.size} 張？`, '永久刪除後就救不回來了。', '永久刪除', true)) return;
      const r = await mediaCall('deleteForever', [...sel]);
      if (r && r.ok) { toast('永久刪除了'); load(); }
    };
    load();
  };
})();
