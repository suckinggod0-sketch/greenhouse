import { localDay } from './readingReport';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { md, packPapers, packText, parseAnswers, readingOf, readingsOf, renderMarkdown, type Model, type V2Question } from './model';
import { flashEl } from './annotations';
import { takeQuestionFocus, useStore } from './store';
import { getUi, isSaveKey, PACK_SCOPES, scopeQuestions, useUi, type PackScope } from './ui';
import { Bar } from './V2App';

const LAST_PACK_KEY = 'gh2-last-pack';

export function readLastPack(root: string): string[] {
  try {
    const raw = localStorage.getItem(LAST_PACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { root?: unknown; ids?: unknown };
    if (parsed.root !== root || !Array.isArray(parsed.ids)) return [];
    return parsed.ids.filter((x): x is string => typeof x === 'string');
  } catch {
    return [];
  }
}

export function writeLastPack(root: string, ids: string[]): void {
  try {
    if (!ids.length) localStorage.removeItem(LAST_PACK_KEY);
    else localStorage.setItem(LAST_PACK_KEY, JSON.stringify({ root, ids, at: Date.now() }));
  } catch { /* ignore */ }
}

const snippet = (text: string, limit: number) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
};

export function Modal({ children, onClose }: { children: ReactNode; onClose(): void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="modal-bg" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal panel" role="dialog" aria-modal="true">{children}</div>
    </div>
  );
}

async function copy(text: string, area: HTMLTextAreaElement | null): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    if (!area) return false;
    area.focus(); area.select();
    try { return document.execCommand('copy'); } catch { return false; }
  }
}

// 打包成功（存成文件或复制）以后，问题页的勾选清空，下一次从头勾。弹窗自己记着这次的 ids，不受影响
function PackModal({ ids, onClose, onPacked }: { ids: string[]; onClose(): void; onPacked(): void }) {
  const { model, toast, source } = useStore();
  const [withNotes, setWithNotes] = useState(true);
  const [allRounds, setAllRounds] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const howTo = useUi().askPrompt;
  const hasMultiRound = useMemo(() => {
    const pids = new Set(ids.map(id => model.questions.find(q => q.id === id)?.paper).filter((x): x is string => Boolean(x)));
    return [...pids].some(pid => readingsOf(model, pid).length > 1);
  }, [model, ids]);
  const text = useMemo(
    () => packText(model, ids, { withNotes, howTo, allRounds, includeFollowUp: true }),
    [model, ids, withNotes, howTo, allRounds]
  );
  const papers = packPapers(model, ids);
  const [saved, setSaved] = useState<{ path: string; file: string; name: string }[]>([]);
  const last = saved.at(-1);
  const reveal = (file: { path: string; file: string }) => {
    void source.greenhouseV2ShowInFolder(file.file)
      .then(ok => { if (!ok) toast(`没打开文件夹，文件在 ${file.path}`); })
      .catch(() => toast(`没打开文件夹，文件在 ${file.path}`));
  };
  const save = () => {
    void source.greenhouseV2SavePack(text, papers.map(p => ({ name: p.tag, count: p.count })))
      .then(res => {
        const file = { path: res.path || res.file, file: res.file, name: res.name || res.file.split('/').pop() || res.file };
        setSaved(list => [...list, file]);
        onPacked();
        toast(`存好了：${file.name}`, { label: '打开所在文件夹', run: () => reveal(file) });
      })
      .catch(err => toast(`没存上：${err instanceof Error ? err.message : String(err)}`));
  };
  return (
    <Modal onClose={onClose}>
      <h2>打包好了：{papers.filter(p => p.id).length > 1 ? `${papers.filter(p => p.id).length} 篇论文、` : ''}{ids.length} 个问题</h2>
      <p className="note pack-papers" style={{ margin: 0 }}>{papers.map(p => `${p.tag || p.name} ${p.count} 条`).join(' · ')}</p>
      <p className="note" style={{ margin: 0 }}>点「复制」，粘到 DeepSeek、Gemini 或豆包的对话框里发送。等它答完，把整段回答复制回来，点「粘贴 AI 的回答」。</p>
      <label><input type="checkbox" checked={withNotes} onChange={e => setWithNotes(e.currentTarget.checked)} />附上这几篇的精读笔记（AI 能看到上下文，答得更准）</label>
      {withNotes && hasMultiRound ? (
        <label style={{ paddingLeft: 18 }}>
          <input type="checkbox" checked={allRounds} onChange={e => setAllRounds(e.currentTarget.checked)} />
          附上全部轮次精读（不勾则只附提问所在那一次，省字数）
        </label>
      ) : null}
      <textarea ref={area} readOnly value={text} aria-label="打包好的文字" />
      {last ? (
        <div className="row saved-at">
          <span className="note" style={{ margin: 0, userSelect: 'text', wordBreak: 'break-all' }}>存在了：{last.path}</span><span className="sp" />
          <button type="button" className="btn" onClick={() => reveal(last)}>打开所在文件夹</button>
        </div>
      ) : null}
      <div className="row">
        <span className="note" style={{ margin: 0 }}>共 {text.length} 字{text.length > 30000 ? '（偏长，可取消附精读或分批打包）' : ''}</span><span className="sp" />
        <button type="button" className="btn" onClick={onClose}>关闭</button>
        <button type="button" className="btn" onClick={save}>{last ? '再存一份' : '存成 .md 文件'}</button>
        <button type="button" className="btn pri" onClick={() => void copy(text, area.current).then(ok => { if (ok) onPacked(); toast(ok ? '复制好了，去 AI 对话框粘贴发送' : '已全选，按 Ctrl+C 复制'); })}>复制</button>
      </div>
    </Modal>
  );
}

