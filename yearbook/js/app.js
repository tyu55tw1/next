// 開機、分頁、設定、權限、深淺色、返回鍵
(function () {
  const App = window.App = { cur: 'year' };
  const TITLES = { year: '年鑑', clean: '清理相簿', otd: '那年今日', books: '我的書' };
  const opt = () => store.get('opt', {});
  const setOpt = p => store.set('opt', Object.assign(opt(), p));

  // ── 深淺色 ──
  window.appTheme = function () {
    const t = opt().theme || 'dark';
    const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try { YB.bars(dark); } catch (e) { }
  };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => appTheme());

  App.tab = function (t, silent) {
    if (!TITLES[t]) t = 'year';
    App.cur = t;
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    if (!silent) App.render();
  };

  App.render = function () {
    const main = $('#main');
    $('#title').textContent = TITLES[App.cur];
    const acts = $('#acts');
    acts.innerHTML = (App.cur === 'year' ? '<button data-a="wheel" title="轉到某年某月">🎡 跳到…</button>' : '') + '<button data-a="set" title="設定">⚙︎</button>';
    banner();
    if (!DB.loaded) { main.innerHTML = '<div class="loading"><div class="spin"></div><p>正在讀相簿…</p></div>'; return; }
    const sc = main.scrollTop;
    document.body.classList.toggle('wide', isWide());
    if (App.cur === 'year') Views.year(main);
    else if (App.cur === 'clean') Clean.tab(main);
    else if (App.cur === 'otd') Views.otd(main);
    else Views.books(main);
    main.scrollTop = App._keepScroll === App.cur ? sc : 0;
    App._keepScroll = App.cur;
  };

  function banner() {
    const b = $('#banner');
    if (DB.perm === 'partial') b.innerHTML = '<div class="bn">現在只看得到你挑的照片。<button data-a="perm">改成全部</button></div>';
    else b.innerHTML = '';
  }

  $('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { App._keepScroll = null; Sel.on || Layers.clear(); App.tab(b.dataset.tab); } });
  document.addEventListener('click', e => {
    const a = e.target.closest('#acts [data-a], #banner [data-a]'); if (!a) return;
    if (a.dataset.a === 'wheel') Views.wheel();
    else if (a.dataset.a === 'set') App.settings();
    else if (a.dataset.a === 'perm') askPerm();
  });

  // ── 權限 ──
  function gate(state) {
    const blocked = state === 'blocked';
    $('#main').innerHTML = `<div class="gate"><div class="logo">📖</div><h2>年年相簿</h2>
      <ul><li>每一年自動做成一本翻頁書，月曆排好每天的照片</li><li>一個月一個月清相簿：相似照只留最好的，滑一滑就整理好</li><li>全部在手機上做，照片不會上傳到任何地方</li></ul>
      <button class="btn primary big" data-a="go">${blocked ? '到手機設定打開「照片和影片」' : '允許讀取照片和影片'}</button>
      ${blocked ? '<p class="sub">之前選了不允許，只能到設定 → 權限 → 照片和影片，選「全部允許」。</p>' : '<p class="sub">建議選「全部允許」，才能整理整個相簿。</p>'}</div>`;
    $('#main [data-a=go]').onclick = () => blocked ? YB.openAppSettings() : askPerm();
  }
  async function askPerm() {
    const s = await call('askPerm');
    DB.perm = s;
    if (s === 'full' || s === 'partial') start(); else gate(s);
  }

  async function start() {
    App.render();
    const r = await DB.load();
    if (!r.ok) {
      if (r.why === 'perm') return gate(YB.perm());
      $('#main').innerHTML = `<div class="empty">讀不到相簿：${esc(r.why || '')}<br><button class="btn primary" data-a="retry">再試一次</button></div>`;
      $('#main [data-a=retry]').onclick = start;
      return;
    }
    App.render();
    updReminder();
    if (pendingGo) { const g = pendingGo; pendingGo = null; appGo(g); }
  }

  // ── 從通知、小工具打開 ──
  let pendingGo = null;
  window.appGo = g => {
    if (!DB.loaded) { pendingGo = g; return; }
    Layers.clear();
    if (g === 'otd') { App.tab('otd'); }
    else if (g === 'clean') { App.tab('clean'); const s = DB.suggest(); if (s) Clean.open(s.ym); }
  };

  // 從別的 App 回來：相簿可能有變（拍了新照片、在別的地方刪了），超過 20 秒就重讀
  window.appResume = async () => {
    const s = YB.perm();
    if (s !== DB.perm) { DB.perm = s; if (s === 'full' || s === 'partial') { if (!DB.loaded) return start(); } else return gate(s); }
    if (!DB.loaded || Date.now() - DB.loadedAt < 20000) return;
    const before = DB.items.length;
    const r = await DB.load();
    if (r.ok && (DB.items.length !== before) && !Layers.depth) App.render();
  };

  window.appBack = () => {
    if (Layers.depth) { Layers.pop(); return true; }
    if (Sel.on) { Sel.stop(); return true; }
    if (App.cur !== 'year') { App.tab('year'); return true; }
    return false;
  };

  // 打開／闔上 Fold8：寬窄切換就重畫
  let wasWide = isWide();
  window.addEventListener('resize', () => {
    const w = isWide();
    if (w !== wasWide) { wasWide = w; if (DB.loaded) App.render(); }
  });

  // ── 晚上提醒的內容：建議先清的月份 ──
  function updReminder() {
    try {
      const r = JSON.parse(YB.reminder());
      if (!r.on) return;
      const s = DB.suggest();
      const msg = s ? `${+s.ym.slice(0, 4)} 年 ${+s.ym.slice(5)} 月還有 ${fmtN(s.n)} 張沒整理` : '';
      YB.setReminder(true, r.h, r.m, msg);
    } catch (e) { }
  }

  // ── 設定 ──
  App.settings = function () {
    const o = opt();
    let rem = { on: false, h: 21, m: 0 };
    try { rem = JSON.parse(YB.reminder()); } catch (e) { }
    const seg = (name, val, items) => `<div class="seg" data-k="${name}">${items.map(([v, t]) => `<button data-v="${v}" class="${String(val) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const sw = (name, on) => `<button class="sw ${on ? 'on' : ''}" data-sw="${name}"><i></i></button>`;
    const n = el(`<div class="pagewrap"><div class="bar"><button class="back">‹</button><h2>設定</h2><span></span></div><div class="scroll set">
      <h4>外觀</h4>
      <div class="si"><span>背景</span>${seg('theme', o.theme || 'dark', [['dark', '黑底'], ['light', '開燈'], ['auto', '跟手機']])}</div>
      <div class="si"><span>封面上的名字</span><input class="inp nm" maxlength="20" placeholder="例如：小雨" value="${esc(o.name || '')}"></div>
      <div class="si"><span>月曆一週從</span>${seg('weekMon', o.weekMon ? 1 : 0, [[0, '星期日'], [1, '星期一']])}</div>
      <div class="si"><span>年鑑和那年今日放影片</span>${sw('video', o.video !== false)}</div>
      <h4>清理</h4>
      <div class="si"><span>搖一搖復原剛滑掉的</span>${sw('shake', o.shake !== false)}</div>
      <div class="si"><span>晚上整理提醒</span>${sw('rem', rem.on)}</div>
      <div class="si ${rem.on ? '' : 'dim2'}"><span>提醒時間</span><input type="time" class="inp tm" value="${pad(rem.h)}:${pad(rem.m)}"></div>
      <h4>清理紀錄</h4>
      ${(() => { const d = DB.done(), ks = Object.keys(d).sort().reverse(); return ks.length ? `<div class="hist">${ks.map(k => `<div class="hi"><b>${+k.slice(0, 4)} 年 ${MON[+k.slice(5) - 1]}</b><span>刪 ${fmtN(d[k].del || 0)} 張・省 ${fmtBytes(d[k].bytes || 0)}・${new Date(d[k].at).getMonth() + 1}/${new Date(d[k].at).getDate()}</span><i class="mini-stamp">已清理</i></div>`).join('')}</div>` : '<p class="sub">還沒有清完的月份</p>'; })()}
      <h4>小工具</h4>
      <p class="sub">長按桌面 → 小工具 → 年年相簿，有兩個：「那年今日」每天從往年的今天挑一張照片；「這個月」是這個月的月曆頁，每天一張照片。</p>
      <h4>相簿</h4>
      <div class="si"><span>讀取權限</span><b>${{ full: '全部照片', partial: '只有挑的照片', none: '還沒允許', blocked: '不允許' }[DB.perm] || DB.perm}</b></div>
      ${DB.perm !== 'full' ? '<button class="btn ghost" data-a="perm">改成全部允許</button>' : ''}
      <button class="btn ghost" data-a="reload">重新讀取相簿</button>
      <p class="sub">共 ${fmtN(DB.items.length)} 張照片和影片。全部在手機上處理，不會上傳；刪除一律經過系統確認，先進系統垃圾桶。</p>
      <h4>版本</h4>
      <p class="sub">App ${esc(YB.ver())}・畫面 ${esc(window.WEB_VER)}</p>
      ${window.webUpdHTML ? webUpdHTML() : ''}
    </div></div>`);
    const L = Layers.push(n, { onClose: () => App.render() });
    $('.back', n).onclick = () => Layers.close(L);
    n.addEventListener('click', async e => {
      const sb = e.target.closest('.seg button');
      if (sb) {
        const k = sb.parentElement.dataset.k, v = sb.dataset.v;
        $$('button', sb.parentElement).forEach(b => b.classList.toggle('on', b === sb));
        if (k === 'theme') { setOpt({ theme: v }); appTheme(); }
        if (k === 'weekMon') setOpt({ weekMon: v === '1' });
        return;
      }
      const s = e.target.closest('[data-sw]');
      if (s) {
        const k = s.dataset.sw, on = !s.classList.contains('on');
        if (k === 'rem') {
          if (on) {
            const st = await call('askNotif');
            if (st !== 'granted') { toast('要先允許通知才能提醒'); return; }
          }
          const [h, m] = $('.tm', n).value.split(':').map(Number);
          const hh = isNaN(h) ? 21 : h;
          YB.setReminder(on, hh, m || 0, '');
          $('.tm', n).closest('.si').classList.toggle('dim2', !on);
          if (on) { updReminder(); toast(`每天 ${pad(hh)}:${pad(m || 0)} 左右提醒`); }
        } else setOpt({ [k]: on });
        s.classList.toggle('on', on);
        return;
      }
      const a = e.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'perm') { if (DB.perm === 'blocked') YB.openAppSettings(); else askPerm(); }
      if (a.dataset.a === 'reload') { toast('重新讀取中…'); await DB.load(); toast(`讀好了，共 ${fmtN(DB.items.length)} 張`); }
    });
    $('.nm', n).addEventListener('change', () => setOpt({ name: $('.nm', n).value.trim() }));
    $('.tm', n).addEventListener('change', () => {
      const r = JSON.parse(YB.reminder()); const [h, m] = $('.tm', n).value.split(':').map(Number);
      if (!isNaN(h)) { YB.setReminder(r.on, h, m || 0, ''); if (r.on) updReminder(); }
    });
  };

  // ── 開始 ──
  appTheme();
  App.tab('year', true);
  DB.perm = YB.perm();
  if (DB.perm === 'full' || DB.perm === 'partial') start(); else gate(DB.perm);
})();
