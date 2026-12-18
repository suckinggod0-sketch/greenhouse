import { expect, test, vi } from 'vitest';
import {
  installNavigationGuards,
  mainWindowOptions,
  wireWindowVisibility
} from '../src/main/windows';

test('main window uses the greenhouse title and icon when provided', () => {
  expect(mainWindowOptions('p.js')).toMatchObject({ title: '温室' });
  expect(mainWindowOptions('p.js')).not.toHaveProperty('icon');
  expect(mainWindowOptions('p.js', 'C:/app/resources/greenhouse.ico')).toMatchObject({
    title: '温室',
    icon: 'C:/app/resources/greenhouse.ico'
  });
});

test('main window keeps approved geometry and hardened preferences', () => {
  const preload = 'C:\\app\\out\\preload\\index.js';
  expect(mainWindowOptions(preload)).toMatchObject({
    width: 1180,
    height: 760,
    minWidth: 980,
    minHeight: 660,
    frame: false,
    show: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });
});

test('renderer navigation and popup attempts are denied', () => {
  const listeners = new Map<string, (...args: any[]) => void>();
  const contents = {
    on: vi.fn((name: string, listener: (...args: any[]) => void) => listeners.set(name, listener)),
    setWindowOpenHandler: vi.fn()
  };
  installNavigationGuards(contents);
  const event = { preventDefault: vi.fn() };
  listeners.get('will-navigate')?.(event, 'https://example.com');
  expect(event.preventDefault).toHaveBeenCalledOnce();
  const handler = contents.setWindowOpenHandler.mock.calls[0]?.[0];
  expect(handler({ url: 'https://example.com' })).toEqual({ action: 'deny' });
});

test('show, hide, minimize and restore broadcast rendering visibility', () => {
  const listeners = new Map<string, () => void>();
  const send = vi.fn();
  const window = {
    isVisible: vi.fn(() => true),
    isMinimized: vi.fn(() => false),
    on: vi.fn((name: string, listener: () => void) => listeners.set(name, listener)),
    webContents: { send }
  };
  wireWindowVisibility(window);
  for (const name of ['show', 'hide', 'minimize', 'restore']) listeners.get(name)?.();
  expect(send).toHaveBeenCalledTimes(4);
  expect(send).toHaveBeenLastCalledWith('window:visibility', { shown: true, minimized: false });
});
