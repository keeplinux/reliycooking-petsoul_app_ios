import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

test('英短蓝白所有关节网格都在猫咪范围内，不含摄影棚地面', () => {
  const data = readFileSync('src/cat-studio/bluewhite-v1.bin')
  let offset = 0
  for (let slot = 0; slot < 10; slot++) {
    const vertices = data.readUInt32LE(offset)
    const indices = data.readUInt32LE(offset + 4)
    offset += 8
    expect(vertices).toBeGreaterThan(0)
    expect(indices % 3).toBe(0)
    let radius = 0
    for (let i = 0; i < vertices; i++, offset += 28) {
      const x = data.readFloatLE(offset)
      const y = data.readFloatLE(offset + 4)
      const z = data.readFloatLE(offset + 8)
      radius = Math.max(radius, Math.hypot(x, y - 2, z + 1))
    }
    expect(radius, '关节 ' + slot).toBeLessThan(4)
    offset += indices * 4
  }
  expect(offset).toBe(data.length)
})
