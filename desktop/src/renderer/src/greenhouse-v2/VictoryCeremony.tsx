import gsap from 'gsap';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePerf, useStill, useUi } from './ui';
import { useBg } from './bgfx';
import { currentBackdrop } from './bgfx';
import { useStore } from './store';
import { reportPainter } from './reportPainter';
import type { readingReport } from './readingReport';

type Report=ReturnType<typeof readingReport>;
let active:Report|null=null;
const subs = new Set<() => void>();
const notify = () => { for (const f of subs) f(); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const getSnap = () => active;
export const useCeremony=()=>useSyncExternalStore(subscribe,getSnap,getSnap);
export function triggerCeremony(payload:Report){active=payload;notify();}
export function clearCeremony(){active=null;notify();}

export function VictoryCeremony(){
  const report=useCeremony();
  useEffect(()=>()=>{if(active)clearCeremony();},[]);
  return report?<Review report={report}/>:null;
}

function Review({report}:{report:Report}){
  const ui=useUi();
  const bg=useBg();
  const {model}=useStore();
  const {profile}=usePerf();
  const still=useStill();
  const style=ui.reviewStyle==='tree'?'tree':bg.style;
  const empty=!(report.completed||report.checked||report.questions);
  const reduce=still||!profile.webgl||!ui.celebrate||empty;
  const [replay,setReplay]=useState(0);
  const [skipped,skip]=useState(false);
  const bgRef=useRef<HTMLDivElement>(null);
  const art=useRef<HTMLCanvasElement>(null);
  const [playing,setPlaying]=useState(false);
  const timeline=useRef<gsap.core.Timeline|null>(null);

  useEffect(()=>{
    const previous=document.activeElement;
    const dialog=bgRef.current!;
    dialog.focus();
    const key=(e:KeyboardEvent)=>{
      if(e.ctrlKey || e.metaKey || e.altKey) e.stopPropagation();
      if(e.key==='Escape'){e.stopImmediatePropagation();clearCeremony();}
      if(e.key==='Tab'){
        const buttons=Array.from(dialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const first=buttons[0],last=buttons[buttons.length-1];
        if(document.activeElement===dialog || document.activeElement===(e.shiftKey?first:last)){
          e.preventDefault();(e.shiftKey?last:first)?.focus();
        }
      }
    };
    window.addEventListener('keydown',key,true);
    return ()=>{
      window.removeEventListener('keydown',key,true);
      if(previous instanceof HTMLElement && previous.isConnected)previous.focus({preventScroll:true});
    };
  },[]);

  useLayoutEffect(()=>{
    const stage=bgRef.current!;
    const ctx=art.current?.getContext('2d');
    const paint=ctx && reportPainter(ctx,style,model,bg.hue);
    if(reduce){paint?.(1);setPlaying(false);return;}
    const scope=gsap.context(()=>{
      setPlaying(true);
      const tl=gsap.timeline({onComplete:()=>setPlaying(false),defaults:{ease:'power3.out'}});
      const phase={t:0};
      let last=-1;
      tl.to(phase,{t:1,duration:2.65,ease:'none',onUpdate:()=>{
        const frame=Math.floor(phase.t*profile.maxFps*2.65);
        if(frame!==last || phase.t===1){
          if(style==='wildrune'){
            const pulse=Math.sin(Math.PI*Math.min(1,phase.t*1.7))**4;
            currentBackdrop()?.reviewPulse?.(pulse);
          }else paint?.(phase.t);
        }
        last=frame;
      }},0)
        .from('.vc-art',{scale:.88,opacity:0,duration:.7},0)
        .from('.vc-card',{y:16,opacity:0,duration:.62},.56)
        .from('.vc-stat',{y:12,opacity:0,duration:.48,stagger:.14},.9);
      timeline.current=tl;
    },stage);
    return ()=>{timeline.current=null;scope.revert();if(style==='wildrune')currentBackdrop()?.reviewPulse?.(0);};
  },[replay,reduce,style,model,bg.hue,profile.maxFps]);

  return <div ref={bgRef} className="vc-bg" data-scene={style} tabIndex={-1} role="dialog"
    aria-modal="true" aria-label="今日精读结算">
    <button type="button" className="vc-skip" onClick={()=>{
      if(playing){timeline.current?.progress(1);skip(true);} else clearCeremony();
    }}>{playing?'跳过动画':'关闭结算'}</button>
    <div className="vc-stage">
      <div className="vc-art" aria-hidden="true">{style!=='wildrune' && <canvas ref={art} width={720} height={720}/>}</div>
      <div className="vc-card">
        <span className="vc-badge">{report.day.replaceAll('-',' / ')}</span>
        <h2>{empty?'今天还没有新记录':'今日精读'}</h2>
        <div className="vc-stats">
          {[[report.completed,'精读完成'],[report.checked,'核对完成'],[report.questions,'提出问题']].map(([value,label])=>
            <div key={label} className="vc-stat"><b>{value}</b><span>{label}</span></div>)}
        </div>
        {report.papers.length>0 && <ul className="vc-papers">{report.papers.map((title,i)=><li key={i}>{title}</li>)}</ul>}
        <p className="vc-sub">今天在本机标为已精读或已核对，每篇只算一次。核对另列，问题按提问日期统计。</p>
        <div className="vc-actions">
          <button type="button" className="btn pri" onClick={clearCeremony}>返回精读</button>
          {!reduce && <button type="button" className="btn" onClick={()=>{skip(false);setReplay(n=>n+1);}}>重播动画</button>}
        </div>
      </div>
    </div>
  </div>;
}
