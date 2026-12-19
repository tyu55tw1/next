'use strict';
/* ====================== 提醒（該出門、下一班、台鐵誤點） ====================== */
const Rem = {
  list() { return Native.getReminders(); },
  save(l) { Native.setReminders(l); },
  add(r) { const l = Rem.list().filter(x => !(x.once && x.once.to < Date.now())); l.push(r); Rem.save(l); },
  ready() {
    if (isDemo()) { toast('示範模式不能設提醒，填好金鑰就可以'); return false; }
    if (!Native.notifyOk()) { Native.askNotify(); toast('要先允許通知，提醒才跳得出來'); return false; }
    return true;
  },
  desc(r) {
    const when = r.once ? `今天 ${hm(new Date(r.once.from))}–${hm(new Date(r.once.to))}` : `${(r.days && r.days.length && r.days.length < 7) ? '星期' + r.days.map(d => WEEK[d % 7]).join('、') : '每天'} ${r.start}–${r.end}`;
    return r.kind === 'tra' ? `${when} · 晚 ${r.threshold || 5} 分以上通知` : `${when}${r.last ? ' · 只盯末班車' : ''} · 走路 ${r.walk} 分`;
  }
};
UI.on('leaveRem', id => {
  const x = Home.saved().find(s => s.id === id);
  if (!x || !Rem.ready()) return;
  const v = Home.view(x);
  let m = v.live && v.sec != null ? v.sec / 60 : (v.sn && v.sn.min) || 30;
  if (m < x.walk && v.second != null) m = v.second / 60;
  const now = Date.now();
  Rem.add({ id: 'once_' + uid(), kind: 'bus', on: true, once: { from: now, to: now + Math.round(m + 20) * 60000 }, city: x.city, stopUID: x.stop, stopName: x.stopName, routeUID: x.route, routeName: x.routeName, dir: x.dir, walk: x.walk, lead: 1 });
  toast(`好，快到時叫你出門（走路 ${x.walk} 分）`);
});
function traOnce(no, dep, sid, sname, type) {
  if (!Rem.ready()) return;
  const d = new Date();
  const depMs = new Date(`${ymd(d)}T${dep}:00`).getTime();
  Rem.add({ id: 'once_' + uid(), kind: 'tra', on: true, once: { from: Math.min(Date.now(), depMs - 40 * 60000), to: depMs + 15 * 60000 }, trainNo: no, trainType: type, stationId: sid, stationName: sname, depart: dep, threshold: Cfg.get().threshold });
  toast(`好，${no} 次晚 ${Cfg.get().threshold} 分以上會通知你`);
}
UI.on('traRemOne', a => { const [no, dep, sid, sname, type] = a.split('|'); traOnce(no, dep, sid, sname, type); TrainTab.render(); });
UI.on('traRem', a => {
  const [id, no] = a.split('|');
  const x = Home.saved().find(s => s.id === id);
  const v = x && Home.railView(x);
  if (!v || !v.t) return;
  traOnce(no, v.t[2], x.o.id, x.o.name, v.t[1]);
});

