import {attachColumns} from './columns/scene';
import {getUi} from './ui';
import {resolvePerfProfile} from './perf';
export const allowPillars=(p=resolvePerfProfile(getUi().perf).profile)=>p.tier==='high'||p.tier==='ultra';
// 动态背景和玻璃：WebGL 实时算。照 docs/greenhouse/v2.3-styles.html 的 SCENE / BLUR / COMP 三步：
//   1. 背景画进离屏纹理（每种风格单独编译一个程序，#define SN n；全塞进一个程序在有的 Windows 显卡上编译不过）
//   2. 横、竖两遍真高斯模糊（17 点，间距 σ/4）
//   3. 合成：玻璃面板里是模糊背景 + 深色底；折射和随时间变的色散只在边缘那一圈；面板下面一点阴影
// 降分辨率、每秒最多 30 帧；窗口看不见、精读整页打开、浅色主题时停；减少动态效果时背景不动（玻璃照样跟着面板走）。
import { useSyncExternalStore } from 'react';
import type { PerfProfile } from './perf';

import { WILD_RUNE_SCENE, ECLIPSE } from './optics';
export { WILD_RUNE_SCENE };
const art = { wildrune: WILD_RUNE_SCENE, eclipse: ECLIPSE };
export type BgStyle = 'flow' | keyof typeof art | 'halftone' | 'dither';
export type BgSettings = { style: BgStyle; speed: number; blur: number; tint: number; disp: number; bev: number; hue: string };

export const BG_STYLES: { id: BgStyle; name: string; desc: string }[] = [
  { id: 'flow', name: '流场', desc: '液体一样慢慢折叠的颜色场。' },
  { id: 'wildrune', name: '狂野符文', desc: '光荣异象 · 雾中的悬柱与平面符文。' },
  { id: 'eclipse', name: '日蚀', desc: '暗色的孔隙间透出一束暖光。' },
  { id: 'halftone', name: '半调点阵', desc: '大小不一的点连成起伏的波浪。' },
  { id: 'dither', name: '抖动点阵', desc: '1 bit 抖动，只有两种颜色。' }
];
export const BG_DEFAULT: BgSettings = { style: 'flow', speed: 0.6, blur: 16, tint: 0.5, disp: 0.35, bev: 22, hue: '#2BE08A' };
export const BG_HUES = ['#2BE08A', '#6FE3E0', '#7FB7FF', '#C6A8FF', '#F2C27B', '#FF8A7A', '#E8ECE9'];
/** 设置页的滑块：键、名字、最小、最大、步长 */
export const BG_SLIDERS: [keyof Pick<BgSettings, 'speed' | 'blur' | 'tint' | 'disp' | 'bev'>, string, number, number, number][] = [
  ['speed', '速度', 0, 2, 0.01], ['blur', '模糊', 0, 40, 1], ['tint', '底色', 0, 0.9, 0.01], ['disp', '色散', 0, 1, 0.01], ['bev', '边缘宽度', 4, 60, 1]
];
const KEY = 'gh2-bg3';

const inRange = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export function readBg(): BgSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<BgSettings>;
    const d = BG_DEFAULT;
    const lim = Object.fromEntries(BG_SLIDERS.map(([k, , lo, hi]) => [k, [lo, hi]])) as Record<string, [number, number]>;
    return {
      style: BG_STYLES.some(s => s.id === raw.style) && (raw.style!=='wildrune'||allowPillars()) ? raw.style! : d.style,
      speed: inRange(raw.speed, ...lim.speed!, d.speed),
      blur: inRange(raw.blur, ...lim.blur!, d.blur),
      tint: inRange(raw.tint, ...lim.tint!, d.tint),
      disp: inRange(raw.disp, ...lim.disp!, d.disp),
      bev: inRange(raw.bev, ...lim.bev!, d.bev),
      hue: typeof raw.hue === 'string' && /^#[0-9a-f]{6}$/i.test(raw.hue) ? raw.hue : d.hue
    };
  } catch { return { ...BG_DEFAULT }; }
}

let current: BgSettings | null = null;
const subs = new Set<() => void>();
export function getBg(): BgSettings { return (current ??= readBg()); }
export function setBg(patch: Partial<BgSettings>): void {
  current = { ...getBg(), ...patch };
  if(current.style==='wildrune'&&!allowPillars()) current.style='flow';
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* 存不上就只在这次生效 */ }
  for (const f of subs) f();
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useBg(): BgSettings { return useSyncExternalStore(subscribe, getBg, getBg); }

