import type { BgStyle } from './bgfx';
import { buildKnowledgeTree, limbPoint } from './tree3d';
import type { Model } from './model';

export type ReportStyle = BgStyle | 'tree';
const tau=Math.PI*2;
const unit=(x:number)=>Math.min(1,Math.max(x,0));

// One bounded paint sequence per manual review. p=1 is also the reduced-motion frame.
export function reportPainter(ctx:CanvasRenderingContext2D, style:ReportStyle, model:Model, hue:string) {
  const tree=style==='tree'?buildKnowledgeTree(model,1100):null;
  const point=(x:number,y:number,r:number,color:string)=>{
    ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fillStyle=color;ctx.fill();
  };
  return (p:number)=>{
    ctx.setTransform(1,0,0,1,360,360);
    ctx.clearRect(-360,-360,720,720);
    const g=1-Math.pow(1-p,2);
    if(tree){
      const yaw=.38*(g-.5);
      const project=(x:number,y:number,z:number)=>[(x*Math.cos(yaw)-z*Math.sin(yaw))*129,134-y*132+z*18];
      for(const l of tree.limbs) {
        const end=unit((g-l.start)/(l.finish-l.start));
        if(!end)continue;
        ctx.strokeStyle=l.color;ctx.lineWidth=Math.max(1,l.width*.72);
        ctx.globalAlpha=l.root?.45:.75;ctx.beginPath();
        for(let i=0;i<=12;i++){
          const [x,y]=project(...limbPoint(l,end*i/12));
          ctx.lineTo(x,y);
        }
        ctx.stroke();
      }
      for(const n of [...tree.pts,...tree.nodes]){
        if(g<n.birth)continue;
        const [x,y]=project(n.x,n.y,n.z);
        ctx.globalAlpha='alpha' in n?n.alpha:.98;
        point(x,y,Math.max(1,n.r*.8),n.color);
      }
      ctx.globalAlpha=1;
    }else if(style==='flow'){
      // Shells of filaments unwind at different rates, leaving the centre open.
      const gradient=ctx.createLinearGradient(-220,-150,190,210);
      gradient.addColorStop(0,'#b2f3f9');gradient.addColorStop(.45,hue);gradient.addColorStop(1,'#fed8ac');
      ctx.strokeStyle=gradient;
      for(let i=0;i<108;i++){
        const f=i/108;
        ctx.globalAlpha=.23+.4*f;ctx.lineWidth=.65+1.1*f;
        ctx.beginPath();
        for(let k=0;k<=240;k++){
          const a=tau*k/240*unit(g*1.4-.36*f)+f*.84;
          const r=168+52*Math.sin(3*a+2.6*f+g*2)+32*Math.cos(2*a-3*f)+43*f;
          ctx.lineTo(r*Math.cos(a+.7*g),r*Math.sin(a+.7*g)*.93);
        }
        ctx.stroke();
      }
      ctx.globalAlpha=1;
    } else if(style==='eclipse'){
      const grad=ctx.createRadialGradient(0,0,116,0,0,325);
      grad.addColorStop(0,'#fff5dc');grad.addColorStop(.24,'#ffb076');grad.addColorStop(.28,'#e77a4caa');grad.addColorStop(1,'#a4352900');
      point(0,0,325,'#0000');ctx.fillStyle=grad;ctx.fill();
      point(-190*(1-g)-9,-13,191,'#0b101b');
      ctx.strokeStyle='#ffdfaa';ctx.lineWidth=1.3;
      ctx.beginPath();ctx.arc(0,0,202,.3,tau*g+.3);ctx.stroke();
    } else if(style==='halftone'){
      for(let i=0;i<28;i++){
        const r=18+10*i;
        for(let k=0;k<12+6*i;k++){
          const a=tau*k/(12+6*i)+.23*Math.cos(i*.3+g*3);
          const dot=unit(g*3-i/14)*(2.95+1.8*Math.cos(a*3+i*.41-g*4));
          if(dot)point(Math.cos(a)*r,Math.sin(a)*r,dot,i%7===1?'#ffdda0':hue);
        }
      }
    } else {
      // Ordered two-tone print, exposed from bottom to top.
      const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
      ctx.fillStyle='#cef1e5';
      for(let x=0;x<160;x++)for(let y=0;y<160;y++){
        const u=x/80-1,v=y/80-1;
        if(v>g*2-1 || u*u+v*v>.89)continue;
        const light=Math.cos(16*v+5*Math.sin(3*u+g*2)+Math.cos(u*9))*.28+.45-.21*v;
        if(16*light>bayer[(x%4)*4+y%4])ctx.fillRect(x*4-320,y*4-320,4,4);
      }
    }
  };
}
