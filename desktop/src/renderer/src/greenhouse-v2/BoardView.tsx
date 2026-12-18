// 白板：React Flow（MIT）。单击选中、双击打开、拉右边小圆点连线并选原因、编组、Alt 拖复制、撤销重做，快捷键照 PS / AI。
import {
  EdgeLabelRenderer, Handle, Position, ReactFlow, ReactFlowProvider, SelectionMode, useInternalNode, useNodesState, useReactFlow, useViewport,
  type Edge, type EdgeProps, type FinalConnectionState, type Node, type NodeProps
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ICON } from './icons';
import {
  addLink, GROUP_COLORS, isPaperId, ixOf, md, noteOf, paperOf, removeLink, safeStem, treeOf, uniqueId, WHY, whyColor,
  type FlatLink, type Model
} from './model';
import { useStore } from './store';
import { Bar } from './V2App';

const KEYS: [string, string][] = [
  ['V', '选择'], ['H，或按住空格', '抓手：拖动画布'], ['滚轮', '上下移动画布（Shift+滚轮 左右）'], ['Ctrl + 滚轮', '以鼠标为中心缩放'],
  ['Ctrl + / Ctrl −', '放大 / 缩小'], ['Ctrl 0', '整块白板放进窗口'], ['Ctrl 1', '回到 100%'], ['Shift + 单击', '加选 / 减选'],
  ['拖空白处', '框选'], ['Ctrl A', '全选'], ['方向键', '微移（Shift 一次 10 格）'], ['Alt + 拖', '复制想法贴纸'],
  ['Ctrl G', '把选中的编成一组'], ['Ctrl Shift G', '取消编组'], ['Delete', '删掉选中的'], ['Ctrl Z / Ctrl Shift Z', '撤销 / 重做'],
  ['双击', '打开论文 · 改想法 · 空白处写新想法'], ['Esc', '取消选择']
];

type StickerData = { kind: 'root' | 'paper' | 'note' | 'draft' | 'zone' | 'ghost'; ref: string };
type BoardNode = Node<StickerData>;
type BoardCtx = {
  model: Model; tree: string;
  editing: string | null; draft: { x: number; y: number } | null; editingZone: { id: string; isNew: boolean } | null;
  finishNote(id: string, title: string | null): void; finishDraft(title: string | null): void; finishZone(id: string, label: string | null): void;
  startZoneEdit(id: string): void;
  resizeZone(id: string, dw: number, dh: number): void;
  selLink: string | null; pickLink(key: string): void; dropLink(key: string): void;
};
const Ctx = createContext<BoardCtx | null>(null);
const useBoard = () => useContext(Ctx)!;
const linkKey = (l: FlatLink) => `${l.a}→${l.b}→${l.why}`;

/** 这棵树白板上有哪些贴纸：方向（根）、挂在这棵树上的论文、想法 / 日志 */
export function boardIds(m: Model, tree: string): string[] {
  return ['root', ...m.papers.filter(p => p.trees.includes(tree)).map(p => p.id), ...m.notes.filter(n => n.trees.includes(tree)).map(n => n.id)];
}
export function boardPositions(m: Model, tree: string): Record<string, [number, number]> {
  const saved = m.boards[tree]?.nodes ?? {};
  const ix = ixOf(m);
  const ps = m.papers.filter(p => p.trees.includes(tree)).slice()
    .sort((a, b) => (ix.readings(b.id).length - ix.readings(a.id).length) || a.short.localeCompare(b.short, 'zh'));
  const ns = m.notes.filter(n => n.trees.includes(tree));
  const cols = Math.max(3, Math.ceil(Math.sqrt(ps.length)));
  const rows = Math.max(1, Math.ceil(ps.length / cols));
  const out: Record<string, [number, number]> = {
    root: saved.root ?? [30, Math.round(40 + Math.min(rows, 8) * 75)]
  };
  ps.forEach((p, k) => {
    out[p.id] = saved[p.id] ?? [290 + (k % cols) * 260, 40 + Math.floor(k / cols) * 175];
  });
  const noteX = 290 + cols * 260 + 40;
  ns.forEach((n, k) => {
    out[n.id] = saved[n.id] ?? [noteX, 40 + k * 145];
  });
  return out;
}

