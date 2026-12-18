import { RecoveryController } from './recovery';

export type QuitReason = 'window' | 'system';

type AppLike = {
  requestSingleInstanceLock(): boolean;
  setAppUserModelId(value: string): void;
  on(event: string, listener: (...args: any[]) => void): unknown;
  whenReady(): Promise<void>;
  quit(): void;
};
type BackendLike = {
  start(): Promise<void>;
  request(method: string, params: object): Promise<unknown>;
  shutdown(): Promise<void>;
  abort(): Promise<void>;
  kill(): void;
  on(event: string, listener: (...args: any[]) => void): unknown;
  removeListener(event: string, listener: (...args: any[]) => void): unknown;
};
type WindowsLike = {
  create(): Promise<void> | void;
  destroy(): void;
  showMainWindow(): void;
  onMainClose(listener: (event: { preventDefault(): void }) => void): () => void;
  broadcast(channel: string, value: unknown): void;
};
type IpcLike = {
  register(): void;
  dispose(): void;
  disableMutations(): void;
  enableMutations(): void;
  setManualRetry(retry: () => Promise<void>): void;
};

export type DesktopDependencies = {
  app: AppLike;
  backend: BackendLike;
  windows: WindowsLike;
  ipc: IpcLike;
  prepareBackend(): Promise<void>;
  notifyStartupRetry(error: Error): void;
  showStartupFatal(error: Error): void;
  logError(error: unknown, context: string): void;
  shutdownTimeoutMs?: number;
};

export class DesktopLifecycle {
  private started = false;
  private quitting = false;
  private restarting = false;
  private quitPromise: Promise<void> | undefined;
  private abortPromise: Promise<void> | undefined;
  private stopMainClose: (() => void) | undefined;
  private readonly recovery: RecoveryController;

  private readonly onBackendExit = (error: Error) => {
    if (!this.quitting && !this.restarting) void this.recovery.backendExited(error);
  };

  constructor(private readonly deps: DesktopDependencies) {
    this.recovery = new RecoveryController({
      restartBackend: () => this.restartBackend(),
      broadcast: status => this.deps.windows.broadcast('event:backend-status', status),
      disableMutations: () => this.deps.ipc.disableMutations(),
      enableMutations: () => this.deps.ipc.enableMutations(),
      logError: error => this.deps.logError(error, 'backend recovery')
    });
    this.deps.ipc.setManualRetry(() => this.recovery.manualRetry());
  }

  get isQuitting(): boolean { return this.quitting; }

  async start(): Promise<void> {
    if (this.started) return;
    await this.deps.backend.start();
    this.deps.ipc.register();
    await this.deps.windows.create();
    this.stopMainClose = this.deps.windows.onMainClose(event => {
      if (this.quitting) return;
      event.preventDefault();
      void this.quit('window');
    });
    this.attachBackendEvents();
    this.started = true;
    this.recovery.backendReady();
  }

  showMainWindow(): void { this.deps.windows.showMainWindow(); }

  quit(reason: QuitReason): Promise<void> {
    if (this.quitPromise) return this.quitPromise;
    this.quitting = true;
    this.quitPromise = this.performQuit(reason).finally(() => {
      if (!this.quitting) this.quitPromise = undefined;
    });
    return this.quitPromise;
  }

  abortStartup(): Promise<void> {
    if (this.abortPromise) return this.abortPromise;
    this.abortPromise = (async () => {
      this.deps.ipc.disableMutations();
      this.detachBackendEvents();
      this.stopMainClose?.();
      this.stopMainClose = undefined;
      this.deps.ipc.dispose();
      await this.deps.backend.abort();
      this.deps.windows.destroy();
      this.started = false;
    })();
    return this.abortPromise;
  }

  private async restartBackend(): Promise<void> {
    this.restarting = true;
    try {
      await this.deps.backend.abort();
      await this.deps.backend.start();
      this.recovery.backendReady();
    } finally {
      this.restarting = false;
    }
  }

  private async performQuit(reason: QuitReason): Promise<void> {
    this.deps.ipc.disableMutations();
    this.detachBackendEvents();
    try {
      await withTimeout(this.deps.backend.shutdown(), this.deps.shutdownTimeoutMs ?? 3_000);
    } catch (error) {
      this.deps.logError(error, `backend shutdown (${reason})`);
      try {
        await this.deps.backend.abort();
      } catch (terminationError) {
        this.deps.logError(terminationError, `backend termination unconfirmed (${reason})`);
      }
    }
    this.stopMainClose?.();
    this.deps.ipc.dispose();
    this.deps.windows.destroy();
    this.deps.app.quit();
  }

  private attachBackendEvents(): void {
    this.deps.backend.on('exit', this.onBackendExit);
  }
  private detachBackendEvents(): void {
    this.deps.backend.removeListener('exit', this.onBackendExit);
  }
}

function asError(error: unknown): Error { return error instanceof Error ? error : new Error(String(error)); }

export async function launchDesktopWithRecovery(deps: DesktopDependencies): Promise<DesktopLifecycle | null> {
  if (!deps.app.requestSingleInstanceLock()) {
    deps.app.quit();
    return null;
  }
  deps.app.setAppUserModelId('local.greenhouse.desktop');
  let lifecycle: DesktopLifecycle | null = null;
  deps.app.on('second-instance', () => lifecycle?.showMainWindow());
  deps.app.on('before-quit', (event: { preventDefault(): void }) => {
    if (lifecycle && !lifecycle.isQuitting) {
      event.preventDefault();
      void lifecycle.quit('system');
    }
  });
  await deps.app.whenReady();
  await deps.prepareBackend();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    lifecycle = new DesktopLifecycle(deps);
    try {
      await lifecycle.start();
      return lifecycle;
    } catch (error) {
      const failure = asError(error);
      deps.logError(failure, 'backend failed before ready');
      await lifecycle.abortStartup();
      lifecycle = null;
      if (attempt === 0) deps.notifyStartupRetry(failure);
      else deps.showStartupFatal(failure);
    }
  }
  deps.app.quit();
  return null;
}

export const launchDesktop = launchDesktopWithRecovery;

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Operation timed out after ${timeoutMs}ms`)), timeoutMs);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}
