import { verifyModelRecovery } from './restoreModel'
import { expect, test } from '@playwright/test'
import { buildDevice, mergeDevice } from '../../src/provisioning'
import type { DeviceInput } from '../../src/nav'
import { HOME_OPENING_ROTATION, STATION_HOME_VIEW_KEY } from '../../src/planet-preview/homeView'

test('共享页面导航、商城、模拟配网与登录持久化', async ({ page, baseURL }, testInfo) => {
  const origin = baseURL!
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const errors: string[] = []
  let worldRequests = 0
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/planet-preview/world.json') worldRequests++
  })
  // Bundled fonts and assets must work without any external network.
  await page.route('**/*', (route) => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort())
  await page.goto('/')
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeEnabled()
  await expect(page.locator('input').first()).toHaveValue('13800138000')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('button', { name: '母舰' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '硅宠场域', exact: true })).toHaveCSS('font-family', /^"?Huiwen Mincho"?,/)
  await expect(page.getByRole('button', { name: '母舰', exact: true })).toHaveCSS('font-family', /^"?Huiwen Mincho"?,/)
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready')
  const readScene = () => page.getByTestId('planet-preview-metrics').textContent().then(value => JSON.parse(value || '{}'))
  const { width, height } = page.viewportSize()!
  const { waterStationScreen: station, waterStationCatScreen: cat, rootQuaternion } = await readScene()
  expect(station[0] / width).toBeCloseTo(.53046, 2)
  expect(station[1] / height).toBeCloseTo(.41176, 2)
  expect(rootQuaternion).toEqual(HOME_OPENING_ROTATION)
  expect(Math.hypot(cat[0] - station[0], cat[1] - station[1])).toBeLessThan(width * .45)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(async () => (await readScene()).waterStationCatScreen).not.toEqual(cat)
  await page.screenshot({ path: testInfo.outputPath('01-home.png') })
  const homeCanvas = page.getByTestId('planet-preview-canvas')
  const originalCanvas = await homeCanvas.elementHandle()
  const worldRequestsBefore = worldRequests
  await page.getByRole('button', { name: '母舰' }).click()
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible()
  await expect(homeCanvas).toBeHidden()
  await expect.poll(async () => (await readScene()).hidden).toBe(true)
  const parkedScene = await readScene()
  await page.screenshot({ path: testInfo.outputPath('02-settings.png') })
  expect((await readScene()).simulationTime).toBe(parkedScene.simulationTime)
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await expect(homeCanvas).toBeVisible()
  expect(await homeCanvas.evaluate((canvas, oldCanvas) => canvas === oldCanvas, originalCanvas)).toBe(true)
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready')
  expect((await readScene()).rootQuaternion).toEqual(parkedScene.rootQuaternion)
  await expect.poll(async () => (await readScene()).simulationTime).toBeGreaterThan(parkedScene.simulationTime)
  expect(worldRequests).toBe(worldRequestsBefore)
  await expect(page.getByText('星球正在醒来', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '探针', exact: true }).click()
  await expect(page.getByRole('heading', { name: '宠物饮水舱', exact: true })).toBeVisible()
  await expect(page.getByTestId('water-station-preview')).toHaveAttribute('data-state', 'ready')
  await expect(page.getByRole('heading', { name: '猫咪数字孪生' })).toBeVisible()
  const model = page.getByRole('button', { name: '饮水舱模型，轻点回正' })
  const canvas = page.getByTestId('water-station-preview').locator('canvas')
  await verifyModelRecovery(canvas)
  const front = await canvas.screenshot()
  await page.screenshot({ path: testInfo.outputPath('03-mall.png') })
  const { x, y, width: modelWidth, height: modelHeight } = (await model.boundingBox())!
  const center = { x: x + modelWidth / 2, y: y + modelHeight / 2 }
  const dragModel = async (dx: number, dy: number) => {
    await page.mouse.move(center.x, center.y)
    await page.mouse.down()
    await page.mouse.move(center.x + dx, center.y + dy, { steps: 4 })
    await page.mouse.up()
    return canvas.screenshot()
  }
  const side = await dragModel(45, 0)
  expect(side.equals(front)).toBe(false)
  const tilted = await dragModel(0, 45)
  expect(tilted.equals(side)).toBe(false)
  await page.touchscreen.tap(center.x, center.y)
  await expect.poll(async () => (await canvas.screenshot()).equals(front)).toBe(true)
  await page.getByRole('combobox', { name: '宠物投食机型号与配色' }).selectOption('1')
  await expect(page.getByRole('heading', { name: '智能猫窝' })).toBeVisible()
  await page.getByRole('button', { name: '查看宠物投食机购买渠道' }).click()
  await expect(page.getByRole('link', { name: '淘宝 购买' })).toBeVisible()
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await expect(homeCanvas).toBeVisible()
  expect(await homeCanvas.evaluate((canvas, oldCanvas) => canvas === oldCanvas, originalCanvas)).toBe(true)
  await page.getByRole('button', { name: '扫码', exact: true }).click()
  await expect(page.getByRole('heading', { name: '扫码配网', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '扫描产品机身二维码' }).click()
  await expect(page.getByRole('alert')).toContainText('请在手机 App 中打开相机扫码')
  await page.reload()
  await expect(page.getByRole('button', { name: '母舰' })).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pet-smart-app:account') ?? 'null')?.identifier)).toBe('13800138000')
  expect(errors).toEqual([])
})

