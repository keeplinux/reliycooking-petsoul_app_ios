import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** 进入扫码页：先写一个隔离账号，避免动到别的用例的设备列表 */
async function openScan(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('pet-smart-app:account', JSON.stringify({ id: 'water-sim-ui', method: 'wechat', identifier: 'demo' }))
  })
  await page.goto('/')
  await button(page, '扫码').click()
  await expect(button(page, '模拟连接饮水舱')).toBeVisible()
}

/**
 * 注入一台带仿真数据的设备：配网与控制各一条加密链路，
 * 状态带液位、流量与饮水量，照片按 4×2 两段回传。
 * photos 为 false 时状态不带照片能力位，模拟旧固件。
 */
async function injectDevice(page: Page, photos = true, board = false) {
  await page.evaluate(async ({ withPhotos, atk }) => {
    const load = (name: string) => import('/src/platform/' + name + '.ts')
    const { configureScannerAdapter } = await load('scanner')
    const { configureHardwareClient } = await load('hardware')
    const { configureControlClient } = await load('control')
    const { FrameReader, frames, hex, open, seal } = await load('deviceProtocol')

    const key = hex(crypto.getRandomValues(new Uint8Array(32)))
    const sn = 'SIM-UI-01'
    const productId = 'smart-water'
    configureScannerAdapter({ scanDeviceQr: async () => JSON.stringify({ v: 1, p: productId, sn, key }) })

    const rle = [4, 0xf8, 0x00, 4, 0x00, 0x1f]
    const base64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes))
    const sensors = { tankLevel: 71, dirtyLevel: 19, flowRate: 33, simulated: true }
    const intake = { todayMl: 310, totalMl: 18760, drinks: 12, sinceDrinkSec: 4 }
    const hourly = Array.from({ length: 24 }, (_, index) => index * 5)
    let simulated = true
    const sample = document.createElement('canvas')
    sample.width = 640
    sample.height = 480
    const jpeg = atk ? atob(sample.toDataURL('image/jpeg').split(',')[1]) : ''

    const state = () => ({
      tankLow: false, dirtyFull: false, alarm: false, pump: false, flow: false,
      draining: false, drainOpen: false, light: 'green', lightOverride: null, wifi: null, uptime: 120,
      ...(simulated ? { sensors, intake: { ...intake, hourly }, simulated: true } : { simulated: false }),
      ...(withPhotos ? { photos: true } : {}),
      ...(atk ? { board: 'DNESP32S3', camera: true, sd: true, saved: true } : {}),
    })

    const reply = (command: Record<string, unknown>) => {
      switch (command.action) {
        case 'wifiScan':
          return { scan: { requestId: command.requestId, networks: [{ ssid: '测试网络', rssi: -50, secure: true }], error: null } }
        case 'status':
          return { state: state(), ack: command.requestId, error: null }
        case 'sim':
          simulated = command.on === true
          return { state: state(), ack: command.requestId, error: null }
        case 'photoList':
          return { ack: command.requestId, error: null, photos: [{ id: 1, uptime: 100, bytes: 6, width: 4, height: 2 }] }
        case 'photo': {
          const index = Number(command.index ?? 0)
          return {
            ack: command.requestId,
            error: null,
            photo: atk ? {
              id: command.id ?? 2, index, total: Math.ceil(jpeg.length / 400), width: 640, height: 480,
              format: 'jpeg', encoding: 'base64', uptime: 104, data: btoa(jpeg.slice(index * 400, index * 400 + 400)),
            } : {
              id: command.id ?? 2, index, total: 2, width: 4, height: 2,
              format: 'rgb565-rle', encoding: 'base64', uptime: 104,
              data: base64(rle.slice(index * 3, index * 3 + 3)),
            },
          }
        }
        default:
          return null
      }
    }

    const link = () => {
      const reader = new FrameReader()
      let challenge = ''
      let notify: ((packet: DataView) => void) | undefined
      return {
        initialize: async () => {},
        isEnabled: async () => true,
        requestDevice: async () => ({ deviceId: 'ui-device' }),
        requestLEScan: async (_options: unknown, callback: (result: unknown) => void) => {
          callback({ device: { deviceId: 'ui-device', name: 'SF-' + sn }, localName: 'SF-' + sn })
        },
        stopLEScan: async () => {},
        connect: async () => { challenge = hex(crypto.getRandomValues(new Uint8Array(16))) },
        disconnect: async () => {},
        read: async () => new DataView(new TextEncoder().encode(JSON.stringify({ v: 1, sn, productId, challenge })).buffer),
        readRssi: async () => -50,
        startNotifications: async (_id: string, _service: string, _characteristic: string, callback: (packet: DataView) => void) => {
          notify = callback
        },
        stopNotifications: async () => { notify = undefined },
        write: async (_id: string, _service: string, _characteristic: string, frame: DataView) => {
          const raw = reader.push(frame)
          if (!raw) return
          const command = (await open(key, sn + ':' + challenge + ':control', raw)) as Record<string, unknown>
          const body = reply(command)
          if (!body) return
          const sealed = await seal(key, sn + ':' + challenge + ':state', { v: 1, ...body })
          const target = notify
          for (const packet of frames(sealed)) target?.(packet)
        },
      }
    }

    configureHardwareClient(link() as never)
    configureControlClient(link() as never)
  }, { withPhotos: photos, atk: board })
}