function PasteModal({
  ids,
  fromLastPack,
  fallbackIds,
  onDone,
  onClose
}: {
  ids: string[];
  fromLastPack: boolean;
  fallbackIds: string[];
  onDone(filled: Record<number, string>, targetIds: string[]): void;
  onClose(): void;
}) {
  const { model, toast } = useStore();
  const [text, setText] = useState('');
  const [useAll, setUseAll] = useState(false);
  const activeIds = useAll ? fallbackIds : ids;
  const parsed = useMemo(() => parseAnswers(text, activeIds.length), [text, activeIds.length]);
  const found = Object.keys(parsed).length;
  const fill = () => {
    if (!found) { toast('没认出回答编号。试试让 AI 用「答 1：」「1.」「A1:」开头'); return; }
    onDone(parsed, activeIds);
  };
  return (
    <Modal onClose={onClose}>
      <h2>把 AI 的回答粘到这里</h2>
      {!fromLastPack ? (
        <p className="note" style={{ margin: 0 }}>没找到上次打包记录，当前按「全部待问」顺序对应，请先核对下方预览再填回。</p>
      ) : null}
      {fromLastPack && fallbackIds.length > ids.length ? (
        <div className="row" style={{ gap: 6 }}>
          <span className="note" style={{ margin: 0 }}>{useAll ? `当前按全部待问（${fallbackIds.length} 条）对应` : `当前对应上次打包的 ${ids.length} 条问题`}</span>
          <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => setUseAll(v => !v)}>
            {useAll ? `切回上次打包（${ids.length} 条）` : `切换到全部待问（${fallbackIds.length} 条）`}
          </button>
        </div>
      ) : null}
      <div className="qmap" aria-label="回答对应预览">{activeIds.map((id, i) => {
        const q = model.questions.find(x => x.id === id);
        const t = q?.text ?? '';
        const ans = parsed[i + 1];
        return (
          <div key={id} className="qmap-item">
            <div><b>问 {i + 1}</b><span>{t.length > 40 ? `${t.slice(0, 40)}…` : t}</span></div>
            {text.trim() ? (
              ans
                ? <small className="qprev ok">✓ 答 {i + 1}：{snippet(ans, 72)}</small>
                : <small className="qprev miss">未识别到对应回答</small>
            ) : null}
          </div>
        );
      })}</div>
      <textarea autoFocus aria-label="AI 的回答" placeholder={'答 1：……\n答 2：……'} value={text} onChange={e => setText(e.currentTarget.value)} />
      <div className="row">
        <span className="note" style={{ margin: 0 }}>{found ? `认出了 ${found} 条回答，共 ${activeIds.length} 个问题` : '支持「答 1」「1.」「A1」「**答 1**」等编号格式，粘贴后可在上方预览对照'}</span><span className="sp" />
        <button type="button" className="btn" onClick={onClose}>取消</button>
        <button type="button" className="btn pri" onClick={fill}>填回去</button>
      </div>
    </Modal>
  );
}

