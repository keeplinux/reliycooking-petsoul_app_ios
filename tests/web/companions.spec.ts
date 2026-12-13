import { expect, test } from '@playwright/test'
import { Group, Vector3 } from 'three'
import { createRoamingCats } from '../../src/planet-preview/roamingCats'
import type { PreviewManifest } from '../../src/planet-preview/types'
import { decodeFur } from '../../src/cat-studio/fur'

test('第二只猫保留独立毛色和修毛，设置能逐只定位并管理猫和设备', async ({ page }) => {
  test.setTimeout(115000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    if (localStorage.getItem('pet-smart-app:account')) return
    localStorage.setItem('pet-smart-app:account', JSON.stringify({ id: 'multi', identifier: '13800138000', method: 'phone' }))
    const shape = { body: '圆润', breed: '英短蓝白', blueVersion: 1, values: {} }
    const coat = { shape, asset: 'bluewhite-v1', vertices: '' }
    localStorage.setItem('pet-smart-app:pets:multi', JSON.stringify([
      { id: 'first', name: '团子', gender: 'male', birthday: '', breed: shape.breed, coat },
    ]))
    localStorage.setItem('pet-smart-app:devices-v3:multi', JSON.stringify([
      { id: 'water', productId: 'smart-water', kind: 'water', name: '饮水舱', sn: 'A', status: 'bound' },
      { id: 'food', productId: 'smart-feeder', kind: 'feeder', name: '投食机', sn: 'B', status: 'bound' },
      { id: 'second', productId: 'smart-water', kind: 'water', name: '饮水舱', sn: 'C', status: 'bound' },
    ]))
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const metrics = async () => JSON.parse(await page.getByTestId('planet-preview-metrics').textContent() ?? '{}')
  const records = () => page.evaluate(() => JSON.parse(localStorage.getItem('pet-smart-app:pets:multi')!))
  await expect.poll(async () => (await metrics()).residentCount).toBe(4)
  await button('母舰').click()
  await button('添加猫咪').click()
  await button('橘猫').click()
  await button('开始捏脸').click()
  await button('毛发').click()
  await button('长毛猫').click()
  await button('毛长笔').click()
  await page.getByRole('slider', { name: '目标毛长' }).press('Home')
  const canvas = page.getByTestId('cat-studio-stage').locator('canvas')
  const stroke = async () => {
    const box = (await canvas.boundingBox())!
    await page.touchscreen.tap(box.x + box.width * .54, box.y + box.height * .55)
    await expect(button('撤销修毛')).toBeEnabled()
  }
  await stroke()
  await button('撤销修毛').click()
  await expect(button('撤销修毛')).toBeDisabled()
  await stroke()
  await button('密度笔').click()
  await page.getByRole('slider', { name: '目标密度' }).press('End')
  await page.waitForTimeout(360)
  await stroke()
  await button('进入毛色工坊').click()
  const box = (await canvas.boundingBox())!
  await page.touchscreen.tap(box.x + box.width * .53, box.y + box.height * .55)
  await expect(button('撤销上一笔')).toBeEnabled()
  await page.getByPlaceholder('比如：咪咪').fill('芝麻')
  await button('确定').click()
  await button('在星球找到它').click()
  const [first, second] = await records()
  expect(first.coat.vertices).toBe('')
  expect(first.coat.fur).toBeUndefined()
  expect(second.coat.shape.values.毛发长度).toBe(85)
  expect(second.coat.vertices.length).toBeGreaterThan(0)
  const edits = [...decodeFur(second.coat, 'bluewhite-v1').values()]
  expect(edits.some(n => (n >> 8) === 0)).toBeTruthy()
  expect(edits.some(n => (n & 255) === 100)).toBeTruthy()
  await expect.poll(async () => (await metrics()).residentCount).toBe(5)
  await expect.poll(async () => (await metrics()).located?.id).toBe(second.id)
  await page.reload()
  await expect.poll(async () => (await metrics()).residentCount).toBe(5)
  for (const [name, id] of [['团子', 'first'], ['芝麻', second.id], ['饮水舱 A', 'water'], ['投食机 B', 'food'], ['饮水舱 C', 'second']]) {
    await button('母舰').click()
    await button('在星球找到' + name).click()
    await expect(page.getByTestId('planet-located')).toContainText(name.split(' ')[0])
    await expect.poll(async () => (await metrics()).located?.id).toBe(id)
    const [x,y] = (await metrics()).locatedScreen
    const viewport = page.viewportSize()!
    expect(Math.abs(x - viewport.width / 2)).toBeLessThan(40)
    expect(Math.abs(y - viewport.height / 2)).toBeLessThan(115)
    if (id === second.id || id === 'food') {
      await page.touchscreen.tap(x,y)
      if (id === second.id) {
        await expect(button('橘猫')).toHaveAttribute('aria-pressed', 'true')
        await button('开始捏脸').click()
        await button('毛发').click()
        await expect(page.getByRole('slider', { name: '毛发长度' })).toHaveValue('85')
        await button('返回').click()
        await button('返回').click()
        await expect(page.getByRole('heading', { name: '芝麻' })).toBeVisible()
      } else {
        await expect(page.getByRole('heading', { name: '投食机' })).toBeVisible()
      }
      await button('返回').click()
    } else await button('结束定位').click()
  }
  expect((await records())[1]).toEqual(second)
  await button('母舰').click()
  await button('删除猫咪 芝麻').click()
  await button('确认删除').click()
  await expect(button('在星球找到芝麻')).toHaveCount(0)
  await button('返回').click()
  await expect.poll(async () => (await metrics()).residentCount).toBe(4)
  expect(await records()).toEqual([first])
  expect(errors).toEqual([])
})

test('新增两只巡游猫与多台设备分开占位，移动时保留饮水舱行程', async ({ request }) => {
  const manifest: PreviewManifest = await (await request.get('/planet-preview/world.json')).json()
  const config = manifest.roamingCats!
  const station = new Vector3().fromArray(manifest.waterStation!.position)
  const route = manifest.waterStationCat!.steps.flatMap(step => step.points)
  const sample = new Vector3()
  for (const starts of config.starts) {
    let seed = 70
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const group = createRoamingCats(new Group(), { ...config, starts: [starts] }, random)
    group.update(0)
    const pets = [new Group(), new Group()]
    const units = [new Group(), new Group()]
    group.setResidents(pets, units, route, station)
    expect(group.cats).toHaveLength(5)
    const initial = pets.map(pet => pet.position.clone())
    const moved = [0, 0]
    let gap = Infinity
    for (let i = 1; i <= 600; i++) {
      group.update(i / 10)
      pets.forEach((pet, index) => {
        moved[index] = Math.max(moved[index], pet.position.distanceTo(initial[index]))
        for (const other of [...group.roots, ...pets, ...units]) {
          if (other !== pet) gap = Math.min(gap, pet.position.distanceTo(other.position))
        }
        for (const point of route) gap = Math.min(gap, pet.position.distanceTo(sample.fromArray(point)))
      })
    }
    expect(gap).toBeGreaterThan(.23)
    expect(Math.min(...moved)).toBeGreaterThan(.04)
  }
})
