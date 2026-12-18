import * as T from 'three';
import {paint} from './paint.js';
import * as S from './mist.js';

const rad=Math.PI/180;
export function createColumns(canvas){
 let seed=7819182;
 const rnd=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
 const gl=canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'low-power',preserveDrawingBuffer:false});
 if(!gl)throw Error("WebGL 2 unavailable");
 const renderer=new T.WebGLRenderer({canvas,context:gl,antialias:true,alpha:false});
 renderer.info.autoReset=false;
 const world=new T.Scene(),camera=new T.PerspectiveCamera(57,1,.12,260);
 const maps=paint(),uniform=value=>({value});
 const U={screen:uniform(new T.Vector2()),turn:uniform(0),t:uniform(0),night:uniform(0),aspect:uniform(1),air:uniform(1),horizon:uniform(.445),pigment:uniform(maps.pigment),glaze:uniform(maps.glaze)};
 function mat(name,extras={}){
  return new T.ShaderMaterial({uniforms:U,vertexShader:S[name+'VS'],fragmentShader:S[name+'FS'],...extras})
 }
 function mesh(name,geo,order,extras={}){
  const obj=new T.Mesh(geo,mat(name,extras));obj.renderOrder=order;obj.frustumCulled=false;world.add(obj);return obj;
 }
 function repeat(name,shape,inst,order,extras){
  const g=new T.InstancedBufferGeometry();g.index=shape.index;g.attributes={...shape.attributes};
  for(const [field,rows] of Object.entries(inst)){
    const a=rows instanceof T.InstancedBufferAttribute?rows:new T.InstancedBufferAttribute(new Float32Array(rows.flat()),rows[0].length);
    g.setAttribute(field,a);g.instanceCount=a.count;
  }
  return mesh(name,g,order,extras);
 }
 const box=new T.BoxGeometry(1,1,1);
 mesh('field',new T.PlaneGeometry(2,2),-1,{depthWrite:false,depthTest:false});
 const base=[],pose=[];
 function column(x,z,width,bottom,yaw,side,height=width*4){
    const seed=rnd();
    if(base.some(([a,,b,r])=>Math.hypot(x-a,z-b)<Math.SQRT1_2*(width+r)))return;
    base.push([x,bottom,z,width]);pose.push([height,yaw,seed,side]);
 }
 // Positions are authored around the locked eye. Side indexes pick a quarter of the painted wrap.
 column(5.97,-11.,2.14,4.05,-.14,0,13.8);
 column(-4.70,-12.9,1.61,4.14,.084,3,9.9);
 column(-1.67,-20.6,4.65,0,-.10,1,33.8);
 column(-11.7,-21.2,3.46,0,.19,2,24);
 column(10.8,-30.2,2.77,0,-.21,3,22);
 column(-28.9,-36.1,3.0,0,.19,1,18.6);
 column(5.99,-32.,2.25,7.57,.34,0,12.6);
 column(-6.28,-38.4,2.47,9.48,.42,1,14.8);
 column(-2.72,-6.85,1.78,8.7,.36,2,10.7);
 function ring(count,from,to,fn){
  for(let i=0;i<count;i++){
   let a=(from+(i+.5+.44*(rnd()-.5))*(to-from)/count)*rad;
   fn(a,i);
  }
 }
 ring(8,55,308,(a,i)=>{
    const d=10.+rnd()*4;
    column(Math.sin(a)*d,-Math.cos(a)*d,1.45+rnd()*1.57,3.23+rnd()*2.17,rnd()*1.2,i%4,12.1+rnd()*3.);
 });
 ring(13,55,309,(a,i)=>{
    const d=20+13*rnd();
    column(Math.sin(a)*d,-Math.cos(a)*d,2.5+rnd()*2.2,i%4===0?6.7:0,.1+rnd(),(i+2)%4,16+rnd()*9);
 });
 ring(27,0,360,(a,i)=>{
    const d=38+14*rnd();
    column(Math.sin(a)*d,-Math.cos(a)*d,2.3+rnd()*4.7,i%3===1?8:0,.1+rnd(),i%4,14+rnd()*20);
 });
 const col=repeat('pillar',box,{base,pose},0);
 const detail=repeat('pillar',box,{base:[[0,2.16,-6.05,3.25]],pose:[[13.,.362,.35,0]]},0);
 detail.visible=false;

 function dispose(){
   world.traverse(obj=>{obj.geometry?.dispose();obj.material?.dispose()});
   maps.pigment.dispose();maps.glaze.dispose();renderer.dispose();
 }
 function frame(angle,tm,night,isolated=false){
   U.night.value=night;U.turn.value=angle;U.t.value=tm;
   col.visible=!isolated; detail.visible=isolated;
   if(isolated){
     const attr=detail.geometry.getAttribute('base');
     attr.setXYZW(0,6.05*Math.sin(angle),2.16,-6.05*Math.cos(angle),3.25);
     attr.needsUpdate=true;
   }
   renderer.info.reset();renderer.render(world,camera);
 }
 function size(width,height,ratio,isolated=false){
   renderer.setSize(Math.max(1,Math.round(width*ratio)),Math.max(1,Math.round(height*ratio)),false);
   U.screen.value.set(canvas.width,canvas.height);
   U.aspect.value=camera.aspect=width/height;camera.fov=width/height<1?74:58.6;
   camera.updateProjectionMatrix();
   const tangent=Math.tan(camera.fov*rad*.5);
   camera.position.set(0,1.54,0);
   camera.rotation.x=Math.atan(tangent*(isolated?.557:.11));
   U.horizon.value=isolated?.2215:.445;
 }
 return {frame,size,dispose,gl,renderer,maps,U,base,pose,box};
}
