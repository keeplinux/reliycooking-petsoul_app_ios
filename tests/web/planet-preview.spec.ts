import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { PreviewMetrics } from '../../src/planet-preview/types'

const url = 'http://127.0.0.1:4173/?preview=planet'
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
