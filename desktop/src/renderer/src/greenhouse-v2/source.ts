// 温室 v2 的数据来源：有本地后端时走 window.greenhouse；浏览器预览和测试用内存里的示例数据（不读写文件）。
import type { GreenhouseConfig, GreenhouseV2API, V2InboxFile, V2LegacyItem, V2Note, V2Paper, V2Prompt, V2Question, V2Reading, V2Snapshot } from '../../../shared/contracts';
import { allLinks, fromSnapshot, safeStem, same, type Model } from './model';
import SAMPLE from './garden-demo.json';

export type V2Source = GreenhouseV2API;

export type SampleSourceOptions = {
  onboarded?: boolean;
  chosenFolder?: string | null;
  chosenPdf?: string | null;
  legacyItems?: { file: string; title: string; body: string }[];
};

export function createSampleSource(
  seed: V2Snapshot = SAMPLE as unknown as V2Snapshot,
  options: SampleSourceOptions = {}
): V2Source & { snapshot(): V2Snapshot; touchPrompt(file: string, text: string): void; config(): GreenhouseConfig } {
  const data = structuredClone(seed);
  let stamp = 1;
  const packs = new Set<string>();
  let promptRev = 3;
  const cfg: GreenhouseConfig = {
    notesDir: data.root,
    vaultDir: data.root,
    historyDir: '',
    preset: 'academic',
    onboarded: options.onboarded ?? true,
    suggestedNotesDir: data.root,
    notesDirExists: true
  };
  const prompts: V2Prompt[] = [
    { file: '提示词/通读提示词.md', name: '通读提示词', desc: '拿到一批新文献时先用：弄清讲什么、值不值得精读。', exists: true, text: '# 通读提示词\n\n## 复制给 AI 的提示词\n\n```\n（示例数据里的通读提示词正文）\n```', hash: 'h1', builtin: true },
    { file: '提示词/精读提示词_v5.md', name: '精读提示词 v5', desc: '新版默认：立论地图放最前，引言只翻关键句，附研究难度事实表。推荐用这份。', exists: true, text: '# 精读提示词 v5\n\n## 和 v4 比改了什么\n\n| 改了什么 | 为什么改 |\n|---|---|\n| 立论地图 | 测试用 |\n\n## 复制给 AI 的提示词\n\n```\n你是一位耐心的导师，带研究生精读论文。\n```\n', hash: 'hv5', builtin: true },
    { file: '提示词/精读提示词_v4.md', name: '精读提示词 v4', desc: '研究目的和假设放最前，方法每一步讲为什么。旧版留档。', exists: true, text: '# 精读提示词 v4\n\n## 复制给 AI 的提示词\n\n```\n（示例数据里的占位文字）\n```', hash: 'h2', builtin: true },
    { file: '提示词/术语对照.md', name: '术语对照', desc: '和提示词一起发给 AI，所有精读用同一套译名。', exists: false, text: '', hash: '', builtin: true }
  ];
  const inboxFiles: V2InboxFile[] = [];
  const legacyPool = (options.legacyItems ?? []).map(x => ({ ...x, imported: false }));
  const bump = () => ({ stamp: `sample-${++stamp}` });
  const upsert = <T extends { id: string }>(list: T[], item: T) => {
    const i = list.findIndex(x => x.id === item.id);
    if (i >= 0) list[i] = item; else list.push(item);
  };
  return {
    snapshot: () => structuredClone({ ...data, stamp: `sample-${stamp}` }),
    config: () => structuredClone(cfg),
    greenhouseConfigGet: async () => structuredClone(cfg),
    greenhouseConfigSet: async update => {
      if (update.notesDir !== undefined) {
        cfg.notesDir = update.notesDir;
        data.root = update.notesDir;
      }
      if (update.vaultDir !== undefined) cfg.vaultDir = update.vaultDir;
      if (update.preset !== undefined) cfg.preset = update.preset;
      if (update.onboarded !== undefined) cfg.onboarded = update.onboarded;
      bump();
      return structuredClone(cfg);
    },
    greenhouseChooseFolder: async () => (options.chosenFolder !== undefined ? options.chosenFolder : null),
    greenhouseChoosePdf: async () => (options.chosenPdf !== undefined ? options.chosenPdf : null),
    greenhouseV2Load: async () => structuredClone({ ...data, stamp: `sample-${stamp}` }),
    greenhouseV2Stamp: async () => ({ stamp: `sample-${stamp}` }),
    greenhouseV2SavePaper: async paper => { upsert(data.papers, structuredClone(paper) as V2Paper); return { id: paper.id ?? '', ...bump() }; },
    greenhouseV2SaveReading: async reading => { upsert(data.readings, structuredClone(reading) as V2Reading); return { id: reading.id ?? '', ...bump() }; },
    greenhouseV2SaveNote: async note => { upsert(data.notes, structuredClone(note) as V2Note); return { id: note.id ?? '', ...bump() }; },
    greenhouseV2Delete: async id => {
      data.papers = data.papers.filter(x => x.id !== id);
      data.readings = data.readings.filter(x => x.id !== id);
      data.notes = data.notes.filter(x => x.id !== id);
      return { id, ...bump() };
    },
    greenhouseV2SaveQuestions: async questions => { data.questions = structuredClone(questions) as V2Question[]; return { ids: questions.map(q => q.id), ...bump() }; },
    greenhouseV2SaveBoard: async board => { data.boards[board.tree] = { tree: board.tree, nodes: structuredClone(board.nodes), groups: structuredClone(board.groups) }; return { file: `白板/${board.tree}.canvas`, ...bump() }; },
    greenhouseV2SaveTrees: async trees => { data.trees = structuredClone(trees); return { trees, ...bump() }; },
    // 跟后端一样起名、从不覆盖（示例数据里时间固定成 1530）
    greenhouseV2SavePack: async (_text, papers = []) => {
      const named = papers.filter(p => p.name.trim());
      const n = papers.reduce((s, p) => s + p.count, 0);
      const stem = `打包_${data.today}_1530${named.length === 1 ? `_${safeStem(named[0]!.name, 40)}` : named.length > 1 ? `_${named.length}篇` : ''}_${n}条`;
      let name = `${stem}.md`;
      for (let i = 2; packs.has(name); i++) name = `${stem}-${i}.md`;
      packs.add(name);
      return { path: '', file: `打包/${name}`, name, ...bump() };
    },
    greenhouseV2ShowInFolder: async () => false,
    greenhouseV2Pdf: async () => null,
    greenhouseV2OpenPdf: async () => false,
    greenhouseV2OpenInObsidian: async () => false,
    greenhouseV2ExportXmind: async () => null,
    greenhouseV2Prompts: async () => ({ dir: `${data.root}/提示词`, root: data.root, history: cfg.historyDir, items: structuredClone(prompts) }),
    greenhouseV2SavePrompt: async (file, text, base, force) => {
      const item = prompts.find(p => p.file === file);
      if (!item) throw new Error('提示词文件名不对');
      if (base !== undefined && !force && item.hash !== base) return { ok: false, conflict: true, disk: structuredClone(item) };
      const backup = item.exists && item.text !== text ? `提示词/历史/${file.slice(4, -3)}_20261209-153000.md` : '';
      Object.assign(item, { text, exists: true, hash: `h${++promptRev}` });
      return { ok: true, item: structuredClone(item), backup };
    },
    greenhouseV2RestorePrompt: async file => {
      const item = prompts.find(p => p.file === file);
      if (!item?.builtin) throw new Error('这份提示词不是自带的，没有默认版本');
      const backup = item.exists ? `提示词/历史/${file.slice(4, -3)}_20261209-153000.md` : '';
      Object.assign(item, { text: `# ${item.name}\n\n（自带的默认版本）`, exists: true, hash: `h${++promptRev}` });
      return { item: structuredClone(item), backup };
    },
    greenhouseV2NewPrompt: async name => {
      const stem = safeStem(name.replace(/\.md$/i, ''), 60);
      const file = `提示词/${stem}.md`;
      if (prompts.some(p => p.file === file)) throw new Error(`已经有一份「${stem}」了`);
      const item = { file, name: stem, desc: '', exists: true, text: `# ${stem}\n\n`, hash: `h${++promptRev}`, builtin: false };
      prompts.push(item);
      return structuredClone(item);
    },
    /** 测试用：假装文件在外面被改了 */
    touchPrompt: (file: string, text: string) => { const item = prompts.find(p => p.file === file); if (item) Object.assign(item, { text, exists: true, hash: `h${++promptRev}` }); },
    greenhouseV2OpenFolder: async () => false,
    greenhouseV2InboxList: async () => structuredClone(inboxFiles),
    greenhouseV2InboxAdd: async (name, text) => {
      const m = name.match(/(\.(?:md|markdown|txt))$/i);
      const ext = m ? m[1]! : '.md';
      const stem = safeStem(m ? name.slice(0, -ext.length) : name, 80);
      let file = `${stem}${ext}`;
      for (let i = 2; inboxFiles.some(x => x.file === file); i++) file = `${stem}-${i}${ext}`;
      const item: V2InboxFile = { file, text: text.replace(/\r\n/g, '\n'), mtime: Date.now() / 1000 };
      inboxFiles.unshift(item);
      return structuredClone(item);
    },
    greenhouseV2InboxRemove: async file => {
      const idx = inboxFiles.findIndex(x => x.file === file);
      if (idx < 0) return { file, removed: false };
      inboxFiles.splice(idx, 1);
      return { file, removed: true };
    },
    greenhouseV2LegacyList: async (): Promise<V2LegacyItem[]> =>
      legacyPool.map(({ file, title, imported }) => ({ file, title, imported })),
    greenhouseV2LegacyImport: async (files, tree) => {
      const targetTree = tree || data.trees[0]?.id || 'direction-1';
      const chosen = files ? legacyPool.filter(x => files.includes(x.file)) : legacyPool.filter(x => !x.imported);
      const imported: string[] = [];
      for (const item of chosen) {
        const id = `想法/${safeStem(item.title, 40)}`;
        if (!data.notes.some(n => n.id === id)) {
          data.notes.push({
            id,
            kind: 'idea',
            title: item.title,
            trees: [targetTree],
            date: data.today,
            links: [],
            body: item.body
          });
        }
        item.imported = true;
        imported.push(id);
      }
      return { imported, count: imported.length, ...bump() };
    }
  };
}

