import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import type { V2Snapshot } from '../src/shared/contracts';
import { Root } from '../src/renderer/src/Root';
import {
  allLinks, fromSnapshot, newReadingTemplate, packText, parseAnswers, progress, readInboxFile, renderMarkdown, safeStem, toggleTask
} from '../src/renderer/src/greenhouse-v2/model';
import { createSampleSource, persistDiff } from '../src/renderer/src/greenhouse-v2/source';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

const sample = () => structuredClone(SAMPLE) as unknown as V2Snapshot;

test('answers split like the prototype parseAnswers', () => {
  expect(parseAnswers('好的：\n**答 1：** 是分组。\n第二行\n## 答2. 测的\n> 答 3） 不知道\n答 9：超出', 3)).toEqual({ 1: '是分组。\n第二行', 2: '测的', 3: '不知道' });
  expect(parseAnswers('没有格式', 2)).toEqual({});
});

test('model helpers: links, progress, markdown, file names', () => {
  const m = fromSnapshot(sample());
  expect(allLinks(m)).toHaveLength(8);
  const second = m.readings.find(r => r.id === '精读/Seedlight-第2次-观察员乙')!;
  expect(progress(second)).toEqual({ done: 2, all: 5 });
  expect(toggleTask(second.md, 2, true)).toContain('- [x] RQ2');
  const first = m.readings.find(r => r.id === '精读/Seedlight-第1次-观察员甲')!;
  expect(progress(first).done).toBe(3);
  expect(progress(first).all).toBeGreaterThan(5);
  const html = renderMarkdown('## 查新\n占住了〔p.11〕\n\n<script>alert(1)</script>\n\n| a | b |\n|---|---|\n| 1 | 2 |');
  expect(html).toContain('data-pg="11"');
  expect(html).toContain('<table>');
  expect(html).not.toContain('<script>');
  expect(safeStem('a/b:c?')).toBe('a b c');
  // 跟后端一样：Windows 设备名后面加下划线
  expect(safeStem('CON')).toBe('CON_');
  expect(safeStem('nul.txt')).toBe('nul.txt_');
  expect(safeStem('Console')).toBe('Console');
  expect(readInboxFile('x.md', '---\na: 1\n---\n# 标题\n\n## 一\n## 二\n')).toMatchObject({ title: '标题', sections: 2 });
});

test('task boxes map to the rendered check boxes, so a click flips the right line', () => {
  // 画出来 6 个框：一、一下面、二（* [X]）、三（1. [ ]）、引用里、四；空的「- [ ] 」和代码块里的不画
  const text = ['## 核对清单', '- [ ] 一', '  - [ ] 一下面', '* [X] 二', '- [ ] ', '1. [ ] 三', '', '```', '- [ ] 代码里', '```', '> - [ ] 引用里', '- [x] 四'].join('\n');
  const boxes = new DOMParser().parseFromString(renderMarkdown(text), 'text/html').querySelectorAll('input[type=checkbox]');
  expect(boxes).toHaveLength(6);
  expect(progress({ md: text, checked: [] } as never)).toEqual({ done: 2, all: 6 });
  // 以前第 2 个框（缩进的「一下面」）会改到空的「- [ ] 」那行
  expect(toggleTask(text, 1, true)).toBe(text.replace('  - [ ] 一下面', '  - [x] 一下面'));
  expect(toggleTask(text, 2, false)).toBe(text.replace('* [X] 二', '* [ ] 二'));
  expect(toggleTask(text, 3, true)).toBe(text.replace('1. [ ] 三', '1. [x] 三'));
  expect(toggleTask(text, 4, true)).toBe(text.replace('> - [ ] 引用里', '> - [x] 引用里'));
  expect(toggleTask(text, 5, false)).toBe(text.replace('- [x] 四', '- [ ] 四'));
  expect(toggleTask(text, 6, true)).toBe(text);
  // 新建精读的模板只有一个空的「- [ ] 」：没有框，也就不算「还没核对完」
  expect(progress({ md: newReadingTemplate(2), checked: [] } as never)).toEqual({ done: 0, all: 0 });
});

