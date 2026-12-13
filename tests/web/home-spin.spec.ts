import { expect, test } from '@playwright/test'
import { createHomeSpin, homeDragAngle } from '../../src/planet-preview/homeSpin'

test('首页拖动角度降低三成，惯性缓停且不随事件频率变化', () => {
  expect(homeDragAngle / (Math.PI * .70)).toBeCloseTo(.7, 10)
  const coast = (hz: number) => {
    const spin = createHomeSpin()
    spin.reset(0)
    for (let i = 1; i <= hz; i++) spin.sample(.3 / hz, 0, i * 1000 / hz)
    spin.release(1000, 1)
    let angle = 0
    const rotate = (dx: number) => { angle += dx }
    for (let i = 0; i < hz; i++) spin.advance(1 / hz, rotate)
    expect(spin.active()).toBe(true)
    expect(angle).toBeCloseTo(.3 * .65 * .30 * (1 - Math.exp(-1 / .30)), 6)
    for (let i = 0; i < hz; i++) spin.advance(1 / hz, rotate)
    expect(spin.active()).toBe(false)
    return angle
  }
  expect(coast(30)).toBeCloseTo(coast(120), 4)
})

test('首页快速甩动限制滑行，放大后同步减速，停指或重新触摸可刹停', () => {
  for (const zoom of [1, 8, 24]) {
    const spin = createHomeSpin()
    spin.reset(0)
    spin.sample(.4, -.3, 20)
    spin.release(20, zoom)
    let travel = 0
    for (let i = 0; i < 90; i++) spin.advance(1 / 30, (x, y) => { travel += Math.hypot(x, y) })
    expect(travel).toBeGreaterThan(.12 / zoom)
    expect(travel).toBeLessThan(.14 / zoom)
    expect(spin.active()).toBe(false)
  }
  const spin = createHomeSpin()
  spin.sample(.2, 0, 25)
  spin.release(160, 1)
  expect(spin.active()).toBe(false)
  spin.reset(200)
  spin.sample(0, .2, 220)
  spin.release(225, 1)
  expect(spin.active()).toBe(true)
  spin.reset(230)
  spin.advance(.05, () => { throw Error('再次触摸后不应继续转动') })
})

test('惯性结束和按下打断均只提交一次最终视角', () => {
  let saves = 0
  const spin = createHomeSpin(() => { saves++ })
  spin.reset(0)
  spin.sample(.1, 0, 30)
  spin.release(30, 1)
  for (let i = 0; i < 90; i++) spin.advance(1 / 30, () => {})
  expect(saves).toBe(1)
  spin.reset(4000)
  spin.sample(-.1, 0, 4030)
  spin.release(4030, 1)
  spin.advance(.05, () => {})
  spin.reset(4100)
  spin.reset(4150)
  expect(saves).toBe(2)
})