/** 两份数据之间改了什么，就写哪些文件。撤销 / 重做也走这里，所以文件总跟界面一致。 */
/** 存问题时用：读进来那一刻 待问 / 已答 的指纹；后端发现外面改过、合并了，会把合并后的问题放在 merged 里 */
export type QuestionSync = { base?: string; merged?: V2Question[] };

export async function persistDiff(source: V2Source, before: Model, after: Model, qsync: QuestionSync = {}): Promise<string | null> {
  let stamp: string | null = null;
  const take = (result: { stamp: string }) => { stamp = result.stamp; };
  if (!same(before.trees, after.trees)) take(await source.greenhouseV2SaveTrees(after.trees));
  const kinds: [keyof Pick<Model, 'papers' | 'notes' | 'readings'>, (item: never) => Promise<{ stamp: string }>][] = [
    ['papers', item => source.greenhouseV2SavePaper(item)],
    ['notes', item => source.greenhouseV2SaveNote(item)],
    ['readings', item => source.greenhouseV2SaveReading(item)]
  ];
  // 先存论文（精读要挂在论文上），删的放最后
  const deletes: string[] = [];
  for (const [key, save] of kinds) {
    const old = new Map((before[key] as { id: string }[]).map(item => [item.id, item]));
    const now = new Set<string>();
    for (const item of after[key] as { id: string }[]) {
      now.add(item.id);
      if (!same(old.get(item.id), item)) take(await save(item as never));
    }
    for (const id of old.keys()) if (!now.has(id)) deletes.push(id);
  }
  for (const id of deletes.reverse()) take(await source.greenhouseV2Delete(id));
  if (!same(before.questions, after.questions)) {
    const res = await source.greenhouseV2SaveQuestions(after.questions, qsync.base);
    take(res);
    if (res.questionsStamp) qsync.base = res.questionsStamp;
    if (res.merged) qsync.merged = res.merged;
  }
  // 白板文件里的连线只是给 Obsidian 看的副本：这块白板上的线变了（包括删掉了最后一条）也要重写
  const linksBefore = allLinks(before);
  const linksAfter = allLinks(after);
  const linksChanged = !same(linksBefore, linksAfter);
  const onBoard = (links: typeof linksAfter, nodes: Record<string, unknown> | undefined) =>
    links.filter(l => Boolean(nodes && l.a in nodes && l.b in nodes));
  for (const tree of after.trees) {
    const a = before.boards[tree.id];
    const b = after.boards[tree.id];
    if (!b) continue;
    const links = onBoard(linksAfter, b.nodes);
    if (!same(a, b) || (linksChanged && !same(onBoard(linksBefore, a?.nodes), links))) {
      take(await source.greenhouseV2SaveBoard({ tree: tree.id, nodes: b.nodes, groups: b.groups, links }));
    }
  }
  return stamp;
}
