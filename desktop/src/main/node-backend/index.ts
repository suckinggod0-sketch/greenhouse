import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { GreenhouseConfigStore } from './config-store';
import { DomainError } from './errors';
import { dispatchV2, GreenhouseV2 } from './store-v2';

export type NodeBackendPaths = {
  configFile: string;
};

export class NodeGreenhouseBackend extends EventEmitter {
  private store: GreenhouseConfigStore | null = null;
  private book: GreenhouseV2 | null = null;

  constructor(private readonly getPaths: () => NodeBackendPaths) {
    super();
  }

  private createBook(configStore: GreenhouseConfigStore): GreenhouseV2 {
    const { notesDir, vaultDir, dataRoot } = configStore.resolvedPaths();
    const cfg = configStore.get();
    return new GreenhouseV2(notesDir, joinHistory(dataRoot), {
      vault: vaultDir,
      preset: cfg.preset
    });
  }

  async start(): Promise<void> {
    const { configFile } = this.getPaths();
    this.store = new GreenhouseConfigStore(configFile);
    this.book = this.createBook(this.store);
  }

  async request<T = unknown>(method: string, params: object = {}): Promise<T> {
    if (!this.store || !this.book) throw new DomainError('NOT_READY', 'Greenhouse backend has not started');
    const p = (params ?? {}) as Record<string, unknown>;
    if (method.startsWith('greenhouse.v2.')) {
      return dispatchV2(this.book, method, p) as T;
    }
    if (method === 'greenhouse.config.get') {
      if (Object.keys(p).length) throw new DomainError('INVALID_PARAMS', 'Invalid method parameters');
      return this.store.get() as T;
    }
    if (method === 'greenhouse.config.set') {
      const updated = this.store.update(p);
      this.book = this.createBook(this.store);
      return updated as T;
    }
    if (method === 'app.shutdown') {
      this.book = null;
      return {} as T;
    }
    throw new DomainError('METHOD_NOT_FOUND', `Unknown method: ${method}`);
  }

  async shutdown(): Promise<void> {
    this.book = null;
  }

  async abort(): Promise<void> {
    this.book = null;
  }

  kill(): void {
    this.book = null;
  }
}

function joinHistory(dataRoot: string): string {
  return join(dataRoot, 'history');
}
