// 所有用到 Gemini 的地方：照片／PDF／錄音整理、自動分科目、課表、錯題、問我的筆記、考前講義。
// 沒網路或沒金鑰時，筆記先放「待整理」，之後自動補做。
import * as db from './db.js';
import { aiRaw, hasKey, online } from './platform.js';
import { blobToB64, sleep, grams, stripMarks, COLORS, ymd } from './util.js';

export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';   // 工廠改（12/21）：3.8／3.5-flash 常回「太忙」，lite 最快
// 工廠加：模型太忙（503／500／逾時／額度）時，下一次重試換備用模型
const FALLBACK = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash'];
export async function model() { return (await db.meta('model')) || DEFAULT_MODEL; }

export class AIError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
export const AI_MSG = {
  nokey: '還沒有 Gemini 金鑰，到「更多 → 設定」貼上就會開始整理',
  offline: '現在沒網路，有網路時會自動整理',
  quota: 'Gemini 用量到上限了，晚一點會再試',
  model: '找不到這個 Gemini 模型，到設定換一個',
  key: 'Gemini 金鑰不對，到設定重新貼一次',
  blocked: 'Gemini 不肯處理這份內容',
  network: '連不上 Gemini，晚一點會再試',
  bad: 'Gemini 回的內容看不懂，可以按「重新整理」再試',
  big: '這份太大了，Gemini 收不下',
};

function partsText(j) {
  const c = j && j.candidates && j.candidates[0];
  if (!c) {
    if (j && j.promptFeedback && j.promptFeedback.blockReason) throw new AIError('blocked', AI_MSG.blocked);
    throw new AIError('bad', AI_MSG.bad);
  }
  const t = ((c.content && c.content.parts) || []).filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
  if (!t && c.finishReason && /SAFETY|PROHIBITED|BLOCK/.test(c.finishReason)) throw new AIError('blocked', AI_MSG.blocked);
  return t;
}

/** 呼叫一次 Gemini。parts：[{text}|{inlineData:{mimeType,data}}]。json=true 時要求回 JSON。 */
export async function callAI(parts, { json = false, maxTokens = 8192, temperature = 0.3, system } = {}) {
  if (!hasKey()) throw new AIError('nokey', AI_MSG.nokey);
  if (!online()) throw new AIError('offline', AI_MSG.offline);
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: Object.assign({ temperature, maxOutputTokens: maxTokens }, json ? { responseMimeType: 'application/json' } : {}),
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const m = await model();
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    const chain = [m, ...FALLBACK.filter(x => x !== m)];
    const r = await aiRaw(chain[attempt] || m, body);
    if (r.ok) {
      let j;
      try { j = JSON.parse(r.body); } catch (e) { throw new AIError('bad', AI_MSG.bad); }
      return partsText(j);
    }
    if (r.error === 'nokey') throw new AIError('nokey', AI_MSG.nokey);
    const msg = (r.body || '').slice(0, 600);
    if (r.status === 400 && /API key|API_KEY/i.test(msg)) throw new AIError('key', AI_MSG.key);
    if (r.status === 401 || r.status === 403) throw new AIError('key', AI_MSG.key);
    if (r.status === 404) throw new AIError('model', AI_MSG.model);
    if (r.status === 413) throw new AIError('big', AI_MSG.big);
    if (r.status === 400) { const e = new AIError('badreq', 'Gemini 不接受這份內容：' + (/"message":\s*"([^"]+)"/.exec(msg) || [, ''])[1]); e.raw = msg; throw e; }
    last = r;
    if (r.status === 429) { if (attempt === 2) throw new AIError('quota', AI_MSG.quota); await sleep(2000); continue; }
    if (r.status === 0 && !online()) throw new AIError('offline', AI_MSG.offline);
    await sleep(1500);
  }
  throw new AIError(last && last.status === 0 ? 'network' : 'network', AI_MSG.network);
}

export function parseJSON(t) {
  let s = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch (e) { }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { } }
  throw new AIError('bad', AI_MSG.bad);
}

async function imgPart(id) {
  const b = await db.getBlob(id);
  if (!b) return null;
  return { inlineData: { mimeType: b.type || 'image/jpeg', data: await blobToB64(b.blob) } };
}

