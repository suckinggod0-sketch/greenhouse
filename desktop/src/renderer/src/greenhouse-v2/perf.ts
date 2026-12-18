export type PerfTier = 'ultra_low' | 'low' | 'medium' | 'high' | 'ultra';
export type PerfSetting = 'auto' | PerfTier;

export type PerfProfile = {
  tier: PerfTier;
  label: string;
  tag: string;
  hardwareHint: string;
  webgl: boolean;
  cssBlur: boolean;
  resScale: number;
  maxFps: number;
  maxPanes: number;
  twoPassBlur: boolean;
  refraction: boolean;
  specular: boolean;
  transitions: boolean;
};

export const PERF_ORDER: PerfTier[] = ['ultra_low', 'low', 'medium', 'high', 'ultra'];

export const PERF_PROFILES: Record<PerfTier, PerfProfile> = {
  ultra_low: {
    tier: 'ultra_low',
    label: '超低（极速省电）',
    tag: '老旧笔记本',
    hardwareHint: '关掉全部动态背景、实时模糊和过渡动画，老电脑也能秒开飞快运行。',
    webgl: false,
    cssBlur: false,
    resScale: 0,
    maxFps: 0,
    maxPanes: 0,
    twoPassBlur: false,
    refraction: false,
    specular: false,
    transitions: false
  },
  low: {
    tier: 'low',
    label: '低（流畅轻量）',
    tag: 'RX 580 / 轻薄本',
    hardwareHint: '静态渐变背景 + 轻量半透明卡片，不算实时玻璃模糊，兼顾流畅与观感。',
    webgl: false,
    cssBlur: false,
    resScale: 0,
    maxFps: 30,
    maxPanes: 0,
    twoPassBlur: false,
    refraction: false,
    specular: false,
    transitions: true
  },
  medium: {
    tier: 'medium',
    label: '中（均衡推荐）',
    tag: '主流核显 / GTX 1060',
    hardwareHint: '半分辨率动态背景（30 帧）+ 轻量液态玻璃与边缘色散，日常耐看且不烫手。',
    webgl: true,
    cssBlur: true,
    resScale: 0.5,
    maxFps: 30,
    maxPanes: 6,
    twoPassBlur: true,
    refraction: true,
    specular: false,
    transitions: true
  },
  high: {
    tier: 'high',
    label: '高（精致玻璃）',
    tag: 'RTX 2060 / 3050',
    hardwareHint: '0.75x 动态背景（45 帧）+ 两遍真高斯模糊 + 边缘微折射色散。',
    webgl: true,
    cssBlur: true,
    resScale: 0.75,
    maxFps: 45,
    maxPanes: 8,
    twoPassBlur: true,
    refraction: true,
    specular: false,
    transitions: true
  },
  ultra: {
    tier: 'ultra',
    label: '超高（满血视觉）',
    tag: 'RTX 3060 及以上',
    hardwareHint: '原生分辨率 60 帧动态背景 + 完整双遍液态玻璃、指针高光折射与细腻微动效。',
    webgl: true,
    cssBlur: true,
    resScale: 1.0,
    maxFps: 60,
    maxPanes: 8,
    twoPassBlur: true,
    refraction: true,
    specular: true,
    transitions: true
  }
};

export type DetectedHardware = {
  tier: PerfTier;
  gpuName: string;
  reason: string;
};

