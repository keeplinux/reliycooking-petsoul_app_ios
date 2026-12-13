import { kindForProduct, products } from './catalog'
import type { Device, DeviceInput, DeviceStatus, QrPayload } from './nav'

export type { QrPayload }

/** 设备确认的配网结果 */
export type ProvisionResult = {
  ip: string
  ssid: string
  boundAt: string
}

export const bleSteps = [
  { key: 'discover', label: '选择附近的蓝牙设备' },
  { key: 'connect', label: '建立蓝牙连接' },
  { key: 'handshake', label: '核对设备型号与序列号' },
]

export const provisionSteps = [
  { key: 'write', label: '加密发送 WiFi 配置' },
  { key: 'join', label: '等待设备连接路由器' },
  { key: 'bind', label: '验证设备联网回执' },
]

// 与固件按 UTF-8 字节数校验的规则一致，保留网络名称中的空格。
export function wifiIssue(ssid: string, password: string): string | null {
  const bytes = new TextEncoder()
  if (!ssid.trim() || ssid.includes('\0') || bytes.encode(ssid).length > 32) {
    return '请输入有效的 WiFi 名称（不超过 32 字节）'
  }
  const length = bytes.encode(password).length
  if (password.includes('\0') || length < 8 || length > 63) return 'WiFi 密码应为 8–63 字节'
  return null
}

// 网络名称只能作为频段提示，不阻止提交。
export function isFiveGhzSsid(ssid: string): boolean {
  return /5g(?:hz)?$/i.test(ssid.trim())
}

export const statusLabel: Record<DeviceStatus, string> = {
  unbound: '未绑定',
  bound: '已配网',
  pending: '待配网',
}

const productIdSet = new Set(products.map((product) => product.id))

function normalizeProductId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const id = value.trim()
  return productIdSet.has(id) ? id : null
}

export function formatQrPayload(payload: QrPayload): string {
  return JSON.stringify({ v: 1, p: payload.productId, sn: payload.sn, key: payload.token })
}

/** No synthesized identity, MAC address or authentication key in production. */
export function parseQrPayload(raw: string): QrPayload | null {
  if (raw.length > 2048) return null
  try {
    const data = JSON.parse(raw) as Record<string, unknown>
    const productId = normalizeProductId(data.p)
    if (data.v !== 1 || !productId || typeof data.sn !== 'string' || !/^[A-Z0-9-]{4,32}$/.test(data.sn) || typeof data.key !== 'string' || !/^[a-f0-9]{64}$/i.test(data.key)) return null
    return { productId, sn: data.sn, mac: '', token: data.key.toLowerCase() }
  } catch { return null }
}

/** 由已绑定设备还原出配网所需的二维码信息（用于待配网设备手动配网） */
export function payloadFromDevice(device: Device): QrPayload {
  return {
    productId: device.productId,
    sn: device.sn,
    mac: device.mac,
    token: '' // Reconfiguration requires the original factory QR; never derive a key from the SN.,
  }
}

/** 由设备输入构造设备实体 */
export function buildDevice(input: DeviceInput): Device {
  const product = products.find((item) => item.id === input.productId)
  return {
    id: `dev-${input.sn}`,
    kind: kindForProduct(input.productId),
    productId: input.productId,
    name: product?.name ?? '未知设备',
    online: input.status === 'bound',
    sn: input.sn,
    mac: input.mac,
    wifiSsid: input.wifiSsid,
    source: input.source,
    status: input.status,
    boundAt: Date.now(),
  }
}

export function mergeDevice(devices: Device[], input: DeviceInput): Device[] {
  const index = devices.findIndex(device => device.sn === input.sn)
  const current = devices[index]
  if (current?.status === 'bound' && input.status === 'pending') return devices
  if (current && current.status === input.status && current.wifiSsid === input.wifiSsid && current.source === input.source) return devices

  const updated = buildDevice(input)
  const next = [...devices]
  if (input.status === 'bound' && current?.status !== 'bound') {
    const slot = devices.findIndex(device => device.productId === input.productId && device.status === 'unbound')
    if (slot !== -1) {
      // Keep the ID attached to the planet's default spot, even if discovery added a pending record.
      next[slot] = { ...updated, id: devices[slot].id }
      if (index >= 0 && index !== slot) next.splice(index, 1)
      return next
    }
  }
  if (current) {
    next[index] = { ...current, ...updated, mac: updated.mac || current.mac, id: current.id, boundAt: current.status === 'bound' ? current.boundAt : updated.boundAt }
  } else {
    next.splice(Math.min(1, next.length), 0, updated)
  }
  return next
}
