// 温室 v2 的文件监听：fs.watch 盯住温室笔记文件夹（含子文件夹），有变化等 300ms 收拢成一次通知。
// 代替原来界面每 3 秒问一次后端「文件戳变没变」。写文件时的临时文件（.~xxx.tmp）不算。
// 盯不上（温室笔记文件夹还不存在、被删了、网络盘断了）就隔一会儿再试；重新盯上时通知界面查一次。
type Watcher = { close(): void; on(event: 'error', listener: (error: Error) => void): unknown };
type WatchFn = (path: string, options: { recursive: boolean }, listener: (type: string, name: string | Buffer | null) => void) => Watcher;

const IGNORE = /(^|[\\/])\.~|\.tmp$|(^|[\\/])(打包|导入-主标)[\\/]|(^|[\\/])提示词[\\/]历史[\\/]/i;

export class GreenhouseWatcher {
  private watcher: Watcher | null = null;
  private root = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  /** 想盯的文件夹（盯不上时也记着，好重试） */
  private wanted = '';

  constructor(
    private readonly watch: WatchFn,
    private readonly notify: () => void,
    private readonly report: (error: unknown) => void = () => undefined,
    private readonly delayMs = 300,
    private readonly retryMs = 10_000
  ) {}

  /** 开始盯这个文件夹；已经在盯同一个就什么都不做 */
  start(root: string): void {
    if (this.watcher && this.root === root) return;
    this.stop();
    this.wanted = root;
    this.attach(false);
  }

  private attach(again: boolean): void {
    const root = this.wanted;
    if (!root) return;
    try {
      const watcher = this.watch(root, { recursive: true }, (_type, name) => {
        if (name && IGNORE.test(String(name))) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.notify(), this.delayMs);
      });
      watcher.on('error', error => { this.report(error); this.lose(); });
      this.watcher = watcher;
      this.root = root;
      // 重新盯上了：中间这段时间文件可能变过，让界面马上查一次
      if (again) this.notify();
    } catch (error) {
      if (!again) this.report(error);
      this.schedule();
    }
  }

  /** 盯着的时候出错了：关掉，过一会儿再盯 */
  private lose(): void {
    clearTimeout(this.timer);
    this.watcher?.close();
    this.watcher = null;
    this.root = '';
    this.schedule();
  }

  private schedule(): void {
    clearTimeout(this.retry);
    if (!this.wanted) return;
    this.retry = setTimeout(() => { this.retry = undefined; if (!this.watcher) this.attach(true); }, this.retryMs);
  }

  get active(): boolean { return this.watcher !== null; }

  stop(): void {
    clearTimeout(this.timer);
    clearTimeout(this.retry);
    this.retry = undefined;
    this.watcher?.close();
    this.watcher = null;
    this.root = '';
    this.wanted = '';
  }
}
