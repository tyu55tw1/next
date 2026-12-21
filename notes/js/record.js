// 上課錄音：每 5 分鐘存成一段（App 當掉也只少最後一段），結束後交給 Gemini 轉文字、整理、分科。
// 錄音時 App 和螢幕要一直開著（iPhone 和 Android 都一樣）。
import * as db from './db.js';
import { esc, sheet, toast, confirmBox } from './util.js';
import { keepScreen, persist } from './platform.js';
import { runQueue } from './ai.js';

const SEG_MS = 5 * 60 * 1000;

function pickMime() {
  const list = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
  if (!window.MediaRecorder) return null;
  for (const m of list) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}

export function recordingSupported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }

/** App 打開時：上次錄到一半被關掉的，把已經存的段落交去整理 */
export async function recoverRecordings() {
  const me = db.deviceId();   // 1.2：別台正在錄的（同步過來的）不要動
  const list = (await db.all('notes')).filter(n => n.status === 'recording' && (!n.dev || n.dev === me) && Date.now() - (n.updatedAt || 0) > 60000);
  for (const n of list) await db.update('notes', n.id, { status: (n.audioIds || []).length ? 'pending' : 'error', error: (n.audioIds || []).length ? '' : '錄音沒有存到', recNote: '錄音中途被關掉，已保存前面錄好的部分' });
  if (list.length) runQueue();
}

export async function openRecorder(subjects) {
  if (!recordingSupported()) { toast('這個瀏覽器不能錄音'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
  catch (e) { toast('沒有麥克風權限，到手機設定打開讀書筆記的麥克風'); return; }
  persist();
  const mime = pickMime();
  let note = null, rec = null, chunks = [], segStart = 0, total = 0, startedAt = 0, paused = false, timer = null, segTimer = null, stopping = false;
  let ac, an, raf, stopFn = null;

  const html = `<h3>上課錄音</h3>
    <label class="field"><span>科目</span><select class="inp" id="rec-subj"><option value="">自動判斷</option>${subjects.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>
    <div class="rec-time" id="rec-time">00:00</div>
    <div class="rec-meter"><i id="rec-level"></i></div>
    <p class="hint" id="rec-hint">錄音時請讓螢幕亮著、不要切到別的 App，鎖螢幕會停止錄音。每 5 分鐘會自動存一段。</p>
    <div class="row center">
      <button class="btn primary big" id="rec-start">開始錄音</button>
      <button class="btn ghost big" id="rec-pause" hidden>暫停</button>
      <button class="btn danger big" id="rec-stop" hidden>結束並整理</button>
    </div>`;

  await sheet(html, { onMount(el, close) {
    const $t = el.querySelector('#rec-time'), $lv = el.querySelector('#rec-level');
    const fmt = ms => { const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600); return (h ? h + ':' : '') + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
    const tick = () => { $t.textContent = fmt(total + (paused || !startedAt ? 0 : Date.now() - startedAt)); };
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ac = new AC(); an = ac.createAnalyser(); an.fftSize = 512;
      ac.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const loop = () => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); $lv.style.width = Math.min(100, m * 1.4) + '%'; raf = requestAnimationFrame(loop); };
      loop();
    } catch (e) { }

    const newRecorder = () => {
      chunks = [];
      rec = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48000 }) : new MediaRecorder(stream);
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.start(10000);
      segStart = Date.now();
    };
    // 存一段：停掉這個 recorder，把資料存進手機，再開新的一段
    const saveSegment = (restart) => new Promise(resolve => {
      if (!rec || rec.state === 'inactive') { resolve(); return; }
      rec.onstop = async () => {
        const type = (rec.mimeType || mime || 'audio/webm');
        const blob = new Blob(chunks, { type });
        if (blob.size > 2000) {
          const id = db.uid('a');
          await db.putBlob(id, blob, { dur: Date.now() - segStart });
          note = await db.update('notes', note.id, n => ({ audioIds: (n.audioIds || []).concat(id) }));
        }
        if (restart) newRecorder();
        resolve();
      };
      rec.stop();
    });
    const segLoop = () => { clearTimeout(segTimer); segTimer = setTimeout(async () => { if (!paused && !stopping) { await saveSegment(true); } segLoop(); }, SEG_MS); };

    el.querySelector('#rec-start').onclick = async () => {
      const sid = el.querySelector('#rec-subj').value || null;
      note = await db.put('notes', { subjectId: sid, subjectLocked: !!sid, kind: 'lecture', status: 'recording', title: '上課錄音 ' + new Date().toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), titleLocked: false, audioIds: [], tags: [], points: [], body: '' });
      newRecorder();
      startedAt = Date.now();
      timer = setInterval(() => { tick(); if (note) db.update('notes', note.id, {}); }, 1000);
      segLoop();
      keepScreen(true);
      el.querySelector('#rec-start').hidden = true;
      el.querySelector('#rec-pause').hidden = false;
      el.querySelector('#rec-stop').hidden = false;
      el.querySelector('#rec-subj').disabled = true;
    };
    el.querySelector('#rec-pause').onclick = e => {
      if (!rec) return;
      if (!paused) { rec.pause(); total += Date.now() - startedAt; paused = true; e.target.textContent = '繼續'; }
      else { rec.resume(); startedAt = Date.now(); paused = false; e.target.textContent = '暫停'; }
    };
    stopFn = async () => {
      stopping = true;
      clearTimeout(segTimer);
      await saveSegment(false);
      finish();
      if (note && (note.audioIds || []).length) {
        await db.update('notes', note.id, { status: 'pending' });
        toast('錄音存好了，會自動轉文字和整理');
        runQueue();
      } else if (note) { await db.update('notes', note.id, { status: 'error', error: '沒有錄到聲音' }); }
    };
    el.querySelector('#rec-stop').onclick = async () => {
      if (stopping) return;
      el.querySelector('#rec-stop').disabled = true;
      el.querySelector('#rec-stop').textContent = '存檔中…';
      await stopFn();
      close('done');
    };
    // 錄到一半把視窗關掉 → 問要不要結束
    el.closest('.sheet-wrap').addEventListener('click', async e => {
      if (e.target !== el.closest('.sheet-wrap') || !rec || stopping) return;
      e.stopImmediatePropagation();
      if (await confirmBox('要結束錄音嗎？錄好的部分會保存並整理。', { ok: '結束並整理' })) el.querySelector('#rec-stop').click();
    }, true);
  } });

  function finish() {
    clearInterval(timer); clearTimeout(segTimer);
    cancelAnimationFrame(raf);
    try { ac && ac.close(); } catch (e) { }
    stream.getTracks().forEach(t => t.stop());
    keepScreen(false);
  }
  // 視窗被關掉（例如按返回鍵）：錄到一半就直接存檔整理；還沒開始就單純關掉麥克風
  if (!stopping) {
    if (rec && rec.state !== 'inactive' && stopFn) await stopFn();
    else finish();
  }
}
