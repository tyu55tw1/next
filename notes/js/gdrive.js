// 1.2：連 Google 雲端硬碟（只用 App 專用的隱藏資料夾 appDataFolder，看不到你雲端硬碟裡的其他檔案）。
// Android：由 Java 連（GDrive.java），權杖加密存在手機，網頁拿不到；登入用系統瀏覽器。
// iPhone／iPad（加到主畫面的網頁）：網頁直接連 www.googleapis.com；登入時整頁轉到 Google 再轉回來，
//   拿到的權杖 1 小時有效，存在這台的這個網頁裡（localStorage），過期了在打開或回到 App 時自動再轉一次（不用按）。
import { native, isIOS, bridgeCall } from './platform.js';
import { blobToB64 } from './util.js';
import { GOOGLE_CLIENT } from './sync-config.js';

export const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/';
const AUTH = 'notes.gAuth';        // iPhone：{client, email, tok, exp, state}
const PEND = 'notes.gPend';        // iPhone：登入轉出去時記的 state
const CLIENT = 'notes.gClient';    // 這台貼的登入 ID
const SILENT = 'notes.gSilentAt';

export function platformName() {
  if (native) return 'Android';
  if (isIOS) return /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : 'iPhone';
  return '瀏覽器';
}

/** 這台能不能用雲端同步 */
export function available() {
  if (native) return typeof window.RN.driveStatus === 'function';   // 舊版 APK 沒有這個功能
  return location.protocol === 'https:';
}
export function notAvailableReason() {
  if (native) return '要先安裝 1.2 版的 App（APK）才能用雲端同步。';
  return '要用 GitHub Pages 的網址（https://）打開才能用雲端同步。';
}

/** 這台要用的登入 ID：設定裡貼的優先，沒有就用 sync-config.js 寫好的 */
export function clientId() {
  const own = (localStorage.getItem(CLIENT) || '').trim();
  if (own) return own;
  return ((native ? GOOGLE_CLIENT.android : GOOGLE_CLIENT.web) || '').trim();
}
export function configClient() { return ((native ? GOOGLE_CLIENT.android : GOOGLE_CLIENT.web) || '').trim(); }
export function setClientId(v) { v = (v || '').trim(); if (v) localStorage.setItem(CLIENT, v); else localStorage.removeItem(CLIENT); }
export function validClient(v) { return /^[0-9]{4,30}-[a-z0-9]{8,64}\.apps\.googleusercontent\.com$/.test((v || '').trim()); }

function webAuth() { try { return JSON.parse(localStorage.getItem(AUTH) || 'null'); } catch (e) { return null; } }
function saveWebAuth(a) { if (a) localStorage.setItem(AUTH, JSON.stringify(a)); else localStorage.removeItem(AUTH); }

/** {signedIn, email, state}；state：'ok'、'expired'（要重新登入）、'refresh'（iPhone 權杖過期，要轉一下 Google） */
export function status() {
  if (!available()) return { signedIn: false, email: '', state: '' };
  if (native) {
    try { const s = JSON.parse(window.RN.driveStatus()); return { signedIn: !!s.signedIn, email: s.email || '', state: s.signedIn ? 'ok' : (s.state === 'expired' ? 'expired' : '') }; }
    catch (e) { return { signedIn: false, email: '', state: '' }; }
  }
  const a = webAuth();
  if (!a || !a.client) return { signedIn: false, email: '', state: '' };
  if (a.state === 'expired') return { signedIn: true, email: a.email || '', state: 'expired' };
  return { signedIn: true, email: a.email || '', state: a.tok && Date.now() < a.exp ? 'ok' : 'refresh' };
}
export function signedIn() { const s = status(); return s.signedIn && s.state !== 'expired'; }

// ---- iPhone：整頁轉到 Google 登入 ----
function redirectUri() { return location.origin + location.pathname.replace(/index\.html$/, ''); }
function randStr(n = 24) { const a = crypto.getRandomValues(new Uint8Array(n)); return Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); }

function webGo(client, { silent = false, hint = '' } = {}) {
  const state = randStr(16);
  localStorage.setItem(PEND, JSON.stringify({ state, client, silent, at: Date.now() }));
  const p = new URLSearchParams({ client_id: client, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE, state, include_granted_scopes: 'true' });
  if (silent) p.set('prompt', 'none'); else p.set('prompt', 'select_account');
  if (hint) p.set('login_hint', hint);
  if (silent && window.__saveNav) { try { window.__saveNav(); } catch (e) { } }   // 轉回來時回到原本那一頁
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p.toString());
}

