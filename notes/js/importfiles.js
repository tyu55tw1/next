// 1.1 加：匯入檔案（PDF、Word .docx、PowerPoint .pptx、純文字 .txt/.md、錄音檔 .mp3/.m4a/.wav）
// 全部在手機裡讀，不連任何網站、不用第三方套件；docx/pptx 用 zip.js 解開。
// 收進來以後跟拍照一樣：狀態是「待整理」，有網路、有金鑰就自動整理、分科目。
import * as db from './db.js';
import { compressImage, loadImage } from './util.js';
import { runQueue, pcmToWav } from './ai.js';
import { importPdf } from './capture.js';
import { listZip, zipEntry } from './zip.js';
import { native, persist } from './platform.js';

/** 選檔畫面要用的 accept。Android App 用「全部檔案」，因為很多檔案管理員給 .md、.docx 的類型不對，會被擋成灰色；收進來後再看副檔名。 */
export const IMPORT_ACCEPT = native ? '*/*'
  : '.pdf,.docx,.pptx,.txt,.md,.markdown,.mp3,.m4a,.wav,.doc,.ppt,application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav';

const AUDIO_ONE_MAX = 12 * 1024 * 1024;   // 一段送 Gemini 的上限（轉成 base64 後要在 20MB 以內）
const MP3_PIECE = 8 * 1024 * 1024;        // 大的 mp3 切成每段約 8MB（128kbps 約 8 分鐘）
const SEG_SEC = 5 * 60;                   // 要重新編碼的錄音，每 5 分鐘一段（跟上課錄音一樣）
const MAX_IMAGES = 40;                    // 一個 Word／PowerPoint 最多收 40 張圖

const ext = f => ((/\.([a-z0-9]+)$/i.exec(f.name || '') || [])[1] || '').toLowerCase();
const baseName = f => (f.name || '').replace(/\.[a-z0-9]+$/i, '').slice(0, 60);
const str = (u8, a, n) => String.fromCharCode(...u8.subarray(a, a + n));

/** 判斷是哪一種檔：先看副檔名，沒有副檔名或看不懂就看檔案開頭 */
export async function detectKind(file) {
  const e = ext(file);
  const map = { pdf: 'pdf', docx: 'docx', pptx: 'pptx', txt: 'text', md: 'text', markdown: 'text', mp3: 'mp3', m4a: 'm4a', wav: 'wav', doc: 'olddoc', ppt: 'oldppt' };
  if (map[e]) return map[e];
  const h = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (h.length >= 4 && str(h, 0, 4) === '%PDF') return 'pdf';
  if (h.length >= 4 && h[0] === 0x50 && h[1] === 0x4B && h[2] === 3 && h[3] === 4) {
    try { const z = await listZip(file); if (z.has('word/document.xml')) return 'docx'; if (z.has('ppt/presentation.xml')) return 'pptx'; } catch (err) { }
    return 'other';
  }
  if (h.length >= 8 && h[0] === 0xD0 && h[1] === 0xCF && h[2] === 0x11 && h[3] === 0xE0) return /powerpoint/i.test(file.type) ? 'oldppt' : 'olddoc';
  if (h.length >= 12 && str(h, 0, 4) === 'RIFF' && str(h, 8, 4) === 'WAVE') return 'wav';
  if (h.length >= 3 && str(h, 0, 3) === 'ID3') return 'mp3';
  if (h.length >= 2 && h[0] === 0xFF && (h[1] & 0xE0) === 0xE0) return 'mp3';
  if (h.length >= 8 && str(h, 4, 4) === 'ftyp') return 'm4a';
  if (/^text\/(plain|markdown)/.test(file.type)) return 'text';
  if (/^audio\/(mpeg|mp3)/.test(file.type)) return 'mp3';
  if (/^audio\/(mp4|x-m4a|aac)/.test(file.type)) return 'm4a';
  if (/^audio\/(wav|x-wav|wave)/.test(file.type)) return 'wav';
  return 'other';
}

/**
 * 匯入很多個檔案。回傳 {notes, skipped:[{name, why}]}
 * onProgress(文字) 用來更新「匯入中」的畫面。
 */
