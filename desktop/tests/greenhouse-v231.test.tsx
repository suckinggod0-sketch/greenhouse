// v2.3.1：同一天打两次包各成一个文件、打包后清空勾选；设置页能直接改提示词；精读正文里点高亮弹小卡片
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import type { V2Snapshot } from '../src/shared/contracts';
import { addAnnotation } from '../src/renderer/src/greenhouse-v2/annotations';
import { placePopover } from '../src/renderer/src/greenhouse-v2/MarkPopover';
import { fromSnapshot, packPapers, packText, paperTag } from '../src/renderer/src/greenhouse-v2/model';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { resetUiCache } from '../src/renderer/src/greenhouse-v2/ui';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

afterEach(() => { localStorage.removeItem('gh2-ui'); resetUiCache(); });

const SR = '论文/Pollen 2021';
const SR_READING = '精读/Pollen 2021-第1次-观察员甲';
const AT = '论文/Seedlight';

/** 示例数据，再加几条：Pollen 3 条待问 + 1 条已答，Seedlight 4 条待问，Pollen 的精读里一条笔记 */
function seed(): V2Snapshot {
  const s = structuredClone(SAMPLE) as unknown as V2Snapshot;
  const base = s.questions.find(q => q.id === 'q2')!;
  const at = s.questions.find(q => q.id === 'q1')!;
  s.questions.push(
    { ...base, id: 'sa', text: 'Pollen 第二问', date: '2026-11-20' },
    { ...base, id: 'sb', text: 'Pollen 第三问', date: '2026-11-21' },
    { ...base, id: 'sdone', quote: '传感器的四种记录模式', text: '这四个条件是一起操纵的吗？', status: 'done', answer: '**不是。** 每个实验只操纵一个：\n\n- 晴天记录\n- 阴天记录', date: '2026-11-22' },
    ...['a1', 'a2', 'a3'].map((id, i) => ({ ...at, id, text: `Seedlight 第 ${i + 2} 问`, date: `2026-11-1${i}` }))
  );
  const r = s.readings.find(x => x.id === SR_READING)!;
  r.md = addAnnotation(r.md, { id: 'n1', date: '2026-11-28', page: 11, quote: '花粉采样装置', text: '记录采样装置的高度' });
  return s;
}

test('paper short names for pack files: first author + year, else a trimmed title', () => {
  const p = (short: string, extra: Partial<{ title: string; en: string; year: number | null }> = {}) => ({ short, title: '标题', en: '', year: null, ...extra });
  expect(paperTag(p('Gray 2007'))).toBe('Gray2007');
  expect(paperTag(p('Akpinar & Berger 2017'))).toBe('Akpinar2017');
  expect(paperTag(p('Cascio Rizzo et al. 2024'))).toBe('CascioRizzo2024');
  expect(paperTag(p('Cao et al. 2025a'))).toBe('Cao2025a');
  expect(paperTag(p('吴佳瑜 et al. 2026'))).toBe('吴佳瑜2026');
  expect(paperTag(p('Sprout 2023'))).toBe('Sprout2023');
  expect(paperTag(p('X', { en: 'Sprout, Kim & Duhachek (2023)' }))).toBe('Sprout2023');
  expect(paperTag(p('Fern Log', { title: '蕨类的新叶朝向，这是一个专用于验证标题截断的虚构练习文本' }))).toBe('蕨类的新叶朝向，这是一个专用于验证标题截断的虚构练习文本'.slice(0, 20));
});

test('pack header lists the papers and how many questions each', () => {
  const m = fromSnapshot(seed());
  const ids = ['q2', 'sa', 'q1', 'a1'];
  expect(packPapers(m, ids).map(p => [p.tag, p.count])).toEqual([['Pollen2021', 2], ['窗台上三盆薄荷的光照记录', 2]]);
  const text = packText(m, ids, false);
  expect(text).toContain('> 这次打包：2 篇论文，4 条问题');
  expect(text).toContain('> - Pollen 2021 · 花粉收集器与花期观察：2 条');
  expect(text.indexOf('这次打包')).toBeLessThan(text.indexOf('## 问 1'));
});