/** 開始登入。Android：開瀏覽器，登入完 Java 會呼叫 window.syncAuthDone。iPhone：整頁轉出去。 */
export function signIn(client) {
  client = (client || '').trim();
  if (!validClient(client)) return '登入 ID 的格式不對（應該像 123456-abc….apps.googleusercontent.com）';
  if (native) return window.RN.driveSignIn(client);
  webGo(client);
  return 'ok';
}

/** iPhone：權杖過期，自動轉一下 Google（不用按），已經登入過就會馬上轉回來 */
export function silentRefresh() {
  if (native) return false;
  const a = webAuth();
  if (!a || !a.client || a.state === 'expired') return false;
  const last = +(localStorage.getItem(SILENT) || 0);
  if (Date.now() - last < 10 * 60 * 1000) return false;   // 10 分鐘內轉過就不再轉，免得一直跳
  localStorage.setItem(SILENT, String(Date.now()));
  webGo(a.client, { silent: true, hint: a.email || '' });
  return true;
}

export function signOut() {
  if (native) { try { window.RN.driveSignOut(); } catch (e) { } return; }
  saveWebAuth(null);
}

/** iPhone：從 Google 轉回來時（網址 # 後面帶著權杖），在畫面開始前先處理。回傳 {ok,error,silent} 或 null */
export const redirectResult = (() => {
  if (native || !location.hash || !/state=/.test(location.hash)) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  let pend = null;
  try { pend = JSON.parse(localStorage.getItem(PEND) || 'null'); } catch (e) { }
  history.replaceState(null, '', location.pathname + location.search);   // 權杖不留在網址上
  if (!pend || pend.state !== h.get('state') || Date.now() - pend.at > 15 * 60 * 1000) return { ok: false, error: '登入的回應對不上，請再登入一次' };
  localStorage.removeItem(PEND);
  const err = h.get('error');
  const prev = webAuth() || {};
  if (err) {
    if (pend.silent) { saveWebAuth(Object.assign(prev, { state: 'expired', tok: '' })); return { ok: false, silent: true, error: '雲端同步要重新登入 Google' }; }
    return { ok: false, error: err === 'access_denied' ? '你取消了登入' : 'Google 回覆：' + err };
  }
  const tok = h.get('access_token');
  if (!tok) return { ok: false, error: '沒有拿到權杖' };
  if (!(h.get('scope') || SCOPE).includes('drive.appdata')) return { ok: false, error: '登入時沒有勾選「雲端硬碟」的權限，請再登入一次並勾選' };
  saveWebAuth({ client: pend.client, email: prev.client === pend.client ? prev.email || '' : '', tok, exp: Date.now() + (Math.max(120, +(h.get('expires_in') || 3600)) - 90) * 1000, state: 'ok' });
  return { ok: true, silent: !!pend.silent };
})();

/** 登入後記下 email（設定頁顯示） */
export async function fetchEmail() {
  const r = await api('GET', 'drive/v3/about', { query: 'fields=' + encodeURIComponent('user(emailAddress)') });
  const email = r.ok && r.data && r.data.user ? r.data.user.emailAddress || '' : '';
  if (email && !native) { const a = webAuth(); if (a) { a.email = email; saveWebAuth(a); } }
  return email;
}

export class DriveError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function parse(r) {
  let data = null;
  if (r.body) { try { data = JSON.parse(r.body); } catch (e) { data = null; } }
  return { ok: !!r.ok, status: r.status || 0, data, error: r.error || (data && data.error && data.error.message) || '' };
}

