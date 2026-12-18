// 精读正文里点一下红色（问题）或黄色（笔记）高亮：就在点的地方弹一个小卡片，不用去右边栏找。
// 挂在 #gh2 上（不在论文页里面）：论文页有 backdrop-filter，position: fixed 在它里面会变成相对论文页定位。
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Ann } from './annotations';
import { md, renderMarkdown, type V2Question } from './model';
import { isSaveKey, saveKeyName } from './ui';

export type MarkPopTarget =
  | { kind: 'q'; q: V2Question; x: number; y: number }
  | { kind: 'n'; ann: Ann; x: number; y: number };

const GAP = 10;
const EDGE = 8;

/** 从点击位置算卡片放哪：默认在点的右下方；下面放不下翻到上面，左右、上下都夹在窗口里 */
export function placePopover(x: number, y: number, w: number, h: number, vw: number, vh: number): { left: number; top: number; flipped: boolean } {
  let left = x - 24;
  left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
  let top = y + GAP + 8;
  let flipped = false;
  if (top + h > vh - EDGE && y - GAP - h >= EDGE) { top = y - GAP - h; flipped = true; }
  top = Math.max(EDGE, Math.min(top, vh - h - EDGE));
  return { left, top, flipped };
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function MarkPopover({ target, onClose, onFollow, onOpenAsk, onEdit, onDelete, toast }: {
  target: MarkPopTarget;
  onClose(): void;
  onFollow(q: V2Question, text: string): void;
  onOpenAsk(q: V2Question): void;
  onEdit?(q: V2Question, text: string): void;
  onDelete?(q: V2Question): void;
  toast(text: string): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; flipped: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const [follow, setFollow] = useState('');
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const key = target.kind === 'q' ? `q:${target.q.id}` : `n:${target.ann.id}`;
  useEffect(() => { setAsking(false); setFollow(''); setEditing(false); setEditDraft(''); setConfirmDel(false); }, [key]);

  // 量完自己的大小再摆位置（追问框打开、内容变高也重新摆）
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos(placePopover(target.x, target.y, r.width || 360, r.height || 160, window.innerWidth, window.innerHeight));
  }, [target.x, target.y, key, asking, editing, confirmDel]);

  // Esc 关（在捕获阶段拦住，不让论文页跟着关）；点卡片外面关
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); } };
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || box.current?.contains(t)) return;
      // 点的是另一处高亮：交给论文页的 click 换成那一条
      if (t.closest?.('mark.qm, mark.an')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onDown, true); };
  }, [onClose]);

  const host = document.getElementById('gh2') ?? document.body;
  const style = pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 };
  const sendFollow = () => {
    if (target.kind !== 'q') return;
    const v = follow.trim();
    if (!v) { toast('先写下想追问什么'); return; }
    onFollow(target.q, v);
  };
  const saveEdit = () => {
    if (target.kind !== 'q' || !onEdit) return;
    const v = editDraft.trim();
    if (!v) { toast('问题内容不能为空'); return; }
    onEdit(target.q, v);
    setEditing(false);
  };

  let body: ReactNode;
  if (target.kind === 'q') {
    const q = target.q;
    const done = q.status === 'done' && Boolean(q.answer.trim());
    body = <>
      <div className="mh"><span className={`qst ${done ? 'done' : 'todo'}`}>{done ? '已答' : '待问'}</span><span className="mdate">{md(q.date)}{q.page ? ` · PDF p.${q.page}` : ''}</span><span className="sp" />
        <button type="button" className="mx" aria-label="关闭" onClick={onClose}>×</button></div>
      {editing ? (
        <div className="mfollow">
          <textarea autoFocus aria-label="编辑问题内容" value={editDraft} onChange={e => setEditDraft(e.currentTarget.value)}
            onKeyDown={e => { if (isSaveKey(e)) { e.preventDefault(); saveEdit(); } }} />
          <div className="row"><span className="note">{saveKeyName()} 存</span><span className="sp" /><button type="button" className="btn" onClick={() => setEditing(false)}>取消</button><button type="button" className="btn pri" onClick={saveEdit}>保存</button></div>
        </div>
      ) : (
        <p className="mq">{q.text}</p>
      )}
      {done
        ? <div className="mans md" aria-label="AI 的回答" dangerouslySetInnerHTML={{ __html: renderMarkdown(q.answer) }} />
        : <><p className="mnone">还没有回答</p><blockquote className="mquote">{q.quote}</blockquote></>}
      {asking ? (
        <div className="mfollow">
          <textarea autoFocus aria-label="追问" placeholder="接着这一条，还想问什么？" value={follow} onChange={e => setFollow(e.currentTarget.value)}
            onKeyDown={e => { if (isSaveKey(e)) { e.preventDefault(); sendFollow(); } }} />
          <div className="row"><span className="note">{saveKeyName()} 存</span><span className="sp" /><button type="button" className="btn" onClick={() => setAsking(false)}>取消</button><button type="button" className="btn pri" onClick={sendFollow}>存成追问</button></div>
        </div>
      ) : !editing ? (
        <div className="mact">
          <button type="button" className="btn" onClick={() => void copyText(done ? `问：${q.text}\n\n答：${q.answer}` : q.text).then(ok => toast(ok ? '复制好了' : '没复制上'))}>复制</button>
          <button type="button" className="btn" onClick={() => { setAsking(true); setConfirmDel(false); }}>追问</button>
          {onEdit ? <button type="button" className="btn" onClick={() => { setEditDraft(q.text); setEditing(true); setConfirmDel(false); }}>编辑</button> : null}
          {onDelete ? (confirmDel ? (
            <>
              <button type="button" className="btn pri" onClick={() => onDelete(q)}>确认删除</button>
              <button type="button" className="btn" onClick={() => setConfirmDel(false)}>取消</button>
            </>
          ) : (
            <button type="button" className="btn" onClick={() => setConfirmDel(true)}>删除</button>
          )) : null}
          <button type="button" className="btn" onClick={() => onOpenAsk(q)}>在问题页打开</button>
        </div>
      ) : null}
    </>;
  } else {
    const a = target.ann;
    body = <>
      <div className="mh"><span className="qst note">笔记</span><span className="mdate">{md(a.date)}{a.page ? ` · PDF p.${a.page}` : ''}</span><span className="sp" />
        <button type="button" className="mx" aria-label="关闭" onClick={onClose}>×</button></div>
      <p className="mq">{a.text}</p>
      <blockquote className="mquote">{a.quote}</blockquote>
      <div className="mact"><button type="button" className="btn" onClick={() => void copyText(a.text).then(ok => toast(ok ? '复制好了' : '没复制上'))}>复制</button></div>
    </>;
  }
  return createPortal(
    <div ref={box} className={`mpop panel${pos?.flipped ? ' up' : ''}`} role="dialog" aria-label={target.kind === 'q' ? '问题' : '笔记'} style={style}
      onPointerDown={e => e.stopPropagation()} onMouseUp={e => e.stopPropagation()}>
      {body}
    </div>,
    host
  );
}
