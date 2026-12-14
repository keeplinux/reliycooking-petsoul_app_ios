// 静态核对当前两端的常量及候选布局，不连接设备或读取出厂身份。
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const ble = read('firmware/esp32_s3/src/ble.rs')
const ts = read('src/platform/deviceProtocol.ts')
const swift = read('ios/App/App/WaterLAN.swift')
const rust = read('firmware/esp32_s3/src/lan.rs')
function capture(source, pattern, label) {
  const match = source.match(pattern)
  assert.ok(match, '未找到 ' + label)
  return match[1]
}
for (const name of ['SERVICE', 'INFO', 'CONFIG', 'STATUS', 'CONTROL', 'STATE']) {
  const uuid = capture(ts, new RegExp(`export const ${name} = '([0-9a-f-]{36})'`), name)
  const declaration = new RegExp(`let ${name.toLowerCase()} = [^;]*?uuid128!\\("([0-9a-f-]{36})"\\)`)
  assert.equal(capture(ble, declaration, name), uuid, name + ' UUID 不一致')
}
const port = capture(rust, /const PORT: u16 = (\d+);/, '固件端口')
assert.equal(capture(swift, /port: (\d+), using:/, 'App 端口'), port)
const allowed = capture(swift, /\[([^\]]+)\]\.contains\(name\)/, 'iOS 指令')
const actions = Array.from(allowed.matchAll(/"([a-zA-Z]+)"/g), match => match[1])
assert.ok(actions.includes('status') && actions.includes('light'))
for (const action of actions) assert.ok(ble.includes(`"${action}" =>`), '缺少固件动作 ' + action)
assert.ok(!actions.includes('wifiScan') && rust.includes('Action::WifiScan'))
console.log(`BLE 六个 UUID、局域网端口及 ${actions.length} 项 App 指令匹配`)

function parse(path) {
  const rows = new Map()
  let end = 0x9000
  for (const line of read(path).split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const [name, type, subtype, start, size, flags = '', ...extra] = line.split(',').map(s => s.trim())
    assert.equal(extra.length, 0, name + ' 列数错误')
    const offset = Number(start)
    const bytes = Number(size)
    assert.ok(name && !rows.has(name) && offset >= end && bytes > 0, '重复、重叠或无效的分区 ' + name)
    assert.equal(offset % (type === 'app' ? 65536 : 4096), 0, name + ' 起点未对齐')
    assert.equal(bytes % 4096, 0)
    end = offset + bytes
    assert.ok(end <= 16 * 1024 * 1024, '超过 16 MiB')
    rows.set(name, { type, subtype, offset, bytes, flags })
  }
  return rows
}
const deployed = parse('firmware/esp32_s3/partitions.csv')
const draft = parse('docs/hardware/ota/partitions-16mb.proposed.csv')
for (const name of ['nvs', 'phy_init', 'factory']) {
  assert.ok(deployed.has(name))
  assert.deepEqual(draft.get(name), deployed.get(name), '原分区位置或大小变动 ' + name)
}
assert.deepEqual([...deployed.keys()], ['nvs', 'phy_init', 'factory'])
function checkData(name, subtype, offset, bytes, flags = '') {
  assert.deepEqual(draft.get(name), { type: 'data', subtype, offset, bytes, flags }, name + ' 配置不符')
}
checkData('otadata', 'ota', 0x310000, 0x2000)
checkData('identity', 'nvs', 0x312000, 0x6000)
checkData('nvs_keys', 'nvs_keys', 0x318000, 0x1000, 'encrypted')
for (const slot of ['ota_0', 'ota_1']) {
  assert.equal(draft.get(slot)?.type, 'app')
  assert.equal(draft.get(slot)?.subtype, slot)
  assert.equal(draft.get(slot)?.bytes, 5 * 1024 * 1024)
}
console.log('旧表保留单应用区，实验板两个 5 MiB 升级区对齐且无重叠')

const ota = read('firmware/esp32_s3/src/ota.rs')
const client = read('ios/App/App/WaterOTA.swift')
const signer = read('scripts/sign-water-ota.mjs')
assert.match(read('firmware/esp32_s3/ota-public.hex').trim(), /^04[a-f0-9]{128}$/)
for (const source of [ota, client, signer]) {
  assert.ok(source.includes('water-s3-16-v1') && source.includes('WATER-OTA-1'))
}
for (const source of [ota, client]) {
  assert.ok(source.includes('42832') && source.includes('4096') && source.includes('COMMIT'))
}
assert.equal(draft.get('ota_0').offset, 0x320000)
assert.equal(draft.get('ota_1').offset, 0x820000)
assert.match(read('firmware/esp32_s3/sdkconfig.ota'), /^CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE=y$/m)
console.log('OTA 两端型号、签名域、端口、分块、启动布局与回退配置匹配')
