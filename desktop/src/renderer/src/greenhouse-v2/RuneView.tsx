import {Topics} from './Topics';
import './rune.css';
import { useEffect, useRef, useState } from 'react';
import { useLight, usePerf, useStill } from './ui';
import type { mountRune } from './metalRune';
import dayPoster from './hexcore-day.webp';
import nightPoster from './hexcore-night.webp';

type Status = 'loading' | 'ready' | 'lost' | 'failed';

export function RuneView({ obscured }: { obscured: boolean }) {
  const { profile } = usePerf();
  const still = useStill();
  const light = useLight();
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof mountRune> | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const flags = useRef({ obscured, paused, light });
  flags.current = { obscured, paused, light };
  const ready = profile.webgl && status === 'ready';

  useEffect(() => {
    const canvas = body.current;
    if (!canvas) return;
    let generation = 0;
    const release = () => {
      generation++;
      scene.current?.destroy();
      scene.current = null;
    };
    const load = () => {
      const token = ++generation;
      setStatus('loading');
      import('./metalRune').then(({ mountRune }) => {
        if (generation !== token) return;
        scene.current = mountRune(canvas, flags.current.light, profile.maxFps, still);
        if (flags.current.obscured) scene.current.obscure(true);
        if (flags.current.paused) scene.current.change('pause');
        setStatus('ready');
      }).catch(() => { if (generation === token) setStatus('failed'); });
    };
    const lost = (e: Event) => {
      e.preventDefault();
      release();
      setStatus('lost');
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', load);
    load();
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', load);
      release();
    };
  }, [profile.webgl, profile.maxFps, still]);

  useEffect(() => {
    scene.current?.obscure(obscured);
  }, [obscured]);
  useEffect(() => {
    scene.current?.theme(light);
  }, [light]);
  useEffect(() => {
    scene.current?.change(paused ? 'pause' : 'play');
  }, [paused]);

  useEffect(() => {
    const sync = () => setExpanded(document.fullscreenElement === box.current);
    const exit = (e: KeyboardEvent) => { if (e.key === 'Escape') setExpanded(false); };
    document.addEventListener('fullscreenchange', sync);
    window.addEventListener('keydown', exit);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      window.removeEventListener('keydown', exit);
    };
  }, []);
  const expand = () => {
    if (document.fullscreenElement === box.current) { void document.exitFullscreen(); return; }
    setExpanded(!expanded);
    if (!expanded) void box.current?.requestFullscreen?.().catch(() => { /* 保留窗口全景 */ });
  };

  return <div role="region" aria-label="海克斯核心" ref={box} data-light={light} data-still={still} onDoubleClick={e=>{if(e.target===body.current) expand()}} onKeyDown={e=>{if(e.target===body.current && e.key===" "){e.preventDefault();setPaused(p=>!p)}}} className={'rune-view hexcore' + (expanded ? ' rune-full' : '')}>
    {!ready && <img src={light ? dayPoster : nightPoster} alt="海克斯核心静帧" />}
    {profile.webgl && <canvas ref={body} tabIndex={ready ? 0 : -1} aria-label="三维海克斯核心，方向键旋转，加减键缩放，Home 复位" />}
    {ready ? <Topics canvas={body} scene={scene} paused={obscured} still={still}/> : status==='lost'||status==='failed' ? <span className="rune-status" role="status">{status==='lost'?'正在恢复三维画面…':'三维画面不可用，可切换到星图网络'}</span> : null}
  </div>;
}
