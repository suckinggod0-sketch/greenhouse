// 温室 v2 的数据模型和纯函数：都不碰 DOM 之外的东西，方便测试。
import { Marked, type Token, type Tokens } from 'marked';
import type { PaperStatus, V2Board, V2Link, V2Note, V2Paper, V2Question, V2Reading, V2Snapshot, V2Tree } from '../../../shared/contracts';
import { readingAnns, stripAnnIds, writeAnnotations } from './annotations';

export type { PaperStatus, V2Board, V2Link, V2Note, V2Paper, V2Question, V2Reading, V2Snapshot, V2Tree };

/** 前端手里的一整份数据。增删改都换一份新的，撤销 / 重做就是换回旧的。 */
export type Model = {
  root: string;
  today: string;
  trees: V2Tree[];
  papers: V2Paper[];
  readings: V2Reading[];
  notes: V2Note[];
  questions: V2Question[];
  boards: Record<string, V2Board>;
};

export type FlatLink = { a: string; b: string; why: string };

export const WHY: Record<string, string> = {
  同一机制: '#2BE08A', 同一理论: '#7FB7FF', 同一开关: '#C6A8FF', 结论一致: '#9BE7C4', 结论相反: '#FF8A7A',
  方法可借: '#FFD36E', 可迁移到我的论文: '#F2C27B', 想法来源: '#F2C27B', 要用的理论: '#7FB7FF'
};
export const whyColor = (why: string) => WHY[why] ?? '#cfd8d3';
export const GROUP_COLORS = ['#7FB7FF', '#C6A8FF', '#2BE08A', '#F2C27B', '#FF8A7A'];

/**
 * 外面改了文件、重新读进来以后：没变的论文 / 精读 / 想法 / 问题 / 白板沿用原来那个对象，
 * 只有变了的换新。这样界面上按对象缓存的东西（批注、核对进度、各页的 memo）只为变了的那几条重算；
 * 什么都没变就原样返回 prev。
 */
export function reconcile(prev: Model, next: Model): Model {
  const list = <T extends { id: string }>(a: T[], b: T[]): T[] => {
    const old = new Map(a.map(x => [x.id, x]));
    let reused = a.length === b.length;
    const out = b.map((x, i) => {
      const o = old.get(x.id);
      const keep = o !== undefined && same(o, x) ? o : x;
      if (keep !== a[i]) reused = false;
      return keep;
    });
    return reused ? a : out;
  };
  const boards: Record<string, V2Board> = {};
  let boardsSame = Object.keys(prev.boards).length === Object.keys(next.boards).length;
  for (const [id, b] of Object.entries(next.boards)) {
    const o = prev.boards[id];
    boards[id] = o && same(o, b) ? o : b;
    if (boards[id] !== o) boardsSame = false;
  }
  const out: Model = {
    root: next.root, today: next.today,
    trees: list(prev.trees, next.trees), papers: list(prev.papers, next.papers), readings: list(prev.readings, next.readings),
    notes: list(prev.notes, next.notes), questions: list(prev.questions, next.questions),
    boards: boardsSame ? prev.boards : boards
  };
  const keys: (keyof Model)[] = ['root', 'today', 'trees', 'papers', 'readings', 'notes', 'questions', 'boards'];
  return keys.every(k => out[k] === prev[k]) ? prev : out;
}

export function fromSnapshot(snapshot: V2Snapshot): Model {
  const boards: Record<string, V2Board> = {};
  for (const tree of snapshot.trees) boards[tree.id] = snapshot.boards[tree.id] ?? { tree: tree.id, nodes: {}, groups: [] };
  return {
    root: snapshot.root, today: snapshot.today, trees: snapshot.trees, papers: snapshot.papers,
    readings: snapshot.readings, notes: snapshot.notes, questions: snapshot.questions, boards
  };
}

export const paperOf = (m: Model, id: string) => m.papers.find(p => p.id === id);
export const noteOf = (m: Model, id: string) => m.notes.find(n => n.id === id);
export const readingOf = (m: Model, id: string) => m.readings.find(r => r.id === id);
export const treeOf = (m: Model, id: string) => m.trees.find(t => t.id === id);
export const readingsOf = (m: Model, paperId: string) =>
  m.readings.filter(r => r.paper === paperId).sort((a, b) => a.round - b.round || a.date.localeCompare(b.date));

/** 带连线的记录（论文、想法、日志、精读） */
type Linkable = V2Paper | V2Note | V2Reading;
export function linkables(m: Model): Linkable[] {
  return [...m.papers, ...m.notes, ...m.readings];
}

/** 所有连上了的线：a 是写着这条线的那份 .md */
export function allLinks(m: Model): FlatLink[] {
  const ids = new Set(linkables(m).map(item => item.id));
  return linkables(m).flatMap(item => item.links.filter(link => link.to && ids.has(link.to)).map(link => ({ a: item.id, b: link.to, why: link.why })));
}

/** 找到写着 a 的那份记录（可改的引用） */
export function entity(m: Model, id: string): Linkable | undefined {
  return linkables(m).find(item => item.id === id);
}
export function addLink(m: Model, a: string, b: string, why: string): boolean {
  const owner = entity(m, a);
  if (!owner || a === b) return false;
  const existing = owner.links.find(link => link.to === b);
  if (existing) existing.why = why; else owner.links.push({ to: b, why });
  return true;
}
export function removeLink(m: Model, link: FlatLink): void {
  const owner = entity(m, link.a);
  if (owner) owner.links = owner.links.filter(item => !(item.to === link.b && item.why === link.why));
}

/** 跟后端 safe_stem 一样的文件名清洗 */
export function safeStem(text: string, limit = 80): string {
  let name = String(text ?? '').replace(/[\\/:*?"<>|\r\n\t[\]#^]+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
  name = name.replace(/\s+/g, ' ');
  name = name.slice(0, limit).trim() || '未命名';
  // Windows 设备名（CON、NUL、COM1……）当文件名会写进设备
  return /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i.test(name) ? `${name}_` : name;
}
export function uniqueId(m: Model, folder: string, stem: string): string {
  const taken = new Set([...linkables(m).map(item => item.id)]);
  let id = `${folder}/${stem}`;
  let counter = 2;
  while (taken.has(id)) id = `${folder}/${stem} ${counter++}`;
  return id;
}

/* ---------------- 日期 ---------------- */
export const md = (iso: string) => (iso.length >= 10 ? iso.slice(5, 10) : iso);
export const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);

/* ---------------- Markdown & 数学公式 & 多页码 ---------------- */
const escapeHtml = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
export const esc = escapeHtml;

const LATEX_SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ',
  sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ',
  chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  pm: '±', mp: '∓', times: '×', cdot: '·', div: '÷', ast: '∗',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', sim: '∼', simeq: '≃', equiv: '≡', prop: '∝', propto: '∝',
  to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔',
  infty: '∞', partial: '∂', nabla: '∇', sum: '∑', prod: '∏', int: '∫',
  in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩',
  forall: '∀', exists: '∃', ldots: '…', cdots: '⋯', vdots: '⋮',
  cdotp: '·', percent: '%', '%': '%'
};

const LATEX_ACCENTS: Record<string, string> = {
  bar: '\u0304', overline: '\u0304', hat: '\u0302', widehat: '\u0302', tilde: '\u0303', widetilde: '\u0303', vec: '\u20D7'
};