function openReminders() {
  const pg = {
    title: '提醒',
    render() { pg.draw(); },
    draw() {
      const l = Rem.list();
      const st = Native.reminderStates();
      let h = '';
      if (!Native.notifyOk()) h += `<div class="status warn">${ic('bell')}<div style="flex:1"><b>通知還沒打開</b><small>不打開就收不到提醒</small></div><button class="btn sm main" data-act="askNotify">打開</button></div>`;
      if (!Native.batteryOk()) h += `<div class="status warn">${ic('shield')}<div style="flex:1"><b>建議把電池設成「不限制」</b><small>手機省電時，提醒可能晚幾分鐘</small></div><button class="btn sm ghost" data-act="openBattery">設定</button></div>`;
      h += `<p class="if" style="margin-top:0">提醒時段開始前約 15 分鐘，手機會叫醒 App 開始盯車；時段結束就停。不用精準鬧鐘，所以時段開始可能晚一兩分鐘，請把時段設早一點。</p>`;
      h += igroup('', l.length ? l.map(r => {
        const s = st[r.id] || {};
        const title = r.kind === 'tra' ? `台鐵 ${r.trainType || ''} ${r.trainNo} 次（${r.stationName}）` : `${r.last ? '末班車 ' : ''}${r.routeName} · ${r.stopName}`;
        return `<div class="ir"><span class="ii c-${r.kind === 'tra' ? 'indigo' : r.last ? 'red' : 'teal'}">${ic(r.kind === 'tra' ? 'train' : 'bus')}</span><span class="it"><b>${esc(title)}</b><small>${esc(Rem.desc(r))}${s.done ? ' · 這次已處理' : ''}</small></span>
          ${iswitch(r.on !== false, 'remOn', r.id, '開關這個提醒')}<button class="iconbtn" data-act="remDel" data-arg="${esc(r.id)}" aria-label="刪除">${ic('trash')}</button></div>`;
      }).join('') : '<div class="ir"><span class="it"><b class="mute">還沒有提醒</b></span></div>');
      h += igroup('新增提醒',
        irow({ icon: 'plus', color: 'teal', title: '每天的該出門提醒', act: 'remNewBus' }) +
        irow({ icon: 'plus', color: 'red', title: '末班車提醒', act: 'remNewLast' }) +
        irow({ icon: 'plus', color: 'indigo', title: '每天的台鐵誤點提醒', act: 'remNewTra' }));
      pg.body.innerHTML = h;
      fillIcons(pg.body);
    },
    show() { pg.draw(); }
  };
  UI.push(pg, { deep: true });
  UI.acts.remOn = id => { const l = Rem.list(); const r = l.find(x => x.id === id); if (r) r.on = r.on === false; Rem.save(l); pg.draw(); };
  UI.acts.remDel = id => { Rem.save(Rem.list().filter(x => x.id !== id)); pg.draw(); };
  UI.acts.remNewBus = () => remEditor('bus', () => pg.draw());
  UI.acts.remNewTra = () => remEditor('tra', () => pg.draw());
  UI.acts.remNewLast = () => remEditor('last', () => pg.draw());
}
UI.on('askNotify', () => Native.askNotify());
UI.on('openBattery', () => Native.openBattery());

