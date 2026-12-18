import type { Model, PaperStatus } from './model';

export function localDay(d = new Date()) {
  return [d.getFullYear(), d.getMonth()+1, d.getDate()].map(n => String(n).padStart(2,'0')).join('-');
}

// 仅存本机本日的首次状态。撤销、降级、重复切换由当前状态与起点比较，不累加点击数。
type Baseline = Map<string, PaperStatus | null>;
const key = (root: string) => 'gh2-reading-day:' + root;
const session = new Map<string, string>();
function baseline(root: string, date: string): Baseline {
  try {
    const raw = session.get(root) ?? localStorage.getItem(key(root));
    const data = raw && JSON.parse(raw);
    if (data?.date === date && Array.isArray(data.entries)) return new Map(data.entries);
  } catch { /* 无效旧记录 */ }
  return new Map();
}

export function recordSavedReading(before: Model, after: Model, day: string) {
  if (before.root !== after.root || before.papers === after.papers) return;
  const old = new Map(before.papers.map(p => [p.id, p.status || null]));
  const initial = baseline(after.root, day);
  let changed = false;
  for (const p of after.papers) {
    if (old.has(p.id) && old.get(p.id) !== (p.status || null) && !initial.has(p.id)) {
      initial.set(p.id, old.get(p.id) ?? null);
      changed = true;
    }
  }
  const live = new Set(after.papers.map(p => p.id));
  for (const id of initial.keys()) {
    if (!live.has(id)) { initial.delete(id); changed = true; }
  }
  if (!changed) return;
  const data = JSON.stringify({ date: day, entries: [...initial] });
  try { localStorage.setItem(key(after.root), data); session.delete(after.root); }
  catch { session.set(after.root, data); }
}

export function readingReport(model: Model, day = localDay()) {
  const initial = baseline(model.root, day);
  const deep = (s?: PaperStatus | null) => s === 'deep' || s === 'verified';
  let completed = 0, checked = 0;
  const papers: string[] = [];
  for (const p of model.papers) {
    if (!initial.has(p.id) || !deep(p.status || null)) continue;
    const was = initial.get(p.id);
    if (!deep(was)) completed++;
    if (p.status === 'verified' && was !== 'verified') checked++;
    if (!deep(was) || (p.status === 'verified' && was !== 'verified')) papers.push(p.title);
  }
  const questions = model.questions.filter(q => q.date === day).length;
  return { day, completed, checked, questions, papers };
}
