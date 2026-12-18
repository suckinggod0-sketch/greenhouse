import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { extractPromptForCopy, readInboxFile } from '../src/renderer/src/greenhouse-v2/model';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';

describe('T6: readInboxFile and extractPromptForCopy', () => {
  test('readInboxFile detects model source and year without hardcoding DeepSeek', () => {
    const gemini = readInboxFile('Gray-2007-第1次-Gemini.md', '# Gray 2007 精读\n\n## 1. 立论地图\n这是第一段摘要。');
    expect(gemini).toMatchObject({ title: 'Gray 2007 精读', sections: 1, by: 'Gemini', year: 2007 });

    const claude = readInboxFile('reading_note.md', '---\nby: Claude\nyear: 2024\n---\n# 标题\n\n正文内容');
    expect(claude).toMatchObject({ title: '标题', by: 'Claude', year: 2024 });

    const selfNote = readInboxFile('Pollen-第2次-我.md', '# 自读\n\n思考');
    expect(selfNote.by).toBe('我');

    const fallback = readInboxFile('plain.md', '# 无署名精读\n\n普通内容');
    expect(fallback.by).toBe('AI');
    expect(fallback.year).toBeNull();
  });

  test('extractPromptForCopy extracts fenced block under 复制给 AI 的提示词 and falls back otherwise', () => {
    const doc = [
      '# 精读提示词 v5',
      '',
      '## 和 v4 比改了什么',
      '| a | b |',
      '|---|---|',
      '| 立论地图 | 修改记录 |',
      '',
      '## 复制给 AI 的提示词',
      '',
      '```',
      '真正要复制给 AI 的提示词',
      '## 1. 立论地图',
      '```'
    ].join('\n');
    expect(extractPromptForCopy(doc)).toEqual({
      extracted: true,
      text: '真正要复制给 AI 的提示词\n## 1. 立论地图'
    });

    const plain = '# 术语对照\n\nAgency = 能动性\n';
    expect(extractPromptForCopy(plain)).toEqual({ extracted: false, text: plain });
  });
});

describe('T6: persistent InboxView and v5 prompt copy', () => {
  test('InboxView persists dropped files across remounts, searches target, attaches with model, and deletes', async () => {
    const user = userEvent.setup();
    const source = createSampleSource();
    const addSpy = vi.spyOn(source, 'greenhouseV2InboxAdd');
    const rmSpy = vi.spyOn(source, 'greenhouseV2InboxRemove');
    const saveReading = vi.spyOn(source, 'greenhouseV2SaveReading');

    const first = render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');
    await user.click(screen.getByRole('button', { name: /^收件箱/ }));

    const fileInput = document.querySelector('.inbox input[type="file"]') as HTMLInputElement;
    const f1 = new File(['# 第一篇 Gemini 精读\n\n## 1. 立论地图\n这是内容。'], 'demo-gemini-2024.md', { type: 'text/markdown' });
    const f2 = new File(['# 误放的文件\n\n## 节\n删掉'], 'wrong-claude.md', { type: 'text/markdown' });
    await act(async () => {
      await user.upload(fileInput, [f1, f2]);
    });

    await waitFor(() => expect(addSpy).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('第一篇 Gemini 精读')).toBeInTheDocument();
    expect(screen.getByText('误放的文件')).toBeInTheDocument();
    first.unmount();

    // 重新挂载应用（模拟重开软件）：收件箱自动从存储读回
    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');
    await user.click(screen.getByRole('button', { name: /^收件箱/ }));
    const wrongCard = (await screen.findByText('误放的文件')).closest('.ib') as HTMLElement;
    const demoCard = screen.getByText('第一篇 Gemini 精读').closest('.ib') as HTMLElement;

    // 删掉误放的文件
    await user.click(within(wrongCard).getByRole('button', { name: '删除' }));
    await waitFor(() => expect(rmSpy).toHaveBeenCalledWith('wrong-claude.md'));
    expect(screen.queryByText('误放的文件')).toBeNull();

    // 搜索目标条目并挂上，模型来源识别为 Gemini（或手动点选）
    expect(within(demoCard).getByRole('textbox', { name: '谁读的' })).toHaveValue('Gemini');
    await user.type(within(demoCard).getByRole('searchbox', { name: '搜目标论文' }), 'Pollen');
    await user.click(within(demoCard).getByRole('button', { name: /Pollen 2021/ }));
    await user.click(within(demoCard).getByRole('button', { name: '挂到「Pollen 2021」' }));

    await waitFor(() => expect(saveReading).toHaveBeenCalled());
    const savedReading = saveReading.mock.calls.at(-1)![0];
    expect(savedReading.by).toBe('Gemini');
    expect(savedReading.paper).toBe('论文/Pollen 2021');
    await waitFor(() => expect(rmSpy).toHaveBeenCalledWith('demo-gemini-2024.md'));
  });

  test('SettingsView prompts show v5 and copy extracts prompt body by default with full-doc fallback button', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });

    const source = createSampleSource();
    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');
    await user.click(screen.getByRole('button', { name: '设置' }));
    await user.click(screen.getByRole('button', { name: '系统提示词' }));

    const v5Row = (await screen.findByText('精读提示词 v5')).closest('.prm') as HTMLElement;
    await user.click(within(v5Row).getByRole('button', { name: '复制' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]![0]).toBe('你是一位耐心的导师，带研究生精读论文。');
    expect(writeText.mock.calls[0]![0]).not.toContain('和 v4 比改了什么');

    await user.click(within(v5Row).getByRole('button', { name: '复制全文' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls[1]![0]).toContain('和 v4 比改了什么');
  });
});