function remEditor(kind, done) {
  const lastMode = kind === 'last';
  if (lastMode) kind = 'bus';
  const saved = Home.saved().filter(s => s.t === (kind === 'bus' ? 'bus' : 'tra'));
  if (!saved.length) { toast(kind === 'bus' ? '先把站牌加到常用' : '先把台鐵起訖站加到常用（火車 → ☆）'); return; }
  const days = [1, 2, 3, 4, 5];
  const daysHtml = () => [1, 2, 3, 4, 5, 6, 7].map(d => `<button class="${days.includes(d) ? 'on' : ''}" data-act="remDay" data-arg="${d}">${WEEK[d % 7]}</button>`).join('');
  const lastWin = i => {
    const x = saved[i], t = x && schedLast(x.city, x.route, x.dir, x.stop);
    return t == null ? { a: '21:30', b: '23:30', t: null } : { a: fmtMin(t - 60), b: fmtMin(Math.min(t + 20, 1439)), t: fmtMin(t) };
  };
  const lw = lastMode ? lastWin(0) : null;
  const lastHint = w => w.t ? `時刻表上末班車大約 ${w.t} 到這站，時段先幫你設在前後` : '這條路線沒有時刻表，請設成末班車大概會來的時段';
  UI.sheet(`<h2>${lastMode ? '末班車提醒' : kind === 'bus' ? '每天的該出門提醒' : '每天的台鐵誤點提醒'}</h2>
    ${lastMode ? '<p class="small mute">只在交通部說來的是「末班車」時叫你出門；末班車已經過了也會通知你。</p>' : ''}
    <div class="field"><label>${kind === 'bus' ? '站牌和路線' : '起訖站'}</label><select id="reS">${saved.map((s, i) => `<option value="${i}">${esc(kind === 'bus' ? `${s.routeName} · ${s.stopName}（往${s.dest}）` : `${s.o.name} → ${s.d.name}`)}</option>`).join('')}</select></div>
    ${kind === 'tra' ? '<div class="field"><label>車次</label><input id="reNo" inputmode="numeric" placeholder="例如 3278"><div class="hint">時刻表會自動帶出發車時間</div></div>' : ''}
    <div class="field"><label>哪幾天</label><div class="days" id="reDays">${daysHtml()}</div></div>
    ${kind === 'bus' ? `<div class="field"><label>提醒時段</label><div class="fieldrow"><input id="reA" type="time" value="${lw ? lw.a : '07:00'}"><span>到</span><input id="reB" type="time" value="${lw ? lw.b : '07:40'}"></div>${lw ? `<div class="hint" id="reH">${lastHint(lw)}</div>` : ''}</div>
    <div class="field"><label>走到站牌要幾分鐘</label><input id="reW" type="number" min="0" max="60" value="${saved[0].walk || 5}"></div>` : `<div class="field"><label>晚幾分以上通知</label><input id="reT" type="number" min="1" max="60" value="${Cfg.get().threshold}"></div>`}
    <div class="acts"><button class="btn ghost" data-act="close">取消</button><button class="btn main" data-act="remSave">儲存</button></div>`, s => {
    if (lastMode) $('#reS', s).addEventListener('change', e => { const w = lastWin(+e.target.value); $('#reA', s).value = w.a; $('#reB', s).value = w.b; $('#reH', s).textContent = lastHint(w); });
    UI.acts.remDay = a => { const d = +a; const i = days.indexOf(d); if (i >= 0) days.splice(i, 1); else days.push(d); $('#reDays', s).innerHTML = daysHtml(); };
    UI.acts.remSave = async () => {
      if (!Rem.ready()) return;
      const x = saved[+$('#reS', s).value];
      if (!days.length) { toast('至少選一天'); return; }
      if (kind === 'bus') {
        const w = clamp(+$('#reW', s).value || 0, 0, 60);
        x.walk = w;
        Home.setSaved(Home.saved().map(y => y.id === x.id ? Object.assign(y, { walk: w }) : y));
        Rem.add({ id: 'r_' + uid(), kind: 'bus', on: true, last: lastMode || undefined, days: days.slice().sort(), start: $('#reA', s).value, end: $('#reB', s).value, city: x.city, stopUID: x.stop, stopName: x.stopName, routeUID: x.route, routeName: x.routeName, dir: x.dir, walk: w, lead: 1 });
      } else {
        const no = $('#reNo', s).value.trim();
        if (!/^\d{1,5}$/.test(no)) { toast('請輸入車次號碼'); return; }
        const od = await Rail.od('tra', x.o.id, x.d.id, ymd());
        const t = od && od.list.find(t => t[0] === no);
        if (!t) { toast(`今天的時刻表裡沒有 ${no} 次（${x.o.name} → ${x.d.name}）`); return; }
        const dep = mod(t[2]);
        Rem.add({ id: 'r_' + uid(), kind: 'tra', on: true, days: days.slice().sort(), start: fmtMin(dep - 40), end: fmtMin(dep + 15), trainNo: no, trainType: t[1], stationId: x.o.id, stationName: x.o.name, depart: t[2], threshold: clamp(+$('#reT', s).value || 5, 1, 60) });
      }
      UI.closeSheet();
      toast('提醒存好了');
      done();
    };
  });
}