function readBraceGroup(s: string, pos: number): [string, number] | null {
  let i = pos;
  while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
  if (s[i] !== '{') return null;
  let depth = 0;
  const start = i + 1;
  while (i < s.length) {
    if (s[i] === '\\') { i += 2; continue; }
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return [s.slice(start, i), i + 1];
    }
    i++;
  }
  return null;
}

/** 轻量 XSS 安全的 LaTeX 排版（把常见的统计符号、上下标、分式、根号转成清晰 HTML） */
export function formatLatex(expr: string): string {
  const walk = (s: string): string => {
    let out = '';
    let i = 0;
    while (i < s.length) {
      const ch = s[i]!;
      if (ch === '\\') {
        const next = s[i + 1];
        if (next === ',' || next === ';' || next === ':' || next === ' ') {
          out += ' ';
          i += 2;
          continue;
        }
        if (next === '\\') {
          out += '<br />';
          i += 2;
          continue;
        }
        if (next === '{' || next === '}' || next === '$' || next === '%' || next === '_') {
          out += escapeHtml(next);
          i += 2;
          continue;
        }
        const cmd = /^[A-Za-z]+/.exec(s.slice(i + 1))?.[0];
        if (cmd) {
          let cursor = i + 1 + cmd.length;
          if (cmd === 'left' || cmd === 'right' || cmd === 'big' || cmd === 'Big') {
            i = cursor;
            continue;
          }
          if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
            const g1 = readBraceGroup(s, cursor);
            const g2 = g1 ? readBraceGroup(s, g1[1]) : null;
            if (g1 && g2) {
              out += `<span class="gh-frac"><span class="gh-num">${walk(g1[0])}</span><span class="gh-den">${walk(g2[0])}</span></span>`;
              i = g2[1];
              continue;
            }
          }
          if (cmd === 'sqrt') {
            const g = readBraceGroup(s, cursor);
            if (g) {
              out += `√<span class="gh-sqrt">${walk(g[0])}</span>`;
              i = g[1];
              continue;
            }
          }
          if (cmd === 'text' || cmd === 'mathrm' || cmd === 'mathbf' || cmd === 'operatorname' || cmd === 'textbf' || cmd === 'textit') {
            const g = readBraceGroup(s, cursor);
            if (g) {
              out += `<span class="gh-rm">${escapeHtml(g[0])}</span>`;
              i = g[1];
              continue;
            }
          }
          if (cmd in LATEX_ACCENTS) {
            const g = readBraceGroup(s, cursor);
            if (g) {
              const inner = walk(g[0]);
              out += `${inner}${LATEX_ACCENTS[cmd]}`;
              i = g[1];
              continue;
            }
          }
          if (cmd in LATEX_SYMBOLS) {
            out += LATEX_SYMBOLS[cmd]!;
            i = cursor;
            continue;
          }
          out += escapeHtml(cmd);
          i = cursor;
          continue;
        }
      }
      if (ch === '^' || ch === '_') {
        const tag = ch === '^' ? 'sup' : 'sub';
        const g = readBraceGroup(s, i + 1);
        if (g) {
          out += `<${tag}>${walk(g[0])}</${tag}>`;
          i = g[1];
          continue;
        }
        const single = s[i + 1];
        if (single && !/\s/.test(single)) {
          out += `<${tag}>${escapeHtml(single)}</${tag}>`;
          i += 2;
          continue;
        }
      }
      if (ch === '{') {
        const g = readBraceGroup(s, i);
        if (g) {
          out += walk(g[0]);
          i = g[1];
          continue;
        }
      }
      out += escapeHtml(ch);
      i++;
    }
    return out;
  };
  return walk(expr.replace(/\r\n/g, '\n').trim());
}

const CJK_PUNCT_BOUNDARY = /[「」『』（）()【】\[\]《》〈〉“”‘’'"、。，：；！？]/;

/** 真 Markdown（marked，GFM 表格、任务列表 + 中文标点加粗 + 轻量 LaTeX）；原始 HTML 当文字显示；多种〔p.N〕变成跳页按钮。 */
const markdown = new Marked({
  gfm: true,
  async: false,
  renderer: { html: token => escapeHtml(token.text) },
  extensions: [
    {
      name: 'mathBlock',
      level: 'block',
      start(src: string) { return src.indexOf('$$'); },
      tokenizer(src: string) {
        const m = /^\$\$([\s\S]+?)\$\$(?:[ \t]*\n+|$)/.exec(src);
        if (!m) return undefined;
        return { type: 'mathBlock', raw: m[0], text: m[1]!.trim() };
      },
      renderer(token) {
        return `<div class="gh-math-block">${formatLatex(String((token as { text?: string }).text ?? ''))}</div>\n`;
      }
    },
    {
      name: 'mathInline',
      level: 'inline',
      start(src: string) { return src.indexOf('$'); },
      tokenizer(src: string) {
        const m = /^\$(?!\s)((?:[^$\n\\]|\\.)+?)(?<!\s)\$(?!\d)/.exec(src);
        if (!m) return undefined;
        const inner = m[1]!;
        const cjkCount = (inner.match(/[\u4e00-\u9fff]/g) ?? []).length;
        // 避开金额区间：$100 到 $200
        if (cjkCount >= 1 && !/[\\=^_<>]/.test(inner)) return undefined;
        return { type: 'mathInline', raw: m[0], text: inner };
      },
      renderer(token) {
        return `<span class="gh-math">${formatLatex(String((token as { text?: string }).text ?? ''))}</span>`;
      }
    },
    {
      name: 'cjkBold',
      level: 'inline',
      start(src: string) { return src.indexOf('**'); },
      tokenizer(src: string) {
        const m = /^\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*/.exec(src);
        if (!m) return undefined;
        const inner = m[1]!;
        const first = inner[0] ?? '';
        const last = inner[inner.length - 1] ?? '';
        if (!CJK_PUNCT_BOUNDARY.test(first) && !CJK_PUNCT_BOUNDARY.test(last)) return undefined;
        return { type: 'cjkBold', raw: m[0], tokens: this.lexer.inlineTokens(inner) };
      },
      renderer(token) {
        return `<strong>${this.parser.parseInline((token as { tokens?: Token[] }).tokens ?? [])}</strong>`;
      }
    }
  ]
});

function formatPageSegment(part: string): string | null {
  const cleaned = part.trim().replace(/^pp?\.\s*/i, '');
  if (!cleaned) return null;
  const range = cleaned.match(/^(\d+)\s*[-–—~]\s*(\d+)$/);
  if (range) return `<button type="button" class="pg" data-pg="${range[1]}">PDF p.${range[1]}-${range[2]}</button>`;
  const single = cleaned.match(/^(\d+)$/);
  if (single) return `<button type="button" class="pg" data-pg="${single[1]}">PDF p.${single[1]}</button>`;
  return null;
}

const pageButtons = (html: string) =>
  html.replace(/〔\s*pp?\.\s*([^〕]+)〕/gi, (full, inner: string) => {
    const parts = inner.split(/[,，、;；]+/).map(formatPageSegment);
    if (!parts.length || parts.some(x => x === null)) return full;
    return parts.join(' ');
  });

export function renderMarkdown(text: string): string {
  return pageButtons(markdown.parse(text) as string);
}

/* ---------------- 核对小方块 ----------------
 * 条目 = 第一个二级标题之后的顶层段落、顶层列表项、表格正文行（跟 v2 一样按出现顺序编号，所以 checked 里存的编号不变）。
 * 只有「论断类」栏目里的条目才给小方块、才算进核对进度：结论、机制、RQ、假设、发现这类；
 * 元数据、引用、导入说明这类栏目里的条目不加。
 */
const CLAIM_SECTION = /结论|机制|RQ|研究问题|假设|发现|观点|一句话|三句话|主张|论断|命题|贡献|主效应|中介|调节|结果|study|研究一览|实验一览/i;
const NOT_CLAIM_SECTION = /元数据|引用|参考|文献|导入|说明|出处|来源|作者|信息|备注|metadata|reference|citation|doi/i;
export function isClaimSection(title: string): boolean {
  const text = title.trim();
  return CLAIM_SECTION.test(text) && !NOT_CLAIM_SECTION.test(text);
}

export type ClaimMap = { items: number; claims: number[] };
// 缓存按整篇 Markdown 做键：只留最近几百篇，满了先丢最早放进来的（以前上限 4000、满了一次清空）
export const TEXT_CACHE_MAX = 400;
function remember<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.size >= TEXT_CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, value);
}
const claimCache = new Map<string, ClaimMap>();
/** 按 Markdown 词法单元数条目（不用画成 DOM），和 PaperSheet 里逐个元素编号的顺序一致 */
export function claimMap(text: string): ClaimMap {
  const hit = claimCache.get(text);
  if (hit) return hit;
  let items = 0;
  let inSection = false;
  let claim = false;
  const claims: number[] = [];
  const take = (n: number) => { for (let k = 0; k < n; k++) { if (claim) claims.push(items); items += 1; } };
  for (const token of markdown.lexer(text)) {
    if (token.type === 'heading' && token.depth === 2) { inSection = true; claim = isClaimSection(token.text); continue; }
    if (!inSection) continue;
    if (token.type === 'paragraph') take(1);
    else if (token.type === 'list') take(token.items.length);
    else if (token.type === 'table') take(token.rows.length);
  }
  const out = { items, claims };
  remember(claimCache, text, out);
  return out;
}
export type ClaimItem = { el: Element; index: number; claim: boolean };
/** 逐个喂顶层元素（可以分几批喂），吐出其中的条目：编号和 claimMap 一致，claim 表示要不要加小方块 */
export function claimWalker(): (el: Element) => ClaimItem[] {
  let inSection = false;
  let claim = false;
  let index = 0;
  return el => {
    const tag = el.tagName;
    if (tag === 'H2') { inSection = true; claim = isClaimSection(el.textContent ?? ''); return []; }
    if (!inSection) return [];
    const found: Element[] = [];
    if (tag === 'P' && !el.classList.contains('empty')) found.push(el);
    else if (tag === 'UL' || tag === 'OL') { for (const li of Array.from(el.children)) if (li.tagName === 'LI') found.push(li); }
    else if (tag === 'TABLE') found.push(...Array.from(el.querySelectorAll(':scope > tbody > tr')));
    return found.map(item => ({ el: item, index: index++, claim }));
  };
}
export function claimElements(box: Element): ClaimItem[] {
  const walk = claimWalker();
  return Array.from(box.children).flatMap(walk);
}

