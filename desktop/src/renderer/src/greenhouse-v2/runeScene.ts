// Three layers from Blender, quantized by desktop/build/bake-rune.py.
// The alpha channel carries linear view depth into the illustration pass.
import encoded from './runeCells.bin?inline&url';

const vertex = `
precision highp float;
attribute vec3 xyz, normal;
attribute vec4 field;
uniform vec2 frame;
uniform float layer, clock, beat, review;
uniform vec4 tide;
varying vec3 P, N, rest;
varying vec3 signal;
vec3 rotateCell(vec3 q) {
  q=vec3(q.x,q.z,-q.y);
  vec2 a=vec2(clock*(.089-layer*.066)+layer*.37+.11*sin(clock*.32+layer),
              .16+.24*sin(.135*clock+layer*1.9)+layer*.042*clock);
  vec2 c=cos(a),s=sin(a);
  q.xz=mat2(c.x,s.x,-s.x,c.x)*q.xz;
  q.yz=mat2(c.y,s.y,-s.y,c.y)*q.yz;
  return q;
}
void main(){
  rest=xyz/8192.;
  float t=clock;
  float phase=dot(field.xyz,tide.xyz);
  float d=phase-tide.w+.037*layer;
  float front=exp(-d*d*185.);
  float wake=smoothstep(-.56,-.11,d)*(1.-smoothstep(-.13,.045,d));
  signal=vec3(front,wake,field.w);
  vec3 axis=normalize(rest);
  float breath=sin(1.16*t+rest.z*1.42+rest.x*1.2-layer*.94);
  float drift=sin(3.*rest.y+rest.z*2.1+t*.89);
  float crest=field.w*(.003+.028*sin(1.13*t+rest.z*4.)+.073*front+.055*beat);
  float swell=1.+breath*.022+drift*.014+.042*front-.017*wake+crest+beat*(.034+.019*layer);
  vec3 q=rest*swell;
  q+=cross(axis,vec3(.13,.32,.09))*(.097*drift+.14*front+.054*beat);
  P=rotateCell(q);
  N=rotateCell(normal);
  float z=10.-P.z;
  vec2 center=vec2(.036*sin(.18*t),.028*cos(.27*t));
  center.x=mix(center.x,-.43,review);
  float lens=4.21+.115*sin(.201*t)+beat*.084;
  gl_Position=vec4(P.xy*frame*lens+center*z,(z-10.)*1.68,z);
}`;

