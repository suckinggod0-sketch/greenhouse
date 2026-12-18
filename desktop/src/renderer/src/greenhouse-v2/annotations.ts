// 批注（记一笔）：存在这次精读 .md 原有的「## 我的笔记」一节里，正文一个字不改。
// 每条是一个三级标题 + 引用 + 自己的话，编号藏在 HTML 注释里（Obsidian 阅读模式看不到）：
//
//   ### 批注 2026-12-08 〔p.3〕 <!-- n:k3j2ab -->
//   > 被选中的原文
//
//   我的看法
//
// 原文里的黄色高亮是温室按引用的句子现找现画的，不往正文里写 ==…==。
// 老版本记的「> 原文 〔p.N〕 + 看法」也能认出来，第一次改动时换成上面的写法。

export type Ann = { id: string; date: string; page: number | null; quote: string; text: string };

const HEAD = /^## 我的笔记[^\n]*$/m;
const ENTRY = /^### 批注(.*)$/;
const ID = /<!--\s*n:([\w-]+)\s*-->/;

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

export const newAnnId = (): string => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

/** 找「我的笔记」一节：返回节标题后的起止位置；没有这一节返回 null */
function section(md: string): { start: number; end: number } | null {
  const h = HEAD.exec(md);
  if (!h) return null;
  const start = h.index + h[0].length;
  const rest = md.slice(start);
  const next = /^## /m.exec(rest);
  return { start, end: next ? start + next.index : md.length };
}

const pageOf = (s: string): number | null => { const m = /〔pp?\.\s*(\d+)/i.exec(s); return m ? Number(m[1]) : null; };

/** 读出一节里的批注；前面不成条的话原样留作 preface */
export function parseSection(body: string): { preface: string; items: Ann[] } {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const items: Ann[] = [];
  const pre: string[] = [];
  let cur: (Ann & { phase: 'quote' | 'text'; legacy: boolean; q: string[]; t: string[] }) | null = null;
  const flush = () => {
    if (!cur) return;
    let quote = cur.q.join('\n').trim();
    let page = cur.page;
    if (cur.legacy) { const pg = pageOf(quote); if (pg !== null) { page = pg; quote = quote.replace(/\s*〔p\.\d+〕\s*$/, '').trim(); } }
    const text = cur.t.join('\n').trim();
    const id = cur.id || `o${hash(`${quote}\n${text}`)}`;
    if (quote || text) items.push({ id, date: cur.date, page, quote, text });
    cur = null;
  };
  for (const line of lines) {
    const e = ENTRY.exec(line);
    if (e) {
      flush();
      const rest = e[1] ?? '';
      cur = { id: ID.exec(rest)?.[1] ?? '', date: /\d{4}-\d{2}-\d{2}/.exec(rest)?.[0] ?? '', page: pageOf(rest), quote: '', text: '', phase: 'quote', legacy: false, q: [], t: [] };
      continue;
    }
    const isQuote = /^>\s?/.test(line);
    if (cur && cur.phase === 'quote') {
      if (isQuote) { cur.q.push(line.replace(/^>\s?/, '')); continue; }
      if (!line.trim() && !cur.q.length) continue;
      cur.phase = 'text';
    }
    if (isQuote && (!cur || (cur.legacy && cur.phase === 'text'))) {
      // 老写法：一段引用开一条新的
      flush();
      cur = { id: '', date: '', page: null, quote: '', text: '', phase: 'quote', legacy: true, q: [line.replace(/^>\s?/, '')], t: [] };
      continue;
    }
    if (cur) cur.t.push(line); else pre.push(line);
  }
  flush();
  return { preface: pre.join('\n').trim(), items };
}

export function annotationsOf(md: string): Ann[] {
  const s = section(md);
  return s ? parseSection(md.slice(s.start, s.end)).items : [];
}

function entryText(a: Ann): string {
  const head = `### 批注${a.date ? ` ${a.date}` : ''}${a.page ? ` 〔p.${a.page}〕` : ''} <!-- n:${a.id} -->`;
  const quote = a.quote ? a.quote.split('\n').map(l => `> ${l}`).join('\n') : '';
  return [head, quote, '', a.text].filter((x, i) => i !== 1 || x).join('\n').trimEnd();
}

/** 改写「我的笔记」一节（只动这一节，正文和别的节原样不动） */
export function writeAnnotations(md: string, items: Ann[]): string {
  const s = section(md);
  if (!s) {
    if (!items.length) return md;
    return `${md.trimEnd()}\n\n## 我的笔记\n\n${items.map(entryText).join('\n\n')}\n`;
  }
  const { preface } = parseSection(md.slice(s.start, s.end));
  const parts = [preface, ...items.map(entryText)].filter(Boolean);
  const tail = md.slice(s.end);
  const body = parts.length ? `\n\n${parts.join('\n\n')}\n` : '\n';
  return md.slice(0, s.start) + body + (tail ? `\n${tail.replace(/^\n+/, '')}` : '');
}

// 每次精读对象只解析一次（模型不可变，内容变了就是新对象）
const cache = new WeakMap<object, Ann[]>();
export function readingAnns(r: { md: string }): Ann[] {
  let v = cache.get(r);
  if (!v) { v = annotationsOf(r.md); cache.set(r, v); }
  return v;
}
export function countAnnotations(m: { readings: { md: string }[] }): number {
  let n = 0;
  for (const r of m.readings) n += readingAnns(r).length;
  return n;
}

