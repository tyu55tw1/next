// 1.3：一科可以有好幾次考試（期中、期末…），每次各有名稱、日期、範圍。
//
// 存在哪：科目的 exams 陣列，跟著科目同步、備份：
//   exams = [{ id, name, date: 'YYYY-MM-DD', at（最後改的時間）, deleted（刪掉的記號，同步用）,
//              scope: null（＝整科） | { notes: {筆記 id: 1 勾／0 不勾}, tags: [依標籤選的], books: [依課本選的],
//                                       text（依章節打的字）, imageIds（範圍通知照片）, photoText（AI 讀到的範圍）, at } }]
// 舊版（1.2）只認得科目的 exam = { date, label }：1.3 每次存的時候都把「最近的那次考試」寫進 exam，
//   舊版裝置照樣看得到考試倒數，不會壞掉。from13 記號表示這是 1.3 寫的；沒有記號＝舊版改過（或還沒升級的舊資料）。
import * as db from './db.js';
import { callAI, parseJSON, AIError } from './ai.js';
import { blobToB64, stripMarks, startOfDay, parseYmd, DAY, ymd } from './util.js';

const SYS = '你是一位幫醫事科技大學學生準備考試的助理。一律用繁體中文（台灣用語），英文專有名詞保留英文。只根據給你的內容判斷，不要自己編造。';

// ---------- 讀考試 ----------
export function daysTo(date) { const t = parseYmd(date); return t == null ? null : Math.round((t - startOfDay()) / DAY); }

/** 這一科的考試（照日期排，不含刪掉的）。舊資料的單一考試日期自動當成一筆考試 */
export function examsOf(s) {
  if (!s) return [];
  const leg = s.exam;
  let list = Array.isArray(s.exams) ? s.exams.filter(e => e && e.id && !e.deleted && e.date) : [];
  if (!Array.isArray(s.exams)) {
    if (leg && leg.date) list = [{ id: 'old-' + s.id, name: leg.label || '考試', date: leg.date, at: 0, scope: null }];
  } else if (leg && leg.date && !leg.from13) {
    // 還沒升級的裝置改了考試日期：套到它看到的那一次考試；那一次找不到就當成新的一筆
    const m = s.examMirrorId && list.find(e => e.id === s.examMirrorId);
    if (m) list = list.map(e => e === m ? Object.assign({}, e, { date: leg.date, name: leg.label || e.name }) : e);
    else if (!list.some(e => e.date === leg.date)) list = list.concat([{ id: 'old-' + s.id + '-' + leg.date, name: leg.label || '考試', date: leg.date, at: 0, scope: null }]);
  } else if (leg === null && s.examMirrorId && list.length) {
    // 還沒升級的裝置按了「清掉」
    list = list.filter(e => e.id !== s.examMirrorId);
  }
  return list.slice().sort((a, b) => a.date.localeCompare(b.date));
}
/** 還沒考的（今天也算） */
export function upcomingExams(s) { return examsOf(s).map(e => ({ e, d: daysTo(e.date) })).filter(x => x.d != null && x.d >= 0); }
/** 最近的一次考試 { e, d }，沒有就 null */
export function nextExam(s) { return upcomingExams(s)[0] || null; }
export function examName(s, e) { return `${s ? s.name + ' ' : ''}${e.name || '考試'}`; }

// ---------- 範圍：哪些筆記在裡面 ----------
export function hasScope(e) { const sc = e && e.scope; return !!(sc && (Object.values(sc.notes || {}).some(v => v === 1) || (sc.tags || []).length || (sc.books || []).length)); }
/** 這篇在不在這次考試的範圍裡（沒設範圍＝整科都算） */
export function inScope(e, n) {
  if (!hasScope(e)) return true;
  return picked(e.scope, n);
}
/** 照勾選規則看這篇有沒有被勾（不管範圍是不是空的） */
export function picked(sc, n) {
  if (!sc) return false;
  const v = (sc.notes || {})[n.id];
  if (v === 1) return true;
  if (v === 0) return false;
  if ((sc.tags || []).length && (n.tags || []).some(t => sc.tags.includes(t))) return true;
  if ((sc.books || []).length && n.bookId && sc.books.includes(n.bookId)) return true;
  return false;
}
export function scopeNotes(e, notes) { return notes.filter(n => inScope(e, n)); }

