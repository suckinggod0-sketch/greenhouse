import type { BackendStatus } from '../shared/contracts';

type RecoveryDependencies = {
  restartBackend(): Promise<void>;
  broadcast(status: BackendStatus): void;
  disableMutations(): void;
  enableMutations(): void;
  logError(error: unknown): void;
};

export class RecoveryController {
  private automaticRestarts = 0;
  private recoveryPromise: Promise<void> | undefined;
  status: BackendStatus = { state: 'starting', message: '正在启动温室后台' };

  constructor(private readonly deps: RecoveryDependencies) {}

  backendExited(error: Error): Promise<void> {
    if (this.recoveryPromise) return this.recoveryPromise;
    this.recoveryPromise = this.recover(error).finally(() => { this.recoveryPromise = undefined; });
    return this.recoveryPromise;
  }

  async manualRetry(): Promise<void> {
    this.set({ state: 'starting', message: '正在重新启动温室后台' });
    try {
      await this.deps.restartBackend();
    } catch (error) {
      this.deps.logError(error);
      this.set({ state: 'readonly', message: `重新启动失败：${readableError(error)}` });
      this.deps.disableMutations();
    }
  }

  backendReady(): void {
    this.automaticRestarts = 0;
    this.set({ state: 'ready', message: '' });
    this.deps.enableMutations();
  }

  private async recover(error: Error): Promise<void> {
    this.set({ state: 'interrupted', message: '温室后台暂时中断，正在恢复' });
    this.deps.logError(error);
    if (this.automaticRestarts < 1) {
      this.automaticRestarts += 1;
      try {
        await this.deps.restartBackend();
        return;
      } catch (restartError) {
        this.deps.logError(restartError);
      }
    }
    this.set({ state: 'readonly', message: '温室后台已中断；现有数据仍可查看' });
    this.deps.disableMutations();
  }

  private set(status: BackendStatus): void {
    this.status = status;
    this.deps.broadcast(status);
  }
}

export function readableError(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}
