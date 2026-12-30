// 3D 翻頁書：一次看一頁，手指往左拖就把這頁翻過去（以書背為軸轉 180 度），往右拖翻回上一頁。
// 點頁面左右兩側的邊也能翻。頁面內容由 render(i, 容器) 畫。
(function () {
  class FlipBook {
    constructor(host, o) {
      this.o = o; this.n = o.pages; this.i = Math.max(0, Math.min(o.start || 0, this.n - 1));
      this.color = o.color || '#2F5D50';
      this.root = el(`<div class="fb" style="--bc:${esc(this.color)}">
        <div class="fb-stage">
          <div class="fb-edge"></div>
          <div class="fb-page fb-under"></div>
          <div class="fb-page fb-cur"></div>
          <div class="fb-shade"></div>
          <div class="fb-leaf"><div class="fb-page fb-front"></div><div class="fb-page fb-back"><div class="paper"></div></div></div>
          <button class="fb-hot l" aria-label="上一頁"></button><button class="fb-hot r" aria-label="下一頁"></button>
        </div></div>`);
      host.appendChild(this.root);
      this.stage = $('.fb-stage', this.root);
      this.cur = $('.fb-cur', this.root); this.under = $('.fb-under', this.root);
      this.leaf = $('.fb-leaf', this.root); this.front = $('.fb-front', this.root); this.shade = $('.fb-shade', this.root);
      this.draw(this.cur, this.i);
      this.leaf.style.display = 'none';
      // 書的比例固定 3:3.9，放進可用的空間（不管直的橫的螢幕都不會變形）
      const fit = () => {
        const W = this.root.clientWidth - 14, H = this.root.clientHeight, r = 3 / 3.9;
        if (W <= 0 || H <= 0) return;
        let w = W, h = W / r;
        if (h > H) { h = H; w = H * r; }
        this.stage.style.width = Math.floor(w) + 'px'; this.stage.style.height = Math.floor(h) + 'px';
      };
      fit();
      if (window.ResizeObserver) new ResizeObserver(fit).observe(this.root);
      $('.fb-hot.l', this.root).addEventListener('click', () => this.prev());
      $('.fb-hot.r', this.root).addEventListener('click', () => this.next());
      this.drag();
    }
    draw(box, i) {
      box.innerHTML = '';
      box.dataset.i = i;
      if (i < 0 || i >= this.n) return;
      const inner = document.createElement('div');   // 每次換新容器，舊的點擊監聽不會疊上去
      inner.className = 'fb-in';
      box.appendChild(inner);
      this.o.render(i, inner);
    }
    setColor(c) { this.color = c; this.root.style.setProperty('--bc', c); }
    refresh() { this.draw(this.cur, this.i); }
    go(i, anim) {
      i = Math.max(0, Math.min(i, this.n - 1));
      if (i === this.i || this.busy) return;
      if (anim === false || Math.abs(i - this.i) > 1) {
        // 跳很多頁：快速翻一下
        const dir = i > this.i ? 1 : -1;
        this.i = i - dir;
        this.flip(dir);
        return;
      }
      this.flip(i > this.i ? 1 : -1);
    }
    next() { if (this.i < this.n - 1) this.flip(1); }
    prev() { if (this.i > 0) this.flip(-1); }

    /** 準備翻：dir 1＝往後翻，-1＝往前翻 */
    prep(dir) {
      const to = this.i + dir;
      if (to < 0 || to >= this.n) return false;
      this.dir = dir;
      this.leaf.style.transition = 'none';
      this.leaf.style.display = '';
      if (dir === 1) {
        this.draw(this.front, this.i);      // 翻起來的是現在這頁
        this.draw(this.under, to);          // 底下露出下一頁
        this.cur.style.visibility = 'hidden';
        this.setAngle(0);
      } else {
        this.draw(this.front, to);          // 從左邊翻回來的是上一頁
        this.draw(this.under, this.i);
        this.cur.style.visibility = 'hidden';
        this.setAngle(-180);
      }
      return true;
    }
    setAngle(a) {
      this.angle = a;
      this.leaf.style.transform = `rotateY(${a}deg)`;
      const p = Math.abs(a) / 180;  // 0～1
      this.shade.style.opacity = String(Math.sin(p * Math.PI) * 0.5);
      this.leaf.classList.toggle('past', a < -90);
    }
    finish(done, fast) {
      const to = done ? (this.dir === 1 ? -180 : 0) : (this.dir === 1 ? 0 : -180);
      this.busy = true;
      this.leaf.style.transition = `transform ${fast ? 0.28 : 0.42}s cubic-bezier(.3,.7,.3,1)`;
      requestAnimationFrame(() => this.setAngle(to));
      const end = () => {
        this.leaf.removeEventListener('transitionend', end); clearTimeout(this._t);
        if (done) this.i += this.dir;
        this.draw(this.cur, this.i);
        this.cur.style.visibility = '';
        this.leaf.style.display = 'none';
        this.under.innerHTML = ''; this.front.innerHTML = '';
        this.shade.style.opacity = '0';
        this.busy = false;
        if (done && this.o.onPage) this.o.onPage(this.i);
      };
      this.leaf.addEventListener('transitionend', end);
      this._t = setTimeout(end, 700);
    }
    flip(dir) {
      if (this.busy || !this.prep(dir)) return;
      haptic();
      this.finish(true);
    }
    drag() {
      let sx = 0, sy = 0, st = 0, on = false, moved = false, w = 1, pid = null;
      const s = this.stage;
      s.addEventListener('pointerdown', e => {
        if (this.busy || e.button > 0) return;
        sx = e.clientX; sy = e.clientY; st = performance.now(); on = true; moved = false; w = s.clientWidth; pid = e.pointerId;
      });
      s.addEventListener('pointermove', e => {
        if (!on || e.pointerId !== pid) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (!moved) {
          if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) { if (Math.abs(dy) > 14) on = false; return; }
          if (!this.prep(dx < 0 ? 1 : -1)) { on = false; return; }
          moved = true;
          try { s.setPointerCapture(pid); } catch (x) { }
        }
        const p = Math.max(0, Math.min(1, Math.abs(dx) / w));
        if (this.dir === 1) this.setAngle(dx < 0 ? -p * 180 : 0);
        else this.setAngle(dx > 0 ? -180 + p * 180 : -180);
      });
      const up = e => {
        if (!on || e.pointerId !== pid) return;
        on = false;
        if (!moved) return;
        const dx = e.clientX - sx, dt = performance.now() - st;
        const p = Math.abs(dx) / w, fast = dt < 280 && Math.abs(dx) > 40;
        const right = this.dir === 1 ? dx < 0 : dx > 0;
        this.finish(right && (p > 0.3 || fast), fast);
        if (right && (p > 0.3 || fast)) haptic();
      };
      s.addEventListener('pointerup', up);
      s.addEventListener('pointercancel', e => { if (on && moved) { on = false; this.finish(false); } on = false; });
      // 拖過就不要觸發頁面上的點擊
      s.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    }
  }
  window.FlipBook = FlipBook;
})();
