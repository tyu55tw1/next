// 1.2：雲端同步（你自己的 Google 雲端硬碟）＋每天自動備份。
//
// 怎麼同步：每台裝置在雲端寫一份自己的同步檔（dev-裝置代號），裡面是這台知道的全部筆記資料（含刪除記號）；
//   每台再把別台的同步檔讀進來「合併」（跟匯入備份檔一樣：比 updatedAt，新的贏），所以不會互相蓋掉。
//   照片、註記、錄音每個一個檔（b-檔案代號），只傳一次；有用到、這台沒有的才下載。
// 沒網路、沒登入：一樣照常用，之後有網路再補同步。
// 每天自動備份：每天第一次同步時存一份有日期的備份（backup-YYYY-MM-DD），留最近 7 份；
//   誤刪可以到「備份和搬家 → 雲端自動備份」把那天還在的筆記找回來。
import * as db from './db.js';
import * as gd from './gdrive.js';
import { mergeData, dataSnapshot } from './backup.js';
import { online, native } from './platform.js';
import { ymd } from './util.js';

const KEEP_BACKUPS = 7;
const MAX_BYTES_PER_RUN = 60 * 1024 * 1024;   // 一次最多傳 60MB 的照片／錄音，其餘下一輪接著傳
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3' };

let running = false, again = false, lastErr = '', progress = '', devices = [];
const listeners = new Set();
export function onSync(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { listeners.forEach(f => { try { f(syncState()); } catch (e) { } }); }
export function syncState() { return { running, lastErr, progress, devices }; }

export function enabled() { return gd.available() && gd.signedIn(); }

// ---- 壓縮（同步檔、備份檔都是 JSON，壓起來小很多） ----
async function pack(obj) {
  const s = JSON.stringify(obj);
  if (typeof CompressionStream === 'undefined') return new Blob([s], { type: 'application/json' });
  const st = new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Blob([await new Response(st).arrayBuffer()], { type: 'application/gzip' });
}
async function unpack(blob) {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  let text;
  if (head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('這台的系統太舊，讀不了雲端的同步檔（iPhone 要 iOS 16.4 以上）');
    text = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  } else text = await blob.text();
  const d = JSON.parse(text);
  if (!d || d.app !== 'readingNotes') throw new Error('雲端的同步檔不是讀書筆記的');
  return d;
}

// 本機資料有沒有變：筆數＋每筆 updatedAt 加總（有改過的一定會換 updatedAt）
async function localSig() {
  let n = 0, sum = 0;
  for (const s of db.SYNC_STORES) for (const x of await db.all(s, true)) { n++; sum = (sum + (x.updatedAt || 0) % 1e9) % 1e15; }
  return n + ':' + sum + ':' + (await db.meta('corrections', [])).length;
}

/** 有用到的照片／註記／錄音 → id: 'img' | 'audio' */
async function referenced() {
  const used = new Map();
  for (const n of await db.all('notes')) {
    (n.imageIds || []).forEach(i => { used.set(i, 'img'); used.set(i + '.ann', 'ann'); });
    (n.audioIds || []).forEach(i => used.set(i, 'audio'));
  }
  for (const m of await db.all('mistakes')) if (m.imageId) used.set(m.imageId, 'img');
  for (const s of await db.all('subjects')) for (const e of s.exams || []) for (const i of (e && e.scope && e.scope.imageIds) || []) used.set(i, 'img');   // 1.3：考試範圍通知照片
  return used;
}

function q(kind) { return `appProperties has { key='kind' and value='${kind}' } and trashed=false`; }

/** 同步一次：讀別台 → 照片錄音 → 寫自己的 → 每天備份 */
export async function syncNow() {
  if (!enabled()) return;
  if (running) { again = true; return; }
  if (!online()) { lastErr = '沒有網路，有網路會自動同步'; emit(); return; }
  if (gd.status().state === 'refresh') { lastErr = '要重新連線 Google'; emit(); return; }
  running = true; lastErr = ''; progress = '同步中…'; emit();
  try {
    const me = db.deviceId();
    // 1. 讀別台的同步檔（自己的也讀：這台清除過資料時，從雲端拿回來）
    const files = await gd.list(q('dev'));
    const seen = await db.meta('syncSeen', {});
    let pulled = 0;
    for (const f of files) {
      if (seen[f.id] === f.version) continue;
      progress = '讀取' + ((f.appProperties && f.appProperties.name) || '別台') + '的筆記…'; emit();
      const data = await unpack(await gd.download(f.id));
      const r = await mergeData(data, { srcDev: (f.appProperties && f.appProperties.dev) || '' });
      pulled += r.added + r.updated;
      seen[f.id] = f.version;
    }
    for (const k of Object.keys(seen)) if (!files.some(f => f.id === k)) delete seen[k];
    await db.setMeta('syncSeen', seen);
    devices = files.map(f => ({ id: f.id, me: f.appProperties && f.appProperties.dev === me, name: (f.appProperties && f.appProperties.name) || '裝置', at: Date.parse(f.modifiedTime) || 0 }));

    // 2. 照片、註記、錄音
    await syncBlobs({ force: pulled > 0 || Date.now() - (await db.meta('syncBlobsAt', 0)) > 15 * 60 * 1000 });

    // 3. 寫自己的同步檔
    const mine = files.find(f => f.appProperties && f.appProperties.dev === me);
    const sig = await localSig();
    if (!mine || sig !== (await db.meta('syncSig'))) {
      progress = '上傳這台的筆記…'; emit();
      const data = await dataSnapshot({ kind: 'dev', dev: me, devName: gd.platformName() });
      const blob = await pack(data);
      const r = await gd.upload({ id: mine ? mine.id : '', blob, meta: { name: `dev-${me}.json${blob.type === 'application/gzip' ? '.gz' : ''}`, parents: ['appDataFolder'], appProperties: { kind: 'dev', dev: me, name: gd.platformName() } } });
      if (!r.ok) throw new gd.DriveError(r.status, '上傳失敗（' + r.status + '）');
      seen[r.data.id] = r.data.version;
      await db.setMeta('syncSeen', seen);
      await db.setMeta('syncSig', sig);
      const d = devices.find(x => x.me); if (d) d.at = Date.now(); else devices.push({ id: r.data.id, me: true, name: gd.platformName(), at: Date.now() });
    }

    // 4. 每天自動備份（每天第一次同步時）＋清掉沒人用的雲端照片
    await dailyBackup();
    await db.setMeta('syncLastOk', Date.now());
    lastErr = '';
  } catch (e) {
    console.error(e);
    lastErr = errText(e);
  } finally {
    running = false; progress = ''; emit();
    if (again) { again = false; setTimeout(syncNow, 800); }
  }
}

function errText(e) {
  const st = e && e.status;
  if (st === 401) return gd.status().state === 'expired' ? '雲端同步要重新登入 Google' : '要重新連線 Google';
  if (st === 403) return '雲端硬碟拒絕了（可能是空間滿了、或 Google Cloud 沒有啟用 Drive API）';
  if (st === 0) return '連不上 Google，等一下會再試';
  return (e && e.message) || '同步失敗，等一下會再試';
}

async function syncBlobs({ force = false } = {}) {
  const used = await referenced();
  const up = await db.meta('syncBlobUp', {});
  const local = new Map((await db.blobMeta()).map(m => [m.id, m]));
  const skipAudio = !(await db.meta('syncAudio', true));
  const toUp = [...used.keys()].filter(id => local.has(id) && up[id] !== local.get(id).u);
  const missing = [...used.entries()].filter(([id, k]) => !local.has(id) && !(skipAudio && k === 'audio'));
  if (!force && !toUp.length && !missing.length) return;
  progress = '比對照片和錄音…'; emit();
  const remote = new Map();
  for (const f of await gd.list(q('blob'), 'id,appProperties,createdTime')) {
    const p = f.appProperties || {};
    if (p.bid && !remote.has(p.bid)) remote.set(p.bid, { id: f.id, u: +p.u || 0, p });
  }
  let bytes = 0, n = 0, more = false;
  const save = () => db.setMeta('syncBlobUp', up);
  // 下載：有用到、這台沒有（或雲端的註記比較新）
  for (const [id, kind] of used) {
    if (skipAudio && kind === 'audio') continue;
    const r = remote.get(id), l = local.get(id);
    if (!r || (l && r.u <= l.u)) continue;
    if (bytes > MAX_BYTES_PER_RUN) { more = true; break; }
    progress = `下載照片和錄音（${++n}）…`; emit();
    try {
      const b = await gd.download(r.id);
      const p = r.p;
      await db.putBlob(id, new Blob([b], { type: p.type || b.type || '' }), { updatedAt: r.u, w: p.w ? +p.w : undefined, h: p.h ? +p.h : undefined });
      up[id] = r.u; bytes += b.size;
      if (n % 10 === 0) await save();
    } catch (e) { console.warn('下載失敗', id, e); }
  }
  // 上傳：這台有、雲端沒有（或這台的註記比較新）
  n = 0;
  for (const id of toUp) {
    const l = local.get(id), r = remote.get(id);
    if (r && r.u >= l.u) { up[id] = l.u; continue; }
    if (bytes > MAX_BYTES_PER_RUN) { more = true; break; }
    const b = await db.getBlob(id);
    if (!b || !b.blob) continue;
    progress = `上傳照片和錄音（${++n}/${toUp.length}）…`; emit();
    const type = (b.type || b.blob.type || 'application/octet-stream');
    const props = { kind: 'blob', bid: id, u: String(l.u), type: type.slice(0, 60) };
    if (b.w) props.w = String(b.w); if (b.h) props.h = String(b.h);
    const res = await gd.upload({ id: r ? r.id : '', blob: new Blob([b.blob], { type: type.split(';')[0] }), meta: { name: `b-${id}.${EXT[type.split(';')[0]] || 'bin'}`, parents: ['appDataFolder'], appProperties: props }, fields: 'id' });
    if (!res.ok) { if (res.status === 403) throw new gd.DriveError(403, ''); continue; }
    up[id] = l.u; bytes += b.blob.size;
    if (n % 10 === 0) await save();
  }
  await save();
  await db.setMeta('syncBlobsAt', Date.now());
  if (more) again = true;
  return { remote, used };
}

// ---- 每天自動備份 ----
export async function listBackups() {
  const list = await gd.list(q('backup'));
  return list.filter(f => f.appProperties && /^\d{4}-\d{2}-\d{2}$/.test(f.appProperties.day))
    .map(f => ({ id: f.id, day: f.appProperties.day, at: Date.parse(f.createdTime) || 0, notes: +(f.appProperties.notes || 0), size: +(f.size || 0), name: f.appProperties.name || '' }))
    .sort((a, b) => b.day.localeCompare(a.day) || a.at - b.at);
}

async function dailyBackup() {
  const today = ymd();
  if ((await db.meta('syncBackupDay')) === today) return;
  progress = '每天自動備份…'; emit();
  let list = await listBackups();
  if (!list.some(b => b.day === today)) {
    const data = await dataSnapshot({ kind: 'backup', day: today, dev: db.deviceId(), devName: gd.platformName() });
    const count = data.stores.notes.filter(n => !n.deleted).length;
    const blob = await pack(data);
    const r = await gd.upload({ blob, meta: { name: `backup-${today}.json${blob.type === 'application/gzip' ? '.gz' : ''}`, parents: ['appDataFolder'], appProperties: { kind: 'backup', day: today, notes: String(count), name: gd.platformName() } } });
    if (!r.ok) throw new gd.DriveError(r.status, '自動備份失敗（' + r.status + '）');
    list.unshift({ id: r.data.id, day: today, at: Date.now(), notes: count });
  }
  // 留最近 7 天的（同一天有兩份就留先存的那份）
  const keep = [], days = new Set();
  for (const b of list) {
    if (!days.has(b.day) && keep.length < KEEP_BACKUPS) { days.add(b.day); keep.push(b); }
    else await gd.remove(b.id);
  }
  await db.setMeta('cloudBackupAt', Math.max(...keep.map(b => b.at), Date.now()));
  await db.setMeta('syncBackupDay', today);
  await cleanBlobs(keep);
}

/** 雲端的照片／錄音沒有筆記在用了：先做記號；做記號之後存的備份也都不需要它（比最舊的備份還早做記號），而且超過 3 天，才刪 */
async function cleanBlobs(backups) {
  const used = await referenced();
  const oldest = backups.length ? Math.min(...backups.map(b => b.at)) : 0;
  for (const f of await gd.list(q('blob'), 'id,appProperties')) {
    const p = f.appProperties || {};
    if (!p.bid) continue;
    const orphan = +p.orphan || 0;
    if (used.has(p.bid)) { if (orphan) await gd.setProps(f.id, { orphan: null }); continue; }
    if (!orphan) await gd.setProps(f.id, { orphan: String(Date.now()) });
    else if (orphan < oldest && Date.now() - orphan > 3 * 864e5) await gd.remove(f.id);
  }
}

/** 看某天的備份可以找回哪些（這台沒有、或已經刪掉的） */
export async function previewRestore(fileId) {
  const data = await unpack(await gd.download(fileId));
  const back = {};
  let total = 0;
  for (const s of db.SYNC_STORES) {
    back[s] = [];
    for (const r of (data.stores && data.stores[s]) || []) {
      if (!r || !r.id || r.deleted) continue;
      const cur = await db.getRaw(s, r.id);
      if (!cur || cur.deleted) { back[s].push(r); total++; }
    }
  }
  return { back, total, notes: back.notes.length, cards: back.cards.length, subjects: back.subjects.length };
}

/** 找回：只把「這台沒有或已刪掉」的放回來（改成現在的時間，別台同步後也會回來）；現在還在的不動 */
export async function applyRestore(preview) {
  const now = Date.now();
  for (const s of db.SYNC_STORES) {
    const list = (preview.back[s] || []).map(r => Object.assign({}, r, { deleted: false, updatedAt: now }, s === 'notes' && !r.dev ? { dev: db.deviceId() } : {}));
    if (list.length) await db.putMany(s, list);
  }
  setTimeout(syncNow, 300);
}

// ---- 什麼時候同步 ----
let timer = null;
function soon(ms = 20000) { clearTimeout(timer); timer = setTimeout(syncNow, ms); }

export function startSync({ busyNow } = {}) {
  // iPhone：權杖過期（1 小時）時自動轉一下 Google 拿新的（畫面閃一下就回來，不用按），在打開 App 或回到 App、而且沒在打字／錄音時
  const maybeRefresh = () => {
    if (native || !gd.available()) return false;
    const st = gd.status();
    if (!st.signedIn || st.state !== 'refresh') return false;
    if (busyNow && busyNow()) return false;
    return gd.silentRefresh();
  };
  if (maybeRefresh()) return;
  // 「重新連線雲端」按鈕（今天頁、設定頁）：iPhone 先試自動換權杖，不行（或 Android）就打開 Google 登入
  document.addEventListener('click', e => {
    if (!e.target.closest || !e.target.closest('[data-reconnect]')) return;
    e.preventDefault();
    const st = gd.status();
    if (!native && st.state === 'refresh') { localStorage.removeItem('notes.gSilentAt'); if (gd.silentRefresh()) return; }
    const r = gd.signIn(gd.clientId());
    if (r !== 'ok') window.dispatchEvent(new CustomEvent('sync-auth', { detail: { ok: false, error: r } }));
  });
  if (gd.redirectResult && gd.redirectResult.ok && !gd.redirectResult.silent) { db.setMeta('syncSince', Date.now()); db.setMeta('syncSig', ''); gd.fetchEmail().catch(() => { }); }
  db.meta('syncSince', 0).then(v => { if (!v && enabled()) db.setMeta('syncSince', Date.now()); });
  db.onChange(set => {
    if (!enabled()) return;
    if (db.SYNC_STORES.some(s => set.has(s)) || set.has('blobs')) soon(20000);
  });
  window.addEventListener('online', () => soon(1500));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (enabled()) syncNow(); return; }
    if (maybeRefresh()) return;
    soon(1500);
  });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 2 * 60 * 1000);
  soon(2500);
}

/** Android：登入完 Java 會呼叫這個 */
window.syncAuthDone = r => {
  window.dispatchEvent(new CustomEvent('sync-auth', { detail: r || {} }));
  if (r && r.ok) { db.setMeta('syncSince', Date.now()); db.setMeta('syncSig', ''); soon(500); }
};
