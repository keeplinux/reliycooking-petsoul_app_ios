import { Capacitor } from '@capacitor/core'
import { BleClient } from '@capacitor-community/bluetooth-le'
import type { QrPayload } from '../nav'
import { CONTROL, FrameReader, INFO, SERVICE, STATE, frames, open, seal, unhex } from './deviceProtocol'
import { discoverDeviceId } from './discovery'
import { PairingError, type BleTransport } from './hardware'
import {
  MAX_JPEG_BYTES,
  MAX_JPEG_CHUNKS,
  decodeCameraJpeg,
  MAX_PHOTO_CHUNKS,
  MAX_PHOTO_PIXELS,
  decodeBase64,
  decodeRle565,
  type PhotoSummary,
  type WaterPhoto,
} from './waterPhoto'

/** 饮水机上报的实时状态 */
export type WaterState = {
  tankLow: boolean
  dirtyFull: boolean
  alarm: boolean
  pump: boolean
  flow: boolean
  draining: boolean
  drainOpen: boolean
  light: string
  lightOverride: string | null
  wifi: string | null
  uptime: number
  ota?: { board: string; build: number; confirmed: boolean; ready: boolean }
  /** 一键换水阶段：排水中 / 加水中；旧固件不上报 */
  exchange?: 'draining' | 'filling' | null
  /** 设备累计计数；旧固件不上报 */
  counters?: WaterCounters
  /** 仿真开关；新固件始终上报，旧固件没有这个字段 */
  simulated?: boolean
  /** 监控照片能力位；新固件始终上报，旧固件没有这个字段 */
  photos?: boolean
  board?: 'DNESP32S3'
  camera?: boolean
  sd?: boolean
  saved?: boolean
  /** 液位与流量；只有开启仿真的固件上报 */
  sensors?: WaterSensors
  /** 饮水量统计；只有开启仿真的固件上报 */
  intake?: WaterIntake
}

/** 液位与流量读数。simulated 为真表示这些数由固件仿真生成，界面要如实标注 */
export type WaterSensors = {
  tankLevel: number
  dirtyLevel: number
  flowRate: number
  simulated: boolean
}

/** 饮水量统计；hourly 为 24 小时趋势，最后一格是当前小时，只随计数报文附带 */
export type WaterIntake = {
  todayMl: number
  totalMl: number
  drinks: number
  sinceDrinkSec: number
  hourly?: number[]
}

/** 设备累计计数：固件写入 NVS，断电后继续累加 */
export type WaterCounters = {
  pumpRuns: number
  pumpSeconds: number
  drainRuns: number
  drainSeconds: number
  flowSeconds: number
  exchanges: number
}

/** 远程动作，与固件 ble.rs 的 parse_action 对应 */
export type ControlAction =
  | { action: 'pump'; seconds?: number }
  | { action: 'flow'; on: boolean }
  | { action: 'drain'; open: boolean }
  | { action: 'light'; mode: string }
  | { action: 'exchange'; drainSeconds?: number; fillSeconds?: number }
  | { action: 'status' }
  | { action: 'sim'; on: boolean }
  | { action: 'photoList' }
  | { action: 'photo'; id?: number; index: number }

/** 灯光模式的中文名 */
export const lightLabels: Record<string, string> = {
  auto: '自动', off: '关', red: '红', green: '绿', blue: '蓝', amber: '琥珀', white: '白', alarm: '告警',
}

/** 指令的中文说明，用于操作记录与语音确认 */
export function describeAction(action: ControlAction): string {
  switch (action.action) {
    case 'pump':
      return `加水 ${action.seconds ?? 10} 秒`
    case 'flow':
      return action.on ? '开启流动水' : '关闭流动水'
    case 'drain':
      return action.open ? '打开排水阀' : '关闭排水阀'
    case 'light':
      return `灯光：${lightLabels[action.mode] ?? action.mode}`
    case 'exchange':
      return `启动换水（排水 ${action.drainSeconds ?? 60} 秒后补水 ${action.fillSeconds ?? 20} 秒）`
    case 'status':
      return '刷新状态'
    case 'sim':
      return action.on ? '传感器仿真：开启' : '传感器仿真：关闭'
    case 'photoList':
      return '读取监控照片清单'
    case 'photo':
      return '抓拍监控照片'
  }
}

