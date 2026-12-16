import { Camera, LoaderCircle } from 'lucide-react'

/** 照片清单里的一项；url 有了才算取回像素 */
export type PhotoEntry = {
  id: number
  /** 抓拍时设备的开机秒数 */
  uptime: number
  url?: string
  format?: 'jpeg' | 'rgb565-rle'
  width?: number
  height?: number
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 用设备当前开机时长换算抓拍时刻：设备没有时钟，只有开机秒数 */
function captureClock(entry: PhotoEntry, uptime?: number): string {
  if (uptime === undefined || uptime < entry.uptime) return `开机后 ${entry.uptime} 秒`
  const at = new Date(Date.now() - (uptime - entry.uptime) * 1000)
  return `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
}

/**
 * 监控照片面板：相机实拍和模拟照片按回传格式区分。
 * 旧固件没有照片回执，unsupported 为真时只给出升级提示。
 */
export function ControlPhotoPanel({
  device,
  entries,
  selectedId,
  uptime,
  busy,
  error,
  unsupported,
  onCapture,
  onSelect,
}: {
  device?: { camera?: boolean; sd?: boolean; saved?: boolean }
  entries: PhotoEntry[]
  selectedId: number | null
  uptime?: number
  busy: string | null
  error: string | null
  unsupported: boolean
  onCapture: () => void
  onSelect: (id: number) => void
}) {
  const selected = entries.find((entry) => entry.id === selectedId) ?? null

  return (
    <section className="w-full max-w-sm rounded-xl border border-[#171717]/10 bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="m-0 text-sm font-semibold">监控照片</h2>
        <button
          type="button"
          disabled={!!busy || unsupported || (!!device && !device.camera)}
          onClick={onCapture}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-[#171717] px-3 text-xs font-medium text-white hover:bg-[#171717]/85 disabled:opacity-50"
        >
          {busy ? <LoaderCircle size={13} className="animate-spin" /> : <Camera size={13} />} 抓拍
        </button>
      </div>

      {device && (
        <div className="mt-2 text-xs leading-5 text-[#536545]" role="status">
          <p className="m-0">{device.camera ? '摄像头已就绪' : '摄像头未就绪'} · {device.sd ? 'SD 卡已挂载' : 'SD 卡不可用'}</p>
          <p className="m-0">手动抓拍，仅在本地查看。列表保留本次开机最近 6 张。{device.sd ? '抓拍时会写入卡内。' : '新照片仅临时保留。'}</p>
          {!busy && device.saved !== undefined && (
            <p className="m-0">{device.saved ? '上次抓拍已保存到 SD 卡' : '上次抓拍未写入 SD 卡'}</p>
          )}
        </div>
      )}
      {!device && unsupported && (
        <p className="m-0 mt-2 text-xs text-[#171717]/45">当前固件不支持监控照片，升级后可用</p>
      )}
      {error && <p role="alert" className="m-0 mt-2 text-xs text-[#b3261e]">{error}</p>}
      {busy && <p className="m-0 mt-2 text-xs text-[#171717]/60">{busy}</p>}

      {!unsupported && entries.length === 0 && !busy && (
        <p className="m-0 mt-2 text-xs text-[#171717]/45">{device ? '还没有照片' : '还没有照片，点「抓拍」让设备合成一张'}</p>
      )}

      {selected?.url && (
        <figure className="m-0 mt-3">
          <img
            src={selected.url}
            alt={`设备监控照片，${captureClock(selected, uptime)}抓拍`}
            className="w-full rounded-lg bg-[#171717]"
          />
          <figcaption className="mt-1.5 text-[11px] text-[#171717]/45">
            抓拍于 {captureClock(selected, uptime)} · {selected.width && selected.height ? `${selected.width}×${selected.height} ` : ''}{selected.format === 'jpeg' ? '摄像头实拍' : '合成图'}
          </figcaption>
        </figure>
      )}

      {entries.length > 0 && (
        <ul className="m-0 mt-3 flex list-none gap-2 overflow-x-auto p-0">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                disabled={!!busy}
                aria-pressed={entry.id === selectedId}
                aria-label={`查看照片 ${entry.id}`}
                onClick={() => onSelect(entry.id)}
                className={`grid h-14 w-20 place-items-center overflow-hidden rounded-lg border ${
                  entry.id === selectedId ? 'border-[#171717]' : 'border-[#171717]/10'
                } disabled:opacity-50`}
              >
                {entry.url ? (
                  <img src={entry.url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-[10px] text-[#171717]/40">{captureClock(entry, uptime)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