export const hexRGB = (h: string): [number, number, number] => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];

const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
export const SCENE = `precision highp float;
uniform vec2 R;uniform float T,SC;uniform vec3 C;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
float bay(vec2 a){return b2(.25*a)*.0625+b2(.5*a)*.25+b2(a);}
vec3 BG=vec3(.012,.02,.016);
float flowv(vec2 q,float t){vec2 w=vec2(fbm(q+vec2(t,0.)),fbm(q+vec2(5.2,1.3)-t));vec2 w2=vec2(fbm(q+3.*w+vec2(1.7,9.2)+t*.6),fbm(q+3.*w+vec2(8.3,2.8)));return fbm(q+4.*w2);}
vec3 scene(vec2 fc){
 vec2 p=fc/R.y;float t=T;
#if SN==0
 {vec2 q=p*1.7;float tt=t*.08;vec2 w=vec2(fbm(q+vec2(tt,0.)),fbm(q+vec2(5.2,1.3)-tt));vec2 w2=vec2(fbm(q+3.*w+vec2(1.7,9.2)+tt*.6),fbm(q+3.*w+vec2(8.3,2.8)));float v=fbm(q+4.*w2);
  vec3 c2=mix(C,vec3(.55,.75,1.),.55);vec3 col=BG+mix(C*.9,c2,smoothstep(.3,.7,w2.x))*smoothstep(.32,1.,v)*.85;
  float d=abs(fract(v*7.+.5)-.5);col+=C*(1.-smoothstep(.0,.05,d))*.22*smoothstep(.25,.6,v);return col;}
#endif
#if SN==1
 {float cs=SC*R.y/64.;vec2 c=floor(fc/cs);vec2 f=fract(fc/cs)-.5;vec2 u=c*cs/R.y;
  float a=fbm(u*2.4+vec2(t*.06,-t*.04));float amp=0.;
  for(int i=0;i<3;i++){float fi=float(i);float yw=.22+fi*.2+.07*sin(u.x*(2.2+fi)+t*(.35-fi*.08)+fi*2.)+.05*sin(u.x*7.-t*.25+fi)+.12*(fbm(vec2(u.x*1.3+fi*4.,t*.05))-.5);
   float dd=u.y-yw;amp+=exp(-abs(dd)*(7.+fi*3.))*(1.-fi*.25)*(dd<0.?1.:.55);}
  amp=clamp(amp*(.55+.6*a),0.,1.);
  float r=.06+amp*.44;float dot1=1.-smoothstep(r-.06,r+.02,length(f));return BG+mix(C*.35,C,amp)*dot1*.95;}
#endif
#if SN==2
 {float px=3.*SC;vec2 c=floor(fc/px);vec2 u=c*px/R.y;float v=flowv(u*1.6,t*.07);v=smoothstep(.25,.85,v);return v>bay(c)?C*.85:BG;}
#endif
 return BG;}
void main(){gl_FragColor=vec4(scene(gl_FragCoord.xy),1.);}`;
export const BLUR = `precision highp float;uniform sampler2D I;uniform vec2 R,D;uniform float SG;
void main(){vec2 uv=gl_FragCoord.xy/R;if(SG<.4){gl_FragColor=texture2D(I,uv);return;}
 vec3 c=vec3(0.);float ws=0.;for(int i=-8;i<=8;i++){float o=float(i)*SG*.25;float w=exp(-o*o/(2.*SG*SG));c+=texture2D(I,uv+D*o/R).rgb*w;ws+=w;}
 gl_FragColor=vec4(c/ws,1.);}`;
