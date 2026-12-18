// 论文详情：多次精读标签、真 Markdown、〔p.N〕页码、核对小方块、选中文字「提问 / 记一笔」、右边连线 / 我的问题 / 可能相关。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  addLink, claimWalker, ixOf, markdownChunks, paperOf, newReadingTemplate, progress, suggest, taskItems, toggleTask, uniqueId, whyColor,
  type V2Question
} from './model';
import { addAnnotation, annotationsOf, editAnnotation, flashEl, highlightQuote, markAnnotations, newAnnId, readingAnns, removeAnnotation, stripAnnIds, takeFlash } from './annotations';
import { PaperEditModal } from './CrudModals';
import {
  extractGlossaryAndHyps, extractToc, PAPER_STATUS_LIST, paperStatus, type PaperStatus
} from './model';
import { MarkPopover, type MarkPopTarget } from './MarkPopover';
import { PdfViewer } from './PdfViewer';
import { focusQuestion, useStore } from './store';
import { isSaveKey, saveKeyName, useUi } from './ui';
import { localDay, readingReport } from './readingReport';
import { triggerCeremony } from './VictoryCeremony';
import { useVocab } from './vocab';

type SelCtx = { quote: string; page: number | null; x: number; top: number; bottom: number; width: number };

/** 问过的句子在正文里标出来（找原文，找不到就用前 12 个字） */
function markQuestions(box: HTMLElement, questions: V2Question[]): void {
  for (const q of questions) {
    if (!q.quote) continue;
    highlightQuote(box, {
      quote: q.quote,
      className: 'qm',
      dataKey: 'qid',
      id: q.id,
      title: `你问过：${q.text}`
    });
  }
}

/** 'q:编号' / 'n:编号' → 正文里对应的高亮 */
function markOf(box: HTMLElement | null, key: string): HTMLElement | null {
  if (!box) return null;
  const [kind, id] = [key.slice(0, 1), key.slice(2)];
  return box.querySelector<HTMLElement>(kind === 'q' ? `mark[data-qid="${CSS.escape(id)}"]` : `mark[data-nid="${CSS.escape(id)}"]`);
}

