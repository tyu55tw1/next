/* 四個 App 共用（行程規劃、一週餐桌、生活助手這份一模一樣；公車的寫在 js/util.js）：
   IOS.row／IOS.sw／IOS.group 做 iOS 分組清單，IOS.lt 做「大標題往下捲縮成置中小標題」。只產生畫面，不碰資料。 */
(function () {
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CHEV = '<span class="ichev" aria-hidden="true"><svg viewBox="0 0 8 13"><path d="M1.5 1.5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  /* 細線圖示（iOS 設定那種小圖示用，白色線條放在彩色方塊上） */
  const P = {
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
    gauge: '<path d="M4 16a8 8 0 1116 0"/><path d="M12 16l4-5"/>',
    aa: '<path d="M3 19l5-13 5 13M5 14h6M15 19l3.5-9 3.5 9M16.2 16h4.6"/>',
    map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>',
    bus: '<rect x="5" y="3.5" width="14" height="14" rx="3"/><path d="M5 11h14M8 20.5v-3M16 20.5v-3M8.5 14.5h.01M15.5 14.5h.01"/>',
    trash: '<path d="M4 7h16M10 7V4.5h4V7M6 7l1 13h10l1-13"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8h.01"/>',
    plane: '<path d="M10.5 3.5c0-.8.7-1.5 1.5-1.5s1.5.7 1.5 1.5V9l7 4v2l-7-2v4.5l2 1.5v1.5l-3.5-1-3.5 1V19l2-1.5V13l-7 2v-2l7-4z"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    db: '<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>',
    moon: '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>',
    bell: '<path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
    cart: '<path d="M3 4h2.5l2.2 11h10.6L20.5 7H6.6"/><circle cx="9" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5z"/><path d="M4 20.5A2.5 2.5 0 016.5 18H20v3H6.5"/>',
    coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2c-.5-.9-1.5-1.4-2.8-1.4-1.6 0-2.7.8-2.7 2s1 1.7 2.7 2.1 2.8 1 2.8 2.3-1.2 2.1-2.8 2.1c-1.4 0-2.5-.6-3-1.6M12 6v1.8M12 16.3V18"/>',
    leaf: '<path d="M5 19c0-8 5-13 15-14-1 10-6 15-14 15"/><path d="M5 19l7-7"/>',
    box: '<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>',
    upload: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 15v4.5h14V15"/>',
    download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 15v4.5h14V15"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0111 0"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2A4.6 4.6 0 0121 19"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0112 7.3a4.3 4.3 0 017.5 2.5C19.5 15.4 12 20 12 20z"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
    home: '<path d="M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.5M12 18.7v2.5M21.2 12h-2.5M5.3 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3L5.5 5.5"/>'
  };
  const ic = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n] || P.info}</svg>`;
  /* 一列：icon 圖示（svg 或 emoji）、color 圖示底色、title、sub 灰色小字、value 右邊的值、attrs 按鈕的屬性（有就變成可以按的列）、chev 要不要 >、cls 加的 class */
  function row(o) {
    const tag = o.attrs ? "button" : "div";
    const chev = o.chev == null ? !!o.attrs : o.chev;
    return `<${tag} class="ir${o.cls ? " " + o.cls : ""}"${o.attrs ? ' type="button" ' + o.attrs : ""}>` +
      (o.icon ? `<span class="ii c-${o.color || "gray"}">${o.icon}</span>` : "") +
      `<span class="it"><b>${o.title}</b>${o.sub ? `<small>${o.sub}</small>` : ""}</span>` +
      (o.value != null && o.value !== "" ? `<span class="iv">${o.value}</span>` : "") + (chev ? CHEV : "") + `</${tag}>`;
  }
  function sw(on, attrs, label) {
    return `<button type="button" class="isw${on ? " on" : ""}" role="switch" aria-checked="${on ? "true" : "false"}" aria-label="${esc(label || "")}" ${attrs || ""}><i></i></button>`;
  }
  function group(head, rows, foot, cls) {
    return (head ? `<div class="ih">${head}</div>` : "") + `<div class="ig${cls ? " " + cls : ""}">${rows}</div>` + (foot ? `<div class="if">${foot}</div>` : "");
  }
  /* 往下捲：捲動的區塊往上找 host，加上 lt-sm（大標題縮小）和 lt-line（上面出現細線）；整頁捲動就加在 body */
  function lt(opt) {
    const th = (opt && opt.th) || 34, sel = (opt && opt.host) || ".view, .pane, .page, section";
    const upd = t => {
      let host, y;
      if (!t || t === document || t === document.documentElement || t === document.body) { host = document.body; y = window.scrollY || document.documentElement.scrollTop || 0; }
      else if (t.closest) { host = t.closest(sel); y = t.scrollTop; }
      if (!host) return;
      host.classList.toggle("lt-sm", y > th);
      host.classList.toggle("lt-line", y > 2);
    };
    document.addEventListener("scroll", e => upd(e.target), true);
    IOS.ltCheck = upd;
  }
  window.IOS = { row, sw, group, lt, esc, ic, CHEV };
  lt();
})();
