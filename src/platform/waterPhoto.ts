/** 监控照片在本地解码，兼容合成图和摄像头 JPEG */

/** 一张解码后的照片：像素为 RGBA，每像素 4 字节 */
export type WaterPhoto = {
  id: number
  /** 抓拍时设备的开机秒数 */
  uptime: number
  width: number
  height: number
  pixels: Uint8ClampedArray<ArrayBuffer>
  format?: 'jpeg' | 'rgb565-rle'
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


export const MAX_JPEG_BYTES = 128 * 1024
export const MAX_JPEG_CHUNKS = Math.ceil(MAX_JPEG_BYTES / 400)

/** 先核对相机的基线 JPEG 帧头尺寸，避免仅凭报文尺寸让解码器分配超大图片。 */
export async function decodeCameraJpeg(data: Uint8Array<ArrayBuffer>) {
  const invalid = new Error('摄像头照片损坏或尺寸不符')
  if (data.length > MAX_JPEG_BYTES || data[0] !== 0xff || data[1] !== 0xd8 ||
    data.at(-2) !== 0xff || data.at(-1) !== 0xd9) throw invalid
  const header = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let frame = false
  let scan = false
  for (let pos = 2; pos + 4 <= data.length;) {
    if (data[pos++] !== 0xff) throw invalid
    const marker = data[pos++]
    const length = header.getUint16(pos)
    if (length < 2 || pos + length > data.length) throw invalid
    if (marker === 0xda) {
      scan = true
      break
    }
    if (marker === 0xc0) {
      if (frame || length < 8 || header.getUint16(pos + 3) !== 480 || header.getUint16(pos + 5) !== 640) throw invalid
      frame = true
    } else if (marker !== 0xc4 && marker !== 0xdb && marker !== 0xdd && marker < 0xe0) throw invalid
    pos += length
  }
  if (!frame || !scan) throw invalid

  const url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (image.naturalWidth !== 640 || image.naturalHeight !== 480) throw invalid
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    const ctx = canvas.getContext('2d')
    if (!ctx) throw invalid
    ctx.drawImage(image, 0, 0)
    return ctx.getImageData(0, 0, 640, 480).data
  } catch {
    throw invalid
  } finally {
    URL.revokeObjectURL(url)
  }
}
