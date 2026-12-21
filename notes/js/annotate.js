// 在拍的課本頁上畫重點、寫字。畫的東西存成一層透明圖（原照片不會被改掉），可以隨時再改或清掉。
import * as db from './db.js';
import { loadImage, toast, dropUrl, promptBox } from './util.js';

const PENS = [
  { id: 'k', label: '黑筆', color: '#1b1f24', w: 4, a: 1 },
  { id: 'r', label: '紅筆', color: '#e0322b', w: 4, a: 1 },
  { id: 'b', label: '藍筆', color: '#1e6fd9', w: 4, a: 1 },
  { id: 'hy', label: '黃螢光', color: '#ffd400', w: 26, a: 0.35 },
  { id: 'hg', label: '綠螢光', color: '#36d36a', w: 26, a: 0.35 },
  { id: 'e', label: '橡皮擦', color: '#000', w: 30, a: 1, erase: true },
  { id: 't', label: '文字', text: true },
];

export function openAnnotator(imageId) {
  return new Promise(async resolve => {
    const b = await db.getBlob(imageId);
    if (!b) { toast('照片不在這支手機'); resolve(false); return; }
    const img = await loadImage(b.blob);
    const W = img.naturalWidth, H = img.naturalHeight;
    const wrap = document.createElement('div');
    wrap.className = 'annot';
    wrap.innerHTML = `<div class="annot-bar">
        <button class="btn ghost sm" data-a="cancel">取消</button>
        <div class="annot-tools">${PENS.map(p => `<button class="tool${p.id === 'r' ? ' on' : ''}" data-pen="${p.id}" title="${p.label}">${p.text ? '字' : p.erase ? '⌫' : `<i style="background:${p.color};opacity:${p.a < 1 ? 0.7 : 1}"></i>`}<small>${p.label}</small></button>`).join('')}</div>
        <button class="btn ghost sm" data-a="undo">復原</button>
        <button class="btn ghost sm" data-a="clear">清掉</button>
        <button class="btn primary sm" data-a="save">存</button>
      </div>
      <div class="annot-stage"><div class="annot-page"><img alt=""><canvas></canvas></div></div>`;
    document.body.appendChild(wrap);
    const stage = wrap.querySelector('.annot-stage'), page = wrap.querySelector('.annot-page');
    const photo = wrap.querySelector('img'), cv = wrap.querySelector('canvas'), g = cv.getContext('2d');
    photo.src = URL.createObjectURL(b.blob);
    cv.width = W; cv.height = H;
    const old = await db.getBlob(imageId + '.ann');
    if (old) { try { g.drawImage(await loadImage(old.blob), 0, 0, W, H); } catch (e) { } }
    const fit = () => {
      const s = Math.min(stage.clientWidth / W, stage.clientHeight / H);
      page.style.width = W * s + 'px'; page.style.height = H * s + 'px';
    };
    fit();
    window.addEventListener('resize', fit);
    let pen = PENS[1];
    const undo = [g.getImageData(0, 0, W, H)];
    const snap = () => { undo.push(g.getImageData(0, 0, W, H)); if (undo.length > 25) undo.shift(); };
    const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
    const scale = () => W / cv.getBoundingClientRect().width;
    let drawing = false, last = null, base = null, path = [];
    // 螢光筆要整條一起畫（重疊處不會越畫越深），所以一筆畫完前都從 base 重畫
    cv.addEventListener('pointerdown', async e => {
      if (e.pointerType === 'touch' && e.isPrimary === false) return;
      if (pen.text) {
        const [x, y] = pt(e);
        const t = await promptBox('要寫的字', '', { placeholder: '例如：考試重點' });
        if (t) { snap(); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = '#e0322b'; g.font = `bold ${Math.round(34 * scale())}px sans-serif`; g.textBaseline = 'top'; t.split('\n').forEach((l, i) => g.fillText(l, x, y + i * 40 * scale())); }
        return;
      }
      drawing = true; cv.setPointerCapture(e.pointerId);
      snap(); base = g.getImageData(0, 0, W, H); path = [pt(e)]; last = path[0];
      e.preventDefault();
    });
    cv.addEventListener('pointermove', e => {
      if (!drawing) return;
      const p = pt(e);
      path.push(p);
      const w = pen.w * scale() * (e.pressure && e.pointerType === 'pen' ? 0.6 + e.pressure : 1);
      if (pen.erase) {
        g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 1; g.lineCap = 'round'; g.lineWidth = w;
        g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke();
      } else if (pen.a < 1) {
        g.putImageData(base, 0, 0);
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = pen.a; g.strokeStyle = pen.color; g.lineCap = 'butt'; g.lineJoin = 'round'; g.lineWidth = w;
        g.beginPath(); g.moveTo(path[0][0], path[0][1]); for (const q of path) g.lineTo(q[0], q[1]); g.stroke();
      } else {
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.strokeStyle = pen.color; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = w;
        g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke();
      }
      last = p;
      e.preventDefault();
    });
    const end = () => { drawing = false; g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

    const close = v => { window.removeEventListener('resize', fit); URL.revokeObjectURL(photo.src); wrap.remove(); window.__annotClose = null; resolve(v); };
    window.__annotClose = () => close(false);
    wrap.querySelector('.annot-tools').onclick = e => {
      const t = e.target.closest('[data-pen]'); if (!t) return;
      pen = PENS.find(p => p.id === t.dataset.pen);
      wrap.querySelectorAll('.tool').forEach(x => x.classList.toggle('on', x === t));
    };
    wrap.querySelector('.annot-bar').addEventListener('click', async e => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'cancel') close(false);
      if (a.dataset.a === 'undo' && undo.length > 1) g.putImageData(undo.pop(), 0, 0);
      if (a.dataset.a === 'clear') { snap(); g.clearRect(0, 0, W, H); }
      if (a.dataset.a === 'save') {
        const data = g.getImageData(0, 0, W, H).data;
        let any = false;
        for (let i = 3; i < data.length; i += 16) if (data[i]) { any = true; break; }
        if (any) await db.putBlob(imageId + '.ann', await new Promise(r => cv.toBlob(r, 'image/png')), { w: W, h: H });
        else await db.delBlob(imageId + '.ann');
        dropUrl(imageId + '.ann');
        const notes = (await db.all('notes')).filter(n => (n.imageIds || []).includes(imageId));
        for (const n of notes) await db.update('notes', n.id, n2 => ({ annotated: Object.assign({}, n2.annotated, { [imageId]: any }) }));
        toast(any ? '畫好的重點存起來了' : '已清掉這頁的畫線');
        close(true);
      }
    });
  });
}
