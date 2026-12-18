import {createColumns} from './columns.js'

// Three and the glass compositor share the window's drawing buffer.
// Copy the clean scene on the GPU before the two blur passes overwrite it.
export function attachColumns(gl, triangle) {
  if (!gl.bindVertexArray) throw new Error('柱群需要 WebGL 2')
  const canvas = gl.canvas
  const scene = createColumns(canvas)
  const renderer = scene.renderer
  let width = 0, height = 0, night, last = 0
  return {
    draw(target, time, light, still) {
      const now = performance.now()
      const to = light ? 0 : 1
      const step = Math.min(100, now - last) / 625
      night = still || night == null ? to : night + Math.max(-step, Math.min(step, to-night))
      last = now
      try {
        renderer.resetState()
        if (width !== canvas.width || height !== canvas.height) {
          width = canvas.width
          height = canvas.height
          scene.size(width, height, 1)
        }
        scene.frame(time*Math.PI/120, time, night*night*(3-2*night))
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target)
        gl.blitFramebuffer(0,0,width,height,0,0,width,height,gl.COLOR_BUFFER_BIT,gl.NEAREST)
      } finally {
        renderer.resetState()
        gl.bindVertexArray(null)
        gl.bindBuffer(gl.ARRAY_BUFFER, triangle)
        gl.enableVertexAttribArray(0)
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
        gl.viewport(0,0,canvas.width,canvas.height)
      }
      return night !== to
    },
    dispose() { scene.dispose() }
  }
}
