// 手機相關：金鑰、連線、朗讀、錄音、拍照、存檔。安卓 App 走 window.TR（Java），iPhone／瀏覽器走網頁本身的功能。
import { LANGS, MODELS, parse, guess, toWav, b64, Cutter, retryIn } from './core.js';

export const native = typeof window.TR !== 'undefined';
export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const standalone = native || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let seq = 0; const waits = new Map();
window.__cb = (id, v) => { const w = waits.get(id); if (w) { waits.delete(id); w(v); } };
const call = fn => new Promise(res => { const id = 'c' + (++seq); waits.set(id, res); fn(id); });

// ---------- 金鑰 ----------
const KEY = 'trans.geminiKey';
export const keyTail = () => { if (native) return window.TR.keyTail(); const k = localStorage.getItem(KEY) || ''; return k.length > 8 ? k.slice(-4) : ''; };
export const hasKey = () => !!keyTail();
export function setKey(k) {
  k = (k || '').replace(/[\s\u200b-\u200f\ufeff]/g, '');            // 複製時常會多帶空白或看不見的字
  if (native) return window.TR.setKey(k);
  if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY);
  return true;
}

// ---------- 連線 ----------
const limit = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r({ ok: false, status: 0, error: 'timeout' }), ms))]);
async function send(model, body, ms) {
  if (native) return limit(call(id => window.TR.ai(id, model, body)), ms);
  const key = localStorage.getItem(KEY); if (!key) return { ok: false, status: 0, error: 'nokey' };
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body });
    return { ok: r.ok, status: r.status, body: await r.text() };
  } catch (e) { return { ok: false, status: 0, error: ac.signal.aborted ? 'timeout' : 'net' }; } finally { clearTimeout(t); }
}

export class NoKey extends Error { }
export class Fatal extends Error { }                              // 再試也沒用的（金鑰不能用、今天的次數用完）
/** 問 AI。一個模型塞車、逾時就換下一個。 */
export async function ai(req, ms = 14000) {
  if (!hasKey()) throw new NoKey('這個功能要先設定 Gemini 金鑰');
  if (!native && navigator.onLine === false) throw new Error('現在沒有網路');
  const body = JSON.stringify(req); let last = null, bad = null, sec = 0;
  for (const m of [...MODELS, MODELS[0]]) {
    if (last && last.status === 503 && m === MODELS[0]) await new Promise(r => setTimeout(r, 1500));      // 全部都忙：等一下再試最後一次
    if (last || bad) window.dispatchEvent(new Event('ai-slow'));
    const r = await send(m, body, ms);
    if (r.ok) { try { return parse(r.body); } catch (e) { bad = e; continue; } }
    last = r; if (r.status === 429) { const n = retryIn(r.body); if (n) sec = sec ? Math.min(sec, n) : n; }
    if (r.status === 400 && /API_KEY|API key/i.test(r.body || '') || r.status === 401 || r.status === 403) throw new Fatal('金鑰不能用，請到設定檢查');
    if (r.error === 'net') break;
  }
  if (bad) throw bad;
  if (last.status === 429 && sec) throw Object.assign(new Error(`這一分鐘問太多次了，等 ${sec} 秒再試`), { sec });
  if (last.status === 429) throw new Fatal('今天的免費次數用完了，明天再試');
  if (last.error === 'timeout' || last.status === 503) throw new Error('AI 現在太忙，等一下再試');
  if (last.status === 0) throw new Error('連不上網路');
  throw new Error('AI 沒有回應（' + last.status + '）');
}

/** 測金鑰：最多等 12 秒一定有結果。 */
export async function testKey() {
  const r = await send(MODELS[0], JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }], generationConfig: { maxOutputTokens: 5 } }), 12000);
  if (r.ok || r.status === 429 || r.status === 503) return { ok: true, msg: r.ok ? '可以用！' : '金鑰是對的，只是現在比較忙，等一下就能用' };
  if (r.status === 400 || r.status === 401 || r.status === 403) return { ok: false, msg: '這組金鑰不能用，請確認有完整複製' };
  return { ok: false, msg: r.error === 'timeout' ? '等太久沒有回應，請再試一次' : '連不上網路' };
}