const ACK_TIMEOUT_MS = 8000

/** 控制通道的错误文案，不借用配网流程里与 WiFi 相关的提示 */
const controlMessages = {
  disconnected: '蓝牙已断开，请重新连接设备',
  timeout: '设备没有确认指令，请确认设备在线后重试',
  send: '指令发送失败，请重新连接设备',
}

export class ControlError extends Error {
  code: keyof typeof controlMessages
  constructor(code: keyof typeof controlMessages) {
    super(controlMessages[code])
    this.code = code
  }
}

/** 设备发来的通知：状态、回执、照片清单或照片分段 */
export type StateMessage = {
  state?: WaterState & { sensors?: unknown; intake?: unknown; simulated?: unknown; photos?: unknown }
  ack?: string | null
  error?: string | null
  photos?: unknown
  photo?: unknown
}

/** 取一个落在范围内的有限数；类型或范围不对就返回 undefined */
function inRange(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined
}

function parseSensors(value: unknown): WaterSensors | undefined {
  if (!value || typeof value !== 'object') return undefined
  const item = value as Record<string, unknown>
  const tankLevel = inRange(item.tankLevel, 0, 100)
  const dirtyLevel = inRange(item.dirtyLevel, 0, 100)
  const flowRate = inRange(item.flowRate, 0, 10000)
  if (tankLevel === undefined || dirtyLevel === undefined || flowRate === undefined) return undefined
  return { tankLevel, dirtyLevel, flowRate, simulated: item.simulated === true }
}

function parseIntake(value: unknown): WaterIntake | undefined {
  if (!value || typeof value !== 'object') return undefined
  const item = value as Record<string, unknown>
  const todayMl = inRange(item.todayMl, 0, 1e7)
  const totalMl = inRange(item.totalMl, 0, 1e9)
  const drinks = inRange(item.drinks, 0, 1e7)
  const sinceDrinkSec = inRange(item.sinceDrinkSec, 0, 1e7)
  if (todayMl === undefined || totalMl === undefined || drinks === undefined || sinceDrinkSec === undefined) return undefined
  const intake: WaterIntake = { todayMl, totalMl, drinks, sinceDrinkSec }
  const hourly = Array.isArray(item.hourly) && item.hourly.length === 24
    ? item.hourly.map((entry) => inRange(entry, 0, 1e6))
    : undefined
  if (hourly && hourly.every((entry) => entry !== undefined)) intake.hourly = hourly as number[]
  return intake
}

function parsePhotoList(value: unknown): PhotoSummary[] {
  if (!Array.isArray(value)) throw new Error('照片清单格式错误')
  const list: PhotoSummary[] = []
  for (const item of value.slice(0, MAX_PHOTO_CHUNKS)) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const id = inRange(record.id, 0, 0xffffffff)
    const uptime = inRange(record.uptime, 0, 0xffffffff)
    const bytes = inRange(record.bytes, 0, 1 << 20)
    const width = inRange(record.width, 1, MAX_PHOTO_PIXELS)
    const height = inRange(record.height, 1, MAX_PHOTO_PIXELS)
    if (id === undefined || uptime === undefined || bytes === undefined || width === undefined || height === undefined) continue
    list.push({ id, uptime, bytes, width, height })
  }
  return list
}

