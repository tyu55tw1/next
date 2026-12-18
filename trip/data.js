// 行程規劃：固定資料（熱門目的地、類型、風格、裝飾線稿）
"use strict";

// 熱門目的地（搜尋時也會比對 alias）。lat/lng 是城市中心的大概位置，只用來讓地圖先移過去。
const PLACES = [
  {name: "東京", country: "日本", ico: "🗼", lat: 35.6812, lng: 139.7671, alias: "tokyo 東京都"},
  {name: "京都", country: "日本", ico: "⛩️", lat: 35.0116, lng: 135.7681, alias: "kyoto"},
  {name: "大阪", country: "日本", ico: "🏯", lat: 34.6937, lng: 135.5023, alias: "osaka 關西"},
  {name: "沖繩", country: "日本", ico: "🏝️", lat: 26.2124, lng: 127.6809, alias: "okinawa 那霸"},
  {name: "北海道 札幌", country: "日本", ico: "⛄", lat: 43.0618, lng: 141.3545, alias: "hokkaido sapporo 札幌 小樽"},
  {name: "福岡", country: "日本", ico: "🍜", lat: 33.5902, lng: 130.4017, alias: "fukuoka 博多"},
  {name: "首爾", country: "韓國", ico: "🏮", lat: 37.5665, lng: 126.978, alias: "seoul 漢城"},
  {name: "釜山", country: "韓國", ico: "🌊", lat: 35.1796, lng: 129.0756, alias: "busan"},
  {name: "曼谷", country: "泰國", ico: "🛕", lat: 13.7563, lng: 100.5018, alias: "bangkok"},
  {name: "清邁", country: "泰國", ico: "🐘", lat: 18.7883, lng: 98.9853, alias: "chiang mai"},
  {name: "新加坡", country: "新加坡", ico: "🦁", lat: 1.2903, lng: 103.852, alias: "singapore 星加坡"},
  {name: "香港", country: "中國香港", ico: "🌃", lat: 22.2988, lng: 114.1722, alias: "hong kong 九龍"},
  {name: "峴港", country: "越南", ico: "🌉", lat: 16.0544, lng: 108.2022, alias: "da nang 會安"},
  {name: "巴黎", country: "法國", ico: "🥐", lat: 48.8566, lng: 2.3522, alias: "paris"},
  {name: "倫敦", country: "英國", ico: "💂", lat: 51.5072, lng: -0.1276, alias: "london"},
  {name: "羅馬", country: "義大利", ico: "🏛️", lat: 41.9028, lng: 12.4964, alias: "rome roma"},
  {name: "紐約", country: "美國", ico: "🗽", lat: 40.7128, lng: -74.006, alias: "new york nyc"},
  {name: "雪梨", country: "澳洲", ico: "🦘", lat: -33.8688, lng: 151.2093, alias: "sydney 悉尼"},
  {name: "台北", country: "台灣", ico: "🏙️", lat: 25.033, lng: 121.5654, alias: "taipei 臺北 台北市"},
  {name: "九份 瑞芳", country: "台灣", ico: "🏮", lat: 25.1092, lng: 121.8445, alias: "jiufen 新北"},
  {name: "宜蘭", country: "台灣", ico: "♨️", lat: 24.757, lng: 121.7533, alias: "yilan 礁溪 羅東"},
  {name: "新竹", country: "台灣", ico: "🍃", lat: 24.8138, lng: 120.9675, alias: "hsinchu"},
  {name: "台中", country: "台灣", ico: "🌳", lat: 24.1477, lng: 120.6736, alias: "taichung 臺中"},
  {name: "日月潭", country: "台灣", ico: "🛶", lat: 23.8572, lng: 120.9156, alias: "南投 sun moon lake 清境"},
  {name: "嘉義 阿里山", country: "台灣", ico: "🚂", lat: 23.4801, lng: 120.4491, alias: "chiayi alishan 阿里山"},
  {name: "台南", country: "台灣", ico: "🏯", lat: 22.9999, lng: 120.227, alias: "tainan 臺南"},
  {name: "高雄", country: "台灣", ico: "⚓", lat: 22.6273, lng: 120.3014, alias: "kaohsiung"},
  {name: "墾丁", country: "台灣", ico: "🏖️", lat: 21.9483, lng: 120.7798, alias: "kenting 恆春 屏東"},
  {name: "花蓮", country: "台灣", ico: "⛰️", lat: 23.9872, lng: 121.6015, alias: "hualien 太魯閣"},
  {name: "台東", country: "台灣", ico: "🎈", lat: 22.7583, lng: 121.1444, alias: "taitung 臺東 池上"},
  {name: "澎湖", country: "台灣", ico: "🐚", lat: 23.5711, lng: 119.5793, alias: "penghu 馬公"},
  {name: "金門", country: "台灣", ico: "🧱", lat: 24.4493, lng: 118.3767, alias: "kinmen"},
];
const HOT_ABROAD = ["東京", "京都", "首爾", "曼谷", "大阪", "巴黎"];
const HOT_TW = ["台南", "花蓮", "宜蘭", "台中", "九份 瑞芳", "墾丁"];

