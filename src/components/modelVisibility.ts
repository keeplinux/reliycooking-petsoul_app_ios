// WebKit can discard the last composited frame while a WKWebView is suspended.
export function watchModelVisibility(canvas: HTMLCanvasElement, redraw: () => void, onLost?: () => void) {
  let frame = 0
  let lost = false
  function resume() {
    cancelAnimationFrame(frame)
    if (document.hidden || lost) return
    frame = requestAnimationFrame(redraw)
  }
  function suspend(event: Event) {
    event.preventDefault()
    lost = true
    cancelAnimationFrame(frame)
    onLost?.()
  }
  function restore() {
    lost = false
    resume()
  }
  canvas.addEventListener('webglcontextlost', suspend)
  canvas.addEventListener('webglcontextrestored', restore)
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('pageshow', resume)
  window.addEventListener('focus', resume)
  return () => {
    cancelAnimationFrame(frame)
    canvas.removeEventListener('webglcontextlost', suspend)
    canvas.removeEventListener('webglcontextrestored', restore)
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('pageshow', resume)
    window.removeEventListener('focus', resume)
  }
}
