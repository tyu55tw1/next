/* 翻頁閱讀器。
   - 一篇文章用 CSS 多欄排版：每一欄剛好一個頁面大，第 p 頁就是把整篇往左移 p 欄。
   - 翻頁：手指從右邊往左拉，頁角捲起來（Fold 算摺線和鏡射），放開時翻過去或彈回來。
   - 折疊螢幕打開（寬螢幕）時兩頁並排，像一本打開的書。 */
const Reader = (() => {
  const R = document.getElementById('reader');
  const stage = document.getElementById('stage');
  const measure = document.getElementById('measure');
  const hint = document.getElementById('rhint');
  const $t = document.getElementById('rtitle');
  let items = [], pos = { i: 0, p: 0 }, cache = new Map(), G = null, flip = null, anim = 0, onClose = null, hintT = 0, tocLabel = '目錄', onShown = null;
  // 第2版：只存標題的那種點開時自動抓全文、名詞查過一次就記住
  const tried = new Set(), termAsked = new Set(), shown = new Set();
  const FONTS = ['s', 'm', 'l', 'xl'];

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeSrc = s => /^img\/[0-9a-f]{6,40}\/\d+\.jpg$/.test(s || '') ? s : '';

  for (const b of R.querySelectorAll('.rb')) b.innerHTML = { close: IC.close, toc: IC.list, font: IC.font, fav: IC.bookmark, tts: IC.speaker, more: IC.more }[b.dataset.r];

  // ---------- 尺寸 ----------
  function geometry() {
    const w = stage.clientWidth || innerWidth, h = stage.clientHeight || innerHeight;
    const cs = getComputedStyle(document.documentElement);
    const st = parseFloat(cs.getPropertyValue('--st')) || 0, sb = parseFloat(cs.getPropertyValue('--sb')) || 0;
    const cfg = App.cfg();
    const two = cfg.spread !== 'single' && w >= 700 && w / h >= 0.9;
    const pw = two ? Math.floor(w / 2) : w;
    const px = pw < 420 ? 22 : pw < 600 ? 30 : 38;
    const top = st + 12, bot = sb + 10;
    const bw = pw - px * 2;
    const bh = Math.floor(h - top - 36 - bot - 32);
    G = { w, h, pw, px, top, bot, bw, bh, two, gap: 48 };
    const v = R.style;
    v.setProperty('--pw', pw + 'px'); v.setProperty('--ph', h + 'px'); v.setProperty('--px', px + 'px');
    v.setProperty('--top', top + 'px'); v.setProperty('--bot', bot + 'px'); v.setProperty('--bw', bw + 'px'); v.setProperty('--bh', bh + 'px');
    v.setProperty('--gap', G.gap + 'px');
  }

  // ---------- 文章排版 ----------
  const fmtTime = ms => {
    if (!ms) return '';
    const d = new Date(ms);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  /** 第 24 項：文章裡查得到維基的名詞變成可以點的字（每個名詞標前兩次）。文字先跳脫才加標記。 */
  function markTerms(html, terms, used) {
    if (!terms) return html;
    const keys = Object.keys(terms).filter(k => k.length >= 2).sort((x, y) => y.length - x.length);
    if (!keys.length) return html;
    const marks = [];
    for (const k of keys) {
      const ek = esc(k);
      if ((used[k] || 0) >= 2) continue;
      let at = 0, idx;
      while ((used[k] || 0) < 2 && (idx = html.indexOf(ek, at)) >= 0) {
        // 先換成記號：短的名詞就不會標進已經標過的長名詞裡面
        const tok = '\u0001' + marks.length + '\u0002';
        marks.push(`<span class="term" data-term="${esc(terms[k])}">${ek}</span>`);
        html = html.slice(0, idx) + tok + html.slice(idx + ek.length);
        at = idx + tok.length;
        used[k] = (used[k] || 0) + 1;
      }
    }
    return html.replace(/\u0001(\d+)\u0002/g, (_, n) => marks[+n]);
  }

  function articleHtml(a) {
    const h = [];
    const used = {};
    h.push('<header class="a-head">');
    h.push(`<div class="a-kick">${esc(a.cat || '')}<span> · ${esc(a.source || '')}</span></div>`);
    h.push(`<h1 class="a-title">${esc(a.title)}</h1>`);
    const meta = [a.kind === 'wiki' ? '知識卡' : fmtTime(a.pub), a.minutes ? `約 ${a.minutes} 分鐘` : ''].filter(Boolean).join(' · ');
    h.push(`<div class="a-meta">${esc(meta)}</div>`);
    h.push('</header>');
    if (a.lead && safeSrc(a.lead.src)) {
      const lh = Math.round(Math.min(G.bw * (a.lead.h || 9) / (a.lead.w || 16), G.bh * 0.42));
      h.push(`<figure class="a-lead"><img src="${a.lead.src}" style="width:${G.bw}px;height:${lh}px" alt="">${a.lead.cap ? `<figcaption>${esc(a.lead.cap)}</figcaption>` : ''}</figure>`);
    }
    if (a.summary && a.summary.length) {
      h.push(`<div class="a-sum"><div class="lbl">重點<small>${a.sumBy === 'ai' ? 'Gemini 整理' : '取自前言'}</small></div><ol>`);
      for (const s of a.summary) h.push(`<li>${esc(s)}</li>`);
      h.push('</ol></div>');
    }
    if (!a.full) {
      const why = a.lazy || /(^|,)rt(,|$)/.test(a.tags || '') ? (tried.has(a.id) ? '這則抓不到全文：可能要付費訂閱，或網站擋住了。' : '正在抓全文…（只先存了標題和前言）')
        : '這則只拿得到前言：可能要付費訂閱，或網站暫時擋住了。';
      h.push(`<div class="a-note">${why}`
        + '<div class="acts"><button data-act="refetch">再抓一次</button>' + (a.url ? '<button class="g" data-act="open">看原文</button>' : '') + '</div></div>');
    }
    // 第 14 項：同一件事好幾家有報 → 切換看各家的寫法
    if (a.alts && a.alts.length) {
      h.push(`<div class="a-alts"><span>各家寫法</span><button class="on">${esc(a.source)}</button>` + a.alts.slice(0, 8).map((x, k) => `<button data-act="alt:${k}">${esc(x.source)}</button>`).join('') + '</div>');
    }
    // 第 15 項：事件串
    if (a.thread) h.push(`<div class="a-thread"><button data-act="thread">🧵 這件事的前因後果（事件串）</button></div>`);
    let inList = false;
    for (const b of a.blocks || []) {
      if (b.t !== 'li' && inList) { h.push('</ul>'); inList = false; }
      if (b.t === 'p') h.push(`<p>${markTerms(esc(b.x), a.terms, used)}</p>`);
      else if (b.t === 'h') h.push(`<h2 class="sh">${esc(b.x)}</h2>`);
      else if (b.t === 'q') h.push(`<blockquote>${esc(b.x)}</blockquote>`);
      else if (b.t === 'li') { if (!inList) { h.push('<ul class="li">'); inList = true; } h.push(`<li>${esc(b.x)}</li>`); }
      else if (b.t === 'img' && safeSrc(b.src)) {
        // 圖片大小先算好（不等圖片載入），分頁才會準
        let iw = G.bw, ih = iw * (b.h || 3) / (b.w || 4);
        if (ih > G.bh * 0.52) { ih = G.bh * 0.52; iw = ih * (b.w || 4) / (b.h || 3); }
        h.push(`<figure><img src="${b.src}" style="width:${Math.round(iw)}px;height:${Math.round(ih)}px" alt="">${b.cap ? `<figcaption>${esc(b.cap)}</figcaption>` : ''}</figure>`);
      }
    }
    if (inList) h.push('</ul>');
    const end = a.kind === 'wiki' ? esc(a.license || '內容取自中文維基百科，依 CC BY-SA 4.0 授權。')
      : `來源：${esc(a.source)}${a.pub ? '，' + esc(fmtTime(a.pub)) + ' 發布' : ''}。整篇內容是這支手機在早上幫你抓下來的，只給你自己看。`;
    h.push(`<div class="a-end">${end}</div><i class="endmark"></i>`);
    return h.join('');
  }

  /** 拿第 i 篇（含頁數），沒排版過就先排。 */
  function art(i) {
    if (i < 0 || i >= items.length) return null;
    let c = cache.get(i);
    if (c) return c;
    const a = Native.item(items[i].id) || Object.assign({ blocks: [], full: false }, items[i]);
    const html = articleHtml(a);
    measure.innerHTML = `<div class="flow ${a.kind === 'wiki' ? 'wiki' : ''}" style="position:relative">${html}</div>`;
    const flow = measure.firstChild;
    const fr = flow.getBoundingClientRect();
    const mark = flow.querySelector('.endmark').getBoundingClientRect();
    const step = G.bw + G.gap;
    const bySentinel = Math.floor((mark.left - fr.left + 2) / step) + 1;
    const byScroll = Math.round((flow.scrollWidth + G.gap) / step);
    c = { a, html, n: Math.max(1, mark.height || mark.left ? bySentinel : byScroll) };
    measure.innerHTML = '';
    cache.set(i, c);
    // 只留附近幾篇，省記憶體
    for (const k of cache.keys()) if (Math.abs(k - i) > 3) cache.delete(k);
    return c;
  }

  function pageEl(i, p, side) {
    const el = document.createElement('div');
    el.className = 'page ' + side;
    const c = art(i);
    if (!c || p >= c.n) {
      el.classList.add('blank');
      const nx = items[i + 1];
      el.innerHTML = `<div class="endnote">${nx ? `<span>往下翻</span><b>${esc(nx.title)}</b>` : '<b>都看完了</b><span>明天早上會有新的內容</span>'}</div>`;
      return el;
    }
    const a = c.a;
    el.innerHTML = `<div class="ph ${p === 0 ? 'first' : ''}">${p === 0 ? '' : esc(a.title)}</div>`
      + `<div class="pb"><div class="flow ${a.kind === 'wiki' ? 'wiki' : ''}" style="transform:translateX(${-p * (G.bw + G.gap)}px)">${c.html}</div></div>`
      + `<div class="pf"><span>${esc(a.source || '')}</span><b>${p + 1} / ${c.n}</b><span>第 ${i + 1} / ${items.length} ${a.kind === 'wiki' ? '篇' : '則'}</span></div>`;
    return el;
  }

  function view(ps) {
    const el = document.createElement('div');
    el.className = 'spread' + (G.two ? ' twopage' : '');
    if (G.two) {
      const l = pageEl(ps.i, ps.p, 'l'), r = pageEl(ps.i, ps.p + 1, 'r');
      el.append(l, r);
      return { el, left: l, right: r };
    }
    const r = pageEl(ps.i, ps.p, 'r');
    el.append(r);
    return { el, left: null, right: r };
  }

  function render() {
    stage.innerHTML = '';
    stage.append(view(pos).el);
    const it = items[pos.i];
    $t.textContent = it ? it.title : '';
    R.querySelector('[data-r="fav"]').innerHTML = it && it.fav ? IC.bookmarkf : IC.bookmark;
    R.querySelector('[data-r="fav"]').classList.toggle('on', !!(it && it.fav));
    // 記住讀到哪一頁（紀錄、繼續要用）；看到最後一頁就算讀完
    if (it) {
      const n = (art(pos.i) || { n: 1 }).n;
      const done = pos.p + step() >= n;
      it.page = pos.p; it.pages = n; it.readAt = Date.now();
      if (done) it.read = true;
      Native.progress(it.id, pos.p, n, done);
    }
    // 先排好下一篇和上一篇，翻過去時不會卡
    setTimeout(() => { if (!flip) { art(pos.i + 1); art(pos.i - 1); } }, 60);
    if (it) after(pos.i);
  }

  /** 第2版：每篇第一次出現時（記常看的類別、自動抓全文、查名詞）。 */
  async function after(i) {
    const it = items[i];
    const c = art(i);
    if (!it || !c) return;
    if (!shown.has(it.id)) { shown.add(it.id); if (onShown) try { onShown(it); } catch (e) { } }
    const a = c.a;
    // 只存標題的（即時、更多裡的）點開時才抓全文
    if (!a.full && !tried.has(a.id) && (a.lazy || /(^|,)rt(,|$)/.test(a.tags || ''))) {
      tried.add(a.id);
      const r = await Native.refetch(a.id);
      cache.delete(i);
      if (R.hidden || items[pos.i] !== it) return;
      if (r && r.full) { it.full = true; showHint('抓到全文了'); }
      if (!flip && !anim) { pos.p = Math.min(pos.p, art(i).n - 1); render(); }
      return;
    }
    // 名詞：每篇查一次（存在文章裡），查到就重畫這一頁
    if (a.kind === 'news' && !a.terms && !termAsked.has(a.id) && a.full) {
      termAsked.add(a.id);
      const t = await Native.terms(a.id);
      if (t && Object.keys(t).length && !R.hidden && items[pos.i] === it && !flip && !anim) {
        a.terms = t;
        const keep = pos.p;
        cache.delete(i);
        const n = art(i).n;
        pos.p = Math.min(keep, n - 1);
        if (G.two) pos.p -= pos.p % 2;
        render();
      }
    }
  }

  // ---------- 前後頁 ----------
  const step = () => G.two ? 2 : 1;
  function nextPos(ps) {
    const c = art(ps.i);
    if (c && ps.p + step() < c.n) return { i: ps.i, p: ps.p + step() };
    if (ps.i + 1 < items.length) return { i: ps.i + 1, p: 0 };
    return null;
  }
  function prevPos(ps) {
    if (ps.p - step() >= 0) return { i: ps.i, p: ps.p - step() };
    if (ps.i > 0) {
      const c = art(ps.i - 1);
      return { i: ps.i - 1, p: G.two ? Math.floor((c.n - 1) / 2) * 2 : c.n - 1 };
    }
    return null;
  }

  // ---------- 捲頁 ----------
  function strip(cls) {
    const s = document.createElement('div');
    s.className = 'curl-shadow ' + cls;
    return s;
  }

  function beginFlip(dir, topCorner) {
    const dst = dir > 0 ? nextPos(pos) : prevPos(pos);
    if (!dst) return false;
    // 往後翻 = 把上一頁「往前翻」的動作倒著播
    const A = view(dir > 0 ? pos : dst), B = view(dir > 0 ? dst : pos);
    stage.innerHTML = '';
    stage.append(B.el, A.el);
    const curl = A.right;
    const offX = G.two ? G.pw : 0;
    const wrap = document.createElement('div');
    wrap.className = 'fold-wrap';
    const holder = document.createElement('div');
    holder.style.cssText = `position:absolute;left:${offX}px;top:0;width:${G.pw}px;height:${G.h}px`;
    let back;
    if (G.two) {
      back = pageEl(dir > 0 ? dst.i : pos.i, dir > 0 ? dst.p : pos.p, 'l');   // 書頁的背面就是下一面的左頁
    } else {
      back = curl.cloneNode(true);   // 單頁：背面看得到一點點反過來的字
      const t = document.createElement('div');
      t.className = 'tint';
      back.append(t);
    }
    back.classList.add('curl-back');
    back.style.left = '0px';
    back.style.transformOrigin = '0 0';
    const shB = strip('sb');
    back.append(shB);
    holder.append(back);
    wrap.append(holder);
    stage.append(wrap);
    const shU = strip('su');
    B.right.append(shU);
    const cy = topCorner ? 0 : G.h;
    flip = { dir, dst, src: pos, curl, back, shB, shU, wrap, cy, P: null };
    return true;
  }

  function setStrip(el, M, nx, ny, width, alpha, grad) {
    const L = G.h * 2.2;
    const ang = Math.atan2(ny, nx);
    el.style.width = width + 'px';
    el.style.height = (L * 2) + 'px';
    el.style.background = grad.replace('A', alpha.toFixed(3));
    el.style.transform = `translate(${M.x}px,${M.y}px) rotate(${ang}rad) translate(0,${-L}px)`;
  }

  function draw(P) {
    const f = flip;
    f.P = P;
    const W = G.pw, H = G.h;
    const g = Fold.compute(P, W, H, f.cy);
    if (g.none) {
      f.curl.style.clipPath = '';
      f.back.style.visibility = 'hidden';
      f.shU.style.opacity = 0;
      return;
    }
    f.back.style.visibility = '';
    f.shU.style.opacity = 1;
    f.curl.style.clipPath = Fold.css(g.kept);
    const prog = Math.min(1, Math.max(0, (W - P.x) / (2 * W)));
    const a = 0.08 + 0.32 * Math.sin(prog * Math.PI);
    const width = Math.max(14, Math.min(90, g.L * 0.45));
    if (G.two) {
      f.back.style.transform = Fold.mat(g.RF);
      f.back.style.clipPath = Fold.css(Fold.mirror(g.folded, W));
      setStrip(f.shB, { x: W - g.M.x, y: g.M.y }, -g.n.x, g.n.y, width * 0.8, a * 0.7,
        'linear-gradient(to right, rgba(0,0,0,A), rgba(0,0,0,0))');
    } else {
      f.back.style.transform = Fold.mat(g.R);
      f.back.style.clipPath = Fold.css(g.folded);
      setStrip(f.shB, g.M, g.n.x, g.n.y, width * 0.8, a * 0.6,
        'linear-gradient(to right, rgba(0,0,0,A), rgba(255,255,255,0))');
    }
    setStrip(f.shU, g.M, g.n.x, g.n.y, width, a, 'linear-gradient(to right, rgba(0,0,0,A), rgba(0,0,0,0))');
    f.wrap.style.filter = `drop-shadow(${(-4 - 6 * prog).toFixed(1)}px 0 ${(6 + 8 * prog).toFixed(1)}px rgba(0,0,0,${(0.12 + 0.18 * Math.sin(prog * Math.PI)).toFixed(3)}))`;
  }

  const startP = () => ({ x: G.pw - 0.5, y: flip.cy - (flip.cy ? 0.5 : -0.5) });
  const endP = () => ({ x: -G.pw, y: flip.cy });

  function animate(to, ms, arc, done) {
    cancelAnimationFrame(anim);
    const from = Object.assign({}, flip.P), t0 = performance.now();
    const lift = (flip.cy ? -1 : 1) * G.h * arc;
    const tick = now => {
      const e = Math.min(1, (now - t0) / ms);
      const k = 1 - Math.pow(1 - e, 3);
      const P = Fold.constrain({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k + lift * Math.sin(Math.PI * k) }, G.pw, G.h, flip.cy);
      draw(e >= 1 ? to : P);
      if (e < 1) anim = requestAnimationFrame(tick);
      else { anim = 0; done(); }
    };
    anim = requestAnimationFrame(tick);
  }

  function endFlip(complete) {
    const f = flip;
    flip = null;
    if (complete) pos = f.dst;
    render();
  }

  /** 點一下翻頁（或音量鍵）：播完整的捲頁動畫。 */
  function go(dir) {
    if (flip || anim) return;
    if (!beginFlip(dir, false)) { showHint(dir > 0 ? (items.length ? '最後一頁了' : '') : '已經是第一頁'); return; }
    if (dir > 0) { draw(startP()); animate(endP(), 560, 0.1, () => endFlip(true)); }
    else { draw(endP()); animate(startP(), 560, 0.1, () => endFlip(true)); }
  }

  function showHint(s) {
    if (!s) return;
    hint.textContent = s;
    hint.classList.add('on');
    clearTimeout(hintT);
    hintT = setTimeout(() => hint.classList.remove('on'), 1400);
  }

  // ---------- 手勢 ----------
  let touch = null;
  stage.addEventListener('pointerdown', e => {
    if (anim || touch) return;
    touch = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), lx: e.clientX, lt: performance.now(), v: 0, drag: false, dir: 0, target: e.target };
    try { stage.setPointerCapture(e.pointerId); } catch (_) { }
  });
  stage.addEventListener('pointermove', e => {
    if (!touch || e.pointerId !== touch.id) return;
    const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
    const now = performance.now();
    if (now - touch.lt > 0) { touch.v = 0.6 * touch.v + 0.4 * ((e.clientX - touch.lx) / (now - touch.lt)); touch.lx = e.clientX; touch.lt = now; }
    if (!touch.drag) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 0.7) return;
      touch.dir = dx < 0 ? 1 : -1;
      const top = touch.y < G.h * 0.38;
      if (!beginFlip(touch.dir, top)) { touch.drag = 'none'; showHint(touch.dir > 0 ? '最後一頁了' : '已經是第一頁'); return; }
      touch.drag = true;
      R.classList.remove('chrome');
    }
    if (touch.drag !== true) return;
    const cy = flip.cy;
    let P = touch.dir > 0 ? { x: G.pw + dx * 1.15, y: cy + dy * 0.8 } : { x: -G.pw + dx * 2, y: cy + dy * 0.5 };
    P = Fold.constrain(P, G.pw, G.h, cy);
    if (touch.dir > 0 && P.x > G.pw - 0.5) P.x = G.pw - 0.5;
    draw(P);
  });
  const up = e => {
    if (!touch || e.pointerId !== touch.id) return;
    const t = touch;
    touch = null;
    const dx = e.clientX - t.x;
    if (t.drag === true) {
      const done = t.dir > 0 ? (dx < -G.pw * 0.22 || t.v < -0.45 && dx < -30) && t.v < 0.3 : (dx > G.pw * 0.22 || t.v > 0.45 && dx > 30) && t.v > -0.3;
      const goalEnd = t.dir > 0 ? done : !done;     // 往前翻成功 / 往後翻失敗 → 頁面最後是翻過去的狀態
      animate(goalEnd ? endP() : startP(), 360, 0, () => endFlip(done));
      return;
    }
    if (t.drag === 'none') { render(); return; }
    if (performance.now() - t.t > 600 || Math.abs(e.clientY - t.y) > 14) return;
    const term = t.target.closest && t.target.closest('.term');
    if (term) { showTerm(term.dataset.term, term.textContent); return; }
    const act = t.target.closest && t.target.closest('[data-act]');
    if (act) { doAct(act.dataset.act); return; }
    const x = e.clientX;
    if (x > G.w * 0.66) go(1);
    else if (x < G.w * 0.34) go(-1);
    else R.classList.toggle('chrome');
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', e => { if (touch && touch.drag === true) { touch = null; animate(flip.dir > 0 ? startP() : endP(), 250, 0, () => endFlip(false)); } else touch = null; });

  /** 點名詞：跳出一小段維基說明，不用離開文章。 */
  async function showTerm(title, word) {
    const card = App.sheet(word, '<div class="termbox muted">查詢中…</div>', el => {
      if (el.closest('[data-wk]')) { Native.openUrl(el.closest('[data-wk]').dataset.wk); return true; }
      return false;
    }, true);
    const s = await Native.wikiSummary(title);
    const box = card.querySelector('.termbox');
    if (!box) return;
    if (!s) { box.textContent = '暫時查不到（要連網）。'; return; }
    box.classList.remove('muted');
    box.innerHTML = `<b>${esc(s.title)}</b><p>${esc(s.text)}</p><div class="src">取自中文維基百科（CC BY-SA 4.0）</div>`
      + (/^https:\/\/zh\.wikipedia\.org\//.test(s.url) ? `<button class="btn gray" data-wk="${esc(s.url)}">到維基百科看全文</button>` : '');
  }

  /** 第 14 項：各家寫法（在底部選單裡看，不離開這篇）。 */
  async function showAlt(a, k) {
    const x = a.alts[k];
    const card = App.sheet(x.source + ' 的寫法', `<div class="altbox"><h3>${esc(x.title)}</h3><div class="muted">正在抓 ${esc(x.source)} 的原文…</div></div>`, el => {
      if (el.closest('[data-open]')) { Native.openUrl(el.closest('[data-open]').dataset.open); return true; }
      return false;
    }, true);
    const r = await Native.alt(x.url, x.source, x.title);
    const box = card.querySelector('.altbox');
    if (!box) return;
    const body = r && r.blocks && r.blocks.length ? r.blocks.map(b => b.t === 'h' ? `<h4>${esc(b.x)}</h4>` : b.t === 'li' ? `<p>・${esc(b.x)}</p>` : `<p>${esc(b.x)}</p>`).join('')
      : '<p class="muted">抓不到這家的全文（可能要付費或擋程式）。</p>';
    const url = r && r.url && /^https:\/\//.test(r.url) ? r.url : x.url;
    box.innerHTML = `<h3>${esc(x.title)}</h3><div class="muted small">${esc(x.source)}</div>${body}<button class="btn gray" data-open="${esc(url)}">看原文</button>`;
  }

  async function doAct(act) {
    const it = items[pos.i];
    if (!it) return;
    if (act.startsWith('alt:')) { const c = art(pos.i); if (c && c.a.alts) showAlt(c.a, +act.slice(4)); return; }
    if (act === 'thread') {
      const c = art(pos.i);
      const list = Native.list('thread:' + c.a.thread);
      if (list.length < 2) { showHint('事件串只有這一篇'); return; }
      App.sheet('事件串：前因後果', list.map((x, k) => `<button class="ir" data-k="${k}"><span class="tx">${x.id === it.id ? '<b>' : ''}${esc(x.title)}${x.id === it.id ? '</b>' : ''}<small>${esc(App.fmtDay(x.day))} · ${esc(x.source)}</small></span></button>`).join(''), el => {
        const b = el.closest('[data-k]');
        if (!b) return false;
        items = list.slice();
        cache.clear();
        tocLabel = '事件串';
        pos = { i: +b.dataset.k, p: 0 };
        render();
        return true;
      });
      return;
    }
    if (act === 'open') { const c = art(pos.i); if (c && c.a.url) Native.openUrl(c.a.url); }
    if (act === 'refetch') {
      showHint('正在重新抓這一則…');
      const a = await Native.refetch(it.id);
      cache.delete(pos.i);
      if (a && a.full) showHint('抓到全文了'); else showHint('還是只拿得到前言');
      pos.p = 0;
      render();
    }
  }

  // 上面的工具列
  R.querySelector('.rbar').addEventListener('click', e => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    const r = b.dataset.r, it = items[pos.i];
    if (r === 'close') close();
    if (r === 'fav' && it) {
      it.fav = !it.fav;
      Native.setFlag(it.id, 'fav', it.fav);
      render();
      showHint(it.fav ? '加到收藏了（不會被自動刪掉）' : '從收藏拿掉了');
    }
    if (r === 'font') {
      const cur = App.cfg().font || 'm';
      const nx = FONTS[(FONTS.indexOf(cur) + 1) % FONTS.length];
      App.saveCfg({ font: nx });
      R.dataset.font = nx;
      repaginate();
      showHint('字級：' + { s: '小', m: '中', l: '大', xl: '特大' }[nx]);
    }
    if (r === 'toc') toc();
    if (r === 'tts') { TTS.playList(items, pos.i); showHint('開始唸（螢幕關掉也會繼續）'); }
    if (r === 'more' && it) {
      const c = art(pos.i), a = c ? c.a : it;
      App.sheet(it.title.length > 26 ? it.title.slice(0, 25) + '…' : it.title,
        (a.url ? '<button class="ir" data-m="share"><span class="tx">分享原文網址<small>只分享網址，全文只存在你的手機</small></span></button>' : '')
        + (a.url ? '<button class="ir" data-m="open"><span class="tx">到原網站看</span></button>' : '')
        + (a.alts && a.alts.length ? '<button class="ir" data-m="alts"><span class="tx">各家寫法（' + (a.alts.length + 1) + ' 家）</span></button>' : '')
        + (a.thread ? '<button class="ir" data-m="thread"><span class="tx">事件串：前因後果</span></button>' : '')
        + '<button class="ir" data-m="refetch"><span class="tx">重新抓這一篇</span></button>', el => {
          const m = el.closest('[data-m]');
          if (!m) return false;
          const k = m.dataset.m;
          if (k === 'share') Native.share(a.title, a.url);
          if (k === 'open') Native.openUrl(a.url);
          if (k === 'refetch') setTimeout(() => doAct('refetch'), 50);
          if (k === 'thread') setTimeout(() => doAct('thread'), 50);
          if (k === 'alts') {
            setTimeout(() => App.sheet('各家寫法', [`<button class="ir" data-a="-1"><span class="tx"><b>${esc(a.source)}</b>（現在這篇）<small>${esc(a.title)}</small></span></button>`]
              .concat(a.alts.map((x, j) => `<button class="ir" data-a="${j}"><span class="tx">${esc(x.source)}<small>${esc(x.title)}</small></span></button>`)).join(''), e2 => {
              const b = e2.closest('[data-a]');
              if (!b) return false;
              if (+b.dataset.a >= 0) setTimeout(() => showAlt(a, +b.dataset.a), 50);
              return true;
            }), 50);
          }
          return true;
        });
    }
  });

  function toc() {
    App.sheet(tocLabel, items.map((it, k) => `<button class="ir" data-k="${k}"><span class="tx">${k === pos.i ? '<b>' : ''}${k + 1}. ${esc(it.title)}${k === pos.i ? '</b>' : ''}<small>${esc(it.cat)} · ${esc(it.source)}${it.read ? ' · 讀過' : ''}</small></span></button>`).join(''), el => {
      const b = el.closest('[data-k]');
      if (!b) return false;
      pos = { i: +b.dataset.k, p: 0 };
      render();
      R.classList.remove('chrome');
      return true;
    });
  }

  function repaginate() {
    const c = art(pos.i);
    const ratio = c ? pos.p / Math.max(1, c.n) : 0;
    geometry();
    cache.clear();
    const n = art(pos.i).n;
    let p = Math.min(n - 1, Math.round(ratio * n));
    if (G.two) p -= p % 2;
    pos.p = Math.max(0, p);
    render();
  }

  let rz = 0;
  addEventListener('resize', () => { if (R.hidden) return; clearTimeout(rz); rz = setTimeout(() => { if (!flip) repaginate(); }, 150); });

  /** list：這一疊（同一本書的章節）；i：從第幾篇；page：從第幾頁（-1 = 接著上次讀到的地方）。 */
  function open(list, i, page, closeCb, label, shownCb) {
    items = list.slice();
    onClose = closeCb;
    onShown = shownCb || null;
    R.hidden = false;
    R.dataset.font = App.cfg().font || 'm';
    R.classList.remove('chrome');
    tocLabel = label || '目錄';
    geometry();
    cache.clear();
    pos = { i: Math.max(0, Math.min(i, items.length - 1)), p: 0 };
    const it = items[pos.i];
    if (page === -1 && it && it.pages > 0 && it.page > 0 && !it.read) {
      // 字級或螢幕可能變了，照比例換算頁數
      const n = art(pos.i).n;
      let p = Math.min(n - 1, Math.round(it.page / it.pages * n));
      if (G.two) p -= p % 2;
      pos.p = Math.max(0, p);
    } else if (page > 0) {
      pos.p = Math.min(page, art(pos.i).n - 1);
      if (G.two) pos.p -= pos.p % 2;
    }
    render();
    showHint((G.two ? '雙頁' : '單頁') + (pos.p > 0 ? `・接著第 ${pos.p + 1} 頁` : '・從右往左拉翻頁'));
    Native.readerOpen(true);
    Native.immersive(true);
    if (!localStorage.getItem('tipFlip')) { localStorage.setItem('tipFlip', '1'); setTimeout(() => showHint('點螢幕中間叫出選單'), 1600); }
  }

  function close() {
    cancelAnimationFrame(anim);
    anim = 0;
    flip = null;
    R.hidden = true;
    stage.innerHTML = '';
    cache.clear();
    Native.readerOpen(false);
    Native.immersive(false);
    if (onClose) onClose();
  }

  /** 返回鍵：工具列開著先關工具列，不然關閉閱讀器。 */
  function back() {
    if (R.hidden) return false;
    if (R.classList.contains('chrome')) { R.classList.remove('chrome'); return true; }
    close();
    return true;
  }

  window.readerKey = d => { if (R.hidden) return false; go(d); return true; };
  addEventListener('keydown', e => {
    if (R.hidden) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') go(1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1);
    if (e.key === 'Escape') back();
  });

  return { open, close, back, isOpen: () => !R.hidden };
})();
