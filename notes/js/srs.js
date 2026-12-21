// 複習卡排程（照遺忘時間排）＋考試倒數：考試前會把那一科排多一點
import * as db from './db.js';
import { DAY, endOfDay, startOfDay, daysUntil } from './util.js';

export function examDays(subject) {
  if (!subject || !subject.exam || !subject.exam.date) return null;
  const d = daysUntil(subject.exam.date);
  return d != null && d >= 0 ? d : null;
}

/** 今天要複習的卡：到期的＋考前 3 天內那科還沒在今天複習過的（考前衝刺） */
export async function todayQueue(subjectId) {
  const subjects = new Map((await db.all('subjects')).map(s => [s.id, s]));
  const cards = (await db.all('cards')).filter(c => !c.suspended && (!subjectId || c.subjectId === subjectId));
  const end = endOfDay(), today = startOfDay();
  const due = [], rush = [];
  for (const c of cards) {
    if ((c.due || 0) <= end) { due.push(c); continue; }
    const d = examDays(subjects.get(c.subjectId));
    if (d != null && d <= 3 && (c.lastAt || 0) < today) rush.push(c);
  }
  due.sort((a, b) => (a.due || 0) - (b.due || 0));
  // 考試越近的科目越前面
  const pri = c => { const d = examDays(subjects.get(c.subjectId)); return d == null ? 999 : d; };
  rush.sort((a, b) => pri(a) - pri(b) || (a.ease || 2.5) - (b.ease || 2.5));
  return { due, rush: rush.slice(0, 80) };
}

/** grade：0 忘了、1 有點難、2 記得、3 很簡單 */
export async function grade(card, g) {
  const s = await db.get('subjects', card.subjectId);
  const now = Date.now();
  let { ease = 2.5, interval = 0, reps = 0, lapses = 0 } = card;
  let dueMs;
  if (g === 0) { reps = 0; lapses++; ease = Math.max(1.3, ease - 0.2); interval = 0; dueMs = now + 10 * 60 * 1000; }
  else {
    if (g === 1) { interval = Math.max(1, Math.round((interval || 1) * 1.2)); ease = Math.max(1.3, ease - 0.15); }
    else {
      interval = reps === 0 ? 1 : reps === 1 ? 3 : Math.round(interval * ease);
      if (g === 3) { interval = Math.round(interval * 1.3) + 1; ease = Math.min(3.2, ease + 0.15); }
    }
    reps++;
    // 考試前：間隔不超過離考試天數的一半，最後一週天天看
    const d = examDays(s);
    if (d != null && d <= 30) interval = Math.min(interval, d <= 7 ? 1 : Math.max(1, Math.floor(d / 2)));
    interval = Math.min(interval, 365);
    dueMs = startOfDay(now + interval * DAY) + 4 * 3600 * 1000;
  }
  await db.put('cards', Object.assign({}, card, { ease, interval, reps, lapses, due: dueMs, lastAt: now }));
  await db.put('logs', { id: db.uid('l'), cardId: card.id, subjectId: card.subjectId, ok: g >= 2, g, at: now });
}

export async function widgetData() {
  const cards = await db.all('cards');
  const due = cards.filter(c => !c.suspended).map(c => c.due || 0).sort((a, b) => a - b).slice(0, 3000);
  const exams = (await db.all('subjects')).filter(s => s.exam && s.exam.date).map(s => ({ name: s.name + (s.exam.label ? ' ' + s.exam.label : ''), date: s.exam.date }));
  return { due, exams };
}
