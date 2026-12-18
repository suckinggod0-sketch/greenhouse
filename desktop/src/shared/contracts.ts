export type BackendStatus = {
  state: 'starting' | 'ready' | 'interrupted' | 'readonly';
  message: string;
};

export type WindowVisibility = { shown: boolean; minimized: boolean };
export type WebGLFailure = { reason: string; variant?: 'main'; message?: string };

/* ---------------- 温室 ---------------- */

export type GreenhousePreset = 'academic' | 'learning' | 'custom';

export type GreenhouseConfig = {
  notesDir: string;
  vaultDir: string;
  historyDir: string;
  preset: GreenhousePreset;
  onboarded: boolean;
  suggestedNotesDir: string;
  notesDirExists: boolean;
};

export type GreenhouseConfigUpdate = {
  notesDir?: string;
  vaultDir?: string;
  preset?: GreenhousePreset;
  onboarded?: boolean;
};

/** 导出 .xmind 的结果 */
export type GreenhouseExportResult = { path: string; size: number };

// ---------------------------------------------------------------- 温室 v2「一张网」
export type V2Link = { to: string; raw?: string; why: string };
export type V2Tree = { id: string; name: string; color: string };
export type PaperStatus = 'unread' | 'skimmed' | 'deep' | 'verified';
export type V2Paper = {
  id: string; kind?: 'paper'; short: string; title: string; en: string; year: number | null; venue: string;
  trees: string[]; pdf: string; kw: string[]; links: V2Link[]; body?: string; added: string; file?: string;
  status?: PaperStatus | '';
  /** frontmatter 里温室不管的键（原文），撤销删除时用来把文件原样建回来 */
  extra?: string;
};
export type V2Reading = {
  id: string; kind?: 'reading'; paper: string; paperName?: string; round: number; by: string; date: string;
  links: V2Link[]; checked: number[]; md: string; file?: string; extra?: string;
};
export type V2Note = { id: string; kind: 'idea' | 'log'; title: string; trees: string[]; date: string; links: V2Link[]; body?: string; file?: string; extra?: string };
export type V2Question = {
  id: string; paper: string; reading: string; page: number | null; date: string; quote: string; text: string; answer: string;
  status: 'todo' | 'done';
  /** 追问：接着哪一条问的（问题 id） */
  follow?: string;
  /** 文件里原始写着但没对上已有条目的 [[引用]]，写回时原样保留 */
  paperRaw?: string;
  readingRaw?: string;
};
export type V2Group = { id: string; x: number; y: number; w: number; h: number; label: string; color: string };
export type V2Board = { tree: string; nodes: Record<string, [number, number]>; groups: V2Group[]; file?: string };
export type V2Snapshot = {
  root: string; exists: boolean; today: string; trees: V2Tree[]; papers: V2Paper[]; readings: V2Reading[];
  notes: V2Note[]; questions: V2Question[]; boards: Record<string, V2Board>; stamp: string; unknownTrees?: string[];
  /** 待问.md + 已答.md 的内容指纹：保存问题时带回去，外面改过就先合并再写 */
  questionsStamp?: string;
};
export type V2QuestionsSaved = { stamp: string; ids: string[]; questionsStamp?: string; merged?: V2Question[] };
export type V2Saved = { id: string; stamp: string };
export type V2BoardInput = { tree: string; nodes: Record<string, [number, number]>; groups: V2Group[]; links?: { a: string; b: string; why: string }[] };
export type V2Pdf = { name: string; data: Uint8Array };
/** 打包里的一篇论文：name 是文件名用的短名（Gray2007），空串是没挂论文的问题 */
export type V2PackPaper = { name: string; count: number };
export type V2PackSaved = { path: string; file: string; name?: string; stamp: string };
/** 设置页「系统提示词」：温室笔记/提示词/ 里的 .md。
 * hash 是读到时内容的指纹，保存时带回去，文件在外面改过就先提醒；builtin 表示能「恢复默认」 */
export type V2Prompt = { file: string; name: string; desc: string; exists: boolean; text: string; hash?: string; builtin?: boolean };
export type V2Prompts = { dir: string; root: string; history: string; items: V2Prompt[] };
export type V2InboxFile = { file: string; text: string; mtime?: number };
export type V2LegacyItem = { file: string; title: string; imported: boolean };
/** 保存提示词：conflict 表示文件在外面改过了（没写），disk 是现在磁盘上的内容 */
export type V2PromptSaved =
  | { ok: true; item: V2Prompt; backup: string }
  | { ok: false; conflict: true; disk: V2Prompt };

