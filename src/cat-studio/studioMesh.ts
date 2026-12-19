import * as T from 'three'
import { anatomy, coatPattern } from './breedModel'
import type { CatCoatPreset } from './coatData'
import { valueOf, type Field, type Shape } from './shape'

type Part = { points: Float32Array; triangles: Uint32Array }
export function parseStudioMesh(buffer: ArrayBuffer): Part[] {
  let offset = 0
  return pivots.map(() => {
    const [count, size] = new Uint32Array(buffer, offset, 2)
    const points = new Float32Array(buffer, offset + 8, count * 7)
    const triangles = new Uint32Array(buffer, points.byteOffset + points.byteLength, size)
    offset = triangles.byteOffset + triangles.byteLength
    return { points, triangles }
  })
}

// Match the walking rig's traversal and subtract its local joint origins.
export const pivots = [[0,0,0],[-.047,.045,.065],[.047,.045,.065],[-.047,.045,-.085],[.047,.045,-.085],
  [0,.187,.078],[0,.187,.078],[0,.187,.078],[0,.187,.078],[0,.12,-.1]]

export function studioPart(parts: Part[], slot: number, shape: Shape, preset?: CatCoatPreset) {
  const { points, triangles } = parts[slot]
  const [px, py, pz] = pivots[slot]
  const pos = new Float32Array(points.length / 7 * 3)
  const color = new Float32Array(pos.length)
  const kindData = slot === 8 ? new Float32Array(points.length / 7) : undefined
  const d = (key: Field, base = 50) => (valueOf(shape, key) - base) / 50
  const slim = shape.body === '圆润' ? 0 : shape.body === '匀称' ? 1 : 2
  const form = anatomy[shape.breed]
  const pattern = coatPattern(shape.breed, slot, preset)
  const length = form.length + .14*d('身长') + .065*slim
  const width = form.torso + .16*d('胖瘦') - .085*slim + .05*d('毛发蓬松度')
  const lift = form.leg + .18*d('腿长') + .09*slim
  const head = 1 + .12*d('脸宽',64) + .035*d('毛发蓬松度')
  const tint = new T.Color()
  const leg = slot >= 1 && slot <= 4
  const frontLeg = slot < 3
  const pawSize = .2*d('爪子大小')
  for (let i = 0, j = 0; i < points.length; i += 7, j += 3) {
    let x = points[i], y = points[i+1], z = points[i+2]
    const side = Math.sign(x), kind = points[i+6]
    tint.fromArray(points,i+3)
    pattern(tint, x, y, z, kind)
    if (slot === 9) {
      const t = T.MathUtils.clamp((y-1.5)/1.9,0,1)
      const radius = form.plume - 1 + .21*d('尾巴粗细') + .16*d('尾巴蓬松度')
      x += (x-Math.sin(t*2.3))*radius + .3*t*d('弯曲程度')
      z += (z+2.65)*radius + .42*t*t*d('弯曲程度') - 2.4*(length-1)
      y += .37*t*d('尾巴长度') + lift
    } else if (slot >= 5) {
      if (slot === 6 || slot === 7) {
        const size = form.ear - 1 + .18*d('耳朵大小')
        x += side*(.1*d('耳距') + (y-3.2)*.2*d('耳朵倾斜')) + (x-side*.7)*size
        y += (y-3.2)*(size+.19*d('耳朵高度'))
      }
      if (kind >= 1 && kind <= 3) {
        const size = .14*d('眼睛大小') + (kind === 1 ? .19*d('瞳孔大小') : 0)
        y += (y-2.79)*size + (Math.abs(x)-.423)*.25*d('眼角倾斜')
        x += (x-side*.423)*size + side*.056*d('眼距')
        if (kind === 2) tint.offsetHSL(d('虹膜色相',11)/2,0,0)
      } else if (slot === 8 || slot === 5) {
        const muzzle = T.MathUtils.smoothstep(z,.61,.91)*T.MathUtils.smoothstep(2.8-y,0,.3)
        if (kind === 4) {
          x *= 1+.23*d('鼻子大小')
          y += (y-2.51)*.23*d('鼻子大小')
        } else x *= 1 + .18*muzzle*d('嘴巴宽度')
        z += .085*muzzle*d('口鼻突出度')
        y += .05*muzzle*d('鼻梁高度')
      }
      x *= 1 + form.cheek * T.MathUtils.smoothstep(2.95-y, 0, .6)
      y += (y-2.73)*(form.skull-1)
      x *= head*(1+.1*d('脸颊饱满度',75)*T.MathUtils.smoothstep(2.8-y,0,.4))
      y += (y-2.73)*.11*d('脸长') + Math.min(y-2.4,0)*.15*d('下巴长度') + lift
    } else {
      if (leg) {
        // Keep the round shoulder cap seated inside the rib cage.
        const upper = T.MathUtils.smoothstep(y, .66, 1.85)
        x *= 1 - .24*upper
        z += (frontLeg ? -.185 : .075)*upper
        const toe = pawSize*T.MathUtils.smoothstep(.65-y,0,.4)
        x += (x-side*.48)*toe
        z += (z+(frontLeg ? .3 : 2.07))*toe
      }
      if (slot === 0) {
        const collar = form.ruff * T.MathUtils.smoothstep(z, -1.12, -.24)
        x *= 1 + collar
        z += collar
      }
      x *= width
      z *= length
      y += lift*T.MathUtils.smoothstep(y,.1,1)
    }
    pos[j] = x*.073-px
    pos[j+1] = y*.073-py
    pos[j+2] = .08+z*.073-pz
    tint.toArray(color,j)
    if (kindData) kindData[i / 7] = points[i + 6]
  }
  const g = new T.BufferGeometry()
  g.setIndex(new T.BufferAttribute(triangles,1))
  g.setAttribute('position',new T.BufferAttribute(pos,3))
  g.setAttribute('color',new T.BufferAttribute(color,3))
  if (kindData) g.setAttribute('kind',new T.BufferAttribute(kindData,1))
  g.computeVertexNormals()
  return g
}