/** 這張卡的考前加強要照哪次考試：範圍內（或沒設範圍）而且還沒考、最近的那次，回傳天數；都不是就 null（照平常排）。
 *  沒有對應筆記的卡（自己加的）算在範圍內。 */
export function boostDays(card, s, notesById) {
  const n = card.noteId ? notesById.get(card.noteId) : null;
  let best = null;
  for (const { e, d } of upcomingExams(s)) {
    if (n && !inScope(e, n)) continue;
    if (!n && card.noteId && hasScope(e)) continue;   // 筆記刪掉了的卡，有設範圍時不算
    if (best == null || d < best) best = d;
  }
  return best;
}

// ---------- 存 ----------
function mirror(list) {
  const up = list.filter(e => !e.deleted && e.date && daysTo(e.date) >= 0).sort((a, b) => a.date.localeCompare(b.date));
  const live = list.filter(e => !e.deleted && e.date);
  if (!live.length) return { exam: null, examMirrorId: '' };
  const m = up[0] || live.sort((a, b) => b.date.localeCompare(a.date))[0];
  return { exam: { date: m.date, label: m.name || '', from13: m.id }, examMirrorId: m.id };
}

/** 改考試：fn(考試陣列) 回傳新的陣列。刪掉的留記號（同步才知道要刪） */
export async function writeExams(subjectId, fn) {
  return db.update('subjects', subjectId, s => {
    const live = examsOf(s).map(e => Object.assign({}, e));
    const dead = (Array.isArray(s.exams) ? s.exams : []).filter(e => e && e.deleted);
    const next = fn(live) || live;
    const ids = new Set(next.map(e => e.id));
    const now = Date.now();
    // 跟存著的不一樣（例如舊資料轉過來、舊版裝置改過日期）就記下改的時間，同步才知道這份比較新
    const raw = new Map((Array.isArray(s.exams) ? s.exams : []).filter(e => e && e.id).map(e => [e.id, JSON.stringify(e)]));
    for (const e of next) if (raw.get(e.id) !== JSON.stringify(e)) e.at = Math.max(e.at || 0, now);
    for (const e of live) if (!ids.has(e.id)) dead.push({ id: e.id, deleted: true, at: now });
    const list = next.concat(dead.filter(d => !ids.has(d.id)));
    return Object.assign({ exams: list }, mirror(list));
  });
}
export async function addExam(subjectId, { name, date }) {
  const id = db.uid('x');
  await writeExams(subjectId, list => list.concat([{ id, name: String(name || '').trim().slice(0, 30) || '考試', date, at: Date.now(), scope: null }]));
  return id;
}
export async function updateExam(subjectId, id, patch) {
  await writeExams(subjectId, list => list.map(e => e.id === id ? Object.assign({}, e, patch, { at: Date.now() }) : e));
}
export async function removeExam(subjectId, id) { await writeExams(subjectId, list => list.filter(e => e.id !== id)); }
export async function setScope(subjectId, id, scope) {
  await updateExam(subjectId, id, { scope: scope ? Object.assign({}, scope, { at: Date.now() }) : null });
}

// ---------- 同步、備份合併 ----------
/** 兩台的科目合併時，考試一筆一筆比新舊（不然一台改範圍、另一台改科目名稱，比較舊的那台會蓋掉範圍）。
 *  win＝updatedAt 比較新的那筆。考試沒變就回 null */
export function mergeSubjectExams(win, lose) {
  if (!Array.isArray(lose.exams)) return null;
  const map = new Map();
  for (const e of (Array.isArray(win.exams) ? win.exams : [])) if (e && e.id) map.set(e.id, e);
  for (const e of lose.exams) {
    if (!e || !e.id) continue;
    const cur = map.get(e.id);
    if (!cur || (e.at || 0) > (cur.at || 0)) map.set(e.id, e);
  }
  const exams = [...map.values()];
  if (JSON.stringify(exams) === JSON.stringify(win.exams || null)) return null;
  const out = Object.assign({}, win, { exams });
  // 舊版看的那一筆：win 是 1.3 寫的（或沒有）才重算；舊版自己改的留著，1.3 讀的時候會套用
  if (!win.exam || win.exam.from13) Object.assign(out, mirror(exams));
  return out;
}
/** 兩個同名科目合成一個時，考試也合在一起 */
export function joinExams(to, from) {
  const a = Array.isArray(to.exams) ? to.exams : examsOf(to), b = Array.isArray(from.exams) ? from.exams : examsOf(from);
  const map = new Map();
  for (const e of a.concat(b)) if (e && e.id && (!map.has(e.id) || (e.at || 0) > (map.get(e.id).at || 0))) map.set(e.id, e);
  const exams = [...map.values()];
  return Object.assign({ exams }, mirror(exams));
}

