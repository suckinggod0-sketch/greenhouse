// Four faces on one strip. Each continuous shape is painted once at startup.
// The RGB channels of the second map are broad glaze normals (RG) and tonal
// depth (B); alpha is flat ink coverage. The ink never changes a surface normal.
import * as T from 'three';
function sheet(size=1024){
 const c=document.createElement('canvas');c.width=c.height=size;
 return c.getContext('2d',{willReadFrequently:true});
}
const grad=(ctx,p,colors)=>{
 const g=ctx.createLinearGradient(...p);
 colors.forEach(([t,c])=>g.addColorStop(t,c));return g;
};
const paths=[
 // Hollow, willow-shaped lobes climbing from the foot of the first face.
 'M-95 1036 Q-20 945 -17 811 C-13 932 17 981 56 935 C105 878 80 735 37 630 C114 813 99 853 118 866 C143 886 229 822 269 750 C245 820 154 890 178 915 C195 936 248 926 315 847 C258 946 228 947 245 981 Q261 1017 339 1036 Z M102 949 C84 995 157 969 167 922 C180 869 116 919 102 949 Z M184 990 Q237 958 210 946 C186 937 128 999 140 1001 Q148 1007 184 990 Z M-15 1008 Q18 966 46 970 C92 976 32 1000 -15 1008 Z',
 'M295 1049 C402 1002 397 907 350 827 C327 787 266 769 228 764 C369 769 356 738 328 575 C381 780 381 760 441 625 C368 826 402 853 426 871 C478 908 533 731 538 583 C537 787 465 872 459 927 C450 1002 485 1018 523 1049 Z M383 836 Q404 904 421 907 Q433 906 401 861 Z M444 921 C410 947 441 1016 447 1015 Q456 1003 444 921 Z',
 'M514 1040 Q674 990 652 935 C637 899 547 940 493 960 C585 893 636 897 621 854 Q613 824 554 757 C672 875 668 850 761 688 C733 781 671 840 705 891 Q728 929 815 956 C683 924 669 990 753 1040 Z M649 880 C645 903 667 928 676 913 C689 892 655 839 649 880 Z M666 961 Q677 959 678 937 Q668 934 666 961 Z',
 'M760 1028 C834 983 878 896 857 839 Q838 791 718 826 C840 784 878 767 828 564 Q893 787 921 798 C946 808 977 790 1016 693 C953 868 900 818 887 913 Q878 978 951 1035 Z M865 794 C848 796 875 857 885 848 C898 836 879 791 865 794 Z',
 // Fine, asymmetrical branches higher up the stone.
 'M39 635 C-25 506 98 452 201 265 C136 411 115 435 157 542 C87 408 21 548 39 635 Z',
 'M143 46 Q176 194 278 242 Q345 277 378 120 Q347 286 382 326 C439 389 515 412 535 611 C486 361 303 333 331 592 C293 215 207 305 143 46 Z M286 274 C258 273 316 335 317 331 C326 298 308 277 286 274 Z',
 'M622 -10 C663 291 490 247 428 236 C558 259 648 339 593 482 C674 311 692 304 825 361 C627 265 688 182 705 -10 Z M638 307 C671 259 620 235 612 261 C604 274 634 309 638 307 Z',
 'M891 -10 C884 284 940 350 1044 262 C933 354 928 377 972 525 C868 237 779 618 759 704 C841 364 883 308 840 200 Q870 287 891 -10 Z'
];
export function paint(){
 const n=1024, ink=sheet(),color=sheet(),channels=sheet();
 ink.fillStyle='#fff';
 for(const path of paths)for(const x of [-n,0,n]){
   ink.setTransform(1,0,0,1,x,0);ink.fill(new Path2D(path),'evenodd');
 }
 ink.resetTransform();
 color.fillStyle=grad(color,[0,0,0,n],[[0,'#dddaf3'],[.29,'#d4cfe7'],[.58,'#e1deef'],[.8,'#d7d6e9'],[1,'#c0c2d8']]);
 color.fillRect(0,0,n,n);
 // Large translucent colour planes. No directional light or specular highlights baked in.
 const planes=[
 ['M0 360L194 665 30 1002 0 949Z','#b2b6e931'],
 ['M17 542L422 1050 93 1071 186 914Z','#ffecdc21'],
 ['M133 394L382 550 92 371Z','#ffefdf19'],
 ['M170 1032L451 503 279 930Z','#d8e0ff32'],
 ['M389 589L760 174 527 691Z','#f9edde25'],
 ['M551 1024L680 739 818 555 651 884Z','#adb0df25'],
 ['M704 450L770 956 850 1243 865 487Z','#fce9f727'],
 ['M877 1006L995 537 957 901Z','#a4b4e320']
 ];
 for(const [d,c] of planes){color.fillStyle=c;color.fill(new Path2D(d))}
 const mask=ink.getImageData(0,0,n,n),rgb=color.getImageData(0,0,n,n);
 const v=channels.createImageData(n,n),a=v.data;
 const tau=2*Math.PI,sin=Math.sin,cos=Math.cos;
 for(let j=0,k=0;j<n;j++){
   const y=tau*j/n;
   for(let i=0;i<n;i++,k+=4){
     const x=tau*i/n;
     const broad=sin(x*3+1.21*y)*.52+sin(x*7-y*2.1)*.28+.2*cos(x*11+y*3.6);
     a[k]=128+13*broad;a[k+1]=128+8*cos(x*3.0-y*1.7)+3*sin(x*5+y*2.3);
     a[k+2]=129+47*sin(x*2+y*.88)+25*cos(5*x-y*.33);
     a[k+3]=mask.data[k+3];
     const m=mask.data[k+3]/255;
     const warm=.5+.5*sin(2*x-2*y+1.4);
     rgb.data[k]+=m*(36*warm-39);rgb.data[k+1]+=m*(11*warm-37);rgb.data[k+2]+=m*(5*warm-36);
   }
 }
 color.putImageData(rgb,0,0);channels.putImageData(v,0,0);
 function upload(buffer,size){
   const map=new T.DataTexture(new Uint8Array(buffer.data.buffer),size,size);
   map.wrapS=T.RepeatWrapping;map.magFilter=T.LinearFilter;
   map.minFilter=T.LinearMipmapLinearFilter;map.generateMipmaps=true;map.needsUpdate=true;
   return map;
 }
 function exportSheets(){
   const flat=sheet(),depth=sheet(),normals=sheet();
   const aux=flat.createImageData(n,n);
   function fill(ctx,get){
     for(let k=0;k<a.length;k+=4){
       const p=get(k);aux.data[k]=p[0];aux.data[k+1]=p[1];aux.data[k+2]=p[2];aux.data[k+3]=255;
     }
     ctx.putImageData(aux,0,0);
   }
   fill(flat,k=>[a[k+3],a[k+3],a[k+3]]);
   fill(depth,k=>[a[k+2],a[k+2],a[k+2]]);
   fill(normals,k=>[a[k],a[k+1],255]);
   return Object.fromEntries(Object.entries({base:color,mask:flat,normal:normals,tone:depth}).map(([key,c])=>[key,c.canvas.toDataURL().split(',')[1]]));
 }
 return {pigment:upload(rgb,n),glaze:upload(v,n),exportSheets};
}