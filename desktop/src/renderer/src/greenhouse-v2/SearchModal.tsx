import { useEffect, useMemo, useState } from 'react';
import { Modal } from './AskView';
import { requestFlash } from './annotations';
import { globalSearch, type SearchHit } from './model';
import { focusQuestion, useStore } from './store';

export function SearchModal({ onClose }: { onClose(): void }) {
  const { model, openPaper, go } = useStore();
  const [query, setQuery] = useState('');
  const [idx, setIdx] = useState(0);
  const hits = useMemo(() => globalSearch(model, query, 30), [model, query]);

  useEffect(() => {
    setIdx(0);
  }, [query]);

  const jump = (hit: SearchHit) => {
    onClose();
    if (hit.kind === 'paper' && hit.paperId) {
      openPaper(hit.paperId);
    } else if (hit.kind === 'reading' && hit.paperId) {
      openPaper(hit.paperId, hit.readingId ?? null);
    } else if (hit.kind === 'annotation' && hit.paperId) {
      requestFlash(hit.id);
      openPaper(hit.paperId, hit.readingId ?? null);
    } else if (hit.kind === 'question') {
      focusQuestion(hit.id);
      go({ name: 'ask' });
    } else if (hit.kind === 'note') {
      go({ name: 'notes', note: hit.id });
    }
  };

  return (
    <Modal onClose={onClose}>
      <div className="gsearch">
        <h2>全库搜索</h2>
        <input
          autoFocus
          type="search"
          aria-label="全局搜索"
          placeholder="搜索论文、精读正文、问题、划词笔记或想法（支持空格多词）…"
          value={query}
          onChange={e => setQuery(e.currentTarget.value)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' && hits.length) {
              e.preventDefault();
              setIdx(i => (i + 1) % hits.length);
            } else if (e.key === 'ArrowUp' && hits.length) {
              e.preventDefault();
              setIdx(i => (i - 1 + hits.length) % hits.length);
            } else if (e.key === 'Enter' && hits[idx]) {
              e.preventDefault();
              jump(hits[idx]!);
            }
          }}
        />
        <div className="gs-list" role="listbox" aria-label="搜索结果">
          {hits.map((h, i) => (
            <button
              key={`${h.kind}-${h.id}`}
              type="button"
              role="option"
              aria-selected={i === idx}
              className={`gs-item${i === idx ? ' active' : ''}`}
              onClick={() => jump(h)}
            >
              <div className="gs-top">
                <b>{h.title}</b>
                <small>{h.subtitle}</small>
              </div>
              {h.snippet ? <p>{h.snippet}</p> : null}
            </button>
          ))}
          {query.trim() && !hits.length ? <p className="note">全库里没搜到匹配的内容。</p> : null}
          {!query.trim() ? <p className="note">输入关键词同时搜标题、全文精读 Markdown、提问与答案、笔记和想法；↑↓ 选择，Enter 跳转，Esc 关闭。</p> : null}
        </div>
        <div className="row">
          <span className="note" style={{ margin: 0 }}>{hits.length ? `找到 ${hits.length} 条结果` : '快捷键 Ctrl+K 随时唤起'}</span>
          <span className="sp" />
          <button type="button" className="btn" onClick={onClose}>关闭</button>
        </div>
      </div>
    </Modal>
  );
}
