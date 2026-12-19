/* 和手機（Java）溝通。window.NB 是 MainActivity.Bridge。
   在電腦瀏覽器打開時（沒有 NB）改用 mock.js 的假資料，方便看版面、測試解析。 */
const Native = (() => {
  const pending = {};
  let seq = 0;
  window.__cb = (id, v) => { const f = pending[id]; delete pending[id]; if (f) f(v); };
  const nb = window.NB || null;
  const call = (fn, ...args) => new Promise(res => { const id = 'c' + (++seq); pending[id] = res; nb[fn](id, ...args); });
  const J = s => { if (s === '' || s == null) return null; try { return JSON.parse(s); } catch (e) { return null; } };

  if (nb) {
    return {
      real: true,
      /** 代查（只連白名單網站）。回傳 {status, body} 或 {err}。 */
      http: (url, opts) => call('http', url, JSON.stringify(opts || {})).then(r => r || { err: '沒有回應' }),
      get: name => J(nb.get(name)),
      set: (name, v) => nb.set(name, JSON.stringify(v)),
      setSecret: (n, v) => nb.setSecret(n, v || ''),
      secretHint: n => nb.secretHint(n),
      ai: prompt => call('ai', prompt),
      notifState: () => nb.notifState(),
      askNotif: () => call('askNotif'),
      checkNow: () => call('checkNow'),
      widgetRefresh: () => nb.widgetRefresh(),
      widgetCount: () => nb.widgetCount(),
      exportBackup: name => call('exportBackup', name || ''),
      importBackup: () => call('importBackup'),
      copy: t => nb.copy(t),
      openUrl: u => nb.openUrl(u),
      bars: dark => nb.bars(!!dark),
      version: () => nb.version(),
      webVersion: () => nb.webVersion(),
      night: () => nb.nightMode(),
    };
  }

  // ---------- 電腦上預覽 ----------
  const LS = { get: k => J(localStorage.getItem('mock.' + k)), set: (k, v) => localStorage.setItem('mock.' + k, JSON.stringify(v)) };
  const later = (v, ms) => new Promise(r => setTimeout(() => r(v), ms || 250));
  const secrets = {};
  return {
    real: false,
    http: (url, opts) => later(window.MOCK_HTTP ? window.MOCK_HTTP(url, opts) : { err: '電腦預覽沒有網路' }, 120),
    get: name => LS.get(name),
    set: (name, v) => { LS.set(name, v); return true; },
    setSecret: (n, v) => { secrets[n] = v; return true; },
    secretHint: n => secrets[n] ? '…' + secrets[n].slice(-4) : '',
    ai: () => later(window.MOCK_AI ? window.MOCK_AI() : { ok: false, err: '電腦預覽不能用 AI' }, 600),
    notifState: () => 'granted',
    askNotif: () => later('granted'),
    checkNow: () => later({ quotes: 1, sent: 0, alerts: 1 }),
    widgetRefresh: () => {},
    widgetCount: () => 0,
    exportBackup: () => later('備份好了'),
    importBackup: () => later('cancel'),
    copy: t => { try { navigator.clipboard.writeText(t); } catch (e) { /* 預覽 */ } },
    openUrl: u => window.open(u, '_blank'),
    bars: () => {},
    version: () => '1.0',
    webVersion: () => '',
    night: () => matchMedia('(prefers-color-scheme: dark)').matches,
  };
})();
