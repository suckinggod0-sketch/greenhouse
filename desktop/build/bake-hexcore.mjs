// Run node desktop/build/bake-hexcore.mjs from the repository root.
// The file contains three consecutive little-endian indexed meshes. Each starts
// with uint32 vertex and index counts, then 8 signed shorts per vertex (position,
// anchor, detail) and uint16 indices. See metalRune.ts and hexcoreMaterial.ts.
// Ovals are composed in two opposite perspective views, then lifted onto a unit sphere.
// Each row describes the centre, two radii and clockwise tilt in that view's design grid.
import { writeFileSync } from 'node:fs';

const front = [
  // Three large openings, a fan of graduated petals and two streams of small windows.
  [298,277,54,32,-22], [400,312,70,49,74], [318,375,63,42,31],
  [478,327,55,24,-76], [301,445,62,23,1], [312,484,43,15,-7],
  [260,235,47,20,-34], [208,236,26,14,-55], [205,278,15,9,-64],
  [181,242,17,9,-66], [172,273,13,6,-70], [157,254,10,4,-70],
  [192,211,12,6,-51], [223,196,17,9,-45], [269,190,27,11,-21],
  [312,196,17,8,-17], [336,206,15,8,-10], [353,230,16,12,5], [382,228,8,7,0],
  [429,201,30,20,12], [463,238,24,19,54], [501,256,23,10,69],
  [518,300,17,6,72], [527,315,10,5,90], [525,361,15,4,94],
  [380,181,16,7,18], [388,197,7,4,18], [402,161,36,15,17],
  [349,141,22,9,8], [299,151,22,9,-14], [274,143,21,5,-18],
  [371,134,21,4,12], [426,234,7,5,0], [468,183,27,5,43],
  [501,368,36,15,-63], [496,412,26,10,-46], [480,445,17,9,-42],
  [457,470,18,11,-43], [428,481,18,12,-45], [400,482,17,12,-55],
  [390,465,17,9,-30], [400,444,14,7,-7], [322,506,29,9,-6],
  [345,520,22,6,-8], [241,371,11,8,10], [245,396,19,12,9], [265,413,10,5,-6],
  [252,469,13,8,12], [240,454,7,5,44], [167,312,8,6,64],
  [155,328,8,4,67], [146,351,7,4,70], [146,383,9,4,75],
  [158,429,13,5,64], [187,476,13,4,52], [228,507,15,4,35],
  [185,308,5,5,0], [201,313,4,5,0], [219,322,3,4,0],
  [312,179,6,3,0], [355,254,5,4,0], [435,245,4,3,0], [474,267,5,4,0],
  [381,444,5,3,-4], [270,474,6,4,-9], [160,298,5,3,66], [519,275,5,3,65]
];
const reverse = [
  // A single off-axis window reveals the perforated star one shell below.
  [347,285,154,115,99], [207,235,70,25,-69], [176,204,46,14,-70],
  [166,169,35,10,-59], [260,155,26,18,-68], [222,123,30,15,-66],
  [270,84,40,22,-49], [322,91,40,25,-63], [391,79,37,28,40],
  [444,106,16,11,-55], [423,130,10,8,0], [487,108,35,15,-28],
  [508,146,46,19,4], [513,205,70,25,37], [493,264,57,23,51],
  [504,332,34,16,48], [558,180,14,12,5], [592,229,14,11,80],
  [552,276,17,13,8], [543,302,9,7,19], [481,380,22,12,64],
  [547,396,24,18,-26], [503,430,35,15,-52], [461,407,12,8,16],
  [396,503,35,11,-11], [363,479,47,29,-11], [294,478,22,16,39],
  [209,377,21,12,48], [214,348,13,9,48], [191,335,14,10,24],
  [317,45,15,7,-12], [419,32,17,6,16], [379,35,8,5,12],
  [349,43,9,7,16], [199,403,12,7,18], [310,453,10,7,-10],
  [598,302,16,6,88], [569,355,21,13,-6], [612,263,18,7,89],
  [575,206,7,4,39], [228,410,8,6,-4], [423,459,8,6,39], [255,455,10,6,45]
];

const { sin, cos, sqrt, hypot, PI } = Math;
const tau=2*PI;
const norm=([x,y,z])=>{const s=hypot(x,y,z);return [x/s,y/s,z/s];};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dist=(a,b)=>hypot(...sub(a,b));
const shift=(a,b,t)=>a.map((v,i)=>v+b[i]*t);
let seed=27183;
function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;}

