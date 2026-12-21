// 畫面（二）：複習、錯題重做、更多、搜尋、問我的筆記、名詞表、統計、計時、備份、設定
import * as db from './db.js';
import { $, $$, esc, toast, sheet, confirmBox, promptBox, choose, fmtWhen, fmtDate, fmtMin, fmtSize, startOfDay, DAY, stripMarks, debounce } from './util.js';
import { hasKey, keyTail, setKey, listModels, exportFile, native, isIOS, standalone, storageInfo, vibrate, online } from './platform.js';
import { askNotes, model, DEFAULT_MODEL, runQueue, AI_MSG } from './ai.js';
import { todayQueue, grade, examDays } from './srs.js';
import { exportBackup, importBackup } from './backup.js';
import { pickFiles } from './capture.js';
import { subjectMap, sortedSubjects, chip, noteRow, noteTitle, busy, empty } from './ui.js';
import { termRow, mistakeRow, editMistake, editCard } from './views.js';
import { VERSION } from './version.js';
import * as gd from './gdrive.js';
import { syncNow, syncState, listBackups, previewRestore, applyRestore } from './sync.js';

// ================= 複習 =================
async function review(args, ctx) {
  const subj = await sortedSubjects();
  const q = await todayQueue();
  const cards = await db.all('cards');
  const all = q.due.concat(q.rush);
  let h = `<section class="card hero"><div><div class="big-num">${all.length}</div><div class="muted">今天要複習${q.rush.length ? `（含考前衝刺 ${q.rush.length}）` : ''}</div></div>${all.length ? '<button class="btn primary" data-go="run/all">全部開始</button>' : ''}</section>`;
  const rows = subj.map(s => {
    const due = all.filter(c => c.subjectId === s.id).length, tot = cards.filter(c => c.subjectId === s.id).length;
    const d = examDays(s);
    return tot ? `<a class="li" data-go="${due ? 'run/' + esc(s.id) : 'cards/' + esc(s.id)}" href="#"><span>${chip(s)}</span><small>${due ? `${due} 張要複習` : '今天沒有'}・共 ${tot} 張${d != null ? `・考試倒數 ${d} 天` : ''}</small></a>` : '';
  }).join('');
  h += rows ? `<section class="card"><h2>各科</h2><div class="list">${rows}</div></section>` : empty('整理好的筆記會自動做出複習卡，也可以在筆記裡自己加。');
  const none = cards.filter(c => !c.subjectId).length;
  if (none) h += `<p class="hint">另外有 ${none} 張卡還沒分科目。</p>`;
  h += `<section class="card"><h2>怎麼排的</h2><p class="small muted">記得的卡間隔會越拉越長（1 天、3 天、一週…），忘了的 10 分鐘後再出現。有設定考試日期的科目，考前會排得比較密，最後 3 天全部再看一次。有設考試範圍的考試，只有範圍內的卡這樣排，範圍外的照平常排。</p></section>`;
  return { title: '複習', html: h };
}

async function cards([sid], ctx) {
  const s = await db.get('subjects', sid);
  const list = (await db.all('cards')).filter(c => c.subjectId === sid).sort((a, b) => (a.due || 0) - (b.due || 0));
  return {
    title: s ? s.name + ' 的卡' : '複習卡',
    html: list.length ? `<div class="list">${list.map(c => `<button class="li qa" data-card="${esc(c.id)}"><span>${esc(c.q)}</span><small>下次 ${esc(fmtDate(c.due || Date.now()))}</small></button>`).join('')}</div>` : empty('沒有卡'),
    mount(el) { el.addEventListener('click', async e => { const c = e.target.closest('[data-card]'); if (c) editCard(await db.get('cards', c.dataset.card)); }); },
  };
}

// 複習進行中：一張一張來（這個畫面不跟著資料變動重畫）
async function run([sid], ctx) {
  const q = await todayQueue(sid === 'all' ? null : sid);
  const list = q.due.concat(q.rush);
  const subj = await subjectMap();
  if (!list.length) return { title: '複習', html: empty('今天這部分都複習完了 🎉', '<button class="btn" data-go="review">回複習</button>') };
  return {
    title: '複習中',
    html: `<div class="run"><div class="bar"><i id="r-bar"></i></div><div class="run-card" id="r-card"></div><div class="run-btns" id="r-btns"></div></div>`,
    mount(el) {
      const root = el.querySelector('.run');
      root.closest('.pane').dataset.route = 'run-active';
      let i = 0, shown = false, okN = 0;
      const t0 = Date.now();
      const show = () => {
        if (i >= list.length) return finish();
        const c = list[i];
        el.querySelector('#r-bar').style.width = (i / list.length * 100) + '%';
        el.querySelector('#r-card').innerHTML = `<div class="rc-top">${chip(subj.get(c.subjectId))}<span class="muted small">${i + 1} / ${list.length}</span></div><div class="rc-q">${esc(c.q)}</div>${shown ? `<div class="rc-a">${esc(c.a)}</div>${c.noteId ? `<a class="small" href="#" data-go="note/${esc(c.noteId)}">看原本的筆記</a>` : ''}` : ''}`;
        el.querySelector('#r-btns').innerHTML = shown
          ? `<button class="g0" data-g="0">忘了<small>10 分鐘後</small></button><button class="g1" data-g="1">有點難</button><button class="g2" data-g="2">記得</button><button class="g3" data-g="3">很簡單</button>`
          : `<button class="btn primary big" data-show="1">看答案</button>`;
      };
      const finish = async () => {
        const mins = (Date.now() - t0) / 60000;
        if (mins >= 0.5) await db.put('sessions', { subjectId: sid === 'all' ? null : sid, start: t0, minutes: Math.round(mins * 10) / 10, kind: 'review', cards: list.length });
        el.querySelector('.run').innerHTML = `<div class="empty"><p>複習完 ${list.length} 張 🎉</p><p class="muted">記得 ${okN} 張・用了 ${fmtMin(Math.max(1, mins))}</p><button class="btn" data-go="review">回複習</button></div>`;
      };
      el.querySelector('.run').addEventListener('click', async e => {
        if (e.target.closest('[data-show]') || (!shown && e.target.closest('#r-card'))) { shown = true; show(); return; }
        const g = e.target.closest('[data-g]');
        if (!g) return;
        const gv = +g.dataset.g;
        if (gv >= 2) okN++;
        await grade(list[i], gv);
        if (gv === 0) list.push(list[i]);   // 忘了的這輪最後再來一次
        i++; shown = false; show();
      });
      show();
    },
  };
}

