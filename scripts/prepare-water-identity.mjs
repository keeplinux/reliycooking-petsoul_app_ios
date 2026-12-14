import { execFileSync } from 'node:child_process'
import { chmod, lstat, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const target = 'firmware/esp32_s3/src/device_config.rs'

async function prepare(sn) {
  if (!/^[A-Z0-9-]{4,32}$/.test(sn ?? '')) throw new Error()
  const source = `.build/factory/${sn}/qr-payload.json`
  for (const file of [source, target]) {
    execFileSync('git', ['check-ignore', '-q', '--', file], { cwd: root, stdio: 'ignore' })
  }
  const qr = JSON.parse(await readFile(root + source, 'utf8'))
  if (qr.v !== 1 || qr.sn !== sn || qr.p !== 'smart-water' ||
      typeof qr.key !== 'string' || !/^[a-f0-9]{64}$/i.test(qr.key) || /^0+$/.test(qr.key)) throw new Error()
  const config = [
    '// 仅供该设备本机联调，禁止提交或分享编译产物。',
    `pub const DEVICE_SN: &str = "${sn}";`,
    'pub const DEVICE_PRODUCT: &str = "smart-water";',
    `pub const DEVICE_KEY_HEX: &str = "${qr.key}";`,
    '',
  ].join('\n')
  try {
    await writeFile(root + target, config, { mode: 0o600, flag: 'wx' })
  } catch (error) {
    if (error.code !== 'EEXIST' || !(await lstat(root + target)).isFile() ||
        await readFile(root + target, 'utf8') !== config) throw new Error()
    await chmod(root + target, 0o600)
  }
}

try {
  await prepare(process.argv[2])
  console.log('已确认饮水舱本地身份，与机身码一致。')
} catch {
  console.error('无法准备固件身份。请确认序列号、本地出厂记录和 Git 忽略规则。已有不同的配置不会被覆盖。')
  process.exitCode = 1
}
