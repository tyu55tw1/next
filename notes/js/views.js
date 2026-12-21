// 畫面（一）：今天、科目、單一科目、筆記、收進來
import * as db from './db.js';
import { $, $$, esc, toast, sheet, confirmBox, promptBox, choose, fmtWhen, fmtDate, daysUntil, renderMarked, md, HL, stripMarks, debounce, ymd, blobUrl, COLORS } from './util.js';
import { hasKey, exportFile, printHtml, online } from './platform.js';
import { runQueue, queueState, organize, readTimetable, makeHandout, ensureSubject, AI_MSG } from './ai.js';
import { todayQueue, examDays } from './srs.js';
import { pickFiles, addPhotos, importPdf, blankNote, saveImage } from './capture.js';
import { openRecorder, recordingSupported } from './record.js';
import { importFiles, IMPORT_ACCEPT } from './importfiles.js';
import { openAnnotator } from './annotate.js';
import { mergeSubjects } from './backup.js';
import { KIND, KIND_ICON, subjectMap, sortedSubjects, chip, statusBadge, noteRow, noteTitle, pickSubject, moveNote, busy, empty } from './ui.js';
import { VIEWS2 } from './views2.js';
import * as gd from './gdrive.js';
import { syncState } from './sync.js';
import { examsOf, upcomingExams, nextExam, hasScope, inScope, picked, scopeNotes, addExam, updateExam, removeExam, setScope, matchTyped, readNotice, daysTo } from './exams.js';   // 1.3：一科多次考試＋考試範圍

// ================= 今天 =================
async function today(args, ctx) {
  const subj = await subjectMap();
  const notes = (await db.all('notes')).sort((a, b) => b.createdAt - a.createdAt);
  const q = await todayQueue();
  const waiting = notes.filter(n => n.status === 'pending' || n.status === 'working');
  const failed = notes.filter(n => n.status === 'error');
  const st = queueState();
  // 1.3：每一次考試分開倒數，顯示考試名稱
  const exams = [];
  for (const s of subj.values()) for (const { e, d } of upcomingExams(s)) if (d <= 60) exams.push({ s, e, d });
  exams.sort((a, b) => a.d - b.d);
  const last = await db.meta('lastBackup', 0);
  // 1.2：有登入雲端同步時，每天會自動備份到雲端硬碟，就不用提醒「該備份了」；改成同步出問題才提醒
  const gs = gd.status();
  const cloud = gd.available() && gs.signedIn;
  const cloudAt = await db.meta('cloudBackupAt', 0);
  const needBackup = !cloud && notes.length > 0 && Date.now() - (last || 0) > 7 * 864e5;
  const d = new Date();
  let h = `<div class="hello"><b>${d.getMonth() + 1} 月 ${d.getDate()} 日</b> ${'日一二三四五六'[d.getDay()] ? '星期' + '日一二三四五六'[d.getDay()] : ''}</div>`;

  if (cloud && (gs.state === 'expired' || (gs.state === 'refresh' && !syncState().running))) h += `<div class="banner warn"><div><b>雲端同步暫停了</b><small>${gs.state === 'expired' ? 'Google 要你再確認一次登入。' : '跟 Google 的連線過期了。'}筆記照常可以寫，先存在這台，連上後會自動補同步。</small></div><button class="btn sm" data-reconnect="1">重新連線雲端</button></div>`;
  else if (cloud && notes.length > 0 && Date.now() - (cloudAt || 0) > 3 * 864e5 && (await db.meta('syncSince', 0)) > 0 && Date.now() - (await db.meta('syncSince', 0)) > 864e5) h += `<div class="banner warn"><div><b>雲端自動備份停了</b><small>${cloudAt ? `最後一次是 ${esc(fmtDate(cloudAt))}` : '還沒成功備份過'}。${esc(syncState().lastErr || '打開 App 有網路時會自動備份。')}</small></div><button class="btn sm" data-go="settings">看看</button></div>`;
  if (needBackup) h += `<div class="banner warn"><div><b>該備份了</b><small>${last ? `上次匯出備份是 ${esc(fmtDate(last))}` : '還沒有匯出過備份'}，超過 7 天了。手機重灌或網頁資料被清掉時，備份檔可以救回來。</small></div><button class="btn sm" data-go="backup">去備份</button></div>`;
  if (waiting.length && st.stopReason && AI_MSG[st.stopReason]) h += `<div class="banner"><div><b>${waiting.length} 篇等著整理</b><small>${esc(AI_MSG[st.stopReason])}</small></div>${st.stopReason === 'nokey' || st.stopReason === 'key' || st.stopReason === 'model' ? '<button class="btn sm" data-go="settings">去設定</button>' : ''}</div>`;

  const total = q.due.length + q.rush.length;
  h += `<section class="card hero"><div><div class="big-num">${total}</div><div class="muted">今天要複習的卡${q.rush.length ? `（含考前衝刺 ${q.rush.length} 張）` : ''}</div></div>${total ? '<button class="btn primary" data-go="run/all">開始複習</button>' : '<span class="muted small">今天複習完了</span>'}</section>`;

  if (exams.length) h += `<section class="card"><h2>考試倒數</h2><div class="exam-list">${exams.slice(0, 6).map(x => `<a class="exam" data-go="subject/${esc(x.s.id)}" href="#" style="--c:${esc(x.s.color)}"><b>${x.d === 0 ? '今天' : x.d + ' 天'}</b><span>${esc(x.s.name)} ${esc(x.e.name || '考試')}</span><small>${esc(x.e.date)}${hasScope(x.e) ? `・範圍 ${scopeNotes(x.e, notes.filter(n => n.subjectId === x.s.id)).length} 篇` : ''}</small></a>`).join('')}</div></section>`;

  h += `<section class="quick">
    <button data-act="cam"><span>📷</span>拍照</button>
    <button data-act="album"><span>🖼️</span>相簿</button>
    <button data-act="rec"><span>🎙️</span>錄音</button>
    <button data-act="pdf"><span>📄</span>PDF</button>
    <button data-go="ask"><span>💬</span>問筆記</button>
    <button data-go="timer"><span>⏱️</span>計時</button></section>`;

  if (!notes.length) {
    h += `<section class="card intro"><h2>開始用</h2><ol>
      <li>${hasKey() ? '✅ Gemini 金鑰設定好了' : '到「更多 → 設定」貼上 Gemini 金鑰，拍的東西才會自動整理、分科目'}</li>
      <li>拍一張課表，App 會把這學期的科目都建好 <button class="btn sm" data-act="timetable">拍課表</button></li>
      <li>上課拍筆記、課本、講義，它會自己讀字、整理重點、放進對的科目</li></ol></section>`;
  }
  if (waiting.length || failed.length) {
    h += `<section class="card"><h2>整理中 <small>${waiting.length} 篇${failed.length ? `・失敗 ${failed.length} 篇` : ''}</small></h2><div class="list">${waiting.concat(failed).slice(0, 5).map(n => noteRow(n, subj.get(n.subjectId))).join('')}</div>${failed.length ? '<button class="btn ghost sm" data-act="retryAll">失敗的全部重新整理</button>' : ''}</section>`;
  }
  const recent = notes.filter(n => n.status === 'done' || n.status === 'manual').slice(0, 8);
  if (recent.length) h += `<section class="card"><h2>最近的筆記</h2><div class="list">${recent.map(n => noteRow(n, subj.get(n.subjectId))).join('')}</div></section>`;

  return {
    title: '讀書筆記', html: h,
    mount(el) {
      el.addEventListener('click', async e => {
        const a = e.target.closest('[data-act]'); if (!a) return;
        const act = a.dataset.act;
        if (act === 'cam') capturePhotos(ctx, { camera: true });
        if (act === 'album') capturePhotos(ctx, {});
        if (act === 'rec') openRecorder(await sortedSubjects());
        if (act === 'pdf') capturePdf(ctx);
        if (act === 'timetable') captureTimetable(ctx);
        if (act === 'retryAll') { for (const n of failed) await db.update('notes', n.id, { status: 'pending', tries: 0, error: '' }); runQueue(); toast('重新排隊整理了'); }
      });
    },
  };
}