/** Drive API。save：要內容（下載），回傳 {ok,status,blob} */
export async function api(method, path, { query = '', json = null, save = false } = {}) {
  if (native) {
    const r = await bridgeCall(id => window.RN.driveApi(id, method, path, query, json ? JSON.stringify(json) : null, !!save));
    if (save) {
      if (!r || !r.ok || !r.url) return { ok: false, status: (r && r.status) || 0, error: (r && r.error) || '' };
      const res = await fetch(r.url);
      return { ok: res.ok, status: res.status, blob: await res.blob() };
    }
    return parse(r || {});
  }
  const a = webAuth();
  if (!a || !a.tok || Date.now() > a.exp) return { ok: false, status: 401, error: 'notsignedin' };
  let res;
  try {
    res = await fetch(API + path + (query ? '?' + query : ''), {
      method, headers: Object.assign({ Authorization: 'Bearer ' + a.tok }, json ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      body: json ? JSON.stringify(json) : undefined,
    });
  } catch (e) { return { ok: false, status: 0, error: '連不上' }; }
  if (res.status === 401) { a.exp = 0; saveWebAuth(a); }
  if (save && res.ok) return { ok: true, status: res.status, blob: await res.blob() };
  return parse({ ok: res.ok, status: res.status, body: await res.text() });
}

/** 上傳一個檔。id 有值＝更新那個檔（內容＋資訊），沒有＝建新檔。回傳 {ok,status,data:{id,version,...}} */
export async function upload({ id = '', meta, blob, fields = 'id,version,appProperties,createdTime' }) {
  const path = id ? 'upload/drive/v3/files/' + encodeURIComponent(id) : 'upload/drive/v3/files';
  const method = id ? 'PATCH' : 'POST';
  const m = Object.assign({}, meta, { mimeType: blob.type || meta.mimeType || 'application/octet-stream' });
  if (id) delete m.parents;   // 更新時不能改資料夾
  const query = 'fields=' + encodeURIComponent(fields);
  if (native) {
    const fid = window.RN.syncFileBegin();
    const CH = 786432;
    for (let i = 0; i < blob.size; i += CH) {
      if (!window.RN.syncFileChunk(fid, await blobToB64(blob.slice(i, i + CH)))) return { ok: false, status: 0, error: '寫暫存檔失敗' };
    }
    if (!blob.size) window.RN.syncFileChunk(fid, '');
    return parse(await bridgeCall(cb => window.RN.driveUpload(cb, method, path, query, JSON.stringify(m), fid)) || {});
  }
  const a = webAuth();
  if (!a || !a.tok || Date.now() > a.exp) return { ok: false, status: 401, error: 'notsignedin' };
  const auth = { Authorization: 'Bearer ' + a.tok };
  try {
    if (blob.size > 4 * 1024 * 1024) {
      // 大檔（錄音）：resumable。拿不到上傳網址時退回一般上傳
      const r = await fetch(API + path + '?uploadType=resumable&' + query, { method, headers: Object.assign({ 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': m.mimeType, 'X-Upload-Content-Length': String(blob.size) }, auth), body: JSON.stringify(m) });
      const loc = r.ok ? r.headers.get('Location') : null;
      if (!r.ok) return parse({ ok: false, status: r.status, body: await r.text() });
      if (loc && loc.startsWith(API + 'upload/drive/v3/')) {
        const p = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': m.mimeType }, body: blob });
        return parse({ ok: p.ok, status: p.status, body: await p.text() });
      }
    }
    const bd = 'rnb' + randStr(8);
    const body = new Blob([`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(m)}\r\n--${bd}\r\nContent-Type: ${m.mimeType}\r\n\r\n`, blob, `\r\n--${bd}--`]);
    const r = await fetch(API + path + '?uploadType=multipart&' + query, { method, headers: Object.assign({ 'Content-Type': 'multipart/related; boundary=' + bd }, auth), body });
    if (r.status === 401) { a.exp = 0; saveWebAuth(a); }
    return parse({ ok: r.ok, status: r.status, body: await r.text() });
  } catch (e) { return { ok: false, status: 0, error: '連不上' }; }
}

/** 列出 appDataFolder 裡符合條件的檔（自動翻頁） */
export async function list(q, fields = 'id,name,version,modifiedTime,createdTime,size,appProperties') {
  const out = [];
  let page = '';
  for (let guard = 0; guard < 50; guard++) {
    const query = 'spaces=appDataFolder&pageSize=1000&q=' + encodeURIComponent(q) + '&fields=' + encodeURIComponent(`nextPageToken,files(${fields})`) + (page ? '&pageToken=' + encodeURIComponent(page) : '');
    const r = await api('GET', 'drive/v3/files', { query });
    if (!r.ok) throw new DriveError(r.status, r.error || '列不出雲端的檔案');
    out.push(...((r.data && r.data.files) || []));
    page = r.data && r.data.nextPageToken;
    if (!page) break;
  }
  return out;
}

export async function download(id) {
  const r = await api('GET', 'drive/v3/files/' + encodeURIComponent(id), { query: 'alt=media', save: true });
  if (!r.ok) throw new DriveError(r.status, '下載失敗（' + r.status + '）');
  return r.blob;
}
export async function remove(id) {
  const r = await api('DELETE', 'drive/v3/files/' + encodeURIComponent(id));
  return r.ok || r.status === 404;
}
export async function setProps(id, appProperties) {
  const r = await api('PATCH', 'drive/v3/files/' + encodeURIComponent(id), { query: 'fields=id', json: { appProperties } });
  return r.ok;
}
