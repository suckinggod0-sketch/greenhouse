import { randomUUID } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';

type Topic = {
  id: string;
  class: 'topic';
  title: string;
  notes?: { plain: { content: string } };
  children?: { attached: Topic[] };
  structureClass?: string;
};

type XmindSection = { title?: string; body?: string; template?: boolean };
export type XmindCard = {
  title?: string;
  en?: string;
  type?: string;
  kw?: string[];
  file?: string;
  secs?: XmindSection[];
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function writeZip(entries: readonly [string, Buffer][]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  const UTF8_FLAG = 0x0800;

  for (const [name, raw] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const compressed = deflateRawSync(raw);
    const sum = crc32(raw);

    const local = Buffer.allocUnsafe(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0, 12); // mod date
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.allocUnsafe(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    locals.push(local, compressed);
    centrals.push(central);
    offset += local.length + compressed.length;
  }

  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.allocUnsafe(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, ...centrals, eocd]);
}

function makeTopic(title: string, children?: Topic[], note = ''): Topic {
  const value: Topic = {
    id: randomUUID().replace(/-/g, ''),
    class: 'topic',
    title
  };
  if (note.trim()) value.notes = { plain: { content: note } };
  if (children && children.length) value.children = { attached: children };
  return value;
}

function bodyTopics(body: string): Topic[] {
  const roots: Topic[] = [];
  const stack: [number, Topic][] = [];
  for (const raw of body.replace(/\r\n/g, '\n').split('\n')) {
    if (!raw.trim()) continue;
    const expanded = raw.replace(/\t/g, '  ');
    const indent = expanded.length - expanded.replace(/^ +/, '').length;
    let text = raw.replace(/^\s*(?:[-*•]|\d+[.、)])\s+/, '').trim();
    text = text.replace(/^#{1,6}\s*/, '').trim();
    if (!text) continue;
    const topic = makeTopic(text);
    while (stack.length && stack[stack.length - 1]![0] >= indent) stack.pop();
    if (stack.length) {
      const parent = stack[stack.length - 1]![1];
      if (!parent.children) parent.children = { attached: [] };
      parent.children.attached.push(topic);
    } else {
      roots.push(topic);
    }
    stack.push([indent, topic]);
  }
  return roots;
}

export function cardToXmind(card: XmindCard): Buffer {
  const sections: Topic[] = [];
  for (const sec of card.secs ?? []) {
    const body = String(sec.body ?? '');
    if (!body.trim() && sec.template) continue;
    sections.push(makeTopic(String(sec.title || '（无标题）'), bodyTopics(body)));
  }
  let title = String(card.title || '未命名');
  if (card.en) title = `${title}\n${card.en}`;
  const metaLines = [`类型：${card.type ?? ''}`];
  if (card.kw?.length) metaLines.push(`关键词：${card.kw.join('、')}`);
  if (card.file) metaLines.push(`来源：${card.file}`);
  const root = makeTopic(title, sections, metaLines.join('\n'));
  root.structureClass = 'org.xmind.ui.logic.right';
  const sheet = {
    id: randomUUID().replace(/-/g, ''),
    class: 'sheet',
    title: String(card.title || '画布 1'),
    rootTopic: root
  };

  return writeZip([
    ['content.json', Buffer.from(JSON.stringify([sheet]), 'utf8')],
    ['metadata.json', Buffer.from(JSON.stringify({ creator: { name: '温室', version: '1' } }), 'utf8')],
    ['manifest.json', Buffer.from(JSON.stringify({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } }), 'utf8')]
  ]);
}
