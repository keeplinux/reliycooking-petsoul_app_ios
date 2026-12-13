import { expect, test } from '@playwright/test'
import { createHardwareClient, type BleTransport } from '../../src/platform/hardware'
import { CONTROL, FrameReader, frames, hex, open, seal, STATE } from '../../src/platform/deviceProtocol'

const payload = { sn: 'TEST-SCAN', productId: 'smart-water', token: hex(crypto.getRandomValues(new Uint8Array(32))), mac: '' }
const challenge = hex(crypto.getRandomValues(new Uint8Array(16)))

type Reply = { networks?: unknown; error?: string | null } | null

/** 设备端外设：读 INFO、收 CONTROL 分片、按需回加密的扫描结果 */
function peripheral(reply: (requestId: string) => Reply | Promise<Reply>) {
  const reader = new FrameReader()
  const sent: Record<string, unknown>[] = []
  let notify: ((value: DataView) => void) | undefined
  let onLost: (() => void) | undefined
  let stopped = 0
  const ble: BleTransport = {
    initialize: async () => {},
    isEnabled: async () => true,
    requestDevice: async () => ({ deviceId: 'picker' }),
    requestLEScan: async (_options, callback) => {
      callback({ device: { deviceId: 'scan-device', name: `SF-${payload.sn}` }, localName: `SF-${payload.sn}` })
    },
    stopLEScan: async () => {},
    connect: async (_id, lost) => { onLost = lost ? () => lost('scan-device') : undefined },
    disconnect: async () => {},
    readRssi: async () => -50,
    read: async () => new DataView(new TextEncoder().encode(
      JSON.stringify({ v: 1, productId: payload.productId, sn: payload.sn, challenge }),
    ).buffer),
    startNotifications: async (_id, _service, characteristic, callback) => {
      expect(characteristic).toBe(STATE)
      notify = callback
    },
    stopNotifications: async () => { stopped++; notify = undefined },
    write: async (_id, _service, characteristic, packet) => {
      expect(characteristic).toBe(CONTROL)
      const raw = reader.push(packet)
      if (!raw) return
      const message = await open(payload.token, `${payload.sn}:${challenge}:control`, raw) as Record<string, unknown>
      sent.push(message)
      const body = await reply(String(message.requestId))
      if (!body) return
      const sealed = await seal(payload.token, `${payload.sn}:${challenge}:state`, {
        v: 1,
        scan: { requestId: message.requestId, ...body },
      })
      const callback = notify
      for (const frame of frames(sealed)) callback?.(frame)
    },
  }
  return { ble, sent, stopped: () => stopped, lose: () => onLost?.() }
}

test('设备扫描结果去重排序，扫描结束后取消订阅，且不携带凭据', async () => {
  const { ble, sent, stopped } = peripheral(() => ({
    networks: [
      { ssid: 'Home', rssi: -60, secure: true },
      { ssid: 'Home', rssi: -45, secure: true },
      { ssid: 'Guest', rssi: -80, secure: false },
      { ssid: '', rssi: -50, secure: true },
      { ssid: 'x'.repeat(40), rssi: -50, secure: true },
      { rssi: -50 },
      'not-an-object',
    ],
  }))
  const client = createHardwareClient(ble, () => true, 1500, 1500)
  await client.connectDevice(payload, new AbortController().signal, () => {})
  const result = await client.scanWifi(new AbortController().signal)
  expect(result.error).toBeNull()
  expect(result.networks).toEqual([
    { ssid: 'Home', rssi: -45, secure: true },
    { ssid: 'Guest', rssi: -80, secure: false },
  ])
  expect(stopped()).toBe(1)
  expect(sent).toHaveLength(1)
  expect(Object.keys(sent[0]).sort()).toEqual(['action', 'requestId'])
  expect(sent[0].action).toBe('wifiScan')
})

test('设备拒绝扫描时回传原因，不返回网络', async () => {
  const { ble } = peripheral(() => ({ error: '设备正在供水或排水，请稍后再试' }))
  const client = createHardwareClient(ble, () => true, 1500, 1500)
  await client.connectDevice(payload, new AbortController().signal, () => {})
  const result = await client.scanWifi(new AbortController().signal)
  expect(result.networks).toEqual([])
  expect(result.error).toBe('设备正在供水或排水，请稍后再试')
})

test('旧固件没有扫描回执时按时返回超时提示，界面可回退手动输入', async () => {
  const { ble, stopped } = peripheral(() => null)
  const client = createHardwareClient(ble, () => true, 1500, 120)
  await client.connectDevice(payload, new AbortController().signal, () => {})
  const result = await client.scanWifi(new AbortController().signal)
  expect(result.networks).toEqual([])
  expect(result.error).toContain('搜索超时')
  expect(stopped()).toBe(1)
})

test('扫描中途断线时结束等待', async () => {
  const { ble, lose } = peripheral(() => null)
  const client = createHardwareClient(ble, () => true, 1500, 5000)
  await client.connectDevice(payload, new AbortController().signal, () => {})
  // 先挂上 catch，避免在断言接管之前出现未处理拒绝
  const scanning = client.scanWifi(new AbortController().signal).catch((error: unknown) => error)
  lose()
  expect(await scanning).toMatchObject({ code: 'disconnected' })
})
