'use strict';
/*
 * 一鍵回報原始資料（第 1 項）：記住最近幾次向交通部 TDX、台鐵開放資料拿到的原始回應，
 * 按一下就把「App 版本、時間、在哪一頁、最近的原始資料」整理成一段文字複製起來，貼給開發的人就好。
 * 金鑰不在裡面（金鑰只在原生那邊，網頁拿不到）。
 */
const Report = {
  max: 6,
  log: [],
  keep(kind, path, r) {
    try {
      const t = (r && r.text) || '';
      Report.log.push({ at: new Date().toISOString(), kind, path: String(path || '').slice(0, 400), status: r ? r.status : 0, len: t.length, text: t.length > 24000 ? t.slice(0, 24000) + '…（後面省略）' : t });
      while (Report.log.length > Report.max) Report.log.shift();
    } catch (e) { }
  },
  build(extra) {
    const cfg = Cfg.get();
    const head = [
      '【公車新版 回報】',
      '版本：' + (window.WEB_VER || (NB ? (() => { try { return NB.ver(); } catch (e) { return '?'; } })() : 'web')) + (isDemo() ? '（示範模式）' : ''),
      '時間：' + new Date().toLocaleString('zh-TW', { hour12: false }),
      '畫面：' + (UI.stack && UI.stack.length ? (UI.stack[UI.stack.length - 1].title || '詳細頁') : '分頁 ' + UI.tab),
      '縣市：' + (cfg.cities || []).join('、') + '　字體：' + (window.TextSize ? TextSize.get() : 'm'),
      '手機：' + navigator.userAgent.replace(/\s*\(KHTML.*$/, '')
    ];
    const parts = [head.join('\n')];
    if (extra) parts.push('—— 這一頁的資料 ——\n' + extra);
    if (Report.log.length) parts.push('—— 最近 ' + Report.log.length + ' 次拿到的原始資料（新的在下面）——\n' + Report.log.map(x => `[${x.at}] ${x.kind} ${x.status} ${x.path}\n${x.text}`).join('\n\n'));
    else parts.push('（這次打開 App 後還沒向交通部拿過資料）');
    return parts.join('\n\n');
  },
  async copy(extra) {
    const t = Report.build(extra);
    let ok = false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(t); ok = true; } } catch (e) { }
    if (!ok) {
      try { const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (e) { }
    }
    if (ok) toast('已複製回報內容，直接貼給我就好');
    else UI.sheet(`<div class="sheethead"><h2>回報內容</h2><button class="roundbtn" data-act="close" aria-label="關閉">${ic('x')}</button></div><div class="small mute" style="margin-bottom:8px">這支手機不讓 App 自動複製，請長按下面全選、複製。</div><textarea readonly style="width:100%;height:50vh;font:12px/1.4 monospace">${esc(t)}</textarea>`);
    return ok;
  }
};
(function () {
  const t = Native.tdx, o = Native.openGet;
  Native.tdx = async function (path, wait, saveAs) { const r = await t.call(Native, path, wait, saveAs); if (!saveAs) Report.keep('TDX', path, r); return r; };
  Native.openGet = async function (url, saveAs) { const r = await o.call(Native, url, saveAs); if (!saveAs) Report.keep('台鐵開放資料', url, r); return r; };
})();
UI.on('report', () => Report.copy());
