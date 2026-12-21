// Android App 和 iPhone（網頁加到主畫面）不一樣的地方都在這裡。
// Android：window.RN 是 Java 那邊；金鑰存在 Android Keystore，網頁拿不到；Gemini 由 Java 連。
// iPhone：金鑰只存在這支手機的這個網頁裡（localStorage），不會進備份檔；Gemini 由網頁直接連。
import { blobToB64, sleep } from './util.js';

export const native = typeof window.RN !== 'undefined';
export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const standalone = native || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let seq = 0;
const waits = new Map();
window.__cb = (id, v) => { const w = waits.get(id); if (w) { waits.delete(id); w(v); } };
function call(fn) { return new Promise(res => { const id = 'c' + (++seq); waits.set(id, res); fn(id); }); }
export { call as bridgeCall };   // 1.2：雲端同步（gdrive.js）也用

const KEY = 'notes.geminiKey';   // 這個 App 專用的名稱，不跟同網址的其他 App 共用
export function keyTail() {
  if (native) return window.RN.keyTail();
  const k = localStorage.getItem(KEY) || '';
  return k.length >= 4 ? k.slice(-4) : '';
}
export function setKey(k) {
  k = (k || '').trim();
  if (native) return window.RN.setKey(k);
  if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY);
  return true;
}
export function hasKey() { return !!keyTail(); }
export function online() { return native ? window.RN.online() : navigator.onLine; }

const BASE = 'https://generativelanguage.googleapis.com/v1beta/';
async function webSend(method, url, body) {
  const key = localStorage.getItem(KEY);
  if (!key) return { ok: false, status: 0, error: 'nokey', body: '' };
  try {
    const r = await fetch(BASE + url, { signal: AbortSignal.timeout ? AbortSignal.timeout(method === 'GET' ? 20000 : 120000) : undefined, method, headers: Object.assign({ 'x-goog-api-key': key }, body ? { 'Content-Type': 'application/json' } : {}), body });
    return { ok: r.ok, status: r.status, body: await r.text() };
  } catch (e) { return { ok: false, status: 0, error: '連不上', body: '' }; }
}

/** 送一次 generateContent，回傳 {ok,status,body} */
export async function aiRaw(model, bodyObj) {
  const body = JSON.stringify(bodyObj);
  if (native) return call(id => window.RN.ai(id, model, body));
  return webSend('POST', `models/${encodeURIComponent(model)}:generateContent`, body);
}
export async function listModels() {
  const r = native ? await call(id => window.RN.models(id)) : await webSend('GET', 'models?pageSize=200');
  if (!r.ok) throw new Error(r.error === 'nokey' ? '還沒有金鑰' : '抓不到清單（' + r.status + '）');
  const j = JSON.parse(r.body);
  return (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace(/^models\//, '')).filter(n => /gemini/.test(n));
}

/** 分享或存檔。action: 'share'（傳到 LINE、雲端硬碟…）或 'save'（存到手機）。 */
export async function exportFile(blob, name, mime, action = 'share') {
  if (native) {
    const id = window.RN.fileBegin(name);
    const CH = 786432;   // 每段 768KB
    for (let i = 0; i < blob.size; i += CH) {
      const b64 = await blobToB64(blob.slice(i, i + CH));
      if (!window.RN.fileChunk(id, b64)) throw new Error('寫檔失敗');
    }
    const r = await call(cb => window.RN.fileEnd(id, action, mime, cb));
    if (r === 'fail') throw new Error('沒有存成功');
    return r;
  }
  const file = new File([blob], name, { type: mime });
  if (action === 'share' && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return 'ok'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  return 'ok';
}

/** 列印／另存 PDF */
export function printHtml(html, title) {
  if (native) { window.RN.print(html, title); return; }
  const box = document.getElementById('print-area');
  box.innerHTML = html;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); box.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => { window.print(); setTimeout(done, 1500); }, 100);
}

let wakeLock = null;
export async function keepScreen(on) {
  if (native) { window.RN.keepScreen(on); return; }
  try {
    if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { /* 不支援就算了 */ }
}
document.addEventListener('visibilitychange', () => { if (wakeLock && document.visibilityState === 'visible') keepScreen(true); });

export function widget(data) { if (native) { try { window.RN.widget(JSON.stringify(data)); } catch (e) { } } }
export function vibrate(ms) { if (!native && navigator.vibrate) navigator.vibrate(ms); }   // Android 不加震動權限

export async function persist() { try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { } return false; }
export async function storageInfo() { try { return await navigator.storage.estimate(); } catch (e) { return null; } }
export { sleep };
