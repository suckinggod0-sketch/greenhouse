import { readingReport, recordSavedReading } from '../src/renderer/src/greenhouse-v2/readingReport';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { BG_DEFAULT, BG_STYLES, readBg, SCENE, setBg, WILD_RUNE_SCENE } from '../src/renderer/src/greenhouse-v2/bgfx';
import { fromSnapshot } from '../src/renderer/src/greenhouse-v2/model';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { buildKnowledgeTree } from '../src/renderer/src/greenhouse-v2/tree3d';
import { resetUiCache } from '../src/renderer/src/greenhouse-v2/ui';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import { clearCeremony } from '../src/renderer/src/greenhouse-v2/VictoryCeremony';

afterEach(() => {
  clearCeremony();
  for(const k of Object.keys(localStorage)) if(k.startsWith('gh2-reading-day:'))localStorage.removeItem(k);
  localStorage.removeItem('gh2-ui');
  localStorage.removeItem('gh2-bg3');
  resetUiCache();
  setBg({ ...BG_DEFAULT });
});

test('WILD_RUNE_SCENE shader and BG_STYLES keep compatibility with existing SCENE shader', () => {
  expect(BG_STYLES.some(s => s.id === 'wildrune' && s.name === '狂野符文')).toBe(true);
  expect(SCENE).toContain('#if SN==0');
  expect(SCENE).toContain('#if SN==2');
  expect(SCENE).not.toContain('#if SN==3');
  expect(WILD_RUNE_SCENE).toContain('vor(');
  expect(WILD_RUNE_SCENE).toContain('irid(');
});

test('buildKnowledgeTree deterministically builds soil, roots, trunk, boughs, nodes, and links', () => {
  const m = fromSnapshot(structuredClone(SAMPLE) as never);
  const tree1 = buildKnowledgeTree(m, 1200);
  const tree2 = buildKnowledgeTree(m, 1200);
  expect(tree1.pts.length).toBe(tree2.pts.length);
  expect(tree1.boughs).toHaveLength(m.trees.length);
  expect(tree1.pts.some(p => p.kind === 'soil')).toBe(true);
  expect(tree1.pts.some(p => p.kind === 'root')).toBe(true);
  expect(tree1.pts.some(p => p.kind === 'trunk')).toBe(true);
  expect(tree1.pts.some(p => p.kind === 'branch')).toBe(true);
  expect(tree1.nodes.some(n => n.kind === 'paper')).toBe(true);
  expect(tree1.nodes.some(n => n.kind === 'note')).toBe(true);
  expect(tree1.links.length).toBeGreaterThan(0);
  for (const n of tree1.nodes) {
    expect(n.birth).toBeGreaterThanOrEqual(0);
    expect(n.birth).toBeLessThanOrEqual(1);
  }
});

test('HomeView toggles between 星图网络 and 3D 知识树 with bough navigation, growth scrubber, and rune mode', async () => {
  localStorage.setItem('gh2-ui', JSON.stringify({perf:'high'}));
  resetUiCache();
  const user = userEvent.setup();
  const { container } = render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');
  expect(container.querySelector('canvas.ov')).not.toBeNull();

  await user.click(screen.getByRole('button', { name: '3D 知识树' }));
  expect(container.querySelector('canvas.kt-canvas')).not.toBeNull();
  expect(container.querySelector('canvas.ov')).toBeNull();
  expect(screen.getByRole('heading', { name: '文献库鸟瞰' })).toBeInTheDocument();

  const boughNav = screen.getByRole('navigation', { name: '知识树分枝筛选' });
  expect(within(boughNav).getByRole('button', { name: /全部全景/ })).toBeInTheDocument();
  expect(within(boughNav).getByRole('button', { name: /根系 · 想法/ })).toBeInTheDocument();

  const scrubber = screen.getByRole('slider', { name: '知识树生长进度' });
  fireEvent.change(scrubber, { target: { value: '60' } });
  expect(screen.getByText('枝干分叉 · 60%')).toBeInTheDocument();

  expect(screen.queryByText(/阶段结算|今日结算/)).toBeNull();
  await user.click(screen.getByRole('button', { name: '狂野符文' }));
  expect(container.querySelector('.rune-view')).toBeInTheDocument();

  // 切回 星图网络
  await user.click(screen.getByRole('button', { name: '星图网络' }));
  expect(container.querySelector('canvas.ov')).not.toBeNull();
});

