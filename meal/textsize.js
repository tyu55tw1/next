/* 字體大小（小／中／大）：四個 App 共用同一份。
   做法：把畫面裡每一條 CSS 規則的 px 字級乘上倍數（rem/em 會跟著變），選擇存在 localStorage，下次打開還在。
   設定頁放一個 <div data-textsize></div>，這裡會自動換成「小／中／大」三個按鈕。 */
(function () {
  'use strict';
  var KEY = 'duet.textSize';
  var SCALE = { s: 0.9, m: 1, l: 1.15 };
  var NAMES = [['s', '小'], ['m', '中'], ['l', '大']];
  var orig = new WeakMap();
  function get() { try { var v = localStorage.getItem(KEY); return SCALE[v] ? v : 'm'; } catch (e) { return 'm'; } }
  function walk(rules, f) {
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.style) {
        var o = orig.has(r) ? orig.get(r) : r.style.getPropertyValue('font-size');
        if (!orig.has(r)) orig.set(r, o);
        var m = /^(-?[\d.]+)px$/.exec(o || '');
        if (m) r.style.setProperty('font-size', (parseFloat(m[1]) * f).toFixed(2).replace(/\.?0+$/, '') + 'px', r.style.getPropertyPriority('font-size'));
      }
      if (r.cssRules) walk(r.cssRules, f);
    }
  }
  var inlineOrig = new WeakMap();
  function scaleInline(root, f) {
    var els = root.querySelectorAll ? root.querySelectorAll('[style*="font-size"]') : [];
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var o = inlineOrig.has(el) ? inlineOrig.get(el) : el.style.fontSize;
      if (!inlineOrig.has(el)) inlineOrig.set(el, o);
      var m = /^([\d.]+)px$/.exec(o || '');
      if (m) el.style.fontSize = (parseFloat(m[1]) * f).toFixed(2).replace(/\.?0+$/, '') + 'px';
    }
  }
  function apply(v) {
    var f = SCALE[v] || 1;
    for (var i = 0; i < document.styleSheets.length; i++) {
      try { walk(document.styleSheets[i].cssRules, f); } catch (e) { }
    }
    scaleInline(document, f);
    document.documentElement.setAttribute('data-textsize', v);
  }
  function set(v) {
    if (!SCALE[v]) return;
    try { localStorage.setItem(KEY, v); } catch (e) { }
    apply(v);
    mountAll();
  }
  function mount(box) {
    var cur = get();
    box.className = (box.className.replace(/\bts-seg\b/g, '') + ' ts-seg').trim();
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', '字體大小');
    box.innerHTML = NAMES.map(function (n) {
      return '<button type="button" role="radio" aria-checked="' + (n[0] === cur) + '" class="ts-' + n[0] + (n[0] === cur ? ' on' : '') + '" data-ts="' + n[0] + '">' + n[1] + '</button>';
    }).join('');
    box.__tsMounted = cur;
  }
  function mountAll() {
    var l = document.querySelectorAll('[data-textsize]:not(html)');
    for (var i = 0; i < l.length; i++) if (l[i].__tsMounted !== get() || !l[i].firstChild) mount(l[i]);
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('[data-ts]');
    if (!b || !b.parentNode || !b.parentNode.hasAttribute('data-textsize')) return;
    e.preventDefault(); e.stopPropagation();
    set(b.getAttribute('data-ts'));
  }, true);
  var pending = false;
  function onMut(list) {
    if (pending) return;
    pending = true;
    (window.requestAnimationFrame || setTimeout)(function () {
      pending = false;
      mountAll();
      if (get() !== 'm') scaleInline(document, SCALE[get()]);
    });
  }
  function start() {
    apply(get());
    mountAll();
    try { new MutationObserver(onMut).observe(document.body, { childList: true, subtree: true }); } catch (e) { }
  }
  window.TextSize = { get: get, set: set, apply: apply };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.addEventListener('load', function () { apply(get()); });
})();
