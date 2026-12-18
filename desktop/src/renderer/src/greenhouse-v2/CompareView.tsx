// 横向对比：勾几篇论文并排看「研究问题 / 核心主张 / 理论 / 方法 / 局限」，可一键复制 Markdown 或存成汇报草稿。
import { useEffect, useMemo, useState } from 'react';
import { compareFields, exportComparisonMarkdown, extractCompareRow, ixOf, safeStem, uniqueId } from './model';
import { useStore } from './store';
import { Bar } from './V2App';
import { useVocab } from './vocab';

async function copyMarkdown(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function CompareView() {
  const { model, commit, openPaper, toast, go } = useStore();
  const v = useVocab();
  const ix = ixOf(model);

  const [query, setQuery] = useState('');
  const [treeFilter, setTreeFilter] = useState('all');
  const [onlyRead, setOnlyRead] = useState(false);
  const [selected, setSelected] = useState<string[]>(() => {
    const read = model.papers.filter(p => ix.readings(p.id).length > 0).slice(0, 3);
    const seed = read.length ? read : model.papers.slice(0, 3);
    return seed.map(p => p.id);
  });

  useEffect(() => {
    const valid = new Set(model.papers.map(p => p.id));
    setSelected(prev => {
      const kept = prev.filter(id => valid.has(id));
      return kept.length === prev.length ? prev : kept;
    });
  }, [model.papers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return model.papers.filter(p => {
      if (onlyRead && ix.readings(p.id).length === 0) return false;
      if (treeFilter !== 'all' && !p.trees.includes(treeFilter)) return false;
      if (!q) return true;
      return `${p.title} ${p.en} ${p.short} ${p.venue} ${p.kw.join(' ')} ${p.year ?? ''}`.toLowerCase().includes(q);
    });
  }, [model.papers, ix, onlyRead, treeFilter, query]);

  const rows = useMemo(
    () => selected.map(id => extractCompareRow(model, id)),
    [model, selected]
  );

  const toggle = (id: string) => {
    setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleCopy = async () => {
    if (!rows.length) return;
    const mdText = exportComparisonMarkdown(rows);
    const ok = await copyMarkdown(mdText);
    toast(ok ? '已复制 Markdown 对比表' : '当前环境无法访问剪贴板，请点「存成汇报草稿」保存');
  };

  const handleSaveDraft = () => {
    if (!rows.length) return;
    const mdText = exportComparisonMarkdown(rows);
    const firstTree = model.papers.find(p => p.id === rows[0]?.paperId)?.trees[0];
    commit(draft => {
      const stem = safeStem(`横向对比_${draft.today}`);
      const id = uniqueId(draft, '想法', stem);
      const title = id.replace(/^[^/]+\//, '');
      draft.notes.push({
        id,
        kind: 'idea',
        title,
        trees: firstTree ? [firstTree] : [],
        date: draft.today,
        links: rows.map(r => ({ to: r.paperId, why: '想法来源' })),
        body: mdText
      });
    });
    toast('已存到「笔记 → 想法与草稿」', { label: '去看看', run: () => go({ name: 'notes' }) });
  };

  return (
    <>
      <Bar title="横向对比" sub={`并排比较几篇${v.item}的研究问题、核心主张、理论、方法与局限`}>
        <button type="button" className="btn" disabled={!rows.length} onClick={() => void handleCopy()}>
          复制对比表（Markdown）
        </button>
        <button type="button" className="btn pri" disabled={!rows.length} onClick={handleSaveDraft}>
          存成汇报草稿
        </button>
      </Bar>
      <div className="view">
        <div className="cmp-layout">
          <aside className="cmp-side gl" aria-label={`选择要对比的${v.item}`}>
            <input
              type="search"
              aria-label={`筛选对比${v.item}`}
              placeholder={`搜标题 / 作者 / 关键词`}
              value={query}
              onChange={e => setQuery(e.currentTarget.value)}
            />
            <div className="cmp-filters">
              <select aria-label={`按${v.tree}筛选`} value={treeFilter} onChange={e => setTreeFilter(e.currentTarget.value)}>
                <option value="all">全部{v.tree}</option>
                {model.trees.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button type="button" className="btn" aria-pressed={onlyRead} onClick={() => setOnlyRead(x => !x)}>
                只看已{v.reading}
              </button>
            </div>
            <div className="cmp-meta">
              <span className="note">已选 {selected.length} 篇</span>
              {selected.length ? (
                <button type="button" className="btn" onClick={() => setSelected([])}>清空</button>
              ) : null}
            </div>
            <div className="cmp-checks">
              {filtered.map(p => {
                const checked = selected.includes(p.id);
                const rc = ix.readings(p.id).length;
                return (
                  <label key={p.id} className={checked ? 'cmp-chk active' : 'cmp-chk'}>
                    <input type="checkbox" checked={checked} onChange={() => toggle(p.id)} />
                    <span>
                      <b>{p.short || p.title}</b>
                      <small>{p.title}{rc ? ` · ${v.reading} ×${rc}` : ''}</small>
                    </span>
                  </label>
                );
              })}
              {filtered.length ? null : <p className="note">没有符合条件的{v.item}。</p>}
            </div>
          </aside>
          <main className="cmp-main gl">
            {rows.length ? (
              <div className="cmp-scroll">
                <table className="cmp-table">
                  <thead>
                    <tr>
                      <th>论文</th>
                      <th>年份 / 期刊</th>
                      <th>研究问题</th>
                      <th>核心主张 / 结论</th>
                      <th>理论 / 机制</th>
                      <th>方法 / 样本</th>
                      <th>局限 / 前提</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.paperId}>
                        <td>
                          <button type="button" className="cmp-paper" onClick={() => openPaper(r.paperId)}>
                            <b>{r.title}</b>
                            {r.short && r.short !== r.title ? <small>{r.short}</small> : null}
                          </button>
                        </td>
                        <td>{[r.year ?? '', r.venue].filter(Boolean).join(' · ') || '—'}</td>
                        {compareFields.map(field => {
                          const src = r.sources[field];
                          return (
                            <td key={field}>
                              {r[field]}
                              {src ? (
                                <button
                                  type="button"
                                  className="cmp-paper"
                                  title={`${src.by} · ${src.heading}`}
                                  aria-label={`${r.short || r.title} · 第 ${src.round} ${v.readingUnit} · ${src.by} · ${src.heading}`}
                                  onClick={() => openPaper(r.paperId, src.readingId)}
                                >
                                  <b>第 {src.round} {v.readingUnit} ↗</b>
                                </button>
                              ) : null}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="note">在左侧勾选 2 篇以上{v.item}即可横向对比，对比结果可以复制为 Markdown 或存成汇报草稿。</p>
            )}
          </main>
        </div>
      </div>
    </>
  );
}
