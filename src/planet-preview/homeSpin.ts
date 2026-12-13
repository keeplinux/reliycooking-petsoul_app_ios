// Single-finger drag covers 70% of the previous angle at every zoom level.
export const homeDragAngle = Math.PI * .70 * .70

// Seconds for angular speed to drop to 1/e. Previously about .20 s at 60 Hz.
const decayTime = .30
const maxSpeed = .46
const stopSpeed = .002

export function createHomeSpin(onStop?: () => void) {
  let vx = 0, vy = 0, last = 0
  let coasting = false

  function reset(at = 0) {
    vx = vy = 0
    last = at
    const wasMoving = coasting
    coasting = false
    if (wasMoving) onStop?.()
  }

  function sample(dx: number, dy: number, at: number) {
    // Estimate radians per second instead of treating every touch event as a frame.
    const elapsed = Math.max(4, at - last)
    last = at
    if (elapsed > 100) vx = vy = 0
    const weight = 1 - Math.exp(-elapsed / 45)
    vx += (dx * 1000 / elapsed - vx) * weight
    vy += (dy * 1000 / elapsed - vy) * weight
  }

  function release(at: number, zoom: number) {
    // Holding the view still before lifting should leave it exactly there.
    const speed = Math.hypot(vx, vy)
    const scale = Math.max(1, zoom)
    const freshness = Math.min(1, Math.max(0, (100 - (at - last)) / 70))
    if (speed * scale < .04 || !freshness) return reset()
    const gain = Math.min(.65, maxSpeed / (speed * scale)) * freshness
    vx *= gain
    vy *= gain
    coasting = true
  }

  function advance(dt: number, rotate: (dx: number, dy: number) => void) {
    if (!coasting || dt <= 0) return
    const decay = Math.exp(-dt / decayTime)
    const travel = decayTime * (1 - decay)
    rotate(vx * travel, vy * travel)
    vx *= decay
    vy *= decay
    if (Math.hypot(vx, vy) < stopSpeed) reset()
  }

  return { reset, sample, release, advance, active: () => coasting }
}