/* ---------------- 贴纸 ---------------- */
function Grip() {
  return (<>
    <Handle type="source" position={Position.Right} id="h" className="h" />
    <Handle type="target" position={Position.Left} id="in" isConnectable={false} style={{ opacity: 0, pointerEvents: 'none', left: '50%', top: '50%' }} />
  </>);
}

function TitleInput({ initial, onDone }: { initial: string; onDone(value: string | null): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  // 双击之后 React Flow 还会处理一次鼠标抬起，稍等一下再抢焦点
  useEffect(() => {
    const grab = () => { if (ref.current && document.activeElement !== ref.current) { ref.current.focus(); ref.current.select(); } };
    grab();
    const timers = [setTimeout(grab, 30), setTimeout(grab, 120)];
    return () => timers.forEach(clearTimeout);
  }, []);
  const finish = (value: string | null) => { if (done.current) return; done.current = true; onDone(value); };
  return (
    <input ref={ref} className="ttl nodrag" defaultValue={initial} aria-label="想法的标题"
      onBlur={e => finish(e.currentTarget.value)}
      onKeyDown={(e: ReactKeyboardEvent<HTMLInputElement>) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(e.currentTarget.value); }
        if (e.key === 'Escape') { e.preventDefault(); finish(null); }
      }} />
  );
}

function RootSticker() {
  const { model, tree } = useBoard();
  const t = treeOf(model, tree);
  return <div className="stk glc root" style={{ background: t?.color }}><div className="k">研究方向</div><b>{t?.name}</b><Grip /></div>;
}

function PaperSticker({ data }: NodeProps<BoardNode>) {
  const { model } = useBoard();
  const ix = ixOf(model);
  const p = ix.paper.get(data.ref);
  if (!p) return null;
  const rs = ix.readings(p.id);
  const pr = ix.paperProgress(p.id);
  const nq = ix.todoBy.get(p.id) ?? 0;
  return (
    <div className={`stk glc${rs.length ? '' : ' unread'}`}>
      <div className="k"><i style={{ background: '#2BE08A' }} />论文{p.year ? ` · ${p.year}` : ''}{p.trees.length > 1 ? ` · 挂在 ${p.trees.length} 棵树上` : ''}</div>
      <b>{p.title}</b><div className="en">{p.en}</div>
      <div className="m">
        {rs.length ? <><span>精读 ×{rs.length}</span><span>核对 <em>{pr.done}/{pr.all}</em></span></> : <span>还没精读</span>}
        {nq ? <span style={{ color: 'var(--rose)' }}>待问 {nq}</span> : null}
        {p.pdf ? <span>PDF</span> : null}
      </div>
      <Grip />
    </div>
  );
}

function NoteSticker({ data }: NodeProps<BoardNode>) {
  const { model, editing, finishNote } = useBoard();
  const n = ixOf(model).note.get(data.ref);
  if (!n) return null;
  return (
    <div className={`stk glc ${n.kind}${data.kind === 'ghost' ? ' ghost' : ''}`}>
      <div className="k">{n.kind === 'idea' ? '想法' : '日志'} · {md(n.date)}</div>
      {editing === n.id ? <TitleInput initial={n.title} onDone={value => finishNote(n.id, value)} /> : <b>{n.title}</b>}
      <Grip />
    </div>
  );
}

function DraftSticker() {
  const { finishDraft } = useBoard();
  return <div className="stk glc idea"><div className="k">想法 · 新的</div><TitleInput initial="新想法" onDone={finishDraft} /></div>;
}

function ZoneBox({ data, width, height }: NodeProps<BoardNode>) {
  const { model, tree, editingZone, finishZone, startZoneEdit, resizeZone } = useBoard();
  const g = model.boards[tree]?.groups.find(x => x.id === data.ref);
  if (!g) return null;
  return (
    <div className="zone" style={{ borderColor: `${g.color}55`, background: `${g.color}0d`, width: width ?? g.w, height: height ?? g.h }}>
      {editingZone?.id === g.id ? (
        <input className="nodrag" defaultValue={g.label} autoFocus aria-label="分组名字" style={{ color: g.color }}
          onFocus={e => e.currentTarget.select()}
          onBlur={e => finishZone(g.id, e.currentTarget.value)}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') finishZone(g.id, null); }} />
      ) : (
        <div className="zone-bar">
          <span className="zone-drag" style={{ color: g.color }} title="拖动移动分组，双击改名" onDoubleClick={e => { e.stopPropagation(); startZoneEdit(g.id); }}>{g.label}</span>
          <span className="zone-tools nodrag">
            <button type="button" aria-label={`缩小分组 ${g.label}`} title="缩小分组框" onClick={e => { e.stopPropagation(); resizeZone(g.id, -60, -40); }}>－</button>
            <button type="button" aria-label={`放大分组 ${g.label}`} title="放大分组框" onClick={e => { e.stopPropagation(); resizeZone(g.id, 60, 40); }}>＋</button>
          </span>
        </div>
      )}
    </div>
  );
}