// ================= 錯題重做 =================
async function redo([sid], ctx) {
  const list = (await db.all('mistakes')).filter(m => m.wrong && !m.done && (!sid || sid === 'all' || m.subjectId === sid));
  if (!list.length) return { title: '重做錯題', html: empty('沒有要重做的錯題 🎉') };
  return {
    title: '重做錯題',
    html: `<div class="run"><div class="bar"><i id="m-bar"></i></div><div class="run-card" id="m-card"></div><div class="run-btns" id="m-btns"></div></div>`,
    mount(el) {
      el.querySelector('.run').closest('.pane').dataset.route = 'run-active';
      let i = 0, shown = false;
      const show = () => {
        if (i >= list.length) { el.querySelector('.run').innerHTML = `<div class="empty"><p>這輪做完了</p><p class="muted">連續答對 2 次的題目會標成「學會了」</p></div>`; return; }
        const m = list[i];
        el.querySelector('#m-bar').style.width = (i / list.length * 100) + '%';
        el.querySelector('#m-card').innerHTML = `<div class="rc-q">${esc(m.q)}</div>${shown ? `<div class="rc-a"><b>${esc(m.answer)}</b>${m.explain ? `<p>${esc(m.explain)}</p>` : ''}${m.my ? `<p class="muted small">上次你寫：${esc(m.my)}</p>` : ''}</div>` : ''}`;
        el.querySelector('#m-btns').innerHTML = shown ? `<button class="g0" data-r="0">還不會</button><button class="g2" data-r="1">答對了</button>` : `<button class="btn primary big" data-show="1">看答案</button>`;
      };
      el.querySelector('.run').addEventListener('click', async e => {
        if (e.target.closest('[data-show]')) { shown = true; show(); return; }
        const r = e.target.closest('[data-r]'); if (!r) return;
        const m = list[i], ok = r.dataset.r === '1', streak = ok ? (m.streak || 0) + 1 : 0;
        await db.update('mistakes', m.id, { streak, done: streak >= 2, lastAt: Date.now() });
        i++; shown = false; show();
      });
      show();
    },
  };
}

// ================= 更多 =================
async function more(args, ctx) {
  const items = [
    ['search', '🔎', '搜尋', '照片讀出來的字也找得到'], ['ask', '💬', '問我的筆記', 'AI 只從你的筆記找答案，附出處'],
    ['mistakes', '📝', '錯題本', '考卷答錯的題目'], ['terms', '🔤', '專有名詞表', '中英對照，可以加成複習卡'],
    ['stats', '📊', '讀書統計', '每科讀多久、答對率、哪科最弱'], ['timer', '⏱️', '讀書計時', '番茄鐘、記錄課本讀到哪'],
    ['backup', '💾', '備份和搬到另一支手機', '雲端自動備份、匯出匯入'], ['settings', '⚙️', '設定', '雲端同步、Gemini 金鑰、深色模式'],
  ];
  return { title: '更多', html: `<div class="list menu">${items.map(([r, i, l, s]) => `<a class="li" data-go="${r}" href="#"><span>${i} ${l}</span><small>${s}</small></a>`).join('')}</div><p class="hint center">讀書筆記 ${esc(VERSION)}${native ? '（Android）' : ''}${gd.status().signedIn ? '・已用 ' + esc(gd.status().email || 'Google 帳號') + ' 登入' : ''}</p>` };
}

// ================= 搜尋 =================
let lastQ = '';
async function search(args, ctx) {
  return {
    title: '搜尋',
    html: `<input class="inp" id="s-q" type="search" placeholder="找筆記、名詞、錯題" value="${esc(lastQ)}"><div id="s-res"></div>`,
    mount(el) {
      const inp = el.querySelector('#s-q'), res = el.querySelector('#s-res');
      const doit = async () => {
        const q = inp.value.trim().toLowerCase(); lastQ = inp.value;
        if (!q) { res.innerHTML = ''; return; }
        const subj = await subjectMap();
        const words = q.split(/\s+/).filter(Boolean);
        const hit = s => { s = String(s || '').toLowerCase(); return words.every(w => s.includes(w)); };
        const notes = (await db.all('notes')).filter(n => hit([n.title, n.summary, (n.points || []).map(p => p.t).join(' '), n.text, (n.segTexts || []).join(' '), (n.imgTexts || []).join(' '), (n.pageTexts || []).join(' '), stripMarks(n.body || ''), (n.tags || []).join(' '), (subj.get(n.subjectId) || {}).name].join(' '))).sort((a, b) => b.createdAt - a.createdAt);
        const terms = (await db.all('terms')).filter(t => hit(t.zh + ' ' + t.en + ' ' + t.def));
        const ms = (await db.all('mistakes')).filter(m => m.wrong && hit(m.q + ' ' + m.answer + ' ' + m.explain));
        res.innerHTML = (notes.length ? `<h2 class="sec">筆記 <small>${notes.length}</small></h2><div class="list">${notes.slice(0, 50).map(n => noteRow(n, subj.get(n.subjectId))).join('')}</div>` : '')
          + (terms.length ? `<h2 class="sec">名詞 <small>${terms.length}</small></h2><div class="terms">${terms.slice(0, 30).map(termRow).join('')}</div>` : '')
          + (ms.length ? `<h2 class="sec">錯題 <small>${ms.length}</small></h2><div class="list">${ms.slice(0, 30).map(mistakeRow).join('')}</div>` : '')
          || empty('找不到');
        const { hydrate } = await import('./main.js');
        hydrate(res);
      };
      inp.addEventListener('input', debounce(doit, 200));
      res.addEventListener('click', async e => {
        const m = e.target.closest('[data-mistake]'); if (m) editMistake(await db.get('mistakes', m.dataset.mistake));
        const tc = e.target.closest('[data-term-card]'); if (tc) { const tm = await db.get('terms', tc.dataset.termCard); await db.put('cards', { subjectId: tm.subjectId, noteId: tm.noteId, q: `${tm.zh}${tm.en ? '（' + tm.en + '）' : ''} 是什麼？`, a: tm.def || '', ease: 2.5, interval: 0, reps: 0, lapses: 0, due: Date.now() }); toast('加成複習卡了'); }
      });
      setTimeout(() => inp.focus(), 100);
      if (lastQ) doit();
    },
  };
}

