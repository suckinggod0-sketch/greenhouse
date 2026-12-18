// 鸟瞰：canvas 2D 语义缩放。滚轮以鼠标为中心缩放（0.3–8 倍），拖动平移；左上角一级 / 二级 / 三级，右下角 − / 百分比 / ＋ / 全部。
// 只画视口里的；标签撞了就跳过；布局按结构缓存（overview.ts）。点树飞过去，点论文先放大、放大后再点才打开。
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dayNumber, md, type Model } from './model';
import {
  fade, fitCamera, hitTest, LEVEL_K, levelOf, overviewLayout, toScreen, zoomAt,
  type Camera, type OvLayout, type OvNode
} from './ovlayout';
import { hideTip, placeTip } from './tip';
import { useVocab } from './vocab';

const FONT = '"MiSans", "Noto Sans SC", "Microsoft YaHei", sans-serif';
const reduceMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

type Props = { model: Model; onOpen(node: OvNode): void };

export function Overview({ model, onOpen }: Props) {
  const v = useVocab();
  const levelNames = [`一级 · ${v.tree}`, `二级 · ${v.item}`, `三级 · ${v.reading}与问题`];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLOutputElement>(null);
  const lvlRef = useRef<HTMLElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const outRef = useRef<HTMLOutputElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const api = useRef<{ fly(x: number, y: number, k: number, ms?: number): void; level(i: number): void; zoom(f: number): void; fit(): void; play(): void } | null>(null);
  const open = useRef(onOpen);
  open.current = onOpen;
  // 相机跨数据刷新保留（改一个勾不让画面跳回去）
  const camRef = useRef<Camera | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    const L: OvLayout = overviewLayout(model);
    let W = 0, H = 0, dpr = 1;
    let cam: Camera = camRef.current ?? { x: 0, y: 0, k: LEVEL_K[0] };
    let raf = 0, anim = 0;
    let tlIdx = L.dates.length - 1;
    let playT: ReturnType<typeof setInterval> | null = null;
    const setCam = (c: Camera) => { cam = c; camRef.current = c; request(); };
    const cutDay = () => dayNumber(L.dates[tlIdx] ?? model.today);
    const shownCount = () => { const cut = cutDay(); let n = 0, fresh = 0; for (const node of L.byId.values()) if (node.day <= cut) { n += 1; if (L.glow.has(node.id) && cut - node.day <= 2) fresh += 1; } return [n, fresh]; };
    const updateTimeline = () => {
      const [n, fresh] = shownCount();
      if (outRef.current) outRef.current.textContent = `到 ${md(L.dates[tlIdx] ?? model.today)} · ${n} 个节点 · ${fresh} 个新的`;
      if (sliderRef.current) { sliderRef.current.max = String(Math.max(0, L.dates.length - 1)); sliderRef.current.value = String(tlIdx); }
    };

    const draw = () => {
      raf = 0;
      if (zoomRef.current) zoomRef.current.textContent = `${Math.round(cam.k * 100)}%`;
      const lv = levelOf(cam.k);
      lvlRef.current?.querySelectorAll<HTMLElement>('[data-lvl]').forEach(b => b.setAttribute('aria-current', String(Number(b.dataset.lvl) === lv)));
      if (!ctx || !W || !H) return;
      const k = cam.k;
      const cut = cutDay();
      const vis = (n: OvNode) => n.day <= cut;
      const pA = 0.18 + 0.82 * fade(k, 0.8, 1.5), rA = 0.08 + 0.92 * fade(k, 2.2, 3.6), tA = 1 - 0.55 * fade(k, 1.4, 3.2);
      const S = (n: OvNode) => toScreen(cam, W, H, n.x, n.y);
      const inView = (sx: number, sy: number, m: number) => sx > -m && sx < W + m && sy > -m && sy < H + m;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.lineCap = 'round';
      // 树 → 论文的细线：一棵树一条 path
      ctx.lineWidth = 1;
      for (const t of L.trees) {
        if (!vis(t)) continue;
        const [ax, ay] = S(t);
        ctx.beginPath();
        let any = false;
        for (const p of L.members.get(t.id) ?? []) {
          if (!vis(p)) continue;
          const [bx, by] = S(p);
          if (!inView(bx, by, 40) && !inView(ax, ay, 40)) continue;
          ctx.moveTo(ax, ay); ctx.lineTo(bx, by); any = true;
        }
        if (!any) continue;
        ctx.strokeStyle = t.color; ctx.globalAlpha = 0.05 + 0.1 * pA; ctx.stroke();
      }
      // 你连的线：二级以上才清楚
      if (lv >= 1) {
        ctx.lineWidth = 1.6;
        const byColor = new Map<string, [number, number, number, number][]>();
        for (const l of L.links) {
          if (!vis(l.a) || !vis(l.b)) continue;
          const [ax, ay] = S(l.a), [bx, by] = S(l.b);
          if (!inView(ax, ay, 0) && !inView(bx, by, 0) && !inView((ax + bx) / 2, (ay + by) / 2, 0)) continue;
          const list = byColor.get(l.color);
          if (list) list.push([ax, ay, bx, by]); else byColor.set(l.color, [[ax, ay, bx, by]]);
        }
        ctx.globalAlpha = 0.45 * pA;
        for (const [color, segs] of byColor) {
          ctx.beginPath();
          for (const [ax, ay, bx, by] of segs) { const mx = (ax + bx) / 2, my = (ay + by) / 2; ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx - (by - ay) * 0.18, my + (bx - ax) * 0.18, bx, by); }
          ctx.strokeStyle = color; ctx.stroke();
        }
      }
      const labels: [number, number, string, number, number][] = [];
      // 发光：最近 3 天新长出来的里面最新的 24 个
      for (const id of L.glow) {
        const n = L.byId.get(id);
        if (!n || !vis(n)) continue;
        const [sx, sy] = S(n);
        if (!inView(sx, sy, 30)) continue;
        const r = Math.max(10, n.r * Math.min(2, k) * 3);
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
        g.addColorStop(0, `${n.color}88`); g.addColorStop(1, `${n.color}00`);
        ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
      }
      // 论文：一级淡成小点，二级亮起来
      for (const n of L.papers) {
        if (!vis(n)) continue;
        const [sx, sy] = S(n);
        if (!inView(sx, sy, 20)) continue;
        const r = Math.max(1.6, n.r * Math.min(1.6, k * 0.9));
        ctx.globalAlpha = n.read ? Math.min(1, pA + 0.25) : pA * 0.85;
        ctx.fillStyle = n.color; ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
        if (n.read && lv >= 1) { ctx.globalAlpha = pA * 0.25; ctx.beginPath(); ctx.arc(sx, sy, r * 2.6, 0, 7); ctx.fill(); }
        if (lv >= 1) labels.push([sx, sy + r + 13, n.label, n.read ? 1 : 0.62, 12]);
      }
      // 想法 / 日志
      if (lv >= 1) for (const n of L.notes) {
        if (!vis(n)) continue;
        const [sx, sy] = S(n);
        if (!inView(sx, sy, 20)) continue;
        ctx.globalAlpha = pA; ctx.fillStyle = n.color;
        ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.6, n.r * Math.min(1.6, k * 0.9)), 0, 7); ctx.fill();
        if (lv >= 2) labels.push([sx, sy - 9, n.label, 0.7, 11]);
      }
      // 精读（蓝）和问题（红）：三级才清楚
      ctx.lineWidth = 1;
      for (const n of L.small) {
        if (!vis(n) || !n.parent) continue;
        const [sx, sy] = S(n);
        if (!inView(sx, sy, 10)) continue;
        const [px, py] = S(n.parent);
        ctx.globalAlpha = rA * 0.6; ctx.strokeStyle = n.color; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(sx, sy); ctx.stroke();
        ctx.globalAlpha = rA; ctx.fillStyle = n.color; ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.2, n.r * Math.min(2.2, k * 0.55)), 0, 7); ctx.fill();
        if (lv === 2) labels.push([sx, sy - 8, n.label, 0.8, 11]);
      }
      // 树在最上面
      for (const n of L.trees) {
        if (!vis(n)) continue;
        const [sx, sy] = S(n);
        const r = Math.max(10, n.r * Math.min(1.4, k * 1.1));
        if (!inView(sx, sy, r * 4 + 120)) continue;
        ctx.globalAlpha = tA;
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 3.2);
        g.addColorStop(0, `${n.color}55`); g.addColorStop(1, `${n.color}00`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, r * 3.2, 0, 7); ctx.fill();
        ctx.fillStyle = '#08100c'; ctx.strokeStyle = n.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill(); ctx.stroke();
        ctx.globalAlpha = 1; ctx.font = `700 ${lv === 0 ? 16 : 14}px ${FONT}`; ctx.textAlign = 'center';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(4,6,5,.85)'; ctx.strokeText(n.label, sx, sy + r + 22);
        ctx.fillStyle = '#fff'; ctx.fillText(n.label, sx, sy + r + 22);
      }
      // 标签：亮的先放，撞了就跳过
      ctx.textAlign = 'center';
      const boxes: [number, number, number, number][] = [];
      labels.sort((a, b) => b[3] - a[3]);
      for (const [x, y, text, a, fs] of labels) {
        if (x < -50 || x > W + 50 || y < 0 || y > H) continue;
        ctx.font = `400 ${fs}px ${FONT}`;
        const w = ctx.measureText(text).width;
        const bx: [number, number, number, number] = [x - w / 2 - 3, y - fs, w + 6, fs + 4];
        if (boxes.some(b => bx[0] < b[0] + b[2] && bx[0] + bx[2] > b[0] && bx[1] < b[1] + b[3] && bx[1] + bx[3] > b[1])) continue;
        boxes.push(bx);
        ctx.globalAlpha = a; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(4,6,5,.9)'; ctx.strokeText(text, x, y);
        ctx.fillStyle = 'rgba(236,243,239,.92)'; ctx.fillText(text, x, y);
      }
      ctx.globalAlpha = 1;
    };
    const request = () => { if (!raf) raf = requestAnimationFrame(draw); };

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const first = !W;
      W = r.width; H = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      if (first && !camRef.current) cam = fitCamera(L, W, H);
      request();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    updateTimeline();

    const fly = (x: number, y: number, k: number, ms = 650) => {
      cancelAnimationFrame(anim);
      if (reduceMotion()) { setCam({ x, y, k }); return; }
      const s = { ...cam }, t0 = performance.now();
      const step = (now: number) => {
        const u = Math.min(1, (now - t0) / ms), e = 1 - (1 - u) ** 3;
        setCam({ x: s.x + (x - s.x) * e, y: s.y + (y - s.y) * e, k: Math.exp(Math.log(s.k) + (Math.log(k) - Math.log(s.k)) * e) });
        if (u < 1) anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    };
    const nearestTree = () => L.trees.reduce<OvNode | null>((b, t) => (!b || Math.hypot(t.x - cam.x, t.y - cam.y) < Math.hypot(b.x - cam.x, b.y - cam.y) ? t : b), null);
    const fit = () => { if (W) { const c = fitCamera(L, W, H); fly(c.x, c.y, c.k); } };
    const stop = () => { if (playT) { clearInterval(playT); playT = null; } setPlaying(false); };
    api.current = {
      fly, fit,
      zoom: f => { const c = zoomAt(cam, W, H, W / 2, H / 2, f); fly(c.x, c.y, c.k, 300); },
      level: i => {
        if (i === 0) { fit(); return; }
        const t = nearestTree();
        if (!t) return;
        if (i === 1) { fly(t.x, t.y, LEVEL_K[1]); return; }
        const ps = L.members.get(t.id) ?? [];
        const p = ps.find(x => x.read && x.tree === t.id) ?? ps[0];
        if (p) fly(p.x, p.y, LEVEL_K[2]); else fly(t.x, t.y, LEVEL_K[2]);
      },
      play: () => {
        if (playT) { stop(); return; }
        tlIdx = 0; updateTimeline(); request(); setPlaying(true);
        playT = setInterval(() => { if (tlIdx >= L.dates.length - 1) { stop(); return; } tlIdx += 1; updateTimeline(); request(); }, 700);
      }
    };
    const slider = sliderRef.current;
    if (slider) slider.oninput = () => { stop(); tlIdx = Number(slider.value); updateTimeline(); request(); };

    const pos = (e: { clientX: number; clientY: number }) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
    const visible = (n: OvNode) => n.day <= cutDay();
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnimationFrame(anim);
      const [sx, sy] = pos(e);
      setCam(zoomAt(cam, W, H, sx, sy, Math.exp(-e.deltaY * 0.0016)));
      if (hintRef.current) hintRef.current.hidden = true;
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    let drag: { x: number; y: number; cx: number; cy: number } | null = null;
    let moved = false;
    canvas.onpointerdown = e => {
      if (e.button !== 0) return;
      cancelAnimationFrame(anim);
      drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y }; moved = false;
      if (hintRef.current) hintRef.current.hidden = true;
      canvas.setPointerCapture?.(e.pointerId);
    };
    canvas.onpointermove = e => {
      const tip = tipRef.current;
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) { moved = true; canvas.classList.add('drag'); hideTip(tip); }
        if (moved) setCam({ x: drag.cx - dx / cam.k, y: drag.cy - dy / cam.k, k: cam.k });
        return;
      }
      const [sx, sy] = pos(e);
      const n = hitTest(L, cam, W, H, sx, sy, visible);
      canvas.style.cursor = n ? 'pointer' : '';
      if (!tip) return;
      if (n) placeTip(tip, e.clientX, e.clientY, n.kind === 'paper' && levelOf(cam.k) < 2 ? `${n.tip} · 点一下放大` : n.tip);
      else hideTip(tip);
    };
    canvas.onpointerup = e => {
      canvas.classList.remove('drag');
      const was = drag;
      drag = null;
      if (!was || moved) return;
      const [sx, sy] = pos(e);
      const n = hitTest(L, cam, W, H, sx, sy, visible);
      if (!n) return;
      hideTip(tipRef.current);
      if (n.kind === 'tree') fly(n.x, n.y, LEVEL_K[1]);
      else if (n.kind === 'paper' && levelOf(cam.k) < 2) fly(n.x, n.y, LEVEL_K[2]);
      else open.current(n);
    };
    canvas.onpointerleave = () => hideTip(tipRef.current);
    canvas.onkeydown = e => {
      const step = 60 / cam.k;
      const keys: Record<string, () => void> = {
        '+': () => api.current?.zoom(1.6), '=': () => api.current?.zoom(1.6), '-': () => api.current?.zoom(1 / 1.6), '0': fit,
        ArrowLeft: () => setCam({ ...cam, x: cam.x - step }), ArrowRight: () => setCam({ ...cam, x: cam.x + step }),
        ArrowUp: () => setCam({ ...cam, y: cam.y - step }), ArrowDown: () => setCam({ ...cam, y: cam.y + step })
      };
      const act = keys[e.key];
      if (act && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); act(); }
    };
    return () => {
      stop(); cancelAnimationFrame(raf); cancelAnimationFrame(anim); ro.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.onpointerdown = null; canvas.onpointermove = null; canvas.onpointerup = null; canvas.onpointerleave = null; canvas.onkeydown = null;
      if (slider) slider.oninput = null;
      hideTip(tipRef.current);
    };
  }, [model]);

  return (
    <>
      <div className="ovbox">
        <canvas ref={canvasRef} className="ov" tabIndex={0} role="img" aria-label="文献库鸟瞰：研究方向、论文、精读和问题三级。滚轮缩放，拖动平移，加号减号也能缩放" />
        <nav ref={lvlRef} className="lvl gl" aria-label="层级">
          {levelNames.map((name, i) => <button key={name} type="button" data-lvl={i} onClick={() => api.current?.level(i)}><i />{name}</button>)}
        </nav>
        <div className="zoomc gl">
          <button type="button" className="btn" aria-label="缩小" onClick={() => api.current?.zoom(1 / 1.6)}>−</button>
          <output ref={zoomRef} aria-label="缩放比例" />
          <button type="button" className="btn" aria-label="放大" onClick={() => api.current?.zoom(1.6)}>＋</button>
          <button type="button" className="btn" onClick={() => api.current?.fit()}>全部</button>
        </div>
        <div ref={hintRef} className="ovhint gl">滚轮放大到一棵树，论文会亮起来；再放大，精读（蓝）和问题（红）才清楚。点树飞过去，点论文先放大、再点才打开。</div>
      </div>
      {createPortal(<div ref={tipRef} className="gh2-tip" role="tooltip" hidden />, document.body)}
      <div className="tl">
        <button type="button" className="btn" onClick={() => api.current?.play()}>{playing ? '❚❚ 暂停' : '▶ 看它长出来'}</button>
        <input ref={sliderRef} type="range" min={0} max={1} step={1} defaultValue={0} aria-label="时间轴：只显示这一天之前的内容" />
        <output ref={outRef} />
      </div>
    </>
  );
}
