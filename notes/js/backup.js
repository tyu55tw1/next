// 備份和兩支手機搬筆記：匯出成一個 zip（data.json＋照片／錄音），另一支匯入時「合併」，不會蓋掉對方新寫的。
import * as db from './db.js';
import { makeZip, readZip } from './zip.js';
import { ymd } from './util.js';
import { mergeSubjectExams, joinExams } from './exams.js';   // 1.3：一科多次考試

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/ogg': 'ogg' };

export async function exportBackup({ media = true, onProgress } = {}) {
  const data = { app: 'readingNotes', format: 1, at: Date.now(), device: navigator.userAgent.slice(0, 80), stores: {}, blobs: [] };
  for (const s of db.SYNC_STORES) data.stores[s] = await db.all(s, true);
  const meta = {};
  for (const k of ['corrections', 'lastBackup']) meta[k] = await db.meta(k);
  data.meta = meta;
  const files = [];
  if (media) {
    const metas = await db.blobMeta();
    for (const m of metas) {
      const b = await db.getBlob(m.id);
      if (!b) continue;
      const type = (b.type || '').split(';')[0];
      const name = `blobs/${m.id}.${EXT[type] || 'bin'}`;
      data.blobs.push({ id: m.id, type: b.type, name, w: b.w, h: b.h });
      files.push({ name, blob: b.blob });
    }
  }
  files.unshift({ name: 'data.json', blob: new Blob([JSON.stringify(data)], { type: 'application/json' }) });
  const zip = await makeZip(files, onProgress);
  await db.setMeta('lastBackup', Date.now());
  return { blob: zip, name: `讀書筆記備份-${ymd()}${media ? '' : '-不含照片'}.zip`, count: files.length };
}

/** 合併匯入：比 updatedAt，新的贏；刪除記號也會同步過來 */
export async function importBackup(file, onProgress) {
  const map = await readZip(file);
  const dj = map.get('data.json');
  if (!dj) throw new Error('這不是讀書筆記的備份檔');
  const data = JSON.parse(await dj.text());
  if (data.app !== 'readingNotes') throw new Error('這不是讀書筆記的備份檔');
  const res = await mergeData(data);
  res.blobs = 0;
  const blobs = data.blobs || [];
  for (let i = 0; i < blobs.length; i++) {
    const b = blobs[i];
    if (!(await db.hasBlob(b.id)) && map.has(b.name)) {
      const raw = map.get(b.name);
      await db.putBlob(b.id, new Blob([raw], { type: b.type }), { w: b.w, h: b.h });
      res.blobs++;
    }
    if (onProgress) onProgress((i + 1) / blobs.length);
  }
  return res;
}

/** 合併資料（備份檔匯入、1.2 雲端同步都用這個）：比 updatedAt，新的贏；刪除記號也會合過來。
 *  srcDev：同步檔是哪台的（舊筆記沒有記是哪台建的，就當成那台的，AI 整理留給那台做） */
export async function mergeData(data, { srcDev = '' } = {}) {
  const res = { added: 0, updated: 0, same: 0 };
  for (const s of db.SYNC_STORES) {
    const list = (data.stores && data.stores[s]) || [];
    const put = [];
    for (const r0 of list) {
      if (!r0 || !r0.id) continue;
      const cur = await db.getRaw(s, r0.id);
      const r = s === 'notes' && srcDev && !r0.dev ? Object.assign({}, r0, { dev: srcDev }) : r0;
      if (!cur) { put.push(r); if (!r.deleted) res.added++; }
      else if (s === 'subjects' && !r.deleted && !cur.deleted) {
        // 1.3：科目的考試一筆一筆比新舊（不然一台改範圍、另一台改科目名稱，比較舊的那台會蓋掉範圍）
        const [win, lose] = (r.updatedAt || 0) > (cur.updatedAt || 0) ? [r, cur] : [cur, r];
        const m = mergeSubjectExams(win, lose);
        if (m) { m.updatedAt = Math.max(r.updatedAt || 0, cur.updatedAt || 0) + 1; put.push(m); res.updated++; }
        else if (win === r) { put.push(r); res.updated++; }
        else res.same++;
      }
      else if ((r.updatedAt || 0) > (cur.updatedAt || 0)) { put.push(r); res.updated++; }
      else res.same++;
    }
    await db.putMany(s, put);
  }
  // 兩支手機各自建了同名的科目 → 合成一個
  if (res.added || res.updated) await mergeDuplicateSubjects();
  const corr = (data.meta && data.meta.corrections) || [];
  if (corr.length) {
    const mine = await db.meta('corrections', []);
    const key = c => c.title + '|' + c.right;
    const seen = new Set(mine.map(key));
    const add = corr.filter(c => !seen.has(key(c)));
    if (add.length) await db.setMeta('corrections', mine.concat(add).slice(-40));
  }
  return res;
}

/** 1.2：目前全部的資料（不含照片），雲端同步檔、每天的雲端備份用 */
export async function dataSnapshot(extra = {}) {
  const data = Object.assign({ app: 'readingNotes', format: 1, at: Date.now(), stores: {} }, extra);
  for (const s of db.SYNC_STORES) data.stores[s] = await db.all(s, true);
  data.meta = { corrections: await db.meta('corrections', []) };
  return data;
}

export async function mergeSubjects(fromId, toId) {
  if (fromId === toId) return;
  for (const s of ['notes', 'cards', 'terms', 'mistakes', 'books', 'sessions', 'logs']) {
    const list = (await db.all(s)).filter(x => x.subjectId === fromId);
    if (list.length) await db.putMany(s, list.map(x => Object.assign({}, x, { subjectId: toId, updatedAt: Date.now() })));
  }
  const from = await db.get('subjects', fromId), to = await db.get('subjects', toId);
  if (from && to) {
    const patch = { aliases: [...new Set([...(to.aliases || []), from.name, ...(from.aliases || [])])] };
    if (Array.isArray(to.exams) || Array.isArray(from.exams)) Object.assign(patch, joinExams(to, from));   // 1.3：考試也合在一起
    else if (!to.exam && from.exam) patch.exam = from.exam;
    if (!(to.schedule || []).length && (from.schedule || []).length) patch.schedule = from.schedule;
    await db.update('subjects', toId, patch);
  }
  await db.remove('subjects', fromId);
}

async function mergeDuplicateSubjects() {
  const norm = s => String(s || '').replace(/\s/g, '').toLowerCase();
  const list = (await db.all('subjects')).sort((a, b) => a.createdAt - b.createdAt);
  const keep = new Map();
  for (const s of list) {
    const k = norm(s.name);
    if (keep.has(k)) await mergeSubjects(s.id, keep.get(k).id);
    else keep.set(k, s);
  }
}