/** 扫码后不进配网，直接进控制页 */
async function openControl(page: Page) {
  await button(page, '扫描产品机身二维码').click()
  await expect(button(page, '暂不配网，直接控制')).toBeVisible()
  await button(page, '暂不配网，直接控制').click()
}

test.describe('控制页界面', () => {
  test('仿真读数、饮水量与监控照片在控制页展示，关闭仿真后收起', async ({ page }) => {
    await openScan(page)
    await injectDevice(page)
    await openControl(page)

    // 状态区：液位与流量
    await expect(page.getByText('71%', { exact: true })).toBeVisible()
    await expect(page.getByText('19%', { exact: true })).toBeVisible()
    await expect(page.getByText('33 ml/min', { exact: true })).toBeVisible()

    // 饮水量面板：数值、趋势与仿真标识
    await expect(page.getByRole('heading', { name: '饮水量' })).toBeVisible()
    await expect(page.getByTestId('sim-badge')).toHaveText('仿真数据')
    await expect(page.getByText('310 ml', { exact: true })).toBeVisible()
    await expect(page.getByText('18760 ml', { exact: true })).toBeVisible()
    await expect(page.getByText('12 次', { exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: /近 24 小时饮水量趋势/ })).toBeVisible()

    // 进入控制页后自动取回最新一张照片
    const photo = page.locator('img[alt^="设备监控照片"]')
    await expect(photo).toBeVisible()
    expect(await photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(4)

    // 现场抓拍一张，列表里多出一项并展示
    await button(page, '抓拍').click()
    await expect(page.getByRole('button', { name: '查看照片 2' })).toBeVisible()
    await expect(photo).toBeVisible()

    // 关闭仿真：标识与读数收起，开关仍在，可以再打开
    await page.getByRole('switch', { name: '传感器仿真' }).click()
    await expect(page.getByTestId('sim-badge')).toHaveCount(0)
    await expect(page.getByText('传感器仿真已关闭，打开后显示饮水量')).toBeVisible()
    await expect(page.getByText('33 ml/min', { exact: true })).toHaveCount(0)
    await page.getByRole('switch', { name: '传感器仿真' }).click()
    await expect(page.getByTestId('sim-badge')).toHaveText('仿真数据')

    // 关掉后退出控制页再进来：开关仍在且为关闭，可以重新打开
    await page.getByRole('switch', { name: '传感器仿真' }).click()
    await expect(page.getByTestId('sim-badge')).toHaveCount(0)
    await button(page, '断开连接').click()
    await openControl(page)
    const toggle = page.getByRole('switch', { name: '传感器仿真' })
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await toggle.click()
    await expect(page.getByTestId('sim-badge')).toHaveText('仿真数据')
  })

  test('设备没有照片能力位时直接提示升级，抓拍入口不可用', async ({ page }) => {
    await openScan(page)
    await injectDevice(page, false)
    await openControl(page)

    await expect(page.getByText('当前固件不支持监控照片，升级后可用')).toBeVisible()
    await expect(button(page, '抓拍')).toBeDisabled()
    // 其余读数不受影响
    await expect(page.getByText('71%', { exact: true })).toBeVisible()
  })
})


test('正点原子板仅手动取回实拍图，水路保持模拟，指示灯只有开关', async ({ page }) => {
  await openScan(page)
  await injectDevice(page, true, true)
  await openControl(page)
  await expect(page.getByText('摄像头已就绪 · SD 卡已挂载')).toBeVisible()
  await expect(page.getByText('模拟水路控制')).toBeVisible()
  await expect(page.getByRole('switch', { name: '传感器仿真' })).toHaveCount(0)
  await expect(button(page, '开')).toBeVisible()
  await expect(button(page, '蓝')).toHaveCount(0)
  await expect(button(page, '查看照片 1')).toBeEnabled()
  const image = page.locator('img[alt^="设备监控照片"]')
  await expect(image).toHaveCount(0)
  await button(page, '抓拍').click()
  await expect(page.getByText(/640×480 摄像头实拍/)).toBeVisible()
  await expect(page.getByText('上次抓拍已保存到 SD 卡')).toBeVisible()
  expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(640)
})

test('摄像头回传的损坏 JPEG、错误分段及超长分段不能展示', async ({ page }) => {
  await page.goto('/')
  const rejected = await page.evaluate(async () => {
    const load = (name: string) => import('/src/platform/' + name + '.ts')
    const { photoReader } = await load('control')
    const chunk = { id: 1, index: 0, total: 1, width: 640, height: 480, uptime: 1, format: 'jpeg', encoding: 'base64', data: '/9j/2Q==' }
    return Promise.all([{}, { total: 329 }, { index: 0.2 }, { data: btoa('A'.repeat(1501)) }].map(async override => {
      const reader = photoReader(async () => ({ photo: { ...chunk, ...override } }))
      return reader.fetchPhoto().then(() => false, () => true)
    }))
  })
  expect(rejected).toEqual([true, true, true, true])
})
