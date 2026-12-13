import type { BleClient, ScanResult } from '@capacitor-community/bluetooth-le'
import { SERVICE } from './deviceProtocol'

/** 自动发现所需的最小蓝牙能力，与 BleTransport 兼容 */
export type ScanTransport = Pick<typeof BleClient, 'requestLEScan' | 'stopLEScan'>

/** 固件广播名格式：SF-<序列号> */
export function advertisedName(sn: string): string {
  return `SF-${sn}`.toLowerCase()
}

/**
 * 扫码后自动定位设备：按配网服务扫描，只认广播名与机身序列号一致的那一台。
 * 唯一匹配时返回 deviceId；找不到、多台同名或扫描失败时返回 null，由调用方回退到系统选择器。
 */
export async function discoverDeviceId(
  ble: ScanTransport,
  sn: string,
  signal: AbortSignal,
  timeoutMs = 4000,
): Promise<string | null> {
  const wanted = advertisedName(sn)
  const matches = new Set<string>()
  let settle: (() => void) | undefined
  const done = new Promise<void>((resolve) => {
    settle = resolve
  })
  let grace: ReturnType<typeof setTimeout> | undefined
  const finish = () => settle?.()

  const onResult = (result: ScanResult) => {
    const name = (result.localName ?? result.device?.name ?? '').toLowerCase()
    const deviceId = result.device?.deviceId
    if (!deviceId || name !== wanted) return
    matches.add(deviceId)
    // 命中后再观察一小段，确认范围内没有第二台同名设备。
    if (matches.size === 1) grace = setTimeout(finish, 700)
    else finish()
  }

  const timer = setTimeout(finish, timeoutMs)
  signal.addEventListener('abort', finish, { once: true })
  // 平台没有扫描能力或扫描启动失败时立即结束，由调用方回退到系统选择器，不空等超时。
  const scanning = typeof ble.requestLEScan === 'function'
    ? Promise.resolve().then(() => ble.requestLEScan({ services: [SERVICE] }, onResult)).catch(() => finish())
    : Promise.resolve().then(() => finish())
  try {
    await done
  } finally {
    clearTimeout(timer)
    if (grace) clearTimeout(grace)
    signal.removeEventListener('abort', finish)
    if (typeof ble.stopLEScan === 'function') await Promise.resolve().then(() => ble.stopLEScan()).catch(() => {})
    await scanning
  }

  return matches.size === 1 ? [...matches][0] : null
}
