export function attachColumns(gl:WebGLRenderingContext, triangle:WebGLBuffer|null): {
  draw(target:WebGLFramebuffer|null, time:number, light:boolean, still:boolean):boolean;
  dispose():void;
};
