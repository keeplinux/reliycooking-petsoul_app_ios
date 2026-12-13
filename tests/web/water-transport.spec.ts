import { expect, test } from '@playwright/test'
import { createHardwareClient, type BleTransport } from '../../src/platform/hardware'
import { frames, FrameReader, hex, open, seal } from '../../src/platform/deviceProtocol'

type Fault = 'none' | 'identity' | 'challenge' | 'wrongId' | 'wrongSsid' | 'ip' | 'tamper' | 'failed' | 'lost' | 'silence' | 'stuck'

function setup(fault: Fault, timeout = 1500) {
  const payload = { sn: 'TEST-WATER', productId: 'smart-water', token: hex(crypto.getRandomValues(new Uint8Array(32))), mac: '' }
  const password = crypto.randomUUID()
  const ssid = '测试网络'
  const callbacks: Array<() => void> = []
  let notify: ((v: DataView) => void) | undefined
  let late: (() => void) | undefined
  let challenge = ''
  let reader = new FrameReader()
  let sent!: () => void
  const submitted = new Promise<void>(resolve => { sent = resolve })
  const stats = { writes: 0, stopped: 0, disconnected: 0, connected: 0 }
  const ble: BleTransport = {
    initialize: async () => {},
    isEnabled: async () => true,
    requestDevice: async () => ({ deviceId: 'test' }),
    connect: async (id, onLost) => {
      stats.connected++
      callbacks.push(() => onLost?.(id))
      challenge = fault === 'challenge' ? '' : hex(crypto.getRandomValues(new Uint8Array(16)))
      reader = new FrameReader()
    },
    disconnect: async () => { stats.disconnected++ },
    readRssi: async () => -42,
    read: async () => new DataView(new TextEncoder().encode(JSON.stringify({
      v: 1, productId: payload.productId, challenge, sn: fault === 'identity' ? 'OTHER' : payload.sn,
    })).buffer),
    startNotifications: async (_id, _service, _char, callback) => { notify = callback },
    stopNotifications: async () => { stats.stopped++; notify = undefined },
    write: async (_id, _service, _char, packet) => {
      stats.writes++
      if (fault === 'stuck') return new Promise<void>(() => {})
      const raw = reader.push(packet)
      if (!raw) return
      const aad = payload.sn + ':' + challenge
      const message = await open(payload.token, aad + ':request', raw) as { requestId: string; ssid: string; password: string }
      if (message.password !== password || message.ssid !== ssid) throw new Error('请求内容不符')
      const reply = await seal(payload.token, aad + ':response', {
        requestId: fault === 'wrongId' ? 'other' : message.requestId,
        status: fault === 'failed' ? 'failed' : 'connected',
        ssid: fault === 'wrongSsid' ? '其他网络' : ssid,
        ip: fault === 'ip' ? '999.1.2.3' : '192.0.2.7',
        error: '非可信设备返回内容',
      })
      const callback = notify
      const packets = frames(reply)
      if (fault === 'tamper') packets[1].setUint8(5, packets[1].getUint8(5) ^ 1)
      late = () => packets.forEach(packet => callback?.(packet))
      sent()
      if (fault === 'lost') callbacks.at(-1)?.()
      else if (fault !== 'silence') late()
    },
  }
  const client = createHardwareClient(ble, () => true, timeout)
  const ctrl = new AbortController()
  return {
    stats, submitted, callbacks,
    cancel: () => ctrl.abort(),
    late: () => late?.(),
    retry: () => { fault = 'none' },
    connect: () => client.connectDevice(payload, new AbortController().signal, () => {}),
    submit: (signal = ctrl.signal) => client.provisionDevice(payload, ssid, password, signal, () => {}),
    disconnect: client.disconnectDevice,
  }
}

test('拒绝不匹配的序列号和无效挑战值，不下发数据', async () => {
  for (const fault of ['identity', 'challenge'] as const) {
    const device = setup(fault)
    await expect(device.connect()).rejects.toMatchObject({ code: 'identity' })
    await expect(device.submit()).rejects.toMatchObject({ code: 'disconnected' })
    expect(device.stats.writes).toBe(0)
  }
})

test('拒绝错请求、错网络、无效地址、篡改及失败回执，设备错误文本不透传', async () => {
  for (const fault of ['wrongId', 'wrongSsid', 'ip', 'tamper', 'failed'] as const) {
    const device = setup(fault)
    await device.connect()
    await expect(device.submit()).rejects.toMatchObject({
      code: fault === 'failed' ? 'network' : 'invalid',
      message: expect.not.stringContaining('非可信设备返回内容'),
    })
    await device.disconnect()
    expect(device.stats.stopped).toBe(1)
    expect(device.stats.disconnected).toBe(1)
  }
})

test('配网断线及时释放通知，重新连接后旧断线事件不影响新会话', async () => {
  const device = setup('lost')
  await device.connect()
  await expect(device.submit()).rejects.toMatchObject({ code: 'disconnected' })
  expect(device.stats.stopped).toBe(1)
  device.retry()
  await device.connect()
  device.callbacks[0]()
  await expect(device.submit()).resolves.toMatchObject({ ssid: '测试网络' })
})

test('取消后旧回执失效，可以立即重连', async () => {
  const device = setup('silence')
  await device.connect()
  const result = device.submit()
  await device.submitted
  device.cancel()
  await expect(result).rejects.toMatchObject({ code: 'cancelled' })
  device.retry()
  await device.connect()
  device.late()
  await expect(device.submit(new AbortController().signal)).resolves.toMatchObject({ ssid: '测试网络' })
  expect(device.stats.connected).toBe(2)
})

test('写入卡住或没有回执时均按时失败，断开并清理订阅', async () => {
  for (const fault of ['silence', 'stuck'] as const) {
    const device = setup(fault, 100)
    await device.connect()
    await expect(device.submit()).rejects.toMatchObject({ code: 'timeout' })
    await device.disconnect()
    expect(device.stats.stopped).toBe(1)
    expect(device.stats.disconnected).toBe(1)
  }
})