const color = `
precision highp float;
varying vec3 P,N,rest;
varying vec3 signal;
uniform float light, layer, clock, beat;
float band(float x,float a){return smoothstep(a-.031,a+.031,x);}
void main(){
  vec3 n=normalize(N), v=normalize(vec3(0.,0.,10.)-P);
  vec3 p=rest;
  float t=clock;
  // Spherical coordinates stay on the skin as the three shells turn.
  vec3 axis=normalize(p);
  vec2 uv=vec2(atan(axis.y,axis.x)*.159155,asin(clamp(axis.z,-1.,1.))*.31831);
  vec2 lattice=uv*vec2(88.,42.);
  lattice.x+=floor(lattice.y)*.5;
  vec2 cell=fract(lattice)-.5;
  float seeds=sin(47.*axis.x+7.*axis.z)*sin(38.*axis.y+16.*axis.x);
  float pollen=smoothstep(.46,.9,seeds)+smoothstep(.034,.19,signal.z);
  float micro=length(cell*vec2(.91,1.12))-.346*min(1.,pollen);
  if(layer<.5 && micro<-.026 && abs(axis.z)<.96)discard;
  float glaze=sin(p.x*6.7+3.2*p.z+sin(3.7*p.y+t*.42)*1.83+t*.31);
  float fiber=sin(p.y*12.+p.z*8.3+3.2*glaze+sin(p.x*13.));
  float freckle=sin(32.*p.y+11.*p.z+3.1*fiber)*sin(19.*p.z-5.4*p.x+2.2*glaze);
  float pigment=.57*glaze+.3*fiber+.13*freckle;
  float rim=1.-abs(dot(v,n));
  float side=dot(n,normalize(P));
  float facing=dot(n,normalize(vec3(-.63,.71,.43)));
  float pool=.5+.31*facing+.13*pigment+.11*P.y;
  float wash=.16+.16*band(pool,.24)+.29*band(pool,.51)+.22*band(pool,.74)+.12*pool;
  float hue=3.1*side+glaze+P.x*.86-P.y*.6+.69*sin(t*.44+2.4*p.z)+rim*3.;
  vec3 film=.59+.39*cos(hue+vec3(.1,4.26,2.36));
  vec3 lagoon=vec3(.11,.85,.79);
  vec3 carmine=vec3(1.,.14,.38);
  vec3 warm=vec3(1.,.93,.64);
  vec3 rose=vec3(1.,.61,.76);
  vec3 ice=vec3(.58,.96,1.);
  vec3 dye=mix(ice,rose,smoothstep(-.68,.61,pigment+.26*P.x));
  vec3 pearl=mix(vec3(.17,.32,.57),dye, wash);
  pearl=mix(pearl,vec3(.96,.995,.97),.61*band(pool,.61)+.14);
  vec3 blue=mix(vec3(.032,.035,.094),vec3(.10,.275,.39),wash);
  blue=mix(blue,vec3(.24,.14,.34),.46*band(pigment,.22));
  blue+=vec3(.05,.16,.21)*band(pool,.79);
  vec3 col=mix(pearl,blue,light);
  // A narrow, uneven cut along the pore wall catches transmitted light.
  float thin=1.-smoothstep(.12,.78,abs(side));
  float edge=max(thin*.85,smoothstep(.41,.99,rim));
  float chroma=smoothstep(-.35,.64,fiber+.33*glaze+side*.54);
  vec3 edgeHue=mix(mix(lagoon,ice,.4),mix(carmine,rose,.28),chroma);
  edgeHue=mix(edgeHue,warm,band(glaze,.82)*.79);
  col=mix(col,edgeHue,clamp(.83*edge,0.,1.));
  col=mix(col,film,.31*thin+.094*band(freckle,.58));
  if(layer>.5){
    // The crossing inner webs have their own moving silhouette and palette.
    vec3 thread=mix(vec3(.31,.23,.49),vec3(.95,.32,.51),band(pigment+.24*facing,-.12));
    thread=mix(thread,mix(vec3(.18,.75,.79),ice,.6),band(facing+.31*pigment,.38));
    thread=mix(thread,warm,.7*band(rim,.63));
    col=mix(thread,mix(ice,warm,band(fiber,.05)),.21+.45*step(1.5,layer));
  }
  float behind=1.-smoothstep(-1.22,.28,P.z);
  vec3 through=mix(mix(ice,rose,.41),vec3(1.,.991,.89),.5+.38*glaze);
  col=mix(col,through,behind*mix(.46,.80,light));
  float front=signal.x, wake=signal.y;
  vec3 living=mix(vec3(.045,.99,.61),vec3(1.,.075,.24),band(pigment+side*.26,.035));
  float mask=band(pigment+1.5*front+.52*wake,.84);
  col=mix(col,living,mask*(.64+.18*band(fiber,.26))*(.25+.75*max(front,wake)));
  col+=vec3(.22,.095,.06)*front*band(freckle,.15)+vec3(.092,.134,.117)*beat*(.3+edge);
  if(layer<.5){
    float lip=(1.-smoothstep(.018,.115,abs(micro)))*min(1.,pollen);
    col=mix(col,mix(ice,rose,band(fiber,.15)),.64*lip);
    col+=vec3(.052,.039,.066)*freckle;
  }
  col=mix(col,through,.085*band(glaze,.21));
  col=col*.941+.017;
  gl_FragColor=vec4(col,clamp(.5+P.z*.158,.06,.949));
}`;

