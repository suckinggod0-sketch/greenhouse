import fins from './fins.json'
const {hypot,cos,sin,atan2,max,min}=Math
const sizeBias=fins.map(([x,y,z])=>max(0,hypot(x,y,z)-1.114)*.56)
const spin=(a:number,b:number,r:number)=>[cos(r)*a-sin(r)*b,sin(r)*a+cos(r)*b]
function rotate([x,y,z]:number[], [yaw,pitch]:number[]){
  ;[x,z]=spin(x,z,yaw)
  ;[y,z]=spin(y,z,pitch)
  ;[x,y]=spin(x,y,.31*sin(2*yaw))
  return [x,y,z]
}
const smooth=(a:number,b:number,v:number)=>{ const n=max(0,min(1,(v-a)/(b-a)));return n*n*(3-2*n) }
const norm=([x,y,z]:number[],r=1)=>{const k=r/hypot(x,y,z);return [k*x,k*y,k*z]}
// Mirror the fin vertex projection in prismMaterial, including its independent
// sway and shortening. No readPixels, mesh updates or additional WebGL draws.
function vertex(fin:number[],state:number[],clock:number){
  const [x,y,z,a,b,c,,tip]=fin
  const [nx,ny,nz]=rotate([a,b,c],state)
  const [, ,d,u,v]=state
  const ex=-u-1.63*nx,ey=-v-1.63*ny,ez=d-1.63*nz
  const gaze=Math.abs(nx*ex+ny*ey+nz*ez)/hypot(ex,ey,ez)
  const phi=a*6.13-b*4.15+c*2.74
  const beat=(clock-36)*(.471+.067*b-.045*c)
  const swell=.5+.4*sin(beat+phi+.24*sin(beat*.73+phi))+.1*sin(1.74*beat+phi*1.66)
  const rise=smooth(.057,.94,swell),span=hypot(x,y,z)
  const reach=span+(span-1)*(-.48+.61*rise)
  const sway=sin(beat*.84+phi+.56)*tip*.017
  const [i,j,k]=norm([b*.87-c*.28,c*.17-a*.87,a*.28-b*.17],sway)
  return rotate(norm([x+i,y+j,z+k],1.63*(reach+(.946-reach)*smooth(.21,.61,gaze))),state)
}
export function projectFins(state:number[],clock:number,focal:number,w:number,h:number){
  const [, ,z,u,v]=state
  const f=.5*focal*min(w,h)
  const centerX=w*.5+f*u/z,centerY=h*.5-f*v/z
  const radius=f*1.63/Math.sqrt(z*z-1.63**2)
  return fins.map((fin,id)=>{
    const [x,y,q]=vertex(fin,state,clock)
    const px=w*.5+(x+u)*f/(z-q),py=h*.5-(y+v)*f/(z-q)
    const dx=px-centerX,dy=py-centerY
    return {id,x:px,y:py,length:hypot(dx,dy)/radius,angle:atan2(dy,dx)}
  })
}
export type Fin = ReturnType<typeof projectFins>[number]
export function pickFin(tips: Fin[],x:number,y:number,w:number,h:number,last:number|undefined,used:Set<number>){
  const alpha=atan2(y-h/2,x-w/2)
  let best,score=-Infinity
  for(const tip of tips){
    if(used.has(tip.id)||tip.x<8||tip.y<8||tip.x>w-8||tip.y>h-8||tip.length<1.009)continue
    const match=cos(alpha-tip.angle)
    if(match<.24)continue
    if(Math.abs(tip.y-y)<30 && (x<w*.5 ? tip.x<x+14 : tip.x>x-14))continue
    const value=tip.length+match*.54+sizeBias[tip.id]+(last===tip.id ? .065 : 0)
    if(value>score){score=value;best=tip}
  }
  if(best)used.add(best.id)
  return best
}
// Turn the chosen fin into profile. Centre the lens on the same fin at both
// magnifications, leaving the open side of the silhouette for its children.
export function closeUp(id:number,right:boolean,depth:number){
  const fin=fins[id]
  const [,,,a,,c]=fin
  const yaw=atan2(-c,a)+(right?0:Math.PI)
  // Centre on the maximum extension, keeping the crown clear of the labels
  // even when the independent fin pulse reaches its high point.
  const [x,y]=rotate(fin,[yaw,0])
  return [yaw,0,depth===1?6.0:4.14,-x*1.63,-y*1.63]
}
