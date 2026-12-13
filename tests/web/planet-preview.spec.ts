import { expect, test } from '@playwright/test'
import { Group, Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { paddedFoot } from '../../src/cat-studio/pads'
import { pawSurface } from '../../src/planet-preview/pawSurface'
import { createRoamingCats, roamingGraph } from '../../src/planet-preview/roamingCats'
import type { Page } from '@playwright/test'
import type { PreviewManifest, PreviewMetrics } from '../../src/planet-preview/types'
import type { Account, Device, Pet } from '../../src/nav'

const url = '/?preview=planet'
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('pet-smart-app:account')) {
      localStorage.setItem('pet-smart-app:account', JSON.stringify({
        id: 'planet-preview-test', method: 'wechat', identifier: 'planettest',
      }))
    }
  })
})

const metrics = async (page: Page): Promise<PreviewMetrics> => JSON.parse(await page.getByTestId('planet-preview-metrics').textContent() || '{}')
async function open(page: Page, target = url) {
  await page.goto(target)
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 })
  await expect.poll(async () => (await metrics(page)).triangles).toBeGreaterThan(1000)
}

test('真实 GLB、球面朝向、猫咪射线点击和窄屏布局', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()) })
  await open(page)
  const initial = await metrics(page)
  expect(initial.radialErrorDeg).toBeLessThan(.0001)
  expect(initial.riverSeamErrorPU).toBe(0)
  expect(initial.loadedBytes).toBeGreaterThan(1_000_000)
  await page.getByRole('button', { name: '近景', exact: true }).click()
  // Freeze motion and use the live projection of the actual model, then tap the canvas.
  await page.getByRole('button', { name: '显示指标' }).click()
  await page.getByRole('button', { name: '减少动态', exact: true }).click()
  await expect.poll(async () => (await metrics(page)).reducedMotion).toBe(true)
  const point = (await metrics(page)).catScreen!
  await page.touchscreen.tap(point[0], point[1])
  await expect(page.locator('.planet-lab__message')).toContainText('喵')
  expect((await metrics(page)).clickCount).toBe(initial.clickCount + 1)
  for (const width of [320, 393, 430]) {
    await page.setViewportSize({ width, height: 852 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    expect(overflow).toBe(false)
    await expect(page.getByRole('button', { name: '和猫咪打招呼' })).toBeInViewport()
  }
  expect(errors).toEqual([])
})

test('拖动转球、取消手势不会误触点击，边缘对照可复位', async ({ page }) => {
  await open(page)
  const before = await metrics(page)
  const canvas = page.getByTestId('planet-preview-canvas')
  await page.mouse.move(160, 350)
  await page.mouse.down()
  await page.mouse.move(220, 375, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await metrics(page)).dragCount).toBe(before.dragCount + 1)
  expect((await metrics(page)).clickCount).toBe(before.clickCount)
  expect((await metrics(page)).rootQuaternion).not.toEqual(before.rootQuaternion)
  await page.mouse.move(160, 350)
  await page.mouse.down()
  await canvas.dispatchEvent('pointercancel', { pointerId: 1, clientX: 160, clientY: 350 })
  await page.mouse.up()
  expect((await metrics(page)).clickCount).toBe(before.clickCount)
  expect((await metrics(page)).pointerCount).toBe(0)
  await page.getByRole('button', { name: '边缘', exact: true }).click()
  await page.getByRole('button', { name: '显示指标' }).click()
  await page.getByRole('button', { name: '减少动态', exact: true }).click()
  await page.getByRole('button', { name: '复位星球' }).click()
  await expect.poll(async () => {
    const q = (await metrics(page)).rootQuaternion
    return q.reduce((sum, v, i) => sum + Math.abs(v - before.rootQuaternion[i]), 0)
  }).toBeLessThan(.001)
})

