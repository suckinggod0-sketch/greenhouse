import type { BrowserWindowConstructorOptions } from 'electron';

type NavigationEvent = { preventDefault(): void };
type GuardedWebContents = {
  on(event: 'will-navigate', listener: (event: NavigationEvent, url: string) => void): unknown;
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): unknown;
};
type VisibilityWindow = {
  isVisible(): boolean;
  isMinimized(): boolean;
  on(event: 'show' | 'hide' | 'minimize' | 'restore', listener: () => void): unknown;
  webContents: { send(channel: string, value: unknown): void };
};

const securePreferences = (preload: string): NonNullable<BrowserWindowConstructorOptions['webPreferences']> => ({
  preload,
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false
});

/** icon：温室图标 C 的 .ico（打包后在 resources 里，开发时在 build/ 里） */
export const mainWindowOptions = (preload: string, icon?: string): BrowserWindowConstructorOptions => ({
  title: '温室',
  width: 1180,
  height: 760,
  minWidth: 980,
  minHeight: 660,
  show: false,
  frame: false,
  backgroundColor: '#040605',
  ...(icon ? { icon } : {}),
  webPreferences: securePreferences(preload)
});

export function installNavigationGuards(contents: GuardedWebContents): void {
  contents.on('will-navigate', event => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

export function wireWindowVisibility(window: VisibilityWindow): () => void {
  const broadcast = () => window.webContents.send('window:visibility', {
    shown: window.isVisible(),
    minimized: window.isMinimized()
  });
  for (const event of ['show', 'hide', 'minimize', 'restore'] as const) window.on(event, broadcast);
  return broadcast;
}

type ManagedWebContents = GuardedWebContents & {
  on(event: 'render-process-gone', listener: (event: unknown, details: { reason: string }) => void): unknown;
  send(channel: string, value: unknown): void;
  reload(): void;
};
export type ManagedBrowserWindow = VisibilityWindow & {
  webContents: ManagedWebContents;
  once(event: 'ready-to-show', listener: () => void): unknown;
  on(event: 'close', listener: (event: { preventDefault(): void }) => void): unknown;
  loadURL(url: string): Promise<unknown>;
  loadFile(path: string): Promise<unknown>;
  show(): void;
  hide(): void;
  focus(): void;
  restore(): void;
  minimize(): void;
  maximize(): void;
  unmaximize(): void;
  close(): void;
  destroy(): void;
  isMaximized(): boolean;
  isDestroyed(): boolean;
};
type RendererLocation =
  | { kind: 'url'; baseUrl: string }
  | { kind: 'file'; mainPath: string };
type WindowManagerDependencies = {
  BrowserWindow: new (options: BrowserWindowConstructorOptions) => ManagedBrowserWindow;
  preloadPath: string;
  iconPath?: string;
  renderer: RendererLocation;
  rendererGone(kind: 'main', details: { reason: string }, reload: () => void): void;
};

export class ElectronWindowManager {
  private mainWindow: ManagedBrowserWindow | undefined;
  private readonly mainCloseListeners = new Set<(event: { preventDefault(): void }) => void>();

  constructor(private readonly deps: WindowManagerDependencies) {}

  async create(): Promise<void> {
    if (this.mainWindow) throw new Error('Desktop window already exists');
    const main = new this.deps.BrowserWindow(mainWindowOptions(this.deps.preloadPath, this.deps.iconPath));
    this.mainWindow = main;
    installNavigationGuards(main.webContents);
    wireWindowVisibility(main);
    main.on('close', event => {
      for (const listener of this.mainCloseListeners) listener(event);
    });
    main.once('ready-to-show', () => main.show());
    main.webContents.on('render-process-gone', (_event, details) => {
      this.deps.rendererGone('main', details, () => main.webContents.reload());
    });
    await this.loadRenderer(main);
  }

  onMainClose(listener: (event: { preventDefault(): void }) => void): () => void {
    this.mainCloseListeners.add(listener);
    return () => this.mainCloseListeners.delete(listener);
  }

  showMainWindow(): void {
    const window = this.mainWindow;
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }
  hideMainWindow(): void { this.mainWindow?.hide(); }
  minimize(): void { this.mainWindow?.minimize(); }
  toggleMaximize(): void {
    const window = this.mainWindow;
    if (!window) return;
    window.isMaximized() ? window.unmaximize() : window.maximize();
  }
  close(): void { this.mainWindow?.close(); }
  broadcast(channel: string, value: unknown): void {
    const window = this.mainWindow;
    if (window && !window.isDestroyed()) window.webContents.send(channel, value);
  }
  ownsWebContents(value: unknown): boolean { return value === this.mainWindow?.webContents; }
  destroy(): void {
    this.mainCloseListeners.clear();
    if (this.mainWindow && !this.mainWindow.isDestroyed()) this.mainWindow.destroy();
    this.mainWindow = undefined;
  }

  private loadRenderer(window: ManagedBrowserWindow): Promise<unknown> {
    if (this.deps.renderer.kind === 'file') return window.loadFile(this.deps.renderer.mainPath);
    return window.loadURL(`${this.deps.renderer.baseUrl.replace(/\/$/, '')}/index.html`);
  }
}
