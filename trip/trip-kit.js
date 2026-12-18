/* 行程規劃 v1.5：加早餐、出國機票價格、「旅途中」分頁（下一站、出門檢查、緊急資訊、常用句、記帳、匯率、票券、筆記）
   這個檔在 app.js 之後載入，用 app.js 的 S、K、load/save、sheetOpen 等。資料都存在手機（行程的 T.kit、T.flights）。 */

/* ===== 各國資料（緊急電話、貨幣、時區、插座、語言） ===== */
const CTRY = [
  {re: /日本|japan|東京|大阪|京都|沖繩|北海道|札幌|福岡|名古屋|奈良|神戶|橫濱|箱根|金澤|廣島|仙台/i, n: "日本", sos: [["110", "警察"], ["119", "救護車、消防"]], cur: "JPY", sym: "¥", tz: "Asia/Tokyo", lang: "ja", plug: "A 型扁腳，100V（台灣電器多半能直接用）", tax: true},
  {re: /韓國|korea|首爾|釜山|濟州|大邱|仁川/i, n: "韓國", sos: [["112", "警察"], ["119", "救護車、消防"], ["1330", "觀光諮詢（有中文）"]], cur: "KRW", sym: "₩", tz: "Asia/Seoul", lang: "ko", plug: "C、F 型圓腳，220V（要轉接頭）", tax: true},
  {re: /泰國|thailand|曼谷|清邁|普吉|芭達雅|華欣|蘇美/i, n: "泰國", sos: [["191", "警察"], ["1669", "救護車"], ["1155", "觀光警察（有英文）"]], cur: "THB", sym: "฿", tz: "Asia/Bangkok", lang: "th", plug: "A、C、O 型，220V（看電器是否支援 220V）", tax: true},
  {re: /越南|vietnam|河內|胡志明|峴港|會安|芽莊|富國/i, n: "越南", sos: [["113", "警察"], ["114", "消防"], ["115", "救護車"]], cur: "VND", sym: "₫", tz: "Asia/Ho_Chi_Minh", lang: "vi", plug: "A、C 型，220V", tax: false},
  {re: /香港|hong ?kong/i, n: "香港", sos: [["999", "警察、救護車、消防"]], cur: "HKD", sym: "HK$", tz: "Asia/Hong_Kong", lang: "", plug: "G 型三腳方頭，220V（要轉接頭）", tax: false},
  {re: /澳門|macau|macao/i, n: "澳門", sos: [["999", "警察、救護車、消防"]], cur: "MOP", sym: "MOP$", tz: "Asia/Macau", lang: "", plug: "G 型為主，220V（要轉接頭）", tax: false},
  {re: /新加坡|singapore/i, n: "新加坡", sos: [["999", "警察"], ["995", "救護車、消防"]], cur: "SGD", sym: "S$", tz: "Asia/Singapore", lang: "en", plug: "G 型三腳方頭，230V（要轉接頭）", tax: true},
  {re: /馬來西亞|malaysia|吉隆坡|檳城|沙巴|蘭卡威|麻六甲/i, n: "馬來西亞", sos: [["999", "警察、救護車"], ["994", "消防"]], cur: "MYR", sym: "RM", tz: "Asia/Kuala_Lumpur", lang: "en", plug: "G 型三腳方頭，240V（要轉接頭）", tax: false},
  {re: /菲律賓|philippines|馬尼拉|宿霧|長灘島|薄荷島/i, n: "菲律賓", sos: [["911", "警察、救護車、消防"]], cur: "PHP", sym: "₱", tz: "Asia/Manila", lang: "en", plug: "A、B、C 型，220V", tax: false},
  {re: /印尼|indonesia|峇里|巴里|bali|雅加達/i, n: "印尼", sos: [["110", "警察"], ["112", "緊急求助"]], cur: "IDR", sym: "Rp", tz: "Asia/Jakarta", lang: "en", plug: "C、F 型圓腳，230V（要轉接頭）", tax: false},
  {re: /中國|china|上海|北京|廣州|深圳|廈門|成都|杭州/i, n: "中國", sos: [["110", "警察"], ["120", "救護車"], ["119", "消防"]], cur: "CNY", sym: "¥", tz: "Asia/Shanghai", lang: "", plug: "A、C、I 型，220V", tax: false},
  {re: /美國|usa|united states|紐約|洛杉磯|舊金山|夏威夷|西雅圖|拉斯維加斯/i, n: "美國", sos: [["911", "警察、救護車、消防"]], cur: "USD", sym: "US$", tz: "", lang: "en", plug: "A、B 型，120V（同台灣）", tax: false},
  {re: /英國|united kingdom|\buk\b|倫敦|愛丁堡/i, n: "英國", sos: [["999", "警察、救護車、消防"], ["112", "緊急求助"]], cur: "GBP", sym: "£", tz: "Europe/London", lang: "en", plug: "G 型三腳方頭，230V（要轉接頭）", tax: false},
  {re: /澳洲|australia|雪梨|墨爾本|布里斯本|黃金海岸|伯斯/i, n: "澳洲", sos: [["000", "警察、救護車、消防"], ["112", "手機緊急求助"]], cur: "AUD", sym: "A$", tz: "", lang: "en", plug: "I 型八字腳，230V（要轉接頭）", tax: false},
  {re: /法國|義大利|德國|西班牙|瑞士|奧地利|荷蘭|比利時|捷克|葡萄牙|希臘|france|italy|germany|spain|巴黎|羅馬|米蘭|威尼斯|佛羅倫斯|柏林|慕尼黑|巴塞隆納|馬德里|布拉格|維也納|阿姆斯特丹/i, n: "歐洲", sos: [["112", "警察、救護車、消防"]], cur: "EUR", sym: "€", tz: "", lang: "en", plug: "C、F 型圓腳，230V（要轉接頭；瑞士是 J 型）", tax: true},
];
const TW_SOS = {n: "台灣", sos: [["110", "警察"], ["119", "救護車、消防"]], cur: "TWD", sym: "NT$", tz: "Asia/Taipei", lang: "", plug: "", tax: false};
function ctryOf(T) {
  if (!T || !T.dest) return null;
  if (isTW(T.dest)) return TW_SOS;
  const t = `${T.dest.country || ""} ${T.dest.name || ""}`;
  return CTRY.find(c => c.re.test(t)) || null;
}

/* ===== 常用句（台灣人出國最常用的幾句） ===== */
const PHRASES = {
  ja: {name: "日文", rows: [
    ["你好", "こんにちは", "konnichiwa"], ["謝謝", "ありがとうございます", "arigatō gozaimasu"], ["不好意思／請問", "すみません", "sumimasen"],
    ["這個多少錢？", "これはいくらですか？", "kore wa ikura desu ka"], ["請給我這個", "これをください", "kore o kudasai"],
    ["可以刷卡嗎？", "カードは使えますか？", "kādo wa tsukaemasu ka"], ["可以免稅嗎？", "免税できますか？", "menzei dekimasu ka"],
    ["廁所在哪裡？", "トイレはどこですか？", "toire wa doko desu ka"], ["我想去這裡", "ここに行きたいです", "koko ni ikitai desu"],
    ["兩位", "二人です", "futari desu"], ["麻煩結帳", "お会計お願いします", "okaikei onegaishimasu"],
    ["我會過敏（指著食物）", "これにアレルギーがあります", "kore ni arerugī ga arimasu"], ["請幫我叫救護車", "救急車を呼んでください", "kyūkyūsha o yonde kudasai"]]},
  ko: {name: "韓文", rows: [
    ["你好", "안녕하세요", "annyeonghaseyo"], ["謝謝", "감사합니다", "gamsahamnida"], ["不好意思（叫店員）", "저기요", "jeogiyo"],
    ["這個多少錢？", "이거 얼마예요?", "igeo eolmayeyo"], ["請給我這個", "이거 주세요", "igeo juseyo"],
    ["可以刷卡嗎？", "카드 돼요?", "kadeu dwaeyo"], ["可以免稅嗎？", "면세 돼요?", "myeonse dwaeyo"],
    ["廁所在哪裡？", "화장실 어디예요?", "hwajangsil eodiyeyo"], ["請載我到這裡", "여기로 가 주세요", "yeogiro ga juseyo"],
    ["兩位", "두 명이요", "du myeong-iyo"], ["麻煩結帳", "계산해 주세요", "gyesanhae juseyo"],
    ["不要辣", "안 맵게 해 주세요", "an maepge hae juseyo"], ["請幫我叫救護車", "구급차 불러 주세요", "gugeupcha bulleo juseyo"]]},
  th: {name: "泰文", rows: [
    ["你好", "สวัสดีครับ／ค่ะ", "sawatdee khrap／kha"], ["謝謝", "ขอบคุณครับ／ค่ะ", "khop khun khrap／kha"], ["不好意思", "ขอโทษครับ／ค่ะ", "kho thot khrap／kha"],
    ["這個多少錢？", "อันนี้เท่าไหร่", "an nee thao rai"], ["請給我這個", "เอาอันนี้", "ao an nee"],
    ["可以刷卡嗎？", "จ่ายบัตรได้ไหม", "jai bat dai mai"], ["廁所在哪裡？", "ห้องน้ำอยู่ที่ไหน", "hong nam yu thee nai"],
    ["請載我到這裡", "ไปที่นี่", "pai thee nee"], ["不要辣", "ไม่เผ็ด", "mai phet"],
    ["麻煩結帳", "เช็คบิล", "check bin"], ["請幫我叫救護車", "ช่วยเรียกรถพยาบาล", "chuay riak rot phayaban"]]},
  en: {name: "英文", rows: [
    ["你好", "Hello", ""], ["謝謝", "Thank you", ""], ["不好意思", "Excuse me", ""], ["這個多少錢？", "How much is this?", ""],
    ["請給我這個", "I'll take this, please.", ""], ["可以刷卡嗎？", "Can I pay by card?", ""], ["可以退稅嗎？", "Can I get a tax refund?", ""],
    ["廁所在哪裡？", "Where is the restroom?", ""], ["我想去這裡", "I'd like to go here, please.", ""], ["麻煩結帳", "Check, please.", ""],
    ["我會過敏", "I'm allergic to this.", ""], ["請幫我叫救護車", "Please call an ambulance.", ""]]},
};
const TL = {ja: "ja", ko: "ko", th: "th", vi: "vi", en: "en"};

