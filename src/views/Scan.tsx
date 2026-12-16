import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  Bluetooth, Check, CircleAlert, CircleCheckBig, Eye, EyeOff, Image as ImageIcon,
  LoaderCircle, Lock, Mic, MicOff, QrCode, RefreshCw, TriangleAlert, Wifi,
} from 'lucide-react'
import { useApp } from '../appContext'
import { TopBar } from '../components/TopBar'
import { products } from '../catalog'
import { scanDeviceQr, readQrImage } from '../platform/scanner'
import * as hardware from '../platform/hardware'
import { createLanControl, rememberWater, supportsLan } from '../platform/waterLan'
import * as control from '../platform/control'
import type { WaterState } from '../platform/control'
import type { createWaterDemo } from '../platform/pairingDemo'
import type { createSimDevice } from '../platform/simDevice'
import { WaterUpgrade } from '../components/WaterUpgrade'
import { ControlDataPanel } from '../components/ControlDataPanel'
import { ControlIntakePanel } from '../components/ControlIntakePanel'
import { ControlPhotoPanel, type PhotoEntry } from '../components/ControlPhotoPanel'
import { photoToDataUrl } from '../platform/waterPhoto'
import { startSpeech, type SpeechHandle } from '../platform/speech'
import { parseVoiceCommand, type VoiceIntent } from '../platform/voiceCommand'
import { appendOperation, readOperations, replaceOperations, type OperationRecord } from '../operationLog'
import { bleSteps, isFiveGhzSsid, provisionSteps, parseQrPayload, wifiIssue } from '../provisioning'
import type { ProvisionResult, QrPayload } from '../provisioning'
import type { PlanetRoute, ProvisionSource } from '../nav'

type ControlApi = Pick<typeof control, 'connectControl' | 'sendControl' | 'disconnectControl' | 'listPhotos' | 'fetchPhoto'>
type Demo = Awaited<ReturnType<typeof createWaterDemo>>
type Sim = ReturnType<typeof createSimDevice>
type Session = {
  payload: QrPayload
  demo?: Demo
  /** 模拟饮水机：自带蓝牙外设与控制客户端，数据仅用于体验 */
  sim?: Sim
  lan?: boolean
  owned: boolean
}
type Phase =
  | { name: 'scan' }
  | { name: 'ble'; session: Session }
  | { name: 'wifi'; session: Session }
  | { name: 'control'; session: Session }
  | { name: 'upgrade'; session: Session; ota: NonNullable<WaterState['ota']> }
  | { name: 'provision'; session: Session }
  | { name: 'success'; session: Session; result: ProvisionResult }
  | { name: 'error'; session: Session; error: hardware.PairingError }

const labels = ['扫码识别', '蓝牙连接', 'WiFi 配网', '确认绑定']
const canDemo = import.meta.env.DEV || import.meta.env.VITE_PROVISION_DEMO === '1'

