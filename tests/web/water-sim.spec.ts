import { expect, test } from '@playwright/test'
import type { RequestBleDeviceOptions, ScanResult } from '@capacitor-community/bluetooth-le'
import { CONTROL, FrameReader, frames, open, seal } from '../../src/platform/deviceProtocol'
import { createControlClient, type WaterState } from '../../src/platform/control'
import { decodeBase64, decodeRle565 } from '../../src/platform/waterPhoto'

const key = 'ab'.repeat(32)
const challenge = '00112233445566778899aabbccddeeff'
const payload = { productId: 'smart-water', sn: 'TEST0001', token: key, mac: '' }
const aad = `${payload.sn}:${challenge}`

/** 4×2 的测试图：上排 4 个红像素，下排 4 个蓝像素，每段 3 字节 */
const rle = Uint8Array.from([4, 0xf8, 0x00, 4, 0x00, 0x1f])
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

const hourly = Array.from({ length: 24 }, (_, index) => index * 5)

function state(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tankLow: false,
    dirtyFull: false,
    alarm: false,
    pump: false,
    flow: false,
    draining: false,
    drainOpen: false,
    light: 'green',
    lightOverride: null,
    wifi: null,
    uptime: 120,
    ...extra,
  }
}

const sensors = { tankLevel: 71, dirtyLevel: 19, flowRate: 33, simulated: true }
const intake = { todayMl: 310, totalMl: 18760, drinks: 12, sinceDrinkSec: 4 }

/** 设备端外设：按动作回状态、照片清单或照片分段 */
function peripheral(reply: (command: Record<string, unknown>) => Record<string, unknown> | null) {
  const reader = new FrameReader()
  const sent: Record<string, unknown>[] = []
  let notify: ((value: DataView) => void) | undefined
  const info = { v: 1, sn: payload.sn, productId: 'smart-water', challenge }
  const ble = {
    initialize: async () => {},
    isEnabled: async () => true,
    requestDevice: async () => ({ deviceId: 'picker-device', name: `SF-${payload.sn}` }),
    requestLEScan: async (_options: RequestBleDeviceOptions, callback: (result: ScanResult) => void) => {
      callback({ device: { deviceId: 'auto-device', name: `SF-${payload.sn}` }, localName: `SF-${payload.sn}` })
    },
    stopLEScan: async () => {},
    connect: async () => {},
    disconnect: async () => {},
    readRssi: async () => -47,
    read: async () => new DataView(new TextEncoder().encode(JSON.stringify(info)).buffer),
    startNotifications: async (_id: string, _service: string, _characteristic: string, callback: (value: DataView) => void) => {
      notify = callback
    },
    stopNotifications: async () => {},
    write: async (_id: string, _service: string, characteristic: string, value: DataView) => {
      expect(characteristic).toBe(CONTROL)
      const raw = reader.push(value)
      if (!raw) return
      const command = (await open(key, `${aad}:control`, raw)) as Record<string, unknown>
      sent.push(command)
      const body = reply(command)
      if (!body) return
      const message = await seal(key, `${aad}:state`, { v: 1, ...body })
      const target = notify
      for (const packet of frames(message)) target?.(packet)
    },
  }
  return { ble, sent }
}

/** 照片分段回执：index 从 0 开始，每段 3 字节 */
function photoReply(command: Record<string, unknown>, data = rle, overrides: Record<string, unknown> = {}) {
  const index = Number(command.index ?? 0)
  const total = data.length / 3
  return {
    ack: command.requestId,
    error: null,
    photo: {
      id: command.id ?? 7,
      index,
      total,
      width: 4,
      height: 2,
      format: 'rgb565-rle',
      encoding: 'base64',
      uptime: 104,
      data: base64(data.slice(index * 3, index * 3 + 3)),
      ...overrides,
    },
  }
}