// ---- 科目 ----
export function normName(s) { return String(s || '').replace(/[\s（）()【】\[\]「」:：,，.。、\-_]/g, '').toLowerCase(); }
export async function findSubject(name) {
  const n = normName(name);
  if (!n) return null;
  const list = await db.all('subjects');
  return list.find(s => normName(s.name) === n) || list.find(s => (s.aliases || []).some(a => normName(a) === n)) || null;
}
export async function ensureSubject(name, extra = {}) {
  name = String(name || '').trim().slice(0, 30);
  if (!name) return null;
  const found = await findSubject(name);
  if (found) return found;
  const list = await db.all('subjects', true);
  return db.put('subjects', Object.assign({ name, color: COLORS[list.length % COLORS.length], order: list.length, auto: true }, extra));
}

function slotHint(subjects, t) {
  const d = new Date(t), day = d.getDay() || 7, mins = d.getHours() * 60 + d.getMinutes();
  for (const s of subjects) for (const sl of (s.schedule || [])) {
    if (+sl.day !== day) continue;
    const [a, b] = [sl.start, sl.end].map(x => { const m = /(\d{1,2}):(\d{2})/.exec(x || ''); return m ? +m[1] * 60 + +m[2] : null; });
    if (a != null && b != null && mins >= a - 15 && mins <= b + 15) return s.name;
  }
  return null;
}

async function subjectContext(note) {
  const subjects = await db.all('subjects');
  const corr = (await db.meta('corrections', [])).slice(-15);
  let s = subjects.length
    ? '目前已經有的科目（能放進其中一科就一定要用這裡的名稱，一字不差）：\n' + subjects.map(x => '- ' + x.name).join('\n')
    : '目前還沒有任何科目。';
  const hint = note && slotHint(subjects, note.createdAt);
  if (hint) s += `\n這份是在課表上「${hint}」的上課時間拍的／錄的，很可能是這一科（內容明顯不是的話就照內容判斷）。`;
  if (corr.length) s += '\n使用者以前改過的分類（請學起來）：\n' + corr.map(c => `- 「${c.title}」不是「${c.wrong}」，是「${c.right}」`).join('\n');
  return s;
}

const SYS = '你是一位幫醫事科技大學學生整理讀書筆記的助理。一律用繁體中文（台灣用語），英文專有名詞保留英文。只根據給你的內容整理，不要自己編造內容裡沒有的東西；看不清楚的字寫 [?]。';

const ORG_SCHEMA = `請只回傳 JSON，格式：
{
  "subject": "科目名稱（例如：解剖學、生理學、微生物學、藥理學、生物化學；已經有的科目就用原本名稱）",
  "kind": "class（上課筆記）| textbook（課本）| handout（講義）| lecture（上課錄音）| other",
  "title": "15 字以內的標題，說這份在講什麼",
  "page": "看得到頁碼就填（例如 p.123），沒有就空字串",
  "bookTitle": "如果是課本而且看得出書名就填，否則空字串",
  "summary": "3 到 5 句的摘要",
  "points": [{"t": "一條重點", "c": "r|y|g|b"}],
  "tags": ["最多 5 個標籤，例如章節或主題"],
  "terms": [{"zh": "中文名詞", "en": "英文名詞", "def": "一句解釋"}],
  "cards": [{"q": "考試會怎麼問", "a": "簡短答案"}]
}
points 的 c：r＝最重要／常考，y＝重點，g＝例子或補充，b＝定義。points 5 到 12 條；terms 挑內容裡出現的專有名詞（醫學名詞要中英對照）；cards 3 到 8 張，題目要能單獨看懂。`;

/** 錄音轉文字（一段 5 分鐘左右） */
export async function transcribeAudio(blob) {
  const mime = (blob.type || 'audio/webm').split(';')[0];
  const parts = [{ text: '把這段上課錄音逐字轉成文字。繁體中文，英文專有名詞保留英文，可以去掉「嗯、啊」這類贅字，適當分段。只輸出轉好的文字，沒有聲音就回「（沒有聲音）」。' },
    { inlineData: { mimeType: mime, data: await blobToB64(blob) } }];
  try { return await callAI(parts, { maxTokens: 8192, temperature: 0.1 }); }
  catch (e) {
    if (e.code !== 'badreq' && e.code !== 'big') throw e;
    // 這種錄音格式 Gemini 不收：換成 WAV（16kHz 單聲道）再送
    const wavs = await toWavParts(blob, 240);
    let out = '';
    for (const w of wavs) out += (await callAI([parts[0], { inlineData: { mimeType: 'audio/wav', data: await blobToB64(w) } }], { maxTokens: 8192, temperature: 0.1 })) + '\n';
    return out.trim();
  }
}

