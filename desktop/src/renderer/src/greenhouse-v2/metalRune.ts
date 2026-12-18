import encoded from './runePores.bin?inline&url';
import sheets from './junctions.bin?inline&url';
import {vertex, fragment} from './hexcoreMaterial';
const pads=[{"angle":-97,"z":-0.408,"gap":0.1258373285725629,"score":0.11},{"angle":-1,"z":-0.36,"gap":0.07192310427476938,"score":0.020923104274769375},{"angle":132,"z":-0.36,"gap":0.03853665966666977,"score":0.023536659666669766}];
// Centre of the aperture lies on the -Z face. The three load-bearing tips
// dive behind the cut edge to solid skin. Other tips have free boundaries.
const starArms=[pads[0].angle,-43,pads[1].angle,72,pads[2].angle,191]
function buildDiaphragm(){
  const pts=[],idx=[],n=240,rows=48
  for(let i=0;i<=rows;i++)for(let j=0;j<n;j++){
    const a=j*2*Math.PI/n,r=i/rows
    const closest=pads.reduce((best,pad)=>{
      const s=pad.angle*Math.PI/180
      const d=Math.cos(a-s)
      return d>best.d ? {d,z:pad.z}:best
    },{d:-2,z:0})
    const f=Math.max(0,Math.min(1,(closest.d-.68)/.285))
    const root=f*f*(3-2*f)
    pts.push(closest.z,root,0,0,0,0,r*Math.cos(a),r*Math.sin(a))
    if(i<rows){
      const t=i*n+j,k=i*n+(j+1)%n
      idx.push(t,t+n,k,k,t+n,k+n)
    }
  }
  return {pts,idx}
}
// Contiguous fronts and backs baked together for each of the three views.
function assembled(){
 const data=decode(sheets)
 const [nv,ni]=new Uint32Array(data.buffer,0,2)
 const v=new Int16Array(data.buffer,8,nv*8),idx=new Uint32Array(data.buffer,8+16*nv,ni)
 const pts=new Float32Array(v.length)
 for(let k=0;k<v.length;k++)pts[k]=v[k]/(k%8===7?1024:16384)
 return {pts,idx}
}
// R stores the fixed web boundary. G is local distance to a fenestra,
// B controls its phase and A the maximum contraction of that cell.
function membraneMap(gl:WebGL2RenderingContext){
  const w=1024
  const cvs=document.createElement('canvas');cvs.width=cvs.height=w
  const ctx=cvs.getContext('2d')!
  ctx.translate(w/2,w/2)
  ctx.scale(.484*w,.484*w)
  const r=[1.03,.736,1.03,.838,1.03,.792]
  const pt=(i:number,t:number,w=0):[number,number]=>{
    const a=starArms[i]*Math.PI/180
    return [t*Math.cos(a)-w*Math.sin(a),t*Math.sin(a)+w*Math.cos(a)]
  }
  ctx.beginPath()
  ctx.moveTo(...pt(0,r[0],-.022))
  for(let i=0;i<6;i++){
    const j=(i+1)%6
    if(i%2===0)ctx.lineTo(...pt(i,r[i],.022))
    const w=j%2?0:-.022
    ctx.bezierCurveTo(...pt(i,.513,i%2?.162:.017),...pt(j,.52,j%2?-.158:-.022),...pt(j,r[j],w))
  }
  ctx.closePath();ctx.fill()
  const field=ctx.getImageData(0,0,w,w).data
  const data=new Uint8Array(w*w*4)
  // A two-pass signed distance field protects the narrow ligaments between
  // a pore and the outline as the soft tissue opens and closes.
  const inside=new Uint8Array(w*w),dist=new Float32Array(w*w)
  for(let i=0;i<w*w;i++){
    inside[i]=field[i*4+3]>127?1:0;dist[i]=100
  }
  for(let i=w+1;i<w*w-w;i++){
    if(inside[i]!==inside[i+1]||inside[i]!==inside[i-1]||
       inside[i]!==inside[i-w]||inside[i]!==inside[i+w])dist[i]=.5
    dist[i]=Math.min(dist[i],dist[i-1]+1,dist[i-w]+1,dist[i-w-1]+1.414,dist[i-w+1]+1.414)
  }
  for(let i=w*w-w-2;i>w;i--){
    dist[i]=Math.min(dist[i],dist[i+1]+1,dist[i+w]+1,dist[i+w+1]+1.414,dist[i+w-1]+1.414)
    const d=(inside[i]?1:-1)*dist[i]/(.484*w)
    data[4*i]=Math.round(Math.min(255,Math.max(0,127.5+d*1593.75)))
  }
  // angle, radial position, half length, half width, tilt, taper, contraction
  const holes=[
    [starArms[0],.618,.133,.06,4,.31,.14],
    [-43,.507,.114,.065,-7,.33,.46],
    [starArms[2],.607,.167,.047,3,.37,.39],
    [72,.55,.146,.079,6,.28,.28],
    [starArms[4],.597,.154,.052,-3,.4,.41],
    [191,.544,.102,.068,6,.41,.29],
    [-120,.376,.097,.108,36,-.18,.18],
    [-85,.348,.06,.052,29,-.2,.39],
    [-57,.366,.079,.108,-33,.26,.19],
    [-21,.353,.064,.055,0,.3,.41],
    [5,.395,.111,.108,38,.22,.15],
    [44,.362,.088,.094,-33,.16,.26],
    [84,.351,.087,.09,-31,.3,.19],
    [121,.375,.084,.113,-23,.29,.14],
    [154,.341,.069,.066,-19,.4,.3],
    [185,.369,.095,.107,-23,.3,.27],
    [216,.357,.059,.049,-21,.2,.53],
    [224,.432,.046,.06,-13,.27,.37],
    [103,.423,.043,.039,28,.34,.72],
    [69,.381,.03,.028,31,.22,.67],
    [-33,.431,.044,.035,41,.27,.27],
    [-95,.433,.034,.044,13,.33,.28]
  ]
  const gap=new Float32Array(w*w).fill(1)
  for(let n=0;n<holes.length;n++){
    const [deg,r,len,width,slant,skew,power]=holes[n]
    const a=deg*Math.PI/180,b=(deg+slant)*Math.PI/180
    const k=w*.484,cx=w*.5+k*r*Math.cos(a), cy=w*.5+k*r*Math.sin(a)
    const range=Math.max(width,len)*k*1.65+15
    const co=Math.cos(b),si=Math.sin(b)
    // Fit the oval as a whole before storing it. This keeps neighbouring
    // fenestrae apart even at maximum extension without a hard corner.
    function fits(scale:number){
      for(let j=0;j<36;j++){
        const t=2*Math.PI*j/36
        const u=Math.cos(t),v=Math.sin(t)*(1-skew*u)
        const x=Math.floor(cx+(u*co*len-v*si*width)*k*scale)
        const y=Math.floor(cy+(u*si*len+v*co*width)*k*scale)
        if(gap[y*w+x]<.022)return false
      }
      return true
    }
    let scale=1
    while(scale>.46&&!fits(scale))scale*=.93
    if(n>=17&&scale<.53)continue
    for(let j=Math.max(0,Math.floor(cy-range));j<Math.min(w,cy+range);j++)
      for(let i=Math.max(0,Math.floor(cx-range));i<Math.min(w,cx+range);i++){
        const x=(i+.5-cx)/k,y=(j+.5-cy)/k
        const u=(x*co+y*si)/(len*scale)
        const v=(y*co-x*si)/(width*scale)/(1-skew*u)
        const dist=Math.hypot(u,v)+.03*Math.cos(3*Math.atan2(u,v)+a)*Math.min(1,u*u+v*v)
        const margin=(dist-1)*scale*Math.min(width,len)
        const slot=j*w+i,q=slot*4
        gap[slot]=Math.min(gap[slot],margin)
        const mask=Math.round(255*(1-.69*dist))
        if(mask<=data[q+1])continue
        data[q+1]=mask
        data[q+2]=Math.floor(255*((n*.61803398+.37)%1))
        data[q+3]=Math.round(power*255)
      }
  }
  gl.activeTexture(gl.TEXTURE2)
  const membrane=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,membrane)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,w,0,gl.RGBA,gl.UNSIGNED_BYTE,data)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  gl.activeTexture(gl.TEXTURE0);return membrane
}
function decode(url: string) {
  const raw = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

// Pre-baked indexed shell and junction geometry. The reading recap keeps its separate mesh.
export function prepare(gl: WebGL2RenderingContext, paint = fragment) {
  const program = gl.createProgram()!;
  const buffers: WebGLBuffer[] = [];
  const layers: { vao: WebGLVertexArrayObject; size: number; wide?:boolean }[] = [];
  const dispose = () => {
    gl.bindVertexArray(null);
    gl.useProgram(null);
    for (const b of buffers) gl.deleteBuffer(b);
    for (const {vao} of layers) gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
  };
  try {
    for (const [type, src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,paint]] as const) {
      const sh=gl.createShader(type)!;
      gl.shaderSource(sh,'#version 300 es\nprecision highp float;\n'+src);
      gl.compileShader(sh);
      gl.attachShader(program,sh);
      gl.deleteShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh) || 'shader');
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || 'link');
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    const bytes = decode(encoded);
    let offset=0;
    const upload=(target:number, data:ArrayBufferView<ArrayBuffer>)=>{
      const b=gl.createBuffer()!;
      buffers.push(b);
      gl.bindBuffer(target,b);
      gl.bufferData(target,data,gl.STATIC_DRAW);
    };
    const take=(length:number)=>{
      offset+=length;
      return bytes.subarray(offset-length,offset);
    };

    for (let i=0;i<3;i++) {
      const header=new DataView(bytes.buffer,offset,8);
      const count=header.getUint32(0,true),size=header.getUint32(4,true);
      offset+=8;
      const vao=gl.createVertexArray()!;
      layers.push({vao,size});
      gl.bindVertexArray(vao);
      const arr=take(count*16)
      upload(gl.ARRAY_BUFFER,arr);
      upload(gl.ELEMENT_ARRAY_BUFFER,take(size*2));
      gl.vertexAttribPointer(0,3,gl.SHORT,false,16,0);
      gl.vertexAttribPointer(1,3,gl.SHORT,false,16,6);
      gl.vertexAttribPointer(2,2,gl.SHORT,false,16,12);
      for(let k=0;k<3;k++) gl.enableVertexAttribArray(k);

    }
    if(offset!==bytes.length) throw Error('Unexpected mesh length');
    const [cam,view,time,layer,day]=['cam','view','time','layer','day'].map(k=>gl.getUniformLocation(program,k));
    const mesh=({pts,idx}:{pts: ArrayLike<number>,idx:ArrayLike<number>})=>{
      const vao=gl.createVertexArray()!
      const data={vao,size:idx.length,wide:pts.length/8>65535}
      layers.push(data);gl.bindVertexArray(vao)
      upload(gl.ARRAY_BUFFER,new Float32Array(pts))
      upload(gl.ELEMENT_ARRAY_BUFFER,data.wide?new Uint32Array(idx):new Uint16Array(idx))
      for(let k=0;k<3;k++){
        gl.vertexAttribPointer(k,k===2?2:3,gl.FLOAT,false,32,12*k)
        gl.enableVertexAttribArray(k)
      }
      return data
    }
    const insert=buildDiaphragm()

    const diaphragm=mesh(insert)
    const threads=mesh(assembled())
    const list=[layers[0],layers[1],threads,diaphragm,diaphragm,layers[2]]

    const passes=[0,1,5,2,3,4].map(id=>({id,...list[id]}))
    return {program,layers:passes,cam,view,time,layer,day,dispose};
  } catch(error) { dispose(); throw error; }
}

