import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { BG_DEFAULT, BG_STYLES, setBg } from '../src/renderer/src/greenhouse-v2/bgfx';
import { classifyGpuRenderer, resetHardwareDetectCache } from '../src/renderer/src/greenhouse-v2/perf';
import { resetUiCache } from '../src/renderer/src/greenhouse-v2/ui';

afterEach(() => {
  localStorage.removeItem('gh2-ui');
  localStorage.removeItem('gh2-bg3');
  resetUiCache();
  resetHardwareDetectCache();
  setBg({ ...BG_DEFAULT });
});

test('classifyGpuRenderer accurately maps GPU tiers from old laptops to RTX 3060+', () => {
  expect(classifyGpuRenderer('', 8, false).tier).toBe('ultra_low');
  expect(classifyGpuRenderer('Google SwiftShader', 8, true).tier).toBe('ultra_low');
  expect(classifyGpuRenderer('Intel(R) HD Graphics 520', 4, true).tier).toBe('ultra_low');
  expect(classifyGpuRenderer('Radeon RX 580 Series', 8, true).tier).toBe('low');
  expect(classifyGpuRenderer('NVIDIA GeForce GTX 1050 Ti', 8, true).tier).toBe('low');
  expect(classifyGpuRenderer('NVIDIA GeForce GTX 1060 6GB', 8, true).tier).toBe('medium');
  expect(classifyGpuRenderer('Intel(R) Iris(R) Xe Graphics', 8, true).tier).toBe('medium');
  expect(classifyGpuRenderer('NVIDIA GeForce RTX 2060', 8, true).tier).toBe('high');
  expect(classifyGpuRenderer('NVIDIA GeForce RTX 3050 Laptop GPU', 12, true).tier).toBe('high');
  expect(classifyGpuRenderer('NVIDIA GeForce RTX 3060', 12, true).tier).toBe('ultra');
  expect(classifyGpuRenderer('NVIDIA GeForce RTX 4070', 16, true).tier).toBe('ultra');
});

test('settings performance presets update #gh2 class, persist to localStorage and show search hits', async () => {
  const user = userEvent.setup();
  render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');

  const root = document.getElementById('gh2')!;
  // jsdom 没有 WebGL，自动推荐为 ultra_low
  expect(root).toHaveClass('perf-ultra-low');

  await user.click(screen.getByRole('button', { name: '设置' }));
  await user.type(screen.getByRole('textbox', { name: '搜索设置' }), '显卡');
  expect(screen.getByRole('heading', { name: '背景与玻璃' })).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /^超高（满血视觉）/ }));
  expect(root).toHaveClass('perf-ultra');
  expect(JSON.parse(localStorage.getItem('gh2-ui')!).perf).toBe('ultra');

  await user.click(screen.getByRole('button', { name: /^低（流畅轻量）/ }));
  expect(root).toHaveClass('perf-low');
  expect(screen.getByText(/已自动关闭显卡动态背景与实时玻璃模糊/)).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem('gh2-ui')!).perf).toBe('low');

  await user.click(screen.getByRole('button', { name: /^自动推荐/ }));
  expect(root).toHaveClass('perf-ultra-low');
  expect(JSON.parse(localStorage.getItem('gh2-ui')!).perf).toBe('auto');
});

