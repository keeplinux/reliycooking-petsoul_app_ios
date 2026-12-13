import type { QrPayload } from '../nav'
import { CONFIG, CONTROL, FrameReader, frames, hex, INFO, open, seal, SERVICE, STATE, STATUS } from './deviceProtocol'
import { createHardwareClient, type BleTransport } from './hardware'
import { createControlClient } from './control'

const randomHex = (size: number) => hex(crypto.getRandomValues(new Uint8Array(size)))
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** 一台用了三周的设备：加水 126 次、排水 33 次、换水 25 次、流动水累计 5 小时 12 分 */
const initialCounters = {
  pumpRuns: 126,
  pumpSeconds: 1250,
  drainRuns: 33,
  drainSeconds: 1980,
  flowSeconds: 18775,
  exchanges: 25,
}

/** 设备扫描到的 WiFi：与固件一致，同名只留信号最强的一个 */
const networks = [
  { ssid: 'Home_2.4G', rssi: -41, secure: true },
  { ssid: 'Guest', rssi: -55, secure: false },
  { ssid: '客厅WiFi', rssi: -63, secure: true },
  { ssid: 'TP-LINK_5G', rssi: -78, secure: true },
]

type ControlCommand = {
  action?: string
  requestId?: string
  seconds?: number
  on?: boolean
  open?: boolean
  mode?: string
  drainSeconds?: number
  fillSeconds?: number
}

type ProvisionRequest = { requestId?: string; ssid?: string; password?: string }

/** 一条蓝牙链路：每次连接重新生成 challenge，分片与通知各自独立 */
type Link = {
  challenge: string
  reader: FrameReader
  state: Set<(packet: DataView) => void>
  status?: (packet: DataView) => void
  connected: boolean
}

/**
 * 模拟饮水机：只替代蓝牙外设，身份比对、分片、加密信封与回执校验全部走真实流程。
 * 状态机、累计计数与上报节奏照固件实现：指令回执与每 5 秒的状态报文附带计数，
 * 其余状态变化不带。计数只在本次会话内累计，重新进入即回到初始值。
 */