// Unlike the effect in the background, these strokes stay one or two screen pixels wide.
const poster = `
precision highp float;
uniform sampler2D art;
uniform vec2 resolution;
uniform float clock, light, beat, review, quality;
float hash(vec2 p){
  vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
vec3 sky(vec2 p, float t){
  float r=length(p);
  float paper=noise(p*4.+vec2(t*.031,0.));
  float folds=sin(p.x*4.9+p.y*5.7+t*.14+paper*2.4+sin(p.y*5.8-t*.1));
  float wash=noise(8.*p+folds+vec2(0.,-.05*t));
  float glow=exp(-r*r*3.3)*(.6+.45*paper+.29*beat);
  vec3 night=mix(vec3(.017,.021,.064),vec3(.12,.17,.31),.42*paper+.34*wash);
  night+=mix(vec3(.14,.58,.64),vec3(.59,.24,.42),.5+.44*folds)*glow;
  vec3 day=mix(vec3(.61,.8,.86),vec3(1.,.935,.79),.5+.31*folds+.17*wash);
  day=mix(day,vec3(.97,1.,.95),min(.94,.21+glow));
  vec3 col=mix(night,day,light);
  // Fine luminous striae follow the moving colour washes, with a quiet edge.
  float mist=smoothstep(.035,.86,noise(3.8*p+.07*t+paper*2.));
  col+=glow*mist*mix(vec3(.28,.24,.42),vec3(.026,.017,.04),light);
  float ray=sin(47.*p.y+42.*p.x+4.*folds+wash*.5);
  col+=vec3(.044,.056,.064)*smoothstep(.62,1.,ray)*glow;
  vec2 tile=(p+vec2(.0018,-.005)*t)*67.;
  float h=hash(floor(tile)), star=length(fract(tile)-.5);
  col+=vec3(.66,.87,.94)*(1.-smoothstep(.01,.12,star))*step(.917,h)*(.45+.4*sin(h*651.+t))*(1.-light*.84);
  return col;
}
void main(){
  vec2 uv=gl_FragCoord.xy/resolution;
  vec2 d=1./resolution;
  vec2 center=vec2(mix(.018*sin(clock*.18),-.215,review),.014*cos(clock*.27));
  vec2 p=(uv-.5-center)*resolution/min(resolution.x,resolution.y);
  vec4 m=texture2D(art,uv);
  vec3 col=m.rgb;
  if(m.a<.002)col=sky(p,clock);
  vec4 x=texture2D(art,uv+vec2(d.x,0.)), y=texture2D(art,uv+vec2(0.,d.y));
  vec4 a=texture2D(art,uv-vec2(d.x,0.)), b=texture2D(art,uv-vec2(0.,d.y));
  vec2 slope=vec2(x.a-a.a,y.a-b.a);
  float cut=smoothstep(.027,.2,length(slope));
  float brush=noise(p*46.+vec2(.25*clock,0.));
  vec3 rim=mix(vec3(.09,.93,.79),vec3(1.,.13,.34),smoothstep(-.13,.12,slope.x+.59*slope.y));
  col=mix(col,rim,cut*(.12+.32*brush));
  col=mix(col,mix(vec3(.095,.11,.23),vec3(.95,.99,1.),step(.0,slope.y)),cut*smoothstep(.5,.79,brush)*.36);
  if(quality>.5){
    vec2 k=d*(2.25+1.71*brush);
    vec4 l=texture2D(art,uv+k),r=texture2D(art,uv-k);
    float edge=smoothstep(.065,.31,abs(l.a-r.a));
    col.rb+=edge*.096*vec2(l.r-r.r,r.b-l.b);
    vec3 bloom=(l.rgb+r.rgb+x.rgb+y.rgb+a.rgb+b.rgb)/6.;
    col+=bloom*bloom*mix(.064,.028,light)*(1.+beat);
    vec4 nearby=x+y+a+b;
    if(m.a>.002)col=mix(col,nearby.rgb*.25,.28*cut);
    else col+=nearby.rgb*.047*(1.-light);
    float red=sin(p.x*217.+24.*sin(p.y*10.)+clock)*.5+.5;
    col+=edge*vec3(.035,.021,.008)*red;
  }
  col+=(hash(gl_FragCoord.xy)-.5)*.034;
  gl_FragColor=vec4(col,1.);
}`;

export function cycle(t:number,manual:number) {
  // Phase does not depend on frame count. The two contractions have unequal durations.
  const local=t+1.23;
  const age=local%8.6;
  const peak=(x:number,w:number)=>Math.exp(-(((age-x)/w)**2));
  const beat=Math.max(manual, peak(.38,.18)+.57*peak(.91,.24));
  const source=Math.floor(local/8.6)%3;
  return {beat,source,front:(age-.24)/2.84-.14};
}

