'use strict';
/*
 * 示範資料：沒有金鑰時「先看示範」、或在電腦上測試時用。全部是假的，只用來看畫面。
 * 格式照 TDX 的回應（公車 v2、台鐵 v3、高鐵 v2、捷運 v2）。
 */
const MOCK = (() => {
  const P = (lat, lon) => ({ PositionLat: lat, PositionLon: lon });
  const N = s => ({ Zh_tw: s, En: '' });
  // 站名、緯度、經度
  const O3 = [['安順轉運站', 23.0560, 120.1830], ['和順國小', 23.0650, 120.1890], ['北和順', 23.0760, 120.1950], ['沙崙路口', 23.0880, 120.2030],
    ['中崙', 23.1010, 120.2140], ['安定區公所', 23.1210, 120.2310], ['港南里', 23.1330, 120.2550], ['善化轉運站', 23.1320, 120.2970]];
  const O7 = [['新市火車站', 23.0790, 120.2900], ['港口', 23.1000, 120.2600], ['安定區公所', 23.1212, 120.2313], ['安定國中', 23.1240, 120.2270], ['蘇厝', 23.1300, 120.2100], ['西港', 23.1230, 120.2030]];
  const R4 = [['仁德文賢路口', 22.9270, 120.2560], ['二甲', 22.9330, 120.2470], ['仁德區公所', 22.9720, 120.2520], ['大同路口', 22.9800, 120.2150], ['台南轉運站', 22.9960, 120.2120]];
  const B103 = [['仁德文賢路口', 22.9272, 120.2563], ['仁德火車站', 22.9720, 120.2400], ['東門圓環', 22.9870, 120.2150], ['臺南火車站', 22.9970, 120.2120]];
  const ROUTES = [
    { uid: 'TNN_O3', name: '橘3', dep: '安順轉運站', dest: '善化轉運站', stops: O3, freq: 30 },
    { uid: 'TNN_O7', name: '橘7', dep: '新市火車站', dest: '西港', stops: O7 },
    { uid: 'TNN_R4', name: '紅4', dep: '仁德文賢路口', dest: '台南轉運站', stops: R4, last: 21 * 60 + 40, first: 8 * 60 + 22 },
    { uid: 'TNN_103', name: '103', dep: '仁德文賢路口', dest: '臺南火車站', stops: B103, last: 21 * 60 + 50, first: 4 * 60 + 53 }
  ];
  const suid = (r, d, i) => `${r.uid}_S${d}${pad(i)}`;
  function stopsOf(r, d) { const s = d ? r.stops.slice().reverse() : r.stops; return s.map((x, i) => ({ uid: suid(r, d, i), name: x[0], lat: x[1], lon: x[2], seq: i + 1 })); }

  function sor() {
    const out = [];
    for (const r of ROUTES) for (const d of [0, 1]) out.push({
      RouteUID: r.uid, RouteName: N(r.name), SubRouteUID: r.uid + '0', Direction: d,
      Stops: stopsOf(r, d).map(s => ({ StopUID: s.uid, StopName: N(s.name), StopSequence: s.seq, StopPosition: P(s.lat, s.lon) }))
    });
    // 103 的另一條支線（繞一個示範站），看支線切換用
    const b = ROUTES[3], s0 = stopsOf(b, 0);
    const via = [s0[0], { uid: 'TNN_103_V01', name: '示範學校', lat: 22.9500, lon: 120.2480 }, ...s0.slice(1)];
    out.push({ RouteUID: b.uid, RouteName: N(b.name), SubRouteUID: b.uid + '1', SubRouteName: N('103路 仁德文賢路口→臺南火車站(繞示範學校)'), Direction: 0,
      Stops: via.map((s, i) => ({ StopUID: s.uid, StopName: N(s.name), StopSequence: i + 1, StopPosition: P(s.lat, s.lon) })) });
    return out;
  }
  function routes() { return ROUTES.map(r => ({ RouteUID: r.uid, RouteName: N(r.name), DepartureStopNameZh: r.dep, DestinationStopNameZh: r.dest })); }
  function sched() {
    const out = [];
    const all = { Sunday: 1, Monday: 1, Tuesday: 1, Wednesday: 1, Thursday: 1, Friday: 1, Saturday: 1 };
    for (const r of ROUTES) for (const d of [0, 1]) {
      const o = { RouteUID: r.uid, RouteName: N(r.name), SubRouteUID: r.uid + '0', Direction: d };
      if (r.freq) o.Frequencys = [{ StartTime: '05:30', EndTime: '23:00', MinHeadwayMins: r.freq, MaxHeadwayMins: r.freq, ServiceDay: all }];
      else {
        const first = r.first || 6 * 60, last = r.last || 22 * 60 + 30;
        o.Timetables = [];
        for (let t = first; t <= last; t += 25) o.Timetables.push({ TripID: String(t), ServiceDay: all, StopTimes: [{ StopSequence: 1, StopUID: suid(r, d, 0), StopName: N(stopsOf(r, d)[0].name), DepartureTime: fmtMin(t), ArrivalTime: fmtMin(t) }] });
      }
      out.push(o);
    }
    return out;
  }
  // 公車即時：依目前時間算，畫面才會動
  function eta(filter) {
    const m = nowMin();
    const out = [];
    for (const r of ROUTES) for (const d of [0, 1]) {
      const ss = stopsOf(r, d);
      const ended = r.last && (m > r.last + 30 || m < (r.first || 300));
      // 第一班車在第 2 站和第 3 站之間（北和順），下一班還沒發車
      ss.forEach((s, i) => {
        let e1 = ended ? null : Math.round(((i - 2) * 2.3 + 0.4) * 60), e2 = ended ? null : Math.round((i * 2.3 + 12.5) * 60);
        if (r.uid === 'TNN_O7') { e1 = ended ? null : Math.round((i * 3 + 6) * 60); e2 = e1 == null ? null : e1 + 1800; }
        if (r.uid === 'TNN_R4' || r.uid === 'TNN_103') { e1 = ended ? null : Math.round((i * 3 + 9) * 60); e2 = null; }
        const passed = e1 != null && e1 < 0;
        const est = passed ? e2 : e1;
        out.push({
          PlateNumb: passed ? '' : (r.uid === 'TNN_O3' && d === 0 ? 'KKA-707' : 'KKA-' + (r.uid.length * 101 + d)), StopUID: s.uid, StopName: N(s.name), RouteUID: r.uid, RouteName: N(r.name), Direction: d,
          EstimateTime: ended ? undefined : est, StopStatus: ended ? 3 : (est == null ? 1 : 0),
          Estimates: ended ? [] : [{ EstimateTime: est }].concat(passed ? [] : [{ EstimateTime: e2 }]),
          IsLastBus: !ended && e2 == null && est != null,
          NextBusTime: ended ? (r.first ? `2026-12-16T${fmtMin(r.first)}:00+08:00` : undefined) : undefined,
          UpdateTime: new Date().toISOString()
        });
      });
    }
    return out.filter(o => !filter || filter(o));
  }
  function near(uidR) {
    const r = ROUTES.find(x => x.uid === uidR);
    if (!r || r.uid !== 'TNN_O3') return [];
    return [{ PlateNumb: 'KKA-707', RouteUID: r.uid, Direction: 0, StopUID: suid(r, 0, 2), StopSequence: 3, StopName: N(r.stops[2][0]), A2EventType: 1, GPSTime: new Date().toISOString() }];
  }

  // 2.6：公車 GPS 位置（A1 RealTimeByFrequency）。橘3 去程 KKA-707 在第 3、4 站之間慢慢移動，
  // KKA-818 的 GPS 是 5 分鐘前的（畫成灰色）；其他路線每個方向一台
  function pos(uidR) {
    const out = [];
    const now = Date.now();
    const bearing = (a, b) => { const y = Math.sin((b[2] - a[2]) * Math.PI / 180) * Math.cos(b[1] * Math.PI / 180), x = Math.cos(a[1] * Math.PI / 180) * Math.sin(b[1] * Math.PI / 180) - Math.sin(a[1] * Math.PI / 180) * Math.cos(b[1] * Math.PI / 180) * Math.cos((b[2] - a[2]) * Math.PI / 180); return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360; };
    const at = (r, d, i, f, plate, ageMin) => {
      const ss = stopsOf(r, d), a = ss[i], b = ss[Math.min(i + 1, ss.length - 1)];
      const A = [0, a.lat, a.lon], B = [0, b.lat, b.lon];
      out.push({ PlateNumb: plate, RouteUID: r.uid, RouteName: N(r.name), SubRouteUID: r.uid + '0', Direction: d,
        BusPosition: P(+(a.lat + (b.lat - a.lat) * f).toFixed(6), +(a.lon + (b.lon - a.lon) * f).toFixed(6)), Speed: 28, Azimuth: Math.round(bearing(A, B)),
        DutyStatus: 1, BusStatus: 0, GPSTime: new Date(now - ageMin * 60000).toISOString(), UpdateTime: new Date(now).toISOString() });
    };
    for (const r of ROUTES) {
      if (uidR && r.uid !== uidR) continue;
      const f = (now / 1000 % 180) / 180;   // 3 分鐘從一站走到下一站
      if (r.uid === 'TNN_O3') { at(r, 0, 2, f, 'KKA-707', 0.2); at(r, 0, 5, 0.4, 'KKA-818', 5); at(r, 1, 1, f, 'KKA-929', 0.5); }
      else { at(r, 0, 1, f, 'KKB-' + (r.uid.length * 37), 0.3); at(r, 1, 0, 0.6, 'KKC-' + (r.uid.length * 41), 0.8); }
    }
    return out;
  }

  // 台鐵（站號是示範用的）
  const TRA = [['1000', '臺北', 25.0478, 121.5170], ['3300', '臺中', 24.1372, 120.6869], ['4080', '嘉義', 23.4792, 120.4413], ['4120', '新營', 23.3065, 120.3230], ['4140', '隆田', 23.1940, 120.3180],
    ['4160', '善化', 23.1330, 120.3060], ['4170', '南科', 23.1080, 120.3030], ['4180', '新市', 23.0790, 120.2900], ['4200', '永康', 23.0380, 120.2530],
    ['4210', '大橋', 23.0190, 120.2240], ['4220', '臺南', 22.9971, 120.2129], ['4230', '南臺南', 22.9820, 120.2160], ['4250', '仁德', 22.9720, 120.2400], ['4400', '高雄', 22.6390, 120.3020], ['5000', '屏東', 22.6690, 120.4860], ['5050', '潮州', 22.5500, 120.5420],
    ['5040', '竹田', 22.58, 120.53], ['5020', '九曲堂', 22.65, 120.42], ['4440', '鳳山', 22.63, 120.36], ['4420', '科工館', 22.64, 120.32], ['4410', '民族', 22.65, 120.31], ['4340', '新左營', 22.69, 120.31],
    ['4345', '楠梓', 22.73, 120.33], ['4330', '橋頭', 22.76, 120.31], ['4320', '岡山', 22.79, 120.30], ['4310', '路竹', 22.86, 120.26], ['4300', '湖內', 22.90, 120.23], ['4290', '大湖', 22.91, 120.22],
    ['4280', '中洲', 22.93, 120.22], ['4270', '保安', 22.94, 120.23], ['4100', '南靖', 23.41, 120.43]];
  const traName = id => (TRA.find(s => s[0] === id) || [0, id])[1];
  const T3278 = [['潮州', '20:28'], ['竹田', '20:33'], ['屏東', '20:45'], ['九曲堂', '20:55'], ['鳳山', '21:05'], ['科工館', '21:12'], ['高雄', '21:18'], ['民族', '21:22'], ['新左營', '21:28'],
    ['楠梓', '21:34'], ['橋頭', '21:39'], ['岡山', '21:44'], ['路竹', '21:50'], ['湖內', '21:55'], ['大湖', '21:58'], ['中洲', '22:01'], ['保安', '22:04'], ['仁德', '22:06'],
    ['南臺南', '22:08'], ['臺南', '22:15'], ['大橋', '22:20'], ['永康', '22:24'], ['新市', '22:29'], ['南科', '22:33'], ['善化', '22:37'], ['隆田', '22:44'], ['新營', '22:55'], ['南靖', '23:05'], ['嘉義', '23:11']];
  const idOf = name => (TRA.find(s => s[1] === name) || ['9' + name.length])[0];
  const OD = [['3274', '區間', '21:45', '22:07', '屏東', '嘉義'], ['3278', '區間', '22:15', '22:37', '潮州', '嘉義'], ['3282', '區間', '22:52', '23:14', '潮州', '新營'],
    ['158', '自強', '23:01', '23:16', '潮州', '臺北'], ['3286', '區間', '23:30', '23:52', '高雄', '新營']];
  function traOD(o, d) {
    const flip = +o < +d;   // 示範只有南往北的時刻，反方向就換一下時間
    return {
      TrainTimetables: OD.map(t => ({
        TrainInfo: { TrainNo: t[0], TrainTypeName: N(t[1]), StartingStationName: N(t[4]), EndingStationName: N(t[5]) },
        StopTimes: [{ StationID: o, StationName: N(traName(o)), DepartureTime: flip ? fmtMin(mod(t[2]) - 40) : t[2] }, { StationID: d, StationName: N(traName(d)), ArrivalTime: flip ? fmtMin(mod(t[3]) - 40) : t[3] }]
      }))
    };
  }
  function traTrain(no) {
    const list = no === '3278' ? T3278 : T3278.slice(10, 27).map(([n, t]) => [n, fmtMin(mod(t) + 37)]);
    return { TrainTimetables: [{ TrainInfo: { TrainNo: no, TrainTypeName: N(no === '158' ? '自強' : '區間'), StartingStationName: N(list[0][0]), EndingStationName: N(list[list.length - 1][0]) },
      StopTimes: list.map(([n, t], i) => ({ StopSequence: i + 1, StationID: idOf(n), StationName: N(n), ArrivalTime: t, DepartureTime: t })) }] };
  }
  function traLive(no) {
    if (no !== '3278') return { TrainLiveBoards: [] };
    return { TrainLiveBoards: [{ TrainNo: no, StationID: '4230', StationName: N('南臺南'), TrainStationStatus: 2, DelayTime: 4 }] };
  }
  function stationBoard(sta) {
    return { StationLiveBoards: OD.filter(t => mod(t[2]) >= nowMin() - 5).map(t => ({ StationID: sta, StationName: N(traName(sta)), TrainNo: t[0], TrainTypeName: N(t[1]), ScheduleDepartureTime: t[2] + ':00', DelayTime: t[0] === '3278' ? 4 : 0 })) };
  }
  // 整天的台鐵時刻表（TDX 格式）
  function traDay() { return { TrainTimetables: OD.map(t => traTrain(t[0]).TrainTimetables[0]) }; }
  // 臺鐵開放資料平台：清單頁＋每日檔（舊版格式 TrainInfos / TimeInfos）
  function open(url) {
    const u = String(url);
    if (/railway_schedule\/JSON\/list/.test(u)) {
      const rows = [0, 1, 2].map(i => { const d = ymd(addDays(new Date(), i)).replace(/-/g, ''); return `<tr><td>${d}.json</td><td><a href="/tra-ods-web/ods/download/dataResource/exceptionDataResource/8ae4c984a27aa5c501a27b381bd8${String(i).padStart(4, '0')}">下載</a></td></tr>`; });
      return `<html><body><table>${rows.join('')}</table></body></html>`;
    }
    if (/exceptionDataResource\/[0-9a-f]+/.test(u)) {
      const more = Array.from({ length: 20 }, (_, i) => [String(1201 + i * 2), '區間']);   // 真的檔案有九百多班，示範多放一些
      return JSON.stringify({ TrainInfos: OD.concat(more).map(t => {
        const tt = traTrain(t[0]).TrainTimetables[0];
        return { Train: t[0], CarClass: t[1] === '自強' ? '1100' : '1131', LineDir: '1', TimeInfos: tt.StopTimes.map((s, i) => ({ Station: s.StationID, Order: String(i + 1), ARRTime: s.ArrivalTime + ':00', DEPTime: s.DepartureTime + ':00' })) };
      }) });
    }
    return null;
  }
  function traLiveAll() {
    // 2.6：誤點排行要看的假資料（25 班，有快有慢）
    const ty = ['自強(3000)', '區間', '區間快', '莒光', '自強(普悠瑪)'];
    const st = TRA.slice(0, 30);
    const more = Array.from({ length: 23 }, (_, i) => ({ TrainNo: String(101 + i * 4), TrainTypeName: N(ty[i % ty.length]), StationID: st[i % st.length][0], StationName: N(st[i % st.length][1]),
      TrainStationStatus: i % 3, DelayTime: [0, 2, 5, 1, 12, 0, 3, 25, 7, 0, 1, 9, 15, 4, 0, 6, 2, 31, 8, 0, 11, 3, 18][i], UpdateTime: new Date().toISOString() }));
    return { TrainLiveBoards: [{ TrainNo: '3278', TrainTypeName: N('區間'), StationID: '4230', StationName: N('南臺南'), TrainStationStatus: 2, DelayTime: 4 }, { TrainNo: '3274', TrainTypeName: N('區間'), StationID: '4160', StationName: N('善化'), TrainStationStatus: 1, DelayTime: 0 }].concat(more) };
  }
  // 2.6：站號改成交通部真正的高鐵站號（0990 南港 … 1060 台南、1070 左營），車站小故事才對得上
  const THSR = [['0990', '南港', 25.0531, 121.6070], ['1000', '台北', 25.0478, 121.5170], ['1040', '台中', 24.1121, 120.6158], ['1050', '嘉義', 23.4594, 120.3233], ['1060', '台南', 22.9252, 120.2858], ['1070', '左營', 22.6874, 120.3077]];
  function thsrOD(o, d) {
    const out = [];
    for (let t = 6 * 60 + 15, n = 801; t < 23 * 60 + 30; t += 35, n += 2) out.push({ DailyTrainInfo: { TrainNo: String(n), Direction: 1 },
      OriginStopTime: { StationID: o, StationName: N((THSR.find(s => s[0] === o) || [0, o])[1]), DepartureTime: fmtMin(t) },
      DestinationStopTime: { StationID: d, StationName: N((THSR.find(s => s[0] === d) || [0, d])[1]), ArrivalTime: fmtMin(t + 38) } });
    return out;
  }
  function thsrTrain(no) {
    const odd = +no % 2 === 1, st = odd ? THSR.slice().reverse() : THSR;
    let t = 6 * 60 + 15 + ((+no - 801) >> 1) * 35 - 120;
    return [{ DailyTrainInfo: { TrainNo: no, StartingStationName: N(st[0][1]), EndingStationName: N(st[st.length - 1][1]) },
      StopTimes: st.map((x, i) => { const a = t + i * 30; return { StopSequence: i + 1, StationID: x[0], StationName: N(x[1]), ArrivalTime: fmtMin(a), DepartureTime: fmtMin(a + (i && i < st.length - 1 ? 1 : 0)) }; }) }];
  }
  const KRTC = [['R3', '小港'], ['R4', '高雄國際機場'], ['R9', '中央公園'], ['R10', '美麗島'], ['R11', '高雄車站'], ['R16', '左營'], ['O5', '美麗島'], ['O7', '文化中心']];

  function routing() {
    const t0 = new Date(Date.now() + 4 * 60000);
    const at = m => new Date(t0.getTime() + m * 60000).toISOString();
    return { result: 'success', data: { routes: [
      { travel_time: 1680, start_time: at(0), end_time: at(28), total_price: 18, transfers: 0, sections: [
        { type: 'pedestrian', travelSummary: { duration: 360, length: 420 }, departure: { time: at(0), place: { name: '出發地' } }, arrival: { time: at(6), place: { name: '安定區公所' } } },
        { type: 'transit', transport: { mode: 'bus', name: '橘3', shortName: '橘3', headsign: '善化轉運站' }, departure: { time: at(23), place: { name: '安定區公所' } }, arrival: { time: at(38), place: { name: '善化轉運站' } } }] },
      { travel_time: 2340, start_time: at(2), end_time: at(41), total_price: 37, transfers: 1, sections: [
        { type: 'pedestrian', travelSummary: { duration: 360, length: 420 }, departure: { place: { name: '出發地' } }, arrival: { place: { name: '安定區公所' } } },
        { type: 'transit', transport: { mode: 'bus', name: '橘7', shortName: '橘7' }, departure: { time: at(12), place: { name: '安定區公所' } }, arrival: { time: at(24), place: { name: '新市火車站' } } },
        { type: 'transit', transport: { mode: 'train', name: '區間 3282', shortName: '台鐵' }, departure: { time: at(30), place: { name: '新市' } }, arrival: { time: at(36), place: { name: '善化' } } }] },
      // 跟使用者 2.0.5 截圖一樣的情況：regionalTrain（大寫 T）、沒名字的那段
      { travel_time: 4860, start_time: at(1), end_time: at(82), total_price: 80, transfers: 2, sections: [
        { type: 'pedestrian', travelSummary: { duration: 180 }, departure: { time: at(1), place: { name: '出發地', location: { lat: 23.1196, lng: 120.2296 } } }, arrival: { time: at(4), place: { name: '安定區公所', location: { lat: 23.1215, lng: 120.2318 } } } },
        { type: 'transit', transport: { mode: 'bus', name: '橘3', headsign: '善化轉運站' }, departure: { time: at(6), place: { name: '安定區公所' } }, arrival: { time: at(22), place: { name: '善化轉運站' } } },
        { type: 'pedestrian', travelSummary: { duration: 60 }, departure: { time: at(22), place: { name: '善化轉運站' } }, arrival: { time: at(23), place: { name: '善化' } } },
        { type: 'transit', transport: { mode: 'X1' }, departure: { time: at(23), place: { name: '善化' } }, arrival: { time: at(30), place: { name: '善化' } } },
        { type: 'transit', transport: { mode: 'X2', name: '嘉義-潮州', headsign: '潮州' }, departure: { time: at(30), place: { name: '善化' } }, arrival: { time: at(52), place: { name: '臺南' } } },
        { type: 'pedestrian', travelSummary: { duration: 300 }, departure: { time: at(52), place: { name: '臺南' } }, arrival: { time: at(57), place: { name: '臺南火車站(北站)' } } },
        { type: 'transit', transport: { mode: 'bus', headsign: '南紡購物中心' }, departure: { time: at(60), place: { name: '臺南火車站(北站)' } }, arrival: { time: at(76), place: { name: '南紡購物中心' } } },
        { type: 'pedestrian', travelSummary: { duration: 360 }, departure: { time: at(76), place: { name: '南紡購物中心' } }, arrival: { time: at(82), place: { name: '目的地' } } }] },
      { travel_time: 6000, start_time: at(5), end_time: at(105), total_price: 1490, transfers: 1, sections: [
        { type: 'transit', transport: { mode: 'highSpeedTrain', name: '0803', headsign: '南港' }, departure: { time: at(10), place: { name: '台南' } }, arrival: { time: at(90), place: { name: '台北' } } },
        { type: 'transit', transport: { mode: 'subway', name: '板南線', headsign: '頂埔' }, departure: { time: at(95), place: { name: '台北車站' } }, arrival: { time: at(105), place: { name: '市政府' } } }] }
    ] } };
  }

  const BIKES = [['安定區公所', 23.1212, 120.2318, 6, 10, 0], ['安定國小', 23.1181, 120.2271, 0, 14, 0], ['安定火車站前', 23.1224, 120.2262, 11, 1, 0], ['港口社區活動中心', 23.1160, 120.2335, 3, 9, 1]];
  function respond(path) {
    const p = decodeURIComponent(path);
    const fil = p.match(/\$filter=([^&]*)/);
    const f = fil ? fil[1] : '';
    const ids = [...f.matchAll(/StopUID eq '([^']+)'/g)].map(x => x[1]);
    const rid = (f.match(/RouteUID eq '([^']+)'/) || [])[1];
    if (/Bus\/StopOfRoute\//.test(p)) return p.includes('/Tainan') ? sor() : [];
    if (/Bus\/Route\//.test(p)) return p.includes('/Tainan') ? routes() : [];
    if (/Bus\/Schedule\//.test(p)) return p.includes('/Tainan') ? sched() : [];
    if (/Bus\/EstimatedTimeOfArrival\//.test(p)) return eta(o => (!ids.length || ids.includes(o.StopUID)) && (!rid || o.RouteUID === rid));
    if (/Bus\/RealTimeNearStop\//.test(p)) return near(rid);
    if (/Bus\/RealTimeByFrequency\//.test(p)) return pos(rid);
    if (/Rail\/TRA\/Station(\?|$)/.test(p)) return { Stations: TRA.map(s => ({ StationID: s[0], StationName: N(s[1]), StationPosition: P(s[2], s[3]) })) };
    let m;
    if ((m = p.match(/TRA\/DailyTrainTimetable\/OD\/(\w+)\/to\/(\w+)/))) return traOD(m[1], m[2]);
    if ((m = p.match(/TRA\/DailyTrainTimetable\/TrainDate\/[\d-]+\?\$filter=TrainInfo\/TrainNo eq '(\w+)'/))) return traTrain(m[1]);
    if ((m = p.match(/THSR\/DailyTimetable\/TrainDate\/[\d-]+\?\$filter=DailyTrainInfo\/TrainNo eq '(\w+)'/))) return thsrTrain(m[1]);
    if ((m = p.match(/TRA\/TrainLiveBoard\/TrainNo\/(\w+)/))) return traLive(m[1]);
    if (/TRA\/TrainLiveBoard(\?|$)/.test(p)) return traLiveAll();
    if (/TRA\/DailyTrainTimetable\/TrainDate\/[\d-]+$/.test(p)) return traDay();
    if (/THSR\/DailyTimetable\/TrainDate\/[\d-]+$/.test(p)) { const out = []; for (let n = 801; n < 866; n += 1) out.push(thsrTrain(String(n))[0]); return out; }
    if ((m = p.match(/TRA\/StationLiveBoard\/Station\/(\w+)/))) return stationBoard(m[1]);
    if (/THSR\/Station/.test(p)) return THSR.map(s => ({ StationID: s[0], StationName: N(s[1]), StationPosition: P(s[2], s[3]) }));
    if ((m = p.match(/THSR\/DailyTimetable\/OD\/(\w+)\/to\/(\w+)/))) return thsrOD(m[1], m[2]);
    if (/Metro\/Station\/KRTC/.test(p)) return KRTC.map(s => ({ StationID: s[0], StationName: N(s[1]) }));
    if (/Metro\/LiveBoard\/KRTC/.test(p)) return [{ LineID: 'R', StationID: 'R11', StationName: N('高雄車站'), TripHeadSign: '往小港', DestinationStationName: N('小港'), EstimateTime: 3 },
      { LineID: 'R', StationID: 'R11', StationName: N('高雄車站'), TripHeadSign: '往岡山', DestinationStationName: N('岡山車站'), EstimateTime: 6 }];
    if (/Metro\//.test(p)) return [];
    if (/Bike\/Station\/NearBy/.test(p)) return BIKES.map((b, i) => ({ StationUID: 'TNN50' + i, StationName: N('YouBike2.0_' + b[0]), ServiceType: 2, StationPosition: { PositionLat: b[1], PositionLon: b[2] } }));
    if (/Bike\/Availability\/NearBy/.test(p)) return BIKES.map((b, i) => ({ StationUID: 'TNN50' + i, ServiceStatus: b[5] ? 2 : 1, AvailableRentBikes: b[3], AvailableReturnBikes: b[4], AvailableRentBikesDetail: { GeneralBikes: Math.max(0, b[3] - 1), ElectricBikes: b[3] ? 1 : 0 } }));
    if (/maas\/routing/.test(p)) return routing();
    if (/GeoCode/.test(p)) return [{ Address: '臺南市善化區（示範）', Geometry: 'POINT (120.2970 23.1320)' }];
    return [];
  }

  function gemini(body) {
    const last = body.contents[body.contents.length - 1];
    const part = last.parts[0] || {};
    if (part.functionResponse) {
      return { candidates: [{ content: { role: 'model', parts: [{ text: '（示範回答）橘3 下一班約 7 分到安定區公所，你走過去要 8 分，可能來不及。\n再下一班約 23 分後，**15 分後出門**剛好。' }] } }] };
    }
    const q = part.text || '';
    if (/公車|橘|紅|幾分|到站|搭|安定|回家/.test(q)) return { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'bus_arrivals', args: { stop: '安定區公所' } } }] } }] };
    return { candidates: [{ content: { role: 'model', parts: [{ text: '（示範回答）有金鑰之後，我會用交通部的即時資料回答你。' }] } }] };
  }

  return { respond, gemini, open, TRA, THSR };
})();