/* ====================== 設定 ====================== */
function openSettings() {
  const pg = {
    title: '設定',
    render() { pg.draw(); },
    show() { pg.draw(); DL.onChange = () => pg.draw(); },
    hide() { DL.onChange = () => Home.render(); },
    draw() {
      const cfg = Cfg.get();
      const sec = Native.secrets();
      const pl = LS.get('places', {});
      const files = Native.listData();
      const age = n => { const f = files.find(x => x.name === n); if (!f) return '還沒下載'; const d = (Date.now() - f.mtime) / 86400000; return d < 1 ? '今天更新' : `${Math.floor(d)} 天前更新`; };
      const b = Native.budget();
      let h = '';
      if (isDemo()) h += `<div class="status warn">${ic('spark')}<div style="flex:1"><b>現在是示範模式</b><small>畫面上的資料都是假的</small></div>${NB ? '<button class="btn sm ghost" data-act="demoOff">關掉</button>' : ''}</div>`;
      const nofill = '<span class="mute">沒填</span>';
      h += igroup('金鑰',
        irow({ icon: 'key', color: 'blue', title: 'TDX Client ID', value: sec.tdx_id ? esc(sec.tdx_id) : nofill, chev: false }) +
        irow({ icon: 'key', color: 'blue', title: 'TDX Client Secret', value: sec.tdx_secret ? esc(sec.tdx_secret) : nofill, chev: false }) +
        irow({ icon: 'spark', color: 'purple', title: 'Gemini API Key', sub: '問 AI 用', value: sec.gemini ? esc(sec.gemini) : nofill, chev: false }) +
        irow({ icon: 'cloud', color: 'teal', title: '氣象署金鑰', sub: '自動判斷下雨用', value: sec.cwa ? esc(sec.cwa) : nofill, chev: false }) +
        irow({ title: '<span class="ilink">填寫或修改金鑰</span>', act: 'editKeys', cls: 'act' }), '只存在這支手機，有加密。') +
        igroup('', irow({ icon: 'doc', color: 'teal', title: '申請 TDX 金鑰', act: 'openUrl', arg: 'https://tdx.transportdata.tw/register' }) +
          irow({ icon: 'doc', color: 'purple', title: '申請 Gemini 金鑰', act: 'openUrl', arg: 'https://aistudio.google.com/apikey' }) +
          irow({ icon: 'doc', color: 'teal', title: '申請氣象署金鑰', act: 'openUrl', arg: 'https://opendata.cwa.gov.tw/index' }), '還沒有金鑰的話，都可以免費申請。');
      h += igroup('下雨',
        irow({ icon: 'cloud', color: 'blue', title: '規劃路線前自動判斷下雨', sub: RainAuto.status(), value: iswitch(RainAuto.on(), 'rainAuto', '', '自動判斷下雨'), chev: false }),
        '用起點附近的氣象署雨量站，有在下雨就自動少走路。');
      h += igroup('我的地點',
        irow({ icon: 'home', color: 'orange', title: '家', value: pl.home ? esc(pl.home.name) : '設定', act: 'setPlace', arg: 'home' }) +
        irow({ icon: 'school', color: 'indigo', title: '公司／學校', value: pl.school ? esc(pl.school.name) : '設定', act: 'setPlace', arg: 'school' }) +
        irow({ icon: 'walk', color: 'green', title: '走到站牌預設幾分鐘', value: `<input id="cWalk" class="iinput" type="number" min="0" max="60" value="${cfg.walk}">`, chev: false }));
      h += igroup('縣市', `<div class="chips">${CITIES.map(([c, n]) => `<button class="chip${cfg.cities.includes(c) ? ' on' : ''}" data-act="city" data-arg="${c}">${n}</button>`).join('')}</div>`, '公車資料要下載哪些縣市。', 'pad');
      h += igroup('時刻表和站牌',
        cfg.cities.map(c => irow({ icon: 'bus', color: 'teal', title: `${esc(cityName(c))}公車`, value: age(`bus_${c}.json`), chev: false })).join('') +
        irow({ icon: 'train', color: 'indigo', title: '台鐵、高鐵車站', value: age('tra_stations.json'), chev: false }) +
        irow({ icon: 'clock', color: 'gray', title: '今天的台鐵時刻表', value: files.some(f => f.name === `tra_day_${ymd()}.json`) ? '已存在手機' : '打開火車頁會自動下載', chev: false }) +
        (DL.running ? `<div class="ir col"><div class="prog"><div style="width:${Math.round(DL.done / Math.max(1, DL.total) * 100)}%"></div></div><small class="mute">${esc(DL.label)}（一分鐘最多查 5 次，約需 ${Math.ceil((DL.total - DL.done) / 4)} 分鐘）</small></div>` : (DL.label ? `<div class="ir col"><small class="mute">${esc(DL.label)}</small></div>` : '')) +
        irow({ icon: 'refresh', color: 'gray', title: '每 3 天自動更新', value: iswitch(cfg.autoUpdate, 'autoUp', '', '每 3 天自動更新'), chev: false }) +
        (DL.running ? irow({ title: '<span class="ilink dim">下載中…</span>', chev: false, cls: 'act' }) : irow({ title: '<span class="ilink">全部下載／更新</span>', act: 'dlAll', cls: 'act' })),
        '先下載，打開 App 時先用時刻表，即時資料到了再換。');
      h += igroup('提醒',
        irow({ icon: 'bell', color: 'red', title: '該出門、台鐵誤點提醒', sub: `${Rem.list().length} 個 · 通知${Native.notifyOk() ? '已打開' : '還沒打開'} · 電池${Native.batteryOk() ? '不限制' : '有限制'}`, act: 'reminders' }) +
        irow({ icon: 'train', color: 'orange', title: '台鐵晚幾分以上通知', value: `<input id="cTh" class="iinput" type="number" min="1" max="60" value="${cfg.threshold}">`, chev: false }));
      h += igroup('外觀', `<div class="seg">${[['auto', '跟著手機'], ['light', '淺色'], ['dark', '深色']].map(([k, n]) => `<button class="${cfg.theme === k ? 'on' : ''}" data-act="theme" data-arg="${k}">${n}</button>`).join('')}</div>`, '', 'pad');
      h += igroup('字體大小', '<div data-textsize></div>', '四個 App 各自記住。', 'pad');
      h += igroup('回報問題', irow({ icon: 'upload', color: 'gray', title: '一鍵複製原始資料', sub: '版本、這一頁、最近幾次交通部給的原始資料，複製後直接貼給我', act: 'report' }));
      h += igroup('備份',
        irow({ icon: 'upload', color: 'blue', title: '匯出備份', act: 'bkOut' }) +
        irow({ icon: 'download', color: 'blue', title: '匯入備份', act: 'bkIn' }), '常用站牌、地點、提醒、設定（不含金鑰）。');
      h += igroup('其他',
        irow({ icon: 'spark', color: 'purple', title: '問 AI 用的模型', value: `<select id="cModel" class="iselect">${AI_MODELS.map(m => `<option value="${m}"${m === (AI_MODELS.includes(cfg.model) ? cfg.model : AI_MODELS[0]) ? ' selected' : ''}>${esc(AI_MODEL_NAMES[m] || m)}</option>`).join('')}</select>`, chev: false }) +
        irow({ icon: 'gauge', color: 'teal', title: 'TDX 這一分鐘用了', value: `${b.used || 0} / ${b.limit || 5} 次${b.wait ? `，要等 ${b.wait} 秒` : ''}`, chev: false }) +
        irow({ icon: 'gauge', color: 'indigo', title: '台鐵開放資料（24 小時）', value: (() => { const o = Native.openQuota()['ods.railway.gov.tw'] || {}; return `${o.used || 0} / ${o.limit || 40} 次`; })(), chev: false }) +
        (NB ? irow({ icon: 'spark', color: 'orange', title: '示範模式', value: iswitch(isDemo(), isDemo() ? 'demoOff' : 'demoOn', '', '示範模式'), chev: false }) : '') +
        irow({ icon: 'info', color: 'gray', title: '版本', value: `公車新版 ${esc(NB ? NB.ver() : 'web')}`, chev: false }) + (window.webUpdHTML ? webUpdHTML() : '') +
        irow({ icon: 'doc', color: 'gray', title: '資料來源', sub: '交通部 TDX 運輸資料流通服務、臺鐵開放資料平台、中央氣象署開放資料、OpenStreetMap', chev: false }));
      pg.body.innerHTML = h;
      fillIcons(pg.body);
      const w = $('#cWalk', pg.body); if (w) w.addEventListener('change', () => Cfg.set({ walk: clamp(+w.value || 0, 0, 60) }));
      const t = $('#cTh', pg.body); if (t) t.addEventListener('change', () => Cfg.set({ threshold: clamp(+t.value || 5, 1, 60) }));
      const m = $('#cModel', pg.body); if (m) m.addEventListener('change', () => Cfg.set({ model: m.value }));
    }
  };
  UI.push(pg);
  UI.acts.city = c => { const cfg = Cfg.get(); const l = cfg.cities.includes(c) ? cfg.cities.filter(x => x !== c) : cfg.cities.concat(c); Cfg.set({ cities: l }); pg.draw(); };
  UI.acts.autoUp = () => { Cfg.set({ autoUpdate: !Cfg.get().autoUpdate }); pg.draw(); };
  UI.acts.theme = a => { Cfg.set({ theme: a }); UI.theme(); pg.draw(); };
  UI.acts.setPlace = which => pickPlace(which === 'home' ? '家在哪？' : '公司／學校在哪？', p => {
    const pl = LS.get('places', {});
    pl[which] = { name: p.name === '目前位置' ? (which === 'home' ? '家' : '學校') + '（目前位置）' : p.name, lat: p.lat, lon: p.lon };
    LS.set('places', pl);
    pg.draw();
  });
}
UI.on('settings', () => openSettings());
UI.on('reminders', () => openReminders());
UI.on('openUrl', a => { if (/^https:\/\/(tdx\.transportdata\.tw|aistudio\.google\.com|opendata\.cwa\.gov\.tw)\//.test(a) || /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&/.test(a)) Native.open(a); });
UI.on('editKeys', async () => {
  const has = Native.hasTdx() || Native.hasGemini();
  if (has) { const r = await Native.auth('修改金鑰'); if (r.status !== 200) { toast('沒有通過驗證'); return; } }
  UI.sheet(`<h2>金鑰</h2><p class="small mute">留空就是不改；要刪掉請按「清除」。金鑰只存在這支手機，用 Android 的安全晶片加密，不會出現在備份裡。</p>
    <div class="field"><label>TDX Client ID</label><input id="kId" autocomplete="off" spellcheck="false"></div>
    <div class="field"><label>TDX Client Secret</label><input id="kSec" type="password" autocomplete="off"></div>
    <div class="field"><label>Gemini API Key</label><input id="kGem" type="password" autocomplete="off"><div class="hint">只有「問 AI」會用到</div></div>
    <div class="field"><label>氣象署金鑰（授權碼）</label><input id="kCwa" type="password" autocomplete="off"><div class="hint">只有「自動判斷下雨」會用到</div></div>
    <div class="acts"><button class="btn ghost" data-act="keyClear">清除全部</button><button class="btn main" data-act="keySave">儲存</button></div>`);
});
UI.on('keySave', () => {
  const v = id => ($('#' + id) || {}).value || '';
  if (v('kId').trim()) Native.setSecret('tdx_id', v('kId').trim());
  if (v('kSec').trim()) Native.setSecret('tdx_secret', v('kSec').trim());
  if (v('kGem').trim()) Native.setSecret('gemini', v('kGem').trim());
  if (v('kCwa').trim()) Native.setSecret('cwa', v('kCwa').trim());
  UI.closeSheet();
  toast('存好了');
  const t = UI.top(); if (t && t.draw) t.draw();
  Home.render();
  if (Native.hasTdx() && !Store.hasBus()) DL.all();
});
UI.on('keyClear', () => {
  for (const n of ['tdx_id', 'tdx_secret', 'gemini', 'cwa']) Native.setSecret(n, '');
  UI.closeSheet();
  toast('金鑰都清掉了');
  const t = UI.top(); if (t && t.draw) t.draw();
});
UI.on('dlAll', async () => {
  if (!isDemo() && !Native.hasTdx()) { toast('要先填 TDX 金鑰'); return; }
  toast('開始下載，一分鐘最多查 5 次，要等一下');
  DL.onChange = DL.onChange || (() => Home.render());
  await DL.all();
  Home.render();
});
UI.on('demoOn', async () => { LS.set('demo', true); await startDemo(); });
UI.on('demoOff', async () => { LS.set('demo', false); location.reload(); });

/* 備份：常用站牌、地點、提醒、設定（不含金鑰） */
UI.on('bkOut', async () => {
  const data = { app: 'busnext', v: 1, at: new Date().toISOString(), saved: Home.saved(), places: LS.get('places', {}), cfg: Cfg.get(), reminders: Rem.list().filter(r => !r.once), recentRoutes: LS.get('recentRoutes', []), od_tra: LS.get('od_tra', null), od_thsr: LS.get('od_thsr', null), odFav: LS.get('odFav', []), rainMode: LS.get('rainMode', false) };
  const ok = await Native.exportBackup(JSON.stringify(data, null, 1));
  toast(ok ? '備份存好了' : '沒有存');
});
UI.on('bkIn', async () => {
  const t = await Native.importBackup();
  if (!t) return;
  let d = null;
  try { d = JSON.parse(t); } catch (e) { }
  if (!d || d.app !== 'busnext' || !Array.isArray(d.saved)) { toast('這不是公車新版的備份檔'); return; }
  const r = await Native.auth('匯入備份會蓋掉現在的常用站牌');
  if (r.status !== 200) return;
  const okItem = s => s && (s.t === 'bus' ? typeof s.stop === 'string' && typeof s.route === 'string' : (s.t === 'tra' || s.t === 'thsr') && s.o && s.d);
  LS.set('saved', d.saved.filter(okItem).slice(0, 100));
  if (Array.isArray(d.odFav)) LS.set('odFav', d.odFav.filter(x => x && x.from && x.to && typeof x.from.name === 'string' && typeof x.to.name === 'string').slice(0, 10));
  if (d.places && typeof d.places === 'object') LS.set('places', { home: d.places.home || null, school: d.places.school || null });
  if (d.cfg && typeof d.cfg === 'object') Cfg.set({ cities: (d.cfg.cities || []).filter(c => CITIES.some(x => x[0] === c)), theme: ['auto', 'light', 'dark'].includes(d.cfg.theme) ? d.cfg.theme : 'auto', walk: clamp(+d.cfg.walk || 5, 0, 60), threshold: clamp(+d.cfg.threshold || 5, 1, 60) });
  if (Array.isArray(d.reminders)) Rem.save(d.reminders.filter(x => x && x.id && (x.kind === 'bus' || x.kind === 'tra')).slice(0, 50));
  if (Array.isArray(d.recentRoutes)) LS.set('recentRoutes', d.recentRoutes.slice(0, 8));
  if (d.od_tra) LS.set('od_tra', d.od_tra);
  if (d.od_thsr) LS.set('od_thsr', d.od_thsr);
  toast('匯入好了');
  UI.theme();
  const top = UI.top(); if (top && top.draw) top.draw();
  Home.render();
});
