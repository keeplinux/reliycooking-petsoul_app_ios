import { createHomeSpin, homeDragAngle } from './homeSpin'
import { createRiverWard } from './riverWard'
import { paddedFoot } from '../cat-studio/pads'
import { loadBlue } from '../cat-studio/bluewhite'
import { companionModel } from './companionModel'
import { createResidentDevice } from './residentDevice'
import type { Pet, Device, PlanetTarget } from '../nav'
import type { CatCoat } from '../cat-studio/coatData'
import * as T from 'three'
import catScale from './cat-scale.json'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createWaterDeviceModel } from '../deviceModel'
import { HOME_OPENING_DISTANCE, HOME_OPENING_DOLLY, HOME_OPENING_OFFSET, HOME_OPENING_ROTATION, readSavedView, saveView, STATION_HOME_VIEW_KEY } from './homeView'
import { activityProgress, createActivityCat } from './catActivity'
import { createRoamingCats } from './roamingCats'
import { applyCatBreed, NPC_CAT_BREEDS, ROUTINE_CAT_BREED } from './catBreeds'
import { createFeltMaterials } from './materials'
import { createRiverFish } from './riverFish'
import { createVolcano } from './volcano'
import { createHomeGround } from './homeGround'
import { prepareHomeSurfaceDetail } from './homeSurfaceDetail'
import { createHomeEnvironment } from './homeEnvironment'
import { createHomeContactField } from './homeContact'
import { applyHomeRiverCut, createHomeRiverCut, shapeHomeRiverbed } from './homeRiverCut'
import { createHomeFountainFinish } from './homeFountain'
import { createTurfTile, homeTurfAssets, type HomeTurf } from './homeTurf'
import type { HomeMaterialSample } from './homeLook'
import { treeFoliageAssets } from './treeFinish'
import { bridgeFinishAssets } from './bridgeFinish'
import { configureMeadowRockTextures, createMeadowRockMaterial, meadowRockAssets, type MeadowRockTextures } from './meadowRockMaterial'
import type { FeltTextures, MotionUniforms } from './materials'
import type { CatActivity, CatActivityStatus, CatStep, Facility, ModelSpec, PartnerTarget, Placement, PreviewManifest, PreviewMetrics, PreviewOptions, RoutineCheckpoint, ShoreView, LandscapeView } from './types'

import { worldLabels, worldRotation, type Direction, type ForestRegion, type Pole } from './world'

const BASE = import.meta.env.BASE_URL + 'planet-preview/'
const UP = new T.Vector3(0, 1, 0)
const Z = new T.Vector3(0, 0, 1)
const MAX_ZOOM = 24
// Clouds circle the polar axis with the wind: 0.6°/s, one revolution every ten minutes.
const CLOUD_DRIFT = T.MathUtils.degToRad(.6)
// A two-finger twist rolls the planet once the fingers turn by more than one degree.
const TWIST_START = T.MathUtils.degToRad(1)
const defaults: PreviewOptions = { wind: true, water: true, paused: false, reducedMotion: false, lowQuality: false }

export interface PreviewController {
  setActive(active: boolean): void
  setThermalTier(tier: 0 | 1 | 2): void
  setRoutineCoat(coat?: CatCoat): void
  setResidents(pets: Pet[], devices: Device[], primary?: string, station?: string): void
  locate(target?: PlanetTarget): void
  setOptions(options: PreviewOptions): void
  setView(view: 'overview' | 'close' | 'center' | 'side' | 'edge' | 'reset'): void
  face(direction: Direction): void
  focusFacility(id: string): void
  focusCatWalk(): void
  focusCatRoutine(resume?: boolean): void
  getRoutineCheckpoint(): RoutineCheckpoint | undefined
  pauseCatRoutine(): void
  setWaterStationVisible(visible: boolean): void
  focusWaterStation(): void
  focusShore(view: ShoreView): void
  focusLandscape(view: LandscapeView): void
  toggleCatActivity(): void
  focusPolar(pole: Pole): void
  focusVolcano(): void
  focusDesert(): void
  focusWaterway(site: 'north' | 'south' | 'mouth'): void
  focusForest(region: ForestRegion): void
  greet(): void
  dispose(): void
}

