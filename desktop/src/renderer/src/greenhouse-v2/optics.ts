// 单独编译每套场景。坐标以视口高度为单位，时间沿用背景的暂停和速度设置。
const film = `precision highp float;
uniform vec2 R;
uniform float T;
uniform vec3 C;
float grain(vec2 p){
  vec3 v=fract(vec3(p.xyx)*.1031);
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z)-.5;
}

// 各纬圈取最近的孔心。径向压缩、角度偏移和大小孔交替形成受拉的孔沿。
float vor(float a,float r,float n,float latitude,float width,float height){
  float sector=a*n/6.2831853;
  float id=floor(sector+.5);
  float phase=id*6.2831853/n;
  float jitter=sin(3.*phase+latitude*12.+.13*T);
  vec2 q=vec2((fract(sector+.5)-.5)/width,(r-latitude)/height-.17*jitter);
  q.x+=.14*q.y*jitter;
  q.x*=1.+.16*q.y;
  return (length(q)-1.-.075*jitter)*height;
}
float glow(float d,float falloff){return 1./(1.+abs(d)*falloff);}
`;

// Fixed landscape composition with +y upwards.
// Columns enter from opposite edges. Leave the central view open for reading.
export const WILD_RUNE_SCENE=film+`
uniform float day;
float aa,clock;
vec3 irid(float t){
  vec3 pearl=vec3(.68,.78,.96)+vec3(.33,.26,.18)*cos(t+vec3(0.,2.35,4.45));
  return mix(pearl,C,.16);
}
vec3 ink(vec3 night,vec3 morning){return mix(night,morning,day);}
float fill(float d){return 1.-smoothstep(-aa,aa,d);}

// Cut paper planes in the mist and broken slivers on the water.
float planes(vec2 p){
  vec2 i=floor(p),f=fract(p);
  return grain(i+.45*step(f.x,f.y));
}

// A waist pinches into two curving tendons. Thin gold follows their boundary.
float vein(vec2 p){
  float a=3.14159*p.y/1.43;
  float x=p.x+.14*sin(a+.82);
  float spread=.61*sin(a-.14);
  // Round the meeting points of the branches; widen just below the fork.
  return abs(sqrt(x*x+.014)-sqrt(spread*spread+.017))-.035-.079*pow(abs(cos(a-.15)),6.);
}
void pillar(inout vec3 sky,vec2 p,float x,float base,float h,float w,float tilt,float seed,float fog){
  float face=sign(h);
  float y=p.y-base;
  float xx=p.x-x-y*tilt;
  float side=sign(.88-x);
  float u=xx*side/w;
  if(abs(u)>.89 || y<-.29*w || y>abs(h)+.2*w)return;
  float endY=y+w*(.13*u-.10*abs(u-.48));
  float startY=y+w*(.12*u+.45*max(0.,u-.48));
  float d=max(max(-u-.52,u-.77)*w,max(-startY,endY-abs(h)));
  float v=y/w;
  float drift=.45+.5*sin(clock*.48+seed+v*.78);
  vec3 front=ink(vec3(.105,.149,.271),vec3(.39,.475,.635));
  front+=ink(vec3(.17,.10,.20),vec3(.39,.23,.27))*exp(-abs(p.y)*4.5);
  front+=.05*planes(vec2(u+v*.15,v*.7)+seed);
  vec2 q=vec2(u*sign(seed-3.),mod(v*(.78+.16*sin(seed))+seed,2.86)-1.43);
  float web=vein(q);
  float hole=length((q-vec2(-.18,.056))*vec2(1.7,1.))-.056;
  web=max(web,-hole);
  vec3 shadow=ink(vec3(.018,.032,.088),vec3(.19,.25,.37));
  front=mix(front,shadow,fill(web*w)*.57);
  float line=1.-smoothstep(.0,1.5*aa,abs(web)*w);
  front=mix(front,vec3(1.,.804,.43),line*(.58+drift*.69));
  vec3 lit=ink(vec3(.46,.51,.85),vec3(.91,.87,1.));
  vec3 edge=mix(front,lit,.38+.3*drift+.2*cos(10.*u));
  front=mix(front,edge,fill((.48-u)*w));
  front+=irid(v*2.+clock*.4)*.38*exp(-abs(u-.48)*w/aa);
  vec3 cap=mix(front*.77,lit,.72);
  front=mix(front,cap,fill(abs(h)-endY-.13*w*(.77-u)));
  if(face<0.)front=mix(front,lit,fill(startY-.125*w*(.77-u))*.74);
  front+=vec3(.37,.29,.22)*exp(-abs(d)*.99/aa)*(.48+.45*drift);
  sky=mix(sky,front,fill(d)*(1.-fog));
}

// Small, slowly turning fragments with an illuminated seam and a reflection.
void shard(inout vec3 c,vec2 p,vec2 base,float size,float seed){
  float t=clock*.39+seed;
  vec2 q=p-base;
  float h=.052+size*(2.9+.43*sin(t));
  float r=length(vec2(q.x,q.y-h));
  if(abs(q.x)>size*7.)return;
  float thread=exp(-abs(q.x)*1.6/aa)*smoothstep(-h,.03,q.y)*step(q.y,h);
  float ring=abs(length(q*vec2(.42,2.1))-size*1.75);
  vec3 light=vec3(1.,.77,.47);
  c+=light*(.78*exp(-r*1.36/size)+.41*thread+.16*exp(-ring/aa));
  c+=vec3(.21,.18,.35)*exp(-abs(q.x)*.9/size-abs(q.y)/h);
  vec2 b=(q-vec2(0.,h))/size;
  float a=sin(t*.65)*.5;
  b=mat2(cos(a),sin(a),-sin(a),cos(a))*b;
  float shape=abs(b.x)+abs(b.y)-1.-.23*dot(b,b);
  vec3 facet=mix(vec3(.21,.23,.43),vec3(.94,.82,.97),.5+.29*sign(b.x)+.21*sign(b.y));
  facet+=light*(.99*exp(-length(b)*3.)+.65*exp(-abs(shape)*size/aa));
  float pore=vor(atan(b.y,b.x+.0001),length(b),4.,.61,.094,.213);
  facet=mix(facet,irid(t)*.8+light*.6,fill(pore*size));
  c=mix(c,facet,fill(max(shape,length(b)-1.41)*size));
}

void main(){
  aa=.65/R.y+.00023;
  clock=T;
  vec2 uv=gl_FragCoord.xy/R;
  vec2 p=vec2(uv.x*1.78,uv.y-.29-.107*uv.x);
  float y=p.y;
  float x=p.x;
  float wave=sin(clock*.15);
  float haze=exp(-abs(y)*3.8);
  float sun=exp(-abs(x-1.16)*1.46);
  vec3 top=ink(vec3(.025,.045,.129),vec3(.265,.338,.567));
  vec3 mid=ink(vec3(.092,.286,.456),vec3(.54,.82,.932));
  vec3 mist=ink(vec3(.60,.465,.68),vec3(1.,.909,.975));
  vec3 sky=mix(top,mid,clamp(1.1-y*1.48-.48*abs(x-1.14),0.,1.));
  sky+=vec3(.135,.119,.21)*sun;
  vec2 s=vec2(x-y*1.32+.015*wave,y+.11*x);
  float strokes=planes(s*vec2(5.,3.))+.35*planes(s*vec2(9.,7.)+3.);
  sky+=strokes*.063;
  float ray=s.x+.045*wave;
  sky+=vec3(.15,.15,.20)*(.54*exp(-abs(ray-.57)*8.)+.27*exp(-abs(ray-1.19)*28.));
  sky=mix(sky,mist,haze*haze*haze);
  // Atmospheric perspective. Repeat the silhouettes through the horizon.
  vec2 f=vec2(x,abs(y));
  if(y<0.)f.x+=.009*planes(vec2(x*3.,y*67.));
  pillar(sky,f,.54,.0,.225,.047,-.17,3.5,.75);
  pillar(sky,f,1.28,.0,.26,.064,.09,1.4,.78);
  pillar(sky,f,1.37,.0,.155,.036,.10,5.3,.66);
  pillar(sky,f,.721,.623+.015*wave,-.51,.064,-.19,5.4,.67);
  pillar(sky,f,1.351,.46-.024*wave,-.49,.084,.067,4.2,.53);
  pillar(sky,f,.536,.417+.018*sin(clock*.24),-.56,.126,-.30,2.3,.23);
  pillar(sky,f,.32,.574-.018*wave,-.42,.065,-.29,3.8,.16);
  pillar(sky,f,1.87,.23+.02*wave,-.54,.147,-.12,2.8,.18);
  float ridge=.042+.019*sin(15.*x)+.023*planes(vec2(x*6.,x*2.));
  sky=mix(sky,mist,fill(abs(y)-ridge)*.36);
  pillar(sky,f,.326,-.015,.333,.117,-.29,1.7,.14);
  pillar(sky,f,1.563,-.02,.54,.146,.077,4.9,.09);
  pillar(sky,f,.077,-.019,.85,.19,-.327,3.9,.0);
  sky=mix(sky,mist,exp(-abs(y)*26.)*.86);
  sky+=ink(vec3(.33,.27,.235),vec3(.105,.058,.066))*exp(-abs(y-.01)*14.)*(.32+sun*.87);
  if(y<2.*aa){
    float z=max(-y,0.);
    vec3 water=mix(ink(vec3(.195,.21,.403),vec3(.77,.775,.926)),top,smoothstep(0.,.4,z));
    water+=sun*vec3(.088,.176,.208);
    water+=.094*planes(vec2((x-z)*3.,z*15.))+.038*planes(vec2(x*6.,z*53.+.18*wave));
    water+=.17*exp(-z*29.)*mist;
    sky=mix(sky,water,(.74+.26*smoothstep(.0,.26,z))*(1.-smoothstep(-2.*aa,2.*aa,y)));
  }
  shard(sky,p,vec2(.159,-.038),.012,2.);
  shard(sky,p,vec2(1.426,-.093),.022,4.5);
  shard(sky,p,vec2(.667,-.121),.017,.43);
  shard(sky,p,vec2(1.18,-.014),.008,5.);
  vec2 dust=vec2(x,y-.009*clock)*vec2(16.,20.);
  float id=grain(floor(dust));
  vec2 q=fract(dust)-.5+.67*vec2(id,grain(floor(dust)+1.));
  sky+=vec3(1.,.86,.64)*step(.28,id)*(.55+.43*sin(id*137.+clock))*exp(-length(q)*31.);
  sky*=1.-.41*dot(uv-.5,uv-.5);
  gl_FragColor=vec4(sky+.032*grain(gl_FragCoord.xy),1.);
}`;

