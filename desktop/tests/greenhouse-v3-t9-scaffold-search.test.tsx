import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { V2Snapshot } from '../src/shared/contracts';
import { boardPositions } from '../src/renderer/src/greenhouse-v2/BoardView';
import {
  extractGlossaryAndHyps, extractToc, fromSnapshot, globalSearch, isWarningPaper, paperStatus
} from '../src/renderer/src/greenhouse-v2/model';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

describe('T9: model scaffolds, status, globalSearch and 100+ board grid', () => {
  test('extractToc, extractGlossaryAndHyps, paperStatus and isWarningPaper work cleanly', () => {
    const md = [
      '# Title',
      '## 1. 立论地图',
      '内容',
      '## 2. 研究问题与假设',
      '- H1：拟人化提高温暖感知',
      '- RQ2：机制是什么',
      '### 2.1 子节',
      '```md',
      '## 代码块里的不算标题',
      '```',
      '## 术语索引',
      '- 良性违规（Benign Violation）：轻微越界引发幽默',
      '- 无'
    ].join('\n');

    expect(extractToc(md).map(h => [h.level, h.text])).toEqual([
      [2, '1. 立论地图'],
      [2, '2. 研究问题与假设'],
      [3, '2.1 子节'],
      [2, '术语索引']
    ]);
    const sc = extractGlossaryAndHyps(md);
    expect(sc.hyps).toEqual(['H1：拟人化提高温暖感知', 'RQ2：机制是什么']);
    expect(sc.terms).toEqual(['良性违规（Benign Violation）：轻微越界引发幽默']);

    const m = fromSnapshot(structuredClone(SAMPLE) as unknown as V2Snapshot);
    const readPaper = m.papers.find(p => p.id === '论文/Pollen 2021')!;
    const unreadPaper = m.papers.find(p => p.id === '论文/Birch 2010')!;
    expect(paperStatus(m, readPaper)).toBe('deep');
    expect(paperStatus(m, unreadPaper)).toBe('unread');
    expect(isWarningPaper({ ...unreadPaper, title: '中科院预警期刊文章' })).toBe(true);
    expect(isWarningPaper(readPaper)).toBe(false);
  });

  test('globalSearch finds full-text reading matches, questions and annotations with snippets', () => {
    const m = fromSnapshot(structuredClone(SAMPLE) as unknown as V2Snapshot);
    const readingHits = globalSearch(m, '花粉采样装置');
    expect(readingHits.some(h => h.kind === 'reading' && h.paperId === '论文/Pollen 2021')).toBe(true);
    expect(readingHits.find(h => h.kind === 'reading')!.snippet).toContain('花粉采样');

    const qHits = globalSearch(m, '收回采样纸');
    expect(qHits.some(h => h.kind === 'question' && h.id === 'q2')).toBe(true);
  });

  test('boardPositions lays out 100 papers into a balanced ~10x10 grid', () => {
    const snap = structuredClone(SAMPLE) as unknown as V2Snapshot;
    const papers = Array.from({ length: 100 }, (_, i) => ({
      ...snap.papers[0]!,
      id: `论文/Paper-${String(i + 1).padStart(3, '0')}`,
      short: `Paper-${String(i + 1).padStart(3, '0')}`,
      trees: ['ai']
    }));
    const m = fromSnapshot({ ...snap, papers, boards: { ai: { tree: 'ai', nodes: {}, groups: [] } } });
    const pos = boardPositions(m, 'ai');
    const xs = new Set(papers.map(p => pos[p.id]![0]));
    const ys = new Set(papers.map(p => pos[p.id]![1]));
    expect(xs.size).toBe(10);
    expect(ys.size).toBe(10);
  });
});

describe('T9: UI global Ctrl+K search, reading drawers/status and library noise filters', () => {
  test('Ctrl+K searches and jumps to reading; PaperSheet toggles TOC/glossary and saves reading status', async () => {
    const user = userEvent.setup();
    const snap = structuredClone(SAMPLE) as unknown as V2Snapshot;
    const srReading = snap.readings.find(r => r.paper === '论文/Pollen 2021')!;
    srReading.md += '\n\n## 术语索引\n- 心智感知（Mind Perception）：体认意图与能动性\n';
    const source = createSampleSource(snap);
    const savePaper = vi.spyOn(source, 'greenhouseV2SavePaper');
    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    });
    const searchBox = await screen.findByRole('searchbox', { name: '全局搜索' });
    await user.type(searchBox, '心智感知');
    const readingOpt = await screen.findByRole('option', { name: /Pollen 2021.*第 1 次精读/ });
    await user.click(readingOpt);

    const sheet = await screen.findByRole('dialog', { name: '论文' });
    // 状态切换
    const statusGroup = within(sheet).getByRole('group', { name: '阅读状态' });
    await user.click(within(statusGroup).getByRole('button', { name: '已核对' }));
    await waitFor(() => expect(savePaper).toHaveBeenCalled());
    expect(savePaper.mock.calls.at(-1)![0].status).toBe('verified');

    // 目录与术语假设抽屉
    await user.click(within(sheet).getByRole('button', { name: '目录' }));
    expect(within(sheet).getByRole('navigation', { name: '阅读目录与速查' })).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: '术语与假设' }));
    const scaffoldNav = within(sheet).getByRole('navigation', { name: '阅读目录与速查' });
    expect(within(scaffoldNav).getByText(/Mind Perception/)).toBeInTheDocument();
  });

  test('LibraryView filters by onlyRead, hideWarn and status', async () => {
    const user = userEvent.setup();
    const snap = structuredClone(SAMPLE) as unknown as V2Snapshot;
    snap.papers.push({
      ...snap.papers[0]!,
      id: '论文/WarnPaper',
      short: 'WarnPaper',
      title: '被撤稿的预警期刊论文',
      trees: ['ai']
    });
    const source = createSampleSource(snap);
    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');
    await user.click(screen.getByRole('button', { name: /论文库/ }));

    // 排除预警
    await user.click(screen.getByRole('button', { name: '排除预警' }));
    expect(screen.queryByText('被撤稿的预警期刊论文')).toBeNull();

    // 只看已精读：在默认 sample 里 Sprout / Seedlight / Pollen / Moss 等
    await user.click(screen.getByRole('button', { name: '只看已精读' }));
    expect(screen.queryByText('白桦林的春季物候')).toBeNull();
    expect(screen.getAllByText('花粉收集器与花期观察').length).toBeGreaterThanOrEqual(1);
  });
});
