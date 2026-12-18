import {useLayoutEffect,useRef,useState} from 'react'
import {useStore} from './store'
import {projectFins,pickFin,closeUp} from './finProjection'
import './topics.css'

import type {CSSProperties,RefObject} from 'react'
import type {TipCanvas,mountRune} from './metalRune'
import type {Fin} from './finProjection'
import type {View} from './store'
import {useVocab} from './vocab'

type Child = {id:string,title:string,detail?:string,type:string,body?:string,kind:'paper'|'note'}
type Choice = {tree:string,fin:number,right:boolean,child?:string|null}
type PinProps = {canvas:RefObject<TipCanvas|null>,scene:RefObject<ReturnType<typeof mountRune>|null>,paused:boolean,still:boolean}
type Position = {x:number,y:number}
type Frame = [state:number[],clock:number,focal:number]
// Each navigation entry owns its zoom. Discarded entries do not retain paper data.
const bookmarks = new WeakMap<View,{root:string,page:number,choice:Choice|null}>()
function link(d:SVGPathElement,x:number,y:number,u:number,v:number){
  const dx=(u-x)*.44
  d.setAttribute('d','M'+x+' '+y+' C'+(x+dx)+' '+y+' '+(u-dx)+' '+v+' '+u+' '+v)
}
const chunk=4
export function Topics({canvas,scene,paused,still}:PinProps){
 const {model,go,openPaper,view}=useStore()
 const v=useVocab()
 const saved=bookmarks.get(view)
 const initial=saved?.root===model.root?saved:undefined
 const panel=useRef<HTMLDivElement>(null),pin=useRef<Fin[]>([]),previous=useRef<number[]>([]),focusBack=useRef<HTMLButtonElement>(null)
 const [group,setPage]=useState(initial?.page??0),[choice,choose]=useState<Choice|null>(initial?.choice??null)
 const page=Math.min(group,Math.max(0,Math.ceil(model.trees.length/chunk)-1))
 const trees=model.trees.slice(page*chunk,(page+1)*chunk)
 const tree=model.trees.find(t=>t.id===choice?.tree)
 const papers=(id:string)=>model.papers.filter(p=>p.trees.includes(id))
 const notes=(id:string)=>model.notes.filter(n=>n.trees.includes(id))
 const children:Child[]=tree?[...papers(tree.id).map(p=>({id:p.id,title:p.short||p.title,detail:p.title,type:v.item,kind:'paper' as const})),
   ...notes(tree.id).map(n=>({id:n.id,title:n.title,type:n.kind==='log'?'日志':'想法',body:n.body,kind:'note' as const}))]:[]
 const selected=children.find(item=>item.id===choice?.child)
 useLayoutEffect(()=>{
   bookmarks.set(view,{root:model.root,page,choice:tree?choice:null})
 },[view,model.root,page,choice,tree])
 const depth=tree?selected?2:1:0
 const side=choice?.right?'right':'left'
 function select(i:number){
   const fin=pin.current[i]?.id ?? [1,2,3,5][i]
   choose({tree:trees[i].id,fin,right:i%2===1})
 }
 function back(){
   choose(choice&&selected?{...choice,child:null}:null)
 }
 useLayoutEffect(()=>{
   if(!tree)return
   function key(e:KeyboardEvent){
     if(e.key==='Escape'&&!paused && !document.querySelector('.sheet,.modal-bg')){
       e.preventDefault();e.stopImmediatePropagation();back()
     }
   }
   window.addEventListener('keydown',key,true)
   return ()=>window.removeEventListener('keydown',key,true)
 },[choice,paused])
 useLayoutEffect(()=>{
   const el=panel.current,c=canvas.current,api=scene.current
   if(!el||!c||!api)return
   const labels=Array.from(el.querySelectorAll<HTMLButtonElement>('.topic-caption'))
   const dots=Array.from(el.querySelectorAll<HTMLButtonElement>('.tip-dot'))
   const lines=Array.from(el.querySelectorAll<SVGPathElement>('.tip-line'))
   const hub=el.querySelector<HTMLElement>('.hub')
   const branches=Array.from(el.querySelectorAll('.leaf-node'))
   const links=Array.from(el.querySelectorAll<SVGPathElement>('.leaf-link'))
   const column=el.querySelector('.topic-column')
   const list=el.querySelector('.topic-children')
   let w:number,h:number,coords:Position[],visible:(Position&{index:number})[]=[],last:Frame|undefined
   function layout(){
     const box=el!.getBoundingClientRect()
     w=box.width;h=box.height
     coords=labels.map((button,i)=>{
       const b=button.getBoundingClientRect()
       return {x:(i%2?b.left:b.right)-box.left,y:b.top+.5*b.height-box.top}
     })
     if(column && list){
       const r=list.getBoundingClientRect()
       visible=branches.flatMap((button,index)=>{
          const b=button.getBoundingClientRect()
          const x=(choice?.right?b.left+8:b.right-8)-box.left,y=b.top+.5*b.height-box.top
          if(b.top+b.height*.5<r.top||b.top+b.height*.5>r.bottom){
            links[index].removeAttribute('d')
            return []
          }
          return [{x,y,index}]
       })
     }
     if(last)draw(...last)
   }
   function draw(state:number[],time:number,focal:number){
     last=[state,time,focal]
     const all=projectFins(state,time,focal,w,h)
     if(depth && choice && hub){
       const tip=all[choice.fin]
       hub.style.transform='translate3d('+tip.x+'px,'+tip.y+'px,0)'
       for(const {x,y,index} of visible)link(links[index],tip.x,tip.y,x,y)
       return
     }
     const used=new Set<number>()
     coords.forEach(({x,y},i)=>{
       const tip=pickFin(all,x,y,w,h,previous.current[i],used)
       const dot=dots[i],line=lines[i]
       if(!tip){
         if(!dot.hidden){dot.hidden=true;line.removeAttribute('d')}
         return
       }
       pin.current[i]=tip
       if(dot.dataset.tip!==String(tip.id)){
         dot.hidden=false
         dot.dataset.tip=String(tip.id)
         previous.current[i]=tip.id
         if(!still)for(const node of [line,dot])node.animate([{opacity:.08},{}],{duration:280,easing:'ease-out'})
       }else if(dot.hidden)dot.hidden=false
       dot.style.transform='translate3d('+tip.x+'px,'+tip.y+'px,0)'
       link(line,tip.x,tip.y,x,y)
     })
   }
   layout()
   c.tipFrame=draw
   const ro=new ResizeObserver(layout)
   ro.observe(el)
   for(const node of [...labels,...branches])ro.observe(node)
   list?.addEventListener('scroll',layout,{passive:true})
   if(depth && choice){
     api.focus(closeUp(choice.fin,choice.right,depth))
     focusBack.current?.focus({preventScroll:true})
   }else if(el.dataset.zoomed){
     delete el.dataset.zoomed
     api.focus(null)
   }else api.refresh()
   if(depth)el.dataset.zoomed='1'
   return ()=>{ro.disconnect();list?.removeEventListener('scroll',layout);delete c.tipFrame}
 },[depth,tree,selected?.id,page,model,still,v.item,v.reading])
 const rounds=selected?model.readings.filter(r=>r.paper===selected.id).sort((a,b)=>a.round-b.round):[]
 const exits=selected?.kind==='paper'?[{title:'阅读'+v.item,open:()=>openPaper(selected.id)},...rounds.map(r=>({title:'第 '+r.round+' 次'+v.reading+' · '+r.by,open:()=>openPaper(selected.id,r.id)}))]:[]
 const rows:{id?:string,type?:string,title:string,detail?:string,open?:()=>void}[]=selected?exits:children
 return <div ref={panel} className={'core-topics '+side} data-depth={depth} data-still={still} style={{'--branch':tree?.color} as CSSProperties} role="group" aria-label={'尖角上的'+v.tree}>
  {tree ? <>
   <svg className="tip-links" aria-hidden="true">{rows.map((item,i)=><path key={i} className="leaf-link"/>)}</svg>
   <button className="tip-dot hub" type="button" aria-label="上一级" onClick={back}/>
   <section key={depth} className="topic-column" aria-label={selected?.title||tree.name}>
    <button ref={focusBack} type="button" className="topic-back" onClick={back}>‹　{selected?tree.name:'全部方向'}</button>
    <h3>{selected?.title||tree.name}</h3>
    {selected?.detail&&<p>{selected.detail}</p>}
    <div className="topic-children">
     {rows.map((item,i)=><button key={item.id??i} type="button" className="leaf-node" style={{'--sweep':rows.length>1?Math.pow(2*i/(rows.length-1)-1,2):0} as CSSProperties} title={item.detail||item.title}
        onClick={()=>item.open?item.open():choice&&choose({...choice,child:item.id})}>
       <span>{item.title}</span>{item.type&&<small>{item.type}</small>}
     </button>)}
     {!selected&&!rows.length&&<p>这个方向还没有{v.item}或笔记。</p>}
     {selected&&selected.kind==='note'&&<p>{selected.body?.replace(/^# .*(\r?\n|$)/,'').trim()||'这条笔记暂时只有标题。'}</p>}
    </div>
    {selected?.kind==='note'&&<button type="button" className="topic-board" onClick={()=>go({name:'notes',note:selected.id})}>打开笔记　↗</button>}
    {!selected&&<button type="button" className="topic-board" onClick={()=>go({name:'board',tree:tree.id})}>打开白板　↗</button>}
   </section>
  </> : <>
   <svg className="tip-links" aria-hidden="true">{trees.map(t=><path key={t.id} className="tip-line" style={{'--branch':t.color} as CSSProperties}/>)}</svg>
   {trees.map((t,i)=><div key={t.id} style={{'--branch':t.color} as CSSProperties}>
     <button className="tip-dot" type="button" aria-label={'放大'+t.name} tabIndex={-1} hidden onClick={()=>select(i)}/>
     <button className={'topic-caption slot-'+i} type="button" onClick={()=>select(i)} title={t.name}>
       <span>{t.name}</span><small>{papers(t.id).length} 篇</small>
     </button>
   </div>)}
   {!trees.length&&<button className="topic-more" type="button" onClick={()=>go({name:'lib'})}>查看{v.library}</button>}
   {model.trees.length>chunk&&<button className="topic-more" type="button" onClick={()=>setPage((page+1)%Math.ceil(model.trees.length/chunk))}>换一组　{page+1} / {Math.ceil(model.trees.length/chunk)}</button>}
  </>}
 </div>
}
