import { join } from 'node:path';
import { expect, test } from 'vitest';
import { resolveRendererLocation } from '../src/main/renderer-location';

test('packaged builds ignore a hostile renderer URL and load bundled files', () => {
  const mainDir = join('C:\\Program Files', 'FocusButler', 'resources', 'app.asar', 'out', 'main');
  const location = resolveRendererLocation({
    mainDir,
    isPackaged: true,
    rendererUrl: 'https://attacker.example/app'
  });

  expect(location).toEqual({
    kind: 'file',
    mainPath: join(mainDir, '..', 'renderer', 'index.html')
  });
});

test.each([
  'https://attacker.example/app',
  'file:///C:/temporary/untrusted.html',
  'javascript:alert(1)',
  'not a url'
])('development rejects non-loopback renderer URL %s', rendererUrl => {
  expect(resolveRendererLocation({ mainDir: 'D:\\repo\\out\\main', isPackaged: false, rendererUrl }).kind).toBe('file');
});

test.each([
  'http://localhost:5173/',
  'http://127.0.0.1:5173/',
  'http://[::1]:5173/'
])('development accepts loopback renderer URL %s', rendererUrl => {
  expect(resolveRendererLocation({ mainDir: 'D:\\repo\\out\\main', isPackaged: false, rendererUrl }))
    .toEqual({ kind: 'url', baseUrl: rendererUrl });
});
