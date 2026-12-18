import { win32 } from 'node:path';
import type { GreenhouseConfig } from '../shared/contracts';

type BackendLike = { request<T>(method: string, params: object, timeoutMs?: number): Promise<T> };
type RouteHandler = (event: unknown, payload?: unknown) => Promise<unknown>;
export type IpcRouteTable = Record<string, RouteHandler>;

export class MutationGate {
  private writable = true;
  enable(): void { this.writable = true; }
  disable(): void { this.writable = false; }
  isWritable(): boolean { return this.writable; }
  assertWritable(): void { if (!this.writable) throw new Error('Backend is readonly'); }
}

type RouteDependencies = {
  backend: BackendLike;
  gate: MutationGate;
  chooseFolder?(title?: string): Promise<string | null>;
  choosePdf?(title?: string): Promise<string | null>;
  chooseXmindSavePath?(suggestedName: string): Promise<string | null>;
  readPdf?(path: string): Promise<Uint8Array>;
  watchGreenhouse?(root: string): void;
  showItemInFolder?(path: string): void;
  reportWebGLFailure(value: { reason: string; variant?: string; message?: string }): Promise<void> | void;
  openExternal(url: string): Promise<void> | void;
  openPath(path: string): Promise<string>;
  retryBackend(): Promise<void>;
  windows: { minimize(): void; toggleMaximize(): void; close(): void };
};

const GREENHOUSE_SCAN_TIMEOUT_MS = 60_000;
const GREENHOUSE_TIMEOUT_MS = 15_000;
const TREE_ID = /^[\p{L}\p{N}_-]{0,40}$/u;
const V2_ID = /^(论文|精读|想法|日志)\/[^/\\]{1,120}$/u;
const PRESETS = new Set(['academic', 'learning', 'custom']);

function v2Id(value: Record<string, unknown>, key = 'id'): string {
  const field = value[key];
  if (typeof field !== 'string' || !V2_ID.test(field) || field.includes('..')) throw new Error(`Invalid ${key}`);
  return field;
}

