// 在温室里看 PDF：pdf.js（Apache-2.0）渲染页面与可选文本层，支持缩放、滚轮/键盘翻页与窗口 Resize 自适应。PDF 文件本身只读。
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from './store';

type PdfViewport = { width: number; height: number; scale: number; transform: number[] };
type PdfPage = {
  getViewport(o: { scale: number }): PdfViewport;
  getTextContent?(): Promise<unknown>;
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: PdfViewport; canvas: HTMLCanvasElement }): { promise: Promise<void>; cancel(): void };
};
type PdfDoc = { numPages: number; getPage(n: number): Promise<PdfPage>; destroy?(): Promise<void> };
type TextLayerCtor = new (opts: { textContentSource: unknown; container: HTMLElement; viewport: PdfViewport }) => {
  render(): Promise<void>;
  cancel?(): void;
};
type Opened = { doc: PdfDoc; TextLayer?: TextLayerCtor; close(): void };

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.15;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100));

async function openPdf(data: Uint8Array): Promise<Opened> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data });
  const doc = (await task.promise) as unknown as PdfDoc;
  return {
    doc,
    TextLayer: (pdfjs as unknown as { TextLayer?: TextLayerCtor }).TextLayer,
    close: () => { void Promise.resolve(task.destroy()).catch(() => undefined); }
  };
}

