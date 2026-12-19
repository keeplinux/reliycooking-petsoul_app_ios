// 只签本工程指定的可升级应用镜像，私钥从仓库外加载。
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../', import.meta.url))
const build = Number(process.argv[2])
const board = process.argv[3] || 'water-s3-16-v1'
assert(['water-s3-16-v1', 'water-atk-s3-16-v1'].includes(board), '板型无效')
assert(Number.isInteger(build) && build > 0 && build <= 2147483647, '构建号无效')
const base = resolve(root, board === 'water-atk-s3-16-v1' ? '.build/water-atk' : '.build/water-ota', String(build))
const image = readFileSync(resolve(base, 'application.bin'))
const marker = Buffer.from('WATER-S3-OTA-V1:' + String(build).padStart(10, '0') + '!')
assert(image[0] === 0xe9 && image.length <= 5242880 && image.includes(marker), '应用镜像或构建号无效')
const file = process.env.WATER_SIGNING_KEY || resolve(homedir(), '.config/petsoul-ota/lab-p256.pem')
assert(!(statSync(file).mode & 0o077), '请限制私钥读取权限')
const key = createPrivateKey(readFileSync(file))
const pub = createPublicKey(key)
const expected = readFileSync(resolve(root, 'firmware/esp32_s3/ota-public.hex'), 'utf8').trim()
assert(pub.asymmetricKeyDetails.namedCurve === 'prime256v1' &&
  pub.export({ format: 'der', type: 'spki' }).subarray(-65).toString('hex') === expected, '签名密钥不匹配')
const size = image.length
const sha256 = createHash('sha256').update(image).digest('hex')
const message = Buffer.from(['WATER-OTA-1', board, build, size, sha256, ''].join('\n'))
const der = sign('sha256', message, key)
assert(verify('sha256', message, pub, der))
const header = { v: 1, board, build, size, sha256, signature: der.toString('hex') }
const output = resolve(base, 'Water-' + build + '.waterota')
writeFileSync(output, Buffer.concat([Buffer.from(JSON.stringify(header) + '\n'), image]), { flag: 'wx', mode: 0o600 })
console.log('已签名并验签', output)
