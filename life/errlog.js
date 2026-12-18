/* 生活助手新版 1.1：錯誤紀錄（第一個載入）。畫面上出過的錯、程式錯誤都記在這支手機（最近 60 筆），設定裡可以一鍵複製。 */
"use strict";
(() => {
  const K = "next.errlog", MAX = 60;
  const z2 = n => String(n).padStart(2, "0");
  const stamp = () => { const t = new Date(Date.now() + 8 * 3600e3); return `${t.getUTCMonth() + 1}/${t.getUTCDate()} ${z2(t.getUTCHours())}:${z2(t.getUTCMinutes())}:${z2(t.getUTCSeconds())}`; };
  const where = () => { try { const s = [...document.querySelectorAll(".screen")].pop(); const t = s && s.querySelector(".top h1, .top .ttl"); return (/runner/.test(location.pathname) ? "背景 " : "") + (t ? t.textContent.trim().slice(0, 20) : ""); } catch (e) { return ""; } };
  let last = "", lastAt = 0;
  function add(kind, msg, extra) {
    try {
      msg = String(msg || "").replace(/\s+/g, " ").slice(0, 300);
      if (!msg) return;
      const now = Date.now();
      if (msg === last && now - lastAt < 5000) return;   // 同一個錯一直跳，只記一次
      last = msg; lastAt = now;
      const a = JSON.parse(localStorage.getItem(K) || "[]");
      a.unshift({at: stamp(), k: kind, m: msg, w: where(), x: String(extra || "").slice(0, 300)});
      localStorage.setItem(K, JSON.stringify(a.slice(0, MAX)));
    } catch (e) { /* 記不下來就算了 */ }
  }
  window.addEventListener("error", e => {
    if (e.target && e.target !== window && (e.target.src || e.target.href)) return;   // 圖片載不到不算
    if (e.message === "Script error." && !e.filename) return;   // 看不到內容的跨來源錯誤，記了也沒用
    add("程式", e.message, (e.filename || "").split("/").pop() + ":" + (e.lineno || "") + ":" + (e.colno || "") + (e.error && e.error.stack ? " " + e.error.stack.split("\n").slice(1, 3).join(" ").trim() : ""));
  });
  window.addEventListener("unhandledrejection", e => { const r = e.reason || {}; add("程式", r.message || String(r), r.stack ? r.stack.split("\n").slice(0, 2).join(" ") : ""); });
  window.ERRLOG = {add, list: () => { try { return JSON.parse(localStorage.getItem(K) || "[]"); } catch (e) { return []; } }, clear: () => localStorage.removeItem(K)};
})();