export function classifyGpuRenderer(
  renderer: string,
  cores = 4,
  hasWebGL = true
): { tier: PerfTier; reason: string } {
  if (!hasWebGL) {
    return { tier: 'ultra_low', reason: '未检测到硬件图形加速，已自动切到超低极速模式' };
  }
  const r = renderer.toLowerCase();
  if (!r || /swiftshader|llvmpipe|microsoft basic render|gdi generic|software/i.test(r)) {
    return { tier: 'ultra_low', reason: '当前为软件渲染环境，推荐超低极速模式' };
  }

  // 超高：RTX 3060+ / RTX 40xx / RTX 50xx / RX 6700+ / RX 7700+ / Apple M2 Pro+ / M3 / M4
  if (
    /rtx\s*(30[6-9]0|40\d0|50\d0)/i.test(r) ||
    /rx\s*(6[7-9]\d0|7[7-9]\d0|90\d0)/i.test(r) ||
    /apple\s+m[2-9]\s*(pro|max|ultra)/i.test(r) ||
    /apple\s+m[3-9]\b/i.test(r)
  ) {
    return { tier: 'ultra', reason: '检测到高性能独显/芯片，可开启满血 60 帧液态玻璃' };
  }

  // 高：RTX 20xx / RTX 3050 / GTX 1660 / RX 6600 / RX 7600 / Apple M1 / M2
  if (
    /rtx\s*(20\d0|3050)/i.test(r) ||
    /gtx\s*1660/i.test(r) ||
    /rx\s*(6[56]\d0|76\d0|5700|5600)/i.test(r) ||
    /apple\s+m[12]\b/i.test(r)
  ) {
    return { tier: 'high', reason: '检测到中高阶显卡，适合高画质真高斯液态玻璃' };
  }

  // 中：GTX 1060-1650 / Iris Xe / Radeon 680M/780M/890M
  if (
    /gtx\s*(10[6-8]0|1650|9[78]0)/i.test(r) ||
    /iris\s*(xe|plus)/i.test(r) ||
    /radeon\s*(680m|780m|880m|890m|graphics)/i.test(r) ||
    /arc\s+a\d{3}/i.test(r)
  ) {
    return { tier: 'medium', reason: '检测到主流核显/显卡，推荐中档均衡模式' };
  }

  // 低：RX 580/570/560/480/470 / GTX 1050/960/950 / MX 系列 / Intel UHD
  if (
    /rx\s*(4[6-8]0|5[4-9]0)/i.test(r) ||
    /gtx\s*(1050|9[56]0|7[56]0)/i.test(r) ||
    /\bmx\d{3}\b/i.test(r) ||
    /uhd\s*graphics/i.test(r) ||
    /vega\s*[368]/i.test(r)
  ) {
    return { tier: 'low', reason: '检测到入门独显或轻薄本核显，推荐轻量流畅模式' };
  }

  // 超低：老 Intel HD / 极低核数
  if (/intel.*hd\s*graphics/i.test(r) || cores <= 2) {
    return { tier: 'ultra_low', reason: '检测到较早期的集成显卡，推荐超低极速模式' };
  }

  if (cores >= 12) return { tier: 'high', reason: '处理器核心较充裕，默认推荐高画质' };
  if (cores >= 6) return { tier: 'medium', reason: '默认推荐中档均衡模式' };
  return { tier: 'low', reason: '默认推荐低档轻量模式' };
}

let cachedHardware: DetectedHardware | null = null;

export function resetHardwareDetectCache(): void {
  cachedHardware = null;
}

export function detectHardwareTier(): DetectedHardware {
  if (cachedHardware) return cachedHardware;
  const cores = typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
    ? navigator.hardwareConcurrency
    : 4;
  let gpuName = '';
  let hasWebGL = false;
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl', { powerPreference: 'high-performance' }) as WebGLRenderingContext | null;
      if (gl) {
        hasWebGL = true;
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const unmasked = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null;
        gpuName = String(unmasked || gl.getParameter(gl.RENDERER) || '').trim();
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch {
      hasWebGL = false;
    }
  }
  const { tier, reason } = classifyGpuRenderer(gpuName, cores, hasWebGL);
  cachedHardware = { tier, gpuName: gpuName || '未获取到显卡型号', reason };
  return cachedHardware;
}

export function resolvePerfProfile(setting: PerfSetting): {
  profile: PerfProfile;
  detected: DetectedHardware;
} {
  const detected = detectHardwareTier();
  const tier = setting === 'auto' ? detected.tier : setting;
  return { profile: PERF_PROFILES[tier], detected };
}