export function mountRune(g:WebGLRenderingContext, triangle:WebGLBuffer) {
  const buffers:WebGLBuffer[]=[];
  const programs:WebGLProgram[]=[];
  const layers:{vertices:WebGLBuffer;indices:WebGLBuffer;length:number}[]=[];
  const fb=g.createFramebuffer(), depth=g.createRenderbuffer(), texture=g.createTexture();
  let width=0,height=0;
  function reset(){
    g.disable(g.DEPTH_TEST);
    g.disableVertexAttribArray(1);g.disableVertexAttribArray(2);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,null);
    g.bindBuffer(g.ARRAY_BUFFER,triangle);
    g.vertexAttribPointer(0,2,g.FLOAT,false,0,0);
    g.bindFramebuffer(g.FRAMEBUFFER,null);
    g.bindRenderbuffer(g.RENDERBUFFER,null);
    g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,null);
  }
  function dispose(){
    buffers.forEach(b=>g.deleteBuffer(b));
    programs.forEach(p=>g.deleteProgram(p));
    g.deleteTexture(texture);g.deleteFramebuffer(fb);g.deleteRenderbuffer(depth);
  }
  function link(vs:string,fs:string,names:string[]){
    const p=g.createProgram();
    if(!p)throw Error('Program allocation failed');
    programs.push(p);
    for(const [type,text] of [[g.VERTEX_SHADER,vs],[g.FRAGMENT_SHADER,fs]] as const){
      const sh=g.createShader(type);
      if(!sh)throw Error('Shader allocation failed');
      g.shaderSource(sh,text);g.compileShader(sh);
      g.attachShader(p,sh);g.deleteShader(sh);
      if(!g.getShaderParameter(sh,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(sh)||'GLSL');
    }
    ['xyz','normal','field'].forEach((name,i)=>g.bindAttribLocation(p,i,name));
    g.linkProgram(p);
    if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p)||'GL link');
    const u=Object.fromEntries(names.map(n=>[n,g.getUniformLocation(p,n)]));
    return {p,u};
  }
  try{
    if(!fb||!texture||!depth)throw Error('Render target allocation failed');
    const mesh=link(vertex,color,['frame','beat','clock','light','layer','tide','review']);
    const paint=link('attribute vec2 xyz; void main(){gl_Position=vec4(xyz,0.,1.);}',poster,
      ['art','resolution','clock','light','beat','review','quality']);
    const raw=atob(encoded.slice(encoded.indexOf(',')+1));
    const data=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
    let offset=0;
    const upload=(target:number,bytes:number)=>{
      const b=g.createBuffer();
      if(!b)throw Error('Buffer allocation failed');
      buffers.push(b);
      g.bindBuffer(target,b);
      g.bufferData(target,data.subarray(offset,offset+bytes),g.STATIC_DRAW);
      offset+=bytes;
      return b;
    };
    for(let i=0;i<3;i++){
      const [vertices,length]=new Uint32Array(data.buffer,offset,2);
      offset+=8;
      layers.push({vertices:upload(g.ARRAY_BUFFER,vertices*16),indices:upload(g.ELEMENT_ARRAY_BUFFER,length*2),length});
    }
    if(offset!==data.length)throw Error('Invalid rune mesh');
    g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,texture);
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);
    reset();
    function draw(w:number,h:number,target:WebGLFramebuffer|null,t:number,light:boolean,rich:boolean,review:boolean,pulse:number){
      try{
        g.bindFramebuffer(g.FRAMEBUFFER,fb);
        if(w!==width||h!==height){
          g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,texture);
          g.texImage2D(g.TEXTURE_2D,0,g.RGBA,w,h,0,g.RGBA,g.UNSIGNED_BYTE,null);
          g.bindRenderbuffer(g.RENDERBUFFER,depth);
          g.renderbufferStorage(g.RENDERBUFFER,g.DEPTH_COMPONENT16,w,h);
          g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,texture,0);
          g.framebufferRenderbuffer(g.FRAMEBUFFER,g.DEPTH_ATTACHMENT,g.RENDERBUFFER,depth);
          if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw Error('Incomplete rune target');
          width=w;height=h;
        }
        g.viewport(0,0,w,h);
        g.enable(g.DEPTH_TEST);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
        const wave=cycle(t,pulse);
        const {source,front}=wave;
        const beat=review?pulse:wave.beat;
        g.useProgram(mesh.p);
        const m=mesh.u;
        const size=Math.min(w,h)*(review?.82:1);
        g.uniform2f(m.frame,size/w,size/h);
        g.uniform4f(m.tide,+(source===0),+(source===1),+(source===2),front);
        g.uniform1f(m.clock,t);g.uniform1f(m.beat,beat);g.uniform1f(m.review,+review);g.uniform1f(m.light,+light);
        g.enableVertexAttribArray(1);g.enableVertexAttribArray(2);
        layers.forEach((l,i)=>{
          g.uniform1f(m.layer,i);
          g.bindBuffer(g.ARRAY_BUFFER,l.vertices);
          g.vertexAttribPointer(0,3,g.SHORT,false,16,0);
          g.vertexAttribPointer(1,3,g.SHORT,true,16,6);
          g.vertexAttribPointer(2,4,g.UNSIGNED_BYTE,true,16,12);
          g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,l.indices);
          g.drawElements(g.TRIANGLES,l.length,g.UNSIGNED_SHORT,0);
        });
        reset();
        g.bindFramebuffer(g.FRAMEBUFFER,target);
        g.useProgram(paint.p);
        g.bindTexture(g.TEXTURE_2D,texture);
        const u=paint.u;
        g.uniform1i(u.art,0);g.uniform2f(u.resolution,w,h);
        g.uniform1f(u.clock,t);g.uniform1f(u.light,+light);g.uniform1f(u.beat,beat);
        g.uniform1f(u.review,+review);g.uniform1f(u.quality,+rich);
        g.drawArrays(g.TRIANGLES,0,3);
      }finally{reset();}
    }
    return {draw,dispose};
  }catch(e){reset();dispose();throw e;}
}
