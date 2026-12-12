import type * as THREE from 'three'

const VIEW_STORAGE_KEY = 'pet-smart-app:home-view-v2'
export const STATION_HOME_VIEW_KEY = 'pet-smart-app:home-view-v6'
export const HOME_OPENING_DISTANCE = 5.751596427215171
export const HOME_OPENING_OFFSET = .3893194693772899
// 首页默认朝向取自 iPhone 上保存的机位。
export const HOME_OPENING_ROTATION = [-.4031076127700203, -.022001758452270148, .032969171531877665, .9142938307132846]
// Move the captured camera halfway toward the playing scene's drinking station.
export const HOME_OPENING_DOLLY = [-.007200167525482137, -.46863165296382325, -1.857261353515662]

type SavedView = {
  camera: { x: number; y: number; z: number }
  planet: { x: number; y: number; z: number; w: number } | null
  zoom?: number
}

/** 读取用户上次固化的视角与星球姿态（localStorage）；无记录或数据损坏时返回 null */
export function readSavedView(key = VIEW_STORAGE_KEY): SavedView | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Record<string, unknown>
    // 兼容旧格式 {x,y,z}（仅相机位置，无星球姿态）
    if (isVec3(parsed)) {
      return { camera: { x: parsed.x, y: parsed.y, z: parsed.z }, planet: null }
    }
    const cam = parsed.camera as Record<string, unknown> | undefined
    if (!cam || !isVec3(cam)) return null
    const p = parsed.planet as Record<string, unknown> | undefined
    const planet =
      p &&
      typeof p.x === 'number' &&
      typeof p.y === 'number' &&
      typeof p.z === 'number' &&
      typeof p.w === 'number'
        ? { x: p.x, y: p.y, z: p.z, w: p.w }
        : null
    const zoom = typeof parsed.zoom === 'number' && Number.isFinite(parsed.zoom) ? parsed.zoom : undefined
    return { camera: { x: cam.x, y: cam.y, z: cam.z }, planet, zoom }
  } catch {
    return null
  }
}

function isVec3(value: Record<string, unknown>): value is { x: number; y: number; z: number } {
  return (
    typeof value.x === 'number' && typeof value.y === 'number' && typeof value.z === 'number'
  )
}

/** 固化相机位置与星球旋转姿态；存储不可用时静默忽略 */
export function saveView(position: THREE.Vector3, planetRotation: THREE.Quaternion, key = VIEW_STORAGE_KEY, zoom = 1) {
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        camera: { x: position.x, y: position.y, z: position.z },
        zoom,
        planet: {
          x: planetRotation.x,
          y: planetRotation.y,
          z: planetRotation.z,
          w: planetRotation.w,
        },
      }),
    )
  } catch {
    // localStorage 不可用（如隐私模式）时忽略，不影响交互
  }
}
