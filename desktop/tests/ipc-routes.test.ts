import { expect, test, vi } from 'vitest';
import { createIpcRouteTable, MutationGate } from '../src/main/ipc-routes';

function harness() {
  const gate = new MutationGate();
  const backend = { request: vi.fn().mockResolvedValue({ ok: true }) };
  const deps = {
    backend,
    gate,
    chooseFolder: vi.fn().mockResolvedValue('E:\\MyNotes'),
    choosePdf: vi.fn().mockResolvedValue('E:\\MyPDFs\\demo.pdf'),
    chooseXmindSavePath: vi.fn().mockResolvedValue('E:\\MyNotes\\a.xmind'),
    readPdf: vi.fn().mockResolvedValue(new Uint8Array([1, 2])),
    watchGreenhouse: vi.fn(),
    showItemInFolder: vi.fn(),
    reportWebGLFailure: vi.fn(),
    openExternal: vi.fn(),
    openPath: vi.fn().mockResolvedValue(''),
    retryBackend: vi.fn().mockResolvedValue(undefined),
    windows: {
      minimize: vi.fn(), toggleMaximize: vi.fn(), close: vi.fn()
    }
  };
  return { deps, gate, backend, routes: createIpcRouteTable(deps) };
}

test('route table is an explicit whitelist of standalone Greenhouse capabilities', () => {
  const { routes } = harness();
  expect(Object.keys(routes).sort()).toEqual([
    'backend:manual-retry',
    'diagnostics:webgl-failure',
    'greenhouse:choose-folder',
    'greenhouse:choose-pdf',
    'greenhouse:config-get',
    'greenhouse:config-set',
    'greenhouse-v2:load',
    'greenhouse-v2:stamp',
    'greenhouse-v2:save-paper',
    'greenhouse-v2:save-reading',
    'greenhouse-v2:save-note',
    'greenhouse-v2:delete',
    'greenhouse-v2:save-questions',
    'greenhouse-v2:save-board',
    'greenhouse-v2:save-trees',
    'greenhouse-v2:save-pack',
    'greenhouse-v2:pdf',
    'greenhouse-v2:open-pdf',
    'greenhouse-v2:open-obsidian',
    'greenhouse-v2:export-xmind',
    'greenhouse-v2:show-in-folder',
    'greenhouse-v2:prompts',
    'greenhouse-v2:open-folder',
    'greenhouse-v2:save-prompt',
    'greenhouse-v2:restore-prompt',
    'greenhouse-v2:new-prompt',
    'greenhouse-v2:inbox-list',
    'greenhouse-v2:inbox-add',
    'greenhouse-v2:inbox-remove',
    'greenhouse-v2:legacy-list',
    'greenhouse-v2:legacy-import',
    'window:close',
    'window:minimize',
    'window:toggle-maximize'
  ].sort());
  expect(routes).not.toHaveProperty('backend:request');
  expect(routes).not.toHaveProperty('shell:execute');
  expect(routes).not.toHaveProperty('douyin-block:status');
});

test('readonly gate blocks mutations but preserves config-get, load and manual retry', async () => {
  const { routes, gate, backend, deps } = harness();
  gate.disable();
  await expect(routes['greenhouse-v2:save-trees']?.({}, { trees: [] })).rejects.toThrow('Backend is readonly');
  await expect(routes['greenhouse:config-set']?.({}, { preset: 'learning' })).rejects.toThrow('Backend is readonly');
  await routes['greenhouse:config-get']?.({});
  await routes['backend:manual-retry']?.({}, undefined);
  expect(deps.retryBackend).toHaveBeenCalledOnce();
  expect(backend.request).toHaveBeenCalledWith('greenhouse.config.get', {}, 15_000);
});

test('config-set validates fields and updates watcher root', async () => {
  const { routes, backend, deps } = harness();
  backend.request.mockResolvedValueOnce({ notesDir: 'E:\\NewNotes', preset: 'learning', onboarded: true });
  await expect(routes['greenhouse:config-set']?.({}, { notesDir: 'relative/path' })).rejects.toThrow('Invalid notesDir');
  await expect(routes['greenhouse:config-set']?.({}, { preset: 'unknown' })).rejects.toThrow('Invalid preset');
  await routes['greenhouse:config-set']?.({}, { notesDir: 'E:\\NewNotes', preset: 'learning', onboarded: true });
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.config.set', { notesDir: 'E:\\NewNotes', preset: 'learning', onboarded: true }, 15_000);
  expect(deps.watchGreenhouse).toHaveBeenCalledWith('E:\\NewNotes');
});

