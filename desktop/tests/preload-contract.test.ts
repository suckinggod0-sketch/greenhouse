import { expect, test, vi } from 'vitest';
import { createGreenhouseApi } from '../src/preload/api';
import type { GreenhouseAPI } from '../src/shared/contracts';

const expectedKeys: readonly (keyof GreenhouseAPI)[] = [
  'greenhouseConfigGet', 'greenhouseConfigSet', 'greenhouseChooseFolder', 'greenhouseChoosePdf',
  'reportWebGLFailure', 'retryBackend',
  'onBackendStatus', 'onWindowVisibility', 'windowMinimize', 'windowToggleMaximize', 'windowClose',
  'greenhouseV2Load', 'greenhouseV2Stamp', 'greenhouseV2SavePaper', 'greenhouseV2SaveReading', 'greenhouseV2SaveNote',
  'greenhouseV2Delete', 'greenhouseV2SaveQuestions', 'greenhouseV2SaveBoard', 'greenhouseV2SaveTrees', 'greenhouseV2SavePack',
  'greenhouseV2Pdf', 'greenhouseV2OpenPdf', 'greenhouseV2OpenInObsidian', 'greenhouseV2ExportXmind', 'greenhouseV2ShowInFolder',
  'onGreenhouseV2Changed', 'greenhouseV2Prompts', 'greenhouseV2OpenFolder', 'greenhouseV2SavePrompt', 'greenhouseV2RestorePrompt', 'greenhouseV2NewPrompt',
  'greenhouseV2InboxList', 'greenhouseV2InboxAdd', 'greenhouseV2InboxRemove',
  'greenhouseV2LegacyList', 'greenhouseV2LegacyImport'
];

test('renderer receives only named Greenhouse capabilities and no generic IPC escape hatch', () => {
  const ipc = { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() };
  const api = createGreenhouseApi(ipc);
  expect(Object.keys(api).sort()).toEqual([...expectedKeys].sort());
  expect(api).not.toHaveProperty('send');
  expect(api).not.toHaveProperty('invoke');
  expect(api).not.toHaveProperty('execute');
});

test('named calls map to fixed channels rather than renderer-provided method names', async () => {
  const ipc = { invoke: vi.fn().mockResolvedValue({}), on: vi.fn(), removeListener: vi.fn() };
  const api = createGreenhouseApi(ipc);
  await api.greenhouseConfigGet();
  await api.greenhouseConfigSet({ preset: 'learning', onboarded: true });
  await api.greenhouseChooseFolder('选择笔记文件夹');
  await api.retryBackend();
  expect(ipc.invoke.mock.calls).toEqual([
    ['greenhouse:config-get', undefined],
    ['greenhouse:config-set', { preset: 'learning', onboarded: true }],
    ['greenhouse:choose-folder', { title: '选择笔记文件夹' }],
    ['backend:manual-retry', undefined]
  ]);
});

test('subscriptions remove the exact listener they installed', () => {
  const ipc = { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() };
  const api = createGreenhouseApi(ipc);
  const callback = vi.fn();
  const stop = api.onWindowVisibility(callback);
  expect(ipc.on).toHaveBeenCalledWith('window:visibility', expect.any(Function));
  const listener = ipc.on.mock.calls[0]?.[1];
  listener({}, { shown: true, minimized: false });
  expect(callback).toHaveBeenCalledWith({ shown: true, minimized: false });
  stop();
  expect(ipc.removeListener).toHaveBeenCalledWith('window:visibility', listener);
});