test('仿真状态：液位、流量与饮水量随状态上报，趋势只在带计数的报文里更新', async () => {
  let withCounters = false
  const { ble } = peripheral((command) => {
    if (command.action !== 'status' && command.action !== 'sim') return null
    const body: Record<string, unknown> = { state: state({ sensors, intake, simulated: true, photos: true }), ack: command.requestId, error: null }
    if (withCounters) {
      body.state = state({
        sensors,
        simulated: true,
        photos: true,
        intake: { ...intake, hourly },
        counters: { pumpRuns: 1, pumpSeconds: 10, drainRuns: 0, drainSeconds: 0, flowSeconds: 0, exchanges: 0 },
      })
    }
    return body
  })
  const client = createControlClient(ble, () => true)
  const states: WaterState[] = []
  await client.connect(payload, new AbortController().signal, (value) => states.push(value))
  await client.send({ action: 'status' })
  expect(states.at(-1)?.sensors).toEqual(sensors)
  expect(states.at(-1)?.intake).toEqual(intake)
  expect(states.at(-1)?.intake?.hourly).toBeUndefined()
  expect(states.at(-1)?.simulated).toBe(true)
  expect(states.at(-1)?.photos).toBe(true)

  withCounters = true
  await client.send({ action: 'status' })
  expect(states.at(-1)?.intake?.hourly).toEqual(hourly)

  // 之后的报文不带趋势，沿用上一次的值，趋势图不会闪断
  withCounters = false
  await client.send({ action: 'status' })
  expect(states.at(-1)?.intake?.hourly).toEqual(hourly)
  await client.disconnect()
})

test('旧固件不上报能力位时，两个字段都保持未定义', async () => {
  const { ble } = peripheral((command) => ({ state: state(), ack: command.requestId, error: null }))
  const client = createControlClient(ble, () => true)
  const states: WaterState[] = []
  await client.connect(payload, new AbortController().signal, (value) => states.push(value))
  await client.send({ action: 'status' })
  expect(states.at(-1)?.simulated).toBeUndefined()
  expect(states.at(-1)?.photos).toBeUndefined()
  await client.disconnect()
})

test('仿真关闭后状态不再带液位与饮水量，界面不会沿用旧值', async () => {
  let simulated = true
  const { ble } = peripheral((command) => ({
    state: state(simulated ? { sensors, intake, simulated: true } : { simulated: false }),
    ack: command.requestId,
    error: null,
  }))
  const client = createControlClient(ble, () => true)
  const states: WaterState[] = []
  await client.connect(payload, new AbortController().signal, (value) => states.push(value))
  await client.send({ action: 'status' })
  expect(states.at(-1)?.sensors).toBeDefined()
  simulated = false
  await client.send({ action: 'sim', on: false })
  expect(states.at(-1)?.sensors).toBeUndefined()
  expect(states.at(-1)?.intake).toBeUndefined()
  // 开关标记仍在，App 重进控制页还能把仿真打开
  expect(states.at(-1)?.simulated).toBe(false)
  await client.disconnect()
})

test('字段越界或类型不对的传感器数据整段丢弃', async () => {
  const { ble } = peripheral((command) => ({
    state: state({ sensors: { tankLevel: 180, dirtyLevel: 19, flowRate: 33, simulated: true }, intake: { ...intake, drinks: 'many' } }),
    ack: command.requestId,
    error: null,
  }))
  const client = createControlClient(ble, () => true)
  const states: WaterState[] = []
  await client.connect(payload, new AbortController().signal, (value) => states.push(value))
  await client.send({ action: 'status' })
  expect(states.at(-1)?.sensors).toBeUndefined()
  expect(states.at(-1)?.intake).toBeUndefined()
  await client.disconnect()
})

test('抓拍并分段取回照片：像素与尺寸一致，进度按段回调', async () => {
  const { ble, sent } = peripheral((command) => {
    if (command.action === 'status') return { state: state(), ack: command.requestId, error: null }
    if (command.action === 'photo') return photoReply(command)
    return null
  })
  const client = createControlClient(ble, () => true)
  await client.connect(payload, new AbortController().signal, () => {})
  const progress: [number, number][] = []
  const photo = await client.fetchPhoto(undefined, (done, total) => progress.push([done, total]))
  expect(photo).toMatchObject({ id: 7, uptime: 104, width: 4, height: 2 })
  expect(photo.pixels).toHaveLength(4 * 2 * 4)
  expect(Array.from(photo.pixels.slice(0, 4))).toEqual([255, 0, 0, 255])
  expect(Array.from(photo.pixels.slice(-4))).toEqual([0, 0, 255, 255])
  expect(progress).toEqual([[1, 2], [2, 2]])
  // 第一段不带编号（设备现场抓拍），之后的分段按返回的编号请求
  expect(sent.filter((item) => item.action === 'photo')).toEqual([
    { action: 'photo', index: 0, requestId: expect.any(String) },
    { action: 'photo', id: 7, index: 1, requestId: expect.any(String) },
  ])
  await client.disconnect()
})