/** 沒有金鑰時的簡易翻譯（MyMemory，免費、不用申請）。 */
export async function simple(text, a, b) {
  if (new TextEncoder().encode(text).length > 480) throw new NoKey('沒有金鑰時一次只能翻短句，長的請先設定金鑰');
  const from = guess(text, a, b), to = from === a ? b : a, pair = LANGS[from].mm + '|' + LANGS[to].mm;
  let r;
  if (native) r = await limit(call(id => window.TR.simple(id, text, pair)), 15000);
  else try { const x = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=' + encodeURIComponent(pair)); r = { ok: x.ok, status: x.status, body: await x.text() }; } catch (e) { r = { ok: false }; }
  if (!r.ok) throw new Error(r.status === 429 ? '今天的簡易翻譯次數用完了' : '連不上翻譯服務');
  const j = JSON.parse(r.body), t = j.responseData && j.responseData.translatedText;
  if (!t || +j.responseStatus >= 400) throw new Error('翻不出來，換個說法試試');
  return { from, t, r: '', sr: '', alts: [], basic: true };
}

// ---------- 朗讀 ----------
let speaking = 0;
export function primeVoice() {                                       // iPhone 要在手指按下的那一刻先出聲一次，之後才能自動唸
  if (native || !window.speechSynthesis || primeVoice.done) return;
  primeVoice.done = true; const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u);
}
function voiceOf(tag) {
  const vs = speechSynthesis.getVoices(), t = tag.toLowerCase(), l = t.split('-')[0], norm = v => v.lang.replace('_', '-').toLowerCase();
  const same = vs.filter(v => norm(v) === t), near = vs.filter(v => norm(v).split('-')[0] === l || (l === 'fil' && norm(v).startsWith('tl')));
  const good = a => a.find(v => /premium|enhanced|siri|natural|google/i.test(v.name)) || a.find(v => v.default) || a[0];
  return good(same) || good(near) || null;
}
/** 回傳 'ok'、'novoice'、'stop' */
export async function speak(text, lang, rate = 1) {
  hush(); const me = ++speaking, tag = LANGS[lang] ? LANGS[lang].tts : 'en-US';
  text = String(text || '').slice(0, 1500); if (!text) return 'ok';
  if (native) { const r = await call(id => window.TR.speak(id, text, tag, rate)); return me === speaking ? r : 'stop'; }
  if (!window.speechSynthesis) return 'novoice';
  if (!speechSynthesis.getVoices().length) await new Promise(r => { speechSynthesis.addEventListener('voiceschanged', r, { once: true }); setTimeout(r, 700); });
  const v = voiceOf(tag); if (!v && speechSynthesis.getVoices().length) return 'novoice';
  return new Promise(res => {
    const u = new SpeechSynthesisUtterance(text); if (v) u.voice = v; u.lang = v ? v.lang : tag; u.rate = rate;
    let n = 0; const end = r => { clearTimeout(t); clearInterval(iv); res(r); }, t = setTimeout(() => end('ok'), 4000 + text.length * 400 / rate);
    const iv = setInterval(() => { if (++n > 5 && !speechSynthesis.speaking && !speechSynthesis.pending) end('ok'); }, 300);     // iPhone 偶爾不通知唸完了：自己看
    u.onend = () => end('ok'); u.onerror = e => end(e.error === 'canceled' || e.error === 'interrupted' ? 'stop' : 'ok');
    window.__utter = u; speechSynthesis.speak(u);                    // 掛在 window 上，不然 iPhone 有時唸到一半就停
  });
}
export function hush() { speaking++; if (native) window.TR.hush(); else if (window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel(); }

// ---------- 錄音 ----------
let rec = null, asking = false;
/** 正在等麥克風打開（第一次會跳權限視窗，安卓會以為是離開 App）。 */
export const askingMic = () => asking;
async function mic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('這個瀏覽器不能錄音');
  asking = true;
  try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { throw new Error(e.name === 'NotAllowedError' ? '沒有麥克風權限，請到手機設定允許' : '打不開麥克風'); }
  finally { asking = false; }
}
export const recording = () => !!rec;
/** 開始聽。講完停 1.4 秒會自動結束；onLevel(0～1) 給畫面跳動用。回傳 WAV 的 base64；沒有聲音回 null，取消回 false。 */
export async function listen(onLevel, max = 30) {
  if (rec) { rec.cancel(); for (let i = 0; rec && i < 10; i++) await new Promise(r => setTimeout(r, 60)); if (rec) return false; }     // 上一段還沒收完：先等它關掉
  hush();
  const me = rec = { stop() { me.asked = true; }, cancel() { me.dead = true; me.asked = true; } };
  const Ctx = window.AudioContext || window.webkitAudioContext, ac = new Ctx();            // iPhone：要在按下去的當下建立，等麥克風打開才建會沒有聲音
  ac.resume().catch(() => { });
  let st;
  try { st = await mic(); } catch (e) { rec = null; ac.close().catch(() => { }); throw e; }
  if (document.hidden) me.cancel();                                                        // 等權限的時候人已經離開了
  try { if (ac.state === 'suspended') await ac.resume(); } catch (e) { }
  const src = ac.createMediaStreamSource(st), sp = ac.createScriptProcessor(4096, 1, 1), out = [];
  let floor = 0.006, talked = 0, quiet = 0, time = 0;
  return new Promise(res => {
    const done = r => {
      if (!rec) return; rec = null; sp.onaudioprocess = null;
      try { src.disconnect(); sp.disconnect(); } catch (e) { }
      st.getTracks().forEach(t => t.stop()); ac.close().catch(() => { }); res(r);
    };
    const finish = () => done(me.dead ? false : talked > .15 ? b64(toWav(out, ac.sampleRate)) : null);
    sp.onaudioprocess = e => {
      const d = e.inputBuffer.getChannelData(0), dt = d.length / ac.sampleRate; let s = 0;
      for (let i = 0; i < d.length; i++) s += d[i] * d[i];
      const v = Math.sqrt(s / d.length); time += dt;
      if (!talked) floor = time < .3 ? Math.max(.003, Math.min(.02, v)) : Math.min(floor, Math.max(.003, v));
      const loud = v > Math.max(.012, floor * 2.6);
      if (loud) { talked += dt; quiet = 0; } else quiet += dt;
      out.push(new Float32Array(d)); if (!talked && out.length > 8) out.shift();   // 開口前只留一小段，不錄一大段安靜
      onLevel && onLevel(Math.min(1, v * 9));
      if (me.asked || time > max || (talked > .15 && quiet > 1.4) || (talked <= .15 && time > 8)) finish();
    };
    src.connect(sp); sp.connect(ac.destination);
    setTimeout(() => { if (rec === me) finish(); }, (max + 3) * 1000);
  });
}
/**
 * 一直聽（自動對話用）。要在手指按下的當下呼叫；每講完一段就呼叫 onSeg(base64)，麥克風自己斷掉呼叫 onDead()。
 * 要唸出來之前先 pause()：放掉麥克風，手機才不會聽到自己唸的，聲音也才不會變小；唸完再 start()。
 */
