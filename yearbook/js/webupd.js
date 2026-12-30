/* 工廠加（12/19）：設定頁的「畫面更新」——顯示線上更新狀態，按鈕可以立即檢查並換上新畫面。
   要配新外殼（有 webUpdateInfo／webUpdateNow）；舊外殼或電腦瀏覽器什麼都不顯示。 */
(function () {
  const B = () => window.AndroidBridge || window.LifeBridge || window.NB || window.YB || null;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const pad = n => String(n).padStart(2, "0");
  const when = ms => { if (!ms) return "還沒有"; const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const info = () => { try { return JSON.parse(B().webUpdateInfo()) || {}; } catch (e) { return {}; } };
  window.webUpdHTML = function () {
    const b = B(); if (!b || !b.webUpdateInfo || !b.webUpdateNow) return "";
    const w = info();
    return `<div class="wu-box" style="margin:10px 16px 16px;padding:12px 14px;border-radius:12px;background:rgba(127,127,127,.13);font-size:14px;line-height:1.55">
      <div><b>畫面更新</b>　${w.ver ? "線上版 " + esc(w.ver.slice(0, 6)) : "用安裝時的"}・上次檢查 ${esc(when(w.checked))}</div>
      ${w.err ? `<div style="color:#e5484d">上次失敗：${esc(w.err)}</div>` : ""}
      <button type="button" data-wu style="margin-top:8px;padding:9px 16px;border-radius:10px;border:0;background:#0a84ff;color:#fff;font-size:15px">立即更新畫面</button></div>`;
  };
  document.addEventListener("click", e => {
    const t = e.target && e.target.closest && e.target.closest("[data-wu]");
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    const b = B(); if (!b || !b.webUpdateNow) return;
    t.disabled = true; t.textContent = "檢查中…（有新版會自動重新整理）";
    const t0 = Date.now();
    b.webUpdateNow();
    const poll = setInterval(() => {   // 有新版時頁面會自己重新整理；沒有就在這裡回報結果
      const w = info();
      if (!w.busy && Date.now() - t0 > 1500) {
        clearInterval(poll); t.disabled = false;
        t.textContent = w.err && (w.tried || 0) >= t0 ? "失敗：" + String(w.err).slice(0, 40) : "已經是最新的";
      } else if (Date.now() - t0 > 30000) { clearInterval(poll); t.disabled = false; t.textContent = "還在下載，等一下再看"; }
    }, 700);
  }, true);
})();
