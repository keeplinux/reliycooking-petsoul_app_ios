import { watchModelVisibility } from './modelVisibility'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { PreviewManifest } from '../planet-preview/types'

const assetBase = import.meta.env.BASE_URL + 'planet-preview/'

type ModelControls = { rotate: (x: number, y: number) => void; reset: () => void }

function disposeModel(model: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  model.traverse(node => {
    if (node instanceof THREE.Mesh) {
      geometries.add(node.geometry)
      const meshMaterials: THREE.Material[] = Array.isArray(node.material) ? node.material : [node.material]
      meshMaterials.forEach(material => materials.add(material))
    }
  })
  geometries.forEach(geometry => geometry.dispose())
  materials.forEach(material => material.dispose())
}

async function loadWaterStation(signal: AbortSignal) {
  const response = await fetch(assetBase + 'world.json', { signal })
  if (!response.ok) throw Error('饮水舱模型索引加载失败')
  const { waterStationModel }: Pick<PreviewManifest, 'waterStationModel'> = await response.json()
  if (!waterStationModel) throw Error('饮水舱模型未找到')
  const model = await fetch(assetBase + waterStationModel.url, { signal })
  if (!model.ok) throw Error('饮水舱模型加载失败')
  return (await new GLTFLoader().parseAsync(await model.arrayBuffer(), assetBase)).scene
}

export function WaterStationPreview({ fullArea = false }: { fullArea?: boolean } = {}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const controls = useRef<ModelControls>(null)
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean }>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'fallback'>('loading')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const abort = new AbortController()
    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
    camera.position.z = 3
    const turntable = new THREE.Group()
    turntable.position.y = 0.08
    scene.add(turntable, new THREE.HemisphereLight(0xfff8ee, 0x9b9eaa, 1.65))
    const key = new THREE.DirectionalLight(0xffefe0, 2.35)
    key.position.set(-2.5, 3, 4)
    const rim = new THREE.DirectionalLight(0xe4efff, 1.5)
    rim.position.set(3, 2, -3)
    scene.add(key, rim)

    let renderer: THREE.WebGLRenderer | undefined
    let model: THREE.Group | undefined
    let resetFrame = 0
    const render = () => renderer?.render(scene, camera)
    const cancelReset = () => cancelAnimationFrame(resetFrame)
    const reset = () => {
      cancelReset()
      const pitch = turntable.rotation.x
      const yaw = THREE.MathUtils.euclideanModulo(turntable.rotation.y + Math.PI, Math.PI * 2) - Math.PI
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        turntable.rotation.set(0, 0, 0)
        render()
        return
      }
      const started = performance.now()
      const step = (now: number) => {
        const progress = Math.min(1, Math.max(0, (now - started) / 240))
        const remaining = (1 - progress) ** 3
        turntable.rotation.set(pitch * remaining, yaw * remaining, 0)
        render()
        if (progress < 1) resetFrame = requestAnimationFrame(step)
      }
      resetFrame = requestAnimationFrame(step)
    }
    const fit = () => {
      if (!renderer) return
      const { clientWidth: width, clientHeight: height } = canvas
      if (!width || !height) return
      const halfWidth = 0.99 * width / height
      camera.left = -halfWidth
      camera.right = halfWidth
      camera.top = 0.99
      camera.bottom = -0.99
      camera.updateProjectionMatrix()
      renderer.setSize(width, height, false)
      render()
    }
    const resize = new ResizeObserver(fit)

    const showFallback = () => {
      controls.current = null
      cancelReset()
      resize.disconnect()
      setState('fallback')
    }
    const unwatch = watchModelVisibility(canvas, () => {
      if (!renderer || renderer.getContext().isContextLost()) return
      fit()
      setState('ready')
    }, () => {
      cancelReset()
      drag.current = null
      setState('fallback')
    })

    loadWaterStation(abort.signal).then(result => {
      if (abort.signal.aborted) {
        disposeModel(result)
        return
      }
      model = result
      const bounds = new THREE.Box3().setFromObject(model)
      const size = bounds.getSize(new THREE.Vector3())
      const scale = 1.58 / Math.max(size.x, size.y, size.z)
      const centered = new THREE.Group()
      centered.add(model)
      centered.position.copy(bounds.getCenter(new THREE.Vector3())).multiplyScalar(-scale)
      centered.scale.setScalar(scale)
      turntable.add(centered)

      renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true, alpha: true, antialias: true })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.25
      const syncPose = () => {
        canvas.dataset.yaw = turntable.rotation.y.toFixed(3)
        canvas.dataset.pitch = turntable.rotation.x.toFixed(3)
      }
      syncPose()
      controls.current = {
        rotate: (x, y) => {
          cancelReset()
          turntable.rotation.y += x * 0.014
          turntable.rotation.x = THREE.MathUtils.clamp(turntable.rotation.x + y * 0.014, -Math.PI / 2, Math.PI / 2)
          syncPose()
          render()
        },
        reset: () => {
          reset()
          canvas.dataset.yaw = '0.000'
          canvas.dataset.pitch = '0.000'
        },
      }
      resize.observe(canvas)
      setState('ready')
    }).catch(() => {
      if (!abort.signal.aborted) showFallback()
    })

    return () => {
      abort.abort()
      controls.current = null
      cancelReset()
      resize.disconnect()
      unwatch()
      if (model) disposeModel(model)
      renderer?.dispose()
      renderer?.forceContextLoss()
    }
  }, [])

  return (
    <div data-testid="water-station-preview" data-state={state} className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-[#e9e5da]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,#f7f4ed_0%,#ece8de_55%,#ded9cb_100%)]" />
      {state === 'ready' && <div className="pointer-events-none absolute inset-x-[27%] bottom-[15%] h-[6%] rounded-[50%] bg-[#42372b]/25 blur-md" />}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 h-full w-full ${state === 'ready' ? '' : 'invisible'}`}
      />
      {state !== 'ready' && (
        <img
          src={import.meta.env.BASE_URL + 'products/water-station-front.webp'}
          alt="宠物饮水舱正面"
          className="pointer-events-none absolute inset-0 m-auto h-[82%] w-auto max-w-[85%] object-contain mix-blend-multiply"
        />
      )}
      {state === 'ready' && (
        <>
          {/* 只有模型中央响应上下拖动，留出两侧用于滚动商城。 */}
          <button
            type="button"
            aria-label="饮水舱模型，轻点回正"
            className={`absolute ${fullArea ? 'inset-0' : 'inset-x-[22%] top-[7%] bottom-[12%]'} touch-none select-none cursor-grab rounded-2xl active:cursor-grabbing`}
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0) return
              drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={event => {
              const pointer = drag.current
              if (!pointer || pointer.id !== event.pointerId) return
              const x = event.clientX - pointer.x
              const y = event.clientY - pointer.y
              if (!pointer.moved && Math.hypot(x, y) < 5) return
              pointer.moved = true
              controls.current?.rotate(x, y)
              pointer.x = event.clientX
              pointer.y = event.clientY
            }}
            onPointerUp={event => {
              const pointer = drag.current
              if (pointer?.id === event.pointerId && !pointer.moved) controls.current?.reset()
              drag.current = null
            }}
            onLostPointerCapture={() => { drag.current = null }}
            onClick={event => {
              if (event.detail === 0) controls.current?.reset()
            }}
          />
          <p className="pointer-events-none absolute inset-x-0 bottom-2 m-0 text-center text-xs text-[#392c20]">拖动旋转 · 轻点回正</p>
        </>
      )}
    </div>
  )
}
