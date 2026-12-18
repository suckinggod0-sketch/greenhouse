// 温室图标 C（细胞网）→ build/greenhouse.ico（16/24/32/48/64/128/256）。
// 和 src/renderer/src/greenhouse-v2/BrandIcon.tsx 是同一张图。用法：node build/make-icon.mjs
// 小尺寸用 32 位 BMP（安装包的 NSIS 只认这种），256 用 PNG。光栅化借 pdfjs 带进来的 @napi-rs/canvas。
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', 'node_modules', '.pnpm', 'node_modules', 'x.js'));
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const petals = [0, 60, 120, 180, 240, 300].map(a => `<ellipse cx="50" cy="35" rx="11" ry="13.5" transform="rotate(${a} 50 50)"/>`).join('');
// 小图标线条加粗一点，不然 16px 上糊成一团
const svg = stroke => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect x="4" y="4" width="92" height="92" rx="24" fill="#0b3a29"/><g fill="none" stroke="#fff" stroke-width="${stroke}" stroke-linecap="round">${petals}<circle cx="50" cy="50" r="8.5"/></g></svg>`;
const SIZES = [16, 24, 32, 48, 64, 128, 256];

async function raster(size) {
  const img = await loadImage(Buffer.from(svg(size <= 24 ? 7 : size <= 48 ? 6 : 5)));
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);
  return { png: c.toBuffer('image/png'), rgba: ctx.getImageData(0, 0, size, size).data };
}

function bmp(size, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); header.writeInt32LE(size, 4); header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12); header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = ((size - 1 - y) * size + x) * 4, d = (y * size + x) * 4;
      pixels[d] = rgba[s + 2]; pixels[d + 1] = rgba[s + 1]; pixels[d + 2] = rgba[s]; pixels[d + 3] = rgba[s + 3];
    }
  }
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
  return Buffer.concat([header, pixels, mask]);
}

const images = [];
for (const size of SIZES) {
  const { png, rgba } = await raster(size);
  images.push({ size, data: size >= 256 ? png : bmp(size, rgba) });
  if (size === 256) writeFileSync(join(here, 'greenhouse-256.png'), png);
}
const dir = Buffer.alloc(6 + 16 * images.length);
dir.writeUInt16LE(0, 0); dir.writeUInt16LE(1, 2); dir.writeUInt16LE(images.length, 4);
let offset = dir.length;
images.forEach((im, i) => {
  const e = 6 + i * 16;
  dir.writeUInt8(im.size >= 256 ? 0 : im.size, e); dir.writeUInt8(im.size >= 256 ? 0 : im.size, e + 1);
  dir.writeUInt8(0, e + 2); dir.writeUInt8(0, e + 3);
  dir.writeUInt16LE(1, e + 4); dir.writeUInt16LE(32, e + 6);
  dir.writeUInt32LE(im.data.length, e + 8); dir.writeUInt32LE(offset, e + 12);
  offset += im.data.length;
});
const ico = Buffer.concat([dir, ...images.map(im => im.data)]);
writeFileSync(join(here, 'greenhouse.ico'), ico);
console.log(`greenhouse.ico ${ico.length} bytes, sizes ${SIZES.join('/')}`);
