import { Color, MathUtils } from 'three'
import type { CatCoatPreset } from './coatData'
import { breeds, type Shape } from './shape'

type Breed = Shape['breed']

// Scale around local anatomical landmarks, not the world origin. These are
// neutral proportions before the user's body type and individual sliders.
export const anatomy: Record<Breed, {
  torso: number; length: number; leg: number; skull: number; cheek: number
  ear: number; plume: number; ruff: number
}> = {
  英短蓝白: { torso: 1, length: 1, leg: 0, skull: 1, cheek: 0, ear: 1, plume: 1, ruff: 0 },
  暹罗猫: { torso: .82, length: 1.09, leg: .19, skull: 1.04, cheek: -.11, ear: 1.13, plume: .72, ruff: 0 },
  橘猫: { torso: 1.04, length: 1.03, leg: .045, skull: .96, cheek: .04, ear: 1.02, plume: .94, ruff: .02 },
  布偶猫: { torso: 1.02, length: 1.10, leg: .085, skull: 1.04, cheek: .075, ear: .96, plume: 1.24, ruff: .13 },
  美短银虎斑: { torso: .96, length: 1.055, leg: .09, skull: .98, cheek: .02, ear: .95, plume: .86, ruff: .02 },
  三花猫: { torso: .91, length: 1.025, leg: .11, skull: 1.015, cheek: -.01, ear: 1.07, plume: .97, ruff: .03 },
  纯白猫: { torso: .92, length: 1.04, leg: .105, skull: 1, cheek: .055, ear: .98, plume: 1.16, ruff: .09 },
  黑猫: { torso: .88, length: 1.075, leg: .15, skull: 1.025, cheek: -.045, ear: 1.085, plume: .84, ruff: 0 },
  缅因猫: { torso: 1.06, length: 1.14, leg: .12, skull: .98, cheek: .02, ear: 1.22, plume: 1.22, ruff: .17 },
  波斯猫: { torso: 1.06, length: .99, leg: .04, skull: 1.03, cheek: .1, ear: .86, plume: 1.27, ruff: .18 },
  异国短毛猫: { torso: 1.04, length: .99, leg: .05, skull: 1.04, cheek: .1, ear: .88, plume: 1.12, ruff: .1 },
  德文卷毛猫: { torso: .88, length: 1.05, leg: .13, skull: .95, cheek: -.08, ear: 1.34, plume: .8, ruff: 0 },
  阿比西尼亚猫: { torso: .82, length: 1.09, leg: .2, skull: .97, cheek: -.1, ear: 1.18, plume: .66, ruff: 0 },
}

const white = new Color('#fff8ed')
const ginger = new Color('#e69549')
const charcoal = new Color('#353037')
const leather = new Color('#4a3032')
const { smoothstep } = MathUtils

export function coatPattern(breed: Breed, slot: number, preset?: CatCoatPreset) {
  const base = new Color(preset?.base ?? breeds[breed].base)
  const accent = new Color(preset?.accent ?? breeds[breed].accent)
  const head = slot === 5, ear = slot === 6 || slot === 7
  const paw = slot > 0 && slot < 5, tail = slot === 9
  const pattern = breeds[breed].pattern
  return (c: Color, x: number, y: number, z: number, kind: number) => {
    // The blue-white mesh ships its own painted pattern; a preset overrides it.
    if (!preset && pattern === 'source') return
    if (slot === 8) {
      if (kind === 4 && (breed === '暹罗猫' || breed === '黑猫') && c.r > .2) c.copy(leather)
      return
    }
    if (ear && c.r > c.b * 1.3) return
    const ax = Math.abs(x)
    const noise = .027 * Math.sin(21*x + 9*y) + .018 * Math.cos(27*z - 11*y)
    const front = smoothstep(z, .28, .63)
    const bib = head ? front * (1 - smoothstep(y + ax*.55 + noise, 2.5, 2.61))
      : paw ? 1 - smoothstep(y + noise, .49, .61)
      : slot === 0 ? smoothstep(z - ax*.68 + noise, -.59, -.46) : 0
    c.copy(base)
    if (preset?.pattern === 'bicolor') {
      // Native tuxedo preset: white chest, socks and blaze over the preset base.
      const blaze = head ? front * (1 - smoothstep(ax + .72*(y-2.62) + noise, .21, .3)) : 0
      c.lerp(accent, Math.max(bib, blaze))
    } else if (preset?.pattern === 'solid') {
      c.multiplyScalar(.87 + .13 * smoothstep(y, .1, 2.4) + noise)
    } else if (pattern === 'pointed' || pattern === 'ragdoll') {
      const mask = Math.hypot(x*.97, (y - 2.66)*1.19) + noise
      const point = head ? front * (1 - smoothstep(mask, .51, .99))
        : ear ? 1 : tail ? smoothstep(y, 1.36, 2.52)
        : paw ? 1 - smoothstep(y, .26, 1.34) : .28 * smoothstep(-z, 1.1, 2.72)
      c.lerp(accent, point)
      if (pattern === 'ragdoll') {
        const blaze = head ? front * (1 - smoothstep(ax + .72*(y-2.62) + noise, .21, .3)) : 0
        c.lerp(white, Math.max(bib, blaze))
      }
    } else if (pattern === 'tabby') {
      // Rings follow the curved tail. Converging forehead bars and cheek
      // stripes fade toward the eyes and leave the muzzle clear.
      const phase = tail ? 14*(y + .54*z - .58*x) : head
        ? y > 2.87 ? 23*ax + 4*Math.sin(5*ax) - 6*y : 27*y + 8*z
        : paw ? 18*y + 2*x : 14*z + 2.1*Math.sin(4*y + 3*x) + 2.8*x
      const mask = head ? Math.max(smoothstep(y, 2.87, 3.07), smoothstep(ax, .58, .81))
        : paw ? 1 - smoothstep(y, .9, 1.28) : ear ? 0 : 1
      const stripe = smoothstep(Math.cos(phase + noise*4), .04, .8) * mask
      c.lerp(accent, stripe * .91).lerp(white, bib * .94)
    } else if (pattern === 'bicolor') {
      const blaze = head ? front * (1 - smoothstep(ax + .72*(y-2.62) + noise, .21, .3)) : 0
      c.lerp(white, Math.max(bib, blaze))
    } else if (pattern === 'ticked') {
      // Fine agouti ticking across an otherwise solid coat.
      const tick = smoothstep(Math.cos(41*x + 21*y + 17*z + noise*5), .06, .9)
      c.lerp(accent, .2 + .28 * tick)
    } else if (pattern === 'calico') {
      const dark = tail ? smoothstep(y, 2.69, 2.78) : ear ? +(x < 0)
        : head ? Math.hypot(x+.59, y-3.19, (z-.24)*.52)
        : Math.hypot(x-.51, (y-1.98)*.8, z+1.56)
      const orange = tail ? 1 : ear ? +(x > 0)
        : head ? Math.hypot(x-.68, y-3.14, (z-.23)*.55)
        : Math.min(Math.hypot(x+.74, y-1.44, z+1.03), Math.hypot(x-.16, y-1.75, z+2.57))
      const patch = (r: number) => 1 - smoothstep(r + noise, .62, .71)
      c.lerp(ginger, tail || ear ? orange : patch(orange))
      c.lerp(charcoal, tail || ear ? dark : patch(dark))
    } else {
      c.multiplyScalar(.87 + .13 * smoothstep(y, .1, 2.4) + noise)
    }
  }
}
