'use strict';
/*
 * 和手機原生外殼溝通。電腦上測試（沒有 AndroidBridge）或「示範模式」時改用 MOCK 假資料。
 * 金鑰只在原生那邊：網頁只能設定、清除、看最後 4 碼。
 */
const NB = window.AndroidBridge || null;
const isDemo = () => !NB || LS.get('demo', false);
const pend = {};
let seq = 0;
window.__nativeResp = (id, status, retry, text) => {
  const p = pend[id];
  if (p) { delete pend[id]; p({ status, retry, text }); }
};
function nCall(fn, ...args) {
  return new Promise(res => {
    const id = 'q' + (++seq);
    pend[id] = res;
    try { NB[fn](id, ...args); } catch (e) { delete pend[id]; res({ status: 0, retry: 0, text: '' }); }
  });
}

/* 示範模式的檔案放記憶體（不會蓋到真的時刻表） */
const MEMFS = {};
const Native = {
  demo: isDemo,
  // TDX：一律經過原生的排隊（一分鐘最多 5 次）
  async tdx(path, wait = 30, saveAs = '') {
    if (isDemo()) {
      await sleep(120 + Math.random() * 200);
      if (window.__demoOffline) return { status: 0, retry: 0, text: '' };
      const j = MOCK.respond(path);
      if (saveAs) { MEMFS[Native.dataName(saveAs)] = { text: JSON.stringify(j), mtime: Date.now() }; return { status: 200, retry: 0, text: '' }; }
      return { status: 200, retry: 0, text: JSON.stringify(j) };
    }
    Native.waiting++;
    if (window.QPill) setTimeout(() => QPill.start(), 0);
    try { return await nCall('tdx', path, wait | 0, saveAs || ''); } finally { Native.waiting--; }
  },
  waiting: 0,
  /** 不用 TDX 額度的公開資料（台鐵開放資料平台）；原生那邊只放行清單上的網站，每個網站 24 小時有上限 */
  async openGet(url, saveAs = '') {
    if (isDemo()) {
      await sleep(150);
      const r = MOCK.open(url);
      if (r && saveAs) { MEMFS[Native.dataName(saveAs)] = { text: r, mtime: Date.now() }; return { status: 200, retry: 0, text: '' }; }
      return r ? { status: 200, retry: 0, text: r } : { status: 404, retry: 0, text: '' };
    }
    return nCall('openGet', url, saveAs || '');
  },
  openQuota() { if (!NB || isDemo()) return { 'ods.railway.gov.tw': { used: 0, limit: 40 } }; try { return JSON.parse(NB.openQuota()); } catch (e) { return {}; } },
  async gemini(model, body) {
    if (isDemo()) { await sleep(500); return { status: 200, retry: 0, text: JSON.stringify(MOCK.gemini(body)) }; }
    return nCall('ai', model, JSON.stringify(body));
  },
  async locate() {
    if (isDemo()) return { status: 200, text: JSON.stringify({ lat: 23.1196, lon: 120.2296, acc: 20, time: Date.now() }) };
    return nCall('locate');
  },
  auth(why) { return NB ? nCall('auth', why) : Promise.resolve({ status: 200 }); },
  dataName: n => (isDemo() && NB ? 'demo_' : '') + n,
  async readData(name) {
    const n = Native.dataName(name);
    if (!NB || MEMFS[n]) return MEMFS[n] ? JSON.parse(MEMFS[n].text) : null;
    try {
      const r = await fetch('/data/' + n, { cache: 'no-store' });
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { return null; }
  },
  writeData(name, obj) {
    const n = Native.dataName(name), t = JSON.stringify(obj);
    if (!NB) { MEMFS[n] = { text: t, mtime: Date.now() }; return true; }
    return NB.writeData(n, t);
  },
  deleteData(name) { const n = Native.dataName(name); if (!NB || MEMFS[n]) { delete MEMFS[n]; return true; } return NB.deleteData(n); },
  listData() {
    const pre = isDemo() && NB ? 'demo_' : '';
    let list = [];
    if (!NB) list = Object.entries(MEMFS).map(([name, v]) => ({ name, size: v.text.length, mtime: v.mtime }));
    else try { list = JSON.parse(NB.listData()); } catch (e) { list = []; }
    return list.filter(f => pre ? f.name.startsWith(pre) : !f.name.startsWith('demo_')).map(f => ({ ...f, name: f.name.slice(pre.length) }));
  },
  secrets() {
    if (!NB) return { tdx_id: '…demo', tdx_secret: '…demo', gemini: '…demo' };
    try { return JSON.parse(NB.secrets()); } catch (e) { return {}; }
  },
  setSecret(n, v) { return NB ? NB.setSecret(n, v) : true; },
  hasTdx() { const s = Native.secrets(); return !!(s.tdx_id && s.tdx_secret); },
  hasGemini() { return !!Native.secrets().gemini; },
  budget() { if (!NB) return window.__demoQueue ? { used: 5, limit: 5, wait: 0, left: 0, next: window.__demoQueue } : { used: 0, limit: 5, wait: 0, left: 5, next: 0 }; try { return JSON.parse(NB.budget()); } catch (e) { return {}; } },
  shareEta(city, text) { if (NB && !isDemo()) try { NB.shareEta(city, text); } catch (e) { } },
  setDark(d) { if (NB) try { NB.setDark(!!d); } catch (e) { } },
  open(url) { if (NB) NB.open(url); else window.open(url, '_blank'); },
  takeOpen() { try { return NB ? NB.takeOpen() : ''; } catch (e) { return ''; } },
  notifyOk() { try { return NB ? NB.notifyOk() : true; } catch (e) { return false; } },
  askNotify() { if (NB) NB.askNotify(); },
  batteryOk() { try { return NB ? NB.batteryOk() : true; } catch (e) { return false; } },
  openBattery() { if (NB) NB.openBattery(); },
  locOk() { try { return NB ? NB.locOk() : true; } catch (e) { return false; } },
  getReminders() { try { return NB ? JSON.parse(NB.getReminders()) : LS.get('rems', []); } catch (e) { return []; } },
  setReminders(list) { if (NB) NB.setReminders(JSON.stringify(list)); else LS.set('rems', list); },
  reminderStates() { try { return NB ? JSON.parse(NB.reminderStates()) : {}; } catch (e) { return {}; } },
  exportBackup(json) {
    return new Promise(res => {
      window.__backupDone = ok => res(ok);
      if (NB) NB.exportBackup(json); else res(false);
    });
  },
  importBackup() {
    return new Promise(res => {
      window.__backupIn = t => res(t);
      if (NB) NB.importBackup(); else res(null);
    });
  }
};