export function ScanView({ startLan, initialPayload, expectProductId, returnTo }: {
  startLan?: boolean
  initialPayload?: QrPayload
  source?: ProvisionSource
  expectProductId?: string
  returnTo?: PlanetRoute
}) {
  const { navigate, devices, addDevice, account } = useApp()
  const [phase, setPhase] = useState<Phase>({ name: 'scan' })
  const [stepIndex, setStepIndex] = useState(0)
  const [scanError, setScanError] = useState<string | null>(null)
  const [recognizing, setRecognizing] = useState(false)
  const [manual, setManual] = useState(false)
  const [ssid, setSsid] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [wifiError, setWifiError] = useState<string | null>(null)
  const [controlState, setControlState] = useState<WaterState | null>(null)
  const [controlError, setControlError] = useState<string | null>(null)
  const [controlBusy, setControlBusy] = useState(false)
  const [operations, setOperations] = useState<OperationRecord[]>(() => readOperations(account?.id))
  const [networks, setNetworks] = useState<hardware.WifiNetwork[] | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanNote, setScanNote] = useState<string | null>(null)
  const [scanRound, setScanRound] = useState(0)
  const [photos, setPhotos] = useState<PhotoEntry[]>([])
  const [photoSelected, setPhotoSelected] = useState<number | null>(null)
  const [photoBusy, setPhotoBusy] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [photoUnsupported, setPhotoUnsupported] = useState(false)
  const photoProbed = useRef(false)
  const [simSupported, setSimSupported] = useState(false)
  const operation = useRef<AbortController | null>(null)
  const activeClient = useRef<Pick<typeof hardware, 'connectDevice' | 'disconnectDevice' | 'provisionDevice'> | null>(null)
  const activeControl = useRef<ControlApi | null>(null)
  const expected = initialPayload?.productId ?? expectProductId
  const demo = phase.name === 'scan' ? undefined : phase.session.demo
  const sim = phase.name === 'scan' ? undefined : phase.session.sim

  function cancel() {
    operation.current?.abort()
    operation.current = null
    void activeClient.current?.disconnectDevice()
    activeClient.current = null
    void activeControl.current?.disconnectControl()
    activeControl.current = null
  }

  /** 模拟设备的操作记录单独存放，不混进真实设备的历史 */
  function operationsScope(session?: Session): string | undefined {
    return session?.sim ? `${account?.id ?? ''}#sim` : account?.id
  }

  /** 首次进入模拟设备时放几条演示记录，之后按实际下发继续累积 */
  function sessionOperations(session: Session): OperationRecord[] {
    const scope = operationsScope(session)
    const existing = readOperations(scope)
    if (!session.sim || existing.length > 0) return existing
    const now = Date.now()
    const { sn } = session.payload
    return replaceOperations([
      { at: now - 5 * 60_000, sn, label: '加水 10 秒', source: 'button', ok: true },
      { at: now - 40 * 60_000, sn, label: '灯光：琥珀', source: 'voice', ok: true },
      { at: now - 3 * 3_600_000, sn, label: '启动换水（排水 60 秒后补水 20 秒）', source: 'button', ok: true },
      { at: now - 5 * 3_600_000, sn, label: '开启流动水', source: 'button', ok: false },
      { at: now - 26 * 3_600_000, sn, label: '加水 10 秒', source: 'voice', ok: true },
      { at: now - 30 * 3_600_000, sn, label: '关闭流动水', source: 'button', ok: true },
    ], scope)
  }
  useEffect(() => cancel, [])

  const enterLan = useEffectEvent(() => {
    if (startLan && initialPayload && account) void openControl({ payload: initialPayload, lan: true, owned: true })
  })
  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) enterLan() })
    return () => { active = false }
  }, [startLan, initialPayload?.sn, account?.id])

  const suggest = useEffectEvent((networks: hardware.WifiNetwork[], previous?: string | null) => {
    if (manual) return
    const secure = networks.filter(n => n.secure && n.ssid.trim())
    setSsid((secure.find(n => n.ssid === previous) ?? secure[0])?.ssid ?? '')
  })
  const previousSsid = phase.name === 'wifi' && phase.session.owned
    ? devices.find(d => d.sn === phase.session.payload.sn)?.wifiSsid : null
  // 进入配网页后让设备搜索附近 WiFi：iOS 不允许 App 扫描，只能由设备扫描后加密回传。
  const wifiScanner = phase.name === 'wifi' ? (phase.session.sim?.client ?? hardware) : null
  useEffect(() => {
    if (phase.name !== 'wifi' || demo || !wifiScanner) return
    const controller = new AbortController()
    void (async () => {
      try {
        const result = await wifiScanner.scanWifi(controller.signal)
        if (controller.signal.aborted) return
        suggest(result.networks, previousSsid)
        setNetworks(result.networks)
        setScanNote(result.error)
      } catch {
        if (controller.signal.aborted) return
        setNetworks([])
        setScanNote('搜索失败，可手动输入 WiFi 名称')
      } finally {
        if (!controller.signal.aborted) setScanning(false)
      }
    })()
    return () => controller.abort()
  }, [phase.name, demo, wifiScanner, scanRound, previousSsid])

  function rescan() {
    setNetworks(null)
    setScanNote(null)
    setPassword('')
    setScanning(true)
    setScanRound((value) => value + 1)
  }

  function reset() {
    cancel()
    setPhase({ name: 'scan' })
    setScanError(null)
    setRecognizing(false)
    setManual(false)
    setSsid('')
    setPassword('')
    setShowPassword(false)
    setWifiError(null)
    setNetworks(null)
    setScanNote(null)
    setScanning(false)
  }

  function finish() {
    cancel()
    navigate(returnTo ?? { name: 'home' })
  }

  function fail(session: Session, error: unknown) {
    setShowPassword(false)
    setPassword('')
    setPhase({ name: 'error', session, error: error instanceof hardware.PairingError ? error : new hardware.PairingError('connection') })
  }

  async function connect(session: Session) {
    cancel()
    const client = session.sim?.client ?? session.demo?.client ?? hardware
    activeClient.current = client
    const controller = new AbortController()
    operation.current = controller
    const { signal } = controller
    setStepIndex(0)
    setPhase({ name: 'ble', session })
    try {
      await client.connectDevice(session.payload, signal, step => {
        if (!signal.aborted) setStepIndex(step)
      }, () => {
        if (!signal.aborted) fail(session, new hardware.PairingError('disconnected'))
      })
      if (!signal.aborted) {
        setPhase({ name: 'wifi', session })
        // 配网页一进来就由设备搜索 WiFi；模拟体验不扫描
        setScanning(!session.demo)
        setNetworks(null)
        setScanNote(null)
      }
    } catch (error) {
      if (!signal.aborted) fail(session, error)
    }
  }

  /** 扫码后建立独立的控制会话：先断开配网会话，再按序列号自动连接。 */
  async function openControl(session: Session) {
    cancel()
    const controller = new AbortController()
    operation.current = controller
    const client = session.lan
      ? createLanControl({ account: account?.id ?? '', sn: session.payload.sn })
      // 蓝牙底层可复用，界面会话单独标识，避免异步解码结果跨设备显示。
      : session.sim?.control ?? { ...control }
    activeControl.current = client
    setControlState(null)
    setControlError(null)
    setControlBusy(false)
    setPhotos([])
    setPhotoSelected(null)
    setPhotoBusy(null)
    setPhotoError(null)
    setPhotoUnsupported(false)
    photoProbed.current = false
    setSimSupported(false)
    setOperations(sessionOperations(session))
    setPhase({ name: 'control', session })
    try {
      await client.connectControl(session.payload, controller.signal, state => {
        if (controller.signal.aborted) return
        setControlState(state)
        // 固件上报了仿真标记就说明支持开关；旧固件没有这个字段
        if (state.simulated !== undefined) setSimSupported(true)
        // 照片按能力位判断：支持才读清单，不支持就直接提示升级，不靠超时去猜
        if (state.photos === true) {
          setPhotoUnsupported(false)
          if (!photoProbed.current) {
            photoProbed.current = true
            void refreshPhotos(client, state.board !== 'DNESP32S3')
          }
        } else {
          setPhotoUnsupported(true)
        }
      }, () => {
        if (!controller.signal.aborted) fail(session, new hardware.PairingError('disconnected'))
      })
    } catch (error) {
      if (!controller.signal.aborted) fail(session, error)
    }
  }

  /**
   * 照片请求失败时的文案。是否支持由状态里的能力位决定，超时只算可重试的错误：
   * 链路抖动时不能把固件误判成不支持，否则抓拍入口会被锁死。
   */
  function photoFailure(error: unknown): string {
    if (error instanceof control.ControlError && error.code === 'timeout') return '设备没有回应照片请求，可重试'
    return error instanceof Error ? error.message : '照片读取失败，请重试'
  }

  /** 设备明确回「不支持」才收起源码提示；其余错误照常显示，可重试 */
  function reportPhotoError(error: unknown) {
    const message = photoFailure(error)
    if (message.includes('不支持')) setPhotoUnsupported(true)
    else setPhotoError(message)
  }

  /** 只有合成图自动预览，摄像头照片须手动选择 */
  async function refreshPhotos(client: ControlApi, previewLatest: boolean) {
    setPhotoError(null)
    setPhotoBusy('正在读取照片清单…')
    try {
      const list = await client.listPhotos()
      if (activeControl.current !== client) return
      const entries = [...list]
        .sort((a, b) => b.id - a.id)
        .map((item) => ({ id: item.id, uptime: item.uptime, width: item.width, height: item.height }))
      setPhotos(entries)
      setPhotoBusy(null)
      if (previewLatest && entries.length > 0) void loadPhoto(entries[0].id, client)
    } catch (error) {
      if (activeControl.current !== client) return
      setPhotoBusy(null)
      reportPhotoError(error)
    }
  }

  /** 取回一张已存在的照片并解码成图片 */
  async function loadPhoto(id: number, client = activeControl.current) {
    if (!client) return
    setPhotoError(null)
    setPhotoSelected(id)
    if (photos.some(entry => entry.id === id && entry.format === 'jpeg' && entry.url)) return
    setPhotoBusy('正在取回照片…')
    try {
      const photo = await client.fetchPhoto(id, (done, total) => activeControl.current === client && setPhotoBusy(`正在取回照片 ${done}/${total}…`))
      if (activeControl.current !== client) return
      const url = photoToDataUrl(photo)
      setPhotos((current) => current.map((entry) => (entry.id === id ? { ...entry, url, format: photo.format, width: photo.width, height: photo.height } : entry)))
      setPhotoBusy(null)
    } catch (error) {
      if (activeControl.current !== client) return
      setPhotoBusy(null)
      reportPhotoError(error)
    }
  }

  /** 让设备现场抓拍并取回；不给 id 时固件先抓拍再回第一段 */
  async function capturePhoto() {
    const client = activeControl.current
    if (!client) return
    setPhotoError(null)
    setPhotoBusy('正在抓拍…')
    try {
      const photo = await client.fetchPhoto(undefined, (done, total) => {
        if (activeControl.current === client && total > 1) setPhotoBusy(`正在取回照片 ${done}/${total}…`)
      })
      if (activeControl.current !== client) return
      const url = photoToDataUrl(photo)
      const entry: PhotoEntry = { id: photo.id, uptime: photo.uptime, url, format: photo.format, width: photo.width, height: photo.height }
      setPhotos((current) => [entry, ...current.filter((item) => item.id !== photo.id)].slice(0, photo.format === 'jpeg' ? 6 : 8))
      setPhotoSelected(photo.id)
      setPhotoBusy(null)
      // 读回本次保存结果，蓝牙在照片传输时会暂时抑制状态心跳。
      if (photo.format === 'jpeg') void client.sendControl({ action: 'status' }).catch(() => {})
    } catch (error) {
      if (activeControl.current !== client) return
      setPhotoBusy(null)
      reportPhotoError(error)
    }
  }

  async function act(action: control.ControlAction, source: 'button' | 'voice' = 'button') {
    const client = activeControl.current
    if (!client || !controlState) return
    setControlError(null)
    setControlBusy(true)
    const session = phase.name === 'scan' ? undefined : phase.session
    const sn = session?.payload.sn ?? ''
    const scope = operationsScope(session)
    const label = controlState.board && action.action === 'light'
      ? action.mode === 'off' ? '关闭指示灯' : '打开指示灯'
      : control.describeAction(action)
    try {
      await client.sendControl(action)
      if (activeControl.current !== client) return
      setOperations(appendOperation({ sn, label, source, ok: true }, scope))
    } catch (error) {
      if (activeControl.current !== client) return
      if (!operation.current?.signal.aborted) {
        setControlError(error instanceof Error ? error.message : '指令发送失败，请重试')
      }
      setOperations(appendOperation({ sn, label, source, ok: false }, scope))
    } finally {
      if (activeControl.current === client) setControlBusy(false)
    }
  }

  async function recognize(file?: File, simulate = false) {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setRecognizing(true)
    setScanError(null)
    try {
      let experience: Demo | undefined
      if (canDemo && simulate) {
        experience = await (await import('../platform/pairingDemo')).createWaterDemo()
        file = experience.image
      }
      const raw = file ? await readQrImage(file) : await scanDeviceQr()
      if (controller.signal.aborted) return
      const payload = parseQrPayload(raw)
      if (!payload) throw new Error('无法识别设备，请扫描硅宠设备底部的机身二维码')
      if (expected && payload.productId !== expected) throw new Error('二维码型号与当前设备不匹配')
      if (initialPayload && payload.sn !== initialPayload.sn) throw new Error('序列号不匹配，请扫描这台待配网设备的机身码')
      const existing = devices.find(device => device.sn === payload.sn)
      if (!experience && existing && existing.productId !== payload.productId) throw new Error('序列号与已登记的设备型号不一致')
      setRecognizing(false)
      void connect({ payload, demo: experience, owned: !experience && existing?.status === 'bound' })
    } catch (error) {
      if (controller.signal.aborted) return
      operation.current = null
      setRecognizing(false)
      setScanError(simulate ? '模拟设备初始化失败，请重试' : error instanceof Error ? error.message : '扫码失败，请重试')
    }
  }

  /** 进入模拟饮水机的控制页：数据来自自带的模拟外设，不触碰真实设备 */
  async function openSimControl() {
    if (operation.current) return
    setScanError(null)
    setRecognizing(true)
    try {
      const device = (await import('../platform/simDevice')).createSimDevice()
      setRecognizing(false)
      void openControl({ payload: device.payload, sim: device, owned: false })
    } catch {
      setRecognizing(false)
      setScanError('模拟设备初始化失败，请重试')
    }
  }

  async function submit(session: Session, simulateFailure = false) {
    const client = activeClient.current
    const signal = operation.current?.signal
    if (!client || !signal || signal.aborted) return
    const network = session.demo?.ssid ?? ssid
    const credential = session.demo?.password ?? password
    const issue = wifiIssue(network, credential)
    if (issue) { setWifiError(issue); return }
    if (simulateFailure) session.demo?.simulateFailure()
    setShowPassword(false)
    setPassword('')
    setStepIndex(0)
    setPhase({ name: 'provision', session })
    try {
      const { payload } = session
      const result = await client.provisionDevice(payload, network, credential, signal, step => {
        if (!signal.aborted) setStepIndex(step)
      })
      if (signal.aborted) return
      if (!session.demo && !session.sim) {
        const register = () => addDevice({
          productId: payload.productId, sn: payload.sn, mac: payload.mac,
          wifiSsid: result.ssid, status: 'bound', source: 'scan',
        })
        const local = supportsLan() && payload.productId === 'smart-water' && account
        if (local) {
          try {
            await rememberWater({ account: local.id, sn: payload.sn, ip: result.ip, token: payload.token }, signal, register)
          } catch {
            if (!signal.aborted) {
              reset()
              setScanError('设备已联网，但无法保存局域网凭据。请确认使用家庭局域网，然后重新扫码。')
            }
            return
          }
          if (!signal.aborted) void openControl({ payload: { ...payload, token: '' }, owned: true, lan: true })
          return
        }
        register()
      }
      setPhase({ name: 'success', session, result })
    } catch (error) {
      if (!signal.aborted) fail(session, error)
    }
  }

  if (phase.name === 'upgrade') {
    return <WaterUpgrade account={account?.id ?? ''} sn={phase.session.payload.sn} current={phase.ota}
      onBack={() => void openControl(phase.session)} />
  }

  const lan = phase.name !== 'scan' && !!phase.session.lan
  const current = phase.name === 'scan' ? 0 : phase.name === 'ble' || phase.name === 'control' ? 1 :
    phase.name === 'success' ? 3 : phase.name === 'error' && !['profile', 'network', 'timeout', 'invalid', 'send'].includes(phase.error.code) ? 1 : 2
  return (
    <>
      <TopBar title={lan ? '饮水舱控制' : '扫码配网'} onBack={lan || phase.name === 'scan' || phase.name === 'success' ? finish : reset} />
      {!lan && <StepBar labels={labels} current={current} completed={phase.name === 'success'} />}
      <main className="flex flex-1 flex-col items-center gap-4 overflow-y-auto p-4 safe-bottom">
        {demo && <Notice text="模拟体验 · 无需真实设备和 WiFi 密码，不会绑定到账号" />}
        {sim && <Notice text="模拟饮水机 · 数据仅用于体验，不会绑定到账号" />}
        {scanError && <p role="alert" className="m-0 text-sm text-red-800">{scanError}</p>}
        {phase.name === 'scan' && <>
          {initialPayload && <Notice text={`请扫描待配网设备的机身码，序列号 ${initialPayload.sn}`} />}
          <ScanPanel recognizing={recognizing} onStart={() => void recognize()} onImage={file => void recognize(file)} expectProductId={expected} />
          {canDemo && !initialPayload && (!expected || expected === 'smart-water') && <>
            <button type="button" disabled={recognizing} onClick={() => void recognize(undefined, true)}
              className="flex min-h-12 w-full max-w-sm items-center justify-center gap-2 rounded-xl bg-amber-50 text-sm font-medium text-amber-900">
              <Bluetooth size={16} /> 模拟连接饮水舱
            </button>
            <button type="button" disabled={recognizing} onClick={() => void openSimControl()}
              className="flex min-h-12 w-full max-w-sm items-center justify-center gap-2 rounded-xl bg-amber-50 text-sm font-medium text-amber-900">
              <Bluetooth size={16} /> 模拟饮水机 · 体验数据
            </button>
          </>}
        </>}
        {phase.name === 'ble' && <SessionPanel title="设备蓝牙连接"
          hint={demo ? '正在校验模拟饮水舱的身份' : '正在按序列号查找设备，请保持手机靠近饮水舱'}
          payload={phase.session.payload} stepIndex={stepIndex} steps={bleSteps} />}
        {phase.name === 'wifi' && <WifiPanel payload={phase.session.payload}
          demo={demo} ssid={ssid} password={password} showPassword={showPassword} error={wifiError}
          suggested={!!ssid && !manual} networks={networks} scanning={scanning} scanNote={scanNote}
          onSsidChange={value => { if (value !== ssid) setPassword(''); setManual(true); setSsid(value); setWifiError(null) }}
          onPasswordChange={value => { setPassword(value); setWifiError(null) }}
          onToggleShow={() => setShowPassword(value => !value)}
          onPick={value => { if (value !== ssid) setPassword(''); setManual(true); setSsid(value); setWifiError(null) }}
          onRescan={rescan}
          onSubmit={() => void submit(phase.session)} onFail={() => void submit(phase.session, true)}
          onControl={demo ? undefined : () => void openControl(phase.session)} />}
        {phase.name === 'control' && <ControlPanel lan={lan} payload={phase.session.payload} state={controlState}
          error={controlError} busy={controlBusy || !controlState} operations={operations} simSupported={simSupported}
          photo={{
            entries: photos, selectedId: photoSelected, busy: photoBusy,
            error: photoError, unsupported: photoUnsupported,
            onCapture: () => void capturePhoto(), onSelect: (id) => void loadPhoto(id),
          }}
          onUpgrade={() => {
            if (lan && controlState?.ota && account) {
              cancel()
              setPhase({ name: 'upgrade', session: phase.session, ota: controlState.ota })
            }
          }}
          onAction={(action, source) => void act(action, source)}
          onToggleSim={(on) => void act({ action: 'sim', on })}
          onProvision={lan ? reset : () => void connect(phase.session)} onDisconnect={lan ? finish : reset} />}
        {phase.name === 'provision' && <ProvisionPanel payload={phase.session.payload}
          demo={!!demo} sim={!!sim} ssid={demo?.ssid ?? ssid} stepIndex={stepIndex} />}
        {phase.name === 'success' && <SuccessPanel payload={phase.session.payload} demo={!!demo} sim={!!sim}
          result={phase.result} owned={phase.session.owned} onFinish={finish} onAgain={reset}
          onControl={demo ? undefined : () => void openControl(phase.session)} />}
        {phase.name === 'error' && lan && (
          <section className="w-full max-w-sm rounded-xl bg-white p-5">
            <h2 className="text-base font-semibold">暂时无法通过 Wi-Fi 连接饮水舱</h2>
            <p role="alert" className="text-sm leading-6 text-stone-600">请检查设备电源、手机 Wi-Fi 和 App 的本地网络权限。若设备地址已变化或首次启用局域网控制，请重新扫码配网。</p>
            <button type="button" className="min-h-11 w-full rounded-lg bg-black text-white" onClick={() => void openControl(phase.session)}>重试局域网连接</button>
            <button type="button" className="min-h-11 w-full" onClick={reset}>重新扫码配网</button>
          </section>
        )}
        {phase.name === 'error' && !lan && <ErrorPanel error={phase.error}
          onRetry={() => void connect(phase.session)} onRescan={reset} />}
      </main>
    </>
  )
}