// Convert a screen location to the nearest ray intersection in object space.
function lift(x,y,sign) {
  const d=10/1.63, q=x*x+y*y;
  const s=sqrt(d*d-1)/(d+sqrt(Math.max(0,1-q)));
  return norm([x*s*sign, -y*s, sign*sqrt(Math.max(0,1-q*s*s))]);
}

// Keep enough tissue between neighbouring apertures for both coloured cut faces.
const holes=[];
// Test containment in the tangent plane. Two nested contours can have
// disjoint perimeters yet cut into the very same patch of skin.
function inside(p,ring,c){
  const right=cross(c,[.38,.97,.31]), up=cross(c,right);
  const project=(q,u)=>dot(q,u)/dot(q,c);
  const x=project(p,right), y=project(p,up);
  let hit=false;
  for(let j=0,k=ring.length-1;j<ring.length;k=j++){
    const a=ring[j], b=ring[k], ay=project(a,up), by=project(b,up);
    if((ay>y)===(by>y))continue;
    const ax=project(a,right), bx=project(b,right);
    if(x<ax+(bx-ax)*(y-ay)/(by-ay))hit=!hit;
  }
  return hit;
}
function place(center,outline,minor,minScale=0.53) {
  const near=holes.filter(h=>dist(h.center,center)<h.radius+outline.radius+.035);
  const phase=tau*rand(), bend=rand()-.5;
  const sides=Math.max(16,Math.ceil(tau*sqrt(minor*outline.radius)/.019));
  for(let scale=1;scale>=minScale;scale*=.955){
    const ring=Array.from({length:sides},(_,j)=>{
      const a=tau*j/sides;
      const f=scale*(1+.036*sin(3*a+phase)+.014*cos(4*a-phase));
      return outline(f*cos(a), f*sin(a)*(1+bend*.25*cos(a)));
    });
    const radius=Math.max(...ring.map(p=>dist(center,p)));
    let conflict=false;
    for (const h of near) {
      const gap=.012+.045*Math.min(h.minor,minor);
      if(dist(center,h.center)>radius+h.radius+gap)continue;
      if(inside(center,h.ring,h.center)||inside(h.center,ring,center)||h.ring.some(p=>dist(center,p)<minor*scale*.72) ||
         ring.some(p=>dist(h.center,p)<h.minor*.72 || h.ring.some(q=>dot(p,q)>1-gap*gap/2))){
        conflict=true;break;
      }
    }
    if(!conflict){
      holes.push({ring,center,radius,minor:minor*scale});
      return true;
    }
  }
  return false;
}
function panel(spec,cx,cy,R,sign) {
  for(const [x,y,A,B,theta] of spec) {
    const a=theta*PI/180;
    const map=(u,v)=>lift((x-cx+A*u*cos(a)-B*v*sin(a))/R,
                         (y-cy+A*u*sin(a)+B*v*cos(a))/R,sign);
    const center=map(0,0);
    map.radius=Math.max(dist(center,map(1,0)),dist(center,map(-1,0)));
    place(center,map,Math.min(map.radius,dist(center,map(0,1))),.48);
  }
}
function petal(angle,depth,long,short,tilt) {
  const c=norm([cos(angle),sin(angle),depth]);
  const t=[-sin(angle),cos(angle),0], b=cross(c,t);
  const u=shift(t.map(v=>v*cos(tilt)),b,sin(tilt));
  const v=cross(c,u);
  const map=(a,d)=>norm(shift(shift(c,u,long*a),v,short*d));
  map.radius=long;
  return place(c,map,short,.48);
}
panel(front,328,332,211,1);
panel(reverse,379,268,260,-1);
// Smaller fans between the two principal faces. Keep a few dark breaks in
// the pattern and separate the oval openings with streams of tiny pores.
function fan(deg,y,long,short,tilt){
  const a=deg*PI/180;
  const c=[sin(a)*sqrt(1-y*y),y,cos(a)*sqrt(1-y*y)];
  return petal(Math.atan2(y,c[0]),c[2]/hypot(c[0],y),long,short,tilt);
}
// Bridge the equator between the two compositions with fans and satellite pores.
for (let i=0;i<12;i++){
  const a=i*tau/12+.035;
  petal(a,.036*cos(3*a),.32,.235+rand()*.052,(rand()-.5)*1.8);
}
for (let i=0;i<12;i++){
  const a=(i+.47)*tau/12;
  petal(a,-.022,.238,.068,1.37);
  for(const d of [-1,1])petal(a+.073*d,.11*d,.068,.037,1.29);
}
for(let j=0;j<64;j++)petal(j*tau/64, .32*cos(j*2.1),.076,.047,rand()*2);

