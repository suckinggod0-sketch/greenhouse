// 设置页：照 docs/greenhouse/v2.3-settings-prototype.html。设置只存在这台电脑上，改了立刻生效，不碰笔记文件。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { GreenhouseConfig, GreenhousePreset, V2Prompt, V2Prompts } from '../../../shared/contracts';
import { allowPillars, BG_HUES, BG_SLIDERS, BG_STYLES, setBg, useBg, useLiveBackdrop } from './bgfx';
import { BrandIcon } from './BrandIcon';
import { extractPromptForCopy } from './model';
import { useStore } from './store';
import { FONTS, PACK_SCOPES, setUi, useLight, usePerf, useUi, type UiSettings } from './ui';
import { PERF_ORDER, PERF_PROFILES, type PerfSetting } from './perf';
import { Bar } from './V2App';
import { PRESET_OPTIONS } from './vocab';

export const VERSION = '3.0.1';

type Sec = 'look' | 'read' | 'ask' | 'prompt' | 'bg' | 'files' | 'keys' | 'about';
const SECS: [Sec, string][] = [['look', '外观与护眼'], ['read', '阅读与批注'], ['ask', '提问与打包'], ['prompt', '系统提示词'], ['bg', '背景与玻璃'], ['files', '文件位置'], ['keys', '快捷键'], ['about', '关于']];
const HITS: Record<string, Sec> = {
  外观: 'look', 护眼: 'look', 字体: 'look', 字号: 'look', 主题: 'look', 深色: 'look', 浅色: 'look', 行距: 'look', 动态: 'look',
  模式: 'look', 场景: 'look', 科研: 'look', 学习: 'look', 自定义: 'look',
  批注: 'read', 颜色: 'read', 侧边: 'read', 整页: 'read', 弹出: 'read', 打包: 'ask', 范围: 'ask', 输入: 'ask', 保存: 'ask',
  提示词: 'prompt', 通读: 'prompt', 精读: 'prompt', 术语: 'prompt', 背景: 'bg', 玻璃: 'bg', 色散: 'bg', 模糊: 'bg', 风格: 'bg',
  性能: 'bg', 画质: 'bg', 显卡: 'bg', 卡顿: 'bg', 流畅: 'bg', 省电: 'bg',
  路径: 'files', 文件: 'files', 文件夹: 'files', 更换: 'files', 备份: 'files', 快捷键: 'keys', 版本: 'about', 图标: 'about'
};

function Row({ t, sub, children }: { t: string; sub?: string; children?: ReactNode }) {
  return <div className="row"><div className="t"><b>{t}</b>{sub ? <small>{sub}</small> : null}</div>{children}</div>;
}
function Tog({ k, label }: { k: 'eye' | 'popup' | 'askPrompt' | 'celebrate'; label: string }) {
  const ui = useUi();
  return <button type="button" className="tog" role="switch" aria-checked={ui[k]} aria-label={label} onClick={() => setUi({ [k]: !ui[k] })} />;
}
function Seg<K extends keyof UiSettings>({ k, opts, label }: { k: K; opts: [UiSettings[K], string][]; label: string }) {
  const ui = useUi();
  return (
    <span className="seg2" role="group" aria-label={label}>
      {opts.map(([v, l]) => <button key={String(v)} type="button" aria-pressed={ui[k] === v} onClick={() => setUi({ [k]: v } as Partial<UiSettings>)}>{l}</button>)}
    </span>
  );
}
function Rng({ k, min, max, step, fmt, label }: { k: 'fs' | 'lh' | 'mw'; min: number; max: number; step: number; fmt(v: number): string; label: string }) {
  const ui = useUi();
  return <><input type="range" min={min} max={max} step={step} value={ui[k]} aria-label={label} onChange={e => setUi({ [k]: Number(e.currentTarget.value) })} /><output>{fmt(ui[k])}</output></>;
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const area = document.createElement('textarea');
    area.value = text; area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.append(area); area.select();
    try { return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
  }
}

