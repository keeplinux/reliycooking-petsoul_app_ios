import { expect, test, type Page } from '@playwright/test'

async function confirm(page: Page, mode: 'busy' | 'cancel' | 'commit') {
  await page.goto('/')
  await page.evaluate(async mode => {
    const fixture = await import('/tests/web/' + 'water-upgrade-fixture.ts')
    fixture.mount(mode)
  }, mode)
  const panel = page.getByTestId('upgrade')
  await panel.getByRole('button', { name: '选择升级包' }).click()
  await expect(panel).toContainText('目标版本 2')
  await expect(panel).not.toHaveAttribute('data-starts')
  await panel.getByRole('button', { name: '确认升级' }).click()
  return panel
}

test('确认后重新预检，设备忙不发送固件', async ({ page }) => {
  const panel = await confirm(page, 'busy')
  await expect(panel.getByRole('alert')).toContainText('等待设备空闲')
  await expect(panel).not.toHaveAttribute('data-starts')
})

test('升级只展示本次进度，取消传输不自动重发', async ({ page }) => {
  const panel = await confirm(page, 'cancel')
  await expect(panel.getByRole('status')).toContainText('50%')
  await panel.getByRole('button', { name: '取消传输' }).click()
  await expect(panel.getByRole('alert')).toContainText('已取消')
  await expect(panel).toHaveAttribute('data-starts', '1')
})

test('提交回执丢失后掉线再回连，目标版本自检确认后才报成功', async ({ page }) => {
  const panel = await confirm(page, 'commit')
  await expect(panel.getByRole('status')).toContainText('设备自检中')
  await expect(panel.getByRole('status')).toContainText('版本 2 已通过自检')
  await expect(panel).toHaveAttribute('data-starts', '1')
})