test('登录前直达链接不加载星球，登录后首页使用整球并预置一台饮水机', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const planetLink = baseURL + '/?preview=planet&layout=world&focus=partners'
  const assetRequests: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/planet-preview/')) assetRequests.push(request.url())
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await expect(button('登录')).toBeVisible()
  await expect(page.getByTestId('planet-preview-canvas')).toHaveCount(0)
  await page.goto(planetLink)
  await expect(page.getByLabel('手机号', { exact: true })).toHaveValue('13800138000')
  await expect(page.getByTestId('planet-preview-canvas')).toHaveCount(0)
  expect(assetRequests).toEqual([])

  await button('登录').click()
  await expect(page.getByRole('heading', { name: '硅宠场域' })).toBeVisible()
  await expect(button('母舰')).toBeVisible()
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 })
  expect(assetRequests.some(url => url.endsWith('/world.json'))).toBe(true)
  expect(assetRequests.some(url => /\/silipet_water_station-[\da-f]+\.glb$/.test(url))).toBe(true)
  await expect(page.getByRole('region', { name: '全星球布局' })).toHaveCount(0)
  await expect(button('复位星球')).toHaveCount(0)
  const nav = (await page.getByRole('navigation', { name: '主导航' }).boundingBox())!
  expect((await button('探针').boundingBox())!.width).toBeCloseTo(nav.width / 2, 0)
  expect((await button('母舰').boundingBox())!.x).toBeCloseTo(nav.x + nav.width / 2, 0)

  const deviceCount = await page.evaluate(() => {
    const account = JSON.parse(localStorage.getItem('pet-smart-app:account')!)
    const devices = JSON.parse(localStorage.getItem('pet-smart-app:devices-v3:' + encodeURIComponent(account.id))!)
    return devices.filter((device: DeviceInput) => device.productId === 'smart-water' && device.status === 'unbound').length
  })
  expect(deviceCount).toBe(1)
  const metrics = async () => JSON.parse(await page.getByTestId('planet-preview-metrics').textContent() || '{}')
  await expect.poll(async () => (await metrics()).waterStationScreen).toHaveLength(2)
  const [x, y] = (await metrics()).waterStationScreen
  await page.touchscreen.tap(x, y)
  await expect(page.getByText('该设备尚未绑定')).toBeVisible()
  await button('返回').click()
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready')
  const canvas = (await page.getByTestId('planet-preview-canvas').boundingBox())!
  const start = await metrics()
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
  await page.mouse.down()
  await page.mouse.move(canvas.x + canvas.width * .63, canvas.y + canvas.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await metrics()).rootQuaternion).not.toEqual(start.rootQuaternion)
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), STATION_HOME_VIEW_KEY)).not.toBeNull()
  const rotated = (await metrics()).rootQuaternion as number[]
  const dot = Math.abs(rotated.reduce((sum, n, index) => sum + n * start.rootQuaternion[index], 0))
  const angle = 2 * Math.acos(Math.min(1, dot))
  const oldAngle = Math.PI * .70 * canvas.width * .13 / canvas.height
  // WebKit may round the endpoints of the drag to whole CSS pixels.
  expect(Math.abs(angle - oldAngle * .70)).toBeLessThan(Math.PI * .49 / canvas.height)
  await page.goto('/')
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready')
  const restored = (await metrics()).rootQuaternion as number[]
  expect(Math.abs(restored.reduce((dot, n, index) => dot + n * rotated[index], 0))).toBeCloseTo(1, 5)
  const beforeZoom = (await metrics()).waterStationScreen
  await page.getByTestId('planet-preview-canvas').evaluate(element => {
    element.dispatchEvent(new WheelEvent('wheel', { deltaY: 360, cancelable: true }))
  })
  await expect.poll(async () => (await metrics()).waterStationScreen).not.toEqual(beforeZoom)
  await page.touchscreen.tap(300, 420)
  await page.touchscreen.tap(300, 420)
  await expect.poll(async () => {
    const rotation = (await metrics()).rootQuaternion as number[]
    return Math.abs(rotation.reduce((dot, n, index) => dot + n * start.rootQuaternion[index], 0))
  }).toBeCloseTo(1, 5)
  await expect.poll(async () => (await metrics()).waterStationScreen[1]).toBeCloseTo(y, 3)
  await button('母舰').click()
  await button('退出登录').click()
  await expect(page.getByTestId('planet-preview-canvas')).toHaveCount(0)
  await page.reload()
  await expect(button('登录')).toBeVisible()
  await expect(page.getByTestId('planet-preview-canvas')).toHaveCount(0)
})