test('统一时钟、暂停、减少动态和画质切换', async ({ page }) => {
  await open(page)
  const before = (await metrics(page)).simulationTime
  await expect.poll(async () => (await metrics(page)).simulationTime).toBeGreaterThan(before)
  await page.getByRole('button', { name: '暂停动态' }).click()
  const paused = (await metrics(page)).simulationTime
  await page.waitForTimeout(650)
  expect((await metrics(page)).simulationTime).toBe(paused)
  await page.getByRole('button', { name: '继续动态' }).click()
  await expect.poll(async () => (await metrics(page)).simulationTime).toBeGreaterThan(paused)
  await page.getByRole('button', { name: '显示指标' }).click()
  const triangles = (await metrics(page)).triangles
  await page.getByRole('button', { name: '低画质', exact: true }).click()
  await expect.poll(async () => (await metrics(page)).triangles).toBeLessThan(triangles)
  await page.getByRole('button', { name: '减少动态', exact: true }).click()
  const reduced = (await metrics(page)).simulationTime
  await page.waitForTimeout(650)
  expect((await metrics(page)).simulationTime).toBe(reduced)
})

test('资源哈希错误可见且可以重试恢复', async ({ page }) => {
  await page.route('**/planet-preview/manifest.json', async route => {
    const response = await route.fetch()
    const manifest = await response.json()
    manifest.models[0].sha256 = '0'.repeat(64)
    await route.fulfill({ response, json: manifest })
  })
  await page.goto(url)
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'error')
  await expect(page.getByRole('alert')).toContainText('版本校验失败')
  await page.unroute('**/planet-preview/manifest.json')
  await page.getByRole('button', { name: '重新载入' }).click()
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready')
  await expect(page.locator('canvas')).toHaveCount(1)
})

test('WebGL 上下文恢复后继续渲染', async ({ page }) => {
  await open(page)
  await page.getByTestId('planet-preview-canvas').evaluate(canvas => {
    const gl = (canvas as HTMLCanvasElement).getContext('webgl2')!
    const extension = gl.getExtension('WEBGL_lose_context')!
    extension.loseContext()
    setTimeout(() => extension.restoreContext(), 800)
  })
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'context-lost')
  await expect.poll(async () => (await metrics(page)).contextRestoreCount).toBe(1)
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready')
  await expect.poll(async () => (await metrics(page)).triangles).toBeGreaterThan(1000)
})

test('退出卸载画布，再次进入不会叠加上下文', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await expect(page.getByTestId('planet-preview-canvas')).toHaveCount(0)
  await open(page)
  await expect(page.locator('canvas')).toHaveCount(1)
})

test('全星球猫咪可以逐步入窝、出窝、登架和返回空地', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, url + '&layout=world&focus=den-north')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const status = page.locator('.planet-lab__message')
  await button('演示入窝').click()
  await button('下一步').click()
  await expect(status).toContainText('钻进树洞')
  await button('下一步').click()
  await expect(status).toContainText('软垫上趴好')
  await button('演示出窝').click()
  await button('下一步').click()
  await expect(status).toContainText('钻出了树洞')
  await button('下一步').click()
  await expect(status).toContainText('回到了空地')
  await expect(button('再演示一次')).toBeVisible()

  await button('木质猫爬架').click()
  await expect(button('再演示一次')).toHaveCount(0)
  await button('演示攀爬').click()
  for (let i = 0; i < 6; i++) await button('下一步').click()
  await expect(status).toContainText('最上层')
  await button('演示下去').click()
  await button('下一步').click()
  await expect(status).toContainText('轻跳到下一层')
  for (let i = 0; i < 6; i++) await button('下一步').click()
  await expect(status).toContainText('回到了空地')
  await button('北极冰盖').click()
  await expect.poll(async () => (await metrics(page)).activity).toBeUndefined()
})

test('沿溪散步依次经过两座桥，切换镜头会结束散步', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, url + '&layout=world&focus=creek-walk')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const status = page.locator('.planet-lab__message')
  await button('开始散步').click()
  for (const text of ['北桥', '沿着河岸', '南桥', '回到了西岸']) {
    await button('下一步').click()
    await expect(status).toContainText(text)
  }

  await page.setViewportSize({ width: 320, height: 640 })
  await expect(button('沿溪散步')).toBeInViewport()
  await expect(button('再演示一次')).toBeVisible()
  await button('再演示一次').click()
  await button('北极冰盖').click()
  await expect(button('下一步')).toHaveCount(0)
})