export async function importFiles(files, { subjectId = null, onProgress } = {}) {
  persist();
  const notes = [], skipped = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i], name = f.name || `第 ${i + 1} 個檔案`;
    const say = m => onProgress && onProgress(`匯入 ${i + 1}/${files.length}：${name}${m ? '・' + m : ''}`);
    say('');
    try {
      const kind = await detectKind(f);
      let n = null;
      if (kind === 'olddoc') { skipped.push({ name, why: '這是舊的 Word 格式（.doc），請先另存成 .docx 再匯入' }); continue; }
      if (kind === 'oldppt') { skipped.push({ name, why: '這是舊的 PowerPoint 格式（.ppt），請先另存成 .pptx 再匯入' }); continue; }
      if (kind === 'other') { skipped.push({ name, why: '這種檔案不支援。可以匯入 PDF、Word（.docx）、PowerPoint（.pptx）、純文字（.txt、.md）、錄音檔（.mp3、.m4a、.wav）' }); continue; }
      if (f.size === 0) { skipped.push({ name, why: '檔案是空的' }); continue; }
      if (kind === 'pdf') n = await importPdf(f, { subjectId, onProgress: p => say(`讀 PDF… ${Math.round(p * 100)}%`) });
      else if (kind === 'docx') n = await importDocx(f, { subjectId, say });
      else if (kind === 'pptx') n = await importPptx(f, { subjectId, say });
      else if (kind === 'text') n = await importText(f, { subjectId });
      else n = await importAudio(f, kind, { subjectId, say });
      if (n) notes.push(n);
    } catch (e) {
      skipped.push({ name, why: e.message || '讀不出來' });
    }
  }
  if (notes.length) runQueue();
  return { notes, skipped };
}

function newNote(fields, subjectId) {
  return db.put('notes', Object.assign({ subjectId, subjectLocked: !!subjectId, status: 'pending', tags: [], points: [], body: '', imageIds: [] }, fields));
}

// ================= 純文字 =================
async function decodeText(file) {
  const u8 = new Uint8Array(await file.arrayBuffer());
  if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(u8.subarray(2));
  if (u8[0] === 0xFE && u8[1] === 0xFF) return new TextDecoder('utf-16be').decode(u8.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^\uFEFF/, ''); } catch (e) { }
  try { return new TextDecoder('big5').decode(u8); } catch (e) { }   // 台灣舊的記事本檔常是 Big5
  return new TextDecoder('utf-8').decode(u8);
}
async function importText(file, { subjectId }) {
  const text = (await decodeText(file)).replace(/\r\n?/g, '\n').trim();
  if (!text) throw new Error('檔案裡沒有文字');
  return newNote({ kind: 'class', source: ext(file) === 'txt' ? 'txt' : 'md', title: baseName(file), titleLocked: true, text, textLocked: true }, subjectId);
}