export function PdfViewer({ paperId, page, onPage, onClose }: { paperId: string; page: number; onPage(page: number): void; onClose(): void }) {
  const { source, toast } = useStore();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('正在打开 PDF……');
  const [zoom, setZoom] = useState(1);
  const [boxWidth, setBoxWidth] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const lastWheelTurn = useRef(0);

  const doc = opened?.doc ?? null;
  const total = doc?.numPages ?? 0;
  const current = total ? Math.min(Math.max(1, page), total) : page;
  const [pageInput, setPageInput] = useState(String(current));

  useEffect(() => {
    setPageInput(String(current));
  }, [current]);

  useEffect(() => {
    let alive = true;
    let liveOpen: Opened | null = null;
    setOpened(null);
    setMsg('正在打开 PDF……');
    void source.greenhouseV2Pdf(paperId).then(async found => {
      if (!alive) return;
      if (!found) { setMsg('在论文目录里没找到这份 PDF。可以在论文的 .md 里把 pdf: 改成它的完整路径。'); return; }
      setName(found.name);
      liveOpen = await openPdf(found.data);
      if (alive) setOpened(liveOpen);
      else liveOpen.close();
    }).catch(err => { if (alive) setMsg(`PDF 打不开：${err instanceof Error ? err.message : String(err)}`); });
    return () => { alive = false; liveOpen?.close(); };
  }, [paperId, source]);

  // 监听容器宽度变化（拖窗口、收起/展开右栏时自适应重绘）
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (box.current) setBoxWidth(box.current.clientWidth); });
    };
    update();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => { cancelAnimationFrame(raf); obs.disconnect(); };
  }, [doc]);

  useEffect(() => {
    if (!doc || !canvas.current || !box.current) return undefined;
    let task: { cancel(): void } | null = null;
    let tlInstance: { cancel?(): void } | null = null;
    let alive = true;
    void doc.getPage(current).then(async p => {
      if (!alive || !canvas.current || !box.current) return;
      const avail = Math.max(200, (boxWidth || box.current.clientWidth || 480) - 24);
      const base = p.getViewport({ scale: 1 });
      const cssScale = (avail / base.width) * zoom;
      const cssViewport = p.getViewport({ scale: cssScale });
      const ratio = window.devicePixelRatio || 1;
      const renderViewport = p.getViewport({ scale: cssScale * ratio });
      const c = canvas.current;
      c.width = Math.floor(renderViewport.width);
      c.height = Math.floor(renderViewport.height);
      c.style.width = `${Math.floor(cssViewport.width)}px`;
      c.style.height = `${Math.floor(cssViewport.height)}px`;
      if (wrapRef.current) {
        wrapRef.current.style.width = `${Math.floor(cssViewport.width)}px`;
        wrapRef.current.style.height = `${Math.floor(cssViewport.height)}px`;
      }
      const ctx = c.getContext('2d');
      if (ctx) {
        const run = p.render({ canvasContext: ctx, viewport: renderViewport, canvas: c });
        task = run;
        await run.promise.catch(() => undefined);
      }
      if (!alive) return;
      const tlHost = textLayerRef.current;
      if (tlHost) {
        tlHost.replaceChildren();
        tlHost.style.setProperty('--scale-factor', String(cssScale));
        if (opened?.TextLayer && typeof p.getTextContent === 'function') {
          try {
            const content = await p.getTextContent();
            if (!alive || !textLayerRef.current) return;
            const tl = new opened.TextLayer({
              textContentSource: content,
              container: tlHost,
              viewport: cssViewport
            });
            tlInstance = tl;
            await tl.render().catch(() => undefined);
          } catch { /* ignore */ }
        }
      }
    }).catch(() => toast('这一页画不出来'));
    return () => { alive = false; task?.cancel(); tlInstance?.cancel?.(); };
  }, [doc, opened, current, zoom, boxWidth, toast]);

  const commitPageInput = useCallback(() => {
    const parsed = Number.parseInt(pageInput.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setPageInput(String(current));
      return;
    }
    const clamped = total ? Math.min(total, parsed) : parsed;
    setPageInput(String(clamped));
    if (clamped !== current) onPage(clamped);
  }, [pageInput, current, total, onPage]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if ((e.target as HTMLElement)?.closest?.('input, textarea')) return;
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      if (doc && current > 1) { e.preventDefault(); onPage(current - 1); }
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      if (doc && current < total) { e.preventDefault(); onPage(current + 1); }
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault(); setZoom(z => clampZoom(z + ZOOM_STEP));
    } else if (e.key === '-') {
      e.preventDefault(); setZoom(z => clampZoom(z - ZOOM_STEP));
    } else if (e.key === '0') {
      e.preventDefault(); setZoom(1);
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey) {
      e.preventDefault();
      setZoom(z => clampZoom(z + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)));
      return;
    }
    const el = box.current;
    if (!doc || !el) return;
    const now = Date.now();
    if (now - lastWheelTurn.current < 280) return;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
    const atTop = el.scrollTop <= 2;
    if (e.deltaY > 12 && atBottom && current < total) {
      lastWheelTurn.current = now;
      onPage(current + 1);
    } else if (e.deltaY < -12 && atTop && current > 1) {
      lastWheelTurn.current = now;
      onPage(current - 1);
    }
  };

  return (
    <section className="pdf" aria-label="PDF" tabIndex={0} onKeyDown={onKeyDown}>
      <header>
        <span className="sp" title={name}>{name || 'PDF'}</span>
        <button type="button" className="btn" aria-label="缩小" disabled={zoom <= MIN_ZOOM} onClick={() => setZoom(z => clampZoom(z - ZOOM_STEP))}>－</button>
        <button type="button" className="btn" aria-label="重置缩放" title="点一下回到 100%" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
        <button type="button" className="btn" aria-label="放大" disabled={zoom >= MAX_ZOOM} onClick={() => setZoom(z => clampZoom(z + ZOOM_STEP))}>＋</button>
        <button type="button" className="btn" aria-label="上一页" disabled={!doc || current <= 1} onClick={() => onPage(current - 1)}>‹</button>
        <input
          aria-label="跳到第几页"
          value={pageInput}
          onChange={e => setPageInput(e.currentTarget.value)}
          onBlur={commitPageInput}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitPageInput(); } }}
        />
        <span>/ {total || '?'}</span>
        <button type="button" className="btn" aria-label="下一页" disabled={!doc || current >= total} onClick={() => onPage(current + 1)}>›</button>
        <button type="button" className="btn" onClick={onClose}>收起</button>
      </header>
      <div className="pages" ref={box} onWheel={onWheel}>
        {doc ? (
          <div ref={wrapRef} className="pdf-page-wrap">
            <canvas ref={canvas} />
            <div ref={textLayerRef} className="textLayer" />
          </div>
        ) : <p className="msg">{msg}</p>}
      </div>
    </section>
  );
}