export const ECLIPSE=film+`
void main(){
  vec2 p=(gl_FragCoord.xy-R*vec2(.49,.52))/R.y;
  float t=T*.072;
  float r=length(p);
  vec2 q=p*mat2(.88,-.5,.5,.88);
  q.x*=1.38;
  float a=atan(q.y,q.x+.00001)+.72*r+.6*t;
  float d=length(q)-.51-.135*sin(a*2.+t)-.052*cos(a*5.+t);
  float f=min(vor(a,d,12.,0.,.398,.091),vor(a+.1,d,27.,.114,.306,.021));
  f=min(f,vor(a+.25,d,21.,-.113,.28,.024));
  float m=max(abs(d)-.15-.006*cos(a*9.),-f);
  float haze=exp(-4.8*r);
  vec3 light=mix(vec3(1.,.86,.75),C,.18);
  vec3 c=vec3(.018,.026,.048)+haze*vec3(.65,.98,1.)+.82*light*exp(-16.*r);
  c+=vec3(.12,.055,.04)*glow(m,36.);
  c=mix(c,vec3(.026,.012,.029)+vec3(.39,.1,.055)*glow(m,170.),1.-smoothstep(-.002,.002,m));
  c+=.18*light*glow(m,320.);
  vec2 star=gl_FragCoord.xy*18./R.y;
  c+=step(.32,grain(floor(star)))*.65*glow(length(fract(star)-.5+.75*vec2(grain(floor(star)+.32),grain(floor(star)-.61))),160.);
  gl_FragColor=vec4(c+.036*grain(gl_FragCoord.xy),1.);
}`;