/** 一段照片数据：字段齐全、尺寸与编码都受支持才返回 */
function parsePhotoChunk(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('照片回执格式错误')
  const item = value as Record<string, unknown>
  const id = inRange(item.id, 0, 0xffffffff)
  const jpeg = item.format === 'jpeg'
  const limit = jpeg ? MAX_JPEG_CHUNKS : MAX_PHOTO_CHUNKS
  const index = inRange(item.index, 0, limit - 1)
  const total = inRange(item.total, 1, limit)
  const width = inRange(item.width, 1, MAX_PHOTO_PIXELS)
  const height = inRange(item.height, 1, MAX_PHOTO_PIXELS)
  const uptime = inRange(item.uptime, 0, 0xffffffff)
  if (id === undefined || index === undefined || total === undefined || width === undefined || height === undefined || uptime === undefined) {
    throw new Error('照片回执格式错误')
  }
  if (![id, index, total, width, height, uptime].every(Number.isInteger) || index >= total ||
    (jpeg ? width !== 640 || height !== 480 || item.encoding !== 'base64' : width * height > MAX_PHOTO_PIXELS)) {
    throw new Error('照片回执格式错误')
  }
  if (!jpeg && item.format !== 'rgb565-rle') throw new Error('不支持的照片格式')
  if (typeof item.data !== 'string' || item.data.length > 2048) throw new Error('照片回执格式错误')
  const data = item.encoding === 'base64' ? decodeBase64(item.data) : item.encoding === 'hex' ? unhex(item.data) : undefined
  if (!data) throw new Error('不支持的照片编码')
  if (jpeg && (!data.length || data.length > 1500)) throw new Error('照片分段长度错误')
  return { id, index, total, width, height, uptime, data, jpeg }
}

export function readState(raw: WaterState, current: { hourly?: number[]; counters?: WaterCounters }) {
  const state = { ...raw } as WaterState
  if (raw.board !== 'DNESP32S3') delete state.board
  for (const key of ['camera', 'sd', 'saved'] as const) {
    if (!state.board || typeof raw[key] !== 'boolean') delete state[key]
  }
  const ota = state.board ? undefined : raw.ota
  if (!ota || ota.board !== 'water-s3-16-v1' || !Number.isInteger(ota.build) || ota.build < 1 ||
    ota.build > 2147483647 || typeof ota.ready !== 'boolean' || typeof ota.confirmed !== 'boolean') delete state.ota
  // 仿真关闭时固件不再上报这两段，界面要跟着收起，不能沿用旧值
  const sensors = parseSensors(raw.sensors)
  const intake = parseIntake(raw.intake)
  if (typeof raw.simulated === 'boolean') state.simulated = raw.simulated
  else delete state.simulated
  if (typeof raw.photos === 'boolean') state.photos = raw.photos
  else delete state.photos
  if (sensors) state.sensors = sensors
  else delete state.sensors
  if (intake) {
    if (intake.hourly) current.hourly = intake.hourly
    state.intake = current.hourly ? { ...intake, hourly: intake.hourly ?? current.hourly } : intake
  } else {
    current.hourly = undefined
    delete state.intake
  }
  if (state.counters) current.counters = state.counters
  // 计数没附带的报文沿用上一次的值，数据分析表不会闪断
  return current.counters ? { ...state, counters: current.counters } : state
}

