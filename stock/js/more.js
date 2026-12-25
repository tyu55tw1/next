/* 「更多」裡的頁：選股篩選、到價提醒總表、看盤筆記總表、匯入／匯出自選股、備份、設定、資料來源 */
const More = (() => {
  const { esc, px, pct, cls, int, big, S, save } = U;

  // ════════════ 選股篩選（台股） ════════════
  const PRESETS = [
    ['高殖利率', { yldMin: 5, peMax: 20, volMin: 200 }],
    ['低本益比', { peMax: 12, volMin: 200 }],
    ['低股價淨值比', { pbMax: 1, volMin: 100 }],
    ['百元以下高息', { yldMin: 4, pxMax: 100, volMin: 200 }],
    ['ETF 成交量大', { etf: true, volMin: 1000, sort: 'vol' }],
  ];
  function screener() {
    let f = U.cache.get('scr', null) || Object.assign({ sort: 'yld' }, PRESETS[0][1]);
    const pg = U.push('選股篩選', { backLabel: '更多' });
    const body = pg.body;
    let res = null, err = null, busy = false, showN = 60;
    const inp = (k, lbl, ph) => `<div class="frow"><label>${lbl}</label><input class="inp" data-f="${k}" inputmode="decimal" value="${f[k] ?? ''}" placeholder="${ph}"></div>`;
    function draw() {
      const inds = Object.values(D.IND);
      body.innerHTML = `<div class="chips" style="padding:0 0 6px">${PRESETS.map(([n], i) => `<button class="chip" data-p="${i}">${n}</button>`).join('')}</div>
        <div class="box">
          ${inp('yldMin', '殖利率 ≥ %', '例如 5')}${inp('peMax', '本益比 ≤', '例如 15')}${inp('pbMax', '淨值比 ≤', '例如 1.5')}
          ${inp('pxMin', '股價 ≥', '')}${inp('pxMax', '股價 ≤', '')}${inp('volMin', '成交量 ≥ 張', '例如 500')}
          <div class="frow"><label>市場</label><select class="inp" data-f="market"><option value="">上市＋上櫃</option><option${f.market === '上市' ? ' selected' : ''}>上市</option><option${f.market === '上櫃' ? ' selected' : ''}>上櫃</option></select></div>
          <div class="frow"><label>產業（上市）</label><select class="inp" data-f="ind"><option value="">全部</option>${inds.map(n => `<option${f.ind === n ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
          <div class="frow"><label>排序</label><select class="inp" data-f="sort">${[['yld', '殖利率高到低'], ['pe', '本益比低到高'], ['pb', '淨值比低到高'], ['vol', '成交量大到小'], ['pct', '漲幅大到小']].map(([v, n]) => `<option value="${v}"${f.sort === v ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
          <div class="frow"><label>包含 ETF</label><button class="sw${f.etf ? ' on' : ''}" data-etf></button></div>
          <button class="btn wide" data-go style="margin-top:8px">${busy ? '<span class="spin"></span>' : '找股票'}</button>
        </div>
        <div data-res>${resHtml()}</div>
        <div class="disc">用上一個交易日收盤後公布的本益比、殖利率、淨值比（證交所、櫃買中心）。只是篩出符合條件的股票，不是推薦名單。美股沒有免費的全市場資料，先只做台股。</div>`;
      body.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { f = Object.assign({ sort: 'yld' }, PRESETS[+b.dataset.p][1]); draw(); run(); });
      body.querySelector('[data-etf]').onclick = e => { f.etf = !f.etf; e.currentTarget.classList.toggle('on', f.etf); };
      body.querySelector('[data-go]').onclick = run;
      bindRes();
    }
    function read() {
      body.querySelectorAll('[data-f]').forEach(e => { const k = e.dataset.f; f[k] = e.tagName === 'SELECT' ? e.value : (e.value.trim() === '' ? '' : U.num(e.value)); });
    }
    function resHtml() {
      if (err) return U.errBox(err, 'scr');
      if (!res) return '';
      if (!res.rows.length) return '<div class="note" style="margin-top:12px">沒有符合的股票，放寬一點條件試試。</div>';
      return `<div class="sec-h"><b>${res.total} 支符合</b><span>${esc(res.date || '')}${res.partial ? '・有一邊的資料沒抓到' : ''}</span></div>
        <div class="grp">${res.rows.slice(0, showN).map(r => `<button class="qrow" data-c="${esc(r.code)}"><span class="nm"><b>${esc(r.name)}</b><small>${esc(r.code)}・${esc(r.market)}${r.ind ? '・' + esc(r.ind) : ''}・量 ${int(r.vol)} 張</small></span>
          <span class="px"><b>${px(r.close, r.code)}</b><small class="${cls(r.pct)}">${pct(r.pct)}</small></span>
          <span class="px" style="min-width:86px"><small>殖利率 ${r.yld != null ? (+r.yld).toFixed(2) + '%' : '—'}</small><small>本益比 ${r.pe ? r.pe.toFixed(1) : '—'}</small><small>淨值比 ${r.pb ? r.pb.toFixed(2) : '—'}</small></span></button>`).join('')}</div>
        ${res.rows.length > showN ? `<button class="btn wide gray" data-moreres style="margin-top:10px">再顯示 60 支</button>` : ''}`;
    }
    function bindRes() {
      const el = body.querySelector('[data-res]');
      el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => Detail.open(b.dataset.c, { from: '選股' }));
      const m = el.querySelector('[data-moreres]'); if (m) m.onclick = () => { showN += 60; el.innerHTML = resHtml(); bindRes(); };
      const r = el.querySelector('[data-retry]'); if (r) r.onclick = run;
    }
    async function run() {
      read();
      U.cache.set('scr', f);
      busy = true; err = null; draw();
      try { res = await D.screen(f); showN = 60; } catch (e) { err = e.message || '資料抓不到'; }
      busy = false; draw();
    }
    draw();
    run();
  }

  // ════════════ 到價提醒總表 ════════════
  function alerts() {
    const pg = U.push('到價提醒', { backLabel: '更多', acts: `<button class="tbtn" data-chk>檢查一次</button>` });
    const body = pg.body;
    function draw() {
      const st = Native.notifState();
      body.innerHTML = `${st !== 'granted' ? `<div class="warn">還沒有通知權限，提醒發不出來。<button class="btn" data-perm style="margin-left:8px">打開通知</button></div>` : ''}
        <div class="grp" style="margin-top:8px"><div class="ir"><span class="tx">到價提醒<small>開盤時背景每 15 分鐘檢查（Android 最短間隔）</small></span><button class="sw${S.settings.alertsOn ? ' on' : ''}" data-on></button></div></div>
        ${S.alerts.length ? `<div class="gh">${S.alerts.length} 個提醒</div><div class="grp">${S.alerts.map(a => `<button class="ir" data-al="${esc(a.id)}"><span class="tx">${esc(a.code)} ${esc(a.name || Detail.nameOf(a.code))}<small>${Detail.alertText(a)}${a.note ? '・' + esc(a.note) : ''}</small></span><span class="val">${a.on === false ? '關' : '開'}</span><i class="chev">${IC.chev}</i></button>`).join('')}</div>`
          : '<div class="empty">還沒有到價提醒<br>到任何一支股票的頁面，按右上角的🔔設定。</div>'}
        <div class="disc">同一個條件一天只通知一次。國定假日報價沒更新就不提醒。背景檢查的時間由 Android 決定，省電模式下可能晚幾分鐘到幾十分鐘；要秒級盯盤請開著 App。</div>`;
      const p = body.querySelector('[data-perm]'); if (p) p.onclick = async () => { await Native.askNotif(); draw(); };
      body.querySelector('[data-on]').onclick = e => { U.setting('alertsOn', !S.settings.alertsOn); e.currentTarget.classList.toggle('on', S.settings.alertsOn); };
      body.querySelectorAll('[data-al]').forEach(b => b.onclick = () => { const a = S.alerts.find(x => x.id === b.dataset.al); Detail.alertSheet(a.code, a, draw); });
    }
    pg.nav.querySelector('[data-chk]').onclick = async () => {
      U.toast('檢查中…');
      const r = await Native.checkNow();
      U.toast(r ? (r.sent ? `發了 ${r.sent} 則提醒` : `${r.alerts} 個提醒都還沒到（查到 ${r.quotes} 支報價）`) : '檢查失敗');
    };
    draw();
  }

  // ════════════ 看盤筆記總表 ════════════
  function notes() {
    const pg = U.push('看盤筆記', { backLabel: '更多' });
    const body = pg.body;
    function draw() {
      const all = [];
      for (const [c, ns] of Object.entries(S.notes)) for (const n of ns) all.push(Object.assign({ code: c }, n));
      all.sort((a, b) => b.t - a.t);
      body.innerHTML = all.length ? `<div class="grp">${all.map(n => `<button class="ir" data-c="${esc(n.code)}" data-t="${n.t}"><span class="tx">${esc(n.code)} ${esc(Detail.nameOf(n.code))}<small style="white-space:pre-wrap">${esc(n.text.slice(0, 120))}${n.text.length > 120 ? '…' : ''}</small><small>${Detail.fmtDate(n.t)}${n.px ? '・當時 ' + px(n.px, n.code) : ''}${D.Q[n.code] && n.px ? `・現在 ${px(D.Q[n.code].price, n.code)}（${pct((D.Q[n.code].price - n.px) / n.px * 100)}）` : ''}</small></span><i class="chev">${IC.chev}</i></button>`).join('')}</div>`
        : '<div class="empty">還沒有筆記<br>到任何一支股票的頁面最下面「看盤筆記」寫一筆。</div>';
      body.querySelectorAll('[data-c]').forEach(b => b.onclick = () => Detail.open(b.dataset.c, { from: '筆記', over: true }));
    }
    draw();
    const codes = Object.keys(S.notes);
    if (codes.length) D.quotes(codes).then(draw, () => {});
  }

  // ════════════ 匯入、匯出自選股 ════════════
  function importWatch(after) {
    const card = U.sheet('貼上自選股代號', `<div class="note" style="margin-bottom:8px">跟「生活助手」的「貼上自選股代號」同一個格式：一次貼好幾支，用空白、逗號或換行分開都可以。台股打數字代號（例如 00878），美股打英文代號（例如 AAPL）。會加在現在的自選股後面。</div>
      <textarea class="inp" data-t rows="5" placeholder="00878 00919 0056 2330 AAPL NVDA"></textarea><button class="btn wide" data-ok style="margin-top:10px">加進自選股</button>`);
    card.querySelector('[data-ok]').onclick = () => {
      const codes = D.parseCodes(card.querySelector('[data-t]').value);
      if (!codes.length) return U.toast('沒看到股票代號');
      const add = codes.filter(c => !S.watch.includes(c));
      S.watch.push(...add); save('watch');
      U.closeSheet();
      U.toast(add.length ? `加了 ${add.length} 支：${add.slice(0, 8).join('、')}${add.length > 8 ? '…' : ''}` : '這些都已經在自選股裡了');
      after && after(); Live.kick();
    };
  }
  function exportWatch() {
    const tw = S.watch.filter(U.isTw), all = S.watch.join(' ');
    const card = U.sheet('複製自選股代號', `<div class="note" style="margin-bottom:8px">複製後到「生活助手」→ 設定 → 「貼上自選股代號」貼上，兩邊就一樣了（生活助手只看台股，美股代號它會略過）。</div>
      <textarea class="inp" rows="4" readonly>${esc(all)}</textarea>
      <button class="btn wide" data-all style="margin-top:10px">複製全部（${S.watch.length} 支）</button><button class="btn wide gray" data-tw style="margin-top:8px">只複製台股（${tw.length} 支）</button>`);
    card.querySelector('[data-all]').onclick = () => { Native.copy(all); U.closeSheet(); U.toast('複製好了'); };
    card.querySelector('[data-tw]').onclick = () => { Native.copy(tw.join(' ')); U.closeSheet(); U.toast('複製好了'); };
  }
  async function backup() {
    const card = U.sheet('備份與還原', `<div class="note" style="margin-bottom:10px">備份檔包含自選股、持股、到價提醒、看盤筆記和設定（不含 Gemini、Finnhub 金鑰）。換手機或移除 App 前先存一份。</div>
      <button class="btn wide" data-ex>存一份備份檔</button><button class="btn wide gray" data-im style="margin-top:8px">從備份檔還原</button>`);
    card.querySelector('[data-ex]').onclick = async () => {
      U.closeSheet();
      const r = await Native.exportBackup(`看股票-備份-${U.tw().iso}.json`);
      if (r !== 'cancel') U.toast(r);
    };
    card.querySelector('[data-im]').onclick = async () => {
      U.closeSheet();
      const r = await Native.importBackup();
      if (r === 'cancel') return;
      if (String(r).startsWith('ok')) { U.load(); App.applyLook(); App.refreshAll(); U.toast('還原好了'); }
      else U.toast(r);
    };
  }

  // ════════════ 設定 ════════════
  function settings() {
    const pg = U.push('設定', { backLabel: '更多' });
    const body = pg.body;
    const sw = (k, on) => `<button class="sw${on ? ' on' : ''}" data-sw="${k}"></button>`;
    const seg = (k, opts) => `<div class="seg">${opts.map(([v, n]) => `<button data-seg="${k}" data-v="${v}" class="${String(S.settings[k]) === String(v) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
    function draw() {
      const g = Native.secretHint('gemini'), fh = Native.secretHint('finnhub');
      const t = S.settings.calAt || 1200;
      body.innerHTML = `
        <div class="gh">報價更新</div><div class="grp">
          <div class="ir"><span class="tx">台股盤中每幾秒更新<small>證交所公開即時報價大約 5 秒一筆</small></span>${seg('twEvery', [[5, '5 秒'], [10, '10 秒'], [30, '30 秒']])}</div>
          <div class="ir"><span class="tx">美股換算台幣<small>美股報價和持股旁邊顯示約多少台幣</small></span>${sw('showTwd', S.settings.showTwd)}</div>
        </div>
        <div class="gh">美股即時報價（選填）</div><div class="grp">
          <div class="ir"><span class="tx">Finnhub 金鑰<small>${fh ? '已填（' + esc(fh) + '）' : '沒填：美股報價用 Yahoo，可能延遲；財報日常常查不到'}</small></span><button class="btn gray" data-key="finnhub">${fh ? '換掉' : '填金鑰'}</button></div>
          ${fh ? `<div class="ir"><span class="tx">美股用 Finnhub 即時<small>也用來查美股本益比、財報日</small></span>${sw('usRealtime', S.settings.usRealtime)}</div>` : ''}
        </div><div class="gf">到 finnhub.io 免費註冊就有金鑰（免費方案一分鐘 60 次）。金鑰只存在這支手機（加密），畫面看不到。</div>
        <div class="gh">AI 看法</div><div class="grp">
          <div class="ir"><span class="tx">Gemini 金鑰<small>${g ? '已填（' + esc(g) + '）' : '還沒填：個股頁的「AI 看法」要用'}</small></span><button class="btn gray" data-key="gemini">${g ? '換掉' : '填金鑰'}</button></div>
          <div class="ir"><span class="tx">模型<small>預設 gemini-3.1-flash-lite（最快）；要比較準可改 gemini-3.8-flash，但常要等很久</small></span><input class="inp" data-model style="max-width:52%" value="${esc(S.settings.model || '')}"></div>
        </div><div class="gf">每產生一次 AI 看法用一次 Gemini 額度；同一支同一天會記住結果，不會重複用。</div>
        <div class="gh">通知</div><div class="grp">
          <div class="ir"><span class="tx">通知權限<small>${Native.notifState() === 'granted' ? '已打開' : '還沒打開，到價提醒和行事曆提醒發不出來'}</small></span>${Native.notifState() === 'granted' ? '' : '<button class="btn" data-perm>打開</button>'}</div>
          <div class="ir"><span class="tx">到價提醒</span>${sw('alertsOn', S.settings.alertsOn)}</div>
          <div class="ir"><span class="tx">行事曆前一天提醒<small>自選股、持股明天要除權息、財報、法說會</small></span>${sw('calOn', S.settings.calOn)}</div>
          <div class="ir"><span class="tx">提醒時間<small>每天晚上這個時間之後</small></span><input type="time" data-calat value="${U.z(Math.floor(t / 60))}:${U.z(t % 60)}"></div>
        </div>
        <div class="gh">外觀</div><div class="grp">
          <div class="ir"><span class="tx">漲跌顏色</span>${seg('updown', [['red', '紅漲綠跌'], ['green', '綠漲紅跌']])}</div>
          <div class="ir"><span class="tx">深色模式</span>${seg('theme', [['auto', '跟手機'], ['light', '淺色'], ['dark', '深色']])}</div>
        </div>
        <div class="gh">關於</div><div class="grp">
          <button class="ir" data-src><span class="tx">資料來源和連到的網站</span><i class="chev">${IC.chev}</i></button>
          <div class="ir"><span class="tx">版本</span><span class="val">App ${esc(Native.version())}${Native.webVersion() ? '・畫面 ' + esc(Native.webVersion()) : ''}</span></div>
        </div>
        ${window.webUpdHTML ? webUpdHTML() : ''}
        <div class="disc">這個 App 只看行情和整理資料，沒有任何下單、交易、連券商的功能。裡面的資料和 AI 看法都只是參考，不是投資建議。</div>`;
      body.querySelectorAll('[data-sw]').forEach(b => b.onclick = () => { const k = b.dataset.sw; U.setting(k, !S.settings[k]); b.classList.toggle('on', S.settings[k]); if (k === 'showTwd') App.refreshAll(); });
      body.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => {
        const k = b.dataset.seg, v = isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v;
        U.setting(k, v); draw(); if (k === 'updown' || k === 'theme') App.applyLook(); if (k === 'twEvery') Live.kick(true);
      });
      body.querySelectorAll('[data-key]').forEach(b => b.onclick = () => keySheet(b.dataset.key, () => { draw(); if (b.dataset.key === 'finnhub') App.refreshAll(); }));
      const m = body.querySelector('[data-model]'); m.onchange = () => { const v = m.value.trim(); if (/^[A-Za-z0-9._\-]{3,60}$/.test(v)) { U.setting('model', v); U.toast('模型改好了'); } else { m.value = S.settings.model; U.toast('模型名稱只能有英文、數字、點和減號'); } };
      const p = body.querySelector('[data-perm]'); if (p) p.onclick = async () => { await Native.askNotif(); draw(); };
      const ca = body.querySelector('[data-calat]'); ca.onchange = () => { const [h, mi] = ca.value.split(':').map(Number); if (h >= 0) U.setting('calAt', h * 60 + (mi || 0)); };
      body.querySelector('[data-src]').onclick = sources;
    }
    draw();
  }
  function keySheet(name, after) {
    const isG = name === 'gemini';
    const card = U.sheet(isG ? 'Gemini 金鑰' : 'Finnhub 金鑰', `<div class="note" style="margin-bottom:8px">${isG ? '到 Google AI Studio（aistudio.google.com）的「Get API key」拿，貼在這裡。' : '到 finnhub.io 免費註冊，在 Dashboard 複製 API Key 貼在這裡。'}金鑰只存在這支手機（用 Android 金鑰庫加密），不會放進備份檔。</div>
      <input class="inp" data-k type="password" autocomplete="off" placeholder="貼上金鑰"><button class="btn wide" data-ok style="margin-top:10px">存起來</button>
      ${Native.secretHint(name) ? '<button class="btn wide gray" data-del style="margin-top:8px;color:var(--red)">刪除金鑰</button>' : ''}`);
    card.querySelector('[data-ok]').onclick = () => {
      const v = card.querySelector('[data-k]').value.trim();
      if (v.length < 10) return U.toast('金鑰看起來不完整');
      Native.setSecret(name, v); U.closeSheet(); U.toast('存好了'); after && after(); Live.kick(true);
    };
    const d = card.querySelector('[data-del]'); if (d) d.onclick = () => { Native.setSecret(name, ''); U.closeSheet(); U.toast('刪掉了'); after && after(); };
  }
  function sources() {
    const pg = U.push('資料來源', { backLabel: '設定' });
    const rows = [
      ['台股即時報價、五檔', '臺灣證券交易所 基本市況報導（mis.twse.com.tw）', '盤中約 5 秒一筆，上市、上櫃都有'],
      ['走勢圖、K 線', 'Yahoo 財經（query1.finance.yahoo.com）', '台股當天走勢可能晚幾分鐘；日 K 備援用證交所日成交'],
      ['美股報價', 'Yahoo 財經（免費，可能延遲）、Stooq（延遲）；有金鑰用 Finnhub（即時）', ''],
      ['本益比、殖利率、淨值比', '證交所 OpenAPI、櫃買中心 OpenAPI', '每天收盤後更新'],
      ['類股熱力圖、選股', '證交所 OpenAPI 全部個股收盤、上市公司產業別；櫃買中心收盤行情', '盤中熱力圖用每類成交值最大的 6 支即時報價估算'],
      ['三大法人', '證交所 T86、櫃買中心三大法人', '每天下午 3、4 點公布'],
      ['除權息', '證交所除權除息預告表、櫃買中心除權除息預告', ''],
      ['法說會', '公開資訊觀測站 法人說明會一覽表', ''],
      ['美股財報日', 'Nasdaq 財報行事曆；有金鑰用 Finnhub', ''],
      ['個股新聞', 'Google 新聞 RSS', '點了用瀏覽器打開原文'],
      ['匯率', '臺灣銀行牌告匯率（即期買賣中間價）', ''],
      ['AI 看法', 'Google Gemini（用你自己的金鑰）', '只把整理好的數字和新聞標題送過去'],
    ];
    pg.body.innerHTML = `<div class="grp">${rows.map(([a, b, c]) => `<div class="ir"><span class="tx">${a}<small>${b}${c ? '・' + c : ''}</small></span></div>`).join('')}</div>
      <div class="gf">App 只會連這些網站，還有畫面線上更新用的 GitHub（tyu55tw1.github.io）。你的自選股、持股、筆記不會送到任何地方，只有查報價時會送出股票代號；AI 看法會把那支股票的整理資料送給 Gemini。</div>`;
  }

  return { screener, alerts, notes, importWatch, exportWatch, backup, settings, sources };
})();
