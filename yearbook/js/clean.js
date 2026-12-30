// 按月清理：先處理相似照／連拍（一堆只留最好的），再一張一張滑（左滑丟掉、右滑留下），
// 最後一次確認、交給系統移到垃圾桶。清完一個月蓋「已清理」章，可以存成卡片。
(function () {
  const C = window.Clean = {};
  const opt = () => store.get('opt', {});

  // ───────── 清理分頁 ─────────
  C.tab = function (main) {
    const done = DB.done();
    const sug = DB.suggest();
    let saved = 0, nDone = 0;
    for (const k in done) { nDone++; saved += done[k].bytes || 0; }
    const months = [...DB.byMonth.keys()].sort().reverse();
    const byYear = {};
    for (const ym of months) (byYear[ym.slice(0, 4)] = byYear[ym.slice(0, 4)] || []).push(ym);
    main.innerHTML = `<div class="clean">
      ${sug ? `<div class="sug"><div><small>建議先清</small><b>${+sug.ym.slice(0, 4)} 年 ${+sug.ym.slice(5)} 月</b><span>${fmtN(sug.n)} 張・${fmtBytes(DB.monthBytes(sug.ym))}</span></div><button class="btn primary" data-ym="${sug.ym}">開始</button></div>`
        : '<div class="sug"><div><b>都清完了</b><span>這個月拍的，下個月再來清</span></div></div>'}
      <div class="cstat"><span>已清理 <b>${nDone}</b> 個月・省下 <b>${fmtBytes(saved)}</b></span><button class="btn sm ghost" data-a="trash">🗑 垃圾桶</button></div>
      ${Object.keys(byYear).sort().reverse().map(y => `<h4 class="yh">${y}</h4><div class="mrows">${byYear[y].map(ym => {
        const a = DB.byMonth.get(ym), s = store.get('cs.' + ym), d = done[ym];
        let right = '';
        if (d) right = '<span class="mini-stamp">已清理</span>';
        else if (s && s.dec) { const k = Object.keys(s.dec).length; right = `<span class="prog"><i style="width:${Math.round(100 * Math.min(1, k / a.length))}%"></i></span>`; }
        return `<button class="mrow" data-ym="${ym}"><b>${+ym.slice(5)} 月</b><span>${fmtN(a.length)} 張・${fmtBytes(a.reduce((x, i) => x + i.s, 0))}</span>${right}</button>`;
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
    const S = store.get(key, { dec: {}, simDone: false, deleted: 0, saved: 0 });
    // 已經不在相簿裡的（別的地方刪掉了）就不算
    for (const k in S.dec) if (!DB.byKey.has(k)) delete S.dec[k];
    const hist = [];
    const save = () => store.set(key, S);
    const y = +ym.slice(0, 4), m = +ym.slice(5);

    const n = el(`<div class="pagewrap cs"><div class="bar"><button class="back">‹</button><h2>${y} 年 ${m} 月</h2><button class="pend"></button></div><div class="cs-body"></div></div>`);
    const L = Layers.push(n, {
      onClose: () => { YB.shake(false); window.onShake = null; window.onSimProgress = null; App.render(); }
    });
    const body = $('.cs-body', n);
    $('.back', n).onclick = () => Layers.close(L);
    $('.pend', n).onclick = () => review();
    if (opt().shake !== false) YB.shake(true);
    window.onShake = () => { if (Layers.top() === L) undo(true); };

    const pending = () => all().filter(it => S.dec[it.k] === 'd');
    const updPend = () => {
      const p = pending(), b = p.reduce((s, x) => s + x.s, 0);
      $('.pend', n).innerHTML = p.length ? `待刪 <b>${p.length}</b>・${fmtBytes(b)}` : '待刪 0';
    };
    const decide = (k, v) => { hist.push({ k, prev: S.dec[k] }); S.dec[k] = v; save(); updPend(); };
    function undo(byShake) {
      const h = hist.pop();
      if (!h) { if (!byShake) toast('沒有可以復原的'); return; }
      const ks = h.g || [h];
      for (const x of ks) { if (x.prev) S.dec[x.k] = x.prev; else delete S.dec[x.k]; }
      save(); updPend(); haptic(); toast(byShake ? '搖一搖：復原了' : '復原了');
      if (phase === 'deck' || phase === 'finish') deck(); else if (phase === 'groups') groupsView();
    }
    let phase = '', groups = [];
    updPend();

    // ── 第一步：相似照和連拍 ──
    async function sim() {
      phase = 'sim';
      body.innerHTML = `<div class="simload"><div class="spin"></div><p>正在找相似照和連拍…</p><p class="sub sp">0 / 0</p><button class="btn ghost sm" data-a="skip">先跳過</button></div>`;
      let skipped = false;
      $('[data-a=skip]', body).onclick = () => { skipped = true; S.simDone = true; save(); deck(); };
      window.onSimProgress = (d, t) => { const s = $('.sp', body); if (s) s.textContent = `${d} / ${t}`; };
      const list = all().filter(it => !it.v).map(it => [it.k, it.t, it.w, it.h, it.f]);
      const r = await call('similar', JSON.stringify(list));
      if (skipped || !Layers.top() || !n.isConnected) return;
      groups = (r && r.groups || []).map(g => g.filter(k => DB.byKey.has(k))).filter(g => g.length > 1);
      if (!groups.length) { S.simDone = true; save(); toast('這個月沒有相似照'); return deck(); }
      groupsView();
    }

    function groupsView() {
      phase = 'groups';
      groups = groups.map(g => g.filter(k => DB.byKey.has(k))).filter(g => g.length > 1);   // 看大圖時刪掉的拿掉
      const open = groups.filter(g => g.some(k => !S.dec[k]));
      const extra = (g) => g.slice(1).reduce((s, k) => s + (DB.byKey.get(k) || { s: 0 }).s, 0);
      body.innerHTML = `<div class="groups">
        <div class="g-top"><p><b>${groups.length}</b> 組相似照和連拍，最好的放在最上面（比較清楚、我的最愛優先）。點小張可以改留那張。</p>
          <div class="row"><button class="btn ghost sm" data-a="allbest">全部只留最好的</button><button class="btn primary sm" data-a="next">下一步：一張一張看 ›</button></div></div>
        ${groups.map((g, gi) => {
          const kept = g.filter(k => S.dec[k] === 'k'), del = g.filter(k => S.dec[k] === 'd');
          const doneG = !g.some(k => !S.dec[k]);
          return `<div class="grp ${doneG ? 'done' : ''}" data-g="${gi}">
            <div class="g-pics"><button class="g-main" data-k="${g[0]}"><img loading="lazy" src="${esc(thumb(g[0], 640))}" alt=""><span class="best">最好的</span></button>
            <div class="g-rest">${g.slice(1).map(k => `<button class="g-one ${S.dec[k] === 'd' ? 'x' : ''}" data-k="${k}"><img loading="lazy" src="${esc(thumb(k, 320))}" alt=""></button>`).join('')}</div></div>
            <div class="g-act">${doneG ? `<span>留 ${kept.length} 張、丟 ${del.length} 張</span><button class="btn sm ghost" data-a="reset">重選</button>`
              : `<span>${g.length} 張・只留一張省 ${fmtBytes(extra(g))}</span><button class="btn sm ghost" data-a="keepall">都留下</button><button class="btn sm primary" data-a="keep1">只留最好的</button>`}</div></div>`;
        }).join('')}
        ${open.length ? '' : '<p class="sub center">相似照都處理好了</p>'}</div>`;
    }
    const setGroup = (g, keeper) => {
      const h = { g: g.map(k => ({ k, prev: S.dec[k] })) };
      hist.push(h);
      g.forEach(k => { S.dec[k] = keeper === '*' || k === keeper ? 'k' : 'd'; });
      save(); updPend();
    };
    body.addEventListener('click', e => {
      if (phase !== 'groups') return;
      const a = e.target.closest('[data-a]');
      if (a && a.dataset.a === 'next') { S.simDone = true; save(); return deck(); }
      if (a && a.dataset.a === 'allbest') { groups.forEach(g => { if (g.some(k => !S.dec[k])) setGroup(g, g[0]); }); haptic(); return groupsView(); }
      const card = e.target.closest('.grp'); if (!card) return;
      const g = groups[+card.dataset.g];
      if (a) {
        if (a.dataset.a === 'keep1') setGroup(g, g[0]);
        else if (a.dataset.a === 'keepall') setGroup(g, '*');
        else if (a.dataset.a === 'reset') { hist.push({ g: g.map(k => ({ k, prev: S.dec[k] })) }); g.forEach(k => delete S.dec[k]); save(); updPend(); }
        haptic(); return groupsView();
      }
      const one = e.target.closest('.g-one');
      if (one) { const k = one.dataset.k; g.splice(g.indexOf(k), 1); g.unshift(k); return groupsView(); }   // 改成留這張
      const mn = e.target.closest('.g-main');
      if (mn) V.viewer(g.map(k => DB.byKey.get(k)).filter(Boolean), 0, { onClose: () => { if (phase === 'groups') groupsView(); } });
    });
    const V = window.Views;

    // ── 第二步：一張一張滑 ──
    function deck() {
      phase = 'deck';
      const list = all();
      const left = list.filter(it => !S.dec[it.k]);
      const seen = list.length - left.length;
      if (!left.length) return finishView();
      const cur = left[0], nxt = left[1];
      body.innerHTML = `<div class="deck">
        <div class="dk-prog"><span>看過 ${fmtN(seen)} / ${fmtN(list.length)}</span><i style="width:${(100 * seen / list.length).toFixed(1)}%"></i></div>
        <div class="dk-stack">
          ${nxt ? `<div class="card under"><img src="${esc(thumb(nxt.k, 1080))}" alt=""></div>` : ''}
          <div class="card top" data-k="${cur.k}"><img src="${esc(thumb(cur.k, 1080))}" alt="">
            <span class="lbl del">丟掉</span><span class="lbl keep">留下</span>
            ${cur.v ? `<button class="cplay">▶ ${fmtDur(cur.d)}</button>` : ''}
            <div class="cinfo">${esc(fmtTime(cur.t))}・${fmtBytes(cur.s)}${cur.f ? '・♥ 我的最愛' : ''}</div></div>
        </div>
        <div class="dk-btns"><button class="cb del" data-a="d" aria-label="丟掉">✕</button><button class="cb undo" data-a="u" aria-label="復原">↶</button><button class="cb keep" data-a="k" aria-label="留下">✓</button></div>
        <p class="hint">往左滑丟掉・往右滑留下${opt().shake !== false ? '・滑錯了搖一搖手機' : ''}</p></div>`;
      // 先載入後面幾張
      left.slice(2, 5).forEach(it => { const i = new Image(); i.src = thumb(it.k, 1080); });
      const card = $('.card.top', body);
      const fly = (v) => {
        card.style.transition = 'transform .25s ease-out, opacity .25s';
        card.style.transform = `translateX(${v === 'd' ? -130 : 130}%) rotate(${v === 'd' ? -18 : 18}deg)`;
        card.style.opacity = '0';
        decide(cur.k, v); haptic();
        setTimeout(deck, 200);
      };
      $('.dk-btns', body).onclick = e => {
        const b = e.target.closest('[data-a]'); if (!b) return;
        if (b.dataset.a === 'u') undo(false); else fly(b.dataset.a);
      };
      const pl = $('.cplay', card); if (pl) pl.onclick = e => { e.stopPropagation(); YB.play(cur.k); };
      let sx = 0, sy = 0, on = false, w = 1, mv = false;
      card.addEventListener('pointerdown', e => { if (e.target.closest('.cplay')) return; sx = e.clientX; sy = e.clientY; on = true; mv = false; w = card.clientWidth; try { card.setPointerCapture(e.pointerId); } catch (x) { } });
      card.addEventListener('pointermove', e => {
        if (!on) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (!mv && Math.abs(dx) < 6) return;
        mv = true;
        card.style.transition = 'none';
        card.style.transform = `translate(${dx}px,${dy * 0.25}px) rotate(${dx / 22}deg)`;
        $('.lbl.del', card).style.opacity = String(Math.max(0, Math.min(1, -dx / (w * 0.3))));
        $('.lbl.keep', card).style.opacity = String(Math.max(0, Math.min(1, dx / (w * 0.3))));
      });
      const end = e => {
        if (!on) return; on = false;
        const dx = e.clientX - sx;
        if (Math.abs(dx) > w * 0.28) return fly(dx < 0 ? 'd' : 'k');
        card.style.transition = 'transform .2s'; card.style.transform = '';
        $$('.lbl', card).forEach(l => l.style.opacity = '0');
        if (!mv) V.viewer([cur], 0, { onClose: () => { if (phase === 'deck' && !DB.byKey.has(cur.k)) { updPend(); if (all().length) deck(); else Layers.close(L); } } });
      };
      card.addEventListener('pointerup', end);
      card.addEventListener('pointercancel', () => { on = false; card.style.transform = ''; });
    }

    function finishView() {
      phase = 'finish';
      const p = pending(), b = p.reduce((s, x) => s + x.s, 0), list = all();
      body.innerHTML = `<div class="fin"><h3>這個月看完了</h3>
        <p>留下 <b>${fmtN(list.length - p.length)}</b> 張${p.length ? `，要丟 <b>${fmtN(p.length)}</b> 張，可以省 <b>${fmtBytes(b)}</b>` : '，沒有要丟的'}</p>
        ${p.length ? '<button class="btn primary big" data-a="rev">看一下要丟的，再刪除</button>' : '<button class="btn primary big" data-a="stamp">蓋上「已清理」章</button>'}
        <button class="btn ghost" data-a="undo">↶ 復原上一張</button></div>`;
      $('[data-a=undo]', body).onclick = () => undo(false);
      const r = $('[data-a=rev]', body); if (r) r.onclick = review;
      const s = $('[data-a=stamp]', body); if (s) s.onclick = () => finishMonth();
    }

    // ── 最後：確認要丟的 → 系統移到垃圾桶 ──
    function review() {
      const p = pending();
      const rn = el(`<div class="pagewrap"><div class="bar"><button class="back">‹</button><h2>要丟的 ${p.length} 張</h2><span></span></div>
        <div class="scroll"><p class="sub">點一張可以改成留下。</p><div class="grid">${p.map(it => `<button class="th sel-del" data-k="${it.k}"><img loading="lazy" src="${esc(thumb(it.k, 320))}" alt="">${it.v ? `<span class="vd">▶ ${fmtDur(it.d)}</span>` : ''}<span class="x">✕</span></button>`).join('')}</div></div>
        <div class="rv-foot"><p class="sub">按下去手機會再跳一次系統確認。移到垃圾桶的照片 30 天內都救得回來（清理頁的「垃圾桶」）。</p><button class="btn danger big" data-a="go"></button></div></div>`);
      const RL = Layers.push(rn);
      const upd = () => { const q = pending(); $('[data-a=go]', rn).textContent = q.length ? `移到垃圾桶（${q.length} 張・省 ${fmtBytes(q.reduce((s, x) => s + x.s, 0))}）` : '沒有要丟的'; $('h2', rn).textContent = `要丟的 ${q.length} 張`; };
      upd();
      $('.back', rn).onclick = () => Layers.close(RL);
      $('.grid', rn).addEventListener('click', e => {
        const t = e.target.closest('[data-k]'); if (!t) return;
        const k = t.dataset.k;
        if (S.dec[k] === 'd') { decide(k, 'k'); t.classList.remove('sel-del'); t.classList.add('kept'); }
        else { decide(k, 'd'); t.classList.add('sel-del'); t.classList.remove('kept'); }
        upd();
      });
      $('[data-a=go]', rn).onclick = async () => {
        const q = pending(); if (!q.length) { Layers.close(RL); return; }
        const r = await mediaCall('trash', q.map(x => x.k));
        if (!r.ok) { if (r.why !== 'cancel') toast('沒有刪成功，照片都還在'); return; }
        const keys = r.done, ok = new Set(keys), bytes = q.reduce((s, x) => s + (ok.has(x.k) ? x.s : 0), 0);
        DB.remove(keys);
        keys.forEach(k => delete S.dec[k]);
        S.deleted = (S.deleted || 0) + keys.length; S.saved = (S.saved || 0) + bytes; save();
        hist.length = 0; updPend();
        Layers.close(RL);
        const leftN = all().filter(it => S.dec[it.k] !== 'k').length;
        if (!leftN) finishMonth(); else { toast(`已移到垃圾桶，省下 ${fmtBytes(bytes)}`); deck(); }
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

    if (!S.simDone) sim(); else deck();
  };

  // ───────── 已清理的章＋卡片 ─────────
  C.stamp = async function (ym, info) {
    const y = +ym.slice(0, 4), m = +ym.slice(5);
    const n = el(`<div class="pagewrap stampwrap"><div class="bar"><button class="back">‹</button><h2>清完了</h2><span></span></div>
      <div class="scroll center"><div class="stamp-anim"><span>已清理</span><small>${y}.${pad(m)}</small></div>
      <p class="big-p">${y} 年 ${m} 月整理好了</p>
      <p class="sub">看過 ${fmtN(info.seen)} 張・刪掉 ${fmtN(info.del)} 張・省下 ${fmtBytes(info.bytes)}</p>
      <img class="cardimg" alt="">
      <div class="row"><button class="btn ghost" data-a="save">存到相簿</button><button class="btn primary" data-a="share">分享卡片</button></div>
      <button class="btn ghost" data-a="ok">完成</button></div></div>`);
    const L = Layers.push(n);
    haptic();
    $('.back', n).onclick = () => Layers.close(L);
    $('[data-a=ok]', n).onclick = () => Layers.close(L);
    let data = null;
    try { data = await C.card(ym, info); $('.cardimg', n).src = data; } catch (e) { }
    const name = `已清理_${y}_${pad(m)}.jpg`;
    $('[data-a=save]', n).onclick = async () => { if (!data) return toast('卡片還沒做好'); toast(await call('saveImage', data, name) ? '存到相簿了（圖片／年年相簿）' : '存不了'); };
    $('[data-a=share]', n).onclick = async () => { if (!data) return toast('卡片還沒做好'); if (!await call('shareImage', data, name)) toast('分享不了'); };
  };

  const loadImg = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

  /** 畫卡片：1080×1350 JPEG（base64） */
  C.card = async function (ym, info) {
    const y = +ym.slice(0, 4), m = +ym.slice(5);
    const W = 1080, H = 1350;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#F4EFE6'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#2B2622';
    g.font = 'bold 84px sans-serif'; g.textBaseline = 'top';
    g.fillText(`${y} 年 ${m} 月`, 80, 80);
    g.font = '44px sans-serif'; g.fillStyle = '#6B625A';
    g.fillText('相簿整理完成', 82, 190);
    // 照片拼貼：留下來的照片挑 6 張（每天一張）
    const days = {};
    for (const it of DB.byMonth.get(ym) || []) if (!it.v && !days[it.day]) days[it.day] = it;
    let pick = Object.values(days);
    if (pick.length > 6) { const step = pick.length / 6; pick = [...Array(6)].map((_, i) => pick[Math.floor(i * step)]); }
    const imgs = await Promise.all(pick.map(it => loadImg(thumb(it.k, 320))));
    const gx = 80, gy = 290, cw = 300, ch = 300, gap = 20;
    imgs.forEach((im, i) => {
      const x = gx + (i % 3) * (cw + gap), yy = gy + Math.floor(i / 3) * (ch + gap);
      g.save(); g.beginPath(); g.roundRect ? g.roundRect(x, yy, cw, ch, 18) : g.rect(x, yy, cw, ch); g.clip();
      g.fillStyle = '#DDD3C4'; g.fillRect(x, yy, cw, ch);
      if (im) { const s = Math.max(cw / im.width, ch / im.height); const w = im.width * s, h = im.height * s; g.drawImage(im, x + (cw - w) / 2, yy + (ch - h) / 2, w, h); }
      g.restore();
    });
    // 數字
    const sy = 950;
    const stat = (x, big, small) => { g.fillStyle = '#2B2622'; g.font = 'bold 64px sans-serif'; g.fillText(big, x, sy); g.fillStyle = '#6B625A'; g.font = '36px sans-serif'; g.fillText(small, x, sy + 80); };
    stat(80, fmtN(info.seen), '張看過');
    stat(420, fmtN(info.del), '張刪掉');
    stat(720, fmtBytes(info.bytes), '省下空間');
    // 印章
    g.save(); g.translate(870, 150); g.rotate(-0.22);
    g.strokeStyle = 'rgba(200,40,40,.88)'; g.fillStyle = 'rgba(200,40,40,.88)';
    g.lineWidth = 11; g.beginPath(); g.arc(0, 0, 118, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 98, 0, Math.PI * 2); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 58px sans-serif'; g.fillText('已清理', 0, -12);
    g.font = 'bold 30px sans-serif'; g.fillText(`${y}.${pad(m)}`, 0, 48);
    g.restore();
    g.fillStyle = '#9A8F84'; g.font = '32px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillText('年年相簿', 80, H - 70);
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
      rows = (r && r.ok ? r.items : []).map(a => ({ k: a[0], t: a[1], s: a[2], v: a[0][0] === 'v', d: a[5], exp: a[7] }));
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
