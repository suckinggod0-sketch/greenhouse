import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import type {
  GreenhousePreset,
  V2LegacyItem,
  V2Prompt,
  V2Tree
} from '../../shared/contracts';
import { DomainError } from './errors';
import { DEFAULT_PROMPTS, PROMPT_DIR, PROMPT_FILES, PROMPT_HISTORY_DIR } from './prompts';
import { cardToXmind } from './xmind';
import {
  asInt,
  asList,
  BAD_NAME,
  dumpFrontMatter,
  extraFront,
  isoDate,
  parseYaml,
  readText,
  RESERVED_NAME,
  safeStem,
  splitFront,
  splitFrontMatter,
  wikiTarget
} from './yaml-front';

const KIND_DIR = { paper: '论文', reading: '精读', idea: '想法', log: '日志' } as const;
const DIR_KIND: Record<string, keyof typeof KIND_DIR> = { 论文: 'paper', 精读: 'reading', 想法: 'idea', 日志: 'log' };
const QUESTION_DIR = '问题';
const TODO_FILE = '待问.md';
const DONE_FILE = '已答.md';
const BOARD_DIR = '白板';
const PACK_DIR = '打包';
const INBOX_DIR = '收件箱';
const LEGACY_DIR = '导入-主标';
const TREES_FILE = '树.json';
const MAX_FILE_BYTES = 2_000_000;
export const HISTORY_MAX_PER_FILE = 20;

const PRESET_TREES: Record<GreenhousePreset, V2Tree[]> = {
  academic: [
    { id: 'direction-1', name: '研究方向一', color: '#2BE08A' },
    { id: 'methods', name: '理论与方法', color: '#7FB7FF' }
  ],
  learning: [
    { id: 'topic-1', name: '核心主题', color: '#2BE08A' },
    { id: 'practice', name: '案例与项目', color: '#F2C27B' }
  ],
  custom: [{ id: 'main', name: '默认主题', color: '#2BE08A' }]
};
const GROUP_COLORS = ['#7FB7FF', '#C6A8FF', '#2BE08A', '#F2C27B', '#FF8A7A'];

const READING_NAME = /^(.*)-第(\d+)次-(.+)$/;
const QUESTION_HEAD = /^##\s*问(?:\s+([\w-]+)|([A-Za-z0-9_-]*))\s*$/;
const QUESTION_KEY = /^(paper|reading|page|date|quote|text|follow|answer)\s*[:：]\s?(.*)$/;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const TREE_ID = /^[\p{L}\p{N}_-]{1,40}$/u;

const PAPER_KEYS = new Set(['type', 'title', 'en', 'year', 'venue', 'trees', 'pdf', 'kw', 'added', 'status', 'links']);
const VALID_PAPER_STATUS = new Set(['unread', 'skimmed', 'deep', 'verified']);
const READING_KEYS = new Set(['type', 'paper', 'round', 'by', 'date', 'links', 'checked']);
const NOTE_KEYS = new Set(['type', 'title', 'trees', 'date', 'links']);

type MdEntry = {
  folder: string;
  stem: string;
  path: string;
  mtimeMs: number;
  mtimeNs: bigint;
  size: number;
  rel: string;
};