for(const spec of [
  [240,.43,.312,.185,.14],[118,-.095,.29,.21,-.38],
  [227,-.74,.281,.175,.78],[322,-.19,.22,.122,.12],
  [222,.81,.255,.153,.46],[119,.59,.243,.16,.38],[242,-.28,.23,.14,-.64],
  [124,-.66,.208,.151,-.28],[338,-.83,.18,.13,.0],[320,-.57,.228,.11,.28],
  [301,.11,.21,.14,.44],[163,.90,.212,.14,-.68],[313,.73,.153,.133,-.2],
  [33,-.39,.17,.095,.76],[146,-.90,.16,.111,.29],[35,-.81,.15,.115,.05],
  [302,.49,.17,.092,.13],[112,.30,.16,.12,.93],[247,.05,.153,.081,1.13],
  [297,-.21,.133,.073,.51],[64,-.46,.13,.071,.12],[59,-.67,.131,.071,-.1],
  [137,.81,.11,.074,1.44],[66,.4,.13,.052,.12],[221,-.16,.122,.07,-.23],
  [294,-.47,.129,.063,.65],[67,-.01,.102,.055,.61],
])fan(...spec);

// Incremental convex hull of the sampled directions. On a sphere these
// triangles are Delaunay. Remove the caps bounded by each contour.
function tissue(points, ids) {
  const n=points.length;
  const idx=Array.from({length:n},(_,i)=>i);
  for(let i=n-1;i>0;i--){
    const j=Math.floor(rand()*(i+1));
    [idx[i],idx[j]]=[idx[j],idx[i]];
  }
  const faces=[];
  const add=(a,b,c)=>{
    const q=points[a];
    const [x,y,z]=cross(sub(points[b],q),sub(points[c],q));
    faces.push({a,b,c,x,y,z,d:x*q[0]+y*q[1]+z*q[2]});
  };
  const [a,b,c,d]=idx;
  for(const [i,j,k,h] of [[a,b,c,d],[a,b,d,c],[a,c,d,b],[b,c,d,a]]){
    const p=points[i];
    if(dot(cross(sub(points[j],p),sub(points[k],p)),sub(points[h],p))<0)add(i,j,k);
    else add(i,k,j);
  }
  const edges=new Map();
  function toggle(a,b){
    if(!edges.delete(b*n+a))edges.set(a*n+b,[a,b]);
  }
  for(let i=4;i<n;i++){
    const m=idx[i], [x,y,z]=points[m];
    edges.clear();
    for(let j=faces.length-1;j>=0;j--){
      const f=faces[j];
      if(f.x*x+f.y*y+f.z*z<=f.d)continue;
      toggle(f.a,f.b);toggle(f.b,f.c);toggle(f.c,f.a);
      faces[j]=faces[faces.length-1];faces.pop();
    }
    for(const [p,q] of edges.values())add(p,q,m);
  }
  if(faces.length!==2*n-4)throw Error('Incomplete shell');
  return faces.filter(({a,b,c})=>ids[a]<0 || ids[a]!==ids[b] || ids[b]!==ids[c]);
}

const positions=[], groups=[], vertices=[], triangles=[];
const put=(p,c,lip,size)=>vertices.push(...p,...c,lip,size);
const loops=[];
for(const [id,h] of holes.entries()){
  const start=positions.length;
  for (const p of h.ring) {
    positions.push(p);groups.push(id);put(p,h.center,0,h.minor);
  }
  loops.push({start,count:h.ring.length,...h});
}
// Additional vertices limit chord error across the unperforated patches.
// Store distance to the nearest aperture on solid tissue. This gives
// the reflected light a curved shoulder beyond the bevel itself.
const samples=19200;
for(let i=0;i<samples;i++){
  const z=1-(i+.5)*2/samples,r=sqrt(1-z*z),a=i*2.39996323;
  const p=[r*cos(a),r*sin(a),z];
  let d=.19;
  for(const h of holes){
    const alignment=dot(h.center,p);
    if(alignment<1-(d+h.radius)**2/2)continue;
    if(alignment>1-h.radius**2/2 && inside(p,h.ring,h.center)){d=0;break;}
    for(const q of h.ring)d=Math.min(d,sqrt(Math.max(0,2-2*dot(p,q))));
  }
  if(d<.014)continue;
  positions.push(p);groups.push(-1);put(p,p,-Math.round(d*16384),0);
}
const faces=tissue(positions,groups);
const boundary=new Set(), n=positions.length;
for (const {a,b,c} of faces){
  triangles.push(a,b,c);
  for(const [i,j] of [[a,b],[b,c],[c,a]]){
    if(!boundary.delete(j*n+i))boundary.add(i*n+j);
  }
}
for(const {start,count,ring,center,minor} of loops) {
  let prev=start;
  for(let k=1;k<=3;k++){
    const next=vertices.length/8;
    for(let j=0;j<count;j++){
      const m=(j+1)%count;
      put(ring[j],center,k,minor);
      if(k===1 && !boundary.delete((start+j)*n+start+m) && !boundary.delete((start+m)*n+start+j))
        throw Error('Pore contour crosses a triangle at '+(start+j));
      triangles.push(prev+j,prev+m,next+j,next+j,prev+m,next+m);
    }
    prev=next;
  }
}
if(boundary.size)throw Error('Unexpected free edges');
console.log({pores:holes.length});
function encode(){
  const count=vertices.length/8;
  if(count>65535)throw Error('Shell needs larger indices');
  const header=new Uint32Array([count,triangles.length]);
  const data=new Int16Array(vertices.map((v,i)=>Math.round(v*(i%8===6?1:16384))));
  const indices=new Uint16Array(triangles);
  if(triangles.some(i=>i>=count))throw Error('Bad vertex index');
  console.log({count,triangles:indices.length/3});
  return Buffer.concat([header,data,indices].map(a=>Buffer.from(a.buffer)));
}