export function addAnnotation(md: string, a: Ann): string { return writeAnnotations(md, [...annotationsOf(md), a]); }
export function editAnnotation(md: string, id: string, text: string): string { return writeAnnotations(md, annotationsOf(md).map(a => (a.id === id ? { ...a, text } : a))); }
export function removeAnnotation(md: string, id: string): string { return writeAnnotations(md, annotationsOf(md).filter(a => a.id !== id)); }

/** 画之前去掉批注标题里的编号注释（温室的 Markdown 不显示原始 HTML） */
export const stripAnnIds = (md: string): string => md.replace(/[ \t]*<!--\s*n:[\w-]+\s*-->/g, '');

// 从「笔记」页点一条，打开论文后闪一下：先记在这里，论文详情画完时取走
let pending: string | null = null;
export function requestFlash(id: string): void { pending = id; }
export function takeFlash(): string | null { const x = pending; pending = null; return x; }

export type HighlightOpts = {
  quote: string;
  className: 'qm' | 'an';
  dataKey: 'qid' | 'nid';
  id: string;
  title: string;
  stopBeforeNotes?: boolean;
};

/** 跨内联标签（如 strong/em/公式）匹配原文并标亮，同时避免在已有的 mark 内嵌套 mark */
export function highlightQuote(box: HTMLElement, opts: HighlightOpts): boolean {
  const rawQuote = opts.quote.replace(/\s+/g, ' ').trim();
  if (!rawQuote) return false;
  const stop = opts.stopBeforeNotes
    ? Array.from(box.querySelectorAll('h2')).find(h => /^我的笔记/.test(h.textContent ?? '')) ?? null
    : null;
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const chars: ({ node: Text; start: number; end: number } | null)[] = [];
  let flat = '';
  let prevBlock: Element | null = null;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (stop && (stop.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    const parent = node.parentElement;
    if (!parent || parent.closest('button, script, style, .chk, .pg')) continue;
    const text = node.nodeValue ?? '';
    if (!text) continue;
    const blk = parent.closest('p, li, td, th, blockquote, h1, h2, h3, h4, h5, h6');
    if (blk && prevBlock && blk !== prevBlock && !flat.endsWith('\n')) {
      flat += '\n';
      chars.push(null);
    }
    if (blk) prevBlock = blk;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      if (/\s/.test(ch)) {
        if (!flat.endsWith(' ') && !flat.endsWith('\n')) {
          flat += ' ';
          chars.push({ node: node as Text, start: i, end: i + 1 });
        }
      } else {
        flat += ch;
        chars.push({ node: node as Text, start: i, end: i + 1 });
      }
    }
  }
  const needles = rawQuote.length > 12 ? [rawQuote, rawQuote.slice(0, 12)] : [rawQuote];
  for (const needle of needles) {
    const idx = flat.indexOf(needle);
    if (idx < 0) continue;
    const spans = new Map<Text, [number, number]>();
    for (let k = idx; k < idx + needle.length; k++) {
      const entry = chars[k];
      if (!entry) continue;
      const prev = spans.get(entry.node);
      if (prev) prev[1] = entry.end;
      else spans.set(entry.node, [entry.start, entry.end]);
    }
    if (!spans.size) continue;
    let applied = false;
    for (const [textNode, [startOffset, endOffset]] of spans) {
      const existing = textNode.parentElement?.closest('mark.qm, mark.an') as HTMLElement | null;
      if (existing) {
        const len = (textNode.nodeValue ?? '').length;
        if ((startOffset > 0 || endOffset < len) && existing.childNodes.length === 1 && existing.firstChild === textNode && existing.parentNode) {
          const full = textNode.nodeValue ?? '';
          const frag = document.createDocumentFragment();
          if (startOffset > 0) {
            const pre = existing.cloneNode(false) as HTMLElement;
            pre.textContent = full.slice(0, startOffset);
            frag.appendChild(pre);
          }
          const mid = existing.cloneNode(false) as HTMLElement;
          if (!mid.dataset[opts.dataKey]) {
            mid.dataset[opts.dataKey] = opts.id;
            mid.classList.add(opts.className);
            mid.title = mid.title ? `${mid.title}；${opts.title}` : opts.title;
          }
          mid.textContent = full.slice(startOffset, endOffset);
          frag.appendChild(mid);
          if (endOffset < len) {
            const post = existing.cloneNode(false) as HTMLElement;
            post.textContent = full.slice(endOffset);
            frag.appendChild(post);
          }
          existing.parentNode.replaceChild(frag, existing);
        } else if (!existing.dataset[opts.dataKey]) {
          existing.dataset[opts.dataKey] = opts.id;
          existing.classList.add(opts.className);
          existing.title = existing.title ? `${existing.title}；${opts.title}` : opts.title;
        }
        applied = true;
        continue;
      }
      const range = document.createRange();
      range.setStart(textNode, startOffset);
      range.setEnd(textNode, endOffset);
      const mark = document.createElement('mark');
      mark.className = opts.className;
      mark.dataset[opts.dataKey] = opts.id;
      mark.title = opts.title;
      try {
        range.surroundContents(mark);
        applied = true;
      } catch {
        continue;
      }
    }
    if (applied) return true;
  }
  return false;
}

/** 在正文里找原文画黄色高亮；只找「我的笔记」这一节之前的部分 */
export function markAnnotations(box: HTMLElement, items: Ann[]): void {
  for (const a of items) {
    if (!a.quote) continue;
    highlightQuote(box, {
      quote: a.quote,
      className: 'an',
      dataKey: 'nid',
      id: a.id,
      title: `我的笔记：${a.text}`,
      stopBeforeNotes: true
    });
  }
}

export function flashEl(el: Element | null | undefined): void {
  if (!el) return;
  (el as HTMLElement).scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1200);
}