// ---------- 打字的範圍 → 章節、頁碼、關鍵字 ----------
const CN = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function cnNum(s) {
  if (/^\d+$/.test(s)) return +s;
  let n = 0, cur = 0;
  for (const ch of s) {
    if (ch === '十') { n += (cur || 1) * 10; cur = 0; }
    else if (ch === '百') { n += (cur || 1) * 100; cur = 0; }
    else if (ch in CN) cur = CN[ch];
    else return NaN;
  }
  return n + cur;
}
const UNIT = '(?:章|單元|課|講|篇)';
const CNR = '[一二兩三四五六七八九十百〇零]+';

/** 全形轉半形、中文數字轉阿拉伯數字（只轉章節附近的，免得「一般」變成「1般」）、各種「到」換成 - */
export function normScope(t) {
  let s = String(t || '').replace(/[\uFF01-\uFF5E]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\u3000/g, ' ');
  s = s.replace(new RegExp(`第\\s*(${CNR})`, 'g'), (m, a) => '第' + cnNum(a));
  s = s.replace(new RegExp(`(${CNR})(?=\\s*(?:${UNIT}|頁|\\s*[-~～〜－—–到至]\\s*(?:第\\s*)?(?:${CNR}|\\d+)\\s*${UNIT}))`, 'g'), (m, a) => String(cnNum(a)));
  s = s.replace(new RegExp(`([-~～〜－—–到至]\\s*(?:第\\s*)?)(${CNR})(?=\\s*${UNIT})`, 'g'), (m, p, a) => p + cnNum(a));
  s = s.replace(/\s*(?:[~～〜－—–至]|到|\bto\b)\s*/gi, '-');
  return s;
}

function range(a, b, out) { a = +a; b = b == null || b === '' ? a : +b; if (!(a > 0) || !(b > 0)) return; if (b < a) [a, b] = [b, a]; if (b - a > 60) b = a + 60; for (let i = a; i <= b; i++) out.add(i); }

/** 從一段文字找章節（筆記用：只認得清楚寫出來的「第 N 章」「Ch N」） */
export function chaptersIn(text) {
  const s = normScope(text), out = new Set();
  let m;
  const r1 = new RegExp(`第\\s*(\\d+)(?:\\s*-\\s*(?:第\\s*)?(\\d+))?\\s*${UNIT}`, 'g');
  while ((m = r1.exec(s))) range(m[1], m[2], out);
  const r2 = /\b(?:ch(?:apter|ap)?|unit|lesson|lec(?:ture)?)\.?\s*(\d+)(?:\s*-\s*(?:ch(?:apter|ap)?\.?\s*)?(\d+))?/gi;
  while ((m = r2.exec(s))) range(m[1], m[2], out);
  return out;
}

