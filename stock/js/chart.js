/* 走勢圖（SVG，自己畫，不用第三方套件）：
   - line：當天走勢，虛線是昨收，線和面積的顏色跟漲跌一樣（漲紅跌綠，設定可換）。
   - kline：K 線（日／週／月），下面是成交量，加 5、20、60 均線。
   手指按住左右滑可以看每一點的時間和價格。 */
const CH = (() => {
  const W = 360, H = 210, VOL = 44, PL = 4, PR = 46, PT = 10;
  const col = up => getComputedStyle(document.documentElement).getPropertyValue(up ? '--up' : '--down').trim() || (up ? '#E5322D' : '#1E9E4A');
  const f = v => U.px(v, 'x');
  const fmtT = (t, off, mode) => {
    const d = new Date(t + off);
    const z = U.z;
    if (mode === 'day') return `${z(d.getUTCHours())}:${z(d.getUTCMinutes())}`;
    if (mode === 'M') return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}`;
    return `${String(d.getUTCFullYear()).slice(2)}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  };
  const ma = (pts, n) => pts.map((p, i) => (i + 1 < n ? null : pts.slice(i + 1 - n, i + 1).reduce((s, x) => s + x.c, 0) / n));
  const pathOf = (vals, x, y) => { let d = '', pen = false; vals.forEach((v, i) => { if (v === null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1); pen = true; }); return d; };

  /** 當天走勢。session：[開盤分鐘, 收盤分鐘]（當地時間），讓還沒走完的一天只畫到現在的位置。 */
  function line(d, opts) {
    const pts = d.pts, prev = d.prev ?? pts[0].c, off = d.off;
    const last = pts[pts.length - 1].c, up = last >= prev, c = col(up);
    let lo = Math.min(prev, ...pts.map(p => p.l ?? p.c)), hi = Math.max(prev, ...pts.map(p => p.h ?? p.c));
    if (hi === lo) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.06; hi += pad; lo -= pad;
    const H2 = H - 18;
    // x 軸：用整個交易時段（台股 9:00–13:30、美股 9:30–16:00），沒走完的留白
    const [s0, s1] = (opts && opts.session) || [null, null];
    const ds = dayStart(pts[pts.length - 1].t, off);
    const tmin = Math.min(s0 !== null ? ds + s0 * 60e3 : Infinity, pts[0].t), tmax = Math.max(s1 !== null ? ds + s1 * 60e3 : -Infinity, pts[pts.length - 1].t);
    const x = t => PL + (Math.min(Math.max(t, tmin), tmax) - tmin) / Math.max(1, tmax - tmin) * (W - PL - PR);
    const y = v => PT + (hi - v) / (hi - lo) * (H2 - PT);
    const P = pts.map(p => `${x(p.t).toFixed(1)},${y(p.c).toFixed(1)}`).join(' ');
    const yb = H2;
    const grid = [hi - pad, (hi + lo) / 2, lo + pad].map(v => `<line class="gl" x1="${PL}" x2="${W - PR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${W - PR + 4}" y="${(y(v) + 3.5).toFixed(1)}">${f(v)}</text>`).join('');
    const pct = v => ((v - prev) / prev * 100);
    const lbl = `<text x="${W - PR + 4}" y="${(y(prev) + 3.5).toFixed(1)}" style="fill:var(--ink2)">${f(prev)}</text>`;
    const tl = `<text x="${PL}" y="${H - 4}">${fmtT(tmin, off, 'day')}</text><text x="${W - PR}" y="${H - 4}" text-anchor="end">${fmtT(tmax, off, 'day')}</text>`;
    const svg = `<svg class="ch" viewBox="0 0 ${W} ${H}" role="img" aria-label="當天走勢，昨收 ${f(prev)}，最新 ${f(last)}（${U.pct(pct(last))}）">
      <defs><linearGradient id="ga" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".28"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>
      ${grid}<line class="pl" x1="${PL}" x2="${W - PR}" y1="${y(prev).toFixed(1)}" y2="${y(prev).toFixed(1)}"/>${lbl}
      <polygon fill="url(#ga)" points="${x(pts[0].t).toFixed(1)},${yb} ${P} ${x(pts[pts.length - 1].t).toFixed(1)},${yb}"/>
      <polyline fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round" points="${P}"/>
      <circle cx="${x(pts[pts.length - 1].t).toFixed(1)}" cy="${y(last).toFixed(1)}" r="2.6" fill="${c}"/>${tl}
      <line class="cur" x1="0" x2="0" y1="${PT}" y2="${yb}" style="display:none"/></svg>`;
    return { svg, xs: pts.map(p => x(p.t)), tip: i => { const p = pts[i]; return `${fmtT(p.t, off, 'day')}　${f(p.c)}　<span class="${U.cls(p.c - prev)}">${U.pct(pct(p.c))}</span>${p.v ? '　量 ' + U.big(p.v / (opts && opts.lot || 1)) : ''}`; } };
  }
  const dayStart = (t, off) => { const d = new Date(t + off); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - off; };

  /** K 線＋成交量＋均線。 */
  function kline(d, mode, opts) {
    const all = d.pts, n = Math.min(all.length, (opts && opts.bars) || 90);
    const pts = all.slice(-n);
    const m5 = ma(all, 5).slice(-n), m20 = ma(all, 20).slice(-n), m60 = ma(all, 60).slice(-n);
    let hi = Math.max(...pts.map(p => p.h)), lo = Math.min(...pts.map(p => p.l));
    if (hi === lo) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.05; hi += pad; lo -= pad;
    const HP = H - VOL - 18;
    const bw = (W - PL - PR) / n;
    const x = i => PL + bw * (i + 0.5);
    const y = v => PT + (hi - v) / (hi - lo) * (HP - PT);
    const vmax = Math.max(1, ...pts.map(p => p.v || 0));
    const vy = v => H - 18 - (v / vmax) * (VOL - 6);
    const up = col(true), dn = col(false);
    let bars = '', vols = '';
    pts.forEach((p, i) => {
      const c = p.c >= p.o ? up : dn, xx = x(i), w = Math.max(1, bw * 0.66);
      const top = y(Math.max(p.o, p.c)), bot = y(Math.min(p.o, p.c));
      bars += `<line x1="${xx.toFixed(1)}" x2="${xx.toFixed(1)}" y1="${y(p.h).toFixed(1)}" y2="${y(p.l).toFixed(1)}" stroke="${c}" stroke-width=".9"/>`
        + `<rect x="${(xx - w / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0.8, bot - top).toFixed(1)}" fill="${c}"/>`;
      if (p.v) vols += `<rect x="${(xx - w / 2).toFixed(1)}" y="${vy(p.v).toFixed(1)}" width="${w.toFixed(1)}" height="${(H - 18 - vy(p.v)).toFixed(1)}" fill="${c}" opacity=".55"/>`;
    });
    const grid = [hi - pad, (hi + lo) / 2, lo + pad].map(v => `<line class="gl" x1="${PL}" x2="${W - PR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${W - PR + 4}" y="${(y(v) + 3.5).toFixed(1)}">${f(v)}</text>`).join('');
    const tl = `<text x="${PL}" y="${H - 4}">${fmtT(pts[0].t, d.off, mode)}</text><text x="${W - PR}" y="${H - 4}" text-anchor="end">${fmtT(pts[pts.length - 1].t, d.off, mode)}</text>`;
    const svg = `<svg class="ch" viewBox="0 0 ${W} ${H}" role="img" aria-label="K 線圖，最高 ${f(hi - pad)}，最低 ${f(lo + pad)}">${grid}${vols}${bars}
      <path class="ma5" d="${pathOf(m5, x, y)}"/><path class="ma20" d="${pathOf(m20, x, y)}"/><path class="ma60" d="${pathOf(m60, x, y)}"/>${tl}
      <line class="cur" x1="0" x2="0" y1="${PT}" y2="${H - 18}" style="display:none"/></svg>`;
    const lot = (opts && opts.lot) || 1;
    return { svg, xs: pts.map((p, i) => x(i)), tip: i => { const p = pts[i], pc = i ? pts[i - 1].c : (all[all.length - n - 1] || p).c;
      return `${fmtT(p.t, d.off, mode)}　開 ${f(p.o)} 高 ${f(p.h)} 低 ${f(p.l)} 收 <span class="${U.cls(p.c - pc)}">${f(p.c)}</span>${p.v ? '　量 ' + U.big(p.v / lot) : ''}`; },
      legend: `<div class="legend"><span><i style="background:#F5A623"></i>5${mode === 'D' ? '日' : mode === 'W' ? '週' : '月'}</span><span><i style="background:#8E44AD"></i>20</span><span><i style="background:#2D9CDB"></i>60</span>${m5[n - 1] ? `<span>MA5 ${f(m5[n - 1])}</span>` : ''}${m20[n - 1] ? `<span>MA20 ${f(m20[n - 1])}</span>` : ''}</div>` };
  }

  /** 按住滑動看每一點。 */
  function bind(box, c, tipEl) {
    const svg = box.querySelector('svg.ch');
    if (!svg) return;
    const cur = svg.querySelector('.cur');
    const at = e => {
      const r = svg.getBoundingClientRect();
      const vx = (e.clientX - r.left) / r.width * W;
      let best = 0, bd = 1e9;
      c.xs.forEach((x, i) => { const dd = Math.abs(x - vx); if (dd < bd) { bd = dd; best = i; } });
      cur.setAttribute('x1', c.xs[best]); cur.setAttribute('x2', c.xs[best]); cur.style.display = '';
      tipEl.innerHTML = c.tip(best);
    };
    svg.addEventListener('pointerdown', e => { at(e); svg.setPointerCapture(e.pointerId); });
    svg.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') at(e); });
    const end = () => { cur.style.display = 'none'; tipEl.innerHTML = tipEl.dataset.def || ''; };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }

  /** 熱力圖排版（squarified treemap）：items [{value}] → [{x,y,w,h}]（0～100 的百分比座標）。 */
  function treemap(items, W0, H0) {
    const tot = items.reduce((s, i) => s + i.value, 0) || 1;
    const area = items.map(i => i.value / tot * W0 * H0);
    const out = new Array(items.length);
    let x = 0, y = 0, w = W0, h = H0, i = 0;
    const worst = (row, side) => { const s = row.reduce((a, b) => a + b, 0), mx = Math.max(...row), mn = Math.min(...row); return Math.max(side * side * mx / (s * s), s * s / (side * side * mn)); };
    while (i < area.length) {
      const side = Math.min(w, h);
      let row = [area[i]], j = i + 1;
      while (j < area.length && worst(row.concat(area[j]), side) <= worst(row, side)) { row.push(area[j]); j++; }
      const s = row.reduce((a, b) => a + b, 0);
      if (w >= h) {   // 直的一排放左邊
        const cw = s / h; let yy = y;
        row.forEach((a, k) => { const ch = a / cw; out[i + k] = { x, y: yy, w: cw, h: ch }; yy += ch; });
        x += cw; w -= cw;
      } else {
        const chh = s / w; let xx = x;
        row.forEach((a, k) => { const cw = a / chh; out[i + k] = { x: xx, y, w: cw, h: chh }; xx += cw; });
        y += chh; h -= chh;
      }
      i = j;
    }
    return out;
  }
  /** 漲跌幅 → 熱力圖顏色（±3% 以上最深）。 */
  function heatColor(p) {
    if (p === null || p === undefined || !isFinite(p)) return '#8E8E93';
    const k = Math.min(1, Math.abs(p) / 3);
    const upC = [229, 50, 45], dnC = [30, 158, 74], mid = [110, 110, 118];
    const green = document.documentElement.dataset.updown === 'green';
    const tgt = (p >= 0) !== green ? upC : dnC;
    const c = mid.map((m, i) => Math.round(m + (tgt[i] - m) * (0.25 + 0.75 * k)));
    return Math.abs(p) < 0.05 ? 'rgb(110,110,118)' : `rgb(${c.join(',')})`;
  }

  return { line, kline, bind, treemap, heatColor, ma };
})();
if (typeof module !== 'undefined') module.exports = CH;