const nodeTypes = { root: RootSticker, paper: PaperSticker, note: NoteSticker, ghost: NoteSticker, draft: DraftSticker, zone: ZoneBox };

/* ---------------- 连线 ---------------- */
type Box = [number, number, number, number];
function boxOf(node: ReturnType<typeof useInternalNode>): Box | null {
  if (!node) return null;
  const w = node.measured.width ?? 200, h = node.measured.height ?? 80;
  return [node.internals.positionAbsolute.x + w / 2, node.internals.positionAbsolute.y + h / 2, w, h];
}
function edgePt(c: Box, o: [number, number]): [number, number] {
  const [x, y, w, h] = c;
  const dx = o[0] - x, dy = o[1] - y;
  const s = Math.min(Math.abs(w / 2 / (dx || 1e-6)), Math.abs(h / 2 / (dy || 1e-6)));
  return [x + dx * s, y + dy * s];
}

function MemEdge({ source, target }: EdgeProps) {
  const a = boxOf(useInternalNode(source)), b = boxOf(useInternalNode(target));
  if (!a || !b) return null;
  return <path className="react-flow__edge-path" d={`M${a[0]},${a[1]} L${b[0]},${b[1]}`} />;
}

function WhyEdge({ id, source, target, data }: EdgeProps<Edge<{ why: string }>>) {
  const { selLink, pickLink, dropLink } = useBoard();
  const a = boxOf(useInternalNode(source)), b = boxOf(useInternalNode(target));
  if (!a || !b) return null;
  const p1 = edgePt(a, [b[0], b[1]]), p2 = edgePt(b, [a[0], a[1]]);
  const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
  const cx = mx + (p2[1] - p1[1]) * 0.12, cy = my - (p2[0] - p1[0]) * 0.12;
  const why = data?.why ?? '';
  const c = whyColor(why);
  return (
    <>
      <path className="lk" d={`M${p1[0]},${p1[1]} Q${cx},${cy} ${p2[0]},${p2[1]}`} stroke={c} />
      <EdgeLabelRenderer>
        <span className={`why nodrag nopan${selLink === id ? ' sel' : ''}`} title="单击选中、按 Delete 删除；或双击删除"
          style={{ left: (p1[0] + 2 * cx + p2[0]) / 4, top: (p1[1] + 2 * cy + p2[1]) / 4, background: c }}
          onClick={e => { e.stopPropagation(); pickLink(id); }}
          onDoubleClick={e => { e.stopPropagation(); dropLink(id); }}>{why}</span>
      </EdgeLabelRenderer>
    </>
  );
}
const edgeTypes = { mem: MemEdge, why: WhyEdge };

/* ---------------- 白板 ---------------- */
type Pick = { a: string; b: string; x: number; y: number };

