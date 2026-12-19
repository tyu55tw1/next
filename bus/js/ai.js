'use strict';
/*
 * 問 AI：Gemini（使用者自己的金鑰）+ 交通部 TDX 的資料。
 * AI 要資料時會叫下面這些工具；工具一樣走同一個排隊，一分鐘最多 5 次。
 */
// 預設 3.8 Flash＋少想一點（thinkingLevel low）：比完整思考快很多，查資料、算時間又比 Flash-Lite 少出錯。
// 用不了（被停用、到上限）才換下一個。
// 工廠改（12/19）：免費版 Flash 常塞車（實測 30～40 秒以上），Lite 不到 1 秒 → 預設改 3.1 Flash-Lite；設定裡還是可以換回 3.8 Flash
const AI_MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'];
const AI_MODEL_NAMES = { 'gemini-3.1-flash-lite': '3.1 Flash-Lite（建議：最快）', 'gemini-3.5-flash-lite': '3.5 Flash-Lite（備用）', 'gemini-3.8-flash': '3.8 Flash（比較準，但常要等很久）' };
(function () { try { if (!LS.get('mLite1219', false)) { if (Cfg.get().model === 'gemini-3.8-flash') Cfg.set({ model: AI_MODELS[0] }); LS.set('mLite1219', true); } } catch (e) { } })();   // 舊預設 3.8 的換成 Lite（只換一次，之後照使用者選的）
const AI_THINK = m => /flash$/.test(m);   // Flash 才設定思考程度；Lite 本來就很少想
const AI_TOOLS = [{
  functionDeclarations: [
    { name: 'my_saved', description: '使用者存的常用站牌、火車起訖站、家和學校的位置', parameters: { type: 'object', properties: {} } },
    { name: 'find_stops', description: '用名稱找公車站牌（手機裡的資料）', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
    { name: 'bus_arrivals', description: '某個公車站牌現在各路線還有幾分到（即時）', parameters: { type: 'object', properties: { stop: { type: 'string', description: '站牌名稱' }, route: { type: 'string', description: '路線名稱，可省略' } }, required: ['stop'] } },
    { name: 'route_status', description: '某條公車路線每一站還有幾分到、公車現在在哪', parameters: { type: 'object', properties: { route: { type: 'string' }, direction: { type: 'integer', description: '0 去程、1 回程' } }, required: ['route'] } },
    { name: 'plan_trip', description: '從 A 到 B 怎麼搭（公車、火車、步行）。from/to 可以寫「目前位置」「家」「公司」、站名或地名。要問「幾點出門」就給 depart（要到的時間往前推）', parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, depart: { type: 'string', description: '出發時間 YYYY-MM-DD HH:MM，省略是現在' }, prefer: { type: 'string', description: 'fast 最快、balance 平衡、cheap 最省錢' }, modes: { type: 'array', items: { type: 'string' }, description: '可搭的：thsr 高鐵、tra 台鐵、bus 公車、metro 捷運；省略是全部' } }, required: ['from', 'to'] } },
    { name: 'remember', description: '使用者要你記住的習慣或偏好（例如不喜歡轉車）。之後回答都要照著做', parameters: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] } },
    { name: 'forget', description: '把之前記住的某一件事拿掉', parameters: { type: 'object', properties: { note: { type: 'string', description: '要拿掉的那件事（大概的文字就好）' } }, required: ['note'] } },
    { name: 'tra_trains', description: '台鐵兩站之間的班次（含誤點）', parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD，省略是今天' } }, required: ['from', 'to'] } },
    { name: 'train_status', description: '台鐵某一車次現在到哪、誤點幾分', parameters: { type: 'object', properties: { train_no: { type: 'string' } }, required: ['train_no'] } }
  ]
}];

