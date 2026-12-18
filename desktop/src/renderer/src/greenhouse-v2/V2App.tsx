import { Component, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GreenhouseConfig, GreenhouseConfigUpdate } from '../../../shared/contracts';
import './v2.css';
import { countAnnotations } from './annotations';
import { AskView } from './AskView';
import { Backdrop } from './Backdrop';
import './vision.css';
import { allowPillars, setBg, useBg } from './bgfx';
import { BrandIcon } from './BrandIcon';
import { BoardView } from './BoardView';
import { CompareView } from './CompareView';
import { TreeManagerModal } from './CrudModals';
import { HomeView } from './HomeView';
import { ICON } from './icons';
import { InboxView } from './InboxView';
import { LibraryView } from './LibraryView';
import { NotesView } from './NotesView';
import { OnboardingModal } from './OnboardingModal';
import { PaperSheet } from './PaperSheet';
import { SearchModal } from './SearchModal';
import { SettingsView } from './SettingsView';
import { VictoryCeremony, useCeremony } from './VictoryCeremony';
import { FONTS, getUi, scopeQuestions, setUi, useLight, usePerf, useUi } from './ui';
import { createSampleSource, type V2Source } from './source';
import { applyModelPatch, changedModelSlices, cloneModel, fromSnapshot, modelPatch, readInboxFile, reconcile, type Model, type ModelPatch } from './model';
import { StoreContext, useModelState, type InboxItem, type Store, type ToastAction, type View } from './store';
import { back, canBack, canForward, closeSheet, forward, here, push, replace, startHistory, type History } from './history';
import { useVocab } from './vocab';

export type WindowControls = { close(): void; minimize(): void; toggleMaximize(): void };

export type V2AppProps = {
  source?: V2Source;
  windowControls?: WindowControls;
  initialView?: View;
};

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));

