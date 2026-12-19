/* 捲頁的幾何計算（不碰畫面，方便單獨測試）。
   頁面座標：左上角 (0,0)，寬 W、高 H，書背在左邊 x=0。
   C 是被拉起來的角（右下或右上），P 是手指拉到的位置；摺線是 C 和 P 的垂直平分線。 */
const Fold = (() => {
  // 半平面裁切（Sutherland–Hodgman，只有一條邊界）；keep(pt) 回傳 >=0 代表留下
  function clip(poly, f) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) {
        const t = fa / (fa - fb);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    return out;
  }

  // 書頁不能被拉離書背：角到書背兩個端點的距離有上限
  function constrain(P, W, H, cy) {
    const s1 = { x: 0, y: cy }, s2 = { x: 0, y: H - cy };
    let d = Math.hypot(P.x - s1.x, P.y - s1.y);
    if (d > W) P = { x: s1.x + (P.x - s1.x) * W / d, y: s1.y + (P.y - s1.y) * W / d };
    const diag = Math.hypot(W, H);
    d = Math.hypot(P.x - s2.x, P.y - s2.y);
    if (d > diag) P = { x: s2.x + (P.x - s2.x) * diag / d, y: s2.y + (P.y - s2.y) * diag / d };
    return P;
  }

  function compute(P, W, H, cy) {
    const C = { x: W, y: cy };
    const dx = C.x - P.x, dy = C.y - P.y, L = Math.hypot(dx, dy);
    const rect = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
    if (L < 0.5) return { none: true, kept: rect, folded: [], L: 0 };
    const n = { x: dx / L, y: dy / L }, M = { x: (C.x + P.x) / 2, y: (C.y + P.y) / 2 };
    const side = q => (q.x - M.x) * n.x + (q.y - M.y) * n.y;
    const kept = clip(rect, q => -side(q));
    const folded = clip(rect, side);
    const k = 2 * (M.x * n.x + M.y * n.y);
    // 對摺線鏡射：R(X) = X - 2((X-M)·n)n
    const R = { a: 1 - 2 * n.x * n.x, b: -2 * n.x * n.y, c: -2 * n.x * n.y, d: 1 - 2 * n.y * n.y, e: k * n.x, f: k * n.y };
    // 書頁背面（雙頁時是下一頁的左頁）：先左右翻 F(u,v)=(W-u,v)，再鏡射 R
    const RF = { a: -R.a, b: -R.b, c: R.c, d: R.d, e: R.a * W + R.e, f: R.b * W + R.f };
    return { none: false, n, M, L, kept, folded, R, RF };
  }

  const mirror = (poly, W) => poly.map(q => ({ x: W - q.x, y: q.y }));
  const css = poly => poly.length < 3 ? 'polygon(0 0, 0 0, 0 0)' : 'polygon(' + poly.map(q => q.x.toFixed(1) + 'px ' + q.y.toFixed(1) + 'px').join(',') + ')';
  const mat = m => `matrix(${m.a.toFixed(5)},${m.b.toFixed(5)},${m.c.toFixed(5)},${m.d.toFixed(5)},${m.e.toFixed(2)},${m.f.toFixed(2)})`;
  const apply = (m, q) => ({ x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f });

  return { clip, constrain, compute, mirror, css, mat, apply };
})();
if (typeof module !== 'undefined') module.exports = Fold;