function Board({ tree, sheetOpen }: { tree: string; sheetOpen: boolean }) {
  const { model, commit, undo, redo, toast, openPaper } = useStore();
  const flow = useReactFlow<BoardNode>();
  const { zoom } = useViewport();
  const wrap = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<'v' | 'h'>('v');
  const [space, setSpace] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [editingZone, setEditingZone] = useState<{ id: string; isNew: boolean } | null>(null);
  const [selLink, setSelLink] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [ghosts, setGhosts] = useState<Record<string, [number, number]>>({});
  const [onlyRead, setOnlyRead] = useState(false);
  const altDrag = useRef<Record<string, [number, number]> | null>(null);
  const hand = tool === 'h' || space;
  const tr = treeOf(model, tree);

  const links = useMemo(() => ixOf(model).links, [model]);
  const linkByKey = useMemo(() => new Map(links.map(l => [linkKey(l), l])), [links]);

  const visibleIds = useMemo(() => {
    const ids = boardIds(model, tree);
    if (!onlyRead) return new Set(ids);
    const ix = ixOf(model);
    return new Set(ids.filter(id => !isPaperId(id) || ix.readings(id).length > 0));
  }, [model, tree, onlyRead]);

  const derived = useMemo<BoardNode[]>(() => {
    const pos = boardPositions(model, tree);
    const groups = model.boards[tree]?.groups ?? [];
    return [
      ...groups.map(g => ({ id: `zone:${g.id}`, type: 'zone', position: { x: g.x, y: g.y }, data: { kind: 'zone' as const, ref: g.id }, width: g.w, height: g.h, draggable: true, dragHandle: '.zone-drag', selectable: false, connectable: false, zIndex: -1 })),
      ...Object.entries(pos).filter(([id]) => visibleIds.has(id)).map(([id, p]) => ({
        id, type: id === 'root' ? 'root' : isPaperId(id) ? 'paper' : 'note', position: { x: p[0], y: p[1] },
        data: { kind: (id === 'root' ? 'root' : isPaperId(id) ? 'paper' : 'note') as StickerData['kind'], ref: id }
      })),
      ...Object.entries(ghosts).map(([id, p]) => ({ id: `ghost:${id}`, type: 'ghost', position: { x: p[0], y: p[1] }, data: { kind: 'ghost' as const, ref: id }, draggable: false, selectable: false, connectable: false })),
      ...(draft ? [{ id: 'draft', type: 'draft', position: { x: draft.x, y: draft.y }, data: { kind: 'draft' as const, ref: 'draft' }, draggable: false, selectable: false, connectable: false }] : [])
    ];
  }, [model, tree, ghosts, draft, visibleIds]);

  const [nodes, setNodes, onNodesChange] = useNodesState<BoardNode>(derived);
  useEffect(() => {
    setNodes(prev => {
      const selected = new Set(prev.filter(n => n.selected).map(n => n.id));
      return derived.map(n => (selected.has(n.id) ? { ...n, selected: true } : n));
    });
  }, [derived, setNodes]);

  const edges = useMemo<Edge[]>(() => {
    const out: Edge[] = [];
    for (const id of visibleIds) if (isPaperId(id)) out.push({ id: `mem:${id}`, source: 'root', target: id, sourceHandle: 'h', targetHandle: 'in', type: 'mem', className: 'mem', selectable: false, focusable: false });
    for (const l of links) if (visibleIds.has(l.a) && visibleIds.has(l.b)) out.push({ id: linkKey(l), source: l.a, target: l.b, sourceHandle: 'h', targetHandle: 'in', type: 'why', data: { why: l.why }, selectable: false, focusable: false });
    return out;
  }, [visibleIds, links]);

  const selectedIds = () => nodes.filter(n => n.selected && n.data.kind !== 'zone').map(n => n.id);
  const savePositions = (draftModel: Model, moves: Record<string, [number, number]>) => {
    const board = draftModel.boards[tree] ?? (draftModel.boards[tree] = { tree, nodes: {}, groups: [] });
    const pos = boardPositions(draftModel, tree);
    for (const [id, p] of Object.entries(pos)) if (!board.nodes[id]) board.nodes[id] = p;
    for (const [id, p] of Object.entries(moves)) board.nodes[id] = [Math.round(p[0]), Math.round(p[1])];
  };

  /* ---- 编辑想法 / 新想法 / 分组名 ---- */
  const finishNote = useCallback((id: string, title: string | null) => {
    setEditing(null);
    if (title === null) return;
    const value = title.trim() || '新想法';
    if (commit(m => { const n = noteOf(m, id); if (n) n.title = value; })) toast(`已存进 ${id}.md`);
  }, [commit, toast]);
  const finishDraft = useCallback((title: string | null) => {
    const at = draft;
    setDraft(null);
    if (title === null || !at) return;
    const value = title.trim() || '新想法';
    let made = '';
    commit(m => {
      made = uniqueId(m, '想法', safeStem(value));
      m.notes.push({ id: made, kind: 'idea', title: value, trees: [tree], date: m.today, links: [], body: `# ${value}\n` });
      savePositions(m, { [made]: [at.x, at.y] });
    });
    if (made) { toast(`已存成 ${made}.md`); setNodes(prev => prev.map(n => ({ ...n, selected: n.id === made }))); }
  }, [draft, commit, tree, toast, setNodes]);
  const finishZone = useCallback((id: string, label: string | null) => {
    const isNew = editingZone?.isNew ?? false;
    setEditingZone(null);
    if (label === null) return;
    commit(m => { const g = m.boards[tree]?.groups.find(x => x.id === id); if (g) g.label = label.trim() || '新分组'; }, { record: !isNew });
  }, [editingZone, commit, tree]);

  const dropLink = useCallback((key: string) => {
    const l = linkByKey.get(key);
    if (!l) return;
    commit(m => removeLink(m, l));
    setSelLink(null);
    toast(`删掉了「${l.why}」这条线。Ctrl Z 能找回`);
  }, [linkByKey, commit, toast]);

  /* ---- 操作 ---- */
  const fit = useCallback(() => { void flow.fitView({ padding: 0.08, maxZoom: 1.5, duration: 200 }); }, [flow]);
  const zoomStep = (dir: number) => { void (dir > 0 ? flow.zoomIn({ duration: 120 }) : flow.zoomOut({ duration: 120 })); };

  const groupSel = () => {
    const ids = selectedIds().filter(id => id !== 'root');
    if (!ids.length) { toast('先选中几张贴纸（Shift 单击或框选），再编组'); return; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const id of ids) {
      const n = flow.getNode(id);
      if (!n) continue;
      const w = n.measured?.width ?? 200, h = n.measured?.height ?? 90;
      x0 = Math.min(x0, n.position.x); y0 = Math.min(y0, n.position.y); x1 = Math.max(x1, n.position.x + w); y1 = Math.max(y1, n.position.y + h);
    }
    const gid = `g${Date.now().toString(36)}`;
    commit(m => {
      const board = m.boards[tree] ?? (m.boards[tree] = { tree, nodes: {}, groups: [] });
      board.groups.push({ id: gid, x: Math.round(x0 - 26), y: Math.round(y0 - 30), w: Math.round(x1 - x0 + 52), h: Math.round(y1 - y0 + 56), label: '新分组', color: GROUP_COLORS[board.groups.length % GROUP_COLORS.length]! });
    });
    setEditingZone({ id: gid, isNew: true });
    toast('编成一组了。直接打字起名，回车确认');
  };
  const ungroupSel = () => {
    const pos = boardPositions(model, tree);
    const ids = selectedIds();
    const hit = (model.boards[tree]?.groups ?? []).filter(g => ids.some(id => { const p = pos[id]; return p && p[0] >= g.x && p[1] >= g.y && p[0] <= g.x + g.w && p[1] <= g.y + g.h; }));
    if (!hit.length) { toast('选中的贴纸不在任何组里'); return; }
    commit(m => { const b = m.boards[tree]; if (b) b.groups = b.groups.filter(g => !hit.some(h => h.id === g.id)); });
    toast(`取消了 ${hit.length} 个编组，贴纸都还在`);
  };
  const delSel = () => {
    if (selLink) { dropLink(selLink); return; }
    const ids = selectedIds().filter(id => id !== 'root');
    if (!ids.length) return;
    let nI = 0, nP = 0;
    const kept: string[] = [];
    commit(m => {
      for (const id of ids) {
        const p = paperOf(m, id);
        if (p) {
          if (p.trees.length <= 1) { kept.push(p.short); continue; }
          p.trees = p.trees.filter(t => t !== tree);
          delete m.boards[tree]?.nodes[id];
          nP++;
          continue;
        }
        const n = noteOf(m, id);
        if (!n) continue;
        n.trees = n.trees.filter(t => t !== tree);
        delete m.boards[tree]?.nodes[id];
        if (!n.trees.length) {
          m.notes = m.notes.filter(x => x.id !== id);
          for (const item of [...m.papers, ...m.notes, ...m.readings]) item.links = item.links.filter(l => l.to !== id);
          for (const b of Object.values(m.boards)) delete b.nodes[id];
        }
        nI++;
      }
    });
    toast([nI ? `删了 ${nI} 张想法` : '', nP ? `${nP} 篇论文从这棵树上取下了` : '', kept.length ? `${kept.join('、')} 只挂在这一棵树上，留着没删（要删论文去论文库）` : ''].filter(Boolean).join('；') + (nI || nP ? '。Ctrl Z 能找回' : ''));
  };
  const nudge = (dx: number, dy: number) => {
    const ids = selectedIds();
    if (!ids.length) return;
    const pos = boardPositions(model, tree);
    commit(m => savePositions(m, Object.fromEntries(ids.filter(id => pos[id]).map(id => [id, [pos[id]![0] + dx, pos[id]![1] + dy] as [number, number]]))));
  };
  const autoLay = () => {
    const ix = ixOf(model);
    const ps = model.papers.filter(p => p.trees.includes(tree)).slice()
      .sort((a, b) => (ix.readings(b.id).length - ix.readings(a.id).length) || a.short.localeCompare(b.short, 'zh'));
    const is = model.notes.filter(n => n.trees.includes(tree));
    const cols = Math.max(3, Math.ceil(Math.sqrt(ps.length)));
    const rows = Math.max(1, Math.ceil(ps.length / cols));
    const moves: Record<string, [number, number]> = { root: [30, Math.round(40 + Math.min(rows, 8) * 75)] };
    ps.forEach((p, k) => { moves[p.id] = [290 + (k % cols) * 260, 40 + Math.floor(k / cols) * 175]; });
    const noteX = 290 + cols * 260 + 40;
    is.forEach((n, k) => { moves[n.id] = [noteX, 40 + k * 145]; });
    commit(m => savePositions(m, moves));
    setTimeout(fit, 60);
    toast('排成了树形：方向 → 论文 → 想法。Ctrl Z 能回到你原来摆的样子');
  };
  const resizeZone = useCallback((id: string, dw: number, dh: number) => {
    commit(m => {
      const g = m.boards[tree]?.groups.find(x => x.id === id);
      if (!g) return;
      g.w = Math.max(160, g.w + dw);
      g.h = Math.max(100, g.h + dh);
    });
  }, [commit, tree]);

  /* ---- 键盘：跟 PS / AI 一样 ---- */
  useEffect(() => {
    const blocked = () => sheetOpen || Boolean(document.querySelector('#gh2 .modal-bg'));
    const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && Boolean(t.closest('input, textarea, select, [contenteditable="true"]'));
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target) || blocked()) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (e.key === 'Escape') { setNodes(prev => prev.map(n => ({ ...n, selected: false }))); setSelLink(null); setPick(null); return; }
      if (e.key === ' ') { e.preventDefault(); setSpace(true); return; }
      if (mod && (k === '=' || k === '+')) { e.preventDefault(); zoomStep(1); return; }
      if (mod && k === '-') { e.preventDefault(); zoomStep(-1); return; }
      if (mod && k === '0') { e.preventDefault(); fit(); return; }
      if (mod && k === '1') { e.preventDefault(); void flow.zoomTo(1, { duration: 120 }); return; }
      if (mod && k === 'a') { e.preventDefault(); setNodes(prev => prev.map(n => ({ ...n, selected: n.id !== 'root' && n.data.kind !== 'zone' && n.data.kind !== 'ghost' && n.data.kind !== 'draft' }))); return; }
      if (mod && k === 'g') { e.preventDefault(); if (e.shiftKey) ungroupSel(); else groupSel(); return; }
      if (mod) return;
      if (k === 'v') { setTool('v'); return; }
      if (k === 'h') { setTool('h'); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delSel(); return; }
      const ar = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      if (ar && selectedIds().length) { e.preventDefault(); const s = e.shiftKey ? 10 : 1; nudge(ar[0] * s, ar[1] * s); }
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false); };
    const blur = () => setSpace(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  });

  useEffect(() => { const t = setTimeout(fit, 30); return () => clearTimeout(t); }, [fit]);

  /* ---- 连线：拉小圆点，松开在另一张贴纸上，选原因 ---- */
  const onConnectEnd = (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    const from = state.fromNode?.id;
    const point = 'changedTouches' in event ? event.changedTouches[0]! : event;
    const under = document.elementsFromPoint(point.clientX, point.clientY).map(el => el.closest('.react-flow__node')).find(Boolean) as HTMLElement | undefined;
    const to = state.toNode?.id ?? under?.dataset.id;
    if (!from || !to || to === from || to === 'root' || from === 'root' || to.includes(':') || to === 'draft') return;
    const r = wrap.current!.getBoundingClientRect();
    // 菜单大约 340 高：靠近底边就往上弹，靠近左右边就往里收
    const x = Math.min(Math.max(point.clientX - r.left, 120), r.width - 120);
    const y = point.clientY - r.top + 360 > r.height ? Math.max(8, point.clientY - r.top - 360) : point.clientY - r.top;
    setPick({ a: from, b: to, x, y });
  };
  const choose = (why: string) => {
    if (!pick) return;
    commit(m => { addLink(m, pick.a, pick.b, why); });
    setPick(null);
    toast(`连上了：${why}。已写进 ${ixOf(model).label(pick.a).slice(0, 8)}… 的 .md`);
  };

  // 拖动时 Board 每帧都会重画；ctx 不变，贴纸就不用跟着重画
  const ctx = useMemo<BoardCtx>(() => ({
    model, tree, editing, draft, editingZone, finishNote, finishDraft, finishZone,
    startZoneEdit: id => setEditingZone({ id, isNew: false }),
    resizeZone,
    selLink, pickLink: key => { setSelLink(key); setNodes(prev => prev.map(n => ({ ...n, selected: false }))); }, dropLink
  }), [model, tree, editing, draft, editingZone, finishNote, finishDraft, finishZone, resizeZone, selLink, dropLink, setNodes]);

  return (
    <Ctx.Provider value={ctx}>
      <Bar title={tr?.name ?? '白板'} sub={`单击选中，双击打开，拉右边小圆点连线 · ${model.boards[tree]?.file ?? `白板/${tree}.canvas`}`}>
        <div className="tools gl" role="toolbar" aria-label="白板工具">
          <button type="button" className="btn" aria-pressed={tool === 'v'} title="选择（V）" aria-label="选择工具" onClick={() => setTool('v')}>{ICON.arrow}</button>
          <button type="button" className="btn" aria-pressed={tool === 'h'} title="抓手（H，或按住空格）" aria-label="抓手工具" onClick={() => setTool('h')}>{ICON.hand}</button><i className="div" />
          <button type="button" className="btn" title="缩小（Ctrl −）" aria-label="缩小" onClick={() => zoomStep(-1)}>−</button>
          <button type="button" className="btn zm" title="整块放进窗口（Ctrl 0）" onClick={fit}>{Math.round(zoom * 100)}%</button>
          <button type="button" className="btn" title="放大（Ctrl +）" aria-label="放大" onClick={() => zoomStep(1)}>＋</button><i className="div" />
          <button type="button" className="btn" title="撤销（Ctrl Z）" aria-label="撤销" onClick={undo}>{ICON.undo}</button>
          <button type="button" className="btn" title="重做（Ctrl Shift Z）" aria-label="重做" onClick={redo}>{ICON.redo}</button><i className="div" />
          <button type="button" className="btn" aria-pressed={onlyRead} onClick={() => setOnlyRead(x => !x)}>只看已精读</button>
          <button type="button" className="btn" title="编组（Ctrl G）" onClick={groupSel}>编组</button>
          <button type="button" className="btn" onClick={autoLay}>排成树形</button>
          <button type="button" className="btn" aria-pressed={showKeys} onClick={() => setShowKeys(v => !v)}>快捷键</button>
        </div>
      </Bar>
      <div className="view">
        <div ref={wrap} className={`board${hand ? ' hand' : ''}`}
          onDoubleClick={e => {
            const t = e.target as HTMLElement;
            if (!t.closest('.react-flow__pane') || hand) return;
            const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
            setDraft({ x: p.x - 95, y: p.y - 30 });
          }}>
          <ReactFlow<BoardNode>
            nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange}
            panOnDrag={hand ? [0, 1] : [1]} selectionOnDrag={!hand} selectionMode={SelectionMode.Partial} nodesDraggable={!hand}
            panOnScroll zoomOnScroll={false} zoomOnDoubleClick={false} zoomActivationKeyCode="Control" multiSelectionKeyCode="Shift"
            deleteKeyCode={null} disableKeyboardA11y minZoom={0.25} maxZoom={3} proOptions={{ hideAttribution: true }}
            onPaneClick={() => { setSelLink(null); setPick(null); }}
            onNodeClick={() => { setSelLink(null); setPick(null); }}
            onNodeDoubleClick={(_e, node) => {
              if (node.data.kind === 'paper') openPaper(node.id);
              else if (node.data.kind === 'note') setEditing(node.id);
            }}
            onNodeDragStart={(e, _node, dragged) => {
              setPick(null);
              const notes = dragged.filter(n => n.data.kind === 'note');
              if (e.altKey && notes.length) {
                altDrag.current = Object.fromEntries(notes.map(n => [n.id, [n.position.x, n.position.y] as [number, number]]));
                setGhosts(altDrag.current);
              } else altDrag.current = null;
            }}
            onNodeDragStop={(_e, _node, dragged) => {
              const moves: Record<string, [number, number]> = {};
              const zoneMoves: Record<string, [number, number]> = {};
              for (const n of dragged) {
                if (n.data.kind === 'zone') zoneMoves[n.data.ref] = [Math.round(n.position.x), Math.round(n.position.y)];
                else moves[n.id] = [n.position.x, n.position.y];
              }
              const dup = altDrag.current;
              altDrag.current = null;
              setGhosts({});
              if (dup) {
                const made: string[] = [];
                commit(m => {
                  for (const [id, start] of Object.entries(dup)) {
                    const n = noteOf(m, id);
                    if (!n || !moves[id]) continue;
                    const copyId = uniqueId(m, n.kind === 'idea' ? '想法' : '日志', safeStem(n.title));
                    m.notes.push({ ...n, id: copyId, trees: [tree], date: m.today, links: [] });
                    moves[copyId] = moves[id]!;
                    moves[id] = start;
                    made.push(copyId);
                  }
                  savePositions(m, moves);
                });
                setNodes(prev => prev.map(n => ({ ...n, selected: made.includes(n.id) })));
                toast(`复制了 ${made.length} 张想法`);
                return;
              }
              const pos = boardPositions(model, tree);
              const nodeChanged = Object.entries(moves).some(([id, p]) => !pos[id] || Math.abs(pos[id]![0] - p[0]) > 0.5 || Math.abs(pos[id]![1] - p[1]) > 0.5);
              const zoneChanged = Object.keys(zoneMoves).length > 0;
              if (nodeChanged || zoneChanged) {
                commit(m => {
                  if (nodeChanged) savePositions(m, moves);
                  if (zoneChanged && m.boards[tree]) {
                    for (const g of m.boards[tree]!.groups) {
                      const zp = zoneMoves[g.id];
                      if (zp) { g.x = zp[0]; g.y = zp[1]; }
                    }
                  }
                });
              }
            }}
            onConnectEnd={onConnectEnd}
          />
          {pick ? (
            <div className="pick gl" style={{ left: pick.x, top: pick.y }} onPointerDown={e => e.stopPropagation()}>
              <p>为什么连这两张？</p>
              {Object.keys(WHY).map(w => <button key={w} type="button" className="btn" style={{ boxShadow: `inset 3px 0 0 ${WHY[w]}` }} onClick={() => choose(w)}>{w}</button>)}
              <input placeholder="自己写一个原因，回车" aria-label="自定义原因" autoFocus={false}
                onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && e.currentTarget.value.trim()) choose(e.currentTarget.value.trim()); if (e.key === 'Escape') setPick(null); }} />
            </div>
          ) : null}
          {showKeys ? (
            <aside className="keys gl">
              <h3>快捷键，和 PS / AI 一样</h3>
              <dl>{KEYS.map(([k, d]) => (
                <div key={k} style={{ display: 'contents' }}>
                  <dt>{k.split(/(，|\s\/\s)/).map((x, i) => (/^(，|\s\/\s)$/.test(x) ? <span key={i} style={{ color: 'var(--ink-3)' }}>{x.trim() === '/' ? ' / ' : '，'}</span> : <kbd key={i}>{x}</kbd>))}</dt>
                  <dd>{d}</dd>
                </div>
              ))}</dl>
              <p className="note">工具栏上的按钮能做同样的事，不记快捷键也行。</p>
            </aside>
          ) : null}
        </div>
      </div>
    </Ctx.Provider>
  );
}

export function BoardView({ tree, sheetOpen }: { tree: string; sheetOpen: boolean }) {
  return <ReactFlowProvider><Board tree={tree} sheetOpen={sheetOpen} /></ReactFlowProvider>;
}