export function V2App({ source: given, windowControls, initialView }: V2AppProps) {
  const source = useMemo(() => given ?? createSampleSource(), [given]);
  const [toastText, setToastText] = useState('');
  const [toastAction, setToastAction] = useState<ToastAction | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // 带按钮的提示（「打开所在文件夹」）多留一会儿，鼠标能点到
  const toast = useCallback((text: string, action?: ToastAction) => {
    setToastText(text);
    setToastAction(action ?? null);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => { setToastText(''); setToastAction(null); }, action ? 8000 : 2400);
  }, []);
  const state = useModelState(source, toast);
  // 现在在哪、去过哪：后退 / 前进都走这一份
  const [hist, setHist] = useState<History>(() => startHistory(initialView ?? { name: 'home' }));
  const { view, sheet } = here(hist);
  const [showNav, setShowNav] = useState(false);
  useEffect(() => {
    setShowNav(false);
  }, [view, sheet]);
  useEffect(() => {
    if (!showNav) return;
    const dismiss = (e: KeyboardEvent) => {
      if(e.key === 'Escape'){e.preventDefault(); e.stopImmediatePropagation(); setShowNav(false);}
    };
    window.addEventListener('keydown', dismiss, true);
    return () => window.removeEventListener('keydown', dismiss, true);
  }, [showNav]);
  const [inbox, setInboxState] = useState<InboxItem[]>([]);
  const inboxCount = useRef(0);
  inboxCount.current = inbox.length;
  const [askSel, setAskSelState] = useState<Set<string>>(new Set());
  const askSeeded = useRef(false);
  const ui = useUi();
  const ceremony = useCeremony();
  const v = useVocab();
  const light = useLight();
  const { profile } = usePerf();
  const background = useBg();
  useEffect(() => {
    if (allowPillars(profile)) return;
    if (background.style === 'wildrune') setBg({ style: 'flow' });
    if (ui.homeMode === 'rune') setUi({ homeMode: 'net' });
  }, [profile, background.style, ui.homeMode]);
  const disp = background.disp > 0 && profile.webgl && profile.refraction;
  const [config, setConfig] = useState<GreenhouseConfig | null>(null);
  const [manageTrees, setManageTrees] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    let live = true;
    if (!source.greenhouseV2InboxList || !state.model?.root) return undefined;
    void source.greenhouseV2InboxList().then(files => {
      if (!live) return;
      if (!files.length && inboxCount.current === 0) return;
      setInboxState(files.map(f => readInboxFile(f.file, f.text)));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [source, state.model?.root]);

  useEffect(() => {
    let live = true;
    if (!source.greenhouseConfigGet) return undefined;
    void source.greenhouseConfigGet().then(cfg => {
      if (!live) return;
      setConfig(cfg);
      try {
        const raw = localStorage.getItem('gh2-ui');
        const hasPreset = raw && typeof JSON.parse(raw)?.preset === 'string';
        if (!hasPreset && cfg.preset) setUi({ preset: cfg.preset });
      } catch { /* ignore */ }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [source]);

  const updateConfig = useCallback(async (patch: GreenhouseConfigUpdate) => {
    if (!source.greenhouseConfigSet) return null;
    const updated = await source.greenhouseConfigSet(patch);
    setConfig(updated);
    if (patch.preset) setUi({ preset: updated.preset });
    if (patch.notesDir !== undefined || patch.vaultDir !== undefined || patch.onboarded !== undefined) {
      await state.reload();
    }
    return updated;
  }, [source, state]);

  // 问题页默认勾上「打包范围」里的待问（设置里改，默认只要今天的）
  useEffect(() => {
    if (askSeeded.current || !state.model) return;
    askSeeded.current = true;
    setAskSelState(new Set(scopeQuestions(state.model, getUi().pack).map(q => q.id)));
  }, [state.model]);

  const go = useCallback((next: View) => setHist(h => push(h, { view: next, sheet: null })), []);
  const openPaper = useCallback((paper: string, reading?: string | null) => setHist(h => push(h, { view: here(h).view, sheet: { paper, reading: reading ?? null } })), []);
  const closePaper = useCallback(() => setHist(closeSheet), []);
  const goBack = useCallback(() => setHist(back), []);
  const goForward = useCallback(() => setHist(forward), []);

  // 后退 / 前进：鼠标侧键（3 后退、4 前进）、Alt+← / Alt+→
  useEffect(() => {
    // 侧键的按下 / 抬起在捕获阶段就拦住，不让图上的节点、白板把它当成一次点击；抬起时换页（pointerup 和 mouseup 只算一次）
    let lastUp = 0;
    const onMouse = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type !== 'pointerup' && event.type !== 'mouseup') return;
      if (event.type === 'mouseup' && lastUp && event.timeStamp - lastUp < 250) return;
      lastUp = event.type === 'pointerup' ? event.timeStamp || 1 : 0;
      if (event.button === 3) goBack(); else goForward();
    };
    const mouseTypes = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'auxclick'] as const;
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'ArrowLeft') { event.preventDefault(); goBack(); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); goForward(); }
    };
    for (const type of mouseTypes) window.addEventListener(type, onMouse as EventListener, true);
    window.addEventListener('keydown', onKey, true);
    return () => { for (const type of mouseTypes) window.removeEventListener(type, onMouse as EventListener, true); window.removeEventListener('keydown', onKey, true); };
  }, [goBack, goForward]);

  // 全局：Ctrl+K 全库搜索 / Ctrl+, 设置 / 撤销重做
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && key === 'k') { event.preventDefault(); setSearchOpen(o => !o); return; }
      if (typing(event.target)) return;
      if (mod && event.key === ',') { event.preventDefault(); go({ name: 'settings' }); return; }
      if (mod && key === 'z') { event.preventDefault(); if (event.shiftKey) state.redo(); else state.undo(); }
      else if (mod && key === 'y') { event.preventDefault(); state.redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, go]);

  // 主题、护眼、性能档位、正文字体字号：挂在 #gh2 上，CSS 跟着变
  const pageRead = ui.read === 'page';
  const perfClass = `perf-${profile.tier.replace('_', '-')}`;
  const rootClass = [disp ? 'disp' : '', light ? 'light' : 'dark', ui.eye ? 'eye' : '', pageRead ? 'read-page' : 'read-side', perfClass].filter(Boolean).join(' ');
  const rootStyle = { '--fs': `${ui.fs}px`, '--lh': String(ui.lh), '--mw': `${ui.mw}em`, '--rf': FONTS[ui.font] ?? FONTS.MiSans } as CSSProperties;
  // 整页阅读和低档暂停。狂野符文支持浅色，手动结算复用同一背景。
  const isRune=background.style==='wildrune';
  const reviewRune=!!ceremony && isRune && ui.reviewStyle!=='tree';
  const bgPaused=!profile.webgl || (!reviewRune && !!(ceremony || (sheet && pageRead)));

  if (!state.model) {
    return (
      <div id="gh2" className={rootClass} style={rootStyle}><div className="wall flat" aria-hidden="true"/><div className="win"><aside className="side"><TrafficLights controls={windowControls} /></aside>
        <section className="main"><p className="loading">{state.error ? `温室笔记读不出来：${state.error}` : '正在读温室笔记……'}</p></section></div></div>
    );
  }
  const model = state.model;
  const store: Store = {
    model, source, config, reload: state.reload, updateConfig,
    commit: state.commit, savedModel: state.savedModel, undo: state.undo, redo: state.redo, toast, view, go, openPaper,
    inbox, setInbox: setInboxState,
    askSel, setAskSel: setAskSelState
  };
  const nTodo = model.questions.filter(q => q.status === 'todo').length;
  const nNotes = countAnnotations(model);
  const main: [View['name'], string, ReactNode, number | string][] = [
    ['home', '鸟瞰', ICON.home, ''], ['lib', v.library, ICON.lib, model.papers.length],
    ['compare', '横向对比', ICON.compare, ''],
    ['ask', '问题', ICON.ask, nTodo || ''], ['notes', '笔记', ICON.notes, nNotes || ''], ['inbox', '收件箱', ICON.inbox, inbox.length || '']
  ];
  return (
    <StoreContext.Provider value={store}>
      <div id="gh2" className={rootClass} style={rootStyle}>
        <Backdrop paused={bgPaused} reviewing={reviewRune} />
        <div className="win">
          {!sheet && !ceremony && <button type="button" className="nav-toggle" aria-label={showNav?'关闭导航':'打开导航'} aria-expanded={showNav} onClick={()=>setShowNav(!showNav)}>☰</button>}
          {showNav && <div className="nav-veil" onClick={()=>setShowNav(false)} />}
          <aside className="side" data-nav={showNav} data-app-region="drag"
            onClick={e=>{if ((e.target as Element).closest('button')) setShowNav(false)}}>
            <div className="topline">
              <TrafficLights controls={windowControls} />
              <div className="histnav" data-app-region="no-drag">
                <button type="button" aria-label="后退" title="后退（Alt+← 或鼠标侧键）" disabled={!canBack(hist)} onClick={goBack}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg></button>
                <button type="button" aria-label="前进" title="前进（Alt+→）" disabled={!canForward(hist)} onClick={goForward}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg></button>
              </div>
            </div>
            <div className="brand">
              <BrandIcon size={26} />
              <div><b>温室</b><span>一张网</span></div>
            </div>
            <button type="button" className="nav search-btn" title="全局搜索（Ctrl+K）" onClick={() => setSearchOpen(true)}>
              {ICON.search}<span>搜全库</span><span className="n"><kbd>Ctrl+K</kbd></span>
            </button>
            <nav className="grp" aria-label="浏览">
              <h4>浏览</h4>
              {main.map(([id, label, icon, n]) => (
                <button key={id} type="button" className="nav" aria-current={view.name === id && !sheet} onClick={() => go({ name: id })}>
                  {icon}<span>{label}</span><span className="n">{n}</span>
                </button>
              ))}
            </nav>
            <nav className="grp" aria-label="白板">
              <div className="grp-head">
                <h4>白板 · {v.tree}</h4>
                <button type="button" className="grp-btn" onClick={() => setManageTrees(true)}>管理</button>
              </div>
              {model.trees.map(tree => (
                <button key={tree.id} type="button" className="nav" aria-current={view.name === 'board' && view.tree === tree.id} onClick={() => go({ name: 'board', tree: tree.id })}>
                  <span className="dot" style={{ background: tree.color }} /><span>{tree.name}</span>
                  <span className="n">{model.papers.filter(p => p.trees.includes(tree.id)).length} 篇</span>
                </button>
              ))}
            </nav>
            <div className="grow" />
            <div className="rootbar" title={`笔记文件夹：${model.root}`}><span className="rootpath">{model.root}</span></div>
            <button type="button" className="nav setbtn" aria-current={view.name === 'settings' && !sheet} title="设置（Ctrl+,）" onClick={() => go({ name: 'settings' })}>{ICON.gear}<span>设置</span></button>
          </aside>
          <section className="main">
            <ViewBoundary key={`${view.name}-${view.tree ?? ''}`} onHome={() => go({ name: 'home' })}>
            {view.name === 'home' ? <HomeView obscured={Boolean(sheet || ceremony)} /> : null}
            {view.name === 'board' && view.tree ? <BoardView key={view.tree} tree={view.tree} sheetOpen={Boolean(sheet)} /> : null}
            {view.name === 'lib' ? <LibraryView /> : null}
            {view.name === 'compare' ? <CompareView /> : null}
            {view.name === 'ask' ? <AskView /> : null}
            {view.name === 'notes' ? <NotesView key={view.note} /> : null}
            {view.name === 'inbox' ? <InboxView /> : null}
            {view.name === 'settings' ? <SettingsView /> : null}
            {sheet && model.papers.some(p => p.id === sheet.paper) ? (
              <>
                {pageRead ? null : <div className="scrim" onClick={closePaper} />}
                <ViewBoundary key={sheet.paper} onHome={() => go({ name: 'home' })}>
                  <PaperSheet page={pageRead} paperId={sheet.paper} readingId={sheet.reading} onReading={reading => setHist(h => replace(h, { view, sheet: { paper: sheet.paper, reading } }))} onClose={closePaper} />
                </ViewBoundary>
              </>
            ) : null}
            </ViewBoundary>
            {toastText ? (
              <div className={toastAction ? 'toast panel act' : 'toast panel'} role="status">
                <span>{toastText}</span>
                {toastAction ? <button type="button" className="btn" onClick={() => { toastAction.run(); setToastText(''); setToastAction(null); }}>{toastAction.label}</button> : null}
              </div>
            ) : null}
          </section>
        </div>
        {searchOpen ? <SearchModal onClose={() => setSearchOpen(false)} /> : null}
        {manageTrees ? <TreeManagerModal onClose={() => setManageTrees(false)} /> : null}
        <VictoryCeremony />
        {config && !config.onboarded ? (
          <OnboardingModal
            config={config}
            chooseFolder={source.greenhouseChooseFolder}
            onFinish={async patch => { await updateConfig(patch); }}
          />
        ) : null}
      </div>
    </StoreContext.Provider>
  );
}

