import { useEffect, useRef, useState } from 'react'
import { TopBar } from './TopBar'
import type { WaterState } from '../platform/control'
import { createUpgrade, type Firmware, type UpgradeBridge } from '../platform/waterLan'

const failures: Record<string, string> = {
  CANCELLED: '已取消升级。',
  INVALID: '升级包无效，请检查型号、文件和签名。',
  NO_BINDING: '未找到绑定信息，请重新扫码配网。',
  BUSY: '设备暂时无法升级，请等待设备空闲并检查告警。',
  VERSION: '请选择比当前版本更新的固件。',
  WRITE: '设备写入失败，请检查设备。',
  VERIFY: '固件校验失败，请重新获取签名包。',
  UNAVAILABLE: '设备尚未满足升级条件，请检查 USB 初始化。',
  UNREACHABLE: '无法连接设备，请检查电源和 Wi-Fi。',
}

type Stage = 'idle' | 'picking' | 'confirm' | 'upload' | 'checking' | 'pending' | 'done' | 'error'
type Props = {
  account: string
  sn: string
  current: NonNullable<WaterState['ota']>
  onBack: () => void
  bridge?: UpgradeBridge
}

export function WaterUpgrade({ account, sn, current, onBack, bridge }: Props) {
  const [stage, setStage] = useState<Stage>('idle')
  const [target, setTarget] = useState<Firmware>()
  const [offset, setOffset] = useState(0)
  const [message, setMessage] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const job = useRef<ReturnType<typeof createUpgrade> | null>(null)
  const locked = stage === 'upload' || stage === 'checking' || stage === 'picking'

  useEffect(() => () => {
    job.current?.close()
    job.current = null
  }, [account, sn])

  function fail(error: unknown) {
    const code = (error as { code?: string })?.code ?? ''
    setMessage(Object.hasOwn(failures, code) ? failures[code] : '操作中断，请返回控制页核对设备状态。')
    setStage('error')
  }

  async function pick() {
    const session = createUpgrade({ account, sn }, bridge)
    job.current = session
    setStage('picking')
    try {
      const firmware = await session.pick()
      if (job.current !== session) return
      if (firmware.board !== current.board) return fail({ code: 'INVALID' })
      if (firmware.build <= current.build) return fail({ code: 'VERSION' })
      setTarget(firmware)
      setStage('confirm')
    } catch (error) {
      if (job.current === session) fail(error)
    }
  }

  async function upload() {
    const session = job.current
    if (!session || !target || stage !== 'confirm') return
    setStage('upload')
    try {
      await session.start(target, setOffset)
      if (job.current === session) {
        setMessage('正在重启，等待设备重新连接…')
        setStage('checking')
      }
    } catch (error) {
      if (job.current === session) fail(error)
    }
  }

  useEffect(() => {
    const session = job.current
    if (!session || !target || stage !== 'checking') return
    const deadline = Date.now() + 90_000
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      const ota = await session.status().catch(() => undefined)
      if (stopped) return
      if (ota?.build === target.build && ota.confirmed) {
        setMessage(`升级成功，版本 ${ota.build} 已通过自检。`)
        setStage('done')
        return
      }
      if (Date.now() >= deadline) {
        setMessage(ota?.confirmed && ota.build === current.build
          ? `设备仍在运行版本 ${ota.build}，可能已回退或未完成切换。`
          : '尚未确认升级结果，请检查设备电源和同一 Wi-Fi 下的连接。')
        setStage('pending')
        return
      }
      setMessage(ota?.build === target.build ? '设备自检中…' : '等待设备重新连接…')
      timer = setTimeout(check, 2500)
    }
    timer = setTimeout(check, 2500)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [current.build, stage, target])

  const primary = 'min-h-11 w-full rounded-xl bg-[#171717] text-sm font-medium text-white'
  return <>
    {locked ? <header className="safe-top bg-white p-4 text-center text-sm font-semibold">固件升级</header>
      : <TopBar title="固件升级" onBack={onBack} />}
    <main className="safe-bottom flex flex-1 flex-col items-center overflow-y-auto p-4">
      <section className="flex w-full max-w-sm flex-col gap-4 rounded-xl border border-black/10 bg-white p-5 text-sm">
        <h2 className="m-0 text-base font-semibold">宠物饮水舱 · {sn}</h2>
        <div>升级前版本 {current.build}</div>
        {target && <div>目标版本 {target.build} · {(target.size / 1048576).toFixed(2)} MiB</div>}
        {stage === 'idle' && <>
          <p className="m-0 leading-6 text-stone-600">请在「文件」中选择 .waterota 签名包。保持手机与饮水舱连接同一 Wi-Fi，无需开启蓝牙。</p>
          <button type="button" className={primary} onClick={pick}>选择升级包</button>
        </>}
        {stage === 'picking' && <p role="status">等待选择并验证签名…</p>}
        {stage === 'confirm' && <>
          <p className="m-0 leading-6 text-stone-600">签名已验证。升级时将暂停循环供水并重启设备。请保持供电，让 App 留在前台。</p>
          <button type="button" className={primary} onClick={upload}>确认升级</button>
        </>}
        {stage === 'upload' && target && <>
          <progress aria-label="传输进度" className="w-full accent-[#536545]" max={target.size} value={offset} />
          <p role="status" className="m-0">{cancelling ? '正在取消…' : offset === target.size
            ? '正在校验固件，请勿断电…' : offset ? `传输中 ${Math.floor(offset * 100 / target.size)}%` : '正在检查设备状态并准备传输…'}</p>
          {offset < target.size && <button type="button" disabled={cancelling} className="min-h-11" onClick={() => {
            setCancelling(true)
            job.current?.close()
          }}>取消传输</button>}
        </>}
        {message && <p role={stage === 'error' ? 'alert' : 'status'} className="m-0 leading-6">{message}</p>}
        {stage === 'pending' && <button type="button" className={primary} onClick={() => {
          setMessage('等待设备重新连接…')
          setStage('checking')
        }}>重新查询版本</button>}
        {!locked && stage !== 'idle' && <button type="button" className="min-h-11" onClick={onBack}>
          {stage === 'confirm' ? '取消升级' : '返回控制页'}
        </button>}
      </section>
    </main>
  </>
}
