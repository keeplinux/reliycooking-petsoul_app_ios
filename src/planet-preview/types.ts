export type Placement = { position: number[]; quaternion: number[]; scale: number }
export type ModelSpec = {
  id: string; role: 'proxy' | 'ground' | 'tree' | 'grass' | 'cat' | 'water' | 'bank'
  url: string; sha256: string; bytes: number; triangles: number; meshes: number
  placement: Placement | null; instances?: (Placement & { id: string })[]
}
export type PreviewManifest = {
  schemaVersion: string; version: string; radiusPU: number; seed: number
  region: { latitudeDeg: number; longitudeDeg: number; normal: number[]; placement: Placement }
  textures: { url: string; sha256: string; bytes: number }[]
  models: ModelSpec[]
  river: { seamMaxPositionErrorPU: number; seamMaxUVError: number; sharedFlowUV: boolean; waveAmplitudePU: number; maxWaveExcursionPU: number }
  light: { position: number[]; worldFixed: boolean; shadowMap: number }
}
export type PreviewOptions = { wind: boolean; water: boolean; paused: boolean; reducedMotion: boolean; lowQuality: boolean }
export type PreviewMetrics = {
  state: 'loading' | 'ready' | 'error' | 'context-lost'; version: string; fps: number; frameP95Ms: number
  calls: number; triangles: number; geometries: number; textures: number; loadedBytes: number
  simulationTime: number; rootQuaternion: number[]; radialErrorDeg: number; riverSeamErrorPU: number
  clickCount: number; dragCount: number; pointerCount: number; contextRestoreCount: number
  reducedMotion: boolean; paused: boolean; hidden: boolean; error?: string
  catScreen: number[] | null
}
