// 收進來：拍照、相簿、PDF 講義、考卷、課表
import * as db from './db.js';
import { compressImage, toast } from './util.js';
import { runQueue } from './ai.js';
import { persist } from './platform.js';

/** 打開系統的拍照／選檔畫面 */
export function pickFiles({ accept = 'image/*', multiple = true, capture = false } = {}) {
  return new Promise(resolve => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.multiple = multiple;
    if (capture) i.setAttribute('capture', 'environment');
    i.style.display = 'none';
    let done = false;
    i.onchange = () => { done = true; resolve([...(i.files || [])]); i.remove(); };
    // 使用者按取消：有的瀏覽器有 cancel 事件
    i.addEventListener('cancel', () => { if (!done) { done = true; resolve([]); i.remove(); } });
    document.body.appendChild(i);
    i.click();
  });
}

export async function saveImage(file) {
  const { blob, w, h } = await compressImage(file);
  const id = db.uid('i');
  await db.putBlob(id, blob, { w, h });
  return id;
}

/**
 * 照片變成筆記。together＝這幾張是同一份（合成一篇）；否則一張一篇。
 * subjectId 有給就不自動分科。
 */
export async function addPhotos(files, { subjectId = null, kind = 'class', together = false, onProgress } = {}) {
  files = files.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
  if (!files.length) return [];
  persist();
  const ids = [];
  for (let i = 0; i < files.length; i++) {
    try { ids.push(await saveImage(files[i])); }
    catch (e) { toast('有一張照片讀不到（' + (files[i].name || '') + '）'); }
    if (onProgress) onProgress((i + 1) / files.length);
  }
  if (!ids.length) return [];
  const base = { subjectId, subjectLocked: !!subjectId, kind, status: 'pending', title: '', tags: [], points: [], body: '' };
  const notes = [];
  if (together || kind === 'exam') notes.push(await db.put('notes', Object.assign({}, base, { imageIds: ids })));
  else for (const id of ids) notes.push(await db.put('notes', Object.assign({}, base, { imageIds: [id] })));
  runQueue();
  return notes;
}

/** 空白筆記（自己打字） */
export async function blankNote(subjectId) {
  return db.put('notes', { subjectId, subjectLocked: !!subjectId, kind: 'class', status: 'manual', title: '', titleLocked: false, tags: [], points: [], body: '', imageIds: [] });
}

/** PDF 講義：一頁一頁轉成圖片、抽出文字（都在手機裡做，不用網路） */
let pdfjs = null;
export async function importPdf(file, { subjectId = null, onProgress } = {}) {
  if (!pdfjs) {
    pdfjs = await import('../vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
  }
  persist();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const n = Math.min(doc.numPages, 200);
  const imageIds = [], pageTexts = [];
  for (let p = 1; p <= n; p++) {
    const page = await doc.getPage(p);
    const vp0 = page.getViewport({ scale: 1 });
    const scale = Math.min(2.5, 1400 / vp0.width);
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport: vp }).promise;
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
    const id = db.uid('i');
    await db.putBlob(id, blob, { w: c.width, h: c.height });
    imageIds.push(id);
    try {
      const tc = await page.getTextContent();
      pageTexts.push(tc.items.map(it => it.str + (it.hasEOL ? '\n' : '')).join('').trim());
    } catch (e) { pageTexts.push(''); }
    page.cleanup();
    if (onProgress) onProgress(p / n);
  }
  doc.destroy();
  const title = file.name.replace(/\.pdf$/i, '').slice(0, 60);
  const note = await db.put('notes', { subjectId, subjectLocked: !!subjectId, kind: 'handout', kindLocked: true, source: 'pdf', status: 'pending', title, titleLocked: true, imageIds, pageTexts, tags: [], points: [], body: '' });
  if (doc.numPages > n) toast(`PDF 有 ${doc.numPages} 頁，先收前 ${n} 頁`);
  runQueue();
  return note;
}
