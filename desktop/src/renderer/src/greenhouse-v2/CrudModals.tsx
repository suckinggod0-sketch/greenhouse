import { useState } from 'react';
import { Modal } from './AskView';
import { paperOf, safeStem, uniqueId, type V2Paper } from './model';
import { useStore } from './store';
import { useVocab } from './vocab';

const TREE_COLORS = ['#2BE08A', '#F2C27B', '#7FB7FF', '#C6A8FF', '#FF8A7A', '#5FD6D6'];

export function TreeManagerModal({ onClose }: { onClose(): void }) {
  const { model, commit, toast, view, go } = useStore();
  const v = useVocab();
  const [drafts, setDrafts] = useState(() => model.trees.map(t => ({ ...t })));
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(TREE_COLORS[model.trees.length % TREE_COLORS.length]!);

  const updateDraft = (id: string, patch: Partial<{ name: string; color: string }>) => {
    setDrafts(list => list.map(t => (t.id === id ? { ...t, ...patch } : t)));
  };

  const saveAll = () => {
    const clean = drafts.map(t => ({ ...t, name: t.name.trim().slice(0, 40) }));
    if (clean.some(t => !t.name)) { toast(`${v.tree}名字不能为空`); return; }
    commit(m => {
      m.trees = clean;
    });
    toast(`存好了${v.tree}设置`);
    onClose();
  };

  const addTree = () => {
    const name = newName.trim().slice(0, 40);
    if (!name) { toast(`先写下新${v.tree}的名字`); return; }
    let id = `t_${Date.now().toString(36)}`;
    let k = 2;
    while (drafts.some(t => t.id === id) || model.trees.some(t => t.id === id)) {
      id = `t_${Date.now().toString(36)}_${k++}`;
    }
    const created = { id, name, color: newColor };
    commit(m => {
      m.trees.push(created);
      m.boards[id] = { tree: id, nodes: {}, groups: [] };
    });
    setDrafts(d => [...d, created]);
    setNewName('');
    toast(`建好了新${v.tree}：${name}`);
  };

  const deleteTree = (id: string) => {
    if (drafts.length <= 1) { toast(`至少保留一个${v.tree}`); return; }
    const remaining = drafts.filter(t => t.id !== id);
    const fallbackId = remaining[0]!.id;
    commit(m => {
      m.trees = m.trees.filter(t => t.id !== id);
      for (const p of m.papers) {
        if (!p.trees.includes(id)) continue;
        p.trees = p.trees.filter(t => t !== id);
        if (!p.trees.length) p.trees = [fallbackId];
      }
      for (const n of m.notes) {
        if (n.trees.includes(id)) n.trees = n.trees.filter(t => t !== id);
      }
      delete m.boards[id];
    });
    setDrafts(remaining);
    setConfirmDel(null);
    if (view.name === 'board' && view.tree === id) go({ name: 'home' });
    toast(`删掉了这个${v.tree}（原条目已移到「${remaining[0]!.name}」，Ctrl+Z 可撤回）`);
  };

  return (
    <Modal onClose={onClose}>
      <h2>管理{v.tree}</h2>
      <p className="note" style={{ margin: 0 }}>可以改名字、换颜色、新建或删掉不再用的{v.tree}。</p>
      <div className="tree-mgr">
        {drafts.map(t => (
          <div key={t.id} className="tree-row">
            <div className="tree-colors" role="group" aria-label={`${t.name} 颜色`}>
              {TREE_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  className="tc-dot"
                  style={{ background: c }}
                  aria-label={`颜色 ${c}`}
                  aria-pressed={t.color === c}
                  onClick={() => updateDraft(t.id, { color: c })}
                />
              ))}
            </div>
            <input
              aria-label={`树名 ${t.name}`}
              value={t.name}
              onChange={e => updateDraft(t.id, { name: e.currentTarget.value })}
            />
            {confirmDel === t.id ? (
              <span className="qconfirm" style={{ marginTop: 0 }}>
                <button type="button" className="btn pri" onClick={() => deleteTree(t.id)}>确认删除</button>
                <button type="button" className="btn" onClick={() => setConfirmDel(null)}>取消</button>
              </span>
            ) : (
              <button
                type="button"
                className="btn"
                disabled={drafts.length <= 1}
                onClick={() => setConfirmDel(t.id)}
              >
                删除
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="tree-add">
        <div className="tree-colors" role="group" aria-label={`新${v.tree}颜色`}>
          {TREE_COLORS.map(c => (
            <button
              key={c}
              type="button"
              className="tc-dot"
              style={{ background: c }}
              aria-label={`新颜色 ${c}`}
              aria-pressed={newColor === c}
              onClick={() => setNewColor(c)}
            />
          ))}
        </div>
        <input
          aria-label={`新建${v.tree}名称`}
          placeholder={`新${v.tree}名字…`}
          value={newName}
          onChange={e => setNewName(e.currentTarget.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTree(); } }}
        />
        <button type="button" className="btn pri" onClick={addTree}>新建</button>
      </div>

      <div className="row">
        <span className="sp" />
        <button type="button" className="btn" onClick={onClose}>关闭</button>
        <button type="button" className="btn pri" onClick={saveAll}>保存修改</button>
      </div>
    </Modal>
  );
}

export function PaperEditModal({
  paper,
  onClose,
  onSaved
}: {
  paper?: V2Paper;
  onClose(): void;
  onSaved?(paperId: string): void;
}) {
  const { model, source, commit, toast } = useStore();
  const v = useVocab();
  const [title, setTitle] = useState(paper?.title ?? '');
  const [short, setShort] = useState(paper?.short ?? '');
  const [en, setEn] = useState(paper?.en ?? '');
  const [yearText, setYearText] = useState(paper?.year ? String(paper.year) : '');
  const [venue, setVenue] = useState(paper?.venue ?? '');
  const [kwText, setKwText] = useState(paper?.kw.join('、') ?? '');
  const [pdf, setPdf] = useState(paper?.pdf ?? '');
  const [trees, setTrees] = useState<string[]>(() =>
    paper?.trees.length ? [...paper.trees] : (model.trees[0]?.id ? [model.trees[0].id] : [])
  );

  const toggleTree = (id: string) => {
    setTrees(list => (list.includes(id) ? (list.length > 1 ? list.filter(x => x !== id) : list) : [...list, id]));
  };

  const pickPdf = async () => {
    if (!source.greenhouseChoosePdf) return;
    const picked = await source.greenhouseChoosePdf(`选择${v.item}对应的 PDF`);
    if (picked) setPdf(picked);
  };

  const save = () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) { toast(`先填${v.item}标题`); return; }
    const yearNum = /^\d{4}$/.test(yearText.trim()) ? Number(yearText.trim()) : null;
    const kws = kwText.split(/[,，、;；]+/).map(x => x.trim()).filter(Boolean);
    const chosenTrees = trees.length ? trees : [model.trees[0]?.id ?? 'direction-1'];

    if (paper) {
      commit(m => {
        const target = paperOf(m, paper.id);
        if (!target) return;
        target.title = cleanTitle;
        target.en = en.trim();
        target.year = yearNum;
        target.venue = venue.trim();
        target.kw = kws;
        target.pdf = pdf.trim();
        const prev = new Set(target.trees);
        target.trees = chosenTrees;
        for (const tid of chosenTrees) {
          if (!prev.has(tid) && m.boards[tid] && !m.boards[tid]!.nodes[target.id]) {
            m.boards[tid]!.nodes[target.id] = [360, 200];
          }
        }
        for (const tid of prev) {
          if (!chosenTrees.includes(tid)) delete m.boards[tid]?.nodes[target.id];
        }
      });
      toast(`改好了${v.item}信息`);
      onSaved?.(paper.id);
      onClose();
      return;
    }

    let createdId = '';
    const stem = safeStem(short.trim() || cleanTitle, 40);
    commit(m => {
      createdId = uniqueId(m, '论文', stem);
      m.papers.push({
        id: createdId,
        short: createdId.slice(3),
        title: cleanTitle,
        en: en.trim(),
        year: yearNum,
        venue: venue.trim(),
        trees: chosenTrees,
        pdf: pdf.trim(),
        kw: kws,
        links: [],
        added: m.today,
        body: ''
      });
      for (const tid of chosenTrees) {
        if (m.boards[tid] && !m.boards[tid]!.nodes[createdId]) {
          m.boards[tid]!.nodes[createdId] = [360, 200];
        }
      }
    });
    toast(`新建好了${v.item}：${cleanTitle}`);
    onClose();
    if (createdId) onSaved?.(createdId);
  };

  return (
    <Modal onClose={onClose}>
      <h2>{paper ? `编辑${v.item}信息` : `新建${v.item}`}</h2>
      <div className="crud-form">
        <label>
          <span>标题（必填）</span>
          <input autoFocus aria-label="条目标题" value={title} onChange={e => setTitle(e.currentTarget.value)} placeholder={`例如：AI 披露伤不伤信任`} />
        </label>
        {!paper ? (
          <label>
            <span>短名 / 文件名（可选）</span>
            <input aria-label="条目短名" value={short} onChange={e => setShort(e.currentTarget.value)} placeholder="留空则按标题自动起名" />
          </label>
        ) : null}
        <label>
          <span>英文原名 / 副标题</span>
          <input aria-label="英文原名" value={en} onChange={e => setEn(e.currentTarget.value)} placeholder="可选" />
        </label>
        <div className="crud-pair">
          <label>
            <span>年份</span>
            <input aria-label="条目年份" value={yearText} onChange={e => setYearText(e.currentTarget.value)} placeholder="比如 2025" />
          </label>
          <label>
            <span>期刊 / 来源</span>
            <input aria-label="期刊或来源" value={venue} onChange={e => setVenue(e.currentTarget.value)} placeholder="可选" />
          </label>
        </div>
        <label>
          <span>关键词（用逗号或顿号分隔）</span>
          <input aria-label="条目关键词" value={kwText} onChange={e => setKwText(e.currentTarget.value)} placeholder="例如：感知真实性、加工流畅性" />
        </label>
        <label>
          <span>PDF 路径或文件名</span>
          <div className="crud-pdf-row">
            <input aria-label="PDF 路径" value={pdf} onChange={e => setPdf(e.currentTarget.value)} placeholder="文件名或完整本地路径" />
            {source.greenhouseChoosePdf ? (
              <button type="button" className="btn" onClick={() => void pickPdf()}>选择本地 PDF</button>
            ) : null}
          </div>
        </label>
        <div>
          <span className="crud-lbl">所属{v.tree}</span>
          <div className="trees" style={{ marginBottom: 0 }}>
            {model.trees.map(t => (
              <button
                key={t.id}
                type="button"
                className="chip"
                aria-pressed={trees.includes(t.id)}
                onClick={() => toggleTree(t.id)}
              >
                <i style={{ background: t.color }} />{t.name}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="row">
        <span className="sp" />
        <button type="button" className="btn" onClick={onClose}>取消</button>
        <button type="button" className="btn pri" onClick={save}>{paper ? '保存修改' : '新建'}</button>
      </div>
    </Modal>
  );
}