test('pack text numbers questions and can attach the reading notes', () => {
  const m = fromSnapshot(sample());
  const text = packText(m, ['q1', 'q2'], true);
  expect(text).toContain('## 问 1');
  expect(text).toContain('PDF 第 11 页');
  expect(text).toContain('# 附：这几篇的精读笔记');
  expect(text.trim().endsWith('每条另起一行开头。')).toBe(true);
});

test('persistDiff writes only what changed, papers before readings, deletes last', async () => {
  const source = createSampleSource();
  const calls: string[] = [];
  for (const key of Object.keys(source) as (keyof typeof source)[]) {
    const original = source[key] as (...args: unknown[]) => unknown;
    (source as unknown as Record<string, unknown>)[key] = vi.fn((...args: unknown[]) => { calls.push(String(key)); return original(...args); });
  }
  const before = fromSnapshot(sample());
  const after = structuredClone(before);
  after.papers.push({ id: '论文/新的', short: '新的', title: '新的', en: '', year: null, venue: '', trees: ['ai'], pdf: '', kw: [], links: [], added: '2026-12-01' });
  after.readings.push({ id: '精读/新的-第1次-我', paper: '论文/新的', round: 1, by: '我', date: '2026-12-01', links: [], checked: [], md: '# 第 1 次' });
  after.notes = after.notes.filter(n => n.kind !== 'log');
  after.boards.ai!.nodes.root = [1, 2];
  await persistDiff(source, before, after);
  expect(calls.slice(0, 3)).toEqual(['greenhouseV2SavePaper', 'greenhouseV2SaveReading', 'greenhouseV2Delete']);
  // 连线少了一条（日志删了），白板里给 Obsidian 看的连线副本也跟着更新
  expect(new Set(calls.slice(3))).toEqual(new Set(['greenhouseV2SaveBoard']));
});

test('removing the last link on a board also clears it from the .canvas copy', async () => {
  const source = createSampleSource();
  const saveBoard = vi.spyOn(source, 'greenhouseV2SaveBoard');
  const before = fromSnapshot(sample());
  before.boards.phd!.nodes = { root: [0, 0], '论文/Moss': [10, 10], '论文/Seedlight': [300, 10] };
  const after = structuredClone(before);
  // 「同一机制」这条线（Seedlight → Moss）是 phd 白板上唯一的一条；删掉它，phd 的 .canvas 也要重写成没有线
  const owner = after.papers.find(p => p.id === '论文/Seedlight')!;
  owner.links = owner.links.filter(l => l.to !== '论文/Moss');
  await persistDiff(source, before, after);
  const phd = saveBoard.mock.calls.find(([board]) => board.tree === 'phd');
  expect(phd?.[0].links).toEqual([]);
  // 没受影响的白板不重写
  expect(saveBoard.mock.calls.some(([board]) => board.tree === 'humor')).toBe(false);
});

test('root opens the v2 greenhouse by default', async () => {
  render(<Root bridge={undefined} />);
  expect(await screen.findByRole('heading', { name: '鸟瞰' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /论文库/ })).toBeInTheDocument();
});

