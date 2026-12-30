// 共用小工具：跟 Java 溝通、跳脫文字、日期、存設定、提示、疊層（返回鍵一層一層關）
(function () {
  const CB = {}; let n = 0;
  window.__cb = (id, v) => { const f = CB[id]; delete CB[id]; if (f) f(v); };
  /** 呼叫 Java（非同步的那些，最後一個參數是回呼編號）。 */
  window.call = (name, ...args) => new Promise(res => { const id = 'c' + (++n); CB[id] = res; YB[name](...args, id); });

  /** 工廠加：照片太多時分批（一次最多 1000 張，手機一次收太多會失敗）。回傳 {ok, done:[真的處理好的]}。 */
  window.mediaCall = async (name, keys) => {
    const done = [];
    for (let i = 0; i < keys.length; i += 1000) {
      const part = keys.slice(i, i + 1000), r = await call(name, JSON.stringify(part));
      if (!r || !r.ok) return { ok: done.length > 0, done, why: r && r.why };
      done.push(...part);
    }
    return { ok: true, done };
  };

  window.$ = (s, r) => (r || document).querySelector(s);
  window.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  window.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  window.el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  // 照片網址（鍵只會是 i/v＋數字，Java 也會再檢查一次）
  const okKey = k => /^[iv]\d{1,18}$/.test(k);
  window.thumb = (k, s) => !okKey(k) ? '' : window.MOCK ? mockImg(k) : `/t/${k}/${s || 320}`;
  window.big = k => !okKey(k) ? '' : window.MOCK ? mockImg(k) : `/p/${k}`;

  // 設定和資料都存在手機（localStorage），不會傳出去
  window.store = {
    get(k, d) { try { const v = localStorage.getItem('yb.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('yb.' + k, JSON.stringify(v)); } catch (e) { toast('手機空間不夠，存不了'); } },
    del(k) { localStorage.removeItem('yb.' + k); }
  };

  const pad = x => String(x).padStart(2, '0');
  window.pad = pad;
  window.dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  window.monKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  window.WEEK = '日一二三四五六';
  window.MON = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
  window.fmtDay = (y, m, d) => { const w = new Date(y, m - 1, d).getDay(); return `${y}/${m}/${d}（${WEEK[w]}）`; };
  window.fmtTime = t => { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  window.fmtBytes = b => !b ? '0 MB' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
  window.fmtN = x => Number(x).toLocaleString('en-US');
  window.fmtDur = s => `${Math.floor(s / 60)}:${pad(s % 60)}`;

  let tt;
  window.toast = (msg, ms) => {
    const t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms || 2200);
  };
  window.haptic = () => { try { YB.haptic(); } catch (e) { } };

  // ── 疊層：全螢幕頁、下方彈出、對話框。返回鍵關最上面一層。 ──
  const stack = [];
  window.Layers = {
    get depth() { return stack.length; },
    top() { return stack[stack.length - 1]; },
    /** kind：page（全螢幕）、sheet（下方彈出）。onClose 回傳 false 可以擋住關閉。 */
    push(node, opt) {
      opt = opt || {};
      const wrap = el(`<div class="layer ${opt.kind || 'page'}"></div>`);
      if (opt.kind === 'sheet') {
        wrap.appendChild(el('<div class="dim"></div>'));
        const box = el('<div class="sheet-box"></div>'); box.appendChild(node); wrap.appendChild(box);
        wrap.firstChild.addEventListener('click', () => Layers.pop());
      } else wrap.appendChild(node);
      $('#layers').appendChild(wrap);
      requestAnimationFrame(() => wrap.classList.add('in'));
      const L = { wrap, node, opt };
      stack.push(L);
      document.body.classList.toggle('has-layer', true);
      return L;
    },
    pop(force) {
      const L = stack[stack.length - 1]; if (!L) return false;
      if (!force && L.opt.onBack && L.opt.onBack() === false) return true;
      stack.pop();
      L.wrap.classList.remove('in');
      setTimeout(() => L.wrap.remove(), 260);
      if (L.opt.onClose) L.opt.onClose();
      document.body.classList.toggle('has-layer', stack.length > 0);
      return true;
    },
    close(L) { const i = stack.indexOf(L); if (i < 0) return; while (stack.length > i) Layers.pop(true); },
    clear() { while (stack.length) Layers.pop(true); }
  };

  /** 簡單的確認框（App 自己的；真的刪照片時系統還會再問一次）。 */
  window.ask = (title, body, okText, danger) => new Promise(res => {
    const n = el(`<div class="ask"><h3>${esc(title)}</h3>${body ? `<p>${esc(body)}</p>` : ''}
      <div class="row"><button class="btn ghost" data-a="no">取消</button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="ok">${esc(okText || '好')}</button></div></div>`);
    let done = false;
    const L = Layers.push(n, { kind: 'sheet', onClose: () => { if (!done) res(false); } });
    n.addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (!a) return; done = true; Layers.close(L); res(a.dataset.a === 'ok'); });
  });

  /** 選單：items = [{t:'文字', f:fn, danger}] */
  window.menu = (title, items) => {
    const n = el(`<div class="menu">${title ? `<h3>${esc(title)}</h3>` : ''}${items.map((it, i) => `<button class="mi ${it.danger ? 'danger' : ''}" data-i="${i}">${esc(it.t)}</button>`).join('')}</div>`);
    const L = Layers.push(n, { kind: 'sheet' });
    n.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b) return; Layers.close(L); items[+b.dataset.i].f(); });
  };

  /** 輸入一行字。 */
  window.prompt1 = (title, value, ph) => new Promise(res => {
    const n = el(`<div class="ask"><h3>${esc(title)}</h3><input class="inp" maxlength="40" placeholder="${esc(ph || '')}"><div class="row"><button class="btn ghost" data-a="no">取消</button><button class="btn primary" data-a="ok">好</button></div></div>`);
    $('input', n).value = value || '';
    let done = false;
    const L = Layers.push(n, { kind: 'sheet', onClose: () => { if (!done) res(null); } });
    setTimeout(() => $('input', n).focus(), 250);
    n.addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (!a) return; done = true; Layers.close(L); res(a.dataset.a === 'ok' ? $('input', n).value.trim() : null); });
  });

  window.setInsets = (t, r, b, l) => {
    const s = document.documentElement.style;
    s.setProperty('--st', t + 'px'); s.setProperty('--sr', r + 'px'); s.setProperty('--sb', b + 'px'); s.setProperty('--sl', l + 'px');
  };

  window.COLORS = ['#C8553D', '#2F5D50', '#D9A42B', '#3D5A80', '#8E5572', '#5B8C3A', '#C9722A', '#5E548E'];
  window.isWide = () => window.innerWidth >= 720;
})();
