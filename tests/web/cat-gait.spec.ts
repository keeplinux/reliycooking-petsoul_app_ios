import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { Group, Mesh } from 'three'
import { breeds, bodies, type Shape } from '../../src/cat-studio/shape'
import { parseStudioMesh, pivots, studioPart } from '../../src/cat-studio/studioMesh'
import { bindStudioLegs } from '../../src/planet-preview/catGait'
import { createActivityCat } from '../../src/planet-preview/catActivity'
import type { CatStep } from '../../src/planet-preview/types'

const data = readFileSync('src/cat-studio/bluewhite-v1.bin')
const parts = parseStudioMesh(Uint8Array.from(data).buffer)
const kinds: CatStep['kind'][] = ['walk', 'bridge', 'enter', 'exit', 'jump', 'drop', 'settle', 'wake']
const names = Object.keys(breeds) as Shape['breed'][]

test('八个品种共用原笔迹索引，造型和花纹各自独立', () => {
  const silhouettes = new Set<string>()
  const coats = new Set<string>()
  for (const breed of names) {
    const geometry = studioPart(parts, 0, { body: '圆润', breed, values: {} })
    const { position, color } = geometry.attributes
    expect(position.count).toBe(parts[0].points.length / 7)
    expect(position.array.every(Number.isFinite)).toBe(true)
    expect(color.array.every(Number.isFinite)).toBe(true)
    silhouettes.add(position.array.slice(0, 30).join())
    coats.add(color.array.slice(0, 300).join())
  }
  expect(silhouettes.size).toBe(names.length)
  expect(coats.size).toBe(names.length)
})

test('步态、跳跃和收爪时肩胯固定、爪子不交叉也不下沉', () => {
  for (const breed of names) for (const body of bodies) {
    const shape = { breed, body, values: body === '修长' ? { 身长: 0, 腿长: 100, 爪子大小: 100, 胖瘦: 0 } : {} }
    const root = new Group()
    const legs = ['front_left', 'front_right', 'back_left', 'back_right'].map((name, k) => {
      const joint = new Group()
      joint.name = 'leg_' + name
      joint.position.fromArray(pivots[k + 1])
      const mesh = new Mesh(studioPart(parts, k + 1, shape))
      joint.add(mesh)
      root.add(joint)
      return mesh
    })
    bindStudioLegs(legs)
    const cat = createActivityCat(root)
    let minGap = Infinity, minGround = Infinity, minSide = Infinity, maxSwing = 0, maxRootMotion = 0
    for (const kind of kinds) {
      const step: CatStep = { kind, duration: 1, points: [[0, 3, 0], [0, 3, .17]], facing: [0, 0, 1], followPath: true }
      for (let sample = 0; sample <= 24; sample++) {
        cat.pose([step], 1, 0, sample / 24)
        let front = Infinity, back = -Infinity
        legs.forEach(({ geometry, morphTargetInfluences, parent }, k) => {
          const p = geometry.attributes.position
          const [reach, raise] = geometry.morphAttributes.position
          const [stride, lift] = morphTargetInfluences!
          const joint = parent!.position
          if (parent!.rotation.x || parent!.rotation.z) throw Error('旧关节旋转仍在生效')
          for (let i = 0; i < p.count; i++) {
            const dz = reach.getZ(i)*stride + raise.getZ(i)*lift
            const dy = raise.getY(i)*lift
            const z = p.getZ(i) + joint.z + dz
            const y = p.getY(i) + joint.y
            minGround = Math.min(minGround, y + dy)
            minSide = Math.min(minSide, (p.getX(i) + joint.x) * (k % 2 ? 1 : -1))
            if (k < 2) front = Math.min(front, z)
            else back = Math.max(back, z)
            if (p.getY(i) >= geometry.boundingBox!.max.y - .01) maxRootMotion = Math.max(maxRootMotion, Math.abs(dz), dy)
            if (kind === 'walk') maxSwing = Math.max(maxSwing, Math.abs(dz))
          }
        })
        minGap = Math.min(minGap, front - back)
      }
    }
    expect(minGap, breed + body).toBeGreaterThan(.003)
    expect(minSide).toBeGreaterThan(0)
    expect(minGround).toBeGreaterThanOrEqual(0)
    expect(maxRootMotion).toBeLessThan(1e-6)
    expect(maxSwing).toBeGreaterThan(.01)
  }
})
