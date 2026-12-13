import { test, expect } from '@playwright/test'
import type { RequestBleDeviceOptions, ScanResult } from '@capacitor-community/bluetooth-le'
import { CONTROL, FrameReader, SERVICE, frames, open, seal } from '../../src/platform/deviceProtocol'
import { discoverDeviceId } from '../../src/platform/discovery'
import { createControlClient, type WaterState } from '../../src/platform/control'

const key = 'ab'.repeat(32)
const challenge = '00112233445566778899aabbccddeeff'
const payload = { productId: 'smart-water', sn: 'TEST0001', token: key, mac: '' }
const aad = `${payload.sn}:${challenge}`

function scanner(results: { deviceId: string; name: string }[]) {
  return {
    requestLEScan: async (_options: RequestBleDeviceOptions, callback: (result: ScanResult) => void) => {
      for (const result of results) {
        callback({ device: { deviceId: result.deviceId, name: result.name }, localName: result.name })
      }
    },
    stopLEScan: async () => {},
  }
}

/** 设备端外设：读 INFO、收 CONTROL 分片、回加密状态与回执 */
function peripheral(sn = 'TEST0001') {
  const reader = new FrameReader()
  const actions: string[] = []
  let notify: ((value: DataView) => void) | undefined
  const info = { v: 1, sn, productId: 'smart-water', challenge }
  const ble = {
    initialize: async () => {},
    isEnabled: async () => true,
    requestDevice: async () => ({ deviceId: 'picker-device', name: `SF-${sn}` }),
    requestLEScan: async (_options: RequestBleDeviceOptions, callback: (result: ScanResult) => void) => {
      callback({ device: { deviceId: 'auto-device', name: `SF-${sn}` }, localName: `SF-${sn}` })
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
      const command = (await open(key, `${aad}:control`, raw)) as { requestId: string; action: string }
      actions.push(command.action)
      const message = await seal(key, `${aad}:state`, {
        v: 1,
        state: {
          tankLow: false,
          dirtyFull: false,
          alarm: false,
          pump: command.action === 'pump',
          flow: false,
          draining: false,
          drainOpen: false,
          light: 'green',
          lightOverride: null,
          wifi: null,
          uptime: 12,
        },
        ack: command.requestId,
        error: null,
      })
      for (const packet of frames(message)) notify?.(packet)
    },
  }
  return { ble, actions }
}

test('扫码后按序列号自动定位设备：唯一匹配直连，无匹配或多台同名回退选择器', async () => {
  const signal = new AbortController().signal
  expect(await discoverDeviceId(scanner([{ deviceId: 'a', name: 'SF-TEST0001' }]), 'TEST0001', signal, 300)).toBe('a')
  expect(await discoverDeviceId(scanner([{ deviceId: 'a', name: 'SF-OTHER' }]), 'TEST0001', signal, 300)).toBeNull()
  const twins = scanner([
    { deviceId: 'a', name: 'SF-TEST0001' },
    { deviceId: 'b', name: 'sf-test0001' },
  ])
  expect(await discoverDeviceId(twins, 'TEST0001', signal, 300)).toBeNull()
})

test('自动发现只扫描配网服务', async () => {
  let services: string[] | undefined
  const ble = {
    requestLEScan: async (options: RequestBleDeviceOptions, callback: (result: ScanResult) => void) => {
      services = options.services
      void callback
    },
    stopLEScan: async () => {},
  }
  await discoverDeviceId(ble, 'TEST0001', new AbortController().signal, 100)
  expect(services).toEqual([SERVICE])
})

test('控制会话：身份核对后加密下发指令，状态与回执加密回传', async () => {
  const { ble, actions } = peripheral()
  const client = createControlClient(ble, () => true)
  const states: WaterState[] = []
  await client.connect(payload, new AbortController().signal, (state) => states.push(state))
  await client.send({ action: 'pump', seconds: 10 })
  expect(actions).toContain('pump')
  expect(states.at(-1)?.pump).toBe(true)
  await client.disconnect()
  await expect(client.send({ action: 'status' })).rejects.toThrow('已断开')
})

test('并发指令整条串行写入，分片不会交错', async () => {
  const { ble, actions } = peripheral()
  // 写入放慢，模拟真机上每帧写入都要等待；未串行时两条消息的分片会交错，固件两条都重组失败。
  const slow = {
    ...ble,
    write: async (id: string, service: string, characteristic: string, value: DataView) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      await ble.write(id, service, characteristic, value)
    },
  }
  const client = createControlClient(slow, () => true)
  await client.connect(payload, new AbortController().signal, () => {})
  await Promise.all([client.send({ action: 'pump', seconds: 10 }), client.send({ action: 'status' })])
  expect(actions).toContain('pump')
  expect(actions).toContain('status')
  await client.disconnect()
})

test('控制会话拒绝身份不匹配与无效密钥', async () => {
  const { ble } = peripheral('OTHER0001')
  const client = createControlClient(ble, () => true)
  const signal = new AbortController().signal
  await expect(client.connect(payload, signal, () => {})).rejects.toThrow('身份')
  await expect(client.connect({ ...payload, token: 'short' }, signal, () => {})).rejects.toThrow('身份')
})