export interface GreenhouseV2API {
  greenhouseV2Load(): Promise<V2Snapshot>;
  greenhouseV2Stamp(): Promise<{ stamp: string }>;
  greenhouseV2SavePaper(paper: Partial<V2Paper>): Promise<V2Saved>;
  greenhouseV2SaveReading(reading: Partial<V2Reading>): Promise<V2Saved>;
  greenhouseV2SaveNote(note: Partial<V2Note>): Promise<V2Saved>;
  greenhouseV2Delete(id: string): Promise<V2Saved>;
  greenhouseV2SaveQuestions(questions: V2Question[], base?: string): Promise<V2QuestionsSaved>;
  greenhouseV2SaveBoard(board: V2BoardInput): Promise<{ stamp: string; file: string }>;
  greenhouseV2SaveTrees(trees: V2Tree[]): Promise<{ stamp: string; trees: V2Tree[] }>;
  /** 打包好的问题存成 打包/打包_日期_时分_<论文>_<N>条.md（从不覆盖，重名加 -2）；path 是完整路径，name 是文件名 */
  greenhouseV2SavePack(text: string, papers?: V2PackPaper[]): Promise<V2PackSaved>;
  /** 在资源管理器里打开温室笔记里这个文件所在的文件夹（file 是相对温室笔记的路径）；找不到返回 false */
  greenhouseV2ShowInFolder(file: string): Promise<boolean>;
  /** 温室笔记里有文件变了（主进程 fs.watch 通知）；返回取消订阅。没有这个就退回定时检查 */
  onGreenhouseV2Changed?(callback: () => void): () => void;
  /** 论文的 PDF 内容（在温室里看）；找不到返回 null */
  greenhouseV2Pdf(id: string): Promise<V2Pdf | null>;
  /** 用系统关联的程序（WPS）打开 PDF；找不到返回 false */
  greenhouseV2OpenPdf(id: string): Promise<boolean>;
  /** 在 Obsidian 里打开这条记录的 .md */
  greenhouseV2OpenInObsidian(id: string): Promise<boolean>;
  /** 导出论文 + 各次精读 + 连线为 .xmind；取消返回 null */
  greenhouseV2ExportXmind(id: string, title: string): Promise<GreenhouseExportResult | null>;
  /** 设置页：提示词全文、温室笔记和历史备份的位置 */
  greenhouseV2Prompts(): Promise<V2Prompts>;
  /** 把改好的提示词写回原来的 .md（file 是「提示词/xxx.md」）。先把旧版存进 提示词/历史/。
   * base 是读到时的 hash：磁盘上已经不是那份就不写、返回 conflict；force 为 true 时照样覆盖 */
  greenhouseV2SavePrompt(file: string, text: string, base?: string, force?: boolean): Promise<V2PromptSaved>;
  /** 恢复成软件自带的那份（只有三份自带的能恢复），同样先备份 */
  greenhouseV2RestorePrompt(file: string): Promise<{ item: V2Prompt; backup: string }>;
  /** 在 提示词/ 里新建一个 .md；已经有同名的会报错 */
  greenhouseV2NewPrompt(name: string): Promise<V2Prompt>;
  /** 在资源管理器里打开温室笔记里的一个文件夹（空串是温室笔记本身）；不存在返回 false */
  greenhouseV2OpenFolder(folder: string): Promise<boolean>;
  /** 收件箱持久化：读写 温室笔记/收件箱/ */
  greenhouseV2InboxList?(): Promise<V2InboxFile[]>;
  greenhouseV2InboxAdd?(name: string, text: string): Promise<V2InboxFile>;
  greenhouseV2InboxRemove?(file: string): Promise<{ file: string; removed: boolean }>;
  /** 旧版 导入-主标/ 非破坏性迁移 */
  greenhouseV2LegacyList?(): Promise<V2LegacyItem[]>;
  greenhouseV2LegacyImport?(files?: string[], tree?: string): Promise<{ imported: string[]; count: number; stamp: string }>;
  /** 获取/更新本机温室目录与场景模式配置（可选，示例模式可不提供） */
  greenhouseConfigGet?(): Promise<GreenhouseConfig>;
  greenhouseConfigSet?(update: GreenhouseConfigUpdate): Promise<GreenhouseConfig>;
  greenhouseChooseFolder?(title?: string): Promise<string | null>;
  greenhouseChoosePdf?(title?: string): Promise<string | null>;
}

export interface GreenhouseAPI extends GreenhouseV2API {
  greenhouseV2InboxList(): Promise<V2InboxFile[]>;
  greenhouseV2InboxAdd(name: string, text: string): Promise<V2InboxFile>;
  greenhouseV2InboxRemove(file: string): Promise<{ file: string; removed: boolean }>;
  greenhouseV2LegacyList(): Promise<V2LegacyItem[]>;
  greenhouseV2LegacyImport(files?: string[], tree?: string): Promise<{ imported: string[]; count: number; stamp: string }>;
  greenhouseConfigGet(): Promise<GreenhouseConfig>;
  greenhouseConfigSet(update: GreenhouseConfigUpdate): Promise<GreenhouseConfig>;
  greenhouseChooseFolder(title?: string): Promise<string | null>;
  greenhouseChoosePdf(title?: string): Promise<string | null>;
  reportWebGLFailure(value: WebGLFailure): Promise<void>;
  retryBackend(): Promise<void>;
  onBackendStatus(callback: (status: BackendStatus) => void): () => void;
  onWindowVisibility(callback: (value: WindowVisibility) => void): () => void;
  windowMinimize(): Promise<void>;
  windowToggleMaximize(): Promise<void>;
  windowClose(): Promise<void>;
}

export type FocusButlerAPI = GreenhouseAPI;
