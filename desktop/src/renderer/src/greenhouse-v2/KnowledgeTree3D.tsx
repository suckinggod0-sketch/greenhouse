// 3D 点云知识树视图（灵感源自 Kew Oak 与 Active Theory 生长骨骼）：
// 用真实文献库长出土壤菌丝、根系想法与分枝文献，支持 GSAP 生长动画、左栏分枝聚焦、拖拽旋转与点击跳转。
import gsap from 'gsap';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Model } from './model';
import { buildKnowledgeTree, type KnowledgeTreeData, type TreeNode3D, type XYZ } from './tree3d';
import { usePerf, useStill } from './ui';
import { useVocab } from './vocab';

// 每个枝梢只投影一次。小叶、细脉和散射光按色缓存，旋转时复用，避免逐叶开销。
function foliage(color: string, variant: number) {
  const tile = document.createElement('canvas');
  tile.width = 224;
  tile.height = 144;
  const c = tile.getContext('2d');
  if (!c) return tile;
  let seed=17921+variant*12239;
  const random = () => ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const mist = c.createRadialGradient(112,74,0,112,74,78);
  mist.addColorStop(0,color);
  mist.addColorStop(1,'transparent');
  c.globalAlpha=.18;
  c.fillStyle=mist;
  c.fillRect(0,0,224,144);
  for(let i=0;i<17;i++) {
    const a=random()*Math.PI*2, d=Math.sqrt(random());
    const x=112+Math.cos(a)*d*82, y=70+Math.sin(a)*d*41;
    c.globalAlpha=.17;
    c.strokeStyle=color;
    c.lineWidth=.9;
    c.beginPath();
    c.moveTo(112,83); c.quadraticCurveTo((x+112)*.5,y-19,x,y); c.stroke();
    for(let k=0;k<35;k++){
      const phi=random()*Math.PI*2, rad=26*Math.sqrt(random());
      const py=y+Math.sin(phi)*rad*.72, px=x+Math.cos(phi)*rad;
      c.globalAlpha=(.24+random()*.68)*(1.1-py/174);
      c.fillStyle=k%7===0?'#fcffda':color;
      c.beginPath(); c.ellipse(px,py,1+random()*2.6,.45+random()*.9,phi,0,Math.PI*2); c.fill();
    }
  }
  return tile;
}

const PARTICLE_BUDGET: Record<string, number> = {
  ultra: 3000,
  high: 2100,
  medium: 1100,
  low: 550,
  ultra_low: 320
};

type Props = {
  model: Model;
  onOpen(node: TreeNode3D): void;
};

type ProjNode = { idx: number; sx: number; sy: number; sc: number; depth: number; r: number };

const STAGE_LABEL = (g: number) => {
  if (g < 0.25) return '根系觉醒';
  if (g < 0.5) return '主干伸展';
  if (g < 0.8) return '枝干分叉';
  return '文献绽放';
};

