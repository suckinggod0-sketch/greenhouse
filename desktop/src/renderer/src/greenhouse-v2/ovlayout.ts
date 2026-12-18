// 鸟瞰（canvas 2D 语义缩放）的纯计算部分：布局、相机、层级、命中。不碰 DOM，方便测试。
// 一级只看研究方向（论文淡成小点），二级论文亮起来、显示短名，三级才看得清精读（蓝）和问题（红）。
import { dayNumber, ixOf, whyColor, type Model } from './model';

export type OvKind = 'tree' | 'paper' | 'reading' | 'q' | 'note';
export type OvNode = {
  kind: OvKind; id: string; x: number; y: number; r: number; color: string;
  label: string; tip: string; date: string; day: number;
  /** 精读 / 问题挂在哪篇论文上；想法 / 日志挂在哪棵树上 */
  parent: OvNode | null;
  tree: string;
  read: boolean;
};
export type OvLink = { a: OvNode; b: OvNode; color: string };
export type OvLayout = {
  trees: OvNode[]; papers: OvNode[]; small: OvNode[]; notes: OvNode[];
  /** 每棵树连着哪些论文（一篇挂几棵树就连几根） */
  members: Map<string, OvNode[]>;
  links: OvLink[];
  byId: Map<string, OvNode>;
  bounds: { x0: number; y0: number; x1: number; y1: number };
  /** 最近 3 天新长出来的里面最新的 24 个：发光 */
  glow: Set<string>;
  dates: string[];
};

export type Camera = { x: number; y: number; k: number };
export const MIN_K = 0.3;
export const MAX_K = 8;
export const clampK = (k: number) => Math.max(MIN_K, Math.min(MAX_K, k));
/** 一级 < 1.1 ≤ 二级 < 2.8 ≤ 三级 */
export const levelOf = (k: number): 0 | 1 | 2 => (k < 1.1 ? 0 : k < 2.8 ? 1 : 2);
export const LEVEL_K = [0.62, 1.7, 4.4] as const;
export const LEVEL_NAMES = ['一级 · 研究方向', '二级 · 论文', '三级 · 精读与问题'] as const;
export const fade = (k: number, a: number, b: number) => Math.max(0, Math.min(1, (k - a) / (b - a)));

export const toScreen = (c: Camera, W: number, H: number, x: number, y: number): [number, number] => [(x - c.x) * c.k + W / 2, (y - c.y) * c.k + H / 2];
export const toWorld = (c: Camera, W: number, H: number, sx: number, sy: number): [number, number] => [(sx - W / 2) / c.k + c.x, (sy - H / 2) / c.k + c.y];

/** 以屏幕上 (sx, sy) 为中心缩放：鼠标下面那一点不动 */
export function zoomAt(c: Camera, W: number, H: number, sx: number, sy: number, factor: number): Camera {
  const [wx, wy] = toWorld(c, W, H, sx, sy);
  const k = clampK(c.k * factor);
  return { k, x: wx - (sx - W / 2) / k, y: wy - (sy - H / 2) / k };
}

/** 整张图放进窗口（停在一级） */
export function fitCamera(l: OvLayout, W: number, H: number): Camera {
  const { x0, y0, x1, y1 } = l.bounds;
  const k = Math.max(MIN_K, Math.min(1.05, Math.min(W / (x1 - x0 + 160), H / (y1 - y0 + 160))));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k };
}

/* ---------------- 布局：位置只跟「谁挂在谁下面」有关，按这个缓存；文字、颜色每次换数据重算（很便宜） ---------------- */
const GOLDEN = 2.39996;
const SPIRAL0 = 70;
const SPIRAL_STEP = 24;
const UNSORTED = '#9aa5a0';

let posCache: { key: string; pos: Map<string, [number, number]> } | null = null;
const layoutCache = new WeakMap<Model, OvLayout>();

function structureKey(m: Model, homeOf: Map<string, string>, order: Map<string, string[]>): string {
  const parts: string[] = [m.trees.map(t => t.id).join(',')];
  for (const [tree, ids] of order) parts.push(`${tree}:${ids.join('|')}`);
  for (const r of m.readings) parts.push(`r${r.id}>${r.paper}`);
  for (const q of m.questions) parts.push(`q${q.id}>${q.reading || q.paper}`);
  for (const n of m.notes) parts.push(`n${n.id}>${homeOf.get(n.id) ?? ''}`);
  return parts.join('\n');
}

