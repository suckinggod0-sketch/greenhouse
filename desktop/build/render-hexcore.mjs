// Run with Node from desktop. Add --posters to refresh the low-power images.
// Measure final paint, unobstructed holes and cut faces separately. No artwork input.
import { chromium } from '@playwright/test';
import { build } from 'vite';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const src = new URL('../src/renderer/src/greenhouse-v2/', import.meta.url);
const entry = fileURLToPath(new URL('metalRune.ts', src));
const [bundle] = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  build: { write: false, lib: { entry, name: 'hexcore', formats: ['iife'] } }
});
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-shader-disk-cache']
});
try {
  const page = await browser.newPage({ offline: true });
  await page.addScriptTag({ content: bundle.output.find(c => c.isEntry).code });
  const { rows, images, colors, peaks, tracks } = await page.evaluate(posters => {
    const { prepare, render, home, focal, orbit } = window.hexcore;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw Error('WebGL 2 unavailable');
    const resize = size => {
      canvas.width = canvas.height = size;
      gl.viewport(0, 0, size, size);
    };
    const images = {};
    const scene = prepare(gl);
    if (posters) {
      resize(1280);
      for (const day of [0, 1]) {
        render(gl, scene, home, 0, day);
        const url = canvas.toDataURL('image/webp', .94);
        if (!url.startsWith('data:image/webp;')) throw Error('WebP unavailable');
        images[day ? 'day' : 'night'] = url.split(',')[1];
      }
    }

    const size = 320;
    resize(size);
    const pixels = new Uint8Array(size * size * 4);
    const read = () => {
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.getError()) throw Error('Cannot read WebGL frame');
    };
    const radius = .5 * size * focal * 1.63 / Math.sqrt(home[2] ** 2 - 1.63 ** 2);
    const bands = [[], [], [], []], disc = [], outside = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = x + .5 - size / 2, dy = y + .5 - size / 2;
      const r = Math.hypot(dx, dy) / radius;
      const j = 4 * (y * size + x);
      if (r < 1) {
        disc.push(j);
        bands[r < .45 ? 0 : r < .76 ? 1 : r < .92 ? 2 : 3].push(j);
      } else if (r > 1.12) {
        outside.push({ j, deg: Math.atan2(dy, dx) * 180 / Math.PI });
      }
    }
    const colors = [], peaks = [];
    for (const day of [1, 0]) for (const angle of [0, 180]) {
      const clock = angle * orbit / 360;
      render(gl, scene, [angle * Math.PI / 180, 0, home[2], 0, 0], clock, day);
      read();
      const luma = j => .2126 * pixels[j] + .7152 * pixels[j+1] + .0722 * pixels[j+2];
      const amount = (set, fn) => set.filter(fn).length / set.length;
      colors.push({
        day, angle, dark: amount(disc, j => luma(j) < 100),
        bright: amount(disc, j => luma(j) >= 175),
        reflected: amount(bands[3], j => luma(j) >= 175),
        pink: amount(disc, j => pixels[j] > 160 && pixels[j] > pixels[j+1]+42 && pixels[j] > pixels[j+2]+7)
      });
      if (angle === 0 && day) {
        for (const target of [17, 76, 165]) {
          peaks.push(outside.filter(({j, deg}) => Math.abs(deg-target)<10 && pixels[j+3]>100).length);
        }
      }
    }
    scene.dispose();

    // R marks all shell material, G marks the surface excluding cut walls.
    const matte = prepare(gl, `
      uniform vec3 cam;
      in vec3 P;
      in vec2 cut;
      out vec4 color;
      void main() {
        if(dot(P,vec3(0.,0.,cam.z)-P)<0.) discard;
        color=vec4(1.,float(cut.x<=0.),0.,1.);
      }`);
    const shell = { ...matte, layers: matte.layers.slice(0, 1) };
    const opening = (set, channel = 0) =>
      set.reduce((count, j) => count + Number(pixels[j + channel] < 128), 0) / set.length;
    const rows = [], tracks = [];
    // Follow the large upright petal from the first design view. Its centroid
    // must travel with the shell, including roll, and vacate its starting pixel.
    const x = (400-328)/211, y = (332-312)/211, d = home[2]/1.63;
    const s = Math.sqrt(d*d-1)/(d+Math.sqrt(1-x*x-y*y));
    const z = Math.sqrt(1-s*s*(x*x+y*y));
    const openAt = (u, v) => pixels[4*(Math.floor(size/2+v)*size+Math.floor(size/2+u))] < 128;
    for (const pitch of [home[1], .73, -.73, 1.53, -1.53]) {
      for (let angle = 0; angle < 360; angle += 5) {
        const yaw = angle * Math.PI / 180;
        render(gl, shell, [yaw, pitch, home[2], 0, 0], angle * orbit / 360, 1);
        read();
        const [center, middle, rim, edge] = bands.map(b => opening(b));
        rows.push({ pitch, angle, center, middle, rim, edge, total: opening(disc), mouth: opening(disc, 1) });
        if (!pitch && (angle <= 60 || angle >= 325)) {
          const roll = .31 * Math.sin(2*yaw);
          const a = x*s*Math.cos(yaw) - z*Math.sin(yaw), b = y*s;
          const scale = .5*size*focal/(d-z*Math.cos(yaw)-x*s*Math.sin(yaw));
          tracks.push({
            angle,
            follows: openAt(scale*(a*Math.cos(roll)-b*Math.sin(roll)), scale*(a*Math.sin(roll)+b*Math.cos(roll))),
            vacated: !openAt(radius*x, radius*y)
          });
        }
      }
    }
    matte.dispose();
    return { rows, images, colors, peaks, tracks };
  }, process.argv.includes('--posters'));

  const poses = rows.filter(r => !r.pitch && r.angle % 180 === 0);
  console.table(poses);
  console.table(colors);
  console.log('Filigree pixels per tip', peaks);
  assert(peaks.every(n => n > 20));
  assert(tracks.every(t => t.follows) && tracks.some(t => t.vacated), JSON.stringify(tracks));
  for (const c of colors) {
    assert(c.dark > .13 && c.dark < .34 && c.bright > .39 && c.bright < .65, JSON.stringify(c));
    assert(c.reflected > .45 && c.pink > .004 && c.pink < .07, JSON.stringify(c));
  }
  // Only the two composed views have a prescribed order across all four
  // rings. In between, a large travelling aperture can cross a middle band.
  for (const r of poses) {
    assert(r.center > r.middle && r.middle > r.rim && r.rim > r.edge, JSON.stringify(r));
    assert(r.center > r.rim + .15);
  }
  assert(poses[0].center > .55 && poses[0].center < .75 && poses[1].center > .78);
  assert(Math.abs(poses[0].mouth - .39) < .06 && Math.abs(poses[1].mouth - .47) < .06);
  // The approximate ellipses include parts of the bright bevel. Also
  // compare the smaller area that stays unobscured through the full wall.
  assert(Math.abs(poses[0].total - .39) < .06 && Math.abs(poses[1].total - .47) < .06);
  for (const r of rows) {
    assert(r.center > r.edge + .15 && r.total > .30 && r.total < .54 && r.mouth > r.total + .04, JSON.stringify(r));
  }
  const orbitRows = rows.filter(r => !r.pitch);
  const mean = key => orbitRows.reduce((n, r) => n + r[key], 0) / orbitRows.length;
  assert(mean('center') > mean('middle') && mean('middle') > mean('rim') && mean('center') > mean('rim') + .15);
  console.log('Mean opening by band', ['center','middle','rim','edge'].map(mean));
  console.log('Minimum centre vs silhouette difference', Math.min(...rows.map(r => r.center-r.edge)));
  console.log('Checked', rows.length, 'views and', tracks.length, 'landmark positions');
  for (const [theme, data] of Object.entries(images)) {
    await writeFile(new URL(`hexcore-${theme}.webp`, src), Buffer.from(data, 'base64'));
  }
} finally {
  await browser.close();
}