// ================= Word / PowerPoint 共用 =================
const parseXml = async blob => {
  const d = new DOMParser().parseFromString(await blob.text(), 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('檔案內容壞掉了');
  return d;
};
const kids = el => [...el.childNodes].filter(n => n.nodeType === 1);
const ln = el => el.localName;
function rAttr(el, name) {   // r:embed、r:id 這種屬性
  return el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', name) || el.getAttribute('r:' + name) || '';
}
function joinPath(dir, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (dir ? dir.split('/') : []).concat(target.split('/'));
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}
/** 讀 _rels：回傳 Map(Id → {path, type}) */
async function rels(zip, partPath) {
  const dir = partPath.split('/').slice(0, -1).join('/');
  const relPath = (dir ? dir + '/' : '') + '_rels/' + partPath.split('/').pop() + '.rels';
  const m = new Map();
  const b = await zipEntry(zip, relPath);
  if (!b) return m;
  const d = await parseXml(b);
  for (const r of d.getElementsByTagName('*')) {
    if (ln(r) !== 'Relationship' || r.getAttribute('TargetMode') === 'External') continue;
    m.set(r.getAttribute('Id'), { path: joinPath(dir, r.getAttribute('Target') || ''), type: r.getAttribute('Type') || '' });
  }
  return m;
}

/** 收圖片：同一張只收一次；太小的（圖示、項目符號）和手機看不了的格式（emf、wmf、svg、tiff）跳過 */
function imageCollector(zip) {
  const done = new Map();   // path → 第幾張（0 = 跳過）
  const ids = [];
  return {
    ids,
    async add(path) {
      if (!path) return 0;
      if (done.has(path)) return done.get(path);
      done.set(path, 0);
      if (ids.length >= MAX_IMAGES || !/\.(png|jpe?g|gif|bmp|webp)$/i.test(path)) return 0;
      const e = zip.get(path);
      if (!e || e.usize < 3000) return 0;
      try {
        const raw = await zipEntry(zip, path, /\.png$/i.test(path) ? 'image/png' : /\.gif$/i.test(path) ? 'image/gif' : /\.bmp$/i.test(path) ? 'image/bmp' : /\.webp$/i.test(path) ? 'image/webp' : 'image/jpeg');
        const img = await loadImage(raw);
        if (img.naturalWidth < 80 && img.naturalHeight < 80) return 0;
        const { blob, w, h } = await compressImage(raw);
        const id = db.uid('i');
        await db.putBlob(id, blob, { w, h });
        ids.push(id);
        done.set(path, ids.length);
        return ids.length;
      } catch (err) { return 0; }
    },
  };
}

function mdTable(rows) {
  rows = rows.filter(r => r.some(c => c.trim()));
  if (!rows.length) return '';
  const w = Math.max(...rows.map(r => r.length));
  const line = r => '| ' + Array.from({ length: w }, (_, i) => (r[i] || '').replace(/\|/g, '／').replace(/\n+/g, ' ').trim()).join(' | ') + ' |';
  return [line(rows[0]), '|' + ' --- |'.repeat(w), ...rows.slice(1).map(line)].join('\n');
}

// ================= Word（.docx）=================
async function importDocx(file, { subjectId, say }) {
  say('讀 Word…');
  const zip = await listZip(file);
  let main = 'word/document.xml';
  if (!zip.has(main)) throw new Error('這不是 Word（.docx）檔，或是檔案壞掉了');
  const doc = await parseXml(await zipEntry(zip, main));
  const rel = await rels(zip, main);
  const imgs = imageCollector(zip);

  // 一段（w:p）裡的文字，圖片位置放「[圖 N]」
  async function runText(el) {
    let s = '';
    for (const c of kids(el)) {
      const n = ln(c);
      if (n === 't') s += c.textContent;
      else if (n === 'tab') s += '\t';
      else if (n === 'br' || n === 'cr') s += '\n';
      else if (n === 'noBreakHyphen') s += '-';
      else if (n === 'delText' || n === 'instrText' || n === 'pPr' || n === 'rPr') continue;
      else if (n === 'blip' || n === 'imagedata') {
        const id = rAttr(c, 'embed') || rAttr(c, 'id');
        const r = rel.get(id);
        const k = r ? await imgs.add(r.path) : 0;
        if (k) s += `[圖 ${k}]`;
      } else if (n === 'del' || n === 'moveFrom') continue;   // 追蹤修訂裡刪掉的字不要
      else s += await runText(c);
    }
    return s;
  }
  async function para(p) {
    const pPr = kids(p).find(c => ln(c) === 'pPr');
    let prefix = '';
    if (pPr) {
      const st = kids(pPr).find(c => ln(c) === 'pStyle');
      const v = st ? (st.getAttribute('w:val') || st.getAttributeNS(st.namespaceURI, 'val') || '') : '';
      const m = /(?:heading|標題)\s*(\d)/i.exec(v);
      if (m) prefix = '#'.repeat(Math.min(6, +m[1])) + ' ';
      else if (/^title$/i.test(v)) prefix = '# ';
      else if (kids(pPr).some(c => ln(c) === 'numPr') || /list|清單|項目符號/i.test(v)) prefix = '・';
    }
    const t = (await runText(p)).replace(/[ \t]+$/g, '');
    return t.trim() ? prefix + t : '';
  }
  async function cellText(tc) {
    const out = [];
    for (const c of kids(tc)) {
      if (ln(c) === 'p') { const t = await para(c); if (t) out.push(t); }
      else if (ln(c) === 'tbl') out.push(...(await block(c)));
      else if (ln(c) === 'sdt') out.push(...(await block(c)));
    }
    return out.join(' ');
  }
  async function block(el) {
    const lines = [];
    for (const c of kids(el)) {
      const n = ln(c);
      if (n === 'p') { const t = await para(c); if (t) lines.push(t); }
      else if (n === 'tbl') {
        const rows = [];
        for (const tr of kids(c).filter(x => ln(x) === 'tr')) {
          const row = [];
          for (const tc of kids(tr).filter(x => ln(x) === 'tc' || ln(x) === 'sdt')) row.push(await cellText(ln(tc) === 'sdt' ? (kids(tc).find(x => ln(x) === 'sdtContent') || tc) : tc));
          rows.push(row);
        }
        const t = mdTable(rows);
        if (t) lines.push(t);
      } else if (n === 'sectPr') continue;
      else lines.push(...(await block(c)));   // sdt、sdtContent、customXml 之類的外框
    }
    return lines;
  }
  const body = [...doc.getElementsByTagName('*')].find(el => ln(el) === 'body');
  if (!body) throw new Error('Word 檔裡找不到內文');
  const lines = await block(body);
  const text = lines.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text && !imgs.ids.length) throw new Error('Word 檔裡沒有文字也沒有圖片');
  return newNote({ kind: 'class', source: 'docx', title: baseName(file), titleLocked: true, text, textLocked: true, imageIds: imgs.ids }, subjectId);
}

