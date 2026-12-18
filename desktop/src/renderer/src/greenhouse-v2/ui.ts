// 设置页里「外观、阅读、提问、使用模式」这几项：只存在这台电脑上（localStorage），改了立刻生效，不碰笔记文件。
import { useSyncExternalStore } from 'react';
import type { GreenhousePreset } from '../../../shared/contracts';
import type { Model, V2Question } from './model';
import { resolvePerfProfile, type PerfSetting } from './perf';

export type Theme = 'dark' | 'light' | 'system';
export type Motion = 'auto' | 'on' | 'off';
export type ReadMode = 'page' | 'side';
export type PackScope = 'today' | 'recent3' | 'all';
export type SendKey = 'ctrl' | 'enter';
export type CustomVocab = { tree: string; item: string; reading: string };
export type UiSettings = {
  theme: Theme; eye: boolean; motion: Motion;
  font: string; fs: number; lh: number; mw: number;
  read: ReadMode; popup: boolean;
  pack: PackScope; send: SendKey; askPrompt: boolean;
  preset: GreenhousePreset; customVocab: CustomVocab;
  perf: PerfSetting;
  celebrate: boolean;
  reviewStyle: 'auto' | 'tree';
  homeMode: 'net' | 'tree' | 'rune';
};

export const FONTS: Record<string, string> = {
  MiSans: '"MiSans", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  思源黑体: '"Source Han Sans SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  思源宋体: '"Source Han Serif SC", "Noto Serif SC", "SimSun", serif',
  霞鹜文楷: '"LXGW WenKai", "KaiTi", serif',
  系统默认: 'system-ui, "Microsoft YaHei", sans-serif'
};

export const DEFAULT_CUSTOM_VOCAB: CustomVocab = { tree: '主题', item: '资料', reading: '笔记' };

export const UI_DEFAULT: UiSettings = {
  theme: 'dark', eye: true, motion: 'auto', font: 'MiSans', fs: 15, lh: 1.9, mw: 40,
  read: 'page', popup: true, pack: 'today', send: 'ctrl', askPrompt: true,
  preset: 'academic', customVocab: { ...DEFAULT_CUSTOM_VOCAB },
  perf: 'auto',
  celebrate: true,
  reviewStyle: 'auto',
  homeMode: 'net'
};
const KEY = 'gh2-ui';

const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const cleanWord = (v: unknown, d: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 12) : d);

export function readUi(): UiSettings {
  let raw: Record<string, unknown> = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, unknown>; } catch { raw = {}; }
  const d = UI_DEFAULT;
  const cv = raw.customVocab && typeof raw.customVocab === 'object' ? raw.customVocab as Record<string, unknown> : {};
  return {
    theme: pick(raw.theme, ['dark', 'light', 'system'] as const, d.theme),
    eye: bool(raw.eye, d.eye),
    motion: pick(raw.motion, ['auto', 'on', 'off'] as const, d.motion),
    font: typeof raw.font === 'string' && raw.font in FONTS ? raw.font : d.font,
    fs: Math.round(num(raw.fs, 13, 20, d.fs)),
    lh: Math.round(num(raw.lh, 1.5, 2.2, d.lh) * 10) / 10,
    mw: Math.round(num(raw.mw, 30, 56, d.mw)),
    read: pick(raw.read, ['page', 'side'] as const, d.read),
    popup: bool(raw.popup, d.popup),
    pack: pick(raw.pack, ['today', 'recent3', 'all'] as const, d.pack),
    send: pick(raw.send, ['ctrl', 'enter'] as const, d.send),
    askPrompt: bool(raw.askPrompt, d.askPrompt),
    preset: pick(raw.preset, ['academic', 'learning', 'custom'] as const, d.preset),
    customVocab: {
      tree: cleanWord(cv.tree, DEFAULT_CUSTOM_VOCAB.tree),
      item: cleanWord(cv.item, DEFAULT_CUSTOM_VOCAB.item),
      reading: cleanWord(cv.reading, DEFAULT_CUSTOM_VOCAB.reading)
    },
    perf: pick(raw.perf, ['auto', 'ultra_low', 'low', 'medium', 'high', 'ultra'] as const, d.perf),
    reviewStyle: pick(raw.reviewStyle, ['auto', 'tree'] as const, d.reviewStyle),
    celebrate: bool(raw.celebrate, d.celebrate),
    homeMode: pick(raw.homeMode, ['net', 'tree', 'rune'] as const, d.homeMode)
  };
}

let current: UiSettings | null = null;
const subs = new Set<() => void>();
export function getUi(): UiSettings { return (current ??= readUi()); }
export function setUi(patch: Partial<UiSettings>): void {
  current = { ...getUi(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* 存不上就只在这次生效 */ }
  for (const f of subs) f();
}
/** 测试用：丢掉内存里的那份，下次从 localStorage 重读 */
export function resetUiCache(): void { current = null; for (const f of subs) f(); }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useUi(): UiSettings { return useSyncExternalStore(subscribe, getUi, getUi); }

export function usePerf() {
  const ui = useUi();
  return { setting: ui.perf, ...resolvePerfProfile(ui.perf) };
}

/** 系统的深浅色 / 减少动态效果：变了也要通知 */
const mq = (q: string) => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(q) : null);
function useMedia(q: string): boolean {
  return useSyncExternalStore(
    f => { const m = mq(q); m?.addEventListener?.('change', f); return () => m?.removeEventListener?.('change', f); },
    () => Boolean(mq(q)?.matches), () => false
  );
}
export function useLight(): boolean {
  const ui = useUi();
  const sysLight = useMedia('(prefers-color-scheme: light)');
  return ui.theme === 'light' || (ui.theme === 'system' && sysLight);
}
/** 动态效果要不要停：「关」一定停；「自动」跟 Windows 的减少动态效果 */
export function useStill(): boolean {
  const ui = useUi();
  const sysReduce = useMedia('(prefers-reduced-motion: reduce)');
  return ui.motion === 'off' || (ui.motion === 'auto' && sysReduce);
}
export function stillNow(): boolean {
  const m = getUi().motion;
  return m === 'off' || (m === 'auto' && Boolean(mq('(prefers-reduced-motion: reduce)')?.matches));
}

/** 写东西的框按哪个键存：Ctrl+Enter（默认）或 Enter（Shift+Enter 换行） */
export function isSaveKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  if (e.key !== 'Enter' || e.nativeEvent?.isComposing) return false;
  if (e.ctrlKey || e.metaKey) return true;
  return getUi().send === 'enter' && !e.shiftKey;
}
export const saveKeyName = () => (getUi().send === 'enter' ? 'Enter' : 'Ctrl+Enter');

export const PACK_SCOPES: [PackScope, string][] = [['today', '今天的'], ['recent3', '最近 3 次精读'], ['all', '全部待问']];

/** 从待问里按设置选出这次默认要打包的问题 */
export function scopeQuestions(m: Model, scope: PackScope): V2Question[] {
  const todo = m.questions.filter(q => q.status === 'todo');
  if (scope === 'all') return todo;
  if (scope === 'today') return todo.filter(q => q.date === m.today);
  const latest = new Map<string, string>();
  for (const q of todo) {
    if (!q.reading) continue;
    const prev = latest.get(q.reading) ?? '';
    if (q.date > prev) latest.set(q.reading, q.date);
  }
  const top3 = new Set([...latest.entries()].sort((a, b) => b[1].localeCompare(a[1])).slice(0, 3).map(x => x[0]));
  return todo.filter(q => top3.has(q.reading));
}