test('海岸视角可在窄屏切换，入海口支持链接直达', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 640 })
  await open(page, url + '&layout=world&focus=coast')
  const status = page.locator('.planet-lab__message')
  await expect(status).toContainText('猫咪大陆东岸')
  for (const name of ['肉垫岛', '岩石岸线']) {
    const button = page.getByRole('button', { name, exact: true })
    await expect(button).toBeInViewport()
    await button.click()
    await expect(status).toContainText(name)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await open(page, url + '&layout=world&focus=mouth')
  await expect(status).toContainText('汇入浅海')
})

test('草丘与沙丘可直接进入，切回河岸仍可播放猫咪路线', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 640 })
  await open(page, url + '&layout=world&focus=meadow')
  const status = page.locator('.planet-lab__message')
  await expect(status).toContainText('草丘、花簇和石组')
  await page.getByRole('button', { name: '沙丘', exact: true }).click()
  await expect(status).toContainText('弯月沙丘')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: '沿溪散步', exact: true }).click()
  await page.getByRole('button', { name: '开始散步', exact: true }).click()
  await page.getByRole('button', { name: '下一步', exact: true }).click()
  await expect(status).toContainText('正在过北桥')
})

test('整球水面可独立冻结和恢复，环境暂停与减少动态会同步冻结', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  await open(page, url + '&layout=world&focus=coast')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect.poll(async () => (await metrics(page)).waterTime).toBeGreaterThan(.1)
  await page.setViewportSize({ width: 320, height: 640 })
  await button('环境').click()
  await expect(button('水面动态')).toBeInViewport()
  await button('水面动态').click()
  await expect(button('水面动态')).toHaveAttribute('aria-pressed', 'false')
  await page.waitForTimeout(550)
  const stopped = await metrics(page)
  await expect.poll(async () => (await metrics(page)).simulationTime).toBeGreaterThan(stopped.simulationTime)
  expect((await metrics(page)).waterTime).toBe(stopped.waterTime)
  await button('水面动态').click()
  await expect.poll(async () => (await metrics(page)).waterTime).toBeGreaterThan(stopped.waterTime)
  await button('低画质').click()
  await button('暂停动态').click()
  await expect.poll(async () => (await metrics(page)).paused).toBeTruthy()
  const paused = (await metrics(page)).waterTime
  await page.waitForTimeout(600)
  expect((await metrics(page)).waterTime).toBe(paused)
  await button('继续动态').click()
  await expect.poll(async () => (await metrics(page)).waterTime).toBeGreaterThan(paused)
  await button('减少动态').click()
  await expect.poll(async () => (await metrics(page)).reducedMotion).toBeTruthy()
  const reduced = (await metrics(page)).waterTime
  await page.waitForTimeout(600)
  expect((await metrics(page)).waterTime).toBe(reduced)
  expect(errors).toEqual([])
})

test('云层随统一时钟绕极轴漂移，暂停与减少动态时冻结', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await open(page, url + '&layout=world')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect.poll(async () => (await metrics(page)).cloudDriftDeg).toBeGreaterThan(.05)
  const running = await metrics(page)
  // The drift is a pure function of the shared clock: 0.6° per simulated second.
  expect(running.cloudDriftDeg).toBeCloseTo(running.simulationTime * .6, 2)
  await page.setViewportSize({ width: 320, height: 640 })
  await button('环境').click()
  await button('暂停动态').click()
  await expect.poll(async () => (await metrics(page)).paused).toBeTruthy()
  const paused = (await metrics(page)).cloudDriftDeg
  await page.waitForTimeout(600)
  expect((await metrics(page)).cloudDriftDeg).toBe(paused)
  await button('继续动态').click()
  await expect.poll(async () => (await metrics(page)).cloudDriftDeg).toBeGreaterThan(paused)
  await button('减少动态').click()
  const reduced = (await metrics(page)).cloudDriftDeg
  await page.waitForTimeout(600)
  expect((await metrics(page)).cloudDriftDeg).toBe(reduced)
})