test('show-in-folder only reveals what the backend located', async () => {
  const { routes, backend, deps } = harness();
  backend.request.mockResolvedValueOnce({ path: 'E:/vault/温室笔记/打包/打包-2026-12-06.md', exists: true });
  await expect(routes['greenhouse-v2:show-in-folder']!({}, { file: '打包/打包-2026-12-06.md' })).resolves.toBe(true);
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.v2.locate', { file: '打包/打包-2026-12-06.md' }, 15_000);
  expect(deps.showItemInFolder).toHaveBeenCalledWith('E:/vault/温室笔记/打包/打包-2026-12-06.md');
  backend.request.mockResolvedValueOnce({ path: '', exists: false });
  await expect(routes['greenhouse-v2:show-in-folder']!({}, { file: '打包/没有.md' })).resolves.toBe(false);
  expect(deps.showItemInFolder).toHaveBeenCalledTimes(1);
  await expect(routes['greenhouse-v2:show-in-folder']!({}, { file: 'x', path: 'C:/' })).rejects.toThrow('Unexpected field');
});

test('save-pack passes the paper list through; prompt routes only touch 提示词/<name>.md', async () => {
  const { routes, backend } = harness();
  await routes['greenhouse-v2:save-pack']!({}, { text: '# x', papers: [{ name: 'Gray2007', count: 3 }, { name: '', count: 1 }] });
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.v2.savePack', { text: '# x', papers: [{ name: 'Gray2007', count: 3 }, { name: '', count: 1 }] }, 15_000);
  await routes['greenhouse-v2:save-pack']!({}, { text: '# x' });
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.v2.savePack', { text: '# x' }, 15_000);
  for (const papers of [[{ name: 'a' }], [{ name: 'a', count: -1 }], [{ name: 'a', count: 1, path: 'C:/' }], 'a']) {
    await expect(routes['greenhouse-v2:save-pack']!({}, { text: '# x', papers })).rejects.toThrow();
  }
  await routes['greenhouse-v2:save-prompt']!({}, { file: '提示词/精读提示词_v4.md', text: '', base: 'abc', force: true });
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.v2.savePrompt', { file: '提示词/精读提示词_v4.md', text: '', base: 'abc', force: true }, 15_000);
  await routes['greenhouse-v2:restore-prompt']!({}, { file: '提示词/术语对照.md' });
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.v2.restorePrompt', { file: '提示词/术语对照.md' }, 15_000);
  await routes['greenhouse-v2:new-prompt']!({}, { name: '写作' });
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.v2.newPrompt', { name: '写作' }, 15_000);
  const calls = backend.request.mock.calls.length;
  for (const file of ['论文/x.md', '提示词/../论文/x.md', '提示词/历史/x.md', '提示词/x.txt', 'C:/提示词/x.md', '提示词/a:b.md']) {
    await expect(routes['greenhouse-v2:save-prompt']!({}, { file, text: 'x' })).rejects.toThrow('Invalid file');
  }
  await expect(routes['greenhouse-v2:save-prompt']!({}, { file: '提示词/a.md', text: 'x', force: 'yes' })).rejects.toThrow('Invalid force');
  expect(backend.request).toHaveBeenCalledTimes(calls);
});

test('inbox routes validate filenames and forward to backend', async () => {
  const { routes, backend } = harness();
  await routes['greenhouse-v2:inbox-list']!({});
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.v2.inboxList', {}, 15_000);
  await routes['greenhouse-v2:inbox-add']!({}, { name: 'Gray 2007 Gemini.md', text: '# 精读' });
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.v2.inboxAdd', { name: 'Gray 2007 Gemini.md', text: '# 精读' }, 15_000);
  await routes['greenhouse-v2:inbox-remove']!({}, { file: 'Gray 2007 Gemini.md' });
  expect(backend.request).toHaveBeenLastCalledWith('greenhouse.v2.inboxRemove', { file: 'Gray 2007 Gemini.md' }, 15_000);
  await expect(routes['greenhouse-v2:inbox-add']!({}, { name: '../evil.md', text: 'x' })).rejects.toThrow('Invalid name');
  await expect(routes['greenhouse-v2:inbox-remove']!({}, { file: 'sub/evil.md' })).rejects.toThrow('Invalid file');
});
