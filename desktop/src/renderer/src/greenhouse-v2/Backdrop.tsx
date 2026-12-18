// 背景层：WebGL 画背景和玻璃（超低 / 低性能档或没有 WebGL 时完全卸载画布，直接用静态渐变/纯色面板）。
import { useEffect, useRef, useState } from 'react';
import { getBg, MAX_PANES, startBackdrop, useBg, type Pane } from './bgfx';
import { stillNow, usePerf, useStill, useLight } from './ui';

const SEL = '.side, .bar, .gl, .panel, .glass-settings';
/** 这些地方的面板不画成显卡玻璃：论文页（不透明）、弹窗（盖着一层暗色）、提示条 */
const SKIP = '.sheet, .modal-bg, .toast, .glass-settings .gl, .glass-settings .panel, .wall[data-art="wildrune"] ~ .win .gp:has(.hexcore)';

type Cand = { el: HTMLElement; clip: HTMLElement | null; r: number };

export function Backdrop({ paused, reviewing=false }: { paused: boolean; reviewing?:boolean }) {
  const wallRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bg = useBg();
  const light=useLight();
  const theme=useRef(light);
  theme.current=light;
  const review=useRef(reviewing);
  review.current=reviewing;
  const [epoch,rebuild]=useState(0);
  const [failed,fail]=useState(false);
  const still = useStill();
  const { profile } = usePerf();
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const pointerRef = useRef<[number, number]>([0.5, 0.5]);
  const live = useRef<ReturnType<typeof startBackdrop>>(null);
  const marks = useRef(new Set<HTMLElement>());

  useEffect(() => {
    const wall = wallRef.current;
    const c = canvasRef.current;
    const root = wall?.parentElement;
    if (!wall || !root) return undefined;

    const marked = marks.current;
    const clearMarks = () => {
      for (const el of marked) el.removeAttribute('data-wg');
      marked.clear();
    };

    if (!profile.webgl || !c) {
      clearMarks();
      wall.classList.add('flat');
      wall.dataset.bg = 'gradient';
      live.current = null;
      return undefined;
    }

    let cands: Cand[] | null = null;
    const radii = new WeakMap<HTMLElement, number>();
    const radius = (el: HTMLElement) => {
      let v = radii.get(el);
      if (v === undefined) { v = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0; radii.set(el, v); }
      return v;
    };
    const scan = () => {
      cands = Array.from(root.querySelectorAll<HTMLElement>(SEL))
        .filter(el => !el.closest(SKIP))
        .map(el => ({ el, clip: el.closest<HTMLElement>('.view, .setbody'), r: radius(el) }));
    };
    const panes = (): Pane[] => {
      if (review.current || expanded || root.querySelector('.style-preview[open]')) { clearMarks();return []; }
      if (!cands) scan();
      const box = wall.getBoundingClientRect();
      const cap = Math.min(MAX_PANES, profileRef.current.maxPanes);
      if (cap <= 0) {
        clearMarks();
        return [];
      }
      const seen: (Pane & { el: HTMLElement; a: number })[] = [];
      for (const { el, clip, r } of cands!) {
        if (!el.isConnected) continue;
        const b = el.getBoundingClientRect();
        let x0 = b.left, y0 = b.top, x1 = b.right, y1 = b.bottom;
        if (clip) { const k = clip.getBoundingClientRect(); x0 = Math.max(x0, k.left); y0 = Math.max(y0, k.top); x1 = Math.min(x1, k.right); y1 = Math.min(y1, k.bottom); }
        x0 = Math.max(x0, box.left); y0 = Math.max(y0, box.top); x1 = Math.min(x1, box.right); y1 = Math.min(y1, box.bottom);
        const w = x1 - x0, h = y1 - y0;
        if (w < 12 || h < 12) continue;
        seen.push({ el, x: x0 - box.left, y: y0 - box.top, w, h, r, a: w * h });
      }
      seen.sort((a, b) => b.a - a.a);
      const top = seen.slice(0, cap);
      const now = new Set(top.map(p => p.el));
      for (const el of marked) if (!now.has(el)) { el.removeAttribute('data-wg'); marked.delete(el); }
      for (const el of now) if (!marked.has(el)) { el.setAttribute('data-wg', ''); marked.add(el); }
      return top;
    };

    let expanded = false, covered = false;
    const r = startBackdrop(c, {
      settings: getBg,
      light:()=>theme.current,
      reviewing:()=>review.current,
      onRuneError:bad=>{if(bad)clearMarks();fail(bad);},
      panes,
      paused: () => pausedRef.current || covered,
      still: stillNow,
      profile: () => profileRef.current,
      pointer: () => pointerRef.current
    });
    live.current = r;
    fail(!r);
    wall.classList.toggle('flat', !r);
    wall.dataset.bg = r ? 'webgl' : 'gradient';
    if (!r) return undefined;

    const lost=(e:Event)=>{
      e.preventDefault();clearMarks();fail(true);
      r.stop();live.current=null;
    };
    const restored=()=>rebuild(n=>n+1);
    c.addEventListener('webglcontextlost',lost);
    c.addEventListener('webglcontextrestored',restored);
    // Stop the glass passes while the fullscreen viewer covers the window.
    const syncCover = () => {
      const full = root.querySelector('.hexcore.rune-full');
      const show = full && getBg().style === 'wildrune';
      const host = show ? full : wall;
      if (c.parentNode!==host) host.prepend(c);
      if (expanded!==!!full || covered!==!!(full&&!show)) {
        expanded=!!full; covered=!!(full&&!show); r.redraw();
      }
    };
    const cover = new MutationObserver(syncCover);
    cover.observe(root, { childList: true, attributes: true, attributeFilter: ['class'], subtree: true });
    syncCover();
    const move = () => r.recomposite();
    const mo = new MutationObserver(() => { cands = null; r.recomposite(); });
    mo.observe(root, { childList: true, subtree: true, attributes:true, attributeFilter:['data-art'] });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(move) : null;
    ro?.observe(root);
    const types = ['scroll', 'transitionend', 'animationend', 'pointerup', 'wheel'] as const;
    for (const type of types) root.addEventListener(type, move, { capture: true, passive: true });

    return () => {
      c.removeEventListener('webglcontextlost',lost);
      c.removeEventListener('webglcontextrestored',restored);
      cover.disconnect();
      if(c.parentNode!==wall && wall.isConnected && c.isConnected) wall.append(c);
      mo.disconnect(); ro?.disconnect();
      for (const type of types) root.removeEventListener(type, move, { capture: true });
      clearMarks();
      if(live.current===r)r.stop(); live.current = null;
    };
  }, [profile.webgl,epoch]);

  useEffect(() => {
    const root = wallRef.current?.parentElement;
    if (!root || !profile.webgl || !profile.specular) return undefined;
    let lastPtr = 0;
    const onPointer = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastPtr < 32) return;
      lastPtr = now;
      const w = root.clientWidth || 1;
      const h = root.clientHeight || 1;
      pointerRef.current = [Math.min(1, Math.max(0, e.clientX / w)), Math.min(1, Math.max(0, e.clientY / h))];
      live.current?.recomposite();
    };
    root.addEventListener('pointermove', onPointer, { passive: true });
    return () => { root.removeEventListener('pointermove', onPointer); };
  }, [profile.webgl, profile.specular,bg.style]);

  useEffect(() => {
    if (paused || !profile.webgl) {
      for (const el of marks.current) el.removeAttribute('data-wg');
      marks.current.clear();
    }
    live.current?.redraw();
  }, [bg, still, paused, profile.tier, profile.webgl,light,reviewing,epoch]);

  return (
    <div ref={wallRef} className="wall" data-art={bg.style} data-still={failed || !profile.webgl || undefined} data-report={reviewing || undefined} aria-hidden="true">
      {profile.webgl ? <canvas ref={canvasRef} className={bg.style==="wildrune"?"bgc vision-scene":"bgc"} /> : null}
    </div>
  );
}