// ================= 收進來 =================
export async function openCapture(ctx) {
  const v = await sheet(`<h3>收進來</h3><div class="grid-actions">
    <button data-close="cam"><span>📷</span>拍照<small>筆記、課本、講義</small></button>
    <button data-close="album"><span>🖼️</span>從相簿選<small>可以一次選很多張</small></button>
    <button data-close="pdf"><span>📄</span>匯入 PDF 講義<small>老師給的 PDF</small></button>
    <button data-close="files"><span>📂</span>匯入檔案<small>PDF、Word、PPT、文字、錄音檔，可以一次選很多個</small></button>
    <button data-close="rec"${recordingSupported() ? '' : ' disabled'}><span>🎙️</span>上課錄音<small>轉成文字和重點</small></button>
    <button data-close="exam"><span>📝</span>拍考卷<small>錯題自動進錯題本</small></button>
    <button data-close="timetable"><span>🗓️</span>拍課表<small>一次建好這學期的科目</small></button>
    <button data-close="blank"><span>✏️</span>自己打一篇<small>不用照片</small></button>
  </div><div class="row end"><button class="btn ghost" data-close="">取消</button></div>`, { wide: true });
  if (v === 'cam') capturePhotos(ctx, { camera: true });
  if (v === 'album') capturePhotos(ctx, {});
  if (v === 'pdf') capturePdf(ctx);
  if (v === 'files') captureFiles(ctx);
  if (v === 'rec') openRecorder(await sortedSubjects());
  if (v === 'exam') captureExam(ctx);
  if (v === 'timetable') captureTimetable(ctx);
  if (v === 'blank') { const n = await blankNote(currentSubject(ctx)); ctx.go('note/' + n.id); }
}

function currentSubject(ctx) {
  const r = document.querySelector('#pane-r')?.dataset.route || '';
  const m = /^subject\/([^/]+)/.exec(r);
  return m ? m[1] : null;
}

async function capturePhotos(ctx, { camera = false, kind = 'class' } = {}) {
  const files = await pickFiles({ accept: 'image/*', multiple: !camera, capture: camera });
  if (!files.length) return;
  let together = false;
  if (files.length > 1) {
    const c = await choose(`選了 ${files.length} 張`, [{ v: 'each', label: '一張一篇', sub: '每張分開整理、分科目' }, { v: 'one', label: '這幾張是同一份', sub: '合成一篇筆記（例如同一章的講義）' }]);
    if (!c) return;
    together = c === 'one';
  }
  const sid = currentSubject(ctx);
  const b = busy('存照片…');
  let notes = [];
  try { notes = await addPhotos(files, { subjectId: sid, kind, together, onProgress: p => b.set(`存照片… ${Math.round(p * 100)}%`) }); }
  finally { b.done(); }
  if (!notes.length) return;
  toast(hasKey() ? (online() ? '收好了，正在整理' : '收好了，有網路時會自動整理') : '收好了。設定 Gemini 金鑰後會自動整理');
  if (notes.length === 1) ctx.go('note/' + notes[0].id);
  else if (camera) setTimeout(() => capturePhotos(ctx, { camera, kind }), 300);
}

async function capturePdf(ctx) {
  const files = await pickFiles({ accept: 'application/pdf,.pdf', multiple: false });
  if (!files.length) return;
  const b = busy('讀 PDF…');
  try {
    const n = await importPdf(files[0], { subjectId: currentSubject(ctx), onProgress: p => b.set(`讀 PDF… ${Math.round(p * 100)}%`) });
    b.done();
    toast('PDF 收好了，會自動整理');
    ctx.go('note/' + n.id);
  } catch (e) { b.done(); toast('PDF 打不開：' + (e.message || '')); }
}

// 1.1：匯入檔案（一次多選）
async function captureFiles(ctx) {
  const files = await pickFiles({ accept: IMPORT_ACCEPT, multiple: true });
  if (!files.length) return;
  const b = busy('匯入檔案…');
  let r;
  try { r = await importFiles(files, { subjectId: currentSubject(ctx), onProgress: m => b.set(m) }); }
  finally { b.done(); }
  const { notes, skipped } = r;
  const after = hasKey() ? (online() ? '正在整理' : '有網路時會自動整理') : '設定 Gemini 金鑰後會自動整理';
  if (skipped.length) {
    await sheet(`<h3>${notes.length ? `收好 ${notes.length} 個檔案，${esc(after)}` : '沒有收到檔案'}</h3>
      <p>${skipped.length} 個沒有收進來：</p>
      <ul class="skip-list">${skipped.map(x => `<li><b>${esc(x.name)}</b><br><small>${esc(x.why)}</small></li>`).join('')}</ul>
      <div class="row end"><button class="btn primary" data-close="">知道了</button></div>`);
  } else if (notes.length) toast(`收好 ${notes.length} 個檔案，${after}`);
  if (notes.length === 1) ctx.go('note/' + notes[0].id);
  else if (notes.length) ctx.go('today');
}

async function captureExam(ctx) {
  const files = await pickFiles({ accept: 'image/*', multiple: true });
  if (!files.length) return;
  const b = busy('存考卷…');
  let notes;
  try { notes = await addPhotos(files, { subjectId: currentSubject(ctx), kind: 'exam', together: true }); } finally { b.done(); }
  if (notes && notes[0]) { toast('考卷收好了，答錯的題目會進錯題本'); ctx.go('note/' + notes[0].id); }
}

export async function captureTimetable(ctx) {
  if (!hasKey()) { toast(AI_MSG.nokey); return; }
  if (!online()) { toast('讀課表要網路'); return; }
  const c = await choose('拍課表', [{ v: 'cam', label: '用相機拍' }, { v: 'album', label: '從相簿選（可以選截圖）' }]);
  if (!c) return;
  const files = await pickFiles({ accept: 'image/*', multiple: c === 'album', capture: c === 'cam' });
  if (!files.length) return;
  const b = busy('讀課表中…');
  let courses;
  try {
    const ids = [];
    for (const f of files) ids.push(await saveImage(f));
    courses = await readTimetable(ids);
    for (const id of ids) await db.delBlob(id);
  } catch (e) { b.done(); toast(e.message || '讀不出課表'); return; }
  b.done();
  if (!courses.length) { toast('照片裡找不到課程，換一張清楚一點的試試'); return; }
  const have = await sortedSubjects();
  const norm = s => s.replace(/\s/g, '').toLowerCase();
  const day = n => '一二三四五六日'[(n - 1) % 7];
  const html = `<h3>找到 ${courses.length} 門課</h3><p class="hint">勾選要建成科目的課，名稱可以直接改。</p>
    <div class="list tt">${courses.map((c, i) => { const ex = have.find(s => norm(s.name) === norm(c.name)); return `<label class="li check"><input type="checkbox" data-i="${i}" checked><input class="inp sm" data-n="${i}" value="${esc(c.name)}"><small>${c.slots.map(s => '週' + day(s.day) + ' ' + esc(s.start)).join('、')}${ex ? '・已經有這科' : ''}</small></label>`; }).join('')}</div>
    <div class="row end"><button class="btn ghost" data-close="">取消</button><button class="btn primary" data-act="ok">建好科目</button></div>`;
  await sheet(html, { onMount(el, close) {
    el.querySelector('[data-act=ok]').onclick = async () => {
      let made = 0;
      for (const box of $$('input[type=checkbox]', el)) {
        if (!box.checked) continue;
        const i = +box.dataset.i, name = el.querySelector(`[data-n="${i}"]`).value.trim();
        if (!name) continue;
        const s = await ensureSubject(name);
        await db.update('subjects', s.id, { schedule: courses[i].slots, teacher: courses[i].teacher, auto: false });
        made++;
      }
      close('ok');
      toast(`建好 ${made} 個科目，之後上課時間拍的照片會優先放進那堂課`);
      ctx.go('subjects');
    };
  } });
}

