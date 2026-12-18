import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { highlightQuote } from '../src/renderer/src/greenhouse-v2/annotations';
import { renderMarkdown } from '../src/renderer/src/greenhouse-v2/model';
import { PdfViewer } from '../src/renderer/src/greenhouse-v2/PdfViewer';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { StoreContext, type Store } from '../src/renderer/src/greenhouse-v2/store';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import { fromSnapshot } from '../src/renderer/src/greenhouse-v2/model';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

vi.mock('pdfjs-dist', () => {
  class MockTextLayer {
    container: HTMLElement;
    constructor(opts: { container: HTMLElement }) {
      this.container = opts.container;
    }
    async render() {
      const span = document.createElement('span');
      span.textContent = 'Sample PDF TextLayer';
      this.container.appendChild(span);
    }
  }
  return {
    GlobalWorkerOptions: { workerSrc: '' },
    TextLayer: MockTextLayer,
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 12,
        getPage: async () => ({
          getViewport: ({ scale }: { scale: number }) => ({
            width: 600 * scale,
            height: 800 * scale,
            scale,
            transform: [scale, 0, 0, scale, 0, 0]
          }),
          getTextContent: async () => ({ items: [] }),
          render: () => ({ promise: Promise.resolve(), cancel() {} })
        })
      }),
      destroy: async () => undefined
    })
  };
});

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-worker.mjs' }));

describe('T7: renderMarkdown page citations, CJK bold and LaTeX', () => {
  test('handles spaced, range and comma-separated page citations', () => {
    const html = renderMarkdown('见〔p. 1〕、区间〔p.1-2〕以及多页〔p.1, p.4, p.7〕和中文顿号〔pp. 3、5〕。');
    expect(html).toContain('<button type="button" class="pg" data-pg="1">PDF p.1</button>');
    expect(html).toContain('<button type="button" class="pg" data-pg="1">PDF p.1-2</button>');
    expect(html).toContain('<button type="button" class="pg" data-pg="4">PDF p.4</button>');
    expect(html).toContain('<button type="button" class="pg" data-pg="7">PDF p.7</button>');
    expect(html).toContain('<button type="button" class="pg" data-pg="3">PDF p.3</button>');
    expect(html).toContain('<button type="button" class="pg" data-pg="5">PDF p.5</button>');
  });

  test('renders CJK punctuation bold and LaTeX without mangling currency', () => {
    const boldHtml = renderMarkdown('作者认为**「真实性」**和**（重要前提）**决定信任。');
    expect(boldHtml).toContain('<strong>「真实性」</strong>');
    expect(boldHtml).toContain('<strong>（重要前提）</strong>');

    const mathHtml = renderMarkdown('结果显著 $p = .065$ 且 $\\beta = 0.25$，预算在 $100 到 $200 之间。\n\n$$\\frac{a+b}{c}$$');
    expect(mathHtml).toContain('<span class="gh-math">p = .065</span>');
    expect(mathHtml).toContain('<span class="gh-math">β = 0.25</span>');
    expect(mathHtml).toContain('$100 到 $200');
    expect(mathHtml).toContain('<div class="gh-math-block"><span class="gh-frac"><span class="gh-num">a+b</span><span class="gh-den">c</span></span></div>');
  });
});

