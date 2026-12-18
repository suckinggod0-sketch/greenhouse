import { readFileSync } from 'node:fs';

export const RESERVED_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
export const BAD_NAME = /[\\/:*?"<>|\x00-\x1f]/;
const TOP_KEY = /^([A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff-]*)\s*:/;
const WIKI = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function readText(filePath: string): string {
  const raw = readFileSync(filePath);
  const start = raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf ? 3 : 0;
  const slice = start ? raw.subarray(start) : raw;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(slice);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(raw);
    } catch {
      return new TextDecoder('utf-8').decode(slice);
    }
  }
}

export function safeStem(text: unknown, limit = 80): string {
  let name = String(text ?? '')
    .replace(/[\\/:*?"<>|\r\n\t[\]#^]+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '');
  name = name.replace(/\s+/g, ' ');
  name = (name.slice(0, limit) || '未命名').trim();
  return RESERVED_NAME.test(name) ? `${name}_` : name;
}

function splitInline(body: string): string[] {
  const items: string[] = [];
  let current = '';
  let quote = '';
  let depth = 0;
  for (const ch of body) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '[') depth += 1;
    else if (ch === ']') depth -= 1;
    else if (ch === ',' && depth === 0) {
      items.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  items.push(current);
  return items;
}

function scalar(raw: string): unknown {
  const value = raw.trim();
  if (!value) return '';
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  if (value.startsWith('[[') && value.endsWith(']]')) return value;
  if (value.startsWith('[') && value.endsWith(']')) {
    return splitInline(value.slice(1, -1))
      .filter(item => item.trim().length > 0)
      .map(item => scalar(item));
  }
  if (/^-?\d+$/.test(value)) return Number.parseInt(value, 10);
  if (value === 'null' || value === '~') return null;
  if (value === 'true' || value === 'false') return value === 'true';
  return value;
}

export function splitFront(text: string): [string | null, string] {
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return [null, normalized];
  const end = normalized.indexOf('\n---', 4);
  if (end < 0) return [null, normalized];
  const head = normalized.slice(4, end);
  let rest = normalized.slice(end + 4);
  if (rest.startsWith('\n')) rest = rest.slice(1);
  return [head, rest];
}

export function parseYaml(head: string): Record<string, unknown> {
  const meta: Record<string, unknown> = {};
  const lines = head.split('\n');
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    index += 1;
    const match = /^([A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff-]*)\s*:\s?(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1]!;
    const raw = match[2]!;
    if (raw.trim()) {
      meta[key] = scalar(raw);
      continue;
    }
    const items: unknown[] = [];
    while (
      index < lines.length &&
      (lines[index]!.startsWith(' ') || lines[index]!.startsWith('-')) &&
      lines[index]!.trim()
    ) {
      const rawLine = lines[index]!;
      const itemLine = rawLine.trim();
      index += 1;
      if (!itemLine.startsWith('-')) continue;
      const dash = rawLine.length - rawLine.replace(/^ +/, '').length;
      const content = itemLine.slice(1).trim();
      const pair = /^([\p{L}\p{N}_-]+)\s*:\s?(.*)$/u.exec(content);
      if (!pair || content.startsWith('"') || content.startsWith("'") || content.startsWith('[')) {
        items.push(scalar(content));
        continue;
      }
      const entry: Record<string, unknown> = { [pair[1]!]: scalar(pair[2]!) };
      while (index < lines.length) {
        const sub = /^( +)([\p{L}\p{N}_-]+)\s*:\s?(.*)$/u.exec(lines[index]!);
        if (!sub || sub[1]!.length <= dash) break;
        index += 1;
        entry[sub[2]!] = scalar(sub[3]!);
      }
      items.push(entry);
    }
    meta[key] = items.length ? items : '';
  }
  return meta;
}

export function splitFrontMatter(text: string): [Record<string, unknown>, string] {
  const [head, rest] = splitFront(text);
  return [head !== null ? parseYaml(head) : {}, rest];
}

export function extraFront(head: string | null, managed: ReadonlySet<string>): string {
  if (!head) return '';
  const blocks: [string | null, string[]][] = [];
  for (const line of head.split('\n')) {
    const match = TOP_KEY.exec(line);
    if (match) blocks.push([match[1]!, [line]]);
    else if (blocks.length) blocks[blocks.length - 1]![1].push(line);
    else if (line.trim()) blocks.push([null, [line]]);
  }
  const kept: string[] = [];
  for (const [key, lines] of blocks) {
    if (key && managed.has(key)) continue;
    while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop();
    for (const line of lines) {
      if (!line.startsWith('---')) kept.push(line);
    }
  }
  return kept.join('\n').slice(0, 20_000);
}

function quoteYaml(value: unknown): string {
  if (value === null || value === undefined) return '""';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number' && Number.isInteger(value)) return String(value);
  const text = String(value);
  if (
    text === '' ||
    /[:#[\]{}",'&*!|>%@`]|^\s|\s$|^[-?]|^\d+$/.test(text) ||
    text === 'null' ||
    text === 'true' ||
    text === 'false' ||
    text === '~'
  ) {
    return JSON.stringify(text);
  }
  return text;
}

export function dumpFrontMatter(pairs: readonly [string, unknown][], extra = ''): string {
  const out = ['---'];
  for (const [key, value] of pairs) {
    if (Array.isArray(value)) {
      if (value.length && value.every(item => item && typeof item === 'object' && !Array.isArray(item))) {
        out.push(`${key}:`);
        for (const item of value as Record<string, unknown>[]) {
          let first = true;
          for (const [subKey, subVal] of Object.entries(item)) {
            out.push(`  ${first ? '- ' : '  '}${subKey}: ${quoteYaml(subVal)}`);
            first = false;
          }
        }
      } else {
        out.push(`${key}: [${value.map(item => quoteYaml(item)).join(', ')}]`);
      }
    } else {
      out.push(`${key}: ${quoteYaml(value)}`);
    }
  }
  if (extra.trim()) out.push(extra.replace(/\n+$/, ''));
  out.push('---');
  return `${out.join('\n')}\n`;
}

export function wikiTarget(value: unknown): string {
  const text = String(value ?? '').trim();
  const match = WIKI.exec(text);
  return (match ? match[1]! : text).trim();
}

export function asList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined || value === '') return [];
  return [value];
}

export function asInt(value: unknown): number | null {
  if (typeof value === 'boolean' || value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  const trimmed = String(value).trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function isoDate(value: unknown, fallback: string): string {
  const text = String(value ?? '').trim();
  if (ISO.test(text)) return text;
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  if (match) {
    const y = Number(match[1]).toString().padStart(4, '0');
    const m = Number(match[2]).toString().padStart(2, '0');
    const d = Number(match[3]).toString().padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return fallback;
}
