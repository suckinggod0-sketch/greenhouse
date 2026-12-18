import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { claimMap, fromSnapshot, reconcile, TEXT_CACHE_MAX } from '../src/renderer/src/greenhouse-v2/model';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';
import { placeTip } from '../src/renderer/src/greenhouse-v2/tip';
import { questionGroups } from '../src/renderer/src/greenhouse-v2/AskView';

const sized = (w: number, h: number) => {
  const tip = document.createElement('div');
  document.body.appendChild(tip);
  Object.defineProperty(tip, 'offsetWidth', { value: w });
  Object.defineProperty(tip, 'offsetHeight', { value: h });
  return tip;
};

test('hover tip sits 14px from the pointer and flips near the right / bottom edge', () => {
  Object.assign(window, { innerWidth: 800, innerHeight: 600 });
  const tip = sized(200, 40);
  placeTip(tip, 100, 100, '论文');
  expect(tip.textContent).toBe('论文');
  expect(tip.hidden).toBe(false);
  expect([tip.style.left, tip.style.top]).toEqual(['114px', '114px']);
  placeTip(tip, 700, 580);
  // 右边放不下 → 鼠标左边；下边放不下 → 鼠标上面
  expect([tip.style.left, tip.style.top]).toEqual([`${700 - 14 - 200}px`, `${580 - 14 - 40}px`]);
  tip.remove();
});

test('overview: three levels, zoom around the pointer, cached layout, hit test per level', async () => {
  const ov = await import('../src/renderer/src/greenhouse-v2/ovlayout');
  const m = fromSnapshot(structuredClone(SAMPLE) as never);
  const L = ov.overviewLayout(m);
  expect(ov.overviewLayout(m)).toBe(L);
  expect(L.trees).toHaveLength(m.trees.length);
  expect(L.papers).toHaveLength(m.papers.length);
  // 精读和问题挂在各自的论文上
  expect(L.small.every(n => n.parent?.kind === 'paper')).toBe(true);
  // 同样的结构换一份数据（比如改了标题）位置不变
  const m2 = structuredClone(m);
  m2.papers[0]!.title = '改过的标题';
  const L2 = ov.overviewLayout(m2);
  expect(L2).not.toBe(L);
  expect([L2.papers[0]!.x, L2.papers[0]!.y]).toEqual([L.papers[0]!.x, L.papers[0]!.y]);
  expect(L2.papers[0]!.tip).toContain('改过的标题');
  expect([ov.levelOf(0.62), ov.levelOf(1.7), ov.levelOf(4.4)]).toEqual([0, 1, 2]);
  expect(ov.clampK(100)).toBe(8);
  expect(ov.clampK(0.01)).toBe(0.3);
  // 以鼠标为中心缩放：鼠标下面那个世界坐标不动
  const cam = { x: 10, y: -20, k: 1 };
  const before = ov.toWorld(cam, 800, 600, 600, 150);
  const after = ov.zoomAt(cam, 800, 600, 600, 150, 2);
  expect(after.k).toBe(2);
  const w = ov.toWorld(after, 800, 600, 600, 150);
  expect(w[0]).toBeCloseTo(before[0]); expect(w[1]).toBeCloseTo(before[1]);
  // 一级：点不到没读过的论文、精读、问题；三级都点得到
  const unread = L.papers.find(n => !n.read)!;
  const reading = L.small.find(n => n.kind === 'reading')!;
  const at = (c: { x: number; y: number; k: number }, n: { x: number; y: number }) => ov.toScreen(c, 800, 600, n.x, n.y);
  const far = { x: unread.x, y: unread.y, k: 0.62 };
  expect(ov.hitTest(L, far, 800, 600, ...at(far, unread))?.kind).not.toBe('paper');
  const near = { x: unread.x, y: unread.y, k: 4.4 };
  expect(ov.hitTest(L, near, 800, 600, ...at(near, unread))?.id).toBe(unread.id);
  const nr = { x: reading.x, y: reading.y, k: 6 };
  expect(ov.hitTest(L, nr, 800, 600, ...at(nr, reading))?.id).toBe(reading.id);
  const fit = ov.fitCamera(L, 900, 600);
  expect(ov.levelOf(fit.k)).toBe(0);
});