test('猫咪行程从星球入口和直达链接自动播放，并可暂停和继续', async ({ page }) => {
  await open(page, url + '&layout=world')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('猫咪行程').click()
  await expect(button('暂停行程')).toBeVisible()
  const start = (await metrics(page)).activityPosition
  expect(start).toHaveLength(3)
  await expect.poll(async () => (await metrics(page)).activityPosition).not.toEqual(start)
  await button('暂停行程').click()
  await expect(button('继续行程')).toBeVisible()
  const paused = (await metrics(page)).activityPosition
  await expect.poll(async () => (await metrics(page)).activity?.phase).toBe('paused')
  expect((await metrics(page)).activityPosition).toEqual(paused)
  await button('继续行程').click()
  await expect(page.locator('.planet-lab__message')).not.toContainText('已暂停')
  await expect.poll(async () => (await metrics(page)).activityPosition).not.toEqual(paused)

  await open(page, url + '&layout=world&focus=cat-routine')
  await expect(button('暂停行程')).toBeVisible()
  expect((await metrics(page)).activityPosition).toHaveLength(3)
})

test('拖动镜头打断跳跃时，小猫先落稳，再从落脚点继续', async ({ page }) => {
  let landing: number[] = []
  await page.route('**/planet-preview/world.json', async route => {
    const response = await route.fetch()
    const manifest: PreviewManifest = await response.json()
    const jump = manifest.catActivities!.find(activity => activity.kind === 'routine')!.steps.find(step => step.kind === 'jump')!
    jump.duration = 1.8
    landing = jump.points.at(-1)!
    await route.fulfill({ response, json: manifest })
  })
  await open(page, url + '&layout=world&focus=cat-routine')
  const status = page.locator('.planet-lab__message')
  await expect(status).toContainText('轻跳到上一层')
  const canvas = (await page.getByTestId('planet-preview-canvas').boundingBox())!
  await page.mouse.move(canvas.x + canvas.width * .5, canvas.y + canvas.height * .4)
  await page.mouse.down()
  await page.mouse.move(canvas.x + canvas.width * .7, canvas.y + canvas.height * .4, { steps: 4 })
  await page.mouse.up()
  await expect(status).toContainText('小猫落稳了')
  const stopped = (await metrics(page)).activityPosition!
  expect(Math.hypot(...stopped.map((axis, index) => axis - landing[index]))).toBeLessThan(.003)
  await page.getByRole('button', { name: '继续行程', exact: true }).click()
  await expect.poll(async () => (await metrics(page)).activity?.phase).toBe('playing')
  await expect.poll(async () => (await metrics(page)).activityPosition).not.toEqual(stopped)
})

test('窄屏逐站查看时，切换视角再返回会保留行程进度', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 640 })
  await open(page, url + '&layout=world&focus=cat-routine')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('猫咪行程')).toBeInViewport()
  await expect(button('下一步')).toBeInViewport()
  expect((await metrics(page)).activityPosition).toHaveLength(3)
  const status = page.locator('.planet-lab__message')
  await button('下一步').click()
  await expect(status).toContainText('爬架顶层')
  const atPerch = (await metrics(page)).activityPosition
  await button('展开其他视角').click()
  await button('北极冰盖').click()
  await expect.poll(async () => (await metrics(page)).activityPosition).toBeUndefined()
  await button('继续猫咪行程').click()
  expect((await metrics(page)).activityPosition).toEqual(atPerch)
  for (const checkpoint of ['逐层下架', '木桥走到西岸', '软垫上趴好']) {
    await button('下一步').click()
    await expect(status).toContainText(checkpoint)
  }
  await expect(button('重播行程')).toBeVisible()
})

const planetOwner: Account = { id: 'phone:13800138007', method: 'phone', identifier: '13800138007' }
const planetPets: Pet[] = ['奶盖', '栗子'].map((name, index) => ({
  id: 'planet-pet-' + index, name, birthday: '', gender: 'male', breed: '家猫', media: null,
  model: { color: '#b8794e', scale: 1, pattern: 'solid' },
}))
const planetDevices: Device[] = ['饮水舱 A', '饮水舱 B'].map((name, index) => ({
  id: 'planet-water-' + index, name, kind: 'water', productId: 'smart-water', online: false,
  sn: 'PLANET0' + index, mac: 'A4:C1:38:2B:71:0' + index, wifiSsid: null,
  source: 'scan', status: index ? 'pending' : 'unbound', boundAt: 0,
}))

