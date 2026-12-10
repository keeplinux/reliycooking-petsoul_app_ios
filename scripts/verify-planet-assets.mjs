// 引用检查：world.json、manifest.json 与源码直接加载的星球资产。
// 只做检查与报告，绝不删除任何文件。
import { readdir, readFile, stat } from 'node:fs/promises'
import { argv } from 'node:process'

// 星球资产目录支持通过 --dir 指定（默认 public/planet-preview/，用于临时副本演练）。
const args = argv.slice(2)
const dirIndex = args.indexOf('--dir')
const dir = dirIndex >= 0 ? args[dirIndex + 1] : 'public/planet-preview/'
const root = dir.endsWith('/') ? dir : dir + '/'

// ---------------------------------------------------------------------------
// 1. 收集 JSON 清单里的 url 引用。递归遍历所有字符串字段里 key 为 url 的值。
const jsonFiles = ['world.json', 'manifest.json']
const jsonRefs = new Map() // file -> [来源]
const missingJson = new Map() // 引用缺失的文件 -> 来源
const missingManifests = new Set() // 缺失的清单文件 -> 必须补齐

async function collectJsonRefs(name) {
  const source = root + name
  try {
    const text = await readFile(source, 'utf8')
    const json = JSON.parse(text)
    const found = new Set()
    const walk = (node) => {
      if (Array.isArray(node)) { node.forEach(walk); return }
      if (!node || typeof node !== 'object') return
      for (const [key, value] of Object.entries(node)) {
        if (key === 'url' && typeof value === 'string' && value.includes('.')) found.add(value)
        else walk(value)
      }
    }
    walk(json)
    for (const file of found) {
      jsonRefs.set(file, [...(jsonRefs.get(file) ?? []), name])
      try { await stat(root + file) } catch { missingJson.set(file, [...(missingJson.get(file) ?? []), name]) }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    missingManifests.add(name)
    console.warn(`SKIP ${name}（${root} 下不存在，跳过）`)
  }
}
for (const name of jsonFiles) await collectJsonRefs(name)

// ---------------------------------------------------------------------------
// 2. 源码直接加载的资产。felt-*.png 同时通过 manifest.textures 校验，
//    草坪和草坪岩块贴图由各自的源码模块声明。
const hardcoded = [
  { file: 'felt-color.png', source: 'src/planet-preview/controller.ts:375' },
  { file: 'felt-normal.png', source: 'src/planet-preview/controller.ts:375' },
  { file: 'felt-roughness.png', source: 'src/planet-preview/controller.ts:375' },
  { file: 'home-turf-color-v1.webp', source: 'src/planet-preview/homeTurf.ts:6' },
  { file: 'home-turf-relief-v1.webp', source: 'src/planet-preview/homeTurf.ts:10' },
  { file: 'home-rock-surface-color.png', source: 'src/planet-preview/meadowRockMaterial.ts:5' },
  { file: 'home-rock-review-color.png', source: 'src/planet-preview/meadowRockMaterial.ts:9' },
  { file: 'tree-oak-foliage-color.png', source: 'src/planet-preview/treeFinish.ts:4' },
  { file: 'tree-birch-foliage-color.png', source: 'src/planet-preview/treeFinish.ts:5' },
  { file: 'tree-camphor-foliage-color.png', source: 'src/planet-preview/treeFinish.ts:6' },
  { file: 'tree-palm-foliage-color.png', source: 'src/planet-preview/treeFinish.ts:7' },
  { file: 'bridge-oak-color.png', source: 'src/planet-preview/bridgeFinish.ts:4' },
  { file: 'bridge-walnut-color.png', source: 'src/planet-preview/bridgeFinish.ts:5' },
  { file: 'bridge-sisal-color.png', source: 'src/planet-preview/bridgeFinish.ts:6' },
]
const codeRefs = new Map()
const missingCode = new Map()
for (const { file, source } of hardcoded) {
  codeRefs.set(file, source)
  try { await stat(root + file) } catch { missingCode.set(file, source) }
}

// ---------------------------------------------------------------------------
// 3. 与目录实际文件对比，报告未被任何来源引用的文件。这是检查，不是清理。
const onDisk = new Set(await readdir(root))
const referenced = new Set([...jsonRefs.keys(), ...codeRefs.keys()])
const layoutFiles = new Set(jsonFiles) // world.json/manifest.json 是布局入口，本身在用
const unreferenced = []
const unknown = []
for (const file of [...onDisk].sort()) {
  const info = await stat(root + file)
  if (!info.isFile()) continue
  if (referenced.has(file)) continue
  if (layoutFiles.has(file)) continue
  ;(file.endsWith('.glb') || /\.(png|webp|jpg|ktx2)$/i.test(file) ? unreferenced : unknown).push(file)
}

// ---------------------------------------------------------------------------
// 4. 报告
const printList = (title, entries) => {
  if (!entries.length) { console.log(`${title}：无`); return }
  for (const file of entries) {
    const sources = jsonRefs.get(file) ?? []
    const code = codeRefs.get(file)
    const origin = [sources.join(','), code].filter(Boolean).join(' + ')
    console.log(`${title}：${file}${origin ? '（引用来源：' + origin + '）' : ''}`)
  }
}

console.log(`# 星球资产引用检查（${root}）`)
console.log(`目录文件 ${onDisk.size} 个；JSON 清单引用 ${[...jsonRefs.keys()].length} 个文件，源码直接引用 ${hardcoded.length} 个。`)
printList('在用', [...referenced].sort())
printList('未引用', unreferenced)
printList('未引用（非资产扩展名，请人工确认）', unknown)
printList('引用缺失', [...missingJson.keys(), ...missingCode.keys()])
printList('缺失清单', [...missingManifests])

if (missingManifests.size || missingJson.size || missingCode.size) {
  console.error(`FAIL 引用缺失：清单或源码引用的文件不在目录中`)
  process.exitCode = 1
}
