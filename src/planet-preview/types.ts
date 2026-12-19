import type { PlanetTarget } from '../nav'
export type Placement = { position: number[]; quaternion: number[]; scale: number }
export type RoutineCheckpoint = { index: number; fraction: number }
export type PartnerTarget = PlanetTarget | 'routine-cat' | 'water-station' | 'scenic-cats'
export type ModelSpec = {
  id: string; role: 'proxy' | 'ground' | 'tree' | 'grass' | 'cat' | 'water' | 'bank' | 'cloud' | 'vegetation' | 'volcanic' | 'polar' | 'facility' | 'landscape' | 'device'
  height?: number
  lod?: 0 | 1 | 2
  url: string; sha256: string; bytes: number; triangles: number; meshes: number
  placement: Placement | null; instances?: (Placement & { id: string; region?: string })[]
}
export type Facility = Placement & {
  id: string; asset: string; region: string; height: number
  anchors: Record<string, number[]>; actions: [string, string][]
}
export type CatStep = {
  kind: 'walk' | 'bridge' | 'enter' | 'settle' | 'wake' | 'exit' | 'jump' | 'drop' | 'turn' | 'balance'
  points: number[][]; facing: number[]; duration: number
  crossing?: 'north' | 'south'; followPath?: boolean; grassShelter?: boolean
  milestone?: boolean; cameraFacility?: string; message?: string
}
export type CatActivity = {
  facilityId: string; kind?: 'walk' | 'routine'; scale: number; steps: CatStep[]; returnSteps?: CatStep[]
}
export type RoamingCatLink = { to: number; points: number[][]; duration: number }
export type RoamingCats = { scale: number; nodes: number; edges: (RoamingCatLink & { from: number })[]; starts: number[][] }
export type CatActivityStatus = {
  facilityId: string; kind: 'rest' | 'climb' | 'walk' | 'routine'; phase: 'ready' | 'playing' | 'paused' | 'step' | 'arrived' | 'done'
}
export type LandscapeView = 'meadow' | 'dunes'
export type ShoreView = 'overview' | 'rocks' | 'island'
export type PreviewManifest = {
  schemaVersion: string; version: string; radiusPU: number; seed: number
  region: { latitudeDeg: number; longitudeDeg: number; normal: number[]; placement: Placement }
  desertFocus?: number[]
  shoreline?: Record<ShoreView, number[]>
  landscapeFocus?: Record<LandscapeView, number[]>
  waterStation?: Placement
  waterStationModel?: ModelSpec
  waterStationCat?: Pick<CatActivity, 'scale' | 'steps'>
  roamingCats?: RoamingCats
  facilities?: Facility[]
  catActivities?: CatActivity[]
  demoCat?: ModelSpec
  waterway?: { focus: Record<'north' | 'south' | 'mouth', number[]> }
  crossings?: { connections: number[][] }[]
  textures: { url: string; sha256: string; bytes: number }[]
  models: ModelSpec[]
  river: { seamMaxPositionErrorPU: number; seamMaxUVError: number; sharedFlowUV: boolean; waveAmplitudePU: number; maxWaveExcursionPU: number }
  light: { position: number[]; worldFixed: boolean; shadowMap: number }
}
export type PreviewOptions = { wind: boolean; water: boolean; paused: boolean; reducedMotion: boolean; lowQuality: boolean }
export type PreviewMetrics = {
  state: 'loading' | 'ready' | 'error' | 'context-lost'; version: string; fps: number; frameP95Ms: number
  calls: number; triangles: number; geometries: number; textures: number; loadedBytes: number
  waterTime: number; simulationTime: number; rootQuaternion: number[]; radialErrorDeg: number; riverSeamErrorPU: number
  clickCount: number; dragCount: number; twistCount: number; pointerCount: number; contextRestoreCount: number
  reducedMotion: boolean; paused: boolean; hidden: boolean; error?: string
  catScreen: number[] | null
  activity?: CatActivityStatus
  activityPosition?: number[]
  canResumeRoutine: boolean
  routineCatScreen?: number[]
  routineCoatApplied?: boolean
  residentCount?: number
  located?: PlanetTarget
  locatedScreen?: number[]
  waterStationScreen?: number[]
  planetCenterScreen?: number[]
  volcano?: { visible: boolean; blades: number; flowers: number }
  homeGround?: { blades: number; pebbles: number; bedStones: number }
  waterStationCatScreen?: number[]
  catsPlaying?: boolean
  pawPrints?: number
  riverWard?: 'finger' | 'cat'
  roamingCatPositions?: number[][]
  sceneCatBreeds?: string[]
  waterStationFocused?: boolean
  cloudDriftDeg?: number
  thermalTier?: 0 | 1 | 2
  pixelRatio?: number
  zoom: number
  viewAxis: number[]
}