/** 长精读分块画：按顶层词法单元切成几段 HTML，第一段先上屏，其余随后补上 */
const chunkCache = new Map<string, string[]>();
export function markdownChunks(text: string, size = 24): string[] {
  const hit = chunkCache.get(text);
  if (hit) return hit;
  const tokens = markdown.lexer(text);
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i += size) {
    const part = Object.assign(tokens.slice(i, i + size), { links: tokens.links });
    out.push(pageButtons(markdown.parser(part) as string));
  }
  if (!out.length) out.push('');
  if (chunkCache.size > 50) chunkCache.clear();
  chunkCache.set(text, out);
  return out;
}
/* ---------------- 任务框 ----------------
 * 跟画出来的勾选框一一对应：用 marked 自己的词法结果找任务项（「* [X]」「1. [ ]」、缩进的子项、引用里的都算；
 * 代码块里的「- [ ]」、没写字的「- [ ] 」画不出框，也不算），再找回它在原文里的位置，勾哪个就改哪一行。
 */
export type TaskItem = { checked: boolean; at: number };
const TASK_MARK = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[[ xX]\]/;
const taskCache = new Map<string, TaskItem[]>();
const normalizeNewlines = (text: string) => text.replace(/\r\n|\r/g, '\n');
export function taskItems(text: string): TaskItem[] {
  const hit = taskCache.get(text);
  if (hit) return hit;
  const src = normalizeNewlines(text);
  const out: TaskItem[] = [];
  const find = (raw: string, from: number) => (from >= 0 && raw ? src.indexOf(raw, from) : -1);
  const visit = (tokens: readonly Token[], from: number) => {
    let cursor = from;
    for (const token of tokens) {
      const start = find(token.raw, cursor);
      if (start >= 0) cursor = start + token.raw.length;
      if (token.type === 'list') {
        let at = start;
        for (const item of (token as Tokens.List).items) {
          const s = find(item.raw, at);
          if (s >= 0) at = s + item.raw.length;
          if (item.task) {
            const mark = s >= 0 ? TASK_MARK.exec(src.slice(s, s + 40)) : null;
            out.push({ checked: Boolean(item.checked), at: mark ? s + mark[0].length - 2 : -1 });
          }
          visit(item.tokens, s >= 0 ? s + 1 : -1);
        }
      } else if (token.type === 'blockquote') visit((token as Tokens.Blockquote).tokens, start);
    }
  };
  visit(markdown.lexer(src), 0);
  remember(taskCache, text, out);
  return out;
}
/** 把第 index 个任务框切成勾上 / 没勾（只改那个方括号里的一个字） */
export function toggleTask(text: string, index: number, checked: boolean): string {
  const item = taskItems(text)[index];
  const src = normalizeNewlines(text);
  if (!item || item.at < 0) return src;
  return `${src.slice(0, item.at)}${checked ? 'x' : ' '}${src.slice(item.at + 1)}`;
}

export function progress(r: V2Reading): { done: number; all: number } {
  const tasks = taskItems(r.md);
  if (tasks.length) return { done: tasks.filter(t => t.checked).length, all: tasks.length };
  const { claims } = claimMap(r.md);
  if (!claims.length) return { done: 0, all: 0 };
  const checked = new Set(r.checked);
  return { done: claims.filter(i => checked.has(i)).length, all: claims.length };
}
const sumProgress = (rs: V2Reading[]) =>
  rs.reduce((acc, r) => { const p = progress(r); return { done: acc.done + p.done, all: acc.all + p.all }; }, { done: 0, all: 0 });

/* ---------------- 索引：界面上反复要查的东西一次算好 ----------------
 * 只给已经提交的 Model 用（commit 之后 Model 不再被改）；commit 里改 draft 时别用。
 */