/** 某个页面画崩了，只影响那一页：侧栏还在，可以换页 */
class ViewBoundary extends Component<{ children: ReactNode; onHome(): void }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <b>这一页出了点问题，文件没有受影响。</b>
        <pre>{this.state.error.message}</pre>
        <button type="button" className="btn" onClick={() => { this.setState({ error: null }); this.props.onHome(); }}>回到鸟瞰</button>
      </div>
    );
  }
}

/** 每个视图自己的顶栏：标题、说明、右边的工具 */
export function Bar({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) {
  return (
    <header className="bar" data-app-region="drag">
      <div><h1>{title}</h1><div className="sub">{sub}</div></div>
      {children ? <div className="bartools" data-app-region="no-drag">{children}</div> : null}
    </header>
  );
}

function TrafficLights({ controls }: { controls: WindowControls | undefined }) {
  return (
    <div className="lights" data-app-region="no-drag">
      <button type="button" className="light light--close" aria-label="关闭窗口" title="关闭窗口" onClick={() => controls?.close()}>
        <svg viewBox="0 0 8 8" aria-hidden="true"><path d="m2 2 4 4M6 2 2 6" /></svg>
      </button>
      <button type="button" className="light light--min" aria-label="最小化" title="最小化" onClick={() => controls?.minimize()}>
        <svg viewBox="0 0 8 8" aria-hidden="true"><path d="M1.6 4h4.8" /></svg>
      </button>
      <button type="button" className="light light--max" aria-label="最大化或还原" title="最大化或还原" onClick={() => controls?.toggleMaximize()}>
        <svg viewBox="0 0 8 8" aria-hidden="true"><path d="M2 5.6V2h3.6zM6 2.4V6H2.4z" className="fill" /></svg>
      </button>
    </div>
  );
}
