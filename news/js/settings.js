/* 設定頁：iPhone「設定」App 的分組清單 */
const Settings = (() => {
  const NEWS_CATS = ['政治', '國際', '兩岸', '產經', '科技', '生活', '社會', '地方', '文化', '運動', '娛樂'];
  const WIKI = ['科學', '歷史', '天文', '生物', '地理', '醫學', '藝術', '科技', '人物', '台灣', '食物', '隨機'];
  const MODELS = { 'gemini-3.8-flash': '3.8 Flash（建議）', 'gemini-3.5-flash-lite': '3.5 Flash-Lite（最快）', 'gemini-3.6-flash': '3.6 Flash（備用）' };
  let el = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mb = b => (b / 1048576).toFixed(b > 10485760 ? 0 : 1) + ' MB';

  const ico = (i, c) => `<i class="ico ${c}">${IC[i]}</i>`;
  const sw = (k, on) => `<button class="sw ${on ? 'on' : ''}" data-sw="${k}" aria-label="開關"></button>`;
  const row = (icon, color, title, right, sub) => `<div class="ir">${icon ? ico(icon, color) : ''}<span class="tx">${title}${sub ? `<small>${sub}</small>` : ''}</span>${right || ''}</div>`;
  const seg = (k, val, opts) => `<div class="seg" data-seg="${k}">${opts.map(([v, n]) => `<button data-v="${v}" class="${String(v) === String(val) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  const stepper = (k, v) => `<div class="stepper" data-step="${k}"><button data-d="-1">−</button><span>${v}</span><button data-d="1">＋</button></div>`;
  const chips = (k, all, sel) => `<div class="chips" data-chips="${k}">${all.map(c => `<button class="chip ${sel.includes(c) ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
  const tags = (k, list, ph) => `<div class="chips" data-tags="${k}">${list.length ? list.map(c => `<button class="chip on" data-del="${esc(c)}">${esc(c)}<span class="x">×</span></button>`).join('') : '<span class="gf" style="padding:4px 0">還沒有</span>'}</div>`
    + `<div class="addrow"><input data-in="${k}" placeholder="${esc(ph)}" maxlength="20" enterkeyhint="done"><button class="btn gray" data-add="${k}">加入</button></div>`;

  function draw(target) {
    el = target || el;
    const c = App.cfg();
    const src = c.sources || {};
    const st = Native.stats();
    const notif = Native.notifState();
    const hint = Native.keyHint();
    el.innerHTML = `<div class="wrap"><div class="navsm">設定</div><div class="big"><div><div class="sub">新聞知識 ${esc(Native.version())}</div><h1>設定</h1></div></div>

<div class="gh">想看的新聞類別</div>
<div class="grp">${chips('newsCats', NEWS_CATS, c.newsCats || [])}</div>
<div class="gf">選幾個就好，每天會輪流從這些類別挑最新的。</div>

<div class="gh">關鍵字（有這些字的新聞排前面）</div>
<div class="grp">${tags('keywords', c.keywords || [], '例如：台積電、颱風、AI')}</div>

<div class="gh">不想看的字（有這些字的新聞跳過）</div>
<div class="grp">${tags('blockWords', c.blockWords || [], '例如：命案')}</div>

<div class="gh">新聞來源</div>
<div class="grp">
${row('news', 'c-red', '中央社', sw('src.cna', src.cna !== false), '11 個分類都有')}
${row('news', 'c-blue', '公視新聞網', sw('src.pts', src.pts !== false), '用標題自動分類')}
${row('globe', 'c-gray', 'Google 新聞（關鍵字）', sw('src.gnews', !!src.gnews), '試用：照關鍵字搜尋，有些抓不到全文')}
${row('filter', 'c-orange', '每天幾則新聞', stepper('newsCount', c.newsCount || 10))}
</div>

<div class="gh">知識主題（維基百科）</div>
<div class="grp">${chips('wikiTopics', WIKI, c.wikiTopics || [])}</div>
<div class="gh">自訂知識主題</div>
<div class="grp">${tags('wikiCustom', c.wikiCustom || [], '例如：恐龍、咖啡、日本歷史')}</div>
<div class="grp" style="margin-top:12px">${row('bulb', 'c-yellow', '每天幾篇知識', stepper('wikiCount', c.wikiCount || 5))}</div>

<div class="gh">每天自動更新</div>
<div class="grp">
${row('refresh', 'c-green', '早上自動抓', sw('autoUpdate', c.autoUpdate !== false))}
${row('clock', 'c-indigo', '時間', `<input type="time" data-time value="${esc(c.time || '07:00')}">`, '會提早 10 分鐘開始抓')}
${row('wifi', 'c-blue', '只在連 Wi-Fi 時自動抓', sw('wifiOnly', !!c.wifiOnly))}
${row('bell', 'c-red', '抓好時通知我', sw('notify', c.notify !== false), notif === 'granted' ? '' : '還沒允許通知，打開時會問你')}
</div>
<div class="gf">Android 會為了省電把背景工作往後延，所以時間可能晚幾分鐘。打開 App 時如果今天還沒抓，會自動抓。</div>

<div class="gh">閱讀</div>
<div class="grp">
${row('font', 'c-gray', '字級', seg('font', c.font || 'm', [['s', '小'], ['m', '中'], ['l', '大'], ['xl', '特大']]))}
${row('sun', 'c-blue', '外觀', seg('theme', c.theme || 'auto', [['auto', '自動'], ['light', '淺色'], ['dark', '深色']]))}
${row('spread', 'c-purple', '大螢幕雙頁', seg('spread', c.spread || 'auto', [['auto', '自動'], ['single', '單頁']]), '折疊螢幕打開時兩頁並排')}
${row('volume', 'c-gray', '音量鍵翻頁', sw('volumeKeys', c.volumeKeys !== false))}
</div>

<div class="gh">重點整理（選用）</div>
<div class="grp">
${row('sparkle', 'c-purple', '用 Gemini 寫 3 點重點', sw('ai', c.ai !== false), hint ? '金鑰 ' + esc(hint) : '沒填金鑰時用前言當重點')}
<div class="addrow" style="padding-top:12px"><input data-key type="password" placeholder="${hint ? '已填（' + esc(hint) + '），要換才填' : '貼上 Gemini API Key'}" autocomplete="off"><button class="btn gray" data-savekey>儲存</button></div>
${row('key', 'c-blue', '模型', `<select data-model>${Object.entries(MODELS).map(([k, n]) => `<option value="${k}" ${k === c.model ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}
<button class="ir blue" data-testkey><span class="tx">測試金鑰</span></button>
${hint ? '<button class="ir danger" data-delkey><span class="tx">刪除金鑰</span></button>' : ''}
</div>
<div class="gf">金鑰只存在這支手機，用 Android Keystore 加密。每篇大約用一次 Gemini。</div>

<div class="gh">手機空間</div>
<div class="grp">
${row('disk', 'c-gray', '目前用了', `<span class="val">${mb((st.imgBytes || 0) + (st.dbBytes || 0))}</span>`, `${st.items || 0} 則內容，收藏 ${st.favs || 0} 則`)}
${row('clock', 'c-orange', '保留幾天', seg('keepDays', c.keepDays || 7, [[3, '3 天'], [7, '7 天'], [14, '14 天'], [30, '30 天']]), '收藏的不會刪')}
${row('disk', 'c-teal', '最多用', seg('capMB', c.capMB || 50, [[30, '30'], [50, '50'], [100, '100'], [200, '200 MB']]), '超過就從最舊的開始刪')}
${row('book', 'c-gray', '只存文字（不存圖片）', sw('textOnly', !!c.textOnly), '一天大約 0.3 MB；有圖大約 2 MB')}
<button class="ir blue" data-clean><span class="tx">現在清理</span></button>
<button class="ir danger" data-clear><span class="tx">刪除全部內容（保留收藏）</span></button>
</div>

<div class="gh">關於</div>
<div class="grp">
${row('info', 'c-gray', '內容來源', '', '新聞：中央社 RSS、公視新聞網 RSS（選用：Google 新聞）。知識：中文維基百科（CC BY-SA 4.0）。')}
${row('info', 'c-gray', '全文怎麼來的', '', '每則新聞由這支手機自己打開原文網頁、只留下內文和圖片（像瀏覽器的閱讀模式），存在手機裡給你自己看。中央社的 RSS 條款寫明只同意個人、非商業使用，請不要把內容轉貼出去。')}
</div>
<div style="height:30px"></div></div>`;
    const v = el;
    const sm = v.querySelector('.navsm');
    v.onscroll = () => sm.classList.toggle('on', v.scrollTop > 46);
  }

  function addTag(k) {
    const inp = el.querySelector(`[data-in="${k}"]`);
    const val = (inp.value || '').trim().replace(/[,，、]+/g, ' ').trim();
    if (!val) return;
    const list = (App.cfg()[k] || []).slice();
    for (const w of val.split(/\s+/)) if (w && !list.includes(w) && list.length < 30) list.push(w);
    App.saveCfg({ [k]: list });
    draw();
  }

  document.addEventListener('click', async e => {
    if (!el || el.hidden || !el.contains(e.target)) return;
    const c = App.cfg();
    const t = e.target;
    let b;
    if ((b = t.closest('[data-sw]'))) {
      const k = b.dataset.sw, on = !b.classList.contains('on');
      if (k.startsWith('src.')) App.saveCfg({ sources: Object.assign({}, c.sources, { [k.slice(4)]: on }) });
      else App.saveCfg({ [k]: on });
      if (k === 'notify' && on && Native.notifState() !== 'granted') {
        const r = await Native.askNotif();
        if (r !== 'granted') App.toast('沒有通知權限：可以到手機的「設定 → 應用程式 → 新聞知識 → 通知」打開');
      }
      if (k === 'textOnly' && on) App.toast('之後抓的內容不存圖片；已經存的圖片會在保留期過後刪掉');
      draw();
      return;
    }
    if ((b = t.closest('[data-seg] button'))) {
      const k = b.parentNode.dataset.seg;
      let v = b.dataset.v;
      if (k === 'keepDays' || k === 'capMB') v = +v;
      App.saveCfg({ [k]: v });
      if (k === 'theme') App.theme();
      draw();
      return;
    }
    if ((b = t.closest('[data-step] button'))) {
      const k = b.parentNode.dataset.step;
      const lim = k === 'newsCount' ? [3, 30] : [1, 15];
      const v = Math.max(lim[0], Math.min(lim[1], (c[k] || 5) + +b.dataset.d));
      App.saveCfg({ [k]: v });
      draw();
      return;
    }
    if ((b = t.closest('[data-chips] .chip'))) {
      const k = b.parentNode.dataset.chips;
      const list = (c[k] || []).slice();
      const v = b.dataset.c;
      const i = list.indexOf(v);
      if (i >= 0) { if (list.length > 1) list.splice(i, 1); else App.toast('至少要選一個'); }
      else list.push(v);
      App.saveCfg({ [k]: list });
      draw();
      return;
    }
    if ((b = t.closest('[data-del]'))) {
      const k = b.parentNode.dataset.tags;
      App.saveCfg({ [k]: (c[k] || []).filter(x => x !== b.dataset.del) });
      draw();
      return;
    }
    if ((b = t.closest('[data-add]'))) { addTag(b.dataset.add); return; }
    if (t.closest('[data-savekey]')) {
      const v = el.querySelector('[data-key]').value.trim();
      if (!v) { App.toast('請先貼上金鑰'); return; }
      App.toast(Native.setKey(v) ? '金鑰存好了' : '存不起來');
      draw();
      return;
    }
    if (t.closest('[data-delkey]')) { Native.setKey(''); App.toast('金鑰刪掉了'); draw(); return; }
    if (t.closest('[data-testkey]')) {
      App.toast('測試中…');
      const r = await Native.testKey();
      App.toast(r == null ? '金鑰可以用' : r);
      return;
    }
    if (t.closest('[data-clean]')) {
      const n = await Native.cleanupNow();
      App.toast(n ? `清掉 ${n} 則` : '沒有要清的');
      draw();
      return;
    }
    if (t.closest('[data-clear]')) {
      App.sheet('刪除全部內容？', '<button class="ir danger" data-yes="1"><span class="tx">刪除（收藏的留著）</span></button><button class="ir blue" data-yes="0"><span class="tx">不要</span></button>', async x => {
        const y = x.closest('[data-yes]');
        if (!y) return false;
        if (y.dataset.yes === '1') { const n = await Native.clearAll(true); App.toast(`刪掉 ${n} 則`); draw(); }
        return true;
      });
    }
  });

  document.addEventListener('change', e => {
    if (!el || !el.contains(e.target)) return;
    if (e.target.matches('[data-time]')) { App.saveCfg({ time: e.target.value || '07:00' }); App.toast('明天 ' + (e.target.value || '07:00') + ' 前後會抓好'); }
    if (e.target.matches('[data-model]')) App.saveCfg({ model: e.target.value });
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !el || !el.contains(e.target)) return;
    const k = e.target.dataset && e.target.dataset.in;
    if (k) addTag(k);
  });

  return { draw };
})();