// ================= 科目列表 =================
async function subjects(args, ctx) {
  const list = await sortedSubjects();
  const notes = await db.all('notes');
  const cards = await db.all('cards');
  const now = Date.now() + 864e5;
  const none = notes.filter(n => !n.subjectId && n.status !== 'recording');
  let h = `<div class="row wrap"><button class="btn" data-act="timetable">🗓️ 拍課表建科目</button><button class="btn ghost" data-act="new">＋ 新增科目</button></div>`;
  if (!list.length) h += empty('還沒有科目。拍一張課表，或直接拍筆記，App 會自己開科目。');
  h += `<div class="subj-grid">${list.map(s => {
    const n = notes.filter(x => x.subjectId === s.id).length;
    const due = cards.filter(c => c.subjectId === s.id && (c.due || 0) < now).length;
    const nx = nextExam(s);
    return `<a class="subj" data-go="subject/${esc(s.id)}" href="#" style="--c:${esc(s.color)}"><b>${esc(s.name)}</b><small>${n} 篇筆記${due ? `・${due} 張要複習` : ''}</small>${nx ? `<em>${nx.d === 0 ? `今天${esc(nx.e.name || '考試')}` : `${esc(nx.e.name || '考試')}倒數 ${nx.d} 天`}</em>` : ''}</a>`;
  }).join('')}</div>`;
  if (none.length) h += `<section class="card"><h2>未分類 <small>${none.length} 篇</small></h2><div class="list">${none.slice(0, 30).map(n => noteRow(n, null, { showSubject: false })).join('')}</div></section>`;
  return {
    title: '科目', html: h,
    mount(el) {
      el.querySelector('[data-act=timetable]').onclick = () => captureTimetable(ctx);
      el.querySelector('[data-act=new]').onclick = async () => {
        const name = await promptBox('新科目的名稱', '', { placeholder: '例如：解剖學' });
        if (name && name.trim()) { const s = await ensureSubject(name.trim()); await db.update('subjects', s.id, { auto: false }); }
      };
    },
  };
}

// ================= 單一科目 =================
const STABS = [['notes', '筆記'], ['books', '課本'], ['terms', '名詞'], ['mistakes', '錯題'], ['handout', '考前講義']];

async function subject([id, t = 'notes', filter = ''], ctx) {
  const s = await db.get('subjects', id);
  if (!s) return null;
  const notes = (await db.all('notes')).filter(n => n.subjectId === id).sort((a, b) => b.createdAt - a.createdAt);
  const q = await todayQueue(id);
  // 1.3：一科多次考試，各有範圍
  const ups = upcomingExams(s);
  const nx = ups[0] || null;
  let h = `<div class="subj-head" style="--c:${esc(s.color)}">
    <div><b>${esc(s.name)}</b>${s.teacher ? `<small>${esc(s.teacher)}</small>` : ''}</div>
    <button class="exam-btn" data-act="exam">${nx ? `<b>${nx.d === 0 ? '今天' : nx.d + ' 天'}</b><small>${esc(nx.e.name || '考試')} ${esc(nx.e.date)}</small>` : '<small>設定考試日期和範圍</small>'}</button>
  </div>`;
  if (ups.length) h += `<div class="scope-list">${ups.slice(0, 4).map(({ e, d }) => `<button class="scope-bar" data-scope="${esc(e.id)}" style="--c:${esc(s.color)}"><span>📌 ${esc(e.name || '考試')} ${esc(e.date)}${d === 0 ? '（今天）' : `（${d} 天）`}</span><small>${hasScope(e) ? `考試範圍 ${scopeNotes(e, notes).length} 篇筆記・點這裡改` : '還沒設範圍，用整科・點這裡設範圍'}</small></button>`).join('')}</div>`;
  h += `<div class="row wrap">${q.due.length + q.rush.length ? `<button class="btn primary" data-go="run/${esc(id)}">複習這科 ${q.due.length + q.rush.length} 張</button>` : ''}<button class="btn ghost" data-go="ask/${esc(id)}">問這科的筆記</button></div>
  <div class="tabs-s">${STABS.map(([k, l]) => `<a href="#" class="${k === t ? 'on' : ''}" data-go="subject/${esc(id)}/${k}">${l}</a>`).join('')}</div>`;

  if (t === 'notes') {
    const tags = [...new Set(notes.flatMap(n => n.tags || []))].slice(0, 30);
    const kinds = [...new Set(notes.map(n => n.kind))];
    const scoped = ups.filter(x => hasScope(x.e));
    const fx = filter && filter[0] === '@' ? (examsOf(s).find(e => '@' + e.id === filter) || null) : null;
    const list = notes.filter(n => !filter || (fx ? inScope(fx, n) : filter[0] !== '@' && (n.kind === filter || (n.tags || []).includes(filter))));
    if (kinds.length > 1 || tags.length || scoped.length) h += `<div class="chips"><a href="#" class="${!filter ? 'on' : ''}" data-go="subject/${esc(id)}/notes">全部</a>${scoped.map(({ e }) => `<a href="#" class="${filter === '@' + e.id ? 'on' : ''}" data-go="subject/${esc(id)}/notes/@${esc(e.id)}">📌 ${esc(e.name || '考試')}範圍</a>`).join('')}${kinds.map(k => `<a href="#" class="${filter === k ? 'on' : ''}" data-go="subject/${esc(id)}/notes/${esc(k)}">${KIND[k] || k}</a>`).join('')}${tags.map(g => `<a href="#" class="${filter === g ? 'on' : ''}" data-go="subject/${esc(id)}/notes/${encodeURIComponent(g)}">#${esc(g)}</a>`).join('')}</div>`;
    h += list.length ? `<div class="list">${list.map(n => noteRow(n, s, { showSubject: false })).join('')}</div>` : empty('這一科還沒有筆記，按下面的相機拍一張。');
  }
  if (t === 'books') {
    const books = (await db.all('books')).filter(b => b.subjectId === id);
    h += `<button class="btn ghost" data-act="addBook">＋ 新增課本</button>`;
    h += books.length ? `<div class="list">${books.map(b => { const pct = b.totalPages ? Math.min(100, Math.round(b.currentPage / b.totalPages * 100)) : 0; const cnt = notes.filter(n => n.bookId === b.id).length; return `<button class="li book" data-book="${esc(b.id)}"><span>📘 ${esc(b.title)}</span><small>${b.totalPages ? `讀到第 ${b.currentPage || 0} / ${b.totalPages} 頁（${pct}%）` : '還沒設定頁數'}${cnt ? `・${cnt} 篇筆記` : ''}</small><div class="bar"><i style="width:${pct}%"></i></div></button>`; }).join('')}</div>` : empty('拍課本時 App 會自己認出書名，也可以手動新增。');
  }
  if (t === 'terms') {
    const terms = (await db.all('terms')).filter(x => x.subjectId === id).sort((a, b) => (a.en || a.zh).localeCompare(b.en || b.zh));
    h += `<div class="row"><input class="inp" id="term-q" placeholder="找名詞（中文或英文）"><button class="btn ghost" data-act="addTerm">＋</button></div>`;
    h += terms.length ? `<div class="terms" id="term-list">${terms.map(termRow).join('')}</div>` : empty('整理筆記時會自動挑出專有名詞（中英對照）。');
  }
  if (t === 'mistakes') {
    const ms = (await db.all('mistakes')).filter(m => m.subjectId === id && m.wrong);
    const left = ms.filter(m => !m.done);
    h += ms.length ? `<div class="row wrap">${left.length ? `<button class="btn primary" data-go="redo/${esc(id)}">重做錯題 ${left.length} 題</button>` : '<span class="muted">錯題都學會了 🎉</span>'}<button class="btn ghost" data-act="exam-photo">📝 拍考卷</button></div><div class="list">${ms.map(mistakeRow).join('')}</div>` : empty('拍考卷或練習題，答錯的題目會自動收進來。', '<button class="btn" data-act="exam-photo">📝 拍考卷</button>');
  }
  if (t === 'handout') {
    const ho = s.handout;
    // 1.3：照哪次考試產生（標題寫考試名稱；有設範圍就只用範圍內的）
    const makeBtns = ups.map(({ e }) => `<button class="btn ${ho ? 'ghost' : 'primary'}" data-ho-exam="${esc(e.id)}">${ho ? '重新產生' : '產生'}「${esc(e.name || '考試')}」講義${hasScope(e) ? '（範圍內）' : '（整科）'}</button>`).join('') + `<button class="btn ghost" data-act="ho-make">${ups.length ? '不指定考試，用整科' : (ho ? '重新產生' : '產生考前重點講義')}</button>`;
    const he = ho && ho.examId ? examsOf(s).find(e => e.id === ho.examId) : null;
    const stale = he && ho.scoped !== hasScope(he) || (he && hasScope(he) && ((he.scope && he.scope.at) || 0) !== (ho.scopeAt || 0));
    if (ho) h += `<div class="row wrap"><button class="btn primary" data-act="ho-pdf">匯出 PDF</button><button class="btn ghost" data-act="ho-share">分享文字</button></div><div class="row wrap">${makeBtns}</div><p class="hint">${esc(fmtWhen(ho.at))} ${ho.examId ? `照「${esc(ho.examName || '考試')}」${ho.scoped ? '的範圍內' : '（整科）'}` : '用整科'} ${esc(String(ho.notes || ''))} 篇筆記產生${stale ? '。考試範圍改過了，可以重新產生' : ''}</p><article class="md">${md(ho.md)}</article>`;
    else h += `<div class="card"><p>把這一科整理好的筆記、名詞、錯題，合成一份考前總複習講義，可以匯出 PDF 印出來。${ups.some(x => hasScope(x.e)) ? '有設考試範圍的考試，只用範圍內的筆記。' : ''}</p><div class="row wrap">${makeBtns}</div></div>`;
  }

  const actions = `<button class="icon-btn" data-act="menu" aria-label="科目選單"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg></button>`;
  return {
    title: s.name, html: h, actions,
    mountTop(top) { top.querySelector('[data-act=menu]').onclick = () => subjectMenu(s, ctx); },
    mount(el) {
      el.addEventListener('click', async e => {
        const a = e.target.closest('[data-act]');
        const bk = e.target.closest('[data-book]');
        if (bk) return editBook(await db.get('books', bk.dataset.book));
        const tc = e.target.closest('[data-term-card]');
        if (tc) { const tm = await db.get('terms', tc.dataset.termCard); await db.put('cards', { subjectId: tm.subjectId, noteId: tm.noteId, q: `${tm.zh}${tm.en ? '（' + tm.en + '）' : ''} 是什麼？`, a: tm.def || '', ease: 2.5, interval: 0, reps: 0, lapses: 0, due: Date.now() }); toast('加成複習卡了'); return; }
        const mx = e.target.closest('[data-mistake]');
        if (mx) return editMistake(await db.get('mistakes', mx.dataset.mistake));
        const sb = e.target.closest('[data-scope]');
        if (sb) return editScope(s, sb.dataset.scope);
        const hx = e.target.closest('[data-ho-exam]');
        if (hx) {
          if (!hasKey()) return toast(AI_MSG.nokey);
          const ex = examsOf(await db.get('subjects', id)).find(x => x.id === hx.dataset.hoExam);
          if (!ex) return;
          const b = busy(`產生「${ex.name || '考試'}」考前講義…`);
          try { await makeHandout(id, { exam: ex, inScope: hasScope(ex) ? n => inScope(ex, n) : null }); toast('講義好了'); } catch (err) { toast(err.message || '產生失敗'); } finally { b.done(); }
          return;
        }
        if (!a) return;
        const act = a.dataset.act;
        if (act === 'exam') return editExams(s, ctx);
        if (act === 'addBook') { const title = await promptBox('課本名稱'); if (title && title.trim()) { const b = await db.put('books', { subjectId: id, title: title.trim(), totalPages: 0, currentPage: 0 }); editBook(b); } }
        if (act === 'addTerm') { const zh = await promptBox('中文名詞'); if (!zh) return; const en = await promptBox('英文（可以空白）'); const def = await promptBox('解釋', '', { multiline: true }); await db.put('terms', { subjectId: id, zh, en: en || '', def: def || '' }); }
        if (act === 'exam-photo') captureExam(ctx);
        if (act === 'ho-make') {
          if (!hasKey()) return toast(AI_MSG.nokey);
          const b = busy('產生考前重點講義…（筆記多會比較久）');
          try { await makeHandout(id); toast('講義好了'); } catch (err) { toast(err.message || '產生失敗'); } finally { b.done(); }
        }
        if (act === 'ho-pdf') printHtml(handoutHtml(s), `${s.name} 考前重點講義`);
        if (act === 'ho-share') exportFile(new Blob([s.handout.md], { type: 'text/plain' }), `${s.name}-考前重點講義.txt`, 'text/plain').catch(err => toast(err.message));
      });
      const tq = el.querySelector('#term-q');
      if (tq) tq.addEventListener('input', () => { const v = tq.value.trim().toLowerCase(); $$('.term', el).forEach(r => { r.hidden = v && !r.textContent.toLowerCase().includes(v); }); });
    },
  };
}