test('照片清单过滤无效项，按编号原样返回', async () => {
  const { ble } = peripheral((command) => {
    if (command.action === 'status') return { state: state(), ack: command.requestId, error: null }
    if (command.action === 'photoList') {
      return {
        ack: command.requestId,
        error: null,
        photos: [
          { id: 3, uptime: 104, bytes: 903, width: 80, height: 60 },
          { id: 2, uptime: 60, bytes: 777, width: 80, height: 60 },
          { id: 1, uptime: -1, bytes: 0, width: 80, height: 60 },
          { id: 0, uptime: 1, bytes: 0, width: 0, height: 60 },
          'not-an-object',
        ],
      }
    }
    return null
  })
  const client = createControlClient(ble, () => true)
  await client.connect(payload, new AbortController().signal, () => {})
  expect(await client.listPhotos()).toEqual([
    { id: 3, uptime: 104, bytes: 903, width: 80, height: 60 },
    { id: 2, uptime: 60, bytes: 777, width: 80, height: 60 },
  ])
  await client.disconnect()
})

test('取指定编号的照片时，设备回别的编号就作废', async () => {
  const { ble } = peripheral((command) => {
    if (command.action === 'status') return { state: state(), ack: command.requestId, error: null }
    if (command.action === 'photo') return photoReply(command, rle, { id: 9 })
    return null
  })
  const client = createControlClient(ble, () => true)
  await client.connect(payload, new AbortController().signal, () => {})
  await expect(client.fetchPhoto(7)).rejects.toThrow('编号不一致')
  await client.disconnect()
})

test('设备回执里的照片数据损坏时整张拒绝', async () => {
  const cases: [string, Record<string, unknown>][] = [
    ['格式', { format: 'jpeg' }],
    ['编码', { encoding: 'base32' }],
    ['格式错误', { data: 'not base64!!' }],
    ['回执格式错误', { width: 0 }],
    ['回执格式错误', { width: 4096, height: 4096 }],
    ['回执格式错误', { total: 0 }],
    ['回执格式错误', { index: 5 }],
  ]
  for (const [message, overrides] of cases) {
    const { ble } = peripheral((command) => {
      if (command.action === 'status') return { state: state(), ack: command.requestId, error: null }
      if (command.action === 'photo') return photoReply(command, rle, overrides)
      return null
    })
    const client = createControlClient(ble, () => true)
    await client.connect(payload, new AbortController().signal, () => {})
    await expect(client.fetchPhoto()).rejects.toThrow(message)
    await client.disconnect()
  }
})

test('照片像素数与尺寸不符时拒绝，不画半张图', async () => {
  const { ble } = peripheral((command) => {
    if (command.action === 'status') return { state: state(), ack: command.requestId, error: null }
    if (command.action === 'photo') return photoReply(command, Uint8Array.from([4, 0xf8, 0x00]))
    return null
  })
  const client = createControlClient(ble, () => true)
  await client.connect(payload, new AbortController().signal, () => {})
  await expect(client.fetchPhoto()).rejects.toThrow('不完整')
  await client.disconnect()
})

test('设备明确拒绝照片请求时带原因返回', async () => {
  const { ble } = peripheral((command) => {
    if (command.action === 'status') return { state: state(), ack: command.requestId, error: null }
    if (command.action === 'photo') return { ack: command.requestId, error: '没有这张照片', photo: null }
    return null
  })
  const client = createControlClient(ble, () => true)
  await client.connect(payload, new AbortController().signal, () => {})
  await expect(client.fetchPhoto(42)).rejects.toThrow('没有这张照片')
  await client.disconnect()
})

test('旧固件没有照片回执时按超时拒绝，界面据此提示升级', async () => {
  const { ble } = peripheral((command) => (command.action === 'status' ? { state: state(), ack: command.requestId, error: null } : null))
  const client = createControlClient(ble, () => true)
  await client.connect(payload, new AbortController().signal, () => {})
  await expect(client.listPhotos()).rejects.toMatchObject({ code: 'timeout' })
  await client.disconnect()
})

test('照片解码：Base64 与行程编码的边界', async () => {
  expect(Array.from(decodeBase64('AQID'))).toEqual([1, 2, 3])
  expect(() => decodeBase64('AQI')).toThrow('格式错误')
  expect(() => decodeBase64('AQ=I')).toThrow('格式错误')
  expect(Array.from(decodeRle565(Uint8Array.from([2, 0x07, 0xe0]), 2, 1))).toEqual([0, 255, 0, 255, 0, 255, 0, 255])
  expect(() => decodeRle565(Uint8Array.from([0, 0x07, 0xe0]), 1, 1)).toThrow('损坏')
  expect(() => decodeRle565(Uint8Array.from([3, 0x07, 0xe0]), 2, 1)).toThrow('损坏')
  expect(() => decodeRle565(Uint8Array.from([1, 0x07]), 1, 1)).toThrow('损坏')
})
