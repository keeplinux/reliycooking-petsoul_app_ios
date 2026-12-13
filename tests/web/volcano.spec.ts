import { expect, test } from '@playwright/test'
import type { PreviewMetrics } from '../../src/planet-preview/types'

test('火山花海按视角启用，运行时使用统一时钟且能降低绘制量', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()) })
  await page.addInitScript(() => {
    localStorage.setItem('pet-smart-app:account', JSON.stringify({ id: 'volcano-test', method: 'wechat', identifier: 'planettest' }))
  })
  const metrics = async (): Promise<PreviewMetrics> => JSON.parse(await page.getByTestId('planet-preview-metrics').textContent() || '{}')
  async function open(url: string) {
    await page.goto(url)
    await expect(page.getByTestId('planet-preview')).toHaveAttribute('data-state', 'ready', { timeout: 30000 })
  }
  await open('/?planetReview=opening')
  expect((await metrics()).volcano?.visible).toBe(false)
  await open('/?planetReview=close&planetLook=volcano')
  const frame = await metrics()
  expect(frame.volcano?.visible).toBe(true)
  expect(frame.volcano?.blades).toBeGreaterThan(10000)
  expect(frame.volcano?.flowers).toBeGreaterThan(300)
  expect(frame.simulationTime).toBe(0)
  await open('/?preview=planet&layout=world&focus=volcano')
  await expect.poll(async () => (await metrics()).volcano?.visible).toBe(true)
  const start = (await metrics()).simulationTime
  await expect.poll(async () => (await metrics()).simulationTime).toBeGreaterThan(start)
  await page.getByRole('button', { name: '环境', exact: true }).click()
  await page.getByRole('button', { name: '暂停动态' }).click()
  await expect.poll(async () => (await metrics()).paused).toBe(true)
  const paused = await metrics()
  await page.waitForTimeout(650)
  expect((await metrics()).simulationTime).toBe(paused.simulationTime)
  await page.getByRole('button', { name: '低画质', exact: true }).click()
  await expect.poll(async () => (await metrics()).triangles).toBeLessThan(paused.triangles)
  expect(errors).toEqual([])
})