test('home shows the canvas overview with level and zoom controls instead of thousands of svg nodes', async () => {
  const { container } = render(<V2App source={createSampleSource()} />);
  expect(await screen.findByText('文献库鸟瞰')).toBeInTheDocument();
  expect(container.querySelector('canvas.ov')).not.toBeNull();
  expect(container.querySelector('svg.graph')).toBeNull();
  for (const name of ['一级 · 研究方向', '二级 · 论文', '三级 · 精读与问题', '放大', '缩小', '全部']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
  expect(document.body.querySelector(':scope > .gh2-tip')).not.toBeNull();
});

test('library: one stack per tree, read papers on top, +N, open / close, search opens every match', async () => {
  const { piles } = await import('../src/renderer/src/greenhouse-v2/LibraryView');
  const m = fromSnapshot(structuredClone(SAMPLE) as never);
  const ai = piles(m, '').find(p => p.id === 'ai')!;
  // 读过 2 次的 Seedlight 在最上面，没读过的在最后
  expect(ai.papers[0]!.id).toBe('论文/Seedlight');
  expect(piles(m, 'sprout').flatMap(p => p.papers.map(x => x.id))).toEqual(['论文/Sprout 2023']);
  const user = userEvent.setup();
  render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', { name: /^论文库/ }));
  const stack = screen.getByRole('button', { name: /^展开 温室植物，5 篇/ });
  expect(within(stack).getByText('+4')).toBeInTheDocument();
  await user.click(stack);
  const open = screen.getByRole('region', { name: '温室植物' });
  expect(within(open).getAllByRole('button').filter(b => b.classList.contains('pc'))).toHaveLength(5);
  await user.click(within(open).getByRole('button', { name: '收起' }));
  expect(screen.queryByRole('region', { name: '温室植物' })).toBeNull();
  await user.type(screen.getByRole('searchbox', { name: '搜论文' }), '叶片');
  expect(screen.getByText(/找到 \d+ 篇/)).toBeInTheDocument();
  expect(screen.queryAllByRole('button', { name: /^展开 / })).toHaveLength(0);
});

test('questions: tree -> paper cards with 待问 / 已答, questions only listed after a click', async () => {
  const m = fromSnapshot(SAMPLE as never);
  const groups = questionGroups(m);
  expect(groups.map(g => g.name)).toEqual(['温室植物', '林地物候']);
  const ai = groups[0]!;
  expect(ai.papers.map(p => [p.todo, p.done])).toEqual([[1, 0], [1, 0], [0, 1]]);

  const user = userEvent.setup();
  render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', { name: /^问题/ }));
  const tree = screen.getByRole('region', { name: '温室植物' });
  expect(within(tree).queryByRole('checkbox')).toBeNull();
  const card = within(tree).getByRole('button', { name: /^花粉收集器与花期观察，待问 1，已答 0/ });
  await user.click(card);
  expect(card).toHaveAttribute('aria-expanded', 'true');
  expect(within(tree).getAllByRole('checkbox', { name: '打包这一条' })).toHaveLength(1);
  // 默认只勾今天记的（示例数据里今天只有这一条）
  expect(screen.getByRole('button', { name: '打包给 AI（1）' })).toBeInTheDocument();
  await user.click(within(tree).getByRole('button', { name: '这篇全不选' }));
  expect(screen.getByRole('button', { name: '打包给 AI（0）' })).toBeInTheDocument();
  await user.click(card);
  expect(within(tree).queryByRole('checkbox')).toBeNull();
});

test('an outside change keeps every unchanged record as the same object; nothing changed returns the old model', () => {
  const a = fromSnapshot(structuredClone(SAMPLE) as never);
  expect(reconcile(a, fromSnapshot(structuredClone(SAMPLE) as never))).toBe(a);
  const snap = structuredClone(SAMPLE) as typeof SAMPLE;
  snap.readings[0]!.md += '\n多了一行';
  const b = reconcile(a, fromSnapshot(snap as never));
  expect(b).not.toBe(a);
  expect(b.readings[0]).not.toBe(a.readings[0]);
  expect(b.readings.slice(1).every((r, i) => r === a.readings[i + 1])).toBe(true);
  expect(b.papers).toBe(a.papers);
  expect(b.boards).toBe(a.boards);
  expect(b.questions).toBe(a.questions);
});

test('the per-text claim cache holds a few hundred entries and drops the oldest first', () => {
  expect(TEXT_CACHE_MAX).toBeLessThanOrEqual(500);
  const doc = (i: number) => `## 三句话\n\n第 ${i} 篇`;
  const first = claimMap(doc(0));
  for (let i = 1; i <= TEXT_CACHE_MAX + 5; i++) claimMap(doc(i));
  expect(claimMap(doc(0))).not.toBe(first);
  const recent = claimMap(doc(TEXT_CACHE_MAX));
  expect(claimMap(doc(TEXT_CACHE_MAX))).toBe(recent);
});
