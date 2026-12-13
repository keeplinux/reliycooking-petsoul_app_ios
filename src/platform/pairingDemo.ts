import { toCanvas } from 'qrcode'
import { formatQrPayload } from '../provisioning'
import { CONFIG, FrameReader, frames, hex, INFO, open, seal, SERVICE, STATUS } from './deviceProtocol'
import { createHardwareClient, type BleTransport } from './hardware'

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
const randomHex = (size: number) => hex(crypto.getRandomValues(new Uint8Array(size)))

// 只替代蓝牙外设。二维码图像、身份比对、分片和回执校验沿用实际流程。
export async function createWaterDemo() {
  const identity = { productId: 'smart-water', sn: 'DEMO-WATER', mac: '', token: randomHex(32) }
  const canvas = document.createElement('canvas')
  await toCanvas(canvas, formatQrPayload(identity), { width: 440, margin: 4 })
  const image = await new Promise<File>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) reject(new Error('无法生成测试码'))
      else resolve(new File([blob], 'demo.png', { type: 'image/png' }))
    }, 'image/png')
  })
  const ssid = '硅宠体验网络'
  const password = randomHex(12)
  let challenge = ''
  let failNext = false
  let reader = new FrameReader()
  let notify: ((packet: DataView) => void) | undefined
  const peripheral: BleTransport = {
    initialize: async () => {},
    isEnabled: async () => true,
    requestDevice: async () => {
      await wait(300)
      return { deviceId: 'water-demo' }
    },
    requestLEScan: async (_options, callback) => {
      await wait(200)
      callback({ device: { deviceId: 'water-demo', name: `SF-${identity.sn}` }, localName: `SF-${identity.sn}`, rssi: -47 })
    },
    stopLEScan: async () => {},
    connect: async () => {
      await wait(350)
      challenge = randomHex(16)
      reader = new FrameReader()
    },
    read: async (_, service, characteristic) => {
      if (service !== SERVICE || characteristic !== INFO) throw new Error()
      await wait(300)
      const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, productId: identity.productId, sn: identity.sn, challenge }))
      return new DataView(bytes.buffer)
    },
    readRssi: async () => -47,
    startNotifications: async (_, service, characteristic, callback) => {
      if (service !== SERVICE || characteristic !== STATUS) throw new Error()
      notify = callback
    },
    stopNotifications: async () => { notify = undefined },
    disconnect: async () => { notify = undefined; challenge = '' },
    write: async (_, service, characteristic, packet) => {
      if (service !== SERVICE || characteristic !== CONFIG || !challenge) throw new Error()
      await wait(16)
      const raw = reader.push(packet)
      if (!raw) return
      const aad = identity.sn + ':' + challenge
      const request = await open(identity.token, aad + ':request', raw) as Record<string, unknown>
      if (request.ssid !== ssid || request.password !== password || !request.requestId) throw new Error()
      const callback = notify
      const reply = await seal(identity.token, aad + ':response', {
        requestId: request.requestId, ssid,
        ...(failNext ? { status: 'failed' } : { status: 'connected', ip: '192.0.2.18' }),
      })
      failNext = false
      setTimeout(() => {
        if (callback && callback === notify) for (const frame of frames(reply)) callback(frame)
      }, 950)
    },
  }
  return {
    image, ssid, password, client: createHardwareClient(peripheral, () => true),
    simulateFailure() { failNext = true },
  }
}