// ================= PowerPoint（.pptx）=================
async function importPptx(file, { subjectId, say }) {
  say('讀 PowerPoint…');
  const zip = await listZip(file);
  const pres = 'ppt/presentation.xml';
  if (!zip.has(pres)) throw new Error('這不是 PowerPoint（.pptx）檔，或是檔案壞掉了');
  const pdoc = await parseXml(await zipEntry(zip, pres));
  const prel = await rels(zip, pres);
  // 照投影片順序（隱藏的投影片也收）
  let slides = [...pdoc.getElementsByTagName('*')].filter(el => ln(el) === 'sldId').map(el => (prel.get(rAttr(el, 'id')) || {}).path).filter(p => p && zip.has(p));
  if (!slides.length) slides = [...zip.keys()].filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => +/(\d+)\.xml$/.exec(a)[1] - +/(\d+)\.xml$/.exec(b)[1]);
  if (!slides.length) throw new Error('PowerPoint 裡沒有投影片');
  const imgs = imageCollector(zip);

  const parasOf = el => {   // 文字方塊（a:txBody）→ 一行一行
    const out = [];
    for (const p of [...el.getElementsByTagName('*')].filter(x => ln(x) === 'p' && x.namespaceURI && /drawingml/.test(x.namespaceURI))) {
      let s = '';
      for (const c of [...p.getElementsByTagName('*')]) { if (ln(c) === 't') s += c.textContent; else if (ln(c) === 'br') s += '\n'; }
      if (s.trim()) out.push(s.trim());
    }
    return out;
  };
  const phType = sp => { const ph = [...sp.getElementsByTagName('*')].find(x => ln(x) === 'ph'); return ph ? (ph.getAttribute('type') || 'body') : ''; };

  const parts = [];
  for (let i = 0; i < slides.length; i++) {
    say(`投影片 ${i + 1}/${slides.length}`);
    const sdoc = await parseXml(await zipEntry(zip, slides[i]));
    const srel = await rels(zip, slides[i]);
    const lines = [];
    async function walk(el) {
      for (const c of kids(el)) {
        const n = ln(c);
        if (n === 'sp') {
          const t = phType(c);
          if (t === 'sldNum' || t === 'dt' || t === 'ftr') continue;
          const txt = parasOf(c);
          if (!txt.length) continue;
          if (t === 'title' || t === 'ctrTitle') lines.push('## ' + txt.join(' '));
          else lines.push(...txt);
        } else if (n === 'pic') {
          const blip = [...c.getElementsByTagName('*')].find(x => ln(x) === 'blip');
          const r = blip && srel.get(rAttr(blip, 'embed'));
          const k = r ? await imgs.add(r.path) : 0;
          if (k) lines.push(`[圖 ${k}]`);
        } else if (n === 'graphicFrame') {
          const tbl = [...c.getElementsByTagName('*')].find(x => ln(x) === 'tbl');
          if (tbl) {
            const rows = kids(tbl).filter(x => ln(x) === 'tr').map(tr => kids(tr).filter(x => ln(x) === 'tc').map(tc => parasOf(tc).join(' ')));
            const t = mdTable(rows);
            if (t) lines.push(t);
          }
        } else if (n === 'grpSp' || n === 'spTree' || n === 'cSld' || n === 'AlternateContent' || n === 'Choice' || n === 'Fallback') {
          if (n === 'Fallback' && kids(el).some(x => ln(x) === 'Choice')) continue;   // 同一個東西有兩種寫法，只讀一種
          await walk(c);
        }
      }
    }
    await walk(sdoc.documentElement);
    // 講者備註（老師常把補充寫在這裡）
    const notesRel = [...srel.values()].find(r => /\/notesSlide$/.test(r.type));
    if (notesRel && zip.has(notesRel.path)) {
      try {
        const ndoc = await parseXml(await zipEntry(zip, notesRel.path));
        const sps = [...ndoc.getElementsByTagName('*')].filter(x => ln(x) === 'sp' && phType(x) === 'body');
        const nt = sps.flatMap(parasOf);
        if (nt.length) lines.push('（講者備註）' + nt.join('\n'));
      } catch (e) { }
    }
    parts.push(`=== 第 ${i + 1} 張投影片 ===\n` + (lines.length ? lines.join('\n') : '（這張沒有文字）'));
  }
  const text = parts.join('\n\n').trim();
  return newNote({ kind: 'handout', kindLocked: true, source: 'pptx', title: baseName(file), titleLocked: true, text, textLocked: true, imageIds: imgs.ids, slides: slides.length }, subjectId);
}

