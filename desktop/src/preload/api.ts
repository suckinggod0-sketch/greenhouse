import type {
  BackendStatus,
  GreenhouseAPI,
  GreenhouseConfig,
  GreenhouseConfigUpdate,
  WindowVisibility
} from '../shared/contracts';

type Listener = (event: unknown, value: unknown) => void;
export type SafeIpcRenderer = {
  invoke(channel: string, values?: unknown): Promise<unknown>;
  on(channel: string, listener: Listener): unknown;
  removeListener(channel: string, listener: Listener): unknown;
};

export function createGreenhouseApi(ipcRenderer: SafeIpcRenderer): Readonly<GreenhouseAPI> {
  const request = <T>(channel: string, values?: unknown) => ipcRenderer.invoke(channel, values) as Promise<T>;
  const subscribe = <T>(channel: string, callback: (value: T) => void) => {
    const listener: Listener = (_event, value) => callback(value as T);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  };

  const api: GreenhouseAPI = {
    greenhouseConfigGet: () => request<GreenhouseConfig>('greenhouse:config-get'),
    greenhouseConfigSet: (update: GreenhouseConfigUpdate) => request<GreenhouseConfig>('greenhouse:config-set', update),
    greenhouseChooseFolder: (title?: string) => request<string | null>('greenhouse:choose-folder', title === undefined ? undefined : { title }),
    greenhouseChoosePdf: (title?: string) => request<string | null>('greenhouse:choose-pdf', title === undefined ? undefined : { title }),
    reportWebGLFailure: value => request<void>('diagnostics:webgl-failure', value),
    retryBackend: () => request<void>('backend:manual-retry'),
    greenhouseV2Load: () => request('greenhouse-v2:load'),
    greenhouseV2Stamp: () => request('greenhouse-v2:stamp'),
    greenhouseV2SavePaper: paper => request('greenhouse-v2:save-paper', { paper }),
    greenhouseV2SaveReading: reading => request('greenhouse-v2:save-reading', { reading }),
    greenhouseV2SaveNote: note => request('greenhouse-v2:save-note', { note }),
    greenhouseV2Delete: id => request('greenhouse-v2:delete', { id }),
    greenhouseV2SaveQuestions: (questions, base) => request('greenhouse-v2:save-questions', base ? { questions, base } : { questions }),
    greenhouseV2SaveBoard: board => request('greenhouse-v2:save-board', board),
    greenhouseV2SaveTrees: trees => request('greenhouse-v2:save-trees', { trees }),
    greenhouseV2SavePack: (text, papers) => request('greenhouse-v2:save-pack', papers ? { text, papers } : { text }),
    greenhouseV2ShowInFolder: file => request('greenhouse-v2:show-in-folder', { file }),
    onGreenhouseV2Changed: callback => subscribe('greenhouse-v2:changed', () => callback()),
    greenhouseV2Pdf: id => request('greenhouse-v2:pdf', { id }),
    greenhouseV2OpenPdf: id => request('greenhouse-v2:open-pdf', { id }),
    greenhouseV2OpenInObsidian: id => request('greenhouse-v2:open-obsidian', { id }),
    greenhouseV2ExportXmind: (id, title) => request('greenhouse-v2:export-xmind', { id, title }),
    greenhouseV2Prompts: () => request('greenhouse-v2:prompts'),
    greenhouseV2SavePrompt: (file, text, base, force) => request('greenhouse-v2:save-prompt', { file, text, ...(base ? { base } : {}), ...(force ? { force: true } : {}) }),
    greenhouseV2RestorePrompt: file => request('greenhouse-v2:restore-prompt', { file }),
    greenhouseV2NewPrompt: name => request('greenhouse-v2:new-prompt', { name }),
    greenhouseV2OpenFolder: folder => request('greenhouse-v2:open-folder', { folder }),
    greenhouseV2InboxList: () => request('greenhouse-v2:inbox-list'),
    greenhouseV2InboxAdd: (name, text) => request('greenhouse-v2:inbox-add', { name, text }),
    greenhouseV2InboxRemove: file => request('greenhouse-v2:inbox-remove', { file }),
    greenhouseV2LegacyList: () => request('greenhouse-v2:legacy-list'),
    greenhouseV2LegacyImport: (files, tree) => request('greenhouse-v2:legacy-import', files || tree ? { ...(files ? { files } : {}), ...(tree ? { tree } : {}) } : undefined),
    onBackendStatus: callback => subscribe<BackendStatus>('event:backend-status', callback),
    onWindowVisibility: callback => subscribe<WindowVisibility>('window:visibility', callback),
    windowMinimize: () => request<void>('window:minimize'),
    windowToggleMaximize: () => request<void>('window:toggle-maximize'),
    windowClose: () => request<void>('window:close'),
  };
  return Object.freeze(api);
}

export const createFocusButlerApi = createGreenhouseApi;