export function createPlanetPreview(
  mount: HTMLDivElement,
  onMetrics: (metrics: PreviewMetrics) => void,
  onMessage: (message: string) => void,
  world = false,
  partners?: { onPick: (target: PartnerTarget) => void; routine?: RoutineCheckpoint; skipLinkFocus: boolean; home: boolean },
): PreviewController {
  let options = { ...defaults }, disposed = false, simulationTime = 0, lastTime = 0, lastRender = 0, lastMetrics = 0
  let windFrozen = 0, waterTime = 0, raf = 0, state: PreviewMetrics['state'] = 'loading', error: string | undefined
  let manifest: PreviewManifest | undefined, assetsReady = false, contextLost = false, loadedBytes = 0, clickCount = 0, dragCount = 0, contextRestoreCount = 0
  let hasPaintedReadyFrame = false
  let routineCoat: CatCoat | undefined
  let routineCoatApplied = false
  let createPet: ((coat?: CatCoat) => ReturnType<typeof companionModel>) | undefined
  let disposeRoutine = () => {}
  const extras = new Map<string, { root: T.Object3D; dispose(): void; coat?: CatCoat }>()
  const residents = new Map<string, T.Object3D>()
  const npcTargets = new Map<string, T.Object3D>()
  let occupants: T.Object3D[] = []
  let located: PlanetTarget | undefined
  const bearing = new T.Vector3()
  let beforeLocate: { rotation: T.Quaternion; distance: number; zoom: number } | undefined
  const keyOf = (target: PlanetTarget) => target.kind + ':' + target.id
  const targetObject = (target?: PlanetTarget) =>
    target ? (residents.get(keyOf(target)) ?? npcTargets.get(keyOf(target))) : undefined
  let refreshRoutineCoat = () => {}
  let routeActive = true
  let thermalTier: 0 | 1 | 2 = 0
  let lastInteractionAt = 0
  let shadowFrames = 0
  let forceShadowUpdate = true
  let appliedLowQuality = false
  let appliedShadowSize = 0
  const lastShadowQuat = new T.Quaternion()
  const abort = new AbortController()
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default' })
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  renderer.info.autoReset = false
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;'
  renderer.domElement.setAttribute('aria-label', '可旋转的毛绒星球，拖动转球，双指缩放')
  renderer.domElement.dataset.testid = 'planet-preview-canvas'
  mount.appendChild(renderer.domElement)
  const scene = new T.Scene()
  scene.background = new T.Color('#ece6d9')
  const home = partners?.home === true
  const reviewParams = new URLSearchParams(location.search)
  const look = reviewParams.get('planetLook')
  const requestedReview = reviewParams.get('planetReview')
  const review = home && (requestedReview === 'opening' || requestedReview === 'close' || requestedReview === 'river' || requestedReview === 'bank' || requestedReview === 'mouth' || requestedReview === 'fish')
    ? requestedReview : null
  const treeReviewAssets: Record<string, string> = {
    'tree-birch': 'broadleaf_a', 'tree-oak': 'broadleaf_b', 'tree-camphor': 'broadleaf_c', 'tree-palm': 'palm_b',
  }
  const treeReviewAsset = review === 'close' && look && Object.hasOwn(treeReviewAssets, look) ? treeReviewAssets[look] : undefined
  const bridgeReview = review === 'close' && (look === 'bridge-north' || look === 'bridge-south') ? (look === 'bridge-north' ? 'north' : 'south') : undefined
  const grassReview = review === 'close' && (look === 'grass-hide' || look === 'grass-hide-next')
  const volcanoReview = review === 'close' && (look === 'volcano' || look === 'volcano-before' || look === 'volcano-live')
  const rockReview = review === 'close' && (look === 'rock-baseline' || look === 'rock-textured' || look === 'rock-back')
  let reviewSeed = 2563
  const reviewRandom = review ? () => {
    reviewSeed = (Math.imul(reviewSeed, 1664525) + 1013904223) >>> 0
    return reviewSeed / 4294967296
  } : undefined
  let reviewingRiver = false
  const newMaterials = home && look !== 'original'
  const newLighting = newMaterials && look !== 'material'
  const nativeIsland = home && !review && !!(window as Window & { webkit?: { messageHandlers?: { planetBridge?: unknown } } }).webkit?.messageHandlers?.planetBridge
  const homeSample: HomeMaterialSample | undefined = newMaterials ? {
    center: { value: new T.Vector3() }, toPlanet: { value: new T.Matrix3() },
  } : undefined
  const planetBasis = new T.Matrix4()
  renderer.toneMappingExposure = newLighting ? 1.04 : .98
  scene.add(new T.HemisphereLight(newLighting ? '#d5e3fd' : '#fff6e5', newLighting ? '#777d54' : '#a6ad9b', newLighting ? .22 : .95))
  const sun = new T.DirectionalLight(newLighting ? '#ffe3ad' : '#fff4df', newLighting ? 3.14 : 2.4)
  sun.position.set(newLighting ? -9 : -6, newLighting ? 4 : 9, newLighting ? 6 : 9)
  const sunDirection = sun.position.clone().normalize()
  const sunDistance = sun.position.length()
  const shadowTarget = new T.Vector3()
  let shadowExtent = 4
  sun.castShadow = true
  const shadowSize = nativeIsland ? 1024 : newLighting ? 2048 : 1024
  appliedShadowSize = shadowSize
  sun.shadow.mapSize.set(shadowSize, shadowSize)
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: .1, far: 30 })
  sun.shadow.normalBias = nativeIsland ? .0028 : newLighting ? .0028 : .006
  sun.shadow.bias = -.0002
  scene.add(sun)
  scene.add(sun.target)
  const skyEnvironment = newLighting ? createHomeEnvironment(sun.position.clone().normalize()) : undefined
  if (newLighting) {
    scene.environment = skyEnvironment ?? null
    scene.environmentIntensity = .55
    const fill = new T.DirectionalLight('#cbdcff', .17)
    fill.position.set(7, 4, -3)
    scene.add(fill)
  }
  const homeView = home && !review ? readSavedView(STATION_HOME_VIEW_KEY) : null
  const camera = new T.PerspectiveCamera(home ? 38.3 : 42, 1, .03, home ? 140 : 100)
  const legacyCamera = new T.Vector3(0, 5.6, 5.6)
  if (homeView) legacyCamera.set(homeView.camera.x, homeView.camera.y, homeView.camera.z)
  if (legacyCamera.lengthSq() === 0) legacyCamera.set(0, 5.6, 5.6)
  const homeScale = 3 / 2.4
  const maximumDistance = home ? 79.2 * homeScale : 16
  const homeMinDistance = 4.6 * homeScale
  const savedDistance = homeView ? T.MathUtils.clamp(legacyCamera.length() * homeScale, homeMinDistance, maximumDistance) : HOME_OPENING_DISTANCE
  const cameraDirection = home ? legacyCamera.normalize() : new T.Vector3(0, 3.7, 8.2).normalize()
  const walkOrigin = new T.Vector3(), walkView = new T.Vector3()
  const walkRotation = new T.Quaternion(), walkBasis = new T.Matrix4()
  const cameraFacing = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(cameraDirection, walkOrigin, UP))
  let distance = home ? savedDistance : 10.4, distanceTarget = distance
  const minZoom = home ? .06 : .5
  let zoom = T.MathUtils.clamp(homeView?.zoom ?? 1, minZoom, MAX_ZOOM), zoomTarget = zoom
  const spin = createHomeSpin(storeHomeCamera)
  let homeSaveTimer = 0
  let homeTap: { x: number; y: number; at: number; timer: number } | undefined
  const cameraAim = new T.Vector3(), aimTarget = new T.Vector3()
  const homeDolly = new T.Vector3().fromArray(HOME_OPENING_DOLLY)
  const cameraLook = new T.Vector3()
  const cameraForward = new T.Vector3()
  const planet = new T.Group()
  planet.name = 'planet_preview_root'
  scene.add(planet)
  let targetRotation: T.Quaternion | null = null
  let baseRotation = new T.Quaternion()
  const regionNormal = new T.Vector3(0, 0, 1)
  const motion: MotionUniforms = {
    time: { value: 0 }, windTime: { value: 0 }, waterTime: { value: 0 }, oceanDetail: { value: 1 },
    windWorld: { value: new T.Vector3(1, 0, .25).normalize() }, reduced: { value: 0 },
  }
  let materialLibrary: ReturnType<typeof createFeltMaterials> | undefined
  let riverFish: ReturnType<typeof createRiverFish>
  let volcano: ReturnType<typeof createVolcano> | undefined
  let homeGround: ReturnType<typeof createHomeGround>
  let homeRiverCut: ReturnType<typeof createHomeRiverCut> | undefined
  const geometries = new Set<T.BufferGeometry>(), textures = new Set<T.Texture>(), sourceMaterials = new Set<T.Material>()
  const images: ImageBitmap[] = [], instancedMeshes: T.InstancedMesh[] = []
  type LodBatch = { level: number; culled: boolean; cullable: boolean; centers: T.Vector3[]; height: number; coarsest: 1 | 2; tree: boolean; meshes: T.InstancedMesh[][] }
  const lodBatches = new Map<string, LodBatch>()
  const localEye = new T.Vector3()
  const clouds: { mesh: T.InstancedMesh; lod: number; phase: number }[] = []
  let cat: T.Object3D | undefined, head: T.Object3D | undefined, tail: T.Object3D | undefined, greetUntil = 0
  let activityCat: ReturnType<typeof createActivityCat> | undefined
  let roamingCats: ReturnType<typeof createRoamingCats> | undefined
  let waterStation: T.Object3D | undefined, showWaterStation = false, waterStationFocused = false
  let stationCatDuration = 0
  let grassReviewTime: number | undefined
  let bridgeReviewCat: { track: CatActivity; index: number } | undefined
  let activity: CatActivity | undefined
  let activityStatus: CatActivityStatus | undefined
  let activityStart = 0, activityIndex = 0, activityFraction = 0, returning = false, followCat = false
  let activityPausedAt = 0, routineCamera: string | undefined
  let routineBookmark: RoutineCheckpoint | undefined
  let pauseRoutineOnLanding = false
  const frameIntervals: number[] = []
  const pointers = new Map<number, { x: number; y: number }>()
  let gesture: { x: number; y: number; id: number; cancelled: boolean; dragged: boolean; downKind: string | null } | null = null
  let pinchDistance = 0, pinching = false
  let twistAngle: number | null = null, twistAccum = 0, twisting = false, twistCount = 0
  const raycaster = new T.Raycaster()
  const pointer = new T.Vector2()
  let ward: ReturnType<typeof createRiverWard> | undefined

  const emit = () => {
    const rect = renderer.domElement.getBoundingClientRect()
    const project = (object: T.Object3D, height: number) => {
      const point = object.localToWorld(new T.Vector3(0, height, 0)).project(camera)
      return [rect.left + (point.x + 1) * rect.width / 2, rect.top + (1 - point.y) * rect.height / 2]
    }
    const sorted = [...frameIntervals].sort((a, b) => a - b)
    const p95 = sorted.length ? sorted[Math.floor((sorted.length - 1) * .95)] : 0
    const radialError = manifest?.models.filter(m => m.instances).flatMap(m => m.instances ?? []).reduce((max, i) => {
      const radial = new T.Vector3().fromArray(i.position).normalize()
      const up = UP.clone().applyQuaternion(new T.Quaternion().fromArray(i.quaternion))
      return Math.max(max, T.MathUtils.radToDeg(Math.acos(T.MathUtils.clamp(radial.dot(up), -1, 1))))
    }, 0) ?? 0
    const visibleState = state === 'ready' && !hasPaintedReadyFrame ? 'loading' : state
    onMetrics({ state: visibleState, version: manifest?.version ?? '正在载入', fps: sorted.length ? Math.round(1000 / (sorted.reduce((a, b) => a + b, 0) / sorted.length)) : 0,
      frameP95Ms: Math.round(p95 * 10) / 10, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, loadedBytes,
      waterTime: Math.round(waterTime * 1000) / 1000, simulationTime: Math.round(simulationTime * 1000) / 1000, rootQuaternion: planet.quaternion.toArray(), radialErrorDeg: radialError,
      riverSeamErrorPU: manifest?.river.seamMaxPositionErrorPU ?? 0, clickCount, dragCount, twistCount, pointerCount: pointers.size,
      contextRestoreCount, reducedMotion: options.reducedMotion, paused: options.paused, hidden: document.hidden || !routeActive, error,
      activity: activityStatus,
      activityPosition: activity && activityStatus?.phase !== 'ready' && activityCat?.root.visible ? activityCat.root.position.toArray() : undefined,
      canResumeRoutine: !!routineBookmark,
      catScreen: cat ? project(cat, .09) : null,
      routineCatScreen: activity?.kind === 'routine' && activityCat?.root.visible ? project(activityCat.root, .13) : undefined,
      routineCoatApplied, residentCount: residents.size, located,
      locatedScreen: (() => {
        const obj = targetObject(located)
        return obj ? project(obj, located?.kind === 'pet' ? .13 : obj === waterStation ? .27 : .085) : undefined
      })(),
      waterStationCatScreen: home && !activity && activityCat?.root.visible ? project(activityCat.root, .13) : undefined,
      roamingCatPositions: roamingCats?.positions(), catsPlaying: roamingCats?.playing(), ...ward?.stats(),
      thermalTier, pixelRatio: Math.round(renderer.getPixelRatio() * 100) / 100,
      sceneCatBreeds: roamingCats && activityCat?.root.visible ? [ROUTINE_CAT_BREED, ...NPC_CAT_BREEDS] : undefined,
      planetCenterScreen: project(planet, 0),
      volcano: volcano?.stats,
      homeGround: homeGround && { blades: homeGround.blades, pebbles: homeGround.pebbles, bedStones: homeGround.bedStones },
      waterStationScreen: waterStation?.visible ? project(waterStation, .27) : undefined, waterStationFocused,
      cloudDriftDeg: clouds.length ? Math.round(T.MathUtils.radToDeg(simulationTime * CLOUD_DRIFT) * 1000) / 1000 : undefined,
      zoom: Math.round(zoom * 1000) / 1000, viewAxis: camera.position.clone().sub(planet.position).normalize().toArray() })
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
  const loadTextureBytes = async (file: string, sha256: string, mime: string) => {
    const buffer = await loadBytes(file, sha256)
    const image = await createImageBitmap(new Blob([buffer], { type: mime }))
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
  const loadTexture = async (file: string) => {
    const entry = manifest!.textures.find(t => t.url === file)
    if (!entry) throw new Error('材质清单缺失：' + file)
    return loadTextureBytes(file, entry.sha256, 'image/png')
  }
  const loadHomeTurf = async (): Promise<HomeTurf | undefined> => {
    if (!homeSample) return
    if (look !== 'legacy-turf') {
      try {
        const [color, relief] = await Promise.all([homeTurfAssets.color, homeTurfAssets.relief]
          .map(asset => loadTextureBytes(asset.file, asset.sha256, 'image/webp')))
        for (const texture of [color, relief]) {
          texture.repeat.set(1, 1)
          texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
        }
        return { color, relief }
      } catch (error) {
        if (disposed || abort.signal.aborted) throw error
        console.warn('草坪贴图无法载入，使用内置草坪材质。', error)
      }
    }
    const color = createTurfTile()
    if (color) {
      textures.add(color)
      return { color }
    }
  }
  const loadMeadowRocks = async (): Promise<MeadowRockTextures | undefined> => {
    if (!world || (review && look === 'rock-baseline')) return
    const [surface, stamp] = await Promise.all([meadowRockAssets.surface, meadowRockAssets.stamp]
      .map(asset => loadTextureBytes(asset.file, asset.sha256, 'image/png')))
    const textures = { surface, stamp }
    configureMeadowRockTextures(textures)
    return textures
  }
  const loadMaterialSwatches = async () => {
    if (!world) return
    return new Map(await Promise.all(Object.entries({ ...treeFoliageAssets, ...bridgeFinishAssets }).map(async ([name, asset]) => {
      const texture = await loadTextureBytes(asset.file, asset.sha256, 'image/png')
      texture.wrapS = texture.wrapT = T.MirroredRepeatWrapping
      texture.repeat.set(1, 1)
      return [name, texture] as const
    })))
  }
  const prepare = (root: T.Object3D, spec: ModelSpec) => {
    root.traverse(object => {
      if (!(object instanceof T.Mesh)) return
      geometries.add(object.geometry)
      if (world) {
        const label = object.name === 'cats' ? 'scenic-cats' : worldLabels[object.name]
        object.userData.pickKind = spec.role === 'cat' ? 'activity-cat' : label ?? '地表'
      }
      const original = Array.isArray(object.material) ? object.material : [object.material]
      const name = original[0].name
      if (world && (name === 'creek_flow' || name === 'estuary_flow')) object.userData.pickKind = 'water'
      if (world && name === 'riverbank_plush') object.userData.pickKind = '爪爪溪河岸'
      original.forEach(m => sourceMaterials.add(m))
      const flowerLeaf = homeSample && spec.id.startsWith('flower_') && name === 'foliage_plush'
      let homeMaterial = name
      if (homeSample) {
        if (world && object.name === 'grass-hills') homeMaterial = 'home_grass_hill'
        if (flowerLeaf) homeMaterial = 'foliage_flower'
        if (name === 'riverbank_plush' && object.name.startsWith('sandy_bed')) {
          homeMaterial = spec.id === 'estuary_a' ? 'home_estuary_bed' : 'home_riverbed'
          if (spec.id === 'estuary_a') object.renderOrder = -1
        }
        if (name === 'riverbank_plush' && object.name.startsWith('riverbank')) homeMaterial = 'home_riverbank'
      }
      if (homeSample) prepareHomeSurfaceDetail(object.geometry, homeMaterial)
      object.material = materialLibrary!.get(homeMaterial)
      object.customDepthMaterial = materialLibrary!.depth(name)
      object.castShadow = !(world && object.name === 'continents') && spec.role !== 'water' && name !== 'foliage_fuzz'
      object.receiveShadow = name !== 'foliage_fuzz'
    })
  }
  const buildInstances = (
    source: T.Object3D, spec: ModelSpec, sites = spec.instances!, rocks?: MeadowRockTextures, treeTile?: string,
  ) => {
    source.updateMatrixWorld(true)
    source.traverse(object => {
      if (!(object instanceof T.Mesh)) return
      const batch = new T.InstancedMesh(object.geometry, object.material, sites.length)
      if (rocks && object.material instanceof T.MeshPhysicalMaterial && object.material.name === 'landscape_stone') {
        const stamped = /^rock_[ac](?:_lod[12])?$/.test(spec.id)
        batch.material = createMeadowRockMaterial(object.material, object.geometry, rocks, stamped)
        sourceMaterials.add(batch.material)
      }
      batch.name = spec.id + ':' + object.name
      if (world && spec.role !== 'cloud' && spec.lod !== undefined) {
        const family = spec.id.replace(/_lod[12]$/, '') + (treeTile ? ':' + treeTile : '')
        let batchLod = lodBatches.get(family)
        if (!batchLod) {
          const lodSites = treeTile ? sites : spec.instances!
          const height = spec.height ?? (family === 'broadleaf_a' ? .47 : family === 'broadleaf_b' ? .39 : .315)
          const coarsest = spec.role === 'tree' || spec.role === 'vegetation' ? 2 : 1
          batchLod = {level:coarsest, culled:false, cullable:spec.role !== 'polar' && spec.role !== 'facility', coarsest, tree:!!treeTile, height:height*Math.max(...lodSites.map(site=>site.scale)),
            centers:lodSites.map(site=>new T.Vector3().fromArray(site.position)), meshes:[[], [], []]}
          lodBatches.set(family, batchLod)
        }
        batch.userData.pickKind = worldLabels[sites[0].region!]
        batchLod.meshes[spec.lod].push(batch)
        batch.visible = spec.lod === batchLod.level
      }
      if (spec.role === 'cloud') {
        const family = spec.id.replace(/_lod1$/, '')
        const labels: Record<string,string> = { cloud_cumulus_a: '团簇云', cloud_layered_a: '层叠云', cloud_wispy_a: '细长卷云' }
        batch.userData.pickKind = labels[family]
        batch.userData.entityIds = spec.instances!.map(site => site.id)
        clouds.push({mesh:batch, lod:spec.lod ?? 0, phase:spec.instances![0].position[0]})
        batch.visible = spec.lod === 1
      }
      batch.customDepthMaterial = object.customDepthMaterial
      // Tiny ground flowers and grass clumps occupy sub-texel shadow space; skip their shadow pass on live views.
      batch.castShadow = object.castShadow && (!!review || (!spec.id.startsWith('flower_') && !spec.id.startsWith('grass_clump')))
      batch.receiveShadow = object.receiveShadow
      const placementObject = new T.Object3D()
      for (let i = 0; i < sites.length; i++) {
        applyPlacement(placementObject, sites[i]); placementObject.updateMatrix()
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
    const response = await fetch(BASE + (world ? 'world.json' : 'manifest.json'), { signal: abort.signal, cache: 'no-cache' })
    if (!response.ok) throw new Error('星球素材清单读取失败')
    manifest = await response.json() as PreviewManifest
    regionNormal.fromArray(manifest.region.normal)
    baseRotation = new T.Quaternion().setFromUnitVectors(regionNormal, cameraDirection)
    if (home) {
      baseRotation.fromArray(HOME_OPENING_ROTATION)
      if (homeView?.planet) {
        const { x, y, z, w } = homeView.planet
        baseRotation.set(x, y, z, w).normalize()
      }
    } else if (world) baseRotation = worldRotation('front', cameraDirection)
    planet.quaternion.copy(baseRotation)
    const [[color, normal, roughness], turf, rocks, materialSwatches] = await Promise.all([
      Promise.all(['felt-color.png', 'felt-normal.png', 'felt-roughness.png'].map(loadTexture)), loadHomeTurf(),
      loadMeadowRocks(), loadMaterialSwatches(),
    ])
    if (homeSample && manifest.waterStation) {
      homeSample.center.value.fromArray(manifest.waterStation.position)
      homeSample.turf = turf
    }
    const grassShelters = manifest.waterStationCat?.steps
      .filter(step => step.kind === 'settle' && step.grassShelter)
      .map(step => {
        const point = new T.Vector3().fromArray(step.points[0])
        const forward = new T.Vector3().fromArray(step.facing).projectOnPlane(point.clone().normalize()).normalize()
        const grassCenter = point.clone().addScaledVector(forward, .042)
        return { step, point, forward, grassCenter }
      }) ?? []
    const contact = newLighting && homeSample ? createHomeContactField(manifest) : undefined
    if (contact) textures.add(contact.texture)
    materialLibrary = createFeltMaterials({ color, normal, roughness } satisfies FeltTextures, motion, homeSample, contact, materialSwatches)
    const treeReviewModel = treeReviewAsset ? manifest.models.find(spec => spec.id === treeReviewAsset) : undefined
    const treeReviewSite = treeReviewModel?.instances?.reduce((front, candidate) =>
      candidate.position[2] > front.position[2] ? candidate : front)
    const isTree = (spec: ModelSpec) => spec.role === 'tree' || spec.id.startsWith('palm_b')
    const detailedVolcano = world && !treeReviewSite && !(volcanoReview && look === 'volcano-before')
    const specs = treeReviewSite
      ? manifest.models.filter(spec => spec.id === treeReviewAsset || spec.role === 'ground' || spec.role === 'water')
      : manifest.models.filter(spec => !(bridgeReview && isTree(spec)) && !(detailedVolcano && spec.role === 'volcanic'))
    if (manifest.demoCat) specs.push(manifest.demoCat)
    if (world && manifest.waterStationModel) specs.push(manifest.waterStationModel)
    const loaded = await Promise.all(specs.map(async spec => {
      const buffer = await loadBytes(spec.url, spec.sha256)
      const gltf = await new GLTFLoader().parseAsync(buffer, BASE)
      if (disposed) { gltf.scene.traverse(o => { if (o instanceof T.Mesh) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()) } }); return null }
      return { spec, root: gltf.scene }
    }))
    if (disposed) return
    for (const entry of loaded) {
      if (!entry) continue
      const { spec, root } = entry
      if (spec === manifest.waterStationModel) {
        waterStation = root
        continue
      }
      prepare(root, spec)
      if (spec === manifest.demoCat) {
        const blue = await loadBlue().catch(() => undefined)
        if (disposed) return
        root.visible = false
        const sources: T.BufferGeometry[] = []
        root.traverse(part => { if (part instanceof T.Mesh) sources.push(part.geometry) })
        if (world && manifest.roamingCats) {
          roamingCats = createRoamingCats(root, manifest.roamingCats, reviewRandom)
          roamingCats.update(simulationTime)
          npcTargets.clear()
          for (const npc of roamingCats.npcs) {
            npcTargets.set('pet:' + npc.id, npc.root)
          }
          for (const npc of roamingCats.roots) {
            npc.traverse(part => {
              if (!(part instanceof T.Mesh)) return
              if (part.name.startsWith('paw')) {
                const old = part.geometry
                part.geometry = paddedFoot(old)
                old.dispose()
              }
              geometries.add(part.geometry)
            })
            planet.add(npc)
          }
          applyCatBreed(root, ROUTINE_CAT_BREED)
          root.traverse(part => { if (part instanceof T.Mesh) geometries.add(part.geometry) })
        }
        const template = root.clone(true)
        const routine = companionModel(root, sources, spec.url, blue)
        createPet = coat => {
          const model = companionModel(template.clone(true), sources, spec.url, blue)
          model.apply(coat)
          return model
        }
        disposeRoutine = routine.dispose
        refreshRoutineCoat = () => { routineCoatApplied = routine.apply(routineCoat) }
        refreshRoutineCoat()
        activityCat = createActivityCat(root)
        planet.add(root)
        continue
      }
      if (treeReviewSite && spec.id === treeReviewAsset) {
        buildInstances(root, { ...spec, lod: undefined }, [treeReviewSite])
      } else if (world && spec.instances && isTree(spec)) {
        const tiles = new Map<string, NonNullable<ModelSpec['instances']>>()
        for (const site of spec.instances) {
          const tile = site.position.map(axis => Math.floor(axis / 1.25)).join(',')
          const sites = tiles.get(tile)
          if (sites) sites.push(site)
          else tiles.set(tile, [site])
        }
        for (const [tile, sites] of tiles) buildInstances(root, spec, sites, undefined, tile)
      } else if (spec.instances) {
        const grassSites = rocks ? spec.instances.filter(site => site.region === 'meadow-stones') : []
        if (grassSites.length) {
          buildInstances(root, spec, grassSites, rocks)
          const otherSites = spec.instances.filter(site => site.region !== 'meadow-stones')
          if (otherSites.length) buildInstances(root, spec, otherSites)
        } else {
          buildInstances(root, spec)
        }
      } else {
        if (spec.placement) applyPlacement(root, spec.placement)
        root.userData.pickKind = spec.role === 'cat' ? 'cat' : spec.role === 'water' ? 'water' : 'surface'
        planet.add(root)
      }
      if (spec.role === 'cat') {
        root.scale.multiplyScalar(catScale.factor)
        cat = root
        head = root.getObjectByName('head_pivot')
        tail = root.getObjectByName('tail_pivot')
      }
    }
    if (world && manifest.waterStation) {
      waterStation ??= createWaterDeviceModel()
      applyPlacement(waterStation, manifest.waterStation)
      waterStation.userData.pickKind = 'water-station'
      waterStation.visible = showWaterStation
      waterStation.traverse(object => {
        if (!(object instanceof T.Mesh)) return
        geometries.add(object.geometry)
        const finish = (material: T.Material) => {
          sourceMaterials.add(material)
          if (!newMaterials || !(material instanceof T.MeshStandardMaterial)) return material
          const finished = createHomeFountainFinish(material, object.name)
          sourceMaterials.add(finished)
          return finished
        }
        object.material = Array.isArray(object.material) ? object.material.map(finish) : finish(object.material)
        object.castShadow = true
        object.receiveShadow = true
      })
      planet.add(waterStation)
      if (home) riverFish = createRiverFish(planet, geometries, sourceMaterials, reviewRandom)
      if (homeSample && look !== 'material') {
        shapeHomeRiverbed(planet)
        homeGround = createHomeGround(
          planet, homeSample.center.value, motion, sun.position.clone().normalize(), geometries, sourceMaterials, manifest.crossings, grassShelters.map(shelter => shelter.grassCenter),
        )
        const focus = manifest.waterway?.focus
        if (focus) {
          const middle = new T.Vector3().fromArray(focus.north).add(new T.Vector3().fromArray(focus.mouth)).setLength(3)
          const cut = createHomeRiverCut(planet, middle)
          homeRiverCut = cut
          textures.add(cut.texture)
          const land = materialLibrary.get('planet_surface')
          const compile = land.onBeforeCompile
          const key = land.customProgramCacheKey()
          land.onBeforeCompile = function (shader, renderer) {
            compile.call(this, shader, renderer)
            applyHomeRiverCut(shader, cut)
          }
          land.customProgramCacheKey = () => key + ':river-cut'
          land.needsUpdate = true
        }
      }
    }
    if (detailedVolcano) volcano = createVolcano(planet, motion)
    if (home) updateCamera(0, true)
    const shelterReview = grassReview ? grassShelters[look === 'grass-hide-next' ? 1 : 0] : undefined
    if (bridgeReview && manifest.crossings) {
      const crossing = manifest.crossings[bridgeReview === 'north' ? 0 : 1]
      if (!crossing || crossing.connections.length !== 2) throw new Error('找不到桥梁审核落点')
      reviewingRiver = true
      const [a, b] = crossing.connections.map(point => new T.Vector3().fromArray(point))
      const center = a.clone().lerp(b, .5)
      const radial = center.clone().normalize()
      const along = b.clone().sub(a).projectOnPlane(radial).normalize()
      const side = new T.Vector3().crossVectors(radial, along).normalize()
      const span = a.distanceTo(b)
      center.addScaledVector(radial, .048)
      const eye = center.clone().addScaledVector(side, span * 3.15).addScaledVector(along, span * 1.02)
        .addScaledVector(radial, span * 1.28)
      const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, walkOrigin, radial))
      targetRotation = cameraFacing.clone().multiply(basis.invert())
      distanceTarget = eye.length()
      aimTarget.copy(center).applyQuaternion(targetRotation)
      zoomTarget = 1
      const track = manifest.catActivities?.find(candidate => candidate.facilityId === 'creek-walk')
      const index = track?.steps.findIndex(step => step.crossing === bridgeReview) ?? -1
      if (track && index >= 0) bridgeReviewCat = { track, index }
      updateCamera(0, true)
    } else if (treeReviewSite && treeReviewModel) {
      const site = treeReviewSite
      const tree = treeReviewModel
      reviewingRiver = true
      const base = new T.Vector3().fromArray(site.position)
      const radial = base.clone().normalize()
      const right = new T.Vector3().crossVectors(UP, radial).normalize()
      const forward = new T.Vector3().crossVectors(radial, right)
      const height = (tree.height ?? (treeReviewAsset === 'broadleaf_a' ? .50 : treeReviewAsset === 'broadleaf_b' ? .43 : .35)) * site.scale
      const center = base.clone().addScaledVector(radial, height * .51)
      const orientation = new T.Quaternion().fromArray(site.quaternion)
      const palm = treeReviewAsset === 'palm_b'
      if (palm) center.add(new T.Vector3(.043 * site.scale, 0, 0).applyQuaternion(orientation))
      const view = palm
        ? new T.Vector3(.25, 0, 1).applyQuaternion(orientation).projectOnPlane(radial)
        : right.clone().addScaledVector(forward, .25)
      const framing = treeReviewAsset === 'broadleaf_c' ? 4.20 : palm ? 3.56 : 3.07
      const eye = center.clone().addScaledVector(view.normalize(), height * framing)
        .addScaledVector(radial, height * .37)
      const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, walkOrigin, radial))
      targetRotation = cameraFacing.clone().multiply(basis.invert())
      distanceTarget = eye.length()
      aimTarget.copy(center).applyQuaternion(targetRotation)
      zoomTarget = 1
      updateCamera(0, true)
    } else if (shelterReview && manifest.waterStationCat) {
      const { step, point: shelterPoint, forward: shelterForward } = shelterReview
      const steps = manifest.waterStationCat.steps
      grassReviewTime = elapsedAt(steps, steps.indexOf(step), .8)
      reviewingRiver = true
      const radial = shelterPoint.clone().normalize()
      const center = shelterPoint.clone().addScaledVector(radial, .045)
      const eye = center.clone().addScaledVector(shelterForward, .62).addScaledVector(radial, .043)
      const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, walkOrigin, radial))
      targetRotation = cameraFacing.clone().multiply(basis.invert())
      distanceTarget = eye.length()
      aimTarget.copy(center).applyQuaternion(targetRotation)
      zoomTarget = 1
      updateCamera(0, true)
    } else if (rockReview) {
      const placement = manifest.models.find(spec => spec.id === 'rock_a')?.instances?.find(site => site.id === 'rock_a-1')
      if (!placement) throw new Error('找不到草坪石头试样位置')
      reviewingRiver = true
      const ground = new T.Vector3().fromArray(placement.position)
      const radial = ground.clone().normalize()
      const center = ground.clone().addScaledVector(radial, .045)
      const orientation = new T.Quaternion().fromArray(placement.quaternion)
      const eyeOffset = look === 'rock-back' ? new T.Vector3(.45, .78, -.45) : new T.Vector3(0, .78, .63)
      const eye = center.clone().add(eyeOffset.normalize().applyQuaternion(orientation).multiplyScalar(.48))
      const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, walkOrigin, radial))
      targetRotation = cameraFacing.clone().multiply(basis.invert())
      distanceTarget = eye.length()
      aimTarget.copy(center).applyQuaternion(targetRotation)
      zoomTarget = 1
      updateCamera(0, true)
    } else if (volcanoReview) {
      reviewingRiver = true
      const eye = new T.Vector3(0, -2.6, -5.63)
      const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, walkOrigin, new T.Vector3(0, 0, -1)))
      targetRotation = cameraFacing.clone().multiply(basis.invert())
      distanceTarget = eye.length()
      aimTarget.set(0, 0, -3.19).applyQuaternion(targetRotation)
      zoomTarget = 1
      updateCamera(0, true)
    } else if (review === 'close') {
      rotatePlanet(0, .14)
      zoomTarget = 1.82
      updateCamera(0, true)
    }
    ward = createRiverWard(planet, mount)
    roamingCats?.setWaterProbe(ward.shore)
    stationCatDuration = manifest.waterStationCat?.steps.reduce((seconds, step) => seconds + step.duration, 0) ?? 0
    updateStationCat()
    assetsReady = true
    state = contextLost ? 'context-lost' : 'ready'
    renderer.compile(scene, camera)
    const focus = world && !partners?.skipLinkFocus ? new URLSearchParams(location.search).get('focus') : null
    if (world && partners?.routine) focusCatRoutine(false, partners.routine)
    else if (review === 'fish' && riverFish) {
      reviewingRiver = true
      const target = riverFish.focus
      const radial = target.clone().normalize()
      const eye = target.clone().addScaledVector(radial,.32).addScaledVector(UP.clone().projectOnPlane(radial).normalize(),.11)
      const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye,walkOrigin,UP))
      targetRotation = cameraFacing.clone().multiply(basis.invert())
      aimTarget.copy(target).applyQuaternion(targetRotation)
      distanceTarget = eye.length()
      zoomTarget = 1
      updateCamera(0,true)
    }
    else if (home && manifest.waterway && (review === 'bank' || reviewParams.get('planetSample') === 'bank')) {
      frameBankReview(manifest.waterway.focus)
    }
    else if (home && manifest.waterway && (review === 'river' || review === 'mouth' || ['river', 'south', 'mouth'].includes(reviewParams.get('planetSample') ?? ''))) {
      reviewingRiver = true
      const site = review === 'mouth' || reviewParams.get('planetSample') === 'mouth' ? 'mouth'
        : reviewParams.get('planetSample') === 'south' ? 'south' : 'north'
      if (site === 'mouth') {
        const mouth = new T.Vector3().fromArray(manifest.waterway.focus.mouth)
        const normal = mouth.clone().normalize()
        const flow = mouth.clone().sub(new T.Vector3().fromArray(manifest.waterway.focus.south)).projectOnPlane(normal).normalize()
        const eye = mouth.clone().addScaledVector(flow, .92).addScaledVector(normal, .92)
        const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, walkOrigin, normal))
        targetRotation = cameraFacing.clone().multiply(basis.invert())
        aimTarget.copy(mouth).applyQuaternion(targetRotation)
        distanceTarget = eye.length()
      } else {
        distanceTarget = 4.9
        frameWalk(new T.Vector3().fromArray(manifest.waterway.focus[site]))
      }
      updateCamera(0, true)
    }
    else if (focus === 'meadow' || focus === 'dunes') focusLandscape(focus)
    else if (focus === 'coast') focusShore('overview')
    else if (focus === 'island') focusShore('island')
    else if (focus === 'rocky-coast') focusShore('rocks')
    else if (focus === 'mouth') focusWaterway('mouth')
    else if (focus === 'creek-walk') focusCatWalk()
    else if (focus === 'cat-routine') focusCatRoutine()
    else if (focus === 'volcano') focusVolcano()
    else if (focus === 'north-ice' || focus === 'south-ice') focusPolar(focus === 'north-ice' ? 'north' : 'south')
    else if (focus && manifest.facilities?.some(site => site.id === focus)) focusFacility(focus)
    else onMessage(world ? '拖动转球，轻点地貌查看名称。' : '小猫正在河边休息，试着点点它。')
    forceShadowUpdate = true
    emit()
  })().catch(cause => {
    if (disposed || abort.signal.aborted) return
    state = 'error'; error = cause instanceof Error ? cause.message : '载入失败'; emit()
  })

  function getRoutineCheckpoint() {
    if (activity?.kind === 'routine' && activityCat?.root.visible) {
      if (activityStatus?.phase === 'done') return undefined
      const kind = activity.steps[activityIndex].kind
      return { index: activityIndex, fraction: kind === 'jump' || kind === 'drop' ? 1 : activityFraction }
    }
    return routineBookmark
  }

  function clearActivity(saveRoutine = true) {
    if (saveRoutine) routineBookmark = getRoutineCheckpoint()
    activity = undefined
    activityStatus = undefined
    returning = false
    followCat = false
    routineCamera = undefined
    pauseRoutineOnLanding = false
    waterStationFocused = false
    zoomTarget = 1
    if (activityCat) activityCat.root.visible = false
  }

  function setActivityPhase(phase: CatActivityStatus['phase']) {
    if (!activityStatus) return
    activityStatus = { ...activityStatus, phase }
    emit()
  }

  function activeTrack() {
    return returning ? activity?.returnSteps : activity?.steps
  }

  function elapsedAt(steps: CatStep[], index: number, fraction: number) {
    return steps.slice(0, index).reduce((seconds, step) => seconds + step.duration, 0) + steps[index].duration * fraction
  }

  function poseActivity(fraction: number) {
    const track = activeTrack()
    if (!activity || !track || !activityCat) return
    activityFraction = fraction
    const initialHeading = returning ? activity.steps.at(-1)?.facing : undefined
    activityCat.pose(track, activity.scale * catScale.factor, activityIndex, fraction, initialHeading)
    if (!followCat) return
    if (activity.kind === 'walk') frameWalk(activityCat.root.position)
    else if (activity.kind === 'routine') frameRoutine(track[activityIndex].cameraFacility, activityCat.root.position)
  }

  function updateStationCat() {
    if (activityCat && bridgeReviewCat) {
      const { track, index } = bridgeReviewCat
      activityCat.pose(track.steps, track.scale * catScale.factor, index, .54)
      return
    }
    const route = manifest?.waterStationCat
    if (!world || !activityCat || !route || !stationCatDuration || (activity && activityStatus?.phase !== 'ready')) return
    const progress = activityProgress(route.steps, grassReviewTime ?? simulationTime % stationCatDuration)
    const previousFacing = progress.index === 0 ? route.steps.at(-1)?.facing : undefined
    activityCat.pose(route.steps, route.scale * catScale.factor, progress.index, progress.fraction, previousFacing)
  }

  function describeActivityStep() {
    const step = activeTrack()?.[activityIndex]
    if (step?.message) {
      onMessage(step.message)
      return
    }
    if (activity?.kind === 'routine' && activityIndex === 0) onMessage('小猫正在走向爬架。')
    if (step?.kind === 'enter') onMessage('小猫低头钻进树洞。')
    if (step?.kind === 'settle') onMessage('小猫在软垫上收起爪子。')
    if (step?.kind === 'jump') onMessage('小猫轻跳到上一层。')
    if (step?.kind === 'balance') onMessage('小猫站稳了。')
    if (step?.kind === 'wake') onMessage('小猫起身准备出窝。')
    if (step?.kind === 'exit') onMessage('小猫钻出了树洞。')
    if (step?.kind === 'drop') onMessage('小猫轻跳到下一层。')
    if (step?.kind === 'walk' && returning) onMessage('小猫走回空地。')
    if (step?.kind === 'bridge') onMessage(step.crossing === 'north' ? '小猫正在过北桥。' : '小猫正在过南桥。')
    if (activity?.kind === 'walk' && step?.kind === 'walk') onMessage('小猫沿着河岸散步。')
  }

  function finishActivity() {
    if (!activity || !activityStatus) return
    if (activity.kind === 'routine') {
      setActivityPhase('done')
      onMessage('小猫走完今天的行程，已经在树洞软垫上趴好。')
      return
    }
    if (activity.kind === 'walk') {
      setActivityPhase('done')
      onMessage('小猫过完两座桥，回到了西岸。')
      return
    }
    if (returning) {
      setActivityPhase('done')
      onMessage('小猫回到了空地。')
      return
    }
    setActivityPhase(activity.returnSteps?.length ? 'arrived' : 'done')
    onMessage(activityStatus.kind === 'rest' ? '小猫已经在软垫上趴好。' : '小猫到达了最上层。')
  }

  function pauseRoutine(message: string, at = simulationTime) {
    pauseRoutineOnLanding = false
    activityPausedAt = at
    setActivityPhase('paused')
    onMessage(message)
  }

  function yieldActivityCamera() {
    if (activity?.kind === 'routine' && activityStatus?.phase === 'playing' && followCat) {
      const kind = activity.steps[activityIndex].kind
      if ((kind === 'jump' || kind === 'drop') && activityFraction < 1) {
        pauseRoutineOnLanding = true
      } else {
        pauseRoutine('行程已暂停，点「继续行程」回到小猫。')
      }
    }
    followCat = false
    routineCamera = undefined
  }

  function toggleCatActivity() {
    if (state !== 'ready' || !activity || !activityCat || !activityStatus) return
    if (activityStatus.phase === 'paused') {
      activityStart += simulationTime - activityPausedAt
      if (activity.kind === 'routine' && !followCat) {
        followCat = true
        poseActivity(activityFraction)
        updateCamera(0, true)
      }
      setActivityPhase(options.reducedMotion || options.paused ? 'step' : 'playing')
      describeActivityStep()
      return
    }
    if (activityStatus.phase === 'playing') {
      if (activity.kind === 'routine') {
        pauseRoutine('小猫的行程已暂停。')
        return
      }
      if (returning) {
        returning = false
        activityIndex = activity.steps.length - 1
        poseActivity(1)
        finishActivity()
      } else {
        activityCat.root.visible = false
        setActivityPhase('ready')
        onMessage('可以重新播放小猫的动作。')
      }
      return
    }
    if (activityStatus.phase === 'step') {
      const track = activeTrack()
      if (!track) return
      if (activity.kind === 'routine') {
        followCat = true
        const next = track.findIndex((step, index) => index > activityIndex && step.milestone)
        activityIndex = next < 0 ? track.length - 1 : next
      } else activityIndex += 1
      poseActivity(track[activityIndex].kind === 'bridge' ? .5 : 1)
      if (activityIndex === track.length - 1) finishActivity()
      else {
        describeActivityStep()
        emit()
      }
      return
    }

    returning = activityStatus.phase === 'arrived'
    followCat = activity.kind === 'walk' || activity.kind === 'routine'
    routineCamera = undefined
    activityIndex = 0
    activityStart = simulationTime
    poseActivity(0)
    const stepMode = options.reducedMotion || options.paused
    if (activity.kind === 'routine') updateCamera(0, true)
    setActivityPhase(stepMode ? 'step' : 'playing')
    if (activity.kind === 'routine' && stepMode) onMessage('小猫已就位，点「下一步」查看动作。')
    else if (followCat) describeActivityStep()
    else if (returning) onMessage(activityStatus.kind === 'rest' ? '小猫起身准备出窝。' : '小猫转身准备下去。')
    else onMessage(activityStatus.kind === 'rest' ? '小猫从空地走向树洞。' : '小猫准备跳上平台。')
  }

  function clearAim() {
    aimTarget.set(0, 0, 0)
  }

  function setResidents(pets: Pet[], devices: Device[], primary?: string, station?: string) {
    if (!home || !createPet || !roamingCats || !waterStation || !activityCat) return
    const cats: T.Object3D[] = [], units: T.Object3D[] = []
    residents.clear()
    function add(target: PlanetTarget, build: () => { root: T.Object3D; dispose(): void }, coat?: CatCoat) {
      const key = keyOf(target)
      let model = extras.get(key)
      if (!model || model.coat !== coat) {
        model?.root.removeFromParent()
        model?.dispose()
        model = { ...build(), coat }
        extras.set(key, model)
        model.root.traverse(part => {
          part.userData.pickKind = 'resident'
          part.userData.target = target
        })
        planet.add(model.root)
      }
      residents.set(key, model.root)
      return model.root
    }
    for (const pet of pets) {
      if (pet.id === primary) residents.set('pet:' + pet.id, activityCat.root)
      else cats.push(add({ kind: 'pet', id: pet.id }, () => createPet!(pet.coat), pet.coat))
    }
    for (const device of devices) {
      if (device.id === station) residents.set('device:' + device.id, waterStation)
      else units.push(add({ kind: 'device', id: device.id }, () => createResidentDevice(device.kind, waterStation!)))
    }
    for (const [key, model] of extras) {
      if (residents.get(key) === model.root) continue
      model.root.removeFromParent()
      model.dispose()
      extras.delete(key)
    }
    const models = [...cats, ...units]
    if (models.length !== occupants.length || models.some((model, i) => model !== occupants[i])) {
      occupants = models
      roamingCats.setResidents(cats, units, manifest?.waterStationCat?.steps.flatMap(step => step.points) ?? [], waterStation.position)
    }
    if (pets.length === 0) {
      npcTargets.set('pet:npc-tabby', activityCat.root)
    } else {
      npcTargets.delete('pet:npc-tabby')
    }
    if (located && !targetObject(located)) locate()
    emit()
  }

  // Keep a stable viewing bearing while following the model, even as it turns.
  const eye = new T.Vector3(), radial = new T.Vector3()
  function trackTarget() {
    const root = targetObject(located)
    if (!root) return
    radial.copy(root.position).normalize()
    const pet = located?.kind === 'pet'
    const size = pet ? .13 * root.scale.x : root === waterStation ? .13 : .085
    aimTarget.copy(root.position).addScaledVector(radial, size)
    eye.copy(bearing).projectOnPlane(radial).normalize().multiplyScalar(size * (pet ? 9.3 : 6))
      .addScaledVector(radial, size * (pet ? 8 : 5.3)).add(aimTarget)
    distanceTarget = eye.length()
    targetRotation = walkRotation.setFromRotationMatrix(walkBasis.lookAt(eye, walkOrigin, radial)).invert().premultiply(cameraFacing)
    aimTarget.applyQuaternion(targetRotation)
  }
  function locate(target?: PlanetTarget) {
    if (!home) return
    const object = targetObject(target)
    if (!object && !beforeLocate) return
    spin.reset()
    cancelHomeTap()
    window.clearTimeout(homeSaveTimer)
    if (!object) {
      located = undefined
      reviewingRiver = false
      targetRotation = beforeLocate!.rotation
      distanceTarget = beforeLocate!.distance
      zoomTarget = beforeLocate!.zoom
      beforeLocate = undefined
      clearAim()
    } else {
      beforeLocate ??= { rotation: planet.quaternion.clone(), distance, zoom }
      clearActivity()
      updateStationCat()
      located = target
      reviewingRiver = true
      bearing.set(.48, 0, 1).applyQuaternion(object.quaternion)
      trackTarget()
      if (target?.kind === 'device' && object !== waterStation) {
        // 设备落点随巡游分区变化。只在定位时检查一次，不依赖上一帧的树木细节档位。
        planet.updateMatrixWorld(true)
        const trees = Array.from(lodBatches.values()).filter(batch => batch.tree).flatMap(batch => batch.meshes[0])
        const sight = new T.Raycaster()
        const center = planet.localToWorld(object.position.clone().addScaledVector(radial, .085))
        const origin = new T.Vector3()
        const preferred = bearing.clone()
        for (const angle of [0, .85, -.85, 1.6, -1.6, Math.PI]) {
          bearing.copy(preferred).applyAxisAngle(radial, angle)
          trackTarget()
          planet.localToWorld(origin.copy(eye))
          sight.set(origin, center.clone().sub(origin).normalize())
          sight.far = origin.distanceTo(center)
          if (!sight.intersectObjects(trees, false).length) break
        }
      }
    }
    updateCamera(0, true)
    emit()
  }

  function frameWalk(position: T.Vector3) {
    zoomTarget = 1
    walkView.copy(position).normalize().addScaledVector(UP, .135)
    walkRotation.setFromRotationMatrix(walkBasis.lookAt(walkView, walkOrigin, UP)).invert().premultiply(cameraFacing)
    targetRotation = walkRotation
    aimTarget.copy(position).setLength(position.length() + .035).applyQuaternion(walkRotation)
  }

  function frameBankReview(focus: Record<'north' | 'south' | 'mouth', number[]>) {
    reviewingRiver = true
    const north = new T.Vector3().fromArray(focus.north)
    const radial = north.clone().normalize()
    const downstream = new T.Vector3().fromArray(focus.south).sub(north).projectOnPlane(radial).normalize()
    const shore = radial.clone().cross(downstream).normalize()
    const target = north.clone().addScaledVector(downstream, -.48).setLength(north.length())
      .addScaledVector(shore, .043)
    const eye = target.clone().addScaledVector(downstream, -.41).addScaledVector(shore, .17)
      .addScaledVector(radial, .43)
    const localBasis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, walkOrigin, radial))
    targetRotation = cameraFacing.clone().multiply(localBasis.invert())
    distanceTarget = eye.length()
    aimTarget.copy(target).applyQuaternion(targetRotation)
    zoomTarget = 1
    updateCamera(0, true)
  }

  function focusLandscape(view: LandscapeView) {
    const position = manifest?.landscapeFocus?.[view]
    if (!position) return
    clearActivity()
    clearAim()
    const center = new T.Vector3().fromArray(position)
    const bearing = center.clone().normalize().addScaledVector(UP, view === 'meadow' ? .24 : .29)
    const framing = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(bearing, walkOrigin, UP))
      .invert().premultiply(cameraFacing)
    targetRotation = framing
    aimTarget.copy(center).applyQuaternion(framing)
    distanceTarget = view === 'meadow' ? 4.45 : 4.64
    onMessage(view === 'meadow' ? '暖爪草原 · 草丘、花簇和石组' : '暖爪沙漠 · 弯月沙丘与沙脊')
    emit()
  }

  function focusShore(view: ShoreView) {
    const position = manifest?.shoreline?.[view]
    if (!position) return
    clearActivity()
    clearAim()
    const center = new T.Vector3().fromArray(position)
    const bearing = center.clone().normalize().addScaledVector(UP, view === 'overview' ? .10 : .19)
    if (view !== 'rocks') {
      const tangent = new T.Vector3().crossVectors(UP, center).normalize()
      bearing.addScaledVector(tangent, view === 'island' ? .43 : .25)
    }
    const framing = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(bearing, walkOrigin, UP))
      .invert().premultiply(cameraFacing)
    targetRotation = framing
    aimTarget.copy(center).applyQuaternion(framing)
    distanceTarget = view === 'overview' ? 7.04 : view === 'island' ? 5.25 : 4.78
    const labels = { overview: '猫咪大陆东岸 · 肉垫岛', island: '肉垫岛 · 草坡、沙环与浅海', rocks: '岩石岸线 · 岩群与浅水' }
    onMessage(labels[view])
    emit()
  }

  function focusWaterway(site: 'north' | 'south' | 'mouth') {
    clearActivity()
    clearAim()
    const position = manifest?.waterway?.focus[site]
    if (!position) return
    targetRotation = new T.Quaternion().setFromUnitVectors(new T.Vector3().fromArray(position).normalize(), cameraDirection)
    distanceTarget = site === 'mouth' ? 4.85 : 4.65
    onMessage(site === 'mouth' ? '溪流在这里汇入浅海。' : '轻点桥下的溪水可泛起涟漪。')
  }

  function focusCatWalk() {
    const track = manifest?.catActivities?.find(track => track.kind === 'walk')
    if (!track || !activityCat) return
    clearActivity()
    activity = track
    activityStatus = { facilityId: track.facilityId, kind: 'walk', phase: 'ready' }
    distanceTarget = 4.50
    frameWalk(new T.Vector3().fromArray(track.steps[0].points[0]))
    onMessage('沿溪散步 · 经北桥和南桥回到西岸。')
    emit()
  }

  function frameRoutine(id: string | undefined, position: T.Vector3) {
    if (id) {
      if (routineCamera === id) return
      const site = manifest?.facilities?.find(facility => facility.id === id)
      if (site) {
        frameFacility(site)
        routineCamera = id
        return
      }
    }
    routineCamera = undefined
    distanceTarget = 4.50
    frameWalk(position)
  }

  function focusCatRoutine(resume = false, fromPage?: RoutineCheckpoint) {
    const track = manifest?.catActivities?.find(candidate => candidate.kind === 'routine')
    if (!track || !activityCat) return
    const saved = fromPage ?? (resume ? routineBookmark : undefined)
    clearActivity(false)
    routineBookmark = undefined
    activity = track
    activityStatus = { facilityId: track.facilityId, kind: 'routine', phase: 'ready' }
    if (!saved) {
      toggleCatActivity()
      return
    }
    followCat = true
    activityIndex = saved.index
    activityStart = simulationTime - elapsedAt(track.steps, saved.index, saved.fraction)
    poseActivity(saved.fraction)
    updateCamera(0, true)
    const stepMode = options.reducedMotion || options.paused
    if (fromPage && !stepMode) {
      pauseRoutine('已回到小猫，点「继续行程」接着看。')
      return
    }
    setActivityPhase(stepMode ? 'step' : 'playing')
    onMessage(stepMode ? '已回到小猫，点「下一步」继续。' : '小猫从上次的位置继续行程。')
  }

  function focusWaterStation() {
    if (!waterStation?.visible) return
    clearActivity()
    waterStationFocused = true
    distanceTarget = 4.55
    frameWalk(waterStation.position)
    updateCamera(0)
    onMessage('轻点饮水舱查看对应设备。')
    emit()
  }

  function focusFacility(id: string) {
    const site = manifest?.facilities?.find(site => site.id === id)
    if (!site) return
    clearActivity()
    activity = manifest?.catActivities?.find(track => track.facilityId === id)
    if (activity && activityCat) {
      activityStatus = { facilityId: id, kind: site.region === 'dens' ? 'rest' : 'climb', phase: 'ready' }
    }
    frameFacility(site)
    onMessage(worldLabels[site.region] + (activityStatus ? ' · 可播放小猫动作。' : ' · 轻点可查看设施名称。'))
    emit()
  }

  function frameFacility(site: Facility) {
    zoomTarget = 1
    const center = new T.Vector3().fromArray(site.position)
    const orientation = new T.Quaternion().fromArray(site.quaternion)
    const outward = UP.clone().applyQuaternion(orientation)
    const forward = Z.clone().applyQuaternion(orientation)
    const side = new T.Vector3().crossVectors(outward, forward)
    const bearing = outward.clone().addScaledVector(forward, site.region === 'dens' ? .34 : .26).addScaledVector(side, .07)
    const origin = new T.Vector3()
    const from = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(bearing, origin, outward))
    const to = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(cameraDirection, origin, UP))
    const framing = to.multiply(from.invert())
    targetRotation = framing
    aimTarget.copy(center).addScaledVector(outward, site.height * site.scale * .49).applyQuaternion(framing)
    distanceTarget = 3.92
  }

  function focusPolar(pole: Pole) {
    clearActivity()
    const framing = worldRotation(pole, cameraDirection)
    framing.premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -.49))
    targetRotation = framing
    aimTarget.set(0, pole === 'north' ? 2.48 : -2.48, 0).applyQuaternion(framing)
    distanceTarget = 7.95
    onMessage(worldLabels[pole + '-ice'] + ' · 轻点可查看浮冰与冰脊。')
  }

  function focusVolcano() {
    clearActivity()
    const framing = worldRotation('back', cameraDirection)
    const right = new T.Vector3(1,0,0)
    framing.premultiply(new T.Quaternion().setFromAxisAngle(right,-.24))
    targetRotation = framing
    aimTarget.set(0,0,-3.18).applyQuaternion(framing)
    distanceTarget = 4.70
    onMessage('熔心火山 · 熔岩从火山口沿三条岩沟流下。')
  }

  function pick(x: number, y: number) {
    const rect = renderer.domElement.getBoundingClientRect()
    pointer.set((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1)
    raycaster.setFromCamera(pointer, camera)
    planet.updateMatrixWorld(true)
    const hits = raycaster.intersectObjects(planet.children, true)
    const hit = hits.find(h => {
      if (h.object.name === 'continents' && homeRiverCut?.contains(planet.worldToLocal(h.point.clone()))) return false
      for (let object: T.Object3D | null = h.object; object && object !== planet; object = object.parent) {
        if (!object.visible) return false
      }
      return true
    })
    if (!hit) return null
    let object: T.Object3D | null = hit.object
    while (object && object !== planet) {
      if (object.userData.pickKind) {
        const kind = object.userData.pickKind as string
        const sceneKind = kind === 'activity-cat' && world ? 'routine-cat' : kind
        return { kind: sceneKind, point: hit.point, target: object.userData.target as PlanetTarget | undefined }
      }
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
  function pickIdentity(hit: ReturnType<typeof pick>) {
    return hit?.target ? keyOf(hit.target) : hit?.kind ?? null
  }
  function down(event: PointerEvent) {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    lastInteractionAt = performance.now()
    spin.reset(event.timeStamp)
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    renderer.domElement.setPointerCapture(event.pointerId)
    if (pointers.size === 1) gesture = { x: event.clientX, y: event.clientY, id: event.pointerId, cancelled: false, dragged: false, downKind: pickIdentity(pick(event.clientX, event.clientY)) }
    else {
      if (gesture) gesture.cancelled = true
      cancelHomeTap()
      if (pointers.size === 2) {
        pinchDistance = pointerSpread()
        pinching = false
        twistAngle = pointerAngle()
        twistAccum = 0
        twisting = false
      }
    }
  }
  function pointerSpread() {
    const [a, b] = pointers.values()
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
  }
  function pointerAngle() {
    const [a, b] = pointers.values()
    const dx = b.x - a.x, dy = b.y - a.y
    // Fingers closer than 24 px give a noisy direction.
    return Math.hypot(dx, dy) >= 24 ? Math.atan2(dy, dx) : null
  }

  function stopCameraFraming() {
    if (located) {
      located = undefined
      beforeLocate = undefined
    }
    targetRotation = null
    yieldActivityCamera()
    distanceTarget = distance
    zoomTarget = zoom
    aimTarget.copy(cameraAim)
  }

  function scaleView(multiplier: number) {
    zoomTarget = T.MathUtils.clamp(zoomTarget * multiplier, minZoom, MAX_ZOOM)
  }

  function move(event: PointerEvent) {
    const previous = pointers.get(event.pointerId)
    if (!previous) return
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size > 1) {
      const spread = pointerSpread()
      const angle = pointerAngle()
      if (angle !== null && twistAngle !== null) {
        const delta = Math.atan2(Math.sin(angle - twistAngle), Math.cos(angle - twistAngle))
        twistAngle = angle
        if (twisting) rollPlanet(delta)
        else {
          twistAccum += delta
          if (Math.abs(twistAccum) >= TWIST_START) {
            twisting = true
            twistCount++
            stopCameraFraming()
            rollPlanet(twistAccum)
          }
        }
      } else twistAngle = angle
      if (!pinching) {
        if (Math.abs(pinchDistance - spread) < 4) return
        if (!located) stopCameraFraming()
        pinching = true
      }
      scaleView(spread / pinchDistance)
      pinchDistance = spread
      return
    }
    if (!gesture || gesture.cancelled) return
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) {
      cancelHomeTap()
      if (!gesture.dragged) {
        gesture.dragged = true
        dragCount++
        stopCameraFraming()
      }
      const closeScale = home ? T.MathUtils.clamp(distance / HOME_OPENING_DISTANCE, .35, 1) : 1
      const factor = (home ? homeDragAngle : Math.PI * .70) * closeScale / (Math.max(home ? 1 : 200, mount.clientHeight) * Math.max(1, zoom))
      const dx = (event.clientX - previous.x) * factor, dy = (event.clientY - previous.y) * factor
      rotatePlanet(dx, dy)
      if (home && !options.reducedMotion) spin.sample(dx, dy, event.timeStamp)
    }
  }
  function rotatePlanet(dx: number, dy: number) {
    const right = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
    const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
    planet.rotateOnWorldAxis(up, dx)
    planet.rotateOnWorldAxis(right, dy)
  }
  function rollPlanet(angle: number) {
    // Spin about the line of sight to the planet center so the surface follows the fingers.
    // Screen angles grow clockwise (y points down), which is the opposite sense of that axis.
    planet.rotateOnWorldAxis(camera.position.clone().sub(planet.position).normalize(), -angle)
  }
  function activateHit(hit: NonNullable<ReturnType<typeof pick>>) {
  if (partners && hit.target) {
    clickCount++
    partners.onPick(hit.target)
  } else if (hit.kind === 'cat') greet()
  else if (partners && (hit.kind === 'routine-cat' || hit.kind === 'water-station' || hit.kind === 'scenic-cats')) {
    clickCount++
    partners.onPick(hit.kind)
  } else if (hit.kind === 'water') {
    clickCount++
    ward?.tap(planet.worldToLocal(hit.point.clone()))
  } else if (world) {
    const point = planet.worldToLocal(hit.point.clone())
    const island = manifest?.shoreline?.island
    const onIsland = island && point.clone().normalize().dot(new T.Vector3().fromArray(island).normalize()) > .985
    const surface = point.length() < 3.012 ? '海洋' : onIsland ? '肉垫岛' : point.z < 0 ? '火山大陆' : '猫咪大陆'
    onMessage(hit.kind === '地表' ? surface : hit.kind)
  } else onMessage('草原和树林沿球面生长，拖动看看不同角度。')
  }
  function up(event: PointerEvent) {
    lastInteractionAt = performance.now()
    const candidate = gesture
    const wasSingle = pointers.size === 1
    if (!pointers.delete(event.pointerId)) return
    if (pointers.size > 1) pinchDistance = pointerSpread()
    else { twistAngle = null; twistAccum = 0; twisting = false }
    if (home && (candidate?.dragged || !wasSingle)) {
      if (candidate?.dragged && !candidate.cancelled && wasSingle && event.type === 'pointerup' && !options.reducedMotion) {
        spin.release(event.timeStamp, zoom)
      } else spin.reset()
      storeHomeCameraSoon()
    }
    if (renderer.domElement.hasPointerCapture(event.pointerId)) renderer.domElement.releasePointerCapture(event.pointerId)
    if (candidate?.id === event.pointerId && !candidate.cancelled && !candidate.dragged && wasSingle && event.type === 'pointerup'
      && Math.hypot(event.clientX - candidate.x, event.clientY - candidate.y) <= 8) {
      const hit = pick(event.clientX, event.clientY)
      const selection = pickIdentity(hit) === candidate.downKind ? hit : null
      if (home) handleHomeTap(event, selection)
      else if (selection) activateHit(selection)
    }
    if (candidate) candidate.cancelled = true
    if (pointers.size === 0) gesture = null
    emit()
  }
  function cancelHomeTap() {
    if (!homeTap) return
    window.clearTimeout(homeTap.timer)
    homeTap = undefined
  }

  function handleHomeTap(event: PointerEvent, hit: ReturnType<typeof pick>) {
    if (state !== 'ready') return
    const { clientX: x, clientY: y, timeStamp: at } = event
    const doubleTap = homeTap && at - homeTap.at <= 320 && Math.hypot(x - homeTap.x, y - homeTap.y) <= 32
    cancelHomeTap()
    if (doubleTap) {
      located = beforeLocate = undefined
      spin.reset()
      clearAim()
      const origin = new T.Quaternion().fromArray(HOME_OPENING_ROTATION)
      targetRotation = origin
      distanceTarget = HOME_OPENING_DISTANCE
      zoomTarget = 1
      reviewingRiver = false
      window.clearTimeout(homeSaveTimer)
      if (!review) saveView(cameraDirection.clone().multiplyScalar(HOME_OPENING_DISTANCE / homeScale), origin, STATION_HOME_VIEW_KEY)
      if (options.reducedMotion) updateCamera(0, true)
      return
    }
    const timer = window.setTimeout(() => {
      homeTap = undefined
      if (hit) activateHit(hit)
    }, 320)
    homeTap = { x, y, at, timer }
  }

  function wheel(event: WheelEvent) {
    event.preventDefault()
    lastInteractionAt = performance.now()
    cancelHomeTap()
    if (!event.deltaY) return
    spin.reset()
    stopCameraFraming()
    scaleView(Math.exp(-event.deltaY * (home ? -Math.log(.95) * .006 : .0013)))
    if (home) storeHomeCameraSoon()
  }
  function storeHomeCamera() {
    if (review || beforeLocate) return
    window.clearTimeout(homeSaveTimer)
    saveView(cameraDirection.clone().multiplyScalar(distanceTarget / homeScale), planet.quaternion, STATION_HOME_VIEW_KEY, zoomTarget)
  }
  function storeHomeCameraSoon() {
    if (review || beforeLocate) return
    window.clearTimeout(homeSaveTimer)
    // Keep the original checkpoint even during longer glides. The stop
    // callback records the exact final pose on completion or interruption.
    homeSaveTimer = window.setTimeout(storeHomeCamera, 800)
  }
  const lost = (event: Event) => { event.preventDefault(); spin.reset(); contextLost = true; hasPaintedReadyFrame = false; state = 'context-lost'; emit() }
  const restored = () => {
    contextLost = false
    contextRestoreCount++
    state = error ? 'error' : assetsReady ? 'ready' : 'loading'
    forceShadowUpdate = true
    renderer.shadowMap.needsUpdate = true
    resize()
    visibility()
  }
  const resize = () => {
    const width = mount.clientWidth || 320, height = mount.clientHeight || 640
    const maximumRatio = options.lowQuality ? 1
      : nativeIsland ? (thermalTier >= 2 ? 1.2 : thermalTier === 1 ? 1.45 : 1.75)
      : newLighting ? 2.5 : 1.5
    const bufferLimit = nativeIsland ? (thermalTier >= 2 ? 1120 : thermalTier === 1 ? 1360 : 1600)
      : newLighting ? 2304 : 2048
    const ratio = Math.min(window.devicePixelRatio || 1, maximumRatio, bufferLimit / Math.max(width, height))
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    if (!home) camera.fov = T.MathUtils.radToDeg(2 * Math.atan(Math.tan(T.MathUtils.degToRad(42) / 2) / Math.min(1, camera.aspect)))
    updateProjection(width, height)
  }
  function syncQuality() {
    const effectiveLow = options.lowQuality || thermalTier >= 2
    if (appliedLowQuality !== effectiveLow) {
      appliedLowQuality = effectiveLow
      for (const mesh of instancedMeshes) if (mesh.name.startsWith('grass_clump')) mesh.count = effectiveLow ? Math.floor(mesh.instanceMatrix.count * .45) : mesh.instanceMatrix.count
      motion.oceanDetail.value = effectiveLow ? 0 : 1
    }
    const desiredShadowSize = effectiveLow ? 512 : shadowSize
    if (appliedShadowSize !== desiredShadowSize) {
      appliedShadowSize = desiredShadowSize
      sun.shadow.mapSize.set(desiredShadowSize, desiredShadowSize)
      sun.shadow.map?.dispose(); sun.shadow.map = null
      forceShadowUpdate = true
    }
    resize()
  }
  function updateProjection(width: number, height: number) {
    camera.zoom = home ? Math.max(1, zoom) : zoom
    camera.setViewOffset(width, height, 0, home ? 0 : height * .075 * zoom, width, height)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(mount)
  resize()
  function requestFrame() {
    if (!raf && !disposed && !contextLost && routeActive && !document.hidden) raf = requestAnimationFrame(frame)
  }
  const visibility = () => {
    cancelHomeTap()
    cancelAnimationFrame(raf)
    raf = 0
    lastTime = 0; lastRender = 0
    for (const id of pointers.keys()) {
      if (renderer.domElement.hasPointerCapture(id)) renderer.domElement.releasePointerCapture(id)
    }
    pointers.clear(); gesture = null
    pinching = false
    twistAngle = null; twistAccum = 0; twisting = false
    spin.reset()
    requestFrame()
    emit()
  }
  function updateCamera(dt: number, immediate = options.reducedMotion) {
    if (targetRotation) {
      planet.quaternion.slerp(targetRotation, immediate ? 1 : 1 - Math.exp(-dt * 6))
      if (planet.quaternion.angleTo(targetRotation) < .0005) { planet.quaternion.copy(targetRotation); targetRotation = null }
    }
    const blend = immediate ? 1 : 1 - Math.exp(-dt * 7)
    distance = T.MathUtils.lerp(distance, distanceTarget, blend)
    zoom = T.MathUtils.lerp(zoom, zoomTarget, blend)
    camera.position.copy(cameraDirection).multiplyScalar(distance)
    cameraAim.lerp(aimTarget, blend)
    cameraLook.copy(cameraAim)
    if (camera.view) {
      const { fullWidth, fullHeight } = camera.view
      updateProjection(fullWidth, fullHeight)
    }
    const compose = home && !reviewingRiver ? T.MathUtils.clamp((maximumDistance - distance) / (maximumDistance - HOME_OPENING_DISTANCE), 0, 1) : 0
    if (home && !waterStationFocused && !activity) {
      camera.position.addScaledVector(homeDolly, compose)
      cameraLook.addScaledVector(homeDolly, compose)
    }
    camera.lookAt(cameraLook)
    if (home) {
      // Reproduce the opening center ray with camera pitch and a symmetric lens.
      const tilt = Math.atan(2 * HOME_OPENING_OFFSET * compose * Math.tan(Math.PI / 8))
      camera.rotateX(tilt)
      // Pull back along that ray for a wider view without a wide-angle lens.
      if (zoom < 1) {
        cameraForward.set(0, 0, -1).applyQuaternion(camera.quaternion)
        const depth = -camera.position.dot(cameraForward)
        const pullback = Math.min(Math.max(0, 120 - depth), Math.max(0, depth) * (1 / zoom - 1))
        camera.position.addScaledVector(cameraForward, -pullback)
      }
    }
    camera.updateMatrixWorld()
  }

  function frame(now: number) {
    raf = 0
    if (disposed || contextLost || !routeActive || document.hidden) return
    requestFrame()
    const interacting = pointers.size > 0 || targetRotation !== null || (now - lastInteractionAt) < 4000
    const targetFps = !nativeIsland || thermalTier === 0 ? 30
      : thermalTier === 1 ? (interacting ? 30 : 24)
      : (interacting ? 24 : 20)
    if (lastRender && now - lastRender < 1000 / targetFps - .6) return
    const dt = lastTime ? Math.min(.05, (now - lastTime) / 1000) : 0
    if (lastRender && state === 'ready') { frameIntervals.push(now - lastRender); if (frameIntervals.length > 180) frameIntervals.shift() }
    lastTime = now; lastRender = now
    if (!contextLost && !options.paused && !options.reducedMotion && (!review || (volcanoReview && look === 'volcano-live'))) {
      simulationTime += dt
      if (options.water) waterTime += dt
    }
    motion.time.value = simulationTime
    motion.windTime.value = options.wind ? simulationTime : windFrozen
    motion.waterTime.value = waterTime
    motion.reduced.value = options.reducedMotion ? 1 : 0
    updateStationCat()
    roamingCats?.update(simulationTime)
    if (located) trackTarget()
    updateCamera(dt, !!located || options.reducedMotion)
    if (home && !options.reducedMotion && !pointers.size) spin.advance(dt, rotatePlanet)
    motion.windWorld.value.set(1, 0, .25).normalize().applyQuaternion(planet.quaternion)
    if (homeSample) homeSample.toPlanet.value.setFromMatrix4(planetBasis.makeRotationFromQuaternion(planet.quaternion)).transpose()
    const effectiveLow = options.lowQuality || thermalTier >= 2
    const grassDensity = nativeIsland && !effectiveLow && thermalTier === 1 ? .72 : 1
    volcano?.update(camera, effectiveLow)
    homeGround?.update(camera, mount.clientHeight * camera.projectionMatrix.elements[5] / 2, effectiveLow, grassDensity)
    const track = activeTrack()
    riverFish?.update(simulationTime)
    if (track && activityStatus?.phase === 'playing') {
      const progress = activityProgress(track, simulationTime - activityStart)
      if (pauseRoutineOnLanding && (activityIndex !== progress.index || progress.done)) {
        poseActivity(1)
        pauseRoutine('小猫落稳了，点「继续行程」接着看。', activityStart + elapsedAt(track, activityIndex, 1))
      } else {
        if (activityIndex !== progress.index) {
          activityIndex = progress.index
          describeActivityStep()
        }
        poseActivity(progress.fraction)
        if (progress.done) finishActivity()
      }
    }
    if (head) head.rotation.x = options.reducedMotion ? 0 : Math.sin(simulationTime * 1.5) * .035 + (simulationTime < greetUntil ? Math.sin(simulationTime * 7) * .12 : 0)
    if (tail) tail.rotation.z = options.reducedMotion ? 0 : Math.sin(simulationTime * 1.7) * .12
    ward?.update(camera, simulationTime, activityCat, roamingCats?.cats ?? [], options.reducedMotion)
    if (lodBatches.size) {
      localEye.copy(camera.position)
      planet.worldToLocal(localEye)
      const viewLength = localEye.length()
      // Conservative sphere core below the 3.0 PU surface so silhouette trees/rocks never pop.
      const horizonBase = 2.72 * 2.72
      const focalPixels = mount.clientHeight * camera.projectionMatrix.elements[5] / 2
      for (const batchLod of lodBatches.values()) {
        let nearest = Infinity
        let maxDot = -Infinity
        for (const center of batchLod.centers) {
          nearest = Math.min(nearest, center.distanceToSquared(localEye))
          maxDot = Math.max(maxDot, center.dot(localEye))
        }
        const culled = !review && batchLod.cullable && maxDot < horizonBase - batchLod.height * viewLength
        const pixels = focalPixels * batchLod.height / Math.max(.1, Math.sqrt(nearest)-batchLod.height)
        const near = batchLod.tree ? (batchLod.level === 0 ? 223 : 262) : (batchLod.level === 0 ? 153 : 180)
        const middle = batchLod.tree ? (batchLod.level < 2 ? 63 : 75) : (batchLod.level < 2 ? 51 : 60)
        const level = effectiveLow ? batchLod.coarsest : pixels >= near ? 0 : pixels >= middle ? 1 : batchLod.coarsest
        if (culled !== batchLod.culled) {
          batchLod.culled = culled
          if (culled) {
            batchLod.meshes[batchLod.level].forEach(mesh => { mesh.visible = false })
          } else {
            batchLod.level = level
            batchLod.meshes[level].forEach(mesh => { mesh.visible = true })
          }
        } else if (!culled && batchLod.level !== level) {
          batchLod.meshes[batchLod.level].forEach(mesh => { mesh.visible = false })
          batchLod.meshes[level].forEach(mesh => { mesh.visible = true })
          batchLod.level = level
        }
      }
    }
    const cloudDrift = simulationTime * CLOUD_DRIFT
    for (const {mesh, lod, phase} of clouds) {
      mesh.visible = lod === (effectiveLow || distance > 6.6 ? 1 : 0)
      mesh.rotation.y = cloudDrift + .015 * (Math.sin(simulationTime * .085 + phase) - Math.sin(phase))
      mesh.rotation.z = .004 * Math.sin(simulationTime * .11)
    }
    const planetMoved = planet.quaternion.angleTo(lastShadowQuat) > 1e-4
    const shadowStride = !nativeIsland ? 1 : thermalTier >= 2 ? 4 : thermalTier === 1 ? 3 : 2
    shadowFrames++
    if (forceShadowUpdate || planetMoved || shadowFrames >= shadowStride) {
      if (nativeIsland) {
        const closeWeight = T.MathUtils.clamp((7.5 - distance) / 2, 0, 1) * (zoom >= .85 ? 1 : 0)
        if (closeWeight > 0) shadowTarget.copy(camera.position).normalize().multiplyScalar(3 * closeWeight)
        else shadowTarget.set(0, 0, 0)
        sun.target.position.copy(shadowTarget)
        sun.position.copy(shadowTarget).addScaledVector(sunDirection, sunDistance)
        sun.target.updateMatrixWorld()
        const desiredExtent = T.MathUtils.lerp(4, 2.2, closeWeight)
        if (Math.abs(desiredExtent - shadowExtent) > .05) {
          shadowExtent = desiredExtent
          Object.assign(sun.shadow.camera, { left: -shadowExtent, right: shadowExtent, top: shadowExtent, bottom: -shadowExtent })
          sun.shadow.camera.updateProjectionMatrix()
        }
      }
      renderer.shadowMap.needsUpdate = true
      lastShadowQuat.copy(planet.quaternion)
      shadowFrames = 0
      forceShadowUpdate = false
    }
    renderer.info.reset()
    renderer.render(scene, camera)
    if (state === 'ready' && !hasPaintedReadyFrame) {
      hasPaintedReadyFrame = true
      lastMetrics = now
      emit()
    } else if (now - lastMetrics > 500) { lastMetrics = now; emit() }
  }
  // DEBUG-only: answer the native pick probe on demand. The metrics snapshot
  // refreshes every 500 ms, which is too slow for a cat that keeps walking,
  // so the pick UI test asks for a projection computed right now. Grass and the
  // water station often sit in front of the cat, so the probe also runs the
  // real pick ray and only reports a point that lands on the cat with a small
  // margin around it; it reports nothing when no such point exists. It never
  // changes what a tap does.
  const catPickPoint = () => {
    if (!activityCat?.root.visible) return ''
    if (!(home && !activity) && activity?.kind !== 'routine') return ''
    const root = activityCat.root
    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return ''
    const toScreen = (world: T.Vector3) => {
      const point = world.project(camera)
      return { x: rect.left + (point.x + 1) * rect.width / 2, y: rect.top + (1 - point.y) * rect.height / 2 }
    }
    const onCat = (x: number, y: number) => {
      pointer.set((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1)
      raycaster.setFromCamera(pointer, camera)
      return raycaster.intersectObject(root, true).length > 0
    }
    const picksCat = (x: number, y: number) => {
      const hit = pick(x, y)
      if (!hit) return false
      return hit.kind === 'routine-cat' || hit.kind === 'activity-cat' || hit.kind === 'cat' || hit.target?.kind === 'pet'
    }
    const center = toScreen(root.localToWorld(new T.Vector3(0, .13, 0)))
    const box = new T.Box3().setFromObject(root)
    const corners: { x: number; y: number }[] = []
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(toScreen(new T.Vector3(x, y, z)))
    const left = Math.min(...corners.map(corner => corner.x)), right = Math.max(...corners.map(corner => corner.x))
    const top = Math.min(...corners.map(corner => corner.y)), bottom = Math.max(...corners.map(corner => corner.y))
    const step = Math.max(6, Math.min(right - left, bottom - top) / 4)
    const candidates = [center]
    for (let y = top; y <= bottom; y += step) for (let x = left; x <= right; x += step) candidates.push({ x, y })
    candidates.sort((a, b) => Math.hypot(a.x - center.x, a.y - center.y) - Math.hypot(b.x - center.x, b.y - center.y))
    // Every full pick walks the whole planet, so keep the budget small and let
    // the test ask again on the next poll.
    let budget = 8
    const margin = 8
    for (const candidate of candidates) {
      if (budget <= 0) break
      if (!onCat(candidate.x, candidate.y)) continue
      budget--
      if (!picksCat(candidate.x, candidate.y)) continue
      if (budget < 4) return candidate.x + ',' + candidate.y
      budget -= 4
      const steady = [[margin, 0], [-margin, 0], [0, margin], [0, -margin]].every(([dx, dy]) => picksCat(candidate.x + dx, candidate.y + dy))
      if (steady) return candidate.x + ',' + candidate.y
    }
    return ''
  }
  const catPickProbe = () => {
    document.documentElement.setAttribute('data-silifield-cat-pick', catPickPoint())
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
  window.addEventListener('pageshow', visibility)
  window.addEventListener('silifield-native-catpick', catPickProbe)
  requestFrame()

  return {
    setActive(active) {
      if (routeActive === active || disposed) return
      routeActive = active
      if (active) forceShadowUpdate = true
      visibility()
    },
    setThermalTier(tier) {
      if (thermalTier === tier || disposed) return
      thermalTier = tier
      syncQuality()
      emit()
    },
    setResidents, locate,
    setRoutineCoat(coat) {
      if (routineCoat === coat) return
      routineCoat = coat
      refreshRoutineCoat()
      forceShadowUpdate = true
    },
    setOptions(next) {
      if (next.reducedMotion) spin.reset()
      if (options.wind && !next.wind) windFrozen = simulationTime
      const track = activeTrack()
      if (next.reducedMotion && !options.reducedMotion && activityStatus?.phase === 'playing' && track) {
        if (activity?.kind === 'routine') {
          if (pauseRoutineOnLanding) poseActivity(1)
          pauseRoutineOnLanding = false
          setActivityPhase('step')
        } else {
          poseActivity(track[activityIndex].kind === 'bridge' ? .5 : 1)
          if (activityIndex === track.length - 1) finishActivity()
          else setActivityPhase('step')
        }
      }
      options = { ...next }
      syncQuality()
      if (options.reducedMotion) updateCamera(0)
      emit()
    },
    setView(view) {
      clearActivity()
      clearAim()
      const angle = view === 'side' ? 45 : view === 'edge' ? 77 : 0
      if (view !== 'overview') {
        const target = cameraDirection.clone().applyAxisAngle(new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion), T.MathUtils.degToRad(angle))
        targetRotation = new T.Quaternion().setFromUnitVectors(regionNormal, target)
      }
      distanceTarget = view === 'close' ? 5.8 : view === 'overview' || view === 'reset' || view === 'side' || view === 'edge' ? 10.4 : distanceTarget
      if (view === 'reset') targetRotation = baseRotation.clone()
    },
    focusVolcano,
    focusFacility,
    focusCatWalk,
    focusCatRoutine,
    getRoutineCheckpoint,
    pauseCatRoutine() {
      if (activity?.kind === 'routine' && activityStatus?.phase === 'playing') pauseRoutine('小猫的行程已暂停。')
    },
    setWaterStationVisible(visible) {
      showWaterStation = visible
      if (waterStation) waterStation.visible = visible
      forceShadowUpdate = true
    },
    focusWaterStation,
    focusShore,
    focusLandscape,
    toggleCatActivity,
    focusPolar,
    focusDesert() {
      clearActivity()
      clearAim()
      if (!manifest?.desertFocus) return
      targetRotation = new T.Quaternion().setFromUnitVectors(new T.Vector3().fromArray(manifest.desertFocus).normalize(),cameraDirection)
      distanceTarget = 5.9
      onMessage('暖爪沙漠 · 草原交界')
    },
    focusWaterway,
    focusForest(region) {
      clearActivity()
      clearAim()
      const sites = manifest?.models.find(spec => spec.role === 'tree' && spec.lod === 0 &&
        spec.instances?.[0].region === region)?.instances
      if (!sites?.length) return
      const normal = sites.reduce((sum, site) => sum.add(new T.Vector3().fromArray(site.position)), new T.Vector3()).normalize()
      targetRotation = new T.Quaternion().setFromUnitVectors(normal, cameraDirection)
      distanceTarget = 5.8
      onMessage(worldLabels[region] + ' · 拖动可查看林缘和溪流。')
    },
    face(direction) {
      clearActivity()
      clearAim()
      onMessage('拖动转球，轻点地貌查看名称。')
      targetRotation = worldRotation(direction, cameraDirection)
      distanceTarget = 10.4
    },
    greet,
    dispose() {
      if (disposed) return
      window.clearTimeout(homeSaveTimer)
      cancelHomeTap()
      disposed = true; abort.abort(); cancelAnimationFrame(raf); observer.disconnect(); pointers.clear()
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('webglcontextlost', lost); canvas.removeEventListener('webglcontextrestored', restored)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pageshow', visibility)
      window.removeEventListener('silifield-native-catpick', catPickProbe)
      extras.forEach(model => model.dispose())
      disposeRoutine()
      volcano?.dispose()
      riverFish?.dispose()
      materialLibrary?.dispose(); sourceMaterials.forEach(m => m.dispose()); geometries.forEach(g => g.dispose())
      textures.forEach(t => t.dispose()); images.forEach(image => image.close()); ward?.dispose()
      skyEnvironment?.dispose()
      sun.shadow.map?.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove()
    },
  }
}
