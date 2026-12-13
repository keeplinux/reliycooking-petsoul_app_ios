import type { Groom } from './fur'
import type { PaintStroke } from './coat'
import type { CatStudioStage } from './stage'

type Point = { x: number; y: number }
type Brush = { radius: number; color: string | null; groom?: Groom }
type Pointer = Point & { id: number; type: string; button: number }
type SingleGesture = { start: Point; brush: Brush; colors: PaintStroke; dragged: boolean; orbit: boolean }

const doubleTapDelay = 300
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export function createCatStudioGestures(stage: CatStudioStage, record: (stroke: PaintStroke) => void) {
  const pointers = new Map<number, Pointer>()
  let single: SingleGesture | undefined
  let touchGesture = false
  let orbitTap: { point: Point; time: number } | undefined
  let pendingTap: { point: Point; brush: Brush; timer: number } | undefined

  function takeTap() {
    const tap = pendingTap
    if (tap) window.clearTimeout(tap.timer)
    pendingTap = undefined
    return tap
  }

  function stamp(point: Point, brush: Brush, colors: PaintStroke) {
    stage.paint(point.x, point.y, brush.radius, brush.color, colors, brush.groom)
  }

  function flushTap() {
    const tap = takeTap()
    if (!tap) return
    const colors: PaintStroke = new Map()
    stamp(tap.point, tap.brush, colors)
    record(colors)
  }

  return {
    down(pointer: Pointer, brush: Brush, rotate = false) {
      const mouseOrbit = pointer.type === 'mouse' && pointer.button === 2
      if (!mouseOrbit && pointer.button !== 0) return false
      const first = pointers.values().next().value
      if (first && (first.type !== 'touch' || pointer.type !== 'touch')) return false
      pointers.set(pointer.id, pointer)
      if (pointers.size === 1) {
        if (mouseOrbit) flushTap()
        single = { start: pointer, brush, colors: new Map(), dragged: false, orbit: mouseOrbit || rotate }
      } else {
        touchGesture = true
        // Balance a stroke that already began while the second finger was landing.
        if (single?.colors.size) stage.undo(single.colors)
        single = undefined
        flushTap()
      }
      return true
    },
    move(pointer: Pointer) {
      const previous = pointers.get(pointer.id)
      if (!previous) return
      const dx = pointer.x - previous.x
      const dy = pointer.y - previous.y
      pointers.set(pointer.id, pointer)
      if (touchGesture) {
        const [first, second] = pointers.values()
        if (first && second && (pointer.id === first.id || pointer.id === second.id)) {
          const other = pointer.id === first.id ? second : first
          stage.orbitBy(dx / 2, dy / 2, Math.max(12, distance(previous, other)) / Math.max(12, distance(pointer, other)))
        }
        return
      }
      if (!single) return
      if (!single.dragged && distance(pointer, single.start) < 4) return
      const from = single.dragged ? previous : single.start
      if (!single.dragged) {
        flushTap()
        if (!single.orbit) stamp(from, single.brush, single.colors)
        single.dragged = true
      }
      if (single.orbit) {
        stage.orbitBy(pointer.x - from.x, pointer.y - from.y)
        return
      }
      const samples = Math.max(1, Math.min(64, Math.ceil(distance(pointer, from) / 7)))
      for (let i = 1; i <= samples; i++) {
        stamp({ x: from.x + (pointer.x - from.x) * i / samples, y: from.y + (pointer.y - from.y) * i / samples }, single.brush, single.colors)
      }
    },
    end(pointer: Pointer, cancelled = false) {
      if (!pointers.delete(pointer.id)) return
      if (pointers.size === 0) touchGesture = false
      const gesture = single
      single = undefined
      if (!gesture) return
      if (gesture.orbit) {
        const time = performance.now()
        if (cancelled || gesture.dragged) orbitTap = undefined
        else if (orbitTap && time - orbitTap.time < doubleTapDelay && distance(orbitTap.point, pointer) <= 24) {
          orbitTap = undefined
          stage.resetView()
        } else orbitTap = { point: pointer, time }
        return
      }
      if (cancelled) {
        if (gesture.colors.size) stage.undo(gesture.colors)
        return
      }
      if (gesture.dragged) {
        record(gesture.colors)
        return
      }
      if (pendingTap && distance(pendingTap.point, pointer) <= 24) {
        takeTap()
        stage.resetView()
        return
      }
      flushTap()
      pendingTap = { point: pointer, brush: gesture.brush, timer: window.setTimeout(flushTap, doubleTapDelay) }
    },
    flushTap,
    prepareSave() {
      if (single?.colors.size) stage.undo(single.colors)
      single = undefined
      pointers.clear()
      touchGesture = false
      flushTap()
    },
    dispose: takeTap,
  }
}
