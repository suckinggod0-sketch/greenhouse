import { tmpdir } from 'node:os';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, test } from 'vitest';
import { GreenhouseConfigStore } from '../src/main/node-backend/config-store';
import { NodeGreenhouseBackend } from '../src/main/node-backend/index';
import { GreenhouseV2, HISTORY_MAX_PER_FILE } from '../src/main/node-backend/store-v2';

const tempDirs: string[] = [];
function makeTmpDir(prefix = 'gh-node-'): string {
  const base = tmpdir();
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

function unzipEntries(zip: Buffer): Record<string, Buffer> {
  const entries: Record<string, Buffer> = {};
  let offset = 0;
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const method = zip.readUInt16LE(offset + 8);
    const compSize = zip.readUInt32LE(offset + 18);
    const nameLen = zip.readUInt16LE(offset + 26);
    const extraLen = zip.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = zip.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const payload = zip.subarray(dataStart, dataStart + compSize);
    entries[name] = method === 8 ? inflateRawSync(payload) : Buffer.from(payload);
    offset = dataStart + compSize;
  }
  return entries;
}

describe('NodeGreenhouseBackend', () => {
  test('GreenhouseConfigStore handles defaults, env overrides, update, and absolute path validation', () => {
    const root = makeTmpDir();
    const cfgFile = join(root, 'greenhouse-config.json');
    const notesDir = join(root, '温室笔记');
    const store = new GreenhouseConfigStore(cfgFile, {});
    expect(store.get().onboarded).toBe(false);
    expect(store.get().preset).toBe('academic');

    const updated = store.update({ notesDir, preset: 'learning', onboarded: true });
    expect(updated.notesDir).toBe(notesDir);
    expect(updated.preset).toBe('learning');
    expect(updated.onboarded).toBe(true);
    expect(updated.notesDirExists).toBe(true);
    expect(existsSync(cfgFile)).toBe(true);

    expect(() => store.update({ notesDir: 'relative/path' })).toThrow('absolute path');

    const envNotes = join(root, 'env-notes');
    const envStore = new GreenhouseConfigStore(cfgFile, { GREENHOUSE_NOTES_DIR: envNotes });
    expect(envStore.get().notesDir).toBe(envNotes);
    expect(envStore.get().onboarded).toBe(true);
  });

  test('GreenhouseV2 CRUD preserves extra frontmatter, reading status, and rolling 20-backup cap', () => {
    let now = Date.UTC(2026, 11, 16, 10, 0, 0);
    const root = makeTmpDir();
    const notesDir = join(root, '温室笔记');
    const historyDir = join(root, 'history');
    const book = new GreenhouseV2(notesDir, historyDir, { clockMs: () => now });

    mkdirSync(join(notesDir, '论文'), { recursive: true });
    writeFileSync(
      join(notesDir, '论文', 'Gray 2007.md'),
      '---\ntype: 论文\ntitle: 心智感知\nyear: 2007\ndoi: 10.1126/science.1134475\n---\n',
      'utf8'
    );

    const snap1 = book.load();
    const papers1 = snap1.papers as Record<string, unknown>[];
    expect(papers1).toHaveLength(1);
    expect(papers1[0]!.extra).toContain('doi: 10.1126/science.1134475');

    book.savePaper({
      id: '论文/Gray 2007',
      title: '心智感知 Dimensions',
      year: 2007,
      trees: ['direction-1'],
      status: 'deep',
      kw: ['体验', '能动性']
    });
    const readingRes = book.saveReading({
      paper: '论文/Gray 2007',
      round: 1,
      by: '我',
      md: '# 第 1 次精读\n\n## 核心主张\n两维度区分能动性与体验。\n'
    });
    expect(readingRes.id).toBe('精读/Gray 2007-第1次-我');

    book.saveNote({
      kind: 'idea',
      title: '一条测试想法',
      trees: ['direction-1'],
      body: '灵感正文'
    });

    const snap2 = book.load();
    const paper = (snap2.papers as Record<string, unknown>[])[0]!;
    expect(paper.status).toBe('deep');
    expect(paper.extra).toContain('doi: 10.1126/science.1134475');
    expect(snap2.notes as unknown[]).toHaveLength(1);

    // 滚动备份上限：连续覆盖同一篇超过 HISTORY_MAX_PER_FILE 次，只保留最近 20 份
    for (let i = 1; i <= HISTORY_MAX_PER_FILE + 5; i++) {
      now += 1000;
      book.saveNote({
        id: '想法/一条测试想法',
        kind: 'idea',
        title: '一条测试想法',
        body: `第 ${i} 版`
      });
    }
    const backupFolder = join(historyDir, 'v2', '想法', '一条测试想法');
    expect(readdirSync(backupFolder).length).toBe(HISTORY_MAX_PER_FILE);

    book.delete('想法/一条测试想法');
    expect((book.load().notes as unknown[])).toHaveLength(0);
  });

  test('questions preserve raw refs/follow and perform 3-way merge on external edit', () => {
    const now = Date.UTC(2026, 11, 16, 12, 0, 0);
    const root = makeTmpDir();
    const book = new GreenhouseV2(join(root, '温室笔记'), join(root, 'history'), { clockMs: () => now });
    book.savePaper({ id: '论文/P1', title: 'P1', year: 2025 });

    const r1 = book.saveQuestions([
      { id: 'q1', paper: '论文/P1', reading: '', page: 3, date: '2026-12-16', quote: '原句', text: '问题一', answer: '', status: 'todo' },
      { id: 'q2', paper: '', reading: '', paperRaw: '外部引用', readingRaw: '外部精读', follow: 'q1', date: '2026-12-16', quote: 'q', text: '追问', answer: '', status: 'todo' }
    ]);
    const baseStamp = String(r1.questionsStamp);

    // 外部（比如 AI/Obsidian）往 待问.md 里填了 q1 的答案
    const todoFile = join(root, '温室笔记', '问题', '待问.md');
    writeFileSync(
      todoFile,
      [
        '# 待问',
        '',
        '## 问 q1',
        'paper: [[P1]]',
        'page: 3',
        'date: 2026-12-16',
        'quote: 原句',
        'text: 问题一',
        'answer: 外部 AI 已回答',
        '',
        '## 问 q2',
        'paper: [[外部引用]]',
        'reading: [[外部精读]]',
        'date: 2026-12-16',
        'quote: q',
        'text: 追问',
        'follow: q1',
        'answer: ',
        ''
      ].join('\n'),
      'utf8'
    );

    // 温室这边同时又新增了一问 q3，带上旧 baseStamp，触发三方合并保留 q1 外部答案
    const r2 = book.saveQuestions(
      [
        { id: 'q1', paper: '论文/P1', reading: '', page: 3, date: '2026-12-16', quote: '原句', text: '问题一', answer: '', status: 'todo' },
        { id: 'q2', paper: '', reading: '', paperRaw: '外部引用', readingRaw: '外部精读', follow: 'q1', date: '2026-12-16', quote: 'q', text: '追问', answer: '', status: 'todo' },
        { id: 'q3', paper: '论文/P1', reading: '', date: '2026-12-16', quote: '新句', text: '新增问', answer: '', status: 'todo' }
      ],
      baseStamp
    );
    const merged = r2.merged as Record<string, unknown>[];
    expect(merged).toBeDefined();
    expect(merged.find(q => q.id === 'q1')?.answer).toBe('外部 AI 已回答');
    expect(merged.find(q => q.id === 'q1')?.status).toBe('done');
    expect(merged.find(q => q.id === 'q2')?.follow).toBe('q1');
    expect(merged.find(q => q.id === 'q2')?.paperRaw).toBe('外部引用');
    expect(merged.find(q => q.id === 'q3')?.text).toBe('新增问');
  });

  test('savePack, prompts conflict/backup, inbox, legacy migration, boards, pdfPath, and exportXmind work', () => {
    const now = new Date(2026, 11, 16, 15, 30, 0).getTime();
    const root = makeTmpDir();
    const notesDir = join(root, '温室笔记');
    const vaultDir = join(root, 'vault');
    mkdirSync(vaultDir, { recursive: true });
    writeFileSync(join(vaultDir, 'demo.pdf'), '%PDF-1.4\n', 'utf8');

    const book = new GreenhouseV2(notesDir, join(root, 'history'), { vault: vaultDir, clockMs: () => now });

    // savePack 不覆盖
    const p1 = book.savePack('# A\n## 问 1\n', [{ name: 'Gray2007', count: 3 }]);
    const p2 = book.savePack('# B\n## 问 1\n', [{ name: 'Pollen2021', count: 2 }]);
    expect(p1.name).toBe('打包_2026-12-16_1530_Gray2007_3条.md');
    expect(p2.name).toBe('打包_2026-12-16_1530_Pollen2021_2条.md');
    expect(p1.path).not.toBe(p2.path);

    // prompts: restore, save with hash, conflict, force overwrite, newPrompt
    const rest = book.restorePrompt('提示词/精读提示词_v5.md');
    expect(rest.item.text).toContain('精读提示词 v5');
    const savedPrompt = book.savePrompt('提示词/精读提示词_v5.md', '自定义 v5', rest.item.hash, false);
    expect(savedPrompt.ok).toBe(true);
    expect(savedPrompt.backup).toMatch(/^提示词\/历史\//);
    const conflict = book.savePrompt('提示词/精读提示词_v5.md', '过期修改', rest.item.hash, false);
    expect(conflict.ok).toBe(false);
    expect(conflict.conflict).toBe(true);
    const custom = book.newPrompt('审稿意见模板');
    expect(custom.file).toBe('提示词/审稿意见模板.md');

    // inbox
    const addedInbox = book.inboxAdd('Gemini-2025-笔记.md', '# 测试标题\n内容');
    expect(book.inboxList().map(x => x.file)).toContain(addedInbox.file);
    expect(book.inboxRemove(addedInbox.file).removed).toBe(true);

    // legacy import (non-destructive)
    mkdirSync(join(notesDir, '导入-主标', '旧'), { recursive: true });
    const legacySrc = join(notesDir, '导入-主标', '旧', '灵感1.md');
    writeFileSync(legacySrc, '# 来自旧版的思考\n正文。\n', 'utf8');
    expect(book.legacyList()).toEqual([{ file: '旧/灵感1.md', title: '来自旧版的思考', imported: false }]);
    const imp = book.legacyImport();
    expect(imp.count).toBe(1);
    expect(existsSync(legacySrc)).toBe(true);
    expect(book.legacyList()[0]!.imported).toBe(true);

    // trees, board, pdfPath + UNC block, exportXmind
    book.saveTrees([{ id: 'ai', name: 'AI 研究', color: '#2BE08A' }]);
    book.savePaper({ id: '论文/Demo2026', title: 'Demo 论文', en: 'Demo Paper', year: 2026, trees: ['ai'], pdf: 'demo.pdf', kw: ['测试'] });
    book.saveReading({ paper: '论文/Demo2026', round: 1, by: '我', md: '## 发现\n- 有效〔p.1〕\n' });
    const board = book.saveBoard('ai', { '论文/Demo2026': [100, 200] }, [{ id: 'g1', x: 0, y: 0, w: 300, h: 300, label: '组1', color: '#7FB7FF' }]);
    expect(board.file).toBe('白板/ai.canvas');

    expect(book.pdfPath('论文/Demo2026')).toMatchObject({ exists: true, name: 'demo.pdf' });
    book.savePaper({ id: '论文/UncPaper', title: 'UNC', pdf: '\\\\evil-server\\share\\x.pdf' });
    expect(book.pdfPath('论文/UncPaper')).toEqual({ path: '', exists: false, name: 'x.pdf' });

    const outXmind = join(notesDir, 'demo.xmind');
    const exported = book.exportXmind('论文/Demo2026', outXmind);
    expect(exported.size).toBeGreaterThan(100);
    const zipEntries = unzipEntries(readFileSync(outXmind));
    expect(Object.keys(zipEntries).sort()).toEqual(['content.json', 'manifest.json', 'metadata.json']);
    const sheets = JSON.parse(zipEntries['content.json']!.toString('utf8')) as { rootTopic: { title: string } }[];
    expect(sheets[0]!.rootTopic.title).toContain('Demo 论文');
  });

  test('NodeGreenhouseBackend start/request/config.set/shutdown works end-to-end', async () => {
    const root = makeTmpDir();
    const cfgFile = join(root, 'greenhouse-config.json');
    const dirA = join(root, 'notesA');
    const dirB = join(root, 'notesB');
    mkdirSync(dirA, { recursive: true });
    mkdirSync(dirB, { recursive: true });

    const backend = new NodeGreenhouseBackend(() => ({ configFile: cfgFile }));
    await backend.start();
    await backend.request('greenhouse.config.set', { notesDir: dirA, onboarded: true });
    await backend.request('greenhouse.v2.savePaper', { paper: { id: '论文/A', title: '论文 A' } });
    const snapA = await backend.request<{ root: string; papers: unknown[] }>('greenhouse.v2.load');
    expect(snapA.papers).toHaveLength(1);

    await backend.request('greenhouse.config.set', { notesDir: dirB });
    const snapB = await backend.request<{ root: string; papers: unknown[] }>('greenhouse.v2.load');
    expect(snapB.papers).toHaveLength(0);

    await backend.shutdown();
  });
});
