import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import { ElectronWindowManager } from '../src/main/windows';

class FakeContents extends EventEmitter {
  send = vi.fn();
  reload = vi.fn();
  setWindowOpenHandler = vi.fn();
}

class FakeWindow extends EventEmitter {
  static instances: FakeWindow[] = [];
  webContents = new FakeContents();
  loadURL = vi.fn().mockResolvedValue(undefined);
  loadFile = vi.fn().mockResolvedValue(undefined);
  show = vi.fn(() => { this.visible = true; });
  hide = vi.fn(() => { this.visible = false; });
  focus = vi.fn();
  restore = vi.fn(() => { this.minimized = false; });
  minimize = vi.fn(() => { this.minimized = true; });
  maximize = vi.fn(() => { this.maximized = true; });
  unmaximize = vi.fn(() => { this.maximized = false; });
  close = vi.fn();
  destroy = vi.fn();
  visible = false;
  minimized = false;
  maximized = false;
  destroyed = false;
  constructor(readonly options: object) { super(); FakeWindow.instances.push(this); }
  isVisible() { return this.visible; }
  isMinimized() { return this.minimized; }
  isMaximized() { return this.maximized; }
  isDestroyed() { return this.destroyed; }
}

function manager() {
  FakeWindow.instances = [];
  const rendererGone = vi.fn((_kind, _details, reload: () => void) => reload());
  const value = new ElectronWindowManager({
    BrowserWindow: FakeWindow as any,
    preloadPath: 'C:\\app\\preload.js',
    renderer: { kind: 'url', baseUrl: 'http://127.0.0.1:5173' },
    rendererGone
  });
  return { value, rendererGone };
}

test('window manager creates one hardened main renderer and no floating window', async () => {
  const { value } = manager();
  await value.create();

  expect(FakeWindow.instances).toHaveLength(1);
  const main = FakeWindow.instances[0];
  expect(main?.options).toMatchObject({ title: '温室', width: 1180, height: 760, frame: false });
  expect(main?.loadURL).toHaveBeenCalledWith('http://127.0.0.1:5173/index.html');
  main?.emit('ready-to-show');
  expect(main?.show).toHaveBeenCalledOnce();
});

test('showMainWindow restores and focuses the existing instance', async () => {
  const { value } = manager();
  await value.create();
  const main = FakeWindow.instances[0]!;
  main.minimized = true;
  value.showMainWindow();
  expect(main.restore).toHaveBeenCalledOnce();
  expect(main.show).toHaveBeenCalledOnce();
  expect(main.focus).toHaveBeenCalledOnce();
});

test('main renderer crash recovery is isolated to the single application window', async () => {
  const { value, rendererGone } = manager();
  await value.create();
  const main = FakeWindow.instances[0];
  main?.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
  expect(rendererGone).toHaveBeenCalledWith('main', { reason: 'crashed' }, expect.any(Function));
  expect(main?.webContents.reload).toHaveBeenCalledOnce();
});

test('main close is delegated to lifecycle close handler', async () => {
  const { value } = manager();
  const listener = vi.fn();
  value.onMainClose(listener);
  await value.create();
  const event = { preventDefault: vi.fn() };
  FakeWindow.instances[0]?.emit('close', event);
  expect(listener).toHaveBeenCalledWith(event);
});