test('首页双指以屏幕中心放大至 24 倍，拖动绕球心，双击复位', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByLabel('手机号', { exact: true })).toHaveValue('13800138000')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready')
  const canvas = page.getByTestId('planet-preview-canvas')
  const bounds = (await canvas.boundingBox())!
  const screenCenter = [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2]
  const metrics = async () => JSON.parse(await page.getByTestId('planet-preview-metrics').textContent() || '{}')
  const initial = await metrics()
  expect(initial.homeGround.blades).toBeGreaterThan(10_000)
  expect(initial.homeGround.pebbles).toBeGreaterThan(10)
  expect(initial.homeGround.bedStones).toBeGreaterThan(300)
  const pinch = (from: number, to: number) => canvas.evaluate((element, { from, to }) => {
    const dispatch = (type: string, id: number, x: number) => {
      element.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: 240, bubbles: true }))
    }
    // Browser-generated pointer capture is unavailable for synthetic touch IDs.
    const capture = element.setPointerCapture
    element.setPointerCapture = () => {}
    try {
      dispatch('pointerdown', 11, 30)
      dispatch('pointerdown', 12, 30 + from)
      dispatch('pointermove', 12, 30 + to)
      dispatch('pointerup', 12, 30 + to)
      dispatch('pointerup', 11, 30)
    } finally {
      element.setPointerCapture = capture
    }
  }, { from, to })
  const expectScale = (point: number[], anchor: number[], scale: number) => {
    point.forEach((coordinate, axis) => {
      expect(coordinate).toBeCloseTo(screenCenter[axis] + (anchor[axis] - screenCenter[axis]) * scale, 3)
    })
  }

  await pinch(60, 120)
  await expect.poll(async () => (await metrics()).waterStationScreen).not.toEqual(initial.waterStationScreen)
  const zoomed = await metrics()
  expectScale(zoomed.waterStationScreen, initial.waterStationScreen, 2)
  expectScale(zoomed.planetCenterScreen, initial.planetCenterScreen, 2)
  expect(zoomed.rootQuaternion).toEqual(initial.rootQuaternion)

  await pinch(8, 240)
  await expect.poll(async () => (await metrics()).waterStationScreen).not.toEqual(zoomed.waterStationScreen)
  const close = await metrics()
  expectScale(close.waterStationScreen, initial.waterStationScreen, 24)
  expectScale(close.planetCenterScreen, initial.planetCenterScreen, 24)
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}').zoom, STATION_HOME_VIEW_KEY)).toBe(24)

  await pinch(150, 50)
  await expect.poll(async () => (await metrics()).waterStationScreen).not.toEqual(close.waterStationScreen)
  const beforeDrag = await metrics()
  expectScale(beforeDrag.planetCenterScreen, initial.planetCenterScreen, 8)
  await page.mouse.move(screenCenter[0], screenCenter[1])
  await page.mouse.down()
  await page.mouse.move(screenCenter[0] + 65, screenCenter[1] + 50, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await metrics()).rootQuaternion).not.toEqual(beforeDrag.rootQuaternion)
  expect((await metrics()).planetCenterScreen).toEqual(beforeDrag.planetCenterScreen)
  expect((await metrics()).clickCount).toBe(initial.clickCount)

  await page.touchscreen.tap(screenCenter[0], screenCenter[1])
  await page.touchscreen.tap(screenCenter[0], screenCenter[1])
  await expect.poll(async () => (await metrics()).planetCenterScreen).toEqual(initial.planetCenterScreen)
  expect((await metrics()).waterStationScreen).toEqual(initial.waterStationScreen)

  await pinch(240, 12)
  await expect.poll(async () => (await metrics()).planetCenterScreen).not.toEqual(initial.planetCenterScreen)
  const overview = await metrics()
  expectScale(overview.planetCenterScreen, initial.planetCenterScreen, .06)
  expect(overview.rootQuaternion).toEqual(initial.rootQuaternion)
  expect(overview.clickCount).toBe(initial.clickCount)
})

