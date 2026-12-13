import { Capacitor } from '@capacitor/core'
import { BleClient } from '@capacitor-community/bluetooth-le'
import type { QrPayload } from '../nav'
import type { ProvisionResult } from '../provisioning'
import { CONFIG, CONTROL, INFO, SERVICE, STATE, STATUS, FrameReader, frames, open, seal } from './deviceProtocol'
import { discoverDeviceId } from './discovery'

export type BleTransport = Pick<typeof BleClient, 'initialize' | 'isEnabled' | 'requestDevice' | 'requestLEScan' | 'stopLEScan' | 'connect' | 'disconnect' | 'read' | 'readRssi' | 'startNotifications' | 'stopNotifications' | 'write'>

const messages = {
  platform: '请在 iPhone 或安卓 App 中使用蓝牙连接',
  permission: '请在系统设置中允许本 App 使用蓝牙，然后重试',
  disabled: '请在系统设置中开启蓝牙后重试',
  cancelled: '已取消连接，可重新选择设备',
  discovery: '未选择设备，请确认饮水舱已进入配网模式',
  connection: '未能连接蓝牙，请将手机靠近设备后重试',
  identity: '蓝牙设备身份与机身二维码不匹配',
  disconnected: '蓝牙已断开，请重新连接设备',
  invalid: '设备回执校验失败，请确认机身二维码与设备一致',
  profile: '设备无法保存 WiFi 配置，请重启饮水舱后重新配网',
  network: '设备未能加入 WiFi，请核对密码和 2.4GHz 网络',
  timeout: '设备联网超时，请检查 WiFi 密码与 2.4GHz 网络',
  send: '配网信息发送失败，请重新连接设备',
}

export class PairingError extends Error {
  code: keyof typeof messages
  constructor(code: keyof typeof messages) {
    super(messages[code])
    this.code = code
  }
}

/** 设备扫描到的一个 WiFi 网络 */
export type WifiNetwork = { ssid: string; rssi: number; secure: boolean }

/** 扫描结果：失败时不抛错，由界面回退到手动输入 */
export type WifiScanResult = { networks: WifiNetwork[]; error: string | null }

type Session = {
  deviceId: string
  payload: QrPayload
  challenge: string
  onLost?: () => void
  cancel?: (error: PairingError) => void
  scanStop?: (error: PairingError) => void
}

/** 设备回传的扫描结果：过滤无效项、同名取信号最强、按强度降序 */
function parseNetworks(value: unknown): WifiNetwork[] {
  if (!Array.isArray(value)) return []
  const best = new Map<string, WifiNetwork>()
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const { ssid, rssi, secure } = item as Record<string, unknown>
    if (typeof ssid !== 'string' || !ssid || ssid.includes('\0')) continue
    if (new TextEncoder().encode(ssid).length > 32) continue
    if (typeof rssi !== 'number' || !Number.isFinite(rssi)) continue
    const network: WifiNetwork = { ssid, rssi, secure: secure === true }
    const known = best.get(ssid)
    if (!known || network.rssi > known.rssi) best.set(ssid, network)
  }
  return [...best.values()].sort((a, b) => b.rssi - a.rssi).slice(0, 20)
}

function validIp(ip: unknown): ip is string {
  return typeof ip === 'string' && ip !== '0.0.0.0' && ip !== '255.255.255.255' &&
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every(part => Number(part) <= 255)
}

