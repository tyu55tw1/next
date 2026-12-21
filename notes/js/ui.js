// 畫面共用的小元件
import * as db from './db.js';
import { esc, fmtWhen, stripMarks, choose, promptBox, toast } from './util.js';
import { ensureSubject } from './ai.js';

export const KIND = { class: '上課筆記', textbook: '課本', handout: '講義', lecture: '上課錄音', exam: '考卷', other: '其他' };
export const KIND_ICON = { class: '✏️', textbook: '📘', handout: '📄', lecture: '🎙️', exam: '📝', other: '🗂️' };

export async function subjectMap() { return new Map((await db.all('subjects')).map(s => [s.id, s])); }
export async function sortedSubjects() { return (await db.all('subjects')).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt - b.createdAt); }

export function chip(s) {
  if (!s) return '<span class="chip muted">未分類</span>';
  return `<span class="chip" style="--c:${esc(s.color)}">${esc(s.name)}</span>`;
}

export function statusBadge(n) {
  if (n.status === 'pending') return `<span class="badge wait">待整理</span>`;
  if (n.status === 'working') return `<span class="badge work">整理中${n.progress ? '・' + esc(n.progress) : '…'}</span>`;
  if (n.status === 'error') return `<span class="badge err">整理失敗</span>`;
  if (n.status === 'recording') return `<span class="badge rec">錄音中</span>`;
  return '';
}

export function noteTitle(n) { return n.title || (n.status === 'pending' || n.status === 'working' ? '還在整理的' + (KIND[n.kind] || '筆記') : '未命名'); }

export function noteRow(n, subj, { showSubject = true } = {}) {
  const img = (n.imageIds || [])[0];
  const snippet = n.summary || stripMarks(n.body || '').slice(0, 80) || (n.text || '').slice(0, 80);
  return `<a class="note-row" data-go="note/${esc(n.id)}" href="#">
    <div class="thumb">${img ? `<img data-blob="${esc(img)}" alt="">` : `<span>${KIND_ICON[n.kind] || '✏️'}</span>`}${(n.imageIds || []).length > 1 ? `<b class="count">${n.imageIds.length}</b>` : ''}</div>
    <div class="nr-body">
      <div class="nr-title">${esc(noteTitle(n))}</div>
      <div class="nr-meta">${showSubject ? chip(subj) : ''}<span>${esc(KIND[n.kind] || '')}</span>${n.page ? `<span>${esc(n.page)}</span>` : ''}<span>${esc(fmtWhen(n.createdAt))}</span>${statusBadge(n)}</div>
      ${snippet ? `<div class="nr-sum">${esc(snippet)}</div>` : ''}
    </div></a>`;
}

/** 選科目（可以新開一科）。回傳 subjectId、'' 表示未分類，null 表示取消 */
export async function pickSubject(title = '放到哪一科', { allowNone = true, allowNew = true } = {}) {
  const list = await sortedSubjects();
  const opts = list.map(s => ({ v: s.id, label: s.name }));
  if (allowNew) opts.push({ v: '__new', label: '＋ 新的科目' });
  if (allowNone) opts.push({ v: '__none', label: '未分類' });
  const v = await choose(title, opts);
  if (v == null || v === '') return null;
  if (v === '__none') return '';
  if (v === '__new') {
    const name = await promptBox('新科目的名稱', '', { placeholder: '例如：解剖學' });
    if (!name || !name.trim()) return null;
    const s = await ensureSubject(name.trim());
    await db.update('subjects', s.id, { auto: false });
    return s.id;
  }
  return v;
}

/** 使用者手動把筆記換科目：記下來，之後 AI 分類會參考 */
export async function moveNote(note, toId) {
  const from = note.aiSubject;
  const to = toId ? await db.get('subjects', toId) : null;
  await db.update('notes', note.id, { subjectId: toId || null, subjectLocked: true });
  for (const s of ['cards', 'terms', 'mistakes']) {
    const list = (await db.all(s)).filter(x => x.noteId === note.id);
    if (list.length) await db.putMany(s, list.map(x => Object.assign({}, x, { subjectId: toId || null, updatedAt: Date.now() })));
  }
  if (from && to && from !== to.name) {
    const c = await db.meta('corrections', []);
    c.push({ title: (note.title || '').slice(0, 30), wrong: from, right: to.name, at: Date.now() });
    await db.setMeta('corrections', c.slice(-40));
  }
  toast(to ? `已移到「${to.name}」` : '已移到未分類');
}

let busyEl = null;
export function busy(msg) {
  if (!busyEl) { busyEl = document.createElement('div'); busyEl.className = 'busy'; document.body.appendChild(busyEl); }
  busyEl.innerHTML = `<div><i class="spin"></i><p>${esc(msg)}</p></div>`;
  busyEl.hidden = false;
  document.body.classList.add('busy');
  return {
    set(m) { const p = busyEl.querySelector('p'); if (p) p.textContent = m; },
    done() { busyEl.hidden = true; document.body.classList.remove('busy'); },
  };
}

export function empty(msg, extra = '') { return `<div class="empty"><p>${esc(msg)}</p>${extra}</div>`; }