// 想怎麼玩
const STYLES = ["熱門景點", "博物館", "自然風景", "美食", "歷史", "購物", "夜生活", "市集", "最近新開", "親子", "拍照打卡", "輕鬆不趕"];

// 站的類型：圖示、色塊（淺色／深色共用一組柔和色，深色模式在 CSS 降亮度）
const TYPES = {
  "景點": {ico: "📍", tint: "#DCEBFA"},
  "自然": {ico: "🌿", tint: "#DDF2E3"},
  "博物館": {ico: "🖼️", tint: "#E8E1F7"},
  "歷史": {ico: "⛩️", tint: "#F7E3DA"},
  "購物": {ico: "🛍️", tint: "#FBE0EA"},
  "市集": {ico: "🧺", tint: "#FCEBD4"},
  "夜景": {ico: "🌃", tint: "#DCE0F5"},
  "早餐": {ico: "🥐", tint: "#FFF0C9", meal: true},
  "午餐": {ico: "🍜", tint: "#FFF0C9", meal: true},
  "晚餐": {ico: "🍽️", tint: "#FFF0C9", meal: true},
  "點心": {ico: "🍡", tint: "#FFF0C9", meal: true},
  "咖啡": {ico: "☕", tint: "#F3E7DA", meal: true},
};
const TYPE_LIST = Object.keys(TYPES);

// 每天一個顏色（地圖的編號圓點、天數標籤）
const DAY_COLORS = ["#F7CF4A", "#F6A15B", "#F48DA0", "#8ACB9E", "#86B7EC", "#B69BE3", "#6FD0C5", "#E9B97A", "#A7C66A", "#E59BD0"];

// 打包清單：沒有 AI 結果時的基本款
const PACK_BASE = ["手機、充電線", "行動電源", "常用藥品", "換洗衣物", "雨具"];
const PACK_ABROAD = ["護照（效期 6 個月以上）", "當地貨幣／信用卡", "網卡或 eSIM", "轉接頭", "旅遊保險資料"];
const PACK_TRANSIT = ["交通卡／票券", "好走的鞋"];
const PACK_DRIVE = ["駕照", "行車紀錄器／手機架"];

// 裝飾線稿（自己畫的：紙飛機、飛機、鐵塔、相機、行李箱、地圖針），用 currentColor 畫，CSS 控制顏色深淺
const DOODLES = `<svg viewBox="0 0 400 860" preserveAspectRatio="xMidYMin slice" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
<g transform="translate(262 52) rotate(-12)"><path d="M0 22 L64 0 L40 52 L28 34 Z"/><path d="M28 34 L64 0"/><path d="M28 34 L24 50 L34 40"/></g>
<path d="M210 112 q30 -20 46 -40" stroke-dasharray="4 7"/>
<g transform="translate(36 70)"><path d="M18 140 L34 0 L50 140"/><path d="M22 104 H46 M26 70 H42 M29 40 H39"/><path d="M14 140 q20 -30 40 0"/><path d="M34 0 V-14"/></g>
<g transform="translate(300 170) rotate(18)"><path d="M0 18 q30 -6 70 -4 q12 1 12 6 q0 5 -12 6 q-40 2 -70 -4 Z"/><path d="M30 12 L46 -12 L56 -12 L48 13"/><path d="M34 24 L50 44 L58 44 L50 23"/><path d="M8 16 L2 4 L10 4 L18 14"/></g>
<g transform="translate(30 640)"><rect x="0" y="10" width="62" height="44" rx="8"/><circle cx="31" cy="32" r="12"/><path d="M18 10 l6 -9 h14 l6 9"/><circle cx="52" cy="20" r="2.5"/></g>
<g transform="translate(300 650)"><rect x="0" y="14" width="66" height="50" rx="9"/><path d="M22 14 v-8 h22 v8"/><path d="M0 30 H66 M14 64 v6 M52 64 v6"/></g>
<g transform="translate(170 760)"><path d="M20 0 c-11 0 -20 9 -20 20 c0 15 20 34 20 34 s20 -19 20 -34 c0 -11 -9 -20 -20 -20 Z"/><circle cx="20" cy="20" r="7"/></g>
<path d="M60 800 q60 -30 100 -10" stroke-dasharray="4 7"/>
</svg>`;