export function createHardwareClient(
  ble: BleTransport,
  isNative = () => Capacitor.isNativePlatform(),
  timeoutMs = 45000,
  scanTimeoutMs = 30000,
) {
  let session: Session | undefined
  let generation = 0
  let closing = Promise.resolve()

  function close(current: Session, reason = new PairingError('cancelled')) {
    if (session !== current) return closing
    session = undefined
    current.cancel?.(reason)
    current.scanStop?.(reason)
    closing = (async () => {
      if (current.cancel) await ble.stopNotifications(current.deviceId, SERVICE, STATUS).catch(() => {})
      if (reason.code !== 'disconnected') await ble.disconnect(current.deviceId).catch(() => {})
    })()
    return closing
  }

  async function disconnectDevice() {
    generation++
    await (session ? close(session) : closing)
  }

  async function connectDevice(payload: QrPayload, signal: AbortSignal, onStep: (step: number) => void, onLost?: () => void) {
    if (!isNative()) throw new PairingError('platform')
    if (!/^[a-f0-9]{64}$/i.test(payload.token)) throw new PairingError('identity')
    const previous = disconnectDevice()
    const attempt = generation
    let current: Session | undefined
    let stage: keyof typeof messages = 'permission'
    const check = () => {
      if (signal.aborted || attempt !== generation) throw new PairingError('cancelled')
      if (current && session !== current) throw new PairingError('disconnected')
    }
    const abort = () => { if (current) void close(current) }
    signal.addEventListener('abort', abort, { once: true })
    try {
      await previous
      check()
      await ble.initialize({ androidNeverForLocation: true })
      check()
      if (!(await ble.isEnabled())) throw new PairingError('disabled')
      check()
      stage = 'discovery'
      onStep(0)
      // 扫码后自动连接：广播名与机身序列号一致的唯一设备直接连上，否则回退到系统选择器。
      const discovered = await discoverDeviceId(ble, payload.sn, signal)
      check()
      const deviceId = discovered ?? (await ble.requestDevice({ services: [SERVICE] })).deviceId
      check()
      stage = 'connection'
      onStep(1)
      current = { deviceId, payload: { ...payload }, challenge: '' }
      session = current
      await ble.connect(deviceId, () => {
        if (!current || session !== current) return
        void close(current, new PairingError('disconnected'))
        if (!current.cancel) current.onLost?.()
      }, { timeout: 15000 })
      check()
      onStep(2)
      const raw = await ble.read(deviceId, SERVICE, INFO)
      check()
      stage = 'identity'
      const info = JSON.parse(new TextDecoder().decode(raw))
      if (info?.v !== 1 || info.sn !== payload.sn || info.productId !== payload.productId ||
          typeof info.challenge !== 'string' || !/^[a-f0-9]{32}$/i.test(info.challenge)) throw new PairingError('identity')
      current.challenge = info.challenge
      const rssi = await ble.readRssi(deviceId).catch(() => 0)
      check()
      current.onLost = onLost
      return rssi
    } catch (error) {
      if (current) void close(current)
      if (error instanceof PairingError) throw error
      throw new PairingError(stage)
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }

  async function provisionDevice(payload: QrPayload, ssid: string, password: string, signal: AbortSignal, onStep: (step: number) => void): Promise<ProvisionResult> {
    const current = session
    if (!current || !current.challenge || current.cancel) throw new PairingError('disconnected')
    if (current.payload.sn !== payload.sn || current.payload.productId !== payload.productId || current.payload.token !== payload.token) {
      void close(current)
      throw new PairingError('identity')
    }
    const { deviceId } = current
    const requestId = crypto.randomUUID()
    const aad = `${payload.sn}:${current.challenge}`
    const reader = new FrameReader()
    let finished = false
    let sent = false
    let received = false
    let resolve!: (result: ProvisionResult) => void
    let reject!: (error: PairingError) => void
    const result = new Promise<ProvisionResult>((ok, fail) => { resolve = ok; reject = fail })
    const stop = (error: PairingError) => {
      if (finished) return
      finished = true
      reject(error)
    }
    current.cancel = stop
    const abort = () => stop(new PairingError('cancelled'))
    signal.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(() => stop(new PairingError('timeout')), timeoutMs)
    async function receive(packet: DataView) {
      if (finished || received || !sent) return
      try {
        const raw = reader.push(packet)
        if (!raw) return
        received = true
        const response = await open(payload.token, `${aad}:response`, raw) as Record<string, unknown>
        if (finished) return
        if (response.requestId !== requestId || response.ssid !== ssid) return stop(new PairingError('invalid'))
        if (response.status === 'failed') return stop(new PairingError(response.error === 'PROFILE_SAVE_FAILED' ? 'profile' : 'network'))
        if (response.status !== 'connected' || !validIp(response.ip)) return stop(new PairingError('invalid'))
        finished = true
        onStep(2)
        resolve({ ip: response.ip, ssid, boundAt: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) })
      } catch { stop(new PairingError('invalid')) }
    }
    async function send() {
      if (signal.aborted) return abort()
      const message = await seal(payload.token, `${aad}:request`, { requestId, ssid, password })
      if (finished) return
      await ble.startNotifications(deviceId, SERVICE, STATUS, receive)
      if (finished) return
      onStep(0)
      const packets = frames(message)
      for (const [index, frame] of packets.entries()) {
        if (finished) return
        sent = index === packets.length - 1
        await ble.write(deviceId, SERVICE, CONFIG, frame)
      }
      if (!finished) onStep(1)
    }
    // 通知订阅或分片写入卡住时，取消和超时仍能终止等待。
    void send().catch(() => stop(new PairingError('send')))
    try {
      return await result
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      void close(current)
    }
  }
  /**
   * 让设备扫描附近 WiFi。iOS 不允许 App 扫描 WiFi，只能由设备扫描后经加密通道回传；
   * 走控制特征（CONTROL 写 / STATE 通知），不改配网通道的既有契约。
   */
  async function scanWifi(signal: AbortSignal): Promise<WifiScanResult> {
    const current = session
    if (!current || !current.challenge || current.cancel) throw new PairingError('disconnected')
    const { deviceId, payload, challenge } = current
    const requestId = crypto.randomUUID()
    const reader = new FrameReader()
    let finished = false
    let resolve!: (result: WifiScanResult) => void
    let reject!: (error: PairingError) => void
    const result = new Promise<WifiScanResult>((ok, fail) => { resolve = ok; reject = fail })
    // 断线可能发生在还没有人 await 这个 Promise 的时候，先挂一个空 catch 避免未处理拒绝
    result.catch(() => {})
    const stop = (error: PairingError) => {
      if (finished) return
      finished = true
      reject(error)
    }
    current.scanStop = stop
    const abort = () => stop(new PairingError('cancelled'))
    signal.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(() => {
      if (finished) return
      finished = true
      resolve({ networks: [], error: '搜索超时，可重试或手动输入 WiFi 名称' })
    }, scanTimeoutMs)
    async function receive(packet: DataView) {
      if (finished) return
      let raw: string | undefined
      try {
        raw = reader.push(packet)
      } catch {
        return
      }
      if (!raw) return
      try {
        const message = (await open(payload.token, `${payload.sn}:${challenge}:state`, raw)) as {
          scan?: { requestId?: string; networks?: unknown; error?: string | null }
        }
        if (finished || message.scan?.requestId !== requestId) return
        finished = true
        if (message.scan.error) {
          resolve({ networks: [], error: message.scan.error })
        } else {
          resolve({ networks: parseNetworks(message.scan.networks), error: null })
        }
      } catch {
        // 状态心跳等无关通知解密失败时忽略，不影响本次扫描。
      }
    }
    try {
      await ble.startNotifications(deviceId, SERVICE, STATE, receive)
      const message = await seal(payload.token, `${payload.sn}:${challenge}:control`, { requestId, action: 'wifiScan' })
      for (const frame of frames(message)) {
        if (finished) break
        await ble.write(deviceId, SERVICE, CONTROL, frame)
      }
      return await result
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (current.scanStop === stop) current.scanStop = undefined
      await ble.stopNotifications(deviceId, SERVICE, STATE).catch(() => {})
    }
  }

  return { connectDevice, disconnectDevice, provisionDevice, scanWifi }
}
let client = createHardwareClient(BleClient)
export function configureHardwareClient(transport: BleTransport): void {
  void client.disconnectDevice()
  client = createHardwareClient(transport, () => true)
}
export const connectDevice: typeof client.connectDevice = (...args) => client.connectDevice(...args)
export const disconnectDevice: typeof client.disconnectDevice = (...args) => client.disconnectDevice(...args)
export const provisionDevice: typeof client.provisionDevice = (...args) => client.provisionDevice(...args)
export const scanWifi: typeof client.scanWifi = (...args) => client.scanWifi(...args)
