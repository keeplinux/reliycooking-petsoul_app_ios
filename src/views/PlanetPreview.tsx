import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChartNoAxesCombined, Leaf, Pause, Play, RotateCcw, Waves } from 'lucide-react'
import { useApp } from '../appContext'
import type { PlanetRoute } from '../nav'
import { createPlanetPreview } from '../planet-preview/controller'
import type { PreviewController } from '../planet-preview/controller'
import type { PartnerTarget, PreviewMetrics, PreviewOptions } from '../planet-preview/types'
import { readPartnerBindings, savePartnerBindings } from '../planet-preview/partners'
import { directions, forestRegions, worldLabels } from '../planet-preview/world'
import { PlanetPartners, type PartnerMode } from './PlanetPartners'
import { PlanetHomeNavigation } from './Home'
import '../planet-preview/preview.css'

type NativePlanetBridge = {
  postMessage: (message: { kind: 'pet' | 'device' | 'newPet'; id: string }) => void
}

function nativePlanetBridge(): NativePlanetBridge | undefined {
  return (window as Window & {
    webkit?: { messageHandlers?: { planetBridge?: NativePlanetBridge } }
  }).webkit?.messageHandlers?.planetBridge
}

const initialMetrics: PreviewMetrics = {
  state: 'loading', version: '正在载入', fps: 0, frameP95Ms: 0, calls: 0, triangles: 0, geometries: 0, textures: 0,
  loadedBytes: 0, waterTime: 0, simulationTime: 0, rootQuaternion: [0, 0, 0, 1], radialErrorDeg: 0, riverSeamErrorPU: 0,
  clickCount: 0, dragCount: 0, twistCount: 0, pointerCount: 0, contextRestoreCount: 0, reducedMotion: false, paused: false, hidden: false, catScreen: null,
  canResumeRoutine: false, zoom: 1, viewAxis: [0, 0, 1],
}