export type ModelIndex = {
  paper: Map<string, V2Paper>;
  note: Map<string, V2Note>;
  reading: Map<string, V2Reading>;
  readingsBy: Map<string, V2Reading[]>;
  links: FlatLink[];
  linksBy: Map<string, FlatLink[]>;
  todoBy: Map<string, number>;
  readings(paperId: string): V2Reading[];
  paperProgress(paperId: string): { done: number; all: number };
  label(id: string): string;
};
const indexCache = new WeakMap<Model, ModelIndex>();
export function ixOf(m: Model): ModelIndex {
  const hit = indexCache.get(m);
  if (hit) return hit;
  const paper = new Map(m.papers.map(p => [p.id, p]));
  const note = new Map(m.notes.map(n => [n.id, n]));
  const reading = new Map(m.readings.map(r => [r.id, r]));
  const readingsBy = new Map<string, V2Reading[]>();
  for (const r of m.readings) { const list = readingsBy.get(r.paper); if (list) list.push(r); else readingsBy.set(r.paper, [r]); }
  for (const list of readingsBy.values()) list.sort((a, b) => a.round - b.round || a.date.localeCompare(b.date));
  const links = allLinks(m);
  const linksBy = new Map<string, FlatLink[]>();
  const put = (id: string, l: FlatLink) => { const list = linksBy.get(id); if (list) list.push(l); else linksBy.set(id, [l]); };
  for (const l of links) { put(l.a, l); if (l.b !== l.a) put(l.b, l); }
  const todoBy = new Map<string, number>();
  for (const q of m.questions) if (q.status === 'todo' && q.paper) todoBy.set(q.paper, (todoBy.get(q.paper) ?? 0) + 1);
  const progressBy = new Map<string, { done: number; all: number }>();
  const ix: ModelIndex = {
    paper, note, reading, readingsBy, links, linksBy, todoBy,
    readings: id => readingsBy.get(id) ?? [],
    paperProgress: id => {
      let p = progressBy.get(id);
      if (!p) { p = sumProgress(readingsBy.get(id) ?? []); progressBy.set(id, p); }
      return p;
    },
    label: id => paper.get(id)?.title ?? note.get(id)?.title ?? reading.get(id)?.id.replace(/^精读\//, '') ?? id.replace(/^[^/]+\//, '')
  };
  indexCache.set(m, ix);
  return ix;
}

/* ---------------- 问题 ---------------- */
function codeFenceRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  const fence = /^[ \t]*(```|~~~)/gm;
  let start: number | null = null;
  let m: RegExpExecArray | null;
  while ((m = fence.exec(text)) !== null) {
    if (start === null) start = m.index;
    else {
      const endLine = text.indexOf('\n', m.index + m[0].length);
      ranges.push([start, endLine >= 0 ? endLine : text.length]);
      start = null;
    }
  }
  if (start !== null) ranges.push([start, text.length]);
  return ranges;
}

function parseByHeaderRegex(text: string, count: number, re: RegExp, fences: [number, number][]): Record<number, string> {
  const hits: { k: number; start: number; bodyStart: number }[] = [];
  const inFence = (pos: number) => fences.some(([a, b]) => pos >= a && pos < b);
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const lineStart = m[0].startsWith('\n') ? m.index + 1 : m.index;
    if (inFence(lineStart)) continue;
    const num = Number(m[1] ?? m[2]);
    if (!Number.isFinite(num)) continue;
    hits.push({ k: num, start: m.index, bodyStart: m.index + m[0].length });
  }
  const out: Record<number, string> = {};
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i]!;
    const end = i + 1 < hits.length ? hits[i + 1]!.start : text.length;
    const body = text.slice(h.bodyStart, end).trim();
    if (h.k >= 1 && h.k <= count && body) out[h.k] = body;
  }
  return out;
}

/** 拆 AI 的回答：优先认「答 1 / 回答 1 / A1: / Answer 1:」，没有再退回「Q1 / 问 1 / 1. / 1、」 */
export function parseAnswers(text: string, count: number): Record<number, string> {
  const src = text.replace(/\r\n/g, '\n');
  const fences = codeFenceRanges(src);
  const explicit = parseByHeaderRegex(
    src,
    count,
    /(?:^|\n)[ \t#*>]*\**(?:回?答[ \t]*(\d+)[ \t]*\**[ \t]*[:：.、)）]?|(?:A|Answer)[ \t]*(\d+)[ \t]*\**[ \t]*[:：.、)）])[ \t]*\**/gi,
    fences
  );
  if (Object.keys(explicit).length) return explicit;
  const qStyle = parseByHeaderRegex(
    src,
    count,
    /(?:^|\n)[ \t#*>]*\**(?:问题?|Q)[ \t]*(\d+)[ \t]*\**[ \t]*[:：.、)）][ \t]*\**/gi,
    fences
  );
  if (Object.keys(qStyle).length) return qStyle;
  return parseByHeaderRegex(
    src,
    count,
    /(?:^|\n)(?:#{1,4}[ \t]+)?\**(\d+)[ \t]*\**[ \t]*(?:[.](?=[ \t]*\D)|[、:：)）])[ \t]*\**/g,
    fences
  );
}

/** 打包文件名里的论文短名：第一作者 + 年份（Gray2007、CascioRizzo2024、Cao2025a）；认不出来就用截短的标题 */
export function paperTag(p: Pick<V2Paper, 'short' | 'title' | 'en' | 'year'>): string {
  const squash = (author: string, year: string) => `${author.replace(/[\s.]+/g, '')}${year}`;
  const s = p.short.trim().match(/^(.+?)(?:\s+et\s+al\.?|\s*(?:&|,|\band\b).*?)?\s*\(?(\d{4}[a-z]?)\)?$/i);
  if (s && /\p{L}/u.test(s[1]!) && s[1]!.length <= 30) return squash(s[1]!, s[2]!);
  // en 写成引用的样子：「Garvey, Kim & Duhachek (2023)」
  const e = p.en.trim().match(/^([\p{L}'’-]+)(?:,|\s+&|\s+and\s|\s+et\s+al)[^()]*\((\d{4}[a-z]?)\)\s*$/u);
  if (e) return squash(e[1]!, e[2]!);
  const title = (p.title || p.short).replace(/\s+/g, ' ').trim();
  return title.length > 20 ? title.slice(0, 20).trim() : title;
}

export type PackPaper = { id: string; tag: string; name: string; count: number };
/** 这次打包里有哪几篇、每篇几条（按问题的顺序）；没挂论文的问题 id 是空串 */
export function packPapers(m: Model, ids: string[]): PackPaper[] {
  const out = new Map<string, PackPaper>();
  for (const id of ids) {
    const q = m.questions.find(x => x.id === id);
    if (!q) continue;
    const p = paperOf(m, q.paper);
    const key = p ? p.id : '';
    const hit = out.get(key);
    if (hit) hit.count += 1;
    else out.set(key, { id: key, tag: p ? paperTag(p) : '', name: p ? `${p.short}${p.title && p.title !== p.short ? ` · ${p.title}` : ''}` : '（没挂论文）', count: 1 });
  }
  return [...out.values()];
}

export type PackOptions = {
  withNotes?: boolean;
  howTo?: boolean;
  allRounds?: boolean;
  includeFollowUp?: boolean;
};

export function packText(m: Model, ids: string[], withNotes: boolean | PackOptions, howTo = true): string {
  const opts: Required<PackOptions> = typeof withNotes === 'object'
    ? {
        withNotes: Boolean(withNotes.withNotes),
        howTo: withNotes.howTo ?? true,
        allRounds: Boolean(withNotes.allRounds),
        includeFollowUp: withNotes.includeFollowUp ?? true
      }
    : { withNotes, howTo, allRounds: false, includeFollowUp: true };
  const qs = ids.map(id => m.questions.find(q => q.id === id)).filter((q): q is V2Question => Boolean(q));
  let s = `# 精读里的问题（${qs.length} 条）\n\n`;
  const list = packPapers(m, ids);
  const nPapers = list.filter(x => x.id).length;
  s += `> 这次打包：${nPapers ? `${nPapers} 篇论文，` : ''}${qs.length} 条问题\n${list.map(x => `> - ${x.name}：${x.count} 条`).join('\n')}\n\n`;
  if (opts.howTo) s += '我在精读论文时记下了下面这些问题，每条都附了我引用的原文和出处。请逐条回答，能指出原文页码或段落最好；原文里找不到依据的，直接说找不到。\n\n';
  qs.forEach((q, i) => {
    const p = paperOf(m, q.paper);
    const r = readingOf(m, q.reading);
    const baseTitle = p ? p.en || p.title : '（没挂论文）';
    const yearSuffix = p?.year && !baseTitle.includes(String(p.year)) ? `（${p.year}）` : '';
    let followBlock = '';
    if (opts.includeFollowUp && q.follow) {
      const parent = m.questions.find(x => x.id === q.follow);
      if (parent) {
        const ans = parent.answer.trim();
        followBlock = `追问自上一轮问题：${parent.text}\n上一轮回答：${ans || '（上一轮暂未回答）'}\n`;
      }
    }
    s += `## 问 ${i + 1}\n论文：${baseTitle}${yearSuffix}\n出处：第 ${r ? r.round : '?'} 次精读${q.page ? `，PDF 第 ${q.page} 页` : ''}\n原文：「${q.quote}」\n${followBlock}我的问题：${q.text}\n\n`;
  });
  if (opts.withNotes) {
    s += '---\n\n# 附：这几篇的精读笔记\n\n';
    for (const pid of [...new Set(qs.map(q => q.paper))]) {
      const p = paperOf(m, pid);
      if (!p) continue;
      const allPaperReadings = readingsOf(m, pid);
      let chosen = allPaperReadings;
      if (!opts.allRounds) {
        const wanted = new Set(qs.filter(q => q.paper === pid && q.reading).map(q => q.reading));
        const matched = allPaperReadings.filter(r => wanted.has(r.id));
        chosen = matched.length ? matched : allPaperReadings.slice(-1);
      }
      for (const r of chosen) {
        s += `## ${p.short} · 第 ${r.round} 次精读（${r.by}）\n\n${stripAnnIds(r.md).replace(/^# .*\n+/, '').replace(/^## /gm, '### ').trim()}\n\n`;
      }
    }
    s += '---\n\n';
  }
  return opts.howTo ? `${s}请按「答 1」「答 2」……的格式回答，每条另起一行开头。` : s.trimEnd();
}

/* ---------------- 鸟瞰用的统计 ---------------- */
export type Activity = { date: string; what: string; id: string };
export function activity(m: Model, limit = 6): Activity[] {
  const out: Activity[] = [];
  for (const r of m.readings) {
    if (!r.paper) continue;
    out.push({ date: r.date, what: r.by === '我' ? `第 ${r.round} 次精读` : `导入 ${r.by} 精读`, id: r.paper });
  }
  for (const n of m.notes) out.push({ date: n.date, what: n.kind === 'idea' ? '写了想法' : '写了日志', id: n.id });
  for (const q of m.questions) if (q.paper) out.push({ date: q.date, what: '记了一个问题', id: q.paper });
  return out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

/** 关键词：所有论文里出现的次数，加上最近两周动过的论文再算一遍 */
export function keywordWeights(m: Model): [string, number][] {
  const recent = new Set<string>();
  const today = dayNumber(m.today);
  const fresh = (iso: string) => today - dayNumber(iso) <= 14;
  for (const r of m.readings) if (fresh(r.date)) recent.add(r.paper);
  for (const q of m.questions) if (fresh(q.date)) recent.add(q.paper);
  for (const n of m.notes) if (fresh(n.date)) for (const l of n.links) recent.add(l.to);
  const f = new Map<string, number>();
  for (const p of m.papers) for (const k of p.kw) f.set(k, (f.get(k) ?? 0) + 1 + (recent.has(p.id) ? 1 : 0));
  return [...f.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** 论文详情右边「可能相关」：共同关键词、同一棵树，软件猜的 */
export function suggest(m: Model, p: V2Paper): [string, string][] {
  const linked = new Set((ixOf(m).linksBy.get(p.id) ?? []).map(l => (l.a === p.id ? l.b : l.a)));
  return m.papers
    .filter(q => q.id !== p.id && !linked.has(q.id))
    .map(q => {
      const shared = q.kw.filter(k => p.kw.includes(k));
      const sameTree = q.trees.some(t => p.trees.includes(t));
      return [q.id, shared.length ? `都提到 ${shared.join('、')}` : sameTree ? '在同一棵树上' : '', shared.length * 2 + (sameTree ? 1 : 0)] as const;
    })
    .filter(x => x[2] > 0)
    .sort((a, b) => b[2] - a[2])
    .slice(0, 3)
    .map(([id, why]) => [id, why]);
}

const MODEL_HINT: [RegExp, string][] = [
  [/\bGemini\b/i, 'Gemini'],
  [/\bDeepSeek\b/i, 'DeepSeek'],
  [/\bClaude\b/i, 'Claude'],
  [/\bChatGPT\b/i, 'ChatGPT'],
  [/\bGPT(?:-?\d[\w.-]*)?\b/i, 'GPT'],
  [/\bKimi\b/i, 'Kimi'],
  [/豆包|\bDoubao\b/i, '豆包'],
  [/通义|\bQwen\b/i, 'Qwen']
];

function detectInboxBy(name: string, fm: string, body: string): string {
  const fmBy = fm.match(/^by\s*:\s*['"]?([^\n'"]+)['"]?/m)?.[1]?.trim();
  if (fmBy) return fmBy;
  const fromRound = name.replace(/\.[^.]+$/, '').match(/-第\d+次-(.+)$/);
  if (fromRound?.[1]?.trim()) return fromRound[1].trim();
  for (const [re, label] of MODEL_HINT) if (re.test(name)) return label;
  if (/(?:^|[\s_-])我(?:$|[\s_.-])/.test(name)) return '我';
  const head = body.slice(0, 500);
  for (const [re, label] of MODEL_HINT) if (re.test(head)) return label;
  return 'AI';
}

function detectInboxYear(name: string, fm: string, body: string): number | null {
  const fmYear = fm.match(/^year\s*:\s*((?:19|20)\d{2})\b/m)?.[1];
  if (fmYear) return Number(fmYear);
  const nameYear = name.match(/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/)?.[1];
  if (nameYear) return Number(nameYear);
  const head = body.slice(0, 600);
  const bodyYear =
    head.match(/(?:年份|year)\s*[:：]\s*((?:19|20)\d{2})\b/i)?.[1] ??
    head.match(/^#[^\n]*\b((?:19|20)\d{2})\b/m)?.[1] ??
    head.match(/\(((?:19|20)\d{2})\)/)?.[1];
  return bodyYear ? Number(bodyYear) : null;
}

/** 读拖进来的 .md：提取标题、栏目数、自动识别的模型来源与年份，去掉 frontmatter */
export function readInboxFile(
  name: string,
  text: string
): { file: string; title: string; sections: number; md: string; by: string; year: number | null; excerpt: string } {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  const fm = fmMatch?.[1] ?? '';
  const body = fmMatch ? normalized.slice(fmMatch[0].length) : normalized;
  const head = body.match(/^#\s+(.+)$/m);
  const lines = body
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#') && !l.startsWith('---') && !l.startsWith('|'));
  const rawExcerpt = lines[0]?.replace(/[*_`>#]/g, '').trim() ?? '';
  const excerpt = rawExcerpt.length > 120 ? `${rawExcerpt.slice(0, 120)}…` : rawExcerpt;
  return {
    file: name,
    title: head ? head[1]!.trim() : name.replace(/\.\w+$/, ''),
    sections: (body.match(/^##\s+/gm) ?? []).length,
    md: body,
    by: detectInboxBy(name, fm, body),
    year: detectInboxYear(name, fm, body),
    excerpt
  };
}

/** 从提示词文档里只抽出「## 复制给 AI 的提示词」下面的代码块正文；没有则返回原文 */
export function extractPromptForCopy(text: string): { text: string; extracted: boolean } {
  const src = text.replace(/\r\n/g, '\n');
  const head = /^##[ \t]*复制给[ \t]*AI[ \t]*的提示词[^\n]*$/m.exec(src);
  if (!head) return { text, extracted: false };
  const after = src.slice(head.index + head[0].length);
  const fence = /^[ \t]*```[^\n]*\n([\s\S]*?)\n```[ \t]*(?:\n|$)/m.exec(after);
  const inner = fence?.[1]?.trim();
  return inner ? { text: inner, extracted: true } : { text, extracted: false };
}

/** 新精读的模板（「再读一次」） */
export const newReadingTemplate = (round: number) => `# 第 ${round} 次精读\n\n## 核对清单\n- [ ] \n\n## 我自己发现的细节\n\n## 想法\n`;

export const clone = <T,>(value: T): T => structuredClone(value);
export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
export const isPaperId = (id: string) => id.startsWith('论文/');

const cloneLinks = (links: V2Link[]): V2Link[] => links.map(l => ({ ...l }));

/** 轻量复制 Model：共享不可变的精读正文字符串（r.md），避免每次微操深拷贝几 MB 正文 */
export function cloneModel(m: Model): Model {
  const boards: Record<string, V2Board> = {};
  for (const [k, b] of Object.entries(m.boards)) {
    const nodes: Record<string, [number, number]> = {};
    for (const [nid, pos] of Object.entries(b.nodes)) nodes[nid] = [pos[0], pos[1]];
    boards[k] = { ...b, nodes, groups: b.groups.map(g => ({ ...g })) };
  }
  return {
    root: m.root,
    today: m.today,
    trees: m.trees.map(t => ({ ...t })),
    papers: m.papers.map(p => ({ ...p, trees: [...p.trees], kw: [...p.kw], links: cloneLinks(p.links) })),
    readings: m.readings.map(r => ({ ...r, links: cloneLinks(r.links), checked: [...r.checked] })),
    notes: m.notes.map(n => ({ ...n, trees: [...n.trees], links: cloneLinks(n.links) })),
    questions: m.questions.map(q => ({ ...q })),
    boards
  };
}

export function readingEqual(a: V2Reading | undefined, b: V2Reading | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.paper === b.paper &&
    a.paperName === b.paperName &&
    a.round === b.round &&
    a.by === b.by &&
    a.date === b.date &&
    a.file === b.file &&
    a.extra === b.extra &&
    a.md === b.md &&
    same(a.checked, b.checked) &&
    same(a.links, b.links)
  );
}

export type SliceName = 'trees' | 'papers' | 'readings' | 'notes' | 'questions' | 'boards';
export type ItemDiff<T> = { id: string; before: T | null; after: T | null };
export type BoardDiff = { tree: string; before: V2Board | null; after: V2Board | null };
export type ModelPatch = {
  slices: SliceName[];
  trees?: { before: V2Tree[]; after: V2Tree[] };
  papers?: ItemDiff<V2Paper>[];
  readings?: ItemDiff<V2Reading>[];
  notes?: ItemDiff<V2Note>[];
  questions?: { before: V2Question[]; after: V2Question[] };
  boards?: BoardDiff[];
};

function diffById<T extends { id: string }>(
  before: T[],
  after: T[],
  eq: (a: T, b: T) => boolean = same
): ItemDiff<T>[] {
  const old = new Map(before.map(x => [x.id, x]));
  const cur = new Map(after.map(x => [x.id, x]));
  const diffs: ItemDiff<T>[] = [];
  for (const x of before) {
    const y = cur.get(x.id);
    if (!y) diffs.push({ id: x.id, before: x, after: null });
    else if (!eq(x, y)) diffs.push({ id: x.id, before: x, after: y });
  }
  for (const y of after) {
    if (!old.has(y.id)) diffs.push({ id: y.id, before: null, after: y });
  }
  return diffs;
}

function applyItemDiffs<T extends { id: string }>(base: T[], diffs: ItemDiff<T>[], dir: 'undo' | 'redo'): T[] {
  const map = new Map(base.map(x => [x.id, x]));
  for (const d of diffs) {
    const val = dir === 'undo' ? d.before : d.after;
    if (val === null) map.delete(d.id);
    else map.set(d.id, val);
  }
  return [...map.values()];
}

export function modelPatch(before: Model, after: Model): ModelPatch | null {
  const slices: SliceName[] = [];
  const patch: ModelPatch = { slices };
  if (!same(before.trees, after.trees)) {
    slices.push('trees');
    patch.trees = { before: before.trees, after: after.trees };
  }
  const papers = diffById(before.papers, after.papers);
  if (papers.length) {
    slices.push('papers');
    patch.papers = papers;
  }
  const readings = diffById(before.readings, after.readings, readingEqual);
  if (readings.length) {
    slices.push('readings');
    patch.readings = readings;
  }
  const notes = diffById(before.notes, after.notes);
  if (notes.length) {
    slices.push('notes');
    patch.notes = notes;
  }
  if (!same(before.questions, after.questions)) {
    slices.push('questions');
    patch.questions = { before: before.questions, after: after.questions };
  }
  const boardDiffs: BoardDiff[] = [];
  const treeKeys = new Set([...Object.keys(before.boards), ...Object.keys(after.boards)]);
  for (const tree of treeKeys) {
    const a = before.boards[tree] ?? null;
    const b = after.boards[tree] ?? null;
    if (!same(a, b)) boardDiffs.push({ tree, before: a, after: b });
  }
  if (boardDiffs.length) {
    slices.push('boards');
    patch.boards = boardDiffs;
  }
  return slices.length ? patch : null;
}

export function applyModelPatch(base: Model, patch: ModelPatch, dir: 'undo' | 'redo'): Model {
  const next: Model = { ...base };
  if (patch.trees) next.trees = dir === 'undo' ? patch.trees.before : patch.trees.after;
  if (patch.papers) next.papers = applyItemDiffs(base.papers, patch.papers, dir);
  if (patch.readings) next.readings = applyItemDiffs(base.readings, patch.readings, dir);
  if (patch.notes) next.notes = applyItemDiffs(base.notes, patch.notes, dir);
  if (patch.questions) next.questions = dir === 'undo' ? patch.questions.before : patch.questions.after;
  if (patch.boards) {
    const boards = { ...base.boards };
    for (const d of patch.boards) {
      const val = dir === 'undo' ? d.before : d.after;
      if (val === null) delete boards[d.tree];
      else boards[d.tree] = val;
    }
    next.boards = boards;
  }
  return next;
}

export function changedModelSlices(before: Model, after: Model): Set<SliceName> {
  const patch = modelPatch(before, after);
  return new Set(patch ? patch.slices : []);
}

/* ---------------- 阅读状态 / 目录与术语假设速查 / 全库搜索（T9） ---------------- */
export const PAPER_STATUS_LIST: [PaperStatus, string][] = [
  ['unread', '未读'],
  ['skimmed', '已通读'],
  ['deep', '已精读'],
  ['verified', '已核对']
];

export function paperStatus(m: Model, p: V2Paper): PaperStatus {
  if (p.status === 'unread' || p.status === 'skimmed' || p.status === 'deep' || p.status === 'verified') {
    return p.status;
  }
  return ixOf(m).readings(p.id).length > 0 ? 'deep' : 'unread';
}

export function isWarningPaper(p: V2Paper): boolean {
  return /预警|撤稿|retract/i.test(`${p.title} ${p.short} ${p.venue} ${p.kw.join(' ')} ${p.extra ?? ''}`);
}

export type TocHeading = { id: string; level: 2 | 3; text: string };
export function extractToc(mdText: string): TocHeading[] {
  const lines = mdText.replace(/\r\n/g, '\n').split('\n');
  const out: TocHeading[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^[ \t]*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{2,3})[ \t]+(.+?)[ \t]*#*$/.exec(line);
    if (!m) continue;
    const clean = m[2]!.replace(/\*\*|`|\*|<!--[\s\S]*?-->/g, '').trim();
    if (!clean) continue;
    out.push({
      id: `sec-${out.length}`,
      level: m[1]!.length as 2 | 3,
      text: clean
    });
  }
  return out;
}

export function extractGlossaryAndHyps(mdText: string): { terms: string[]; hyps: string[] } {
  const lines = mdText.replace(/\r\n/g, '\n').split('\n');
  const terms: string[] = [];
  const hyps: string[] = [];
  const seenT = new Set<string>();
  const seenH = new Set<string>();
  let sec = '';
  let inFence = false;
  for (const raw of lines) {
    if (/^[ \t]*(```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const h = /^#{2,3}[ \t]+(.+)$/.exec(raw);
    if (h) {
      sec = h[1]!.trim();
      continue;
    }
    const line = raw.replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/, '').replace(/\*\*/g, '').trim();
    if (!line || line === '无' || line.startsWith('|---') || line.startsWith('<!--')) continue;
    if (/术语/.test(sec) && terms.length < 30 && !seenT.has(line)) {
      seenT.add(line);
      terms.push(line);
      continue;
    }
    const looksHyp = /^(?:H\d+[a-z]?|RQ\d+)\b/i.test(line) || (/假设|研究问题/.test(sec) && line.length >= 6 && !/^研究目的/.test(line));
    if (looksHyp && hyps.length < 30 && !seenH.has(line)) {
      seenH.add(line);
      hyps.push(line);
    }
  }
  return { terms, hyps };
}

export type SearchHit = {
  kind: 'paper' | 'reading' | 'question' | 'annotation' | 'note';
  id: string;
  paperId?: string;
  readingId?: string;
  title: string;
  subtitle: string;
  snippet: string;
};

// 用批注模块的同一套规则排除已独立索引的批注，保留自由笔记和后续章节。原文不改。
const searchBodies = new WeakMap<V2Reading, string>();
function searchableBody(r: V2Reading): string {
  const cached = searchBodies.get(r);
  if (cached !== undefined) return cached;
  const text = stripAnnIds(readingAnns(r).length ? writeAnnotations(r.md, []) : r.md);
  searchBodies.set(r, text);
  return text;
}

function makeSnippet(text: string, tokens: string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase();
  let at = -1;
  for (const tok of tokens) {
    const idx = lower.indexOf(tok);
    if (idx >= 0 && (at < 0 || idx < at)) at = idx;
  }
  if (at < 0) return flat.slice(0, 90);
  const start = Math.max(0, at - 28);
  const end = Math.min(flat.length, at + 64);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

export function globalSearch(m: Model, query: string, limit = 30): SearchHit[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const hasAll = (hay: string) => {
    const low = hay.toLowerCase();
    return tokens.every(t => low.includes(t));
  };
  const ix = ixOf(m);
  const hits: SearchHit[] = [];

  for (const p of m.papers) {
    const hay = `${p.title} ${p.en} ${p.short} ${p.venue} ${p.kw.join(' ')} ${p.year ?? ''}`;
    if (!hasAll(hay)) continue;
    hits.push({
      kind: 'paper',
      id: p.id,
      paperId: p.id,
      title: p.title,
      subtitle: `条目 · ${p.short}${p.year ? ` (${p.year})` : ''}`,
      snippet: [p.venue, p.kw.join('、')].filter(Boolean).join(' · ') || p.en
    });
    if (hits.length >= limit) return hits;
  }

  for (const r of m.readings) {
    const body = searchableBody(r);
    if (!hasAll(body)) continue;
    const p = ix.paper.get(r.paper);
    hits.push({
      kind: 'reading',
      id: r.id,
      paperId: r.paper,
      readingId: r.id,
      title: `${p?.short ?? r.paper} · 第 ${r.round} 次精读（${r.by}）`,
      subtitle: `精读正文 · ${p?.title ?? ''}`,
      snippet: makeSnippet(body, tokens)
    });
    if (hits.length >= limit) return hits;
  }

  for (const q of m.questions) {
    const hay = `${q.text} ${q.quote} ${q.answer}`;
    if (!hasAll(hay)) continue;
    const p = ix.paper.get(q.paper);
    hits.push({
      kind: 'question',
      id: q.id,
      paperId: q.paper || undefined,
      readingId: q.reading || undefined,
      title: q.text,
      subtitle: `问题 · ${q.status === 'done' ? '已答' : '待问'}${p ? ` · ${p.short}` : ''}`,
      snippet: makeSnippet(q.answer || q.quote, tokens)
    });
    if (hits.length >= limit) return hits;
  }

  for (const r of m.readings) {
    const p = ix.paper.get(r.paper);
    for (const a of readingAnns(r)) {
      const hay = `${a.text} ${a.quote}`;
      if (!hasAll(hay)) continue;
      hits.push({
        kind: 'annotation',
        id: a.id,
        paperId: r.paper,
        readingId: r.id,
        title: a.text || a.quote,
        subtitle: `划词笔记 · ${p?.short ?? ''} · 第 ${r.round} 次精读`,
        snippet: a.text ? makeSnippet(a.quote, tokens) : ''
      });
      if (hits.length >= limit) return hits;
    }
  }

  for (const n of m.notes) {
    const hay = `${n.title} ${n.body ?? ''}`;
    if (!hasAll(hay)) continue;
    hits.push({
      kind: 'note',
      id: n.id,
      title: n.title,
      subtitle: n.kind === 'idea' ? '想法' : '日志',
      snippet: makeSnippet(n.body || n.title, tokens)
    });
    if (hits.length >= limit) return hits;
  }

  return hits;
}

/* ---------------- 横向对比（T10） ---------------- */
export const compareFields = ['question', 'claim', 'theory', 'method', 'limits'] as const;
type CompareField = typeof compareFields[number];
type CompareSource = { readingId: string; round: number; by: string; heading: string };
export type CompareRow = Record<CompareField, string> & {
  paperId: string;
  title: string;
  short: string;
  year: number | null;
  venue: string;
  sources: Partial<Record<CompareField, CompareSource>>;
};

// 只认对应该列的栏目。尤其不能把「我自己发现的细节」当成作者的发现。
const compareHeadings: Record<CompareField, RegExp> = {
  question: /^(?:作者想弄清|想弄清|研究问题|研究目的|RQ(?:s|\d+)?\b|research\s+questions?\b)/i,
  claim: /^(?:核心(?:主张|观点|论点|结论|发现)|作者主张|主要(?:结论|发现|结果)|研究(?:结论|发现|结果)|最重要的发现|结论|三句话|(?:发现|观点|主张)$|(?:main |key )?(?:claims?|findings?|conclusions?)\b)/i,
  theory: /^(?:(?:这篇论文的|提出的)?理论|(?:研究|概念|分析)?框架|机制|中介机制|作用机制|视角|theory\b|framework\b|mechanisms?\b)/i,
  method: /^(?:研究怎么做的|研究方法|偷方法|方法|设计[与和]流程|(?:研究|实验)设计|样本|数据|methods?\b|design\b|sample\b)/i,
  limits: /^(?:(?:研究|作者自己说的)?局限|实质问题|前提|不足|边界|文章没明说、但推理依赖的前提|limitations?\b|weakness(?:es)?\b|caveats?\b)/i
};

type MdSection = { heading: string; body: string };

function splitReadingSections(mdText: string): MdSection[] {
  const out: MdSection[] = [];
  let section: MdSection | undefined;
  let skip = false;
  for (const token of markdown.lexer(mdText)) {
    if (token.type === 'heading') {
      const heading = token.text.replace(/\*\*|`|\*/g, '').replace(/^\s*\d+(?:\.\d+)*[.、）)]?\s*/, '').trim();
      if (token.depth <= 2) skip = /^(?:我的|个人|我自己|想法|迁移|批注|核对清单|元数据|引用|参考文献|文献信息)/.test(heading);
      section = undefined;
      if (!skip && (token.depth === 2 || token.depth === 3)) {
        section = { heading, body: '' };
        out.push(section);
      }
      continue;
    }
    if (!section || !['list', 'paragraph', 'table', 'blockquote'].includes(token.type)) continue;
    // 温室自带的精读模板把问题和主张放在同一张表里，按左列分开取值。
    if (section.heading === '立论地图' && token.type === 'table') {
      for (const [label, value] of (token as Tokens.Table).rows) {
        const heading = label?.text.replace(/\*\*/g, '').trim() ?? '';
        if (value && /^(?:作者想弄清|作者主张|研究问题|核心结论)/.test(heading)) {
          out.push({ heading, body: value.text });
        }
      }
    } else if (/^(?:这项研究要回答什么|结果和值得注意的地方)/.test(section.heading)) {
      for (const line of token.raw.split('\n')) {
        const match = /^\s*(?:[-*+]\s+)?(研究问题|理论|作者自己说的局限|文章没明说、但推理依赖的前提)[：:]\s*(.+)/.exec(line.replace(/\*\*/g, ''));
        if (match) out.push({ heading: match[1]!, body: match[2]! });
      }
    } else {
      section.body += token.raw + '\n';
    }
  }
  return out;
}

function summarizeCompareBody(body: string, maxLen = 200): string {
  const lines = body
    .split('\n')
    .map(l =>
      l
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+(?:\[[ xX]\][ \t]*)?/, '')
        .replace(/\*\*|__|\*|`/g, '')
        .replace(/〔\s*pp?\.\s*[^〕]+〕/gi, '')
        .trim()
    )
    .filter(l => l && !/^[-—|:….\s]+$/.test(l) && !/^(?:无|暂无|未填写|未写|还没写|尚未填写|待填|待补充|待补|TODO|N\/A)[。.!！]?$|^还没写[，,]\s*点「再读一次」/i.test(l));
  const joined = lines.join(' ').replace(/\s+/g, ' ').trim();
  if (!joined) return '';
  return joined.length > maxLen ? `${joined.slice(0, maxLen).trim()}…` : joined;
}

export function extractCompareRow(m: Model, paperId: string): CompareRow {
  const ix = ixOf(m);
  const p = ix.paper.get(paperId);
  const row: CompareRow = {
    paperId,
    title: p?.title || paperId.replace(/^[^/]+\//, ''),
    short: p?.short || '',
    year: p?.year ?? null,
    venue: p?.venue || '',
    question: '—',
    claim: '—',
    theory: p?.kw.length ? `关键词：${p.kw.join('、')}` : '—',
    method: '—',
    limits: '—',
    sources: {}
  };
  // 按列从新到旧取第一项有内容的记录。保留来源，便于从对比表回到对应轮次。
  const readings = ix.readings(paperId);
  for (let i = readings.length - 1; i >= 0; i--) {
    const r = readings[i]!;
    const sections = splitReadingSections(searchableBody(r));
    for (const field of compareFields) {
      if (row.sources[field]) continue;
      for (const { heading, body } of sections) {
        if (!compareHeadings[field].test(heading)) continue;
        const summary = summarizeCompareBody(body);
        if (!summary) continue;
        row[field] = summary;
        row.sources[field] = { readingId: r.id, round: r.round, by: r.by, heading };
        break;
      }
    }
    if (compareFields.every(field => row.sources[field])) break;
  }
  return row;
}

export function exportComparisonMarkdown(rows: CompareRow[]): string {
  const cell = (text: string) => (text || '—').replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ').trim() || '—';
  const lines = [
    `# 论文横向对比（${rows.length} 篇）`,
    '',
    '| 论文 | 年份 / 期刊 | 研究问题 | 核心主张 / 结论 | 理论 / 机制 | 方法 / 样本 | 局限 / 前提 |',
    '|---|---|---|---|---|---|---|'
  ];
  for (const r of rows) {
    const label = r.short && r.short !== r.title ? `${r.short} · ${r.title}` : r.title;
    const meta = [r.year ?? '', r.venue].filter(Boolean).join(' · ') || '—';
    const fields = compareFields.map(field => {
      const src = r.sources[field];
      return src ? `${r[field]}（第 ${src.round} 次精读 · ${src.by} · ${src.heading}）` : r[field];
    });
    lines.push(`| ${[label, meta, ...fields].map(cell).join(' | ')} |`);
  }
  return `${lines.join('\n')}\n`;
}
