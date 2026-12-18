import { afterEach, expect, test, vi } from 'vitest';
import { GreenhouseWatcher } from '../src/main/greenhouse-watch';

afterEach(() => { vi.useRealTimers(); });

function fakeFs() {
  let exists = false;
  let listener: ((type: string, name: string | null) => void) | null = null;
  let onError: ((error: Error) => void) | null = null;
  const watch = vi.fn((_path: string, _options: { recursive: boolean }, cb: (type: string, name: string | null) => void) => {
    if (!exists) throw new Error('ENOENT');
    listener = cb;
    return { close: vi.fn(), on: (_e: 'error', fn: (error: Error) => void) => { onError = fn; } };
  });
  return {
    watch, create: () => { exists = true; }, remove: () => { exists = false; },
    fire: (name: string) => listener?.('change', name), fail: () => onError?.(new Error('gone'))
  };
}

test('a missing 温室笔记 folder is retried on a timer; once it appears the app is told to check', () => {
  vi.useFakeTimers();
  const fs = fakeFs();
  const notify = vi.fn();
  const report = vi.fn();
  const w = new GreenhouseWatcher(fs.watch, notify, report, 300, 10_000);
  w.start('D:/温室笔记');
  expect(w.active).toBe(false);
  expect(report).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(10_000);
  expect(fs.watch).toHaveBeenCalledTimes(2);
  expect(report).toHaveBeenCalledTimes(1); // 重试失败不再刷日志
  fs.create();
  vi.advanceTimersByTime(10_000);
  expect(w.active).toBe(true);
  expect(notify).toHaveBeenCalledTimes(1);

  // 变化收拢：300ms 内的几次只通知一次；临时文件与 打包/、提示词/历史/、导入-主标/ 不算
  fs.fire('论文/a.md'); fs.fire('论文/b.md'); fs.fire('论文/.~a.md.tmp');
  vi.advanceTimersByTime(300);
  expect(notify).toHaveBeenCalledTimes(2);

  fs.fire('打包/打包_2026-12-16_1条.md');
  fs.fire('提示词/历史/精读_1.md');
  fs.fire('导入-主标/note.md');
  vi.advanceTimersByTime(300);
  expect(notify).toHaveBeenCalledTimes(2);

  fs.fire('问题/待问.md');
  vi.advanceTimersByTime(300);
  expect(notify).toHaveBeenCalledTimes(3);

  // 盯着的时候出错（文件夹被删）：关掉，过一会儿再盯
  fs.remove(); fs.fail();
  expect(w.active).toBe(false);
  fs.create();
  vi.advanceTimersByTime(10_000);
  expect(w.active).toBe(true);

  // stop 之后不再重试
  w.stop(); fs.remove();
  const calls = fs.watch.mock.calls.length;
  vi.advanceTimersByTime(60_000);
  expect(fs.watch.mock.calls.length).toBe(calls);
});