test('首页双指旋转让星球绕视线滚转，不改变缩放', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByLabel('手机号', { exact: true })).toHaveValue('13800138000')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready')
  const canvas = page.getByTestId('planet-preview-canvas')
  const metrics = async () => JSON.parse(await page.getByTestId('planet-preview-metrics').textContent() || '{}')
  const offset = (frame: { waterStationScreen: number[]; planetCenterScreen: number[] }) =>
    frame.waterStationScreen.map((value: number, axis: number) => value - frame.planetCenterScreen[axis])
  const bearing = (frame: { waterStationScreen: number[]; planetCenterScreen: number[] }) => {
    const [x, y] = offset(frame)
    return Math.atan2(y, x)
  }
  // World-space rotation that takes one planet orientation to another.
  const turn = (from: number[], to: number[]) => {
    const [x1, y1, z1, w1] = from, [x2, y2, z2, w2] = to
    const sign = (w2 * w1 + x2 * x1 + y2 * y1 + z2 * z1) < 0 ? -1 : 1
    const axis = [
      sign * (w1 * x2 - w2 * x1 - y2 * z1 + z2 * y1),
      sign * (w1 * y2 - w2 * y1 - z2 * x1 + x2 * z1),
      sign * (w1 * z2 - w2 * z1 - x2 * y1 + y2 * x1),
    ]
    const length = Math.hypot(...axis)
    return { angle: 2 * Math.acos(Math.min(1, Math.abs(w2 * w1 + x2 * x1 + y2 * y1 + z2 * z1))), axis: axis.map(value => value / length) }
  }
  const initial = await metrics()
  await canvas.evaluate(element => {
    const dispatch = (type: string, id: number, x: number, y: number) => {
      element.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }))
    }
    const at = (degrees: number) => [196 + 80 * Math.cos(degrees * Math.PI / 180), 420 + 80 * Math.sin(degrees * Math.PI / 180)]
    // Browser-generated pointer capture is unavailable for synthetic touch IDs.
    const capture = element.setPointerCapture
    element.setPointerCapture = () => {}
    try {
      dispatch('pointerdown', 21, ...at(0))
      dispatch('pointerdown', 22, ...at(180))
      // Turn both fingers 40° clockwise around their midpoint at a constant spread.
      for (let degrees = 5; degrees <= 40; degrees += 5) {
        dispatch('pointermove', 21, ...at(degrees))
        dispatch('pointermove', 22, ...at(180 + degrees))
      }
      dispatch('pointerup', 22, ...at(220))
      dispatch('pointerup', 21, ...at(40))
    } finally {
      element.setPointerCapture = capture
    }
  })
  await expect.poll(async () => (await metrics()).twistCount).toBe(1)
  const rolled = await metrics()
  expect(rolled.rootQuaternion).not.toEqual(initial.rootQuaternion)
  // The planet turns 40° about the line of sight, so its center and the zoom stay put.
  const rotation = turn(initial.rootQuaternion, rolled.rootQuaternion)
  expect(rotation.angle).toBeCloseTo(40 * Math.PI / 180, 2)
  expect(Math.abs(rotation.axis.reduce((dot: number, value: number, axis: number) => dot + value * rolled.viewAxis[axis], 0))).toBeCloseTo(1, 3)
  expect(rolled.planetCenterScreen).toEqual(initial.planetCenterScreen)
  expect(rolled.zoom).toBe(initial.zoom)
  // The surface follows the fingers clockwise on screen; the tilted lens makes the arc slightly elliptical.
  const turned = bearing(rolled) - bearing(initial)
  expect(turned).toBeGreaterThan(30 * Math.PI / 180)
  expect(turned).toBeLessThan(50 * Math.PI / 180)
  expect(rolled.clickCount).toBe(initial.clickCount)
  expect(rolled.dragCount).toBe(initial.dragCount)
})