export default function PlanetPreview({ route, visible = true }: { route: PlanetRoute; visible?: boolean }) {
  const { navigate, account, pets, devices } = useApp()
  const home = route.name === 'home'
  const mount = useRef<HTMLDivElement>(null)
  const controller = useRef<PreviewController | null>(null)
  const visibleRef = useRef(visible)
  const previousRoute = useRef(route)
  const partnerPick = useRef<(target: PartnerTarget) => void>(() => {})
  const returnState = useRef<Pick<PlanetRoute, 'layout' | 'routine'>>(route)
  const [metrics, setMetrics] = useState(initialMetrics)
  const [message, setMessage] = useState('正在准备一片柔软的草原…')
  const [world, setWorld] = useState(() => home || (route.layout ? route.layout === 'world' : new URLSearchParams(location.search).get('layout') === 'world'))
  const [partnerMode, setPartnerMode] = useState<PartnerMode | null>(() =>
    (route.partners || (!home && !route.layout && new URLSearchParams(location.search).get('focus') === 'partners')) ? 'all' : null,
  )
  const [partnerError, setPartnerError] = useState('')
  const [, setBindingRevision] = useState(0)
  const owner = account?.id
  const bindings = owner ? readPartnerBindings(owner) : {}
  const primary = pets.find(pet => pet.id === bindings.petId) ?? (home ? pets[0] : undefined)
  const linkedCoat = primary?.coat
  const waterDevices = devices.filter(device => device.productId === 'smart-water')
  const station = waterDevices.find(device => device.id === bindings.deviceId || 'dev-' + device.sn === bindings.deviceId) ?? waterDevices[0]
  const stationVisible = !!owner && (waterDevices.length > 0 || (!home && !!bindings.deviceId))
  const located = metrics.located
  const selected = (located?.kind === 'pet' ? pets : devices).find(item => item.id === located?.id)
  const [view, setView] = useState('overview')
  const [showMetrics, setShowMetrics] = useState(false)
  const [showEnvironment, setShowEnvironment] = useState(false)
  const [showRoutineViews, setShowRoutineViews] = useState(false)
  const [retry, setRetry] = useState(0)
  const [systemReduced, setSystemReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [options, setOptions] = useState<PreviewOptions>({ wind: true, water: true, paused: false, reducedMotion: false, lowQuality: false })

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setSystemReduced(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  useLayoutEffect(() => {
    visibleRef.current = visible
    if (home && previousRoute.current !== route) {
      previousRoute.current = route
      setPartnerMode(route.partners && !route.routine ? 'all' : null)
      setPartnerError('')
      if (route.routine) controller.current?.pauseCatRoutine()
    }
    controller.current?.setActive(visible)
  }, [home, route, visible])

  useEffect(() => {
    const element = mount.current
    if (!element) return
    let active = true
    try {
      const firstRoute = returnState.current
      controller.current = createPlanetPreview(element, next => { if (active) setMetrics(next) }, next => { if (active) setMessage(next) }, world, {
        onPick: target => { if (active) partnerPick.current(target) },
        routine: firstRoute.routine,
        skipLinkFocus: home || !!firstRoute.layout,
        home,
      })
      controller.current.setActive(visibleRef.current)
    } catch (cause) {
      queueMicrotask(() => { if (active) setMetrics({ ...initialMetrics, state: 'error', error: cause instanceof Error ? cause.message : '无法开启三维预览' }) })
    }
    return () => { active = false; controller.current?.dispose(); controller.current = null }
  }, [home, retry, world])

  useEffect(() => {
    const handleNativeActivity = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean }>).detail
      controller.current?.setActive(detail?.active === true)
    }
    const handleNativeThermal = (event: Event) => {
      const tier = (event as CustomEvent<{ tier?: number }>).detail?.tier
      if (tier === 0 || tier === 1 || tier === 2) controller.current?.setThermalTier(tier)
    }
    const handleNativeLocate = (event: Event) => {
      const detail = (event as CustomEvent<{ kind?: string; id?: string }>).detail
      if ((detail?.kind === 'pet' || detail?.kind === 'device') && detail.id) {
        controller.current?.locate({ kind: detail.kind, id: detail.id })
      }
    }
    window.addEventListener('silifield-native-activity', handleNativeActivity)
    window.addEventListener('silifield-native-thermal', handleNativeThermal)
    window.addEventListener('silifield-native-locate', handleNativeLocate)
    return () => {
      window.removeEventListener('silifield-native-activity', handleNativeActivity)
      window.removeEventListener('silifield-native-thermal', handleNativeThermal)
      window.removeEventListener('silifield-native-locate', handleNativeLocate)
    }
  }, [])

  useEffect(() => { controller.current?.setOptions({ ...options, reducedMotion: options.reducedMotion || systemReduced }) }, [options, systemReduced, retry, world])
  useEffect(() => { controller.current?.setWaterStationVisible(stationVisible) }, [stationVisible, retry, world])
  useEffect(() => { controller.current?.setRoutineCoat(linkedCoat) }, [linkedCoat, retry, world])
  useEffect(() => {
    if (home && metrics.state === 'ready') controller.current?.setResidents(pets, devices, primary?.id, station?.id)
  }, [home, metrics.state, pets, devices, primary?.id, station?.id])
  useEffect(() => {
    if (home && visible && metrics.state === 'ready') controller.current?.locate(route.locate)
  }, [home, visible, metrics.state, route])
  useEffect(() => { partnerPick.current = openPartner })

  function showPartners(mode: PartnerMode) {
    controller.current?.pauseCatRoutine()
    setShowEnvironment(false)
    setPartnerError('')
    setPartnerMode(mode)
  }

  function planetReturn(toPartners = !home || !!partnerMode): PlanetRoute {
    const routine = controller.current?.getRoutineCheckpoint()
    return { name: route.name, layout: 'world', partners: toPartners && !routine, routine }
  }

  function bindPartner(key: 'petId' | 'deviceId', id: string) {
    if (!owner) return false
    const values = { ...readPartnerBindings(owner), [key]: id }
    try {
      savePartnerBindings(owner, values)
      setBindingRevision(value => value + 1)
      return true
    } catch {
      setPartnerError('关联未能保存，请检查本机存储后再试。')
      return false
    }
  }

  function openPet(id: string, bind = false) {
    if (!owner || !pets.some(pet => pet.id === id) || (bind && !bindPartner('petId', id))) return
    navigate({ name: 'petProfile', petId: id, returnTo: planetReturn() })
  }

  function openDevice(id: string, bind = false) {
    if (!owner || !(bind ? waterDevices : devices).some(device => device.id === id) || (bind && !bindPartner('deviceId', id))) return
    navigate({ name: 'device', deviceId: id, returnTo: planetReturn() })
  }

  function openPartner(target: PartnerTarget) {
    if (!owner || target === 'scenic-cats') {
      showPartners('all')
      return
    }
    const bridge = nativePlanetBridge()
    if (bridge) {
      if (typeof target === 'string') {
        if (target === 'routine-cat') {
          const pet = primary ?? pets[0]
          bridge.postMessage({ kind: 'pet', id: pet ? pet.id : 'npc-tabby' })
          return
        }
        if (target === 'water-station' && station) {
          bridge.postMessage({ kind: 'device', id: station.id })
          return
        }
      } else if (target.kind === 'pet' || target.kind === 'device') {
        bridge.postMessage({ kind: target.kind, id: target.id })
        return
      }
    }
    if (typeof target !== 'string') {
      if (target.kind === 'device') openDevice(target.id)
      else if (pets.some(p => p.id === target.id)) navigate({ name: 'petCapture', petId: target.id, returnTo: planetReturn(false) })
      else if (target.id.startsWith('npc-')) showPartners('all')
      return
    }
    if (target === 'routine-cat') {
      const pet = primary
      if (home && (pet || pets.length <= 1)) {
        const target = pet ?? pets[0]
        navigate({ name: 'petCapture', petId: target?.id, returnTo: planetReturn(false), bindToPlanet: !pet })
      } else if (pet) openPet(pet.id)
      else {
        showPartners('pet')
        if (!bindings.petId && pets.length === 1) openPet(pets[0].id, true)
      }
      return
    }
    if (home && station) return openDevice(station.id)
    const device = waterDevices.find(device => device.id === bindings.deviceId)
      ?? waterDevices.find(device => 'dev-' + device.sn === bindings.deviceId)
    if (device) openDevice(device.id)
    else {
      showPartners('station')
      if (!bindings.deviceId && waterDevices.length === 1) openDevice(waterDevices[0].id, true)
    }
  }

  const changeView = (next: 'overview' | 'close' | 'center' | 'side' | 'edge' | 'reset') => {
    if (next === 'overview' || next === 'close' || next === 'reset') setView(next === 'reset' ? 'overview' : next)
    if (next === 'side' || next === 'edge') setView('overview')
    controller.current?.setView(next)
  }
  const switchLayout = () => {
    returnState.current = {}
    setMetrics(initialMetrics)
    setWorld(!world)
    setView('overview')
    setShowMetrics(false)
    setShowEnvironment(false)
    setPartnerMode(null)
  }
  const toggle = (key: keyof PreviewOptions) => setOptions(current => ({ ...current, [key]: !current[key] }))
  const ready = metrics.state === 'ready'
  const activity = metrics.activity
  const routineActive = activity?.kind === 'routine'
  const viewsCollapsible = routineActive || metrics.waterStationFocused
  const activityLabels = {
    rest: { ready: '演示入窝', arrived: '演示出窝' },
    climb: { ready: '演示攀爬', arrived: '演示下去' },
    walk: { ready: '开始散步', arrived: '继续散步' },
    routine: { ready: '开始行程', arrived: '继续行程' },
  }
  const activityLabel = activity && ({
    ready: activityLabels[activity.kind].ready,
    arrived: activityLabels[activity.kind].arrived,
    playing: activity.kind === 'routine' ? '暂停行程' : '结束演示',
    paused: '继续行程',
    step: '下一步',
    done: routineActive ? '重播行程' : '再演示一次',
  })[activity.phase]
  const resumeRoutine = ready && metrics.canResumeRoutine && (
    <button className={activity ? 'planet-lab__routine-views' : 'planet-lab__routine-action'} type="button" onClick={() => {
      setShowRoutineViews(false)
      controller.current?.focusCatRoutine(true)
    }}>继续猫咪行程</button>
  )


  return (
    <main className={home ? 'planet-lab planet-lab--home' : 'planet-lab'} data-testid="planet-preview" data-state={metrics.state}>
      <div ref={mount} className={`planet-lab__canvas${home && !ready ? ' pointer-events-none' : ''}`} aria-hidden={!ready} />
      {!home && <header className="planet-lab__header">
        <button type="button" className="planet-lab__round" aria-label="返回" onClick={() => navigate({ name: 'settings' })}><ArrowLeft size={19} /></button>
        <div className="planet-lab__heading"><span className="planet-lab__eyebrow">CAT PARADISE</span><h1>猫咪的星球</h1><p>{world ? '猫咪大陆 · 火山大陆 · 两极冰盖' : '草原 · 森林 · 弯曲溪流'}</p></div>
        <button type="button" className="planet-lab__round" aria-label="复位星球" disabled={!ready} onClick={() => changeView('reset')}><RotateCcw size={18} /></button>
      </header>}

      {!home && <div className={`planet-lab__view${world ? ' planet-lab__world-view' : ''}`} role="group" aria-label="观察与环境">
        {!world && <><button type="button" disabled={!ready} aria-pressed={view === 'overview'} onClick={() => changeView('overview')}>整球</button>
        <button type="button" disabled={!ready} aria-pressed={view === 'close'} onClick={() => changeView('close')}>近景</button></>}
        {world && <><button type="button" disabled={!ready} onClick={() => controller.current?.focusLandscape('meadow')}>草原细节</button>
        <button type="button" disabled={!ready} onClick={() => controller.current?.focusLandscape('dunes')}>沙丘</button></>}
        {world && <button type="button" aria-expanded={showEnvironment} aria-controls="planet-environment" disabled={!ready}
          onClick={() => { setPartnerMode(null); setShowEnvironment(value => !value) }}>环境</button>}
        {world && <button type="button" aria-expanded={!!partnerMode} aria-controls="planet-partners"
          onClick={() => { setShowEnvironment(false); if (partnerMode) setPartnerMode(null); else showPartners('all') }}>伙伴</button>}
        <button type="button" onClick={switchLayout}>{world ? '返回草原小样' : '全星球布局'}</button>
      </div>}

      {world && showEnvironment && <div className="planet-lab__world-effects" id="planet-environment" role="group" aria-label="环境动态">
        <button type="button" aria-pressed={options.water} onClick={() => toggle('water')}>水面动态</button>
        <button type="button" aria-pressed={options.paused} onClick={() => toggle('paused')}>{options.paused ? '继续动态' : '暂停动态'}</button>
        <button type="button" aria-pressed={options.lowQuality} onClick={() => toggle('lowQuality')}>低画质</button>
        <button type="button" aria-pressed={options.reducedMotion || systemReduced} disabled={systemReduced}
          onClick={() => toggle('reducedMotion')}>{systemReduced ? '系统减少动态' : '减少动态'}</button>
      </div>}

      {!home && metrics.state === 'loading' && <div className="planet-lab__loading" role="status"><span className="planet-lab__spinner" /><strong>星球正在醒来</strong><small>正在载入模型与毛绒材质</small></div>}
      {metrics.state === 'context-lost' && <div className="planet-lab__loading" role="status"><strong>正在恢复星球画面</strong><small>模型与镜头会在恢复后继续显示</small></div>}
      {metrics.state === 'error' && <div className="planet-lab__loading" role="alert"><strong>暂时没能打开星球</strong><small>{metrics.error}</small><button type="button" onClick={() => { setMetrics(initialMetrics); setRetry(x => x + 1) }}>重新载入</button></div>}

      {world && partnerMode ? <PlanetPartners
        mode={partnerMode} signedIn={!!owner} pets={pets} devices={devices}
        routinePetId={bindings.petId} stationDeviceId={bindings.deviceId} canLocateStation={ready && stationVisible}
        error={partnerError} onClose={() => setPartnerMode(null)}
        onLogin={() => navigate({ name: 'splash' })}
        onPet={id => openPet(id, partnerMode === 'pet')}
        onDevice={id => openDevice(id, partnerMode === 'station')}
        onConfigure={showPartners}
        onAddPet={() => navigate({ name: 'petCapture', returnTo: planetReturn() })}
        onScan={() => navigate({ name: 'scan', expectProductId: partnerMode === 'station' ? 'smart-water' : undefined, returnTo: planetReturn() })}
        onLocateStation={() => { setPartnerMode(null); setShowRoutineViews(false); controller.current?.focusWaterStation() }}
      /> : home ? null : world ? <section className="planet-lab__panel planet-lab__world-panel" aria-label="全星球布局">
        <div className="planet-lab__panel-top"><h2>全星球布局</h2><div className="planet-lab__landmarks"><button className="planet-lab__desert" type="button" disabled={!ready} onClick={() => { setShowRoutineViews(false); controller.current?.focusCatRoutine() }}>猫咪行程</button><button className="planet-lab__desert" type="button" disabled={!ready} onClick={() => controller.current?.focusVolcano()}>熔心火山</button><button className="planet-lab__desert" type="button" disabled={!ready} onClick={() => controller.current?.focusDesert()}>草沙交界</button></div></div>
        <div className="planet-lab__activity">
          <p className="planet-lab__message" role="status">{ready ? message : '正在准备星球'}</p>
          {ready && activity && <button className={routineActive ? 'planet-lab__routine-action' : 'planet-lab__desert'} type="button" onClick={() => controller.current?.toggleCatActivity()}>{activityLabel}</button>}
          {!activity && resumeRoutine}
        </div>
        {activity && resumeRoutine}
        {viewsCollapsible && <button className="planet-lab__routine-views" type="button" aria-expanded={showRoutineViews} aria-controls="planet-world-views" onClick={() => setShowRoutineViews(value => !value)}>{showRoutineViews ? '收起其他视角' : '展开其他视角'}</button>}
        <div id="planet-world-views" hidden={viewsCollapsible && !showRoutineViews}>
          <div className="planet-lab__angles planet-lab__directions">{directions.map(([id, label]) =>
            <button key={id} type="button" disabled={!ready} onClick={() => controller.current?.face(id)}>{label}</button>
          )}</div>
          <div className="planet-lab__angles" role="group" aria-label="林区近景"><span>林区近景</span>{forestRegions.map(region =>
            <button key={region} type="button" disabled={!ready} onClick={() => controller.current?.focusForest(region)}>{worldLabels[region]}</button>
          )}</div>
          <div className="planet-lab__angles" role="group" aria-label="水系近景"><span>水系近景</span>{([['north','北桥'],['south','南桥'],['mouth','入海口']] as const).map(([id,label]) =>
            <button key={id} type="button" disabled={!ready} onClick={() => controller.current?.focusWaterway(id)}>{label}</button>
          )}
            <button type="button" disabled={!ready} onClick={() => controller.current?.focusCatWalk()}>沿溪散步</button>
          </div>
          <div className="planet-lab__angles" role="group" aria-label="海岸近景"><span>海岸近景</span>
            <button type="button" disabled={!ready} onClick={() => controller.current?.focusShore('overview')}>海岸全景</button>
            <button type="button" disabled={!ready} onClick={() => controller.current?.focusShore('island')}>肉垫岛</button>
            <button type="button" disabled={!ready} onClick={() => controller.current?.focusShore('rocks')}>岩石岸线</button>
          </div>
          <div className="planet-lab__angles" role="group" aria-label="极地近景"><span>极地近景</span>
            <button type="button" disabled={!ready} onClick={() => controller.current?.focusPolar('north')}>北极冰盖</button>
            <button type="button" disabled={!ready} onClick={() => controller.current?.focusPolar('south')}>南极冰盖</button>
          </div>
          <div className="planet-lab__angles" role="group" aria-label="猫咪设施"><span>猫咪设施</span>
            <button type="button" disabled={!ready} onClick={() => controller.current?.focusFacility('den-north')}>树洞猫窝</button>
            <button type="button" disabled={!ready} onClick={() => controller.current?.focusFacility('perch-north')}>木质猫爬架</button>
            <button type="button" disabled={!ready} onClick={() => controller.current?.focusFacility('ridge-high')}>攀爬山</button>
          </div>
        </div>
      </section> : <section className="planet-lab__panel">
        <div className="planet-lab__panel-top"><div><span className="planet-lab__eyebrow">一小片温暖的世界</span><h2>风掠过草尖，溪水轻轻流动。</h2></div><button type="button" className="planet-lab__round" aria-label={options.paused ? '继续动态' : '暂停动态'} aria-pressed={options.paused} disabled={!ready} onClick={() => toggle('paused')}>{options.paused ? <Play size={17} /> : <Pause size={17} />}</button></div>
        <p className="planet-lab__message" role="status" aria-live="polite">{message}</p>
        <div className="planet-lab__environment" role="group" aria-label="环境动态">
          <button type="button" aria-pressed={options.wind} disabled={!ready} onClick={() => toggle('wind')}><Leaf size={15} />风吹草动</button>
          <button type="button" aria-pressed={options.water} disabled={!ready} onClick={() => toggle('water')}><Waves size={16} />流水</button>
          <button type="button" disabled={!ready} onClick={() => controller.current?.greet()}>和猫咪打招呼</button>
        </div>
        <div className="planet-lab__angles"><span>角度对照</span>{([['center', '正中'], ['side', '斜侧'], ['edge', '边缘']] as const).map(([id, label]) => <button type="button" disabled={!ready} key={id} onClick={() => changeView(id)}>{label}</button>)}</div>
        <div className="planet-lab__footer"><span>拖动转球 · 双指缩放</span><button type="button" aria-expanded={showMetrics} onClick={() => setShowMetrics(x => !x)}><ChartNoAxesCombined size={14} />{showMetrics ? '收起指标' : '显示指标'}</button></div>
        {showMetrics && <div className="planet-lab__metrics">
          <dl><div><dt>帧率 / P95</dt><dd>{metrics.fps} / {metrics.frameP95Ms} ms</dd></div><div><dt>提交 / 三角面（含阴影）</dt><dd>{metrics.calls} / {metrics.triangles.toLocaleString()}</dd></div><div><dt>资源载入</dt><dd>{(metrics.loadedBytes / 1048576).toFixed(2)} MiB</dd></div><div><dt>径向 / 河道接缝误差</dt><dd>{metrics.radialErrorDeg.toFixed(5)}° / {metrics.riverSeamErrorPU} PU</dd></div></dl>
          <div className="planet-lab__options"><button type="button" aria-pressed={options.lowQuality} onClick={() => toggle('lowQuality')}>低画质</button><button type="button" aria-pressed={options.reducedMotion || systemReduced} disabled={systemReduced} onClick={() => toggle('reducedMotion')}>{systemReduced ? '系统减少动态' : '减少动态'}</button></div>
          <small>球面小样 · {metrics.version} · 实机表现待验证</small>
        </div>}
      </section>}
      {home && located && selected && <div data-testid="planet-located" className="absolute left-1/2 z-20 flex max-w-[90%] -translate-x-1/2 items-center rounded-full bg-[#fff9ed]/90 px-2 text-sm text-[#543c27] shadow-md backdrop-blur-md" style={{ top: 'calc(env(safe-area-inset-top) + 68px)' }}>
        <button type="button" className="h-11 min-w-0 truncate px-3" onClick={() => located.kind === 'pet' ? openPet(located.id) : openDevice(located.id)}>
          {selected.name} · {located.kind === 'pet' ? '查看档案' : '设备详情'}
        </button>
        <button type="button" aria-label="结束定位" className="size-11 shrink-0 text-xl" onClick={() => controller.current?.locate()}>×</button>
      </div>}
      {home && <PlanetHomeNavigation getReturnRoute={() => planetReturn(false)} showPending={!showEnvironment && !partnerMode && !located} />}
      <output hidden aria-hidden="true" data-testid="planet-preview-metrics">{JSON.stringify(metrics)}</output>
    </main>
  )
}
