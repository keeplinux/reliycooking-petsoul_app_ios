import { Capacitor, registerPlugin } from '@capacitor/core'
import type { QrPayload } from '../nav'
import { photoReader, readState, type ControlAction, type StateMessage, type WaterCounters, type WaterState } from './control'

type Owner = { account: string; sn: string }
type Transfer = Owner & { session: string }
type Progress = { session: string; offset: number; size: number }
export type Firmware = { board: string; build: number; size: number; sha256: string }
type Bridge = {
  pickOTA(options: Transfer): Promise<Firmware>
  startOTA(options: Transfer): Promise<void>
  addListener(event: 'otaProgress', listener: (value: Progress) => void): Promise<{ remove(): Promise<void> }>
  remember(options: Owner & { ip: string; token: string }): Promise<{ created: boolean }>
  forget(options: Owner): Promise<void>
  request(options: Owner & { session: string; command: ControlAction }): Promise<StateMessage>
  cancel(options: { session: string }): Promise<void>
}
const plugin = registerPlugin<Bridge>('WaterLAN')
export type UpgradeBridge = Omit<Bridge, 'remember' | 'forget'>
export const supportsLan = () => Capacitor.getPlatform() === 'ios'
// 同一时间只有一笔绑定能写入钥匙串，取消清理完成后才处理下一笔。
let writes = Promise.resolve()
function serialWrite(task: () => Promise<void>) {
  const run = writes.then(task)
  writes = run.catch(() => {})
  return run
}

export function rememberWater(
  options: Owner & { ip: string; token: string },
  signal: AbortSignal,
  commit: () => void,
  bridge: Pick<Bridge, 'remember' | 'forget'> = plugin,
) {
  return serialWrite(async () => {
    if (signal.aborted) return
    const { created } = await bridge.remember(options)
    if (signal.aborted) {
      if (created) await bridge.forget({ account: options.account, sn: options.sn })
      return
    }
    commit()
  })
}

export const forgetWater = (options: Owner) => serialWrite(() => plugin.forget(options))

// 每个页面独占一个会话。原生层验证每条回执，控制动作不重发，也不回退到蓝牙。
export function createLanControl(owner: Owner, bridge: Pick<Bridge, 'request' | 'cancel'> = plugin) {
  const session = crypto.randomUUID()
  const cache: { hourly?: number[]; counters?: WaterCounters } = {}
  let publish: ((state: WaterState) => void) | undefined
  let lost: (() => void) | undefined
  let queue = Promise.resolve()
  let pending = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let stopped = false

  async function disconnectControl() {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    if (pending) await bridge.cancel({ session }).catch(() => {})
  }

  function sendControl(command: ControlAction) {
    pending++
    const run = queue.then(async () => {
      if (stopped || !publish) throw new Error('局域网连接已结束')
      let message: StateMessage
      try {
        message = await bridge.request({ ...owner, session, command })
        if (stopped) throw new Error()
        if (message.state) {
          const state = message.state
          if (!Number.isFinite(state.uptime) ||
            [state.tankLow, state.dirtyFull, state.pump, state.flow, state.drainOpen, state.alarm, state.draining]
              .some(value => typeof value !== 'boolean')) throw new Error()
          publish(readState(state, cache))
        } else if (!message.error && command.action !== 'photo' && command.action !== 'photoList') throw new Error()
      } catch {
        if (!stopped) {
          void disconnectControl()
          lost?.()
        }
        throw new Error('未收到局域网回执，请重新连接并核对设备状态')
      }
      if (message.error) throw new Error('设备未能执行，请检查设备状态')
      return message
    }).finally(() => { pending-- })
    queue = run.then(() => {}, () => {})
    return run
  }

  async function connectControl(payload: QrPayload, signal: AbortSignal, onState: (state: WaterState) => void, onLost?: () => void) {
    if (signal.aborted || payload.sn !== owner.sn || !owner.account) throw new Error('请核对设备绑定')
    signal.addEventListener('abort', () => void disconnectControl(), { once: true })
    publish = onState
    lost = onLost
    await sendControl({ action: 'status' })
    if (stopped) return
    timer = setInterval(() => {
      if (!pending && !document.hidden) void sendControl({ action: 'status' }).catch(() => {})
    }, 2000)
  }
  return { connectControl, disconnectControl, sendControl, ...photoReader(sendControl) }
}

// 文件和进度只属于本次选择。提交后即使应答丢失也只查状态，绝不重发。
export function createUpgrade(owner: Owner, bridge: UpgradeBridge = plugin) {
  const transfer = { ...owner, session: crypto.randomUUID() }
  const statusSession = crypto.randomUUID()
  let closed = false

  async function status() {
    const reply = await bridge.request({ ...owner, session: statusSession, command: { action: 'status' } })
    if (reply.error || !reply.state) throw { code: 'UNREACHABLE' }
    return readState(reply.state, {}).ota
  }

  async function start(target: Firmware, progress: (offset: number) => void) {
    const ota = await status()
    if (closed) throw { code: 'CANCELLED' }
    if (!ota || ota.board !== target.board) throw { code: 'UNAVAILABLE' }
    if (ota.build >= target.build) throw { code: 'VERSION' }
    if (!ota.confirmed || !ota.ready) throw { code: 'BUSY' }
    const handle = await bridge.addListener('otaProgress', event => {
      if (!closed && event.session === transfer.session && event.size === target.size &&
        Number.isInteger(event.offset) && event.offset >= 0 && event.offset <= target.size) progress(event.offset)
    })
    try {
      if (closed) throw { code: 'CANCELLED' }
      await bridge.startOTA(transfer)
    } catch (error) {
      if ((error as { code?: string })?.code !== 'COMMIT_UNKNOWN') throw error
    } finally {
      await handle.remove().catch(() => {})
    }
  }

  function close() {
    if (closed) return
    closed = true
    void bridge.cancel({ session: transfer.session }).catch(() => {})
    void bridge.cancel({ session: statusSession }).catch(() => {})
  }

  return { pick: () => bridge.pickOTA(transfer), start, status, close }
}