test('真机审核机位固定动画并保留用户保存的视角', async ({ page, baseURL }) => {
  const origin = baseURL!
  const saved = JSON.stringify({ camera: { x: 0, y: 4, z: 4 }, planet: { x: 0, y: 0, z: 0, w: 1 }, zoom: 1.2 })
  await page.addInitScript(({ key, saved }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, saved)
  }, { key: STATION_HOME_VIEW_KEY, saved })
  await page.goto(origin + '/?planetReview=opening')
  await expect(page.getByLabel('手机号', { exact: true })).toHaveValue('13800138000')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  const metrics = async () => JSON.parse(await page.getByTestId('planet-preview-metrics').textContent() || '{}')
  const readFrame = async () => {
    await expect.poll(async () => (await metrics()).triangles).toBeGreaterThan(1000)
    return metrics()
  }
  const opening = await readFrame()
  const turfAssets = ['home-turf-color-v1.webp', 'home-turf-relief-v1.webp']
    .map(name => origin + '/planet-preview/' + name)
  const turfResponses: { url: string; ok: boolean }[] = []
  const renderErrors: string[] = []
  page.on('response', response => {
    const url = response.url()
    if (turfAssets.includes(url)) turfResponses.push({ url, ok: response.ok() })
  })
  page.on('pageerror', error => renderErrors.push(error.message))
  page.on('console', message => {
    if (/WebGLProgram|Shader Error|INVALID_OPERATION|草坪贴图无法载入/i.test(message.text())) renderErrors.push(message.text())
  })
  await page.goto(origin + '/?planetReview=close')
  await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready')
  const close = await readFrame()
  expect(turfResponses.sort((a, b) => a.url.localeCompare(b.url)))
    .toEqual(turfAssets.map(url => ({ url, ok: true })))
  expect(renderErrors).toEqual([])
  expect(close.simulationTime).toBe(0)
  expect(close.cloudDriftDeg).toBe(0)
  expect(close.rootQuaternion).not.toEqual(opening.rootQuaternion)
  expect(close.roamingCatPositions).toEqual(opening.roamingCatPositions)
  await page.reload()
  const repeated = await readFrame()
  expect(repeated.rootQuaternion).toEqual(close.rootQuaternion)
  expect(repeated.waterStationScreen).toHaveLength(2)
  expect(Math.hypot(...repeated.waterStationScreen.map((value: number, axis: number) => value - close.waterStationScreen[axis])))
    .toBeLessThan(.01)
  expect(await page.evaluate(key => localStorage.getItem(key), STATION_HOME_VIEW_KEY)).toBe(saved)
  await page.goto(origin + '/?planetReview=bank')
  const bank = await readFrame()
  expect(bank.homeGround.pebbles).toBeGreaterThan(80)
  expect(bank.homeGround.bedStones).toBeGreaterThan(300)
  expect(bank.rootQuaternion).not.toEqual(close.rootQuaternion)
  expect(bank.cloudDriftDeg).toBe(0)
  expect(renderErrors).toEqual([])
})

test('首次绑定沿用默认饮水机的位置，并合并同一台待配网设备', () => {
  const original: DeviceInput = {
    productId: 'smart-water', sn: 'DEFAULT01', mac: '', wifiSsid: null, status: 'unbound', source: 'scan',
  }
  const slot = buildDevice(original)
  const discovered = buildDevice({ ...original, sn: 'REAL01', status: 'pending', source: 'hotspot' })
  const result = mergeDevice([slot, discovered], { ...original, sn: 'REAL01', wifiSsid: 'test-wifi', status: 'bound' })
  expect(result).toHaveLength(1)
  expect(result[0]).toMatchObject({ id: slot.id, sn: 'REAL01', status: 'bound', wifiSsid: 'test-wifi' })
  expect(mergeDevice(result, { ...original, sn: 'REAL01', status: 'pending', source: 'hotspot' })).toBe(result)
})