const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
export const orbit = 72; // seconds per turn
export const focal = 4.1;
export const home = [0,0,9.94,0,.09];

export function render(gl:WebGL2RenderingContext, scene:ReturnType<typeof prepare>, state:number[], clock:number, light:number, ghost=false) {
  const [yaw,pitch,z,dx,dy]=state;
  const {drawingBufferWidth:w,drawingBufferHeight:h}=gl;
  const f=focal*Math.min(w,h);
  gl.useProgram(scene.program);
  gl.clearColor(0,0,0,0);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.uniform3f(scene.cam,yaw,pitch,z);
  gl.uniform4f(scene.view,f/w,f/h,dx,dy);
  gl.uniform1f(scene.time,clock);
  gl.uniform1f(scene.day,light);
  for(const {id,vao,size,wide} of scene.layers) {
    if(ghost){
      if(id===1||id===5||id===6)continue;
      gl.depthMask(id!==0);
    }
    if(id===2) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.bindVertexArray(vao);
    gl.uniform1f(scene.layer,id);
    gl.drawElements(gl.TRIANGLES,size,wide?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT,0);
  }
  gl.depthMask(true);
  gl.disable(gl.BLEND);
}
// Optical pass for the model only. All interface elements live outside this canvas.
const screenVert=`#version 300 es
void main() {
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.-1.,0.,1.);
}`
const screenFrag=`#version 300 es
precision highp float;
uniform sampler2D eye;
uniform vec2 dims, origin, skew;
uniform float radius, power, daylight, detailMix;
out vec4 outColor;
vec3 sampleScene(vec2 uv,vec3 paper){
  vec4 c=texture(eye,uv);
  return c.rgb+paper*(1.-c.a);
}
void main(){
  vec3 bg=mix(vec3(9,17,34),vec3(241,249,249),daylight)/255.;
  vec2 pixel=gl_FragCoord.xy-origin;
  vec2 at=gl_FragCoord.xy/dims;
  // With off-axis framing the sphere silhouette is an ellipse.
  // Evaluate distance from its projected centre, including the foreshortening.
  float shear=dot(pixel,skew);
  float r=sqrt(max(0.,dot(pixel,pixel)-shear*shear))/radius;
  vec3 original=sampleScene(at,bg);
  if(r==0. || r>1.48 || power==0.){outColor=texture(eye,at);return;}
  float u=min(r,1.);
  float strength=power*pow(u,2.62);
  vec2 axis=pixel/max(length(pixel),1.);
  vec2 ray=axis*strength*radius*(detailMix>1.5?.023:.027)/dims;
  vec2 tangent=vec2(-axis.y,axis.x)*strength*radius*.002/dims;
  // Integrate overlapping wavelength bands rather than outlining edges.
  // Light backgrounds absorb red just outside the rim. In dim light the
  // luminous short wavelengths instead spill over the silhouette.
  float coverage=0.;vec3 energy=vec3(0.), weights=vec3(0.);
  float lod=max(0.,log2(max(1.,strength*radius*(detailMix>1.5?.0033:.0062))));
  for(int i=-5;i<=5;i++){
    float t=float(i)*.2;
    float b=t*(2.*daylight-1.);
    vec3 w=max(vec3(0.),1.-abs(b-vec3(-.65,.105,.61))*vec3(1.24,1.55,1.3));
    w*=w;
    if(detailMix>1.5 && i==0) w+=vec3(.43);
    vec2 support=at+ray*t;
    vec4 tap=textureLod(eye,support+tangent*sin(float(i)*2.3),lod);
    vec3 col=tap.rgb+bg*(1.-tap.a);
    coverage+=tap.a*dot(w,vec3(.333333));energy+=col*w;
    weights+=w;
  }
  vec3 c=energy/weights;coverage/=dot(weights,vec3(.333333));float glow=0.;
  // Catch narrow turquoise reflections on both sides of the outer shell.
  if(r>.65 && r<1.34) {
    float haloLOD=max(0.,log2(radius*.055));
    vec3 spectrum=vec3(0.);
    for(int j=-1;j<=1;j++){
      vec4 z=textureLod(eye,at+float(j)*axis*radius*.026/dims,haloLOD);
      spectrum+=max(vec3(0.),z.rgb-z.r)*z.a;
    }
    float edge1=smoothstep(.65,.91,r)*(1.-smoothstep(1.14,1.34,r));
    float f=clamp(spectrum.g*.45,0.,1.)*min(1.,strength)*edge1;
    c=mix(c,vec3(.17,.978,.954),(detailMix>1.5?.187:.26)*f);
    glow=.29*f;c+=vec3(.018,.087,.084)*f*(detailMix>1.5?.66:1.);
  }
  float edge=smoothstep(.88,.999,r)*(1.-smoothstep(1.064,1.17,r));
  c=mix(c,original,(detailMix>1.5?.025:.40)*edge*min(strength,1.));
  if(detailMix>1.5)c=mix(original,c,.60+.4*smoothstep(.6,.94,r));
  float m=smoothstep(.0,.08,strength);float a0=texture(eye,at).a;float a=mix(a0,coverage,(.60+.4*smoothstep(.6,.94,r))*(1.-.025*edge*min(strength,1.))*m);a+=glow*(1.-a);outColor=vec4(clamp(mix(original,c,m)-bg*(1.-a),vec3(0.),vec3(a)),a);
}`
function lens(gl:WebGL2RenderingContext) {
  const pass=gl.createProgram()!
  for(const [type,src] of [[gl.VERTEX_SHADER,screenVert],[gl.FRAGMENT_SHADER,screenFrag]] as const){
    const sh=gl.createShader(type)!;gl.shaderSource(sh,src);gl.compileShader(sh)
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh)||'shader')
    gl.attachShader(pass,sh);gl.deleteShader(sh)
  }
  gl.linkProgram(pass)
  if(!gl.getProgramParameter(pass,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pass)||'link')
  const [dims,radius,power,daylight,origin,skew]=['dims','radius','power','daylight','origin','skew'].map(n=>gl.getUniformLocation(pass,n))
  const texture=gl.createTexture()
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D,texture)
  for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  let w=0,h=0
  const detailMix=gl.getUniformLocation(pass,'detailMix')
  const draw=(z:number,intensity:number,light:number,dx:number,dy:number)=>{
    if(w!==gl.drawingBufferWidth||h!==gl.drawingBufferHeight){
      w=gl.drawingBufferWidth;h=gl.drawingBufferHeight
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    }
    gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,w,h)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.disable(gl.DEPTH_TEST);gl.useProgram(pass);gl.bindVertexArray(null)
    gl.uniform1f(detailMix,2);gl.uniform2f(dims,w,h)
    const k=z*z-1.63*1.63,scale=.5*focal*Math.min(w,h)
    const shift=scale*z/k
    gl.uniform2f(origin,w*.5+dx*shift,h*.5+dy*shift)
    const l=Math.sqrt(k+dx*dx+dy*dy)
    gl.uniform2f(skew,dx/l,dy/l)
    gl.uniform1f(radius,scale*1.63/Math.sqrt(k))
    gl.uniform1f(power,intensity);gl.uniform1f(daylight,light)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.enable(gl.DEPTH_TEST)
  }
  return {draw,dispose(){gl.deleteTexture(texture);gl.deleteProgram(pass)}}
}
export type TipCanvas = HTMLCanvasElement & { tipFrame?: (state:number[],clock:number,focal:number)=>void };
export type RuneAction='near'|'back'|'side'|'home'|'pause'|'play';
export function mountRune(canvas:TipCanvas, light:boolean, fps:number, still:boolean) {
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true});
  if(!gl) throw Error('WebGL 2');
  const optics=lens(gl), membrane=membraneMap(gl), scene=prepare(gl);