/** 最多同时画几块玻璃（多出来的面板用 CSS 的毛玻璃） */
export const MAX_PANES = 8;
export const COMP = `precision highp float;uniform sampler2D S0,S1;uniform vec2 R,M;uniform float pale,T,SC,gDisp,gBev,gTint,gShA,gSpec,gDay;uniform vec4 P[${MAX_PANES}];uniform float PR[${MAX_PANES}];
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float sdb(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float pd(vec2 fc,vec4 P,float r){if(P.z<=0.)return 1e5;return sdb(fc-P.xy-P.zw*.5,P.zw*.5,min(r,min(P.z,P.w)*.5));}
vec3 tx(sampler2D s,vec2 fc){vec3 c=texture2D(s,clamp(fc/R,vec2(.001),vec2(.999))).rgb;return mix(c,vec3(.877,.901,.887)+.15*c-.16*c.gbr,pale);}
void main(){vec2 fc=gl_FragCoord.xy;vec4 Q=vec4(0.);float QR=0.;float d=1e5;float s=0.;float ss=12.*SC;
 for(int i=0;i<${MAX_PANES};i++){float di=pd(fc,P[i],PR[i]);if(di<d){d=di;Q=P[i];QR=PR[i];}s+=exp(-max(pd(fc+vec2(0.,ss*.5),P[i],PR[i]),0.)/ss);}
 vec3 col;
 if(d<.8){float e=.8;vec2 nrm=normalize(vec2(pd(fc+vec2(e,0),Q,QR)-pd(fc-vec2(e,0),Q,QR),pd(fc+vec2(0,e),Q,QR)-pd(fc-vec2(0,e),Q,QR))+1e-5);
  float B=max(gBev,1.)*SC;float bev=pow(clamp(1.+d/B,0.,1.),2.2);
  float wob=sin(T*.7+atan(nrm.y,nrm.x)*2.)*.25;vec2 off=-nrm*bev*B*(1.3+wob);
  float k=gDisp*(.75+.25*sin(T*.9+fc.x*.004));
  vec3 bl=vec3(tx(S1,fc+off*(1.+k)).r,tx(S1,fc+off).g,tx(S1,fc+off*(1.-k)).b);
  vec3 sh=vec3(tx(S0,fc+off*(1.+k)).r,tx(S0,fc+off).g,tx(S0,fc+off*(1.-k)).b);
  col=mix(bl,sh,bev*.55);
  col=mix(col,mix(vec3(.018,.026,.022),vec3(.985,.995,.972),gDay),gTint*(1.-bev*.6));
  float rim=1.-smoothstep(0.,1.4*SC,-d);col+=vec3(.16)*rim+vec3(.05)*bev;
  if(gSpec>.5){vec2 mp=vec2(M.x,1.-M.y)*R;float md=exp(-length(fc-mp)/max(180.*SC,1.));col+=vec3(.09,.14,.11)*rim*(.6+.8*md)+vec3(.04)*bev*md;}
  col+=(h(fc+fract(T))-.5)*.009;col=mix(col,tx(S0,fc),smoothstep(-.8,.8,d));}
 else{col=tx(S0,fc);col*=1.-clamp(s,0.,1.)*gShA;}
 gl_FragColor=vec4(col,1.);}`;

export const FRAME_MS = 1000 / 30;
const STYLE_NO: Record<BgStyle, number> = { flow: 0, halftone: 1, dither: 2, wildrune: 3, eclipse: 4 };

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
type Target = { t: WebGLTexture; fb: WebGLFramebuffer };
export type Pane = { x: number; y: number; w: number; h: number; r: number };
export type BackdropHooks = {
  settings(): BgSettings;
  light?(): boolean;
  reviewing?(): boolean;
  onRuneError?(failed:boolean):void;
  /** 现在要画成玻璃的面板（CSS 像素，相对画布左上角）。每次合成都会问一次 */
  panes(): Pane[];
  /** true：别画（精读整页开着、浅色主题） */
  paused(): boolean;
  /** true：背景不动（减少动态效果） */
  still(): boolean;
  /** 当前性能/画质档位 */
  profile?(): PerfProfile;
  /** 超高档镜面高光追踪的归一化指针位置 [0..1, 0..1] */
  pointer?(): [number, number];
};
export type Backdrop = {
  stop(): void;
  /** 设置变了：马上重画一帧 */
  redraw(): void;
  reviewPulse?(strength:number):void;
  /** 面板挪了（滚动、拖动）：只重新合成，背景和模糊沿用 */
  recomposite(): void;
  /** 设置页的小预览：用某个风格画一张小图到 2D 画布上 */
  thumb(style: BgStyle, into: HTMLCanvasElement): boolean;
  /** 编译失败的说明（空串表示都好） */
  error(): string;
};

let liveBackdrop: Backdrop | null = null;
const backdropSubs = new Set<() => void>();
const notifyBackdrop = () => { for (const f of backdropSubs) f(); };
const subscribeBackdrop = (f: () => void) => { backdropSubs.add(f); return () => { backdropSubs.delete(f); }; };
export const currentBackdrop = () => liveBackdrop;
export function useLiveBackdrop(): Backdrop | null {
  return useSyncExternalStore(subscribeBackdrop, currentBackdrop, currentBackdrop);
}