async function seedPlanetPartners(page: Page, bindings = {}, pets = planetPets) {
  await page.addInitScript(({ owner, pets, devices, bindings }) => {
    if (localStorage.getItem('planet-partners-fixture')) return
    localStorage.setItem('planet-partners-fixture', '1')
    localStorage.setItem('pet-smart-app:account', JSON.stringify(owner))
    const scope = encodeURIComponent(owner.id)
    localStorage.setItem('pet-smart-app:pets:' + scope, JSON.stringify(pets))
    localStorage.setItem('pet-smart-app:devices-v3:' + scope, JSON.stringify(devices))
    localStorage.setItem('silifield:planet-partners:' + scope, JSON.stringify(bindings))
  }, { owner: planetOwner, pets, devices: planetDevices, bindings })
}

test('点击行程猫与饮水舱命中正确档案和设备，返回保留行程位置', async ({ page }) => {
  await seedPlanetPartners(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 640 })
  await open(page, url + '&layout=world&focus=cat-routine')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const original = (await metrics(page)).activityPosition
  const tapCat = async () => {
    await expect.poll(async () => (await metrics(page)).routineCatScreen).toHaveLength(2)
    const [x, y] = (await metrics(page)).routineCatScreen!
    await page.touchscreen.tap(x, y)
  }
  await tapCat()
  await expect(page.getByRole('heading', { name: '选择行程猫' })).toBeVisible()
  await page.getByRole('button', { name: /^栗子/ }).click()
  await expect(page.getByRole('heading', { name: '栗子' })).toBeVisible()
  await button('返回').click()
  await expect(button('下一步')).toBeVisible()
  expect((await metrics(page)).activityPosition).toEqual(original)
  await tapCat()
  await expect(page.getByRole('heading', { name: '栗子' })).toBeVisible()
  await button('返回').click()
  await expect(button('下一步')).toBeVisible()

  await button('伙伴').click()
  await expect(page.getByRole('heading', { name: '星球伙伴' })).toBeVisible()
  await button('找到饮水舱').click()
  await expect.poll(async () => {
    const point = (await metrics(page)).waterStationScreen
    return point ? Math.abs(point[0] - 160) : Infinity
  }).toBeLessThan(30)
  const [x, y] = (await metrics(page)).waterStationScreen!
  await page.touchscreen.tap(x, y)
  await expect(page.getByRole('heading', { name: '选择饮水舱设备' })).toBeVisible()
  await page.getByRole('button', { name: /饮水舱 B.*PLANET01/ }).click()
  await expect(page.getByRole('heading', { name: '饮水舱 B' })).toBeVisible()
  await expect(page.getByText('该设备尚未配网')).toBeVisible()
  await button('返回').click()
  await expect(button('下一步')).toBeVisible()
  expect((await metrics(page)).activityPosition).toEqual(original)
})

test('失效的行程猫关联需要重新选择，其他账号看不到原有伙伴', async ({ page }) => {
  await seedPlanetPartners(page, { petId: 'removed-pet' }, [planetPets[0]])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, url + '&layout=world&focus=cat-routine')
  const [x, y] = (await metrics(page)).routineCatScreen!
  await page.touchscreen.tap(x, y)
  await expect(page.getByRole('heading', { name: '选择行程猫' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^奶盖/ })).toBeVisible()
  await page.evaluate(() => {
    localStorage.setItem('pet-smart-app:account', JSON.stringify({ id: 'other-planet-owner', method: 'phone', identifier: '13800138009' }))
  })
  await open(page, url + '&layout=world&focus=partners')
  await expect(page.getByText('还没有宠物档案。')).toBeVisible()
  await expect(page.getByRole('button', { name: /^奶盖|^栗子|^饮水舱 B/ })).toHaveCount(0)
})