async function toWavParts(blob, maxSec) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const buf = await new Promise((res, rej) => { blob.arrayBuffer().then(ab => ac.decodeAudioData(ab, res, rej), rej); });
  ac.close && ac.close();
  const rate = 16000, len = Math.ceil(buf.duration * rate);
  const off = new OfflineAudioContext(1, len, rate);
  const src = off.createBufferSource();
  src.buffer = buf; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  const data = out.getChannelData(0), per = maxSec * rate, parts = [];
  for (let i = 0; i < data.length; i += per) parts.push(wav(data.subarray(i, i + per), rate));
  return parts;
}
export { wav as pcmToWav };   // 1.1：匯入的錄音檔切段也用這個
function wav(f32, rate) {
  const b = new ArrayBuffer(44 + f32.length * 2), v = new DataView(b);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + f32.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, f32.length * 2, true);
  for (let i = 0; i < f32.length; i++) { const s = Math.max(-1, Math.min(1, f32[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([b], { type: 'audio/wav' });
}

async function transcribeImages(ids) {
  const parts = [{ text: `把這 ${ids.length} 張照片裡的文字完整抄下來，照原本的順序。表格用 Markdown 表格，圖表用一句話描述。每張開頭寫「=== 第 N 張 ===」。只輸出抄好的文字。` }];
  for (const id of ids) { const p = await imgPart(id); if (p) parts.push(p); }
  return callAI(parts, { maxTokens: 8192, temperature: 0.1 });
}

function noteText(n) {
  const pieces = [];
  if (n.segTexts && n.segTexts.length) pieces.push(n.segTexts.join('\n'));
  if (n.pageTexts && n.pageTexts.some(Boolean)) pieces.push(n.pageTexts.map((t, i) => `--- 第 ${i + 1} 頁 ---\n${t}`).join('\n'));
  if (n.imgTexts && n.imgTexts.length) pieces.push(n.imgTexts.join('\n'));
  return pieces.join('\n\n').trim();
}

/** 把 AI 整理結果套到筆記上（分科目、名詞、複習卡、課本） */
async function apply(note, r) {
  const patch = { status: 'done', error: '', aiAt: Date.now() };
  const subjName = String(r.subject || '').trim();
  if (!note.subjectLocked && subjName) {
    const s = await ensureSubject(subjName);
    if (s) { patch.subjectId = s.id; patch.aiSubject = s.name; }
  } else if (subjName) patch.aiSubject = subjName;
  if (!note.titleLocked && r.title) patch.title = String(r.title).slice(0, 60);
  if (r.page && !note.page) patch.page = String(r.page).slice(0, 20);
  if (r.kind && !note.kindLocked && ['class', 'textbook', 'handout', 'lecture', 'other'].includes(r.kind) && !['lecture', 'pdf'].includes(note.kind)) patch.kind = r.kind;
  if (typeof r.text === 'string' && r.text.trim() && !note.textLocked && !(note.segTexts || []).length && !(note.pageTexts || []).some(Boolean)) patch.text = r.text.trim();
  patch.summary = String(r.summary || '').trim();
  patch.points = (Array.isArray(r.points) ? r.points : []).filter(p => p && p.t).slice(0, 20).map(p => ({ t: String(p.t), c: 'rygb'.includes(p.c) && p.c ? p.c : 'y' }));
  const tags = new Set(note.tags || []);
  (Array.isArray(r.tags) ? r.tags : []).slice(0, 5).forEach(t => { t = String(t).trim().replace(/^#/, ''); if (t) tags.add(t.slice(0, 20)); });
  patch.tags = [...tags].slice(0, 10);
  const sid = patch.subjectId || note.subjectId || null;
  // 課本：找或建一本
  if (r.bookTitle && sid && (patch.kind || note.kind) === 'textbook' && !note.bookId) {
    const t = String(r.bookTitle).trim().slice(0, 60);
    const books = (await db.all('books')).filter(b => b.subjectId === sid);
    let b = books.find(x => normName(x.title) === normName(t));
    if (!b) b = await db.put('books', { subjectId: sid, title: t, totalPages: 0, currentPage: 0 });
    patch.bookId = b.id;
  }
  const saved = await db.update('notes', note.id, patch);
  // 名詞表（同一科不重複）
  if (Array.isArray(r.terms) && sid) {
    const have = (await db.all('terms')).filter(t => t.subjectId === sid);
    const key = t => normName(t.en) || normName(t.zh);
    const seen = new Set(have.map(key));
    const add = [];
    for (const t of r.terms.slice(0, 30)) {
      if (!t || (!t.zh && !t.en)) continue;
      const k = key(t);
      if (seen.has(k)) continue;
      seen.add(k);
      add.push({ id: db.uid('t'), subjectId: sid, noteId: note.id, zh: String(t.zh || '').slice(0, 40), en: String(t.en || '').slice(0, 60), def: String(t.def || '').slice(0, 200), createdAt: Date.now(), updatedAt: Date.now() });
    }
    await db.putMany('terms', add);
  }
  // 複習卡（每篇只自動做一次，之後重新整理不會重複加）
  if (Array.isArray(r.cards) && !note.cardsMade) {
    const now = Date.now();
    const add = r.cards.filter(c => c && c.q && c.a).slice(0, 10).map(c => ({ id: db.uid('c'), subjectId: sid, noteId: note.id, q: String(c.q).slice(0, 300), a: String(c.a).slice(0, 600), ease: 2.5, interval: 0, reps: 0, lapses: 0, due: now, createdAt: now, updatedAt: now }));
    await db.putMany('cards', add);
    await db.update('notes', note.id, { cardsMade: true });
  } else if (sid) {
    // 換了科目：這篇的卡和名詞跟著搬
    const cards = (await db.all('cards')).filter(c => c.noteId === note.id && c.subjectId !== sid);
    if (cards.length) await db.putMany('cards', cards.map(c => Object.assign({}, c, { subjectId: sid, updatedAt: Date.now() })));
  }
  return saved;
}

async function organizeExam(note) {
  const parts = [{ text: `${await subjectContext(note)}\n\n這是學生的考卷或練習題照片。請把每一題抄下來，判斷學生是不是答錯（看紅筆、打叉、扣分、訂正痕跡；看不出來就 false），並給正確答案和簡短解說。
只回傳 JSON：{"subject":"科目名稱","title":"例如：解剖學 期中考 第3章","questions":[{"no":"題號","q":"題目（選擇題要含選項）","my":"學生寫的答案（看不出來就空字串）","answer":"正確答案","wrong":true/false,"explain":"為什麼，2 句以內"}]}` }];
  for (const id of note.imageIds || []) { const p = await imgPart(id); if (p) parts.push(p); }
  const r = parseJSON(await callAI(parts, { json: true, maxTokens: 12000, system: SYS }));
  const patch = { status: 'done', error: '', aiAt: Date.now() };
  if (!note.subjectLocked && r.subject) { const s = await ensureSubject(r.subject); if (s) { patch.subjectId = s.id; patch.aiSubject = s.name; } }
  if (!note.titleLocked && r.title) patch.title = String(r.title).slice(0, 60);
  const qs = Array.isArray(r.questions) ? r.questions : [];
  patch.summary = `共 ${qs.length} 題，答錯 ${qs.filter(q => q.wrong).length} 題`;
  await db.update('notes', note.id, patch);
  const sid = patch.subjectId || note.subjectId || null;
  const old = (await db.all('mistakes')).filter(m => m.noteId === note.id);
  if (!old.length) {
    const now = Date.now();
    await db.putMany('mistakes', qs.slice(0, 80).map((q, i) => ({ id: db.uid('m'), noteId: note.id, subjectId: sid, imageId: (note.imageIds || [])[0] || null, no: String(q.no || i + 1), q: String(q.q || ''), my: String(q.my || ''), answer: String(q.answer || ''), explain: String(q.explain || ''), wrong: !!q.wrong, streak: 0, done: false, createdAt: now, updatedAt: now })));
  }
}

/** 整理一篇（照片、PDF、錄音都走這裡） */
export async function organize(noteId) {
  let note = await db.get('notes', noteId);
  if (!note) return;
  await db.update('notes', noteId, { status: 'working', error: '' });
  try {
    if (note.kind === 'exam') { await organizeExam(note); return; }
    // 1. 錄音逐段轉文字（每段轉好就先存，斷掉也不用重來）
    const segs = note.audioIds || [];
    const segTexts = (note.segTexts || []).slice();
    for (let i = 0; i < segs.length; i++) {
      if (segTexts[i]) continue;
      const b = await db.getBlob(segs[i]);
      segTexts[i] = b ? await transcribeAudio(b.blob) : '（這段錄音不在這支手機）';
      note = await db.update('notes', noteId, { segTexts: segTexts.slice(), progress: `錄音轉文字 ${i + 1}/${segs.length}` });
    }
    const imgs = note.imageIds || [];
    // 1.1：匯入的 Word／PowerPoint／純文字檔，檔案裡的字在 note.text（textLocked），也算進「已經有的文字」
    const fileText = note.textLocked ? (note.text || '') : '';
    const pdfChars = ((note.pageTexts || []).join('') + fileText).replace(/\s/g, '').length;
    const ctx = await subjectContext(note);
    let r;
    if (!segs.length && imgs.length && imgs.length <= 4 && pdfChars < 80 * imgs.length) {
      // 2a. 照片 4 張以內：一次送照片，順便抄文字
      const parts = [{ text: `${ctx}\n\n整理下面的照片（學生拍的筆記、課本或講義）。${ORG_SCHEMA}\n另外加一個欄位 "text"：照片裡的全部文字，照原本順序完整抄下來（表格用 Markdown 表格）。${fileText.trim() ? `\n\n這份檔案裡另外還有這些文字（照片是檔案裡的圖，[圖 N] 是第 N 張）：\n${fileText.slice(0, 20000)}` : ''}` }];
      for (const id of imgs) { const p = await imgPart(id); if (p) parts.push(p); }
      if (parts.length === 1) throw new AIError('bad', '照片不在這支手機，整理不了');
      r = parseJSON(await callAI(parts, { json: true, maxTokens: 16000, system: SYS }));
    } else {
      // 2b. 照片很多：每 4 張先抄文字
      if (imgs.length && pdfChars < 80 * imgs.length) {
        const imgTexts = (note.imgTexts || []).slice();
        for (let i = 0, k = 0; i < imgs.length; i += 4, k++) {
          if (imgTexts[k]) continue;
          imgTexts[k] = await transcribeImages(imgs.slice(i, i + 4));
          note = await db.update('notes', noteId, { imgTexts: imgTexts.slice(), progress: `抄文字 ${Math.min(i + 4, imgs.length)}/${imgs.length} 張` });
        }
      }
      let text = fileText.trim() ? [fileText, noteText(note)].filter(Boolean).join('\n\n') : (noteText(note) || note.text || stripMarks(note.body || ''));
      if (!text.trim()) throw new AIError('bad', '這篇沒有內容可以整理');
      if (text.length > 60000) text = text.slice(0, 60000);
      r = parseJSON(await callAI([{ text: `${ctx}\n\n整理下面這份${segs.length ? '上課錄音的逐字稿' : note.source === 'pptx' ? '上課投影片的文字（[圖 N] 是第 N 張圖）' : note.source === 'docx' ? '講義／筆記的文字（[圖 N] 是第 N 張圖）' : '講義／筆記的文字'}。${ORG_SCHEMA}\n\n內容：\n${text}` }], { json: true, maxTokens: 12000, system: SYS }));
      if (segs.length || note.imgTexts || note.textLocked) r.text = '';
    }
    await apply(note, r);
    await db.update('notes', noteId, { progress: '' });
  } catch (e) {
    const code = e.code || 'bad';
    const waiting = ['nokey', 'offline', 'quota', 'network'].includes(code);
    await db.update('notes', noteId, { status: waiting ? 'pending' : 'error', error: e.message || AI_MSG.bad, errorCode: code, tries: (note.tries || 0) + 1, progress: '' });
    throw e;
  }
}

// ---- 排隊整理：一篇一篇來 ----
let running = false, stopReason = '';
const qListeners = new Set();
export function onQueue(fn) { qListeners.add(fn); }
export function queueState() { return { running, stopReason }; }
function qEmit() { qListeners.forEach(f => f({ running, stopReason })); }

// 1.2：雲端同步後，別台建的筆記也會出現在這台。整理只由建的那台做（不會兩台重複送 Gemini）；
// 那台超過 3 小時都沒整理（例如沒金鑰、沒開），而且照片／錄音這台都有，才由這台接手。
async function mine(n) {
  const me = db.deviceId();
  if (!n.dev || n.dev === me) return true;
  if (Date.now() - (n.updatedAt || 0) < 3 * 3600e3) return false;
  const ids = (n.imageIds || []).concat(n.audioIds || []);
  for (const id of ids) if (!(await db.hasBlob(id))) return false;
  await db.update('notes', n.id, { dev: me });
  return true;
}

export async function runQueue() {
  if (running) return;
  if (!(await db.meta('autoAI', true))) { stopReason = ''; return; }
  if (!hasKey()) { stopReason = 'nokey'; qEmit(); return; }
  if (!online()) { stopReason = 'offline'; qEmit(); return; }
  running = true; stopReason = ''; qEmit();
  try {
    for (let guard = 0; guard < 500; guard++) {
      const all = (await db.all('notes')).filter(n => n.status === 'pending' && (n.tries || 0) < 6).sort((a, b) => a.createdAt - b.createdAt);
      let next = null;
      for (const n of all) if (await mine(n)) { next = n; break; }
      if (!next) break;
      try { await organize(next.id); }
      catch (e) {
        if (['nokey', 'offline', 'quota', 'network', 'key', 'model'].includes(e.code)) { stopReason = e.code; break; }
      }
    }
  } finally { running = false; qEmit(); }
}

// ---- 拍課表建科目 ----
export async function readTimetable(imageIds) {
  const parts = [{ text: `這是學生的課表照片。把每一門課列出來（同一門課只列一次），星期用 1（一）到 7（日）。
只回傳 JSON：{"courses":[{"name":"課名（去掉課號、教室、老師）","teacher":"老師（沒有就空字串）","slots":[{"day":1,"start":"08:10","end":"10:00"}]}]}` }];
  for (const id of imageIds) { const p = await imgPart(id); if (p) parts.push(p); }
  const r = parseJSON(await callAI(parts, { json: true, maxTokens: 6000, system: SYS }));
  return (Array.isArray(r.courses) ? r.courses : []).filter(c => c && c.name).map(c => ({
    name: String(c.name).trim().slice(0, 30), teacher: String(c.teacher || '').slice(0, 20),
    slots: (Array.isArray(c.slots) ? c.slots : []).map(s => ({ day: Math.max(1, Math.min(7, +s.day || 1)), start: String(s.start || ''), end: String(s.end || '') })).slice(0, 10),
  }));
}

// ---- 問我的筆記：先在手機裡找最相關的幾篇，再請 Gemini 只根據這幾篇回答 ----
export async function findRelevant(question, subjectId, k = 8) {
  const q = grams(question);
  if (!q.size) return [];
  const notes = (await db.all('notes')).filter(n => n.kind !== 'exam' && (!subjectId || n.subjectId === subjectId));
  const scored = [];
  for (const n of notes) {
    const hay = [n.title, n.summary, (n.points || []).map(p => p.t).join(' '), n.text, noteText(n), stripMarks(n.body || ''), (n.tags || []).join(' ')].join(' ').toLowerCase();
    let s = 0;
    for (const g of q) if (hay.includes(g)) s += g.length > 2 ? 3 : g.length === 2 ? 2 : 0.5;
    if ((n.title || '').toLowerCase().includes(question.toLowerCase().slice(0, 6))) s += 3;
    if (s > 0) scored.push({ n, s });
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, k).map(x => x.n);
}

export async function askNotes(question, subjectId) {
  const found = await findRelevant(question, subjectId);
  if (!found.length) return { answer: '', sources: [] };
  const subjects = new Map((await db.all('subjects')).map(s => [s.id, s.name]));
  const blocks = found.map((n, i) => {
    const body = [n.summary, (n.points || []).map(p => '・' + p.t).join('\n'), stripMarks(n.body || ''), (n.text || noteText(n))].filter(Boolean).join('\n');
    return `[${i + 1}]《${n.title || '未命名'}》${subjects.get(n.subjectId) || ''}${n.page ? ' ' + n.page : ''}\n${body.slice(0, 3000)}`;
  }).join('\n\n');
  const prompt = `學生問：「${question}」
只能根據下面的筆記回答，不要用筆記以外的知識補充。每一句後面用 [編號] 標出是哪一篇筆記。筆記裡找不到答案就直接說「你的筆記裡沒有寫到這個」，再說最接近的是哪一篇。回答要簡潔，適合考前複習。

${blocks}`;
  const answer = await callAI([{ text: prompt }], { maxTokens: 4000, temperature: 0.2, system: SYS });
  return { answer, sources: found };
}

// ---- 考前重點講義 ----
// 1.3：exam 有給就照那次考試做：講義標題寫考試名稱；inScope（筆記 → 在不在範圍）有給就只用範圍內的筆記、名詞、錯題
export async function makeHandout(subjectId, { exam = null, inScope = null } = {}) {
  const s = await db.get('subjects', subjectId);
  const all = await db.all('notes');
  const byId = new Map(all.map(n => [n.id, n]));
  const keep = x => { if (!inScope || !x.noteId) return true; const n = byId.get(x.noteId); return !!n && inScope(n); };
  const notes = all.filter(n => n.subjectId === subjectId && n.status === 'done' && n.kind !== 'exam' && (!inScope || inScope(n))).sort((a, b) => a.createdAt - b.createdAt);
  if (!notes.length) throw new AIError('bad', inScope ? '這次考試的範圍裡還沒有整理好的筆記，可以到「考試範圍」多勾幾篇' : '這一科還沒有整理好的筆記');
  let src = notes.map(n => `《${n.title || '未命名'}》${n.page ? ' ' + n.page : ''}\n${n.summary || ''}\n${(n.points || []).map(p => (p.c === 'r' ? '★' : '・') + p.t).join('\n')}${n.body ? '\n我的筆記：' + stripMarks(n.body).slice(0, 1500) : ''}`).join('\n\n');
  const terms = (await db.all('terms')).filter(t => t.subjectId === subjectId && keep(t)).slice(0, 80);
  const wrong = (await db.all('mistakes')).filter(m => m.subjectId === subjectId && m.wrong && keep(m)).slice(0, 40);
  if (terms.length) src += '\n\n名詞：\n' + terms.map(t => `${t.zh} ${t.en}：${t.def}`).join('\n');
  if (wrong.length) src += '\n\n學生答錯過的題目：\n' + wrong.map(m => `${m.q}（正解：${m.answer}）`).join('\n');
  if (src.length > 70000) src = src.slice(0, 70000);
  const ename = exam ? `${s ? s.name : ''} ${exam.name || '考試'}` : '';
  const md = await callAI([{ text: `幫學生把「${s ? s.name : ''}」這一科${inScope ? '考試範圍內' : ''}的筆記整理成一份考前總複習講義，用 Markdown：
# ${ename ? `標題一定要寫「${ename} 考前重點講義」` : '一個標題'}
## 依主題分章節，每章條列重點（最常考的前面加 ★）
需要比較的東西用表格
## 常考陷阱
## 名詞速查（中英對照表格）
${wrong.length ? '## 錯題提醒（學生錯過的觀念）\n' : ''}只用下面的內容，不要加內容裡沒有的知識。

${src}` }], { maxTokens: 16000, temperature: 0.3, system: SYS });
  await db.update('subjects', subjectId, { handout: Object.assign({ md, at: Date.now(), notes: notes.length }, exam ? { examId: exam.id, examName: exam.name || '考試', scoped: !!inScope, scopeAt: (exam.scope && exam.scope.at) || 0 } : {}) });
  return md;
}

export { ymd };