// ================= 問我的筆記 =================
let lastAsk = null;   // 畫面重畫時答案不要不見
async function ask([sid], ctx) {
  const subj = await sortedSubjects();
  const hist = await db.meta('askHistory', []);
  return {
    title: '問我的筆記',
    html: `<p class="hint">AI 只會從你的筆記裡找答案，每句後面會標出是哪一篇。要網路和 Gemini 金鑰。</p>
      <select class="inp" id="a-s"><option value="">全部科目</option>${subj.map(s => `<option value="${esc(s.id)}"${s.id === sid ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <textarea class="inp" id="a-q" rows="3" placeholder="例如：心臟的傳導路徑是什麼？"></textarea>
      <div class="row end"><button class="btn primary" id="a-go">問</button></div>
      <div id="a-out"></div>
      ${hist.length ? `<h2 class="sec">之前問過</h2><div class="list">${hist.map((x, i) => `<button class="li" data-h="${i}"><span>${esc(x.q)}</span><small>${esc(fmtWhen(x.at))}</small></button>`).join('')}</div>` : ''}`,
    mount(el) {
      const out = el.querySelector('#a-out');
      const render = (q, answer, sources) => {
        const ans = esc(answer).replace(/\[(\d+)\]/g, (m, k) => { const n = sources[+k - 1]; return n ? `<a href="#" class="cite" data-go="note/${esc(n.id)}">[${k}]</a>` : m; }).replace(/\n/g, '<br>');
        lastAsk = { q, answer, sources };
        out.innerHTML = `<section class="card"><h2>${esc(q)}</h2><div class="answer">${ans}</div>${sources.length ? `<h3>出處</h3><ol class="sources">${sources.map(n => `<li><a href="#" data-go="note/${esc(n.id)}">${esc(noteTitle(n))}</a>${n.page ? ' ' + esc(n.page) : ''}</li>`).join('')}</ol>` : ''}</section>`;
      };
      el.querySelector('#a-go').onclick = async () => {
        const q = el.querySelector('#a-q').value.trim();
        if (!q) return;
        if (!hasKey()) return toast(AI_MSG.nokey);
        const b = busy('在你的筆記裡找…');
        try {
          const r = await askNotes(q, el.querySelector('#a-s').value || null);
          if (!r.sources.length) { out.innerHTML = empty('你的筆記裡找不到相關的內容。換個說法，或先把這部分的筆記拍進來。'); return; }
          render(q, r.answer, r.sources);
          const h2 = [{ q, answer: r.answer, ids: r.sources.map(n => n.id), at: Date.now() }].concat(hist).slice(0, 15);
          await db.setMeta('askHistory', h2);
        } catch (e) { toast(e.message || '問不到'); } finally { b.done(); }
      };
      el.addEventListener('click', async e => {
        const hb = e.target.closest('[data-h]'); if (!hb) return;
        const x = hist[+hb.dataset.h]; const srcs = [];
        for (const id of x.ids) { const n = await db.get('notes', id); srcs.push(n || { id, title: '（已刪除）' }); }
        render(x.q, x.answer, srcs); out.scrollIntoView({ behavior: 'smooth' });
      });
      if (lastAsk) render(lastAsk.q, lastAsk.answer, lastAsk.sources);
    },
  };
}

// ================= 錯題本、名詞表（全部科目） =================
async function mistakes(args, ctx) {
  const subj = await sortedSubjects();
  const ms = (await db.all('mistakes')).filter(m => m.wrong);
  const left = ms.filter(m => !m.done).length;
  let h = `<div class="row wrap">${left ? `<button class="btn primary" data-go="redo/all">全部重做 ${left} 題</button>` : ''}</div>`;
  for (const s of subj.concat([{ id: null, name: '未分類', color: '#888' }])) {
    const l = ms.filter(m => (m.subjectId || null) === s.id);
    if (l.length) h += `<h2 class="sec">${chip(s.id ? s : null)} <small>${l.filter(m => !m.done).length} 題還沒學會</small>${s.id && l.some(m => !m.done) ? ` <a href="#" class="small" data-go="redo/${esc(s.id)}">重做</a>` : ''}</h2><div class="list">${l.map(mistakeRow).join('')}</div>`;
  }
  if (!ms.length) h += empty('按下面的相機選「拍考卷」，答錯的題目會自動收進來。');
  return { title: '錯題本', html: h, mount(el) { el.addEventListener('click', async e => { const m = e.target.closest('[data-mistake]'); if (m) editMistake(await db.get('mistakes', m.dataset.mistake)); }); } };
}

async function terms(args, ctx) {
  const subj = await sortedSubjects();
  const all = await db.all('terms');
  let h = `<input class="inp" id="t-q" type="search" placeholder="找名詞（中文或英文）">`;
  for (const s of subj) { const l = all.filter(t => t.subjectId === s.id); if (l.length) h += `<h2 class="sec">${chip(s)} <small>${l.length}</small></h2><div class="terms">${l.sort((a, b) => (a.en || a.zh).localeCompare(b.en || b.zh)).map(termRow).join('')}</div>`; }
  if (!all.length) h += empty('整理筆記時會自動挑出專有名詞（醫學名詞中英對照）。');
  return {
    title: '專有名詞表', html: h,
    mount(el) {
      const q = el.querySelector('#t-q');
      q.addEventListener('input', () => { const v = q.value.trim().toLowerCase(); $$('.term', el).forEach(r => { r.hidden = v && !r.textContent.toLowerCase().includes(v); }); });
      el.addEventListener('click', async e => { const tc = e.target.closest('[data-term-card]'); if (!tc) return; const tm = await db.get('terms', tc.dataset.termCard); await db.put('cards', { subjectId: tm.subjectId, noteId: tm.noteId, q: `${tm.zh}${tm.en ? '（' + tm.en + '）' : ''} 是什麼？`, a: tm.def || '', ease: 2.5, interval: 0, reps: 0, lapses: 0, due: Date.now() }); toast('加成複習卡了'); });
    },
  };
}

// ================= 讀書統計 =================
async function stats(args, ctx) {
  const subj = await sortedSubjects();
  const sm = new Map(subj.map(s => [s.id, s]));
  const sessions = await db.all('sessions');
  const logs = await db.all('logs');
  const t0 = startOfDay() - 6 * DAY;
  const week = sessions.filter(s => s.start >= t0);
  const days = [...Array(7)].map((_, i) => { const a = t0 + i * DAY; return { a, m: week.filter(s => s.start >= a && s.start < a + DAY).reduce((x, s) => x + (s.minutes || 0), 0) }; });
  const maxDay = Math.max(30, ...days.map(d => d.m));
  const per = subj.map(s => ({ s, m: week.filter(x => x.subjectId === s.id).reduce((a, x) => a + (x.minutes || 0), 0) })).filter(x => x.m > 0).sort((a, b) => b.m - a.m);
  const maxSub = Math.max(1, ...per.map(x => x.m));
  const l30 = logs.filter(l => l.at >= Date.now() - 30 * DAY);
  const acc = subj.map(s => { const l = l30.filter(x => x.subjectId === s.id); return { s, n: l.length, ok: l.length ? l.filter(x => x.ok).length / l.length : 0 }; }).filter(x => x.n > 0).sort((a, b) => a.ok - b.ok);
  const weak = acc.find(x => x.n >= 10);
  const mWrong = (await db.all('mistakes')).filter(m => m.wrong && !m.done);
  // 連續幾天有讀書（計時、複習、拍筆記都算）
  const active = new Set([...sessions.map(s => startOfDay(s.start)), ...logs.map(l => startOfDay(l.at)), ...(await db.all('notes')).map(n => startOfDay(n.createdAt))]);
  let streak = 0; for (let d = startOfDay(); active.has(d); d -= DAY) streak++;
  const total = days.reduce((a, d) => a + d.m, 0);
  let h = `<div class="stat-top"><div><b>${fmtMin(total)}</b><small>這 7 天</small></div><div><b>${streak} 天</b><small>連續讀書</small></div><div><b>${l30.length ? Math.round(l30.filter(x => x.ok).length / l30.length * 100) + '%' : '—'}</b><small>30 天答對率</small></div></div>`;
  h += `<section class="card"><h2>每天讀多久</h2><div class="bars">${days.map(d => `<div><i style="height:${Math.round(d.m / maxDay * 100)}%"></i><small>${'日一二三四五六'[new Date(d.a).getDay()]}</small><em>${d.m ? Math.round(d.m) : ''}</em></div>`).join('')}</div><p class="hint">分鐘。計時器和複習的時間會算進來。</p></section>`;
  h += `<section class="card"><h2>這週各科</h2>${per.length ? per.map(x => `<div class="hbar"><span>${esc(x.s.name)}</span><div><i style="width:${x.m / maxSub * 100}%;background:${esc(x.s.color)}"></i></div><small>${fmtMin(x.m)}</small></div>`).join('') : '<p class="muted small">這週還沒有計時紀錄。用「讀書計時」讀書，這裡就會出現各科時間。</p>'}</section>`;
  h += `<section class="card"><h2>複習卡答對率 <small>30 天</small></h2>${acc.length ? acc.map(x => `<div class="hbar"><span>${esc(x.s.name)}</span><div><i style="width:${Math.round(x.ok * 100)}%;background:${x.ok < 0.6 ? 'var(--bad)' : x.ok < 0.8 ? 'var(--warn)' : 'var(--good)'}"></i></div><small>${Math.round(x.ok * 100)}%（${x.n}）</small></div>`).join('') : '<p class="muted small">還沒有複習紀錄。</p>'}
    ${weak ? `<p class="banner"><span>最弱的是 <b>${esc(weak.s.name)}</b>（答對 ${Math.round(weak.ok * 100)}%）。可以先複習這科${mWrong.some(m => m.subjectId === weak.s.id) ? '，也重做它的錯題' : ''}。</span></p>` : ''}</section>`;
  if (mWrong.length) h += `<section class="card"><h2>還沒學會的錯題</h2>${subj.map(s => { const n = mWrong.filter(m => m.subjectId === s.id).length; return n ? `<div class="hbar"><span>${esc(s.name)}</span><div></div><small>${n} 題</small></div>` : ''; }).join('')}</section>`;
  void sm;
  return { title: '讀書統計', html: h };
}

// ================= 讀書計時（番茄鐘） =================
let timerTick = null;
async function timer(args, ctx) {
  const subj = await sortedSubjects();
  const books = await db.all('books');
  const t = await db.meta('timer', null);
  const running = !!(t && !t.done && t.start);
  return {
    title: '讀書計時',
    html: running ? `<div class="timer"><div class="t-sub">${esc((subj.find(s => s.id === t.subjectId) || {}).name || '讀書')}</div><div class="t-big" id="t-big">--:--</div><div class="row center"><button class="btn ghost big" id="t-pause">${t.pausedAt ? '繼續' : '暫停'}</button><button class="btn primary big" id="t-stop">結束</button></div><p class="hint center">離開這頁、關掉 App 都會繼續算。時間到時 App 開著才會響。</p></div>`
      : `<label class="field"><span>科目</span><select class="inp" id="t-s"><option value="">不分科目</option>${subj.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>
        <label class="field"><span>課本（可以不選）</span><select class="inp" id="t-b"><option value="">不選</option>${books.map(b => `<option value="${esc(b.id)}" data-s="${esc(b.subjectId)}">${esc(b.title)}</option>`).join('')}</select></label>
        <div class="row wrap center">${[25, 50, 90].map(m => `<button class="btn big" data-min="${m}">${m} 分</button>`).join('')}<button class="btn ghost big" data-min="custom">自訂</button></div>
        <p class="hint center">結束時會記下時間；有選課本的話，會問你讀到第幾頁。</p>`,
    mount(el) {
      clearInterval(timerTick);
      if (!running) {
        el.addEventListener('click', async e => {
          const b = e.target.closest('[data-min]'); if (!b) return;
          let m = b.dataset.min;
          if (m === 'custom') { m = await promptBox('幾分鐘', '30', { type: 'number' }); if (!m || !(+m > 0)) return; }
          await db.setMeta('timer', { start: Date.now(), dur: +m * 60000, subjectId: el.querySelector('#t-s').value || null, bookId: el.querySelector('#t-b').value || null, paused: 0, pausedAt: 0 });
          ctx.render();
        });
        return;
      }
      const big = el.querySelector('#t-big');
      let rang = false;
      const left = () => { const now = t.pausedAt || Date.now(); return t.dur - (now - t.start - (t.paused || 0)); };
      const tick = () => {
        if (!big.isConnected) { clearInterval(timerTick); return; }
        const l = left(), a = Math.abs(l), s = Math.floor(a / 1000);
        big.textContent = (l < 0 ? '+' : '') + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
        big.classList.toggle('over', l < 0);
        if (l <= 0 && !rang && !t.pausedAt) { rang = true; vibrate(800); beep(); toast('時間到，休息一下 ☕'); }
      };
      tick(); timerTick = setInterval(tick, 1000);
      el.querySelector('#t-pause').onclick = async () => {
        if (t.pausedAt) { t.paused = (t.paused || 0) + Date.now() - t.pausedAt; t.pausedAt = 0; } else t.pausedAt = Date.now();
        await db.setMeta('timer', t); ctx.render();
      };
      el.querySelector('#t-stop').onclick = async () => {
        clearInterval(timerTick);
        const end = t.pausedAt || Date.now();
        const mins = (end - t.start - (t.paused || 0)) / 60000;
        await db.setMeta('timer', { done: true });
        if (mins >= 1) await db.put('sessions', { subjectId: t.subjectId, bookId: t.bookId, start: t.start, minutes: Math.round(mins * 10) / 10, kind: 'timer' });
        toast(`記下 ${fmtMin(mins)}`);
        if (t.bookId) {
          const b = await db.get('books', t.bookId);
          if (b) { const p = await promptBox(`「${b.title}」讀到第幾頁？`, String(b.currentPage || ''), { type: 'number' }); if (p && +p > 0) await db.update('books', b.id, { currentPage: +p }); }
        }
        ctx.render();
      };
    },
  };
}
function beep() { try { const AC = window.AudioContext || window.webkitAudioContext; const a = new AC(); const o = a.createOscillator(); const g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(0.2, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 1.2); o.start(); o.stop(a.currentTime + 1.2); } catch (e) { } }

// ================= 備份和搬家 =================
async function backup(args, ctx) {
  const last = await db.meta('lastBackup', 0);
  const est = await storageInfo();
  const notes = (await db.all('notes')).length;
  const where = native ? 'Fold8' : isIOS ? 'iPhone' : '這台';
  // 1.2：雲端自動備份（有登入雲端同步才有）
  const gs = gd.status();
  const cloud = gd.available() && gs.signedIn && gs.state !== 'expired';
  let cloudHtml;
  if (cloud) {
    const at = await db.meta('cloudBackupAt', 0);
    cloudHtml = `<section class="card"><h2>雲端自動備份 <small>Google 雲端硬碟</small></h2>
      <p class="small">每天第一次同步時自動存一份，留最近 7 天。${at ? `最近一份：${esc(fmtWhen(at))}` : '還沒有備份，同步一次就會有。'}</p>
      <div id="bk-list"><p class="hint">按「看雲端備份」列出來。</p></div>
      <div class="row wrap"><button class="btn" data-x="cloud-list">看雲端備份</button></div>
      <p class="hint">同步會讓幾台裝置的筆記一樣，在一台刪掉，其他台也會刪。誤刪時，選刪掉前那天的備份按「找回」，那天還在、現在不見的筆記、科目、複習卡會放回來；現在還在的不會被蓋掉。</p></section>`;
  } else {
    cloudHtml = `<section class="card"><h2>雲端自動備份</h2><p class="small">到「設定 → 雲端同步」登入 Google，就會每天自動備份到你的雲端硬碟（留最近 7 天），也會自動同步到你的其他裝置，不用再自己匯出匯入。</p><button class="btn" data-go="settings">去設定</button></section>`;
  }
  return {
    title: '備份和搬家',
    html: `${cloudHtml}<section class="card"><h2>匯出備份</h2><p class="small">${last ? `上次匯出：${esc(fmtWhen(last))}` : '還沒匯出過'}・${notes} 篇筆記${est && est.usage ? `・用了 ${esc(fmtSize(est.usage))}` : ''}</p>
        <div class="row wrap"><button class="btn primary" data-x="share-all">分享（含照片、錄音）</button><button class="btn" data-x="save-all">存到手機</button><button class="btn ghost" data-x="share-lite">不含照片（檔案小）</button></div>
        <p class="hint">${cloud ? '有雲端自動備份了，這個是想另外留一份檔案時用。' : '建議至少每週匯出一次，存到 Google 雲端硬碟或傳給自己的 LINE。超過 7 天沒匯出，首頁會提醒「該備份了」。'}</p></section>
      <section class="card"><h2>從另一支手機匯入</h2><p class="small">選另一支手機匯出的備份檔（.zip）。會<b>合併</b>：兩邊都有的，留比較新的那份；只有一邊有的都留下來，不會蓋掉 ${where} 上新寫的。</p>
        <button class="btn" data-x="import">選備份檔匯入</button></section>
      <section class="card"><h2>沒有雲端同步時，Fold8 和 iPhone 怎麼搬</h2><ol class="small">
        <li>在 A 手機：這裡按「分享」→ 傳到 LINE（傳給自己）或 Google 雲端硬碟。</li>
        <li>在 B 手機：先把檔案存下來（LINE 長按檔案 → 儲存；iPhone 存到「檔案」App）。</li>
        <li>在 B 手機的讀書筆記：這裡按「選備份檔匯入」。</li></ol>
        <p class="hint">兩支手機之間不能用 AirDrop。Gemini 金鑰不會放進備份檔，兩支手機要各自貼一次。</p></section>`,
    mount(el) {
      el.addEventListener('click', async e => {
        const b = e.target.closest('[data-x]'); if (!b) return;
        const x = b.dataset.x;
        if (x === 'cloud-list') {
          const box = el.querySelector('#bk-list');
          box.innerHTML = '<p class="hint">讀取中…</p>';
          try {
            const list = await listBackups();
            box.innerHTML = list.length ? `<div class="list">${list.map(k => `<div class="li row-li"><span>${esc(fmtDate(new Date(k.day + 'T12:00:00').getTime()))}・${k.notes} 篇筆記<small>${esc(k.name || '')}${k.size ? '・' + esc(fmtSize(k.size)) : ''}</small></span><button class="btn sm" data-x="restore" data-id="${esc(k.id)}" data-day="${esc(k.day)}">找回</button></div>`).join('')}</div>` : '<p class="hint">雲端還沒有備份，同步一次就會有。</p>';
          } catch (err) { box.innerHTML = `<p class="hint">讀不到：${esc(err.message || '連不上')}</p>`; }
          return;
        }
        if (x === 'restore') {
          const bz = busy('讀取這天的備份…');
          let pv;
          try { pv = await previewRestore(b.dataset.id); } catch (err) { bz.done(); return toast(err.message || '讀不到這份備份', 4000); }
          bz.done();
          if (!pv.total) return toast('這天的備份裡沒有現在不見的東西', 3500);
          const parts = [pv.notes && `${pv.notes} 篇筆記`, pv.subjects && `${pv.subjects} 個科目`, pv.cards && `${pv.cards} 張複習卡`].filter(Boolean).join('、') || `${pv.total} 筆資料`;
          if (!(await confirmBox(`${b.dataset.day} 的備份裡，有 ${parts}現在不見了（被刪掉或這台沒有）。要找回來嗎？現在還在的筆記不會被改。`, { ok: '找回' }))) return;
          await applyRestore(pv);
          toast(`找回了 ${parts}，照片和錄音會跟著同步下來`, 4000);
          ctx.go('today');
          return;
        }
        if (x === 'import') {
          const files = await pickFiles({ accept: '.zip,application/zip', multiple: false });
          if (!files.length) return;
          const bz = busy('匯入中…');
          try { const r = await importBackup(files[0], p => bz.set(`匯入照片… ${Math.round(p * 100)}%`)); bz.done(); toast(`匯入好了：新加 ${r.added} 筆、更新 ${r.updated} 筆、照片 ${r.blobs} 個`, 4000); runQueue(); }
          catch (err) { bz.done(); toast(err.message || '匯入失敗', 4000); }
          return;
        }
        const media = x !== 'share-lite';
        const bz = busy('打包中…');
        try {
          const r = await exportBackup({ media, onProgress: p => bz.set(`打包中… ${Math.round(p * 100)}%`) });
          bz.done();
          const res = await exportFile(r.blob, r.name, 'application/zip', x === 'save-all' ? 'save' : 'share');
          if (res === 'ok') toast(`備份好了（${fmtSize(r.blob.size)}）`); else await db.setMeta('lastBackup', last);
        } catch (err) { bz.done(); toast(err.message || '匯出失敗'); }
      });
    },
  };
}

// ================= 設定 =================
async function settings(args, ctx) {
  const tail = keyTail();
  const m = await model();
  const auto = await db.meta('autoAI', true);
  const theme = await db.meta('theme', 'auto');
  const fs = await db.meta('fontScale', 1);
  // 1.2：雲端同步
  const gs = gd.status();
  const ss = syncState();
  const lastOk = await db.meta('syncLastOk', 0);
  const syncAudio = await db.meta('syncAudio', true);
  let syncHtml = `<section class="card" id="sync-card"><h2>雲端同步 <small>你的 Google 雲端硬碟</small></h2>`;
  if (!gd.available()) syncHtml += `<p class="small">${esc(gd.notAvailableReason())}</p>`;
  else if (!gs.signedIn || gs.state === 'expired') {
    const cid = gd.clientId();
    syncHtml += `<p class="small">${gs.state === 'expired' ? '<b>Google 的登入過期了，請再登入一次。</b>這段時間寫的筆記都還在這台，登入後會自動補同步。' : '登入 Google 之後，Fold8、iPhone、iPad 的筆記會自動同步，每天也會自動備份一份到你的雲端硬碟。'}</p>
      <label class="field"><span>Google 登入 ID（${native ? 'Android 類型' : '網頁應用程式類型'}）${gd.configClient() ? '<small>（程式裡已經設定好）</small>' : ''}</span><input class="inp" id="sy-client" autocomplete="off" spellcheck="false" value="${esc(cid)}" placeholder="123456789012-xxxx.apps.googleusercontent.com"></label>
      <div class="row wrap"><button class="btn primary" id="sy-in">用 Google 登入</button></div>
      <p class="hint">登入 ID 要先在你自己的 Google Cloud 申請（步驟在說明.md）。只會用到雲端硬碟裡這個 App 專用的隱藏資料夾，看不到你雲端硬碟裡的其他檔案。照片和錄音也會存上去，算在你雲端硬碟的空間裡。${native ? '登入會打開瀏覽器，登入完會自動回到 App。' : '登入時畫面會轉到 Google，登入完會自動回來。'}</p>`;
  } else {
    const devs = (ss.devices || []).slice().sort((a, b) => b.at - a.at);
    syncHtml += `<p class="small">已連上 ${esc(gs.email || 'Google 雲端硬碟')}・${ss.running ? esc(ss.progress || '同步中…') : lastOk ? '上次同步 ' + esc(fmtWhen(lastOk)) : '還沒同步過'}</p>
      ${ss.lastErr && !ss.running ? `<p class="warn-line">${esc(ss.lastErr)}</p>` : ''}
      ${devs.length ? `<p class="small">同步的裝置：${devs.map(d => esc(d.name) + (d.me ? '（這台）' : '') + ' ' + esc(fmtWhen(d.at))).join('、')}</p>` : ''}
      <label class="li check"><input type="checkbox" id="sy-audio"${syncAudio ? ' checked' : ''}><span>別台的上課錄音也下載到這台（關掉比較省空間和流量，錄音的文字一樣會同步）</span></label>
      <div class="row wrap"><button class="btn primary" id="sy-now"${ss.running ? ' disabled' : ''}>立即同步</button>${gs.state === 'refresh' ? '<button class="btn" data-reconnect="1">重新連線雲端</button>' : ''}<button class="btn ghost danger-text" id="sy-out">這台登出</button></div>
      <p class="hint">打開 App、寫完筆記、離開 App 時都會自動同步，沒網路時先存在這台，有網路再補。在一台刪掉的筆記，其他台也會刪；誤刪可以到「備份和搬家 → 雲端自動備份」找回。</p>`;
  }
  syncHtml += `</section>`;
  return {
    title: '設定',
    html: `${syncHtml}<section class="card"><h2>AI 整理（Gemini）</h2>
        <label class="li check"><input type="checkbox" id="st-auto"${auto ? ' checked' : ''}><span>拍好自動整理、分科目</span></label>
        <p class="warn-line">使用免費 Gemini 金鑰時，內容可能被 Google 用來改進產品。有個人資料（家人、工作、病歷）的照片或錄音不要用 AI 整理。</p>
        <label class="field"><span>Gemini API 金鑰 ${tail ? `<small>（已設定，末 4 碼 ${esc(tail)}）</small>` : '<small>（還沒設定）</small>'}</span><input class="inp" id="st-key" type="password" autocomplete="off" placeholder="${tail ? '要換新的才貼' : '貼上你的金鑰'}"></label>
        <div class="row wrap"><button class="btn primary" id="st-save">存金鑰</button>${tail ? '<button class="btn ghost" id="st-test">測試</button><button class="btn ghost danger-text" id="st-del">刪除金鑰</button>' : ''}</div>
        <p class="hint">金鑰在 Google AI Studio 申請。只存在${native ? '這支手機（Android 加密保存）' : '這支手機的這個 App 裡'}，不會放進備份檔、也不在程式碼裡。整理時，照片／錄音／文字會傳給 Google 的 Gemini。</p>
        <label class="field"><span>模型</span><div class="row"><input class="inp" id="st-model" value="${esc(m)}" list="st-models"><datalist id="st-models"></datalist><button class="btn ghost" id="st-list">抓清單</button></div></label>
        <p class="hint">預設 ${esc(DEFAULT_MODEL)}。整理不了時（找不到模型）按「抓清單」換一個。</p></section>
      <section class="card"><h2>外觀</h2>
        <label class="field"><span>深色模式</span><select class="inp" id="st-theme"><option value="auto"${theme === 'auto' ? ' selected' : ''}>跟手機一樣</option><option value="light"${theme === 'light' ? ' selected' : ''}>淺色</option><option value="dark"${theme === 'dark' ? ' selected' : ''}>深色</option></select></label>
        <label class="field"><span>字的大小</span><select class="inp" id="st-fs">${[[0.9, '小'], [1, '標準'], [1.1, '大'], [1.2, '特大']].map(([v, l]) => `<option value="${v}"${+fs === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></section>
      <section class="card"><h2>關於</h2><p class="small">讀書筆記 ${esc(VERSION)}${native ? '・Android' : isIOS ? (standalone ? '・iPhone 主畫面' : '・iPhone Safari 分頁（建議加到主畫面再用）') : ''}</p>
        <p class="small">資料存在這支手機裡${gs.signedIn ? '，也同步到你的 Google 雲端硬碟' : '。要搬到另一支手機或防止遺失，請用「雲端同步」或「備份和搬家」'}。</p>
        <button class="btn ghost danger-text" id="st-wipe">清除這支手機上的所有資料</button></section>`,
    mount(el) {
      // 1.2：雲端同步
      const syIn = el.querySelector('#sy-in');
      if (syIn) syIn.onclick = () => {
        const v = el.querySelector('#sy-client').value.trim();
        if (!gd.validClient(v)) return toast('登入 ID 的格式不對，應該像 123456-abc….apps.googleusercontent.com', 4000);
        gd.setClientId(v === gd.configClient() ? '' : v);
        const r = gd.signIn(v);
        if (r !== 'ok') return toast(r, 4000);
        if (native) toast('在瀏覽器登入 Google，登入完會回到 App', 4000);
      };
      const syNow = el.querySelector('#sy-now');
      if (syNow) syNow.onclick = () => { syncNow(); ctx.render(); };
      const syOut = el.querySelector('#sy-out');
      if (syOut) syOut.onclick = async () => {
        if (!(await confirmBox('這台登出雲端同步？這台的筆記會留著，雲端硬碟裡的也不會刪；只是這台之後不會自動同步。', { ok: '登出' }))) return;
        gd.signOut(); await db.setMeta('syncSeen', {}); await db.setMeta('syncSig', ''); await db.setMeta('syncBackupDay', ''); toast('這台已登出'); ctx.render();
      };
      const syAudio = el.querySelector('#sy-audio');
      if (syAudio) syAudio.onchange = async e => { await db.setMeta('syncAudio', e.target.checked); if (e.target.checked) syncNow(); };
      el.querySelector('#st-auto').onchange = async e => { await db.setMeta('autoAI', e.target.checked); if (e.target.checked) runQueue(); };
      el.querySelector('#st-save').onclick = async () => {
        const k = el.querySelector('#st-key').value.trim();
        if (!k) return toast('先貼上金鑰');
        if (!/^[A-Za-z0-9_\-]{20,}$/.test(k)) return toast('看起來不像 Gemini 金鑰，再檢查一次');
        if (!setKey(k)) return toast('存不進去');
        el.querySelector('#st-key').value = '';
        toast('金鑰存好了，開始整理');
        runQueue(); ctx.render();
      };
      const t = el.querySelector('#st-test');
      if (t) t.onclick = async () => {
        const b = busy('測試中…');
        try { const list = await listModels(); toast('金鑰可以用 ✅（Google 回了 ' + list.length + ' 個模型）'); }   // 工廠改：只問金鑰有沒有效，跟其他 App 一樣幾秒就知道
        catch (e) { const m = String(e.message || ''); toast(/（(400|401|403)）/.test(m) ? 'Gemini 金鑰不對（AQ. 開頭的新金鑰目前不能用，請用 AIza 開頭的）' : (m || '不能用'), 5000); } finally { b.done(); }
      };
      const d = el.querySelector('#st-del');
      if (d) d.onclick = async () => { if (await confirmBox('刪除這支手機上的 Gemini 金鑰？', { danger: true, ok: '刪除' })) { setKey(''); ctx.render(); } };
      el.querySelector('#st-model').onchange = async e => { const v = e.target.value.trim(); await db.setMeta('model', /^[a-z0-9][a-z0-9.\-]+$/.test(v) ? v : DEFAULT_MODEL); toast('模型改好了'); runQueue(); };
      el.querySelector('#st-list').onclick = async () => {
        const b = busy('抓模型清單…');
        try { const list = await listModels(); b.done();   /* 工廠修：先關轉圈，不然會蓋住選單 */ el.querySelector('#st-models').innerHTML = list.map(x => `<option value="${esc(x)}">`).join(''); const pick = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash'].filter(x => list.includes(x)); const v = await choose('選模型', [...pick, ...list.filter(x => !pick.includes(x))].slice(0, 40).map(x => ({ v: x, label: x, sub: x === 'gemini-3.5-flash-lite' ? '建議：最快' : x === 'gemini-3.8-flash' ? '比較聰明，但常常太忙' : '' }))); if (v) { await db.setMeta('model', v); ctx.render(); } }
        catch (e) { toast(e.message); } finally { b.done(); }
      };
      el.querySelector('#st-theme').onchange = async e => { await db.setMeta('theme', e.target.value); window.appTheme(); };
      el.querySelector('#st-fs').onchange = async e => { await db.setMeta('fontScale', +e.target.value); window.appTheme(); };
      el.querySelector('#st-wipe').onclick = async () => {
        if (!(await confirmBox(gs.signedIn ? '這支手機上的筆記、照片、錄音、複習卡全部刪掉。這台會先登出雲端同步，雲端硬碟和其他裝置上的筆記不會被刪；之後再登入，筆記會同步回來。' : '這支手機上的筆記、照片、錄音、複習卡全部刪掉，不能復原。建議先匯出備份。', { ok: '下一步', danger: true }))) return;
        const w = await promptBox('確定要全部刪除，請打「刪除」兩個字');
        if (w !== '刪除') return toast('沒有刪除');
        gd.signOut();   // 1.2：清除不會變成「在雲端刪除」，先登出，免得馬上又同步回來
        await db.wipe(); toast('已清除'); ctx.go('today');
      };
    },
  };
}

export const VIEWS2 = { review, cards, run, redo, more, search, ask, mistakes, terms, stats, timer, backup, settings };