test('一只行程猫和三只不同品种的NPC猫在大陆上活动', async ({ page }) => {
  const target = url + '&layout=world'
  const response = await page.request.get('/planet-preview/world.json')
  const manifest: PreviewManifest = await response.json()
  const graph = roamingGraph(manifest.roamingCats!)
  await open(page, target)
  const initial = (await metrics(page)).roamingCatPositions!
  expect(initial).toHaveLength(3)
  expect((await metrics(page)).sceneCatBreeds).toEqual(['tabby', 'siamese', 'shorthair', 'cow'])
  await expect.poll(async () => (await metrics(page)).roamingCatPositions).not.toEqual(initial)
  // A rounded turn can leave the centreline temporarily. Each cat must
  // independently reach another authored path sample after it starts moving.
  const samples = graph.flatMap(node => node.flatMap(link => link.points))
  const reached = new Set<number>()
  await expect.poll(async () => {
    const moved = (await metrics(page)).roamingCatPositions!
    moved.forEach((position, index) => {
      if (Math.hypot(...initial[index].map((axis, i) => axis - position[i])) < .012) return
      if (samples.some(sample => Math.hypot(...sample.map((axis, i) => axis - position[i])) < .012)) reached.add(index)
    })
    return reached.size
  }, { timeout: 12000, intervals: [100, 200, 300] }).toBe(3)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(async () => (await metrics(page)).reducedMotion).toBe(true)
  const frozen = (await metrics(page)).roamingCatPositions
  await page.waitForTimeout(600)
  expect((await metrics(page)).roamingCatPositions).toEqual(frozen)
  await open(page, target)
  expect((await metrics(page)).roamingCatPositions).not.toEqual(frozen)
})

test('共享巡游网络跨大陆分区，连续换路线时三只猫保持安全距离', async ({ request }) => {
  const manifest: PreviewManifest = await (await request.get('/planet-preview/world.json')).json()
  const config = manifest.roamingCats!
  const graph = roamingGraph(config)
  expect(graph.length).toBeGreaterThan(125)
  const regions = new Map<number, number>()
  for (let node = 0; node < graph.length; node++) {
    if (regions.has(node)) continue
    const queue = [node]
    regions.set(node, node)
    for (const id of queue) {
      for (const edge of graph[id]) {
        if (regions.has(edge.to)) continue
        regions.set(edge.to, node)
        queue.push(edge.to)
      }
    }
  }
  expect(new Set(config.starts.map(group => regions.get(group[0]))).size).toBe(3)

  let closest = Infinity
  // The last four seeds cover staggered arrivals while a playmate pounces.
  for (const run of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 185, 364, 708, 816]) {
    let seed = run
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
    const scenario = { ...config, starts: [config.starts[run % config.starts.length]] }
    const cats = createRoamingCats(new Group(), scenario, random)
    cats.update(0)
    let previous = cats.positions()
    const traveled = [0, 0, 0]
    let games = 0, farthest = 0
    for (let frame = 1; frame <= 3600; frame++) {
      const wasPlaying = cats.playing()
      cats.update(frame / 10)
      if (!wasPlaying && cats.playing()) games++
      const positions = cats.positions()
      for (let i = 0; i < positions.length; i++) {
        const p = positions[i]
        traveled[i] += Math.hypot(...p.map((axis, j) => axis - previous[i][j]))
        for (let j = i + 1; j < positions.length; j++) {
          const distance = Math.hypot(...p.map((axis, k) => axis - positions[j][k]))
          closest = Math.min(closest, distance)
          farthest = Math.max(farthest, distance)
        }
      }
      previous = positions
    }
    expect(games).toBeGreaterThanOrEqual(3)
    expect(farthest).toBeLessThan(.9)
    expect(Math.min(...traveled)).toBeGreaterThan(8)
  }
  expect(closest).toBeGreaterThan(.24)
})

