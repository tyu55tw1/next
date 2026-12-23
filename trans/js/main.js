// 翻譯學習：畫面。四頁（翻譯、面對面、學習、單字本）＋一層一層疊上去的小畫面。
import * as C from './core.js';
import * as D from './device.js';
import { VERSION } from './version.js';
const { LANGS, TONES } = C, $ = (q, e = document) => e.querySelector(q), now = () => Date.now();

// ---------- 樣板：${} 一律跳脫，要放 HTML 只能用 h`` 的結果 ----------
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const val = v => v == null || v === false ? '' : Array.isArray(v) ? v.map(val).join('') : v instanceof Raw ? v.s : C.esc(v);
const h = (s, ...v) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? val(v[i]) : ''), ''));
const P = {
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3', cam: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7',
  play: 'M4 10v4h4l5 4V6l-5 4zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11', slow: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  star: 'M12 4l2.5 5.2 5.7.8-4.1 4 1 5.7L12 17l-5.1 2.7 1-5.7-4.1-4 5.7-.8z', find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l4.5 4.5', big: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  back: 'M15 5l-7 7 7 7', x: 'M6 6l12 12M18 6L6 18', swap: 'M4 8h15l-3-3M20 16H5l3 3', tr: 'M4 5h9M8.5 3v2M5 14c3-1 6-4 7-9M6.5 9c1 2 3 4 5 5M12 20l4.5-10L21 20M13.6 16.5h5.8',
  face: 'M3 4h12v8H8l-3 3v-3H3zM18 9h3v8h-2v3l-3-3h-6v-2', learn: 'M3 8l9-4 9 4-9 4zM7 10v5c2 2 8 2 10 0v-5M21 8v6', book: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12M9 8h6',
  gear: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4',
  plus: 'M12 5v14M5 12h14', flip: 'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5', img: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9z', stop: 'M7 7h10v10H7z', loop: 'M17 3l4 4-4 4M3 11V9a2 2 0 0 1 2-2h16M7 21l-4-4 4-4M21 13v2a2 2 0 0 1-2 2H3',
};
const ic = n => new Raw(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`);
const btn = (a, icon, text, o = {}) => h`<button type="button" class="btn ${o.c || ''}" data-a="${a}" data-v="${o.v == null ? '' : o.v}" ${o.dis ? new Raw('disabled') : ''} ${text ? '' : new Raw(`aria-label="${C.esc(o.say || '')}"`)}>${icon ? ic(icon) : ''}${text ? h`<span>${text}</span>` : ''}</button>`;
const dir = l => new Raw(LANGS[l] && LANGS[l].rtl ? 'dir="rtl"' : `lang="${LANGS[l] ? LANGS[l].tts : ''}"`);

// ---------- 資料 ----------
const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem('trans.' + k)); return v == null ? d : v; } catch (e) { return d; } };
const put = (k, v) => { try { localStorage.setItem('trans.' + k, JSON.stringify(v)); } catch (e) { toast('手機空間滿了，這次沒有存到'); } };
let set = { me: 'zh', ot: 'en', tone: 'n', rate: 1, auto: true, flip: true, big: false, level: 1, dirc: 'm', ...get('set', {}) };
let cards = get('cards', []), hist = get('hist', []), days = get('days', {});
const saveSet = () => put('set', set), saveCards = () => put('cards', cards), mine = () => cards.filter(c => c.lang === set.ot);
const did = (n = 1) => { const k = C.dayKey(now()); days[k] = (days[k] || 0) + n; const ks = Object.keys(days).sort(); while (ks.length > 400) delete days[ks.shift()]; put('days', days); };

let tab = 'tr', out = null, busy = '', draft = '', talk = [], face = { side: '', st: '' }, level = 0, layers = [], q = '', flt = '';
const body = () => $('#main'), top = () => layers[layers.length - 1];

// ---------- 提示 ----------
let tt; function toast(s) { const e = $('#toast'); e.textContent = s; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 2600); }
function oops(e) { if (e instanceof D.NoKey) { toast(e.message); push('key'); } else toast(e.message || '出錯了，再試一次'); }
const noVoice = new Set();                                           // 沒有語音的提醒，一種語言只講一次
async function sayIt(text, lang, slow) { const r = await D.speak(text, lang, slow ? .6 : set.rate); if (r === 'novoice' && !noVoice.has(lang)) noVoice.add(lang), toast(`手機沒有${LANGS[lang] ? LANGS[lang].n : ''}的語音，到手機設定下載語音就能唸`); }

// ---------- 骨架 ----------
const TABS = [['tr', 'tr', '翻譯'], ['fa', 'face', '面對面'], ['le', 'learn', '學習'], ['bo', 'book', '單字本']];
function draw() {
  document.documentElement.classList.toggle('bigtext', !!set.big);
  const due = mine().filter(c => C.isDue(c, now())).length;
  $('#tabs').innerHTML = h`${TABS.map(([k, i, n]) => h`<button type="button" class="tab ${k === tab ? 'on' : ''}" data-a="tab" data-v="${k}" ${k === tab ? new Raw('aria-current="page"') : ''}>${ic(i)}<span>${n}</span>${k === 'le' && due ? h`<i>${due > 99 ? '99+' : due}</i>` : ''}</button>`)}`;
  $('#top').innerHTML = h`<div class="langs"><button type="button" class="lang" data-a="pick" data-v="me" aria-label="我的語言">${LANGS[set.me].n}</button>${btn('swap', 'swap', '', { c: 'ghost', say: '左右對調' })}<button type="button" class="lang" data-a="pick" data-v="ot" aria-label="對方的語言">${LANGS[set.ot].n}</button></div>${btn('push', 'gear', '', { c: 'ghost', v: 'set', say: '設定' })}`;
  document.body.dataset.tab = tab; body().className = 'v-' + tab;
  body().innerHTML = { tr: vTr, fa: vFa, le: vLe, bo: vBo }[tab]();
  if (tab === 'tr') { const t = $('#src'); t.value = draft; grow(t); }
  if (tab === 'fa') scrollFace();
}
const grow = t => { t.style.height = 'auto'; t.style.height = Math.min(320, Math.max(112, t.scrollHeight)) + 'px'; };

// ---------- ① 翻譯 ----------
const vTr = () => h`<div class="two"><section class="card inp">
  <textarea id="src" data-i="src" rows="3" maxlength="4000" placeholder="打字、說話或拍照。${LANGS[set.me].n}和${LANGS[set.ot].n}都可以，會自動判斷"></textarea>
  <div class="tools">${btn('mic', busy === 'mic' ? 'stop' : 'mic', busy === 'mic' ? '說完了' : '說話', { c: busy === 'mic' ? 'live' : '' })}${btn('photo', 'cam', '拍照')}${btn('paste', 'paste', '貼上')}${btn('clear', 'x', '清除')}</div>
  <div class="row"><div class="chips" role="group" aria-label="語氣">${Object.entries(TONES).map(([k, n]) => h`<button type="button" class="chip ${set.tone === k ? 'on' : ''}" data-a="tone" data-v="${k}">${n}</button>`)}</div>${btn('go', '', busy === 'go' || busy === 'wait' ? '翻譯中…' : '翻譯', { c: 'main', dis: busy === 'go' || busy === 'wait' })}</div>
  <div class="meter" id="meter" ${busy === 'mic' ? '' : new Raw('hidden')}><i></i><span>正在聽，講完停一下就會自動翻譯</span></div></section>
  <div><div id="out" aria-live="polite">${out ? vOut(out) : D.hasKey() ? '' : vNoKey()}</div>
  ${hist.length ? h`<section class="card"><div class="hd"><h2>最近翻過的</h2>${btn('histclear', '', '清空', { c: 'ghost sm' })}</div><ul class="list">${hist.slice(0, 30).map((x, i) => h`<li><button type="button" class="line" data-a="hist" data-v="${i}"><b>${x.t}</b><small>${x.s}</small></button></li>`)}</ul></section>` : ''}</div></div>`;
const vNoKey = () => h`<section class="card tip"><h2>先設定一次金鑰，功能才會全開</h2><p>現在只能翻短句。設定免費的 Gemini 金鑰後，才能說話、拍照、面對面翻譯和學習。</p>${btn('push', '', '看怎麼設定', { c: 'main', v: 'key' })}</section>`;
const has = (w, l) => cards.some(c => c.lang === l && c.w === w);
function pair(x) { return x.from === x.me ? { w: x.t, m: x.s, r: x.r, lang: x.ot } : { w: x.s, m: x.t, r: x.sr, lang: x.from }; }      // 第三種語言也存在它自己那一種底下
function vOut(x) {
  if (x.photo) return vPhoto(x);
  const to = x.from === x.me ? x.ot : x.me, p = pair(x), saved = has(p.w, p.lang);
  return h`<section class="card res"><p class="src" ${dir(x.from)}>${x.s}</p>${x.sr && x.from !== x.me ? h`<p class="rd">${x.sr}</p>` : ''}
    <p class="big" ${dir(to)}>${x.t}</p>${x.r && to !== x.me ? h`<p class="rd">${x.r}</p>` : ''}
    <div class="acts">${btn('say', 'play', '唸出來', { c: 'main' })}${btn('slow', 'slow', '慢慢唸')}${btn('push', 'big', '給人看', { v: 'show' })}${btn('copy', 'copy', '複製')}${LANGS[p.lang] ? btn('keep', 'star', saved ? '已存' : '存起來', { c: saved ? 'on' : '' }) : ''}${x.basic || !LANGS[p.lang] ? '' : btn('push', 'find', '解析', { v: 'exp' })}</div>
    ${x.alts && x.alts.length ? h`<div class="alts"><h3>也可以說</h3>${x.alts.map((a, i) => h`<button type="button" class="line" data-a="alt" data-v="${i}" ${dir(to)}>${a}</button>`)}</div>` : ''}
    ${x.basic ? h`<p class="mini">這是簡易翻譯（文字會送到 MyMemory 翻譯）。設定金鑰後會更準、更自然。</p>` : ''}</section>`;
}
const vPhoto = x => h`<section class="card res"><div class="hd"><h2>照片翻譯</h2></div><img class="shot" src="${x.url}" alt="拍的照片"><p class="mini">${x.about}</p>
  ${x.lines.length ? h`<ul class="list">${x.lines.map((l, i) => h`<li class="pl"><div><b ${dir(x.to)}>${l.t}</b><small ${dir(x.lang)}>${l.s}</small></div>${btn('psay', 'play', '', { v: i, c: 'ghost', say: '唸原文' })}${x.lang === set.ot ? btn('pkeep', 'star', '', { v: i, c: 'ghost ' + (has(l.s, x.lang) ? 'on' : ''), say: '存進單字本' }) : ''}</li>`)}</ul>` : h`<p>這張照片沒有看到文字，靠近一點、拍清楚再試一次。</p>`}</section>`;

function result(x) {
  out = { me: set.me, ot: set.ot, sr: '', r: '', alts: [], ...x }; const to = out.from === out.me ? out.ot : out.me;
  out.r = C.read(out.r, to, out.t); out.sr = C.read(out.sr, out.from, out.s);
  const { basic, me, ot, from, s, t, r, sr, alts } = out;
  hist = [{ basic, me, ot, from, s, t, r, sr, alts }, ...hist.filter(y => y.s !== s || y.t !== t)].slice(0, 100); put('hist', hist);
}
async function translate() {
  const s = draft.trim(); if (!s) return toast('先打字，或按「說話」');
  if (busy) return; D.primeVoice(); busy = 'go'; draw();
  try { const x = D.hasKey() ? await D.ai(C.pTranslate(s, set.me, set.ot, set.tone)) : await D.simple(s, set.me, set.ot); if (!x.t) throw new Error('翻不出來，換個說法試試'); result({ ...x, s }); }
  catch (e) { oops(e); } finally { busy = ''; draw(); }
  if (innerWidth < 700 && out) $('#out').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
const meter = v => { level = v; document.querySelectorAll('#meter i, .mic.live > i, .lay .meter i').forEach(m => m.style.setProperty('--v', v.toFixed(2))); };
/** 錄一段；回傳 base64，或 null（沒聲音、取消） */
async function hear() { const w = await D.listen(meter); if (w === null) toast('沒有聽到聲音，靠近一點再說一次'); return w || null; }
async function micTr() {
  if (busy === 'mic') return D.stopListen(); if (busy) return;
  if (!D.hasKey()) return oops(new D.NoKey('說話翻譯要先設定金鑰'));
  D.primeVoice(); busy = 'mic'; draw();
  try {
    const w = await hear(); if (!w) return; busy = 'wait'; draw();
    const x = await D.ai(C.pSpeech(w, set.me, set.ot), 20000); if (x.speech === false || !x.heard || !x.t) return toast('聽不清楚，再說一次');
    draft = x.heard; result({ ...x, s: x.heard }); if (set.auto) sayIt(x.t, x.from === set.me ? set.ot : set.me);
  } catch (e) { oops(e); } finally { busy = ''; draw(); }
}
async function photo(f) {
  if (!f || busy) return; if (!D.hasKey()) return oops(new D.NoKey('拍照翻譯要先設定金鑰'));
  busy = 'go'; draw();
  try { const p = await D.shrink(f), x = await D.ai(C.pPhoto(p.b64, set.me, set.ot), 30000), lang = LANGS[x.lang] ? x.lang : (x.lang || '').slice(0, 2) in LANGS ? x.lang.slice(0, 2) : set.ot; out = { photo: true, url: p.url, about: x.about, lines: x.lines || [], lang, to: lang === set.me ? set.ot : set.me }; }
  catch (e) { oops(e); } finally { busy = ''; draw(); }
}
function keep(c) {
  if (has(c.w, c.lang)) { cards = cards.filter(x => !(x.lang === c.lang && x.w === c.w)); saveCards(); toast('已從單字本拿掉'); return false; }
  cards.unshift(C.newCard({ ...c, r: C.read(c.r, c.lang, c.w) }, now())); saveCards(); D.persist(); toast('已存進單字本'); return true;
}

// ---------- ② 面對面 ----------
const says = (l, hint) => h`<div class="says" data-half="${l}">${talk.length ? talk.map((m, i) => h`<button type="button" class="msg ${m.from === l ? 'own' : ''}" data-a="fsay" data-v="${i}"><b ${dir(l)}>${m.from === l ? m.heard : m.t}</b>${m.from !== l && m.r && l !== set.me ? h`<small>${m.r}</small>` : ''}</button>`) : h`<p class="hint" ${dir(l)}>${hint}</p>`}</div>`;
function vFa() {
  const half = (l, up) => au ? vAuto(l, up) : h`<section class="half ${up ? 'them' : 'us'} ${up && set.flip ? 'turn' : ''}">${says(l, LANGS[l].tap)}
    <button type="button" class="mic ${face.side === l ? face.st : ''}" data-a="fmic" data-v="${l}" ${face.side && face.side !== l ? new Raw('disabled') : ''}><i></i>${ic(face.side === l && face.st === 'live' ? 'stop' : 'mic')}<span ${dir(l)}>${face.side === l ? (face.st === 'live' ? LANGS[l].hear : LANGS[l].wait) : LANGS[l].tap}</span></button></section>`;
  return h`${half(set.ot, true)}<div class="mid">${btn('fall', au ? 'stop' : 'loop', au ? '停止自動對話' : '自動對話', { c: 'all ' + (au ? 'live' : 'main'), dis: !!face.side })}${btn('fflip', 'flip', set.flip ? '對面看' : '同一邊看', { c: 'sm' })}${btn('fauto', 'play', set.auto ? '自動唸' : '不唸', { c: 'sm ' + (set.auto ? 'on' : '') })}${btn('fkeep', 'star', '存這句', { c: 'sm', dis: !talk.length })}${btn('fclear', 'trash', '清空', { c: 'sm', dis: !talk.length })}</div>${half(set.me, false)}`;
}
const scrollFace = () => document.querySelectorAll('.says').forEach(e => { e.scrollTop = e.scrollHeight; });
async function micFace(l) {
  if (face.side === l && face.st === 'live') return D.stopListen(); if (face.side) return;
  if (!D.hasKey()) return oops(new D.NoKey('面對面翻譯要先設定金鑰'));
  D.primeVoice(); face = { side: l, st: 'live' }; draw(); let say = null;
  try {
    const w = await hear(); if (!w) return; face.st = 'wait'; draw();
    const x = await D.ai(C.pSpeech(w, set.me, set.ot, l), 20000); if (x.speech === false || !x.heard || !x.t) return toast('聽不清楚，再說一次');
    const to = l === set.me ? set.ot : set.me; talk.push({ from: l, to, heard: x.heard, t: x.t, r: C.read(x.r, to, x.t) }); if (talk.length > 60) talk.shift(); say = [x.t, to];
  } catch (e) { oops(e); } finally { face = { side: '', st: '' }; if (tab === 'fa') draw(); }
  if (say && set.auto) sayIt(...say);
}
// 自動對話：點一次就一直聽，誰講話就翻給另一個人。翻譯的時候還在聽（接著講的不會漏），要唸的時候才關麥克風。
let au = null;
const nap = ms => new Promise(r => setTimeout(r, ms));
function vAuto(l, up) {
  const st = au.st, t = LANGS[l];
  return h`<section class="half ${up ? 'them' : 'us'} ${up && set.flip ? 'turn' : ''}">${says(l, t.free)}
    <button type="button" class="mic auto ${st === 'live' || st === 'wait' ? 'live' : ''}" data-a="fnow"><i></i>${ic(st === 'say' ? 'play' : 'mic')}<span ${dir(l)}>${{ live: t.hear, wait: t.wait, say: t.out }[st] || '…'}</span></button></section>`;
}
function autoStop(msg) { const a = au; if (!a) return; au = null; if (a.ear) a.ear.close(); if (a.next) a.next(); D.hush(); D.awake(false); if (msg) toast(msg); if (tab === 'fa') draw(); }
async function autoTalk() {
  if (au) return autoStop(); if (face.side || D.recording()) return;
  if (!D.hasKey()) return oops(new D.NoKey('自動對話要先設定金鑰'));
  D.primeVoice(); const a = au = { st: '', jobs: [], said: [], none: 0, bad: 0, at: now(), last: [], back: 0, echo: 0 }, on = () => au === a;
  const show = s => { if (on() && a.st !== s) { a.st = s; draw(); } };
  a.ear = D.openEar(meter, w => { a.jobs.push({ w, at: now() }); a.at = now(); }, () => { if (on()) autoStop('麥克風被中斷了，再按一次「自動對話」'); });
  D.awake(true); draw();
  try {
    await a.ear.start(); show('live');
    while (on()) {
      if (a.jobs.length) {
        const j = a.jobs.shift(), { me, ot } = set; show('wait'); let x = null;
        try { x = await D.ai(C.pSpeech(j.w, me, ot, null, true), 7000); a.bad = 0; }
        catch (e) { if (!on()) return; if (e instanceof D.Fatal || e instanceof D.NoKey || ++a.bad >= 4) return autoStop(e.message); toast(e.message); if (!j.again) { j.again = 1; a.jobs.unshift(j); } await nap((e.sec || 1) * 1000); continue; }
        if (!on()) return; a.echo = x && j.at - a.back < 4000 && a.last.some(t => C.echo(x.heard, t)) ? a.echo + 1 : 0; const own = a.echo > 1;      // 對方也回一句「Hello」是正常的；連續兩次才是手機聽到自己
        if (x && x.speech !== false && x.heard && x.t && !own) {
          const from = C.speaker(x.from, me, ot), to = from === me ? ot : me; a.none = 0;
          talk.push({ from, to, heard: x.heard, t: x.t, r: C.read(x.r, to, x.t) }); if (talk.length > 60) talk.shift(); draw(); if (set.auto) a.said.push([x.t, to]);
        } else if (x && ++a.none >= 8) return autoStop('旁邊太吵，一直聽到雜音，先停下來了');
        if (!a.jobs.length && !a.said.length) show('live');
      } else if (a.said.length && !(a.ear.talking && now() - a.at < 15000)) {          // 有人還在講就先不要蓋過他
        const l = a.said.splice(0); a.ear.pause(); if (a.jobs.length) { a.said.unshift(...l); await a.ear.start(); continue; }
        show('say'); await nap(150);
        for (const [t, to] of l) { if (!on()) return; await Promise.race([sayIt(t, to), new Promise(r => { a.next = r; })]); }
        if (!on()) return; D.hush(); await nap(250); a.last = l.map(y => y[0]); await a.ear.start(); a.back = a.at = now(); show('live');
      } else { if (now() - a.at > 180000 && !a.ear.talking) return autoStop('3 分鐘沒有人說話，自動對話先停了'); await nap(100); }
    }
  } catch (e) { if (on()) { autoStop(); oops(e); } }
}

// ---------- ③ 學習 ----------
function vLe() {
  const m = mine(), due = m.filter(c => C.isDue(c, now())).length, st = C.streak(days, now()), n = days[C.dayKey(now())] || 0;
  return h`<div class="two"><div><section class="card hero"><p class="mini">學${LANGS[set.ot].n}・單字本 ${m.length} 個</p><p class="huge">${due ? h`${due} 個要複習` : m.length ? '今天複習完了' : '先存幾個單字吧'}</p><p class="mini">${st ? `連續 ${st} 天` : '今天開始累積天數'}・今天練了 ${n} 次</p>
    ${btn('review', '', due ? '開始複習' : '提早複習', { c: 'main wide', dis: !m.length })}<div class="pairb">${btn('quiz', '', '小測驗', { dis: m.length < 4 })}${btn('sayl', '', '跟讀練習', { dis: !m.length })}</div>${m.length < 4 ? h`<p class="mini">存滿 4 個不同的單字就能測驗。</p>` : ''}</section></div>
    <div><section class="card"><h2>學新單字</h2><div class="chips">${C.TOPICS.map(t => h`<button type="button" class="chip" data-a="lesson" data-v="${t}">${t}</button>`)}</div><form data-f="lesson" class="ask"><input id="topic" maxlength="60" placeholder="或自己打主題，例如：看牙醫" enterkeyhint="go" autocomplete="off"><button class="btn main">出題</button></form>
    <div class="row"><span class="mini">程度</span><div class="chips">${Object.entries(C.LEVELS).map(([k, v]) => h`<button type="button" class="chip ${+k === set.level ? 'on' : ''}" data-a="level" data-v="${k}">${v}</button>`)}</div></div></section>
    <section class="card"><h2>情境對話</h2><p class="mini">AI 演對方，你用${LANGS[set.ot].n}回答，說錯會幫你改。</p><div class="chips">${C.SCENES.map(t => h`<button type="button" class="chip" data-a="scene" data-v="${t}">${t}</button>`)}</div><form data-f="scene" class="ask"><input id="scene" maxlength="80" placeholder="或自己打情境，例如：退貨" enterkeyhint="go" autocomplete="off"><button class="btn main">開始</button></form></section></div></div>`;
}

// ---------- ④ 單字本 ----------
function rows() {
  const k = q.trim().toLowerCase(), l = cards.filter(c => c.lang === (flt || set.ot) && (!k || [c.w, c.m, c.r].some(v => (v || '').toLowerCase().includes(k))));
  return l.length ? h`<ul class="list">${l.slice(0, 300).map(c => h`<li class="pl"><button type="button" class="line" data-a="card" data-v="${c.id}"><b ${dir(c.lang)}>${c.w}</b>${c.r ? h`<small>${c.r}</small>` : ''}<span>${c.m}</span></button>${btn('csay', 'play', '', { v: c.id, c: 'ghost', say: '唸出來' })}</li>`)}</ul>${l.length > 300 ? h`<p class="mini">還有 ${l.length - 300} 個，用搜尋找。</p>` : ''}` : h`<p class="mini">${k ? '沒有找到。' : '還沒有單字。翻譯完按「存起來」，或按上面的「新增」。'}</p>`;
}
function vBo() {
  const ls = [...new Set([set.ot, ...cards.map(c => c.lang)])];
  return h`<section class="card"><div class="ask"><input id="q" data-i="q" value="${q}" placeholder="搜尋單字或意思" autocomplete="off" enterkeyhint="search">${btn('push', 'plus', '新增', { c: 'main', v: 'add' })}</div>${ls.length > 1 ? h`<div class="chips">${ls.map(l => h`<button type="button" class="chip ${(flt || set.ot) === l ? 'on' : ''}" data-a="flt" data-v="${l}">${LANGS[l].n} ${cards.filter(c => c.lang === l).length}</button>`)}</div>` : ''}<div id="rows">${rows()}</div></section>`;
}

// ---------- 疊上去的畫面 ----------
function push(n, p = {}) { layers.push({ n, ...p }); drawL(true); }
function pop() { const l = layers.pop(); D.cancelListen(); D.hush(); if (l && l.done) l.done(); drawL(); if (!layers.length) draw(); }
function drawL(fresh) {
  const l = top(), e = $('#layer'); if (!l) { e.hidden = true; e.innerHTML = ''; return; }
  const y = fresh ? 0 : ($('.lay .in') || {}).scrollTop || 0, v = L[l.n](l);
  e.hidden = false; e.innerHTML = h`<div class="lay ${v.c || ''}" role="dialog" aria-modal="true" aria-label="${v.t}"><header>${btn('pop', 'back', '', { c: 'ghost', say: '返回' })}<h1>${v.t}</h1>${v.r || h`<span class="sp"></span>`}</header><div class="in">${v.b}</div>${v.f ? h`<footer>${v.f}</footer>` : ''}</div>`;
  $('.lay .in').scrollTop = y; if (v.after) v.after();
}
const wait = s => h`<div class="wait"><i></i><p>${s}</p></div>`;
const word = (c, i, o = {}) => h`<li class="pl"><div><b ${dir(o.l)}>${c.w}</b>${c.r ? h`<small>${c.r}</small>` : ''}<span>${c.m}</span>${c.ex ? h`<em ${dir(o.l)}>${c.ex}</em><small>${c.exm}</small>` : ''}</div>${btn('lsay', 'play', '', { v: i, c: 'ghost', say: '唸出來' })}${btn('lkeep', 'star', '', { v: i, c: 'ghost ' + (has(c.w, o.l) ? 'on' : ''), say: '存進單字本' })}</li>`;

const L = {
  pick: l => ({ t: l.k === 'me' ? '我的語言' : '對方的語言（也是要學的）', b: h`<div class="grid">${Object.entries(LANGS).map(([k, v]) => h`<button type="button" class="opt ${set[l.k] === k ? 'on' : ''}" data-a="setlang" data-v="${k}">${v.n}</button>`)}</div>` }),

  show() { const x = out, to = x.from === x.me ? x.ot : x.me, n = [...x.t].length; return { t: '給對方看', c: 'full', b: h`<p class="giant ${n < 12 ? 'xl' : n < 40 ? 'l' : ''} ${top().up ? 'turn' : ''}" ${dir(to)}>${x.t}</p>`, f: h`${btn('turn', 'flip', '轉過去')}${btn('say', 'play', '唸給對方聽', { c: 'main' })}` }; },

  exp(l) {
    const p = pair(out);
    if (!l.d && !l.go) { l.go = true; D.ai(C.pExplain(p.w, p.lang, out.me), 25000).then(d => { l.d = { ...d, words: (d.words || []).filter(c => /[\p{L}\p{N}]/u.test(c.w)) }; }, e => { layers = layers.filter(x => x !== l); oops(e); }).finally(() => drawL()); }
    return { t: '逐字解析', b: l.d ? h`<p class="big" ${dir(p.lang)}>${p.w}</p><p class="mini">${p.m}</p><ul class="list words">${l.d.words.map((c, i) => word({ ...c, m: (c.p ? '［' + c.p + '］' : '') + c.m, r: C.read(c.r, p.lang, c.w) }, i, { l: p.lang }))}</ul>${(l.d.grammar || []).length ? h`<h2>文法</h2>${l.d.grammar.map(g => h`<p class="gr"><b>${g.g}</b>${g.m}</p>`)}` : ''}${l.d.tip ? h`<p class="tipb">${l.d.tip}</p>` : ''}<p class="mini">AI 解析，偶爾會有錯，重要的再查一次字典。</p>` : wait('正在解析…') };
  },

  lesson(l) {
    if (!l.d && !l.go) { l.go = true; D.ai(C.pLesson(set.ot, set.me, l.topic, set.level, mine().map(c => c.w)), 25000).then(d => { l.d = (d.items || []).filter(x => x.w && x.m).map(x => ({ ...x, r: C.read(x.r, set.ot, x.w), exr: C.read(x.exr, set.ot, x.ex) })); did(); }, e => { layers = layers.filter(x => x !== l); oops(e); }).finally(() => drawL()); }
    const left = (l.d || []).filter(c => !has(c.w, set.ot)).length;
    return { t: l.topic, b: l.d ? h`<ul class="list words">${l.d.map((c, i) => word(c, i, { l: set.ot }))}</ul>` : wait('正在挑單字…'), f: l.d ? h`${btn('again', '', '換一批')}${btn('keepall', 'star', left ? `全部存起來（${left}）` : '都存好了', { c: 'main', dis: !left })}` : '' };
  },

  review(l) {
    const c = l.list[l.i], n = now();
    if (!c) return { t: '複習', b: h`<div class="fin"><p class="huge">完成 ${l.i} 個</p><p>${l.bad ? `有 ${l.bad} 個忘了，10 分鐘後會再出現。` : '全部都記得，很棒！'}</p></div>`, f: btn('pop', '', '回學習', { c: 'main wide' }) };
    const k = set.dirc, front = k === 'm' ? h`<p class="big" ${dir(c.lang)}>${c.w}</p>` : k === 'w' ? h`<p class="big">${c.m}</p>` : h`<p class="mini">聽聲音，想想是什麼意思</p>`;
    return { t: `複習 ${l.i + 1}／${l.list.length}`, b: h`<div class="chips mid2">${[['m', '看' + LANGS[c.lang].n], ['w', '看' + LANGS[set.me].n], ['s', '用聽的']].map(([a, t]) => h`<button type="button" class="chip ${k === a ? 'on' : ''}" data-a="dirc" data-v="${a}">${t}</button>`)}</div><div class="flash">${front}${k !== 'w' || l.open ? h`<div class="acts c">${btn('rsay', 'play', '唸')}${btn('rslow', 'slow', '慢慢唸')}</div>` : ''}
      ${l.open ? h`<hr><p class="big" ${dir(c.lang)}>${k === 'm' ? '' : c.w}</p>${c.r ? h`<p class="rd">${c.r}</p>` : ''}<p class="mean">${k === 'w' ? '' : c.m}</p>${c.ex ? h`<p class="ex" ${dir(c.lang)}>${c.ex}</p>${c.exr ? h`<p class="rd">${c.exr}</p>` : ''}<p class="mini">${c.exm}</p>` : ''}` : ''}</div>`,
      f: l.open ? h`<div class="grades">${['忘了', '有點難', '記得', '很簡單'].map((t, i) => h`<button type="button" class="g g${i}" data-a="grade" data-v="${i}"><b>${t}</b><small>${C.gap(c, i, n)}</small></button>`)}</div>` : btn('open', '', '看答案', { c: 'main wide' }),
      after: () => { if (l.said !== l.i + k && !l.open && k !== 'w') { l.said = l.i + k; sayIt(c.w, c.lang); } } };
  },

  quiz(l) {
    const x = l.qs[l.i];
    if (!x) { const r = l.qs.filter(a => a.ok).length; return { t: '測驗結果', b: h`<div class="fin"><p class="huge">${r}／${l.qs.length} 題</p><p>${r === l.qs.length ? '全對！' : '答錯的已經排進複習了：'}</p></div><ul class="list words">${l.qs.filter(a => !a.ok).map(a => h`<li><b ${dir(a.card.lang)}>${a.card.w}</b><span>${a.card.m}</span></li>`)}</ul>`, f: h`${btn('pop', '', '回學習')}${btn('quizagain', '', '再考一次', { c: 'main' })}` }; }
    return { t: `第 ${l.i + 1}／${l.qs.length} 題`, b: h`<div class="flash"><p class="mini">${{ m: '是什麼意思？', w: `${LANGS[x.card.lang].n}怎麼說？`, s: '聽聲音，選意思' }[x.kind]}</p>${x.kind === 's' ? h`<div class="acts c">${btn('qsay', 'play', '再聽一次', { c: 'main' })}${btn('qslow', 'slow', '慢慢唸')}</div>` : h`<p class="big" ${x.kind === 'm' ? dir(x.card.lang) : ''}>${x.q}</p>`}</div><div class="opts">${x.opts.map((o, i) => h`<button type="button" class="opt ${x.pick != null ? (o === x.a ? 'right' : i === x.pick ? 'wrong' : '') : ''}" data-a="ans" data-v="${i}" ${x.pick != null ? new Raw('disabled') : ''} ${x.kind === 'w' ? dir(x.card.lang) : ''}>${o}</button>`)}</div>`,
      f: x.pick != null ? h`<p class="${x.ok ? 'good' : 'badt'}">${x.ok ? '答對了' : '答案是「' + x.a + '」'}</p>${btn('qnext', '', '下一題', { c: 'main' })}` : '', after: () => { if (x.kind === 's' && !x.said) { x.said = 1; sayIt(x.card.w, x.card.lang); } } };
  },

  say(l) {
    const c = l.list[l.i], s = l.ex && c.ex ? c.ex : c.w, r = l.ex && c.ex ? c.exr : c.r, m = l.ex && c.ex ? c.exm : c.m, d = l.d;
    return { t: `跟讀 ${l.i + 1}／${l.list.length}`, b: h`${c.ex ? h`<div class="chips mid2"><button type="button" class="chip ${l.ex ? '' : 'on'}" data-a="sayex" data-v="">唸單字</button><button type="button" class="chip ${l.ex ? 'on' : ''}" data-a="sayex" data-v="1">唸例句</button></div>` : ''}<div class="flash"><p class="big" ${dir(c.lang)}>${s}</p>${r ? h`<p class="rd">${r}</p>` : ''}<p class="mini">${m}</p><div class="acts c">${btn('ssay', 'play', '聽示範')}${btn('sslow', 'slow', '慢慢唸')}</div></div>
      ${l.st === 'wait' ? wait('正在聽你唸得怎麼樣…') : l.st === 'live' ? h`<div class="meter"><i></i><span>換你唸，唸完停一下</span></div>` : d ? h`<div class="score"><p class="huge ${d.score >= 80 ? 'good' : d.score >= 50 ? '' : 'badt'}">${d.score} 分</p><p>AI 聽到：<b ${dir(c.lang)}>${d.heard}</b></p>${d.good ? h`<p class="good">${d.good}</p>` : ''}${(d.tips || []).map(t => h`<p class="gr">${t}</p>`)}<p class="mini">分數是 AI 估的，當參考就好。</p></div>` : ''}`,
      f: h`${btn('sprev', '', '上一個', { dis: !l.i })}${btn('smic', l.st === 'live' ? 'stop' : 'mic', l.st === 'live' ? '唸完了' : '換我唸', { c: 'main ' + (l.st === 'live' ? 'live' : ''), dis: l.st === 'wait' })}${btn('snext', '', '下一個', { dis: l.i >= l.list.length - 1 })}` };
  },

  chat(l) {
    if (!l.msgs) { l.msgs = []; turn(l, {}); }
    return { t: l.scene, b: h`<div class="chat">${l.msgs.map((m, i) => h`${m.me ? h`<div class="bub me"><p ${dir(set.ot)}>${m.me}</p>${m.fix ? h`<div class="fix"><b>可以這樣說</b><p ${dir(set.ot)}>${m.fix}</p><small>${m.why}</small><div class="acts">${btn('csayf', 'play', '唸', { v: i, c: 'sm' })}${btn('ckeepf', 'star', has(m.fix, set.ot) ? '已存' : '存起來', { v: i, c: 'sm ' + (has(m.fix, set.ot) ? 'on' : '') })}</div></div>` : ''}</div>` : ''}${m.ai ? h`<div class="bub ai"><p ${dir(set.ot)}>${m.ai}</p>${m.sr ? h`<small>${m.sr}</small>` : ''}${m.open ? h`<p class="mini">${m.sm}</p>` : ''}<div class="acts">${btn('csaya', 'play', '唸', { v: i, c: 'sm' })}${btn('copen', '', m.open ? '收起中文' : '看翻譯', { v: i, c: 'sm' })}</div></div>` : ''}`)}${l.st === 'wait' ? h`<div class="bub ai"><p>…</p></div>` : ''}${l.st === 'live' ? h`<div class="meter"><i></i><span>正在聽…</span></div>` : ''}<div id="end"></div></div>`,
      f: h`<form data-f="chat" class="ask"><input id="say" maxlength="300" value="${l.text || ''}" data-i="say" placeholder="用${LANGS[set.ot].n}回答，不會就打${LANGS[set.me].n}" autocomplete="off" enterkeyhint="send" ${dir(set.ot)}>${btn('cmic', l.st === 'live' ? 'stop' : 'mic', '', { c: l.st === 'live' ? 'live' : '', say: '用說的', dis: l.st === 'wait' })}<button class="btn main" ${l.st ? new Raw('disabled') : ''}>送出</button></form>`, after: () => $('#end').scrollIntoView({ block: 'end' }) };
  },

  card(l) {
    const c = cards.find(x => x.id === l.id); if (!c) return { t: '單字', b: '' };
    return { t: '單字', b: h`<div class="flash"><p class="big" ${dir(c.lang)}>${c.w}</p><div class="acts c">${btn('rsay', 'play', '唸', { v: c.id })}${btn('rslow', 'slow', '慢慢唸', { v: c.id })}</div></div>${[['r', '讀音'], ['m', '意思'], ['ex', '例句'], ['exm', '例句翻譯']].map(([k, n]) => h`<label class="fld"><span>${n}</span><textarea rows="1" data-i="edit" data-k="${k}" data-id="${c.id}">${c[k] || ''}</textarea></label>`)}<p class="mini">${c.reps ? `複習過 ${c.reps} 次，忘了 ${c.miss} 次。` : '還沒複習過。'}下次複習：${C.isDue(c, now()) ? '現在' : new Date(c.due).toLocaleDateString('zh-TW')}</p>`,
      f: h`${btn('del', 'trash', '刪除', { v: c.id, c: 'danger' })}${btn('fill', '', l.st ? '查詢中…' : c.ex ? '重查例句' : '幫我補例句', { v: c.id, c: 'main', dis: l.st })}` };
  },

  add: l => ({ t: '新增單字', b: h`<p class="mini">打${LANGS[set.ot].n}或${LANGS[set.me].n}都可以，會自動查好讀音、意思和例句。</p><form data-f="add" class="ask"><input id="neww" maxlength="80" placeholder="例如：發票" autocomplete="off" enterkeyhint="search"><button class="btn main" ${l.st ? new Raw('disabled') : ''}>${l.st ? '查詢中…' : '查'}</button></form>${l.d ? h`<ul class="list words">${word(l.d, 0, { l: set.ot })}</ul>` : ''}`, after: () => { if (!l.f) { l.f = 1; $('#neww').focus(); } } }),

  key: l => ({ t: 'Gemini 金鑰', b: h`<section class="card"><p>${D.hasKey() ? h`<b class="good">已經設定好</b>（最後 4 碼 ${D.keyTail()}）` : '免費的，不用信用卡，做一次就好。'}</p><ol class="steps"><li>按下面打開 Google AI Studio，用你的 Google 帳號登入。</li><li>按「建立 API 金鑰」（Create API key）。</li><li>按複製，回來這裡貼上。開頭是 AQ 或 AI 都可以。</li></ol>${btn('url', '', '打開 Google AI Studio', { v: 'https://aistudio.google.com/apikey', c: 'wide' })}
    <form data-f="key"><label class="fld"><span>金鑰</span><input id="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="貼在這裡"></label><div class="pairb"><button type="button" class="btn" data-a="keypaste">貼上</button><button class="btn main" ${l.st ? new Raw('disabled') : ''}>${l.st ? '測試中…' : '儲存並測試'}</button></div></form>${l.msg ? h`<p class="${l.ok ? 'good' : 'badt'}">${l.msg}</p>` : ''}${D.hasKey() ? btn('keydel', '', '移除金鑰', { c: 'ghost' }) : ''}</section><p class="mini">金鑰只存在這支手機。翻譯的文字、錄音和照片會送到 Google 的 Gemini 處理；免費版的內容 Google 可能會拿去改善服務，身分證、密碼這類資料不要翻。</p>` }),

  set: () => ({ t: '設定', b: h`<section class="card"><h2>唸的速度</h2><div class="chips">${[[.75, '慢'], [1, '一般'], [1.2, '快']].map(([v, n]) => h`<button type="button" class="chip ${set.rate === v ? 'on' : ''}" data-a="rate" data-v="${v}">${n}</button>`)}</div><h2>翻完自動唸出來</h2><div class="chips"><button type="button" class="chip ${set.auto ? 'on' : ''}" data-a="auto" data-v="1">開</button><button type="button" class="chip ${set.auto ? '' : 'on'}" data-a="auto" data-v="">關</button></div><p class="mini">說話翻譯和面對面會用到。</p><h2>字的大小</h2><div class="chips"><button type="button" class="chip ${set.big ? '' : 'on'}" data-a="big" data-v="">一般</button><button type="button" class="chip ${set.big ? 'on' : ''}" data-a="big" data-v="1">大</button></div></section>
    <section class="card"><h2>金鑰</h2><p class="mini">${D.hasKey() ? '已設定，最後 4 碼 ' + D.keyTail() : '還沒設定'}</p>${btn('push', '', D.hasKey() ? '更換或測試金鑰' : '設定金鑰', { v: 'key', c: 'wide' })}</section>
    <section class="card"><h2>單字本備份</h2><p class="mini">單字只存在這支手機（目前 ${cards.length} 個）。換手機，或要在 iPhone 和安卓之間搬，用匯出再匯入。</p><div class="pairb">${btn('export', '', '匯出')}<label class="btn">匯入<input type="file" id="imp" accept="application/json,.json" hidden></label></div></section>
    ${!D.standalone ? h`<section class="card tip"><h2>放到主畫面</h2><p>${D.isIOS ? '在 Safari 按下面的「分享」→「加入主畫面」，就能像 App 一樣打開，單字也比較不會被清掉。' : '瀏覽器選單 →「加到主畫面」。'}</p></section>` : ''}<p class="mini">翻譯學習 ${VERSION}<span id="upd"></span></p>` }),
};