export function KnowledgeTree3D({ model, onOpen }: Props) {
  const v = useVocab();
  const { profile } = usePerf();
  const still = useStill();
  const budget = PARTICLE_BUDGET[profile.tier] ?? 1100;
  const data: KnowledgeTreeData = useMemo(() => buildKnowledgeTree(model, budget), [model, budget]);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const growthRangeRef = useRef<HTMLInputElement>(null);
  const stageOutRef = useRef<HTMLOutputElement>(null);

  const [expanded, setExpanded] = useState(false);
  const [focusTree, setFocusTree] = useState<string>('all');
  const [selected, setSelected] = useState<TreeNode3D | null>(null);
  const [growthPct, setGrowthPct] = useState<number>(() => (still || profile.tier === 'ultra_low' ? 100 : 0));

  useEffect(() => {
    if (!expanded) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.vc-bg')) setExpanded(false);
    };
    window.addEventListener('keydown',escape);
    return () => window.removeEventListener('keydown',escape);
  },[expanded]);

  const focusRef = useRef(focusTree);
  focusRef.current = focusTree;
  const selectedRef = useRef<TreeNode3D | null>(selected);
  selectedRef.current = selected;
  const stillRef = useRef(still || profile.tier === 'ultra_low');
  stillRef.current = still || profile.tier === 'ultra_low';
  const maxFpsRef = useRef(Math.max(20, profile.maxFps || 30));
  maxFpsRef.current = Math.max(20, profile.maxFps || 30);

  const cam = useRef({ yaw: 0.45, pitch: 0.22, zoom: 1.0, dragging: false, lastX: 0, lastY: 0, moved: false });
  const animState = useRef({ growth: still || profile.tier === 'ultra_low' ? 1 : 0 });
  const growthTween = useRef<gsap.core.Tween | null>(null);
  const camTween = useRef<gsap.core.Tween | null>(null);
  const projRef = useRef<ProjNode[]>([]);
  const hoverIdxRef = useRef<number>(-1);
  const drawRef = useRef<() => void>(() => {});

  const syncGrowthUi = (g: number) => {
    const pct = Math.round(Math.min(1, Math.max(0, g)) * 100);
    if (growthRangeRef.current) growthRangeRef.current.value = String(pct);
    if (stageOutRef.current) stageOutRef.current.textContent = `${STAGE_LABEL(g)} · ${pct}%`;
  };

  const playGrowth = () => {
    growthTween.current?.kill();
    if (stillRef.current) {
      animState.current.growth = 1;
      setGrowthPct(100);
      syncGrowthUi(1);
      drawRef.current();
      return;
    }
    animState.current.growth = 0;
    syncGrowthUi(0);
    growthTween.current = gsap.to(animState.current, {
      growth: 1,
      duration: 3.65,
      ease: 'sine.inOut',
      onUpdate: () => {
        syncGrowthUi(animState.current.growth);
        drawRef.current();
      },
      onComplete: () => {
        setGrowthPct(100);
        syncGrowthUi(1);
        drawRef.current();
      }
    });
  };

  useEffect(() => {
    playGrowth();
    return () => {
      growthTween.current?.kill();
      camTween.current?.kill();
    };
  }, [model.root, still, profile.tier === 'ultra_low']); // eslint-disable-line react-hooks/exhaustive-deps

  const focusBranch = (target: string) => {
    setSelected(null);
    setFocusTree(target);
    camTween.current?.kill();
    let nextYaw = cam.current.yaw;
    let nextPitch = 0.22;
    let nextZoom = 1.0;
    if(target === 'all') nextYaw = .45;
    if (target === 'roots') {
      nextPitch = -0.12;
      nextZoom = 1.06;
    } else if (target !== 'all') {
      const bough = data.boughs.find(b => b.treeId === target);
      if (bough) {
        nextYaw = -bough.yaw + Math.PI * 0.5;
        nextPitch = 0.28;
        nextZoom = 1.06;
      }
    }
    nextYaw = cam.current.yaw + Math.atan2(Math.sin(nextYaw-cam.current.yaw),Math.cos(nextYaw-cam.current.yaw));
    if (stillRef.current) {
      cam.current.yaw = nextYaw;
      cam.current.pitch = nextPitch;
      cam.current.zoom = nextZoom;
      drawRef.current();
      return;
    }
    camTween.current = gsap.to(cam.current, {
      yaw: nextYaw,
      pitch: nextPitch,
      zoom: nextZoom,
      duration: 0.9,
      ease: 'power3.out',
      onUpdate: () => drawRef.current()
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return undefined;
    const ctx = canvas.getContext('2d');
    const zoom = (e: WheelEvent) => {
      e.preventDefault();
      camTween.current?.kill();
      const factor = e.deltaY > 0 ? 0.92 : 1.09;
      cam.current.zoom = Math.max(0.55, Math.min(2.4, cam.current.zoom * factor));
      drawRef.current();
    };
    canvas.addEventListener('wheel', zoom, { passive: false });
    let W = 0;
    let H = 0;
    let dpr = 1;
    let raf = 0;
    let lastIdle = 0;
    const leaves = new Map<string, HTMLCanvasElement>();
    const canopy = data.limbs.filter(l => !l.root && l.width < .8);
    for (const l of canopy) {
      if (!ctx || leaves.has(l.color) || leaves.size >= 16) continue;
      leaves.set(l.color, foliage(l.color, leaves.size));
    }

    const project = (x: number, y: number, z: number, cy: number, sy: number, cp: number, sp: number, fov: number) => {
      const rx = x * cy - z * sy;
      const rz = x * sy + z * cy;
      const ry = (y - 0.63) * cp - rz * sp;
      const tz = (y - 0.63) * sp + rz * cp;
      const dist = 5.4 - tz;
      if (dist <= 0.35) return null;
      const sc = fov / dist;
      return { sx: W * 0.5 + rx * sc, sy: H * 0.45 - ry * sc, sc, depth: tz };
    };

    const draw = () => {
      if (!ctx || !W || !H || document.hidden || document.querySelector('.vc-bg')) return;
      const g = animState.current.growth;
      const cy = Math.cos(cam.current.yaw);
      const sy = Math.sin(cam.current.yaw);
      const cp = Math.cos(cam.current.pitch);
      const sp = Math.sin(cam.current.pitch);
      const fov = Math.min(W * 1.18, (H-50)*1.45) * cam.current.zoom;
      const f = focusRef.current;
      const sel = selectedRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      // Kew Gardens 风格深邃放射光晕底
      const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.48, 20, W * 0.5, H * 0.5, Math.max(W, H) * 0.65);
      bgGrad.addColorStop(0, 'rgba(18, 48, 38, 0.38)');
      bgGrad.addColorStop(0.55, 'rgba(7, 16, 18, 0.24)');
      bgGrad.addColorStop(1, 'rgba(3, 6, 8, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      const projectPoint = (a: XYZ) => project(a[0],a[1],a[2],cy,sy,cp,sp,fov);
      const ground = projectPoint([0,0,0])!;
      const halo = ctx.createRadialGradient(ground.sx,ground.sy,0,ground.sx,ground.sy,Math.min(W,H)*.38);
      halo.addColorStop(0,'rgba(227,200,142,.24)');
      halo.addColorStop(.32,'rgba(67,166,152,.083)');
      halo.addColorStop(1,'rgba(20,94,78,0)');
      ctx.fillStyle=halo;
      ctx.fillRect(0,0,W,H);
      // 用同一段贝塞尔的前缀画生长中的枝条，芽尖沿弧线移动。
      ctx.lineCap='round';
      for(const l of data.limbs){
        if(g<=l.start) continue;
        const u=Math.min(1,(g-l.start)/(l.finish-l.start));
        const a=projectPoint(l.from), b=projectPoint(l.via), c=projectPoint(l.end);
        if(!a || !b || !c) continue;
        const x=a.sx+(b.sx-a.sx)*u, y=a.sy+(b.sy-a.sy)*u;
        const ex=x+(b.sx+(c.sx-b.sx)*u-x)*u, ey=y+(b.sy+(c.sy-b.sy)*u-y)*u;
        const dim=f==='all'||(f==='roots'?l.root:f===l.treeId)?1:.125;
        const lit=Math.min(1,Math.max(.22,.65+c.depth*.24))*dim;
        const weight=Math.max(.54,l.width*a.sc/176);
        ctx.beginPath();
        ctx.moveTo(a.sx,a.sy); ctx.quadraticCurveTo(x,y,ex,ey);
        ctx.lineWidth=weight;
        ctx.strokeStyle=l.color;
        ctx.globalAlpha=lit*(l.width>2?.38:.77);
        ctx.stroke();
        if(l.width>2){
          ctx.globalAlpha=lit*.86;
          ctx.lineWidth=.78;
          ctx.strokeStyle='#ffe8c6';
          ctx.stroke();
        }
        if(u<1 || (l.width<.8 && !l.root)){
          ctx.fillStyle=u<1?'#fff7df':l.color;
          ctx.globalAlpha=lit*(u<1?1:.66);
          ctx.beginPath();
          ctx.ellipse(ex,ey,u<1?2.3:2.7,.86,Math.atan2(ey-y,ex-x),0,Math.PI*2);
          ctx.fill();
        }
      }
      ctx.globalAlpha=1;

      for (let i=0;i<canopy.length;i++) {
        const l=canopy[i]!;
        if (g<=l.start) continue;
        const tile=leaves.get(l.color);
        const tip=projectPoint(l.end);
        if (!tip || !tile) continue;
        const u=Math.min(1,(g-l.start)/(l.finish-l.start));
        const w=tip.sc*(.49+.18*Math.sin(i*3.8))*u;
        ctx.globalAlpha=(f==='all'||f===l.treeId ? 1 : .12)*u*Math.min(.95,Math.max(.25,.64+tip.depth*.21));
        ctx.drawImage(tile,tip.sx-w*.5,tip.sy-w*.35,w,w*.64);
      }
      ctx.globalAlpha=1;
      // 点云按深度从远到近画
      const projectedPts: { sx: number; sy: number; r: number; color: string; alpha: number; depth: number }[] = [];
      for (const pt of data.pts) {
        if (pt.birth > g) continue;
        const growScale = Math.min(1, (g - pt.birth) / 0.14);
        const p = project(pt.x, pt.y, pt.z, cy, sy, cp, sp, fov);
        if (!p) continue;
        if (p.sx < -20 || p.sx > W + 20 || p.sy < -20 || p.sy > H + 20) continue;
        let dim = 1;
        if (f === 'roots') dim = pt.kind === 'root' || pt.kind === 'soil' ? 1.15 : 0.2;
        else if (f !== 'all' && pt.kind === 'branch' && pt.treeId !== f) dim = 0.2;
        projectedPts.push({
          sx: p.sx,
          sy: p.sy,
          r: Math.max(0.7, pt.r * (p.sc / 225) * growScale),
          color: pt.color,
          alpha: Math.min(1, pt.alpha * growScale * dim),
          depth: p.depth
        });
      }
      projectedPts.sort((a, b) => a.depth - b.depth);
      for (const p of projectedPts) {
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 投影全部节点
      const pNodes: ProjNode[] = [];
      const byNodeIdx = new Map<number, ProjNode>();
      data.nodes.forEach((n, idx) => {
        if (n.birth > g) return;
        const p = project(n.x, n.y, n.z, cy, sy, cp, sp, fov);
        if (!p) return;
        const grow = Math.min(1, (g - n.birth) / 0.045);
        const pn: ProjNode = {
          idx,
          sx: p.sx,
          sy: p.sy,
          sc: p.sc,
          depth: p.depth,
          r: Math.max(2, n.r * Math.min(1.35, p.sc / 174) * grow)
        };
        pNodes.push(pn);
        byNodeIdx.set(idx, pn);
      });
      pNodes.sort((a, b) => a.depth - b.depth);
      projRef.current = pNodes;

      // 跨枝知识连线（聚焦/选中节点时更亮）
      const activeIdx = hoverIdxRef.current >= 0 ? hoverIdxRef.current : sel ? data.nodes.indexOf(sel) : -1;
      for (const [ai, bi, color] of data.links) {
        const a = byNodeIdx.get(ai);
        const b = byNodeIdx.get(bi);
        if (!a || !b) continue;
        const hit = activeIdx === ai || activeIdx === bi;
        ctx.globalAlpha = hit ? 0.85 : f === 'all' ? 0.16 : 0.08;
        ctx.strokeStyle = color;
        ctx.lineWidth = hit ? 1.8 : 0.9;
        ctx.beginPath();
        const mx = (a.sx + b.sx) * 0.5;
        const my = (a.sy + b.sy) * 0.5 - 24;
        ctx.moveTo(a.sx, a.sy);
        ctx.quadraticCurveTo(mx, my, b.sx, b.sy);
        ctx.stroke();
      }

      // 发光节点 + 清晰标签
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const pn of pNodes) {
        const n = data.nodes[pn.idx]!;
        let alpha = n.read || n.kind === 'tree' ? 0.95 : 0.55;
        if (f === 'roots' && n.kind !== 'note') alpha *= 0.18;
        else if (f !== 'all' && f !== 'roots' && n.treeId !== f) alpha *= 0.18;
        const isSel = sel?.id === n.id || hoverIdxRef.current === pn.idx;
        if (isSel) alpha = 1;

        if (n.read || n.kind === 'tree' || n.kind === 'note' || isSel) {
          const haloR = pn.r * (isSel ? 3.8 : 2.8);
          const grad = ctx.createRadialGradient(pn.sx, pn.sy, 0, pn.sx, pn.sy, haloR);
          grad.addColorStop(0, `${n.color}AA`);
          grad.addColorStop(1, `${n.color}00`);
          ctx.globalAlpha = alpha * 0.72;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(pn.sx, pn.sy, haloR, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = alpha;
        ctx.fillStyle = n.kind === 'tree' ? '#0C1210' : n.color;
        ctx.beginPath();
        ctx.arc(pn.sx, pn.sy, pn.r, 0, Math.PI * 2);
        ctx.fill();
        if(n.kind==='paper' && n.read) {
          ctx.lineWidth=1.25;
          ctx.strokeStyle='#fff7dc';
          ctx.stroke();
        }
        if (n.kind === 'tree' || isSel) {
          ctx.lineWidth = isSel ? 2.4 : 1.8;
          ctx.strokeStyle = isSel ? '#FFFFFF' : n.color;
          ctx.stroke();
        }

        if (isSel || (n.kind === 'tree' && n.treeId === f && activeIdx < 0)) {
          ctx.font = n.kind === 'tree' ? '600 13px "MiSans", "Microsoft YaHei", sans-serif' : '500 11px "MiSans", sans-serif';
          ctx.fillStyle = '#F2F6F3';
          ctx.globalAlpha = alpha;
          const shortLabel = n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label;
          const tw=ctx.measureText(shortLabel).width;
          const left=Math.max(12+tw/2,Math.min(W-12-tw/2,pn.sx));
          const top=Math.max(8, Math.min(H-88,pn.sy+pn.r+5));
          ctx.fillStyle='#071214ee';
          ctx.fillRect(left-tw/2-6,top-4,tw+12,23);
          ctx.fillStyle='#fff8e8';
          ctx.fillText(shortLabel,left,top);
        }
      }
      ctx.globalAlpha = 1;
    };

    let scheduled=0, lastScheduled=-Infinity;
    const flush = (now: number) => {
      if(now-lastScheduled < 1000/maxFpsRef.current-1 && !stillRef.current) {
        scheduled=requestAnimationFrame(flush);
        return;
      }
      scheduled=0;
      lastScheduled=now;
      draw();
    };
    drawRef.current = () => { if (!scheduled) scheduled=requestAnimationFrame(flush); };
    document.addEventListener('visibilitychange', draw);
    const resume = new MutationObserver(() => { if (!document.querySelector('.vc-bg')) drawRef.current(); });
    const root = wrap.closest('#gh2');
    if (root) resume.observe(root,{childList:true});

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      W = Math.max(320, rect.width || 680);
      H = Math.max(280, rect.height || 440);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      draw();
    };
    resize();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    ro?.observe(wrap);

    const tick = (now: number) => {
      if (!stillRef.current && !cam.current.dragging && profile.webgl && !document.hidden) {
        const minDelta = 1000 / maxFpsRef.current;
        if (now - lastIdle >= minDelta) {
          const dt = lastIdle ? Math.min(0.1, (now - lastIdle) / 1000) : 0;
          lastIdle = now;
          if (focusRef.current !== 'all' || hoverIdxRef.current >= 0 || selectedRef.current || camTween.current?.isActive() || growthTween.current?.isActive()) {
            raf = requestAnimationFrame(tick);
            return;
          }
          cam.current.yaw += dt * 0.041;

          draw();
        }
      } else {
        lastIdle = now;
      }
      if (!stillRef.current && profile.webgl) raf = requestAnimationFrame(tick);
    };
    if (!stillRef.current && profile.webgl) raf = requestAnimationFrame(tick);

    return () => {
      canvas.removeEventListener('wheel', zoom);
      resume.disconnect();
      document.removeEventListener('visibilitychange', draw);
      if (scheduled) cancelAnimationFrame(scheduled);
      drawRef.current = () => {};
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [data, profile.webgl, still]);

  useEffect(() => { drawRef.current(); }, [focusTree, selected]);

  const hitAt = (clientX: number, clientY: number): TreeNode3D | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best = 1;
    let hit = -1;
    for (const pn of projRef.current) {
      const n=data.nodes[pn.idx]!;
      const f=focusRef.current;
      if(f==='roots'?n.kind!=='note':f!=='all' && f!==n.treeId) continue;
      const score=Math.hypot(x-pn.sx,y-pn.sy)/Math.max(8,pn.r+4);
      if(score<=best){best=score; hit=pn.idx;}
    }
    hoverIdxRef.current=hit;
    return data.nodes[hit] ?? null;
  };

  return (
    <div ref={wrapRef} className={expanded ? "kt-wrap kt-large" : "kt-wrap"}>
      <canvas
        ref={canvasRef}
        className="kt-canvas"
        aria-label="三维知识树画布"
        onPointerDown={e => {
          camTween.current?.kill();
          cam.current.dragging = true;
          cam.current.moved = false;
          cam.current.lastX = e.clientX;
          cam.current.lastY = e.clientY;
        }}
        onPointerMove={e => {
          if (cam.current.dragging) {
            const dx = e.clientX - cam.current.lastX;
            const dy = e.clientY - cam.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 3) cam.current.moved = true;
            cam.current.lastX = e.clientX;
            cam.current.lastY = e.clientY;
            cam.current.yaw += dx * 0.007;
            cam.current.pitch = Math.max(-0.65, Math.min(0.85, cam.current.pitch + dy * 0.006));
            drawRef.current();
            return;
          }
          const prev = hoverIdxRef.current;
          hitAt(e.clientX, e.clientY);
          if (prev !== hoverIdxRef.current) drawRef.current();
        }}
        onPointerUp={e => {
          const wasMoved = cam.current.moved;
          cam.current.dragging = false;
          if (wasMoved) return;
          const hit = hitAt(e.clientX, e.clientY);
          setSelected(hit);
          drawRef.current();
        }}
        onPointerLeave={() => {
          cam.current.dragging = false;
          hoverIdxRef.current = -1;
          drawRef.current();
        }}
      />

      {/* 左侧 Kew 风格极简分枝导航 */}
      <nav className="kt-nav" aria-label="知识树分枝筛选">
        <button type="button" aria-pressed={focusTree === 'all'} onClick={() => focusBranch('all')}>
          <i style={{ background: '#2BE08A' }} />
          <span>全部全景</span>
          <small>{model.papers.length}</small>
        </button>
        {data.boughs.map(b => (
          <button key={b.treeId} type="button" aria-pressed={focusTree === b.treeId} onClick={() => focusBranch(b.treeId)}>
            <i style={{ background: b.color }} />
            <span>{b.name}</span>
            <small>{b.count}</small>
          </button>
        ))}
        <button type="button" aria-pressed={focusTree === 'roots'} onClick={() => focusBranch('roots')}>
          <i style={{ background: '#F2C27B' }} />
          <span>根系 · 想法</span>
          <small>{model.notes.length}</small>
        </button>
      </nav>

      <button type="button" className="kt-expand" aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? '收起全景' : '展开全景'}
      </button>
      {selected ? (
        <article className="kt-card" aria-label="知识树选中节点">
          <div className="kt-card-head">
            <span className="kt-badge" style={{ borderColor: selected.color, color: selected.color }}>
              {selected.kind === 'tree'
                ? v.tree
                : selected.kind === 'note'
                  ? '共生根系'
                  : selected.kind === 'q'
                    ? '待问萌芽'
                    : selected.read
                      ? `已${v.reading}`
                      : `未${v.reading}`}
            </span>
            <button type="button" className="btn" onClick={() => setSelected(null)} aria-label="收起节点详情">×</button>
          </div>
          <h3>{selected.label}</h3>
          <p>{selected.sub}</p>
          <div className="kt-card-foot">
            <button type="button" className="btn pri" onClick={() => onOpen(selected)}>
              {selected.kind === 'tree' ? '进入白板' : selected.kind === 'note' ? '查看想法' : '打开精读'}
            </button>
          </div>
        </article>
      ) : null}

      {/* 底部生长进度条与视角控制 */}
      <div className="kt-bar">
        <button type="button" className="btn" onClick={playGrowth}>▶ 重新生长</button>
        <input
          ref={growthRangeRef}
          type="range"
          min={0}
          max={100}
          defaultValue={growthPct}
          aria-label="知识树生长进度"
          onChange={e => {
            growthTween.current?.kill();
            const vNum = Number(e.currentTarget.value);
            setGrowthPct(vNum);
            animState.current.growth = vNum / 100;
            syncGrowthUi(animState.current.growth);
            drawRef.current();
          }}
        />
        <output ref={stageOutRef}>{`${STAGE_LABEL(growthPct / 100)} · ${growthPct}%`}</output>
        <div className="kt-zoom">
          <button type="button" className="btn" aria-label="缩小知识树" onClick={() => { cam.current.zoom = Math.max(0.55, cam.current.zoom * 0.85); drawRef.current(); }}>−</button>
          <button type="button" className="btn" aria-label="复位视角" onClick={() => focusBranch('all')}>全景</button>
          <button type="button" className="btn" aria-label="放大知识树" onClick={() => { cam.current.zoom = Math.min(2.4, cam.current.zoom * 1.18); drawRef.current(); }}>＋</button>
        </div>
      </div>
    </div>
  );
}
