import { createCipheriv } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Test-only material. Never use these bytes for a real device.
const keyBytes = Buffer.from(Array.from({ length: 32 }, (_, index) => index))
const nonceBytes = Buffer.from(Array.from({ length: 12 }, (_, index) => index))
const key = keyBytes.toString('hex')
const nonce = nonceBytes.toString('hex')
const aad = 'silifield-protocol-test'
const plaintext = JSON.stringify({ v: 1, message: '硅宠场域', values: [1, 2, 3] })

// Independent implementation using Node's OpenSSL-backed AES-256-GCM. The Swift
// tests must decrypt this envelope and reproduce it byte for byte with a fixed nonce.
const cipher = createCipheriv('aes-256-gcm', keyBytes, nonceBytes)
cipher.setAAD(Buffer.from(aad, 'utf8'))
const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
const tag = cipher.getAuthTag()
const envelope = JSON.stringify({
  v: 1,
  nonce,
  cipher: Buffer.concat([encrypted, tag]).toString('hex'),
})

// Packet framing is implemented independently from the Swift code under test.
const frameText = '硅宠场域 · 18 字节分片测试 · 0123456789abcdefghijklmnopqrstuvwxyz'
const frameBytes = Buffer.from(frameText, 'utf8')
const framePackets = []
for (let index = 0; index * 18 < frameBytes.length; index += 1) {
  const chunk = frameBytes.subarray(index * 18, Math.min((index + 1) * 18, frameBytes.length))
  framePackets.push(Buffer.concat([
    Buffer.from([index, (index + 1) * 18 >= frameBytes.length ? 1 : 0]),
    chunk,
  ]).toString('hex'))
}

const fixture = {
  key,
  nonce,
  aad,
  plaintext,
  envelope,
  frameText,
  framePackets,
}

const here = dirname(fileURLToPath(import.meta.url))
const target = join(here, '../../ios-native/Packages/DeviceProtocol/Tests/DeviceProtocolTests/Fixtures/aes-gcm-v1.json')
mkdirSync(dirname(target), { recursive: true })
writeFileSync(target, `${JSON.stringify(fixture, null, 2)}\n`)
console.log(`Wrote ${target}`)