// ---------- 學習的動作 ----------
async function turn(l, input) {
  const m = { me: input.text || '' }; if (m.me) l.msgs.push(m); l.st = 'wait'; drawL();
  try {
    const x = await D.ai(C.pChat(set.ot, set.me, l.scene, set.level, l.msgs.filter(y => y.ai), input), 20000); if (!l.msgs.includes(m)) l.msgs.push(m);
    if (input.wav) { if (!x.you) { l.msgs.pop(); return toast('聽不清楚，再說一次'); } m.me = x.you; }
    Object.assign(m, { fix: x.fix && x.fix.trim() !== m.me.trim() && m.me ? x.fix : '', why: x.why, ai: x.say, sr: C.read(x.sr, set.ot, x.say), sm: x.sm }); did(); l.text = ''; sayIt(x.say, set.ot);
  } catch (e) { l.msgs = l.msgs.filter(y => y !== m); if (m.me) l.text = m.me; if (!l.msgs.length) layers = layers.filter(y => y !== l); oops(e); } finally { l.st = ''; drawL(); }
}
async function rec(l, fn) {                                          // 疊層裡的錄音：按一下開始，再按一下結束
  if (l.st === 'live') return D.stopListen(); if (l.st) return; if (!D.hasKey()) return oops(new D.NoKey('要先設定金鑰'));
  D.primeVoice(); l.st = 'live'; drawL(); let w = null; try { w = await hear(); } catch (e) { oops(e); } if (!layers.includes(l)) return;
  if (!w) { l.st = ''; return drawL(); } await fn(w);
}
const need = f => D.hasKey() ? f() : oops(new D.NoKey('要先設定金鑰'));
const shuffle = a => a.map(x => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
function startReview() { const m = mine(), n = now(); let l = m.filter(c => C.isDue(c, n)).sort((a, b) => a.due - b.due).slice(0, 30); if (!l.length) l = m.slice().sort((a, b) => a.due - b.due).slice(0, 10); push('review', { list: l, i: 0, bad: 0 }); }
const cur = v => cards.find(c => c.id === v) || (top().list || [])[top().i], wd = v => { const l = top(); return l.n === 'add' ? l.d : l.n === 'lesson' ? l.d[v] : l.d.words[v]; }, wl = () => top().n === 'exp' ? pair(out).lang : set.ot;

const A = {
  tab(v) { autoStop(); if (D.recording()) D.cancelListen(); D.hush(); tab = v; draw(); body().scrollTop = 0; }, push: v => { autoStop(); push(v); }, pop, pick: v => { autoStop(); push('pick', { k: v }); },
  swap() { autoStop(); [set.me, set.ot] = [set.ot, set.me]; saveSet(); talk = []; draw(); },
  setlang(v) { const k = top().k, o = k === 'me' ? 'ot' : 'me'; if (set[o] === v) set[o] = set[k]; set[k] = v; saveSet(); talk = []; out = null; flt = ''; pop(); },
  go: translate, mic: micTr, tone(v) { set.tone = v; saveSet(); draw(); if (out && !out.photo && !out.basic && draft.trim() === out.s) translate(); },
  async paste() { const t = await D.paste(); if (!t) return toast('剪貼簿沒有文字，或沒有允許貼上'); draft = t.slice(0, 4000); draw(); translate(); }, clear() { draft = ''; out = null; draw(); $('#src').focus(); },
  photo() { if (D.native) push('cam'); else $('#file').click(); }, say: () => sayIt(out.t, out.from === out.me ? out.ot : out.me), slow: () => sayIt(out.t, out.from === out.me ? out.ot : out.me, true),
  async copy() { toast(await D.copy(out.t) ? '已複製' : '沒有複製成功'); }, keep() { keep(pair(out)); draw(); }, alt(v) { const x = out.alts[v]; out.alts[v] = out.t; out.t = x; out.r = ''; draw(); },
  hist(v) { out = { ...hist[v] }; draft = out.s; draw(); body().scrollTop = 0; }, histclear() { if (confirm('清空最近翻過的？單字本不會動。')) { hist = []; put('hist', hist); draw(); } },
  psay: v => sayIt(out.lines[v].s, out.lang), pkeep(v) { const x = out.lines[v]; keep({ w: x.s, m: x.t, lang: out.lang }); draw(); }, turn() { top().up = !top().up; drawL(); },
  fmic: micFace, fflip() { set.flip = !set.flip; saveSet(); draw(); }, fauto() { set.auto = !set.auto; saveSet(); draw(); }, fclear() { talk = []; draw(); }, fall: autoTalk,
  fsay: v => { const m = talk[v]; if (!au) return sayIt(m.t, m.to); au.said = [[m.t, m.to]]; if (au.st === 'say' && au.next) au.next(); },
  fnow() { if (!au) return; if (au.st === 'say') { if (au.next) au.next(); } else au.ear.cut(); },                     // 唸到一半點一下＝不用唸了；正在聽點一下＝我說完了
  fkeep() { const m = talk[talk.length - 1], a = m.from === set.me; keep({ w: a ? m.t : m.heard, m: a ? m.heard : m.t, r: a ? m.r : '', lang: set.ot }); },
  level(v) { set.level = +v; saveSet(); draw(); }, lesson: v => need(() => push('lesson', { topic: v })), scene: v => need(() => push('chat', { scene: v })), again() { const t = top().topic; layers.pop(); push('lesson', { topic: t }); },
  lsay: v => sayIt(wd(v).w, wl()), lkeep(v) { const { w, r, m, ex, exr, exm } = wd(v); keep({ w, r, m, ex, exr, exm, lang: wl() }); drawL(); },
  keepall() { let n = 0; for (const c of top().d.slice().reverse()) if (!has(c.w, set.ot)) { cards.unshift(C.newCard({ ...c, lang: set.ot }, now())); n++; } saveCards(); D.persist(); toast(`存了 ${n} 個，回學習就能複習`); drawL(); },
  review: startReview, dirc(v) { set.dirc = v; saveSet(); top().open = false; drawL(); }, open() { top().open = true; drawL(); if (set.dirc === 'w') sayIt(cur().w, cur().lang); }, rsay: v => sayIt(cur(v).w, cur(v).lang), rslow: v => sayIt(cur(v).w, cur(v).lang, true),
  grade(v) { const l = top(), c = l.list[l.i], k = cards.findIndex(x => x.id === c.id); if (k >= 0) cards[k] = C.grade(cards[k], +v, now()); saveCards(); did(); if (+v === 0) l.bad++; l.i++; l.open = false; drawL(true); },
  quiz() { const qs = C.quiz(mine(), 10); if (!qs.length) return toast('要有 4 個以上不同意思的單字才能測驗'); push('quiz', { qs, i: 0 }); }, quizagain() { layers.pop(); A.quiz(); }, qsay: () => { const x = top().qs[top().i]; sayIt(x.card.w, x.card.lang); }, qslow: () => { const x = top().qs[top().i]; sayIt(x.card.w, x.card.lang, true); },
  ans(v) { const x = top().qs[top().i]; x.pick = +v; x.ok = x.opts[v] === x.a; if (!x.ok) { const k = cards.findIndex(c => c.id === x.id); if (k >= 0) cards[k] = C.grade(cards[k], 0, now()); saveCards(); } did(); drawL(); if (x.kind !== 's') sayIt(x.card.w, x.card.lang); }, qnext() { D.hush(); top().i++; drawL(true); },
  sayl() { push('say', { list: shuffle(mine()).slice(0, 15), i: 0 }); }, sayex(v) { Object.assign(top(), { ex: !!v, d: null }); drawL(); }, ssay: () => sayS(), sslow: () => sayS(true), sprev() { Object.assign(top(), { i: top().i - 1, d: null }); drawL(true); }, snext() { Object.assign(top(), { i: top().i + 1, d: null }); drawL(true); },
  smic() { const l = top(), c = l.list[l.i], s = l.ex && c.ex ? c.ex : c.w; rec(l, async w => { l.st = 'wait'; l.d = null; drawL(); try { const x = await D.ai(C.pSay(w, s, c.lang, set.me), 20000); if (!x.heard) return toast('沒聽清楚，靠近一點再唸一次'); l.d = x; l.d.score = Math.max(0, Math.min(100, l.d.score | 0)); did(); } catch (e) { oops(e); } finally { l.st = ''; drawL(); } }); },
  cmic() { const l = top(); rec(l, w => turn(l, { wav: w })); }, csaya: v => sayIt(top().msgs[v].ai, set.ot), csayf: v => sayIt(top().msgs[v].fix, set.ot), copen(v) { const m = top().msgs[v]; m.open = !m.open; drawL(); }, ckeepf(v) { const m = top().msgs[v]; keep({ w: m.fix, m: m.why || m.me, lang: set.ot }); drawL(); },
  card: v => push('card', { id: v }), csay: v => { const c = cards.find(x => x.id === v); sayIt(c.w, c.lang); }, flt(v) { flt = v; draw(); }, del(v) { if (confirm('刪除這個單字？')) { cards = cards.filter(c => c.id !== v); saveCards(); pop(); } },
  async fill(v) { const l = top(), c = cards.find(x => x.id === v); l.st = 1; drawL(); try { const x = await D.ai(C.pWord(c.w, c.lang, set.me), 20000); Object.assign(c, { r: c.r || C.read(x.r, c.lang, c.w), ex: x.ex, exr: C.read(x.exr, c.lang, x.ex), exm: x.exm }); saveCards(); } catch (e) { oops(e); } finally { l.st = 0; drawL(); } },
  rate(v) { set.rate = +v; saveSet(); drawL(); sayIt(set.ot === 'en' ? 'This is the speed.' : LANGS[set.ot].tap, set.ot); }, auto(v) { set.auto = !!v; saveSet(); drawL(); }, big(v) { set.big = !!v; saveSet(); document.documentElement.classList.toggle('bigtext', set.big); drawL(); },
  url: v => D.openUrl(v), async keypaste() { const t = await D.paste(); if (t) $('#key').value = t.trim(); else toast('長按輸入框也可以貼上'); }, keydel() { if (confirm('移除這支手機上的金鑰？')) { D.setKey(''); Object.assign(top(), { msg: '', ok: false }); drawL(); } },
  async export() { try { const r = await D.save(JSON.stringify({ app: 'trans', v: 1, at: new Date().toISOString(), cards, days, set }), `單字本_${C.dayKey(now())}.json`); if (r === 'ok') toast('匯出好了'); } catch (e) { toast('沒有存成功'); } },
};
const sayS = slow => { const l = top(), c = l.list[l.i]; sayIt(l.ex && c.ex ? c.ex : c.w, c.lang, slow); };
L.cam = () => ({ t: '照片翻譯', b: h`<p class="mini">菜單、招牌、說明書都可以，拍清楚、字越大越準。</p><div class="grid one"><label class="opt">${ic('cam')} 拍照<input type="file" data-photo accept="image/*" capture="environment" hidden></label><label class="opt">${ic('img')} 從相簿選<input type="file" data-photo accept="image/*" hidden></label></div>` });

const F = {
  lesson() { const t = $('#topic').value.trim(); t ? A.lesson(t) : toast('先打一個主題'); }, scene() { const t = $('#scene').value.trim(); t ? A.scene(t) : toast('先打一個情境'); },
  chat() { const l = top(), t = $('#say').value.trim(); if (!t || l.st) return; D.primeVoice(); l.text = ''; turn(l, { text: t }); },
  add() { const t = $('#neww').value.trim(), l = top(); if (!t || l.st) return; need(async () => { l.st = 1; drawL(); try { const x = await D.ai(C.pWord(t, set.ot, set.me), 20000); l.d = { ...x, r: C.read(x.r, set.ot, x.w), exr: C.read(x.exr, set.ot, x.ex) }; } catch (e) { oops(e); } finally { l.st = 0; drawL(); } }); },
  async key() { const l = top(), k = $('#key').value.trim(); if (!k && !D.hasKey()) return toast('先貼上金鑰'); if (k && k.replace(/\s/g, '').length < 20) return Object.assign(l, { msg: '太短了，好像沒有複製完整', ok: false }), drawL(); if (k && !D.setKey(k)) return toast('存不進去'); l.st = 1; l.msg = ''; drawL(); const r = await D.testKey(); Object.assign(l, { st: 0, ok: r.ok, msg: r.msg }); drawL(); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const r = A[b.dataset.a] && A[b.dataset.a](b.dataset.v); if (r && r.catch) r.catch(oops); });
document.addEventListener('submit', e => { e.preventDefault(); const f = e.target.dataset.f; if (F[f]) F[f](); });
document.addEventListener('input', e => {
  const t = e.target, i = t.dataset.i; if (!i) return;
  if (i === 'src') { draft = t.value; grow(t); } if (i === 'q') { q = t.value; $('#rows').innerHTML = rows(); } if (i === 'say') top().text = t.value;
  if (i === 'edit') { const c = cards.find(x => x.id === t.dataset.id); if (c) { c[t.dataset.k] = t.value; saveCards(); } }
});
document.addEventListener('keydown', e => { if (e.target.id === 'src' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) translate(); if (e.key === 'Escape' && layers.length) pop(); });
document.addEventListener('change', async e => {
  const t = e.target; if (t.type !== 'file' || !t.files[0]) return; const f = t.files[0];
  if (t.id === 'file' || t.dataset.photo != null) { if (top() && top().n === 'cam') pop(); t.value = ''; return photo(f); }
  if (t.id === 'imp') {
    try {
      const j = JSON.parse(await f.text()); if (j.app !== 'trans' || !Array.isArray(j.cards)) throw 0; let n = 0; const s = v => typeof v === 'string' ? v.slice(0, 2000) : '', d = (v, k) => Number.isFinite(v) ? v : k;
      for (const c of j.cards) if (c && s(c.w) && LANGS[c.lang] && !has(c.w, c.lang)) { cards.push({ ...C.newCard({ lang: c.lang, w: s(c.w), r: s(c.r), m: s(c.m), ex: s(c.ex), exr: s(c.exr), exm: s(c.exm) }, d(c.at, now())), due: d(c.due, now()), iv: d(c.iv, 0), ease: d(c.ease, 2.5), reps: d(c.reps, 0), miss: d(c.miss, 0) }); n++; }
      for (const k in j.days || {}) if (/^\d{4}-\d\d-\d\d$/.test(k)) days[k] = Math.max(days[k] || 0, d(j.days[k], 0)); saveCards(); put('days', days); toast(`匯入 ${n} 個單字${n < j.cards.length ? '，重複的跳過' : ''}`); drawL();
    } catch (x) { toast('這不是單字本的備份檔'); }
  }
});

// ---------- 給安卓外殼叫的 ----------
window.appBack = () => { if (layers.length) { pop(); return true; } if (tab !== 'tr') { A.tab('tr'); return true; } return false; };
window.appPause = () => { if (D.askingMic() && !document.hidden) return; autoStop(); D.cancelListen(); D.hush(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) window.appPause(); });
window.setInsets = (t, r, b, l) => { const s = document.documentElement.style; s.setProperty('--t', t + 'px'); s.setProperty('--r', r + 'px'); s.setProperty('--b', b + 'px'); s.setProperty('--l', l + 'px'); };
window.shared = t => { if (!t) return; autoStop(); layers = []; drawL(); tab = 'tr'; draft = String(t).slice(0, 4000); draw(); translate(); };      // 別的 App 選字 →「翻譯學習」
window.sharedPhoto = async u => { try { autoStop(); layers = []; drawL(); tab = 'tr'; draw(); photo(await (await fetch(u)).blob()); } catch (e) { toast('這張圖打不開'); } };

addEventListener('ai-slow', () => toast('AI 有點忙，換一條路再試…'));
draw(); if (D.native && window.TR.ready) window.TR.ready();
if (!D.native && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').then(r => { document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => { }); }); }).catch(() => { });
}
setInterval(() => { if (!layers.length && tab === 'le' && !document.hidden && !$('input:focus')) draw(); }, 60000);