export function photoReader(send: (action: ControlAction) => Promise<StateMessage>) {
  /** 设备保留的最近几张照片；旧固件没有回执，会按超时拒绝 */
  async function listPhotos(): Promise<PhotoSummary[]> {
    return parsePhotoList((await send({ action: 'photoList' })).photos)
  }

  /**
   * 取一张照片：不给 id 时设备先抓拍再回第一段，之后逐段请求直到取完。
   * 分段必须按序到达，编号或尺寸对不上就整张作废。
   */
  async function fetchPhoto(id?: number, onProgress?: (done: number, total: number) => void): Promise<WaterPhoto> {
    const chunks: Uint8Array[] = []
    let head: ReturnType<typeof parsePhotoChunk> | undefined
    let size = 0
    for (let index = 0; ; index += 1) {
      // 不给编号时固件先抓拍再回第一段；给了编号就按编号取，设备不会再拍一张
      const request: ControlAction = head
        ? { action: 'photo', id: head.id, index }
        : id === undefined
          ? { action: 'photo', index: 0 }
          : { action: 'photo', id, index: 0 }
      const message = await send(request)
      const chunk = parsePhotoChunk(message.photo)
      if (!head) {
        if (chunk.index !== 0) throw new Error('照片分段顺序错误')
        if (id !== undefined && chunk.id !== id) throw new Error('照片编号不一致')
        head = chunk
      } else if (
        chunk.id !== head.id || chunk.index !== index || chunk.total !== head.total ||
        chunk.width !== head.width || chunk.height !== head.height || chunk.jpeg !== head.jpeg || chunk.uptime !== head.uptime
      ) {
        throw new Error('照片分段不一致')
      }
      size += chunk.data.length
      if (chunk.jpeg && size > MAX_JPEG_BYTES) throw new Error('照片过大')
      chunks.push(chunk.data)
      onProgress?.(index + 1, head.total)
      if (index + 1 >= head.total) break
    }
    const data = new Uint8Array(size)
    let offset = 0
    for (const part of chunks) {
      data.set(part, offset)
      offset += part.length
    }
    return {
      id: head.id,
      uptime: head.uptime,
      width: head.width,
      height: head.height,
      format: head.jpeg ? 'jpeg' : 'rgb565-rle',
      pixels: head.jpeg ? await decodeCameraJpeg(data) : decodeRle565(data, head.width, head.height),
    }
  }

  return { listPhotos, fetchPhoto }
}

/**
 * 控制会话：独立于配网会话的蓝牙连接。沿用二维码密钥、每次连接重新生成的 challenge
 * 与 AES-256-GCM 信封，指令与状态都加密。密钥只存在于本次扫码会话，不落盘。
 */