test('Only a manual PaperSheet action opens a review, with motion optional', async () => {
  const user = userEvent.setup();
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

  render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');

  // 1. 横向对比存草稿不再弹窗
  await user.click(screen.getByRole('button', { name: /^横向对比/ }));
  await user.click(screen.getByRole('button', { name: '存成汇报草稿' }));
  expect(screen.queryByRole('dialog', { name: '今日精读结算' })).toBeNull();

  // 2. 论文状态设为「已核对」后只在手动点击时结算
  await user.click(screen.getByRole('button', { name: /^论文库/ }));
  await user.click(screen.getByRole('button', { name: /^展开 温室植物/ }));
  await user.click(screen.getByText('苔藓在不同遮阴条件下的覆盖变化'));
  const sheet = await screen.findByRole('dialog', { name: '论文' });
  await user.click(within(sheet).getByRole('button', { name: '已核对' }));
  expect(screen.queryByRole('dialog', { name: '今日精读结算' })).toBeNull();
  const manual = within(sheet).getByRole('button', { name:'今日结算' });
  await user.click(manual);
  const verDialog = await screen.findByRole('dialog', { name: '今日精读结算' });
  expect(within(verDialog).getByText('核对完成').parentElement?.textContent).toContain('1');
  expect(verDialog.dataset.scene).toBe('flow');
  await user.click(within(verDialog).getByRole('button', { name: '返回精读' }));
  expect(manual).toHaveFocus();
  await user.click(within(sheet).getByRole('button', { name: '关闭' }));

  // 3. 在设置页关闭「阶段成果结算动画」后，再点「已核对」不再自动弹窗
  await user.click(screen.getByRole('button', { name: '设置' }));
  await user.click(screen.getByRole('button', { name: '背景与玻璃' }));
  await user.click(screen.getByRole('switch', { name: '阶段成果结算动画' }));

  await user.click(screen.getByRole('button', { name: /^论文库/ }));
  await user.click(screen.getByRole('button', { name: /^展开 温室植物/ }));
  await user.click(screen.getByText('窗台上三盆薄荷的光照记录'));
  const sheet2 = await screen.findByRole('dialog', { name: '论文' });
  await user.click(within(sheet2).getByRole('button', { name: '已核对' }));
  expect(screen.queryByRole('dialog', { name: '今日精读结算' })).toBeNull();
  await user.click(within(sheet2).getByRole('button', {name:'今日结算'}));
  const report=await screen.findByRole('dialog',{name:'今日精读结算'});
  expect(within(report).queryByText('重播动画')).toBeNull();
  await user.keyboard('{Escape}');
  expect(report).not.toBeInTheDocument();
});

test('all five distinct styles persist, and legacy or invalid selections remain safe', () => {
  localStorage.setItem('gh2-ui',JSON.stringify({perf:'high'}));
  resetUiCache();
  expect(BG_STYLES.map(s => s.id)).toEqual(['flow','wildrune','eclipse','halftone','dither']);
  for (const { id } of BG_STYLES) {
    setBg({ style: id });
    expect(readBg().style).toBe(id);
  }
  for(const style of ['silk','rings','bloom']){
    localStorage.setItem('gh2-bg3',JSON.stringify({ style, blur: 19 }));
    expect(readBg()).toMatchObject({style:'flow',blur:19});
  }
  localStorage.setItem('gh2-bg3', JSON.stringify({ style: 'unknown' }));
  expect(readBg().style).toBe('flow');
});

test('tree preserves positions across budgets and finishes each limb after it starts', () => {
  const model = fromSnapshot(structuredClone(SAMPLE) as never);
  const full = buildKnowledgeTree(model, 3000);
  for (const budget of [320, 550, 1100, 2100, 3000]) {
    const tree = buildKnowledgeTree(model, budget);
    expect(tree.nodes).toEqual(full.nodes);
    expect(tree.pts.length).toBeLessThanOrEqual(budget);
    expect(tree.limbs.length).toBeGreaterThan(tree.nodes.length);
    expect(tree.limbs.every(l => l.start >= 0 && l.finish > l.start && l.finish <= 1 &&
      [...l.from, ...l.via, ...l.end].every(Number.isFinite))).toBe(true);
    for (const n of tree.nodes.filter(n => n.kind === 'paper' || n.kind === 'note')) {
      expect(tree.limbs.some(l => l.end[0] === n.x && l.end[1] === n.y && l.end[2] === n.z)).toBe(true);
    }
  }
});

