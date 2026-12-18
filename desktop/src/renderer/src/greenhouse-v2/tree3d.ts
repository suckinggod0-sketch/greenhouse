// 三维点云知识树：把温室里的「研究方向（树）→ 论文 → 精读/问题」和地下的「想法/日志（共生根系）」
// 建成一根根从土壤里长出来的 3D 枝干节点树（纯数据结构，不碰 DOM，方便单测）。
import { ixOf, paperStatus, whyColor, type Model } from './model';

export type TreePt = {
  x: number;
  y: number;
  z: number;
  r: number;
  color: string;
  alpha: number;
  birth: number;
  kind: 'soil' | 'root' | 'trunk' | 'branch';
  treeId?: string;
};

export type TreeNode3D = {
  id: string;
  kind: 'tree' | 'paper' | 'note' | 'q';
  label: string;
  sub: string;
  treeId: string;
  x: number;
  y: number;
  z: number;
  r: number;
  color: string;
  birth: number;
  read: boolean;
  paperId?: string;
  readingId?: string;
  year?: number | null;
};

export type TreeBough = {
  treeId: string;
  name: string;
  color: string;
  yaw: number;
  count: number;
  readCount: number;
  x: number;
  y: number;
  z: number;
};

export type KnowledgeTreeData = {
  limbs: Limb[];
  pts: TreePt[];
  nodes: TreeNode3D[];
  boughs: TreeBough[];
  links: [number, number, string][];
};

function seedHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number): () => number {
  let a = seed || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseHex(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [43, 224, 138];
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function blendHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  const u = Math.min(1, Math.max(0, t));
  const ch = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return `#${ch(r1 + (r2 - r1) * u)}${ch(g1 + (g2 - g1) * u)}${ch(b1 + (b2 - b1) * u)}`;
}

type Vec3 = [number, number, number];
const BARK_DARK = '#8C5B38';
const BARK_LIT = '#C78A57';
const SOIL_WARM = '#7D5C3E';

export function buildKnowledgeTree(m: Model, maxParticles = 2200): KnowledgeTreeData {
  const ix = ixOf(m);
  const budget = Math.max(240, maxParticles);
  const pts: TreePt[] = [];
  const nodes: TreeNode3D[] = [];
  const boughs: TreeBough[] = [];
  const nodeIndex = new Map<string, number>();

  const trees = m.trees.length ? m.trees : [{ id: 'main', name: '默认主题', color: '#2BE08A' }];
  const boughCount = trees.length;

  // 1. 土壤与菌丝地平线 (y ≈ 0)
  const soilCount = Math.round(budget * 0.2);
  const soilRng = makeRng(seedHash(`soil:${m.root}:${m.papers.length}`));
  for (let i = 0; i < soilCount; i++) {
    const rad = Math.sqrt(soilRng()) * 1.68;
    const ang = soilRng() * Math.PI * 2;
    const wave = Math.sin(ang * 3 + rad * 4) * 0.028 * (1 - rad * 0.45);
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const y = wave + (soilRng() - 0.5) * 0.032;
    const hot = soilRng() > 0.84;
    pts.push({
      x,
      y,
      z,
      r: hot ? 1.7 + soilRng() * 1.1 : 1.0 + soilRng() * 0.9,
      color: hot ? '#45E2A0' : blendHex(SOIL_WARM, '#2A4E43', soilRng() * 0.7),
      alpha: hot ? 0.65 : 0.22 + (1 - rad / 1.75) * 0.28,
      birth: 0.02 + (rad / 1.7) * 0.18,
      kind: 'soil'
    });
  }

  // 2. 地下根系 (y < 0)：把想法与日志作为「真菌共生节点」挂在根梢上
  const rootEndPts: Vec3[] = [];
  const rootBranches = Math.max(5, Math.min(9, boughCount + 2));
  const rootPtBudget = Math.round(budget * 0.16);
  const ptsPerRoot = Math.max(10, Math.floor(rootPtBudget / rootBranches));
  for (let i = 0; i < rootBranches; i++) {
    const rRng = makeRng(seedHash(`root:${i}:${m.notes.length}`));
    const baseAng = (i / rootBranches) * Math.PI * 2 + 0.3;
    const p0: Vec3 = [(rRng() - 0.5) * 0.06, 0.01, (rRng() - 0.5) * 0.06];
    const p1: Vec3 = [Math.cos(baseAng) * 0.35, -0.22 - rRng() * 0.12, Math.sin(baseAng) * 0.35];
    const p2: Vec3 = [
      Math.cos(baseAng + (rRng() - 0.5) * 0.5) * (0.78 + rRng() * 0.35),
      -0.46 - rRng() * 0.28,
      Math.sin(baseAng + (rRng() - 0.5) * 0.5) * (0.78 + rRng() * 0.35)
    ];
    rootEndPts.push(p2);
    for (let s = 0; s < ptsPerRoot; s++) {
      const u = s / Math.max(1, ptsPerRoot - 1);
      const iu = 1 - u;
      const cx = iu * iu * p0[0] + 2 * iu * u * p1[0] + u * u * p2[0];
      const cy = iu * iu * p0[1] + 2 * iu * u * p1[1] + u * u * p2[1];
      const cz = iu * iu * p0[2] + 2 * iu * u * p1[2] + u * u * p2[2];
      const spread = (1 - u * 0.72) * 0.045;
      pts.push({
        x: cx + (rRng() - 0.5) * spread,
        y: cy + (rRng() - 0.5) * spread * 0.4,
        z: cz + (rRng() - 0.5) * spread,
        r: 1.0 + (1 - u) * 1.1,
        color: blendHex(BARK_DARK, '#F2C27B', u * 0.55),
        alpha: 0.35 + (1 - u) * 0.35,
        birth: 0.08 + u * 0.34,
        kind: 'root'
      });
    }
  }

  // 想法 / 日志挂到根系末端
  const noteTotal = m.notes.length;
  m.notes.forEach((n, idx) => {
    const nRng = makeRng(seedHash(n.id));
    const anchor = rootEndPts[idx % rootEndPts.length]!;
    const t = 0.58 + (idx / Math.max(1, noteTotal)) * 0.42;
    const x = anchor[0] * t + (nRng() - 0.5) * 0.22;
    const y = Math.min(-0.08, anchor[1] * t + (nRng() - 0.5) * 0.12);
    const z = anchor[2] * t + (nRng() - 0.5) * 0.22;
    const color = n.kind === 'idea' ? '#F2C27B' : '#C6A8FF';
    const birth = 0.22 + (idx / Math.max(1, noteTotal)) * 0.28;
    const i = nodes.length;
    nodeIndex.set(n.id, i);
    nodes.push({
      id: n.id,
      kind: 'note',
      label: n.title,
      sub: n.kind === 'idea' ? '想法草稿 · 共生根系' : '研究日志 · 共生根系',
      treeId: n.trees[0] || '',
      x,
      y,
      z,
      r: 5.0,
      color,
      birth,
      read: true
    });
  });

  // 3. 主树干 (y: 0 -> 0.84)
  const trunkCount = Math.round(budget * 0.18);
  const trunkRng = makeRng(seedHash(`trunk:${m.root}`));
  const trunkTop: Vec3 = [0, 0.82, 0];
  for (let i = 0; i < trunkCount; i++) {
    const u = i / Math.max(1, trunkCount - 1);
    const radius = (1 - u * 0.62) * 0.145;
    const ang = trunkRng() * Math.PI * 2;
    const swayX = Math.sin(u * 3.1) * 0.04;
    const swayZ = Math.cos(u * 2.4) * 0.035;
    const shell = radius * (0.45 + 0.55 * Math.sqrt(trunkRng()));
    const x = swayX + Math.cos(ang) * shell;
    const y = u * trunkTop[1];
    const z = swayZ + Math.sin(ang) * shell;
    const vein = trunkRng() > 0.82;
    pts.push({
      x,
      y,
      z,
      r: vein ? 1.8 : 1.2 + (1 - u) * 1.1,
      color: vein ? '#4AE8AE' : blendHex(BARK_DARK, BARK_LIT, trunkRng() * 0.65),
      alpha: vein ? 0.78 : 0.48 + (1 - u) * 0.34,
      birth: 0.1 + u * 0.32,
      kind: 'trunk'
    });
  }

  // 4. 每个研究方向一枝粗主干 + 二级分叉细枝 (y: 0.75 -> 1.88)
  const branchPtBudget = Math.max(180, budget - pts.length);
  const ptsPerBough = Math.max(36, Math.floor(branchPtBudget / boughCount));
  const subBranches = 5;
  const twigsByTree = new Map<string, { start: Vec3; end: Vec3; color: string }[]>();

  trees.forEach((tree, tIdx) => {
    const yaw = (tIdx / boughCount) * Math.PI * 2 - Math.PI * 0.25;
    const tRng = makeRng(seedHash(tree.id));
    const dirX = Math.cos(yaw);
    const dirZ = Math.sin(yaw);
    const startY = 0.68 + (tIdx % 2) * 0.08;
    const b0: Vec3 = [dirX * 0.04, startY, dirZ * 0.04];
    const reach = 0.76 + (tIdx % 3) * 0.11;
    const bMid: Vec3 = [
      dirX * reach * 0.56 - dirZ * (tRng() - 0.5) * 0.16,
      startY + 0.34 + tRng() * 0.12,
      dirZ * reach * 0.56 + dirX * (tRng() - 0.5) * 0.16
    ];
    const bEnd: Vec3 = [
      dirX * reach - dirZ * (tRng() - 0.5) * 0.18,
      startY + 0.52 + tRng() * 0.14,
      dirZ * reach + dirX * (tRng() - 0.5) * 0.18
    ];

    const mainPts = Math.floor(ptsPerBough * 0.42);
    const dust = makeRng(seedHash(tree.id + "/dust"));
    for (let s = 0; s < mainPts; s++) {
      const u = s / Math.max(1, mainPts - 1);
      const iu = 1 - u;
      const cx = iu * iu * b0[0] + 2 * iu * u * bMid[0] + u * u * bEnd[0];
      const cy = iu * iu * b0[1] + 2 * iu * u * bMid[1] + u * u * bEnd[1];
      const cz = iu * iu * b0[2] + 2 * iu * u * bMid[2] + u * u * bEnd[2];
      const thick = (1 - u * 0.55) * 0.052;
      const sparkle = dust() > 0.78;
      pts.push({
        x: cx + (dust() - 0.5) * thick,
        y: cy + (dust() - 0.5) * thick,
        z: cz + (dust() - 0.5) * thick,
        r: sparkle ? 1.8 : 1.1 + (1 - u) * 0.9,
        color: sparkle ? tree.color : blendHex(BARK_LIT, tree.color, u * 0.52),
        alpha: sparkle ? 0.85 : 0.45 + (1 - u) * 0.35,
        birth: 0.32 + u * 0.28,
        kind: 'branch',
        treeId: tree.id
      });
    }

    const treeTwigs: { start: Vec3; end: Vec3; color: string }[] = [];
    const twigPts = Math.max(10, Math.floor((ptsPerBough - mainPts) / subBranches));
    for (let k = 0; k < subBranches; k++) {
      const spreadYaw = yaw + (k - 2) * 0.48 + (tRng() - 0.5) * 0.18;
      const twStart: Vec3 = [
        k === 0 ? bMid[0] : bEnd[0],
        k === 0 ? bMid[1] : bEnd[1],
        k === 0 ? bMid[2] : bEnd[2]
      ];
      const twLen = 0.35 + tRng() * 0.42;
      const twEnd: Vec3 = [
        twStart[0] + Math.cos(spreadYaw) * twLen,
        Math.min(1.92, twStart[1] + 0.18 + tRng() * 0.32),
        twStart[2] + Math.sin(spreadYaw) * twLen
      ];
      treeTwigs.push({ start: twStart, end: twEnd, color: tree.color });
      const archY = twStart[1] + (twEnd[1] - twStart[1]) * 0.68 + 0.08;
      for (let s = 0; s < twigPts; s++) {
        const u = s / Math.max(1, twigPts - 1);
        const iu = 1 - u;
        const cx = iu * twStart[0] + u * twEnd[0];
        const cy = iu * iu * twStart[1] + 2 * iu * u * archY + u * u * twEnd[1];
        const cz = iu * twStart[2] + u * twEnd[2];
        const jitter = (1 - u * 0.4) * 0.21;
        const leaf = u > 0.55 || dust() > 0.65;
        pts.push({
          x: cx + (dust() - 0.5) * jitter,
          y: cy + (dust() - 0.5) * jitter,
          z: cz + (dust() - 0.5) * jitter,
          r: leaf ? 1.5 + dust() * 0.9 : 1.0,
          color: leaf ? blendHex(BARK_LIT, tree.color, 0.45 + u * 0.55) : BARK_LIT,
          alpha: leaf ? 0.55 + u * 0.3 : 0.42,
          birth: 0.48 + u * 0.34,
          kind: 'branch',
          treeId: tree.id
        });
      }
    }
    twigsByTree.set(tree.id, treeTwigs);

    const members = m.papers.filter(p => p.trees.includes(tree.id));
    const readCount = members.filter(p => ix.readings(p.id).length > 0).length;
    boughs.push({
      treeId: tree.id,
      name: tree.name,
      color: tree.color,
      yaw,
      count: members.length,
      readCount,
      x: bEnd[0],
      y: bEnd[1],
      z: bEnd[2]
    });

    const tNodeIdx = nodes.length;
    nodeIndex.set(tree.id, tNodeIdx);
    nodes.push({
      id: tree.id,
      kind: 'tree',
      label: tree.name,
      sub: `${members.length} 篇资料 · ${readCount} 篇已精读`,
      treeId: tree.id,
      x: bEnd[0],
      y: bEnd[1],
      z: bEnd[2],
      r: 7.4,
      color: tree.color,
      birth: 0.565,
      read: true
    });
  });

  // 5. 论文与待问芽点按时间先后长到对应树枝上
  const sortedPapers = [...m.papers].sort((a, b) => (a.added || '').localeCompare(b.added || '') || a.id.localeCompare(b.id));
  const fallbackTree = trees[0]!;
  const paperTotal = Math.max(1, sortedPapers.length);
  const perTreeCounter = new Map<string, number>();

  sortedPapers.forEach((p, idx) => {
    const treeId = p.trees.find(tid => twigsByTree.has(tid)) ?? fallbackTree.id;
    const twigs = twigsByTree.get(treeId) ?? twigsByTree.get(fallbackTree.id)!;
    const treeObj = trees.find(t => t.id === treeId) ?? fallbackTree;
    const seq = perTreeCounter.get(treeId) ?? 0;
    perTreeCounter.set(treeId, seq + 1);
    const twig = twigs[seq % twigs.length]!;
    const rng = makeRng(seedHash(p.id));
    const u = 0.24 + ((Math.floor(seq / twigs.length) * 0.618 + rng()) % 1) * 0.78;
    const spread = 0.11 + Math.min(0.18, sortedPapers.length * 0.0005);
    const px = twig.start[0] + (twig.end[0] - twig.start[0]) * u + (rng() - 0.5) * spread;
    const py = twig.start[1] + (twig.end[1] - twig.start[1]) * u + (rng() - 0.5) * spread * 0.85;
    const pz = twig.start[2] + (twig.end[2] - twig.start[2]) * u + (rng() - 0.5) * spread;

    const readings = ix.readings(p.id);
    const isRead = readings.length > 0;
    const status = paperStatus(m, p);
    const birth = 0.7 + (idx / paperTotal) * 0.24;
    const pIdx = nodes.length;
    nodeIndex.set(p.id, pIdx);
    nodes.push({
      id: p.id,
      kind: 'paper',
      label: p.short || p.title,
      sub: `${p.title}${isRead ? ` · 精读 ×${readings.length}` : ' · 还没精读'}${status === 'verified' ? ' · 已核验' : ''}`,
      treeId,
      x: px,
      y: py,
      z: pz,
      r: status === 'verified' ? 6.4 : isRead ? 5.2 : 3.1,
      color: treeObj.color,
      birth,
      read: isRead,
      paperId: p.id,
      readingId: readings[0]?.id,
      year: p.year
    });

    // 把未回答的问题作为红色嫩芽点缀在对应论文旁
    const qs = m.questions.filter(q => q.paper === p.id && q.status === 'todo').slice(0, 3);
    qs.forEach((q, qIdx) => {
      const ang = rng() * Math.PI * 2 + qIdx * 2.1;
      const dist = 0.05 + rng() * 0.04;
      const qi = nodes.length;
      nodeIndex.set(q.id, qi);
      nodes.push({
        id: q.id,
        kind: 'q',
        label: q.text,
        sub: `待问 · 挂在 ${p.short || p.title}`,
        treeId,
        x: px + Math.cos(ang) * dist,
        y: py + 0.03 + qIdx * 0.02,
        z: pz + Math.sin(ang) * dist,
        r: 2.8,
        color: '#FF8A7A',
        birth: Math.min(1, birth + 0.03),
        read: false,
        paperId: p.id,
        readingId: q.reading || undefined
      });
    });
  });

  // 6. 跨枝连线索引
  const links: [number, number, string][] = [];
  for (const l of ix.links) {
    const a = nodeIndex.get(l.a);
    const b = nodeIndex.get(l.b);
    if (a !== undefined && b !== undefined && a !== b) {
      links.push([a, b, whyColor(l.why)]);
    }
  }

  const limbs = makeSkeleton(boughs, rootEndPts, nodes, budget);
  const sample = pts.length <= budget ? pts : Array.from({ length: budget }, (_, i) => pts[Math.floor(i * pts.length / budget)]!);
  return { pts: sample, nodes, boughs, links, limbs };
}

// 连续的三维枝条共用端点。缩减点云预算时不移动论文节点。
export type XYZ = [number, number, number];
export type Limb = { from: XYZ; via: XYZ; end: XYZ; start: number; finish: number;
  width: number; color: string; treeId: string; root: boolean };

export function limbPoint(l: Limb, t: number): XYZ {
  const u = 1-t;
  return [0,1,2].map(k => u*u*l.from[k]! + 2*t*u*l.via[k]! + t*t*l.end[k]!) as XYZ;
}

function makeSkeleton(boughs: TreeBough[], roots: XYZ[], nodes: TreeNode3D[], budget: number) {
  const lines: Limb[] = [];
  const rng = makeRng(7351);
  const detail = makeRng(11232);
  function branch(from: XYZ, end: XYZ, start: number, finish: number, width: number,
                  color: string, treeId: string, lift: number, skew: number, root = false) {
    const via: XYZ = [(from[0]+end[0])*.5+skew, (from[1]+end[1])*.5+lift, (from[2]+end[2])*.5+skew*.55];
    const line = {from, via, end, start, finish, width, color, treeId, root};
    lines.push(line);
    return line;
  }
  const ground: XYZ = [0,0,0];
  // 从同一株树干上分出几束螺旋纤维，逆光侧更亮。
  const forks = new Map<string,Limb[]>();
  boughs.forEach((b,i) => {
    const axis: XYZ = [b.x,b.y,b.z];
    const base: XYZ = [.065*Math.cos(b.yaw),.55+i%3*.055,.065*Math.sin(b.yaw)];
    const bark = blendHex('#f6e2be',b.color,.35);
    for(let j=0;j<5;j++){
      const a=b.yaw+j*.29;
      const foot: XYZ = [.18*Math.cos(a),0,.18*Math.sin(a)];
      branch(foot,base,.09,.36,j===0?6.7:1.65,bark,b.treeId,.07,-foot[0]*.9);
    }
    const arm=branch(base,axis,.36,.565,5.1,bark,b.treeId,.16,-b.x*.31);
    for(let j=0;j<5;j++) {
      const t=(j-2)*.019;
      branch(base,axis,.36,.565,.97,bark,b.treeId,.16+t,-b.x*.31+t*2);
    }
    const group:Limb[]=[];
    forks.set(b.treeId,group);
    // 外缘低矮、中心抽高，冠层各向分叉。
    const count=Math.max(4,Math.min(16,Math.ceil(76/boughs.length)));
    for(let k=0;k<count;k++){
      const u=.32+.68*k/(count-1);
      const start=limbPoint(arm,u);
      const a=b.yaw+(rng()-.5)*(boughs.length<3?4.9:2.85);
      const len=.32+.63*rng();
      const x=start[0]+Math.cos(a)*len, z=start[2]+Math.sin(a)*len;
      const end:XYZ=[x,Math.max(start[1]+.09,2.02-.31*(x*x+z*z)-.34*rng()),z];
      const twig=branch(start,end,.36+.205*u,.71,1.22,bark,b.treeId,.09,(rng()-.5)*.26);
      group.push(twig);
      const sideCount=budget<600?2:budget<1600?4:7;
      for(let j=0;j<sideCount;j++){
        const v=.38+.62*(j+1)/sideCount;
        const point=limbPoint(twig,v);
        const phi=a+2.4*j;
        const leaf:XYZ=[point[0]+.24*Math.cos(phi),point[1]+detail()*.17,point[2]+.24*Math.sin(phi)];
        branch(point,leaf,twig.start+(.71-twig.start)*v,.82+detail()*.12,.59,b.color,b.treeId,.085,.075*Math.cos(phi));
      }
    }
  });
  const mainRoots=roots.map((tip,i)=>{
    const root=branch(ground,tip,.025,.255,3.2,'#dba877','',.11,-tip[0]*.24,true);
    for(let j=0;j<(budget<600?6:19);j++){
      const v=.14+.85*detail(), a=i*4+j*2.4, pt=limbPoint(root,v);
      const end:XYZ=[pt[0]+Math.cos(a)*.39,pt[1]-.19*rng(),pt[2]+Math.sin(a)*.39];
      branch(pt,end,.025+.23*v,.33,.72,'#daa47d','',.063,(rng()-.5)*.24,true);
    }
    return root;
  });
  let ni=0;
  for(const node of nodes){
    if(node.kind==='note'){
      const root=mainRoots[ni++%mainRoots.length]!;
      branch(limbPoint(root,.56),[node.x,node.y,node.z],.154,node.birth,1.1,node.color,'',-.04,.044,true);
    }
    if(node.kind!=='paper') continue;
    const group=forks.get(node.treeId)!;
    const nearest=group.reduce((a,b)=>{
      const dist=(l:Limb)=>Math.hypot(node.x-l.end[0], node.z-l.end[2],node.y-l.end[1]);
      return dist(a)<dist(b)?a:b;
    });
    branch(limbPoint(nearest,.65),[node.x,node.y,node.z],nearest.start+(.71-nearest.start)*.65,node.birth,.85,node.color,node.treeId,.08,.03);
  }
  return lines;
}