export function createSimDevice() {
  const payload: QrPayload = { productId: 'smart-water', sn: 'SIM-WATER-01', mac: '', token: randomHex(32) }
  const device = {
    counters: { ...initialCounters },
    state: {
      tankLow: false,
      dirtyFull: false,
      alarm: false,
      pump: false,
      flow: false,
      draining: false,
      drainOpen: false,
      light: 'green',
      lightOverride: null as string | null,
      wifi: null as string | null,
      uptime: 0,
    },
    exchange: null as 'draining' | 'filling' | null,
    startedAt: Date.now() - 3725 * 1000,
    ticks: 0,
  }
  const links: Link[] = []
  let heartbeat: ReturnType<typeof setInterval> | undefined

  const snapshot = (withCounters: boolean) => ({
    ...device.state,
    uptime: Math.floor((Date.now() - device.startedAt) / 1000),
    exchange: device.exchange,
    ...(withCounters ? { counters: { ...device.counters } } : {}),
  })

  const send = async (link: Link, characteristic: string, aad: string, message: unknown) => {
    if (!link.connected) return
    const sealed = await seal(payload.token, aad, message)
    const targets = characteristic === STATE ? [...link.state] : link.status ? [link.status] : []
    for (const frame of frames(sealed)) for (const target of targets) target(frame)
  }

  const stateAad = (link: Link) => `${payload.sn}:${link.challenge}:state`

  const pushState = (withCounters: boolean) => {
    for (const link of links) {
      void send(link, STATE, stateAad(link), { v: 1, state: snapshot(withCounters), ack: null, error: null })
    }
  }

  const startHeartbeat = () => {
    if (heartbeat) return
    heartbeat = setInterval(() => {
      device.ticks += 1
      if (device.state.flow) device.counters.flowSeconds += 1
      if (device.state.drainOpen) device.counters.drainSeconds += 1
      if (device.ticks % 5 === 0) pushState(true)
    }, 1000)
  }

  const stopHeartbeat = () => {
    if (!heartbeat) return
    clearInterval(heartbeat)
    heartbeat = undefined
  }

  const handleControl = async (link: Link, command: ControlCommand) => {
    const s = device.state
    let error: string | null = null
    switch (command.action) {
      case 'status':
        break
      case 'pump': {
        const seconds = command.seconds ?? 10
        device.counters.pumpRuns += 1
        device.counters.pumpSeconds += seconds
        s.pump = true
        setTimeout(() => { s.pump = false; pushState(false) }, seconds * 1000)
        break
      }
      case 'flow':
        if (device.exchange && command.on) error = '换水进行中，暂不能开启流动水'
        else s.flow = command.on === true
        break
      case 'drain':
        if (device.exchange && command.open) error = '换水进行中，暂不能手动开排水阀'
        else {
          s.drainOpen = command.open === true
          if (command.open) device.counters.drainRuns += 1
        }
        break
      case 'light':
        s.lightOverride = command.mode ?? null
        s.light = !command.mode || command.mode === 'auto' ? 'green' : command.mode
        break
      case 'exchange': {
        if (device.exchange) { error = '换水已在进行中'; break }
        const drainSeconds = command.drainSeconds ?? 60
        const fillSeconds = command.fillSeconds ?? 20
        device.exchange = 'draining'
        s.draining = true
        device.counters.exchanges += 1
        device.counters.drainRuns += 1
        device.counters.drainSeconds += drainSeconds
        setTimeout(() => {
          device.exchange = 'filling'
          s.draining = false
          s.pump = true
          device.counters.pumpRuns += 1
          device.counters.pumpSeconds += fillSeconds
          pushState(false)
        }, drainSeconds * 1000)
        setTimeout(() => {
          device.exchange = null
          s.pump = false
          pushState(false)
        }, (drainSeconds + fillSeconds) * 1000)
        break
      }
      case 'wifiScan':
        await send(link, STATE, stateAad(link), {
          v: 1,
          scan: { requestId: command.requestId, networks, error: null },
        })
        return
      default:
        error = '设备不支持该指令'
    }
    await send(link, STATE, stateAad(link), {
      v: 1,
      state: snapshot(true),
      ack: command.requestId ?? null,
      error,
    })
  }

  const handleProvision = async (link: Link, request: ProvisionRequest) => {
    const ssid = request.ssid ?? ''
    const joined = ssid.length > 0 && (request.password?.length ?? 0) >= 8
    await wait(1200)
    if (joined) device.state.wifi = '192.168.31.42'
    await send(link, STATUS, `${payload.sn}:${link.challenge}:response`, {
      requestId: request.requestId,
      ssid,
      ...(joined ? { status: 'connected', ip: '192.168.31.42' } : { status: 'failed' }),
    })
  }

  const createLink = (): BleTransport => {
    const link: Link = { challenge: '', reader: new FrameReader(), state: new Set(), connected: false }
    links.push(link)
    return {
      initialize: async () => {},
      isEnabled: async () => true,
      requestDevice: async () => ({ deviceId: 'sim-water' }),
      requestLEScan: async (_options, callback) => {
        callback({ device: { deviceId: 'sim-water', name: `SF-${payload.sn}` }, localName: `SF-${payload.sn}`, rssi: -52 })
      },
      stopLEScan: async () => {},
      connect: async () => {
        await wait(350)
        link.challenge = randomHex(16)
        link.reader = new FrameReader()
        link.state.clear()
        link.status = undefined
        link.connected = true
        startHeartbeat()
      },
      disconnect: async () => {
        link.connected = false
        link.state.clear()
        link.status = undefined
        if (!links.some(item => item.connected)) stopHeartbeat()
      },
      read: async (_id, service, characteristic) => {
        if (service !== SERVICE || characteristic !== INFO) throw new Error('模拟设备没有这个特征')
        await wait(300)
        const bytes = new TextEncoder().encode(JSON.stringify({
          v: 1, sn: payload.sn, productId: payload.productId, challenge: link.challenge,
        }))
        return new DataView(bytes.buffer)
      },
      readRssi: async () => -52,
      startNotifications: async (_id, service, characteristic, callback) => {
        if (service !== SERVICE) throw new Error('模拟设备没有这个服务')
        if (characteristic === STATE) link.state.add(callback)
        else if (characteristic === STATUS) link.status = callback
        else throw new Error('模拟设备没有这个特征')
      },
      stopNotifications: async (_id, _service, characteristic) => {
        if (characteristic === STATE) link.state.clear()
        if (characteristic === STATUS) link.status = undefined
      },
      write: async (_id, service, characteristic, packet) => {
        if (service !== SERVICE) throw new Error('模拟设备没有这个服务')
        await wait(16)
        const raw = link.reader.push(packet)
        if (!raw) return
        if (characteristic === CONTROL) {
          const command = await open(payload.token, `${payload.sn}:${link.challenge}:control`, raw) as ControlCommand
          await handleControl(link, command)
        } else if (characteristic === CONFIG) {
          const request = await open(payload.token, `${payload.sn}:${link.challenge}:request`, raw) as ProvisionRequest
          await handleProvision(link, request)
        } else throw new Error('模拟设备没有这个特征')
      },
    }
  }

  const controlClient = createControlClient(createLink(), () => true)
  return {
    payload,
    client: createHardwareClient(createLink(), () => true),
    control: {
      connectControl: controlClient.connect,
      sendControl: controlClient.send,
      disconnectControl: controlClient.disconnect,
      listPhotos: controlClient.listPhotos,
      fetchPhoto: controlClient.fetchPhoto,
    },
  }
}