test('home, library, paper sheet, checks and undo write through the source', async () => {
  const user = userEvent.setup();
  const source = createSampleSource();
  const saveReading = vi.spyOn(source, 'greenhouseV2SaveReading');
  render(<V2App source={source} />);
  expect(await screen.findByText('文献库鸟瞰')).toBeInTheDocument();
  expect(screen.getByText('最近在做')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /论文库/ }));
  // 论文库：每棵树一叠，点开才摊开（3 叠：观察工具那叠是空的就不出现）
  expect(screen.getAllByRole('button', { name: /^展开 / })).toHaveLength(2);
  await user.click(screen.getByRole('button', { name: /^展开 温室植物/ }));
  await user.click(screen.getByText('苔藓在不同遮阴条件下的覆盖变化'));
  const sheet = await screen.findByRole('dialog', { name: '论文' });
  expect(within(sheet).getByRole('tab', { name: /第 1 次精读/ })).toBeInTheDocument();
  const checks = within(sheet).getAllByRole('button', { name: '核对过了' });
  const open = checks.find(c => c.getAttribute('aria-pressed') === 'false')!;
  await user.click(open);
  await waitFor(() => expect(saveReading).toHaveBeenCalledTimes(1));
  expect(saveReading.mock.calls[0]![0].checked).toHaveLength(2);
  await act(async () => { await user.keyboard('{Control>}z{/Control}'); });
  await waitFor(() => expect(saveReading).toHaveBeenCalledTimes(2));
  expect(saveReading.mock.calls[1]![0].checked).toHaveLength(1);
  await user.click(within(sheet).getByRole('button', { name: '关闭' }));
  await user.click(screen.getByRole('button', { name: /论文库/ }));
  await user.type(screen.getByRole('searchbox', { name: '搜论文' }), 'Pollen');
  await user.click(screen.getAllByText('花粉收集器与花期观察')[0]!);
  expect(await screen.findByRole('button', { name: 'PDF p.11' })).toBeInTheDocument();
});

test('questions: pack, paste answers back, and they move to 已答', async () => {
  const user = userEvent.setup();
  const source = createSampleSource();
  const saveQuestions = vi.spyOn(source, 'greenhouseV2SaveQuestions');
  render(<V2App source={source} />);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', { name: /^问题/ }));
  await user.click(screen.getByRole('button', { name: '全部待问' }));
  await user.click(screen.getByRole('button', { name: '打包给 AI（2）' }));
  const pack = screen.getByRole('textbox', { name: '打包好的文字' }) as HTMLTextAreaElement;
  expect(pack.value).toContain('## 问 2');
  await user.click(screen.getByRole('button', { name: '关闭' }));
  await user.click(screen.getByRole('button', { name: '粘贴 AI 的回答' }));
  const area = screen.getByRole('textbox', { name: 'AI 的回答' });
  await user.click(area);
  await user.paste('答 1：是分组。\n答 2：没人测过。');
  expect(screen.getByText('认出了 2 条回答，共 2 个问题')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '填回去' }));
  await waitFor(() => expect(saveQuestions).toHaveBeenCalled());
  const saved = saveQuestions.mock.calls.at(-1)![0];
  expect(saved.filter(q => q.status === 'done')).toHaveLength(3);
  expect(saved.find(q => q.id === 'q2')!.answer).toBe('没人测过。');
  expect(screen.getByText(/一共待问 0 条、已答 3 条/)).toBeInTheDocument();
});

test('check boxes only go on claim sections; numbering matches the DOM walker', async () => {
  const { claimMap, claimElements, markdownChunks, isClaimSection } = await import('../src/renderer/src/greenhouse-v2/model');
  const md = [
    '# 某论文', '前言段不编号', '',
    '## 元数据', '| 字段 | 值 |', '|---|---|', '| 年份 | 2006 |', '| 期刊 | X |', '',
    '## 结论', '- 结论一', '- 结论二', '',
    '## 机制', '中介是A。', '',
    '## RQ', '1. RQ1', '2. RQ2', '',
    '## 引用', '- Kruger, 2006', '',
    '## 导入说明', '从 PDF 导入。', '',
    '## 发现', '| 研究 | 结果 |', '|---|---|', '| S1 | 显著 |'
  ].join('\n');
  const map = claimMap(md);
  expect(map.items).toBe(10);
  expect(map.claims).toEqual([2, 3, 4, 5, 6, 9]);
  const box = document.createElement('div');
  box.innerHTML = markdownChunks(md, 3).join('');
  const walked = claimElements(box);
  expect(walked.map(i => i.index)).toEqual(Array.from({ length: 10 }, (_, k) => k));
  expect(walked.filter(i => i.claim).map(i => i.index)).toEqual(map.claims);
  expect(walked.filter(i => i.claim).map(i => i.el.textContent?.replace(/\s+/g, ''))).toEqual(['结论一', '结论二', '中介是A。', 'RQ1', 'RQ2', 'S1显著']);
  for (const title of ['元数据', '引用', '导入说明', '参考文献', 'Metadata']) expect(isClaimSection(title)).toBe(false);
  for (const title of ['结论', '机制', 'RQ', '假设', '发现', '三句话结论']) expect(isClaimSection(title)).toBe(true);
});

