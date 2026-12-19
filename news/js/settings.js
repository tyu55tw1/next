/* 設定頁：iPhone「設定」App 的分組清單 */
const Settings = (() => {
  const NEWS_CATS = ['政治', '國際', '兩岸', '產經', '科技', '生活', '社會', '地方', '文化', '運動', '娛樂'];
  const WIKI = ['科學', '歷史', '天文', '生物', '地理', '醫學', '藝術', '科技', '人物', '台灣', '食物', '隨機'];
  const MODELS = { 'gemini-3.1-flash-lite': '3.1 Flash-Lite（建議：最快）', 'gemini-3.5-flash-lite': '3.5 Flash-Lite（備用）', 'gemini-3.8-flash': '3.8 Flash（比較準，但常要等很久）' };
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
    // 第2版修：上次停在「設定」分頁時，App 還在初始化就會先畫設定頁（那時還沒有 App）→ 改用 Native 拿設定
    let c;
    try { c = App.cfg(); } catch (e) { c = Native.config(); }
    const src = c.sources || {};
    const st = Native.stats();
    const notif = Native.notifState();
    const hint = Native.keyHint();
    const mhint = Native.secretHint ? Native.secretHint('moenv') : '';
    const SRC = Native.sources ? Native.sources() : { list: [], health: {} };
    const ai = Native.aiStatus ? Native.aiStatus() : {};
    const towns = Native.towns ? Native.towns() : {};
    const sites = Native.aqiSites ? Native.aqiSites() : [];
    const county = (c.townName || '臺南市東區').slice(0, 3);
    const groups = {};
    for (const x of SRC.list) (groups[x.group] = groups[x.group] || []).push(x);
    const srcRow = x => {
      const hh = SRC.health[x.id] || {};
      const on = x.id === 'gnews' ? !!src.gnews : src[x.id] !== false;
      const bad = on && hh.failDays >= 3;
      const sub = bad ? `<span class="bad">抓不到 ${hh.failDays} 天</span>` : on && hh.via === 'gnews' ? 'RSS 抓不到，這幾天改用 Google 新聞找它的新聞' : x.id === 'cwa' ? '颱風、豪雨等特報和地震，進「⚡ 即時」' : '';
      return row('news', bad ? 'c-red' : on ? 'c-blue' : 'c-gray', esc(x.name), sw('src.' + x.id, on), sub);
    };
    const townOpts = (towns[county] || []).map(([n, code]) => `<option value="${esc(code)}" ${code === c.town ? 'selected' : ''}>${esc(n)}</option>`).join('');
    const countyOpts = Object.keys(towns).map(k => `<option value="${esc(k)}" ${k === county ? 'selected' : ''}>${esc(k)}</option>`).join('');
    el.innerHTML = `<div class="wrap"><div class="navsm">設定</div><div class="big"><div><div class="sub">新聞知識 ${esc(Native.version())}</div><h1>設定</h1></div></div>

<div class="gh">想看的新聞類別</div>
<div class="grp">${chips('newsCats', NEWS_CATS, c.newsCats || [])}</div>
<div class="gf">選幾個就好，每天會輪流從這些類別挑最新的。</div>

<div class="gh">關鍵字（有這些字的新聞排前面）</div>
<div class="grp">${tags('keywords', c.keywords || [], '例如：台積電、颱風、AI')}</div>

<div class="gh">不想看的字（有這些字的新聞跳過）</div>
<div class="grp">${tags('blockWords', c.blockWords || [], '例如：命案')}</div>

<div class="gh">新聞來源（每家可以開關）</div>
${Object.keys(groups).map(g => `<div class="gh" style="padding-top:10px">${esc(g)}</div><div class="grp">${groups[g].map(srcRow).join('')}</div>`).join('')}
<div class="grp" style="margin-top:12px">
${row('filter', 'c-orange', '每類抓全文幾則', stepper('perCat', c.perCat || 10), '照重要程度排；再多的只存標題，點開才抓')}
</div>
<div class="gf">同一件事好幾家都有報，只會出現一次（點進去可以切換看各家的寫法）。某一家連續 3 天抓不到會標紅色。</div>

<div class="gh">在地新聞</div>
<div class="grp">
${row('pin', 'c-green', '在地書', sw('localOn', c.localOn !== false), '中央社「地方」和各家提到這個縣市的新聞')}
<div class="addrow" style="padding-top:12px"><input data-local value="${esc(c.localName || '台南')}" placeholder="縣市，例如：台南" maxlength="6"><button class="btn gray" data-savelocal>儲存</button></div>
</div>

<div class="gh">即時新聞</div>
<div class="grp">
${row('bolt', 'c-orange', '多久查一次', seg('rtEvery', c.rtEvery == null ? 30 : c.rtEvery, [[15, '15 分'], [30, '30 分'], [60, '60 分'], [0, '關']]), '只抓各家 RSS 標題，很省流量')}
${row('wifi', 'c-blue', '連 Wi-Fi 時先抓全文', sw('rtWifiFull', c.rtWifiFull !== false), '不然點開時才抓')}
</div>

<div class="gh">通知：「重要」才跳</div>
<div class="grp">
${row('bolt', 'c-red', '① 快訊', sw('ruleFlash', c.ruleFlash !== false), '中央社標「快訊」、標題開頭【快訊】')}
${row('tag', 'c-purple', '② 符合我的關鍵字', sw('ruleKw', c.ruleKw !== false))}
${row('bell', 'c-orange', '③ 颱風、豪雨特報、地震', sw('ruleAlert', c.ruleAlert !== false), '氣象署一發布就通知')}
${row('info', 'c-gray', '地震：最大震度幾級以上', stepper('quakeMin', c.quakeMin || 3))}
${row('clock', 'c-indigo', '夜間勿擾', sw('quietOn', c.quietOn !== false), '這段時間不跳通知，只放進書櫃')}
${row('', '', '從', `<div class="timepair"><input type="time" data-qt="quietFrom" value="${esc(c.quietFrom || '23:00')}"><span>到</span><input type="time" data-qt="quietTo" value="${esc(c.quietTo || '07:00')}"></div>`)}
${row('', '', '特報、地震不受夜間勿擾限制', sw('alertBypassQuiet', c.alertBypassQuiet !== false))}
${row('bell', 'c-red', '一天最多幾則新聞通知', stepper('notifMax', c.notifMax == null ? 5 : c.notifMax), '超過的只放進書櫃（特報、大整理不算）')}
</div>
<div class="gf">其他新進來的新聞只放進書櫃，不跳通知。點通知會直接打開那一篇。</div>

<div class="gh">今日大整理</div>
<div class="grp">
${row('sun', 'c-orange', '每天早上做大整理', sw('digestOn', c.digestOn !== false), '天氣、要聞、市場、AI 新工具、知識卡、歷史上的今天')}
${row('bell', 'c-red', '好了時通知我', sw('digestNotify', c.digestNotify !== false), '夜間勿擾時段只放在通知欄、不出聲')}
${row('sun', 'c-blue', '天氣的縣市', `<select data-county>${countyOpts}</select>`)}
${row('pin', 'c-blue', '鄉鎮區', `<select data-town>${townOpts}</select>`, `氣象署代碼 ${esc(c.town || '')}`)}
<div class="addrow" style="padding-top:12px"><input data-towncode placeholder="或自己填氣象署 7 碼鄉鎮代碼" maxlength="7" inputmode="numeric"><button class="btn gray" data-savetown>儲存</button></div>
${row('leaf', 'c-green', '空氣品質', '', mhint ? '環境部金鑰 ' + esc(mhint) : '要填環境部 API Key 才會顯示；沒填就不顯示這格')}
<div class="addrow" style="padding-top:12px"><input data-mkey type="password" placeholder="${mhint ? '已填（' + esc(mhint) + '），要換才填' : '貼上環境部 API Key（data.moenv.gov.tw）'}" autocomplete="off"><button class="btn gray" data-savemkey>儲存</button></div>
${mhint ? '<button class="ir danger" data-delmkey><span class="tx">刪除環境部金鑰</span></button>' : ''}
${row('leaf', 'c-teal', '測站', `<select data-aqisite><option value="">自動（最近的）</option>${sites.map(([n, ct]) => `<option value="${esc(n)}" ${n === c.aqiSite ? 'selected' : ''}>${esc(ct)} ${esc(n)}</option>`).join('')}</select>`, sites.length ? '' : '第一次抓到空氣品質後才有清單')}
</div>
<div class="gf">天氣用氣象署官網的公開資料，不用定位、不用授權碼。週日的大整理多一份「本週 10 件大事」；週日晚上、週一早上多一行下週油價。</div>

<div class="gh">知識主題（維基百科）</div>
<div class="grp">${chips('wikiTopics', WIKI, c.wikiTopics || [])}</div>
<div class="gh">自訂知識主題</div>
<div class="grp">${tags('wikiCustom', c.wikiCustom || [], '例如：恐龍、咖啡、日本歷史')}</div>
<div class="grp" style="margin-top:12px">${row('bulb', 'c-yellow', '每天幾篇知識', stepper('wikiCount', c.wikiCount || 5))}</div>

<div class="gh">每天自動更新</div>
<div class="grp">
${row('refresh', 'c-green', '早上自動抓', sw('autoUpdate', c.autoUpdate !== false))}
${row('clock', 'c-indigo', '時間', `<input type="time" data-time value="${esc(c.time || '06:00')}">`, '會提早 10 分鐘開始抓；沒抓到 30、60 分鐘後再試')}
${row('wifi', 'c-blue', '只在連 Wi-Fi 時自動抓', sw('wifiOnly', !!c.wifiOnly))}
${row('bell', 'c-red', '抓好時通知我', sw('notify', c.notify !== false), notif === 'granted' ? '' : '還沒允許通知，打開時會問你')}
</div>
<div class="gf">Android 會為了省電把背景工作往後延，所以時間可能晚幾分鐘。90 分鐘後還沒抓到會通知你，打開 App 有〔重抓〕。來源變多了，早上大約要 10～20 分鐘抓完。</div>

<div class="gh">閱讀</div>
<div class="grp">
${row('font', 'c-gray', '字級', seg('font', c.font || 'm', [['s', '小'], ['m', '中'], ['l', '大'], ['xl', '特大']]))}
${row('sun', 'c-blue', '外觀', seg('theme', c.theme || 'auto', [['auto', '自動'], ['light', '淺色'], ['dark', '深色']]))}
${row('spread', 'c-purple', '大螢幕雙頁', seg('spread', c.spread || 'auto', [['auto', '自動'], ['single', '單頁']]), '折疊螢幕打開時兩頁並排')}
${row('volume', 'c-gray', '音量鍵翻頁', sw('volumeKeys', c.volumeKeys !== false))}
${row('speaker', 'c-blue', '唸新聞的速度', seg('ttsRate', c.ttsRate || 1, [[0.8, '慢'], [1, '正常'], [1.2, '快'], [1.5, '很快']]), '用手機內建的文字轉語音（中文台灣）')}
</div>
<div class="gf">文章裡有底線的名詞可以點，會跳出一小段維基百科說明。</div>

<div class="gh">重點整理（選用）</div>
<div class="grp">
${row('sparkle', 'c-purple', '用 Gemini 寫 3 點重點', sw('ai', c.ai !== false), hint ? '金鑰 ' + esc(hint) : '沒填金鑰時用前言當重點')}
<div class="addrow" style="padding-top:12px"><input data-key type="password" placeholder="${hint ? '已填（' + esc(hint) + '），要換才填' : '貼上 Gemini API Key'}" autocomplete="off"><button class="btn gray" data-savekey>儲存</button></div>
${row('key', 'c-blue', '模型', `<select data-model>${Object.entries(MODELS).map(([k, n]) => `<option value="${k}" ${k === c.model ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}
<button class="ir blue" data-testkey><span class="tx">測試金鑰</span></button>
${hint ? '<button class="ir danger" data-delkey><span class="tx">刪除金鑰</span></button>' : ''}
</div>
${row('sparkle', 'c-purple', '一天最多用幾次', stepper('aiMax', c.aiMax || 15), `今天用了 ${ai.used || 0} 次${ai.out ? '（額度用完了，今天改用前 3 句）' : ''}`)}
${row('sun', 'c-orange', '先保留給大整理', seg('aiReserve', c.aiReserve == null ? 2 : c.aiReserve, [[1, '1 次'], [2, '2 次']]))}
<div class="gf">金鑰只存在這支手機，用 Android Keystore 加密。免費金鑰每個模型一天只有十幾次，所以一次打包 20 篇一起寫，只替書櫃會顯示的重要文章寫；額度用完就自動改用前 3 句。</div>

<div class="gh">手機空間</div>
<div class="grp">
${row('disk', 'c-gray', '目前用了', `<span class="val">${mb((st.imgBytes || 0) + (st.dbBytes || 0))}</span>`, `${st.items || 0} 則內容，收藏 ${st.favs || 0} 則`)}
${row('clock', 'c-orange', '保留幾天', seg('keepDays', c.keepDays || 7, [[3, '3 天'], [7, '7 天'], [14, '14 天'], [30, '30 天']]), '收藏的不會刪')}
${row('disk', 'c-teal', '最多用', seg('capMB', c.capMB || 300, [[100, '100'], [300, '300'], [500, '500'], [1000, '1000 MB']]), '超過就從最舊的開始刪')}
${row('book', 'c-gray', '只存文字（不存圖片）', sw('textOnly', !!c.textOnly), '一天大約 0.3 MB；有圖大約 2 MB')}
<button class="ir blue" data-clean><span class="tx">現在清理</span></button>
<button class="ir danger" data-clear><span class="tx">刪除全部內容（保留收藏）</span></button>
</div>
<div class="gf">一般新聞照「保留幾天」，大整理固定留 30 天，收藏永遠留著。</div>

<div class="gh">收藏</div>
<div class="grp">
<button class="ir blue" data-exportfav><span class="tx">匯出收藏<small>存成一個檔案（用系統的儲存畫面，不用儲存權限）</small></span></button>
<button class="ir blue" data-importfav><span class="tx">匯入收藏<small>合併，已經有的不會重複</small></span></button>
</div>

<div class="gh">關於</div>
<div class="grp">
${row('info', 'c-gray', '內容來源', '', '新聞：中央社、公視、自由時報、聯合新聞網、中時新聞網、ETtoday、Yahoo 奇摩新聞、BBC 中文、德國之聲中文、法廣 RFI 中文、科技新報、iThome、數位時代、報導者、行政院（RSS；抓不到時改用 Google 新聞找）。天氣、特報、地震：中央氣象署。空氣品質：環境部。市場：證交所、臺灣銀行、台灣中油。知識：中文維基百科（CC BY-SA 4.0）。')}
${row('info', 'c-gray', '全文怎麼來的', '', '每則新聞由這支手機自己打開原文網頁、只留下內文和圖片（像瀏覽器的閱讀模式），存在手機裡給你自己看。分享只會分享原文網址。中央社的 RSS 條款寫明只同意個人、非商業使用，請不要把內容轉貼出去。')}
</div>
${window.webUpdHTML ? webUpdHTML() : ''}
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
      if (k === 'keepDays' || k === 'capMB' || k === 'rtEvery' || k === 'aiReserve' || k === 'ttsRate') v = +v;
      App.saveCfg({ [k]: v });
      if (k === 'theme') App.theme();
      draw();
      return;
    }
    if ((b = t.closest('[data-step] button'))) {
      const k = b.parentNode.dataset.step;
      const LIM = { newsCount: [3, 30], perCat: [3, 30], wikiCount: [1, 15], quakeMin: [1, 7], notifMax: [0, 30], aiMax: [3, 200] };
      const lim = LIM[k] || [1, 15];
      const cur = c[k] == null ? ({ notifMax: 5, perCat: 10, quakeMin: 3, aiMax: 15 }[k] || 5) : c[k];
      const v = Math.max(lim[0], Math.min(lim[1], cur + +b.dataset.d));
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
    // ---- 第2版 ----
    if (t.closest('[data-savemkey]')) {
      const v = el.querySelector('[data-mkey]').value.trim();
      if (!v) { App.toast('請先貼上環境部 API Key'); return; }
      App.toast(Native.setSecret('moenv', v) ? '環境部金鑰存好了，下次大整理會顯示空氣品質' : '存不起來');
      draw();
      return;
    }
    if (t.closest('[data-delmkey]')) { Native.setSecret('moenv', ''); App.toast('環境部金鑰刪掉了'); draw(); return; }
    if (t.closest('[data-savelocal]')) {
      const v = (el.querySelector('[data-local]').value || '').trim().replace(/[縣市]$/, '');
      if (!v) { App.toast('請填縣市'); return; }
      App.saveCfg({ localName: v });
      App.toast(`在地書改成「${v}」`);
      draw();
      return;
    }
    if (t.closest('[data-savetown]')) {
      const v = (el.querySelector('[data-towncode]').value || '').trim();
      if (!/^\d{7}$/.test(v)) { App.toast('代碼是 7 位數字，例如臺南市東區 6703200'); return; }
      App.saveCfg({ town: v, townName: (App.cfg().townName || '臺南市').slice(0, 3) + '（代碼 ' + v + '）' });
      App.toast('天氣改用代碼 ' + v);
      draw();
      return;
    }
    if (t.closest('[data-exportfav]')) { const r = await Native.exportFavs(); if (r && r !== 'cancel') App.toast(r); return; }
    if (t.closest('[data-importfav]')) { const r = await Native.importFavs(); if (r && r !== 'cancel') { App.toast(r); App.draw(); } return; }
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
    if (e.target.matches('[data-time]')) { App.saveCfg({ time: e.target.value || '06:00' }); App.toast('明天 ' + (e.target.value || '06:00') + ' 前後會抓好'); }
    if (e.target.matches('[data-model]')) App.saveCfg({ model: e.target.value });
    if (e.target.matches('[data-qt]')) App.saveCfg({ [e.target.dataset.qt]: e.target.value || (e.target.dataset.qt === 'quietFrom' ? '23:00' : '07:00') });
    if (e.target.matches('[data-aqisite]')) App.saveCfg({ aqiSite: e.target.value });
    if (e.target.matches('[data-county]')) {
      const towns = Native.towns(), list = towns[e.target.value] || [];
      if (list.length) { App.saveCfg({ town: list[0][1], townName: e.target.value + list[0][0] }); draw(); }
    }
    if (e.target.matches('[data-town]')) {
      const county = (App.cfg().townName || '臺南市').slice(0, 3);
      const hit = (Native.towns()[county] || []).find(x => x[1] === e.target.value);
      App.saveCfg({ town: e.target.value, townName: county + (hit ? hit[0] : '') });
      draw();
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !el || !el.contains(e.target)) return;
    const k = e.target.dataset && e.target.dataset.in;
    if (k) addTag(k);
  });

  return { draw };
})();