// ================= 錄音檔 =================
// 走上課錄音同一套：存成一段一段，交給 Gemini 逐段轉文字，再整理、分科目。
async function importAudio(file, kind, { subjectId, say }) {
  const type = { mp3: 'audio/mp3', m4a: 'audio/mp4', wav: 'audio/wav' }[kind];
  const segs = [];   // [{blob, dur}]
  if (file.size <= AUDIO_ONE_MAX) segs.push({ blob: new Blob([file], { type }) });
  else if (kind === 'mp3') {
    say('切成小段…');
    for (const [a, b] of await mp3Cuts(file)) segs.push({ blob: new Blob([file.slice(a, b)], { type }) });
  } else if (kind === 'wav') {
    say('轉成小段…');
    for (const w of await wavTo16k(file, p => say(`轉成小段… ${Math.round(p * 100)}%`))) segs.push({ blob: w, dur: null });
  } else {
    say('轉成小段（檔案大，要等一下）…');
    let pcm;
    try { pcm = await decodeMono16k(await file.arrayBuffer()); }
    catch (e) { throw new Error('這個錄音檔太大，手機解不開。請先剪短（例如每段 30 分鐘）再匯入'); }
    for (let i = 0; i < pcm.length; i += SEG_SEC * 16000) segs.push({ blob: pcmToWav(pcm.subarray(i, i + SEG_SEC * 16000), 16000) });
  }
  const audioIds = [];
  for (const s of segs) {
    const id = db.uid('a');
    await db.putBlob(id, s.blob, s.dur ? { dur: s.dur } : {});
    audioIds.push(id);
  }
  return newNote({ kind: 'lecture', kindLocked: true, source: 'audio', title: baseName(file), titleLocked: false, audioIds, recNote: `匯入的錄音檔「${file.name || ''}」${audioIds.length > 1 ? `，分成 ${audioIds.length} 段轉文字` : ''}` }, subjectId);
}

