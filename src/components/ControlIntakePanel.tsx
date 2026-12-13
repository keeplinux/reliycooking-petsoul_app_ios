import type { WaterIntake } from '../platform/control'

/** 秒数转中文时长 */
function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '刚刚'
  if (seconds < 60) return `${Math.round(seconds)} 秒前`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟前`
  return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分前`
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-[#f7f7f8] px-3 py-2">
      <dt className="text-[10px] text-[#171717]/45">{label}</dt>
      <dd className="m-0 mt-0.5 text-sm font-medium">{value}</dd>
    </div>
  )
}

/**
 * 饮水量面板：今日与累计饮水量、饮水次数、近 24 小时趋势。
 * 数据由设备上报；带「仿真数据」标识时表示这些数由固件生成，液位与流量传感器尚未接入。
 */
export function ControlIntakePanel({
  intake,
  simulated,
  simSupported,
  busy,
  onToggleSim,
}: {
  intake?: WaterIntake
  simulated: boolean
  simSupported: boolean
  busy: boolean
  onToggleSim: (on: boolean) => void
}) {
  const hourly = intake?.hourly
  const peak = hourly ? Math.max(1, ...hourly) : 1

  return (
    <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="m-0 text-sm font-semibold">饮水量</h2>
        {simulated && (
          <span data-testid="sim-badge" className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
            仿真数据
          </span>
        )}
      </div>

      {!intake ? (
        <p className="m-0 mt-2 text-xs text-[#171717]/45">
          {simSupported && !simulated ? '传感器仿真已关闭，打开后显示饮水量' : '设备未上报饮水量，升级固件后显示'}
        </p>
      ) : (
        <>
          <dl className="m-0 mt-3 grid grid-cols-2 gap-2">
            <Metric label="近 24 小时" value={`${intake.todayMl} ml`} />
            <Metric label="累计饮水" value={`${intake.totalMl} ml`} />
            <Metric label="饮水次数" value={`${intake.drinks} 次`} />
            <Metric label="距上次饮水" value={formatDuration(intake.sinceDrinkSec)} />
          </dl>
          {hourly ? (
            <div className="mt-3">
              <p className="m-0 text-[11px] text-[#171717]/45">近 24 小时趋势，最后一格是当前小时</p>
              <div className="mt-2 flex h-16 items-end gap-0.5" role="img" aria-label={`近 24 小时饮水量趋势，峰值 ${peak} 毫升`}>
                {hourly.map((value, hour) => (
                  <span
                    key={hour}
                    className="flex-1 rounded-t bg-[#171717]/70"
                    style={{ height: `${Math.max(4, Math.round((value / peak) * 100))}%` }}
                    title={`${hour} 时 ${value} ml`}
                  />
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-[#171717]/40">
                <span>24 小时前</span>
                <span>现在</span>
              </div>
            </div>
          ) : (
            <p className="m-0 mt-3 text-[11px] text-[#171717]/45">趋势数据待同步…</p>
          )}
        </>
      )}

      {simSupported && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#171717]/8 pt-3">
          <div className="min-w-0">
            <p className="m-0 text-xs text-[#171717]/60">传感器仿真</p>
            <p className="m-0 mt-0.5 text-[10px] text-[#171717]/45">液位与流量传感器未接入时，由设备生成数据</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={simulated}
            aria-label="传感器仿真"
            disabled={busy}
            onClick={() => onToggleSim(!simulated)}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${simulated ? 'bg-[#171717]' : 'bg-[#171717]/15'}`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-[left] ${simulated ? 'left-[22px]' : 'left-0.5'}`}
            />
          </button>
        </div>
      )}
    </section>
  )
}
