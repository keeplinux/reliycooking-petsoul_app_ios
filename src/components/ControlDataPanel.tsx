import type { WaterCounters } from '../platform/control'
import type { OperationRecord } from '../operationLog'

/** 秒数转中文时长 */
function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 秒'
  if (seconds < 60) return `${Math.round(seconds)} 秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟`
  return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function formatClock(at: number): string {
  const date = new Date(at)
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function Row({ label, count, duration }: { label: string; count: string; duration: string }) {
  return (
    <tr className="border-t border-[#171717]/8">
      <td className="py-2">{label}</td>
      <td className="py-2 text-right">{count}</td>
      <td className="py-2 text-right">{duration}</td>
    </tr>
  )
}

/** 控制页数据分析表：设备累计计数 + 本机操作记录 */
export function ControlDataPanel({
  counters,
  uptime,
  operations,
}: {
  counters?: WaterCounters
  uptime?: number
  operations: OperationRecord[]
}) {
  const today = new Date().toDateString()
  const todayCount = operations.filter((item) => new Date(item.at).toDateString() === today).length
  const recent = operations.slice(0, 10)
  const cell = (value: number | undefined, asDuration = false) =>
    value == null ? '--' : asDuration ? formatDuration(value) : String(value)

  return (
    <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-4">
      <h2 className="m-0 text-sm font-semibold">数据分析</h2>
      <p className="m-0 mt-1 text-xs text-[#171717]/45">设备累计计数与本机操作记录</p>

      <table className="mt-3 w-full border-collapse text-left text-xs">
        <thead>
          <tr className="text-[#171717]/45">
            <th className="py-1.5 font-normal">设备累计</th>
            <th className="py-1.5 text-right font-normal">次数</th>
            <th className="py-1.5 text-right font-normal">时长</th>
          </tr>
        </thead>
        <tbody className="text-[#171717]/80">
          <Row label="加水" count={cell(counters?.pumpRuns)} duration={cell(counters?.pumpSeconds, true)} />
          <Row label="排水" count={cell(counters?.drainRuns)} duration={cell(counters?.drainSeconds, true)} />
          <Row label="换水" count={cell(counters?.exchanges)} duration="--" />
          <Row label="流动水" count="--" duration={cell(counters?.flowSeconds, true)} />
          <Row label="本次开机" count="--" duration={cell(uptime, true)} />
        </tbody>
      </table>
      {!counters && (
        <p className="m-0 mt-2 text-[11px] text-[#171717]/45">设备未上报累计数据，升级固件后显示</p>
      )}

      <h3 className="m-0 mt-4 text-xs font-medium text-[#171717]/60">
        本机操作记录（今日 {todayCount} 次）
      </h3>
      {recent.length === 0 ? (
        <p className="m-0 mt-2 text-xs text-[#171717]/45">还没有操作记录</p>
      ) : (
        <table className="mt-2 w-full border-collapse text-left text-xs">
          <tbody>
            {recent.map((item) => (
              <tr key={item.id} className="border-t border-[#171717]/8">
                <td className="whitespace-nowrap py-2 pr-2 text-[#171717]/45">{formatClock(item.at)}</td>
                <td className="py-2 pr-2">{item.label}</td>
                <td className="whitespace-nowrap py-2 text-right">
                  {item.ok ? '成功' : '失败'}
                  {item.source === 'voice' ? ' · 语音' : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