function isInside(root: string, target: string): boolean {
  const r = resolve(root);
  const t = resolve(target);
  const rel = process.platform === 'win32' ? relative(r.toLowerCase(), t.toLowerCase()) : relative(r, t);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function sameOrInside(root: string, target: string): boolean {
  const r = resolve(root);
  const t = resolve(target);
  const rel = process.platform === 'win32' ? relative(r.toLowerCase(), t.toLowerCase()) : relative(r, t);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function toPosixRel(root: string, target: string): string {
  return relative(resolve(root), resolve(target)).replace(/\\/g, '/');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function localYmd(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function localPackStamp(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

function localPromptStamp(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

function localBackupBase(ms: number): string {
  const d = new Date(ms);
  const msPart = String(Math.floor(((ms % 1000) + 1000) % 1000)).padStart(3, '0');
  return `${localPromptStamp(ms)}-${msPart}`;
}

function sha1Hex(data: string | Buffer): string {
  return createHash('sha1').update(data).digest('hex');
}

function atomicWriteBuffer(filePath: string, data: Buffer): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const temp = join(dirname(filePath), `.~${basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  try {
    writeFileSync(temp, data);
    renameSync(temp, filePath);
  } finally {
    if (existsSync(temp)) {
      try {
        unlinkSync(temp);
      } catch { /* ignore */ }
    }
  }
}

export class GreenhouseV2 {
  readonly root: string;
  readonly historyRoot: string;
  readonly vault: string;
  readonly preset: GreenhousePreset;
  readonly maxBackups: number;
  private readonly clockMs: () => number;

  private pdfNames: Map<string, string> | null = null;
  private pdfBuilt = 0;
  private namesCache: Map<string, string> | null = null;
  private readonly parsedCache = new Map<
    string,
    { mtimeNs: bigint; size: number; meta: Record<string, unknown>; body: string; head: string | null }
  >();
  private readonly questionBases = new Map<string, Record<string, unknown>[]>();

  constructor(
    root: string,
    historyRoot: string,
    options: {
      vault?: string;
      clockMs?: () => number;
      preset?: GreenhousePreset;
      maxBackups?: number;
    } = {}
  ) {
    this.root = resolve(root);
    this.historyRoot = join(resolve(historyRoot), 'v2');
    this.vault = resolve(options.vault ?? dirname(this.root));
    this.clockMs = options.clockMs ?? (() => Date.now());
    this.preset = options.preset && options.preset in PRESET_TREES ? options.preset : 'academic';
    this.maxBackups = Math.max(0, Math.trunc(options.maxBackups ?? HISTORY_MAX_PER_FILE));
  }

  private today(): string {
    return localYmd(this.clockMs());
  }

  private pathOf(entityId: string): string {
    const raw = String(entityId || '');
    const slash = raw.indexOf('/');
    const folder = slash >= 0 ? raw.slice(0, slash) : raw;
    const stem = slash >= 0 ? raw.slice(slash + 1) : '';
    if (
      !(folder in DIR_KIND) ||
      !stem ||
      BAD_NAME.test(stem) ||
      stem.replace(/^[\s.]+|[\s.]+$/g, '') === '' ||
      RESERVED_NAME.test(stem)
    ) {
      throw new DomainError('INVALID_PARAMS', '这条记录的 id 不对');
    }
    const target = join(this.root, folder, `${stem}.md`);
    if (!isInside(this.root, target)) throw new DomainError('FORBIDDEN', '只能写进温室笔记文件夹');
    return target;
  }

  private backup(filePath: string): void {
    if (!existsSync(filePath)) return;
    const rel = toPosixRel(this.root, filePath);
    const ext = extname(filePath);
    const stem = basename(filePath, ext);
    const folder = join(this.historyRoot, dirname(rel), stem);
    mkdirSync(folder, { recursive: true });
    const base = localBackupBase(this.clockMs());
    let name = `${base}${ext}`;
    let counter = 1;
    while (existsSync(join(folder, name))) {
      name = `${base}-${counter}${ext}`;
      counter += 1;
    }
    copyFileSync(filePath, join(folder, name));
    if (this.maxBackups > 0) {
      const existing = readdirSync(folder)
        .filter(f => f.toLowerCase().endsWith(ext.toLowerCase()))
        .sort();
      const excess = existing.length - this.maxBackups;
      for (let i = 0; i < excess; i++) {
        try {
          unlinkSync(join(folder, existing[i]!));
        } catch { /* ignore */ }
      }
    }
  }

  private write(filePath: string, text: string): void {
    if (!isInside(this.root, filePath)) throw new DomainError('FORBIDDEN', '只能写进温室笔记文件夹');
    if (existsSync(filePath)) {
      try {
        if (readText(filePath).replace(/\r\n/g, '\n') === text) return;
      } catch { /* overwrite unreadable */ }
      this.backup(filePath);
    }
    atomicWriteBuffer(filePath, Buffer.from(text, 'utf8'));
    this.namesCache = null;
  }

  private remove(filePath: string): void {
    if (!isInside(this.root, filePath)) throw new DomainError('FORBIDDEN', '只能改温室笔记文件夹');
    if (existsSync(filePath)) {
      this.backup(filePath);
      unlinkSync(filePath);
    }
    this.namesCache = null;
  }

  private listing(folder: string): MdEntry[] {
    const dir = join(this.root, folder);
    const out: MdEntry[] = [];
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return out;
    }
    for (const entry of entries) {
      const name = entry.name;
      if (!name.toLowerCase().endsWith('.md') || name.startsWith('.') || name.startsWith('~')) continue;
      if (!entry.isFile()) continue;
      const fullPath = join(dir, name);
      try {
        const st = statSync(fullPath, { bigint: true });
        const size = Number(st.size);
        if (size > MAX_FILE_BYTES) continue;
        const stem = name.slice(0, -3);
        out.push({
          folder,
          stem,
          path: fullPath,
          mtimeMs: Number(st.mtimeMs),
          mtimeNs: st.mtimeNs,
          size,
          rel: `${folder}/${stem}.md`
        });
      } catch {
        continue;
      }
    }
    out.sort((a, b) => a.stem.toLowerCase().localeCompare(b.stem.toLowerCase()));
    return out;
  }

  private front(entry: MdEntry): { meta: Record<string, unknown>; body: string; head: string | null } {
    const hit = this.parsedCache.get(entry.path);
    if (hit && hit.mtimeNs === entry.mtimeNs && hit.size === entry.size) {
      return { meta: hit.meta, body: hit.body, head: hit.head };
    }
    const [head, body] = splitFront(readText(entry.path));
    const meta = head !== null ? parseYaml(head) : {};
    this.parsedCache.set(entry.path, { mtimeNs: entry.mtimeNs, size: entry.size, meta, body, head });
    return { meta, body, head };
  }

  private old(filePath: string): { meta: Record<string, unknown>; body: string; head: string | null } {
    try {
      if (!statSync(filePath).isFile()) return { meta: {}, body: '', head: null };
    } catch {
      return { meta: {}, body: '', head: null };
    }
    const [head, body] = splitFront(readText(filePath));
    return { meta: head !== null ? parseYaml(head) : {}, body, head };
  }

  private extraFor(values: Record<string, unknown>, filePath: string, head: string | null, managed: ReadonlySet<string>): string {
    try {
      if (statSync(filePath).isFile()) return extraFront(head, managed);
    } catch { /* deleted */ }
    return typeof values.extra === 'string' ? extraFront(values.extra, managed) : '';
  }

  trees(): V2Tree[] {
    const file = join(this.root, TREES_FILE);
    if (existsSync(file)) {
      try {
        if (statSync(file).isFile()) {
          const raw = JSON.parse(readText(file));
          const items = raw && !Array.isArray(raw) && typeof raw === 'object' ? raw.trees : raw;
          if (Array.isArray(items)) {
            const out: V2Tree[] = [];
            for (const item of items) {
              if (item && typeof item === 'object' && item.id && item.name) {
                const color = String(item.color || '');
                out.push({
                  id: String(item.id),
                  name: String(item.name),
                  color: HEX_COLOR.test(color) ? color : GROUP_COLORS[out.length % GROUP_COLORS.length]!
                });
              }
            }
            if (out.length) return out;
          }
        }
      } catch { /* fallback to preset */ }
    }
    return PRESET_TREES[this.preset].map(t => ({ ...t }));
  }

  private scanNames(listings?: Record<string, MdEntry[]>): Map<string, string> {
    const names = new Map<string, string>();
    for (const kind of ['reading', 'idea', 'log', 'paper'] as const) {
      const folder = KIND_DIR[kind];
      for (const entry of listings ? listings[folder]! : this.listing(folder)) {
        names.set(entry.stem, `${folder}/${entry.stem}`);
      }
    }
    return names;
  }

  private namesMap(): Map<string, string> {
    if (!this.namesCache) this.namesCache = this.scanNames();
    return this.namesCache;
  }

  load(): Record<string, unknown> {
    const listings: Record<string, MdEntry[]> = {
      [KIND_DIR.paper]: this.listing(KIND_DIR.paper),
      [KIND_DIR.reading]: this.listing(KIND_DIR.reading),
      [KIND_DIR.idea]: this.listing(KIND_DIR.idea),
      [KIND_DIR.log]: this.listing(KIND_DIR.log)
    };
    const names = this.scanNames(listings);
    this.namesCache = names;
    const alive = new Set<string>();
    for (const list of Object.values(listings)) for (const e of list) alive.add(e.path);
    for (const key of this.parsedCache.keys()) {
      if (!alive.has(key)) this.parsedCache.delete(key);
    }

    const trees = this.trees();
    const treeIds = new Set(trees.map(t => t.id));

    const linksOf = (meta: Record<string, unknown>) => {
      const out: { to: string; raw: string; why: string }[] = [];
      for (const item of asList(meta.links)) {
        let target = '';
        let why = '';
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const obj = item as Record<string, unknown>;
          target = wikiTarget(obj.to);
          why = String(obj.why ?? '').trim();
        } else {
          target = wikiTarget(item);
        }
        if (!target) continue;
        out.push({ to: names.get(target) ?? '', raw: target, why: why || '相关' });
      }
      return out;
    };

    const treesOf = (meta: Record<string, unknown>) =>
      asList(meta.trees).map(x => String(x)).filter(x => x.trim().length > 0);

    const papers = listings[KIND_DIR.paper]!.map(entry => {
      const { meta, body, head } = this.front(entry);
      const rawStatus = String(meta.status ?? '').trim();
      const item: Record<string, unknown> = {
        extra: extraFront(head, PAPER_KEYS),
        id: `${KIND_DIR.paper}/${entry.stem}`,
        kind: 'paper',
        short: entry.stem,
        title: String(meta.title || entry.stem),
        en: String(meta.en || ''),
        year: asInt(meta.year),
        venue: String(meta.venue || ''),
        trees: treesOf(meta),
        pdf: String(meta.pdf || ''),
        kw: asList(meta.kw).map(x => String(x)).filter(x => x.trim().length > 0),
        links: linksOf(meta),
        body,
        added: isoDate(meta.added, localYmd(entry.mtimeMs)),
        file: entry.rel
      };
      if (VALID_PAPER_STATUS.has(rawStatus)) item.status = rawStatus;
      return item;
    });

    const readings = listings[KIND_DIR.reading]!.map(entry => {
      const { meta, body, head } = this.front(entry);
      const m = READING_NAME.exec(entry.stem);
      const paperName = wikiTarget(meta.paper) || (m ? m[1]! : '');
      let paperId = names.get(paperName) ?? '';
      if (!paperId.startsWith(`${KIND_DIR.paper}/`)) paperId = '';
      const checked = Array.from(
        new Set(
          asList(meta.checked)
            .map(x => asInt(x))
            .filter((x): x is number => x !== null && x >= 0)
        )
      ).sort((a, b) => a - b);
      return {
        id: `${KIND_DIR.reading}/${entry.stem}`,
        kind: 'reading',
        paper: paperId,
        paperName,
        round: asInt(meta.round) ?? (m ? Number.parseInt(m[2]!, 10) : 1),
        by: String(meta.by || (m ? m[3]! : '我')),
        date: isoDate(meta.date, localYmd(entry.mtimeMs)),
        links: linksOf(meta),
        checked,
        md: body,
        file: entry.rel,
        extra: extraFront(head, READING_KEYS)
      };
    }).sort((a, b) => a.paper.localeCompare(b.paper) || a.round - b.round || a.date.localeCompare(b.date));

    const notes: Record<string, unknown>[] = [];
    for (const kind of ['idea', 'log'] as const) {
      for (const entry of listings[KIND_DIR[kind]]!) {
        const { meta, body, head } = this.front(entry);
        notes.push({
          id: `${KIND_DIR[kind]}/${entry.stem}`,
          kind,
          title: String(meta.title || entry.stem),
          trees: treesOf(meta),
          date: isoDate(meta.date, localYmd(entry.mtimeMs)),
          links: linksOf(meta),
          body,
          file: entry.rel,
          extra: extraFront(head, NOTE_KEYS)
        });
      }
    }
    notes.sort((a, b) => String(a.date).localeCompare(String(b.date)));

    const qstamp = this.questionsStamp();
    const questions = this.readQuestions();
    this.rememberQuestions(qstamp, questions);
    const boards: Record<string, unknown> = {};
    for (const tree of trees) boards[tree.id] = this.readBoard(tree);

    const unknownTrees = Array.from(
      new Set([...papers, ...notes].flatMap(item => item.trees as string[]).filter(t => !treeIds.has(t)))
    ).sort();

    let exists = false;
    try {
      exists = statSync(this.root).isDirectory();
    } catch {
      exists = false;
    }

    return {
      root: this.root,
      exists,
      today: this.today(),
      trees,
      papers,
      readings,
      notes,
      questions,
      questionsStamp: qstamp,
      boards,
      stamp: this.stamp(),
      unknownTrees
    };
  }

  stamp(): string {
    const hash = createHash('sha1');
    for (const folder of [...Object.values(KIND_DIR), QUESTION_DIR, BOARD_DIR]) {
      const dir = join(this.root, folder);
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      const rows: string[] = [];
      for (const entry of entries) {
        if (entry.name.startsWith('.~') || !entry.isFile()) continue;
        try {
          const st = statSync(join(dir, entry.name), { bigint: true });
          rows.push(`${folder}/${entry.name}|${st.mtimeNs}|${st.size}\n`);
        } catch {
          continue;
        }
      }
      rows.sort();
      hash.update(rows.join(''), 'utf8');
    }
    try {
      const st = statSync(join(this.root, TREES_FILE), { bigint: true });
      hash.update(`trees|${st.mtimeNs}|${st.size}`, 'utf8');
    } catch { /* no trees.json */ }
    return hash.digest('hex').slice(0, 16);
  }

  private linkEntries(links: unknown, oldMeta: Record<string, unknown>): { to: string; why: string }[] {
    const out: { to: string; why: string }[] = [];
    const seen = new Set<string>();
    for (const item of Array.isArray(links) ? links : []) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const target = String(obj.to || '');
      const slash = target.indexOf('/');
      const folder = slash >= 0 ? target.slice(0, slash) : target;
      const stem = slash >= 0 ? target.slice(slash + 1) : '';
      const why = String(obj.why ?? '相关').trim().slice(0, 60) || '相关';
      if (!(folder in DIR_KIND) || !stem || seen.has(target)) continue;
      seen.add(target);
      out.push({ to: `[[${stem}]]`, why });
    }
    if (Object.keys(oldMeta).length) {
      const names = this.namesMap();
      for (const item of asList(oldMeta.links)) {
        const isObj = item && typeof item === 'object' && !Array.isArray(item);
        const raw = wikiTarget(isObj ? (item as Record<string, unknown>).to : item);
        if (raw && !names.has(raw)) {
          const why = isObj ? String((item as Record<string, unknown>).why ?? '') : '';
          out.push({ to: `[[${raw}]]`, why: why || '相关' });
        }
      }
    }
    return out;
  }

  private newId(folder: string, stem: string): string {
    let entityId = `${folder}/${stem}`;
    let counter = 2;
    while (existsSync(this.pathOf(entityId))) {
      entityId = `${folder}/${stem} ${counter++}`;
    }
    return entityId;
  }

  savePaper(values: Record<string, unknown>): { id: string; stamp: string } {
    let entityId = String(values.id || '');
    if (!entityId) {
      entityId = this.newId(KIND_DIR.paper, safeStem(values.short || values.title || '新论文', 60));
    }
    if (!entityId.startsWith(`${KIND_DIR.paper}/`)) throw new DomainError('INVALID_PARAMS', '这不是论文');
    const filePath = this.pathOf(entityId);
    const { meta: oldMeta, body: oldBody, head: oldHead } = this.old(filePath);
    const year = asInt(values.year);
    const pairs: [string, unknown][] = [
      ['type', '论文'],
      ['title', String(values.title || basename(filePath, '.md'))],
      ['en', String(values.en || '')],
      ['year', year !== null ? year : ''],
      ['venue', String(values.venue || '')],
      ['trees', asList(values.trees).map(x => String(x))],
      ['pdf', String(values.pdf || '')],
      ['kw', asList(values.kw).map(x => String(x)).filter(x => x.trim().length > 0)],
      ['added', isoDate(values.added, this.today())]
    ];
    const st = String(values.status ?? '').trim();
    if (VALID_PAPER_STATUS.has(st)) pairs.push(['status', st]);
    const links = this.linkEntries(values.links, oldMeta);
    if (links.length) pairs.push(['links', links]);
    const extra = this.extraFor(values, filePath, oldHead, PAPER_KEYS);
    const body = typeof values.body === 'string' ? values.body : oldBody;
    this.write(filePath, dumpFrontMatter(pairs, extra) + body);
    return { id: entityId, stamp: this.stamp() };
  }

  saveReading(values: Record<string, unknown>): { id: string; stamp: string } {
    const paperId = String(values.paper || '');
    if (!paperId.startsWith(`${KIND_DIR.paper}/`)) throw new DomainError('INVALID_PARAMS', '精读要挂在一篇论文上');
    const paperPath = this.pathOf(paperId);
    if (!existsSync(paperPath)) throw new DomainError('NOT_FOUND', '这篇论文还不在论文库里');
    const short = basename(paperPath, '.md');
    const roundNumber = asInt(values.round) ?? 1;
    const by = String(values.by ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || '我';
    const entityId = String(values.id || '') || this.newId(KIND_DIR.reading, `${short}-第${roundNumber}次-${safeStem(by, 20)}`);
    if (!entityId.startsWith(`${KIND_DIR.reading}/`)) throw new DomainError('INVALID_PARAMS', '这不是精读');
    const filePath = this.pathOf(entityId);
    const { meta: oldMeta, body: oldBody, head: oldHead } = this.old(filePath);
    const checked = Array.from(
      new Set(
        asList(values.checked)
          .map(x => asInt(x))
          .filter((x): x is number => x !== null && x >= 0)
      )
    ).sort((a, b) => a - b);
    const pairs: [string, unknown][] = [
      ['type', '精读'],
      ['paper', `[[${short}]]`],
      ['round', roundNumber],
      ['by', by],
      ['date', isoDate(values.date, this.today())]
    ];
    const links = this.linkEntries(values.links, oldMeta);
    if (links.length) pairs.push(['links', links]);
    if (checked.length) pairs.push(['checked', checked]);
    const extra = this.extraFor(values, filePath, oldHead, READING_KEYS);
    const body = typeof values.md === 'string' ? values.md : oldBody;
    this.write(filePath, dumpFrontMatter(pairs, extra) + body);
    return { id: entityId, stamp: this.stamp() };
  }

  saveNote(values: Record<string, unknown>): { id: string; stamp: string } {
    const kind = String(values.kind || 'idea');
    if (kind !== 'idea' && kind !== 'log') throw new DomainError('INVALID_PARAMS', '只能存想法或日志');
    const title = String(values.title ?? '').trim() || (kind === 'idea' ? '新想法' : '新日志');
    const folder = KIND_DIR[kind];
    const entityId = String(values.id || '') || this.newId(folder, safeStem(title));
    if (!entityId.startsWith(`${folder}/`)) throw new DomainError('INVALID_PARAMS', '想法 / 日志的 id 不对');
    const filePath = this.pathOf(entityId);
    const { meta: oldMeta, body: oldBody, head: oldHead } = this.old(filePath);
    const pairs: [string, unknown][] = [
      ['type', folder],
      ['title', title],
      ['trees', asList(values.trees).map(x => String(x))],
      ['date', isoDate(values.date, this.today())]
    ];
    const links = this.linkEntries(values.links, oldMeta);
    if (links.length) pairs.push(['links', links]);
    const extra = this.extraFor(values, filePath, oldHead, NOTE_KEYS);
    const body = typeof values.body === 'string' ? values.body : oldBody || `# ${title}\n`;
    this.write(filePath, dumpFrontMatter(pairs, extra) + body);
    return { id: entityId, stamp: this.stamp() };
  }

  delete(entityId: string): { id: string; stamp: string } {
    this.remove(this.pathOf(entityId));
    return { id: entityId, stamp: this.stamp() };
  }

  private readQuestionFile(filePath: string, status: 'todo' | 'done'): Record<string, unknown>[] {
    try {
      if (!statSync(filePath).isFile()) return [];
    } catch {
      return [];
    }
    const names = this.namesMap();
    const out: Record<string, unknown>[] = [];
    let current: { id: string } | null = null;
    let key: string | null = null;
    let values: Record<string, string[]> = {};

    const flush = () => {
      if (!current) return;
      const fields: Record<string, string> = {};
      for (const [k, lines] of Object.entries(values)) fields[k] = lines.join('\n').trim();
      const text = fields.text || '';
      if (!text && !fields.quote) return;
      const rawPaper = wikiTarget(fields.paper);
      const rawReading = wikiTarget(fields.reading);
      const paper = names.get(rawPaper) ?? '';
      const reading = names.get(rawReading) ?? '';
      const answer = fields.answer || '';
      const ident = current.id || `q${sha1Hex(`${fields.quote || ''}|${text}`).slice(0, 8)}`;
      const resolvedPaper = paper.startsWith(`${KIND_DIR.paper}/`) ? paper : '';
      const resolvedReading = reading.startsWith(`${KIND_DIR.reading}/`) ? reading : '';
      const item: Record<string, unknown> = {
        id: ident,
        paper: resolvedPaper,
        reading: resolvedReading,
        page: asInt(fields.page),
        date: isoDate(fields.date, this.today()),
        quote: fields.quote || '',
        text,
        answer,
        status: status === 'done' || answer ? 'done' : 'todo'
      };
      if (!resolvedPaper && rawPaper) item.paperRaw = rawPaper;
      if (!resolvedReading && rawReading) item.readingRaw = rawReading;
      const follow = String(fields.follow || '').replace(/[^\w-]/g, '').slice(0, 40);
      if (follow) item.follow = follow;
      out.push(item);
    };

    for (const line of readText(filePath).replace(/\r\n/g, '\n').split('\n')) {
      const head = QUESTION_HEAD.exec(line);
      if (head) {
        flush();
        const rawId = head[1] || head[2] || '';
        current = { id: rawId.replace(/[^\w-]/g, '').slice(0, 40) };
        key = null;
        values = {};
        continue;
      }
      if (!current) continue;
      if (key !== 'answer') {
        const match: RegExpExecArray | null = QUESTION_KEY.exec(line);
        if (match && !(match[1]! in values)) {
          key = match[1]!;
          values[key] = [match[2]!];
          continue;
        }
      }
      if (key !== null) values[key]!.push(line);
    }
    flush();
    return out;
  }

  private readQuestions(): Record<string, unknown>[] {
    const folder = join(this.root, QUESTION_DIR);
    const todo = this.readQuestionFile(join(folder, TODO_FILE), 'todo');
    const done = this.readQuestionFile(join(folder, DONE_FILE), 'done');
    const seen = new Set<string>();
    const out: Record<string, unknown>[] = [];
    for (const item of [...done, ...todo]) {
      const id = String(item.id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(item);
    }
    out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return out;
  }

  private questionBlock(item: Record<string, unknown>): string {
    const ref = (entityId: string, raw: string) => {
      const slash = entityId.indexOf('/');
      if (entityId && slash >= 0) return `[[${entityId.slice(slash + 1)}]]`;
      const cleaned = raw.trim();
      return cleaned ? `[[${cleaned}]]` : '';
    };
    const body = (key: string) => {
      const text = String(item[key] ?? '').replace(/\r\n/g, '\n').trim();
      const [first = '', ...rest] = text.split('\n');
      const risky = (line: string) =>
        key === 'answer' ? QUESTION_HEAD.test(line) : QUESTION_HEAD.test(line) || QUESTION_KEY.test(line);
      return [first, ...rest.map(line => (risky(line) ? ` ${line}` : line))].join('\n');
    };
    const page = asInt(item.page);
    const follow = String(item.follow ?? '').replace(/[^\w-]/g, '').slice(0, 40);
    const lines = [
      `## 问 ${String(item.id)}`,
      `paper: ${ref(String(item.paper || ''), String(item.paperRaw || ''))}`,
      `reading: ${ref(String(item.reading || ''), String(item.readingRaw || ''))}`,
      `page: ${page !== null ? page : ''}`,
      `date: ${isoDate(item.date, this.today())}`,
      `quote: ${body('quote')}`,
      `text: ${body('text')}`,
      ...(follow ? [`follow: ${follow}`] : []),
      `answer: ${body('answer')}`
    ];
    return `${lines.map(l => l.replace(/\s+$/, '')).join('\n')}\n`;
  }

  questionsStamp(): string {
    const hash = createHash('sha1');
    for (const name of [TODO_FILE, DONE_FILE]) {
      const p = join(this.root, QUESTION_DIR, name);
      try {
        hash.update(readFileSync(p));
      } catch {
        hash.update('-');
      }
      hash.update('\0');
    }
    return hash.digest('hex').slice(0, 16);
  }

  private rememberQuestions(stamp: string, items: Record<string, unknown>[]): void {
    this.questionBases.set(
      stamp,
      items.map(item => ({ ...item }))
    );
    while (this.questionBases.size > 8) {
      const firstKey = this.questionBases.keys().next().value;
      if (firstKey === undefined) break;
      this.questionBases.delete(firstKey);
    }
  }

  private mergeQuestions(
    mine: Record<string, unknown>[],
    theirs: Record<string, unknown>[],
    base: Record<string, unknown>[] | undefined
  ): Record<string, unknown>[] {
    const fields = ['paper', 'reading', 'page', 'date', 'quote', 'text', 'follow', 'answer', 'status'] as const;
    const b = new Map((base ?? []).map(x => [String(x.id), x]));
    const t = new Map(theirs.map(x => [String(x.id), x]));
    const out: Record<string, unknown>[] = [];
    for (const item of mine) {
      const ident = String(item.id);
      const other = t.get(ident);
      const old = b.get(ident);
      if (!other) {
        if (base && old && fields.every(k => item[k] === old[k])) continue;
        out.push(item);
        continue;
      }
      const merged: Record<string, unknown> = { ...item };
      for (const k of fields) {
        if (base && old && item[k] === old[k]) merged[k] = other[k];
      }
      if (!String(merged.answer ?? '').trim() && String(other.answer ?? '').trim()) {
        merged.answer = other.answer;
        merged.status = 'done';
      }
      out.push(merged);
    }
    const mineIds = new Set(mine.map(x => String(x.id)));
    for (const item of theirs) {
      const ident = String(item.id);
      if (mineIds.has(ident)) continue;
      if (base && b.has(ident)) continue;
      out.push(item);
    }
    return out;
  }

  saveQuestions(questions: unknown[], base?: string): Record<string, unknown> {
    let clean: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    for (const rawItem of questions) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        throw new DomainError('INVALID_PARAMS', '问题格式不对');
      }
      const item = rawItem as Record<string, unknown>;
      let ident = String(item.id ?? '').replace(/[^\w-]/g, '').slice(0, 40);
      if (!ident || seen.has(ident)) {
        ident = `q${sha1Hex(`${clean.length}|${String(item.text ?? '')}|${this.clockMs()}`).slice(0, 8)}`;
      }
      seen.add(ident);
      clean.push({ ...item, id: ident, status: item.status === 'done' ? 'done' : 'todo' });
    }
    let merged = false;
    if (base !== undefined && base !== this.questionsStamp()) {
      clean = this.mergeQuestions(clean, this.readQuestions(), this.questionBases.get(base));
      merged = true;
    }
    const todo = clean.filter(x => x.status === 'todo');
    const done = clean.filter(x => x.status === 'done');
    const folder = join(this.root, QUESTION_DIR);
    const todoHead = '# 待问\n\n精读时选中原文提的问题，一条一个「## 问」。可以让 WorkBuddy 这类助手把答案直接写在 answer: 后面，温室会自己读到。\n\n';
    const doneHead = '# 已答\n\n回答过的问题。\n\n';
    this.write(join(folder, TODO_FILE), todoHead + todo.map(x => this.questionBlock(x)).join('\n'));
    this.write(join(folder, DONE_FILE), doneHead + done.map(x => this.questionBlock(x)).join('\n'));
    const qstamp = this.questionsStamp();
    const written = merged ? this.readQuestions() : clean;
    this.rememberQuestions(qstamp, written);
    const result: Record<string, unknown> = {
      stamp: this.stamp(),
      ids: clean.map(x => String(x.id)),
      questionsStamp: qstamp
    };
    if (merged) result.merged = written;
    return result;
  }

  packName(papers?: { name: string; count: number }[], total?: number): string {
    const stamp = localPackStamp(this.clockMs());
    const list = papers ?? [];
    const named = list.filter(item => String(item.name || '').trim().length > 0);
    const count = total ?? list.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
    let middle = '';
    if (named.length === 1) {
      const label = safeStem(named[0]!.name, 40).replace(/\s+/g, ' ').replace(/^[_ .]+|[_ .]+$/g, '') || '未命名';
      middle = `_${label}`;
    } else if (named.length > 1) {
      middle = `_${named.length}篇`;
    }
    return `打包_${stamp}${middle}_${count}条`;
  }

  savePack(text: string, papers?: { name: string; count: number }[]): Record<string, unknown> {
    const body = `${text.replace(/\r\n/g, '\n').replace(/\n+$/, '')}\n`;
    const total = papers === undefined ? (body.match(/^## 问 \d+\s*$/gm) ?? []).length : undefined;
    const stem = this.packName(papers, total);
    const folder = join(this.root, PACK_DIR);
    mkdirSync(folder, { recursive: true });
    for (let index = 1; index < 1000; index++) {
      const filename = index === 1 ? `${stem}.md` : `${stem}-${index}.md`;
      const target = join(folder, filename);
      if (!isInside(this.root, target)) throw new DomainError('FORBIDDEN', '只能写进温室笔记文件夹');
      try {
        writeFileSync(target, body, { encoding: 'utf8', flag: 'wx' });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
        throw err;
      }
      this.namesCache = null;
      return { path: target, file: toPosixRel(this.root, target), name: filename, stamp: this.stamp() };
    }
    throw new DomainError('CONFLICT', '同名的打包文件太多了，换一分钟再存');
  }

  locate(file: string): { path: string; exists: boolean } {
    const rel = String(file || '').replace(/\\/g, '/');
    if (!rel || rel.startsWith('/') || rel.includes(':') || rel.split('/').some(p => !p || p === '.' || p === '..')) {
      throw new DomainError('INVALID_PARAMS', '文件路径不对');
    }
    const target = join(this.root, rel);
    if (!isInside(this.root, target)) throw new DomainError('FORBIDDEN', '只能打开温室笔记里的文件');
    let exists = false;
    try {
      exists = statSync(target).isFile();
    } catch {
      exists = false;
    }
    return { path: target, exists };
  }

  private promptItem(name: string): V2Prompt {
    const meta = PROMPT_FILES.find(([n]) => n === name);
    const title = meta ? meta[1] : name.slice(0, -3);
    const desc = meta ? meta[2] : '';
    const filePath = join(this.root, PROMPT_DIR, name);
    let exists = false;
    let raw: Buffer = Buffer.alloc(0);
    try {
      const st = statSync(filePath);
      if (st.isFile() && st.size <= MAX_FILE_BYTES) {
        exists = true;
        raw = readFileSync(filePath);
      }
    } catch {
      exists = false;
    }
    return {
      file: `${PROMPT_DIR}/${name}`,
      name: title,
      desc,
      exists,
      text: exists ? readText(filePath).replace(/\r\n/g, '\n') : '',
      hash: exists ? sha1Hex(raw) : '',
      builtin: name in DEFAULT_PROMPTS
    };
  }

  prompts(): Record<string, unknown> {
    const folder = join(this.root, PROMPT_DIR);
    const known = new Set(PROMPT_FILES.map(([n]) => n));
    let extra: string[] = [];
    try {
      if (statSync(folder).isDirectory()) {
        extra = readdirSync(folder, { withFileTypes: true })
          .filter(
            e =>
              e.isFile() &&
              e.name.toLowerCase().endsWith('.md') &&
              !known.has(e.name) &&
              !e.name.startsWith('.') &&
              !e.name.startsWith('~')
          )
          .map(e => e.name)
          .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
      }
    } catch {
      extra = [];
    }
    const items = [...PROMPT_FILES.map(([n]) => n), ...extra].map(n => this.promptItem(n));
    return { dir: folder, root: this.root, history: this.historyRoot, items };
  }

  private promptPath(file: string): string {
    const rel = String(file || '').replace(/\\/g, '/');
    const slash = rel.indexOf('/');
    const folder = slash >= 0 ? rel.slice(0, slash) : rel;
    const name = slash >= 0 ? rel.slice(slash + 1) : '';
    const stem = name.toLowerCase().endsWith('.md') ? name.slice(0, -3) : '';
    if (
      folder !== PROMPT_DIR ||
      !stem ||
      name.includes('/') ||
      BAD_NAME.test(name) ||
      stem.replace(/^[\s.]+|[\s.]+$/g, '') !== stem ||
      RESERVED_NAME.test(stem) ||
      stem.startsWith('.') ||
      stem.startsWith('~')
    ) {
      throw new DomainError('INVALID_PARAMS', '提示词文件名不对');
    }
    const filePath = join(this.root, PROMPT_DIR, name);
    if (!isInside(this.root, filePath)) throw new DomainError('FORBIDDEN', '只能改温室笔记/提示词里的文件');
    return filePath;
  }

  private promptBackup(filePath: string): string {
    if (!existsSync(filePath)) return '';
    try {
      if (!statSync(filePath).isFile()) return '';
    } catch {
      return '';
    }
    const folder = join(this.root, PROMPT_DIR, PROMPT_HISTORY_DIR);
    mkdirSync(folder, { recursive: true });
    const stem = basename(filePath, extname(filePath));
    const base = `${stem}_${localPromptStamp(this.clockMs())}`;
    const raw = readFileSync(filePath);
    for (let index = 1; index < 1000; index++) {
      const target = join(folder, index === 1 ? `${base}.md` : `${base}-${index}.md`);
      try {
        writeFileSync(target, raw, { flag: 'wx' });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
        throw err;
      }
      return toPosixRel(this.root, target);
    }
    throw new DomainError('CONFLICT', '备份文件太多了，过一秒再存');
  }

  savePrompt(file: string, text: string, base?: string, force = false): Record<string, unknown> {
    const filePath = this.promptPath(file);
    const name = basename(filePath);
    const current = this.promptItem(name);
    if (base !== undefined && !force && current.hash !== base) {
      return { ok: false, conflict: true, disk: current };
    }
    const body = text.replace(/\r\n/g, '\n');
    let backup = '';
    if (!current.exists || current.text !== body) {
      backup = this.promptBackup(filePath);
      this.write(filePath, body);
    }
    return { ok: true, item: this.promptItem(name), backup };
  }

  restorePrompt(file: string): { item: V2Prompt; backup: string } {
    const filePath = this.promptPath(file);
    const name = basename(filePath);
    const def = DEFAULT_PROMPTS[name];
    if (def === undefined) throw new DomainError('NOT_FOUND', '这份提示词不是自带的，没有默认版本');
    const result = this.savePrompt(file, def, undefined, true);
    return { item: result.item as V2Prompt, backup: String(result.backup || '') };
  }

  newPrompt(name: string): V2Prompt {
    let stem = String(name || '').trim();
    if (stem.toLowerCase().endsWith('.md')) stem = stem.slice(0, -3);
    stem = safeStem(stem, 60);
    if (stem === PROMPT_HISTORY_DIR || stem.startsWith('.') || stem.startsWith('~')) {
      throw new DomainError('INVALID_PARAMS', '换个名字吧');
    }
    const filePath = this.promptPath(`${PROMPT_DIR}/${stem}.md`);
    mkdirSync(dirname(filePath), { recursive: true });
    try {
      writeFileSync(filePath, `# ${stem}\n\n`, { encoding: 'utf8', flag: 'wx' });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new DomainError('CONFLICT', `已经有一份「${stem}」了`);
      }
      throw err;
    }
    return this.promptItem(basename(filePath));
  }

  locateDir(folder: string): { path: string; exists: boolean } {
    const rel = String(folder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (rel && (rel.includes(':') || rel.split('/').some(p => !p || p === '.' || p === '..'))) {
      throw new DomainError('INVALID_PARAMS', '文件夹路径不对');
    }
    const target = rel ? join(this.root, rel) : this.root;
    if (!sameOrInside(this.root, target)) throw new DomainError('FORBIDDEN', '只能打开温室笔记里的文件夹');
    let exists = false;
    try {
      exists = statSync(target).isDirectory();
    } catch {
      exists = false;
    }
    return { path: target, exists };
  }

  private boardPath(tree: V2Tree): string {
    const target = join(this.root, BOARD_DIR, `${tree.id}.canvas`);
    if (!isInside(this.root, target)) throw new DomainError('FORBIDDEN', '只能写进温室笔记文件夹');
    return target;
  }

  private migrateBoard(tree: V2Tree): string {
    const target = this.boardPath(tree);
    try {
      if (statSync(target).isFile()) return target;
    } catch { /* check old */ }
    const old = join(this.root, BOARD_DIR, `${safeStem(tree.name, 60)}.canvas`);
    if (old !== target && existsSync(old) && isInside(this.root, old)) {
      try {
        if (statSync(old).isFile()) {
          this.backup(old);
          renameSync(old, target);
        }
      } catch {
        return old;
      }
    }
    return target;
  }

  private readBoard(tree: V2Tree): Record<string, unknown> {
    const filePath = this.migrateBoard(tree);
    const nodes: Record<string, [number, number]> = {};
    const groups: Record<string, unknown>[] = [];
    if (existsSync(filePath)) {
      let data: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(readText(filePath));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
      } catch {
        data = {};
      }
      for (const node of Array.isArray(data.nodes) ? data.nodes : []) {
        if (!node || typeof node !== 'object') continue;
        const n = node as Record<string, unknown>;
        const x = Number(n.x ?? 0);
        const y = Number(n.y ?? 0);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (n.type === 'group') {
          const width = Number(n.width ?? 200);
          const height = Number(n.height ?? 120);
          if (!Number.isFinite(width) || !Number.isFinite(height)) continue;
          const color = String(n.color || '');
          groups.push({
            id: String(n.id || `g${groups.length + 1}`),
            x,
            y,
            w: width,
            h: height,
            label: String(n.label || '分组'),
            color: HEX_COLOR.test(color) ? color : GROUP_COLORS[groups.length % GROUP_COLORS.length]!
          });
        } else if (n.type === 'file' && typeof n.file === 'string') {
          const file = n.file.replace(/\\/g, '/');
          if (file.endsWith('.md')) nodes[file.slice(0, -3)] = [x, y];
        } else if (n.type === 'text' && n.id === 'root') {
          nodes.root = [x, y];
        }
      }
    }
    return { tree: tree.id, nodes, groups, file: `${BOARD_DIR}/${basename(filePath)}` };
  }

  saveBoard(
    treeId: string,
    nodes: Record<string, unknown>,
    groups: unknown[],
    links?: unknown[]
  ): { stamp: string; file: string } {
    const tree = this.trees().find(t => t.id === treeId);
    if (!tree) throw new DomainError('NOT_FOUND', '没有这棵树');
    const canvasNodes: Record<string, unknown>[] = [];
    for (let index = 0; index < groups.length; index++) {
      const rawGroup = groups[index];
      if (!rawGroup || typeof rawGroup !== 'object' || Array.isArray(rawGroup)) {
        throw new DomainError('INVALID_PARAMS', '分组格式不对');
      }
      const g = rawGroup as Record<string, unknown>;
      const gx = Number(g.x ?? 0);
      const gy = Number(g.y ?? 0);
      const gw = Number(g.w ?? 200);
      const gh = Number(g.h ?? 120);
      if (![gx, gy, gw, gh].every(Number.isFinite)) throw new DomainError('INVALID_PARAMS', '白板数据不对');
      const color = String(g.color || '');
      canvasNodes.push({
        id: String(g.id || '').replace(/[^\w-]/g, '') || `g${index + 1}`,
        type: 'group',
        label: String(g.label || '分组').slice(0, 60),
        x: Math.round(gx),
        y: Math.round(gy),
        width: Math.max(40, Math.round(gw)),
        height: Math.max(40, Math.round(gh)),
        color: HEX_COLOR.test(color) ? color : GROUP_COLORS[index % GROUP_COLORS.length]!
      });
    }
    const ids = new Set<string>();
    for (const [entityId, pos] of Object.entries(nodes)) {
      if (!Array.isArray(pos) || pos.length !== 2) throw new DomainError('INVALID_PARAMS', '贴纸位置不对');
      const x = Number(pos[0]);
      const y = Number(pos[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new DomainError('INVALID_PARAMS', '白板数据不对');
      if (entityId === 'root') {
        canvasNodes.push({
          id: 'root',
          type: 'text',
          text: `# ${tree.name}`,
          x: Math.round(x),
          y: Math.round(y),
          width: 200,
          height: 60,
          color: tree.color
        });
        continue;
      }
      this.pathOf(entityId);
      ids.add(entityId);
      const isPaper = entityId.startsWith(`${KIND_DIR.paper}/`);
      canvasNodes.push({
        id: entityId,
        type: 'file',
        file: `${entityId}.md`,
        x: Math.round(x),
        y: Math.round(y),
        width: isPaper ? 210 : 190,
        height: isPaper ? 120 : 80
      });
    }
    const edges: Record<string, unknown>[] = [];
    for (let i = 0; i < (links?.length ?? 0); i++) {
      const link = links![i];
      if (link && typeof link === 'object') {
        const l = link as Record<string, unknown>;
        if (typeof l.a === 'string' && typeof l.b === 'string' && ids.has(l.a) && ids.has(l.b)) {
          edges.push({ id: `e${edges.length + 1}`, fromNode: l.a, toNode: l.b, label: String(l.why || '') });
        }
      }
    }
    this.migrateBoard(tree);
    const filePath = this.boardPath(tree);
    this.write(filePath, `${JSON.stringify({ nodes: canvasNodes, edges }, null, 1)}\n`);
    return { stamp: this.stamp(), file: toPosixRel(this.root, filePath) };
  }

  saveTrees(trees: unknown[]): { stamp: string; trees: V2Tree[] } {
    const clean: V2Tree[] = [];
    const seen = new Set<string>();
    for (const rawItem of trees) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        throw new DomainError('INVALID_PARAMS', '树的格式不对');
      }
      const item = rawItem as Record<string, unknown>;
      const ident = String(item.id || '');
      const name = String(item.name || '').trim();
      const color = String(item.color || '');
      if (!TREE_ID.test(ident) || !name || seen.has(ident)) {
        throw new DomainError('INVALID_PARAMS', '树的 id 或名字不对');
      }
      seen.add(ident);
      clean.push({
        id: ident,
        name: name.slice(0, 40),
        color: HEX_COLOR.test(color) ? color : GROUP_COLORS[clean.length % GROUP_COLORS.length]!
      });
    }
    if (!clean.length) throw new DomainError('INVALID_PARAMS', '至少留一棵树');
    this.write(join(this.root, TREES_FILE), `${JSON.stringify(clean, null, 2)}\n`);
    return { stamp: this.stamp(), trees: clean };
  }

  private inboxFilePath(file: string): string {
    const raw = String(file || '').trim();
    if (
      !raw ||
      raw.includes('/') ||
      raw.includes('\\') ||
      raw.includes(':') ||
      raw.includes('..') ||
      BAD_NAME.test(raw) ||
      raw.startsWith('.') ||
      raw.startsWith('~')
    ) {
      throw new DomainError('INVALID_PARAMS', '收件箱文件名不对');
    }
    const ext = extname(raw);
    const stem = basename(raw, ext);
    if (!stem || stem.replace(/^[\s.]+|[\s.]+$/g, '') !== stem || RESERVED_NAME.test(raw)) {
      throw new DomainError('INVALID_PARAMS', '收件箱文件名不对');
    }
    const target = join(this.root, INBOX_DIR, raw);
    if (!isInside(this.root, target)) throw new DomainError('FORBIDDEN', '只能访问温室笔记/收件箱里的文件');
    return target;
  }

  inboxList(): { file: string; text: string; mtime: number }[] {
    const folder = join(this.root, INBOX_DIR);
    let entries;
    try {
      if (!statSync(folder).isDirectory()) return [];
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return [];
    }
    const files: { name: string; path: string; mtime: number }[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith('.') || entry.name.startsWith('~')) continue;
      const ext = extname(entry.name).toLowerCase();
      if (ext !== '.md' && ext !== '.markdown' && ext !== '.txt') continue;
      const fullPath = join(folder, entry.name);
      try {
        const st = statSync(fullPath);
        if (st.size > MAX_FILE_BYTES) continue;
        files.push({ name: entry.name, path: fullPath, mtime: st.mtimeMs / 1000 });
      } catch {
        continue;
      }
    }
    files.sort((a, b) => b.mtime - a.mtime || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return files.map(f => ({
      file: f.name,
      text: readText(f.path).replace(/\r\n/g, '\n'),
      mtime: f.mtime
    }));
  }

  inboxAdd(name: string, text: string): { file: string; text: string; mtime: number } {
    const raw = String(name || '').trim();
    const rawExt = extname(raw).toLowerCase();
    const ext = rawExt === '.md' || rawExt === '.markdown' || rawExt === '.txt' ? rawExt : '.md';
    const rawStem = rawExt ? raw.slice(0, -rawExt.length) : raw;
    const stem = safeStem(rawStem, 80);
    const folder = join(this.root, INBOX_DIR);
    mkdirSync(folder, { recursive: true });
    const body = text.replace(/\r\n/g, '\n');
    for (let index = 1; index < 1000; index++) {
      const filename = index === 1 ? `${stem}${ext}` : `${stem}-${index}${ext}`;
      const target = join(folder, filename);
      if (!isInside(this.root, target)) throw new DomainError('FORBIDDEN', '只能写进温室笔记/收件箱');
      try {
        writeFileSync(target, body, { encoding: 'utf8', flag: 'wx' });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
        throw err;
      }
      const st = statSync(target);
      return { file: filename, text: body, mtime: st.mtimeMs / 1000 };
    }
    throw new DomainError('CONFLICT', '收件箱里同名的文件太多了');
  }

  inboxRemove(file: string): { file: string; removed: boolean } {
    const target = this.inboxFilePath(file);
    try {
      if (!statSync(target).isFile()) return { file: basename(target), removed: false };
    } catch {
      return { file: basename(target), removed: false };
    }
    this.backup(target);
    unlinkSync(target);
    return { file: basename(target), removed: true };
  }

  private legacyTitle(filePath: string, text: string): string {
    const [, body] = splitFront(text);
    const m = /^#\s+(.+)$/m.exec(body);
    return m ? m[1]!.trim().slice(0, 80) : basename(filePath, extname(filePath));
  }

  legacyList(): V2LegacyItem[] {
    const folder = join(this.root, LEGACY_DIR);
    try {
      if (!statSync(folder).isDirectory()) return [];
    } catch {
      return [];
    }
    const ideaDir = join(this.root, KIND_DIR.idea);
    const importedStems = new Set<string>();
    try {
      if (statSync(ideaDir).isDirectory()) {
        for (const e of readdirSync(ideaDir, { withFileTypes: true })) {
          if (e.isFile() && e.name.toLowerCase().endsWith('.md')) importedStems.add(e.name.slice(0, -3).toLowerCase());
        }
      }
    } catch { /* ignore */ }

    const candidates: { fullPath: string; relPosix: string }[] = [];
    const walk = (dir: string, depth: number) => {
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name.startsWith('~')) continue;
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (depth < 1) walk(fullPath, depth + 1);
          continue;
        }
        if (!entry.isFile()) continue;
        const ext = extname(entry.name).toLowerCase();
        if (ext !== '.md' && ext !== '.markdown' && ext !== '.txt') continue;
        try {
          if (statSync(fullPath).size > MAX_FILE_BYTES) continue;
        } catch {
          continue;
        }
        candidates.push({ fullPath, relPosix: toPosixRel(folder, fullPath) });
      }
    };
    walk(folder, 0);
    candidates.sort((a, b) => a.relPosix.toLowerCase().localeCompare(b.relPosix.toLowerCase()));

    return candidates.map(({ fullPath, relPosix }) => {
      const text = readText(fullPath).replace(/\r\n/g, '\n');
      const title = this.legacyTitle(fullPath, text);
      const stemTitle = safeStem(title, 80).toLowerCase();
      const stemFile = safeStem(basename(fullPath, extname(fullPath)), 80).toLowerCase();
      return {
        file: relPosix,
        title,
        imported: importedStems.has(stemTitle) || importedStems.has(stemFile)
      };
    });
  }

  legacyImport(files?: string[], tree = ''): { imported: string[]; count: number; stamp: string } {
    const folder = join(this.root, LEGACY_DIR);
    try {
      if (!statSync(folder).isDirectory()) return { imported: [], count: 0, stamp: this.stamp() };
    } catch {
      return { imported: [], count: 0, stamp: this.stamp() };
    }
    const trees = this.trees();
    const validIds = new Set(trees.map(t => t.id));
    const targetTree = validIds.has(tree) ? tree : trees[0]!.id;
    const targets =
      files === undefined
        ? this.legacyList()
            .filter(item => !item.imported)
            .map(item => item.file)
        : files.map(f => String(f || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''));

    const created: string[] = [];
    for (const rel of targets) {
      if (!rel || rel.includes(':') || rel.includes('..') || rel.startsWith('/')) {
        throw new DomainError('INVALID_PARAMS', '旧笔记文件路径不对');
      }
      const target = join(folder, rel);
      if (!isInside(this.root, target) || !isInside(folder, target)) {
        throw new DomainError('FORBIDDEN', '只能读取温室笔记/导入-主标里的文件');
      }
      try {
        const st = statSync(target);
        if (!st.isFile() || st.size > MAX_FILE_BYTES) continue;
      } catch {
        continue;
      }
      const rawText = readText(target).replace(/\r\n/g, '\n');
      const [, body] = splitFront(rawText);
      const title = this.legacyTitle(target, rawText);
      const saved = this.saveNote({
        kind: 'idea',
        title,
        trees: [targetTree],
        body: body.trim() ? body : `# ${title}\n`
      });
      created.push(saved.id);
    }
    return { imported: created, count: created.length, stamp: this.stamp() };
  }

  pdfPath(entityId: string): { path: string; exists: boolean; name: string } {
    if (!String(entityId).startsWith(`${KIND_DIR.paper}/`)) throw new DomainError('INVALID_PARAMS', '这不是论文');
    const filePath = this.pathOf(entityId);
    let exists = false;
    try {
      exists = statSync(filePath).isFile();
    } catch {
      exists = false;
    }
    if (!exists) throw new DomainError('NOT_FOUND', '这篇论文不在了');
    const [meta] = splitFrontMatter(readText(filePath));
    const raw = String(meta.pdf ?? '').trim();
    if (!raw) return { path: '', exists: false, name: '' };
    const name = basename(raw.replace(/\\/g, '/'));
    if (raw.startsWith('\\\\') || raw.startsWith('//')) {
      return { path: '', exists: false, name };
    }
    let found: string | null = null;
    if (isAbsolute(raw)) {
      try {
        if (statSync(raw).isFile()) found = raw;
      } catch {
        found = null;
      }
    } else {
      for (const base of [this.vault, this.root]) {
        const candidate = join(base, raw);
        try {
          if (statSync(candidate).isFile()) {
            found = candidate;
            break;
          }
        } catch { /* continue */ }
      }
      if (!found) {
        let hit = this.pdfIndex().get(name.toLowerCase());
        if (!hit && performance.now() - this.pdfBuilt > 30_000) {
          this.pdfNames = null;
          hit = this.pdfIndex().get(name.toLowerCase());
        }
        if (hit) found = hit;
      }
    }
    if (found && extname(found).toLowerCase() !== '.pdf') found = null;
    return { path: found ?? '', exists: found !== null, name };
  }

  private pdfIndex(): Map<string, string> {
    if (this.pdfNames) return this.pdfNames;
    const names = new Map<string, string>();
    const deadline = performance.now() + 5000;
    const bases = Array.from(new Set([this.root, this.vault]));
    for (const base of bases) {
      try {
        if (!statSync(base).isDirectory()) continue;
      } catch {
        continue;
      }
      const stack = [base];
      while (stack.length && performance.now() < deadline) {
        const dir = stack.pop()!;
        let entries;
        try {
          entries = readdirSync(dir, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries) {
          if (entry.isSymbolicLink()) continue;
          const fullPath = join(dir, entry.name);
          if (entry.isDirectory()) {
            if (!entry.name.startsWith('.') && entry.name !== 'node_modules' && entry.name !== '__pycache__') {
              stack.push(fullPath);
            }
          } else if (entry.name.toLowerCase().endsWith('.pdf')) {
            const key = entry.name.toLowerCase();
            if (!names.has(key)) names.set(key, fullPath);
          }
        }
      }
    }
    this.pdfNames = names;
    this.pdfBuilt = performance.now();
    return names;
  }

  exportXmind(entityId: string, target: string): { path: string; size: number } {
    const out = resolve(target);
    if (extname(out).toLowerCase() !== '.xmind' || !isAbsolute(target)) {
      throw new DomainError('INVALID_PARAMS', '导出的文件要以 .xmind 结尾');
    }
    let parentOk = false;
    try {
      parentOk = statSync(dirname(out)).isDirectory();
    } catch {
      parentOk = false;
    }
    if (!parentOk) throw new DomainError('NOT_FOUND', '要存的文件夹不存在');
    if (sameOrInside(this.vault, out) && !isInside(this.root, out)) {
      throw new DomainError('FORBIDDEN', '论文目录只读，导出的 XMind 只能存进温室笔记或别的盘');
    }
    const data = this.load();
    const papers = data.papers as Record<string, unknown>[];
    const readings = data.readings as Record<string, unknown>[];
    const notes = data.notes as Record<string, unknown>[];
    const paper = papers.find(p => p.id === entityId);
    if (!paper) throw new DomainError('NOT_FOUND', '这篇论文不在了');

    const secs = readings
      .filter(r => r.paper === entityId)
      .map(r => ({ title: `第 ${String(r.round)} 次精读（${String(r.by)}）`, body: String(r.md || '') }));
    const titles = new Map<string, string>();
    for (const item of [...papers, ...notes]) titles.set(String(item.id), String(item.title));
    const linkLines = ((paper.links as { to: string; raw: string; why: string }[]) || []).map(
      link => `${link.why}：${titles.get(link.to) ?? link.raw}`
    );
    if (linkLines.length) secs.push({ title: '连线', body: linkLines.map(l => `- ${l}`).join('\n') });

    const raw = cardToXmind({
      title: String(paper.title),
      en: String(paper.en || ''),
      type: '论文',
      kw: (paper.kw as string[]) || [],
      file: String(paper.file || ''),
      secs
    });
    atomicWriteBuffer(out, raw);
    return { path: out, size: raw.length };
  }

  filePath(entityId: string): { path: string; exists: boolean } {
    const target = this.pathOf(entityId);
    let exists = false;
    try {
      exists = statSync(target).isFile();
    } catch {
      exists = false;
    }
    return { path: target, exists };
  }
}

export function dispatchV2(book: GreenhouseV2, method: string, params: Record<string, unknown>): unknown {
  const exact = (keys: string[], optional: string[] = []) => {
    const req = new Set(keys);
    const opt = new Set(optional);
    for (const k of req) {
      if (!(k in params)) throw new DomainError('INVALID_PARAMS', 'Invalid method parameters');
    }
    for (const k of Object.keys(params)) {
      if (!req.has(k) && !opt.has(k)) throw new DomainError('INVALID_PARAMS', 'Invalid method parameters');
    }
  };

  const text = (key: string, limit = 500, allowEmpty = false): string => {
    const value = params[key];
    if (typeof value !== 'string' || (!allowEmpty && !value.trim()) || value.length > limit) {
      throw new DomainError('INVALID_PARAMS', `Invalid ${key}`);
    }
    return value;
  };

  const obj = (key: string): Record<string, unknown> => {
    const value = params[key];
    if (!value || typeof value !== 'object' || Array.isArray(value) || JSON.stringify(value).length > 1_500_000) {
      throw new DomainError('INVALID_PARAMS', `Invalid ${key}`);
    }
    return value as Record<string, unknown>;
  };

  const items = (key: string, limit: number): unknown[] => {
    const value = params[key];
    if (!Array.isArray(value) || value.length > limit) throw new DomainError('INVALID_PARAMS', `Invalid ${key}`);
    return value;
  };

  const name = method.slice('greenhouse.v2.'.length);
  switch (name) {
    case 'load':
      exact([]);
      return book.load();
    case 'stamp':
      exact([]);
      return { stamp: book.stamp() };
    case 'savePaper':
      exact(['paper']);
      return book.savePaper(obj('paper'));
    case 'saveReading':
      exact(['reading']);
      return book.saveReading(obj('reading'));
    case 'saveNote':
      exact(['note']);
      return book.saveNote(obj('note'));
    case 'delete':
      exact(['id']);
      return book.delete(text('id', 200));
    case 'saveQuestions': {
      exact(['questions'], ['base']);
      const base = params.base;
      if (base !== undefined && (typeof base !== 'string' || base.length > 64)) {
        throw new DomainError('INVALID_PARAMS', 'Invalid base');
      }
      return book.saveQuestions(items('questions', 5000), base);
    }
    case 'savePack': {
      exact(['text'], ['papers']);
      let papers: { name: string; count: number }[] | undefined;
      if ('papers' in params) {
        papers = [];
        for (const rawItem of items('papers', 500)) {
          if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
            throw new DomainError('INVALID_PARAMS', 'Invalid papers');
          }
          const item = rawItem as Record<string, unknown>;
          const keys = Object.keys(item).sort();
          if (
            keys.length !== 2 ||
            keys[0] !== 'count' ||
            keys[1] !== 'name' ||
            typeof item.name !== 'string' ||
            item.name.length > 200 ||
            !Number.isInteger(item.count) ||
            (item.count as number) < 0 ||
            (item.count as number) > 5000
          ) {
            throw new DomainError('INVALID_PARAMS', 'Invalid papers');
          }
          papers.push({ name: item.name, count: item.count as number });
        }
      }
      return book.savePack(text('text', 2_000_000), papers);
    }
    case 'saveBoard': {
      exact(['tree', 'nodes', 'groups'], ['links']);
      const links = 'links' in params ? items('links', 20000) : undefined;
      return book.saveBoard(text('tree', 40), obj('nodes'), items('groups', 500), links);
    }
    case 'saveTrees':
      exact(['trees']);
      return book.saveTrees(items('trees', 100));
    case 'pdfPath':
      exact(['id']);
      return book.pdfPath(text('id', 200));
    case 'filePath':
      exact(['id']);
      return book.filePath(text('id', 200));
    case 'locate':
      exact(['file']);
      return book.locate(text('file', 300));
    case 'prompts':
      exact([]);
      return book.prompts();
    case 'savePrompt': {
      exact(['file', 'text'], ['base', 'force']);
      const base = params.base;
      if (base !== undefined && (typeof base !== 'string' || base.length > 64)) {
        throw new DomainError('INVALID_PARAMS', 'Invalid base');
      }
      const force = params.force ?? false;
      if (typeof force !== 'boolean') throw new DomainError('INVALID_PARAMS', 'Invalid force');
      return book.savePrompt(text('file', 200), text('text', 2_000_000, true), base, force);
    }
    case 'restorePrompt':
      exact(['file']);
      return book.restorePrompt(text('file', 200));
    case 'newPrompt':
      exact(['name']);
      return book.newPrompt(text('name', 80));
    case 'locateDir':
      exact(['folder']);
      return book.locateDir(text('folder', 300, true));
    case 'inboxList':
      exact([]);
      return book.inboxList();
    case 'inboxAdd':
      exact(['name', 'text']);
      return book.inboxAdd(text('name', 200), text('text', MAX_FILE_BYTES, true));
    case 'inboxRemove':
      exact(['file']);
      return book.inboxRemove(text('file', 200));
    case 'legacyList':
      exact([]);
      return book.legacyList();
    case 'legacyImport': {
      exact([], ['files', 'tree']);
      const files = 'files' in params ? items('files', 500).map(x => String(x)) : undefined;
      const tree = 'tree' in params ? text('tree', 40, true) : '';
      return book.legacyImport(files, tree);
    }
    case 'exportXmind':
      exact(['id', 'path']);
      return book.exportXmind(text('id', 200), text('path', 1000));
    default:
      throw new DomainError('METHOD_NOT_FOUND', `Unknown method: ${method}`);
  }
}