function QItem({ m, q }: { m: Model; q: V2Question }) {
  const { askSel, setAskSel, commit, toast } = useStore();
  const r = readingOf(m, q.reading);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(q.text);
  const [confirmDel, setConfirmDel] = useState(false);
  const [reaskConfirm, setReaskConfirm] = useState(false);

  const saveEdit = () => {
    const nextText = draft.trim();
    if (!nextText) { toast('问题内容不能为空'); return; }
    commit(mm => {
      const x = mm.questions.find(y => y.id === q.id);
      if (x) x.text = nextText;
    });
    setEditing(false);
    toast('改好了问题');
  };

  const remove = () => {
    commit(mm => {
      mm.questions = mm.questions.filter(y => y.id !== q.id);
    });
    setAskSel(s => { const n = new Set(s); n.delete(q.id); return n; });
    setConfirmDel(false);
    toast('删掉了这个问题（Ctrl+Z 可以撤回）');
  };

  const makeFollowUp = () => {
    const newId = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    commit(mm => {
      mm.questions.push({
        id: newId,
        paper: q.paper,
        reading: q.reading,
        page: q.page,
        quote: q.quote,
        text: q.text,
        answer: '',
        status: 'todo',
        date: localDay(),
        follow: q.id
      });
    });
    setAskSel(s => new Set(s).add(newId));
    setReaskConfirm(false);
    toast('已新建追问并保留旧回答（打包时会自动附上上一轮问答）');
  };

  const clearAndReask = () => {
    commit(mm => { const x = mm.questions.find(y => y.id === q.id); if (x) { x.status = 'todo'; x.answer = ''; } });
    setAskSel(s => new Set(s).add(q.id));
    setReaskConfirm(false);
    toast('已放回「待问」（Ctrl+Z 可恢复旧回答）');
  };

  return (
    <div className={q.follow ? 'qi follow' : 'qi'} data-qid={q.id}>
      {q.status === 'todo'
        ? <input type="checkbox" checked={askSel.has(q.id)} aria-label="打包这一条" onChange={e => { const on = e.currentTarget.checked; setAskSel(s => { const n = new Set(s); if (on) n.add(q.id); else n.delete(q.id); return n; }); }} />
        : <span className="qst done" aria-label="已答">✓</span>}
      <div>
        <div className="qsrc">{q.follow ? <span className="qst todo">追问</span> : null}第 {r ? r.round : '?'} 次精读{q.page ? ` · PDF p.${q.page}` : ''} · {md(q.date)}</div>
        <blockquote>{q.quote}</blockquote>
        {editing ? (
          <div className="qedit">
            <textarea
              autoFocus
              aria-label="编辑问题"
              value={draft}
              onChange={e => setDraft(e.currentTarget.value)}
              onKeyDown={e => {
                if (isSaveKey(e)) { e.preventDefault(); saveEdit(); }
                else if (e.key === 'Escape') { setEditing(false); setDraft(q.text); }
              }}
            />
            <div className="qact">
              <button type="button" className="btn pri" onClick={saveEdit}>保存</button>
              <button type="button" className="btn" onClick={() => { setEditing(false); setDraft(q.text); }}>取消</button>
            </div>
          </div>
        ) : (
          <p className="qt">{q.text}</p>
        )}
        {q.status === 'done' ? (
          <div className="qa">
            <b>回答</b>
            <div className="qa-md md" dangerouslySetInnerHTML={{ __html: renderMarkdown(q.answer) }} />
          </div>
        ) : null}
        <div className="qact">
          {!editing ? (
            <button type="button" className="btn" onClick={() => { setDraft(q.text); setEditing(true); setConfirmDel(false); setReaskConfirm(false); }}>编辑</button>
          ) : null}
          {q.status === 'done' && !reaskConfirm ? (
            <button type="button" className="btn" onClick={() => { setReaskConfirm(true); setConfirmDel(false); }}>不满意，再问一次</button>
          ) : null}
          {!confirmDel ? (
            <button type="button" className="btn" onClick={() => { setConfirmDel(true); setReaskConfirm(false); }}>删除</button>
          ) : (
            <span className="qconfirm" role="group" aria-label="确认删除问题">
              <button type="button" className="btn pri" onClick={remove}>确认删除</button>
              <button type="button" className="btn" onClick={() => setConfirmDel(false)}>取消</button>
            </span>
          )}
        </div>
        {reaskConfirm ? (
          <div className="qconfirm" role="group" aria-label="选择重问方式">
            <button type="button" className="btn pri" onClick={makeFollowUp}>保留旧答，新建追问</button>
            <button type="button" className="btn" onClick={clearAndReask}>确认清空并重问</button>
            <button type="button" className="btn" onClick={() => setReaskConfirm(false)}>取消</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

type QPaper = { id: string; name: string; short: string; qs: V2Question[]; todo: number; done: number };
type QGroup = { id: string; name: string; color: string; papers: QPaper[] };

const NO_TREE = '__none__';
const NO_PAPER = '__nopaper__';

/** 追问排在它接着的那一条后面（那一条也在这个列表里时） */
function withFollowUps(qs: V2Question[]): V2Question[] {
  const ids = new Set(qs.map(q => q.id));
  const isKid = (q: V2Question) => Boolean(q.follow && q.follow !== q.id && ids.has(q.follow));
  const out: V2Question[] = [];
  const seen = new Set<string>();
  const add = (q: V2Question) => { if (seen.has(q.id)) return; seen.add(q.id); out.push(q); for (const k of qs) if (isKid(k) && k.follow === q.id) add(k); };
  for (const q of qs) if (!isKid(q)) add(q);
  for (const q of qs) add(q);
  return out;
}

// 问题页的分组：树 → 论文。一篇挂几棵树就出现在几棵树下；没挂树的、没挂论文的各自一组
export function questionGroups(m: Model): QGroup[] {
  const byPaper = new Map<string, V2Question[]>();
  for (const q of m.questions) {
    const k = q.paper && m.papers.some(p => p.id === q.paper) ? q.paper : NO_PAPER;
    const list = byPaper.get(k);
    if (list) list.push(q); else byPaper.set(k, [q]);
  }
  const card = (id: string): QPaper => {
    const qs = withFollowUps((byPaper.get(id) ?? []).slice().sort((a, b) => (a.status === b.status ? b.date.localeCompare(a.date) : a.status === 'todo' ? -1 : 1)));
    const p = m.papers.find(x => x.id === id);
    const todo = qs.filter(q => q.status === 'todo').length;
    return { id, name: p ? p.title : '没挂论文的问题', short: p ? p.short : '', qs, todo, done: qs.length - todo };
  };
  const rank = (a: QPaper, b: QPaper) => (b.todo - a.todo) || (b.qs.length - a.qs.length) || a.name.localeCompare(b.name, 'zh');
  const known = new Set(m.trees.map(t => t.id));
  const out: QGroup[] = m.trees.map(t => ({
    id: t.id, name: t.name, color: t.color,
    papers: m.papers.filter(p => p.trees.includes(t.id) && byPaper.has(p.id)).map(p => card(p.id)).sort(rank)
  }));
  const loose = m.papers.filter(p => byPaper.has(p.id) && !p.trees.some(t => known.has(t))).map(p => card(p.id)).sort(rank);
  if (byPaper.has(NO_PAPER)) loose.push(card(NO_PAPER));
  if (loose.length) out.push({ id: NO_TREE, name: '还没挂到树上', color: '#9aa5a0', papers: loose });
  return out.filter(g => g.papers.length);
}

function PaperQs({ m, g, p, open, onToggle }: { m: Model; g: QGroup; p: QPaper; open: boolean; onToggle(): void }) {
  const { askSel, setAskSel, openPaper } = useStore();
  const todoIds = p.qs.filter(q => q.status === 'todo').map(q => q.id);
  const allOn = todoIds.length > 0 && todoIds.every(id => askSel.has(id));
  const real = p.id !== NO_PAPER;
  return (
    <div className="qpaper">
      <button type="button" className="pc" aria-expanded={open} aria-label={`${p.name}，待问 ${p.todo}，已答 ${p.done}`} onClick={onToggle}>
        <b>{p.name}</b>
        <span className="m">
          {p.todo ? <em>待问 {p.todo}</em> : <span>待问 0</span>}
          <span className={p.done ? 'read' : ''}>已答 {p.done}</span>
          {p.short ? <span>{p.short}</span> : null}
        </span>
      </button>
      {open ? (
        <div className="qs" role="region" aria-label={`${p.name} 的问题（${g.name}）`}>
          {p.qs.map(q => <QItem key={q.id} m={m} q={q} />)}
          <div className="row">
            {todoIds.length ? <button type="button" className="btn" onClick={() => setAskSel(s => { const n = new Set(s); for (const id of todoIds) { if (allOn) n.delete(id); else n.add(id); } return n; })}>{allOn ? '这篇全不选' : '这篇全选'}</button> : null}
            {real ? <button type="button" className="btn" onClick={() => openPaper(p.id)}>打开这篇论文</button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AskView() {
  const { model, askSel, setAskSel, commit, toast } = useStore();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<'pack' | 'paste' | null>(null);
  const [lastPack, setLastPack] = useState<string[]>(() => readLastPack(model.root));
  const [scope, setScope] = useState<PackScope>(() => getUi().pack);

  useEffect(() => {
    setLastPack(readLastPack(model.root));
  }, [model.root]);

  const updateLastPack = (ids: string[]) => {
    setLastPack(ids);
    writeLastPack(model.root, ids);
  };

  // 从精读页的小卡片点「在问题页打开」：展开这条所在的论文，滚过去闪一下
  const [focus] = useState(() => takeQuestionFocus());
  useEffect(() => {
    if (!focus) return;
    const keys = questionGroups(model).flatMap(g => g.papers.filter(p => p.qs.some(q => q.id === focus)).map(p => `${g.id}/${p.id}`));
    if (keys.length) setOpen(s => new Set([...s, keys[0]!]));
    const t = setTimeout(() => flashEl(document.querySelector(`#gh2 .qi[data-qid="${CSS.escape(focus)}"]`)), 60);
    return () => clearTimeout(t);
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickScope = (next: PackScope) => {
    setScope(next);
    const ids = scopeQuestions(model, next).map(q => q.id);
    setAskSel(() => new Set(ids));
    toast(ids.length ? `勾上了${PACK_SCOPES.find(x => x[0] === next)![1]}，共 ${ids.length} 条` : next === 'today' ? '今天还没记问题，换成「最近 3 次精读」试试' : '没有待问的问题');
  };
  const groups = useMemo(() => questionGroups(model), [model]);
  const todo = model.questions.filter(q => q.status === 'todo');
  const todoIds = todo.map(q => q.id);
  const packIds = todo.filter(q => askSel.has(q.id)).map(q => q.id);
  const validLastPack = lastPack.filter(id => model.questions.find(q => q.id === id)?.status === 'todo');
  const fromLastPack = validLastPack.length > 0;
  const pasteIds = fromLastPack ? validLastPack : todoIds;
  const openPack = () => { if (!packIds.length) { toast('先勾选要问的问题'); return; } updateLastPack(packIds); setModal('pack'); };
  const openPaste = () => { if (!pasteIds.length) { toast('没有待问的问题'); return; } setModal('paste'); };
  const toggle = (k: string) => setOpen(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const filled = (answers: Record<number, string>, targetIds: string[]) => {
    const ks = Object.keys(answers).map(Number);
    commit(m => { for (const k of ks) { const q = m.questions.find(x => x.id === targetIds[k - 1]); if (q) { q.answer = answers[k]!; q.status = 'done'; } } });
    setAskSel(s => { const n = new Set(s); for (const k of ks) n.delete(targetIds[k - 1]!); return n; });
    const left = targetIds.filter((_, i) => !answers[i + 1]);
    updateLastPack(left);
    setModal(null);
    toast(`填好了 ${ks.length} 条${left.length ? `，还有 ${left.length} 条没认出来，留在「待问」` : ''}。答案存在 问题/已答.md`);
  };
  return (
    <>
      <Bar title="问题" sub="按树和论文分好了。点一篇论文才列出它的问题；勾上的会一起打包给 AI">
        <span className="seg2" role="group" aria-label="打包范围">{PACK_SCOPES.map(([id, label]) => <button key={id} type="button" aria-pressed={scope === id} onClick={() => pickScope(id)}>{label}</button>)}</span>
        <button type="button" className="btn" onClick={openPaste}>粘贴 AI 的回答</button>
        <button type="button" className="btn pri" onClick={openPack}>打包给 AI（{packIds.length}）</button>
      </Bar>
      <div className="view">
        <div className="ask">
          <div className="how">
            <div className="gl"><b><i>1</i>选中一句</b>在精读里选中原文，点「提问」</div>
            <div className="gl"><b><i>2</i>勾选打包</b>攒几条，一键复制成一段话</div>
            <div className="gl"><b><i>3</i>发给 AI</b>粘到 DeepSeek 或豆包，发送</div>
            <div className="gl"><b><i>4</i>粘回答案</b>按「答 1、答 2」自动填回每一条</div>
          </div>
          <p className="note" role="status">一共待问 {todo.length} 条、已答 {model.questions.length - todo.length} 条，勾上了 {packIds.length} 条</p>
          {groups.map(g => (
            <section key={g.id} className="qtree gl" aria-label={g.name}>
              <div className="sh-head"><i style={{ background: g.color }} /><b>{g.name}</b><span className="n">待问 {g.papers.reduce((s, p) => s + p.todo, 0)} · {g.papers.length} 篇</span></div>
              {g.papers.map(p => <PaperQs key={p.id} m={model} g={g} p={p} open={open.has(`${g.id}/${p.id}`)} onToggle={() => toggle(`${g.id}/${p.id}`)} />)}
            </section>
          ))}
          {groups.length ? null : <p className="note">还没有问题。打开一篇论文，选中一句话点「提问」试试。</p>}
          <p className="note">用 WorkBuddy 这类能直接读写文件夹的助手，可以不复制：问题都存在 <code>问题/待问.md</code>，让它把答案写在每条的 answer: 后面，温室会自己读到。</p>
        </div>
      </div>
      {modal === 'pack' ? <PackModal ids={lastPack} onClose={() => setModal(null)} onPacked={() => setAskSel(() => new Set())} /> : null}
      {modal === 'paste' ? <PasteModal ids={pasteIds} fromLastPack={fromLastPack} fallbackIds={todoIds} onDone={filled} onClose={() => setModal(null)} /> : null}
    </>
  );
}
