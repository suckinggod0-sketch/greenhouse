// 论文/资料库：每棵树一叠液态玻璃卡（像苹果的通知叠在一起），右上角 +N；点一下摊开，再点收起。读过的排在最上面。可以搜。
import { useMemo, useState } from 'react';
import { PaperEditModal } from './CrudModals';
import { isWarningPaper, ixOf, PAPER_STATUS_LIST, paperStatus, type Model, type PaperStatus, type V2Paper } from './model';
import { useStore } from './store';
import { Bar } from './V2App';
import { useVocab } from './vocab';

type Pile = { id: string; name: string; color: string; papers: V2Paper[] };
export type LibFilter = { onlyRead?: boolean; hideWarn?: boolean; status?: PaperStatus | 'all' };

const NO_TREE = '__none__';

export function piles(m: Model, query: string, filter: LibFilter = {}): Pile[] {
  const ix = ixOf(m);
  const q = query.trim().toLowerCase();
  const match = (p: V2Paper) => {
    if (filter.onlyRead && ix.readings(p.id).length === 0) return false;
    if (filter.hideWarn && isWarningPaper(p)) return false;
    if (filter.status && filter.status !== 'all' && paperStatus(m, p) !== filter.status) return false;
    return !q || `${p.title} ${p.en} ${p.short} ${p.year ?? ''} ${p.venue} ${p.kw.join(' ')}`.toLowerCase().includes(q);
  };
  const rank = (a: V2Paper, b: V2Paper) =>
    (ix.readings(b.id).length - ix.readings(a.id).length) || ((b.year ?? 0) - (a.year ?? 0)) || a.title.localeCompare(b.title, 'zh');
  const known = new Set(m.trees.map(t => t.id));
  const out: Pile[] = m.trees.map(t => ({ id: t.id, name: t.name, color: t.color, papers: m.papers.filter(p => p.trees.includes(t.id) && match(p)).sort(rank) }));
  const loose = m.papers.filter(p => !p.trees.some(t => known.has(t)) && match(p)).sort(rank);
  if (loose.length) out.push({ id: NO_TREE, name: '还没挂到树上', color: '#9aa5a0', papers: loose });
  return out.filter(pile => pile.papers.length);
}

function PaperCard({ p }: { p: V2Paper }) {
  const { model, openPaper } = useStore();
  const v = useVocab();
  const ix = ixOf(model);
  const rs = ix.readings(p.id).length;
  const todo = ix.todoBy.get(p.id) ?? 0;
  const pr = ix.paperProgress(p.id);
  const links = ix.linksBy.get(p.id)?.length ?? 0;
  return (
    <button type="button" className="pc" onClick={() => openPaper(p.id)}>
      <b>{p.title}</b>
      <small>{[p.short, p.year, p.venue].filter(Boolean).join(' · ')}</small>
      <span className="m">
        <span className={rs ? 'read' : ''}>{rs ? `${v.reading} ×${rs}` : `还没${v.reading}`}</span>
        {pr.all ? <span>{v.check} {pr.done}/{pr.all}</span> : null}
        {todo ? <em>待问 {todo}</em> : null}
        {links ? <span>连线 {links}</span> : null}
        {p.trees.length > 1 ? <span>挂在 {p.trees.length} 棵树上</span> : null}
        {p.pdf ? <span>PDF</span> : null}
      </span>
    </button>
  );
}

export function LibraryView() {
  const { model, openPaper } = useStore();
  const v = useVocab();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [onlyRead, setOnlyRead] = useState(false);
  const [hideWarn, setHideWarn] = useState(false);
  const [status, setStatus] = useState<PaperStatus | 'all'>('all');
  const [creating, setCreating] = useState(false);
  const list = useMemo(() => piles(model, query, { onlyRead, hideWarn, status }), [model, query, onlyRead, hideWarn, status]);
  const searching = query.trim().length > 0 || onlyRead || hideWarn || status !== 'all';
  const found = new Set(list.flatMap(pile => pile.papers.map(p => p.id))).size;
  const toggle = (id: string) => setOpen(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <>
      <Bar title={v.library} sub={v.libSub}>
        <button type="button" className="btn pri" onClick={() => setCreating(true)}>＋ 新建{v.item}</button>
      </Bar>
      <div className="view">
        <div className="lib">
          <div className="filter">
            <input type="search" value={query} onChange={e => setQuery(e.currentTarget.value)} placeholder={`搜${v.item}名、英文名、作者、年份、关键词`} aria-label={`搜${v.item}`} />
            <button type="button" className="btn" aria-pressed={onlyRead} onClick={() => setOnlyRead(x => !x)}>只看已{v.reading}</button>
            <button type="button" className="btn" aria-pressed={hideWarn} onClick={() => setHideWarn(x => !x)}>排除预警</button>
            <span className="seg2" role="group" aria-label="按阅读状态筛选">
              <button type="button" aria-pressed={status === 'all'} onClick={() => setStatus('all')}>全部</button>
              {PAPER_STATUS_LIST.map(([st, label]) => (
                <button key={st} type="button" aria-pressed={status === st} onClick={() => setStatus(st)}>{label}</button>
              ))}
            </span>
            <span className="note">{searching ? `找到 ${found} 篇` : `${model.papers.length} 篇`} · 一篇挂几棵树就出现在几叠里</span>
          </div>
          <div className="stacks">
            {list.map(pile => {
              const isOpen = searching || open.has(pile.id);
              if (isOpen) {
                return (
                  <section key={pile.id} className="open-stack" aria-label={pile.name}>
                    <div className="collapse gl">
                      <span className="sh-head"><i style={{ background: pile.color }} /><b>{pile.name}</b></span>
                      <span className="note">{pile.papers.length} 篇</span><span className="sp" />
                      {searching ? null : <button type="button" className="btn" onClick={() => toggle(pile.id)}>收起</button>}
                    </div>
                    <div className="list gl">{pile.papers.map(p => <PaperCard key={p.id} p={p} />)}</div>
                  </section>
                );
              }
              const top = pile.papers[0]!;
              const reads = ixOf(model).readings(top.id).length;
              return (
                <button key={pile.id} type="button" className="stack" aria-expanded={false} aria-label={`展开 ${pile.name}，${pile.papers.length} 篇`} onClick={() => toggle(pile.id)}>
                  {pile.papers.length > 2 ? <span className="sh s2" /> : null}
                  {pile.papers.length > 1 ? <span className="sh" /> : null}
                  <span className="top gl">
                    <span className="sh-head"><i style={{ background: pile.color }} /><b>{pile.name}</b>{pile.papers.length > 1 ? <span className="n">+{pile.papers.length - 1}</span> : null}</span>
                    <span className="ttl">{top.title}</span>
                    <span className="note">{top.short}{top.year ? ` · ${top.year}` : ''} · {reads ? `${v.reading} ×${reads}` : `还没${v.reading}`}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {model.papers.length ? (list.length ? null : <p className="note">没搜到。换个词试试，或者清空搜索框。</p>)
            : <p className="note">{v.library}是空的。把 AI 整理的{v.reading} .md 拖进收件箱，选「{v.newItemLabel}」就有了。</p>}
        </div>
      </div>
      {creating ? <PaperEditModal onClose={() => setCreating(false)} onSaved={id => openPaper(id)} /> : null}
    </>
  );
}
