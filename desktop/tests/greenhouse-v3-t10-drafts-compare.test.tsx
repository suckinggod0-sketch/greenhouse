import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { exportComparisonMarkdown, extractCompareRow, fromSnapshot } from '../src/renderer/src/greenhouse-v2/model';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

test('extractCompareRow and exportComparisonMarkdown extract sections cleanly and escape pipes', () => {
  const snap = structuredClone(SAMPLE) as typeof SAMPLE;
  snap.papers.push({
    id: '论文/Test2026',
    kind: 'paper',
    short: 'Test 2026',
    title: '测试 | 竖线标题',
    en: 'Test Paper',
    year: 2026,
    venue: 'JMR',
    trees: ['ai'],
    pdf: '',
    kw: ['拟人化', '信任'],
    links: [],
    body: '',
    added: '2026-12-16'
  });
  snap.readings.push({
    id: '精读/Test2026-第1次-我',
    kind: 'reading',
    paper: '论文/Test2026',
    paperName: 'Test 2026',
    round: 1,
    by: '我',
    date: '2026-12-16',
    links: [],
    checked: [],
    md: [
      '# 第 1 次精读',
      '',
      '## 研究问题（想弄清什么）',
      '- AI 回应语气如何影响信任？',
      '',
      '## 核心主张',
      '**温暖语气**显著提升接纳意愿 〔p.4〕。',
      '',
      '## 理论机制',
      '- 社会存在感理论（Social Presence）',
      '',
      '## 研究怎么做的',
      '- 3 个线上实验（N = 640）',
      '',
      '## 局限与前提',
      '- 仅测试短时对话 | 缺少纵向追踪',
      '',
      '## 我的笔记',
      '> 这段不算进对比表'
    ].join('\n')
  });

  const model = fromSnapshot(snap as never);
  const row = extractCompareRow(model, '论文/Test2026');
  expect(row.question).toContain('AI 回应语气如何影响信任？');
  expect(row.claim).toContain('温暖语气显著提升接纳意愿');
  expect(row.claim).not.toContain('p.4');
  expect(row.theory).toContain('社会存在感理论');
  expect(row.method).toContain('N = 640');
  expect(row.limits).toContain('仅测试短时对话 | 缺少纵向追踪');

  const md = exportComparisonMarkdown([row]);
  expect(md).toContain('# 论文横向对比（1 篇）');
  expect(md).toContain('测试 \\| 竖线标题');
  expect(md).toContain('仅测试短时对话 \\| 缺少纵向追踪');
});

test('NotesView preserves default 划词笔记, migrates 导入-主标, edits drafts, and supports highlight-to-ask', async () => {
  const user = userEvent.setup();
  const snap = structuredClone(SAMPLE) as typeof SAMPLE;
  const source = createSampleSource(snap as never, {
    legacyItems: [
      { file: '旧想法/实验灵感.md', title: '旧版实验灵感', body: '# 旧版实验灵感\n\n来自旧版导入-主标的笔记。' }
    ]
  });
  const saveNote = vi.spyOn(source, 'greenhouseV2SaveNote');
  const deleteNote = vi.spyOn(source, 'greenhouseV2Delete');
  const saveQuestions = vi.spyOn(source, 'greenhouseV2SaveQuestions');
  const importLegacy = vi.spyOn(source, 'greenhouseV2LegacyImport');

  render(<V2App source={source} />);
  await screen.findByText('文献库鸟瞰');

  // 默认仍进入划词笔记，保证旧测试和日常行为不破坏
  await user.click(screen.getByRole('button', { name: /^笔记/ }));
  expect(screen.getByRole('tab', { name: '划词笔记' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('searchbox', { name: '搜笔记' })).toBeInTheDocument();

  // 切到「想法与草稿」，收编旧版「导入-主标」笔记
  await user.click(screen.getByRole('tab', { name: /想法与草稿/ }));
  const banner = await screen.findByRole('region', { name: '旧版笔记迁移提示' });
  expect(within(banner).getByText(/发现 1 份旧版「导入-主标」笔记/)).toBeInTheDocument();
  await user.click(within(banner).getByRole('button', { name: '一键收编到想法库' }));
  await waitFor(() => expect(importLegacy).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.queryByRole('region', { name: '旧版笔记迁移提示' })).toBeNull());
  expect(await screen.findByRole('heading', { level: 2, name: '旧版实验灵感' })).toBeInTheDocument();

  // 新建想法并编辑保存
  await user.click(screen.getByRole('button', { name: '＋ 新建想法' }));
  const editor = await screen.findByRole('textbox', { name: '草稿正文编辑器' });
  await user.clear(editor);
  await user.type(editor, '# 汇报提纲\n\n这段假设的调节变量需要继续检验。');
  await user.click(screen.getByRole('button', { name: '保存（Ctrl+S）' }));
  await waitFor(() => expect(saveNote).toHaveBeenCalled());
  expect(saveNote.mock.calls.at(-1)![0].body).toContain('这段假设的调节变量需要继续检验。');

  // 划词提问：在渲染后的草稿正文里选中一句，直接加入待问
  const mdBox = document.querySelector('.draft-md') as HTMLElement;
  expect(mdBox).not.toBeNull();
  const selSpy = vi.spyOn(window, 'getSelection').mockReturnValue({
    toString: () => '假设的调节变量'
  } as unknown as Selection);
  fireEvent.mouseUp(mdBox);
  const askRegion = await screen.findByRole('region', { name: '划词提问' });
  await user.click(within(askRegion).getByRole('button', { name: '针对选中文字提问' }));
  const qBox = within(askRegion).getByRole('textbox', { name: '提问内容' });
  await user.type(qBox, '应该用哪篇论文的量表来测？');
  await user.click(within(askRegion).getByRole('button', { name: '加入待问' }));
  await waitFor(() => expect(saveQuestions).toHaveBeenCalled());
  const addedQ = saveQuestions.mock.calls.at(-1)![0].at(-1)!;
  expect(addedQ).toMatchObject({ quote: '假设的调节变量', text: '应该用哪篇论文的量表来测？', status: 'todo' });
  selSpy.mockRestore();

  // 安全两步删除
  await user.click(screen.getByRole('button', { name: '删除' }));
  await user.click(screen.getByRole('button', { name: '确认删除' }));
  await waitFor(() => expect(deleteNote).toHaveBeenCalled());
});

test('CompareView renders side-by-side matrix, copies Markdown, and saves report draft', async () => {
  const user = userEvent.setup();
  const snap = structuredClone(SAMPLE) as typeof SAMPLE;
  const source = createSampleSource(snap as never);
  const saveNote = vi.spyOn(source, 'greenhouseV2SaveNote');

  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText }
  });

  render(<V2App source={source} />);
  await screen.findByText('文献库鸟瞰');

  await user.click(screen.getByRole('button', { name: /^横向对比/ }));
  const table = await screen.findByRole('table');
  expect(within(table).getByText('研究问题')).toBeInTheDocument();
  expect(within(table).getByText('核心主张 / 结论')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: '复制对比表（Markdown）' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  expect(writeText.mock.calls[0]![0]).toContain('# 论文横向对比（');

  await user.click(screen.getByRole('button', { name: '存成汇报草稿' }));
  await waitFor(() => expect(saveNote).toHaveBeenCalled());
  const saved = saveNote.mock.calls.at(-1)![0];
  expect(saved.kind).toBe('idea');
  expect(saved.title).toMatch(/^横向对比_/);
  expect(saved.body).toContain('| 论文 | 年份 / 期刊 |');
});
