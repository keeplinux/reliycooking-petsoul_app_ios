import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { mergeDevice, wifiIssue, buildDevice } from '../../src/provisioning'

test.use({ trace: 'off' })

const deviceKey = 'pet-smart-app:devices-v3:water-pairing'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const stored = (page: Page) => page.evaluate(key => localStorage.getItem(key), deviceKey)

async function scan(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('pet-smart-app:account', JSON.stringify({ id: 'water-pairing', method: 'wechat', identifier: 'demo' }))
  })
  await page.goto('/')
  await button(page, '扫码').click()
  await expect(button(page, '模拟连接饮水舱')).toBeVisible()
}

test('模拟码由图片解码，联网失败后重新校验，成功后正式设备列表保持原样', async ({ page }) => {
  await scan(page)
  const before = await stored(page)
  expect(before).toBeTruthy()
  await button(page, '模拟连接饮水舱').click()
  await expect(page.getByText('硅宠体验网络', { exact: true })).toBeVisible()
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  await button(page, '模拟 WiFi 连接失败').click()
  await expect(page.getByRole('alert')).toContainText('WiFi 连接失败')
  expect(await stored(page)).toBe(before)
  await button(page, '重新连接并配网').click()
  await expect(page.getByText('设备蓝牙连接')).toBeVisible()
  await button(page, '开始模拟配网').click()
  await expect(page.getByRole('heading', { name: '模拟配网成功' })).toBeVisible()
  await expect(page.getByText(/未添加到设备列表/)).toBeVisible()
  await button(page, '完成').click()
  await page.reload()
  await expect(button(page, '扫码')).toBeVisible()
  expect(await stored(page)).toBe(before)
})

test('中途退出不会被旧回执带到成功页，普通扫码仍走相机通道', async ({ page }) => {
  await scan(page)
  const before = await stored(page)
  await button(page, '模拟连接饮水舱').click()
  await button(page, '开始模拟配网').click()
  await expect(page.getByText('等待设备连接路由器')).toBeVisible()
  await button(page, '返回').click()
  await button(page, '扫描产品机身二维码').click()
  await expect(page.getByRole('alert')).toContainText('请在手机 App 中打开相机扫码')
  await page.waitForTimeout(1650)
  await expect(button(page, '扫描产品机身二维码')).toBeVisible()
  expect(await stored(page)).toBe(before)
})

test('网络名称和密码按固件的 UTF-8 字节数校验', () => {
  expect(wifiIssue('饮'.repeat(10) + '12', '好好好')).toBeNull()
  expect(wifiIssue('饮'.repeat(11), 'a'.repeat(8))).toContain('名称')
  expect(wifiIssue('   ', 'a'.repeat(8))).toContain('名称')
  for (const length of [7, 64]) expect(wifiIssue('家', 'a'.repeat(length))).toContain('密码')
  for (const length of [8, 63]) expect(wifiIssue('家', 'a'.repeat(length))).toBeNull()
})

test('更换网络保留原设备标识和开关设置，重复回执不重复添加', () => {
  const input = { sn: 'REJOIN', status: 'bound', source: 'scan', productId: 'smart-water', mac: '', wifiSsid: '测试网络' } as const
  const first = { ...buildDevice(input), flowEnabled: true, lightEnabled: false, mac: 'existing' }
  const updated = { ...input, wifiSsid: '新网络' }
  const devices = mergeDevice([first], updated)
  expect(devices).toEqual([{ ...first, wifiSsid: updated.wifiSsid }])
  expect(mergeDevice(devices, updated)).toBe(devices)
})

test.describe('隔离账号内的真实登记路径', () => {
  test('注入扫码和外设后，失败不登记，重新连接成功后仅更新一条记录', async ({ page }) => {
    await scan(page)
    const before = await stored(page)
    await page.evaluate(async () => {
      const load = (name: string) => import('/src/platform/' + name + '.ts')
      const { configureScannerAdapter } = await load('scanner')
      const { configureHardwareClient } = await load('hardware')
      const { CONTROL, FrameReader, frames, hex, open, seal } = await load('deviceProtocol')
      const key = hex(crypto.getRandomValues(new Uint8Array(32)))
      const sn = 'WATER-CHECK'
      const productId = 'smart-water'
      configureScannerAdapter({ scanDeviceQr: async () => JSON.stringify({ v: 1, p: productId, sn, key }) })
      let challenge = ''
      let notify: (packet: DataView) => void
      let calls = 0
      const reader = new FrameReader()
      configureHardwareClient({
        initialize: async () => {},
        isEnabled: async () => true,
        requestDevice: async () => ({ deviceId: 'water-transport' }),
        connect: async () => { challenge = hex(crypto.getRandomValues(new Uint8Array(16))) },
        read: async () => new DataView(new TextEncoder().encode(JSON.stringify({ v: 1, sn, productId, challenge })).buffer),
        readRssi: async () => -55,
        startNotifications: async (_: string, _s: string, _c: string, cb: typeof notify) => { notify = cb },
        stopNotifications: async () => {},
        disconnect: async () => {},
        write: async (_: string, _s: string, _c: string, frame: DataView) => {
          const raw = reader.push(frame)
          if (!raw) return
          const aad = sn + ':' + challenge
          if (_c === CONTROL) {
            const { requestId } = await open(key, aad + ':control', raw)
            const networks = [
              { ssid: '开放热点', rssi: -20, secure: false },
              { ssid: '推荐网络', rssi: -40, secure: true },
              { ssid: '测试网络', rssi: -60, secure: true },
            ]
            frames(await seal(key, aad + ':state', { scan: { requestId, networks } })).forEach(notify)
            return
          }
          const { ssid, requestId } = await open(key, aad + ':request', raw)
          const result = await seal(key, aad + ':response', {
            ssid, requestId, status: calls++ ? 'connected' : 'failed', ip: '192.0.2.19',
          })
          frames(result).forEach(notify)
        },
      })
    })
    await button(page, '扫描产品机身二维码').click()
    const network = page.getByPlaceholder('请输入 WiFi 名称')
    await expect(network).toHaveValue('推荐网络')
    await page.getByRole('option', { name: /测试网络/ }).click()
    const submit = async () => {
      await page.locator('input[type=password]').evaluate(input => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        set.call(input, crypto.randomUUID())
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await button(page, '开始配网').click()
    }
    await submit()
    await expect(page.getByText('WiFi 连接失败', { exact: true })).toBeVisible()
    expect(await stored(page)).toBe(before)
    await button(page, '重新连接并配网').click()
    await expect(network).toHaveValue('测试网络')
    await expect(page.locator('input[type=password]')).toBeEmpty()
    await submit()
    await expect(page.getByRole('heading', { name: '配网并绑定成功' })).toBeVisible()
    await button(page, '再配一台').click()
    await button(page, '扫描产品机身二维码').click()
    await expect(network).toHaveValue('测试网络')
    await network.fill('另一网络')
    await submit()
    await expect(page.getByText(/本次为更新绑定信息/)).toBeVisible()
    await page.reload()
    await expect(button(page, '扫码')).toBeVisible()
    const records = JSON.parse((await stored(page))!)
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ sn: 'WATER-CHECK', wifiSsid: '另一网络', status: 'bound' })
    expect(Object.keys(records[0])).not.toEqual(expect.arrayContaining(['password']))
    expect(Object.keys(records[0])).not.toContain('token')
  })
})