// Filigree crests. Each is a pair of tapered, curved membranes that
// intersect the sphere at their roots. Long fins follow the three main axes.
const chunks=[encode()];
function sheet(rows,cols,sample){
  const start=vertices.length/8;
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    sample(i/cols,j/rows);
    if(i===cols||j===rows)continue;
    const a=start+j*(cols+1)+i, b=a+cols+1;
    triangles.push(a,a+1,b,b,a+1,b+1);
  }
}
function crest(axis,len,width,tilt,sweep){
  const a=norm(cross(axis,[.07,.12,-1]));
  const b=cross(axis,a);
  const right=shift(a.map(v=>v*cos(tilt)),b,sin(tilt));
  const up=cross(axis,right);
  sheet(14,6,(f,t)=>{
    const x=f*2-1;
    const w=width*(.013+(1-t)**1.71)*(1+.11*sin(t*17.+sweep*30));
    const p=axis.map(v=>v*(.957+(len+.043)*t));
    const q=shift(shift(p,right,w*x+sweep*t*t+.014*sin(t*5.)),up,w*x*x*.32+.012*sin(PI*t));
    put(q,axis,16384*x,t);
  });
}
vertices.length=triangles.length=0;
for(const [deg,len,width,depth,sweep] of [
  [76,.32,.164,.04,-.035], [165,.37,.19,.09,.06], [17,.27,.168,.10,-.03],
  [-154,.28,.165,-.03,-.075], [-126,.21,.146,.04,-.036], [-57,.145,.121,.08,.033],
  [42,.18,.14,-.48,-.032], [118,.255,.17,.58,.06], [-26,.255,.16,-.65,.04],
  [196,.18,.17,.71,.02], [61,.20,.156,1.85,.05], [-92,.215,.13,-2,.08],
  [131,.24,.176,-1.38,-.04], [-65,.24,.14,1.18,-.055]
]){
  const angle=deg*PI/180;
  const axis=norm([cos(angle),sin(angle),depth]);
  crest(axis,len,width,.15,sweep);
  crest(axis,len*.83,width*.79,-1.16,-sweep);
}
// Crests on the far meridians enter the silhouette as the core turns.
for(let i=0;i<10;i++) {
  const a=tau*(i+.22)/10;
  if(Math.abs(sin(a))>.978)continue;
  const axis=norm([.06*cos(4*a),sin(a),cos(a)]);
  crest(axis,.215+.072*rand(),.188,.33,.043);
  crest(axis,.185,.139,-.9,-.079);
}
for(let i=0;i<85;i++){
  const angle=i*2.39996323, z=1-(i+.5)*2/85, r=sqrt(1-z*z);
  crest([r*cos(angle),r*sin(angle),z],.036+.075*rand(),.048+.043*rand(),rand()*PI,.018);
}
chunks.push(encode());

// Reuse this smooth support for the different layers of the internal lattice.
vertices.length=triangles.length=0;
sheet(42,84,(u,v)=>{
  const a=u*tau, b=PI*v;
  const q=[cos(a)*sin(b),cos(b),sin(a)*sin(b)];
  put(q,[0,0,0],0,0);
});
chunks.push(encode());
writeFileSync(new URL('../src/renderer/src/greenhouse-v2/runePores.bin',import.meta.url),Buffer.concat(chunks));