export function overviewLayout(m: Model): OvLayout {
  const hit = layoutCache.get(m);
  if (hit) return hit;
  const ix = ixOf(m);
  const treeIds = new Set(m.trees.map(t => t.id));
  const treeColor = new Map(m.trees.map(t => [t.id, t.color]));
  // 每篇论文住在它第一棵（还存在的）树下面；读过的排在离树近的里圈
  const homeOf = new Map<string, string>();
  const order = new Map<string, string[]>();
  for (const t of m.trees) order.set(t.id, []);
  const papers = [...m.papers].sort((a, b) => (ix.readings(b.id).length - ix.readings(a.id).length) || a.added.localeCompare(b.added) || a.id.localeCompare(b.id));
  for (const p of papers) {
    const home = p.trees.find(t => treeIds.has(t)) ?? '';
    homeOf.set(p.id, home);
    const list = order.get(home);
    if (list) list.push(p.id); else order.set(home, [p.id]);
  }
  for (const n of m.notes) homeOf.set(n.id, n.trees.find(t => treeIds.has(t)) ?? '');

  const key = structureKey(m, homeOf, order);
  let pos = posCache?.key === key ? posCache.pos : null;
  if (!pos) {
    pos = new Map();
    const biggest = Math.max(1, ...[...order.values()].map(list => list.length));
    const clusterR = SPIRAL0 + Math.sqrt(biggest) * SPIRAL_STEP;
    const n = m.trees.length;
    const R = n <= 1 ? 0 : Math.max(360, clusterR * 1.25 / Math.sin(Math.PI / n));
    const treeAt = new Map<string, [number, number]>();
    m.trees.forEach((t, i) => {
      const a = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
      const at: [number, number] = [Math.cos(a) * R, Math.sin(a) * R * 0.78];
      treeAt.set(t.id, at);
      pos!.set(`t:${t.id}`, at);
    });
    treeAt.set('', [0, 0]);
    const readingsBy = new Map<string, string[]>();
    for (const r of m.readings) { const l = readingsBy.get(r.paper); if (l) l.push(r.id); else readingsBy.set(r.paper, [r.id]); }
    const questionsBy = new Map<string, string[]>();
    for (const q of m.questions) { if (!q.paper) continue; const l = questionsBy.get(q.paper); if (l) l.push(q.id); else questionsBy.set(q.paper, [q.id]); }
    for (const [tree, ids] of order) {
      const [tx, ty] = treeAt.get(tree) ?? [0, 0];
      ids.forEach((id, k) => {
        const a = k * GOLDEN;
        const rad = SPIRAL0 + Math.sqrt(k) * SPIRAL_STEP;
        const px = tx + Math.cos(a) * rad, py = ty + Math.sin(a) * rad;
        pos!.set(id, [px, py]);
        (readingsBy.get(id) ?? []).forEach((rid, j) => { const b = j * Math.PI * 0.9 + a; pos!.set(rid, [px + Math.cos(b) * 14, py + Math.sin(b) * 14]); });
        (questionsBy.get(id) ?? []).forEach((qid, j) => { const b = -j * 0.8 + a + Math.PI; pos!.set(qid, [px + Math.cos(b) * 20, py + Math.sin(b) * 20]); });
      });
    }
    // 想法 / 日志：在树和论文之间的一圈
    const noteCount = new Map<string, number>();
    for (const note of m.notes) {
      const tree = homeOf.get(note.id) ?? '';
      const k = noteCount.get(tree) ?? 0;
      noteCount.set(tree, k + 1);
      const [tx, ty] = treeAt.get(tree) ?? [0, 0];
      const a = (k % 12) * (Math.PI / 6) + 0.26, rad = 42 + Math.floor(k / 12) * 9;
      pos.set(note.id, [tx + Math.cos(a) * rad, ty + Math.sin(a) * rad]);
    }
    posCache = { key, pos };
  }

  const at = (id: string): [number, number] => pos!.get(id) ?? [0, 0];
  const byId = new Map<string, OvNode>();
  const mk = (node: Omit<OvNode, 'x' | 'y' | 'day'>): OvNode => { const [x, y] = at(node.kind === 'tree' ? `t:${node.id}` : node.id); const n = { ...node, x, y, day: dayNumber(node.date) }; byId.set(node.kind === 'tree' ? `t:${node.id}` : node.id, n); return n; };
  const count = new Map<string, number>();
  for (const p of m.papers) for (const t of p.trees) count.set(t, (count.get(t) ?? 0) + 1);
  let first = m.today;
  for (const d of [...m.papers.map(p => p.added), ...m.readings.map(r => r.date), ...m.notes.map(n => n.date)]) if (d && d < first) first = d;
  const trees = m.trees.map(t => mk({ kind: 'tree', id: t.id, r: 26, color: t.color, label: `${t.name}  ${count.get(t.id) ?? 0}`, tip: `${t.name} · ${count.get(t.id) ?? 0} 篇 · 点一下飞进去`, date: first, parent: null, tree: t.id, read: true }));
  const paperNodes: OvNode[] = [];
  for (const p of m.papers) {
    const rs = ix.readings(p.id);
    const r0 = rs.reduce<string>((d, r) => (!d || r.date < d ? r.date : d), '');
    const home = homeOf.get(p.id) ?? '';
    paperNodes.push(mk({
      kind: 'paper', id: p.id, r: rs.length ? 6 : 4, color: treeColor.get(home) ?? UNSORTED, label: p.short,
      tip: `${p.short}：${p.title}${rs.length ? ` · 精读 ${rs.length} 次` : ' · 还没精读'}`, date: r0 && r0 < p.added ? r0 : p.added,
      parent: null, tree: home, read: rs.length > 0
    }));
  }
  const small: OvNode[] = [];
  for (const r of m.readings) {
    const paper = byId.get(r.paper);
    if (!paper) continue;
    small.push(mk({ kind: 'reading', id: r.id, r: 2.6, color: '#7FB7FF', label: `第 ${r.round} 次 · ${r.by}`, tip: `第 ${r.round} 次精读 · ${r.by} · ${r.date.slice(5)}`, date: r.date, parent: paper, tree: paper.tree, read: true }));
  }
  for (const q of m.questions) {
    const paper = byId.get(q.paper);
    if (!paper) continue;
    small.push(mk({ kind: 'q', id: q.id, r: 2.2, color: '#FF8A7A', label: `问：${q.text.length > 10 ? `${q.text.slice(0, 10)}…` : q.text}`, tip: `${q.status === 'done' ? '已答' : '待问'}：${q.text}`, date: q.date, parent: paper, tree: paper.tree, read: true }));
  }
  const notes = m.notes.map(n => mk({
    kind: 'note', id: n.id, r: 3.4, color: '#F2C27B', label: n.title.length > 10 ? `${n.title.slice(0, 10)}…` : n.title,
    tip: `${n.kind === 'idea' ? '想法' : '日志'}：${n.title}`, date: n.date, parent: null, tree: homeOf.get(n.id) ?? '', read: true
  }));
  const members = new Map<string, OvNode[]>();
  for (const t of m.trees) members.set(t.id, []);
  for (const p of m.papers) { const node = byId.get(p.id)!; for (const t of p.trees) members.get(t)?.push(node); }
  const links: OvLink[] = [];
  for (const l of ix.links) { const a = byId.get(l.a), b = byId.get(l.b); if (a && b) links.push({ a, b, color: whyColor(l.why) }); }

  let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
  for (const n of byId.values()) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
  const today = dayNumber(m.today);
  const fresh = [...paperNodes, ...small, ...notes].filter(n => today - dayNumber(n.date) <= 2);
  fresh.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const dates = [...new Set([...byId.values()].map(n => n.date))].sort();
  const out: OvLayout = {
    trees, papers: paperNodes, small, notes, members, links, byId,
    bounds: { x0: x0 - 40, y0: y0 - 40, x1: x1 + 40, y1: y1 + 60 },
    glow: new Set(fresh.slice(0, 24).map(n => n.id)), dates
  };
  layoutCache.set(m, out);
  return out;
}

/** 屏幕坐标下点到了哪个节点：只在当前层级看得见的里面找 */
export function hitTest(l: OvLayout, c: Camera, W: number, H: number, sx: number, sy: number, visible: (n: OvNode) => boolean = () => true): OvNode | null {
  const [wx, wy] = toWorld(c, W, H, sx, sy);
  const lv = levelOf(c.k);
  const found: { node: OvNode | null; d: number } = { node: null, d: Infinity };
  const consider = (n: OvNode, lim: number) => {
    if (!visible(n)) return;
    const d = Math.hypot(n.x - wx, n.y - wy) * c.k;
    if (d < lim && d < found.d) { found.d = d; found.node = n; }
  };
  for (const n of l.trees) consider(n, Math.max(18, n.r * Math.min(1.4, c.k * 1.1) + 6));
  if (found.node) return found.node;
  for (const n of l.papers) if (lv >= 1 || n.read) consider(n, 10);
  if (lv >= 1) for (const n of l.notes) consider(n, 8);
  if (lv >= 2) for (const n of l.small) consider(n, 8);
  return found.node;
}

/** 测试用：清掉位置缓存 */
export function clearOverviewCache(): void { posCache = null; }
