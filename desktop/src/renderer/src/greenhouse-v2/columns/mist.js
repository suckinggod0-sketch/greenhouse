// Palette values are authored in display space to match the reference frame.
const shared=`
uniform float t,turn,night,air,aspect,horizon;
uniform vec2 screen;
const float PI=3.14159265;
float sat(float a){return clamp(a,0.,1.);}
float sq(float a){return a*a;}
float beam(float a){return exp(-a*a);}
vec3 dn(vec3 day,vec3 evening){return mix(day,evening,night);}
vec3 spin(vec3 v,float theta){
 float s=sin(theta),c=cos(theta);return vec3(c*v.x+s*v.z,v.y,c*v.z-s*v.x);
}
#define frame() (gl_FragCoord.xy/screen)
vec3 rim(){return dn(vec3(.953,.848,1.),vec3(.388,.306,.536));}
vec3 sky(vec2 uv){
 float h=max(0.,uv.y-horizon);
 vec3 d=mix(vec3(.805,.88,.979),vec3(.838,.843,.997),smoothstep(.12,.51,h));
 vec3 n=mix(vec3(.164,.187,.357),vec3(.034,.051,.146),smoothstep(.0,.49,h));
 vec3 c=dn(d,n);
 c+=dn(vec3(.002,.001,.002),vec3(.023,.017,.037))*(1.-sq(2.*uv.x-1.));
 c=mix(c,dn(vec3(.888,.841,1.),vec3(.24,.226,.437)),1.-smoothstep(.02,.137,h));
 return mix(c,rim(),.96*beam(h*38.));
}
float fogAmount(float d){return 1.-exp(-.011*d-.00075*d*d);}
`;
export const fieldVS=`
void main(){gl_Position=vec4(position.xy,0.,1.);}
`;
export const fieldFS=shared+`
void main(){
 vec2 uv=frame();
 float h=horizon-uv.y;
 vec3 color=sky(uv);
 if(h>0.){
   float x=2.*uv.x-1.;
   vec3 deep=dn(vec3(.37,.681,.806),vec3(.022,.076,.157));
   vec3 middle=dn(vec3(.447,.638,.799),vec3(.065,.129,.24));
   vec3 close=dn(vec3(.371,.721,.81),vec3(.032,.081,.136));
   vec3 lilac=dn(vec3(.779,.766,.953),vec3(.201,.212,.388));
   vec3 ground=mix(lilac,middle,smoothstep(.014,.14,h));
   ground=mix(ground,deep,smoothstep(.123,.225,h));
   ground=mix(ground,close,smoothstep(.245,.35,h));
   float drift=cos(5.*x+turn)*.5+.5;
   ground+=dn(vec3(.083,.082,.088),vec3(.016,.021,.035))*(drift*(-.84)+.58)*beam((h-.041)*17.);
   ground+=dn(vec3(.114,.014,.017),vec3(.013,.013,.034))*sq(x);
   ground=mix(ground,dn(vec3(.43,.511,.612),vec3(.018,.026,.082)),smoothstep(.332,.456,h));
   ground+=dn(vec3(.025,.014,.022),vec3(.014,.016,.039))*beam((h-.038)*40.)*sin(14.*x+turn*2.+9.*h);
   color=mix(ground,rim(),beam(h*143.));
 }
 float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
 gl_FragColor=vec4(color+grain*.0042,1.);
}`;
export const pillarVS=shared+`
attribute vec4 base;
attribute vec4 pose;
varying vec4 paper;
varying vec3 axis;
varying vec3 edge;
void main(){
 // Cuboid vertices remain planar. Only the object transform changes per frame.
 float seed=pose.z;
 float w=base.w,h=pose.x,yaw=pose.y+turn;
 float low=base.y;
 if(low>0.)low+=.112*sin(t*(.45+.24*seed)+6.283*seed);
 vec3 center=spin(base.xyz,turn);
 center.y=low+h*.5;
 vec3 world=center+spin(position*vec3(w,h,w),yaw);
 vec3 n=spin(normal,yaw);
 float part=normal.z>.5?0.:normal.x>.5?1.:normal.z<-.5?2.:3.;
 float u=normal.z*position.x-normal.x*position.z+.5;
 float v=position.y+.5;
 paper=vec4((part+u+pose.w)*.25,1.-v,u,v);
 axis=vec3(n.y,dot(n,normalize(vec3(.69,.12,.72))),length(center.xz));
 vec3 toCam=spin(cameraPosition-center,-yaw);
 float lat=toCam.x*normal.z-toCam.z*normal.x;
 edge=vec3(step(-w*.5,lat),step(lat,w*.5),step(-h*.5,toCam.y));
 gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
export const pillarFS=shared+`
uniform sampler2D pigment,glaze;
varying vec4 paper;
varying vec3 axis;
varying vec3 edge;
void main(){
 vec2 uv=frame();
 float d=axis.z, height=uv.y-horizon;
 if(height<=0.) discard;
 float fog=air*fogAmount(d);
 float foot=1.-smoothstep(.0,.072,height);
 float bias=1.22+air*smoothstep(6.,42.,d)*3.25;
 vec4 wash=texture2D(glaze,paper.xy,bias);
 vec3 c=texture2D(pigment,paper.xy,bias).rgb;
 vec2 slope=wash.rg*2.-1.;
 float lighting=(axis.y-.52)*.049-.054*smoothstep(13.,22.,d)+dot(slope,vec2(.052,.061))+(wash.b-.5)*.027;
 // The colour separation fades before the silhouette. Only broad, matte highlights.
 float pigmentLoss=wash.a*smoothstep(.26,.95,fog);
 c+=vec3(.112,.117,.115)*pigmentLoss;
 c+=vec3(.89,.91,1.)*lighting;
 c+=vec3(.08,.065,.073)*wash.a*max(0.,axis.y-.18);
 vec3 dark=vec3(.103,.137,.251)+(c-vec3(.78,.785,.884))*.59+vec3(.046,.024,.038)*wash.a;
 c=dn(c,dark+wash.a*vec3(.093,.075,.073)+vec3(.013,.022,.048));
 vec2 fw=max(fwidth(paper.zw),vec2(.000001));
 vec2 a=paper.zw/fw,b=(1.-paper.zw)/fw;
 float gap=min(mix(600.,a.x,edge.x),mix(600.,b.x,edge.y));
 gap=min(gap,mix(600.,a.y,edge.z));
 gap=min(gap,b.y);
 if(abs(axis.x)>.5){
   c=dn(vec3(.963,.956,1.),vec3(.278,.304,.479));
   gap=600.;
 }
 float soft=air*(1.-smoothstep(0.,2.+7.8*fog,gap));
 c=mix(c,sky(uv),sat(fog+.048+.50*soft));
 c=mix(c,sky(uv),foot);
 gl_FragColor=vec4(c,1.);
}`;
