/* 小日子 1.1 — 自動備份到「自己的」Google 雲端硬碟。
 * 只用 App 專用的隱藏資料夾（appDataFolder），看不到雲端硬碟裡的其他檔案。
 * 這裡只負責登入和存取檔案；內容在 app.js 先加密好才會交過來，所以雲端上看不懂。
 * 登入：整頁轉到 Google 再轉回來。通行證（權杖）1 小時有效，只存在這支手機的這個網頁裡。
 * 跟「讀書筆記」共用同一個 Google 設定，所以檔案都標 kind=xrz，只列、只刪自己的。 */
(function (root) {
  'use strict';

  // 登入用的識別碼，不是密碼，公開沒關係（別人拿到也打不開任何人的雲端硬碟）
  var CLIENT = '339337936544-t3r2qcvsb4ldkdfceno5l1st1022odoc.apps.googleusercontent.com';
  var SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  var API = 'https://www.googleapis.com/';
  var LOGIN = 'https://accounts.google.com/o/oauth2/v2/auth';
  var KIND = 'xrz', NAME = 'xiaorizi-backup-', KEEP = 7;
  var AUTH = 'xrz.gAuth', PEND = 'xrz.gPend', SILENT = 'xrz.gSilentAt';

  function ls() { return root.localStorage; }
  function readJSON(k) { try { return JSON.parse(ls().getItem(k) || 'null'); } catch (e) { return null; } }
  function auth() { return readJSON(AUTH); }
  function saveAuth(a) { try { if (a) ls().setItem(AUTH, JSON.stringify(a)); else ls().removeItem(AUTH); } catch (e) { /* 存不了就當沒登入 */ } }
  function randHex(n) { return Array.prototype.map.call(root.crypto.getRandomValues(new Uint8Array(n)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function here() { return root.location.origin + root.location.pathname.replace(/index\.html$/, ''); }

  function available() { return root.location.protocol === 'https:' || !!root.__XRZ_FAKE_CLOUD__; }

  /** state：''（沒登入）、'ok'、'refresh'（通行證過期，要轉一下 Google）、'expired'（要重新登入） */
  function status() {
    var a = auth();
    if (!a) return { state: '', email: '' };
    if (a.state === 'expired') return { state: 'expired', email: a.email || '' };
    return { state: a.tok && Date.now() < a.exp ? 'ok' : 'refresh', email: a.email || '' };
  }

  function go(o) {
    var state = randHex(16);
    ls().setItem(PEND, JSON.stringify({ state: state, silent: !!o.silent, why: o.why || '', at: Date.now() }));
    var p = new URLSearchParams({ client_id: CLIENT, redirect_uri: here(), response_type: 'token', scope: SCOPE, state: state, prompt: o.silent ? 'none' : 'select_account', hl: 'zh-TW' });
    if (o.hint) p.set('login_hint', o.hint);
    (root.__xrzGo || function (u) { root.location.assign(u); })(LOGIN + '?' + p.toString());
  }

  /** 開始登入（整頁轉到 Google）。why：'backup' 或 'restore'，回來時接著做 */
  function signIn(why) { go({ why: why }); }

  function online() { return root.navigator.onLine !== false; }
  /** 先確定連得到 Google 再轉頁，免得停在打不開的畫面 */
  function reachable() {
    if (!online()) return Promise.resolve(false);
    var ctl = root.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 3500);
    return root.fetch(API + 'generate_204', { mode: 'no-cors', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function () { clearTimeout(t); return true; }, function () { clearTimeout(t); return false; });
  }
  /** 通行證過期：不用按，轉一下 Google 就回來。3 小時內試過就不再試，免得一直跳 */
  function silentRefresh(ready) {
    var a = auth();
    if (!a || a.state === 'expired') return Promise.resolve(false);
    var last = +(ls().getItem(SILENT) || 0);
    if (Date.now() - last < 3 * 3600 * 1000 && Date.now() >= last) return Promise.resolve(false);
    return reachable().then(function (ok) {
      if (!ok || (ready && !ready())) return false;
      ls().setItem(SILENT, String(Date.now()));
      go({ silent: true, hint: a.email || '' });
      return true;
    });
  }
  function signOut() { saveAuth(null); try { ls().removeItem(PEND); ls().removeItem(SILENT); } catch (e) { /* 沒關係 */ } }

  /** 從 Google 轉回來（網址 # 後面帶著通行證）：畫面開始前先處理。沒有就回 null */
  function takeRedirect() {
    var hash = root.location.hash || '';
    if (!/(^|[#&])state=/.test(hash)) return null;
    var h = new URLSearchParams(hash.slice(1)), pend = readJSON(PEND), prev = auth() || {};
    root.history.replaceState(null, '', root.location.pathname + root.location.search); // 通行證不留在網址上
    if (!pend || pend.state !== h.get('state') || Date.now() - pend.at > 20 * 60 * 1000) return { ok: false, code: 'mismatch', silent: !!(pend && pend.silent), why: '' };
    ls().removeItem(PEND);
    var r = { silent: !!pend.silent, why: pend.why || '' }, err = h.get('error');
    if (err) {
      if (pend.silent) { prev.state = 'expired'; prev.tok = ''; saveAuth(prev); }
      r.ok = false; r.code = pend.silent ? 'expired' : err === 'access_denied' ? 'cancel' : 'google'; r.detail = err; return r;
    }
    var tok = h.get('access_token');
    if (!tok) { r.ok = false; r.code = 'google'; return r; }
    if ((h.get('scope') || SCOPE).indexOf('drive.appdata') < 0) { r.ok = false; r.code = 'scope'; return r; }
    saveAuth({ email: pend.silent ? prev.email || '' : '', tok: tok, exp: Date.now() + (Math.max(120, +(h.get('expires_in') || 3600)) - 90) * 1000, state: 'ok' });
    r.ok = true; return r;
  }

  function fail(status, msg) { var e = new Error(msg || ('雲端回覆 ' + status)); e.status = status; return e; }
  function call(method, path, body, type) {
    var a = auth();
    if (!a || !a.tok || Date.now() > a.exp) return Promise.reject(fail(401));
    var headers = { Authorization: 'Bearer ' + a.tok };
    if (type) headers['Content-Type'] = type;
    return root.fetch(API + path, { method: method, headers: headers, body: body, cache: 'no-store' }).then(function (res) {
      if (res.ok) return res;
      if (res.status === 401) { a = auth(); if (a) { a.exp = 0; saveAuth(a); } }
      return res.text().catch(function () { return ''; }).then(function (t) { throw fail(res.status, /storageQuotaExceeded/.test(t) ? 'full' : ''); });
    }, function () { throw fail(0); });
  }

  /** 這次登入的是哪個帳號（給本人確認用） */
  function fetchEmail() {
    return call('GET', 'drive/v3/about?fields=' + encodeURIComponent('user(emailAddress)')).then(function (r) { return r.json(); }).then(function (j) {
      var email = (j && j.user && j.user.emailAddress) || '', a = auth();
      if (a) { a.email = email; saveAuth(a); }
      return email;
    });
  }

  /** 雲端上小日子的備份，新的在前 */
  function list() {
    var q = "appProperties has { key='kind' and value='" + KIND + "' } and trashed=false";
    return call('GET', 'drive/v3/files?spaces=appDataFolder&pageSize=200&orderBy=' + encodeURIComponent('modifiedTime desc') + '&q=' + encodeURIComponent(q) +
      '&fields=' + encodeURIComponent('files(id,name,modifiedTime,size,appProperties)')).then(function (r) { return r.json(); }).then(function (j) {
      return ((j && j.files) || []).filter(function (f) { return f.appProperties && f.appProperties.kind === KIND && String(f.name).indexOf(NAME) === 0; })
        .map(function (f) { return { id: String(f.id), day: String(f.appProperties.day || ''), dev: String(f.appProperties.dev || ''), where: String(f.appProperties.where || ''), at: Date.parse(f.modifiedTime) || 0 }; })
        .filter(function (f) { return /^\d{4}-\d{2}-\d{2}$/.test(f.day); })
        .sort(function (a, b) { return b.at - a.at; });
    });
  }
  function upload(id, meta, text) {
    var bd = 'xrz' + randHex(8);
    var body = '--' + bd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + bd + '\r\nContent-Type: application/json\r\n\r\n' + text + '\r\n--' + bd + '--';
    return call(id ? 'PATCH' : 'POST', 'upload/drive/v3/files' + (id ? '/' + encodeURIComponent(id) : '') + '?uploadType=multipart&fields=id', body, 'multipart/related; boundary=' + bd).then(function (r) { return r.json(); });
  }
  function remove(id) { return call('DELETE', 'drive/v3/files/' + encodeURIComponent(id)).catch(function (e) { if (e.status !== 404) throw e; }); }
  function download(id) { return call('GET', 'drive/v3/files/' + encodeURIComponent(id) + '?alt=media').then(function (r) { return r.text(); }); }

  function where() {
    var n = root.navigator;
    return /iPad/.test(n.userAgent) || (n.platform === 'MacIntel' && n.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(n.userAgent) ? 'iPhone' : /Android/.test(n.userAgent) ? 'Android' : '電腦';
  }
  /** 存今天的備份（同一支手機、同一天就蓋過去），再把這支手機超過 7 天份的舊檔刪掉。text 必須已經加密 */
  function save(day, dev, text) {
    if (String(text).indexOf('"encrypted":true') < 0) return Promise.reject(new Error('沒有加密，不上傳'));
    return list().then(function (files) {
      var mine = files.filter(function (f) { return f.dev === dev; }), today = mine.filter(function (f) { return f.day === day; })[0];
      var meta = { name: NAME + day + '.json', mimeType: 'application/json', appProperties: { kind: KIND, day: day, dev: dev, where: where() } };
      if (!today) meta.parents = ['appDataFolder'];
      return upload(today ? today.id : '', meta, text).then(function () {
        var old = mine.filter(function (f) { return f.day !== day; }).sort(function (a, b) { return a.day < b.day ? 1 : -1; }).slice(KEEP - 1);
        return old.reduce(function (p, f) { return p.then(function () { return remove(f.id); }); }, Promise.resolve()).catch(function () { /* 舊的沒刪成功，下次再刪，備份本身已經好了 */ });
      });
    });
  }
  function removeAll() {
    return list().then(function (files) { return files.reduce(function (p, f) { return p.then(function () { return remove(f.id); }); }, Promise.resolve()).then(function () { return files.length; }); });
  }

  /** 失敗原因講成白話 */
  function why(e) {
    var s = e && e.status;
    if (s === 401) return status().state === 'expired' ? 'Google 要你重新登入一次' : 'Google 的登入過期了';
    if (s === 0) return '連不上網路，下次打開會再試';
    if (e && e.message === 'full') return '你的 Google 雲端硬碟滿了，清出一點空間就會好';
    if (s === 403) return 'Google 沒有給雲端硬碟的權限，請重新登入一次';
    if (s === 429 || s >= 500) return 'Google 現在很忙，下次打開會再試';
    return '備份沒有成功，下次打開會再試';
  }

  root.XrzCloud = { available: available, status: status, signIn: signIn, signOut: signOut, silentRefresh: silentRefresh, takeRedirect: takeRedirect, fetchEmail: fetchEmail,
    list: list, download: download, save: save, removeAll: removeAll, why: why, online: online, newDev: function () { return randHex(8); }, KEEP: KEEP };
})(typeof self !== 'undefined' ? self : this);