describe('T7: cross-tag highlightQuote and MarkPopover / PaperSheet controls', () => {
  test('highlightQuote spans across strong tags and never nests mark tags', () => {
    const box = document.createElement('div');
    box.innerHTML = '<p>这是<strong>「真实性」</strong>在服务中的关键作用。</p>';
    const ok1 = highlightQuote(box, {
      quote: '「真实性」在服务中的关键作用',
      className: 'qm',
      dataKey: 'qid',
      id: 'q1',
      title: '问一'
    });
    expect(ok1).toBe(true);
    expect(box.querySelectorAll('mark.qm').length).toBeGreaterThanOrEqual(2);
    expect(box.querySelector('mark mark')).toBeNull();

    // 第二条笔记高亮与第一条重叠时，不套娃 <mark>
    const ok2 = highlightQuote(box, {
      quote: '在服务中的关键作用',
      className: 'an',
      dataKey: 'nid',
      id: 'n1',
      title: '笔记一'
    });
    expect(ok2).toBe(true);
    expect(box.querySelector('mark mark')).toBeNull();
    expect(box.querySelector('mark[data-nid="n1"][data-qid="q1"]')).not.toBeNull();
  });

  test('MarkPopover edits/deletes unanswered question and PaperSheet toggles right rail', async () => {
    const user = userEvent.setup();
    const source = createSampleSource();
    render(<V2App source={source} />);
    await screen.findByText('文献库鸟瞰');
    await user.click(screen.getByRole('button', { name: /论文库/ }));
    await user.type(screen.getByRole('searchbox', { name: '搜论文' }), 'Pollen');
    await user.click(screen.getAllByText('花粉收集器与花期观察')[0]!);
    const sheet = await screen.findByRole('dialog', { name: '论文' });

    // 收起右栏 / 展开右栏
    expect(sheet.querySelector('aside.prail')).not.toBeNull();
    await user.click(within(sheet).getByRole('button', { name: '收起右栏' }));
    expect(sheet).toHaveClass('rail-hidden');
    expect(sheet.querySelector('aside.prail')).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: '展开右栏' }));
    expect(sheet.querySelector('aside.prail')).not.toBeNull();

    // 点未答的问题高亮，支持就地编辑与确认删除
    await waitFor(() => expect(sheet.querySelector('mark.qm[data-qid="q2"]')).not.toBeNull());
    fireEvent.click(sheet.querySelector('mark.qm[data-qid="q2"]')!, { clientX: 280, clientY: 220 });
    const pop = screen.getByRole('dialog', { name: '问题' });
    await user.click(within(pop).getByRole('button', { name: '编辑' }));
    const box = within(pop).getByRole('textbox', { name: '编辑问题内容' });
    await user.clear(box);
    await user.type(box, '更新后的未答问题');
    await user.click(within(pop).getByRole('button', { name: '保存' }));
    expect(await within(pop).findByText('更新后的未答问题')).toBeInTheDocument();

    await user.click(within(pop).getByRole('button', { name: '删除' }));
    await user.click(within(pop).getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '问题' })).toBeNull());
    expect(sheet.querySelector('mark.qm[data-qid="q2"]')).toBeNull();
  });
});

describe('T7: PdfViewer zoom, backspace page input, keyboard paging and TextLayer', () => {
  test('supports clearing page number via backspace, zoom buttons, keyboard paging and renders TextLayer', async () => {
    const user = userEvent.setup();
    const source = createSampleSource();
    vi.spyOn(source, 'greenhouseV2Pdf').mockResolvedValue({ name: 'demo.pdf', data: new Uint8Array([37, 80, 68, 70]) });
    const onPage = vi.fn();
    const model = fromSnapshot(structuredClone(SAMPLE) as never);
    const store = {
      model,
      source,
      config: null,
      reload: async () => undefined,
      updateConfig: async () => null,
      commit: () => true,
      savedModel: async () => model,
      undo: () => undefined,
      redo: () => undefined,
      toast: () => undefined,
      view: { name: 'lib' as const },
      go: () => undefined,
      openPaper: () => undefined,
      inbox: [],
      setInbox: () => undefined,
      askSel: new Set<string>(),
      setAskSel: () => undefined
    } as Store;

    const { rerender } = render(
      <StoreContext.Provider value={store}>
        <PdfViewer paperId="论文/Pollen 2021" page={3} onPage={onPage} onClose={() => undefined} />
      </StoreContext.Provider>
    );

    const input = (await screen.findByRole('textbox', { name: '跳到第几页' })) as HTMLInputElement;
    await screen.findByText('/ 12');
    await waitFor(() => expect(screen.getByText('Sample PDF TextLayer')).toBeInTheDocument());

    // 退格清空后不会立刻弹回 3，回车提交 9
    await user.clear(input);
    expect(input.value).toBe('');
    await user.type(input, '9{Enter}');
    expect(onPage).toHaveBeenCalledWith(9);

    // 缩放按钮
    const resetZoomBtn = screen.getByRole('button', { name: '重置缩放' });
    expect(resetZoomBtn).toHaveTextContent('100%');
    await user.click(screen.getByRole('button', { name: '放大' }));
    expect(resetZoomBtn).toHaveTextContent('115%');
    await user.click(screen.getByRole('button', { name: '缩小' }));
    expect(resetZoomBtn).toHaveTextContent('100%');

    // 键盘翻页
    const viewer = screen.getByRole('region', { name: 'PDF' }) as HTMLElement;
    viewer.focus();
    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(onPage).toHaveBeenCalledWith(4);
    rerender(
      <StoreContext.Provider value={store}>
        <PdfViewer paperId="论文/Pollen 2021" page={4} onPage={onPage} onClose={() => undefined} />
      </StoreContext.Provider>
    );
    fireEvent.keyDown(viewer, { key: 'ArrowLeft' });
    expect(onPage).toHaveBeenCalledWith(3);
  });
});