/** 解析打的範圍。回傳 { ch:[章], pg:[[起,迄]], kw:[關鍵字] } */
export function parseScope(text) {
  let s = normScope(text);
  const ch = new Set(), pg = [];
  let m;
  const take = (re, fn) => { s = s.replace(re, (...a) => { fn(a); return ' '; }); };
  // 第 3、4、5 章／3,4,5 章
  take(new RegExp(`(?:第\\s*)?((?:\\d+\\s*[、,，和及&/]\\s*)+\\d+)\\s*${UNIT}`, 'g'), a => a[1].split(/[^\d]+/).filter(Boolean).forEach(x => range(x, x, ch)));
  // 第 3-5 章、第 3 章-第 5 章、3-5 章
  take(new RegExp(`(?:第\\s*)?(\\d+)\\s*(?:${UNIT}\\s*)?(?:-\\s*(?:第\\s*)?(\\d+))?\\s*${UNIT}`, 'g'), a => range(a[1], a[2], ch));
  // Ch3-5、Chapter 3 to 5、Unit 2
  take(/\b(?:ch(?:apter|ap)?|unit|lesson|lec(?:ture)?)\.?\s*(\d+)(?:\s*-\s*(?:ch(?:apter|ap)?\.?\s*)?(\d+))?/gi, a => range(a[1], a[2], ch));
  // 頁碼：p.45-120、pp 45-120、頁 45-120、第 45-120 頁、45-120 頁
  take(/\b(?:pp?|page|pages)\.?\s*(\d+)(?:\s*-\s*(?:pp?\.?\s*)?(\d+))?/gi, a => pg.push([+a[1], +(a[2] || a[1])]));
  take(/頁\s*(\d+)(?:\s*-\s*(\d+))?/g, a => pg.push([+a[1], +(a[2] || a[1])]));
  take(/(?:第\s*)?(\d+)(?:\s*-\s*(\d+))?\s*頁/g, a => pg.push([+a[1], +(a[2] || a[1])]));
  // 剩下的字當關鍵字（主題）
  const STOP = /^(?:考試|範圍|考試範圍|期中考?|期末考?|小考|段考|複習|全部|包含|包括|以及|還有|和|及|到|第|章|節|頁|老師|說|重點|講義|課本|筆記|上課|內容|部分|全|考|的|範圍是|範圍為|為|是|含|加上|另外|與|或|等|之後|之前|前面|後面|以前|以後)$/;
  const kw = [];
  for (let w of s.split(/[\s、,，;；。:：\/()（）「」『』【】\[\]+&]+|和|及|以及|還有|與/)) {
    w = w.replace(/^(?:考試範圍|範圍是|範圍|考)/, '').replace(/(?:的部分|部分|全部|的內容|內容)$/, '').trim();
    if (w.length < 2 || /^[\d\-.]+$/.test(w) || STOP.test(w)) continue;
    if (!kw.includes(w)) kw.push(w.slice(0, 30));
  }
  return { ch: [...ch].sort((a, b) => a - b).slice(0, 80), pg: pg.filter(p => p[0] > 0).slice(0, 20), kw: kw.slice(0, 20) };
}

/** 兩份規則合起來（打的＋照片讀出來的） */
function joinRules(...rs) {
  const ch = new Set(), pg = [], kw = [];
  for (const r of rs) {
    if (!r) continue;
    (r.ch || []).forEach(x => ch.add(+x));
    (r.pg || []).forEach(p => pg.push([+p[0], +p[1]]));
    (r.kw || []).forEach(k => { if (k && !kw.includes(k)) kw.push(k); });
  }
  return { ch: [...ch].filter(x => x > 0).sort((a, b) => a - b), pg, kw };
}

export function rulesText(r) {
  if (!r) return '';
  const out = [];
  if (r.ch && r.ch.length) out.push('第 ' + compress(r.ch) + ' 章');
  if (r.pg && r.pg.length) out.push(r.pg.map(p => p[0] === p[1] ? `p.${p[0]}` : `p.${p[0]}-${p[1]}`).join('、'));
  if (r.kw && r.kw.length) out.push(r.kw.join('、'));
  return out.join('、');
}
function compress(list) {
  const out = []; let a = null, b = null;
  for (const x of list) { if (a == null) { a = b = x; continue; } if (x === b + 1) { b = x; continue; } out.push(a === b ? a : `${a}～${b}`); a = b = x; }
  if (a != null) out.push(a === b ? a : `${a}～${b}`);
  return out.join('、');
}

function notePages(n) {
  const out = [];
  const re = /(\d+)(?:\s*-\s*(\d+))?/g;
  const s = normScope(n.page || '');
  let m;
  while ((m = re.exec(s))) out.push([+m[1], +(m[2] || m[1])]);
  return out;
}

function hayOf(n) {
  return [n.title, (n.tags || []).join(' '), n.page, n.summary, (n.points || []).map(p => p.t).join(' '), stripMarks(n.body || '').slice(0, 1500), (n.text || '').slice(0, 3000), ((n.pageTexts || []).join(' ')).slice(0, 3000)].filter(Boolean).join(' ');
}

