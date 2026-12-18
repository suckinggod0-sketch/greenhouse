// 温室 v2 的状态：一整份 Model + 撤销 / 重做栈。每次改动按差异写回文件；文件在外面被改了（WorkBuddy、Obsidian）就重读。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { GreenhouseConfig, GreenhouseConfigUpdate } from '../../../shared/contracts';
import { applyModelPatch, changedModelSlices, cloneModel, fromSnapshot, modelPatch, reconcile, type Model, type ModelPatch } from './model';
import { localDay, recordSavedReading } from './readingReport';
import { persistDiff, type QuestionSync, type V2Source } from './source';

export type View = { name: 'home' | 'lib' | 'compare' | 'ask' | 'notes' | 'inbox' | 'settings' | 'board'; tree?: string; note?: string };
/** 提示条上的一个按钮（比如「打开所在文件夹」） */
export type ToastAction = { label: string; run(): void };
export type InboxItem = { file: string; title: string; sections: number; md: string; by: string; year: number | null; excerpt: string };

export type Store = {
  model: Model;
  source: V2Source;
  config: GreenhouseConfig | null;
  reload(quiet?: boolean): Promise<void>;
  updateConfig(patch: GreenhouseConfigUpdate): Promise<GreenhouseConfig | null>;
  commit(mutate: (draft: Model) => void, options?: { record?: boolean }): boolean;
  savedModel(): Promise<Model | null>;
  undo(): void;
  redo(): void;
  toast(text: string, action?: ToastAction): void;
  view: View;
  go(view: View): void;
  openPaper(paperId: string, readingId?: string | null): void;
  inbox: InboxItem[];
  setInbox(update: (items: InboxItem[]) => InboxItem[]): void;
  /** 问题页里勾选要打包的 */
  askSel: Set<string>;
  setAskSel(update: (sel: Set<string>) => Set<string>): void;
};

// 「在问题页打开」：先记下要看哪一条，问题页一打开就展开它所在的论文、滚过去闪一下
let focusRequest: string | null = null;
export function focusQuestion(id: string): void { focusRequest = id; }
export function takeQuestionFocus(): string | null { const id = focusRequest; focusRequest = null; return id; }

export const StoreContext = createContext<Store | null>(null);
export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('温室 v2 的数据还没准备好');
  return store;
}

const POLL_MS = 3000;
const FALLBACK_MS = 30_000;

export function useModelState(source: V2Source, toast: (text: string) => void) {
  const [model, setModel] = useState<Model | null>(null);
  const [error, setError] = useState('');
  const current = useRef<Model | null>(null);
  const undoStack = useRef<ModelPatch[]>([]);
  const redoStack = useRef<ModelPatch[]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  const failures = useRef(0);
  const savedModel = useCallback(async () => {
    const start = failures.current;
    while (pending.current > 0) await queue.current;
    return start === failures.current ? current.current : null;
  }, []);
  const stamp = useRef('');
  // 读进来那一刻 待问 / 已答 的指纹：存问题时带上，外面改过就由后端先合并再写
  const qsync = useRef<QuestionSync>({});

  const apply = useCallback((next: Model) => { current.current = next; setModel(next); }, []);

  const load = useCallback(async (quiet = false) => {
    try {
      const snapshot = await source.greenhouseV2Load();
      stamp.current = snapshot.stamp;
      qsync.current = { base: snapshot.questionsStamp };
      const fresh = fromSnapshot(snapshot);
      const prev = current.current;
      // 外面改了文件：只换掉变了的那几条（没变的沿用原对象，界面只重算这几条）；内容其实没变就什么都不动
      const next = quiet && prev ? reconcile(prev, fresh) : fresh;
      setError('');
      if (next === prev) return;
      if (quiet && prev) {
        // 外部只改了部分切片（例如 AI 回填了 待问.md），保留其他切片（如白板排版）的撤销栈
        const changed = changedModelSlices(prev, next);
        undoStack.current = undoStack.current.filter(p => !p.slices.some(s => changed.has(s)));
        redoStack.current = redoStack.current.filter(p => !p.slices.some(s => changed.has(s)));
      } else {
        undoStack.current = [];
        redoStack.current = [];
      }
      apply(next);
      if (quiet) toast('文件在外面改过了，已经更新');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [source, apply, toast]);

  useEffect(() => { void load(); }, [load]);

  const save = useCallback((before: Model, after: Model) => {
    const day = localDay();
    pending.current += 1;
    queue.current = queue.current.then(async () => {
      try {
        const next = await persistDiff(source, before, after, qsync.current);
        if (next) stamp.current = next;
        recordSavedReading(before, after, day);
        const merged = qsync.current.merged;
        if (merged) {
          // 问题文件在外面被改过（比如助手写了答案）：后端已经合并好写下去了，这边换成合并后的，不算一步撤销
          qsync.current.merged = undefined;
          const now = current.current;
          if (now) apply({ ...now, questions: merged });
          toast('问题文件在外面改过，已经和你这边的改动合并好了');
        }
      } catch (err) {
        failures.current++;
        toast(`没存上：${err instanceof Error ? err.message : String(err)}。已经从文件重新读取`);
        await load();
      } finally {
        pending.current -= 1;
      }
    });
  }, [source, toast, load]);

  // 文件监听：主进程 fs.watch 说有文件变了，才比一次修改戳（自己刚写的不算）；
  // 没有监听（浏览器预览）就每 3 秒比一次。有监听时另留一个 30 秒的兜底，防止监听中途失效。
  useEffect(() => {
    let checking = false;
    const check = () => {
      if (checking || pending.current > 0 || !current.current) return;
      checking = true;
      void source.greenhouseV2Stamp().then(result => {
        if (pending.current > 0 || !stamp.current || result.stamp === stamp.current) return;
        void load(true);
      }).catch(() => undefined).finally(() => { checking = false; });
    };
    const unsubscribe = source.onGreenhouseV2Changed?.(check);
    const timer = setInterval(check, unsubscribe ? FALLBACK_MS : POLL_MS);
    return () => { clearInterval(timer); unsubscribe?.(); };
  }, [source, load]);

  const commit = useCallback((mutate: (draft: Model) => void, options: { record?: boolean } = {}) => {
    const before = current.current;
    if (!before) return false;
    const next = cloneModel(before);
    mutate(next);
    const patch = modelPatch(before, next);
    if (!patch) return false;
    if (options.record !== false) {
      undoStack.current.push(patch);
      if (undoStack.current.length > 100) undoStack.current.shift();
      redoStack.current = [];
    }
    apply(next);
    save(before, next);
    return true;
  }, [apply, save]);

  const undo = useCallback(() => {
    const now = current.current;
    const patch = undoStack.current.pop();
    if (!now || !patch) { toast('没有可以撤销的了'); return; }
    const previous = applyModelPatch(now, patch, 'undo');
    redoStack.current.push(patch);
    apply(previous);
    save(now, previous);
    toast('撤销了一步');
  }, [apply, save, toast]);

  const redo = useCallback(() => {
    const now = current.current;
    const patch = redoStack.current.pop();
    if (!now || !patch) { toast('没有可以重做的了'); return; }
    const next = applyModelPatch(now, patch, 'redo');
    undoStack.current.push(patch);
    apply(next);
    save(now, next);
    toast('重做了一步');
  }, [apply, save, toast]);

  return useMemo(() => ({ model, error, commit, savedModel, undo, redo, reload: load }), [model, error, commit, savedModel, undo, redo, load]);
}
