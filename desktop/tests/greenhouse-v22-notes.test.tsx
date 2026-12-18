import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { addAnnotation, annotationsOf, editAnnotation, removeAnnotation, stripAnnIds } from '../src/renderer/src/greenhouse-v2/annotations';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

const BODY = '# 第 1 次精读\n\n## 查新\n它占住的是样方间距。〔p.11〕\n\n## 我的笔记\n\n先写的一段话\n\n> 老写法的引用 〔p.3〕\n\n老写法的看法\n\n## 附录\n别动我\n';

test('annotations live in 我的笔记 only; old entries are read; body and later sections are untouched', () => {
  const old = annotationsOf(BODY);
  expect(old).toHaveLength(1);
  expect(old[0]).toMatchObject({ quote: '老写法的引用', page: 3, text: '老写法的看法' });
  const added = addAnnotation(BODY, { id: 'abc', date: '2026-12-08', page: 11, quote: '样方间距', text: '真的吗？' });
  expect(added.startsWith('# 第 1 次精读\n\n## 查新\n它占住的是样方间距。〔p.11〕\n\n## 我的笔记\n\n先写的一段话\n\n')).toBe(true);
  expect(added).toContain('### 批注 2026-12-08 〔p.11〕 <!-- n:abc -->\n> 样方间距\n\n真的吗？');
  expect(added.endsWith('\n## 附录\n别动我\n')).toBe(true);
  const items = annotationsOf(added);
  expect(items.map(a => a.text)).toEqual(['老写法的看法', '真的吗？']);
  const edited = editAnnotation(added, 'abc', '改过了');
  expect(annotationsOf(edited)[1]!.text).toBe('改过了');
  const gone = removeAnnotation(edited, 'abc');
  expect(annotationsOf(gone).map(a => a.text)).toEqual(['老写法的看法']);
  expect(gone).toContain('先写的一段话');
  expect(stripAnnIds(added)).not.toContain('<!--');
  // 没有这一节：加在末尾
  expect(addAnnotation('# x\n\n正文\n', { id: 'z', date: '', page: null, quote: 'q', text: 't' })).toBe('# x\n\n正文\n\n## 我的笔记\n\n### 批注 <!-- n:z -->\n> q\n\nt\n');
});

function seeded() {
  const snap = structuredClone(SAMPLE) as typeof SAMPLE;
  const r = snap.readings.find(x => x.paper === '论文/Pollen 2021')!;
  r.md = addAnnotation(r.md, { id: 'n1', date: '2026-12-01', page: 11, quote: '样方间距', text: '这个效应稳不稳？' });
  return createSampleSource(snap as never);
}

test('right rail: an annotation highlights its sentence, can be edited, turned into a question, and is listed on 笔记', async () => {
  const user = userEvent.setup();
  const source = seeded();
  const saveReading = vi.spyOn(source, 'greenhouseV2SaveReading');
  render(<V2App source={source} />);
  await screen.findByText('文献库鸟瞰');

  await user.click(screen.getByRole('button', { name: /^笔记/ }));
  const item = await screen.findByRole('button', { name: /这个效应稳不稳？/ });
  await user.click(item);
  const sheet = await screen.findByRole('dialog', { name: '论文' });
  await waitFor(() => expect(sheet.querySelector('mark.an[data-nid="n1"]')).not.toBeNull());
  expect(sheet.querySelector('mark.an')!.textContent).toBe('样方间距');

  const rail = sheet.querySelector('aside.prail') as HTMLElement;
  expect(within(rail).getByText('我的笔记 · 1')).toBeInTheDocument();
  const note = rail.querySelector('.ritem[data-nid="n1"]') as HTMLElement;
  await user.click(within(note).getByRole('button', { name: '改' }));
  const box = within(rail).getByRole('textbox', { name: '改这一条' });
  await user.clear(box);
  await user.type(box, '换个说法');
  await user.click(within(rail).getByRole('button', { name: '存' }));
  await waitFor(() => expect(saveReading).toHaveBeenCalled());
  expect(saveReading.mock.calls.at(-1)![0].md).toContain('<!-- n:n1 -->\n> 样方间距\n\n换个说法');

  await user.click(within(rail.querySelector('.ritem[data-nid="n1"]') as HTMLElement).getByRole('button', { name: '转成问题' }));
  expect(within(rail).getByText('我的笔记 · 0')).toBeInTheDocument();
  expect(within(rail).getByText(/我的问题 · 2/)).toBeInTheDocument();
  expect(within(rail).getAllByRole('button', { name: /换个说法/ })).toHaveLength(1);

  // 问题也能删
  const qItem = within(rail).getByRole('button', { name: /换个说法/ }).closest('.ritem') as HTMLElement;
  await user.click(within(qItem).getByRole('button', { name: '删' }));
  expect(within(rail).getByText(/我的问题 · 1/)).toBeInTheDocument();
});

test('saving questions sends the stamp read at load time; a merged answer from outside replaces the in-app list', async () => {
  const user = userEvent.setup();
  const snap = structuredClone(SAMPLE) as typeof SAMPLE & { questionsStamp?: string };
  snap.questionsStamp = 'qs-1';
  const source = createSampleSource(snap as never);
  const real = source.greenhouseV2SaveQuestions;
  const save = vi.spyOn(source, 'greenhouseV2SaveQuestions').mockImplementation(async (questions, base) => {
    const res = await real(questions, base);
    // 外面（助手）同时给 q2 写了答案：后端合并好返回
    const merged = questions.map(q => (q.id === 'q2' ? { ...q, answer: '外面写的', status: 'done' as const } : q));
    return { ...res, questionsStamp: 'qs-2', merged };
  });
  render(<V2App source={source} />);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', { name: /^问题/ }));
  const tree = screen.getByRole('region', { name: '温室植物' });
  await user.click(within(tree).getByRole('button', { name: /^雨后叶片/ }));
  await user.click(within(tree).getByRole('button', { name: '不满意，再问一次' }));
  await user.click(within(tree).getByRole('button', { name: '确认清空并重问' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(save.mock.calls[0]![1]).toBe('qs-1');
  expect(await screen.findByText('问题文件在外面改过，已经和你这边的改动合并好了')).toBeInTheDocument();
  expect(screen.getByText(/一共待问 2 条、已答 1 条/)).toBeInTheDocument();
  // 下一次保存带的是新的指纹；合并进来的答案也能再问一次
  await user.click(within(tree).getByRole('button', { name: /^花粉收集器/ }));
  await user.click(within(tree).getByRole('button', { name: '不满意，再问一次' }));
  await user.click(within(tree).getByRole('button', { name: '确认清空并重问' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(save.mock.calls[1]![1]).toBe('qs-2');
});