/** 在手機裡比對：這篇有沒有在範圍裡（章節、頁碼、關鍵字其中一個對上就算） */
export function matchNote(n, rules) {
  if (!rules) return false;
  const head = [n.title, (n.tags || []).join(' '), n.page, (n.text || '').slice(0, 300), ((n.pageTexts || [])[0] || '').slice(0, 300)].filter(Boolean).join(' ');
  if (rules.ch && rules.ch.length) { const c = chaptersIn(head); for (const x of rules.ch) if (c.has(x)) return true; }
  if (rules.pg && rules.pg.length) { for (const [a, b] of notePages(n)) for (const [x, y] of rules.pg) if (a <= y && b >= x) return true; }
  if (rules.kw && rules.kw.length) { const h = hayOf(n).toLowerCase(); for (const k of rules.kw) if (h.includes(String(k).toLowerCase())) return true; }
  return false;
}


/** 依打的章節／頁碼／關鍵字，挑出對得上的筆記 */
export function matchTyped(text, notes) {
  const r = parseScope(text);
  if (!r.ch.length && !r.pg.length && !r.kw.length) return null;
  return notes.filter(n => matchNote(n, r));
}

// ---------- AI 讀範圍通知（照片或截圖），對應到筆記 ----------
async function imgPart(id) {
  const b = await db.getBlob(id);
  if (!b) return null;
  return { inlineData: { mimeType: b.type || 'image/jpeg', data: await blobToB64(b.blob) } };
}

/** 回傳 { text, note, date, pick: Set(筆記 id), unsure: Set(筆記 id) }，還沒存，讓使用者確認 */
export async function readNotice(s, e, imageIds, notes) {
  const list = notes.slice(0, 200).map((n, k) => {
    const bits = [n.title || '未命名', n.kind === 'exam' ? '考卷' : '', n.page ? '頁碼 ' + n.page : '', (n.tags || []).length ? '標籤 ' + n.tags.join('、') : '', (n.summary || (n.text || '') || stripMarks(n.body || '')).slice(0, 150)].filter(Boolean);
    return `[${k + 1}] ${bits.join('｜').replace(/\s+/g, ' ')}`;
  }).join('\n');
  const parts = [{ text: `這是老師發的考試範圍通知（照片或截圖）。學生要準備的是「${s.name}」的「${e.name || '考試'}」。
照片裡如果有好幾科或好幾次考試，只看「${s.name}」${e.name ? `「${e.name}」` : ''}（或最像的那一個）。
先讀出範圍，再判斷下面這一科的每篇筆記在不在範圍內：章節、頁碼對得上，或內容是範圍裡的主題，就算在範圍內；拿不準的放進 unsure。
只回傳 JSON：{"found":true/false,"text":"範圍，一句話（例如：第 3～5 章、p.45-120）","date":"通知上寫的考試日期 YYYY-MM-DD，沒有就空字串","note":"其他提醒（例如：要帶計算機），沒有就空字串","in":[在範圍內的筆記編號],"unsure":[拿不準的編號]}
看不出範圍就 found=false。

這一科的筆記（標題｜頁碼｜標籤｜摘要）：
${list || '（還沒有筆記）'}` }];
  for (const id of imageIds) { const p = await imgPart(id); if (p) parts.push(p); }
  if (parts.length === 1) throw new AIError('bad', '照片讀不到');
  const r = parseJSON(await callAI(parts, { json: true, maxTokens: 4000, temperature: 0.1, system: SYS }));
  if (!r || r.found === false) throw new AIError('unread', '通知裡看不出考試範圍，換一張清楚的，或直接勾選');
  const idx = x => (Array.isArray(x) ? x : []).map(v => +v).filter(v => v >= 1 && v <= notes.length);
  const pick = new Set(idx(r.in).map(i => notes[i - 1].id)), unsure = new Set(idx(r.unsure).map(i => notes[i - 1].id));
  for (const id of unsure) pick.add(id);
  // AI 沒挑到但章節頁碼對得上的也勾起來
  const typed = matchTyped(r.text || '', notes);
  if (typed) for (const n of typed) if (!pick.has(n.id)) { pick.add(n.id); unsure.add(n.id); }
  return { text: String(r.text || '').slice(0, 300), note: String(r.note || '').slice(0, 200), date: /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') ? r.date : '', pick, unsure };
}

export { ymd };