test('two packs on the same day from different papers are two files; the selection is cleared after each pack', async () => {
  const user = userEvent.setup();
  const source = createSampleSource(seed());
  const savePack = vi.spyOn(source, 'greenhouseV2SavePack');
  const reveal = vi.spyOn(source, 'greenhouseV2ShowInFolder');
  render(<V2App source={source} />);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', { name: /^问题/ }));
  // 进来时默认勾上今天的（q2，属于 Pollen）
  const packBtn = () => screen.getByRole('button', { name: /^打包给 AI（\d+）$/ });
  expect(packBtn()).toHaveTextContent('打包给 AI（1）');
  const ai = screen.getByRole('region', { name: '温室植物' });
  const paperBlock = (name: RegExp) => within(ai).getByRole('button', { name }).closest('.qpaper') as HTMLElement;

  // 论文 A（Pollen）勾 3 条
  await user.click(within(paperBlock(/^花粉收集器/)).getByRole('button', { name: /^花粉收集器/ }));
  await user.click(within(paperBlock(/^花粉收集器/)).getByRole('button', { name: '这篇全选' }));
  expect(packBtn()).toHaveTextContent('打包给 AI（3）');
  await user.click(packBtn());
  let dialog = screen.getByRole('dialog');
  expect((within(dialog).getByRole('textbox', { name: '打包好的文字' }) as HTMLTextAreaElement).value).toContain('> - Pollen 2021 · 花粉收集器与花期观察：3 条');
  await user.click(within(dialog).getByRole('button', { name: '存成 .md 文件' }));
  await waitFor(() => expect(savePack).toHaveBeenCalledTimes(1));
  expect(savePack.mock.calls[0]![1]).toEqual([{ name: 'Pollen2021', count: 3 }]);
  const first = await savePack.mock.results[0]!.value;
  expect(first.name).toBe('打包_2026-12-01_1530_Pollen2021_3条.md');
  // 提示条里有文件名和「打开所在文件夹」
  const toast = await screen.findByText(`存好了：${first.name}`);
  await user.click(within(toast.closest('.toast') as HTMLElement).getByRole('button', { name: '打开所在文件夹' }));
  expect(reveal).toHaveBeenCalledWith(first.file);
  await user.click(within(dialog).getByRole('button', { name: '关闭' }));
  // 勾选清空了，下一次从头勾
  expect(packBtn()).toHaveTextContent('打包给 AI（0）');

  // 论文 B（Seedlight）勾 4 条，再打包
  await user.click(within(paperBlock(/^窗台上三盆/)).getByRole('button', { name: /^窗台上三盆/ }));
  await user.click(within(paperBlock(/^窗台上三盆/)).getByRole('button', { name: '这篇全选' }));
  expect(packBtn()).toHaveTextContent('打包给 AI（4）');
  await user.click(packBtn());
  dialog = screen.getByRole('dialog');
  const text = (within(dialog).getByRole('textbox', { name: '打包好的文字' }) as HTMLTextAreaElement).value;
  expect(text).toContain('（4 条）');
  expect(text).not.toContain('Pollen');
  await user.click(within(dialog).getByRole('button', { name: '存成 .md 文件' }));
  await waitFor(() => expect(savePack).toHaveBeenCalledTimes(2));
  const second = await savePack.mock.results[1]!.value;
  expect(second.name).toBe('打包_2026-12-01_1530_窗台上三盆薄荷的光照记录_4条.md');
  expect(second.file).not.toBe(first.file);
  // 同一份再存一次：不覆盖，加 -2
  await user.click(within(dialog).getByRole('button', { name: '再存一份' }));
  await waitFor(() => expect(savePack).toHaveBeenCalledTimes(3));
  expect((await savePack.mock.results[2]!.value).name).toBe('打包_2026-12-01_1530_窗台上三盆薄荷的光照记录_4条-2.md');
  // 「粘贴 AI 的回答」对的还是刚打包的那 4 条
  await user.click(within(dialog).getByRole('button', { name: '关闭' }));
  await user.click(screen.getByRole('button', { name: '粘贴 AI 的回答' }));
  expect(within(screen.getByRole('dialog')).getAllByText(/^问 \d$/)).toHaveLength(4);
});

async function openPrompts(source = createSampleSource()) {
  const user = userEvent.setup();
  render(<V2App source={source} />);
  await screen.findByText('文献库鸟瞰');
  await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true })); });
  await user.click(screen.getByRole('button', { name: '系统提示词' }));
  const row = (await screen.findByText('精读提示词 v4')).closest('.prm') as HTMLElement;
  await user.click(within(row).getByRole('button', { name: '编辑' }));
  return { user, source, row, area: within(row).getByRole('textbox', { name: '编辑 精读提示词 v4' }) as HTMLTextAreaElement };
}

