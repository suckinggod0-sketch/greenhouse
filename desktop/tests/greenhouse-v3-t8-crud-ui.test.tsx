import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { V2Snapshot } from '../src/shared/contracts';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

describe('T8: sidebar compact rootbar, theme rail order & full CRUD', () => {
  test('sidebar omits bloated .fmt and TreeManagerModal creates, renames, recolors and deletes trees', async () => {
    const user = userEvent.setup();
    const source = createSampleSource();
    const saveTrees = vi.spyOn(source, 'greenhouseV2SaveTrees');
    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');

    expect(document.querySelector('#gh2 .side .fmt')).toBeNull();
    expect(document.querySelector('#gh2 .side .rootbar .rootpath')).not.toBeNull();

    const boardNav = screen.getByRole('navigation', { name: '白板' });
    await user.click(within(boardNav).getByRole('button', { name: '管理' }));
    const dialog = screen.getByRole('dialog');

    // 新建一棵树
    await user.type(within(dialog).getByRole('textbox', { name: /新建.*名称/ }), '服务设计');
    await user.click(within(dialog).getByRole('button', { name: '新建' }));
    await waitFor(() => expect(saveTrees).toHaveBeenCalled());
    expect(within(boardNav).getByRole('button', { name: /服务设计/ })).toBeInTheDocument();

    // 改名 + 换色
    const nameInput = within(dialog).getByRole('textbox', { name: '树名 服务设计' });
    await user.clear(nameInput);
    await user.type(nameInput, '服务创新');
    const row = nameInput.closest('.tree-row') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: '颜色 #7FB7FF' }));
    await user.click(within(dialog).getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(within(boardNav).getByRole('button', { name: /服务创新/ })).toBeInTheDocument());

    // 再打开管理并删除「服务创新」
    await user.click(within(boardNav).getByRole('button', { name: '管理' }));
    const dialog2 = screen.getByRole('dialog');
    const row2 = within(dialog2).getByRole('textbox', { name: '树名 服务创新' }).closest('.tree-row') as HTMLElement;
    await user.click(within(row2).getByRole('button', { name: '删除' }));
    await user.click(within(row2).getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(within(boardNav).queryByRole('button', { name: /服务创新/ })).toBeNull());
  });

  test('LibraryView creates paper with local PDF picker and opens PaperSheet', async () => {
    const user = userEvent.setup();
    const source = createSampleSource(undefined, { chosenPdf: 'E:\\MyPDFs\\chosen-paper.pdf' });
    const savePaper = vi.spyOn(source, 'greenhouseV2SavePaper');
    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');

    await user.click(screen.getByRole('button', { name: /论文库/ }));
    await user.click(screen.getByRole('button', { name: '＋ 新建论文' }));
    const modal = screen.getByRole('dialog');
    await user.type(within(modal).getByRole('textbox', { name: '条目标题' }), '机器人服务中的拟人化悖论');
    await user.type(within(modal).getByRole('textbox', { name: '条目年份' }), '2026');
    await user.type(within(modal).getByRole('textbox', { name: '条目关键词' }), '拟人化、服务失败');
    await user.click(within(modal).getByRole('button', { name: '选择本地 PDF' }));
    expect(within(modal).getByRole('textbox', { name: 'PDF 路径' })).toHaveValue('E:\\MyPDFs\\chosen-paper.pdf');
    await user.click(within(modal).getByRole('button', { name: '新建' }));

    await waitFor(() => expect(savePaper).toHaveBeenCalled());
    const saved = savePaper.mock.calls.at(-1)![0];
    expect(saved.title).toBe('机器人服务中的拟人化悖论');
    expect(saved.year).toBe(2026);
    expect(saved.kw).toEqual(['拟人化', '服务失败']);
    expect(saved.pdf).toBe('E:\\MyPDFs\\chosen-paper.pdf');

    const sheet = await screen.findByRole('dialog', { name: '论文' });
    expect(within(sheet).getByRole('heading', { name: '机器人服务中的拟人化悖论' })).toBeInTheDocument();
  });

  test('PaperSheet reorders right rail, collapses >5 links, edits metadata & reading md, and deletes safely', async () => {
    const user = userEvent.setup();
    const snap = structuredClone(SAMPLE) as unknown as V2Snapshot;
    const sr = snap.papers.find(p => p.id === '论文/Pollen 2021')!;
    // 给 Pollen 2021 加够 6 条连线（合并原有共 >=6 条），验证默认折叠
    sr.links = [
      ...sr.links,
      { to: '论文/Seedlight', why: '同一理论' },
      { to: '论文/Moss', why: '同一机制' },
      { to: '论文/Sprout 2023', why: '结论一致' },
      { to: '论文/Fern Log', why: '结论相反' },
      { to: '想法/为什么AI犯错少挨骂', why: '想法来源' }
    ];
    const source = createSampleSource(snap);
    const savePaper = vi.spyOn(source, 'greenhouseV2SavePaper');
    const saveReading = vi.spyOn(source, 'greenhouseV2SaveReading');
    const delSpy = vi.spyOn(source, 'greenhouseV2Delete');

    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');
    await user.click(screen.getByRole('button', { name: /论文库/ }));
    await user.type(screen.getByRole('searchbox', { name: '搜论文' }), 'Pollen');
    await user.click(screen.getAllByText('花粉收集器与花期观察')[0]!);
    const sheet = await screen.findByRole('dialog', { name: '论文' });

    // 右栏顺序：我的笔记、我的问题 排在 连线 之前
    const rail = sheet.querySelector('aside.prail') as HTMLElement;
    const heads = Array.from(rail.querySelectorAll('h6')).map(h => h.textContent ?? '');
    expect(heads[0]).toMatch(/^我的笔记/);
    expect(heads[1]).toMatch(/^我的问题/);
    expect(heads[2]).toMatch(/^连线/);

    // 超过 5 条连线默认折叠，可点「展开全部」
    const expandBtn = within(rail).getByRole('button', { name: /展开全部 \d+ 条连线/ });
    await user.click(expandBtn);
    expect(within(rail).getByRole('button', { name: '收起连线' })).toBeInTheDocument();

    // 编辑条目元数据
    await user.click(within(sheet).getByRole('button', { name: '编辑信息' }));
    const metaModal = screen.getAllByRole('dialog').find(d => d !== sheet) as HTMLElement;
    const venueInput = within(metaModal).getByRole('textbox', { name: '期刊或来源' });
    await user.clear(venueInput);
    await user.type(venueInput, 'Journal of Consumer Research');
    await user.click(within(metaModal).getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(savePaper).toHaveBeenCalled());
    expect(savePaper.mock.calls.at(-1)![0].venue).toBe('Journal of Consumer Research');

    // 编辑精读正文并保存
    await user.click(within(sheet).getByRole('button', { name: '编辑正文' }));
    const editor = within(sheet).getByRole('textbox', { name: '编辑精读正文' }) as HTMLTextAreaElement;
    await user.clear(editor);
    await user.type(editor, '# 改写后的精读\n\n## 我的复盘\n亲手补充的观察。');
    await user.click(within(sheet).getByRole('button', { name: '保存（Ctrl+S）' }));
    await waitFor(() => expect(saveReading).toHaveBeenCalled());
    expect(await within(sheet).findByText('亲手补充的观察。')).toBeInTheDocument();

    // 安全删除论文（需确认）
    await user.click(within(rail).getByRole('button', { name: '删除这篇论文' }));
    await user.click(within(rail).getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(delSpy).toHaveBeenCalled());
    expect(screen.queryByRole('dialog', { name: '论文' })).toBeNull();
  });
});
