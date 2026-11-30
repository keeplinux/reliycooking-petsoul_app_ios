import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChartNoAxesCombined, Leaf, Pause, Play, RotateCcw, Waves } from 'lucide-react'
import { useApp } from '../appContext'
import { createPlanetPreview } from '../planet-preview/controller'
import type { PreviewController } from '../planet-preview/controller'
import type { PreviewMetrics, PreviewOptions } from '../planet-preview/types'
import { directions, forestRegions, worldLabels } from '../planet-preview/world'
import '../planet-preview/preview.css'

const initialMetrics: PreviewMetrics = {
  state: 'loading', version: '正在载入', fps: 0, frameP95Ms: 0, calls: 0, triangles: 0, geometries: 0, textures: 0,
  loadedBytes: 0, simulationTime: 0, rootQuaternion: [0, 0, 0, 1], radialErrorDeg: 0, riverSeamErrorPU: 0,
  clickCount: 0, dragCount: 0, pointerCount: 0, contextRestoreCount: 0, reducedMotion: false, paused: false, hidden: false, catScreen: null,
}

export default function PlanetPreview() {
  const { navigate, account } = useApp()
  const mount = useRef<HTMLDivElement>(null)
  const controller = useRef<PreviewController | null>(null)
  const [metrics, setMetrics] = useState(initialMetrics)
  const [message, setMessage] = useState('正在准备一片柔软的草原…')
  const [world, setWorld] = useState(() => new URLSearchParams(location.search).get('layout') === 'world')
  const [view, setView] = useState('overview')
  const [showMetrics, setShowMetrics] = useState(false)
  const [retry, setRetry] = useState(0)
  const [systemReduced, setSystemReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [options, setOptions] = useState<PreviewOptions>({ wind: true, water: true, paused: false, reducedMotion: false, lowQuality: false })

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setSystemReduced(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    const element = mount.current
    if (!element) return
    let active = true
    try {
      controller.current = createPlanetPreview(element, next => { if (active) setMetrics(next) }, next => { if (active) setMessage(next) }, world)
    } catch (cause) {
      queueMicrotask(() => { if (active) setMetrics({ ...initialMetrics, state: 'error', error: cause instanceof Error ? cause.message : '无法开启三维预览' }) })
    }
    return () => { active = false; controller.current?.dispose(); controller.current = null }
  }, [retry, world])

  useEffect(() => { controller.current?.setOptions({ ...options, reducedMotion: options.reducedMotion || systemReduced }) }, [options, systemReduced, retry, world])

  const changeView = (next: 'overview' | 'close' | 'center' | 'side' | 'edge' | 'reset') => {
    if (next === 'overview' || next === 'close' || next === 'reset') setView(next === 'reset' ? 'overview' : next)
    if (next === 'side' || next === 'edge') setView('overview')
    controller.current?.setView(next)
  }
  const switchLayout = () => {
    setMetrics(initialMetrics)
    setWorld(!world)
    setView('overview')
    setShowMetrics(false)
  }
  const toggle = (key: keyof PreviewOptions) => setOptions(current => ({ ...current, [key]: !current[key] }))
  const ready = metrics.state === 'ready'
  const activity = metrics.activity
  const activityLabel = activity?.phase === 'playing' ? '结束演示'
    : activity?.phase === 'step' ? '下一步'
      : activity?.phase === 'arrived' ? (activity.kind === 'rest' ? '演示出窝' : '演示下去')
        : activity?.phase === 'done' ? '再演示一次'
          : activity?.kind === 'walk' ? '开始散步'
            : activity?.kind === 'rest' ? '演示入窝' : '演示攀爬'

  return (
    <main className="planet-lab" data-testid="planet-preview" data-state={metrics.state}>
      <div ref={mount} className="planet-lab__canvas" />
      <header className="planet-lab__header">
        <button type="button" className="planet-lab__round" aria-label="返回" onClick={() => navigate({ name: account ? 'settings' : 'splash' })}><ArrowLeft size={19} /></button>
        <div className="planet-lab__heading"><span className="planet-lab__eyebrow">CAT PARADISE</span><h1>猫咪的星球</h1><p>{world ? '猫咪大陆 · 火山大陆 · 两极冰盖' : '草原 · 森林 · 弯曲溪流'}</p></div>
        <button type="button" className="planet-lab__round" aria-label="复位星球" disabled={!ready} onClick={() => changeView('reset')}><RotateCcw size={18} /></button>
      </header>

      <div className="planet-lab__view" role="group" aria-label="观察距离">
        {!world && <><button type="button" disabled={!ready} aria-pressed={view === 'overview'} onClick={() => changeView('overview')}>整球</button>
        <button type="button" disabled={!ready} aria-pressed={view === 'close'} onClick={() => changeView('close')}>近景</button></>}
        <button type="button" onClick={switchLayout}>{world ? '返回草原小样' : '全星球布局'}</button>
      </div>

      {metrics.state === 'loading' && <div className="planet-lab__loading" role="status"><span className="planet-lab__spinner" /><strong>星球正在醒来</strong><small>正在载入模型与毛绒材质</small></div>}
      {metrics.state === 'context-lost' && <div className="planet-lab__loading" role="status"><strong>正在恢复星球画面</strong><small>模型与镜头会在恢复后继续显示</small></div>}
      {metrics.state === 'error' && <div className="planet-lab__loading" role="alert"><strong>暂时没能打开星球</strong><small>{metrics.error}</small><button type="button" onClick={() => { setMetrics(initialMetrics); setRetry(x => x + 1) }}>重新载入</button></div>}

      {world ? <section className="planet-lab__panel planet-lab__world-panel" aria-label="全星球布局">
        <div className="planet-lab__panel-top"><h2>全星球布局</h2><div className="planet-lab__landmarks"><button className="planet-lab__desert" type="button" disabled={!ready} onClick={() => controller.current?.focusVolcano()}>熔心火山</button><button className="planet-lab__desert" type="button" disabled={!ready} onClick={() => controller.current?.focusDesert()}>草沙交界</button></div></div>
        <div className="planet-lab__activity">
          <p className="planet-lab__message" role="status">{ready ? message : '正在准备星球'}</p>
          {ready && activity && <button className="planet-lab__desert" type="button" onClick={() => controller.current?.toggleCatActivity()}>{activityLabel}</button>}
        </div>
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
        <div className="planet-lab__angles" role="group" aria-label="极地近景"><span>极地近景</span>
          <button type="button" disabled={!ready} onClick={() => controller.current?.focusPolar('north')}>北极冰盖</button>
          <button type="button" disabled={!ready} onClick={() => controller.current?.focusPolar('south')}>南极冰盖</button>
        </div>
        <div className="planet-lab__angles" role="group" aria-label="猫咪设施"><span>猫咪设施</span>
          <button type="button" disabled={!ready} onClick={() => controller.current?.focusFacility('den-north')}>树洞猫窝</button>
          <button type="button" disabled={!ready} onClick={() => controller.current?.focusFacility('perch-north')}>木质猫爬架</button>
          <button type="button" disabled={!ready} onClick={() => controller.current?.focusFacility('ridge-high')}>攀爬山</button>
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
      <output hidden aria-hidden="true" data-testid="planet-preview-metrics">{JSON.stringify(metrics)}</output>
    </main>
  )
}