test('switching tiers between 超高/高/中 preserves WebGL and dispersion; switching to 低/超低 and back restores thumbnails', async () => {
  const user = userEvent.setup();
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  const lostCanvases = new WeakSet<HTMLCanvasElement>();
  let wallWebglStarts = 0;

  const makeMockGl = (canvas: HTMLCanvasElement, countWall: boolean) => {
    const fns = new Map<string, unknown>();
    const proxy = new Proxy(
      {
        VERTEX_SHADER: 0x8b31,
        FRAGMENT_SHADER: 0x8b30,
        COMPILE_STATUS: 0x8b81,
        LINK_STATUS: 0x8b82,
        ARRAY_BUFFER: 0x8892,
        STATIC_DRAW: 0x88e4,
        FLOAT: 0x1406,
        TRIANGLES: 0x0004,
        TEXTURE_2D: 0x0de1,
        TEXTURE1: 0x84c1,
        TEXTURE2: 0x84c2,
        RGBA: 0x1908,
        UNSIGNED_BYTE: 0x1401,
        TEXTURE_MIN_FILTER: 0x2801,
        TEXTURE_MAG_FILTER: 0x2800,
        TEXTURE_WRAP_S: 0x2802,
        TEXTURE_WRAP_T: 0x2803,
        LINEAR: 0x2601,
        CLAMP_TO_EDGE: 0x812f,
        FRAMEBUFFER: 0x8d40,
        COLOR_ATTACHMENT0: 0x8ce0,
        RENDERER: 0x1f01,
        isContextLost: () => lostCanvases.has(canvas),
        getShaderParameter: () => true,
        getProgramParameter: () => true,
        getShaderInfoLog: () => '',
        getProgramInfoLog: () => '',
        createShader: () => ({}),
        createProgram: () => ({}),
        createBuffer: () => ({}),
        createTexture: () => ({}),
        createFramebuffer: () => ({}),
        getUniformLocation: () => ({}),
        getExtension: (name: string) => {
          if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 0x9246 };
          if (name === 'WEBGL_lose_context') return { loseContext: () => { if (countWall) lostCanvases.add(canvas); } };
          return null;
        },
        getParameter: () => 'NVIDIA GeForce RTX 3060'
      } as Record<string, unknown>,
      {
        get(target, prop: string) {
          if (prop in target) return target[prop];
          if (!fns.has(prop)) fns.set(prop, vi.fn());
          return fns.get(prop);
        }
      }
    );
    return proxy;
  };

  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, opts?: unknown) {
    if (kind === 'webgl' || kind === 'experimental-webgl') {
      const isWall = this.classList.contains('bgc');
      if (isWall) wallWebglStarts += 1;
      return makeMockGl(this, isWall) as unknown as RenderingContext;
    }
    return origGetContext.call(this, kind as never, opts as never);
  } as typeof HTMLCanvasElement.prototype.getContext;
  resetHardwareDetectCache();

  try {
    render(<V2App source={createSampleSource()} />);
    await screen.findByText('文献库鸟瞰');
    const root = document.getElementById('gh2')!;
    const wall = root.querySelector('.wall')!;

    expect(root).toHaveClass('perf-ultra');
    expect(root).toHaveClass('disp');
    expect(wall).toHaveAttribute('data-bg', 'webgl');
    const initialStarts = wallWebglStarts;

    await user.click(screen.getByRole('button', { name: '设置' }));
    await user.click(screen.getByRole('button', { name: '背景与玻璃' }));

    // 超高 -> 高 -> 中：不应销毁或重建 WebGL 上下文，色散保持开启，缩略图保持可见
    await user.click(screen.getByRole('button', { name: /^高（精致玻璃）/ }));
    await user.click(screen.getByRole('button', { name: /^中（均衡推荐）/ }));
    expect(root).toHaveClass('perf-medium');
    expect(root).toHaveClass('disp');
    expect(wall).toHaveAttribute('data-bg', 'webgl');
    expect(wallWebglStarts).toBe(initialStarts);
    expect(document.querySelectorAll('.opt.st canvas:not(.none)')).toHaveLength(BG_STYLES.length);

    // 切到 低 / 超低：卸载画布，关闭 disp
    await user.click(screen.getByRole('button', { name: /^低（流畅轻量）/ }));
    expect(wall).toHaveAttribute('data-bg', 'gradient');
    expect(root).not.toHaveClass('disp');
    expect(wall.querySelector('canvas')).toBeNull();

    await user.click(screen.getByRole('button', { name: /^超低（极速省电）/ }));
    expect(wall).toHaveAttribute('data-bg', 'gradient');

    // 再切回 超高：挂载新画布，WebGL 与 3 张风格缩略图必须恢复
    await user.click(screen.getByRole('button', { name: /^超高（满血视觉）/ }));
    await waitFor(() => expect(wall).toHaveAttribute('data-bg', 'webgl'));
    expect(root).toHaveClass('disp');
    expect(wall.querySelector('canvas')).not.toBeNull();
    await waitFor(() => expect(document.querySelectorAll('.opt.st canvas:not(.none)')).toHaveLength(BG_STYLES.length));
  } finally {
    HTMLCanvasElement.prototype.getContext = origGetContext;
  }
});
