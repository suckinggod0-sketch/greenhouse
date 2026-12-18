import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';
import type { V2Snapshot } from '../src/shared/contracts';
import { fromSnapshot, packText, parseAnswers } from '../src/renderer/src/greenhouse-v2/model';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

function seedT5(): V2Snapshot {
  const s = structuredClone(SAMPLE) as unknown as V2Snapshot;
  // 给 Pollen 2021 的 en 加上年份，并在它的第 2 次精读加一轮新精读，用于测年份去重与按轮次附精读
  const sr = s.papers.find(p => p.id === '论文/Pollen 2021')!;
  sr.en = 'Pollen & Sarial-Abi (2021) - When Algorithms Fail';
  s.readings.push({
    id: '精读/Pollen 2021-第2次-我',
    paper: '论文/Pollen 2021',
    round: 2,
    by: '我',
    date: '2026-12-02',
    links: [],
    checked: [],
    md: '# 第 2 次精读\n\n## 我的复核\n第二轮精读的独有内容。'
  });
  return s;
}

describe('T5: parseAnswers and packText', () => {
  test('parseAnswers supports numbered lists, A1, Q1, markdown headers, and ignores code fences', () => {
    expect(parseAnswers('1. 第一条\n\n2、第二条\n```md\n1. 代码块里的不算\n```', 2)).toEqual({
      1: '第一条',
      2: '第二条\n```md\n1. 代码块里的不算\n```'
    });
    expect(parseAnswers('1. 第一条\n1.5 倍不会拆断\n2、第二条\n3) 第三条', 3)).toEqual({
      1: '第一条\n1.5 倍不会拆断',
      2: '第二条',
      3: '第三条'
    });
    expect(parseAnswers('1. 第一条\n2、第二条\n3) 第三条', 3)).toEqual({
      1: '第一条',
      2: '第二条',
      3: '第三条'
    });
    expect(parseAnswers('A1: 第一条\n**Answer 2:** 第二条', 2)).toEqual({
      1: '第一条',
      2: '第二条'
    });
    expect(parseAnswers('### 回答 1\n这是第一条\n**答 2：** 这是第二条', 2)).toEqual({
      1: '这是第一条',
      2: '这是第二条'
    });
    expect(parseAnswers('Q1：问题一的回答\nQ2: 问题二的回答', 2)).toEqual({
      1: '问题一的回答',
      2: '问题二的回答'
    });
    expect(parseAnswers('这是一段普通话，没有任何编号', 2)).toEqual({});
  });

  test('packText deduplicates year, attaches follow-up parent Q&A, and defaults to referenced reading round only', () => {
    const m = fromSnapshot(seedT5());
    // 加一条追问
    m.questions.push({
      id: 'qfollow',
      paper: '论文/Pollen 2021',
      reading: '精读/Pollen 2021-第1次-观察员甲',
      page: 11,
      date: '2026-12-03',
      quote: '雨天需要收回采样纸',
      text: '怎样记录降水量？',
      answer: '',
      status: 'todo',
      follow: 'q3'
    });
    const textSingle = packText(m, ['q2', 'qfollow'], { withNotes: true, allRounds: false });
    expect(textSingle).toContain('论文：Pollen & Sarial-Abi (2021) - When Algorithms Fail\n');
    expect(textSingle).not.toContain('(2021) - When Algorithms Fail（2021）');
    expect(textSingle).toContain('追问自上一轮问题：从什么时候开始计时？');
    expect(textSingle).toContain('上一轮回答：从雨停时开始');
    expect(textSingle).toContain('第 1 次精读（观察员甲）');
    expect(textSingle).not.toContain('第二轮精读的独有内容');

    const textAll = packText(m, ['q2'], { withNotes: true, allRounds: true });
    expect(textAll).toContain('第 1 次精读（观察员甲）');
    expect(textAll).toContain('第二轮精读的独有内容');
  });
});