/** 大的 mp3：在音框的開頭切開（不用解碼，也不會變大） */
async function mp3Cuts(file) {
  const h = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  let start = 0;
  if (str(h, 0, 3) === 'ID3') start = 10 + ((h[6] & 127) << 21 | (h[7] & 127) << 14 | (h[8] & 127) << 7 | (h[9] & 127)) + (h[5] & 0x10 ? 10 : 0);
  const okHdr = (u, i) => u[i] === 0xFF && (u[i + 1] & 0xE0) === 0xE0 && ((u[i + 1] >> 3) & 3) !== 1 && ((u[i + 1] >> 1) & 3) !== 0 && (u[i + 2] >> 4) !== 15 && (u[i + 2] >> 4) !== 0 && ((u[i + 2] >> 2) & 3) !== 3;
  const cuts = [];
  let a = start;
  while (a < file.size) {
    let b = a + MP3_PIECE;
    if (b >= file.size - 64 * 1024) { cuts.push([a, file.size]); break; }
    const win = new Uint8Array(await file.slice(b, b + 64 * 1024).arrayBuffer());
    let k = -1;
    for (let i = 0; i < win.length - 4; i++) if (okHdr(win, i)) { k = i; break; }
    b = k >= 0 ? b + k : b;
    cuts.push([a, b]);
    a = b;
  }
  return cuts;
}

/** 解碼成 16kHz 單聲道（解碼時直接降取樣，比較省記憶體） */
function decodeMono16k(ab) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OAC) return Promise.reject(new Error('不支援'));
  const ctx = new OAC(1, 16000, 16000);
  return new Promise((res, rej) => {
    let done = false;
    const ok = buf => {
      if (done) return; done = true;
      const n = buf.length, ch = buf.numberOfChannels;
      if (ch === 1) { res(buf.getChannelData(0).slice()); return; }
      const out = new Float32Array(n);
      for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / ch; }
      res(out);
    };
    const fail = e => { if (!done) { done = true; rej(e || new Error('解不開')); } };
    try { const p = ctx.decodeAudioData(ab, ok, fail); if (p && p.then) p.then(ok, fail); } catch (e) { fail(e); }
  });
}

/** 大的 wav（例如 44.1kHz 立體聲，很佔空間）：一小塊一小塊解碼成 16kHz 單聲道，每 5 分鐘一段 */
async function wavTo16k(file, onProgress) {
  const head = new Uint8Array(await file.slice(0, Math.min(file.size, 1 << 16)).arrayBuffer());
  const dv = new DataView(head.buffer);
  let p = 12, fmt = null, dataOff = -1, dataLen = 0;
  while (p + 8 <= head.length) {
    const id = str(head, p, 4), len = dv.getUint32(p + 4, true);
    if (id === 'fmt ') fmt = head.slice(p, p + 8 + len);
    if (id === 'data') { dataOff = p + 8; dataLen = len; break; }
    p += 8 + len + (len & 1);
  }
  if (!fmt || dataOff < 0) throw new Error('這個 wav 檔讀不懂');
  if (!dataLen || dataLen === 0xFFFFFFFF || dataOff + dataLen > file.size) dataLen = file.size - dataOff;
  const blockAlign = new DataView(fmt.buffer).getUint16(20, true) || 4;
  const piece = Math.floor(8 * 1024 * 1024 / blockAlign) * blockAlign;
  const per = SEG_SEC * 16000;
  const out = [];
  let acc = [], accLen = 0;
  const flush = () => {
    if (!accLen) return;
    const all = new Float32Array(accLen); let o = 0;
    for (const a of acc) { all.set(a, o); o += a.length; }
    out.push(pcmToWav(all, 16000));
    acc = []; accLen = 0;
  };
  for (let off = 0; off < dataLen; off += piece) {
    const len = Math.min(piece, dataLen - off);
    const hdr = new DataView(new ArrayBuffer(12));
    hdr.setUint32(0, 0x46464952, true); hdr.setUint32(4, 4 + fmt.length + 8 + len, true); hdr.setUint32(8, 0x45564157, true);
    const dh = new DataView(new ArrayBuffer(8));
    dh.setUint32(0, 0x61746164, true); dh.setUint32(4, len, true);
    const chunk = new Blob([hdr.buffer, fmt, dh.buffer, file.slice(dataOff + off, dataOff + off + len)]);
    let pcm = await decodeMono16k(await chunk.arrayBuffer());
    while (pcm.length) {
      const take = Math.min(pcm.length, per - accLen);
      acc.push(pcm.subarray(0, take)); accLen += take; pcm = pcm.subarray(take);
      if (accLen >= per) flush();
    }
    if (onProgress) onProgress(Math.min(1, (off + len) / dataLen));
  }
  flush();
  if (!out.length) throw new Error('這個 wav 檔沒有聲音');
  return out;
}
