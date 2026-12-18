import { useEffect, useMemo, useState } from 'react';
import { readInboxFile, readingsOf, renderMarkdown, safeStem, uniqueId } from './model';
import { useStore, type InboxItem } from './store';
import { Bar } from './V2App';
import { useVocab } from './vocab';

const QUICK_BY = ['Gemini', 'DeepSeek', 'Claude', 'GPT', '我'];

function InboxCard({ item }: { item: InboxItem }) {
  const { model, source, setInbox, commit, toast, openPaper } = useStore();
  const v = useVocab();
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<string>('');
  const [by, setBy] = useState(item.by);
  const [yearText, setYearText] = useState(item.year ? String(item.year) : '');
  const [chosenTrees, setChosenTrees] = useState<string[]>(() => (model.trees[0]?.id ? [model.trees[0].id] : []));
  const [previewOpen, setPreviewOpen] = useState(false);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? model.papers.filter(p =>
          `${p.short} ${p.title} ${p.en} ${p.year ?? ''}`.toLowerCase().includes(q)
        )
      : model.papers;
    return list.slice(0, 8);
  }, [model.papers, query]);

  const toggleTree = (id: string) => {
    setChosenTrees(prev => (prev.includes(id) ? (prev.length > 1 ? prev.filter(x => x !== id) : prev) : [...prev, id]));
  };

  const attach = async () => {
    if (!target) { toast(`先选择要挂到哪一篇${v.item}，或者选新建`); return; }
    const reader = by.trim() || 'AI';
    const parsedYear = /^\d{4}$/.test(yearText.trim()) ? Number(yearText.trim()) : null;
    let paperId = target;
    let round = 1;
    commit(m => {
      if (target === 'new') {
        const short = safeStem(item.title, 40);
        paperId = uniqueId(m, '论文', short);
        m.papers.push({
          id: paperId,
          short: paperId.slice(3),
          title: item.title,
          en: item.file,
          year: parsedYear,
          venue: '',
          trees: chosenTrees.length ? chosenTrees : [m.trees[0]?.id ?? 'direction-1'],
          pdf: '',
          kw: [],
          links: [],
          added: m.today,
          body: ''
        });
      }
      const paper = m.papers.find(p => p.id === paperId);
      if (!paper) return;
      round = readingsOf(m, paperId).length + 1;
      const id = uniqueId(m, '精读', `${paper.short}-第${round}次-${safeStem(reader, 20)}`);
      m.readings.push({ id, paper: paperId, round, by: reader, date: m.today, links: [], checked: [], md: item.md });
    });
    try { await source.greenhouseV2InboxRemove?.(item.file); } catch { /* ignore */ }
    setInbox(items => items.filter(x => x.file !== item.file));
    toast(`挂好了：第 ${round} ${v.readingUnit}（${reader}）`);
    openPaper(paperId);
  };

  const remove = async () => {
    try { await source.greenhouseV2InboxRemove?.(item.file); } catch { /* ignore */ }
    setInbox(items => items.filter(x => x.file !== item.file));
    toast(`从收件箱移除了：${item.file}`);
  };

  const selectedPaper = target && target !== 'new' ? model.papers.find(p => p.id === target) : null;

  return (
    <div className="ib" data-file={item.file}>
      <div className="ib-head">
        <div>
          <b>{item.title}</b>
          <small>{item.file} · {item.sections} 个栏目 · 识别来源：{item.by}{item.year ? ` · ${item.year}` : ''}</small>
          {item.excerpt ? <p className="ib-ex">{item.excerpt}</p> : null}
        </div>
        <div className="ib-btns">
          <button type="button" className="btn" aria-expanded={previewOpen} onClick={() => setPreviewOpen(o => !o)}>{previewOpen ? '收起预览' : '预览'}</button>
          <button type="button" className="btn" onClick={() => void remove()}>删除</button>
        </div>
      </div>

      {previewOpen ? (
        <div className="ib-prev md" dangerouslySetInnerHTML={{ __html: renderMarkdown(item.md.slice(0, 4000)) }} />
      ) : null}

      <div className="ib-pick">
        <div className="ib-row">
          <input
            type="search"
            value={query}
            placeholder={`搜索已有${v.item}，或点右侧新建…`}
            aria-label={`搜目标${v.item}`}
            onChange={e => setQuery(e.currentTarget.value)}
          />
          <button
            type="button"
            className={target === 'new' ? 'btn pri' : 'btn'}
            aria-pressed={target === 'new'}
            onClick={() => setTarget('new')}
          >
            {v.newItemLabel}
          </button>
        </div>

        <div className="ib-matches" role="group" aria-label={`候选${v.item}`}>
          {matches.map(p => (
            <button
              key={p.id}
              type="button"
              className="ib-opt"
              aria-pressed={target === p.id}
              onClick={() => setTarget(p.id)}
            >
              <b>{p.short}</b>
              <small>{p.title}{p.year ? ` (${p.year})` : ''}</small>
            </button>
          ))}
          {!matches.length ? <span className="note" style={{ margin: 0 }}>没找到匹配的{v.item}，可以直接点「{v.newItemLabel}」。</span> : null}
        </div>

        {target === 'new' ? (
          <div className="ib-new-opts">
            <div className="ib-trees" role="group" aria-label={`新建${v.item}所属${v.tree}`}>
              <span className="note" style={{ margin: 0 }}>放到{v.tree}：</span>
              {model.trees.map(t => (
                <button
                  key={t.id}
                  type="button"
                  className="tchip"
                  aria-pressed={chosenTrees.includes(t.id)}
                  onClick={() => toggleTree(t.id)}
                >
                  <i style={{ background: t.color }} />{t.name}
                </button>
              ))}
            </div>
            <label className="ib-year">
              <span>年份：</span>
              <input value={yearText} placeholder="比如 2025" aria-label="年份" onChange={e => setYearText(e.currentTarget.value)} />
            </label>
          </div>
        ) : null}

        <div className="ib-row">
          <label className="ib-by">
            <span>谁读的：</span>
            <input value={by} aria-label="谁读的" onChange={e => setBy(e.currentTarget.value)} />
          </label>
          <div className="ib-chips">
            {QUICK_BY.map(name => (
              <button key={name} type="button" className="btn" aria-pressed={by === name} onClick={() => setBy(name)}>{name}</button>
            ))}
          </div>
          <span className="sp" />
          <button type="button" className="btn pri" disabled={!target} onClick={() => void attach()}>
            {target === 'new' ? '建新条目并挂上去' : selectedPaper ? `挂到「${selectedPaper.short}」` : v.attachLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function InboxView() {
  const { inbox, setInbox, source, toast } = useStore();
  const v = useVocab();
  const [over, setOver] = useState(false);

  useEffect(() => {
    let live = true;
    if (!source.greenhouseV2InboxList) return undefined;
    void source.greenhouseV2InboxList().then(files => {
      if (!live) return;
      setInbox(() => files.map(f => readInboxFile(f.file, f.text)));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [source]); // eslint-disable-line react-hooks/exhaustive-deps

  const take = (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      if (!/\.(md|markdown|txt)$/i.test(file.name)) { toast(`${file.name} 不是 .md，没收`); continue; }
      void file.text().then(async text => {
        if (source.greenhouseV2InboxAdd) {
          try {
            const saved = await source.greenhouseV2InboxAdd(file.name, text);
            setInbox(items => [readInboxFile(saved.file, saved.text), ...items.filter(x => x.file !== saved.file)]);
            toast(`已放进收件箱（存在 温室笔记\\收件箱\\${saved.file}）`);
            return;
          } catch (err) {
            toast(`没存进收件箱：${err instanceof Error ? err.message : String(err)}`);
            return;
          }
        }
        setInbox(items => [...items, readInboxFile(file.name, text)]);
      });
    }
  };

  return (
    <>
      <Bar title="收件箱" sub={v.inboxSub} />
      <div className="view">
        <div className="inbox">
          <label className={`drop${over ? ' over' : ''}`}
            onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={e => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}>
            <b>{v.inboxHint}</b>或者点这里选文件，会先存在 <code>温室笔记\收件箱\</code>，关闭软件也不会丢。
            <input type="file" accept=".md,.markdown,.txt" multiple hidden onChange={e => { take(e.currentTarget.files); e.currentTarget.value = ''; }} />
          </label>
          {inbox.map(it => <InboxCard key={it.file} item={it} />)}
          {inbox.length ? null : <p className="note">收件箱是空的。</p>}
        </div>
      </div>
    </>
  );
}
