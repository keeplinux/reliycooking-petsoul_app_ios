import { useRef, useState } from 'react'
import type { CSSProperties, PointerEvent } from 'react'
import { coatPalette } from './palette'

const hues = 16
const tones = 16
const turnPerHue = 360 / hues
const wrap = (value: number) => (value % hues + hues) % hues
const signedAngle = (angle: number) => ((angle + 180) % 360 + 360) % 360 - 180

type CoatPaletteProps = {
  hue: number
  tone: number
  onHueChange: (value: number) => void
  onToneChange: (value: number) => void
}

export function CoatPalette({ hue, tone, onHueChange, onToneChange }: CoatPaletteProps) {
  const [rotation, setRotation] = useState(-hue * turnPerHue)
  const gesture = useRef<{ id: number; rotation: number; angle: number; travel: number }>(null)
  const selected = coatPalette[hue][tone]
  const wheel = coatPalette.map((shades, index) => `${shades[tone]} ${index * turnPerHue}deg ${(index + 1) * turnPerHue}deg`).join(', ')
  const toneGradient = coatPalette[hue].join(', ')

  function angleAt(event: PointerEvent<HTMLDivElement>) {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - left - width / 2
    const y = event.clientY - top - height / 2
    if (Math.hypot(x, y) < width * .20) return null
    return Math.atan2(x, -y) * 180 / Math.PI
  }

  function moveToHue(next: number, fromAngle = rotation) {
    const index = wrap(next)
    setRotation(fromAngle + signedAngle(-index * turnPerHue - fromAngle))
    onHueChange(index)
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>, activate: boolean) {
    const drag = gesture.current
    if (drag?.id !== event.pointerId) return
    gesture.current = null
    const angle = activate && drag.travel < 5 ? angleAt(event) : null
    const next = Math.round(((angle ?? 0) - drag.rotation) / turnPerHue)
    moveToHue(next, drag.rotation)
  }

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
      <div
        role="slider"
        tabIndex={0}
        aria-label="旋转色盘"
        aria-valuemin={1}
        aria-valuemax={hues}
        aria-valuenow={hue + 1}
        aria-valuetext={hue === hues - 1 ? '黑白灰' : `色相 ${hue + 1}，共 ${hues} 组颜色`}
        className="relative size-28 shrink-0 touch-none select-none rounded-full cursor-grab active:cursor-grabbing"
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return
          const angle = angleAt(event)
          if (angle === null) return
          gesture.current = { id: event.pointerId, angle, rotation, travel: 0 }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => {
          const drag = gesture.current
          if (drag?.id !== event.pointerId) return
          const angle = angleAt(event)
          if (angle === null) return
          const delta = signedAngle(angle - drag.angle)
          drag.travel += Math.abs(delta)
          drag.rotation += delta
          drag.angle = angle
          setRotation(drag.rotation)
          onHueChange(wrap(Math.round(-drag.rotation / turnPerHue)))
        }}
        onPointerUp={event => finishDrag(event, true)}
        onPointerCancel={event => finishDrag(event, false)}
        onLostPointerCapture={event => finishDrag(event, false)}
        onKeyDown={event => {
          const next = { ArrowRight: hue + 1, ArrowUp: hue + 1, ArrowLeft: hue - 1, ArrowDown: hue - 1, Home: 0, End: hues - 1 }[event.key]
          if (next === undefined) return
          event.preventDefault()
          moveToHue(next)
        }}
      >
        <span
          className="absolute inset-0 rounded-full ring-1 ring-inset ring-black/10"
          style={{ background: `conic-gradient(from ${-turnPerHue / 2}deg, ${wheel})`, transform: `rotate(${rotation}deg)` }}
        />
        <span className="absolute inset-[26%] rounded-full border-[5px] border-[#f8f2e7] shadow-inner" style={{ backgroundColor: selected }} />
        <span className="absolute -top-1 left-1/2 h-4 w-2 -translate-x-1/2 rounded-full border-2 border-[#fff8ed] bg-[#402c21] shadow-sm" />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="size-7 rounded-full border border-black/15" style={{ backgroundColor: selected }} />
          <output aria-label="当前毛色" data-testid="selected-coat-color" className="font-mono text-xs text-[#533725]">{selected.toUpperCase()}</output>
        </div>
        <label className="mt-2 block text-xs font-semibold text-[#604a39]">
          色调深浅
          <input
            type="range"
            aria-label="色调深浅"
            min="1"
            max={tones}
            value={tone + 1}
            onChange={event => onToneChange(Number(event.target.value) - 1)}
            className="cat-studio-tone mt-1 block h-8 w-full cursor-pointer"
            style={{ '--tone-gradient': `linear-gradient(to right, ${toneGradient})` } as CSSProperties}
          />
        </label>
      </div>
    </div>
  )
}