test('history: each page, paper, board and question page is one step; closing a paper goes back to before it', async () => {
  const h = await import('../src/renderer/src/greenhouse-v2/history');
  let s = h.startHistory({ name: 'home' });
  s = h.push(s, { view: { name: 'lib' }, sheet: null });
  s = h.push(s, { view: { name: 'lib' }, sheet: { paper: 'A', reading: null } });
  s = h.replace(s, { view: { name: 'lib' }, sheet: { paper: 'A', reading: 'r2' } });
  expect(s.stack).toHaveLength(3);
  s = h.push(s, { view: { name: 'lib' }, sheet: { paper: 'B', reading: null } });
  s = h.closeSheet(s);
  expect(h.here(s)).toEqual({ view: { name: 'lib' }, sheet: null });
  s = h.forward(s);
  expect(h.here(s).sheet?.paper).toBe('A');
  s = h.push(s, { view: { name: 'ask' }, sheet: null });
  expect(h.canForward(s)).toBe(false);
  s = h.back(s);
  expect(h.here(s).sheet).toEqual({ paper: 'A', reading: 'r2' });
  expect(h.push(s, h.here(s))).toBe(s);
});

test('back / forward from the arrows, Alt+arrows and mouse side buttons', async () => {
  const user = userEvent.setup();
  render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');
  const backBtn = screen.getByRole('button', { name: '后退' });
  expect(backBtn).toBeDisabled();
  await user.click(screen.getByRole('button', { name: /论文库/ }));
  await user.click(screen.getByRole('button', { name: /^展开 温室植物/ }));
  await user.click(screen.getByText('苔藓在不同遮阴条件下的覆盖变化'));
  await screen.findByRole('dialog', { name: '论文' });
  // 关闭论文：回到论文库
  await user.click(within(screen.getByRole('dialog', { name: '论文' })).getByRole('button', { name: '关闭' }));
  expect(screen.queryByRole('dialog', { name: '论文' })).toBeNull();
  expect(screen.getByRole('searchbox', { name: '搜论文' })).toBeInTheDocument();
  // Alt+→ 重新打开，Alt+← 再关掉
  await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
  expect(await screen.findByRole('dialog', { name: '论文' })).toBeInTheDocument();
  await user.keyboard('{Alt>}{ArrowLeft}{/Alt}');
  expect(screen.queryByRole('dialog', { name: '论文' })).toBeNull();
  // 鸟瞰 ← 论文库：侧键 3 后退，4 前进
  act(() => { window.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true })); });
  expect(await screen.findByText('文献库鸟瞰')).toBeInTheDocument();
  act(() => { window.dispatchEvent(new MouseEvent('mouseup', { button: 4, bubbles: true })); });
  await waitFor(() => expect(screen.queryByText('文献库鸟瞰')).toBeNull());
  // 左上角箭头
  await user.click(screen.getByRole('button', { name: '后退' }));
  expect(await screen.findByText('文献库鸟瞰')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '前进' }));
  await waitFor(() => expect(screen.queryByText('文献库鸟瞰')).toBeNull());
});

test('standalone greenhouse launches directly without 学习管家 or 旧版温室', async () => {
  render(<Root bridge={createSampleSource() as unknown as import('../src/shared/contracts').GreenhouseAPI} />);
  await screen.findByText('文献库鸟瞰');
  expect(screen.queryByRole('button', { name: '旧版温室' })).toBeNull();
  expect(screen.queryByRole('button', { name: '学习管家' })).toBeNull();
});
