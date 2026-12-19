import type { Groom } from './fur'
import { watchModelVisibility } from '../components/modelVisibility'
import type { Section, Shape } from './shape'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { buildPaintableCat } from './coat'
import { createStudioEnvironment } from './studioEnvironment'
import type { CatCoat } from './coatData'
import type { PaintStroke } from './coat'

export async function openCatStudio(canvas: HTMLCanvasElement, signal: AbortSignal, coat?: CatCoat, { transparent = false } = {}) {
  const cat = await buildPaintableCat(signal, coat)
  let renderer: T.WebGLRenderer
  try {
    signal.throwIfAborted()
    renderer = new T.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: true, alpha: transparent })
  } catch (error) {
    cat.dispose()
    throw error
  }
  const environmentSource = createStudioEnvironment()
  const environmentGenerator = new T.PMREMGenerator(renderer)
  let environment = environmentGenerator.fromEquirectangular(environmentSource).texture
  environmentSource.dispose()
  environmentGenerator.dispose()

  const scene = new T.Scene()
  if (!transparent) scene.background = new T.Color('#eee6d8')
  scene.environment = environment
  scene.environmentIntensity = .5
  const camera = new T.PerspectiveCamera(36, 1, 0.05, 30)
  const startCamera = new T.Vector3(1.9, 1.48, 3.07)
  camera.position.copy(startCamera)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3))
  renderer.toneMapping = T.AgXToneMapping
  renderer.toneMappingExposure = 1.02
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  const hemisphere = new T.HemisphereLight('#ffe8cf', '#806f5c', .6)
  scene.add(cat.model, hemisphere)
  const key = new T.DirectionalLight('#fff0dc', 2.4)
  key.position.set(-2.7, 4, 2.4)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = key.shadow.camera.bottom = -2
  key.shadow.camera.right = key.shadow.camera.top = 2
  key.shadow.normalBias = 0.028
  scene.add(key)
  const fill = new T.DirectionalLight('#dbe7ff', .8)
  fill.position.set(3.4, 3, 2.4)
  scene.add(fill)
  const rim = new T.DirectionalLight('#ffe1bd', 2)
  rim.position.set(1.2, 4.2, -3.4)
  scene.add(rim)
  const bounce = new T.DirectionalLight('#fff7ef', .7)
  bounce.position.set(-2.5, 5, -1.8)
  scene.add(bounce)
  const floor = new T.Mesh(new T.PlaneGeometry(150, 150), new T.ShadowMaterial({ opacity: 0.16, depthWrite: false }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.008
  floor.receiveShadow = true
  scene.add(floor)

  const orbit = new OrbitControls(camera, canvas)
  orbit.target.set(0, 0.72, 0)
  orbit.enablePan = false
  orbit.enabled = false
  orbit.minDistance = 1.35
  orbit.maxDistance = 6.2
  orbit.update()

  let frame = 0
  const draw = () => {
    if (frame || signal.aborted) return
    frame = requestAnimationFrame(() => {
      frame = 0
      renderer.render(scene, camera)
    })
  }
  const restoreEnvironment = () => {
    const source = createStudioEnvironment()
    const generator = new T.PMREMGenerator(renderer)
    const next = generator.fromEquirectangular(source).texture
    source.dispose()
    generator.dispose()
    scene.environment = next
    environment.dispose()
    environment = next
    draw()
  }
  canvas.addEventListener('webglcontextrestored', restoreEnvironment)
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    draw()
  }
  orbit.addEventListener('change', draw)
  const observer = new ResizeObserver(resize)
  const unwatch = watchModelVisibility(canvas, () => {
    cancelAnimationFrame(frame)
    frame = 0
    renderer.shadowMap.needsUpdate = true
    resize()
  })
  observer.observe(canvas)
  resize()

  const pointer = new T.Vector2()
  const pigment = new T.Color()
  const cameraArm = new T.Vector3()

  let transition = 0
  function stopFocus() {
    cancelAnimationFrame(transition)
    transition = 0
  }

  function zoom(factor: number) {
    stopFocus()
    cameraArm.copy(camera.position).sub(orbit.target)
    cameraArm.setLength(T.MathUtils.clamp(cameraArm.length() * factor, orbit.minDistance, orbit.maxDistance))
    camera.position.copy(orbit.target).add(cameraArm)
    orbit.update()
    draw()
  }

  return {
    save: cat.save,
    reshape(shape?: Shape) {
      const changed = cat.reshape(shape)
      renderer.shadowMap.needsUpdate = true
      draw()
      return changed
    },
    focus(section?: Section) {
      const portrait = section && section !== '毛发' && section !== '身材' && section !== '尾巴'
      stopFocus()
      const target = new T.Vector3(0, portrait ? 1.02 : .72, portrait ? .4 : 0)
      const end = startCamera.clone()
      if (portrait) end.set(0, 1.1, 2.62)
      if (section === '尾巴') end.set(3, 1.48, -2.4)
      const from = camera.position.clone()
      const pivot = orbit.target.clone()
      const start = performance.now()
      const duration = section && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 230 : 0
      function move(now: number) {
        const progress = duration ? T.MathUtils.smoothstep(now - start, 0, duration) : 1
        orbit.target.lerpVectors(pivot, target, progress)
        camera.position.lerpVectors(from, end, progress)
        orbit.update()
        draw()
        if (progress < 1) transition = requestAnimationFrame(move)
      }
      move(start)
    },
    zoom,
    orbitBy(dx: number, dy: number, scale = 1) {
      stopFocus()
      const radiansPerPixel = 2 * Math.PI / Math.max(1, canvas.clientHeight)
      if (dx) orbit.rotateLeft(dx * radiansPerPixel)
      if (dy) orbit.rotateUp(dy * radiansPerPixel)
      if (scale !== 1) zoom(scale)
    },
    brushDiameter(radius: number) {
      const depth = camera.position.distanceTo(orbit.target)
      return Math.max(6, radius * canvas.clientHeight / (depth * Math.tan(T.MathUtils.degToRad(camera.fov / 2))))
    },
    resetView() {
      stopFocus()
      orbit.target.set(0, .72, 0)
      camera.position.set(0, orbit.target.y, startCamera.distanceTo(orbit.target))
      orbit.update()
      draw()
    },
    paint(x: number, y: number, radius: number, hex: string | null, stroke: PaintStroke, groom?: Groom) {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      pointer.set((x - rect.left) * 2 / rect.width - 1, 1 - (y - rect.top) * 2 / rect.height)
      if (hex !== null) pigment.set(hex)
      camera.updateMatrixWorld()
      if (cat.stamp(pointer, camera, radius, hex === null ? null : pigment, stroke, groom)) draw()
    },
    undo(stroke: PaintStroke) {
      cat.undo(stroke)
      draw()
    },
    dispose() {
      stopFocus()
      cancelAnimationFrame(frame)
      unwatch()
      canvas.removeEventListener('webglcontextrestored', restoreEnvironment)
      observer.disconnect()
      orbit.dispose()
      floor.geometry.dispose()
      floor.material.dispose()
      key.shadow.dispose()
      environment.dispose()
      cat.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

export type CatStudioStage = Awaited<ReturnType<typeof openCatStudio>>
