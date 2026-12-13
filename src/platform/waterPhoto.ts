/** 设备端合成监控照片：RGB565 + 行程编码，App 侧解码成 RGBA 像素 */

/** 一张解码后的照片：像素为 RGBA，每像素 4 字节 */
export type WaterPhoto = {
  id: number
  /** 抓拍时设备的开机秒数 */
  uptime: number
  width: number
  height: number
  pixels: Uint8ClampedArray<ArrayBuffer>
}

/** 照片清单里的一项：还没取回像素 */
export type PhotoSummary = {
  id: number
  uptime: number
  bytes: number
  width: number
  height: number
}

/** 照片清单与分段报文共用的上限：防止异常报文把内存撑大 */
export const MAX_PHOTO_PIXELS = 320 * 240
export const MAX_PHOTO_CHUNKS = 32

/** 标准 Base64 解码；格式不对就抛错，不做宽松兼容 */
export function decodeBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new Error('照片数据格式错误')
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index)
  return bytes
}

/**
 * 行程编码的 RGB565：每 3 字节一段，[连续像素数, 高字节, 低字节]。
 * 像素总数必须与尺寸一致，多一段、少一段都算损坏。
 */
export function decodeRle565(data: Uint8Array, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('照片尺寸错误')
  }
  const total = width * height
  if (total > MAX_PHOTO_PIXELS) throw new Error('照片尺寸超出上限')
  if (data.length % 3 !== 0) throw new Error('照片数据损坏')

  const pixels = new Uint8ClampedArray(total * 4)
  let filled = 0
  for (let cursor = 0; cursor < data.length; cursor += 3) {
    const run = data[cursor]
    if (run === 0 || filled + run > total) throw new Error('照片数据损坏')
    const value = (data[cursor + 1] << 8) | data[cursor + 2]
    const red = (value >> 11) & 0x1f
    const green = (value >> 5) & 0x3f
    const blue = value & 0x1f
    // 5/6 位通道扩展到 8 位
    const r = (red << 3) | (red >> 2)
    const g = (green << 2) | (green >> 4)
    const b = (blue << 3) | (blue >> 2)
    for (let offset = filled * 4; offset < (filled + run) * 4; offset += 4) {
      pixels[offset] = r
      pixels[offset + 1] = g
      pixels[offset + 2] = b
      pixels[offset + 3] = 255
    }
    filled += run
  }
  if (filled !== total) throw new Error('照片数据不完整')
  return pixels
}

/** 把解码后的像素画成 PNG data URL；只在浏览器里调用 */
export function photoToDataUrl(photo: WaterPhoto): string {
  const canvas = document.createElement('canvas')
  canvas.width = photo.width
  canvas.height = photo.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法绘制照片')
  context.putImageData(new ImageData(photo.pixels, photo.width, photo.height), 0, 0)
  return canvas.toDataURL('image/png')
}
