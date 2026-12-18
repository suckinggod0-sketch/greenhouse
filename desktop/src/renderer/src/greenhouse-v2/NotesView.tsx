// 笔记：默认展示「划词笔记」（按论文汇总），可切换到「想法与草稿」管理想法/日志、收编旧版「导入-主标」笔记，并支持划词直接提问。
import { useEffect, useMemo, useState } from 'react';
import type { V2LegacyItem } from '../../../shared/contracts';
import { readingAnns, requestFlash, type Ann } from './annotations';
import { md, renderMarkdown, safeStem, uniqueId, type Model, type V2Note, type V2Reading } from './model';
import { useStore } from './store';
import { isSaveKey, saveKeyName } from './ui';
import { Bar } from './V2App';
import { useVocab } from './vocab';

type Row = Ann & { reading: V2Reading };
type Group = { paper: string; title: string; short: string; color: string; rows: Row[] };
type NotesTab = 'marks' | 'drafts';

export function noteGroups(m: Model, query = ''): Group[] {
  const q = query.trim().toLowerCase();
  const byPaper = new Map<string, Row[]>();
  for (const r of m.readings) {
    for (const a of readingAnns(r)) {
      if (q && !`${a.quote} ${a.text}`.toLowerCase().includes(q)) continue;
      const list = byPaper.get(r.paper);
      const row = { ...a, reading: r };
      if (list) list.push(row); else byPaper.set(r.paper, [row]);
    }
  }
  const color = new Map(m.trees.map(t => [t.id, t.color]));
  const out: Group[] = [];
  for (const [paper, rows] of byPaper) {
    const p = m.papers.find(x => x.id === paper);
    rows.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.reading.round - b.reading.round);
    out.push({ paper, title: p?.title ?? paper.replace(/^[^/]+\//, ''), short: p?.short ?? '', color: (p && color.get(p.trees[0] ?? '')) || '#9aa5a0', rows });
  }
  const last = (g: Group) => g.rows.reduce((s, r) => (r.date > s ? r.date : s), '');
  return out.sort((a, b) => last(b).localeCompare(last(a)) || a.title.localeCompare(b.title, 'zh'));
}

function DraftsPane({initialNote}: {initialNote?: string}) {
  const { model, source, reload, commit, toast, setAskSel } = useStore();
  const v = useVocab();
  const [query, setQuery] = useState('');
  const [legacy, setLegacy] = useState<V2LegacyItem[]>([]);
  const [importing, setImporting] = useState(false);

  const sortedNotes = useMemo(
    () =>
      [...model.notes].sort(
        (a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title, 'zh')
      ),
    [model.notes]
  );

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sortedNotes;
    return sortedNotes.filter(n => `${n.title} ${n.body ?? ''}`.toLowerCase().includes(q));
  }, [sortedNotes, query]);

  const [selectedId, setSelectedId] = useState<string>(() => initialNote ?? sortedNotes[0]?.id ?? '');
  const selected = useMemo<V2Note | undefined>(
    () => model.notes.find(n => n.id === selectedId) ?? filteredNotes[0] ?? sortedNotes[0],
    [model.notes, selectedId, filteredNotes, sortedNotes]
  );

  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const [selQuote, setSelQuote] = useState('');
  const [askOpen, setAskOpen] = useState(false);
  const [qText, setQText] = useState('');

  const resetTransient = (keepEditing = false) => {
    if (!keepEditing) setEditing(false);
    setConfirmDel(false);
    setSelQuote('');
    setAskOpen(false);
    setQText('');
  };

  const selectNote = (id: string) => {
    setSelectedId(id);
    resetTransient(false);
  };

  useEffect(() => {
    let live = true;
    if (!source.greenhouseV2LegacyList) return undefined;
    void source
      .greenhouseV2LegacyList()
      .then(items => {
        if (live) setLegacy(items);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source, model.root, model.notes.length]);

  const pendingLegacy = legacy.filter(item => !item.imported);

  const handleImportLegacy = async () => {
    if (!source.greenhouseV2LegacyImport || importing) return;
    setImporting(true);
    try {
      const res = await source.greenhouseV2LegacyImport();
      if (source.greenhouseV2LegacyList) {
        setLegacy(await source.greenhouseV2LegacyList());
      }
      await reload();
      if (res.imported[0]) selectNote(res.imported[0]);
      toast(`已收编 ${res.count} 份旧笔记到「想法库」（原文件未改动）`);
    } catch (err) {
      toast(`收编失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImporting(false);
    }
  };

  const createDraft = (kind: 'idea' | 'log') => {
    let createdId = '';
    const prefix = kind === 'idea' ? '想法' : '日志';
    const label = kind === 'idea' ? '新想法' : '新日志';
    let createdBody = '';
    commit(draft => {
      const id = uniqueId(draft, prefix, safeStem(`${label}_${draft.today}`));
      const title = id.replace(/^[^/]+\//, '');
      const body = `# ${title}\n\n`;
      draft.notes.push({
        id,
        kind,
        title,
        trees: draft.trees[0] ? [draft.trees[0].id] : [],
        date: draft.today,
        links: [],
        body
      });
      createdId = id;
      createdBody = body;
    });
    if (createdId) {
      setSelectedId(createdId);
      setEditBody(createdBody);
      resetTransient(true);
      setEditing(true);
    }
  };

  const startEdit = () => {
    if (!selected) return;
    setEditBody(selected.body ?? '');
    setEditing(true);
    setSelQuote('');
    setAskOpen(false);
  };

  const saveEdit = () => {
    if (!selected) return;
    const id = selected.id;
    const nextBody = editBody;
    commit(draft => {
      const target = draft.notes.find(n => n.id === id);
      if (target) target.body = nextBody;
    });
    setEditing(false);
    toast('已保存草稿');
  };

  const toggleTree = (treeId: string) => {
    if (!selected) return;
    const id = selected.id;
    commit(draft => {
      const target = draft.notes.find(n => n.id === id);
      if (!target) return;
      target.trees = target.trees.includes(treeId)
        ? target.trees.filter(t => t !== treeId)
        : [...target.trees, treeId];
    });
  };

  const handleDelete = () => {
    if (!selected) return;
    const id = selected.id;
    const title = selected.title;
    commit(draft => {
      draft.notes = draft.notes.filter(n => n.id !== id);
    });
    setConfirmDel(false);
    setEditing(false);
    setSelQuote('');
    setAskOpen(false);
    setQText('');
    setSelectedId('');
    toast(`已删除「${title}」`);
  };

  const handleTextMouseUp = () => {
    const text = window.getSelection()?.toString().trim() ?? '';
    if (text) {
      setSelQuote(text);
      setAskOpen(false);
    }
  };

  const submitHighlightAsk = () => {
    const trimmed = qText.trim();
    if (!selQuote || !trimmed) return;
    let qid = '';
    commit(draft => {
      const used = new Set(draft.questions.map(q => q.id));
      let idx = draft.questions.length + 1;
      do {
        qid = `q${Date.now().toString(36)}-${idx++}`;
      } while (used.has(qid));
      draft.questions.push({
        id: qid,
        paper: '',
        reading: '',
        page: null,
        date: draft.today,
        quote: selQuote,
        text: trimmed,
        answer: '',
        status: 'todo'
      });
    });
    if (qid) {
      setAskSel(prev => {
        const next = new Set(prev);
        next.add(qid);
        return next;
      });
    }
    setSelQuote('');
    setAskOpen(false);
    setQText('');
    toast('已加入待问，可去「问题」页打包发给 AI');
  };

  return (
    <div className="drafts-wrap">
      {pendingLegacy.length > 0 ? (
        <div className="draft-banner gl" role="region" aria-label="旧版笔记迁移提示">
          <span>
            发现 {pendingLegacy.length} 份旧版「导入-主标」笔记，可一键复制到想法库继续整理（原文件保持不变）
          </span>
          <button type="button" className="btn pri" disabled={importing} onClick={() => void handleImportLegacy()}>
            {importing ? '正在收编…' : '一键收编到想法库'}
          </button>
        </div>
      ) : null}
      <div className="drafts-layout">
        <aside className="draft-list gl" aria-label="想法与日志列表">
          <input
            type="search"
            aria-label="搜想法或日志"
            placeholder="搜标题或正文"
            value={query}
            onChange={e => setQuery(e.currentTarget.value)}
          />
          <div className="draft-new-row">
            <button type="button" className="btn pri" onClick={() => createDraft('idea')}>＋ 新建想法</button>
            <button type="button" className="btn" onClick={() => createDraft('log')}>＋ 新建日志</button>
          </div>
          <div className="draft-items">
            {filteredNotes.map(n => (
              <button
                key={n.id}
                type="button"
                className={selected?.id === n.id ? 'draft-item active' : 'draft-item'}
                onClick={() => selectNote(n.id)}
              >
                <div className="draft-item-top">
                  <span className="draft-kind">{n.kind === 'idea' ? '想法' : '日志'}</span>
                  <small>{md(n.date)}</small>
                </div>
                <b>{n.title}</b>
              </button>
            ))}
            {filteredNotes.length ? null : (
              <p className="note">{query.trim() ? '没搜到匹配的想法或日志。' : '还没有想法或日志，点上方按钮新建一篇。'}</p>
            )}
          </div>
        </aside>
        <section className="draft-pane gl" aria-label="草稿正文">
          {selected ? (
            <>
              <div className="draft-head">
                <div>
                  <span className="draft-kind">{selected.kind === 'idea' ? '想法' : '日志'}</span>
                  <h2>{selected.title}</h2>
                  <small className="note">{selected.date}</small>
                </div>
                <div className="draft-actions">
                  {editing ? (
                    <>
                      <button type="button" className="btn pri" onClick={saveEdit}>保存（Ctrl+S）</button>
                      <button type="button" className="btn" onClick={() => setEditing(false)}>取消</button>
                    </>
                  ) : (
                    <button type="button" className="btn" onClick={startEdit}>编辑正文</button>
                  )}
                  {confirmDel ? (
                    <>
                      <button type="button" className="btn danger" onClick={handleDelete}>确认删除</button>
                      <button type="button" className="btn" onClick={() => setConfirmDel(false)}>取消</button>
                    </>
                  ) : (
                    <button type="button" className="btn" onClick={() => setConfirmDel(true)}>删除</button>
                  )}
                </div>
              </div>
              {model.trees.length ? (
                <div className="chips draft-trees" aria-label={`归属${v.tree}`}>
                  {model.trees.map(t => (
                    <button
                      key={t.id}
                      type="button"
                      className="chip"
                      aria-pressed={selected.trees.includes(t.id)}
                      onClick={() => toggleTree(t.id)}
                    >
                      <i className="dot" style={{ background: t.color }} />
                      {t.name}
                    </button>
                  ))}
                </div>
              ) : null}
              {selQuote && !editing ? (
                <div className="draft-ask gl" role="region" aria-label="划词提问">
                  <blockquote>{selQuote}</blockquote>
                  {askOpen ? (
                    <div className="draft-ask-form">
                      <textarea
                        rows={2}
                        aria-label="提问内容"
                        placeholder={`针对这段草稿写下问题（按 ${saveKeyName()} 提交）`}
                        value={qText}
                        onChange={e => setQText(e.currentTarget.value)}
                        onKeyDown={e => {
                          if (isSaveKey(e)) {
                            e.preventDefault();
                            submitHighlightAsk();
                          }
                        }}
                      />
                      <div className="row">
                        <span className="sp" />
                        <button type="button" className="btn" onClick={() => { setAskOpen(false); setSelQuote(''); }}>取消</button>
                        <button type="button" className="btn pri" disabled={!qText.trim()} onClick={submitHighlightAsk}>加入待问</button>
                      </div>
                    </div>
                  ) : (
                    <div className="row">
                      <button type="button" className="btn pri" onClick={() => setAskOpen(true)}>针对选中文字提问</button>
                      <button type="button" className="btn" onClick={() => setSelQuote('')}>收起</button>
                    </div>
                  )}
                </div>
              ) : null}
              {editing ? (
                <div className="md-ed">
                  <textarea
                    className="ped"
                    aria-label="草稿正文编辑器"
                    value={editBody}
                    onChange={e => setEditBody(e.currentTarget.value)}
                    onKeyDown={e => {
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                        e.preventDefault();
                        saveEdit();
                      }
                    }}
                  />
                </div>
              ) : (
                <div
                  className="draft-md md"
                  onMouseUp={handleTextMouseUp}
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(selected.body?.trim() ? selected.body : '（还没有写正文，点「编辑正文」开始记录。）') }}
                />
              )}
            </>
          ) : (
            <p className="note">从左侧选择或新建一篇想法/日志。选中草稿中的任意文字即可直接发到「问题」待问。</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function NotesView() {
  const {view} = useStore();
  const { model, openPaper } = useStore();
  const [tab, setTab] = useState<NotesTab>(view.note ? 'drafts' : 'marks');
  const [query, setQuery] = useState('');
  const groups = useMemo(() => noteGroups(model, query), [model, query]);
  const total = groups.reduce((s, g) => s + g.rows.length, 0);
  return (
    <>
      <Bar
        title="笔记"
        sub={tab === 'marks'
          ? '读的时候选中一句话点「记一笔」，都汇总在这里。点一条回到原文，那句会闪一下'
          : '记录你自己的想法、汇报草稿与研究日志，也可收编旧版笔记或划词提问'}
      >
        <div className="seg2" role="tablist" aria-label="笔记分类">
          <button type="button" role="tab" aria-selected={tab === 'marks'} onClick={() => setTab('marks')}>划词笔记</button>
          <button type="button" role="tab" aria-selected={tab === 'drafts'} onClick={() => setTab('drafts')}>想法与草稿（{model.notes.length}）</button>
        </div>
      </Bar>
      <div className="view">
        {tab === 'marks' ? (
          <div className="notes">
            <div className="filter">
              <input type="search" aria-label="搜笔记" placeholder="搜原文或你写的话" value={query} onChange={e => setQuery(e.currentTarget.value)} />
              <span className="note">{query.trim() ? `找到 ${total} 条` : `${groups.length} 篇论文 · ${total} 条笔记`}</span>
            </div>
            {groups.map(g => (
              <section key={g.paper} className="ngroup gl" aria-label={g.title}>
                <div className="sh-head"><i style={{ background: g.color }} /><b>{g.title}</b><span className="n">{g.rows.length} 条</span></div>
                {g.rows.map(a => (
                  <button key={`${a.reading.id}/${a.id}`} type="button" className="nitem" onClick={() => { requestFlash(a.id); openPaper(a.reading.paper, a.reading.id); }}>
                    {a.quote ? <blockquote>{a.quote}</blockquote> : null}
                    <p>{a.text}</p>
                    <small>{g.short ? `${g.short} · ` : ''}第 {a.reading.round} 次精读{a.page ? ` · p.${a.page}` : ''}{a.date ? ` · ${md(a.date)}` : ''}</small>
                  </button>
                ))}
              </section>
            ))}
            {groups.length ? null : <p className="note">{query.trim() ? '没搜到。' : '还没有笔记。打开一篇论文，选中一句话，点「记一笔」。'}</p>}
            <p className="note">笔记存在每次精读 .md 末尾的「我的笔记」一节里，正文不改；在 Obsidian 里也能看、能改。</p>
          </div>
        ) : (
          <DraftsPane initialNote={view.note}/>
        )}
      </div>
    </>
  );
}