const AI = {
  history: LS.get('aiHist', []),
  noThink: {},
  save() { LS.set('aiHist', AI.history.slice(-30)); },
  clear() { AI.history = []; AI.save(); },
  notes() { return LS.get('aiNotes', []); },
  system() {
    const now = new Date();
    const pl = LS.get('places', {});
    return `你是台灣的大眾運輸小幫手，住在 App「公車新版」裡。用繁體中文、口語、簡短回答（3 到 6 句），先講結論。
現在時間：${ymd(now)}（星期${WEEK[now.getDay()]}）${hm(now)}。使用者常用的縣市：${Cfg.get().cities.map(cityName).join('、')}。
${pl.home ? '家在 ' + pl.home.name + '。' : ''}${pl.school ? '公司（或學校）在 ' + pl.school.name + '。' : ''}
要知道到站時間、班次、怎麼搭，一定先用工具查，不要自己編。工具查不到就照實說。
TDX 一分鐘只能查 5 次，能用一次查到的就不要分好幾次。
${AI.notes().length ? '使用者要你記住的事：\n' + AI.notes().map(n => '- ' + n).join('\n') : ''}`;
  },
  async ask(text, onStep) {
    AI.history.push({ role: 'user', parts: [{ text }] });
    const cfg = Cfg.get();
    const first = AI_MODELS.includes(cfg.model) ? cfg.model : AI_MODELS[0];   // 舊版存的模型不在清單上就換成預設
    const models = [first, ...AI_MODELS.filter(m => m !== first)];
    for (let round = 0; round < 6; round++) {
      const body = { systemInstruction: { parts: [{ text: AI.system() }] }, contents: AI.history.slice(-24), tools: AI_TOOLS, generationConfig: { temperature: 0.3 } };
      let res = null, lastErr = '';
      for (const m of models) {
        let r;
        if (AI_THINK(m) && !AI.noThink[m]) {
          r = await Native.gemini(m, { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel: 'low' } } });
          if (r.status === 400) { AI.noThink[m] = true; r = await Native.gemini(m, body); }   // 不支援這個設定就不設
        } else r = await Native.gemini(m, body);
        if (r.status === 200) { try { res = JSON.parse(r.text); } catch (e) { } if (res) break; }
        if (r.status === -1) { AI.history.pop(); return { err: '還沒填 Gemini 金鑰（設定 → 金鑰）' }; }
        lastErr = r.status === 429 ? 'Gemini 用量到上限了，等一下再問' : r.status === 0 ? '連不上網路' : r.status === 400 || r.status === 403 ? 'Gemini 金鑰可能不對' : `Gemini 回應錯誤（${r.status}）`;
        if (r.status !== 404 && r.status !== 429 && r.status !== 503 && r.status !== 500) break;
      }
      if (!res) { AI.history.pop(); return { err: lastErr || '問不到' }; }
      const c = ((res.candidates || [])[0] || {}).content;
      if (!c || !c.parts) { AI.history.pop(); return { err: '這題 AI 沒有回答，換個問法試試' }; }
      AI.history.push({ role: 'model', parts: c.parts });
      const calls = c.parts.filter(p => p.functionCall);
      if (!calls.length) {
        AI.save();
        return { text: c.parts.map(p => p.text || '').join('').trim() };
      }
      const outs = [];
      for (const p of calls) {
        const { name, args } = p.functionCall;
        if (onStep) onStep(AI.stepText(name, args || {}));
        let result;
        try { result = await AI.run(name, args || {}); } catch (e) { result = { error: String(e && e.message || e) }; }
        outs.push({ functionResponse: { name, response: { result } } });
      }
      AI.history.push({ role: 'user', parts: outs });
    }
    AI.save();
    return { err: '查太多次了，請把問題問得更具體一點' };
  },
  stepText(n, a) {
    return { my_saved: '看你存的站牌', find_stops: `找站牌「${a.name || ''}」`, bus_arrivals: `查 ${a.stop || ''} 的到站時間`, route_status: `查 ${a.route || ''} 現在到哪`,
      plan_trip: `規劃 ${a.from || ''} → ${a.to || ''}`, tra_trains: `查台鐵 ${a.from || ''} → ${a.to || ''}`, train_status: `查 ${a.train_no || ''} 次`, remember: '記下來', forget: '拿掉記住的事' }[n] || '查資料';
  },
  stopsByName(name) {
    const out = [];
    for (const [c, b] of Object.entries(Store.bus)) for (const s of b.stops) if (s[1] === name || s[1].includes(name)) out.push({ city: c, uid: s[0], name: s[1], lat: s[2], lon: s[3] });
    const exact = out.filter(s => s.name === name);
    return exact.length ? exact : out.slice(0, 12);
  },
  async place(text) {
    const t = String(text || '').trim();
    const pl = LS.get('places', {});
    if (/目前|現在|這裡|我在/.test(t)) { const p = await Geo.here(); return { name: '目前位置', lat: p.lat, lon: p.lon }; }
    if (/^家/.test(t) && pl.home) return pl.home;
    if (/學校|公司/.test(t) && pl.school) return pl.school;
    const fav = LS.get('favPlaces', []).find(p => p.name.includes(t) || t.includes(p.name));
    if (fav) return fav;
    const s = AI.stopsByName(t)[0];
    if (s) return { name: s.name, lat: s.lat, lon: s.lon };
    for (const kind of ['tra', 'thsr']) { const st = Rail.stations(kind).find(x => x[1] === t.replace(/(火車站|車站|站)$/, '')); if (st) return { name: st[1], lat: st[2], lon: st[3] }; }
    const g = await Geo.geocode(t);
    return g[0] || null;
  },
  async run(name, a) {
    if (name === 'remember') { const l = AI.notes().filter(n => n !== a.note); l.push(String(a.note || '').slice(0, 100)); LS.set('aiNotes', l.slice(-20)); return { ok: true, saved: a.note }; }
    if (name === 'forget') { const l = AI.notes(); const k = String(a.note || ''); const left = l.filter(n => !(n.includes(k) || k.includes(n))); LS.set('aiNotes', left); return { ok: true, removed: l.length - left.length }; }
    if (name === 'my_saved') return { saved: Home.saved(), places: LS.get('places', {}), favorite_places: LS.get('favPlaces', []).map(p => p.name) };
    if (name === 'find_stops') return AI.stopsByName(a.name).slice(0, 10).map(s => ({ name: s.name, city: cityName(s.city), routes: ((Store.stopRoutes[s.city] || new Map()).get(s.uid) || []).map(x => Store.route(s.city, x[0]).n) }));
    if (name === 'bus_arrivals') {
      const ss = AI.stopsByName(a.stop);
      if (!ss.length) return { error: '找不到這個站牌（可能還沒下載這個縣市的資料）' };
      const city = ss[0].city;
      const r = await Bus.atStops(city, ss.filter(s => s.city === city).map(s => s.uid));
      if (!r.ok && !r.items.length) return { error: Live.errText(r.r) };
      return r.items.filter(it => !a.route || zh(it.RouteName) === a.route).map(it => {
        const e = Bus.read(it);
        const ro = Store.route(city, it.RouteUID) || {};
        return { route: zh(it.RouteName), toward: Store.toward(city, it.RouteUID, it.Direction || 0, it.StopUID), minutes: e.sec == null ? null : Math.round(e.sec / 60), next_minutes: e.second == null ? null : Math.round(e.second / 60), status: STOP_STATUS[e.status] || '正常' };
      });
    }
    if (name === 'route_status') {
      const found = Geo.search(a.route).routes.find(r => r.n === a.route) || Geo.search(a.route).routes[0];
      if (!found) return { error: '找不到這條路線' };
      const dir = a.direction ? 1 : 0;
      const r = await Bus.route(found.city, found.uid, found.n);
      if (!r.r.ok && !r.items.length) return { error: Live.errText(r.r) };
      const stops = Store.routeStops(found.city, found.uid, dir);
      const m = new Map(r.items.filter(i => (i.Direction || 0) === dir).map(i => [i.StopUID, Bus.read(i)]));
      return { route: found.n, toward: Store.toward(found.city, found.uid, dir), stops: stops.map(s => ({ stop: s[1], minutes: m.get(s[0]) && m.get(s[0]).sec != null ? Math.round(m.get(s[0]).sec / 60) : null })) };
    }
    if (name === 'plan_trip') {
      const f = await AI.place(a.from), t = await AI.place(a.to);
      if (!f || !t) return { error: '找不到起點或終點的位置' };
      let dep = null;
      if (a.depart) { const m = String(a.depart).match(/(\d{4}-\d{2}-\d{2})?\s*(\d{1,2}):(\d{2})/); if (m) dep = new Date(`${m[1] || ymd()}T${m[2].padStart(2, '0')}:${m[3]}:00`); }
      const r = await Plan.maas(f, t, a.prefer || RouteTab.pref, { modes: Array.isArray(a.modes) ? a.modes : RouteTab.modes, depart: dep });
      if (r.list && r.list.length) return r.list.slice(0, 3).map(p => ({ minutes: p.min, price: p.price, legs: p.legs.map(l => `${l.mode === 'walk' ? '走路' : l.name} ${l.from}→${l.to} ${l.min}分`) }));
      const d = Plan.direct(f, t);
      return d.length ? d.map(x => ({ minutes: x.min, legs: [`走到 ${x.a.name}`, `搭 ${x.name} ${x.n} 站到 ${x.b.name}`, `走到終點`] })) : { error: '查不到怎麼搭' };
    }
    if (name === 'tra_trains') {
      const st = Rail.stations('tra');
      const find = n => st.find(s => s[1] === String(n).replace(/(火車站|車站|站)$/, '').replace('台', '臺')) || st.find(s => s[1].includes(String(n).replace(/(火車站|車站|站)$/, '')));
      const o = find(a.from), d = find(a.to);
      if (!o || !d) return { error: '找不到車站' };
      const date = a.date || ymd();
      const od = await Rail.od('tra', o[0], d[0], date);
      if (!od) return { error: '查不到時刻表' };
      const b = date === ymd() ? await Rail.board(o[0]) : { map: {} };
      const nm = date === ymd() ? nowMin() - 2 : -1;
      return od.list.filter(t => mod(t[2]) >= nm).slice(0, 8).map(t => ({ train: t[0], type: t[1], depart: t[2], arrive: t[3], delay_min: b.map[t[0]] || 0 }));
    }
    if (name === 'train_status') {
      const { r, b } = await Rail.live(a.train_no);
      if (!b) return r.ok ? { info: '這班車現在沒有在跑（可能還沒開或已經到了）' } : { error: Live.errText(r) };
      return { station: zh(b.StationName), state: ['快到', '停在', '剛離開'][b.TrainStationStatus] || '', delay_min: b.DelayTime || 0 };
    }
    return { error: '沒有這個工具' };
  }
};