test('prompt editor: unsaved marker, Ctrl+S writes the same file with the hash it was read with', async () => {
  const source = createSampleSource();
  const savePrompt = vi.spyOn(source, 'greenhouseV2SavePrompt');
  const { user, row, area } = await openPrompts(source);
  expect(area.className).toContain('ped');
  expect(within(row).getByRole('button', { name: '保存（Ctrl+S）' })).toBeDisabled();
  await user.click(area);
  await user.keyboard('{Control>}{End}{/Control}');
  await user.type(area, '\n新加的一行');
  expect(within(row).getByLabelText('有改动没保存')).toBeInTheDocument();
  expect(within(row).getByText('● 有改动还没保存')).toBeInTheDocument();
  // 换到别的分区再回来，改动还在，导航上有个点
  const nav = screen.getByRole('navigation', { name: '设置分区' });
  expect(within(nav).getByRole('button', { name: /系统提示词/ }).textContent).toContain('●');
  await user.click(within(nav).getByRole('button', { name: '关于' }));
  await user.click(within(nav).getByRole('button', { name: /系统提示词/ }));
  const row2 = (await screen.findByText('精读提示词 v4')).closest('.prm') as HTMLElement;
  // 编辑器还开着（回来时停在原处）
  expect(within(row2).getByRole('button', { name: '收起' })).toHaveAttribute('aria-expanded', 'true');
  const area2 = within(row2).getByRole('textbox', { name: '编辑 精读提示词 v4' }) as HTMLTextAreaElement;
  expect(area2.value).toContain('新加的一行');
  fireEvent.keyDown(area2, { key: 's', ctrlKey: true });
  await waitFor(() => expect(savePrompt).toHaveBeenCalledTimes(1));
  expect(savePrompt.mock.calls[0]).toEqual(['提示词/精读提示词_v4.md', expect.stringContaining('新加的一行'), 'h2', false]);
  await waitFor(() => expect(within(row2).getByText('和文件里的一样')).toBeInTheDocument());
  expect(await screen.findByText(/旧版在 提示词\\历史\\精读提示词_v4_/)).toBeInTheDocument();
});

test('prompt editor warns when the file changed on disk, and only overwrites when told to', async () => {
  const source = createSampleSource();
  const savePrompt = vi.spyOn(source, 'greenhouseV2SavePrompt');
  const { user, row, area } = await openPrompts(source);
  await user.type(area, '我的改动');
  source.touchPrompt('提示词/精读提示词_v4.md', '# 外面改的');
  await user.click(within(row).getByRole('button', { name: '保存（Ctrl+S）' }));
  const alert = await within(row).findByRole('alert');
  expect(alert).toHaveTextContent('在温室外面被改过了');
  expect(savePrompt).toHaveBeenCalledTimes(1);
  expect((await savePrompt.mock.results[0]!.value).ok).toBe(false);
  expect((await source.greenhouseV2Prompts()).items.find(p => p.file === '提示词/精读提示词_v4.md')!.text).toBe('# 外面改的');
  await user.click(within(alert).getByRole('button', { name: '仍然用我的覆盖' }));
  await waitFor(() => expect(savePrompt).toHaveBeenCalledTimes(2));
  expect(savePrompt.mock.calls[1]![3]).toBe(true);
  expect((await source.greenhouseV2Prompts()).items.find(p => p.file === '提示词/精读提示词_v4.md')!.text).toContain('我的改动');
  expect(within(row).queryByRole('alert')).toBeNull();
});

test('restore default asks first and backs up; new prompts show up in the list', async () => {
  const source = createSampleSource();
  const restore = vi.spyOn(source, 'greenhouseV2RestorePrompt');
  const { user, row } = await openPrompts(source);
  await user.click(within(row).getByRole('button', { name: '恢复默认' }));
  expect(restore).not.toHaveBeenCalled();
  await user.click(within(row.querySelector('.pwarn') as HTMLElement).getByRole('button', { name: '恢复默认' }));
  await waitFor(() => expect(restore).toHaveBeenCalledWith('提示词/精读提示词_v4.md'));
  expect(await screen.findByText(/恢复成自带的版本了，旧版在/)).toBeInTheDocument();
  await user.type(screen.getByRole('textbox', { name: '新提示词的名字' }), '写作提示词{Enter}');
  const made = (await screen.findByText('写作提示词')).closest('.prm') as HTMLElement;
  expect(within(made).getByRole('textbox', { name: '编辑 写作提示词' })).toHaveValue('# 写作提示词\n\n');
  // 自己建的没有「恢复默认」
  expect(within(made).queryByRole('button', { name: '恢复默认' })).toBeNull();
});

test('popover placement flips above near the bottom and is clamped inside the window', () => {
  expect(placePopover(100, 100, 360, 200, 1200, 800)).toEqual({ left: 76, top: 118, flipped: false });
  const low = placePopover(1180, 760, 360, 200, 1200, 800);
  expect(low.flipped).toBe(true);
  expect(low.top).toBe(550);
  expect(low.left).toBe(1200 - 360 - 8);
  // 上下都放不下：夹在窗口里
  const tall = placePopover(10, 300, 360, 780, 1200, 800);
  expect(tall.top).toBeGreaterThanOrEqual(8);
  expect(tall.left).toBe(8);
});