export function createControlClient(ble: BleTransport, isNative = () => Capacitor.isNativePlatform()) {
  type Session = {
    deviceId: string
    payload: QrPayload
    challenge: string
    reader: FrameReader
    onState: (state: WaterState) => void
    onLost?: () => void
    /** 最近一次收到的累计计数；固件只在部分状态报文里附带 */
    counters?: WaterCounters
    /** 最近一次收到的 24 小时趋势；同样只在部分报文里附带 */
    hourly?: number[]
  }
  type Waiter = {
    resolve: (message: StateMessage) => void
    reject: (error: Error) => void
    timer: ReturnType<typeof setTimeout>
  }

  let session: Session | undefined
  const pending = new Map<string, Waiter>()

  function rejectPending(error: Error) {
    for (const [requestId, waiter] of pending) {
      clearTimeout(waiter.timer)
      waiter.reject(error)
      pending.delete(requestId)
    }
  }

  async function receive(current: Session, packet: DataView) {
    if (session !== current) return
    let raw: string | undefined
    try {
      raw = current.reader.push(packet)
    } catch {
      return
    }
    if (!raw) return
    try {
      const message = (await open(current.payload.token, `${current.payload.sn}:${current.challenge}:state`, raw)) as StateMessage
      if (session !== current) return
      if (message.state) {
        current.onState(readState(message.state, current))
      }
      const waiter = message.ack ? pending.get(message.ack) : undefined
      if (waiter && message.ack) {
        pending.delete(message.ack)
        clearTimeout(waiter.timer)
        if (message.error) waiter.reject(new Error(message.error))
        else waiter.resolve(message)
      }
    } catch {
      // 校验失败的通知直接丢弃，不影响会话。
    }
  }

  // 同一连接上的分片必须串行写入：两条消息的分片一旦交错，固件两条都会重组失败且不会有回执。
  let queue: Promise<unknown> = Promise.resolve()

  /** 下发一条指令，等设备回执；回执里带照片清单或分段时一并返回 */
  function send(action: ControlAction): Promise<StateMessage> {
    const current = session
    if (!current || !current.challenge) return Promise.reject(new ControlError('disconnected'))
    const run = queue.then(() => deliver(current, action))
    queue = run.then(() => {}, () => {})
    return run
  }

  async function deliver(current: Session, action: ControlAction): Promise<StateMessage> {
    if (session !== current) throw new ControlError('disconnected')
    const requestId = crypto.randomUUID()
    const message = await seal(current.payload.token, `${current.payload.sn}:${current.challenge}:control`, {
      requestId,
      ...action,
    })
    const waiter = new Promise<StateMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId)
        reject(new ControlError('timeout'))
      }, ACK_TIMEOUT_MS)
      pending.set(requestId, { resolve, reject, timer })
    })
    waiter.catch(() => {})
    try {
      for (const frame of frames(message)) await ble.write(current.deviceId, SERVICE, CONTROL, frame)
    } catch {
      const failed = pending.get(requestId)
      if (failed) {
        pending.delete(requestId)
        clearTimeout(failed.timer)
        failed.reject(new ControlError('send'))
      }
    }
    return waiter
  }

  const { listPhotos, fetchPhoto } = photoReader(send)

  async function disconnect() {
    const current = session
    session = undefined
    rejectPending(new ControlError('disconnected'))
    if (!current) return
    await ble.stopNotifications(current.deviceId, SERVICE, STATE).catch(() => {})
    await ble.disconnect(current.deviceId).catch(() => {})
  }

  async function connect(
    payload: QrPayload,
    signal: AbortSignal,
    onState: (state: WaterState) => void,
    onLost?: () => void,
  ) {
    if (!isNative()) throw new PairingError('platform')
    if (!/^[a-f0-9]{64}$/i.test(payload.token)) throw new PairingError('identity')
    await disconnect()
    let stage: 'permission' | 'discovery' | 'connection' | 'identity' = 'permission'
    try {
      await ble.initialize({ androidNeverForLocation: true })
      if (signal.aborted) throw new PairingError('cancelled')
      if (!(await ble.isEnabled())) throw new PairingError('disabled')
      stage = 'discovery'
      const discovered = await discoverDeviceId(ble, payload.sn, signal)
      if (signal.aborted) throw new PairingError('cancelled')
      const deviceId = discovered ?? (await ble.requestDevice({ services: [SERVICE] })).deviceId
      if (signal.aborted) throw new PairingError('cancelled')
      stage = 'connection'
      const current: Session = {
        deviceId,
        payload: { ...payload },
        challenge: '',
        reader: new FrameReader(),
        onState,
        onLost,
      }
      session = current
      await ble.connect(
        deviceId,
        () => {
          if (session !== current) return
          session = undefined
          rejectPending(new ControlError('disconnected'))
          current.onLost?.()
        },
        { timeout: 15000 },
      )
      if (signal.aborted) throw new PairingError('cancelled')
      stage = 'identity'
      const raw = await ble.read(deviceId, SERVICE, INFO)
      const info = JSON.parse(new TextDecoder().decode(raw))
      if (
        info?.v !== 1 ||
        info.sn !== payload.sn ||
        info.productId !== payload.productId ||
        typeof info.challenge !== 'string' ||
        !/^[a-f0-9]{32}$/i.test(info.challenge)
      ) {
        throw new PairingError('identity')
      }
      current.challenge = info.challenge
      await ble.startNotifications(deviceId, SERVICE, STATE, (packet) => {
        void receive(current, packet)
      })
      if (signal.aborted) throw new PairingError('cancelled')
      // 订阅后立即要一次状态，界面不必等心跳。
      void send({ action: 'status' }).catch(() => {})
    } catch (error) {
      await disconnect()
      throw error instanceof PairingError ? error : new PairingError(stage)
    }
  }

  return { connect, send, disconnect, listPhotos, fetchPhoto }
}

let client = createControlClient(BleClient)
export function configureControlClient(transport: BleTransport): void {
  void client.disconnect()
  client = createControlClient(transport, () => true)
}
export const connectControl: typeof client.connect = (...args) => client.connect(...args)
export const sendControl: typeof client.send = (...args) => client.send(...args)
export const disconnectControl: typeof client.disconnect = () => client.disconnect()
export const listPhotos: typeof client.listPhotos = (...args) => client.listPhotos(...args)
export const fetchPhoto: typeof client.fetchPhoto = (...args) => client.fetchPhoto(...args)
