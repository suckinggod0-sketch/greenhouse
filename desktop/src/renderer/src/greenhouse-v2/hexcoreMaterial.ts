export const vertex = `
layout(location=0) in vec3 point;
layout(location=1) in vec3 anchor;
layout(location=2) in vec2 detail;
uniform float tide;

uniform vec3 cam;
uniform vec4 view;
uniform float time, layer, age, pulse, prism;
out vec3 P, rest, normal;
out vec2 cut;
out float pinch, foldLight;


mat2 spin(float a) {
  float c=cos(a), s=sin(a);
  return mat2(c,s,-s,c);
}
vec3 rotateShell(vec3 p) {
  p.xz=spin(cam.x)*p.xz;
  p.yz=spin(cam.y)*p.yz;
  p.xy=spin(.31*sin(2.*cam.x))*p.xy;
  return p;
}

// Keep the four bevel rings of each mouth in phase.
vec3 section(vec3 q, vec3 c, float size, float lip,vec3 eye){
  vec3 dir=normalize(q);
  float depth=0.,offset=0.;
  if(size>0.){
    vec3 axis=rotateShell(c);
    float facing=abs(dot(axis,normalize(eye-1.63*axis)));
    float fold=.236*(1.-smoothstep(.26,.687,facing))+.28*(1.-smoothstep(.194,.49,facing));
    vec3 tangent=normalize(c-dot(c,dir)*dir);
    normal=rotateShell(tangent);
    float tag=fract(dot(c,vec3(37.316,-13.243,23.781)));
    float phase=age*(.84+.22*tag)+dot(c,vec3(4.1,-2.8,2.5))+size*7.;
    float cycle=.5+.423*sin(phase)+.077*sin(2.*phase-1.3);
    float gate=cycle*(.09+.023*sin(phase*.54+5.*c.y))*(1.-.49*smoothstep(.23,.5,size));
    float shutter=step(.665,tag)*smoothstep(.018,.034,size)*(1.-smoothstep(.084,.158,size));
    float peak=.5+.5*cos(phase+.86+18.3*tag);
    float closure=shutter*.932*smoothstep(.72,.986,peak);
    closure*=1.-.75*smoothstep(.42,.65,c.x)*smoothstep(.16,.35,c.y);
    // Keep a legible centre when a cluster of small apertures turns forward.
    // The oblique ones still close to a slit, and the great window breathes.
    float front=smoothstep(.70,.93,facing);
    gate*=1.-.77*front*(1.-smoothstep(.284,.403,size));
    closure*=1.-.68*front;
    closure*=1.-.96*smoothstep(.04,.071,size)*smoothstep(.43,.62,facing);
    // The small trio over the petal windows stays legible while breathing.
    float coil=(1.-smoothstep(.10,.246,length((c.xy-vec2(.028,.507))*vec2(.85,1.3))))*smoothstep(.62,.83,c.z);
    closure*=1.-.89*coil;
    float aperture=clamp(1.-pulse*(gate+closure),.078,1.);
    pinch=1.-aperture;
    // The large iris rolls in nearer its silhouette, freeing the equatorial band.
    fold+=.25*smoothstep(.27,.48,size)*(1.-smoothstep(.26,.63,facing));
    float fraction=aperture*(1.-fold);
    float t=lip==0. ? 0. : lip==1. ? .18 : lip==2. ? .61 : 1.;
    offset=lip==0. ? 0. : lip==1. ? .085 : lip==2. ? .49 : 1.;
    depth=min(.035,.201*size)*mix(.035,1.,aperture);
    float inset=min(.016,.086*size)*fraction*(1.+.72*coil);
    dir=normalize(mix(c,dir,fraction)+tangent*(inset*t));
  }
  float ridge=(abs(lip)-.024)*43.;
  return dir*(1.-depth*offset+.007*exp(-ridge*ridge));
}

// Flex only the narrow axis of a through-opening. The support vanishes
// outside the collar so the ends of each attachment stay on the old rig.
vec2 flexSlit(vec2 p,vec2 center,vec2 axis,vec2 radii,float phase){
  vec2 a=vec2(-axis.y,axis.x);
  vec2 offset=p-center;
  vec2 d=vec2(dot(offset,axis),dot(offset,a));
  float t=(age-36.)*(.69+.094*phase);
  float u=.5-.5*cos(t);
  float power=smoothstep(.05,.97,u)*min(1.,pulse);
  float effect=1.-smoothstep(.77,1.74,length(d/radii));
  return p-a*d.y*(.78*power*effect);
}

// Radial coordinate of the unraised skin in the same projected ellipse
// as the lens pass, so panning and the off-axis macro view stay aligned.
float silhouette(vec3 s){
  float k=cam.z*cam.z-1.63*1.63;
  vec2 v=(s.xy+view.zw)/(cam.z-s.z)-view.zw*cam.z/k;
  float shear=dot(v,view.zw);
  return sqrt(max(0.,dot(v,v)-shear*shear/(k+dot(view.zw,view.zw)))*k)/1.63;
}
void main() {
  vec3 eye=vec3(-view.zw,cam.z);
  vec3 q=point/16384., c=anchor/16384.;
  foldLight=0.;pinch=0.;rest=q;cut=detail/16384.;normal=q;
  if(layer<.5) {
    cut.x=max(detail.x,0.)+min(detail.x/16384.,0.);
    q=section(q,c,cut.y,cut.x,eye);
    rest=mix(rest,q,smoothstep(.08,.5,pinch));
    if(cut.y<0.){
      // Negative size is relief on solid tissue, never an independent object.
      // Scale along its original normal, keeping a shared foot at zero height.
      vec3 axis=normalize(q);
      float rho=silhouette(1.63*rotateShell(axis));
      float shoulder=smoothstep(.67,.776,rho);
      float phase=c.x*.88+.28*c.x*c.y;
      float u=dot(axis,vec3(2.8,-3.8,3.5));
      float v=dot(axis,vec3(-4.1,2.4,3.2));
      float t=(tide-36.)*.594;
      float wave=.5+.403*sin(t+u+phase+.34*sin(.47*t+v))+.097*sin(t*.73-v);
      float rise=smoothstep(.065,.93,wave);
      float lift=-cut.y*.0625*(.35+.71*rise)*shoulder;
      q*=1.+lift;
      foldLight=c.z*(.78+.22*rise)*shoulder;
    }
  } else if(layer<1.5) {
    normal=rotateShell(c);
    // Both sides of each torn fin use the same phase. Hold the whole
    // attachment still, then scale above it to retain a continuous foot.
    float phi=dot(c,vec3(6.13,-4.15,2.74));
    float beat=(tide-36.)*(.471+.067*c.y-.045*c.z);
    float swell=.5+.4*sin(beat+phi+.24*sin(beat*.73+phi))+.1*sin(1.74*beat+phi*1.66);
    float rise=smoothstep(.057,.94,swell);
    float span=length(q);
    float freeEnd=smoothstep(.999,1.049,span)*smoothstep(.07,.67,cut.y);
    float reach=span+max(0.,span-1.)*freeEnd*(-.48+.61*rise);
    vec3 curve=normalize(cross(c,vec3(.17,.28,.87)));
    float sway=sin(beat*.84+phi+.56)*freeEnd*cut.y*.017;
    float gaze=abs(dot(normal,normalize(eye-1.63*normal)));
    q=normalize(q+curve*sway)*mix(.946,reach,1.-smoothstep(.21,.61,gaze));
  } else if(layer<2.5) {
    q=point;
    if(detail.y>9.){
      float D=9.52/1.63,K=211.*sqrt(D*D-1.);
      if(q.z>.59 && q.x<.09 && q.y>.015){
        vec2 uv=vec2(328.,332.)+q.xy*vec2(K,-K)/(D-q.z);
        uv=flexSlit(uv,vec2(305.2,278.4),vec2(-.64279,.76604),vec2(9.1,4.18),3.);
        uv=flexSlit(uv,vec2(295.5,294.8),vec2(-.32557,.94552),vec2(7.9,3.46),7.);
        q.xy=(uv-vec2(328.,332.))*vec2(1.,-1.)*(D-q.z)/K;
      }else if(q.x<-.3 && q.y<-.18){
        vec2 uv=vec2(402.,350.)+q.zy*vec2(K,-K)/(D+q.x);
        uv=flexSlit(uv,vec2(363.,486.8),vec2(.93969,-.34202),vec2(7.7,2.),5.);
        uv=flexSlit(uv,vec2(404.2,445.),vec2(.20791,.97815),vec2(4.1,1.7),1.);
        q.zy=(uv-vec2(402.,350.))*vec2(1.,-1.)*(D+q.x)/K;
      }
    }
    rest=point;
    normal=rotateShell(anchor);
    cut=detail;
  } else if(layer<4.5){
    float r=length(detail);
    pinch=abs(dot(normalize(eye),rotateShell(vec3(0.,0.,-1.))));
    float root=point.y;
    vec3 hub=vec3(.009+.012*sin(age*.57)*pulse,.02*cos(age*.74)*pulse,-.317+.023*sin(age*.81)*pulse);
    float a=atan(detail.y,detail.x+.00001);
    float swing=.06*sin(.9*age+detail.y*4.+detail.x*2.8)+.046*sin(.62*age);
    float twist=.081*sin(.69*age)+.043*sin(age*.89+4.*detail.x);
    // Only every second arm extends to the inner wall. The other three
    // end in a point, slightly forward of the pierced web.
    float rootZone=root*smoothstep(.64,1.,r);
    float reach=.558*(1.+swing*pulse*(1.-rootZone));
    float depth=point.x;
    vec2 xy=spin(twist*pulse*(1.-rootZone))*detail;
    q=hub+vec3(-xy*reach,-r*r*(.078+.125*(1.-root)+.046*sin(3.*a+age*.77)*pulse));
    q=mix(q,vec3(-xy*sqrt(1.-depth*depth),depth),rootZone);
    if(layer>3.5)q.z+=.024*(1.-smoothstep(.018,.17,r));
    rest=vec3(detail,r);
  } else {
    q.xz=spin(.027*time)*q.xz;
    q*=.945;
  }
  // Preserve the radius even on software backends with approximate sin/cos.
  P=1.63*length(q)*normalize(rotateShell(q));
  vec3 v=eye-P;
  gl_Position=vec4(-v.xy*view.xy,v.z*1.001-.08,v.z);
}`;
export const fragment = `
in vec3 P, rest, normal;
in vec2 cut;
in float pinch, foldLight;
uniform vec3 cam;
uniform vec4 view;
uniform float time, layer, day, prism, age, pulse, fringe;
uniform sampler2D cells;
uniform vec2 backlight;
float silhouette(vec3 s){
  float k=cam.z*cam.z-1.63*1.63;
  vec2 v=(s.xy+view.zw)/(cam.z-s.z)-view.zw*cam.z/k;
  float shear=dot(v,view.zw);
  return sqrt(max(0.,dot(v,v)-shear*shear/(k+dot(view.zw,view.zw)))*k)/1.63;
}

uniform float ghost;
out vec4 color;

float hash(vec3 p) {
  p=fract(p*vec3(.1031,.103,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float ink(vec3 p) {
  vec3 i=floor(p), u=fract(p);
  u=u*u*(3.-2.*u);
  vec2 e=vec2(1.,0.);
  vec2 a=mix(vec2(hash(i),hash(i+e.yyx)),vec2(hash(i+e.xyy),hash(i+e.xyx)),u.x);
  vec2 b=mix(vec2(hash(i+e.yxy),hash(i+e.yxx)),vec2(hash(i+e.xxy),hash(i+e.xxx)),u.x);
  vec2 c=mix(a,b,u.y);
  return mix(c.x,c.y,u.z)-.5;
}

const vec3 ice=vec3(.60,.985,1.);
const vec3 ivory=vec3(1.,.997,.945);
const vec3 rose=vec3(1.,.126,.345);

vec3 pearl(float s) {
  vec3 a=mix(vec3(.701,.937,.948),vec3(.89,.96,.749),smoothstep(-.65,.14,s));
  return mix(a,vec3(.985,.777,.931),smoothstep(.04,.62,s));
}
float paint(vec3 p) {
  vec3 v=vec3(p.y-p.z*.34,p.x+.6*p.y,p.z);
  return ink(p*5.)+.61*ink(v*vec3(16.,8.,9.))+.32*ink(v*vec3(36.,11.,19.));
}
// Back lights stay in camera space. Estimate the response of a rough
// facet relative to the smooth shell it grew from. No painted marks.
float reflected(vec3 N,vec3 n,vec3 V,vec3 L) {
  float incidence=dot(N,L);
  float relief=max(0.,incidence-.83*max(0.,dot(n,L)));
  float blocked=smoothstep(-.18,.16,incidence);
  float rim=pow(clamp(1.-dot(N,V),0.,1.),2.);
  vec3 H=normalize(V+L);
  float mirror=pow(max(0.,dot(N,H)),19.);
  return blocked*(relief*(.30+.67*rim)+.37*mirror);
}
vec3 shell(vec3 n, vec3 v, vec3 p, float brush) {
  float facing=dot(n,v);
  vec3 side=normalize(normal);
  float edge=1.-abs(facing);
  float tint=sin(4.*n.y+3.*n.x+.07*time)+brush*1.1;
  vec3 base=mix(vec3(.067,.083,.16),vec3(.26,.149,.235),smoothstep(-1.,1.,tint));
  float turn=dot(n,vec3(.23,.78,.34));
  float light=turn*.078+.096*brush;
  base+=vec3(.76,.81,1.)*(light+.121);
  float slash=ink(p*vec3(8.,19.,9.))+.62*ink(p*vec3(17.,46.,17.));
  base+=vec3(.118,.106,.151)*smoothstep(.54,.65,turn+.39*brush);
  base+=vec3(.16,.163,.18)*smoothstep(.48,.55,slash+brush*.44);
  base+=vec3(.15,.26,.24)*smoothstep(.42,.97,n.x+brush*.61);
  base+=vec3(.25,.19,.135)*smoothstep(.7,1.,n.x+.46*n.y+.44*brush);
  vec3 front=mix(base,vec3(.29,.44,.58),.56*smoothstep(.24,.79,edge+.22*brush));
  // The inner side of the very same black shell catches the light of the core.
  if(facing<0.)front=mix(ice,ivory,.58+.41*tint);
  float lip=cut.x;
  // Only the radial falloff stays in view space. The broken iridescent
  // strokes below are part of the turning membrane in its rest pose.
  float rho=silhouette(1.63*n);
  float roseWeight=0.;
  vec3 dye=vec3(0.);
  if(lip<=.0001) {
    // Broken wet reflections on the skin that rolls into each aperture.
    float d=-lip;
    float gleam=1.-smoothstep(.065,.42,pinch);
    float sweep=dot(n,vec3(3.,-2.,2.))+8.*p.y-4.*p.z+1.6*brush;
    float hot=.47+.43*sin(sweep)+.34*slash;
    float lobe=1.-smoothstep(.0,.051+.009*brush,d);
    float line=smoothstep(.003,.012,d)*(1.-smoothstep(.013,.022,d+.004*slash));
    float shade=smoothstep(.027,.058,d)*(1.-smoothstep(.055,.099,d));
    front*=1.-.21*shade*gleam;
    vec3 sheen=mix(vec3(.375,.27,.39),vec3(.54,.82,.897),.5+.5*cos(sweep*.79));
    front=mix(front,sheen,gleam*lobe*(.16+.41*hot));
    front+=vec3(.22,.295,.268)*line*gleam*smoothstep(.44,.97,hot);
    // Small nacre flecks turn with the membrane rather than sliding across it.
    vec3 b=p+vec3(.04*brush,.02*slash,.015*brush);
    float brushline=ink(b*vec3(22.,46.,28.))+.41*slash+.54*brush;
    float facet=smoothstep(.29,.345,brushline);
    front+=vec3(.09,.083,.105)*facet*(.47+hot);
    front+=vec3(.44,.57,.5)*smoothstep(.59,.71,brushline)*smoothstep(.34,.77,hot);
  } else {
    // Reflected pearl in the top wall, a soft carmine return below.
    // Highlights are broken by the paint, never a complete coloured ring.
    float tilt=dot(side,vec3(.29,.85,.19));
    float bath=.39+.61*tilt+.187*sin(dot(p,vec3(4.2,5.3,-2.))+brush+.12*time);
    float g=clamp(bath+.106*(lip-1.71)+.16*brush+.077*slash,0.,1.);
    float counter=.5+.5*sin(9.08*p.x-4.7*p.y+5.8*p.z+1.14*brush+.081*time);
    g=mix(g,1.-g,.92*smoothstep(.74,.966,counter));
    vec3 band=mix(vec3(.665,.862,.827),vec3(.761,.889,.813),smoothstep(0.,.24,g));
    band=mix(band,vec3(.938,.893,.769),smoothstep(.15,.42,g));
    band=mix(band,vec3(.899,.709,.683),smoothstep(.42,.661,g));
    band=mix(band,vec3(.87,.408,.541),smoothstep(.625,.98,g));
    float bevel=smoothstep(.04,.925,lip);
    float glint=1.-smoothstep(.01,.6,abs(lip-1.13));
    float fleck=.55+.27*sin(p.y*19.3-p.x*14.+p.z*9.23+.16*time+brush)+.18*slash;
    float petal=smoothstep(.35,.87,p.z);
    float pale=smoothstep(.36,.85,-p.x);
    float wash=clamp(.245+.19*pale+.09*petal+.27*brush+.23*slash,.07,.72);
    band+=vec3(.054,.018,.053)*petal*smoothstep(.54,.94,g);
    band=mix(band,vec3(.829,.906,.814),.24*pale*(1.-smoothstep(.3,.69,g)));
    vec3 pigment=mix(band,vec3(.856,.845,.848),wash);
    pigment*=.898+.095*smoothstep(.23,1.48,lip);
    pigment+=glint*vec3(.191,.16,.132)*fleck;
    pigment=mix(pigment,mix(ivory,band,.42),.68*smoothstep(1.85,3.,lip));
    pigment=mix(mix(vec3(.522,.499,.527),band,.27),pigment,smoothstep(.02,.95,lip));
    front=mix(front,pigment,bevel);
    front=mix(front,vec3(.932,.891,.846),.21*pale*bevel);
    // Keep strong reflections on selected arcs, including pinpricks in the
    // little coil. No window ID, size, sorting or animation thresholds.
    float pass=sin(dot(p,vec3(13.5,-8.8,11.4))+.9*slash+.042*time);
    float vein=sin(dot(p,vec3(22.7,17.2,-7.6))+.72*brush);
    float shellLight=dot(side,vec3(.52,-.77,.13));
    float facingDye=.5+.5*shellLight;
    float accent=smoothstep(.46,.84,.45*g+.53*facingDye+.186*pass+.119*vein+.084*brush+.085);
    float coil=(1.-smoothstep(.102,.264,length((p.xy-vec2(.031,.515))*vec2(.75,1.3))))*smoothstep(.60,.83,p.z);
    float topStroke=smoothstep(.03,.66,-side.y+.37*side.x+.155*vein);
    float petalStroke=(1.-smoothstep(.08,.198,length(p-vec3(-.265,.335,.9))))*topStroke;
    accent=mix(max(accent,.985*petalStroke),topStroke,coil);
    float radiance=(.12+.88*(1.-smoothstep(.39,1.,rho+.056*vein-.037*pass)))*(.48+.52*smoothstep(.055,.32,rho));
    radiance=mix(radiance,1.,coil);
    float ribbon=smoothstep(.11,.83,lip)*(1.-smoothstep(1.70,2.9,lip));
    float warmth=smoothstep(.47,.98,p.x);
    float bloom=clamp(.33+.24*pass+.18*vein+.32*brush+.17*slash,0.,1.);
    dye=mix(vec3(.882,.385,.611),vec3(.835,.132,.403),clamp(.75*bloom+.44*coil,0.,1.));
    dye=mix(dye,mix(vec3(.824,.412,.469),vec3(.752,.216,.305),bloom),.91*warmth);
    roseWeight=radiance*mix(ribbon,smoothstep(.04,.65,lip)*(1.-smoothstep(2.,3.,lip)),coil)*(.026+.968*accent)*mix(.91,1.,coil);
  }
  // Reflect an icy environment at grazing angles, especially along the lower arc.
  float bounce=max(0.,-.82*n.y+.4*n.x);
  float rim=smoothstep(.339,.989,edge+(.457-.119*prism)*bounce+brush*.21);
  float dusk=smoothstep(-.2,.83,-p.z);
  vec3 reflection=mix(vec3(.12,.68,.86),ice,.5+.35*tint);
  reflection=mix(reflection,vec3(.724,.782,.768),1.-.65*dusk);
  float flare=smoothstep(.52,.81,edge+.31*bounce+brush*.32);
  front=mix(front,reflection,rim*(.92-.12*day));
  front=mix(front,ice,.4*flare*max(.0,slash+.21));
  front+=vec3(.202,.201,.19)*smoothstep(.62,1.,edge+.35*bounce+.21*brush);
  // Broken bands of aqua catch the light at grazing incidence.
  float wet=smoothstep(.525,1.008,edge+.117*bounce+.29*brush+.104*slash);
  vec3 marine=mix(vec3(.224,.455,.585),vec3(.494,.871,.835),clamp(.495+.44*tint+.28*slash,0.,1.));
  marine+=vec3(.53,.25,.17)*smoothstep(.33,.67,slash+.4*brush);
  front=mix(front,marine,.635*wet*prism);
  front+=prism*vec3(.012,.027,.056)*smoothstep(.33,.76,edge+brush*.25);
  front*=1.-prism*vec3(.11,.095,.117)*(1.-wet);
  // Broken aquamarine light on the left shoulder, soft indigo to the right.
  float field=sin(n.x*3.61+1.36*n.y+2.64*n.z+brush*1.1);
  front+=smoothstep(.38,.73,edge)*(.5+.5*field)*vec3(.042,.087,.037);
  front=mix(front,vec3(.19,.238,.286),.52*smoothstep(.43,.91,edge+.23*brush)*smoothstep(.06,.51,-field));
  // Interpolated surface position is post-displacement. Every change
  // of angle, height and backlight is reflected in the facet response.
  vec3 face=normalize(cross(dFdx(P),dFdy(P)));
  float lum=dot(front,vec3(.24,.65,.11));
  front=mix(front,vec3(lum),.21*(1.-wet));
  front+=vec3(.024,.031,.012)*(1.-wet)*(1.-smoothstep(.0,.8,lip));
  float glaze=clamp(.17-.18*p.x+.05*p.z+.05*brush,.0,.37);
  vec3 warmShell=mix(vec3(.384,.361,.406),vec3(.817,.821,.752),smoothstep(.49,.87,edge+.33*bounce));
  front=mix(front,warmShell,glaze*(1.-.82*smoothstep(.03,.65,lip))*(1.-wet));
  front=mix(front,dye,roseWeight);
  float mask=smoothstep(.008,.36,foldLight)*smoothstep(.0,.16,facing);
  vec3 delta=face-n;
  float slope=length(delta);
  // Sample the two flanks of a broad backlit environment around the
  // silhouette. The two sources straddle the radial normal at each point.
  vec2 outDir=n.xy/max(.001,length(n.xy));
  vec2 flank=vec2(-outDir.y,outDir.x);
  vec3 left=normalize(vec3(outDir*.51-flank*.86,-.32));
  vec3 right=normalize(vec3(outDir*.56+flank*.83,-.37));
  float L=backlight.x*reflected(face,n,v,left);
  float R=backlight.y*reflected(face,n,v,right);
  float sky=dot(delta,vec3(-.13,.57,.18));
  float shadow=clamp(.146+.14*slope-.17*sky,.06,.335);
  vec3 enamel=front*(1.-shadow)+vec3(.045,.06,.088)*max(0.,sky);
  vec3 glint=L*vec3(.56,.884,.974)+R*vec3(.948,.778,.854);
  // Round only the ridge where the two planar faces meet, and keep
  // the exposed sloped face itself much darker than the edge reflection.
  float ridge=smoothstep(.28,.655,foldLight);
  float sheen=(.182+1.02*ridge)*(.99+.23*brush);
  front=mix(front,enamel+glint*sheen,mask*(1.-.53*wet));
  return front;
}

vec3 crest(vec3 n,float brush) {
  float x=cut.x, t=cut.y;
  if(length(P)<1.625)discard;
  // Long open cells separated by hairline bridges. Each membrane has its own UVs.
  vec2 uv=vec2(1.74*x+t*.58,t*6.3+.18*x);
  uv.x+=.5*mod(floor(uv.y),2.);
  vec2 cell=fract(uv)-.5;
  float r=length(cell*vec2(.87,1.))+.045*brush;
  if(r<.37 && abs(x)<.94 && t<.85)discard;
  float light=.68+.17*n.x-.32*n.y+.32*t+brush*.34;
  vec3 dye=mix(vec3(.135,.16,.25),vec3(.35,.72,.82),light);
  return mix(dye,mix(ice,ivory,day),smoothstep(.23,.86,t+.32*brush)*.83+.17*smoothstep(.82,1.,abs(x)));
}


// Dynamic signed coverage. The arc ends are independent of the motion of
// the fenestrae. The iris and smaller fenestrae can constrict separately.
float irisRadius(float a){
  float hinge=sin(5.*a+1.9+.45*pulse*sin(.73*age))*.011+.01*sin(3.*a);
  return max(.176,.238+hinge+(.031*sin(1.13*age)-.009)*pulse);
}
float port(vec2 p) {
  vec4 m=texture(cells,.5+p*.484);
  float a=atan(p.y,p.x);
  float r=length(p);
  float phase=m.b*6.28318+.17*sin(5.*a);
  float wave=smoothstep(.18,1.,.5+.5*sin(1.16*age+phase));
  float closure=min(.914,pulse*m.a*wave);
  float distanceToEye=(1.-m.g)/.69-(1.-closure);
  float iris=irisRadius(a);
  float outline=(m.r-.5)*.16;
  float floorDist=.019-outline;
  float gap=distanceToEye*.077;
  floorDist=max(floorDist,iris+.025-r);
  float rounded=max(0.,.022-abs(gap-floorDist));
  return min(min(outline,max(gap,floorDist)+rounded*rounded/.104),r-iris);
}
vec3 canopy(vec2 p,float brush,out float opacity){
  float r=length(p), a=atan(p.y,p.x);
  float t=.5+.5*sin(3.*a+2.*r+1.1*brush+.25*time);
  // Per-sector refraction. A number of separate caustics catch and release
  // light, leaving most edges inked. The tiny centre receives none.
  float glimmer=sin(4.*a+9.3*r+.72*time)+.7*sin(7.*a-4.2*r-1.44*time)
             +.48*cos(8.*a+6.*r+2.95*time);
  float flash=smoothstep(.72,1.58,glimmer)*smoothstep(.157,.34,r);
  // Keep the same clear optical centre as the radial pass after pan or zoom.
  float k=cam.z*cam.z-1.63*1.63;
  vec2 offset=(P.xy+view.zw)/(cam.z-P.z)-view.zw*cam.z/k;
  float skew=dot(offset,view.zw);
  float rho=sqrt(max(0.,dot(offset,offset)-skew*skew/(k+dot(view.zw,view.zw)))*k)/1.63;
  float lobe=.5+.5*cos(3.*a+1.08+.7*sin(.7*time)+.91*brush);
  float soft=smoothstep(.33,.88,lobe)*smoothstep(.255,.61,r);
  float displacement=fringe*(.014*flash+.009*soft)*smoothstep(.074,.169,rho);
  vec2 axis=vec2(cos(a+.67),sin(a+.67));
  vec2 delta=axis*displacement;
  float d=port(p);
  float warm=port(p+delta);
  float cool=port(p-delta);
  float blur=.005+.024*soft+.006*flash;
  if(max(d,max(warm,cool)) < -blur)discard;
  // A thin turquoise, shell-coloured turning edge on the ink.
  vec3 pigment=mix(vec3(.068,.166,.189),vec3(.132,.273,.213),t);
  pigment+=vec3(.067,.112,.10)*brush;
  pigment+=vec3(.105,.132,.13)*smoothstep(.2,.42,brush+.23*t);
  float slope=port(p+vec2(.013,.02));
  float turn=1.-smoothstep(.003,.022,d);
  vec3 bevel=mix(vec3(.19,.32,.311),vec3(.52,.89,.708),smoothstep(-.006,.014,slope-d));
  vec3 dye=mix(pigment,bevel,turn*(.37+.25*t));
  dye+=vec3(.048,.098,.092)*smoothstep(.63,.94,r);
  vec3 split=vec3(warm,mix(d,cool,.54),cool);
  vec3 covers=smoothstep(vec3(-blur),vec3(blur),split);
  float cover=smoothstep(-blur,blur,d);
  float opacityPeak=max(cover,max(covers.r,covers.b));
  vec3 prismDye=1.-(1.-dye)*covers/max(.001,opacityPeak);
  float depth=smoothstep(.66,.884,r);
  vec3 tone=mix(dye,prismDye,.73);
  tone=mix(tone,vec3(.64,.897,.738),.45*depth);
  opacity=mix(cover,opacityPeak,.82)*(1.-.37*depth);
  return tone;
}

vec3 rosette(vec2 p,float brush){
  float a=atan(p.y,p.x);
  float r=length(p);
  // A very small milky turquoise seed with a light gold shoulder. Keep its
  // palette stable even when the surrounding gates momentarily open.
  float crystal=r*(1.+.15*cos(a*5.-.89)+.034*sin(a*3.));
  if(crystal<.092){
    vec3 seed=mix(vec3(.35,.837,.851),vec3(.553,.945,.876),smoothstep(.011,.055,r));
    seed=mix(seed,vec3(.982,.924,.683),smoothstep(.047,.072,crystal));
    seed=mix(seed,vec3(.552,.836,.788),smoothstep(.069,.097,crystal));
    seed=mix(seed,vec3(.994,1.,.997),1.-smoothstep(.005,.021,length(p-vec2(-.004,.003))));
    return seed;
  }
  float tilt=a+.26+.27*pulse*sin(.81*age)+.11*sin(3.*a)+.093*sin(7.*a);
  float rim=irisRadius(a);
  float along=clamp((r-.086)/(rim-.086),0.,1.);
  float waist=.013+.034*pow(abs(2.*along-1.),2.4);
  float vein=waist*(.93+.16*sin(2.*a+.66*age))-abs(sin(3.*tilt))*r*.333;
  float hi=.172+.017*cos(6.*tilt)+.014*sin(3.*a+1.2);
  float wall=max(vein,.008+.004*sin(5.*tilt)-abs(r-hi));
  float d=min(wall,rim+.016-r);
  if(d<0.)discard;
  vec3 glaze=mix(vec3(.241,.477,.469),vec3(.787,.508,.512),.42+.4*sin(3.*a-.41));
  return mix(glaze,vec3(.891,.911,.711),.63*(1.-smoothstep(.0,.012,d)))+.102*brush;
}
vec3 thread(vec3 p,float brush,out float opacity){
  opacity=1.;
  // Pearlescent ribbon, with paired bright and dark breaks across the crest.
  // Opacity stays one even at the palest point of each foil.
  vec3 n=normalize(normal);
  float k=smoothstep(.31,.76,cut.x+.142*sin(p.y*8.+p.z*4.+2.*brush));
  vec3 shadow=mix(vec3(.672,.418,.488),vec3(.413,.493,.601),k);
  vec3 mid=mix(vec3(.88,.685,.704),vec3(.639,.737,.771),k);
  vec3 glint=mix(vec3(1.,.898,.785),vec3(.824,.974,.913),k);
  float l=.47+.42*dot(n,normalize(vec3(-.58,.75,.32)))+.2*brush;
  vec3 dye=mix(shadow,mid,.21+.79*smoothstep(.07,.54,l));
  dye=mix(dye,glint,.71*smoothstep(.61,.92,l));
  dye=mix(dye,mid,.7*(1.-smoothstep(-1.,.74,cut.y)));
  if(cut.y>8.){
    float wide=cut.y-10.;
    vec3 ax=vec3(rest.y*.67-rest.x*.72,rest.z,rest.x*.62+rest.y*.77);
    float plane=ink(ax*vec3(12.,17.,8.));
    float grain=ink(ax*vec3(64.,25.,31.));
    float crease=ink(ax*vec3(84.,39.,13.));
    float turn=dot(n,normalize(vec3(-.33,.73,.56)));
    float flank=dot(n,normalize(vec3(.77,.28,-.41)));
    float ribbon=plane+.26*brush+.43*grain+.27*flank;
    float facet=.82*ribbon+.24*floor(ribbon*5.0+.5)/5.+.22*crease;
    float fold=.5+.5*sin(17.*rest.z+31.9*rest.x-26.*rest.y+plane*4.+1.86*grain);
    facet+=.27*(fold-.29)+.29*n.x-.08*n.y+.15*sin(rest.z*26.+rest.y*39.);
    vec3 blush=vec3(.912,.681,.697);
    vec3 lilac=vec3(.706,.665,.806);
    vec3 sea=vec3(.591,.801,.758);
    vec3 gold=vec3(.978,.881,.738);
    vec3 face=mix(blush,lilac,smoothstep(.064,.188,facet+.31*k));
    face=mix(face,sea,smoothstep(.24,.37,facet+.28*k+.105*flank));
    face=mix(face,gold,.76*(1.-smoothstep(-.42,-.241,facet)));
    vec3 patina=mix(vec3(.649,.407,.483),vec3(.361,.507,.562),smoothstep(.04,.46,facet+.31*k));
    float value=.506+.315*turn+.185*grain+.17*brush+.183*crease;
    face=mix(face,vec3(.888,.926,.836),.56*smoothstep(.62,.96,fold)*smoothstep(.06,.215,facet));
    face=mix(face,vec3(.866,.626,.743),.44*(1.-smoothstep(.04,.19,fold)));
    dye=mix(patina,face,.37+.63*smoothstep(.12,.43,value));
    float shine=.64*smoothstep(.64,.87,value)+.19*smoothstep(.19,.24,crease+.45*grain);
    dye=mix(dye,mix(vec3(1.,.943,.838),vec3(.931,.968,.999),k),shine);
    float nick=smoothstep(.09,.159,grain+.12*turn+.09*flank);
    dye=mix(dye,mix(vec3(.936,.897,.98),vec3(.856,.939,.91),nick),.43*smoothstep(.43,.54,value+.22*plane)*nick);
    dye=mix(dye,patina,.42*(1.-smoothstep(.14,.97,wide)));
    float seam=1.-smoothstep(.18,.51,abs(wide-1.02));
    dye+=vec3(.115,.116,.123)*seam*smoothstep(.23,.81,value);
  }
  float veil=1.-smoothstep(-.42,1.05,P.z);
  return mix(dye,vec3(.995,.978,.931),.11+.72*veil);
}
void main(){
  vec3 n=normalize(P),v=normalize(vec3(-view.zw,cam.z)-P);
  vec3 p=layer>2.5&&layer<4.5 ? rest : normalize(rest);
  float facing=dot(n,v);
  float brush=paint(p);
  float opacity=1.;
  vec3 rgb;
  if(layer<.5){
    if(ghost>.5){
      if(facing<0.)discard;
      vec3 tint=mix(vec3(.49,.74,.81),vec3(.097,.27,.35),day);
      float shade=.27+.11*(1.-facing)+.27*smoothstep(0.,1.,cut.x);
      vec3 bg=mix(vec3(.0353,.0667,.1333),vec3(.9451,.97647,.97647),day);
      color=vec4(mix(bg,tint,shade),1.);
      return;
    }
    rgb=shell(n,v,p,brush);
  }else if(layer<1.5){
    rgb=crest(n,brush);
  }else if(layer<2.5){
    rgb=thread(p,brush,opacity);
    if(ghost>.5)rgb=mix(mix(vec3(.225,.355,.457),vec3(.741,.838,.854),day),rgb,smoothstep(.58,.9,P.z));
  }else if(layer<4.5){
    if(layer>3.5){
      if(rest.z>.34)discard;
      rgb=rosette(rest.xy,brush);
    }else{
      rgb=canopy(rest.xy,brush,opacity);
    }
    float mid=smoothstep(-.12,.53,facing);
    rgb=mix(mix(ice,pearl(brush),.72),rgb,mid);
    opacity*=(.26+.74*mid)*smoothstep(.12,.62,pinch);
    if(ghost>.5)opacity*=smoothstep(.01,.96,P.z);
  }else{
    if(facing>0.) discard;
    float hue=sin(3.*p.y+6.*p.z+brush*1.9+.13*time);
    float blue=smoothstep(-.8,.6,-cos(cam.x)*cos(cam.y));
    float film=.31+.39*brush+.28*(1.-abs(facing))+.125*(1.-day)+blue*.193;
    rgb=mix(vec3(1.016,1.051,1.051),pearl(hue),film)-vec3(.037,.031,.032)*blue;
    rgb+=.064*vec3(-.88,.129,.1)*sin(7.2*p.x-6.3*p.y+brush*4.+.23*time);
    rgb=mix(rgb,vec3(.64,.926,.872),.235*smoothstep(.12,.35,brush));
    float nacre=.5+.5*sin(4.18*p.y+6.*p.x+5.*p.z+brush*.44);
    rgb=mix(rgb,mix(vec3(.954,.949,.912),vec3(.889,.958,.913),nacre),.215);
    rgb=rgb*vec3(1.,.979,.963)+vec3(.009,.002,.009);
    rgb=mix(rgb,vec3(.996,.984,.991),.29*smoothstep(.74,.97,cos(cam.x)));
    rgb=mix(rgb,vec3(.906,.906,.812),.33*smoothstep(.42,.89,-sin(cam.x)));
    rgb+=.032*smoothstep(.25,.3,ink(p*vec3(15.,7.,14.))+.28*brush);
  }
  float grain=hash(floor(p*657.))-.5;
  color=vec4(rgb+grain*.027,1.)*opacity;
}`;