export function PaperSheet({ paperId, readingId, onReading, onClose, page = false }: { paperId: string; readingId: string | null; onReading(id: string | null): void; onClose(): void; page?: boolean }) {
  const { model, commit, savedModel, toast, go, source, setAskSel, openPaper } = useStore();
  const ui = useUi();
  const v = useVocab();
  // 关掉了「选中后弹出」：选中后按 Q / N，或者右键，才出来
  const [popForced, setPopForced] = useState(false);
  const ix = ixOf(model);
  const p = ix.paper.get(paperId)!;
  const rs = ix.readings(paperId);
  const r = rs.find(x => x.id === readingId) ?? rs[rs.length - 1] ?? null;
  const [showSrc, setShowSrc] = useState(false);
  const [editMd, setEditMd] = useState(false);
  const [mdDraft, setMdDraft] = useState('');
  const [editMeta, setEditMeta] = useState(false);
  const [confirmDelPaper, setConfirmDelPaper] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const [drawer, setDrawer] = useState<'toc' | 'scaffold' | null>(null);
  const [pdfPage, setPdfPage] = useState<number | null>(null);
  const [sel, setSel] = useState<SelCtx | null>(null);
  const [qbox, setQbox] = useState<{ kind: 'q' | 'n'; ctx: SelCtx } | null>(null);
  const [qtext, setQtext] = useState('');
  // 点正文里的高亮弹出的小卡片：存 id 和点的位置，内容每次从 model 里取（答案进来了就跟着变）
  const [pop, setPop] = useState<{ kind: 'q' | 'n'; id: string; x: number; y: number } | null>(null);
  // 右边栏可折叠，给精读和 PDF 腾出宽度
  const [railOpen, setRailOpen] = useState(true);
  // 右边栏正在改的那一条（批注或问题）
  const [editing, setEditing] = useState<{ kind: 'n' | 'q'; id: string; reading: string; text: string } | null>(null);
  const railRef = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const mdRef = useRef<HTMLDivElement>(null);
  const pmain = useRef<HTMLDivElement>(null);
  const pr = r ? progress(r) : null;
  // 画完正文后要闪一下的高亮：'q:编号' 是问题，'n:编号' 是批注
  const flashId = useRef<string | null>(null);

  useEffect(() => { pmain.current?.scrollTo?.(0, 0); setShowSrc(false); setEditMd(false); setEditMeta(false); setConfirmDelPaper(false); setLinksOpen(false); setDrawer(null); setSel(null); setQbox(null); setPop(null); }, [paperId]);
  useEffect(() => { setPop(null); setEditMd(false); setDrawer(null); }, [r?.id, showSrc]);

  // 画 Markdown：长精读分块上屏（第一块立刻画，其余随后补上）。之后：任务框可勾、论断类条目后面加核对小方块、
  // 空栏目提示、问过的句子标红。只勾小方块不重画整篇（下面另一个 effect 只改按下状态）。
  const shownId = r?.id ?? null;
  const readingMd = r?.md ?? '';
  const lastDrawn = useRef<string | null>(null);
  const checkedRef = useRef<number[]>([]);
  checkedRef.current = r?.checked ?? [];
  const myQuestions = useMemo(() => model.questions.filter(x => x.reading === shownId), [model.questions, shownId]);
  const myAnns = useMemo(() => annotationsOf(readingMd), [readingMd]);
  const toc = useMemo(() => extractToc(readingMd), [readingMd]);
  const scaffolds = useMemo(() => extractGlossaryAndHyps(readingMd), [readingMd]);
  const currentStatus = paperStatus(model, p);
  const setPaperStatus = (next: PaperStatus) => {
    commit(m => {
      const target = paperOf(m, p.id);
      if (target) target.status = next;
    });
    toast(`阅读状态已设为「${PAPER_STATUS_LIST.find(x => x[0] === next)?.[1] ?? next}」`);
  };
  const [waiting, setWaiting] = useState(false);
  const showReport = async (button: HTMLButtonElement) => {
    setWaiting(true);
    const saved = await savedModel();
    setWaiting(false);
    if (saved && button.isConnected && saved.root === model.root) triggerCeremony(readingReport(saved));
  };
  useLayoutEffect(() => {
    const box = mdRef.current;
    if (!box || !shownId) return undefined;
    const id = shownId;
    // 同一篇重画（勾了任务框、记了一笔）就一次画完，免得内容变短、滚动位置跳
    const shown = stripAnnIds(readingMd);
    const chunks = lastDrawn.current === id ? [markdownChunks(shown).join('')] : markdownChunks(shown);
    lastDrawn.current = id;
    box.innerHTML = '';
    const hasTasks = taskItems(shown).length > 0;
    const walk = claimWalker();
    let task = 0;
    const append = (part: string) => {
      const tpl = document.createElement('template');
      tpl.innerHTML = part;
      const els = Array.from(tpl.content.children);
      box.append(tpl.content);
      for (const el of els) {
        el.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach(c => {
          const i = task++;
          c.disabled = false;
          c.onchange = () => { const on = c.checked; commit(m => { const x = m.readings.find(y => y.id === id); if (x) x.md = toggleTask(x.md, i, on); }); };
        });
        if (hasTasks) continue;
        for (const item of walk(el)) {
          if (!item.claim) continue;
          const i = item.index;
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'chk'; b.textContent = '✓'; b.dataset.claim = String(i);
          b.setAttribute('aria-pressed', String(checkedRef.current.includes(i))); b.setAttribute('aria-label', '核对过了');
          b.onclick = () => commit(m => {
            const x = m.readings.find(y => y.id === id);
            if (!x) return;
            x.checked = x.checked.includes(i) ? x.checked.filter(k => k !== i) : [...x.checked, i].sort((a, c) => a - c);
          });
          (item.el.tagName === 'TR' ? item.el.lastElementChild ?? item.el : item.el).appendChild(b);
        }
      }
    };
    const finish = () => {
      box.querySelectorAll('h2').forEach(h => {
        const n = h.nextElementSibling;
        if (!n || n.tagName === 'H2') h.insertAdjacentHTML('afterend', '<p class="empty">还没写，点「再读一次」或回原文补上</p>');
      });
      box.querySelectorAll('h2, h3').forEach((h, idx) => { h.id = `sec-${idx}`; });
      markQuestions(box, myQuestions);
      markAnnotations(box, myAnns);
      const pend = takeFlash();
      if (pend) flashId.current = `n:${pend}`;
      if (flashId.current) { flashEl(markOf(box, flashId.current)); flashId.current = null; }
    };
    append(chunks[0]!);
    if (chunks.length === 1) { finish(); return undefined; }
    let next = 1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = () => {
      append(chunks[next++]!);
      if (next < chunks.length) timer = setTimeout(step, 0); else finish();
    };
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
  }, [shownId, readingMd, myQuestions, myAnns, commit, showSrc, editMd]);

  // 勾核对小方块：只改按钮的按下状态，不重画
  useLayoutEffect(() => {
    const box = mdRef.current;
    if (!box) return;
    const done = new Set(r?.checked ?? []);
    box.querySelectorAll<HTMLElement>('button.chk').forEach(b => b.setAttribute('aria-pressed', String(done.has(Number(b.dataset.claim)))));
  }, [r?.checked]);

  // 选中文字 → 「提问 / 记一笔」
  useEffect(() => {
    const onUp = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.('.selpop, .qbox, .prail, .mpop')) return;
      setTimeout(() => {
        const s = window.getSelection();
        const box = mdRef.current, root = sheet.current;
        if (!box || !root || !s || s.isCollapsed || !s.rangeCount || !s.anchorNode || !s.focusNode) { setSel(null); return; }
        if (!box.contains(s.anchorNode) || !box.contains(s.focusNode)) { setSel(null); return; }
        const txt = s.toString().replace(/✓/g, '').replace(/PDF p\.\d+/g, '').replace(/\s+/g, ' ').trim();
        if (txt.length < 2) { setSel(null); return; }
        const rr = s.getRangeAt(0).getBoundingClientRect(), m = root.getBoundingClientRect();
        const n0 = s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : (s.anchorNode as HTMLElement);
        const blk = n0?.closest('p,li,tr,blockquote,h2,h3');
        const pg = blk?.querySelector<HTMLElement>('[data-pg]');
        setSel({ quote: txt.slice(0, 400), page: pg ? Number(pg.dataset.pg) : null, x: rr.left + rr.width / 2 - m.left, top: rr.top - m.top, bottom: rr.bottom - m.top, width: m.width });
      }, 0);
    };
    document.addEventListener('mouseup', onUp);
    return () => document.removeEventListener('mouseup', onUp);
  }, []);

  // 选中文字后：Q 提问、N 记一笔
  useEffect(() => {
    if (!sel || qbox) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input, textarea')) return;
      const k = e.key.toLowerCase();
      if (k !== 'q' && k !== 'n') return;
      e.preventDefault();
      setQtext(''); setQbox({ kind: k === 'q' ? 'q' : 'n', ctx: sel });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, qbox]);
  useEffect(() => { if (!sel) setPopForced(false); }, [sel]);

  // Esc：先关小框，再关详情
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('#gh2 .modal-bg')) return;
      if (qbox || sel) { setQbox(null); setSel(null); return; }
      const t = e.target as HTMLElement;
      if (t.closest?.('input, textarea')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [qbox, sel, onClose]);

  const saveQbox = () => {
    if (!qbox || !r) return;
    const v = qtext.trim();
    if (!v) { toast(qbox.kind === 'q' ? '先写下你想问什么' : '先写点什么'); return; }
    const { ctx } = qbox;
    if (qbox.kind === 'q') {
      const id = `q${Date.now().toString(36)}`;
      commit(m => { m.questions.push({ id, paper: p.id, reading: r.id, page: ctx.page, quote: ctx.quote, text: v, status: 'todo', answer: '', date: localDay() }); });
      setAskSel(s => new Set(s).add(id));
      toast(`存好了。左边「问题」里已有 ${model.questions.filter(q => q.status === 'todo').length + 1} 个待问，攒够了一起打包`);
    } else {
      const nid = newAnnId();
      commit(m => {
        const x = m.readings.find(y => y.id === r.id);
        if (x) x.md = addAnnotation(x.md, { id: nid, date: m.today, page: ctx.page, quote: ctx.quote, text: v });
      });
      toast(`记下了，原文标成了黄色。存在 ${r.id}.md 的「我的笔记」里`);
    }
    setQbox(null); setSel(null); setQtext('');
    window.getSelection()?.removeAllRanges();
  };

  const toggleTree = (id: string) => {
    const on = p.trees.includes(id);
    if (on && p.trees.length === 1) { toast('至少要挂在一棵树上'); return; }
    commit(m => {
      const x = paperOf(m, p.id)!;
      x.trees = on ? x.trees.filter(t => t !== id) : [...x.trees, id];
      if (on) delete m.boards[id]?.nodes[p.id];
      else if (m.boards[id] && !m.boards[id]!.nodes[p.id]) m.boards[id]!.nodes[p.id] = [360, 200];
    });
    toast(on ? '从这棵树上取下来了' : '挂上去了，这棵树的白板里也会出现它');
  };
  const newReading = () => {
    const round = rs.length + 1;
    let id = '';
    const template = newReadingTemplate(round);
    commit(m => {
      id = uniqueId(m, '精读', `${p.short}-第${round}次-我`);
      m.readings.push({ id, paper: p.id, round, by: '我', date: m.today, links: [], checked: [], md: template });
    });
    onReading(id);
    setShowSrc(false);
    setMdDraft(template);
    setEditMd(true);
    toast(`新建了 ${id}.md，可以直接写了`);
  };
  const saveMd = () => {
    if (!r) return;
    commit(m => {
      const target = m.readings.find(x => x.id === r.id);
      if (target) target.md = mdDraft;
    });
    setEditMd(false);
    toast('正文存好了');
  };
  const deletePaper = () => {
    commit(m => {
      m.papers = m.papers.filter(x => x.id !== p.id);
      m.readings = m.readings.filter(x => x.paper !== p.id);
      for (const b of Object.values(m.boards)) delete b.nodes[p.id];
    });
    toast('已删除（旧文件在历史备份里，Ctrl+Z 可以撤回）');
    onClose();
  };
  const openLinked = (id: string) => {
    if (ix.paper.has(id)) { openPaper(id, null); return; }
    const note = model.notes.find(n => n.id === id);
    if (note?.trees[0]) { go({ name: 'board', tree: note.trees[0] }); return; }
    const rd = model.readings.find(x => x.id === id);
    if (rd) openPaper(rd.paper, rd.id);
  };

  // 右边栏：批注 / 问题 的改、删、转成问题
  const goMark = (key: string, reading: string | null) => {
    if (reading && reading !== r?.id) { flashId.current = key; onReading(reading); return; }
    if (showSrc) { flashId.current = key; setShowSrc(false); return; }
    flashEl(markOf(mdRef.current, key));
  };
  const saveEdit = () => {
    if (!editing) return;
    const v = editing.text.trim();
    if (!v) { toast('不能是空的。不要这一条就点「删」'); return; }
    if (editing.kind === 'n') commit(m => { const x = m.readings.find(y => y.id === editing.reading); if (x) x.md = editAnnotation(x.md, editing.id, v); });
    else commit(m => { const q = m.questions.find(y => y.id === editing.id); if (q) q.text = v; });
    setEditing(null);
    toast('改好了');
  };
  const delAnn = (reading: string, id: string) => {
    commit(m => { const x = m.readings.find(y => y.id === reading); if (x) x.md = removeAnnotation(x.md, id); });
    toast('删掉了这条笔记，Ctrl Z 可以撤销');
  };
  const annToQuestion = (reading: string, a: { id: string; page: number | null; quote: string; text: string }) => {
    const qid = `q${Date.now().toString(36)}`;
    commit(m => {
      const x = m.readings.find(y => y.id === reading);
      if (x) x.md = removeAnnotation(x.md, a.id);
      m.questions.push({ id: qid, paper: p.id, reading, page: a.page, quote: a.quote, text: a.text, status: 'todo', answer: '', date: localDay() });
    });
    setAskSel(s => new Set(s).add(qid));
    toast('转成问题了，在「问题」里等着打包。Ctrl Z 可以撤销');
  };
  const delQuestion = (id: string) => {
    commit(m => { m.questions = m.questions.filter(q => q.id !== id); });
    setAskSel(s => { const n = new Set(s); n.delete(id); return n; });
    toast('删掉了这个问题，Ctrl Z 可以撤销');
  };
  const flashRail = (sel: string) => flashEl(railRef.current?.querySelector(sel));
  // 高亮小卡片：问题从 model 里取，笔记从这次精读的 .md 里取；不在了就不显示
  const closePop = useCallback(() => setPop(null), []);
  let popTarget: MarkPopTarget | null = null;
  if (pop?.kind === 'q') { const q = model.questions.find(x => x.id === pop.id); if (q) popTarget = { kind: 'q', q, x: pop.x, y: pop.y }; }
  else if (pop?.kind === 'n') { const ann = myAnns.find(a => a.id === pop.id); if (ann) popTarget = { kind: 'n', ann, x: pop.x, y: pop.y }; }
  // 追问：同一句原文、同一篇，再记一条问题，follow 指向原来那条
  const followUp = (q: V2Question, text: string) => {
    const id = `q${Date.now().toString(36)}`;
    commit(m => { m.questions.push({ id, paper: q.paper, reading: q.reading, page: q.page, quote: q.quote, text, status: 'todo', answer: '', date: localDay(), follow: q.id }); });
    setAskSel(s => new Set(s).add(id));
    setPop(null);
    toast('存成追问了，在「问题」里和原来那条挨着');
  };
  const allAnns = rs.flatMap(x => readingAnns(x).map(a => ({ ...a, reading: x })));
  const editBox = (
    <div className="redit">
      <textarea autoFocus aria-label="改这一条" value={editing?.text ?? ''} onChange={e => { const v = e.currentTarget.value; setEditing(s => (s ? { ...s, text: v } : s)); }}
        onKeyDown={e => { if (isSaveKey(e)) { e.preventDefault(); saveEdit(); } if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); } }} />
      <div className="row"><span className="sp" /><button type="button" className="btn" onClick={() => setEditing(null)}>取消</button><button type="button" className="btn pri" onClick={saveEdit}>存</button></div>
    </div>
  );

  const outs = ix.linksBy.get(p.id) ?? [];
  const myQs = model.questions.filter(q => q.paper === p.id);
  const rel = suggest(model, p);

  return (
    <article ref={sheet} className={`sheet${page ? ' page' : ''}${pdfPage !== null ? ' withpdf' : ''}${railOpen ? '' : ' rail-hidden'}`} role="dialog" aria-modal="true" aria-label="论文"
      onContextMenu={e => { if (sel && !qbox) { e.preventDefault(); setPopForced(true); } }}
      onClick={e => {
        const t = e.target as HTMLElement;
        const pg = t.closest<HTMLElement>('[data-pg]');
        if (pg) { if (p.pdf) setPdfPage(Number(pg.dataset.pg)); else toast('这篇还没挂 PDF，在论文的 .md 里填上 pdf: 就行'); return; }
        const qm = t.closest<HTMLElement>('mark[data-qid]');
        if (qm) { const q = model.questions.find(x => x.id === qm.dataset.qid); if (q) { setPop({ kind: 'q', id: q.id, x: e.clientX, y: e.clientY }); flashRail(`[data-qid="${CSS.escape(q.id)}"]`); } return; }
        const an = t.closest<HTMLElement>('mark[data-nid]');
        const nid = an?.dataset.nid;
        if (nid) { if (myAnns.some(a => a.id === nid)) setPop({ kind: 'n', id: nid, x: e.clientX, y: e.clientY }); flashRail(`[data-nid="${CSS.escape(nid)}"]`); }
      }}>
      <div className="pmain" ref={pmain}>
        <div className="ptop">
          <span className="tchip"><i style={{ background: '#2BE08A' }} />论文</span><span className="pmeta" style={{ margin: 0 }}>{p.id}.md</span><span className="sp" />
          {p.pdf ? <>
            <button type="button" className="btn" aria-pressed={pdfPage !== null} onClick={() => setPdfPage(v => (v === null ? 1 : null))}>在温室里看 PDF</button>
            <button type="button" className="btn" onClick={() => void source.greenhouseV2OpenPdf(p.id).then(ok => toast(ok ? '用 WPS（系统默认的 PDF 程序）打开了' : '在论文目录里没找到这份 PDF')).catch(err => toast(`打不开：${err instanceof Error ? err.message : String(err)}`))}>用 WPS 打开</button>
          </> : null}
          <button type="button" className="btn" onClick={() => setEditMeta(true)}>编辑信息</button>
          <button type="button" className="btn" aria-pressed={!railOpen} onClick={() => setRailOpen(v => !v)}>{railOpen ? '收起右栏' : '展开右栏'}</button>
          <button type="button" className="btn" aria-label="关闭" onClick={onClose}>关闭</button>
        </div>
        <h1 className="pt">{p.title}</h1>
        <p className="pen">{p.en}</p>
        <div className="pmeta">{[p.year, p.venue].filter(Boolean).join(' · ') || '作者、年份还没填'}{p.pdf ? ` · ${p.pdf}` : ''}</div>
        <div className="trees" aria-label="所属的树">
          {model.trees.map(t => <button key={t.id} type="button" className="chip" aria-pressed={p.trees.includes(t.id)} onClick={() => toggleTree(t.id)}><i style={{ background: t.color }} />{t.name}</button>)}
        </div>
        <div className="pstatus">
          <span className="note" style={{ margin: 0 }}>状态：</span>
          <span className="seg2" role="group" aria-label="阅读状态">
            {PAPER_STATUS_LIST.map(([st, label]) => (
              <button key={st} type="button" aria-pressed={currentStatus === st} onClick={() => setPaperStatus(st)}>{label}</button>
            ))}
          </span>
          <button type="button" className="btn" aria-disabled={waiting} onClick={e => {
            if (!waiting) void showReport(e.currentTarget);
          }}>{waiting ? '正在保存…' : '今日结算'}</button>
        </div>
        <div className="tabs" role="tablist">
          {rs.map(x => <button key={x.id} type="button" className="tab" role="tab" aria-selected={x.id === r?.id} onClick={() => { onReading(x.id); setShowSrc(false); }}>第 {x.round} 次精读<small>{x.by} · {x.date.slice(5)}</small></button>)}
          <button type="button" className="tab" onClick={newReading}>＋ 再读一次<small>新建一个 .md</small></button>
        </div>
        {r ? <>
          <div className="rhead">
            <span>{r.id}.md</span>
            {pr?.all ? <span>· 已核对 {pr.done}/{pr.all}</span> : null}
            <span className="sp" />
            {!editMd && !showSrc && toc.length >= 2 ? (
              <button type="button" className="btn" aria-pressed={drawer === 'toc'} onClick={() => setDrawer(d => (d === 'toc' ? null : 'toc'))}>目录</button>
            ) : null}
            {!editMd && !showSrc && (scaffolds.terms.length + scaffolds.hyps.length > 0) ? (
              <button type="button" className="btn" aria-pressed={drawer === 'scaffold'} onClick={() => setDrawer(d => (d === 'scaffold' ? null : 'scaffold'))}>术语与假设</button>
            ) : null}
            <button type="button" className="btn" aria-pressed={editMd} onClick={() => { if (editMd) setEditMd(false); else { setMdDraft(r.md); setShowSrc(false); setEditMd(true); } }}>{editMd ? '取消编辑' : '编辑正文'}</button>
            {editMd ? null : <button type="button" className="btn" aria-pressed={showSrc} onClick={() => setShowSrc(v => !v)}>{showSrc ? '看排版' : '看源文件'}</button>}
          </div>
          {!editMd && !showSrc && drawer ? (
            <nav className="toc-drawer gl" aria-label="阅读目录与速查">
              {drawer === 'toc' ? (
                <div className="toc-list">
                  {toc.map(h => (
                    <button
                      key={h.id}
                      type="button"
                      className={h.level === 3 ? 'toc-h3' : 'toc-h2'}
                      onClick={() => {
                        const target = mdRef.current?.querySelector(`#${CSS.escape(h.id)}`);
                        target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
                      }}
                    >
                      {h.text}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="scaffold-box">
                  {scaffolds.hyps.length ? (
                    <div><b>假设与研究问题</b><ul>{scaffolds.hyps.map(x => <li key={x}>{x}</li>)}</ul></div>
                  ) : null}
                  {scaffolds.terms.length ? (
                    <div><b>术语速查</b><ul>{scaffolds.terms.map(x => <li key={x}>{x}</li>)}</ul></div>
                  ) : null}
                </div>
              )}
            </nav>
          ) : null}
          {editMd ? (
            <div className="md-ed" onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveMd(); } }}>
              <textarea className="ped" aria-label="编辑精读正文" spellCheck={false} value={mdDraft} onChange={e => setMdDraft(e.currentTarget.value)} />
              <div className="row" style={{ marginTop: 8 }}>
                <span className="note" style={{ margin: 0 }}>直接改这篇精读 Markdown，Ctrl+S 保存回本地文件。</span>
                <span className="sp" />
                <button type="button" className="btn" onClick={() => setEditMd(false)}>取消</button>
                <button type="button" className="btn pri" onClick={saveMd}>保存（Ctrl+S）</button>
              </div>
            </div>
          ) : showSrc ? <div className="src" title="文件开头的 frontmatter（哪篇论文、第几次、连线、核对）由温室自己写，这里只显示正文">{r.md}</div> : <>
            <div className="md" ref={mdRef} />
            <p className="note">每条后面的小方块是「我回原文核对过了」。蓝色页码点了会在 PDF 里跳到那一页。选中任意一句话，可以对它提问或记一笔。</p>
          </>}
        </> : <p className="note" style={{ marginTop: 16 }}>这篇还没精读。把 AI 整理的精读 .md 拖进收件箱，或者点「再读一次」自己写。</p>}
      </div>
      {pdfPage !== null ? <PdfViewer paperId={p.id} page={pdfPage} onPage={setPdfPage} onClose={() => setPdfPage(null)} /> : null}
      {railOpen ? <aside className="prail" ref={railRef}>
        <div><h6>我的笔记 · {allAnns.length}</h6>
          {allAnns.map(a => (
            <div key={`${a.reading.id}/${a.id}`} className="ritem" data-nid={a.id}>
              {editing?.kind === 'n' && editing.id === a.id ? editBox : <>
                <button type="button" className="lnk" title="点一下，原文那句会闪一下" onClick={() => goMark(`n:${a.id}`, a.reading.id)}>
                  <b>{a.text}</b><small><span className="qst note">笔记</span>{a.reading.id !== r?.id ? `第 ${a.reading.round} 次精读 · ` : ''}引：{a.quote.length > 22 ? `${a.quote.slice(0, 22)}…` : a.quote}</small>
                </button>
                <div className="racts">
                  <button type="button" onClick={() => setEditing({ kind: 'n', id: a.id, reading: a.reading.id, text: a.text })}>改</button>
                  <button type="button" onClick={() => delAnn(a.reading.id, a.id)}>删</button>
                  <button type="button" onClick={() => annToQuestion(a.reading.id, a)}>转成问题</button>
                </div>
              </>}
            </div>
          ))}
          {allAnns.length ? null : <p className="note">读的时候选中一句话，点「记一笔」。原文会标成黄色。</p>}
        </div>
        <div><h6>我的问题 · {myQs.length}</h6>
          {myQs.map(q => (
            <div key={q.id} className="ritem" data-qid={q.id}>
              {editing?.kind === 'q' && editing.id === q.id ? editBox : <>
                <button type="button" className="lnk" onClick={() => goMark(`q:${q.id}`, q.reading || null)}>
                  <b>{q.text}</b><small><span className={`qst ${q.status}`}>{q.status === 'todo' ? '待问' : '已答'}</span>引：{q.quote.length > 22 ? `${q.quote.slice(0, 22)}…` : q.quote}</small>
                  {q.status === 'done' ? <small className="qans">{q.answer}</small> : null}
                </button>
                <div className="racts">
                  <button type="button" onClick={() => setEditing({ kind: 'q', id: q.id, reading: q.reading, text: q.text })}>改</button>
                  <button type="button" onClick={() => delQuestion(q.id)}>删</button>
                </div>
              </>}
            </div>
          ))}
          {myQs.length ? null : <p className="note">读的时候选中一句话，点「提问」。</p>}
          {myQs.some(q => q.status === 'todo') ? <button type="button" className="btn" style={{ width: '100%' }} onClick={() => go({ name: 'ask' })}>去打包给 AI</button> : null}
        </div>
        <div><h6>连线 · {outs.length} 条</h6>
          {(linksOpen || outs.length <= 5 ? outs : outs.slice(0, 5)).map(l => { const o = l.a === p.id ? l.b : l.a; return (
            <button key={`${l.a}-${l.b}-${l.why}`} type="button" className="lnk" onClick={() => openLinked(o)}><b>{ix.label(o)}</b><span style={{ background: whyColor(l.why) }}>{l.why}</span><small>{l.a === p.id ? '我连出去的' : '连到我的'}</small></button>
          ); })}
          {outs.length > 5 ? (
            <button type="button" className="btn" style={{ width: '100%', marginTop: 6 }} onClick={() => setLinksOpen(o => !o)}>
              {linksOpen ? '收起连线' : `展开全部 ${outs.length} 条连线`}
            </button>
          ) : null}
          {outs.length ? null : <p className="note">还没有连线。到白板上从这张拉一条线。</p>}
        </div>
        <div><h6>可能相关（软件猜的，点了才算连上）</h6>
          {rel.map(([o, why]) => (
            <button key={o} type="button" className="lnk" onClick={() => { commit(m => { addLink(m, p.id, o, '同一理论'); }); toast('连上了。原因先写「同一理论」，Ctrl Z 可以撤销'); }}><b>{ix.label(o)}</b><small>{why} · 点一下连上</small></button>
          ))}
          {rel.length ? null : <p className="note">没有更多了</p>}
        </div>
        <div className="acts"><h6>文件</h6>
          <button type="button" className="btn" onClick={() => void source.greenhouseV2OpenInObsidian(r?.id ?? p.id).then(ok => { if (!ok) toast('这里打不开 Obsidian'); }).catch(err => toast(`打不开：${err instanceof Error ? err.message : String(err)}`))}>在 Obsidian 里打开</button>
          <button type="button" className="btn" onClick={() => void source.greenhouseV2ExportXmind(p.id, p.title).then(res => { if (res) toast(`导出好了：${res.path}`); }).catch(err => toast(`没导出：${err instanceof Error ? err.message : String(err)}`))}>导出这篇为 XMind</button>
          {confirmDelPaper ? (
            <div className="qconfirm" style={{ marginTop: 4 }} role="group" aria-label={`确认删除${v.item}`}>
              <button type="button" className="btn pri" onClick={deletePaper}>确认删除</button>
              <button type="button" className="btn" onClick={() => setConfirmDelPaper(false)}>取消</button>
            </div>
          ) : (
            <button type="button" className="btn" onClick={() => setConfirmDelPaper(true)}>删除这篇{v.item}</button>
          )}
        </div>
      </aside> : null}
      {sel && !qbox && (ui.popup || popForced) ? (
        <div className="selpop panel" style={{ left: sel.x, top: sel.top - 8 }} onMouseDown={e => e.preventDefault()}>
          <button type="button" className="btn pri" onClick={() => { setQtext(''); setQbox({ kind: 'q', ctx: sel }); }}>提问</button>
          <button type="button" className="btn" onClick={() => { setQtext(''); setQbox({ kind: 'n', ctx: sel }); }}>记一笔</button>
        </div>
      ) : null}
      {qbox ? (
        <div className="qbox panel" style={{ left: Math.max(8, Math.min(qbox.ctx.x - 165, qbox.ctx.width - 340)), top: Math.min(qbox.ctx.bottom + 10, (sheet.current?.clientHeight ?? 800) - 230) }}>
          <blockquote>{qbox.ctx.quote}</blockquote>
          <textarea autoFocus value={qtext} onChange={e => setQtext(e.currentTarget.value)}
            aria-label={qbox.kind === 'q' ? '你的问题' : '你的笔记'} placeholder={qbox.kind === 'q' ? '想问什么？比如：这个变量是怎么测的？' : '写下你的看法、疑点或者联想'}
            onKeyDown={e => { if (isSaveKey(e)) { e.preventDefault(); saveQbox(); } }} />
          <div className="row"><small>{qbox.kind === 'q' ? '存进「问题」，攒几条一起问' : '原文标黄，记进右边「我的笔记」'}{qbox.ctx.page ? ` · p.${qbox.ctx.page}` : ''} · {saveKeyName()} 存</small>
            <button type="button" className="btn" onClick={() => { setQbox(null); setSel(null); }}>取消</button>
            <button type="button" className="btn pri" onClick={saveQbox}>{qbox.kind === 'q' ? '存成问题' : '记下'}</button></div>
        </div>
      ) : null}
      {popTarget ? (
        <MarkPopover
          target={popTarget}
          toast={toast}
          onClose={closePop}
          onFollow={followUp}
          onEdit={(q, nextText) => {
            commit(m => { const x = m.questions.find(y => y.id === q.id); if (x) x.text = nextText; });
            toast('改好了这个问题');
          }}
          onDelete={q => { delQuestion(q.id); setPop(null); }}
          onOpenAsk={q => { setPop(null); focusQuestion(q.id); go({ name: 'ask' }); }}
        />
      ) : null}
      {editMeta ? <PaperEditModal paper={p} onClose={() => setEditMeta(false)} /> : null}
    </article>
  );
}