export function SettingsView() {
  const { source, toast, model, config, updateConfig, go } = useStore();
  const [sec, setSec] = useState<Sec>('look');
  const [q, setQ] = useState('');
  const [prompts, setPrompts] = useState<V2Prompts | null>(null);
  const [peek, setPeek] = useState<string | null>(null);
  // 改到一半的提示词留在这里：换到别的分区再回来，改动还在
  const [drafts, setDrafts] = useState<Record<string, PromptDraft>>({});
  const anyDirty = Boolean(prompts?.items.some(p => promptDirty(p, drafts[p.file])));
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { body.current?.scrollTo?.(0, 0); }, [sec]);
  // 提示词每次进这一节都重读，文件改了这里就跟着变
  useEffect(() => {
    if (sec !== 'prompt' && sec !== 'files' && prompts) return;
    let live = true;
    void source.greenhouseV2Prompts().then(p => { if (live) setPrompts(p); }).catch(() => { if (live) setPrompts({ dir: '', root: model.root, history: '', items: [] }); });
    return () => { live = false; };
  }, [sec, config?.notesDir]); // eslint-disable-line react-hooks/exhaustive-deps
  const search = (v: string) => {
    setQ(v);
    const t = v.trim();
    if (!t) return;
    const hit = Object.keys(HITS).find(w => w.includes(t) || t.includes(w));
    if (hit) setSec(HITS[hit]!);
  };
  const open = (folder: string) => void source.greenhouseV2OpenFolder(folder)
    .then(ok => { if (!ok) toast(folder ? `温室笔记里还没有「${folder}」这个文件夹` : '没找到温室笔记文件夹'); })
    .catch(err => toast(`打不开：${err instanceof Error ? err.message : String(err)}`));

  const switchFolder = async (kind: 'notesDir' | 'vaultDir') => {
    if (!source.greenhouseChooseFolder) return;
    const title = kind === 'notesDir' ? '选择笔记文件夹' : '选择原文件（PDF）文件夹';
    const picked = await source.greenhouseChooseFolder(title);
    if (!picked) return;
    try {
      await updateConfig(kind === 'notesDir' ? { notesDir: picked, onboarded: true } : { vaultDir: picked });
      const freshPrompts = await source.greenhouseV2Prompts().catch(() => null);
      if (freshPrompts) setPrompts(freshPrompts);
      toast(kind === 'notesDir' ? `已切换到笔记文件夹：${picked}` : `已切换原文件文件夹：${picked}`);
    } catch (err) {
      toast(`切换失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <>
      <Bar title="设置" sub="外观、护眼、模式、提示词、文件位置、快捷键。存在这台电脑上，改了马上生效"><button type="button" className="compact-home btn" onClick={()=>go({name:"home"})}>返回鸟瞰</button></Bar>
      <div className="view setview">
        <div className="setp">
          <nav className="setnav gl" aria-label="设置分区">
            <input className="search" value={q} placeholder="搜索设置" aria-label="搜索设置" onChange={e => search(e.currentTarget.value)} />
            {SECS.map(([id, label]) => <button key={id} type="button" className="nav" aria-current={sec === id} onClick={() => setSec(id)}>{label}{id === 'prompt' && anyDirty ? <span className="dot-dirty" title="有提示词改了没保存"> ●</span> : null}</button>)}
          </nav>
          <div className={sec==="bg"?"setbody glass-settings":"setbody"} ref={body}>
            <section aria-label={SECS.find(s => s[0] === sec)![1]}>
              {sec === 'look' ? <Look onPreset={preset => { setUi({ preset }); void updateConfig({ preset }); }} /> : null}
              {sec === 'read' ? <Read /> : null}
              {sec === 'ask' ? <Ask /> : null}
              {sec === 'prompt' ? <Prompts data={prompts} drafts={drafts} setDrafts={setDrafts} setData={update => setPrompts(d => (d ? update(d) : d))} peek={peek} setPeek={setPeek} onCopy={(text, msg) => void copyText(text).then(ok => toast(ok ? (msg ?? '复制好了，粘贴给 AI 就行') : '没复制上，点「编辑」后手动全选复制'))} onOpen={() => open('提示词')} /> : null}
              {sec === 'bg' ? <Background /> : null}
              {sec === 'files' ? <Files config={config} root={config?.notesDir || prompts?.root || model.root} history={config?.historyDir || prompts?.history || ''} onOpen={open} onSwitchFolder={switchFolder} canPick={Boolean(source.greenhouseChooseFolder)} /> : null}
              {sec === 'keys' ? <Keys /> : null}
              {sec === 'about' ? <About /> : null}
            </section>
          </div>
        </div>
      </div>
    </>
  );
}

function Look({ onPreset }: { onPreset(preset: GreenhousePreset): void }) {
  const ui = useUi();
  return <>
    <h2>外观与护眼</h2><p className="lead">长时间阅读时，对比度不要太高、画面不要乱动。护眼阅读默认开着。</p>
    <h3>使用模式</h3>
    <div className="cards2" role="group" aria-label="使用模式">
      {PRESET_OPTIONS.map(opt => (
        <button key={opt.id} type="button" className="opt" aria-pressed={ui.preset === opt.id} onClick={() => onPreset(opt.id)}>
          <b>{opt.title}</b><small>{opt.desc}</small>
        </button>
      ))}
    </div>
    {ui.preset === 'custom' ? (
      <div className="rows gl custom-vocab">
        <Row t="分组怎么叫" sub="侧栏和白板分类的称呼，比如「主题」「课程」。">
          <input value={ui.customVocab.tree} aria-label="自定义分组名称" onChange={e => setUi({ customVocab: { ...ui.customVocab, tree: e.currentTarget.value } })} />
        </Row>
        <Row t="条目怎么叫" sub="每份主要资料的称呼，比如「资料」「书」「项目」。">
          <input value={ui.customVocab.item} aria-label="自定义条目名称" onChange={e => setUi({ customVocab: { ...ui.customVocab, item: e.currentTarget.value } })} />
        </Row>
        <Row t="笔记怎么叫" sub="拆解正文的称呼，比如「笔记」「摘要」「复盘」。">
          <input value={ui.customVocab.reading} aria-label="自定义笔记名称" onChange={e => setUi({ customVocab: { ...ui.customVocab, reading: e.currentTarget.value } })} />
        </Row>
      </div>
    ) : null}
    <h3>主题</h3>
    <div className="cards2" role="group" aria-label="主题">
      {([['dark', '深色', '黑底绿光，晚上用'], ['light', '浅色', '米白底，白天用'], ['system', '跟随系统', 'Windows 切换深浅色时跟着变']] as const).map(([v, l, d]) => (
        <button key={v} type="button" className="opt" aria-pressed={ui.theme === v} onClick={() => setUi({ theme: v })}><b>{l}</b><small>{d}</small></button>
      ))}
    </div>
    <h3>护眼</h3>
    <div className="rows gl">
      <Row t="护眼阅读" sub="精读页换成纯色深灰底、米白字，对比度约 12:1，不放动态背景。"><Tog k="eye" label="护眼阅读" /></Row>
      <Row t="动态效果" sub="「自动」跟着 Windows 的「减少动态效果」走。关掉后背景停在一帧。"><Seg k="motion" label="动态效果" opts={[['auto', '自动'], ['on', '开'], ['off', '关']]} /></Row>
    </div>
    <h3>文字</h3>
    <div className="rows gl">
      <Row t="字体" sub="精读正文用的字体。电脑上没装的会用相近的字体代替。">
        <select value={ui.font} aria-label="字体" onChange={e => setUi({ font: e.currentTarget.value })}>{Object.keys(FONTS).map(f => <option key={f}>{f}</option>)}</select>
      </Row>
      <Row t="正文字号"><Rng k="fs" label="正文字号" min={13} max={20} step={1} fmt={v => `${v} px`} /></Row>
      <Row t="行距"><Rng k="lh" label="行距" min={1.5} max={2.2} step={0.1} fmt={v => v.toFixed(1)} /></Row>
      <Row t="一行最多几个字" sub="中文一行 35 到 45 个字最好读。"><Rng k="mw" label="一行最多几个字" min={30} max={56} step={1} fmt={v => `${v} 字`} /></Row>
    </div>
    <h3>预览</h3>
    <div className="preview md">
      <p>作者先在数据里发现，「犯错应受惩罚」高度跟着<mark className="an">能动性</mark>走，而「不忍心伤害」高度跟着<mark className="qm">体验</mark>走，这正好对应亚里士多德区分的道德能动者和道德受动者。</p>
    </div>
  </>;
}

function Read() {
  return <>
    <h2>阅读与批注</h2><p className="lead">精读页怎么打开，以及选中文字以后做什么。</p>
    <div className="rows gl">
      <Row t="精读打开方式" sub="整页：和鸟瞰、论文库一样铺满。侧边：只占右边一块，方便对照。"><Seg k="read" label="精读打开方式" opts={[['page', '整页'], ['side', '侧边']]} /></Row>
      <Row t="选中文字后弹出「提问 / 记一笔」" sub="关掉后，选中文字按 Q 提问、按 N 记一笔，或者点右键。"><Tog k="popup" label="选中后弹出" /></Row>
    </div>
    <h3>批注颜色</h3>
    <div className="rows gl"><div className="row"><div className="legend2">
      <span><i className="y" />黄：我的笔记（存在这次精读的 .md 里）</span>
      <span><i className="r" />红：我的问题（存在 问题\待问.md）</span>
    </div></div></div>
  </>;
}

function Ask() {
  return <>
    <h2>提问与打包</h2><p className="lead">打包给 AI 时默认勾上哪些问题，以及写东西的框怎么保存。</p>
    <div className="rows gl">
      <Row t="默认打包范围" sub="进「问题」页时先勾上这些。打包时也可以在问题页顶上临时换。"><Seg k="pack" label="默认打包范围" opts={PACK_SCOPES} /></Row>
      <Row t="打包时附上回答说明" sub="打包文字开头告诉 AI 怎么回答，结尾要它按「答 1」「答 2」回答，粘回来才能自动对上。"><Tog k="askPrompt" label="打包时附上回答说明" /></Row>
    </div>
    <h3>输入框</h3>
    <div className="rows gl">
      <Row t="保存键" sub="写笔记、写问题时按什么保存。选 Enter 时，Shift+Enter 换行。"><Seg k="send" label="保存键" opts={[['ctrl', 'Ctrl+Enter'], ['enter', 'Enter']]} /></Row>
    </div>
  </>;
}

/** 正在改的提示词：text 是改到一半的内容，base 是开始改时磁盘上那份的指纹（保存时拿它判断外面改没改过） */
export type PromptDraft = { text: string; base: string };
type PromptsProps = {
  data: V2Prompts | null; drafts: Record<string, PromptDraft>; setDrafts(update: (d: Record<string, PromptDraft>) => Record<string, PromptDraft>): void;
  peek: string | null; setPeek(v: string | null): void; onCopy(text: string, msg?: string): void; onOpen(): void; setData(update: (d: V2Prompts) => V2Prompts): void;
};
export const promptDirty = (p: V2Prompt, d: PromptDraft | undefined) => Boolean(d && d.text !== p.text);

function Prompts({ data, drafts, setDrafts, peek, setPeek, onCopy, onOpen, setData }: PromptsProps) {
  const { source, toast } = useStore();
  const [newName, setNewName] = useState('');
  const put = (item: V2Prompt) => setData(d => ({ ...d, items: d.items.some(x => x.file === item.file) ? d.items.map(x => (x.file === item.file ? item : x)) : [...d.items, item] }));
  const create = () => {
    const name = newName.trim();
    if (!name) { toast('先写个名字'); return; }
    void source.greenhouseV2NewPrompt(name)
      .then(item => { put(item); setNewName(''); setPeek(item.file); toast(`新建好了：${item.file.replace(/\//g, '\\')}`); })
      .catch(err => toast(`没建上：${err instanceof Error ? err.message : String(err)}`));
  };
  return <>
    <h2>系统提示词</h2>
    <p className="lead">温室本身不调 AI。这些提示词是给你复制给 Gemini、DeepSeek、WorkBuddy 用的。点「复制」只复制发给 AI 的正文（跳过修改记录和说明）；点「编辑」可直接修改并存回 <code>温室笔记\提示词\</code>（旧版自动存进 <code>提示词\历史\</code>）。</p>
    <div className="rows gl">
      {data ? data.items.map(p => {
        const dirty = promptDirty(p, drafts[p.file]);
        const currentText = drafts[p.file]?.text ?? p.text;
        const copyTarget = extractPromptForCopy(currentText);
        return (
          <div key={p.file} className="prm" data-file={p.file}>
            <div className="h"><b>{p.name}</b>{p.exists ? null : <span className="tag old">还没有这个文件</span>}{dirty ? <span className="tag dirty" aria-label="有改动没保存">● 没保存</span> : null}<span className="sp" />
              <button type="button" className="btn" disabled={!p.exists} onClick={() => onCopy(copyTarget.text, copyTarget.extracted ? '已复制提示词正文（不含修改记录），去粘贴给 AI 就行' : undefined)}>复制</button>
              {p.exists && copyTarget.extracted ? (
                <button type="button" className="btn" onClick={() => onCopy(currentText, '已复制提示词整篇文档')}>复制全文</button>
              ) : null}
              <button type="button" className="btn" aria-expanded={peek === p.file} onClick={() => setPeek(peek === p.file ? null : p.file)}>{peek === p.file ? '收起' : '编辑'}</button>
            </div>
            {p.desc ? <p>{p.desc}</p> : null}
            <code>{p.file.replace(/\//g, '\\')}</code>{p.exists ? <span className="note"> · {currentText.length} 字</span> : null}
            {peek === p.file ? <PromptEditor p={p} draft={drafts[p.file]} setDrafts={setDrafts} put={put} /> : null}
          </div>
        );
      }) : <div className="row"><span className="note">正在读提示词……</span></div>}
    </div>
    <div className="row-end newprm">
      <input value={newName} placeholder="新提示词的名字，比如 写作提示词" aria-label="新提示词的名字" onChange={e => setNewName(e.currentTarget.value)} onKeyDown={e => { if (e.key === 'Enter') create(); }} />
      <button type="button" className="btn" onClick={create}>新建提示词</button>
      <span className="sp" />
      <button type="button" className="btn" onClick={onOpen}>打开提示词文件夹</button>
    </div>
  </>;
}

function PromptEditor({ p, draft, setDrafts, put }: { p: V2Prompt; draft: PromptDraft | undefined; setDrafts: PromptsProps['setDrafts']; put(item: V2Prompt): void }) {
  const { source, toast } = useStore();
  const [conflict, setConflict] = useState<V2Prompt | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const text = draft?.text ?? p.text;
  const dirty = promptDirty(p, draft);
  // 开着编辑器时重读了一次（回到这一节），磁盘上的已经不是开始改的那份：先提醒
  const stale = Boolean(draft && dirty && p.hash !== draft.base);
  const drop = () => setDrafts(d => { const n = { ...d }; delete n[p.file]; return n; });
  const saved = (item: V2Prompt, backup: string, what: string) => {
    put(item); drop(); setConflict(null);
    toast(backup ? `${what}，旧版在 ${backup.replace(/\//g, '\\')}` : what);
  };
  const save = (force = false) => {
    if (busy || (!dirty && !force)) return;
    setBusy(true);
    void source.greenhouseV2SavePrompt(p.file, text, draft?.base || p.hash || undefined, force)
      .then(res => {
        if (res.ok) saved(res.item, res.backup, `存好了：${p.file.replace(/\//g, '\\')}`);
        else setConflict(res.disk);
      })
      .catch(err => toast(`没存上：${err instanceof Error ? err.message : String(err)}`))
      .finally(() => setBusy(false));
  };
  const restore = () => {
    setAsking(false);
    void source.greenhouseV2RestorePrompt(p.file)
      .then(res => saved(res.item, res.backup, '恢复成自带的版本了'))
      .catch(err => toast(`没恢复：${err instanceof Error ? err.message : String(err)}`));
  };
  const useDisk = (disk: V2Prompt) => { put(disk); drop(); setConflict(null); toast('换成了文件里现在的内容'); };
  const outside = conflict ?? (stale ? p : null);
  return (
    <div className="pedit" onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(Boolean(conflict)); } }}>
      {outside ? (
        <div className="pwarn" role="alert">
          <span>这份文件在温室外面被改过了（Obsidian、记事本或别的助手）。直接保存会盖掉外面的改动。</span>
          <button type="button" className="btn" onClick={() => useDisk(outside)}>换成外面的版本</button>
          <button type="button" className="btn" onClick={() => save(true)}>仍然用我的覆盖</button>
        </div>
      ) : null}
      <textarea className="ped" spellCheck={false} aria-label={`编辑 ${p.name}`} value={text}
        onChange={e => { const v = e.currentTarget.value; setDrafts(d => ({ ...d, [p.file]: { text: v, base: d[p.file]?.base ?? p.hash ?? '' } })); }} />
      {asking ? (
        <div className="pwarn">
          <span>恢复成软件自带的那份？现在文件里的内容会先存进 <code>提示词\历史\</code>{dirty ? '，这里没保存的改动会丢掉' : ''}。</span>
          <button type="button" className="btn pri" onClick={restore}>恢复默认</button>
          <button type="button" className="btn" onClick={() => setAsking(false)}>取消</button>
        </div>
      ) : null}
      <div className="row pbar">
        {dirty ? <span className="dirty" role="status">● 有改动还没保存</span> : <span className="note" role="status">{p.exists ? '和文件里的一样' : '还没有这个文件，保存后建出来'}</span>}
        <span className="sp" />
        {p.builtin ? <button type="button" className="btn" onClick={() => setAsking(true)}>恢复默认</button> : null}
        <button type="button" className="btn" disabled={!dirty} onClick={drop}>放弃改动</button>
        <button type="button" className="btn pri" disabled={!dirty || busy} onClick={() => save(Boolean(conflict))}>保存（Ctrl+S）</button>
      </div>
    </div>
  );
}

function Thumb({ style, hue }: { style: (typeof BG_STYLES)[number]['id']; hue: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useLiveBackdrop();
  const light=useLight();
  const [ok, setOk] = useState(true);
  useEffect(() => {
    const c = ref.current;
    if(c && style==='wildrune'){
      setOk(true);
      const still=new Image();
      still.onload=()=>{
        const w=c.height*still.width/still.height;
        c.getContext('2d')?.drawImage(still,(c.width-w)/2,0,w,c.height);
      };
      still.src=light?new URL('./rune-light.webp',import.meta.url).href:new URL('./rune-dark.webp',import.meta.url).href;
      return ()=>{still.onload=null;};
    }
    if (!c || !live) { setOk(false); return; }
    setOk(live.thumb(style, c));
  }, [style, hue, live,light]);
  return <canvas ref={ref} width={320} height={180} aria-hidden="true" className={ok ? undefined : 'none'} />;
}

function StylePreview({ close }: { close(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const bg = useBg();
  const live = useLiveBackdrop();
  const {profile}=usePerf();
  const choices=BG_STYLES.filter(s=>s.id!=='wildrune'||allowPillars(profile));
  const index = choices.findIndex(s => s.id === bg.style);
  const light=useLight();
    const step = (delta: number) => setBg({ style: choices[(index + delta + choices.length) % choices.length]!.id });
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    live?.redraw();
    return () => { dialog.close(); live?.redraw(); };
  }, [live]);
  return <dialog ref={ref} aria-label="背景大图" className="style-preview" onCancel={close} onKeyDown={e => {
    if (!light && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    }
  }}>
    {!light && <button type="button" onClick={() => step(-1)} aria-label="上一个风格">←</button>}
    <span>{!light && (index + 1 + ' / ' + choices.length + '　')}{choices[index]?.name}</span>
    {!light && <button type="button" onClick={() => step(1)} aria-label="下一个风格">→</button>}
    <button type="button" onClick={close}>返回设置</button>
  </dialog>;
}

function Background() {
  const [preview, setPreview] = useState(false);
  const live = useLiveBackdrop();
  const bg = useBg();
  const light = useLight();
  const { setting, profile, detected } = usePerf();
  const fmt = (v: number, step: number) => (step >= 1 ? String(Math.round(v)) : v.toFixed(2));
  const cards: { id: PerfSetting; title: string; tag: string; desc: string }[] = [
    { id: 'auto', title: `自动推荐（当前：${PERF_PROFILES[detected.tier].label.split('（')[0]}）`, tag: '智能匹配', desc: detected.reason },
    ...PERF_ORDER.map(tier => {
      const p = PERF_PROFILES[tier];
      return { id: tier, title: p.label, tag: p.tag, desc: p.hardwareHint };
    })
  ];
  return <>
    <h2>背景与玻璃</h2>
    <p className="lead">中档起启用液态玻璃。狂野符文仅限高、超高档，降到中档及以下会切回流场。整页精读时暂停动态背景{light ? '，浅色主题下仅狂野符文保留动态背景' : ''}。</p>
    <h3>性能与画质档位</h3>
    <div className="perf-banner">
      <b>当前生效：{profile.label}</b>
      <small>本机硬件：{detected.gpuName} · {detected.reason}</small>
    </div>
    <div className="cards2 perf-cards" role="group" aria-label="性能与画质档位">
      {cards.map(c => (
        <button key={c.id} type="button" className="opt" aria-pressed={setting === c.id} onClick={() => setUi({ perf: c.id })}>
          <b>{c.title}<span className="tag">{c.tag}</span></b><small>{c.desc}</small>
        </button>
      ))}
    </div>
    {!profile.webgl ? <p className="note">当前处于「{profile.label}」档：已自动关闭显卡动态背景与实时玻璃模糊，保证电脑飞快省电运行。随时切回「中 / 高 / 超高」即可开启。</p> : null}
    <h3>风格　{live && (!light || bg.style==='wildrune') && <button type="button" className="btn" onClick={() => setPreview(true)}>放大预览</button>}</h3>
    {preview && live && (!light || bg.style==='wildrune') && <StylePreview close={() => setPreview(false)} />}
    <div className="cards2 styles" role="group" aria-label="背景风格">
      {BG_STYLES.map(s => (
        <button key={s.id} type="button" className="opt st" disabled={s.id==="wildrune" && !allowPillars(profile)} aria-pressed={bg.style === s.id} onClick={() => setBg({ style: s.id })}>
          <Thumb style={s.id} hue={bg.hue} /><b>{s.name}{s.id === 'flow' ? <span className="tag">默认</span> : null}</b><small>{s.id==="wildrune" && !allowPillars(profile) ? "仅高、超高档可用" : s.desc}</small>
        </button>
      ))}
    </div>
    <h3>玻璃</h3>
    <div className="rows gl">
      {BG_SLIDERS.map(([k, label, min, max, step]) => (
        <Row key={k} t={label} sub={{ speed: '0 是不动。', blur: '玻璃后面糊得多厉害。', tint: '调节玻璃底色的浓淡。', disp: '只在玻璃边上那一圈的彩色边。0 是不要。', bev: '边上折射的那一圈有多宽。' }[k]}>
          <input type="range" min={min} max={max} step={step} value={bg[k]} aria-label={label} onChange={e => setBg({ [k]: Number(e.currentTarget.value) })} /><output>{fmt(bg[k], step)}</output>
        </Row>
      ))}
      <Row t="主色">
        <div className="swatches">{BG_HUES.map(c => <button key={c} type="button" style={{ background: c }} aria-label={`主色 ${c}`} aria-pressed={bg.hue === c} onClick={() => setBg({ hue: c })} />)}</div>
      </Row>
      <Row t="结算画面" sub="跟随背景风格，或单独看知识树生长。">
        <Seg k="reviewStyle" label="结算画面" opts={[['auto', '跟随背景'], ['tree', '知识树']]} />
      </Row>
      <Row t="阶段成果结算动画" sub="在精读页点「今日结算」才会播放，跟随所选风格。关闭后只显示统计。">
        <Tog k="celebrate" label="阶段成果结算动画" />
      </Row>
    </div>
    <p className="note">降分辨率画（中 30 帧 / 高 45 帧 / 超高 60 帧），窗口最小化或被挡住时自动暂停。「动态效果」关了或 Windows 开了「减少动态效果」，背景停在一帧，玻璃照样跟着面板走。</p>
  </>;
}

function Files({
  config,
  root,
  history,
  onOpen,
  onSwitchFolder,
  canPick
}: {
  config: GreenhouseConfig | null;
  root: string;
  history: string;
  onOpen(folder: string): void;
  onSwitchFolder(kind: 'notesDir' | 'vaultDir'): void;
  canPick: boolean;
}) {
  return <>
    <h2>文件位置</h2><p className="lead">温室只读写你选定的笔记文件夹，你的 PDF 原文件一个都不改。</p>
    <div className="rows gl">
      <Row t="温室笔记" sub="所有资料、笔记、问题、白板都存在这个文件夹里。">
        <code>{root}</code>
        {canPick ? <button type="button" className="btn" onClick={() => void onSwitchFolder('notesDir')}>更换文件夹</button> : null}
        <button type="button" className="btn" onClick={() => onOpen('')}>打开</button>
      </Row>
      <Row t="原文件（PDF）文件夹" sub="放 PDF 原文的地方，温室只读不改。">
        <code>{config?.vaultDir || '（默认和笔记文件夹同级）'}</code>
        {canPick ? <button type="button" className="btn" onClick={() => void onSwitchFolder('vaultDir')}>更换文件夹</button> : null}
      </Row>
      <Row t="打包给 AI 的文件"><code>温室笔记\打包\</code><button type="button" className="btn" onClick={() => onOpen('打包')}>打开</button></Row>
      <Row t="系统提示词"><code>温室笔记\提示词\</code><button type="button" className="btn" onClick={() => onOpen('提示词')}>打开</button></Row>
      <Row t="历史版本和备份" sub="每次改文件前的旧版，删掉的东西也在这里。">{history ? <code>{history}</code> : <span className="note">—</span>}</Row>
      <Row t="这些设置存在哪" sub="存在这台电脑上温室自己的数据里，不写进笔记文件，换电脑要重新设。" />
    </div>
  </>;
}

function Keys() {
  const ui = useUi();
  const K: [string, [string, string][]][] = [
    ['全局', [['后退 / 前进', 'Alt+← / Alt+→ 或 鼠标侧键'], ['关闭弹窗、精读页', 'Esc'], ['打开设置', 'Ctrl+,'], ['撤销 / 重做', 'Ctrl+Z / Ctrl+Shift+Z']]],
    ['鸟瞰', [['放大 / 缩小', '滚轮'], ['拖动', '按住左键']]],
    ['精读', [['提问', '选中后 Q'], ['记一笔', '选中后 N'], ['保存', ui.send === 'ctrl' ? 'Ctrl+Enter' : 'Enter']]],
    ['白板', [['撤销 / 重做', 'Ctrl+Z / Ctrl+Shift+Z']]]
  ];
  return <>
    <h2>快捷键</h2><p className="lead">每个快捷键在界面上都有对应的按钮，不记也能用。</p>
    {K.map(([g, ks]) => <div key={g}><h3>{g}</h3><div className="rows gl">{ks.map(([a, b]) => (
      <Row key={a} t={a}><span className="keys2">{b.split(' 或 ').map((x, i) => <span key={x}>{i ? ' 或 ' : ''}{x.split(' / ').map((k, j) => <span key={k}>{j ? ' / ' : ''}<kbd>{k}</kbd></span>)}</span>)}</span></Row>
    ))}</div></div>)}
  </>;
}

function About() {
  return <>
    <h2>关于</h2><p className="lead">温室：把论文、精读、问题和想法连成一张网。所有东西都是你电脑上的普通文件。</p>
    <div className="rows gl">
      <Row t="版本"><code>{VERSION}</code></Row>
      <Row t="发布者"><span>小红女士</span></Row>
      <Row t="界面字体"><span>MiSans · 小米</span></Row>
      <Row t="图标" sub="方案 C「细胞网」：六片花瓣围着一个圆。"><BrandIcon size={40} /></Row>
      <Row t="使用说明" sub="设置里每一项在说明书里都有解释。"><code>温室笔记\温室使用说明.md</code></Row>
      <Row t="AI" sub="温室里不接任何 AI 接口。问题打包后由你自己复制给 AI。" />
    </div>
  </>;
}