test('expanded tree has no review controls and Escape returns to the overview', async () => {
  localStorage.setItem('gh2-ui', JSON.stringify({ motion: 'off', homeMode: 'tree', perf: 'ultra_low' }));
  resetUiCache();
  const user = userEvent.setup();
  const { container } = render(<V2App source={createSampleSource()} />);
  await user.click(await screen.findByRole('button', { name: '展开全景' }));
  expect(container.querySelector('.kt-large')).toBeInTheDocument();
  expect(screen.queryByText(/阶段结算|今日结算/)).toBeNull();
  expect(container.querySelector('.vc-bg')).toBeNull();
  expect(container.querySelector('.kt-large')).toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(container.querySelector('.kt-large')).toBeNull();
});

test('daily reading uses first saved status per vault, excludes imported files and reverses undone marks', () => {
  const m=fromSnapshot(structuredClone(SAMPLE) as never);
  m.root='test-daily';
  const day='2031-01-01';
  m.papers[0].status='unread';
  m.papers[1].status='deep';
  m.questions[0].date=day;
  expect(readingReport(m,day)).toMatchObject({completed:0,checked:0,questions:1});
  const next=structuredClone(m);
  next.papers[0].status='deep';
  recordSavedReading(m,next,day);
  const end=structuredClone(next);
  end.papers[0].status='verified';
  end.papers[1].status='verified';
  recordSavedReading(next,end,day);
  expect(readingReport(end,day)).toMatchObject({completed:1,checked:2});
  expect(readingReport({...end,root:'second'},day).completed).toBe(0);
  expect(readingReport(end,'2031-01-02').completed).toBe(0);
  recordSavedReading(end,m,day);
  expect(readingReport(m,day)).toMatchObject({completed:0,checked:0});
});

test('pending failed paper save cannot open a success review', async () => {
  const user=userEvent.setup();
  const source=createSampleSource();
  let rejectSave!: (err: Error)=>void;
  source.greenhouseV2SavePaper=()=>new Promise((_,reject)=>{rejectSave=reject;});
  render(<V2App source={source}/>);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', { name: /^论文库/ }));
  await user.click(screen.getByRole('button', { name: /^展开 温室植物/ }));
  await user.click(screen.getByText('苔藓在不同遮阴条件下的覆盖变化'));
  const sheet=await screen.findByRole('dialog',{name:'论文'});
  await user.click(within(sheet).getByRole('button',{name:'已核对'}));
  await user.click(within(sheet).getByText('今日结算'));
  expect(within(sheet).getByText('正在保存…')).toBeInTheDocument();
  rejectSave(new Error('test failure'));
  await within(sheet).findByText('今日结算');
  expect(screen.queryByRole('dialog',{name:'今日精读结算'})).toBeNull();
});

test('manual tree review respects reduced motion even with a saved reading', async () => {
  localStorage.setItem('gh2-ui',JSON.stringify({reviewStyle:'tree',motion:'off'}));
  resetUiCache();
  const user=userEvent.setup();
  render(<V2App source={createSampleSource()}/>);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', {name:/^论文库/}));
  await user.click(screen.getByRole('button', {name:/^展开 温室植物/}));
  await user.click(screen.getByText('苔藓在不同遮阴条件下的覆盖变化'));
  const sheet=within(await screen.findByRole('dialog',{name:'论文'}));
  await user.click(sheet.getByText('今日结算'));
  expect(await screen.findByText('今天还没有新记录')).toBeInTheDocument();
  await user.keyboard('{Escape}');
  await user.click(sheet.getByRole('button',{name:'已核对'}));
  await user.click(sheet.getByText('今日结算'));
  const report=await screen.findByRole('dialog',{name:'今日精读结算'});
  expect(report.dataset.scene).toBe('tree');
  expect(within(report).getByText('核对完成').parentElement?.textContent).toContain('1');
  expect(within(report).queryByText('重播动画')).toBeNull();
  await user.keyboard('{Escape}');
});