const PROMPT_FILE = /^提示词\/[^/\\\\:*?"<>|]{1,80}\.md$/u;
function promptFile(value: Record<string, unknown>): string {
  const field = value.file;
  if (typeof field !== 'string' || !PROMPT_FILE.test(field) || field.includes('..')) throw new Error('Invalid file');
  return field;
}
function inboxFile(value: Record<string, unknown>, key = 'file'): string {
  const field = value[key];
  if (
    typeof field !== 'string' ||
    !field.trim() ||
    field.length > 200 ||
    /[/\\:*?"<>|\x00-\x1f]/.test(field) ||
    field.includes('..') ||
    field.startsWith('.') ||
    field.startsWith('~')
  ) {
    throw new Error(`Invalid ${key}`);
  }
  return field;
}

function v2Object(value: Record<string, unknown>, key: string): Record<string, unknown> {
  const field = record(value[key]);
  if (JSON.stringify(field).length > 1_500_000) throw new Error(`Invalid ${key}`);
  return field;
}

function v2Array(value: Record<string, unknown>, key: string, limit: number): unknown[] {
  const field = value[key];
  if (!Array.isArray(field) || field.length > limit || JSON.stringify(field).length > 3_000_000) throw new Error(`Invalid ${key}`);
  return field;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Payload must be an object');
  return value as Record<string, unknown>;
}

function only(value: Record<string, unknown>, allowed: ReadonlySet<string>): void {
  for (const key of Object.keys(value)) if (!allowed.has(key)) throw new Error(`Unexpected field: ${key}`);
}

function stringField(value: Record<string, unknown>, key: string, allowEmpty = false): string {
  const field = value[key];
  if (typeof field !== 'string' || (!allowEmpty && field.trim().length === 0) || field.length > 20_000) {
    throw new Error(`Invalid ${key}`);
  }
  return field;
}

function integerField(value: Record<string, unknown>, key: string, minimum = 1): number {
  const field = value[key];
  if (!Number.isSafeInteger(field) || Number(field) < minimum) throw new Error(`Invalid ${key}`);
  return Number(field);
}

export function createIpcRouteTable(deps: RouteDependencies): IpcRouteTable {
  const mutation = <T>(handler: (payload: unknown) => Promise<T>): RouteHandler => async (_event, payload) => {
    deps.gate.assertWritable();
    return handler(payload);
  };

  return {
    'backend:manual-retry': async () => deps.retryBackend(),
    'greenhouse:config-get': async (_event, payload) => {
      if (payload !== undefined) only(record(payload), new Set());
      return deps.backend.request<GreenhouseConfig>('greenhouse.config.get', {}, GREENHOUSE_TIMEOUT_MS);
    },
    'greenhouse:config-set': mutation(async payload => {
      const value = record(payload);
      only(value, new Set(['notesDir', 'vaultDir', 'preset', 'onboarded']));
      const params: Record<string, unknown> = {};
      if (value.notesDir !== undefined) {
        const notesDir = stringField(value, 'notesDir');
        if (!win32.isAbsolute(notesDir)) throw new Error('Invalid notesDir');
        params.notesDir = notesDir;
      }
      if (value.vaultDir !== undefined) {
        const vaultDir = stringField(value, 'vaultDir', true);
        if (vaultDir && !win32.isAbsolute(vaultDir)) throw new Error('Invalid vaultDir');
        params.vaultDir = vaultDir;
      }
      if (value.preset !== undefined) {
        const preset = stringField(value, 'preset');
        if (!PRESETS.has(preset)) throw new Error('Invalid preset');
        params.preset = preset;
      }
      if (value.onboarded !== undefined) {
        if (typeof value.onboarded !== 'boolean') throw new Error('Invalid onboarded');
        params.onboarded = value.onboarded;
      }
      const updated = await deps.backend.request<GreenhouseConfig>('greenhouse.config.set', params, GREENHOUSE_TIMEOUT_MS);
      if (updated?.notesDir && win32.isAbsolute(updated.notesDir)) deps.watchGreenhouse?.(updated.notesDir);
      return updated;
    }),
    'greenhouse:choose-folder': async (_event, payload) => {
      let title: string | undefined;
      if (payload !== undefined) {
        const value = record(payload); only(value, new Set(['title']));
        if (value.title !== undefined) title = stringField(value, 'title');
      }
      return deps.chooseFolder ? deps.chooseFolder(title) : null;
    },
    'greenhouse:choose-pdf': async (_event, payload) => {
      let title: string | undefined;
      if (payload !== undefined) {
        const value = record(payload); only(value, new Set(['title']));
        if (value.title !== undefined) title = stringField(value, 'title');
      }
      return deps.choosePdf ? deps.choosePdf(title) : null;
    },
    'greenhouse-v2:load': async (_event, payload) => {
      if (payload !== undefined) only(record(payload), new Set());
      const snapshot = await deps.backend.request<{ root?: unknown }>('greenhouse.v2.load', {}, GREENHOUSE_SCAN_TIMEOUT_MS);
      if (typeof snapshot?.root === 'string' && win32.isAbsolute(snapshot.root)) deps.watchGreenhouse?.(snapshot.root);
      return snapshot;
    },
    'greenhouse-v2:stamp': async (_event, payload) => {
      if (payload !== undefined) only(record(payload), new Set());
      return deps.backend.request('greenhouse.v2.stamp', {}, GREENHOUSE_TIMEOUT_MS);
    },
    'greenhouse-v2:save-paper': mutation(async payload => {
      const value = record(payload); only(value, new Set(['paper']));
      return deps.backend.request('greenhouse.v2.savePaper', { paper: v2Object(value, 'paper') }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:save-reading': mutation(async payload => {
      const value = record(payload); only(value, new Set(['reading']));
      return deps.backend.request('greenhouse.v2.saveReading', { reading: v2Object(value, 'reading') }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:save-note': mutation(async payload => {
      const value = record(payload); only(value, new Set(['note']));
      return deps.backend.request('greenhouse.v2.saveNote', { note: v2Object(value, 'note') }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:delete': mutation(async payload => {
      const value = record(payload); only(value, new Set(['id']));
      return deps.backend.request('greenhouse.v2.delete', { id: v2Id(value) }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:save-questions': mutation(async payload => {
      const value = record(payload); only(value, new Set(['questions', 'base']));
      const questions = v2Array(value, 'questions', 5000);
      if (value.base === undefined) return deps.backend.request('greenhouse.v2.saveQuestions', { questions }, GREENHOUSE_TIMEOUT_MS);
      const base = stringField(value, 'base');
      if (base.length > 64) throw new Error('Invalid base');
      return deps.backend.request('greenhouse.v2.saveQuestions', { questions, base }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:save-board': mutation(async payload => {
      const value = record(payload); only(value, new Set(['tree', 'nodes', 'groups', 'links']));
      const tree = stringField(value, 'tree');
      if (!TREE_ID.test(tree)) throw new Error('Invalid tree');
      const params: Record<string, unknown> = { tree, nodes: v2Object(value, 'nodes'), groups: v2Array(value, 'groups', 500) };
      if (value.links !== undefined) params.links = v2Array(value, 'links', 20000);
      return deps.backend.request('greenhouse.v2.saveBoard', params, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:save-trees': mutation(async payload => {
      const value = record(payload); only(value, new Set(['trees']));
      return deps.backend.request('greenhouse.v2.saveTrees', { trees: v2Array(value, 'trees', 100) }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:save-pack': mutation(async payload => {
      const value = record(payload); only(value, new Set(['text', 'papers']));
      const text = value.text;
      if (typeof text !== 'string' || !text.trim() || text.length > 2_000_000) throw new Error('Invalid text');
      if (value.papers === undefined) return deps.backend.request('greenhouse.v2.savePack', { text }, GREENHOUSE_TIMEOUT_MS);
      const papers = v2Array(value, 'papers', 500).map(item => {
        const paper = record(item); only(paper, new Set(['name', 'count']));
        const name = stringField(paper, 'name', true);
        const count = integerField(paper, 'count', 0);
        if (name.length > 200 || count < 0 || count > 5000) throw new Error('Invalid papers');
        return { name, count };
      });
      return deps.backend.request('greenhouse.v2.savePack', { text, papers }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:show-in-folder': async (_event, payload) => {
      const value = record(payload); only(value, new Set(['file']));
      const file = stringField(value, 'file');
      if (file.length > 300) throw new Error('Invalid file');
      const found = await deps.backend.request<{ path: string; exists: boolean }>('greenhouse.v2.locate', { file }, GREENHOUSE_TIMEOUT_MS);
      if (!found.exists || !deps.showItemInFolder) return false;
      deps.showItemInFolder(found.path);
      return true;
    },
    'greenhouse-v2:pdf': async (_event, payload) => {
      const value = record(payload); only(value, new Set(['id']));
      const found = await deps.backend.request<{ path: string; exists: boolean; name: string }>('greenhouse.v2.pdfPath', { id: v2Id(value) }, GREENHOUSE_SCAN_TIMEOUT_MS);
      if (!found.exists || !found.path.toLowerCase().endsWith('.pdf') || !deps.readPdf) return null;
      return { name: found.name, data: await deps.readPdf(found.path) };
    },
    'greenhouse-v2:open-pdf': async (_event, payload) => {
      const value = record(payload); only(value, new Set(['id']));
      const found = await deps.backend.request<{ path: string; exists: boolean }>('greenhouse.v2.pdfPath', { id: v2Id(value) }, GREENHOUSE_SCAN_TIMEOUT_MS);
      if (!found.exists || !found.path.toLowerCase().endsWith('.pdf')) return false;
      const error = await deps.openPath(found.path); if (error) throw new Error(error);
      return true;
    },
    'greenhouse-v2:open-obsidian': async (_event, payload) => {
      const value = record(payload); only(value, new Set(['id']));
      const found = await deps.backend.request<{ path: string; exists: boolean }>('greenhouse.v2.filePath', { id: v2Id(value) }, GREENHOUSE_TIMEOUT_MS);
      if (!found.exists || !found.path.toLowerCase().endsWith('.md')) return false;
      await deps.openExternal(`obsidian://open?path=${encodeURIComponent(found.path)}`);
      return true;
    },
    'greenhouse-v2:export-xmind': async (_event, payload) => {
      const value = record(payload); only(value, new Set(['id', 'title']));
      const id = v2Id(value);
      const title = stringField(value, 'title', true);
      if (title.length > 500) throw new Error('Invalid title');
      if (!deps.chooseXmindSavePath) throw new Error('这里不能存文件');
      const path = await deps.chooseXmindSavePath(title);
      if (!path) return null;
      return deps.backend.request('greenhouse.v2.exportXmind', { id, path }, GREENHOUSE_TIMEOUT_MS);
    },
    'greenhouse-v2:prompts': async (_event, payload) => {
      if (payload !== undefined) only(record(payload), new Set());
      return deps.backend.request('greenhouse.v2.prompts', {}, GREENHOUSE_TIMEOUT_MS);
    },
    'greenhouse-v2:save-prompt': mutation(async payload => {
      const value = record(payload); only(value, new Set(['file', 'text', 'base', 'force']));
      if (typeof value.text !== 'string' || value.text.length > 2_000_000) throw new Error('Invalid text');
      const params: Record<string, unknown> = { file: promptFile(value), text: value.text };
      if (value.base !== undefined) {
        const base = stringField(value, 'base');
        if (base.length > 64) throw new Error('Invalid base');
        params.base = base;
      }
      if (value.force !== undefined) {
        if (typeof value.force !== 'boolean') throw new Error('Invalid force');
        params.force = value.force;
      }
      return deps.backend.request('greenhouse.v2.savePrompt', params, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:restore-prompt': mutation(async payload => {
      const value = record(payload); only(value, new Set(['file']));
      return deps.backend.request('greenhouse.v2.restorePrompt', { file: promptFile(value) }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:new-prompt': mutation(async payload => {
      const value = record(payload); only(value, new Set(['name']));
      const name = stringField(value, 'name');
      if (name.length > 80) throw new Error('Invalid name');
      return deps.backend.request('greenhouse.v2.newPrompt', { name }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:open-folder': async (_event, payload) => {
      const value = record(payload); only(value, new Set(['folder']));
      const folder = stringField(value, 'folder', true);
      if (folder.length > 300) throw new Error('Invalid folder');
      const found = await deps.backend.request<{ path: string; exists: boolean }>('greenhouse.v2.locateDir', { folder }, GREENHOUSE_TIMEOUT_MS);
      if (!found.exists) return false;
      const error = await deps.openPath(found.path); if (error) throw new Error(error);
      return true;
    },
    'greenhouse-v2:inbox-list': async (_event, payload) => {
      if (payload !== undefined) only(record(payload), new Set());
      return deps.backend.request('greenhouse.v2.inboxList', {}, GREENHOUSE_TIMEOUT_MS);
    },
    'greenhouse-v2:inbox-add': mutation(async payload => {
      const value = record(payload); only(value, new Set(['name', 'text']));
      const name = inboxFile(value, 'name');
      if (typeof value.text !== 'string' || value.text.length > 2_000_000) throw new Error('Invalid text');
      return deps.backend.request('greenhouse.v2.inboxAdd', { name, text: value.text }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:inbox-remove': mutation(async payload => {
      const value = record(payload); only(value, new Set(['file']));
      return deps.backend.request('greenhouse.v2.inboxRemove', { file: inboxFile(value) }, GREENHOUSE_TIMEOUT_MS);
    }),
    'greenhouse-v2:legacy-list': async (_event, payload) => {
      if (payload !== undefined) only(record(payload), new Set());
      return deps.backend.request('greenhouse.v2.legacyList', {}, GREENHOUSE_TIMEOUT_MS);
    },
    'greenhouse-v2:legacy-import': mutation(async payload => {
      const params: Record<string, unknown> = {};
      if (payload !== undefined) {
        const value = record(payload); only(value, new Set(['files', 'tree']));
        if (value.files !== undefined) {
          params.files = v2Array(value, 'files', 500).map(item => {
            if (typeof item !== 'string' || !item.trim() || item.length > 260 || item.includes('..') || item.includes(':')) {
              throw new Error('Invalid files');
            }
            return item;
          });
        }
        if (value.tree !== undefined) {
          const tree = stringField(value, 'tree', true);
          if (!TREE_ID.test(tree)) throw new Error('Invalid tree');
          params.tree = tree;
        }
      }
      return deps.backend.request('greenhouse.v2.legacyImport', params, GREENHOUSE_TIMEOUT_MS);
    }),
    'diagnostics:webgl-failure': async (_event, payload) => {
      const value = record(payload); only(value, new Set(['reason', 'variant', 'message']));
      const report: { reason: string; variant?: string; message?: string } = { reason: stringField(value, 'reason') };
      if (value.variant !== undefined) report.variant = stringField(value, 'variant');
      if (value.message !== undefined) report.message = stringField(value, 'message', true);
      await deps.reportWebGLFailure(report);
    },
    'window:minimize': async () => { deps.windows.minimize(); },
    'window:toggle-maximize': async () => { deps.windows.toggleMaximize(); },
    'window:close': async () => { deps.windows.close(); }
  };
}

type IpcMainLike = {
  handle(channel: string, listener: RouteHandler): void;
  removeHandler(channel: string): void;
};

export class IpcRouter {
  readonly gate = new MutationGate();
  private manualRetry: () => Promise<void> = async () => { throw new Error('Recovery is not ready'); };
  private registered = false;
  private readonly routes: IpcRouteTable;

  constructor(private readonly ipcMain: IpcMainLike, deps: Omit<RouteDependencies, 'gate' | 'retryBackend'> & {
    isTrustedSender?(event: unknown): boolean;
  }) {
    const routeTable = createIpcRouteTable({
      ...deps,
      gate: this.gate,
      retryBackend: () => this.manualRetry()
    });
    this.routes = Object.fromEntries(Object.entries(routeTable).map(([channel, handler]) => [channel, async (event: unknown, payload?: unknown) => {
      if (deps.isTrustedSender && !deps.isTrustedSender(event)) throw new Error('Untrusted renderer');
      return handler(event, payload);
    }]));
  }

  register(): void {
    if (this.registered) return;
    for (const [channel, handler] of Object.entries(this.routes)) this.ipcMain.handle(channel, handler);
    this.registered = true;
  }
  dispose(): void {
    if (!this.registered) return;
    for (const channel of Object.keys(this.routes)) this.ipcMain.removeHandler(channel);
    this.registered = false;
  }
  disableMutations(): void { this.gate.disable(); }
  enableMutations(): void { this.gate.enable(); }
  setManualRetry(retry: () => Promise<void>): void { this.manualRetry = retry; }
}
