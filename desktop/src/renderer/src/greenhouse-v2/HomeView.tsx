import { allowPillars } from './bgfx';
import { KnowledgeTree3D } from './KnowledgeTree3D';
import { activity, ixOf, keywordWeights, md, progress } from './model';
import { Overview } from './Overview';
import type { OvNode } from './ovlayout';
import { useStore } from './store';
import type { TreeNode3D } from './tree3d';
import { setUi, usePerf, useUi, useLight } from './ui';
import { Bar } from './V2App';
import { RuneView } from './RuneView';
import { useVocab } from './vocab';

export function HomeView({ obscured = false }: { obscured?: boolean }) {
  const { model, go, openPaper, toast } = useStore();
  const ui = useUi();
  const light = useLight();
  const { profile } = usePerf();
  const v = useVocab();
  const ix = ixOf(model);
  const acts = activity(model);
  const nQ = model.questions.filter(q => q.status === 'todo').length;
  const openAny = (id: string) => {
    const paper = ix.paper.get(id);
    if (paper) { openPaper(paper.id); return; }
    const note = model.notes.find(n => n.id === id);
    if (note) { go({ name: 'notes', note:id }); return; }
  };
  const pickNode = (node: OvNode) => {
    if (node.kind === 'tree') go({ name: 'board', tree: node.id });
    else if (node.kind === 'paper') openPaper(node.id);
    else if (node.kind === 'reading' && node.parent) openPaper(node.parent.id, node.id);
    else if (node.kind === 'q') { const q = model.questions.find(x => x.id === node.id); if (q?.paper) openPaper(q.paper, q.reading || null); }
    else if (node.kind === 'note') openAny(node.id);
  };
  const pickTreeNode = (node: TreeNode3D) => {
    if (node.kind === 'tree') go({ name: 'board', tree: node.treeId });
    else if (node.kind === 'note') go({ name: 'notes', note:node.id });
    else if (node.paperId) openPaper(node.paperId, node.readingId ?? null);
  };

  const todo = model.readings.filter(r => ix.paper.has(r.paper)).map(r => ({ r, p: progress(r) })).filter(x => x.p.done < x.p.all);
  const allowed = allowPillars(profile);
  const mode = ui.homeMode==='rune'&&!allowed ? 'net' : ui.homeMode;
  const runeHint = profile.webgl ? '点击尖角放大，拖动旋转，滚轮缩放' : '';
  return (
    <>
      <Bar title="鸟瞰" sub={v.homeSub}>
        <div className="seg2 theme-now" role="group" aria-label="温室明暗">
  <button type="button" aria-label="日景" aria-pressed={light} onClick={()=>setUi({theme:'light'})}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="12" cy="12" r="4.3"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></svg>日景
  </button>
  <button type="button" aria-label="夜景" aria-pressed={!light} onClick={()=>setUi({theme:'dark'})}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M20.8 14A9 9 0 0 1 10 3.1 9 9 0 1 0 20.8 14Z"/></svg>夜景
  </button>
</div>
        <div className="seg2" role="group" aria-label="鸟瞰显示模式">
          <button type="button" aria-pressed={mode === 'net'} onClick={() => setUi({ homeMode: 'net' })}>星图网络</button>
          <button type="button" aria-pressed={mode === 'tree'} onClick={() => setUi({ homeMode: 'tree' })}>3D 知识树</button>
          <button type="button" disabled={!allowed} title={allowed?undefined:'请在设置的「背景与玻璃」里选择高或超高档'} aria-pressed={mode === 'rune'} onClick={() => setUi({ homeMode: 'rune' })}>狂野符文</button>
        </div>
      </Bar>
      <div className="view">
        <div className="home">
          <section className="panel gp">
            <header>
              <h2>{v.overviewTitle}</h2>
              <span>
                {mode === 'rune' ? runeHint : mode === 'tree'
                  ? '拖拽旋转 3D 知识树，滚轮缩放 · 点击树枝或根系查看对应文献与想法'
                  : '滚轮放大缩小，拖动挪画面 · 最近 3 天新长出来的会发亮'}
              </span>
            </header>
            {mode === 'rune' ? <RuneView obscured={obscured} /> : mode === 'tree' ? (
              <KnowledgeTree3D model={model} onOpen={pickTreeNode} />
            ) : (
              <>
                <Overview model={model} onOpen={pickNode} />
                <div className="legend"><span><i style={{ background: 'transparent', boxShadow: '0 0 0 2px #fff inset' }} />{v.tree}</span><span><i style={{ background: '#2BE08A' }} />{v.item}（颜色跟它的树）</span><span><i style={{ background: '#7FB7FF' }} />{v.reading}</span><span><i style={{ background: '#F2C27B' }} />想法 / 日志</span><span><i style={{ background: '#FF8A7A' }} />问题</span></div>
              </>
            )}
          </section>
          <aside className="hs">
            <section className="panel"><div className="stats">
              <div className="stat"><b>{model.papers.length}</b><span>{v.item}</span></div>
              <div className="stat"><b>{model.readings.length}</b><span>{v.readingUnit}</span></div>
              <div className="stat"><b>{ix.links.length}</b><span>条连线</span></div>
              <div className="stat"><b>{nQ}</b><span>个待问</span></div>
            </div></section>
            <section className="panel"><h3>最近在做</h3>
              <ol className="act">{acts.map((a, i) => (
                <li key={`${a.id}-${i}`}><time>{md(a.date)}</time><span>{a.what}：<button type="button" onClick={() => openAny(a.id)}>{ix.label(a.id)}</button></span></li>
              ))}</ol>
              {acts.length ? null : <p className="note">还没有动静。把{v.reading}拖进收件箱试试。</p>}
            </section>
            <section className="panel"><h3>最近两周关注的关键词</h3>
              <div className="kwc">{keywordWeights(model).slice(0, 40).map(([k, n]) => (
                <button key={k} type="button" style={{ fontSize: Math.min(22, 12 + n * 2), fontWeight: n > 3 ? 600 : 400 }} onClick={() => {
                  const hit = model.papers.filter(p => p.kw.includes(k));
                  toast(hit.length ? `「${k}」出现在：${hit.map(p => p.short).join('、')}` : `「${k}」出现在你最近的想法和日志里`);
                }}>{k}<sup>{n}</sup></button>
              ))}</div>
              <p className="note">按你最近两周读过、问过、写过的{v.item}统计</p>
            </section>
            <section className="panel"><h3>还没{v.check}完的{v.reading}</h3>
              <div className="todo">{todo.map(({ r, p }) => (
                <button key={r.id} type="button" onClick={() => openPaper(r.paper, r.id)}>
                  <b>{ix.paper.get(r.paper)?.short} · 第 {r.round} 次</b><small>已{v.check} {p.done}/{p.all} 条</small>
                  <div className="bar2"><i style={{ width: `${p.all ? (p.done / p.all) * 100 : 0}%` }} /></div>
                </button>
              ))}</div>
              {todo.length ? null : <p className="note">都{v.check}完了。</p>}
            </section>
          </aside>
        </div>
      </div>
    </>
  );
}