/** 起一个渲染器；返回 null 表示这台机器用不了 WebGL（调用方退回渐变 + CSS 毛玻璃） */
export function startBackdrop(canvas: HTMLCanvasElement, hooks: BackdropHooks): Backdrop | null {
  let gl: WebGLRenderingContext | null = null;
  try { gl = canvas.getContext('webgl2', {antialias:false, alpha:false, depth:true, powerPreference:'low-power'}) || canvas.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'low-power' }) as WebGLRenderingContext | null; } catch { gl = null; }
  if (!gl || gl.isContextLost?.()) return null;
  const g = gl;
  let err = '';
  const shader = (type: number, src: string) => {
    const o = g.createShader(type);
    if (!o) return null;
    g.shaderSource(o, src); g.compileShader(o);
    if (g.getShaderParameter(o, g.COMPILE_STATUS)) return o;
    err = g.getShaderInfoLog(o) || '着色器编译失败';
    return null;
  };
  const vso = shader(g.VERTEX_SHADER, VS);
  if (!vso) return null;
  const program = (src: string, names: string[]): Prog | null => {
    const f = shader(g.FRAGMENT_SHADER, src);
    const p = g.createProgram();
    if (!f || !p) return null;
    g.attachShader(p, vso); g.attachShader(p, f); g.bindAttribLocation(p, 0, 'a'); g.linkProgram(p); g.deleteShader?.(f);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) { err = g.getProgramInfoLog(p) || '着色器链接失败'; return null; }
    return { p, u: Object.fromEntries(names.map(k => [k, g.getUniformLocation(p, k)])) };
  };
  const buf = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, buf);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  const PB = program(BLUR, ['I', 'R', 'D', 'SG']);
  const PC = program(COMP, ['pale', 'S0', 'S1', 'R', 'M', 'T', 'SC', 'gDisp', 'gBev', 'gTint', 'gShA', 'gSpec', 'gDay', 'P', 'PR']);
  if (!PB || !PC) return null;
  // 每种风格一个程序，用到才编译
  const scenes = new Map<number, Prog | null>();
  const sceneProg = (style: BgStyle) => {
    const k = STYLE_NO[style];
    if (!scenes.has(k)) {
      const src = style in art ? art[style as keyof typeof art] : `#define SN ${k}\n${SCENE}`;
      scenes.set(k, program(src, ['R', 'T', 'SC', 'C', 'day']));
    }
    return scenes.get(k) ?? null;
  };
  let used: Prog | null = null;
  const use = (o: Prog) => { if (used !== o) { g.useProgram(o.p); used = o; } return o.u; };
  const target = (w: number, h: number): Target => {
    const t = g.createTexture()!;
    g.bindTexture(g.TEXTURE_2D, t);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
    for (const [a, b] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]] as const) g.texParameteri(g.TEXTURE_2D, a, b);
    const fb = g.createFramebuffer()!;
    g.bindFramebuffer(g.FRAMEBUFFER, fb);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    return { t, fb };
  };
  const drop = (o: Target | null) => { if (o) { g.deleteTexture(o.t); g.deleteFramebuffer(o.fb); } };
  let TA: Target | null = null, TB: Target | null = null, TC: Target | null = null;

  // 画布用 CSS 像素的多少倍：宽 1000 以内 0.75 倍设备像素，更宽的按比例降，最多 2 倍屏也只到 1.5
  let scale = 0.5;
  const size = () => {
    const cw = canvas.clientWidth || 2, ch = canvas.clientHeight || 2;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const profScale = hooks.profile?.().resScale ?? 0.75;
    scale = Math.min(1, 1000 / Math.max(cw, 1)) * dpr * Math.max(0.4, profScale);
    if (profScale === 0.75) scale = Math.min(1, dpr*profScale, 1600/cw);
    if (profScale >= 0.99) scale = Math.min(1.5, dpr * 1.0);
    const w = Math.max(2, Math.round(cw * scale)), h = Math.max(2, Math.round(ch * scale));
    if (canvas.width !== w || canvas.height !== h || !TA) {
      canvas.width = w; canvas.height = h;
      drop(TA); drop(TB); drop(TC);
      TA = target(w, h); TB = target(w, h); TC = target(w, h);
    }
  };

  let t = 20, elapsed = 0, pulse = 0;
  let columns:ReturnType<typeof attachColumns>|null=null, fading=false;
  function releaseColumns(){columns?.dispose();columns=null;fading=false;delete canvas.dataset.columns;}
  // Only the reading ceremony borrows the canvas for the old 3D pulse.
  const inReview=()=>hooks.settings().style==='wildrune' && !!hooks.reviewing?.();
  let core:ReturnType<typeof import('./runeScene').mountRune> | undefined;
  let loading=false, failed=false;
  function failRune(reason:unknown){
    err=String(reason);failed=true;
    core?.dispose();core=undefined;
    canvas.dataset.rune='fallback';
    hooks.onRuneError?.(true);
  }
  function ensureCore(){
    if(loading || failed || core || dead || !buf)return;
    loading=true;
    void import('./runeScene').then(({mountRune})=>{
      if(dead || g.isContextLost?.() || !inReview())return;
      core=mountRune(g,buf);
      used=null;
      canvas.dataset.rune='ready';
      hooks.onRuneError?.(false);
      kick();
    }).catch(e=>{if(!dead && inReview())failRune(e);}).finally(()=>{loading=false;});
  }
  const panesU = new Float32Array(MAX_PANES * 4);
  const radiiU = new Float32Array(MAX_PANES);
  const scene = (style: BgStyle, w: number, h: number, sc: number, fb: WebGLFramebuffer | null) => {
    if(fb && inReview()){
      ensureCore();
      if(core){
        try{
          core.draw(w,h,fb,elapsed,!!hooks.light?.(),hooks.profile?.().tier!=='medium',!!hooks.reviewing?.(),pulse);
          return true;
        }catch(e){failRune(e);}
        finally{used=null;}
      }
      return false;
    }
    if(fb && style==='wildrune'){
  if(!allowPillars(hooks.profile?.())||failed)return false;
  try {
    if(!columns){columns=attachColumns(g,buf);canvas.dataset.columns='active';}
    fading=columns.draw(TA!.fb,elapsed,!!hooks.light?.(),hooks.still());
    return true;
  }catch(e){ releaseColumns();failRune(e);return false; }
  finally{used=null;}
}
const selected = sceneProg(style);
    if (!selected && style==='wildrune') { failRune(err); return false; }
    const o = selected ?? sceneProg('flow');
    if (!o) return false;
    const u = use(o);
    g.bindFramebuffer(g.FRAMEBUFFER, fb);
    g.viewport(0, 0, w, h);
    if (style==='wildrune') g.uniform1f(u.day!, Number(!!hooks.light?.()));
    g.uniform2f(u.R!, w, h); g.uniform1f(u.T!, style==='wildrune' ? elapsed : t); g.uniform1f(u.SC!, sc); g.uniform3fv(u.C!, hexRGB(hooks.settings().hue));
    g.drawArrays(g.TRIANGLES, 0, 3);
    return true;
  };
  const blur = (src: Target, dst: Target, dx: number, dy: number) => {
    const u = use(PB);
    g.bindFramebuffer(g.FRAMEBUFFER, dst.fb);
    g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, src.t);
    g.uniform1i(u.I!, 1); g.uniform2f(u.R!, canvas.width, canvas.height); g.uniform2f(u.D!, dx, dy);
    g.uniform1f(u.SG!, hooks.settings().blur * scale);
    g.drawArrays(g.TRIANGLES, 0, 3);
  };
  // 1 + 2：背景和模糊（中档单遍省算力，高/超高两遍真高斯）
  const render = () => {
    const pillars=hooks.settings().style==='wildrune' && !inReview();
    if(!pillars && columns)releaseColumns();
    if(!inReview() && (core || (failed && !pillars))){
      core?.dispose();core=undefined;failed=false;delete canvas.dataset.rune;hooks.onRuneError?.(false);
    }
    size();
    const prof = hooks.profile?.();
    const sc = scale / 0.75;
    if (!scene(hooks.settings().style, canvas.width, canvas.height, sc, TA!.fb)) return false;
    if (prof && !prof.twoPassBlur) {
      blur(TA!, TC!, 1, 0);
    } else {
      blur(TA!, TB!, 1, 0);
      blur(TB!, TC!, 0, 1);
    }
    return true;
  };
  // 3：合成（便宜，面板一动就做）
  const composite = () => {
    const s = hooks.settings();
    const prof = hooks.profile?.();
    const ptr = hooks.pointer?.() ?? [0.5, 0.5];
    const maxPanes = Math.min(MAX_PANES, prof?.maxPanes ?? MAX_PANES);
    const disp = prof && !prof.refraction ? 0 : s.disp;
    const bev = prof && !prof.refraction ? 4 : s.bev;
    const spec = prof?.specular ? 1 : 0;
    const u = use(PC);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, canvas.width, canvas.height);
    g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, TA!.t);
    g.activeTexture(g.TEXTURE2); g.bindTexture(g.TEXTURE_2D, TC!.t);
    g.uniform1i(u.S0!, 1); g.uniform1i(u.S1!, 2);
    g.uniform2f(u.R!, canvas.width, canvas.height); g.uniform2f(u.M!, ptr[0], ptr[1]);
    g.uniform1f(u.T!, t); g.uniform1f(u.SC!, scale / 0.75);
    g.uniform1f(u.gDisp!, disp); g.uniform1f(u.gBev!, bev); const day=!!hooks.light?.();
    g.uniform1f(u.gDay!,+day);g.uniform1f(u.pale!,Number(day && s.style!=='wildrune'));
    g.uniform1f(u.gTint!,s.style==="wildrune"?s.tint*(.5+.5*s.tint):s.tint); g.uniform1f(u.gShA!, 0.065); g.uniform1f(u.gSpec!, spec);
    panesU.fill(0); radiiU.fill(0);
    const H = canvas.clientHeight;
    hooks.panes().slice(0, maxPanes).forEach((p, i) => {
      panesU.set([p.x * scale, (H - p.y - p.h) * scale, p.w * scale, p.h * scale], i * 4);
      radiiU[i] = p.r * scale;
    });
    g.uniform4fv(u.P!, panesU); g.uniform1fv(u.PR!, radiiU);
    g.drawArrays(g.TRIANGLES, 0, 3);
  };

  let last = 0, raf = 0, dead = false, dirty = true, compOnly = false;
  const frame = (now: number) => {
    raf = 0;
    if (dead || document.hidden || hooks.paused()) return; // 停：看不见、精读整页、浅色、低性能档
    const fps = Math.max(1, hooks.profile?.().maxFps || 30);
    const frameMs = 1000 / fps;
    const moving = !(hooks.light?.() && hooks.settings().style!=='wildrune') && !hooks.still() && hooks.settings().speed > 0 &&
      !(hooks.settings().style==='wildrune' && (failed || hooks.reviewing?.()));
    if (dirty || ((moving || fading) && now - last >= frameMs - 1)) {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (moving) {
        t += dt * hooks.settings().speed;
        if(hooks.settings().style==='wildrune')elapsed+=dt*hooks.settings().speed/BG_DEFAULT.speed;
      }
      if (render()) composite();
      dirty = false; compOnly = false;
    } else if (compOnly && TA && !failed && (!inReview() || core)) {
      compOnly = false;
      composite();
    }
    if ((moving || fading) && !failed && !raf) raf = requestAnimationFrame(frame);
  };
  const kick = () => {
    if (columns && hooks.settings().style!=='wildrune') releaseColumns();
    if (dead) return;
    dirty = true;
    if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
  };
  const recomposite = () => {
    if (dead) return;
    compOnly = true;
    if (!raf) raf = requestAnimationFrame(frame);
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => kick()) : null;
  ro?.observe(canvas);
  document.addEventListener('visibilitychange', kick);
  kick();

  const api: Backdrop = {
    redraw: kick,
    reviewPulse(value){
      if(hooks.settings().style!=='wildrune' || pulse===value)return;
      pulse=hooks.still() || hooks.settings().speed===0 ? 0 : value;
      kick();
    },
    recomposite,
    error: () => err,
    thumb(style, into) {
      const W = into.width, H = into.height;
      const keep = [canvas.width, canvas.height];
      canvas.width = W; canvas.height = H;
      const ok = scene(style, W, H, 0.32, null);
      if (ok) into.getContext('2d')?.drawImage(canvas, 0, 0);
      canvas.width = keep[0]!; canvas.height = keep[1]!;
      kick();
      return ok;
    },
    stop() {
      dead = true;releaseColumns();core?.dispose();core=undefined;
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      document.removeEventListener('visibilitychange', kick);
      drop(TA); drop(TB); drop(TC);
      TA = null; TB = null; TC = null;
      if (buf) g.deleteBuffer?.(buf);
      g.deleteProgram?.(PB.p);
      g.deleteProgram?.(PC.p);
      for (const prog of scenes.values()) if (prog) g.deleteProgram?.(prog.p);
      g.deleteShader?.(vso);
      if (liveBackdrop === api) {
        liveBackdrop = null;
        notifyBackdrop();
      }
    }
  };
  liveBackdrop = api;
  notifyBackdrop();
  return api;
}