export function termRow(t) {
  return `<div class="term"><div><b>${esc(t.zh)}</b>${t.en ? ` <i>${esc(t.en)}</i>` : ''}<p>${esc(t.def)}</p></div><button class="btn ghost sm" data-term-card="${esc(t.id)}" title="加成複習卡">＋卡</button></div>`;
}
export function mistakeRow(m) {
  return `<button class="li mistake${m.done ? ' done' : ''}" data-mistake="${esc(m.id)}"><span>${esc(m.no ? m.no + '. ' : '')}${esc(m.q.slice(0, 90))}</span><small>${m.done ? '✅ 學會了' : `正解：${esc(m.answer.slice(0, 40))}`}${m.my ? `・你寫：${esc(m.my.slice(0, 20))}` : ''}</small></button>`;
}

function handoutHtml(s) {
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(s.name)} 考前重點講義</title><style>
    body{font-family:-apple-system,"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif;color:#111;line-height:1.6;margin:18mm 14mm;font-size:11pt}
    h1,h2{font-size:18pt;border-bottom:2px solid ${s.color};padding-bottom:4px}h3{font-size:14pt;color:${s.color};margin:16px 0 6px;break-after:avoid}h4{font-size:12pt}
    table{border-collapse:collapse;width:100%;margin:8px 0;break-inside:avoid}td,th{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f0f0f0}
    li{margin:2px 0}blockquote{border-left:3px solid #ccc;margin:6px 0;padding-left:10px;color:#444}footer{margin-top:20px;color:#888;font-size:9pt}
  </style></head><body>${md(s.handout.md)}<footer>讀書筆記 App 產生・${esc(ymd(s.handout.at))}</footer></body></html>`;
}

async function subjectMenu(s, ctx) {
  const v = await choose(s.name, [
    { v: 'rename', label: '改名稱' }, { v: 'color', label: '換顏色' }, { v: 'exam', label: '考試日期和範圍' },
    { v: 'merge', label: '合併到別的科目', sub: '兩個其實是同一科時用' }, { v: 'export', label: '匯出這科的筆記（文字檔）' },
    { v: 'del', label: '刪除這個科目', sub: '筆記會移到未分類，不會刪掉' }]);
  if (v === 'rename') { const n = await promptBox('科目名稱', s.name); if (n && n.trim()) await db.update('subjects', s.id, { name: n.trim(), aliases: [...new Set([...(s.aliases || []), s.name])] }); }
  if (v === 'color') {
    await sheet(`<h3>顏色</h3><div class="colors">${COLORS.map(c => `<button style="background:${c}" data-close="${c}"></button>`).join('')}</div>`).then(c => c && db.update('subjects', s.id, { color: c }));
  }
  if (v === 'exam') editExams(s, ctx);
  if (v === 'merge') {
    const others = (await sortedSubjects()).filter(x => x.id !== s.id);
    if (!others.length) return toast('沒有別的科目可以合併');
    const to = await choose(`把「${s.name}」合併到`, others.map(x => ({ v: x.id, label: x.name })));
    if (to && await confirmBox(`「${s.name}」的筆記、複習卡、名詞、錯題都會搬到「${others.find(x => x.id === to).name}」。`)) { await mergeSubjects(s.id, to); ctx.go('subject/' + to, { replace: true }); }
  }
  if (v === 'export') exportSubjectText(s);
  if (v === 'del' && await confirmBox(`刪除「${s.name}」？筆記會移到未分類。`, { ok: '刪除', danger: true })) {
    for (const st of ['notes', 'cards', 'terms', 'mistakes', 'books']) { const l = (await db.all(st)).filter(x => x.subjectId === s.id); if (l.length) await db.putMany(st, l.map(x => Object.assign({}, x, { subjectId: null, updatedAt: Date.now() }))); }
    await db.remove('subjects', s.id); ctx.back();
  }
}

export function noteAsText(n) {
  const out = [`# ${noteTitle(n)}`];
  if (n.page) out.push(n.page);
  if (n.summary) out.push('', '## 摘要', n.summary);
  if ((n.points || []).length) out.push('', '## 重點', ...n.points.map(p => (p.c === 'r' ? '★ ' : '・') + p.t));
  if (n.body) out.push('', '## 我的筆記', stripMarks(n.body));
  if ((n.tags || []).length) out.push('', n.tags.map(t => '#' + t).join(' '));
  return out.join('\n');
}

async function exportSubjectText(s) {
  const notes = (await db.all('notes')).filter(n => n.subjectId === s.id && n.kind !== 'exam').sort((a, b) => a.createdAt - b.createdAt);
  const terms = (await db.all('terms')).filter(t => t.subjectId === s.id);
  let txt = `${s.name} 讀書筆記（${ymd()} 匯出，共 ${notes.length} 篇）\n\n` + notes.map(noteAsText).join('\n\n----------\n\n');
  if (terms.length) txt += '\n\n==========\n名詞表\n' + terms.map(t => `${t.zh} ${t.en}：${t.def}`).join('\n');
  try { await exportFile(new Blob([txt], { type: 'text/plain' }), `${s.name}-讀書筆記-${ymd()}.txt`, 'text/plain'); } catch (e) { toast(e.message); }
}

// ================= 1.3：考試（一科可以有好幾次）和考試範圍 =================
function examLine(s, e, notes) {
  const d = daysTo(e.date);
  return `<div class="li row-li exam-row"><span>${esc(e.name || '考試')} <small>${esc(e.date)}・${d == null ? '' : d < 0 ? '考完了' : d === 0 ? '今天' : `還有 ${d} 天`}・${hasScope(e) ? `範圍 ${scopeNotes(e, notes).length} 篇` : '整科'}</small></span><span class="row"><button class="btn ghost sm" data-ex-scope="${esc(e.id)}">範圍</button><button class="btn ghost sm" data-ex-edit="${esc(e.id)}">改</button></span></div>`;
}

async function editExams(s, ctx) {
  s = (await db.get('subjects', s.id)) || s;
  const list = examsOf(s);
  const notes = (await db.all('notes')).filter(n => n.subjectId === s.id);
  const v = await sheet(`<h3>${esc(s.name)} 的考試</h3>
    ${list.length ? `<div class="list">${list.map(e => examLine(s, e, notes)).join('')}</div>` : '<p class="muted">還沒有考試。</p>'}
    <p class="hint">同一科可以有好幾次考試（例如期中、期末），各自有名稱、日期和範圍。沒設範圍的考試用整科。</p>
    <div class="row end"><button class="btn ghost" data-close="">關閉</button><button class="btn primary" data-close="add">＋ 新增考試</button></div>`,
    { onMount(el, close) {
      el.addEventListener('click', e => {
        const sc = e.target.closest('[data-ex-scope]'); if (sc) close('scope:' + sc.dataset.exScope);
        const ed = e.target.closest('[data-ex-edit]'); if (ed) close('edit:' + ed.dataset.exEdit);
      });
    } });
  if (!v) return;
  if (v === 'add') return editOneExam(s, null, ctx);
  const [k, eid] = v.split(':');
  if (k === 'scope') return editScope(s, eid);
  if (k === 'edit') return editOneExam(s, list.find(e => e.id === eid) || null, ctx);
}

async function editOneExam(s, ex, ctx) {
  const r = await sheet(`<h3>${ex ? '改考試' : `新增 ${esc(s.name)} 的考試`}</h3>
    <label class="field"><span>名稱</span><input class="inp" id="ex-l" value="${esc((ex && ex.name) || '')}" placeholder="例如：期中考"></label>
    <label class="field"><span>日期</span><input class="inp" type="date" id="ex-d" value="${esc((ex && ex.date) || '')}"></label>
    <p class="hint">考前一個月起複習卡會排密一點，最後一週每天都會看到，考前 3 天會全部再複習一次。有設範圍的話，只有範圍內的卡這樣排，範圍外照平常排。</p>
    <div class="row end">${ex ? '<button class="btn ghost danger-text" data-act="del">刪除這次考試</button>' : ''}<button class="btn ghost" data-close="">取消</button><button class="btn primary" data-act="ok">存</button></div>`,
    { onMount(el, close) {
      el.querySelector('[data-act=ok]').onclick = async () => {
        const d = el.querySelector('#ex-d').value; if (!d) return toast('請選日期');
        const name = el.querySelector('#ex-l').value.trim().slice(0, 30) || '考試';
        if (ex) { await updateExam(s.id, ex.id, { name, date: d }); close('ok'); }
        else close('new:' + await addExam(s.id, { name, date: d }));
      };
      const del = el.querySelector('[data-act=del]');
      if (del) del.onclick = async () => { if (await confirmBox(`刪除「${ex.name || '考試'}」？範圍也會一起刪掉，筆記不會刪。`, { ok: '刪除', danger: true })) { await removeExam(s.id, ex.id); close('ok'); } };
    } });
  if (r && r.startsWith('new:')) {
    const c = await choose('要現在設考試範圍嗎？', [{ v: 'scope', label: '設範圍', sub: '勾要考的筆記，或拍老師發的範圍通知' }, { v: 'all', label: '先用整科', sub: '之後到科目頁的考試列再設' }]);
    if (c === 'scope') editScope(await db.get('subjects', s.id), r.slice(4));
  }
}

/** 設考試範圍：勾筆記（全選、依標籤、依課本、依章節）或拍範圍通知（AI 讀完先勾好，確認了才存） */
export async function editScope(s, examId) {
  s = (await db.get('subjects', s.id)) || s;
  const ex = examsOf(s).find(e => e.id === examId);
  if (!ex) return toast('找不到這次考試');
  const notes = (await db.all('notes')).filter(n => n.subjectId === s.id && n.status !== 'recording').sort((a, b) => (a.page || '').localeCompare(b.page || '', 'zh-Hant', { numeric: true }) || a.createdAt - b.createdAt);
  const books = (await db.all('books')).filter(b => b.subjectId === s.id && notes.some(n => n.bookId === b.id));
  const tagCount = new Map();
  for (const n of notes) for (const t of n.tags || []) tagCount.set(t, (tagCount.get(t) || 0) + 1);
  const tags = [...tagCount.entries()].sort((a, b) => a[0].localeCompare(b[0], 'zh-Hant', { numeric: true })).slice(0, 40);
  const old = ex.scope || {};
  const draft = { notes: Object.assign({}, old.notes || {}), tags: (old.tags || []).slice(), books: (old.books || []).slice(), text: old.text || '', imageIds: (old.imageIds || []).slice(), photoText: old.photoText || '', photoNote: old.photoNote || '' };
  const fresh = [];
  let unsure = new Set(), photoDate = '';
  const saved = await sheet(`<h3>「${esc(ex.name || '考試')}」考試範圍 <small class="muted">${esc(ex.date)}</small></h3>
    <p class="hint">勾要考的筆記（考卷也可以勾，錯題才會跟著進講義）。一篇都沒勾＝整科都考。</p>
    <div class="row wrap"><button class="btn ghost sm" data-act="all">全選</button><button class="btn ghost sm" data-act="none">全不選</button><button class="btn ghost sm" data-act="cam">📷 拍範圍通知</button><button class="btn ghost sm" data-act="album">🖼️ 選照片或截圖</button></div>
    ${tags.length ? `<div class="sc-group"><small class="muted">依標籤選（之後新的筆記有這個標籤也會算進來）</small><div class="chips wrap" id="sc-tags">${tags.map(([t, c]) => `<a href="#" data-tag="${esc(t)}">#${esc(t)} ${c}</a>`).join('')}</div></div>` : ''}
    ${books.length ? `<div class="sc-group"><small class="muted">依課本選</small><div class="chips wrap" id="sc-books">${books.map(b => `<a href="#" data-bk="${esc(b.id)}">📘 ${esc(b.title)}</a>`).join('')}</div></div>` : ''}
    <div class="sc-group"><small class="muted">依章節、頁碼或關鍵字選（例如：第 3～5 章、p.45-120）</small><div class="row"><input class="inp" id="sc-t" value="${esc(draft.text)}" placeholder="第 3～5 章"><button class="btn ghost" data-act="typed">勾起來</button></div></div>
    <div id="sc-ai"></div>
    <div class="sc-count" id="sc-n"></div>
    <div class="list" id="sc-list"></div>
    <div class="row end sc-foot">${hasScope(ex) ? '<button class="btn ghost" data-act="clear">改回整科</button>' : ''}<button class="btn ghost" data-close="">取消</button><button class="btn primary" data-act="save">存範圍</button></div>`,
    { wide: true, onMount(el, close) {
      const count = () => notes.filter(n => picked(draft, n)).length;
      const drawList = () => {
        el.querySelector('#sc-list').innerHTML = notes.length ? notes.map(n => `<label class="li check scope-row"><input type="checkbox" data-sn="${esc(n.id)}"${picked(draft, n) ? ' checked' : ''}><span>${KIND_ICON[n.kind] || '✏️'} ${esc(noteTitle(n))}${n.page ? ` <small class="pg">${esc(n.page)}</small>` : ''}</span><small>${unsure.has(n.id) && picked(draft, n) ? '⚠️ AI 不太確定，請看一下・' : ''}${(n.tags || []).length ? esc(n.tags.map(t => '#' + t).join(' ')) : ''}${n.summary ? '・' + esc(n.summary.slice(0, 40)) : ''}</small></label>`).join('') : '<p class="muted">這一科還沒有筆記。</p>';
        el.querySelector('#sc-n').textContent = count() ? `勾了 ${count()} 篇` : '還沒勾，現在是整科';
        $$('[data-tag]', el).forEach(a => a.classList.toggle('on', draft.tags.includes(a.dataset.tag)));
        $$('[data-bk]', el).forEach(a => a.classList.toggle('on', draft.books.includes(a.dataset.bk)));
      };
      const drawAI = () => {
        const box = el.querySelector('#sc-ai');
        let h = '';
        if (draft.photoText) h += `<div class="banner"><div><b>AI 讀到的範圍：${esc(draft.photoText)}</b><small>${unsure.size || fresh.length ? '已經照這個幫你勾好了，⚠️ 是 AI 不太確定的。看一下再按「存範圍」。' : '上次讀的範圍通知。'}${draft.photoNote ? esc(' 通知的其他說明：' + draft.photoNote) : ''}</small></div></div>`;
        if (photoDate && photoDate !== ex.date) h += `<p class="small warn-text">通知上的考試日期是 ${esc(photoDate)}，跟這次考試設的 ${esc(ex.date)} 不一樣。<a href="#" data-act="usedate">改成 ${esc(photoDate)}</a></p>`;
        if (draft.imageIds.length) h += `<div class="scope-photos">${draft.imageIds.map((id, i) => `<div class="sp"><img alt="" data-i="${i}"></div>`).join('')}</div>`;
        box.innerHTML = h;
        $$('img[data-i]', box).forEach(async im => { const u = await blobUrl(draft.imageIds[+im.dataset.i], db.getBlob); if (u) im.src = u; });
      };
      drawList(); drawAI();
      const photo = async camera => {
        if (!hasKey()) return toast('讀範圍通知要 Gemini 金鑰，可以先直接勾選');
        if (!online()) return toast('讀範圍通知要網路，可以先直接勾選');
        const files = await pickFiles({ accept: 'image/*', multiple: !camera, capture: camera });
        if (!files.length) return;
        const ids = [];
        for (const f of files.slice(0, 6)) { try { const i = await saveImage(f); ids.push(i); fresh.push(i); } catch (err) { toast('有一張照片讀不到'); } }
        if (!ids.length) return;
        const b = busy('AI 讀範圍通知，對應到你的筆記…');
        try {
          const r = await readNotice(s, ex, ids, notes);
          for (const n of notes) if (r.pick.has(n.id)) draft.notes[n.id] = 1; else if (draft.notes[n.id] === undefined) draft.notes[n.id] = 0;
          unsure = r.unsure; photoDate = r.date;
          Object.assign(draft, { imageIds: ids, photoText: r.text, photoNote: r.note });
          drawList(); drawAI();
          toast(`AI 勾了 ${r.pick.size} 篇，確認後按「存範圍」`);
        } catch (err) { toast(err.message || '讀不出來'); }
        finally { b.done(); }
      };
      el.addEventListener('click', async e => {
        const tg = e.target.closest('[data-tag]');
        if (tg) {
          e.preventDefault();
          const t = tg.dataset.tag, on = !draft.tags.includes(t);
          draft.tags = on ? draft.tags.concat([t]) : draft.tags.filter(x => x !== t);
          for (const n of notes) if ((n.tags || []).includes(t)) delete draft.notes[n.id];
          return drawList();
        }
        const bk = e.target.closest('[data-bk]');
        if (bk) {
          e.preventDefault();
          const id = bk.dataset.bk, on = !draft.books.includes(id);
          draft.books = on ? draft.books.concat([id]) : draft.books.filter(x => x !== id);
          for (const n of notes) if (n.bookId === id) delete draft.notes[n.id];
          return drawList();
        }
        const a = e.target.closest('[data-act]'); if (!a) return;
        const act = a.dataset.act;
        if (act === 'all') { for (const n of notes) draft.notes[n.id] = 1; drawList(); }
        if (act === 'none') { draft.notes = {}; for (const n of notes) draft.notes[n.id] = 0; draft.tags = []; draft.books = []; drawList(); }
        if (act === 'typed') {
          const t = el.querySelector('#sc-t').value.trim();
          const hit = matchTyped(t, notes);
          if (!hit) return toast('看不出章節或頁碼，可以寫「第 3～5 章」或「p.45-120」');
          for (const n of hit) draft.notes[n.id] = 1;
          draft.text = t; drawList();
          toast(hit.length ? `勾了 ${hit.length} 篇對得上的` : '沒有筆記對得上，筆記的標題或標籤要寫章節才找得到');
        }
        if (act === 'cam') photo(true);
        if (act === 'album') photo(false);
        if (act === 'usedate') { e.preventDefault(); await updateExam(s.id, ex.id, { date: photoDate }); ex.date = photoDate; photoDate = ''; drawAI(); toast('考試日期改好了'); }
        if (act === 'clear') { await setScope(s.id, ex.id, null); close('ok'); }
        if (act === 'save') {
          const n = count();
          if (!n) { await setScope(s.id, ex.id, null); toast('一篇都沒勾，這次考試用整科'); }
          else { await setScope(s.id, ex.id, { notes: draft.notes, tags: draft.tags, books: draft.books, text: draft.text, imageIds: draft.imageIds, photoText: draft.photoText, photoNote: draft.photoNote }); toast(`「${ex.name || '考試'}」範圍存好了，${n} 篇`); }
          close('ok');
        }
      });
      el.addEventListener('change', e => { const c = e.target.closest('[data-sn]'); if (c) { draft.notes[c.dataset.sn] = c.checked ? 1 : 0; el.querySelector('#sc-n').textContent = count() ? `勾了 ${count()} 篇` : '還沒勾，現在是整科'; } });
    } });
  // 沒存：這次拍的照片刪掉；存了但換了照片：舊的照片留給整理空間時刪
  if (!saved || !draft.imageIds.some(i => fresh.includes(i))) for (const i of fresh) await db.delBlob(i);
  else for (const i of fresh) if (!draft.imageIds.includes(i)) await db.delBlob(i);
}

async function editBook(b) {
  if (!b) return;
  await sheet(`<h3>📘 課本</h3>
    <label class="field"><span>書名</span><input class="inp" id="bk-t" value="${esc(b.title)}"></label>
    <div class="row"><label class="field"><span>讀到第幾頁</span><input class="inp" type="number" inputmode="numeric" id="bk-c" value="${b.currentPage || ''}"></label><label class="field"><span>總頁數</span><input class="inp" type="number" inputmode="numeric" id="bk-n" value="${b.totalPages || ''}"></label></div>
    <div class="row end"><button class="btn ghost danger-text" data-act="del">刪除</button><button class="btn ghost" data-close="">取消</button><button class="btn primary" data-act="ok">存</button></div>`,
    { onMount(el, close) {
      el.querySelector('[data-act=ok]').onclick = async () => { await db.update('books', b.id, { title: el.querySelector('#bk-t').value.trim() || b.title, currentPage: +el.querySelector('#bk-c').value || 0, totalPages: +el.querySelector('#bk-n').value || 0 }); close('ok'); };
      el.querySelector('[data-act=del]').onclick = async () => { if (await confirmBox('刪除這本課本？筆記不會刪掉。', { danger: true, ok: '刪除' })) { await db.remove('books', b.id); close('ok'); } };
    } });
}

export async function editMistake(m) {
  if (!m) return;
  await sheet(`<h3>錯題 ${esc(m.no || '')}</h3><p class="q">${esc(m.q)}</p>
    ${m.my ? `<p><small class="muted">你寫的</small><br>${esc(m.my)}</p>` : ''}<p><small class="muted">正確答案</small><br><b>${esc(m.answer)}</b></p>${m.explain ? `<p class="muted">${esc(m.explain)}</p>` : ''}
    <div class="row end"><button class="btn ghost" data-act="notwrong">${m.wrong ? '這題其實沒錯' : '這題是錯的'}</button><button class="btn ghost" data-act="toggle">${m.done ? '還沒學會' : '學會了'}</button><button class="btn primary" data-close="">關閉</button></div>`,
    { onMount(el, close) {
      el.querySelector('[data-act=notwrong]').onclick = async () => { await db.update('mistakes', m.id, { wrong: !m.wrong }); close(); };
      el.querySelector('[data-act=toggle]').onclick = async () => { await db.update('mistakes', m.id, { done: !m.done, streak: m.done ? 0 : 2 }); close(); };
    } });
}

// ================= 筆記 =================
async function note([id], ctx) {
  const n = await db.get('notes', id);
  if (!n) return null;
  const s = n.subjectId ? await db.get('subjects', n.subjectId) : null;
  const cards = (await db.all('cards')).filter(c => c.noteId === id);
  const terms = (await db.all('terms')).filter(t => t.noteId === id);
  const imgs = n.imageIds || [];
  let h = '';
  if (imgs.length) h += `<div class="photos">${imgs.map((im, i) => `<button class="photo" data-photo="${i}"><img data-blob="${esc(im)}" alt="">${n.annotated && n.annotated[im] ? `<img class="ann" data-blob="${esc(im)}.ann" data-opt="1" alt="">` : ''}${imgs.length > 1 ? `<b>${i + 1}</b>` : ''}</button>`).join('')}</div>`;
  h += `<input class="title-inp" id="n-title" value="${esc(n.title || '')}" placeholder="${esc(noteTitle(n))}">
    <div class="meta-row"><button class="chip-btn" data-act="subject">${chip(s)} ▾</button>
    <select class="inp sm" id="n-kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}"${k === n.kind ? ' selected' : ''}>${KIND_ICON[k]} ${l}</option>`).join('')}</select>
    <input class="inp sm" id="n-page" value="${esc(n.page || '')}" placeholder="頁碼">
    <span class="muted small">${esc(fmtWhen(n.createdAt))}</span></div>
    <input class="inp sm" id="n-tags" value="${esc((n.tags || []).join('、'))}" placeholder="標籤（用頓號或逗號分開）">`;
  if (n.status !== 'done' && n.status !== 'manual') {
    const msg = n.status === 'error' ? n.error || '整理失敗' : n.status === 'pending' ? (n.error || (hasKey() ? (online() ? '排隊中，馬上整理' : AI_MSG.offline) : AI_MSG.nokey)) : n.status === 'recording' ? '錄音中' : '整理中' + (n.progress ? '：' + n.progress : '…');
    h += `<div class="banner ${n.status === 'error' ? 'err' : ''}"><div>${statusBadge(n)}<small>${esc(msg)}</small>${n.recNote ? `<small>${esc(n.recNote)}</small>` : ''}</div>${n.status === 'error' || n.status === 'pending' ? '<button class="btn sm" data-act="redo">重新整理</button>' : ''}</div>`;
  }
  if (n.kind === 'exam') {
    const ms = (await db.all('mistakes')).filter(m => m.noteId === id);
    if (ms.length) h += `<section class="card"><h2>題目 <small>點一下改對錯；答錯的會進錯題本</small></h2><div class="list">${ms.map(m => `<label class="li check"><input type="checkbox" data-wrong="${esc(m.id)}"${m.wrong ? ' checked' : ''}><span>${esc(m.no ? m.no + '. ' : '')}${esc(m.q.slice(0, 120))}</span><small>正解：${esc(m.answer.slice(0, 60))}${m.my ? `・你寫：${esc(m.my.slice(0, 20))}` : ''}</small></label>`).join('')}</div></section>`;
  }
  if (n.summary) h += `<section class="card"><h2>摘要</h2><p>${esc(n.summary)}</p></section>`;
  if ((n.points || []).length) h += `<section class="card"><h2>重點</h2><ul class="points">${n.points.map((p, i) => `<li class="p-${esc(p.c)}" data-pt="${i}">${esc(p.t)}</li>`).join('')}</ul><p class="hint">紅＝最重要／常考・黃＝重點・綠＝例子・藍＝定義。點一下換顏色。</p></section>`;
  h += `<section class="card"><h2>我的筆記</h2>
    <div class="hl-bar">${Object.entries(HL).map(([c, l]) => `<button class="hl m-${c}" data-hl="${c}">${l}</button>`).join('')}<span class="muted small">選一段字再按顏色＝螢光筆</span></div>
    <textarea class="inp body" id="n-body" rows="6" placeholder="自己的想法、老師說的補充…">${esc(n.body || '')}</textarea>
    <div class="body-view" id="n-bodyview">${n.body ? renderMarked(n.body) : ''}</div></section>`;
  if (terms.length) h += `<section class="card"><h2>名詞 <small>${terms.length}</small></h2><div class="terms">${terms.map(termRow).join('')}</div></section>`;
  h += `<section class="card"><h2>複習卡 <small>${cards.length} 張</small></h2>${cards.map(c => `<button class="li qa" data-card="${esc(c.id)}"><span>${esc(c.q)}</span><small>${esc(c.a)}</small></button>`).join('')}<button class="btn ghost sm" data-act="addCard">＋ 加一張</button></section>`;
  const raw = (n.segTexts || []).join('\n\n') || n.text || (n.imgTexts || []).join('\n\n') || (n.pageTexts || []).map((t, i) => t ? `--- 第 ${i + 1} 頁 ---\n${t}` : '').filter(Boolean).join('\n\n');
  if ((n.audioIds || []).length) h += `<section class="card"><h2>錄音 <small>${n.audioIds.length} 段</small></h2>${n.audioIds.map((a, i) => `<div class="audio"><span>第 ${i + 1} 段</span><audio controls preload="none" data-audio="${esc(a)}"></audio></div>`).join('')}</section>`;
  if (raw) h += `<details class="card raw"><summary>${n.kind === 'lecture' ? '逐字稿' : n.textLocked ? '原文（檔案裡的字）' : '原文（照片裡的字）'}</summary><pre>${esc(raw)}</pre></details>`;

  const actions = `<button class="icon-btn" data-act="nmenu" aria-label="筆記選單"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg></button>`;
  return {
    title: s ? s.name : '筆記', html: h, actions,
    mountTop(top) { top.querySelector('[data-act=nmenu]').onclick = () => noteMenu(n, ctx); },
    mount(el) {
      const save = debounce(p => db.update('notes', id, p), 500);
      el.querySelector('#n-title').addEventListener('input', e => save({ title: e.target.value.trim(), titleLocked: true }));
      el.querySelector('#n-page').addEventListener('change', e => db.update('notes', id, { page: e.target.value.trim() }));
      el.querySelector('#n-kind').addEventListener('change', e => db.update('notes', id, { kind: e.target.value, kindLocked: true }));
      el.querySelector('#n-tags').addEventListener('change', e => db.update('notes', id, { tags: e.target.value.split(/[、,，#\s]+/).map(x => x.trim()).filter(Boolean).slice(0, 10) }));
      const body = el.querySelector('#n-body'), view = el.querySelector('#n-bodyview');
      const showView = () => { view.innerHTML = body.value ? renderMarked(body.value) : ''; view.hidden = !body.value; };
      body.hidden = !!n.body; showView();
      view.onclick = () => { view.hidden = true; body.hidden = false; body.focus(); };
      body.addEventListener('input', () => save({ body: body.value }));
      body.addEventListener('blur', () => setTimeout(() => { if (document.activeElement && document.activeElement.closest('.hl-bar')) return; db.update('notes', id, { body: body.value }); if (body.value) { body.hidden = true; showView(); } }, 150));
      el.querySelector('.hl-bar').addEventListener('mousedown', e => e.preventDefault());
      el.querySelector('.hl-bar').addEventListener('click', e => {
        const b = e.target.closest('[data-hl]'); if (!b) return;
        if (body.hidden) { view.hidden = true; body.hidden = false; }
        const a = body.selectionStart, z = body.selectionEnd;
        if (a === z) { toast('先選一段字'); body.focus(); return; }
        const sel = body.value.slice(a, z).replace(/\[\[[ygbrp]\|([\s\S]+?)\]\]/g, '$1');
        body.value = body.value.slice(0, a) + `[[${b.dataset.hl}|${sel}]]` + body.value.slice(z);
        db.update('notes', id, { body: body.value });
        body.focus();
      });
      el.addEventListener('click', async e => {
        const ph = e.target.closest('[data-photo]');
        if (ph) return viewPhotos(n, +ph.dataset.photo);
        const pt = e.target.closest('[data-pt]');
        if (pt) { const order = 'rygb'; const pts = n.points.slice(); const i = +pt.dataset.pt; pts[i] = Object.assign({}, pts[i], { c: order[(order.indexOf(pts[i].c) + 1) % 4] }); return db.update('notes', id, { points: pts }); }
        const cd = e.target.closest('[data-card]');
        if (cd) return editCard(await db.get('cards', cd.dataset.card));
        const tc = e.target.closest('[data-term-card]');
        if (tc) { const tm = await db.get('terms', tc.dataset.termCard); await db.put('cards', { subjectId: tm.subjectId, noteId: tm.noteId, q: `${tm.zh}${tm.en ? '（' + tm.en + '）' : ''} 是什麼？`, a: tm.def || '', ease: 2.5, interval: 0, reps: 0, lapses: 0, due: Date.now() }); return toast('加成複習卡了'); }
        const a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'subject') { const to = await pickSubject(); if (to != null) moveNote(n, to); }
        if (a.dataset.act === 'redo') reorganize(n);
        if (a.dataset.act === 'addCard') { const q = await promptBox('題目', '', { multiline: true }); if (!q) return; const ans = await promptBox('答案', '', { multiline: true }); await db.put('cards', { subjectId: n.subjectId, noteId: id, q, a: ans || '', ease: 2.5, interval: 0, reps: 0, lapses: 0, due: Date.now() }); }
      });
      el.addEventListener('change', async e => { const w = e.target.closest('[data-wrong]'); if (w) await db.update('mistakes', w.dataset.wrong, { wrong: w.checked }); });
      $$('audio[data-audio]', el).forEach(async au => { const u = await blobUrl(au.dataset.audio, db.getBlob); if (u) au.src = u; else au.replaceWith(Object.assign(document.createElement('small'), { textContent: '這段錄音不在這支手機' })); });
    },
  };
}

async function reorganize(n) {
  if (!hasKey()) return toast(AI_MSG.nokey);
  if (!online()) return toast(AI_MSG.offline);
  await db.update('notes', n.id, { status: 'pending', tries: 0, error: '', imgTexts: n.status === 'done' ? n.imgTexts : n.imgTexts });
  toast('重新整理中…');
  try { await organize(n.id); toast('整理好了'); } catch (e) { toast(e.message || '整理失敗'); }
  runQueue();
}

async function noteMenu(n, ctx) {
  const v = await choose(noteTitle(n), [
    { v: 'redo', label: '重新用 AI 整理', sub: '摘要、重點、分科目重做一次' },
    ...(n.imageIds || []).length ? [{ v: 'annot', label: '在照片上畫重點' }, { v: 'more', label: '再加照片到這篇' }] : [{ v: 'more', label: '加照片到這篇' }],
    { v: 'share', label: '分享這篇（文字）' }, { v: 'del', label: '刪除這篇' }]);
  if (v === 'redo') reorganize(n);
  if (v === 'annot') { const i = n.imageIds.length > 1 ? await choose('畫哪一張', n.imageIds.map((x, k) => ({ v: String(k), label: `第 ${k + 1} 張` }))) : '0'; if (i != null && i !== '') openAnnotator(n.imageIds[+i]); }
  if (v === 'more') {
    const files = await pickFiles({ accept: 'image/*', multiple: true });
    if (!files.length) return;
    const ids = []; for (const f of files) ids.push(await saveImage(f));
    await db.update('notes', n.id, x => ({ imageIds: (x.imageIds || []).concat(ids), imgTexts: [] }));
    if (await confirmBox('照片加好了。要重新整理這篇嗎？', { ok: '重新整理' })) reorganize(await db.get('notes', n.id));
  }
  if (v === 'share') exportFile(new Blob([noteAsText(n)], { type: 'text/plain' }), `${(n.title || '筆記').slice(0, 30)}.txt`, 'text/plain').catch(e => toast(e.message));
  if (v === 'del' && await confirmBox('刪除這篇筆記？它的複習卡、名詞、錯題也會一起刪掉。', { ok: '刪除', danger: true })) {
    await db.remove('notes', n.id);
    for (const s of ['cards', 'terms', 'mistakes']) { const l = (await db.all(s)).filter(x => x.noteId === n.id); if (l.length) await db.putMany(s, l.map(x => Object.assign({}, x, { deleted: true, updatedAt: Date.now() }))); }
    ctx.back();
  }
}

export async function editCard(c) {
  if (!c) return;
  await sheet(`<h3>複習卡</h3><label class="field"><span>題目</span><textarea class="inp" rows="3" id="cq">${esc(c.q)}</textarea></label><label class="field"><span>答案</span><textarea class="inp" rows="3" id="ca">${esc(c.a)}</textarea></label>
    <p class="hint">${c.reps ? `複習過 ${c.reps} 次，下次 ${esc(fmtDate(c.due))}` : '還沒複習過'}</p>
    <div class="row end"><button class="btn ghost danger-text" data-act="del">刪除</button><button class="btn ghost" data-close="">取消</button><button class="btn primary" data-act="ok">存</button></div>`,
    { onMount(el, close) {
      el.querySelector('[data-act=ok]').onclick = async () => { await db.update('cards', c.id, { q: el.querySelector('#cq').value, a: el.querySelector('#ca').value }); close(); };
      el.querySelector('[data-act=del]').onclick = async () => { await db.remove('cards', c.id); close(); };
    } });
}

async function viewPhotos(n, start) {
  let i = start;
  await sheet(`<div class="viewer"><div class="vw-img"><img id="vw-a" alt=""><img id="vw-b" class="ann" alt=""></div>
    <div class="row center">${n.imageIds.length > 1 ? '<button class="btn ghost" data-a="prev">‹</button>' : ''}<span id="vw-n"></span>${n.imageIds.length > 1 ? '<button class="btn ghost" data-a="next">›</button>' : ''}
    <button class="btn" data-a="annot">✏️ 畫重點</button><button class="btn ghost" data-close="">關閉</button></div></div>`, { wide: true, onMount(el, close) {
    const show = async () => {
      const id = n.imageIds[i];
      el.querySelector('#vw-a').src = (await blobUrl(id, db.getBlob)) || '';
      const b = el.querySelector('#vw-b'); const au = n.annotated && n.annotated[id] ? await blobUrl(id + '.ann', db.getBlob) : null;
      b.hidden = !au; if (au) b.src = au;
      el.querySelector('#vw-n').textContent = n.imageIds.length > 1 ? `${i + 1} / ${n.imageIds.length}` : '';
    };
    show();
    el.addEventListener('click', async e => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'prev') { i = (i + n.imageIds.length - 1) % n.imageIds.length; show(); }
      if (a.dataset.a === 'next') { i = (i + 1) % n.imageIds.length; show(); }
      if (a.dataset.a === 'annot') { close(); openAnnotator(n.imageIds[i]); }
    });
  } });
}

export const VIEWS = Object.assign({ today, subjects, subject, note }, VIEWS2);
