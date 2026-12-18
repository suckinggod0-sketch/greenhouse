import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createInterface, type Interface as ReadLineInterface } from 'node:readline';

type SpawnFactory = () => ChildProcessWithoutNullStreams;
type ClientOptions = { requestTimeoutMs?: number; readyTimeoutMs?: number; abortTimeoutMs?: number };

type PendingRequest = {
  resolve(value: unknown): void;
  reject(reason: Error): void;
  timer: NodeJS.Timeout;
};

export class BackendError extends Error {
  readonly code: string;

  constructor(value: unknown) {
    const error = value as { code?: unknown; message?: unknown } | null;
    super(typeof error?.message === 'string' ? error.message : 'Backend request failed');
    this.name = 'BackendError';
    this.code = typeof error?.code === 'string' ? error.code : 'INTERNAL_ERROR';
  }
}

export class BackendClient extends EventEmitter {
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private process: ChildProcessWithoutNullStreams | undefined;
  private lines: ReadLineInterface | undefined;
  private ready = false;
  private readyPromise: Promise<void> | undefined;
  private resolveReady: (() => void) | undefined;
  private rejectReady: ((reason: Error) => void) | undefined;
  private readyTimer: NodeJS.Timeout | undefined;
  private shutdownPromise: Promise<void> | undefined;

  constructor(private readonly spawnFactory: SpawnFactory, private readonly options: ClientOptions = {}) {
    super();
  }

  get isRunning(): boolean { return this.process !== undefined; }
  get pendingRequestCount(): number { return this.pending.size; }

  start(): Promise<void> {
    if (this.process) return this.ready ? Promise.resolve() : this.readyPromise!;
    this.ready = false;
    this.shutdownPromise = undefined;
    const child = this.spawnFactory();
    this.process = child;
    this.lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    this.lines.on('line', line => this.handleLine(child, line));
    child.stderr.on('data', chunk => this.emit('stderr', String(chunk)));
    child.stdin.on('error', error => this.handleChildError(child, error));
    child.once('error', error => this.handleChildError(child, error));
    child.once('exit', (code, signal) => this.handleExit(child, code, signal));

    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
      this.readyTimer = setTimeout(() => {
        reject(new Error('Python backend ready timed out'));
        this.clearReadyGate();
      }, this.options.readyTimeoutMs ?? 8_000);
    });
    return this.readyPromise;
  }

  request<T>(method: string, params: object, timeoutMs = this.options.requestTimeoutMs ?? 5_000): Promise<T> {
    const child = this.process;
    if (!child || !this.ready) return Promise.reject(new Error('Python backend is not ready'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Backend request timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`, 'utf8', error => {
        if (error) this.handleChildError(child, error);
      });
    });
  }

  shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    const child = this.process;
    if (!child) return Promise.resolve();
    this.shutdownPromise = (async () => {
      await this.request('app.shutdown', {}, 3_000);
      if (this.process === child) await this.waitForExit(child, 3_000);
    })();
    return this.shutdownPromise;
  }

  abort(): Promise<void> {
    const child = this.process;
    if (!child) {
      this.failAll(new Error('Python backend aborted'));
      return Promise.resolve();
    }
    const waiting = this.waitForExit(child, this.options.abortTimeoutMs ?? 2_000);
    child.kill();
    return waiting;
  }

  kill(): void { this.process?.kill(); }

  private handleLine(child: ChildProcessWithoutNullStreams, line: string): void {
    if (child !== this.process) return;
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(line) as Record<string, unknown>;
    } catch (error) {
      this.emit('protocol-error', error);
      return;
    }
    if (message.event === 'backend.ready') {
      const payload = message.payload as { protocolVersion?: unknown } | undefined;
      if (payload?.protocolVersion !== 1) {
        const error = new Error('Unsupported backend protocol version');
        this.rejectReady?.(error);
        this.clearReadyGate();
        this.emit('protocol-error', error);
        return;
      }
      this.ready = true;
      this.resolveReady?.();
      this.clearReadyGate();
      this.emit('ready', payload);
      return;
    }
    if (typeof message.event === 'string') {
      this.emit(message.event, message.payload);
      return;
    }
    const id = Number(message.id);
    const pending = this.pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(id);
    if (message.ok === true) pending.resolve(message.result);
    else pending.reject(new BackendError(message.error));
  }

  private handleChildError(child: ChildProcessWithoutNullStreams, error: Error): void {
    if (child !== this.process) return;
    if (!this.ready) this.rejectReady?.(new Error(`Python backend failed before ready: ${error.message}`));
    this.detachChild(child, error);
    this.emit('exit', error);
  }

  private handleExit(child: ChildProcessWithoutNullStreams, code: number | null, signal: NodeJS.Signals | null): void {
    if (child !== this.process) return;
    const detail = code ?? signal ?? 'unknown';
    const error = new Error(this.ready
      ? `Python backend exited: ${detail}`
      : `Python backend exited before ready: ${detail}`);
    if (!this.ready) this.rejectReady?.(error);
    this.detachChild(child, error);
    this.emit('exit', error);
  }

  private detachChild(child: ChildProcessWithoutNullStreams, error = new Error('Python backend stopped')): void {
    if (this.process !== child) return;
    this.lines?.close();
    this.lines = undefined;
    this.process = undefined;
    this.ready = false;
    this.readyPromise = undefined;
    this.clearReadyGate();
    this.failAll(error);
  }

  private clearReadyGate(): void {
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.readyTimer = undefined;
    this.resolveReady = undefined;
    this.rejectReady = undefined;
  }

  private failAll(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  private waitForExit(child: ChildProcessWithoutNullStreams, timeoutMs: number): Promise<void> {
    if (this.process !== child) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const onExit = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => {
        child.removeListener('exit', onExit);
        reject(new Error('Python backend exit timed out; replacement spawn is blocked'));
      }, timeoutMs);
      child.once('exit', onExit);
    });
  }
}
