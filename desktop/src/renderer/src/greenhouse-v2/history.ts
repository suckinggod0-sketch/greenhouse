// 后退 / 前进：换页、打开论文、进白板、进问题页各算一步；在同一篇论文里换一次精读不算新的一步。
import type { View } from './store';

export type Sheet = { paper: string; reading: string | null };
export type Place = { view: View; sheet: Sheet | null };
export type History = { stack: Place[]; at: number };

const LIMIT = 100;

const sameView = (a: View, b: View) => a.name === b.name && (a.tree ?? '') === (b.tree ?? '') && a.note === b.note;
const sameSheet = (a: Sheet | null, b: Sheet | null) => (!a && !b) || (Boolean(a && b) && a!.paper === b!.paper && a!.reading === b!.reading);
export const samePlace = (a: Place, b: Place) => sameView(a.view, b.view) && sameSheet(a.sheet, b.sheet);

export const startHistory = (view: View): History => ({ stack: [{ view, sheet: null }], at: 0 });
export const here = (h: History): Place => h.stack[h.at];
export const canBack = (h: History) => h.at > 0;
export const canForward = (h: History) => h.at < h.stack.length - 1;

/** 走到新的地方：丢掉“前进”那一段，记一步 */
export function push(h: History, place: Place): History {
  if (samePlace(here(h), place)) return h;
  const stack = [...h.stack.slice(0, h.at + 1), place];
  const drop = Math.max(0, stack.length - LIMIT);
  return { stack: stack.slice(drop), at: stack.length - 1 - drop };
}

/** 原地改（换一次精读）：不多记一步 */
export function replace(h: History, place: Place): History {
  if (samePlace(here(h), place)) return h;
  const stack = [...h.stack];
  stack[h.at] = place;
  return { stack, at: h.at };
}

export const back = (h: History): History => (canBack(h) ? { ...h, at: h.at - 1 } : h);
export const forward = (h: History): History => (canForward(h) ? { ...h, at: h.at + 1 } : h);

/** 关掉论文：回到打开它之前的位置（最近一个没开论文的地方）；前进还能再把它打开 */
export function closeSheet(h: History): History {
  if (!here(h).sheet) return h;
  for (let i = h.at - 1; i >= 0; i--) if (!h.stack[i].sheet) return { ...h, at: i };
  // 一打开就是论文（没有之前的位置）：原地关掉
  return replace(h, { view: here(h).view, sheet: null });
}