test('伙伴独立起停和迈步，转向时脚下持续移动', async ({ request }) => {
  const manifest: PreviewManifest = await (await request.get('/planet-preview/world.json')).json()
  const config = manifest.roamingCats!
  let seed = 41
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  for (const starts of config.starts) {
    const group = createRoamingCats(new Group(), { ...config, starts: [starts] }, random)
    group.update(0)
    const previous = group.roots.map(root => root.clone())
    const phases = group.cats.map(cat => cat.contact.phase)
    const startsAt = group.cats.map(() => -1)
    let mixed = 0, differentCadence = 0, turns = 0, pivots = 0
    for (let frame = 1; frame <= 2700; frame++) {
      group.update(frame / 30)
      const walking = group.cats.filter(cat => cat.contact.walking).length
      if (walking > 0 && walking < 3) mixed++
      const increments: number[] = []
      group.cats.forEach(({ root, contact }, i) => {
        const angle = root.quaternion.angleTo(previous[i].quaternion)
        if (contact.walking) {
          if (startsAt[i] < 0) startsAt[i] = frame
          const delta = contact.phase - phases[i]
          if (delta > 0 && delta < .6) increments.push(delta)
        }
        if (!group.playing() && angle > .05) {
          turns++
          if (root.position.distanceTo(previous[i].position) < .0001) pivots++
        }
        phases[i] = contact.phase
        previous[i].position.copy(root.position)
        previous[i].quaternion.copy(root.quaternion)
      })
      if (increments.length > 1 && Math.max(...increments) - Math.min(...increments) > .018) differentCadence++
    }
    expect(new Set(startsAt).size).toBe(3)
    expect(Math.min(...startsAt)).toBeGreaterThan(0)
    expect(mixed).toBeGreaterThan(300)
    expect(differentCadence).toBeGreaterThan(500)
    expect(turns).toBeGreaterThan(100)
    expect(pivots).toBe(0)
  }
})

test('轻触河面后显示法阵金字，片刻后自动消退', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, url + '&layout=world&focus=mouth')
  const label = page.getByTestId('river-ward')
  await expect(label).toBeHidden()
  const box = (await page.locator('.planet-lab__canvas canvas').first().boundingBox())!
  await page.touchscreen.tap(box.x + box.width * .5, box.y + box.height * .5)
  await expect(label).toBeVisible({ timeout: 1400 })
  await expect(label).toHaveText('法阵保护中，防止饮用户外水')
  await expect(label).toBeHidden({ timeout: 4000 })
})

test('巡游猫的粉色肉垫跟随脚掌落在沙地，探水后退回岸上', async ({ request }) => {
  const manifest: PreviewManifest = await (await request.get('/planet-preview/world.json')).json()
  const planet = new Group()
  const load = async (asset: string) => {
    const bytes = await (await request.get('/planet-preview/' + asset)).body()
    return (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene
  }
  for (const spec of manifest.models.filter(s => s.role === 'water' || s.role === 'ground')) {
    const scene = await load(spec.url)
    if (spec.placement) {
      scene.position.fromArray(spec.placement.position)
      scene.quaternion.fromArray(spec.placement.quaternion)
      scene.scale.setScalar(spec.placement.scale)
    }
    scene.traverse(part => {
      if (part instanceof Mesh && ['creek_flow', 'estuary_flow'].includes(part.material.name)) {
        part.userData.pickKind = 'water'
      }
    })
    planet.add(scene)
  }
  const surface = pawSurface(planet)
  const config = manifest.roamingCats!
  let seed = 133
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  const cats = createRoamingCats(await load(manifest.demoCat!.url), { ...config, starts: [config.starts[1]] }, random)
  cats.setWaterProbe(p => {
    const hit = new Vector3()
    return surface(p, true, .181, hit) ? hit : undefined
  })
  for (const cat of cats.cats) {
    planet.add(cat.root)
    for (const paw of cat.contact.paws) {
      const original = paw!.geometry
      const geometry = paddedFoot(original)
      const { color } = geometry.attributes
      expect(geometry.userData.padIndex).toBeGreaterThanOrEqual(original.attributes.position.count)
      expect(color.getX(geometry.userData.padIndex)).toBeGreaterThan(color.getY(geometry.userData.padIndex))
      paw!.geometry = geometry
    }
  }
  let onSand = false, touched = false, withdrew = false
  const toe = new Vector3(), hit = new Vector3()
  for (let frame = 0; frame < 600 && !withdrew; frame++) {
    cats.update(frame / 10)
    let wet = false
    for (const cat of cats.cats) {
      for (const paw of cat.contact.paws) {
        paw!.getVertexPosition(paw!.geometry.userData.toeIndex, toe)
        paw!.localToWorld(toe)
        if (surface(toe, true, .024, hit)) wet = true
        if (cat.contact.walking && surface(toe, false, .037, hit)) onSand = true
      }
    }
    if (wet) touched = true
    else if (touched) withdrew = true
  }
  expect({ onSand, touched, withdrew }).toEqual({ onSand: true, touched: true, withdrew: true })
})
