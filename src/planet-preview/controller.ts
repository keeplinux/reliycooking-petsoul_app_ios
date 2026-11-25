import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createFeltMaterials } from './materials'
import type { FeltTextures, MotionUniforms } from './materials'
import type { ModelSpec, Placement, PreviewManifest, PreviewMetrics, PreviewOptions } from './types'

const BASE = import.meta.env.BASE_URL + 'planet-preview/'
const UP = new T.Vector3(0, 1, 0)
const Z = new T.Vector3(0, 0, 1)
const defaults: PreviewOptions = { wind: true, water: true, paused: false, reducedMotion: false, lowQuality: false }

export interface PreviewController {
  setOptions(options: PreviewOptions): void
  setView(view: 'overview' | 'close' | 'center' | 'side' | 'edge' | 'reset'): void
  greet(): void
  dispose(): void
}

export function createPlanetPreview(mount: HTMLDivElement, onMetrics: (metrics: PreviewMetrics) => void, onMessage: (message: string) => void): PreviewController {
  let options = { ...defaults }, disposed = false, simulationTime = 0, lastTime = 0, lastRender = 0, lastMetrics = 0
  let windFrozen = 0, waterFrozen = 0, raf = 0, state: PreviewMetrics['state'] = 'loading', error: string | undefined
  let manifest: PreviewManifest | undefined, assetsReady = false, contextLost = false, loadedBytes = 0, clickCount = 0, dragCount = 0, contextRestoreCount = 0
  const abort = new AbortController()
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default' })
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = .98
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.info.autoReset = false
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;'
  renderer.domElement.setAttribute('aria-label', '可旋转的毛绒星球，拖动转球，双指缩放')
  renderer.domElement.dataset.testid = 'planet-preview-canvas'
  mount.appendChild(renderer.domElement)
  const scene = new T.Scene()
  scene.background = new T.Color('#ece6d9')
  scene.add(new T.HemisphereLight('#fff6e5', '#a6ad9b', .95))
  const sun = new T.DirectionalLight('#fff4df', 2.4)
  sun.position.set(-6, 9, 9)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: .1, far: 30 })
  sun.shadow.normalBias = .006
  sun.shadow.bias = -.0002
  scene.add(sun)
  const camera = new T.PerspectiveCamera(42, 1, .03, 100)
  const cameraDirection = new T.Vector3(0, 3.7, 8.2).normalize()
  let distance = 10.4, distanceTarget = distance
  const planet = new T.Group()
  planet.name = 'planet_preview_root'
  scene.add(planet)
  let targetRotation: T.Quaternion | null = null
  let baseRotation = new T.Quaternion()
  const regionNormal = new T.Vector3(0, 0, 1)
  const motion: MotionUniforms = {
    time: { value: 0 }, windTime: { value: 0 }, waterTime: { value: 0 },
    windWorld: { value: new T.Vector3(1, 0, .25).normalize() }, reduced: { value: 0 },
  }
  let materialLibrary: ReturnType<typeof createFeltMaterials> | undefined
  const geometries = new Set<T.BufferGeometry>(), textures = new Set<T.Texture>(), sourceMaterials = new Set<T.Material>()
  const images: ImageBitmap[] = [], instancedMeshes: T.InstancedMesh[] = []
  let cat: T.Object3D | undefined, head: T.Object3D | undefined, tail: T.Object3D | undefined, greetUntil = 0
  const frameIntervals: number[] = []
  const pointers = new Map<number, { x: number; y: number }>()
  let gesture: { x: number; y: number; id: number; cancelled: boolean; dragged: boolean; downKind: string | null } | null = null
  let pinchDistance = 0, pinchCameraDistance = 0
  const raycaster = new T.Raycaster()
  const pointer = new T.Vector2()
  const ringMaterial = new T.MeshBasicMaterial({ color: '#f5efd8', transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide })
  const ringGeometry = new T.RingGeometry(.075, .081, 48)
  const ring = new T.Mesh(ringGeometry, ringMaterial)
  ring.raycast = () => {}
  ring.visible = false
  planet.add(ring)
  geometries.add(ringGeometry)
  let rippleAt = -Infinity

  const emit = () => {
    const catPoint = cat?.localToWorld(new T.Vector3(0, .09, 0)).project(camera)
    const rect = renderer.domElement.getBoundingClientRect()
    const sorted = [...frameIntervals].sort((a, b) => a - b)
    const p95 = sorted.length ? sorted[Math.floor((sorted.length - 1) * .95)] : 0
    const radialError = manifest?.models.filter(m => m.instances).flatMap(m => m.instances ?? []).reduce((max, i) => {
      const radial = new T.Vector3().fromArray(i.position).normalize()
      const up = UP.clone().applyQuaternion(new T.Quaternion().fromArray(i.quaternion))
      return Math.max(max, T.MathUtils.radToDeg(Math.acos(T.MathUtils.clamp(radial.dot(up), -1, 1))))
    }, 0) ?? 0
    onMetrics({ state, version: manifest?.version ?? '正在载入', fps: sorted.length ? Math.round(1000 / (sorted.reduce((a, b) => a + b, 0) / sorted.length)) : 0,
      frameP95Ms: Math.round(p95 * 10) / 10, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, loadedBytes,
      simulationTime: Math.round(simulationTime * 1000) / 1000, rootQuaternion: planet.quaternion.toArray(), radialErrorDeg: radialError,
      riverSeamErrorPU: manifest?.river.seamMaxPositionErrorPU ?? 0, clickCount, dragCount, pointerCount: pointers.size,
      contextRestoreCount, reducedMotion: options.reducedMotion, paused: options.paused, hidden: document.hidden, error,
      catScreen: catPoint ? [rect.left + (catPoint.x + 1) * rect.width / 2, rect.top + (1 - catPoint.y) * rect.height / 2] : null })
  }
  const applyPlacement = (object: T.Object3D, placement: Placement) => {
    object.position.fromArray(placement.position)
    object.quaternion.fromArray(placement.quaternion)
    object.scale.setScalar(placement.scale)
  }
  const loadBytes = async (url: string, expectedSha?: string) => {
    const response = await fetch(BASE + url, { signal: abort.signal })
    if (!response.ok) throw new Error('素材读取失败：' + url + ' (' + response.status + ')')
    const buffer = await response.arrayBuffer()
    if (expectedSha && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', buffer)
      const actual = Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, '0')).join('')
      if (actual !== expectedSha) throw new Error('素材版本校验失败，请重新载入')
    }
    loadedBytes += buffer.byteLength
    return buffer
  }
  const loadTexture = async (file: string) => {
    const entry = manifest!.textures.find(t => t.url === file)
    if (!entry) throw new Error('材质清单缺失：' + file)
    const buffer = await loadBytes(file, entry.sha256)
    const image = await createImageBitmap(new Blob([buffer], { type: 'image/png' }))
    if (disposed) { image.close(); throw new Error('预览已关闭') }
    images.push(image)
    const texture = new T.Texture(image)
    texture.colorSpace = file.includes('color') ? T.SRGBColorSpace : T.NoColorSpace
    texture.wrapS = texture.wrapT = T.RepeatWrapping
    texture.repeat.set(3, 3)
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
    texture.needsUpdate = true
    textures.add(texture)
    return texture
  }
  const prepare = (root: T.Object3D, spec: ModelSpec) => {
    root.traverse(object => {
      if (!(object instanceof T.Mesh)) return
      geometries.add(object.geometry)
      const original = Array.isArray(object.material) ? object.material : [object.material]
      const name = original[0].name
      original.forEach(m => sourceMaterials.add(m))
      object.material = materialLibrary!.get(name)
      object.customDepthMaterial = materialLibrary!.depth(name)
      object.castShadow = spec.role !== 'water' && name !== 'foliage_fuzz'
      object.receiveShadow = name !== 'foliage_fuzz'
    })
  }
  const buildInstances = (source: T.Object3D, spec: ModelSpec) => {
    source.updateMatrixWorld(true)
    source.traverse(object => {
      if (!(object instanceof T.Mesh)) return
      const batch = new T.InstancedMesh(object.geometry, object.material, spec.instances!.length)
      batch.name = spec.id + ':' + object.name
      batch.customDepthMaterial = object.customDepthMaterial
      batch.castShadow = object.castShadow
      batch.receiveShadow = object.receiveShadow
      const placementObject = new T.Object3D()
      for (let i = 0; i < spec.instances!.length; i++) {
        applyPlacement(placementObject, spec.instances![i]); placementObject.updateMatrix()
        batch.setMatrixAt(i, placementObject.matrix.clone().multiply(object.matrixWorld))
      }
      batch.instanceMatrix.needsUpdate = true
      batch.computeBoundingSphere()
      if (batch.boundingSphere) batch.boundingSphere.radius += .06
      planet.add(batch)
      instancedMeshes.push(batch)
    })
  }
  void (async () => {
    const response = await fetch(BASE + 'manifest.json', { signal: abort.signal, cache: 'no-cache' })
    if (!response.ok) throw new Error('星球素材清单读取失败')
    manifest = await response.json() as PreviewManifest
    regionNormal.fromArray(manifest.region.normal)
    baseRotation = new T.Quaternion().setFromUnitVectors(regionNormal, cameraDirection)
    planet.quaternion.copy(baseRotation)
    const [color, normal, roughness] = await Promise.all(['felt-color.png', 'felt-normal.png', 'felt-roughness.png'].map(loadTexture))
    materialLibrary = createFeltMaterials({ color, normal, roughness } satisfies FeltTextures, motion)
    const loaded = await Promise.all(manifest.models.map(async spec => {
      const buffer = await loadBytes(spec.url, spec.sha256)
      const gltf = await new GLTFLoader().parseAsync(buffer, BASE)
      if (disposed) { gltf.scene.traverse(o => { if (o instanceof T.Mesh) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()) } }); return null }
      return { spec, root: gltf.scene }
    }))
    if (disposed) return
    for (const entry of loaded) {
      if (!entry) continue
      const { spec, root } = entry
      prepare(root, spec)
      if (spec.instances) buildInstances(root, spec)
      else {
        if (spec.placement) applyPlacement(root, spec.placement)
        root.userData.pickKind = spec.role === 'cat' ? 'cat' : spec.role === 'water' ? 'water' : 'surface'
        planet.add(root)
      }
      if (spec.role === 'cat') {
        cat = root
        head = root.getObjectByName('head_pivot')
        tail = root.getObjectByName('tail_pivot')
      }
    }
    assetsReady = true
    state = contextLost ? 'context-lost' : 'ready'
    renderer.compile(scene, camera)
    onMessage('小猫正在河边休息，试着点点它。')
    emit()
  })().catch(cause => {
    if (disposed || abort.signal.aborted) return
    state = 'error'; error = cause instanceof Error ? cause.message : '载入失败'; emit()
  })

  function pick(x: number, y: number) {
    const rect = renderer.domElement.getBoundingClientRect()
    pointer.set((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1)
    raycaster.setFromCamera(pointer, camera)
    planet.updateMatrixWorld(true)
    const hits = raycaster.intersectObjects(planet.children, true)
    const hit = hits.find(h => h.object !== ring)
    if (!hit) return null
    let object: T.Object3D | null = hit.object
    while (object && object !== planet) {
      if (object.userData.pickKind) return { kind: object.userData.pickKind as string, point: hit.point }
      object = object.parent
    }
    return { kind: 'surface', point: hit.point }
  }
  function greet() {
    if (!cat || state !== 'ready') return
    greetUntil = simulationTime + 2.2
    clickCount++
    onMessage('喵～小猫向你打了个招呼。')
    emit()
  }
  function down(event: PointerEvent) {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    renderer.domElement.setPointerCapture(event.pointerId)
    if (pointers.size === 1) gesture = { x: event.clientX, y: event.clientY, id: event.pointerId, cancelled: false, dragged: false, downKind: pick(event.clientX, event.clientY)?.kind ?? null }
    else {
      if (gesture) gesture.cancelled = true
      const [a, b] = [...pointers.values()]
      pinchDistance = Math.hypot(a.x - b.x, a.y - b.y)
      pinchCameraDistance = distanceTarget
    }
  }
  function move(event: PointerEvent) {
    const previous = pointers.get(event.pointerId)
    if (!previous) return
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size > 1) {
      const [a, b] = [...pointers.values()]
      distanceTarget = T.MathUtils.clamp(pinchCameraDistance * pinchDistance / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), 4.25, 16)
      return
    }
    if (!gesture || gesture.cancelled) return
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) {
      if (!gesture.dragged) { gesture.dragged = true; dragCount++ }
      targetRotation = null
      const factor = Math.PI * .70 / Math.max(200, mount.clientHeight)
      const right = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
      const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
      planet.rotateOnWorldAxis(up, (event.clientX - previous.x) * factor)
      planet.rotateOnWorldAxis(right, (event.clientY - previous.y) * factor)
    }
  }
  function up(event: PointerEvent) {
    const candidate = gesture
    const wasSingle = pointers.size === 1
    pointers.delete(event.pointerId)
    if (renderer.domElement.hasPointerCapture(event.pointerId)) renderer.domElement.releasePointerCapture(event.pointerId)
    if (candidate?.id === event.pointerId && !candidate.cancelled && !candidate.dragged && wasSingle && event.type === 'pointerup'
      && Math.hypot(event.clientX - candidate.x, event.clientY - candidate.y) <= 8) {
      const hit = pick(event.clientX, event.clientY)
      if (hit && hit.kind === candidate.downKind) {
        if (hit.kind === 'cat') greet()
        else if (hit.kind === 'water') {
          clickCount++; rippleAt = simulationTime
          const local = planet.worldToLocal(hit.point.clone()), n = local.clone().normalize()
          ring.position.copy(local).addScaledVector(n, .013)
          ring.quaternion.setFromUnitVectors(Z, n)
          ring.visible = true
          onMessage('溪水泛起一圈小小的涟漪。')
        } else onMessage('草原和树林沿球面生长，拖动看看不同角度。')
      }
    }
    if (candidate) candidate.cancelled = true
    if (pointers.size === 0) gesture = null
    emit()
  }
  function wheel(event: WheelEvent) {
    event.preventDefault()
    distanceTarget = T.MathUtils.clamp(distanceTarget * Math.exp(event.deltaY * .0013), 4.25, 16)
  }
  const lost = (event: Event) => { event.preventDefault(); contextLost = true; state = 'context-lost'; emit() }
  const restored = () => { contextLost = false; contextRestoreCount++; state = error ? 'error' : assetsReady ? 'ready' : 'loading'; lastTime = 0; emit() }
  const resize = () => {
    const width = mount.clientWidth || 320, height = mount.clientHeight || 640
    const ratio = Math.min(window.devicePixelRatio || 1, options.lowQuality ? 1 : 1.5, 2048 / Math.max(width, height))
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.fov = T.MathUtils.radToDeg(2 * Math.atan(Math.tan(T.MathUtils.degToRad(42) / 2) / Math.min(1, camera.aspect)))
    camera.setViewOffset(width, height, 0, height * .075, width, height)
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(mount)
  resize()
  const visibility = () => {
    lastTime = 0; lastRender = 0
    pointers.clear(); gesture = null
    if (document.hidden) cancelAnimationFrame(raf)
    else if (!disposed) raf = requestAnimationFrame(frame)
  }
  function frame(now: number) {
    if (disposed || document.hidden) return
    raf = requestAnimationFrame(frame)
    if (lastRender && now - lastRender < 1000 / 30 - .6) return
    const dt = lastTime ? Math.min(.05, (now - lastTime) / 1000) : 0
    if (lastRender && state === 'ready') { frameIntervals.push(now - lastRender); if (frameIntervals.length > 180) frameIntervals.shift() }
    lastTime = now; lastRender = now
    if (!options.paused && !options.reducedMotion) simulationTime += dt
    motion.time.value = simulationTime
    motion.windTime.value = options.wind ? simulationTime : windFrozen
    motion.waterTime.value = options.water ? simulationTime : waterFrozen
    motion.reduced.value = options.reducedMotion ? 1 : 0
    if (targetRotation) {
      planet.quaternion.slerp(targetRotation, options.reducedMotion ? 1 : 1 - Math.exp(-dt * 6))
      if (planet.quaternion.angleTo(targetRotation) < .0005) { planet.quaternion.copy(targetRotation); targetRotation = null }
    }
    motion.windWorld.value.set(1, 0, .25).normalize().applyQuaternion(planet.quaternion)
    distance = T.MathUtils.lerp(distance, distanceTarget, options.reducedMotion ? 1 : 1 - Math.exp(-dt * 7))
    camera.position.copy(cameraDirection).multiplyScalar(distance)
    camera.lookAt(0, 0, 0)
    if (head) head.rotation.x = options.reducedMotion ? 0 : Math.sin(simulationTime * 1.5) * .035 + (simulationTime < greetUntil ? Math.sin(simulationTime * 7) * .12 : 0)
    if (tail) tail.rotation.z = options.reducedMotion ? 0 : Math.sin(simulationTime * 1.7) * .12
    if (ring.visible) {
      const t = (simulationTime - rippleAt) / 1.4
      ring.scale.setScalar(.5 + t * 1.6); ringMaterial.opacity = Math.max(0, (1 - t) * .65)
      if (t > 1) ring.visible = false
    }
    renderer.info.reset()
    renderer.render(scene, camera)
    if (now - lastMetrics > 500) { lastMetrics = now; emit() }
  }
  const canvas = renderer.domElement
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restored)
  document.addEventListener('visibilitychange', visibility)
  raf = requestAnimationFrame(frame)

  return {
    setOptions(next) {
      if (options.wind && !next.wind) windFrozen = simulationTime
      if (options.water && !next.water) waterFrozen = simulationTime
      if (options.lowQuality !== next.lowQuality) {
        for (const mesh of instancedMeshes) if (mesh.name.startsWith('grass_clump')) mesh.count = next.lowQuality ? Math.floor(mesh.instanceMatrix.count * .45) : mesh.instanceMatrix.count
        sun.shadow.mapSize.set(next.lowQuality ? 512 : 1024, next.lowQuality ? 512 : 1024)
        sun.shadow.map?.dispose(); sun.shadow.map = null
      }
      options = { ...next }; resize(); emit()
    },
    setView(view) {
      const angle = view === 'side' ? 45 : view === 'edge' ? 77 : 0
      if (view !== 'overview') {
        const target = cameraDirection.clone().applyAxisAngle(new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion), T.MathUtils.degToRad(angle))
        targetRotation = new T.Quaternion().setFromUnitVectors(regionNormal, target)
      }
      distanceTarget = view === 'close' ? 5.8 : view === 'overview' || view === 'reset' || view === 'side' || view === 'edge' ? 10.4 : distanceTarget
      if (view === 'reset') targetRotation = baseRotation.clone()
    },
    greet,
    dispose() {
      if (disposed) return
      disposed = true; abort.abort(); cancelAnimationFrame(raf); observer.disconnect(); pointers.clear()
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('webglcontextlost', lost); canvas.removeEventListener('webglcontextrestored', restored)
      document.removeEventListener('visibilitychange', visibility)
      materialLibrary?.dispose(); sourceMaterials.forEach(m => m.dispose()); geometries.forEach(g => g.dispose())
      textures.forEach(t => t.dispose()); images.forEach(image => image.close()); ringMaterial.dispose()
      sun.shadow.map?.dispose(); renderer.dispose(); canvas.remove()
    },
  }
}
