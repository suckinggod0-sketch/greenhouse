import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { applyModelPatch, cloneModel, fromSnapshot, modelPatch } from '../src/renderer/src/greenhouse-v2/model';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { useModelState } from '../src/renderer/src/greenhouse-v2/store';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

test('cloneModel shares reading.md string reference and modelPatch isolates changed slices', () => {
  const m = fromSnapshot(structuredClone(SAMPLE) as never);
  const bigMd = '长篇精读正文'.repeat(1000);
  m.readings[0] = { ...m.readings[0]!, md: bigMd };

  const draft = cloneModel(m);
  expect(draft.readings[0]!.md).toBe(bigMd);
  expect(modelPatch(m, draft)).toBeNull();

  // 只拖动白板一个节点：patch 只包含 boards，不含 readings/papers/questions
  draft.boards.ai!.nodes['论文/Moss'] = [640, 180];
  const patch = modelPatch(m, draft);
  expect(patch).not.toBeNull();
  expect(patch!.slices).toEqual(['boards']);
  expect(patch!.readings).toBeUndefined();
  expect(patch!.papers).toBeUndefined();

  const undone = applyModelPatch(draft, patch!, 'undo');
  expect(undone.boards.ai!.nodes['论文/Moss']).toEqual(m.boards.ai!.nodes['论文/Moss']);
  expect(undone.readings[0]).toBe(draft.readings[0]);

  const redone = applyModelPatch(undone, patch!, 'redo');
  expect(redone.boards.ai!.nodes['论文/Moss']).toEqual([640, 180]);
});

test('quiet external update on questions preserves unrelated board undo history', async () => {
  const snap = structuredClone(SAMPLE) as typeof SAMPLE;
  const source = createSampleSource(snap as never);
  const toast = vi.fn();

  const { result } = renderHook(() => useModelState(source, toast));
  await waitFor(() => expect(result.current.model).not.toBeNull());

  const originalPos = result.current.model!.boards.ai!.nodes['论文/Moss'];
  // 1. 用户在白板上拖动节点
  act(() => {
    result.current.commit(d => {
      d.boards.ai!.nodes['论文/Moss'] = [777, 888];
    });
  });
  expect(result.current.model!.boards.ai!.nodes['论文/Moss']).toEqual([777, 888]);

  // 2. 外部 AI 仅修改了问题文件（如写回了一个回答），触发 quiet reload
  const nextQuestions = structuredClone(result.current.model!.questions);
  nextQuestions[0]!.answer = '外部写回的回答';
  nextQuestions[0]!.status = 'done';
  await source.greenhouseV2SaveQuestions(nextQuestions);

  await act(async () => {
    await result.current.reload(true);
  });
  expect(result.current.model!.questions[0]!.answer).toBe('外部写回的回答');

  // 3. 白板撤销历史应依然存在，可以撤回 [777, 888]，且不会覆盖外部新回答
  act(() => {
    result.current.undo();
  });
  expect(result.current.model!.boards.ai!.nodes['论文/Moss']).toEqual(originalPos);
  expect(result.current.model!.questions[0]!.answer).toBe('外部写回的回答');
});