function StepBar({
  labels,
  current,
  completed,
}: {
  labels: string[]
  current: number
  completed: boolean
}) {
  return (
    <div className="flex shrink-0 items-center justify-between border-b border-[#171717]/10 bg-white px-5 py-3">
      {labels.map((label, index) => {
        const done = completed || index < current
        const active = !completed && index === current
        return (
          <div key={label} className="flex items-center gap-1.5">
            <span
              className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold ${
                done
                  ? 'bg-[#171717] text-white'
                  : active
                    ? 'border-2 border-[#171717] text-[#171717]'
                    : 'border border-[#171717]/20 text-[#171717]/40'
              }`}
            >
              {done ? <Check size={11} strokeWidth={3} /> : index + 1}
            </span>
            <span
              className={`text-[11px] ${
                active
                  ? 'font-semibold text-[#171717]'
                  : done
                    ? 'text-[#171717]/70'
                    : 'text-[#171717]/40'
              }`}
            >
              {label}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function ScanPanel({
  recognizing,
  onStart,
  onImage,
  expectProductId,
}: {
  recognizing: boolean
  onStart: () => void
  onImage: (file: File) => void
  expectProductId?: string
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const expected = products.find((item) => item.id === expectProductId)

  return (
    <>
      <button
        type="button"
        onClick={onStart}
        disabled={recognizing}
        aria-label="扫描产品机身二维码"
        className="relative flex min-h-52 max-h-80 aspect-square shrink-0 w-full max-w-sm items-center justify-center overflow-hidden rounded-2xl bg-[#171717]"
      >
        <span className="absolute left-5 top-5 h-8 w-8 rounded-tl-lg border-l-2 border-t-2 border-white/75" />
        <span className="absolute right-5 top-5 h-8 w-8 rounded-tr-lg border-r-2 border-t-2 border-white/75" />
        <span className="absolute bottom-5 left-5 h-8 w-8 rounded-bl-lg border-b-2 border-l-2 border-white/75" />
        <span className="absolute bottom-5 right-5 h-8 w-8 rounded-br-lg border-b-2 border-r-2 border-white/75" />
        <span className="absolute inset-x-10 h-0.5 animate-[dsh-scanline_2.6s_ease-in-out_infinite] rounded-full bg-white/85 shadow-[0_0_14px_rgba(255,255,255,0.85)]" />

        {recognizing ? (
          <span className="flex flex-col items-center gap-2.5 text-white/85">
            <LoaderCircle size={32} className="animate-spin" />
            <span className="text-xs">正在识别二维码…</span>
          </span>
        ) : (
          <QrCode size={68} className="text-white/60" />
        )}

        <span className="absolute inset-x-0 bottom-6 mx-auto w-fit rounded-full bg-white/12 px-3 py-1 text-[10px] text-white/80">
          {expected ? `点击扫描${expected.name}` : '点击打开相机扫码'}
        </span>
      </button>

      <p className="m-0 w-full max-w-sm text-center text-xs leading-5 text-[#171717]/45">
        请先给设备通电并开启手机蓝牙。扫描机身二维码后自动查找对应的蓝牙设备。
      </p>

      <button
        type="button"
        disabled={recognizing}
        onClick={() => fileRef.current?.click()}
        className="flex min-h-11 w-full max-w-sm items-center justify-center gap-2 rounded-lg border border-[#171717]/15 bg-white text-sm font-medium hover:bg-[#171717]/3"
      >
        <ImageIcon size={17} /> 从相册选择二维码
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          if (event.target.files?.length) {
            onImage(event.target.files[0])
            event.target.value = ''
          }
        }}
      />
    </>
  )
}

function SessionPanel({
  title,
  hint,
  payload,
  stepIndex,
  steps,
}: {
  title: string
  hint: string
  payload: QrPayload
  stepIndex: number
  steps: { key: string; label: string }[]
}) {
  const product = products.find((item) => item.id === payload.productId)

  return (
    <>
      <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-4">
        <h2 className="m-0 text-sm font-semibold">{title}</h2>
        <div className="mt-3 flex items-center gap-3">
          <img src={product?.image} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <p className="m-0 text-sm font-semibold">{product?.name ?? '未知设备'}</p>
            <p className="m-0 mt-0.5 text-xs text-[#171717]/45">SN {payload.sn}</p>
          </div>
        </div>
      </section>

      <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-2">
        {steps.map((step, index) => (
          <StepRow key={step.key} label={step.label} state={stepState(index, stepIndex)} />
        ))}
      </section>

      <p className="m-0 w-full max-w-sm text-center text-xs text-[#171717]/45">{hint}</p>
    </>
  )
}

function WifiPanel({
  suggested,
  payload,
  demo,
  onFail,
  onControl,
  ssid,
  password,
  showPassword,
  error,
  networks,
  scanning,
  scanNote,
  onSsidChange,
  onPasswordChange,
  onToggleShow,
  onPick,
  onRescan,
  onSubmit,
}: {
  payload: QrPayload
  demo?: Demo
  onFail: () => void
  onControl?: () => void
  ssid: string
  password: string
  showPassword: boolean
  error: string | null
  suggested: boolean
  networks: hardware.WifiNetwork[] | null
  scanning: boolean
  scanNote: string | null
  onSsidChange: (value: string) => void
  onPasswordChange: (value: string) => void
  onToggleShow: () => void
  onPick: (value: string) => void
  onRescan: () => void
  onSubmit: () => void
}) {
  const product = products.find((item) => item.id === payload.productId)

  return (
    <>
      <div className="flex w-full max-w-sm items-center gap-2 rounded-xl border border-[#171717]/10 bg-white px-4 py-3 text-sm">
        <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
        <span className="font-medium">{product?.name ?? '设备'}</span>
        <span className="text-xs text-[#171717]/45">
          {demo ? '模拟蓝牙已连接' : '设备身份已核对'}
        </span>
      </div>

      <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-4">
        <h2 className="m-0 flex items-center gap-1.5 text-sm font-semibold">
          <Wifi size={15} /> WiFi 配网
        </h2>
        <p className="m-0 mt-1 text-xs text-[#171717]/45">
          {demo ? '测试网络已就绪，配网信息仅在本机处理。' : '请使用 2.4GHz WiFi，配网信息将加密发送给设备。'}
        </p>

        {demo ? <p className="rounded-lg bg-stone-50 p-3 text-sm">{demo.ssid}</p> : <>
          {scanning && (
            <p className="m-0 mt-4 flex items-center gap-2 text-xs text-[#171717]/45">
              <LoaderCircle size={14} className="animate-spin" /> 正在让设备搜索附近的 WiFi，约需 10 秒…
            </p>
          )}

          {!scanning && networks && networks.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#171717]/60">附近的 WiFi</span>
                <button type="button" onClick={onRescan}
                  className="flex items-center gap-1 text-xs text-[#171717]/50 hover:text-[#171717]">
                  <RefreshCw size={12} /> 重新搜索
                </button>
              </div>
              <ul role="listbox" aria-label="附近的 WiFi"
                className="m-0 mt-2 flex max-h-52 list-none flex-col gap-1 overflow-y-auto p-0">
                {networks.map((network) => (
                  <li key={network.ssid}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={ssid === network.ssid}
                      onClick={() => onPick(network.ssid)}
                      className={`flex h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm ${
                        ssid === network.ssid ? 'bg-[#171717] text-white' : 'bg-[#f7f7f8] text-[#171717]/80 hover:bg-[#171717]/8'
                      }`}
                    >
                      <Wifi size={15} className="shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{network.ssid}</span>
                      {network.secure && <Lock size={12} className="shrink-0 opacity-60" />}
                      <span className="shrink-0 text-[11px] opacity-60">{signalText(network.rssi)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="m-0 mt-2 text-[11px] text-[#171717]/45">
                {suggested ? '已推荐设备附近的加密网络，请核对是否与手机在同一局域网。' : ssid ? `已选择 ${ssid}，只需填写密码` : '点选网络后只需填写密码，也可以手动输入名称'}
              </p>
            </div>
          )}

          {!scanning && networks && networks.length === 0 && (
            <div className="mt-4">
              <p className="m-0 text-xs text-[#171717]/45">{scanNote ?? '附近没有搜索到 WiFi'}</p>
              <button type="button" onClick={onRescan} className="mt-2 flex items-center gap-1 text-xs text-[#171717]/60 underline">
                <RefreshCw size={12} /> 重新搜索
              </button>
            </div>
          )}

          <label className="mt-4 block space-y-1.5">
            <span className="text-xs font-medium text-[#171717]/60">WiFi 名称</span>
            <input
              value={ssid}
              onChange={(event) => onSsidChange(event.target.value)}
              placeholder="请输入 WiFi 名称"
              autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
              className="h-11 w-full rounded-lg border border-[#171717]/15 bg-white px-3 text-base outline-none focus:border-[#171717]/45"
            />
          </label>

          {isFiveGhzSsid(ssid) && (
            <div className="mt-2">
              <Notice text="该网络看起来是 5GHz 频段，设备可能无法连接，建议改用 2.4GHz" />
            </div>
          )}

          <label className="mt-3 block space-y-1.5">
            <span className="text-xs font-medium text-[#171717]/60">WiFi 密码</span>
            <div className="relative">
              <input
                value={password}
                disabled={scanning}
                onChange={(event) => onPasswordChange(event.target.value)}
                type={showPassword ? 'text' : 'password'}
                placeholder="至少 8 位"
                autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
                className="h-11 w-full rounded-lg border border-[#171717]/15 bg-white px-3 pr-11 text-base outline-none focus:border-[#171717]/45"
              />
              <button
                type="button"
                onClick={onToggleShow}
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                className="absolute right-0 top-0 grid h-11 w-11 place-items-center text-[#171717]/45 hover:text-[#171717]"
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>

        </>}
        {error && <p role="alert" className="m-0 mt-3 text-xs text-[#b3261e]">{error}</p>}

        <button
          type="button"
          onClick={onSubmit}
          disabled={!demo && (!ssid || scanning)}
          className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#171717] text-sm font-medium text-white hover:bg-[#171717]/85 disabled:opacity-50"
        >
          <Bluetooth size={16} /> {demo ? '开始模拟配网' : '开始配网'}
        </button>
        {demo && <button type="button" onClick={onFail} className="mt-2 min-h-11 w-full text-sm text-stone-600">模拟 WiFi 连接失败</button>}
        {onControl && <button type="button" disabled={scanning} onClick={onControl} className="mt-2 min-h-11 w-full rounded-lg border border-[#171717]/15 text-sm font-medium text-[#171717]/70 hover:bg-[#171717]/3">暂不配网，直接控制</button>}
      </section>

      <p className="m-0 w-full max-w-sm text-center text-xs text-[#171717]/40">
        {demo ? '可先模拟连接失败，再重试成功流程。' : '请保持设备通电，尽量让手机与设备相距 1 米以内。'}
      </p>
    </>
  )
}

function ProvisionPanel({
  payload,
  demo,
  sim,
  ssid,
  stepIndex,
}: {
  payload: QrPayload
  demo: boolean
  sim: boolean
  ssid: string
  stepIndex: number
}) {
  const product = products.find((item) => item.id === payload.productId)

  return (
    <>
      <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-4">
        <div className="flex items-center gap-3">
          <img src={product?.image} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <p className="m-0 text-sm font-semibold">{product?.name ?? '未知设备'}</p>
            <p className="m-0 mt-0.5 flex items-center gap-1 text-xs text-[#171717]/45">
              <Wifi size={12} /> {ssid}
            </p>
          </div>
        </div>
        <p className="m-0 mt-3 text-[11px] text-[#171717]/45">
          下发通道：{demo || sim ? '模拟蓝牙' : '扫码配网'}
        </p>
      </section>

      <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-2">
        {provisionSteps.map((step, index) => (
          <StepRow key={step.key} label={step.label} state={stepState(index, stepIndex)} />
        ))}
      </section>

      <p className="m-0 w-full max-w-sm text-center text-xs text-[#171717]/45">
        {demo || sim ? '正在等待模拟饮水舱回执' : '正在等待联网回执，请勿关闭页面或远离设备'}
      </p>
    </>
  )
}

function SuccessPanel({
  payload,
  demo,
  sim,
  result,
  owned,
  onFinish,
  onAgain,
  onControl,
}: {
  payload: QrPayload
  demo: boolean
  sim: boolean
  result: ProvisionResult
  owned: boolean
  onFinish: () => void
  onAgain: () => void
  onControl?: () => void
}) {
  const product = products.find((item) => item.id === payload.productId)

  return (
    <section className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-[#171717]/10 bg-white p-6">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-emerald-100 text-emerald-600">
        <CircleCheckBig size={30} />
      </span>
      <div className="text-center">
        <h2 className="m-0 text-base font-semibold">{demo || sim ? '模拟配网成功' : '配网并绑定成功'}</h2>
        <p className="m-0 mt-1 text-xs text-[#171717]/45">
          {demo || sim ? '模拟饮水舱已返回联网确认，未添加到设备列表' : `${product?.name ?? '设备'} 已确认联网并保存在本机设备列表`}
        </p>
      </div>

      <div className="mt-1 w-full rounded-lg bg-[#f7f7f8] p-3">
        <InfoLine label="设备 SN" value={payload.sn} />
        <InfoLine label="WiFi" value={`${result.ssid} · ${result.ip}`} />
        <InfoLine label="配网方式" value={demo || sim ? '模拟蓝牙' : '扫码配网'} />
        <InfoLine label={demo || sim ? '回执时间' : '绑定时间'} value={result.boundAt} />
      </div>

      {owned && <Notice text="该设备已在设备列表中，本次为更新绑定信息" />}

      <button
        type="button"
        onClick={onFinish}
        className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#171717] text-sm font-medium text-white hover:bg-[#171717]/85"
      >
        <CircleCheckBig size={16} /> 完成
      </button>
      {onControl && <button
        type="button"
        onClick={onControl}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#171717]/20 text-sm font-medium hover:bg-[#171717]/5"
      >
        <Bluetooth size={15} /> 控制设备
      </button>}
      <button
        type="button"
        onClick={onAgain}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#171717]/20 text-sm font-medium hover:bg-[#171717]/5"
      >
        <RefreshCw size={15} /> {demo ? '返回扫码' : '再配一台'}
      </button>
    </section>
  )
}

function ErrorPanel({ error, onRetry, onRescan }: {
  error: hardware.PairingError
  onRetry: () => void
  onRescan: () => void
}) {
  const network = error.code === 'profile' || error.code === 'network' || error.code === 'timeout'
  const rescan = error.code === 'identity' || error.code === 'invalid'
  return (
    <section role="alert" className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-stone-200 bg-white p-6 text-center">
      <CircleAlert size={32} className="text-red-600" />
      <h2 className="m-0 text-base font-semibold">{rescan ? '设备校验失败' : network ? 'WiFi 连接失败' : '设备连接未完成'}</h2>
      <p className="m-0 text-sm">{error.message}</p>
      {network && <p className="text-xs text-stone-500">重试会重新连接蓝牙并校验设备身份。</p>}
      {!rescan && <button type="button" onClick={onRetry} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-stone-900 text-sm text-white">
        <RefreshCw size={16} /> {network ? '重新连接并配网' : '重试连接'}
      </button>}
      <button type="button" onClick={onRescan} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-stone-200 text-sm">
        <QrCode size={15} /> 重新扫码
      </button>
    </section>
  )
}

type StepState = 'pending' | 'active' | 'done'

function stepState(index: number, current: number): StepState {
  if (index < current) {
    return 'done'
  }
  if (index === current) {
    return 'active'
  }
  return 'pending'
}

function StepRow({ label, state }: { label: string; state: StepState }) {
  return (
    <div className="flex items-center gap-3 rounded-lg px-3 py-2.5">
      <span className="grid h-7 w-7 shrink-0 place-items-center">
        {state === 'done' ? (
          <span className="grid h-full w-full place-items-center rounded-full bg-emerald-100 text-emerald-700">
            <Check size={14} strokeWidth={3} />
          </span>
        ) : state === 'active' ? (
          <LoaderCircle size={20} className="animate-spin text-[#171717]/70" />
        ) : (
          <span className="h-2 w-2 rounded-full bg-[#171717]/20" />
        )}
      </span>
      <span className={`text-sm ${state === 'pending' ? 'text-[#171717]/40' : 'font-medium'}`}>
        {label}
      </span>
    </div>
  )
}

function Notice({ text }: { text: string }) {
  return (
    <p className="m-0 flex w-full max-w-sm items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
      <TriangleAlert size={14} className="shrink-0" />
      {text}
    </p>
  )
}

function InfoLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-1.5 text-xs">
      <span className="text-[#171717]/45">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  )
}

const lightModes = ['auto', 'off', 'red', 'green', 'blue', 'amber', 'white'] as const
const lightNames = control.lightLabels

/** 信号强度的中文描述 */
function signalText(rssi: number) {
  return rssi >= -55 ? '强' : rssi >= -70 ? '中' : '弱'
}

/** 蓝牙直连与局域网控制面板：展示设备上报的实时状态并下发加密指令 */
function ControlPanel({
  lan,
  payload,
  state,
  error,
  busy,
  operations,
  simSupported,
  photo,
  onUpgrade,
  onAction,
  onToggleSim,
  onProvision,
  onDisconnect,
}: {
  payload: QrPayload
  lan: boolean
  state: WaterState | null
  error: string | null
  busy: boolean
  operations: OperationRecord[]
  simSupported: boolean
  photo: {
    entries: PhotoEntry[]
    selectedId: number | null
    busy: string | null
    error: string | null
    unsupported: boolean
    onCapture: () => void
    onSelect: (id: number) => void
  }
  onUpgrade: () => void
  onAction: (action: control.ControlAction, source?: 'button' | 'voice') => void
  onToggleSim: (on: boolean) => void
  onProvision: () => void
  onDisconnect: () => void
}) {
  const product = products.find((item) => item.id === payload.productId)
  const atk = state?.board === 'DNESP32S3'
  const active = atk ? state.light === 'off' ? 'off' : 'white' : state?.lightOverride ?? 'auto'

  return (
    <>
      <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-4">
        <div className="flex items-center gap-3">
          <img src={product?.image} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <p className="m-0 text-sm font-semibold">{product?.name ?? '未知设备'}</p>
            <p className="m-0 mt-0.5 text-xs text-[#171717]/45">SN {payload.sn} · {lan ? state ? 'Wi-Fi 局域网在线' : '正在连接局域网' : '蓝牙直连'}</p>
          </div>
        </div>
        {atk && <p className="m-0 mt-3 rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-900">
          DNESP32S3 · 未接水路。加水、排水、流量和饮水统计均为模拟，指示灯由开发板实际控制。
        </p>}
        {state ? (
          <dl className="m-0 mt-3 grid grid-cols-2 gap-2">
            <StateCell label="净水箱" value={state.sensors ? `${state.sensors.tankLevel}%` : state.tankLow ? '缺水' : '正常'} alert={state.tankLow} />
            <StateCell label="污水箱" value={state.sensors ? `${state.sensors.dirtyLevel}%` : state.dirtyFull ? '已满' : '正常'} alert={state.dirtyFull} />
            {state.sensors && <StateCell label="饮水流量" value={`${state.sensors.flowRate} ml/min`} />}
            <StateCell label="清水泵" value={state.pump ? '运行' : '停止'} />
            <StateCell label="流动水" value={state.flow ? '开启' : '关闭'} />
            <StateCell label="排水阀" value={state.drainOpen ? '打开' : '关闭'} />
            <StateCell label="灯光" value={atk ? active === 'off' ? '关' : '开' : lightNames[state.light] ?? state.light} alert={state.light === 'alarm'} />
          </dl>
        ) : (
          <p className="m-0 mt-3 flex items-center gap-2 text-xs text-[#171717]/45">
            <LoaderCircle size={14} className="animate-spin" /> 正在读取设备状态…
          </p>
        )}
        {lan && state && <p className="m-0 mt-2 text-xs text-[#536545]">设备已绑定 · 无需蓝牙 · {state.simulated ? 'ESP32 模拟数据' : '设备状态'} · 运行 {state.uptime} 秒</p>}
        {state?.wifi && <p className="m-0 mt-2 text-[11px] text-[#171717]/45">设备 IP {state.wifi}</p>}
        {lan && state && !atk && (
          <div className="mt-3 border-t border-black/10 pt-2">
            {state.ota ? <>
              <button type="button" disabled={busy || !!photo.busy || !state.ota.ready || !state.ota.confirmed}
                onClick={onUpgrade} className="flex min-h-11 w-full items-center justify-between text-sm font-medium disabled:opacity-60">
                固件升级 <span className="text-xs text-stone-500">当前版本 {state.ota.build} ›</span>
              </button>
              {(!state.ota.ready || !state.ota.confirmed) && <p className="m-0 text-xs leading-5 text-stone-600">
                {state.ota.confirmed ? '等待设备空闲。请检查告警、排水阀和设备升级条件。' : '设备尚未确认启动，请等待自检或检查 USB 初始化。'}
              </p>}
            </> : <p className="m-0 text-xs leading-5 text-stone-600">固件升级需要 USB 初始化，请联系维护人员。</p>}
          </div>
        )}
      </section>

      <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-4">
        <h2 className="m-0 text-sm font-semibold">{atk ? '模拟水路控制' : '远程控制'}</h2>
        {error && <p role="alert" className="m-0 mt-2 text-xs text-[#b3261e]">{error}</p>}
        <div className="mt-3 flex flex-col gap-2">
          <button type="button" disabled={busy} onClick={() => onAction({ action: 'pump', seconds: 10 })}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#171717] text-sm font-medium text-white hover:bg-[#171717]/85 disabled:opacity-50">
            加水 10 秒
          </button>
          <button type="button" disabled={busy} onClick={() => onAction({ action: 'flow', on: !state?.flow })}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#171717]/15 text-sm font-medium hover:bg-[#171717]/3 disabled:opacity-50">
            流动水：{state?.flow ? '关闭' : '开启'}
          </button>
          <button type="button" disabled={busy} onClick={() => onAction({ action: 'drain', open: !state?.drainOpen })}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#171717]/15 text-sm font-medium hover:bg-[#171717]/3 disabled:opacity-50">
            排水阀：{state?.drainOpen ? '关闭' : '打开'}
          </button>
          <button type="button" disabled={busy || !!state?.exchange}
            onClick={() => onAction({ action: 'exchange', drainSeconds: 60, fillSeconds: 20 })}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#171717] text-sm font-medium text-white hover:bg-[#171717]/85 disabled:opacity-50">
            {state?.exchange === 'draining' ? '换水中：正在排水…' : state?.exchange === 'filling' ? '换水中：正在加水…' : '启动换水'}
          </button>
          <p className="m-0 text-[11px] text-[#171717]/45">
            换水会先排水 60 秒，排空后自动关阀并加水 20 秒。
          </p>
        </div>
        <p className="m-0 mt-4 text-xs text-[#171717]/60">{atk ? '板载指示灯' : '灯光'}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {(atk ? ['white', 'off'] : lightModes).map((mode) => (
            <button key={mode} type="button" disabled={busy} aria-pressed={active === mode}
              onClick={() => onAction({ action: 'light', mode })}
              className={`min-h-9 rounded-lg px-3 text-sm ${active === mode ? 'bg-[#171717] text-white' : 'border border-[#171717]/15 text-[#171717]/70'}`}>
              {atk && mode === 'white' ? '开' : lightNames[mode]}
            </button>
          ))}
        </div>
      </section>

      <ControlIntakePanel
        intake={state?.intake}
        simulated={state?.simulated === true}
        simSupported={!atk && simSupported}
        busy={busy}
        onToggleSim={onToggleSim}
      />

      <ControlPhotoPanel
        device={atk ? state : undefined}
        entries={photo.entries}
        selectedId={photo.selectedId}
        uptime={state?.uptime}
        busy={photo.busy}
        error={photo.error}
        unsupported={photo.unsupported || !state}
        onCapture={photo.onCapture}
        onSelect={photo.onSelect}
      />

      <VoicePanel singleLight={atk} busy={busy} onConfirm={(action) => onAction(action, 'voice')} />

      <ControlDataPanel counters={state?.counters} uptime={state?.uptime} operations={operations} />

      <div className="flex w-full max-w-sm gap-2">
        <button type="button" onClick={onProvision}
          className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-[#171717]/15 text-sm font-medium hover:bg-[#171717]/3">
          <Wifi size={15} /> 配置 WiFi
        </button>
        <button type="button" onClick={onDisconnect}
          className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-[#171717]/15 text-sm font-medium hover:bg-[#171717]/3">
          断开连接
        </button>
      </div>
    </>
  )
}

function StateCell({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className={`rounded-lg px-3 py-2 ${alert ? 'bg-red-50 text-red-700' : 'bg-[#f7f7f8]'}`}>
      <dt className="text-[10px] text-[#171717]/45">{label}</dt>
      <dd className="m-0 mt-0.5 text-sm font-medium">{value}</dd>
    </div>
  )
}

/** 语音录入：识别结果先展示，点确认后才下发；没听懂就不给任何指令 */
function VoicePanel({
  singleLight,
  busy,
  onConfirm,
}: {
  singleLight: boolean
  busy: boolean
  onConfirm: (action: control.ControlAction) => void
}) {
  const [listening, setListening] = useState(false)
  const [text, setText] = useState('')
  const [intent, setIntent] = useState<VoiceIntent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const handle = useRef<SpeechHandle | null>(null)

  useEffect(() => () => { void handle.current?.stop() }, [])

  async function start() {
    setError(null)
    setText('')
    setIntent(null)
    try {
      handle.current = await startSpeech(
        (value) => {
          setText(value)
          const command = parseVoiceCommand(value)
          if (singleLight && command?.action.action === 'light') {
            const { mode } = command.action
            setIntent(mode === 'white' || mode === 'off'
              ? { action: command.action, label: mode === 'off' ? '关闭指示灯' : '打开指示灯' }
              : null)
          } else setIntent(command)
        },
        () => setListening(false),
      )
      setListening(true)
    } catch (cause) {
      setListening(false)
      setError(cause instanceof Error ? cause.message : '语音识别启动失败')
    }
  }

  async function stop() {
    const current = handle.current
    handle.current = null
    setListening(false)
    await current?.stop()
  }

  function confirm() {
    if (!intent) return
    onConfirm(intent.action)
    setText('')
    setIntent(null)
  }

  return (
    <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-4">
      <h2 className="m-0 text-sm font-semibold">语音录入</h2>
      <p className="m-0 mt-1 text-xs text-[#171717]/45">
        可以说「加水十秒」「打开流动水」「启动换水」「关灯」。识别结果确认后才会下发。
      </p>
      {error && <p role="alert" className="m-0 mt-2 text-xs text-[#b3261e]">{error}</p>}

      <button
        type="button"
        onClick={() => void (listening ? stop() : start())}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#171717]/15 text-sm font-medium hover:bg-[#171717]/3"
      >
        {listening ? <><MicOff size={16} /> 停止识别</> : <><Mic size={16} /> 开始说话</>}
      </button>

      {text && (
        <div className="mt-3 rounded-lg bg-[#f7f7f8] p-3">
          <p className="m-0 text-xs text-[#171717]/45">识别结果</p>
          <p className="m-0 mt-1 text-sm">{text}</p>
          {intent ? (
            <>
              <p className="m-0 mt-2 text-xs text-[#171717]/60">将执行：{intent.label}</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={confirm}
                  className="flex h-9 flex-1 items-center justify-center rounded-lg bg-[#171717] text-sm font-medium text-white disabled:opacity-50"
                >
                  确认下发
                </button>
                <button
                  type="button"
                  onClick={() => { setText(''); setIntent(null) }}
                  className="flex h-9 flex-1 items-center justify-center rounded-lg border border-[#171717]/15 text-sm"
                >
                  取消
                </button>
              </div>
            </>
          ) : (
            <p className="m-0 mt-2 text-xs text-[#b3261e]">没听懂，不会下发指令</p>
          )}
        </div>
      )}
    </section>
  )
}
