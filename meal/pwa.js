// iPhone／瀏覽器版才用：離線快取＋提醒「加入主畫面」。安卓 App 裡什麼都不做。
(function () {
  if (window.AndroidBridge || location.protocol === 'file:') return;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!ios || navigator.standalone) return;
  const box = document.createElement('div');
  box.style.cssText = 'margin:10px 16px 0;padding:12px 14px;border-radius:12px;background:#2F6E4F;color:#fff;font-size:15px;line-height:1.55;display:flex;gap:10px;align-items:flex-start';
  box.innerHTML = '<span style="flex:1">請先用 Safari 的「分享」→「加入主畫面」，再從主畫面打開使用。在這裡排的菜單不會帶過去。</span><button type="button" aria-label="關掉" style="background:none;border:0;color:#fff;font-size:20px">✕</button>';
  box.querySelector('button').onclick = () => box.remove();
  document.body.insertBefore(box, document.body.firstChild);
})();