async function openPollen(source = createSampleSource(seed())) {
  const user = userEvent.setup();
  render(<V2App source={source} />);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', { name: /论文库/ }));
  await user.type(screen.getByRole('searchbox', { name: '搜论文' }), 'Pollen');
  await user.click(screen.getAllByText('花粉收集器与花期观察')[0]!);
  const sheet = await screen.findByRole('dialog', { name: '论文' });
  await waitFor(() => expect(sheet.querySelector('mark.qm[data-qid="sdone"]')).not.toBeNull());
  return { user, source, sheet };
}

test('clicking a question highlight opens a popover at the click: answer in Markdown, copy / follow-up / open in 问题', async () => {
  const { user, source, sheet } = await openPollen();
  const saveQuestions = vi.spyOn(source, 'greenhouseV2SaveQuestions');
  // 已答：回答按 Markdown 画出来
  fireEvent.click(sheet.querySelector('mark.qm[data-qid="sdone"]')!, { clientX: 300, clientY: 200 });
  let pop = screen.getByRole('dialog', { name: '问题' });
  expect(pop).toHaveClass('mpop');
  expect(pop.parentElement).toBe(document.getElementById('gh2'));
  expect(pop).toHaveTextContent('这四个条件是一起操纵的吗？');
  const ans = within(pop).getByLabelText('AI 的回答');
  expect(ans.querySelector('strong')).toHaveTextContent('不是。');
  expect(ans.querySelectorAll('li')).toHaveLength(2);
  // Esc 关小卡片，论文页还在
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog', { name: '问题' })).toBeNull();
  expect(screen.getByRole('dialog', { name: '论文' })).toBeInTheDocument();

  // 没答的：「还没有回答」+ 原文
  fireEvent.click(sheet.querySelector('mark.qm[data-qid="q2"]')!, { clientX: 300, clientY: 260 });
  pop = screen.getByRole('dialog', { name: '问题' });
  expect(pop).toHaveTextContent('还没有回答');
  expect(pop.querySelector('.mquote')).toHaveTextContent('收集器');
  // 追问：存成一条新问题，follow 指向原来那条
  await user.click(within(pop).getByRole('button', { name: '追问' }));
  await user.type(within(pop).getByRole('textbox', { name: '追问' }), '雨天的记录存放在哪里？');
  await user.click(within(pop).getByRole('button', { name: '存成追问' }));
  await waitFor(() => expect(saveQuestions).toHaveBeenCalled());
  const added = saveQuestions.mock.calls.at(-1)![0].find(q => q.text === '雨天的记录存放在哪里？')!;
  expect(added).toMatchObject({ follow: 'q2', paper: SR, reading: SR_READING, status: 'todo' });
  expect(screen.queryByRole('dialog', { name: '问题' })).toBeNull();

  // ✕ 关；点外面关
  fireEvent.click(sheet.querySelector('mark.qm[data-qid="q2"]')!, { clientX: 300, clientY: 260 });
  await user.click(within(screen.getByRole('dialog', { name: '问题' })).getByRole('button', { name: '关闭' }));
  expect(screen.queryByRole('dialog', { name: '问题' })).toBeNull();
  fireEvent.click(sheet.querySelector('mark.qm[data-qid="q2"]')!, { clientX: 300, clientY: 260 });
  fireEvent.pointerDown(sheet.querySelector('.pmeta')!);
  expect(screen.queryByRole('dialog', { name: '问题' })).toBeNull();

  // 在问题页打开：跳到问题页，展开这篇，追问排在原来那条后面
  fireEvent.click(sheet.querySelector('mark.qm[data-qid="q2"]')!, { clientX: 300, clientY: 260 });
  await user.click(within(screen.getByRole('dialog', { name: '问题' })).getByRole('button', { name: '在问题页打开' }));
  expect(await screen.findByRole('heading', { name: '问题' })).toBeInTheDocument();
  const region = await screen.findByRole('region', { name: /花粉收集器.*的问题（温室植物）/ });
  const order = Array.from(region.querySelectorAll<HTMLElement>('.qi')).map(el => el.dataset.qid);
  expect(order[order.indexOf('q2') + 1]).toBe(added.id);
  expect(region.querySelector(`.qi[data-qid="${added.id}"]`)).toHaveClass('follow');
});

test('clicking a note highlight shows the note in the same popover', async () => {
  const { user, sheet } = await openPollen();
  await waitFor(() => expect(sheet.querySelector('mark.an[data-nid="n1"]')).not.toBeNull());
  fireEvent.click(sheet.querySelector('mark.an[data-nid="n1"]')!, { clientX: 500, clientY: 300 });
  const pop = screen.getByRole('dialog', { name: '笔记' });
  expect(pop).toHaveTextContent('记录采样装置的高度');
  expect(pop.querySelector('.mquote')).toHaveTextContent('花粉采样装置');
  expect(within(pop).getByRole('button', { name: '复制' })).toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog', { name: '笔记' })).toBeNull();
});
