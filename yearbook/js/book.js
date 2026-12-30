// 3D 跨頁翻頁書（1.1 改版，照實體書的樣子）：
// 打開是左右兩頁的跨頁，書背在中間；還沒翻的頁疊在右邊、一張比一張往後，露出右上角的月份數字；
// 翻過的頁疊在左邊。手指左右拖，紙張以書背為軸跟著手指翻（中間會拱起來），放手停在最近的跨頁。
// 點左右疊起來的頁邊會直接翻到那裡。可以自動翻頁（一直循環，碰一下就停）。
//
// 用法：new FlipBook(容器, { spreads: 跨頁數, start, renderL(s, 容器), renderR(s, 容器), labelR(s), onPage(s), color })
//   跨頁 s 的左頁 = renderL(s)，右頁 = renderR(s)。
(function () {
  const NEAR = 2;     // 前後幾頁畫內容
  const SHOW = 7;     // 兩邊各露出幾張頁邊

  class FlipBook {
    constructor(host, o) {
      this.o = o; this.n = o.spreads; this.i = Math.max(0, Math.min(o.start || 0, this.n - 1)); this.pos = this.i;
      this.color = o.color || '#F2C230';
      this.root = el(`<div class="fan" style="--bc:${esc(this.color)}"><div class="fan-book"><div class="fan-base"></div><div class="fan-spine"></div></div></div>`);
      host.appendChild(this.root);
      this.book = $('.fan-book', this.root);
      this.base = $('.fan-base', this.root);   // 第 0 個跨頁的左頁（封面），一直墊在最下面
      this.leaves = [];
      for (let j = 0; j < this.n; j++) {
        const lf = el(`<div class="leaf" data-j="${j}"><div class="pg-face front"></div><div class="pg-face back"></div></div>`);
        this.book.appendChild(lf);
        this.leaves.push({ el: lf, front: lf.firstChild, back: lf.lastChild, drawn: false });
      }
      this.drawBox(this.base, 'L', 0);
      this.fit();
      if (window.ResizeObserver) new ResizeObserver(() => this.fit()).observe(this.root);
      this.layout(false);
      this.drag();
      this.root.addEventListener('click', e => {
        if (this.moved) { e.stopPropagation(); e.preventDefault(); this.moved = false; return; }
        const lf = e.target.closest('.leaf'); if (!lf) return;
        const j = +lf.dataset.j, s = this.i;
        if (j === s || j === s - 1) return;            // 正在看的兩頁：交給頁面自己處理
        e.stopPropagation(); e.preventDefault();
        this.go(j > s ? j : j + 1);
      }, true);
    }

    /** 一頁寬 P、高 1.6P；整本書寬 2P，兩邊再留頁邊 */
    fit() {
      const B = this.root.clientWidth, H = this.root.clientHeight;
      if (B <= 0 || H <= 0) return;
      const P = Math.floor(Math.min((B - 8) / 2.36, (H - 12) / 1.64));
      this.P = P;
      this.book.style.width = (2 * P) + 'px'; this.book.style.height = Math.round(P * 1.6) + 'px';
      this.root.style.setProperty('--P', P + 'px');
    }

    drawBox(box, side, s) {
      box.innerHTML = '';
      if (s < 0 || s >= this.n) { box.classList.add('blank'); return; }
      box.classList.remove('blank');
      const inner = document.createElement('div');
      inner.className = 'fb-in';
      box.appendChild(inner);
      (side === 'L' ? this.o.renderL : this.o.renderR)(s, inner);
    }
    /** 紙張 j：正面 = 跨頁 j 的右頁，背面 = 跨頁 j+1 的左頁 */
    ensure() {
      const c = Math.round(this.pos);
      this.leaves.forEach((lf, j) => {
        const near = j >= c - NEAR - 1 && j <= c + NEAR;
        if (near && !lf.drawn) { this.drawBox(lf.front, 'R', j); this.drawBox(lf.back, 'L', j + 1); lf.drawn = true; }
        else if (!near && (lf.drawn || !lf.front.firstChild)) {
          lf.front.innerHTML = `<div class="edge-num">${esc(this.o.labelR ? this.o.labelR(j) : '')}</div>`;
          lf.back.innerHTML = '';
          lf.drawn = false;
        }
      });
    }

    layout(anim) {
      this.ensure();
      const P = this.P || 200;
      this.leaves.forEach((lf, j) => {
        const s = lf.el.style;
        let a, tx, tz, op = 1, d;
        if (this.pos <= j) {                     // 還沒翻：疊在右邊
          d = j - this.pos;
          const k = Math.min(d, SHOW);
          a = -k * 1.2; tx = k * P * 0.035; tz = -k * P * 0.045;
          if (d > SHOW) op = Math.max(0, 1 - (d - SHOW));
        } else if (this.pos >= j + 1) {          // 翻過了：疊在左邊
          d = this.pos - j - 1;
          const k = Math.min(d, SHOW);
          a = -180 + k * 1.2; tx = -k * P * 0.035; tz = -k * P * 0.045;
          if (d > SHOW) op = Math.max(0, 1 - (d - SHOW));
        } else {                                 // 正在翻
          const f = this.pos - j;
          a = -180 * f; tx = 0; tz = Math.sin(f * Math.PI) * P * 0.28;
          d = 0;
        }
        if (d > SHOW + 2) { if (s.display !== 'none') s.display = 'none'; return; }     // 工廠加：很厚的書，看不到的頁不畫
        if (s.display) s.display = '';
        s.transition = anim ? 'transform .5s cubic-bezier(.3,.75,.3,1), opacity .3s' : 'none';
        s.transform = `translate3d(${tx.toFixed(1)}px,0,${tz.toFixed(1)}px) rotateY(${a.toFixed(2)}deg)`;
        s.opacity = String(op);
        s.visibility = op <= 0 ? 'hidden' : '';
        s.zIndex = String(this.pos <= j ? 1000 - j : 1000 - Math.round((this.pos - j) * 10));
      });
      // 書往翻的那邊微微轉一點，看起來比較立體
      this.base.style.opacity = this.pos < 0.02 ? '1' : '1';
    }

    setColor(c) { this.color = c; this.root.style.setProperty('--bc', c); }
    refresh() { this.drawBox(this.base, 'L', 0); this.leaves.forEach(l => l.drawn = false); this.layout(false); }
    go(j, quiet) {
      j = Math.max(0, Math.min(j, this.n - 1));
      if (j === this.i) return;
      this.i = j; this.pos = j;
      if (!quiet) haptic();
      this.layout(true);
      if (this.o.onPage) this.o.onPage(j);
    }
    next() { this.go(this.i + 1); }
    prev() { this.go(this.i - 1); }

    /** 自動翻頁：一直循環，手指碰到書就停 */
    auto(on) {
      clearInterval(this._auto); this._auto = null;
      if (on) this._auto = setInterval(() => this.go(this.i >= this.n - 1 ? 0 : this.i + 1, true), 2300);
      if (this.o.onAuto) this.o.onAuto(!!on);
    }
    get autoOn() { return !!this._auto; }

    drag() {
      let sx = 0, sy = 0, st = 0, on = false, pid = null, base = 0, lastTick = 0;
      const s = this.root;
      this.moved = false;
      s.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        if (this._auto) this.auto(false);
        sx = e.clientX; sy = e.clientY; st = performance.now(); on = true; this.moved = false; pid = e.pointerId; base = this.i; lastTick = base;
      });
      s.addEventListener('pointermove', e => {
        if (!on || e.pointerId !== pid) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (!this.moved) {
          if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) { if (Math.abs(dy) > 14) on = false; return; }
          this.moved = true;
          try { s.setPointerCapture(pid); } catch (x) { }
        }
        this.pos = Math.max(-0.15, Math.min(this.n - 0.85, base - dx / ((this.P || 200) * 1.6)));
        const tick = Math.round(this.pos);
        if (tick !== lastTick) { lastTick = tick; haptic(); }
        this.layout(false);
      });
      const up = e => {
        if (!on || e.pointerId !== pid) return;
        on = false;
        if (!this.moved) return;
        const dx = e.clientX - sx, dt = performance.now() - st;
        let t = Math.round(this.pos);
        if (dt < 280 && Math.abs(dx) > 30 && t === base) t = base + (dx < 0 ? 1 : -1);   // 快速一撥也翻一頁
        t = Math.max(0, Math.min(this.n - 1, t));
        const changed = t !== this.i;
        this.i = t; this.pos = t;
        this.layout(true);
        if (changed && this.o.onPage) this.o.onPage(t);
      };
      s.addEventListener('pointerup', up);
      s.addEventListener('pointercancel', () => { if (on) { on = false; this.pos = this.i; this.layout(true); } });
    }
  }
  window.FlipBook = FlipBook;
})();