const uniforms=Object.fromEntries(["age","tide","pulse","prism","fringe","cells","backlight"].map(k=>[k,gl.getUniformLocation(scene.program,k)]));
gl.useProgram(scene.program);gl.uniform1i(uniforms.cells,2);gl.uniform1f(uniforms.pulse,1);gl.uniform1f(uniforms.prism,1);gl.uniform1f(uniforms.fringe,1.12);gl.uniform2f(uniforms.backlight,1,1);
  let anchorPose:number[]|null=null;
  let state=home.slice(), grab:number[]|undefined;
  let tween:{from:number[];to:number[];start:number;duration:number}|undefined;
  let paused=still, frame=0, last=0, clock=36;
  let daylight=Number(light), target=daylight;
  let stopped=false, covered=false;
  const moving=()=>(!paused && !grab) || !!tween || daylight!==target;
  const draw=(now:number)=>{
    if(stopped || covered || document.hidden) return;
    const dt=last?clamp((now-last)/1000,0,.1):0;
    last=now;
    if(!paused && !grab){
      clock+=dt;
      if(!tween && !anchorPose) state[0]+=dt*2*Math.PI/orbit;
    }
    if(tween){
      const f=clamp((now-tween.start)/tween.duration,0,1);
      const {from,to}=tween;
      state=from.map((a,i)=>a+(to[i]-a)*f*f*(3-2*f));
      if(f===1)tween=undefined;
    }
    daylight+=clamp(target-daylight,-dt*1.6,dt*1.6);
    const day=daylight*daylight*(3-2*daylight);
gl.useProgram(scene.program);gl.uniform1f(uniforms.age,clock);gl.uniform1f(uniforms.tide,clock);
render(gl,scene,state,clock,day);
optics.draw(state[2],1.12,day,state[3],state[4]);
canvas.tipFrame?.(state,clock,focal);
  };
  const tick=(now:number)=>{
    frame=0;
    if(stopped || covered || document.hidden)return;
    if(!moving())return;
    if(!last || now-last>=1000/fps-1) draw(now);
    if(moving())frame=requestAnimationFrame(tick);
  };
  const refresh=()=>{
    if(stopped || covered || document.hidden)return;
    last=0;draw(performance.now());
    if(!frame && moving())frame=requestAnimationFrame(tick);
  };
  const resize=()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    const scale=fps<=30 ? .9 : fps<=45 ? 1.25 : 1.5;
    const s=Math.min(devicePixelRatio*scale, (fps<=30?1320:2300)/Math.max(w,h));
    canvas.width=Math.round(w*s);
    canvas.height=Math.round(h*s);
    gl.viewport(0,0,canvas.width,canvas.height);
    refresh();
  };
  const change=(action:RuneAction)=>{
    if(action==='pause'||action==='play'){
      paused=action!=='play'||still;
      if(paused)tween=undefined;
    } else {
      const to=action==='near' ? [Math.PI,0,3.95,.08,.03] :
        action==='back' ? [Math.PI-.044,0,9.94,0,.09] :
        action==='side' ? [Math.PI/2,.035,9.94,0,.09] : home.slice();
      const angle=to[0]-state[0];
      to[0]=state[0]+Math.atan2(Math.sin(angle),Math.cos(angle));
      if(still || paused)state=to;
      else tween={from:state.slice(),to,start:performance.now(),duration:780+245*Math.abs(to[0]-state[0])};
    }
    refresh();
  };
  const zoom=(amount:number)=>{tween=undefined;state[2]=clamp(state[2]*amount,2.85,15);refresh();};
  const onDown=(e:PointerEvent)=>{
    if(anchorPose || !e.isPrimary || e.button!==0)return;
    tween=undefined;canvas.setPointerCapture(e.pointerId);grab=[e.clientX,e.clientY,Number(e.shiftKey)];
  };
  const onMove=(e:PointerEvent)=>{
    if(!grab || !e.isPrimary)return;
    const dx=e.clientX-grab[0],dy=e.clientY-grab[1];
    grab[0]=e.clientX;grab[1]=e.clientY;
    if(grab[2]){
      const k=state[2]/(focal*.5*Math.min(canvas.clientWidth,canvas.clientHeight));
      state[3]=clamp(state[3]+dx*k,-1.6,1.6);state[4]=clamp(state[4]-dy*k,-1.6,1.6);
    } else {
      state[0]-=dx*.007;state[1]=clamp(state[1]+dy*.007,-1.57,1.57);
    }
    refresh();
  };
  const onKey=(e:KeyboardEvent)=>{
    if(anchorPose||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.key==='Home')change('home');
    else if(e.key==='+'||e.key==='=')zoom(.88);
    else if(e.key==='-')zoom(1.13);
    else if(e.key.startsWith('Arrow')){
      tween=undefined;
      state[0]+=(e.key==='ArrowLeft'?1:e.key==='ArrowRight'?-1:0)*.12;
      state[1]=clamp(state[1]+(e.key==='ArrowUp'?-.12:e.key==='ArrowDown'?.12:0),-1.57,1.57);
      refresh();
    }else return;
    e.preventDefault();e.stopPropagation();
  };

  canvas.onpointerdown=onDown;canvas.onpointermove=onMove;
  canvas.onlostpointercapture=()=>{
    grab=undefined;
    refresh();
  };
  canvas.onwheel=e=>{if(anchorPose||e.ctrlKey||e.metaKey)return;e.preventDefault();zoom(Math.exp(e.deltaY*.001));};
  canvas.onkeydown=onKey;
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  const visibility=()=>{
    if(document.hidden) {
      cancelAnimationFrame(frame);
      frame=0;grab=undefined;tween=undefined;
    } else refresh();
  };
  document.addEventListener('visibilitychange',visibility);
  resize();
  return {change, refresh, focus(to:number[] | null){
 if(to && !anchorPose)anchorPose=state.slice();
 const end=(to||anchorPose||state).slice();
 if(!to)anchorPose=null;
 end[0]=state[0]+Math.atan2(Math.sin(end[0]-state[0]),Math.cos(end[0]-state[0]));
 if(still||paused){state=end;tween=undefined}
 else tween={from:state.slice(),to:end,start:performance.now(),duration:590};
 refresh();
}, theme(value:boolean){
    if(target===Number(value))return;
    target=Number(value);
    if(still)daylight=target;
    refresh();
  }, obscure(value:boolean){
    covered=value;
    if(covered){
      cancelAnimationFrame(frame);frame=0;grab=undefined;tween=undefined;
    }else refresh();
  }, destroy(){
    stopped=true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    canvas.onpointerdown=canvas.onpointermove=canvas.onlostpointercapture=canvas.onwheel=canvas.onkeydown=null;
    document.removeEventListener('visibilitychange',visibility);
    scene.dispose();optics.dispose();gl.deleteTexture(membrane);
  }};
}