describe('T5: AskView lastPack persistence, preview, and QItem CRUD', () => {
  test('lastPack survives view navigation and PasteModal shows per-question match previews', async () => {
    const user = userEvent.setup();
    const source = createSampleSource(seedT5());
    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');
    await user.click(screen.getByRole('button', { name: /^问题/ }));
    await user.click(screen.getByRole('button', { name: '全部待问' }));
    await user.click(screen.getByRole('button', { name: '打包给 AI（2）' }));
    const packDialog = screen.getByRole('dialog');
    // 有多轮精读时，出现切换全部轮次的勾选框
    const allRoundsCheck = within(packDialog).getByRole('checkbox', { name: /附上全部轮次精读/ });
    expect(allRoundsCheck).not.toBeChecked();
    expect((within(packDialog).getByRole('textbox', { name: '打包好的文字' }) as HTMLTextAreaElement).value).not.toContain('第二轮精读的独有内容');
    await user.click(allRoundsCheck);
    expect((within(packDialog).getByRole('textbox', { name: '打包好的文字' }) as HTMLTextAreaElement).value).toContain('第二轮精读的独有内容');
    await user.click(within(packDialog).getByRole('button', { name: '关闭' }));

    // 切去论文库再切回问题页：lastPack 仍在
    await user.click(screen.getByRole('button', { name: /论文库/ }));
    expect(screen.getByRole('searchbox', { name: '搜论文' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^问题/ }));

    await user.click(screen.getByRole('button', { name: '粘贴 AI 的回答' }));
    const pasteDialog = screen.getByRole('dialog');
    expect(within(pasteDialog).queryByText(/没找到上次打包记录/)).toBeNull();
    const area = within(pasteDialog).getByRole('textbox', { name: 'AI 的回答' });
    await user.click(area);
    await user.paste('1. 第一条预览内容\n');
    expect(within(pasteDialog).getByText(/✓ 答 1：第一条预览内容/)).toBeInTheDocument();
    expect(within(pasteDialog).getByText('未识别到对应回答')).toBeInTheDocument();
  });

  test('QItem renders markdown answer, edits text, re-asks with confirmation/follow-up, and deletes safely', async () => {
    const user = userEvent.setup();
    const snap = seedT5();
    const q3 = snap.questions.find(q => q.id === 'q3')!;
    q3.answer = '**关键结论**：操纵分两步：\n\n- 名字叫 Alex\n- 配卡通头像';
    const source = createSampleSource(snap);
    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');
    await user.click(screen.getByRole('button', { name: /^问题/ }));

    const ai = screen.getByRole('region', { name: '温室植物' });
    const sproutBtn = within(ai).getByRole('button', { name: /^雨后叶片/ });
    await user.click(sproutBtn);
    const region = within(ai).getByRole('region', { name: /雨后叶片/ });

    // Markdown 渲染
    expect(region.querySelector('.qa-md strong')?.textContent).toBe('关键结论');
    expect(region.querySelectorAll('.qa-md li')).toHaveLength(2);

    // 内联编辑问题
    await user.click(within(region).getByRole('button', { name: '编辑' }));
    const editBox = within(region).getByRole('textbox', { name: '编辑问题' });
    await user.clear(editBox);
    await user.type(editBox, '改写后的拟人化问题');
    await user.click(within(region).getByRole('button', { name: '保存' }));
    expect(await within(region).findByText('改写后的拟人化问题')).toBeInTheDocument();

    // 「不满意，再问一次」不直接清空旧回答，而是弹出选择
    await user.click(within(region).getByRole('button', { name: '不满意，再问一次' }));
    expect(within(region).getByText('关键结论')).toBeInTheDocument();
    await user.click(within(region).getByRole('button', { name: '保留旧答，新建追问' }));
    await waitFor(() => expect(within(region).getAllByText('追问').length).toBeGreaterThanOrEqual(1));
    expect(within(region).getByText('关键结论')).toBeInTheDocument();

    // 删除新创建的追问：二次确认后删除
    const qiList = region.querySelectorAll('.qi');
    expect(qiList).toHaveLength(2);
    const followCard = region.querySelector('.qi.follow') as HTMLElement;
    await user.click(within(followCard).getByRole('button', { name: '删除' }));
    await user.click(within(followCard).getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(region.querySelectorAll('.qi')).toHaveLength(1));
  });
});
