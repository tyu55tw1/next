// 資料都存在這支手機的 IndexedDB（照片、錄音也在裡面）。每筆都有 id、updatedAt，刪除是做記號（deleted），
// 這樣兩支手機互相匯入時才知道誰比較新、哪些已經刪掉。
const DB_NAME = 'readingNotes';
const STORES = ['subjects', 'books', 'notes', 'cards', 'terms', 'mistakes', 'sessions', 'logs', 'blobs', 'meta'];
export const SYNC_STORES = ['subjects', 'books', 'notes', 'cards', 'terms', 'mistakes', 'sessions', 'logs'];
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

async function tx(store, mode, fn) {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    let out;
    Promise.resolve(fn(t.objectStore(store))).then(v => { out = v; }, rej);
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('abort'));
  });
}

// 1.2：每台裝置一個代號（雲端同步用：每台寫自己的同步檔；筆記記得是哪台建的，AI 整理只在那台做，不會兩台重複整理）
export function deviceId() {
  let d = localStorage.getItem('notes.deviceId');
  if (!d) { d = uid('d'); localStorage.setItem('notes.deviceId', d); }
  return d;
}

export function uid(p = '') {
  const a = crypto.getRandomValues(new Uint8Array(9));
  return p + Date.now().toString(36) + Array.from(a, b => (b % 36).toString(36)).join('');
}

// 簡單快取：每個 store 第一次讀全部進記憶體，之後讀寫都同步更新（資料量是個人筆記，幾千筆以內）
const cache = {};
async function load(s) {
  if (!cache[s]) cache[s] = tx(s, 'readonly', st => req(st.getAll())).then(list => new Map(list.map(x => [x.id, x])));
  return cache[s];
}

export async function all(s, withDeleted = false) {
  const m = await load(s);
  const v = [...m.values()];
  return withDeleted ? v : v.filter(x => !x.deleted);
}
export async function get(s, id) { if (!id) return null; const m = await load(s); const x = m.get(id); return x && !x.deleted ? x : null; }
export async function getRaw(s, id) { const m = await load(s); return m.get(id) || null; }

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
let changeTimer = null;
const changed = new Set();
function emit(s) {
  changed.add(s);
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => { const c = new Set(changed); changed.clear(); listeners.forEach(f => { try { f(c); } catch (e) { console.error(e); } }); }, 30);
}

export async function put(s, obj, { keepTime = false } = {}) {
  if (!obj.id) obj.id = uid(s[0]);
  if (!keepTime) obj.updatedAt = Date.now();
  if (s === 'notes' && !obj.createdAt && !obj.dev) obj.dev = deviceId();
  if (!obj.createdAt) obj.createdAt = obj.updatedAt || Date.now();
  await tx(s, 'readwrite', st => req(st.put(obj)));
  (await load(s)).set(obj.id, obj);
  emit(s);
  return obj;
}

export async function putMany(s, list) {
  if (!list.length) return;
  await tx(s, 'readwrite', st => Promise.all(list.map(o => req(st.put(o)))));
  const m = await load(s);
  list.forEach(o => m.set(o.id, o));
  emit(s);
}

export async function update(s, id, patch) {
  const o = await getRaw(s, id);
  if (!o) return null;
  return put(s, Object.assign({}, o, typeof patch === 'function' ? patch(o) : patch));
}

export async function remove(s, id) { return update(s, id, { deleted: true }); }

// ---- 檔案（照片、註記圖層、錄音）：不進快取，用到才讀 ----
export async function putBlob(id, blob, extra = {}) {
  const o = Object.assign({ id, blob, type: blob.type, size: blob.size, updatedAt: Date.now() }, extra);
  await tx('blobs', 'readwrite', st => req(st.put(o)));
  emit('blobs');
  return id;
}
export async function getBlob(id) { if (!id) return null; return tx('blobs', 'readonly', st => req(st.get(id))); }
export async function hasBlob(id) { return tx('blobs', 'readonly', st => req(st.count(id))).then(n => n > 0); }
export async function delBlob(id) { await tx('blobs', 'readwrite', st => req(st.delete(id))); }
export async function blobKeys() { return tx('blobs', 'readonly', st => req(st.getAllKeys())); }
export async function blobMeta() {
  // 只拿大小和型別（不把每張照片都讀進記憶體）
  const d = await open();
  return new Promise((res, rej) => {
    const out = [];
    const c = d.transaction('blobs').objectStore('blobs').openCursor();
    c.onsuccess = () => { const cur = c.result; if (!cur) return res(out); const v = cur.value; out.push({ id: v.id, type: v.type, size: v.size, w: v.w, h: v.h, u: v.updatedAt || 0 }); cur.continue(); };
    c.onerror = () => rej(c.error);
  });
}

// ---- 設定和小資料 ----
export async function meta(key, def = null) { const m = await load('meta'); const x = m.get(key); return x ? x.v : def; }
export async function setMeta(key, v) { return put('meta', { id: key, v }); }

export async function wipe() {
  const d = await open();
  await new Promise((res, rej) => { const t = d.transaction(STORES, 'readwrite'); STORES.forEach(s => t.objectStore(s).clear()); t.oncomplete = res; t.onerror = () => rej(t.error); });
  for (const k of Object.keys(cache)) delete cache[k];
  emit('subjects');
}

// 把舊的刪除記號清掉（超過 90 天），檔案沒人用就刪
export async function compact() {
  const old = Date.now() - 90 * 864e5;
  for (const s of SYNC_STORES) {
    const m = await load(s);
    const dead = [...m.values()].filter(x => x.deleted && x.updatedAt < old);
    if (dead.length) { await tx(s, 'readwrite', st => Promise.all(dead.map(x => req(st.delete(x.id))))); dead.forEach(x => m.delete(x.id)); }
  }
  const used = new Set();
  for (const n of await all('notes', true)) {
    if (n.deleted) continue;
    (n.imageIds || []).forEach(i => { used.add(i); used.add(i + '.ann'); });
    (n.audioIds || []).forEach(i => used.add(i));
  }
  for (const m of await all('mistakes')) if (m.imageId) used.add(m.imageId);
  for (const s of await all('subjects')) for (const e of s.exams || []) for (const i of (e && e.scope && e.scope.imageIds) || []) used.add(i);   // 1.3：考試範圍通知照片
  const keys = await blobKeys();
  const tmpOld = Date.now() - 2 * 864e5;
  for (const k of keys) {
    if (used.has(k)) continue;
    const b = await getBlob(k);
    if (b && b.updatedAt < tmpOld) await delBlob(k);
  }
}