/* ===== 小工具 ===== */
function kitOf(T) {
  if (!T.kit) T.kit = {};
  const k = T.kit;
  k.chk = k.chk || {}; k.chkx = k.chkx || []; k.exp = k.exp || []; k.tix = k.tix || []; k.sos = k.sos || {};
  if (typeof k.note !== "string") k.note = "";
  return k;
}
function nowMin() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
function tripDayIdx(T) {   // 今天是第幾天（0 起算）；還沒出發是負的；結束了是 ≥ 天數；沒日期是 null
  if (!T.date) return null;
  const a = new Date(T.date + "T00:00:00"), b = new Date(today() + "T00:00:00");
  return Math.round((b - a) / 864e5);
}
function clockIn(tz) { try { return new Intl.DateTimeFormat("zh-TW", {timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).format(new Date()); } catch (e) { return ""; } }
function wearTip(W) {
  if (!W) return "";
  const m = W.max;
  const t = m >= 28 ? "短袖、防曬、帽子" : m >= 22 ? "短袖，帶件薄外套" : m >= 15 ? "長袖加外套" : m >= 8 ? "毛衣加厚外套" : "羽絨外套、圍巾、手套";
  return t + (W.pop >= 50 ? "，帶傘" : W.pop >= 30 ? "，包包放把折傘" : "");
}
function fxNow(T) {   // 回傳 1 當地幣＝幾 NT$（手動輸入的優先，其次是網路匯率）
  const c = ctryOf(T), k = kitOf(T);
  if (!c || c.cur === "TWD") return null;
  if (k.fx && k.fx.cur === c.cur && k.fx.r > 0) return {r: k.fx.r, src: "你輸入的", at: k.fx.at};
  const F = load("yizhan.v1.fx", null);
  if (F && F.rates && F.rates[c.cur] > 0) return {r: 1 / F.rates[c.cur], src: "網路匯率", at: F.at};
  return null;
}
async function fxRefresh(force) {
  const F = load("yizhan.v1.fx", null);
  if (!force && F && Date.now() - F.at < 12 * 3600e3) return F;
  if (!navigator.onLine) return F;
  try {
    const r = await netRequest("GET", "https://open.er-api.com/v6/latest/TWD", "", "");
    if (r.status !== 200) return F;
    const j = JSON.parse(r.text);
    if (j && j.result === "success" && j.rates) { const o = {at: Date.now(), rates: j.rates}; save("yizhan.v1.fx", o); return o; }
  } catch (e) { /* 匯率拿不到就用舊的 */ }
  return F;
}
const toNT = (T, e) => { if (e.cur === "TWD") return e.a; const fx = fxNow(T); return fx ? e.a * fx.r : null; };
const fmtAmt = (c, a) => `${c && c.sym ? c.sym : ""}${money(Math.round(a * 100) / 100)}`;
function telBtn(num, label) { return `<button class="telb" data-act="kit-tel" data-n="${esc(num)}"><b>${esc(num)}</b><small>${esc(label)}</small></button>`; }

/* ===== 加早餐（某天沒有早餐時） ===== */
async function addBreakfast(di) {
  const T = S.trip; if (!T || S.abort) return;
  const d = T.days[di]; if (!d) return;
  const ac = new AbortController(); S.abort = ac; S.bkbusy = true; renderTrip();
  const first = d.stops[0], L0 = prevPoint(T, di, 0);
  const prompt = formText(formFrom(T.form || {}), d.mode) + `\n\n第 ${di + 1} 天 ${d.start} 出發，${L0 && L0.area ? `從住宿區域「${L0.area}」出發，` : ""}第一站是「${first ? first.name : "（還沒排）"}」。\n這次只要找 1 家早餐：輸出剛好 1 行 stop，day=${di + 1}，type 早餐，選出發地附近或往第一站順路、早上 ${d.start} 前後有開的在地早餐店，stay_min 30～45，transit_min 和 drive_min 是從出發地過去要幾分鐘，給 lat、lng。不要輸出其他種類的行。`;
  let got = null, err = null;
  try {
    await runAI(SYSTEM, prompt, o => {
      if (got || !o || String(o.k || "").toLowerCase() !== "stop") return false;
      const s = makeStop(Object.assign({}, o, {type: "早餐"}), T.dest && hasPos(T.dest) ? T.dest : null);
      if (!s || d.stops.some(x => x.name === s.name)) return false;
      got = s; return true;
    }, ac.signal, 1500);
  } catch (e) { err = e; }
  S.abort = null; S.bkbusy = false;
  if (got && S.trip === T) {
    snapshot("加早餐");
    got.leg.prev = "start";
    d.stops.unshift(got);
    S.day = di; S.flash = got.id;
    edited(`第 ${di + 1} 天加了早餐：${got.name}`, {fit: true});
    geoFix(T);
  } else { renderTrip(); if (!(err && err.name === "AbortError")) toast(err ? err.message : "AI 沒找到適合的早餐，可以再試一次或自己加一站"); }
}

/* ===== 機票、航班（出國才有） =====
   規劃時 AI 在同一次回答裡給去回程航班和估計票價（不多用額度），排進第 1 天第一站、最後一天最後一站。
   Google 機票、Skyscanner 按鈕不用 AI，一直都能按。 */
TYPES["航班"] = {ico: "✈️", tint: "#DDE9FB"};
const AIRPORTS = {   // 三碼：[短名, 全名, 緯度, 經度]
  TPE: ["桃園", "桃園國際機場", 25.0777, 121.2328], TSA: ["松山", "臺北松山機場", 25.0694, 121.5525], RMQ: ["台中", "臺中國際機場", 24.2647, 120.6206], KHH: ["高雄", "高雄國際機場", 22.5771, 120.3500],
  NRT: ["成田", "成田國際機場", 35.7720, 140.3929], HND: ["羽田", "羽田機場", 35.5494, 139.7798], KIX: ["關西", "關西國際機場", 34.4320, 135.2304], ITM: ["伊丹", "大阪伊丹機場", 34.7855, 135.4382],
  OKA: ["那霸", "那霸機場", 26.1958, 127.6459], CTS: ["新千歲", "新千歲機場", 42.7752, 141.6923], HKD: ["函館", "函館機場", 41.7700, 140.8219], FUK: ["福岡", "福岡機場", 33.5859, 130.4507],
  NGO: ["中部", "中部國際機場", 34.8584, 136.8050], SDJ: ["仙台", "仙台機場", 38.1397, 140.9170], HIJ: ["廣島", "廣島機場", 34.4361, 132.9194], KMQ: ["小松", "小松機場", 36.3946, 136.4070],
  TAK: ["高松", "高松機場", 34.2142, 134.0156], KMJ: ["熊本", "熊本機場", 32.8373, 130.8550], KOJ: ["鹿兒島", "鹿兒島機場", 31.8034, 130.7194],
  ICN: ["仁川", "仁川國際機場", 37.4602, 126.4407], GMP: ["金浦", "金浦機場", 37.5583, 126.7906], PUS: ["金海", "釜山金海機場", 35.1795, 128.9382], CJU: ["濟州", "濟州機場", 33.5113, 126.4930],
  BKK: ["蘇凡納布", "曼谷蘇凡納布機場", 13.6900, 100.7501], DMK: ["廊曼", "曼谷廊曼機場", 13.9126, 100.6068], CNX: ["清邁", "清邁機場", 18.7668, 98.9626], HKT: ["普吉", "普吉機場", 8.1132, 98.3169],
  HAN: ["河內", "河內內排機場", 21.2212, 105.8072], SGN: ["胡志明", "胡志明市新山一機場", 10.8188, 106.6519], DAD: ["峴港", "峴港機場", 16.0439, 108.1994],
  SIN: ["樟宜", "新加坡樟宜機場", 1.3644, 103.9915], KUL: ["吉隆坡", "吉隆坡國際機場", 2.7456, 101.7099], PEN: ["檳城", "檳城機場", 5.2971, 100.2770],
  MNL: ["馬尼拉", "馬尼拉機場", 14.5086, 121.0198], CEB: ["宿霧", "宿霧麥克坦機場", 10.3075, 123.9794], DPS: ["峇里島", "峇里島機場", -8.7482, 115.1670],
  HKG: ["香港", "香港國際機場", 22.3080, 113.9185], MFM: ["澳門", "澳門國際機場", 22.1496, 113.5916], PVG: ["浦東", "上海浦東機場", 31.1443, 121.8083], PEK: ["首都", "北京首都機場", 40.0799, 116.6031],
  JFK: ["甘迺迪", "紐約甘迺迪機場", 40.6413, -73.7781], LAX: ["洛杉磯", "洛杉磯國際機場", 33.9416, -118.4085], SFO: ["舊金山", "舊金山國際機場", 37.6213, -122.3790], HNL: ["檀香山", "檀香山機場", 21.3245, -157.9251], SEA: ["西雅圖", "西雅圖機場", 47.4502, -122.3088],
  LHR: ["希斯洛", "倫敦希斯洛機場", 51.4700, -0.4543], CDG: ["戴高樂", "巴黎戴高樂機場", 49.0097, 2.5479], FCO: ["羅馬", "羅馬菲烏米奇諾機場", 41.8003, 12.2389], MXP: ["米蘭", "米蘭馬爾彭薩機場", 45.6301, 8.7255],
  SYD: ["雪梨", "雪梨機場", -33.9399, 151.1753], MEL: ["墨爾本", "墨爾本機場", -37.6690, 144.8410], BNE: ["布里斯本", "布里斯本機場", -27.3942, 153.1218],
};
const DEST_AIR = [   // 目的地 → 一般從台灣飛的機場（沒有 AI 資料時用）
  [/東京|橫濱|鎌倉|箱根|日光|輕井澤|富士|川越|千葉|埼玉/, "NRT"], [/大阪|京都|奈良|神戶|和歌山|姬路|關西/, "KIX"], [/沖繩|那霸|石垣/, "OKA"], [/函館/, "HKD"],
  [/北海道|札幌|小樽|富良野|美瑛|旭川|登別|洞爺/, "CTS"], [/福岡|博多|由布院|別府|長崎|佐賀|北九州|九州/, "FUK"], [/熊本|阿蘇/, "KMJ"], [/鹿兒島/, "KOJ"],
  [/名古屋|岐阜|高山|白川鄉|伊勢/, "NGO"], [/仙台|東北|山形/, "SDJ"], [/廣島|宮島|岡山/, "HIJ"], [/金澤|北陸|富山/, "KMQ"], [/四國|高松|香川/, "TAK"],
  [/首爾|仁川|水原|京畿/, "ICN"], [/釜山|慶州/, "PUS"], [/濟州/, "CJU"],
  [/曼谷|芭達雅|大城/, "BKK"], [/清邁|清萊/, "CNX"], [/普吉|喀比|甲米/, "HKT"], [/河內|下龍/, "HAN"], [/胡志明|西貢/, "SGN"], [/峴港|會安|順化/, "DAD"],
  [/新加坡/, "SIN"], [/吉隆坡|馬六甲/, "KUL"], [/檳城/, "PEN"], [/馬尼拉/, "MNL"], [/宿霧|薄荷/, "CEB"], [/峇里|巴里島/, "DPS"],
  [/香港/, "HKG"], [/澳門/, "MFM"], [/上海|杭州|蘇州/, "PVG"], [/北京/, "PEK"],
  [/紐約/, "JFK"], [/洛杉磯/, "LAX"], [/舊金山/, "SFO"], [/夏威夷|檀香山|歐胡/, "HNL"], [/西雅圖/, "SEA"],
  [/倫敦/, "LHR"], [/巴黎/, "CDG"], [/羅馬/, "FCO"], [/米蘭/, "MXP"], [/雪梨/, "SYD"], [/墨爾本/, "MEL"], [/布里斯本|黃金海岸/, "BNE"],
];
const HOME_AIRS = ["TPE", "TSA", "RMQ", "KHH"];
const airShort = c => AIRPORTS[c] ? AIRPORTS[c][0] : c;
const airFull = c => AIRPORTS[c] ? AIRPORTS[c][1] : `${c} 機場`;
function homeAirSet() { const v = load(K.homeAir, "auto"); return HOME_AIRS.includes(v) ? v : "auto"; }
function homeAirFor(T) {   // 沒有 AI 資料時，從哪個台灣機場出發
  const v = homeAirSet(); if (v !== "auto") return v;
  const o = (T && T.form && T.form.origin) || "";
  return /高雄|屏東|台南|臺南|墾丁/.test(o) ? "KHH" : "TPE";
}
function destAir(T) {
  if (!T || !T.dest) return "";
  const t = `${T.dest.name || ""} ${T.dest.sub || ""} ${T.dest.country || ""}`;
  const hit = DEST_AIR.find(x => x[0].test(`${T.dest.name || ""} ${T.dest.sub || ""}`)) || DEST_AIR.find(x => x[0].test(t));
  return hit ? hit[1] : "";
}
function flightAsk(f) {   // 規劃時多要一行航班（同一次 AI 呼叫，不多用額度）
  const h = homeAirSet();
  const home = h !== "auto" ? `from 一定用 ${h}（${airFull(h)}，使用者在設定選的）。`
    : `from 選離出發地最近、有飛這條航線的台灣機場：出發地在台南、高雄、屏東一帶用 KHH（KHH 沒有這條航線才用 TPE）；台中一帶用 TPE（RMQ 有直飛也可以）；台北、新北、桃園或沒寫用 TPE。`;
  return [
    "這趟要搭飛機。title 行之後，馬上輸出剛好 1 行航班（只要 1 行）：",
    '{"k":"flights","from":"TPE","from_name":"桃園國際機場","from_lat":25.0777,"from_lng":121.2328,"to":"KIX","to_name":"關西國際機場","to_lat":34.432,"to_lng":135.2304,"airline":"建議的航空公司（中文）","out_dep":"08:30","out_arr":"12:10","back_dep":"19:30","back_arr":"21:40","price_min":12000,"price_max":16000,"direct":true,"bag":"有沒有含託運行李，10 個字內","note":"一句提醒，20 個字內"}',
    home,
    "to 是離目的地最近、台灣有航班飛的機場三碼；回程也從 to 起飛。airline 挑價格實惠、時間好的（廉價航空也可以，bag 寫清楚）。",
    "out_dep＝去程起飛（台灣時間），out_arr＝去程落地（當地時間），back_dep＝回程起飛（當地時間），back_arr＝回程落地（台灣時間），24 小時制；挑這條航線一般有的時段，去程早一點、回程晚一點，玩得比較久。",
    "price_min、price_max＝每人來回經濟艙一般的價格（新台幣整數，你的估計，不是即時票價）。",
    "第 1 天：第 1 站從到達機場出發，在 out_arr 再加約 1 小時（出關、領行李）之後才開始，transit_min／drive_min 從機場算；落地在 10:30 以後第 1 天不用排早餐。",
    "最後一天：最後一站要在 back_dep 前 3 小時以前結束，而且順路回得到 to 機場。",
  ].join("\n");
}
function flPlanFrom(o, T) {   // AI 的 flights 行 → 航班資料
  const code = v => /^[A-Za-z]{3}$/.test(String(v || "").trim()) ? String(v).trim().toUpperCase() : "";
  const hm = v => /^\d{1,2}:\d{2}$/.test(String(v || "").trim()) ? String(v).trim().padStart(5, "0") : "";
  const from = code(o.from), to = code(o.to); if (!from || !to || from === to) return null;
  const pos = (a, b) => { const lat = Number(a), lng = Number(b); return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? {lat: Math.round(lat * 1e4) / 1e4, lng: Math.round(lng * 1e4) / 1e4} : null; };
  const min = Math.round(num(o.price_min)), max = Math.max(min, Math.round(num(o.price_max)));
  const P = {from, to, fromName: AIRPORTS[from] ? airFull(from) : String(o.from_name || "").trim().slice(0, 30) || airFull(from), toName: AIRPORTS[to] ? airFull(to) : String(o.to_name || "").trim().slice(0, 30) || airFull(to),
    airline: String(o.airline || "").trim().slice(0, 24), outDep: hm(o.out_dep), outArr: hm(o.out_arr), backDep: hm(o.back_dep), backArr: hm(o.back_arr),
    min: min >= 1000 && min <= 400000 ? min : 0, max: min >= 1000 && min <= 400000 ? max : 0, direct: o.direct === true || o.direct === "true", bag: String(o.bag || "").slice(0, 16), note: String(o.note || "").slice(0, 40), src: "plan"};
  P.toPos = AIRPORTS[to] ? {lat: AIRPORTS[to][2], lng: AIRPORTS[to][3]} : pos(o.to_lat, o.to_lng);
  if (P.toPos && T && T.dest && hasPos(T.dest) && km(T.dest, P.toPos) > 600) P.toPos = null;   // 離目的地太遠：座標不可信
  flGuessTimes(T, P);
  return P;
}
function flGuessTimes(T, P) {   // 沒給的時間：用距離估飛行時間、時差
  const a = AIRPORTS[P.from], b = P.toPos || (AIRPORTS[P.to] ? {lat: AIRPORTS[P.to][2], lng: AIRPORTS[P.to][3]} : null);
  const block = a && b ? Math.round((km({lat: a[2], lng: a[3]}, b) / 780 + 0.6) * 12) * 5 : 210;
  const C = typeof ctryOf === "function" ? ctryOf(T) : null, off = C && C.tz ? tzOff(C.tz, T.date || today()) : null;
  const diff = off == null ? 60 : off - 480;
  const plus = (t, m) => hhmm(((toMin(t) + m) % 1440 + 1440) % 1440);
  if (!P.outDep) P.outDep = "08:30";
  if (!P.outArr) P.outArr = plus(P.outDep, block + diff);
  if (!P.backDep) P.backDep = "17:30";
  if (!P.backArr) P.backArr = plus(P.backDep, block - diff);
  return P;
}
const hasFl = T => !!T && T.days.some(d => d.stops.some(s => s.fl));
function flStop(T, P, dir) {
  const out = dir === "out";
  const s = {id: uid(), name: out ? `去程 ${airShort(P.from)} → ${airShort(P.to)}` : `回程 ${airShort(P.to)} → ${airShort(P.from)}`, local: P.toName, type: "航班",
    stay: out ? 60 : 30, why: "", alt: "", leg: {t: -1, d: -1, w: false, prev: null, est: true},
    fl: {dir, from: out ? P.from : P.to, to: out ? P.to : P.from, fromName: out ? P.fromName : P.toName, toName: out ? P.toName : P.fromName,
      dep: out ? P.outDep : P.backDep, arr: out ? P.outArr : P.backArr, airline: P.airline}};
  if (P.toPos) { s.lat = P.toPos.lat; s.lng = P.toPos.lng; s.geo = "osm"; }   // 機場座標：表上的或 AI 給的，不用再查
  return s;
}
function flSeed(T, P) {   // 規劃時估的票價放進機票清單，預設算進預算
  if (!P.min || (T.flights && T.flights.items && T.flights.items.length)) return;
  T.flights = {items: [{airline: P.airline || "AI 建議的航班", from: P.from, to: P.to, min: P.min, max: P.max, direct: P.direct, bag: P.bag, note: P.note, src: "plan"}],
    tip: "", sources: [], queries: [], grounded: false, est: true, pick: 0, from: P.from, to: P.to, at: Date.now(), dates: flDates(T)};
}
function flDates(T) { return T.date ? `${dateLabel(T.date).replace(/（.）/, "")} 去 · ${dateLabel(addDays(T.date, T.days.length - 1)).replace(/（.）/, "")} 回` : "日期未定"; }
function applyFlights(T, force) {
  if (!T || !T.flightPlan || !T.dest || isTW(T.dest) || !T.days.length) return;
  if (hasFl(T) && !force) return;
  T.days.forEach(d => { d.stops = d.stops.filter(s => !s.fl); });
  const P = T.flightPlan;
  T.days[0].stops.unshift(flStop(T, P, "out"));
  T.days[T.days.length - 1].stops.push(flStop(T, P, "back"));
  flSeed(T, P);
}
function pinFl(T) {   // 航班固定：去程在第 1 天第一站、回程在最後一天最後一站
  if (!T || !T.days.length || !hasFl(T)) return;
  let out = null, back = null;
  T.days.forEach(d => { d.stops = d.stops.filter(s => { if (s.fl && s.fl.dir === "out") { out = out || s; return false; } if (s.fl && s.fl.dir === "back") { back = back || s; return false; } return true; }); });
  if (out) T.days[0].stops.unshift(out);
  if (back) T.days[T.days.length - 1].stops.push(back);
}
function flPP(T) {   // 每人來回票價（選的那個）
  const F = T.flights, x = F && F.items && F.items[F.pick];
  if (x) return {v: mid(x), min: x.min, max: x.max, est: x.src !== "own" && !F.grounded, own: x.src === "own", plan: x.src === "plan"};
  const P = T.flightPlan; return P && P.min ? {v: mid(P), min: P.min, max: P.max, est: true, plan: true, off: true} : null;
}
function flReplanNote(T, di) {
  const d = T.days[di], a = d.stops.find(s => s.fl && s.fl.dir === "out"), b = d.stops.find(s => s.fl && s.fl.dir === "back");
  return (a ? `這天 ${a.fl.arr}（當地時間）在${a.fl.toName}落地，第 1 站從機場出發，${hhmm(toMin(a.fl.arr) + a.stay)} 以後才開始；不用排早餐。\n` : "") +
    (b ? `這天 ${b.fl.dep} 要從${b.fl.fromName}搭回程班機：最後一站在 ${hhmm(toMin(b.fl.dep) - 180)} 以前結束，順路去機場。\n` : "");
}
function flAddBox(T, di) {   // 出國行程還沒有航班：第 1 天和最後一天上面提示
  if (!T.dest || isTW(T.dest) || hasFl(T) || (di !== 0 && di !== T.days.length - 1)) return "";
  return `<div class="okbox bk fladd"><span>✈️ 航班還沒排進行程</span><button class="btn line small" data-act="fl-add">把航班加進行程</button></div>`;
}
function flCardHtml(T, di, i, s, t) {
  const F = s.fl, out = F.dir === "out", pp = flPP(T), L = flightLinks(T);
  const when = out ? `<b>${esc(F.dep)}</b> 起飛（台灣時間）→ <b>${esc(F.arr)}</b> 落地（當地時間）`
    : `約 ${hhmm(t.arr)} 到機場 · <b>${esc(F.dep)}</b> 起飛 → <b>${esc(F.arr)}</b> 回到台灣`;
  const sub = out ? `出關、領行李約 ${dur(s.stay)}，${hhmm(t.dep)} 離開機場` : `國際線建議起飛前 2～3 小時到機場`;
  const price = pp ? (out ? (pp.own ? `每人來回 NT$${money(pp.v)}（你自己記的票價）` : `每人來回約 NT$${money(pp.v)}${pp.est ? "（AI 估計，不是即時票價）" : "（網路搜尋整理，不是即時票價）"}`) : `來回票價已算在去程`)
    : (out ? "還沒有票價：按 Google 機票或 Skyscanner 看即時價" : "");
  return `<div class="stopwrap ${S.flash === s.id ? "flash" : ""}" data-i="${i}" data-id="${s.id}"><div class="stop flst" data-act="card" data-i="${i}">
      <span class="num" style="background:${dayColor(di)}">${i + 1}</span>
      <div class="tile" style="background:var(--fl-tint)"><span>✈️</span></div>
      <div class="body"><div class="kind">${out ? "去程航班" : "回程航班"}${F.airline ? ` · ${esc(F.airline)}` : ""}</div>
        <div class="nm">${esc(airShort(F.from))} ${esc(F.from)} → ${esc(airShort(F.to))} ${esc(F.to)}</div>
        <div class="tm fltm">${when}</div>
        <div class="why">${esc(sub)}</div>
        ${price ? `<div class="flpp ${pp && out ? "" : "none"}">${esc(price)}</div>` : ""}
        <div class="flacts"><button class="btn line small" data-act="fl-open" data-v="g">Google 機票</button>${L.sk ? `<button class="btn line small" data-act="fl-open" data-v="sk">Skyscanner</button>` : ""}</div>
        <div class="flacts">${out ? `<button class="linkbtn" data-act="fl-own">✍️ 記下看到的票價</button>` : ""}<button class="linkbtn" data-act="fl-edit">改時間、機場</button></div></div>
      <div class="side"><button class="more" data-act="stop-menu" data-i="${i}" aria-label="更多">⋯</button><button class="nav" data-act="fl-nav" data-i="${i}" aria-label="導航">${ICON.nav}</button></div>
    </div></div>`;
}
function flMenu(b, i) {
  const T = S.trip, s = T.days[S.day].stops[i]; if (!s) return;
  openMenu(b, [
    {t: "改航班時間、機場", ico: "✈️", fn: () => flEditSheet()},
    ...(s.fl.dir === "out" ? [{t: "改出關時間", ico: "⏱️", fn: () => staySheet(S.day, i)}] : []),
    {t: "Google 機票看即時價", ico: "🔎", fn: () => flOpen("g")},
    {t: "記下看到的票價", ico: "✍️", fn: () => flOwnSheet()},
    {t: "在 Google 地圖看機場", ico: "🗺️", fn: () => openUrl(mapSearch(s.fl.dir === "out" ? s.fl.fromName : s.fl.fromName))},
    {t: "從行程拿掉航班", ico: "🗑️", fn: () => flRemove()},
  ]);
}
function flRemove() {
  const T = S.trip; snapshot("拿掉航班");
  T.days.forEach(d => { d.stops = d.stops.filter(s => !s.fl); });
  edited("航班從行程拿掉了，機票價格還在總覽");
}
function flAddNow() {   // 舊行程：不用 AI，把航班加進行程
  const T = S.trip; if (!T || !T.dest || isTW(T.dest)) return;
  if (!T.flightPlan) {
    const F = T.flights || {}, it = (F.items || []).find(x => /^[A-Z]{3}$/.test(x.from) && /^[A-Z]{3}$/.test(x.to));
    const from = it ? it.from : homeAirFor(T), to = it ? it.to : destAir(T);
    if (!to) { flEditSheet(true); return; }
    const P = {from, to, fromName: airFull(from), toName: airFull(to), airline: it ? it.airline : "", outDep: "", outArr: "", backDep: "", backArr: "", min: 0, max: 0, direct: it ? it.direct : false, bag: "", note: "", src: "guess", guess: true};
    P.toPos = AIRPORTS[to] ? {lat: AIRPORTS[to][2], lng: AIRPORTS[to][3]} : null;
    T.flightPlan = flGuessTimes(T, P);
  }
  snapshot("加航班");
  applyFlights(T, true);
  S.day = 0;
  edited(T.flightPlan.guess ? "航班加進第 1 天和最後一天了。時間是估的，點「改時間、機場」改成你訂的班機" : "航班加進第 1 天和最後一天了", {fit: true});
  if (!hasPos(T.days[0].stops[0])) geoFix(T);
}
function flEditSheet(adding) {   // 改機場、航班時間（不用 AI）
  const T = S.trip; if (!T) return;
  const P = T.flightPlan || {from: homeAirFor(T), to: destAir(T), outDep: "", outArr: "", backDep: "", backArr: ""};
  if (!P.outDep) flGuessTimes(T, P);
  let from = P.from;
  const tm = (id, v) => `<input class="inp tmi" id="${id}" type="time" value="${esc(v || "")}">`;
  sheetOpen("航班時間、機場", `
    <div class="flform">
      <label>從台灣哪個機場出發</label>
      <div class="seg" id="fe-from">${[...new Set([...HOME_AIRS, from])].map(c => `<button class="${c === from ? "on" : ""}" data-v="${c}">${esc(airShort(c))} ${c}</button>`).join("")}</div>
      <label>飛到哪個機場（三碼）</label>
      <input class="inp" id="fe-to" maxlength="3" autocapitalize="characters" value="${esc(P.to || "")}" placeholder="例如 KIX">
      <p class="hint" id="fe-toname">${P.to ? esc(airFull(P.to)) : "不知道三碼的話，Google 搜尋「目的地 機場 三碼」"}</p>
      <label>去程：起飛（台灣時間）、落地（當地時間）</label><div class="tmrow">${tm("fe-od", P.outDep)}<span>→</span>${tm("fe-oa", P.outArr)}</div>
      <label>回程：起飛（當地時間）、落地（台灣時間）</label><div class="tmrow">${tm("fe-bd", P.backDep)}<span>→</span>${tm("fe-ba", P.backArr)}</div>
      <p class="hint">${P.guess ? "時間是估的，訂好機票後改成你的班機時間。" : "改成你訂的班機時間，行程會自動重算。"}</p>
      <button class="btn main" id="fe-go">${adding || !hasFl(T) ? "加進行程" : "好了"}</button>
    </div>`, box => {
    box.querySelectorAll("#fe-from button").forEach(x => x.addEventListener("click", () => { from = x.dataset.v; box.querySelectorAll("#fe-from button").forEach(y => y.classList.toggle("on", y === x)); }));
    const toI = box.querySelector("#fe-to");
    toI.addEventListener("input", () => { const c = toI.value.trim().toUpperCase(); box.querySelector("#fe-toname").textContent = /^[A-Z]{3}$/.test(c) ? airFull(c) : "三個英文字母，例如 KIX"; });
    box.querySelector("#fe-go").addEventListener("click", () => {
      const to = toI.value.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(to) || to === from) { toast("到達機場要填三個英文字母，例如 KIX"); return; }
      const v = id => { const x = box.querySelector(id).value; return /^\d{2}:\d{2}$/.test(x) ? x : ""; };
      const old = T.flightPlan, route = old ? `${old.from}→${old.to}` : "";
      const N = Object.assign({}, old || {min: 0, max: 0, airline: "", direct: false, bag: "", note: "", src: "guess"}, {from, to, fromName: airFull(from),
        toName: to === (old && old.to) ? old.toName : airFull(to), outDep: v("#fe-od"), outArr: v("#fe-oa"), backDep: v("#fe-bd"), backArr: v("#fe-ba")});
      if (to !== (old && old.to)) N.toPos = AIRPORTS[to] ? {lat: AIRPORTS[to][2], lng: AIRPORTS[to][3]} : null;
      if (old && route && route !== `${from}→${to}`) N.priceRoute = N.priceRoute || route;   // 票價是舊航線估的
      N.guess = !!(old && old.guess) && !v("#fe-od");
      T.flightPlan = flGuessTimes(T, N);
      sheetClose(); snapshot("改航班");
      applyFlights(T, true);
      edited(route && route !== `${from}→${to}` ? `航班改成 ${from} → ${to}，時間已重算` : "航班時間改好了，行程已重算", {fit: true});
      if (!N.toPos) geoFix(T);
    });
  });
}
function flOpen(site) {   // 在 App 裡開機票網頁（只給使用者看，不讀頁面內容）；舊版或電腦上用瀏覽器
  const T = S.trip; if (!T) return;
  const L = flightLinks(T), sk = site === "sk" && !!L.sk, url = sk ? L.sk : L.g;
  S.flSite = sk ? "sk" : "g";
  if (window.AndroidBridge && AndroidBridge.openWeb) AndroidBridge.openWeb(url, S.flSite, T.id, isDark());
  else openUrl(url);
}
function flOwnSave(o) {   // 自己在網站看到的每人來回票價：存進機票、算進預算
  o = typeof o === "string" ? JSON.parse(o) : o || {};
  const T = o.tid && (!S.trip || S.trip.id !== o.tid) ? getTrips().find(x => x.id === o.tid) : S.trip;
  if (!T) return "no-trip";
  const price = Math.round(num(String(o.price || "").replace(/[,，\s]/g, "")));
  if (!(price >= 1000 && price <= 400000)) return "bad-price";
  const L = flightLinks(T), site = o.site === "sk" ? "Skyscanner" : o.site === "g" ? "Google 機票" : "";
  const it = {airline: String(o.airline || "").trim().slice(0, 24) || "自己查到的票價", from: L.from, to: L.to || "", min: price, max: price, direct: false, bag: "",
    note: site ? `在 ${site}${site === "Skyscanner" ? " " : ""}看到的` : "", src: "own", at: Date.now()};
  if (!T.flights || !Array.isArray(T.flights.items)) T.flights = Object.assign(T.flights || {}, {items: [], pick: -1, tip: "", sources: [], queries: [], grounded: false, at: Date.now(), dates: flDates(T)});
  const F = T.flights;
  F.items = F.items.filter(x => x.src !== "own"); F.items.unshift(it); F.pick = 0; delete F.err;
  persist(T, true);
  if (S.trip === T && S.view === "trip") keepScroll();
  return "ok";
}
window.flOwnSave = flOwnSave;
function flPriceNow(tid) {   // 記票價的輸入框預設值：自己記過的，否則 AI 估的
  const T = tid && (!S.trip || S.trip.id !== tid) ? getTrips().find(x => x.id === tid) : S.trip;
  const pp = T && flPP(T), F = T && T.flights, x = F && F.items && F.items[F.pick];
  return pp ? {v: Math.round(pp.v / 100) * 100, own: !!pp.own, airline: x && x.src !== "plan" && x.airline !== "自己查到的票價" ? x.airline : ""} : {v: 0, own: false, airline: ""};
}
window.flPriceNow = flPriceNow;
function flOwnSheet() {
  const T = S.trip; if (!T) return;
  const L = flightLinks(T), cur = flPriceNow(T.id);
  sheetOpen("記下看到的票價", `
    <div class="flform">
      <p class="hint" style="margin-top:0">${esc(L.from)} → ${esc(L.to || "")} · ${cur.v && !cur.own ? "先填好 AI 估的價格；跟你在網站看到的差很多再改。" : "填你在 Google 機票、Skyscanner 或航空公司網站看到的價格。"}</p>
      <label>每人來回票價（新台幣）</label>
      <input class="inp" id="fo-p" type="number" inputmode="numeric" min="1000" max="400000" step="1" value="${cur.v || ""}" placeholder="例如 12800">
      <label>航空公司（可不填）</label>
      <input class="inp" id="fo-a" maxlength="24" value="${esc(cur.airline)}" placeholder="例如 台灣虎航">
      <p class="hint">按「記進預算」後會乘上人數算進預算，並標明是你自己輸入的。</p>
      <button class="btn main" id="fo-go">記進預算</button>
    </div>`, box => {
    const pI = box.querySelector("#fo-p"); setTimeout(() => pI.focus(), 60);
    box.querySelector("#fo-go").addEventListener("click", () => {
      const r = flOwnSave({tid: T.id, price: pI.value, airline: box.querySelector("#fo-a").value, site: S.flSite || ""});
      if (r === "bad-price") { toast("票價填每人來回的新台幣，例如 12800"); return; }
      sheetClose(); toast(`記好了：每人 NT$${money(T.flights.items[0].min)}，算進預算`);
    });
  });
}
function flightLinks(T) {   // 不用 AI：帶航線、日期、人數開 Google 機票、Skyscanner
  const F = T.flights || {}, P = T.flightPlan || {}, f = formFrom(T.form || {});
  const d1 = T.date, d2 = T.date ? addDays(T.date, T.days.length - 1) : "";
  const from = P.from || F.from || homeAirFor(T), to = P.to || F.to || destAir(T);
  const ad = Math.max(1, f.adults + f.elders), ch = f.kids + f.babies;
  const q = `Flights from ${from} to ${to || (T.dest ? T.dest.name : "")}${d1 ? ` on ${d1} through ${d2}` : ""} for ${ad} adult${ad > 1 ? "s" : ""}${ch ? ` and ${ch} child${ch > 1 ? "ren" : ""}` : ""}`;
  const g = `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}&hl=zh-TW&curr=TWD`;
  const ymd = x => x ? x.slice(2).replace(/-/g, "") : "";
  const ages = [...Array(f.kids).fill(8), ...Array(f.babies).fill(1)];
  const sk = /^[A-Z]{3}$/.test(from) && /^[A-Z]{3}$/.test(to || "")
    ? `https://www.skyscanner.com.tw/transport/flights/${from.toLowerCase()}/${to.toLowerCase()}/${d1 ? `${ymd(d1)}/${ymd(d2)}/` : ""}?adultsv2=${ad}${ages.length ? `&childrenv2=${ages.join("|")}` : ""}&cabinclass=economy&currency=TWD` : "";
  return {g, sk, from, to, ad, ch};
}
function flightHtml(T) {
  const F = T.flights, L = flightLinks(T), f = formFrom(T.form || {}), P = T.flightPlan;
  let h = `<div class="blk"><h3>機票<small>來回、每人、經濟艙</small></h3>`;
  if (S.flbusy) h += `<div class="box"><div class="okbox" style="margin:0"><span class="dots"><i></i><i></i><i></i></span>&nbsp; 正在查機票價格…</div></div>`;
  else if (F && F.items && F.items.length) {
    const at = new Date(F.at), atTxt = `${at.getMonth() + 1}/${at.getDate()} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
    const ai = F.items.some(x => x.src !== "own");
    const lab = !ai ? "✍️ 你自己記的票價，訂票前再確認一次" : F.est ? "🤖 規劃行程時 AI 估的價格，不是即時票價" : F.grounded ? "🔎 網路搜尋整理，不是即時票價" : F.fb ? `🤖 ${F.fb}，這是 AI 的估計，不是即時票價` : "🤖 沒查到網路資料，這是 AI 的估計";
    h += `<div class="box flbox"><div class="flwarn">${esc(lab)}${ai ? ` · ${F.est ? "估計時間" : "查詢時間"} ${atTxt}` : ""}${F.dates ? ` · ${esc(F.dates)}` : ""}</div>`;
    if (P && P.priceRoute && F.est) h += `<div class="flwarn">改過機場：價格是原本 ${esc(P.priceRoute.replace("→", " → "))} 的估計，可以按「幫我查機票」重查</div>`;
    const low = Math.min(...F.items.map(x => x.min));
    F.items.forEach((x, i) => {
      const on = F.pick === i;
      const own = x.src === "own", oa = own && x.at ? new Date(x.at) : null;
      h += `<div class="fl ${on ? "on" : ""} ${own ? "own" : ""}"><div class="grow"><div class="t">${esc(x.airline)}${own ? `<span class="owntag">自己輸入</span>` : F.items.length > 1 && x.min === low ? `<span class="cheap">最便宜</span>` : ""}</div>
        <div class="s">${esc(x.from)} → ${esc(x.to)} · ${own ? `${oa ? `${oa.getMonth() + 1}/${oa.getDate()} ${pad(oa.getHours())}:${pad(oa.getMinutes())} ` : ""}你自己記的` : `${x.direct ? "直飛" : "要轉機"}${x.bag ? ` · ${esc(x.bag)}` : ""}`}</div>${x.note ? `<div class="m">${esc(x.note)}</div>` : ""}</div>
        <div class="fp"><b>NT$${money(x.min)}${x.max > x.min ? `～${money(x.max)}` : ""}</b><button class="linkbtn" data-act="fl-pick" data-i="${i}">${on ? "✓ 算進預算" : "算進預算"}</button></div></div>`;
    });
    if (F.tip) h += `<div class="m" style="margin-top:8px">💡 ${esc(F.tip)}</div>`;
    if (F.sources && F.sources.length) h += `<div class="flsrc">資料來源：${F.sources.slice(0, 6).map(s => esc(s)).join("、")}</div>`;
    if (F.queries && F.queries.length) h += `<div class="flq">${F.queries.slice(0, 3).map((q, i) => `<button class="qchip" data-act="fl-q" data-i="${i}">🔍 ${esc(q)}</button>`).join("")}</div>`;
    h += `<div class="acts"><button class="btn line small" data-act="fl-go" ${S.abort ? "disabled" : ""}>${F.est ? "幫我查機票（用 AI）" : "重新查（用 AI）"}</button></div></div>`;
  } else {
    h += `<div class="box dash"><div class="lodge"><div class="bed fl"><span>✈️</span></div><div class="grow"><div class="t">查比較便宜的機票</div><div class="s">讓 AI 用 Google 搜尋整理${T.date ? "出發那幾天" : "這個航線"}的來回票價；搜尋不能用時改給 AI 估的價格。${T.date ? "" : "加上日期會比較準。"}</div></div></div>
      <div class="acts"><button class="btn line small" data-act="fl-go" ${S.abort ? "disabled" : ""}>幫我查機票（用 AI）</button>${T.date ? "" : `<button class="btn line small" data-act="set-date">選日期</button>`}</div></div>`;
  }
  if (F && F.err) h += `<p class="hint flerr">${esc(F.err)}</p>`;
  const route = `${L.from} → ${L.to || (T.dest ? T.dest.name : "")}${T.date ? ` · ${dateLabel(T.date).replace(/（.）/, "")}～${dateLabel(addDays(T.date, T.days.length - 1)).replace(/（.）/, "")}` : ""} · ${whoText(f, "、") || L.ad + " 人"}`;
  h += `<div class="box flnow"><div class="t">看即時票價（不用 AI 額度）</div><div class="s">${esc(route)}</div>
    <div class="acts"><button class="btn main small" data-act="fl-open" data-v="g">Google 機票</button>${L.sk ? `<button class="btn line small" data-act="fl-open" data-v="sk">Skyscanner</button>` : ""}</div>
    <div class="s" style="margin-top:8px">預算先用 AI 估的票價。${window.AndroidBridge && AndroidBridge.openWeb ? "在 App 裡打開網頁看即時價，差很多時按「把票價記進預算」改成你看到的。" : "看到即時價跟估的差很多，回來按「記下看到的票價」改。"}</div>
    <div class="acts"><button class="btn line small" data-act="fl-own">✍️ 記下看到的票價</button>${hasFl(T) ? `<button class="linkbtn" data-act="fl-edit">改航班時間、機場</button>` : `<button class="btn line small" data-act="fl-add">把航班加進行程</button>`}</div></div>`;
  return h + `<p class="hint">價格會變，訂票前以航空公司或訂票網站當下的價格為準。</p></div>`;
}
function flightPrompt(T, search) {
  const f = formFrom(T.form || {}), P = T.flightPlan;
  const d1 = T.date, d2 = T.date ? addDays(T.date, T.days.length - 1) : "";
  const route = P ? `從 ${P.from}（${P.fromName}）飛 ${P.to}（${P.toName}）` : `從台灣離出發地最近、最方便的機場（通常是桃園 TPE，${homeAirSet() === "auto" ? "南部的人可以用高雄 KHH" : `使用者選 ${homeAirSet()}`}）出發，飛到離目的地最近的機場`;
  return `我要從台灣${T.form && T.form.origin ? `（住在${T.form.origin}附近）` : ""}去${T.dest.name}${T.dest.country && T.dest.country !== T.dest.name ? `（${T.dest.country}）` : ""}玩，${d1 ? `${d1} 去、${d2} 回` : `日期還沒定，查最近一兩個月一般的價格`}，${whoText(f, "、")}。
${search ? "請用 Google 搜尋，找出比較便宜的來回機票（經濟艙）" : "你這次不能上網搜尋：請用你知道的這條航線一般的價格，估計比較便宜的來回機票（經濟艙）"}，${route}。廉價航空和一般航空都要看。
只輸出 JSON Lines，一行一個 JSON，不要其他文字、不要 \`\`\`：
- 3～5 行 {"k":"flight","airline":"航空公司（中文名）","from":"出發機場三碼","to":"到達機場三碼","price_min":每人來回最低新台幣整數,"price_max":每人來回一般新台幣整數,"direct":true 或 false,"bag":"有沒有含託運行李，10 個字內","note":"為什麼便宜或要注意什麼，20 個字內"}，從便宜排到貴
- 1 行 {"k":"fl_tip","tip":"什麼時候買、哪天飛比較便宜，30 個字內"}
${search ? "價格寫你在搜尋結果看到的，換算成新台幣；看不到就寫你估的，" : "只寫你確定有飛這條航線的航空公司，"}不要亂編航空公司。`;
}
async function flightSearch() {   // 先用 Google 搜尋；搜尋不能用（429 等）就改不搜尋、給 AI 估計；整個只算 1 次
  const T = S.trip; if (!T || S.abort || !T.dest) return;
  const key = getKey(); if (!key) { toast("要先在設定貼上 Gemini 金鑰"); go("settings"); renderSettings(); return; }
  if (!takeUsage()) { toast(`今天已經用 AI ${AI_PER_DAY} 次了，明天再查；Google 機票、Skyscanner 按鈕不用額度`); return; }
  const ac = new AbortController(); S.abort = ac; S.flbusy = true; renderTrip();
  const body = (m, search) => JSON.stringify(Object.assign({contents: [{role: "user", parts: [{text: flightPrompt(T, search)}]}]}, search ? {tools: [{google_search: {}}]} : {},
    {generationConfig: Object.assign({temperature: 0.2, maxOutputTokens: 2048}, AI_THINK[m] ? {thinkingConfig: AI_THINK[m]} : {})}));
  const Q = {day: false, sec: 0, n429: 0, other: "", key: false, abort: false};
  const tryAll = async search => {
    for (const m of AI_MODELS) {
      if (AI_GONE.has(m)) continue;
      let r;
      try { r = await netRequest("POST", AI_ONE(m), key, body(m, search), ac.signal); } catch (e) { if (e.name === "AbortError") { Q.abort = true; return null; } Q.other = "連不到 Gemini，看看網路"; continue; }
      if (r.status === 404) AI_GONE.add(m);
      if (r.status === 401 || r.status === 403 || (r.status === 400 && /API.?key|API_KEY/i.test(r.text || ""))) { Q.key = true; return null; }
      if (r.status === 429) { const q = quotaKind(r.text); Q.n429++; if (q.day) Q.day = true; else Q.sec = Math.max(Q.sec, r.retry || q.sec || 60); continue; }
      if (r.status !== 200) { if ([500, 502, 503, 504].includes(r.status)) Q.busy = true; else Q.other = r.status ? "AI 這次沒有回應" : "連不到 Gemini，看看網路"; continue; }
      try { const j = JSON.parse(r.text), o = flightParse(j); if (o && o.items.length) { AI_LAST = m; return o; } Q.other = "AI 回的內容讀不懂"; } catch (e) { Q.other = "AI 回的格式不對"; }
    }
    return null;
  };
  let out = await tryAll(true), fb = "";
  if (!out && !Q.key && !Q.abort) {
    const why = Q.n429 ? (Q.day ? "Google 搜尋今天的免費額度用完了" : "Google 搜尋每分鐘的次數到上限") : "這次沒辦法用 Google 搜尋";
    Q.day = false; Q.sec = 0; const n0 = Q.n429; Q.n429 = 0;
    out = await tryAll(false);
    if (out) fb = why; else if (!Q.n429 && n0) Q.n429 = n0;
  }
  S.abort = null; S.flbusy = false;
  if (S.trip !== T || Q.abort) { if (S.trip === T) renderTrip(); return; }
  if (out) {
    const old = T.flights;
    T.flights = Object.assign(out, {at: Date.now(), dates: flDates(T), fb, est: false});
    if (fb) T.flights.grounded = false;
    const own = old && old.items && old.items.find(x => x.src === "own"), ownOn = own && old.pick >= 0 && old.items[old.pick] === own;
    if (ownOn) T.flights.pick = -1;
    else if (old && old.pick >= 0 && old.items && old.items[old.pick]) { const j = out.items.findIndex(x => x.airline === old.items[old.pick].airline); T.flights.pick = j >= 0 ? j : 0; }   // 原本有算進預算：換成新的
    if (own) { T.flights.items.unshift(own); T.flights.pick = ownOn ? 0 : T.flights.pick >= 0 ? T.flights.pick + 1 : -1; }   // 自己記的票價留著
    if (T.flightPlan) delete T.flightPlan.priceRoute;
    persist(T); renderTrip();
    toast(fb ? `${fb}，先給你 AI 估的 ${out.items.length} 個價格` : `找到 ${out.items.length} 個機票選擇${out.grounded ? "" : "（AI 估計）"}`);
  } else {
    const err = Q.key ? "Gemini 金鑰不對，去設定看看"
      : Q.n429 ? quotaText(Q.sec ? {sec: Q.sec} : {day: true}) + " 現在可以直接按下面的 Google 機票或 Skyscanner 看即時票價，不用額度。"
      : Q.busy ? "Gemini 現在太忙，過幾分鐘再按「幫我查機票」。現在可以直接按下面的 Google 機票或 Skyscanner 看即時票價，不用額度。"
      : (Q.other || "這次沒查到機票") + "。可以再試一次，或直接按 Google 機票、Skyscanner 看。";
    T.flights = Object.assign(T.flights || {items: [], pick: -1}, {err});
    if (!T.flights.items) T.flights.items = [];
    persist(T); renderTrip(); toast(Q.n429 ? (Q.sec ? "每分鐘次數到上限，等一下再查" : "今天的 AI 額度用完了") : Q.busy ? "Gemini 現在太忙，等幾分鐘再查" : err);
  }
}
function flightParse(res) {
  const c = res && res.candidates && res.candidates[0]; if (!c) return null;
  const text = ((c.content && c.content.parts) || []).map(p => p.text || "").join("");
  const items = []; let tip = "";
  text.split(/\n+/).forEach(line => {
    const m = line.match(/\{.*\}/); if (!m) return;
    let o; try { o = JSON.parse(m[0]); } catch (e) { return; }
    if (o.k === "fl_tip") { tip = String(o.tip || "").slice(0, 60); return; }
    if (o.k !== "flight") return;
    const min = Math.round(num(o.price_min)), max = Math.max(min, Math.round(num(o.price_max)));
    const air = String(o.airline || "").trim().slice(0, 24);
    if (!air || min < 1000 || min > 400000) return;
    items.push({airline: air, from: String(o.from || "").toUpperCase().slice(0, 3), to: String(o.to || "").toUpperCase().slice(0, 3), min, max, direct: o.direct === true || o.direct === "true", bag: String(o.bag || "").slice(0, 16), note: String(o.note || "").slice(0, 40)});
  });
  items.sort((a, b) => a.min - b.min);
  const g = c.groundingMetadata || {};
  const chunks = (g.groundingChunks || []).map(x => x.web && x.web.title ? String(x.web.title).slice(0, 40) : "").filter(Boolean);
  const sources = [...new Set(chunks)];
  const queries = (g.webSearchQueries || []).map(q => String(q).slice(0, 60));
  const top = items.slice(0, 5);
  return {items: top, tip, sources, queries, grounded: !!(sources.length || queries.length), pick: -1,
    from: (top.find(x => /^[A-Z]{3}$/.test(x.from)) || {}).from || "", to: (top.find(x => /^[A-Z]{3}$/.test(x.to)) || {}).to || ""};
}

function homeAirCard() {
  const v = homeAirSet();
  return IOS.group("出國的出發機場", `<div class="seg">${[["auto", "自動"], ...HOME_AIRS.map(c => [c, airShort(c)])].map(([c, n]) => `<button class="${v === c ? "on" : ""}" data-act="home-air" data-v="${c}">${n}</button>`).join("")}</div>`,
      "規劃出國行程時，第 1 天第一站是從這個機場出發的航班。自動：照你填的出發地選最近、有飛那條航線的機場（台南、高雄、屏東一帶用高雄 KHH，沒有航線就用桃園）。", "pad");
}

/* ===== 旅途中分頁 ===== */
function goHtml() {
  const T = S.trip, k = kitOf(T), c = ctryOf(T), n = T.days.length, ix = tripDayIdx(T);
  let di = 0, head = "", sub = "";
  if (ix === null) { head = "還沒設日期"; sub = "加上出發日期，這裡會自動跳到今天的行程"; }
  else if (ix < 0) { head = `還有 ${-ix} 天出發`; sub = `${dateLabel(T.date)} 出發，先看第 1 天`; }
  else if (ix >= n) { head = "這趟旅程結束了"; sub = "記帳、筆記都還留著"; di = n - 1; }
  else { di = ix; head = `旅程進行中 · 第 ${ix + 1} 天`; sub = T.date ? dateLabel(addDays(T.date, ix)) : ""; }
  if (S.day !== di) { S.day = di; S.godraw = true; }
  const d = T.days[di], W = wxFor(T, di);
  let h = `<div class="gohead"><div><div class="gh">${esc(head)}</div><div class="gs">${esc(sub)}${W ? ` · ${WXC(W.code)[0]} ${W.min}～${W.max}°` : ""}</div></div>`;
  if (c && c.tz && c.tz !== "Asia/Taipei") h += `<div class="clk"><span>當地 <b>${clockIn(c.tz)}</b></span><span>台灣 <b>${clockIn("Asia/Taipei")}</b></span></div>`;
  h += `</div>`;
  if (ix === null) h += `<div class="box dash"><div class="lodge"><div class="grow s">選好日期後，下一站倒數、每天的出門檢查會跟著日期走。</div><button class="btn line small" data-act="set-date">選日期</button></div></div>`;
  // 下一站
  if (d && d.stops.length) {
    const tm = dayTimes(T, di), now = ix === di ? nowMin() : -1;
    let ni = tm.list.findIndex(t => t.dep > now); if (ni < 0) ni = -1;
    if (ni >= 0) {
      const s = d.stops[ni], t = tm.list[ni], ty = typeOf(s.type);
      const left = now >= 0 ? t.go - now : null;
      const how = d.mode === "drive" ? "🚗 開車" : s.leg.w ? "🚶 走路" : t.tr ? `🚇 ${esc(t.tr.line || "大眾運輸")}` : s.leg.ride && s.leg.ride.find(r => r.m !== "walk") ? `🚇 ${esc(s.leg.ride.find(r => r.m !== "walk").line || "大眾運輸")}` : "🚇 大眾運輸";
      h += `<div class="box nextc"><div class="nlbl">${now >= t.arr ? "現在這站" : "下一站"}${ni === 0 ? " · 今天第一站" : ""}</div>
        <div class="nrow">${tileHtml(s)}<div class="grow"><div class="t">${esc(s.name)}</div><div class="s">${esc(ty.ico)} ${esc(s.type)} · ${hhmm(t.arr)} 到 · 停留 ${dur(s.stay)}</div></div></div>
        <div class="ngo"><span>${how} · ${hhmm(t.go)} 出發</span><b id="go-cd">${left === null ? "" : left > 10 ? `還有 ${dur(left)}` : left > 0 ? `${left} 分後出發` : now < t.arr ? "在路上" : `在這站，${hhmm(t.dep)} 離開`}</b></div>
        <div class="acts"><button class="btn main small" data-act="nav" data-i="${ni}">導航</button><button class="btn line small" data-act="go-stop" data-i="${ni}">看行程</button></div></div>`;
    } else h += `<div class="box"><div class="s">今天的站都走完了 🎉 ${lodgeFor(T, di) ? `今晚住 ${esc(lodgeFor(T, di).area)}` : ""}</div></div>`;
  }
  // 出門檢查（每天各自打勾）
  const items = checkItems(T, di), key = T.date ? addDays(T.date, di) : `d${di}`, on = k.chk[key] || {}, done = items.filter(x => on[x]).length;
  h += `<div class="blk"><h3>出門檢查<small>${done} / ${items.length}</small></h3><div class="box"><div class="packbar"><i style="width:${items.length ? done / items.length * 100 : 0}%"></i></div>`;
  if (W) h += `<div class="wear">${WXC(W.code)[0]} ${WXC(W.code)[1]} ${W.min}～${W.max}° · 降雨 ${W.pop}%：穿${esc(wearTip(W))}</div>`;
  items.forEach(x => { h += `<button class="pack ${on[x] ? "on" : ""}" data-act="kit-chk" data-k="${esc(key)}" data-t="${esc(x)}"><span class="cb">✓</span><span class="tx">${esc(x)}</span>${k.chkx.includes(x) ? `<span class="x" data-act="kit-chk-del" data-t="${esc(x)}" aria-label="刪除">✕</span>` : ""}</button>`; });
  h += `<div class="addline"><input class="inp" id="chk-new" maxlength="20" placeholder="每天都要帶的，例如 眼鏡" enterkeyhint="done"><button class="btn main small" data-act="kit-chk-add">加入</button></div></div></div>`;
  // 工具格
  const ex = expSum(T), tx = k.tix.filter(t => tixToday(t)).length;
  h += `<div class="kgrid">
    <button class="ktile red" data-act="kit-sos"><span class="ke">🆘</span><b>緊急資訊</b><small>${c ? c.sos.slice(0, 2).map(x => x[0]).join(" / ") : "當地緊急電話"}</small></button>
    ${c && c.lang && PHRASES[c.lang] ? `<button class="ktile" data-act="kit-ph"><span class="ke">💬</span><b>${PHRASES[c.lang].name}常用句</b><small>點一下放大給店員看</small></button>` : c && c.lang ? `<button class="ktile" data-act="kit-ph"><span class="ke">💬</span><b>翻譯</b><small>打中文翻成當地話</small></button>` : ""}
    <button class="ktile" data-act="kit-exp"><span class="ke">💰</span><b>記帳</b><small>${ex.n ? `${ex.n} 筆${ex.miss < ex.n ? ` · 約 NT$${money(Math.round(ex.nt))}${ex.miss ? "＋" : ""}` : ""}` : "還沒記"}</small></button>
    ${c && c.cur !== "TWD" ? `<button class="ktile" data-act="kit-fx"><span class="ke">💱</span><b>匯率</b><small>${fxNow(T) ? `1 ${c.cur} ≈ NT$${fxNow(T).r.toFixed(fxNow(T).r < 0.1 ? 4 : 3)}` : "點一下查"}</small></button>` : ""}
    <button class="ktile" data-act="kit-split"><span class="ke">👥</span><b>多人分帳</b><small>${typeof splitTileText === "function" ? splitTileText(T) : "誰付了、誰該給誰"}</small></button>
    <button class="ktile" data-act="kit-tix"><span class="ke">🎫</span><b>票券</b><small>${k.tix.length ? `${k.tix.length} 張${tx ? ` · 今天能用 ${tx} 張` : ""}` : "周遊券、門票、車票"}</small></button>
    ${typeof goExtraTiles === "function" ? goExtraTiles(T) : ""}
    <button class="ktile" data-act="kit-note"><span class="ke">📝</span><b>筆記</b><small>${k.note ? esc(k.note.split("\n")[0].slice(0, 14)) : "快速記一下"}</small></button>
  </div>`;
  if (c && c.plug) h += `<p class="hint">🔌 ${esc(c.n)}插座：${esc(c.plug)}</p>`;
  fxKick(T);
  return h;
}
function checkItems(T, di) {
  const k = kitOf(T), abroad = T.dest && !isTW(T.dest), W = wxFor(T, di), n = T.days.length;
  const out = ["手機", "錢包", "行動電源和充電線", "鑰匙或飯店房卡"];
  if (abroad) out.splice(1, 1, "護照", "錢包和當地貨幣");
  if (T.mode !== "drive" || (T.days[di] && T.days[di].mode !== "drive")) out.push("交通卡或票券");
  if (T.days[di] && T.days[di].mode === "drive") out.push("駕照" + (abroad ? "和國際駕照" : ""));
  out.push(W && W.pop >= 30 ? "雨傘（降雨 " + W.pop + "%）" : "折傘", "水壺");
  const L1 = lodgeFor(T, di - 1), L2 = lodgeFor(T, di);
  if (di === n - 1 && n > 1) out.push(abroad ? "回程：護照、退稅單、行李都帶齊" : "退房：行李都帶齊");
  else if (di > 0 && L1 && L2 && L1.area !== L2.area) out.push("換住宿：退房、寄放的行李記得拿");
  return [...out, ...k.chkx];
}
function expSum(T) { const k = kitOf(T); let nt = 0, miss = 0; k.exp.forEach(e => { const v = toNT(T, e); if (v != null) nt += v; else miss++; }); return {n: k.exp.length, nt, miss}; }
let fxAsk = 0;
function fxKick(T) {   // 出國行程打開「旅途中」：匯率太舊就背景更新一次，更新到就重畫
  const c = ctryOf(T); if (!c || c.cur === "TWD" || Date.now() - fxAsk < 60e3) return;
  const F = load("yizhan.v1.fx", null); if (F && Date.now() - F.at < 12 * 3600e3) return;
  fxAsk = Date.now();
  fxRefresh(false).then(F2 => { if (F2 && (!F || F2.at !== F.at) && S.trip === T && S.tab === "go" && S.view === "trip" && !$("#sheet").classList.contains("on")) keepScroll(); });
}
function tixToday(t) { const d = today(); return !t.used && (!t.from || t.from <= d) && (!t.to || t.to >= d); }

/* --- 緊急資訊 --- */
function sosSheet() {
  const T = S.trip, k = kitOf(T), c = ctryOf(T), ix = tripDayIdx(T), di = ix != null && ix >= 0 && ix < T.days.length ? ix : 0;
  const L = lodgeFor(T, di), H = typeof hotelPick === "function" ? hotelPick(T, di + 1) : null;
  let h = `<div class="sosgrid">${(c ? c.sos : [["112", "手機緊急求助"]]).map(x => telBtn(x[0], x[1])).join("")}</div>`;
  if (!c) h += `<p class="hint">不確定這個地方的緊急電話，手機撥 112 在多數國家都能接到緊急求助，出發前請再查一次。</p>`;
  if (T.dest && !isTW(T.dest)) h += `<div class="box" style="margin-top:12px"><div class="t" style="font-size:14.5px">外交部旅外國人緊急聯絡</div><div class="s">遇到護照遺失、意外、被捕等急難，可以打 24 小時專線。出發前到外交部領事事務局網站確認號碼。</div><div class="acts">${telBtn("+886-800-085-095", "外交部緊急聯絡中心")}</div></div>`;
  h += `<div class="box"><div class="t" style="font-size:14.5px">今晚住宿</div><div class="s">${H ? esc(H.name) + (H.local && H.local !== H.name ? `（${esc(H.local)}）` : "") : L ? esc(L.area) : "這天沒有住宿"}</div>${H || L ? `<div class="acts"><button class="btn line small" data-act="kit-hotel-map" data-i="${di}">在地圖看</button></div>` : ""}</div>
    <label class="field"><span>緊急聯絡人（家人朋友）</span><input class="inp" id="sos-who" maxlength="30" value="${esc(k.sos.who || "")}" placeholder="例如 媽媽"></label>
    <label class="field"><span>他的電話</span><input class="inp" id="sos-tel" maxlength="24" inputmode="tel" value="${esc(k.sos.tel || "")}" placeholder="+886 9xx xxx xxx"></label>
    <label class="field"><span>旅平險／不便險 24 小時電話</span><input class="inp" id="sos-ins" maxlength="24" inputmode="tel" value="${esc(k.sos.ins || "")}" placeholder="保單上的海外急難電話"></label>
    <label class="field"><span>其他（過敏、血型、常吃的藥）</span><input class="inp" id="sos-note" maxlength="80" value="${esc(k.sos.note || "")}"></label>
    <div class="acts" style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">${k.sos.tel ? telBtn(k.sos.tel, k.sos.who || "緊急聯絡人") : ""}${k.sos.ins ? telBtn(k.sos.ins, "保險公司") : ""}</div>
    <button class="btn main wide" id="sos-save" style="margin-top:14px">存起來</button>
    <p class="hint">點號碼會打開撥號畫面，要不要撥由你決定。這些資料只存在這支手機。</p>`;
  sheetOpen("🆘 緊急資訊", h, box => {
    box.querySelector("#sos-save").addEventListener("click", () => {
      ["who", "tel", "ins", "note"].forEach(f => { k.sos[f] = box.querySelector("#sos-" + f).value.trim(); });
      persist(T, true); sheetClose(); toast("緊急資訊存好了");
    });
  });
}
/* --- 常用句、翻譯 --- */
function phSheet() {
  const T = S.trip, c = ctryOf(T), P = c && PHRASES[c.lang];
  let h = "";
  if (P) h += `<p class="s" style="margin:0 0 10px">點一句會放大，直接給店員或司機看。</p><div class="phl">${P.rows.map((r, i) => `<button class="ph" data-act="kit-big" data-i="${i}"><span class="z">${esc(r[0])}</span><b>${esc(r[1])}</b>${r[2] ? `<small>${esc(r[2])}</small>` : ""}</button>`).join("")}</div>`;
  h += `<label class="field"><span>想說別的？打中文，用 Google 翻譯</span><input class="inp" id="tr-in" maxlength="200" placeholder="例如 我想要靠窗的位子"></label><button class="btn line wide" id="tr-go" style="margin-top:10px">翻成${P ? P.name.replace("文", "") + "文" : "當地話"}</button>`;
  sheetOpen(`💬 ${P ? P.name + "常用句" : "翻譯"}`, h, box => {
    box.querySelector("#tr-go").addEventListener("click", () => {
      const v = box.querySelector("#tr-in").value.trim(); if (!v) return;
      openUrl(`https://translate.google.com/?sl=zh-TW&tl=${TL[c && c.lang] || "en"}&text=${encodeURIComponent(v)}&op=translate`);
    });
  });
}
function bigPhrase(i) {
  const c = ctryOf(S.trip), P = c && PHRASES[c.lang]; if (!P || !P.rows[i]) return;
  const r = P.rows[i];
  let o = $("#bigph"); if (!o) { o = document.createElement("div"); o.id = "bigph"; document.body.appendChild(o); o.addEventListener("click", () => o.classList.remove("on")); }
  o.innerHTML = `<div class="bp-in"><b>${esc(r[1])}</b>${r[2] ? `<small>${esc(r[2])}</small>` : ""}<span>${esc(r[0])}</span><em>點一下關閉</em></div>`;
  o.classList.add("on");
}
/* --- 記帳 --- */
const EXP_CAT = ["吃飯", "交通", "門票", "伴手禮", "購物", "住宿", "其他"];
const EXP_PAY = ["現金", "信用卡", "交通卡", "其他"];
function expSheet(edit) {
  const T = S.trip, k = kitOf(T), c = ctryOf(T), local = c && c.cur !== "TWD" ? c : null;
  const ix = tripDayIdx(T), defDay = T.date ? (ix != null && ix >= 0 && ix < T.days.length ? today() : T.date) : today();
  const E = edit || {cur: local && S.expCur !== "TWD" ? local.cur : "TWD", cat: "吃飯", pay: S.expPay || "現金", d: defDay, tax: false};
  const fx = fxNow(T);
  let h = `<div class="expadd"><div class="amt"><div class="seg2">${local ? `<button class="${E.cur === local.cur ? "on" : ""}" data-cur="${local.cur}">${esc(local.sym)} ${local.cur}</button>` : ""}<button class="${E.cur === "TWD" ? "on" : ""}" data-cur="TWD">NT$</button></div>
    <input class="inp big" id="ex-a" inputmode="decimal" maxlength="12" placeholder="金額" value="${E.a || ""}"></div>
    <div class="chips sm" id="ex-cat">${EXP_CAT.map(x => `<button class="chip ${E.cat === x ? "on" : ""}" data-v="${x}">${x}</button>`).join("")}</div>
    <div class="chips sm" id="ex-pay" style="margin-top:8px">${EXP_PAY.map(x => `<button class="chip ${E.pay === x ? "on" : ""}" data-v="${x}">${x}</button>`).join("")}</div>
    ${typeof splitFields === "function" ? splitFields(T, E) : ""}
    <div class="exrow"><input class="inp" id="ex-n" maxlength="30" placeholder="備註，例如 一蘭拉麵" value="${esc(E.n || "")}"><input class="inp" id="ex-d" type="date" value="${esc(E.d)}"></div>
    ${local && local.tax ? `<label class="tchk"><input type="checkbox" id="ex-tax" ${E.tax ? "checked" : ""}> 免稅價</label>` : ""}
    <button class="btn main wide" id="ex-save" style="margin-top:10px">${edit ? "改好了" : "記一筆"}</button></div>`;
  const byDay = {};
  k.exp.forEach(e => { (byDay[e.d] = byDay[e.d] || []).push(e); });
  const days = Object.keys(byDay).sort().reverse(), tot = expSum(T);
  if (days.length) {
    h += `<div class="extot">合計約 <b>NT$${money(Math.round(tot.nt))}</b>${fx ? `<small>當地幣用 1 ${c.cur} ≈ NT$${fx.r.toFixed(fx.r < 0.1 ? 4 : 3)} 換算（${fx.src}）</small>` : local ? `<small>還沒有匯率，當地幣的花費沒算進合計</small>` : ""}</div>`;
    days.forEach(dd => {
      const list = byDay[dd]; let s = 0; list.forEach(e => { const v = toNT(T, e); if (v != null) s += v; });
      h += `<div class="exday"><span>${esc(dateLabel(dd))}</span><b>≈ NT$${money(Math.round(s))}</b></div>`;
      list.forEach(e => { h += `<div class="exi"><span class="c">${esc(e.cat)}</span><span class="grow">${esc(e.n || e.pay)}${e.tax ? " · 免稅" : ""}${e.n || e.by ? `<small>${esc(e.pay)}${typeof splitLine === "function" ? splitLine(T, e) : ""}</small>` : ""}</span><b>${e.cur === "TWD" ? "NT$" + money(e.a) : fmtAmt(local, e.a)}</b><button class="x" data-del="${e.id}" aria-label="刪除">✕</button></div>`; });
    });
    const C = tripCost(T);
    h += `<p class="hint">行程預算估計約 NT$${money(C.tot.total)}${C.tot.flight ? "（含機票）" : "（不含機票）"}，目前花了 ${Math.round(tot.nt / Math.max(1, C.tot.total) * 100)}%。</p>`;
  }
  sheetOpen("💰 記帳", h, box => {
    let cur = E.cur;
    const pick = (sel, fn) => box.querySelectorAll(sel).forEach(b => b.addEventListener("click", () => { box.querySelectorAll(sel).forEach(x => x.classList.remove("on")); b.classList.add("on"); fn(b); }));
    pick(".amt .seg2 button", b => { cur = b.dataset.cur; });
    pick("#ex-cat .chip", () => {}); pick("#ex-pay .chip", () => {});
    box.querySelector("#ex-save").addEventListener("click", () => {
      const a = Math.round(parseFloat(String(box.querySelector("#ex-a").value).replace(/[^\d.]/g, "")) * 100) / 100;
      if (!(a > 0)) { toast("先輸入金額"); return; }
      const o = {id: edit ? edit.id : uid(), a, cur, cat: box.querySelector("#ex-cat .chip.on")?.dataset.v || "其他", pay: box.querySelector("#ex-pay .chip.on")?.dataset.v || "現金",
        d: box.querySelector("#ex-d").value || today(), n: box.querySelector("#ex-n").value.trim().slice(0, 30), tax: !!(box.querySelector("#ex-tax") && box.querySelector("#ex-tax").checked)};
      if (typeof splitRead === "function" && !splitRead(box, o)) return;
      S.expCur = cur; S.expPay = o.pay;
      const j = k.exp.findIndex(x => x.id === o.id); if (j >= 0) k.exp[j] = o; else k.exp.push(o);
      persist(T, true); toast(`記好了：${o.cat} ${cur === "TWD" ? "NT$" + money(a) : fmtAmt(local, a)}`); expSheet(); if (S.tab === "go") renderTrip();
    });
    box.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", () => { k.exp = k.exp.filter(x => x.id !== b.dataset.del); persist(T, true); expSheet(); if (S.tab === "go") renderTrip(); }));
    if (typeof splitMount === "function") splitMount(box);
    if (local) fxRefresh(false).then(() => {});
  });
}
/* --- 匯率 --- */
async function fxSheet() {
  const T = S.trip, c = ctryOf(T), k = kitOf(T); if (!c || c.cur === "TWD") return;
  const draw = () => {
    const fx = fxNow(T), F = load("yizhan.v1.fx", null), net = F && F.rates && F.rates[c.cur] ? 1 / F.rates[c.cur] : null;
    const ex = [100, 1000, 5000, 10000].map(v => c.cur === "KRW" || c.cur === "VND" || c.cur === "IDR" ? v * 10 : c.cur === "JPY" ? v : v / 10);
    let h = fx ? `<div class="fxbig">1 ${c.cur} ≈ <b>NT$${fx.r.toFixed(fx.r < 0.1 ? 4 : 3)}</b><small>${fx.src}${fx.at ? ` · ${new Date(fx.at).toLocaleString("zh-TW", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"})} 更新` : ""}</small></div>
      <div class="fxtab">${ex.map(v => `<span>${fmtAmt(c, v)}</span><b>NT$${money(Math.round(v * fx.r))}</b>`).join("")}</div>` : `<p class="s">還沒拿到匯率，連上網路會自動更新，或在下面自己輸入。</p>`;
    h += `<label class="field"><span>換算器：當地幣</span><input class="inp" id="fx-cv" inputmode="decimal" maxlength="12" placeholder="${c.sym}"></label><div class="fxout" id="fx-out"></div>
      <label class="field"><span>用你換匯拿到的匯率（1 ${c.cur} 是多少台幣，空白＝用網路匯率）</span><input class="inp" id="fx-my" inputmode="decimal" maxlength="10" value="${k.fx && k.fx.cur === c.cur ? k.fx.r : ""}" placeholder="${net ? net.toFixed(4) : ""}"></label>
      <div class="acts" style="display:flex;gap:8px;margin-top:10px"><button class="btn main small" id="fx-save">存起來</button><button class="btn line small" id="fx-ref">更新網路匯率</button></div>
      <p class="hint">網路匯率是銀行間的中間價，實際換匯、刷卡會差一點。匯率資料：Rates By Exchange Rate API（open.er-api.com）。</p>`;
    sheetOpen("💱 匯率", h, box => {
      const cv = box.querySelector("#fx-cv"), out = box.querySelector("#fx-out");
      cv.addEventListener("input", () => { const v = parseFloat(cv.value), f = fxNow(T); out.textContent = v > 0 && f ? `≈ NT$${money(Math.round(v * f.r))}` : ""; });
      box.querySelector("#fx-save").addEventListener("click", () => { const v = parseFloat(box.querySelector("#fx-my").value); k.fx = v > 0 ? {cur: c.cur, r: v, at: Date.now()} : null; persist(T, true); toast(v > 0 ? "用你的匯率換算" : "改回網路匯率"); draw(); if (S.tab === "go") renderTrip(); });
      box.querySelector("#fx-ref").addEventListener("click", async () => { toast("更新中…"); const F2 = await fxRefresh(true); toast(F2 && F2.at > Date.now() - 6e4 ? "匯率更新了" : "暫時拿不到匯率，看看網路"); draw(); if (S.tab === "go") renderTrip(); });
    });
  };
  draw();
  const before = load("yizhan.v1.fx", null);
  const F = await fxRefresh(false);
  if (F && (!before || F.at !== before.at) && $("#sheet").classList.contains("on") && $("#fx-cv") && !$("#fx-cv").value) { draw(); if (S.tab === "go") renderTrip(); }
}
/* --- 票券 --- */
function tixSheet() {
  const T = S.trip, k = kitOf(T), d0 = T.date || today(), d1 = T.date ? addDays(T.date, T.days.length - 1) : today();
  let h = k.tix.length ? "" : `<p class="s" style="margin:0 0 10px">把周遊券、門票、車票記在這裡，旅途中會標出今天能用的。</p>`;
  k.tix.slice().sort((a, b) => (a.from || "").localeCompare(b.from || "")).forEach(t => {
    const ok = tixToday(t);
    h += `<div class="tix ${ok ? "today" : ""} ${t.used ? "used" : ""}"><div class="grow"><div class="t">${esc(t.n)}${ok ? `<span class="cheap">今天能用</span>` : ""}</div><div class="s">${t.from ? esc(dateLabel(t.from)) : ""}${t.to && t.to !== t.from ? ` ～ ${esc(dateLabel(t.to))}` : ""}${t.w ? ` · ${esc(t.w)}` : ""}</div>${t.note ? `<div class="m">${esc(t.note)}</div>` : ""}</div>
      <div class="tixb"><button class="linkbtn" data-used="${t.id}">${t.used ? "↩ 還沒用" : "✓ 用掉了"}</button><button class="linkbtn" data-del="${t.id}">刪除</button></div></div>`;
  });
  h += `<div class="box dash" style="margin-top:12px"><label class="field" style="margin-top:0"><span>票券名稱</span><input class="inp" id="tx-n" maxlength="30" placeholder="例如 JR 東京廣域周遊券"></label>
    <div class="exrow"><label class="field"><span>開始</span><input class="inp" id="tx-f" type="date" value="${esc(d0)}"></label><label class="field"><span>到期</span><input class="inp" id="tx-t" type="date" value="${esc(d1)}"></label></div>
    <label class="field"><span>在哪裡用、要注意的（月台、兌換地點）</span><input class="inp" id="tx-w" maxlength="40" placeholder="例如 新宿站 JR 售票機兌換"></label>
    <label class="field"><span>訂位代號或備註</span><input class="inp" id="tx-no" maxlength="40"></label>
    <button class="btn main wide" id="tx-add" style="margin-top:12px">加一張</button></div>`;
  sheetOpen("🎫 票券", h, box => {
    box.querySelector("#tx-add").addEventListener("click", () => {
      const n = box.querySelector("#tx-n").value.trim(); if (!n) { toast("先寫票券名稱"); return; }
      let f = box.querySelector("#tx-f").value, t = box.querySelector("#tx-t").value; if (f && t && t < f) [f, t] = [t, f];
      k.tix.push({id: uid(), n: n.slice(0, 30), from: f, to: t, w: box.querySelector("#tx-w").value.trim().slice(0, 40), note: box.querySelector("#tx-no").value.trim().slice(0, 40), used: false});
      persist(T, true); tixSheet(); if (S.tab === "go") renderTrip();
    });
    box.querySelectorAll("[data-used]").forEach(b => b.addEventListener("click", () => { const t = k.tix.find(x => x.id === b.dataset.used); if (t) t.used = !t.used; persist(T, true); tixSheet(); if (S.tab === "go") renderTrip(); }));
    box.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", () => { k.tix = k.tix.filter(x => x.id !== b.dataset.del); persist(T, true); tixSheet(); if (S.tab === "go") renderTrip(); }));
  });
}
/* --- 筆記 --- */
function noteSheet() {
  const T = S.trip, k = kitOf(T);
  sheetOpen("📝 筆記", `<textarea class="inp note" id="kit-note" maxlength="4000" placeholder="寄放行李的櫃號、停車位置、要買的伴手禮…">${esc(k.note)}</textarea><p class="hint">打字就會自動存，只存在這支手機。</p>`, box => {
    const ta = box.querySelector("#kit-note"); let tmr = 0;
    ta.addEventListener("input", () => { clearTimeout(tmr); tmr = setTimeout(() => { k.note = ta.value.slice(0, 4000); persist(T, true); if (S.tab === "go") { const sc = $("#trip-scroll"), y = sc.scrollTop; renderTrip(); sc.scrollTop = y; } }, 400); });
  });
}

/* ===== 按鈕 ===== */
function kitAct(a, b, e) {
  if (a === "home-air") { save(K.homeAir, b.dataset.v); renderSettings(); toast(b.dataset.v === "auto" ? "出國的出發機場：照出發地自動選" : `出國從 ${airFull(b.dataset.v)} 出發`); return; }
  const T = S.trip; if (!T) return;
  const i = +b.dataset.i;
  switch (a) {
    case "add-bk": addBreakfast(S.day); break;
    case "fl-go": flightSearch(); break;
    case "fl-pick": { const F = T.flights; if (!F) break; F.pick = F.pick === i ? -1 : i; persist(T, true); keepScroll(); toast(F.pick >= 0 ? `機票算進預算：每人約 NT$${money(mid(F.items[i]))}` : "機票不算進預算"); break; }
    case "fl-open": flOpen(b.dataset.v); break;
    case "fl-own": flOwnSheet(); break;
    case "fl-add": flAddNow(); break;
    case "fl-edit": flEditSheet(); break;
    case "fl-nav": { const s = T.days[S.day].stops[i]; if (!s || !s.fl) break; openUrl(s.fl.dir === "out" ? "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" + encodeURIComponent(s.fl.fromName) : legUrl(T, S.day, i)); break; }
    case "fl-q": { const q = T.flights && T.flights.queries && T.flights.queries[i]; if (q) openUrl(`https://www.google.com/search?q=${encodeURIComponent(q)}`); break; }
    case "go-stop": S.tab = "plan"; renderTrip(); setTimeout(() => focusStop(S.day, i), 60); break;
    case "kit-chk": { const k = kitOf(T), key = b.dataset.k, t = b.dataset.t; if (e.target.closest(".x")) break; const o = k.chk[key] = k.chk[key] || {}; if (o[t]) delete o[t]; else o[t] = 1; persist(T, true); keepScroll(); break; }
    case "kit-chk-del": { e.stopPropagation(); const k = kitOf(T); k.chkx = k.chkx.filter(x => x !== b.dataset.t); persist(T, true); keepScroll(); break; }
    case "kit-chk-add": { const v = ($("#chk-new").value || "").trim().slice(0, 20); if (!v) break; const k = kitOf(T); if (!k.chkx.includes(v)) k.chkx.push(v); persist(T, true); keepScroll(); break; }
    case "kit-sos": sosSheet(); break;
    case "kit-tel": { const n = String(b.dataset.n || "").replace(/[^\d+]/g, ""); if (n && window.AndroidBridge && AndroidBridge.dial) AndroidBridge.dial(n); else if (n) location.href = "tel:" + n; break; }
    case "kit-hotel-map": { const L = lodgeFor(T, i); sheetClose(); if (L && hasPos(L) && M.map) { if (setMapH.r < 0.3) setMapH(0.42); setTimeout(() => M.map.setView([L.lat, L.lng], 15, {animate: true}), 330); } break; }
    case "kit-ph": phSheet(); break;
    case "kit-big": bigPhrase(i); break;
    case "kit-exp": expSheet(); break;
    case "kit-fx": fxSheet(); break;
    case "kit-tix": tixSheet(); break;
    case "kit-note": noteSheet(); break;
    case "kit-split": splitSheet(); break;
  }
}
function keepScroll() { const sc = $("#trip-scroll"), y = sc ? sc.scrollTop : 0; renderTrip(); if (sc) sc.scrollTop = y; }

/* 返回鍵：放大的句子先關 */
(() => {
  const prev = window.appBack;
  window.appBack = () => { const o = $("#bigph"); if (o && o.classList.contains("on")) { o.classList.remove("on"); return true; } return prev ? prev() : false; };
})();
/* 下一站倒數：每 30 秒更新一次（只在「旅途中」分頁、沒開其他東西時） */
setInterval(() => {
  if (S.view !== "trip" || S.tab !== "go" || !S.trip || S.live || $("#sheet").classList.contains("on") || ($("#menu") && !$("#menu").hidden)) return;
  keepScroll();
}, 30000);
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target && e.target.id === "chk-new") kitAct("kit-chk-add", e.target, e); });