export function openEar(onLevel, onSeg, onDead) {
  hush(); const Ctx = window.AudioContext || window.webkitAudioContext, cut = new Cutter(); let ac = new Ctx(), st = null, src, sp, beat = 0, on = false, closed = false;
  ac.resume().catch(() => { });
  const send = s => { if (s && !closed) onSeg(b64(toWav(s, ac.sampleRate))); };
  const drop = () => { on = false; if (sp) sp.onaudioprocess = null; try { src.disconnect(); sp.disconnect(); } catch (e) { } if (st) st.getTracks().forEach(t => t.stop()); st = src = sp = null; };
  const wire = async () => {
    try { if (ac.state !== 'running') await Promise.race([ac.resume(), new Promise(r => setTimeout(r, 800))]); } catch (e) { }
    beat = 0; src = ac.createMediaStreamSource(st); sp = ac.createScriptProcessor(4096, 1, 1);
    sp.onaudioprocess = e => { beat = Date.now(); const d = e.inputBuffer.getChannelData(0), s = cut.push(d, d.length / ac.sampleRate); onLevel && onLevel(Math.min(1, cut.level * 9)); send(s); };
    src.connect(sp); sp.connect(ac.destination);
    for (let i = 0; i < 25 && !beat && !closed; i++) await new Promise(r => setTimeout(r, 100));
    return !!beat;
  };
  const dog = setInterval(() => { if (on && Date.now() - beat > 3000) { ear.close(); onDead(); } }, 1000);
  const ear = {
    get talking() { return on && cut.talking; },
    async start() {
      if (closed || on) return; st = await mic(); if (closed) return drop();
      if (!await wire() && !closed) { try { src.disconnect(); sp.disconnect(); } catch (e) { } ac.close().catch(() => { }); ac = new Ctx(); if (!await wire() && !closed) { ear.close(); throw new Error('麥克風沒有聲音進來，請用「按一下說話」'); } }   // 有時 iPhone 唸完後舊的收音會停住：換一個新的再試一次
      if (closed) return drop(); on = true;
    },
    pause() { if (cut.talking) send(cut.cut()); cut.reset(); cut.seg = []; drop(); },
    cut() { if (cut.talking) send(cut.cut()); },
    close() { if (closed) return; closed = true; clearInterval(dog); drop(); ac.close().catch(() => { }); },
  };
  return ear;
}
/** 自動對話時不要讓螢幕自己關掉。 */
let lock = null, want = false;
export async function awake(v) {
  want = v; if (native) { if (window.TR.awake) window.TR.awake(v); return; }
  if (!v) { if (lock) lock.release().catch(() => { }); lock = null; return; }
  try { const l = await navigator.wakeLock.request('screen'); if (want) lock = l; else l.release().catch(() => { }); } catch (e) { }
}
export const stopListen = () => rec && rec.stop();
export const cancelListen = () => rec && rec.cancel();

// ---------- 照片 ----------
/** 縮到 1600 以內再送出（順便拿掉照片裡的地點資訊）。回傳 {b64,url} */
export async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('這張圖打不開')); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    const u = c.toDataURL('image/jpeg', .85); return { b64: u.split(',')[1], url: u };
  } finally { URL.revokeObjectURL(url); }
}

// ---------- 複製、存檔、開網頁 ----------
export async function copy(t) {
  if (native) { window.TR.copy(t); return true; }
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
  const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select();
  const ok = document.execCommand('copy'); a.remove(); return ok;
}
export async function paste() { if (native) return window.TR.paste(); try { return await navigator.clipboard.readText(); } catch (e) { return ''; } }
export async function save(text, name) {
  if (native) return call(id => window.TR.save(id, name, text));
  const f = new File([text], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return 'ok'; } catch (e) { if (e.name === 'AbortError') return 'cancel'; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000); return 'ok';
}
export function openUrl(u) { if (native) window.TR.open(u); else window.open(u, '_blank', 'noopener'); }
export async function persist() { try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { } }
