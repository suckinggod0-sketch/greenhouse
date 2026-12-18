import { expect, test } from 'vitest';
import type { V2Snapshot } from '../src/shared/contracts';
import { addAnnotation } from '../src/renderer/src/greenhouse-v2/annotations';
import {
  exportComparisonMarkdown, extractCompareRow, fromSnapshot, globalSearch, packText
} from '../src/renderer/src/greenhouse-v2/model';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';

const paper = '论文/Seedlight';
function sample() {
  const m = fromSnapshot(structuredClone(SAMPLE) as unknown as V2Snapshot);
  const second = m.readings.find(r => r.paper === paper && r.round === 2)!;
  return { m, second };
}

test('一条划词笔记只命中一次，隐藏标记不参与搜索和问题打包，保留前言及后续章节', () => {
  const { m, second } = sample();
  const md = addAnnotation('## 我的笔记\n自写前言A116\n\n## 研究方法\n后续章节A119\n', {
    id: 'only_hidden_117', date: '2026-12-17', page: null, quote: '原句A115', text: '核对参与度量表A117'
  });
  second.md = md;
  const hits = globalSearch(m, 'A117');
  expect(hits).toHaveLength(1);
  expect(hits[0]).toMatchObject({ kind: 'annotation', readingId: second.id, id: 'only_hidden_117' });
  expect(globalSearch(m, 'only_hidden_117')).toHaveLength(0);
  for (const word of ['A116', 'A119']) {
    const [hit] = globalSearch(m, word);
    expect(hit?.kind).toBe('reading');
    expect(hit?.snippet).not.toContain('only_hidden_117');
  }
  const q = m.questions.find(x => x.reading === second.id)!;
  const pack = packText(m, [q.id], true);
  expect(pack).toContain('核对参与度量表A117');
  expect(pack).not.toContain('only_hidden_117');
  expect(second.md).toBe(md);
});

test('旧写法的笔记只索引一次，真实的正文命中仍保留', () => {
  const { m, second } = sample();
  second.md = '## 核心观点\r\n真实内容Q120\r\n## 我的笔记\r\n> 真实内容Q120 〔p.3〕\r\n\r\n旧批注Q121';
  expect(globalSearch(m, 'Q121').map(h => h.kind)).toEqual(['annotation']);
  expect(globalSearch(m, 'Q120').map(h => h.kind)).toEqual(['reading', 'annotation']);
});

test('横向对比可以回到示例中第一轮的研究问题和核心观点，也能读到三句话', () => {
  const { m } = sample();
  const row = extractCompareRow(m, paper);
  expect(row.question).toContain('薄荷会发出更多新叶吗');
  expect(row.claim).toContain('靠窗的薄荷长出了更多新叶');
  expect(row.theory).toContain('光照与植物生长');
  expect(row.sources.claim).toMatchObject({ round: 1, by: '观察员甲', heading: '核心观点' });
  expect(extractCompareRow(m, '论文/Sprout 2023').claim).toContain('幼叶上的水滴先滑落');
  expect(exportComparisonMarkdown([row])).toContain('第 1 次精读 · 观察员甲 · 核心观点');
});

test('逐栏查找有内容的最新一轮，跳过占位、私笔记中的小标题和代码', () => {
  const { m, second } = sample();
  second.md = [
    '## 我自己发现的细节', '与论文结论无关的个人感想',
    '## 核心结论', '还没写。',
    '## 我的笔记', '### 研究问题', '我的私人问题', '### 核心观点', '我的个人猜测',
    '## 研究怎么做的', '两次访谈', '~~~md', '## 核心主张', '代码示例', '~~~',
    '## 局限与前提', '仅限门店 | 样本单一'
  ].join('\n');
  const row = extractCompareRow(m, paper);
  expect(row.claim).toContain('靠窗的薄荷长出了更多新叶');
  expect(row.sources.question?.round).toBe(1);
  expect(row.method).toBe('两次访谈');
  expect(row.sources.method?.readingId).toBe(second.id);
  expect(row.limits).toBe('仅限门店 | 样本单一');
  expect(exportComparisonMarkdown([row])).toContain('仅限门店 \\| 样本单一');
});

test('按精读模板从立论地图和专题段落提取对应栏，不把整张立论地图当理论', () => {
  const { m, second } = sample();
  second.md = [
    '## 1. 立论地图', '| 问题 | 回答 |', '| --- | --- |',
    '| 作者想弄清什么（研究问题） | 何时更可信？ |', '| 作者主张什么（核心结论） | 见到实物更可信。 |',
    '| 推翻或修正了谁的什么结论 | 其他作者 |',
    '## 2. 这项研究要回答什么', '- **理论**：信号理论', '- 假设：H1',
    '## 5. 结果和值得注意的地方', '- 作者自己说的局限：没有现场实验'
  ].join('\n');
  expect(extractCompareRow(m, paper)).toMatchObject({
    question: '何时更可信？', claim: '见到实物更可信。', theory: '信号理论', limits: '没有现场实验'
  });
});
