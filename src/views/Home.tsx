import { ArrowRight, Globe, QrCode, Radar, Wifi } from 'lucide-react'
import { useApp } from '../appContext'
import { LogoMark } from '../components/LogoMark'
import { payloadFromDevice } from '../provisioning'
import { HOTSPOT_SSID } from '../hotspot'
import type { PlanetRoute } from '../nav'

export function PlanetHomeNavigation({
  getReturnRoute,
  showPending,
}: {
  getReturnRoute: () => PlanetRoute
  showPending: boolean
}) {
  const { navigate, devices } = useApp()
  const pendingDevices = devices.filter(device => device.status === 'pending')

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-24 bg-linear-to-b from-black/40 to-transparent" />
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 pb-3 safe-top">
        <div className="flex items-center gap-2 text-white">
          <LogoMark size="sm" tone="gold" />
          <h1 className="m-0 text-sm font-semibold [text-shadow:0_1px_6px_rgba(0,0,0,0.7)]">硅宠场域</h1>
        </div>
        <button
          type="button"
          onClick={() => navigate({ name: 'scan', returnTo: getReturnRoute() })}
          className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-white/25 bg-black/20 px-3 py-2 text-xs font-medium text-white backdrop-blur hover:bg-white/10"
        >
          <QrCode size={16} /> 扫码
        </button>
      </header>
      {showPending && pendingDevices.length > 0 && (
        <section className="planet-lab__pending" aria-label="待配网设备">
          <p><Wifi size={15} /> 发现 {pendingDevices.length} 台待配网设备</p>
          <small>通过 {HOTSPOT_SSID} 热点发现</small>
          {pendingDevices.map(device => (
            <button key={device.id} type="button" onClick={() => navigate({
              name: 'provision', payload: payloadFromDevice(device), source: 'hotspot', returnTo: getReturnRoute(),
            })}>
              <span>{device.name}<small>SN {device.sn}</small></span>
              <span>去配网 <ArrowRight size={13} /></span>
            </button>
          ))}
        </section>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-28 bg-linear-to-t from-black/50 to-transparent" />
      <nav className="pointer-events-none absolute inset-x-0 bottom-0 z-10 grid grid-cols-2 safe-bottom" aria-label="主导航">
        <button className="pointer-events-auto flex flex-col items-center gap-1.5 py-4 text-white hover:bg-white/10" type="button" onClick={() => navigate({ name: 'mall' })}>
          <Radar size={20} /><span className="text-sm font-medium">探针</span>
        </button>
        <button className="pointer-events-auto flex flex-col items-center gap-1.5 py-4 text-white hover:bg-white/10" type="button" onClick={() => navigate({ name: 'settings' })}>
          <Globe size={20} strokeWidth={1.8} /><span className="text-sm font-medium">母舰</span>
        </button>
      </nav>
    </>
  )
}
