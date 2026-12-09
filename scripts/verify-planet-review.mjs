import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const views = ['opening', 'close', 'river', 'bank', 'mouth', 'fish']
const [captureDirectory, comparisonDirectory] = process.argv.slice(2)
if (!captureDirectory) {
  console.error('Usage: node scripts/verify-planet-review.mjs <capture-directory> [comparison-directory]')
  process.exit(2)
}

const readJSON = async path => JSON.parse(await readFile(path, 'utf8'))

async function verify(directory) {
  const complete = await readJSON(join(directory, 'complete.json'))
  const captures = complete.captures
  assert.ok(captures?.length >= 3 && captures.length <= views.length, 'Capture bundle is incomplete')
  assert.deepEqual(captures, views.slice(0, captures.length), 'Unexpected camera presets')
  const records = []
  for (const view of captures) {
    const metadata = await readJSON(join(directory, view + '.json'))
    const png = await readFile(join(directory, view + '.png'))
    assert.equal(metadata.capture, view, 'Wrong camera preset')
    assert.match(metadata.device, /^iPhone\d+,\d+$/, 'Capture is not from a physical iPhone')
    assert.ok(metadata.timestamp && metadata.scene && metadata.entry?.length && metadata.version && metadata.build, 'Missing identity metadata')
    assert.ok(metadata.drawCalls > 0 && metadata.triangles >= 1000, 'Scene did not render')
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'Invalid PNG signature')
    assert.equal(png.subarray(12, 16).toString(), 'IHDR', 'Invalid PNG header')
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
    assert.equal(width, metadata.image.width, 'Image width does not match capture metadata')
    assert.equal(height, metadata.image.height, 'Image height does not match capture metadata')
    assert.ok(width > 0 && height > width && metadata.image.sampleColors >= 24, 'Screenshot lacks portrait scene detail')
    const canvas = metadata.canvas
    assert.ok(canvas.width > 0 && canvas.height > 0 && canvas.cssWidth > 0 && canvas.cssHeight > 0)
    assert.ok(Math.abs(canvas.pixelRatio - canvas.width / canvas.cssWidth) < .01, 'Incoherent render pixel ratio')
    assert.ok(canvas.pixelRatio <= canvas.devicePixelRatio + .02, 'Unexpected render pixel ratio')
    assert.ok(metadata.rootRotation?.length === 4 && metadata.rootRotation.every(Number.isFinite), 'Invalid camera rotation')
    const hash = createHash('sha256').update(png).digest('hex')
    records.push({ metadata, hash })
    console.log(`${view}: ${metadata.device} iOS ${metadata.iOS}, ${width}×${height}, canvas ${canvas.width}×${canvas.height} at ${canvas.pixelRatio.toFixed(2)}×, ${metadata.triangles.toLocaleString()} triangles, ${hash.slice(0, 12)}`)
  }
  const first = records[0].metadata
  for (const { metadata } of records.slice(1)) {
    for (const field of ['device', 'iOS', 'version', 'build', 'scene', 'look', 'entry']) {
      assert.deepEqual(metadata[field], first[field], `Mixed capture bundle: ${field}`)
    }
  }
  assert.equal(new Set(records.map(record => record.hash)).size, captures.length, 'Multiple views contain the same screenshot')
  return records
}

const first = await verify(captureDirectory)
if (comparisonDirectory) {
  const second = await verify(comparisonDirectory)
  first.forEach(({ metadata }, index) => {
    const current = second[index]?.metadata
    if (!current && ['bank', 'mouth', 'fish'].includes(metadata.capture)) return
    assert.ok(current, 'Missing comparison view')
    assert.equal(current.capture, metadata.capture)
    assert.equal(current.device, metadata.device, 'Comparison uses different iPhone models')
    assert.equal(current.image.width, metadata.image.width, 'Comparison image widths differ')
    assert.equal(current.image.height, metadata.image.height, 'Comparison image heights differ')
    assert.ok(Math.abs(Math.abs(current.rootRotation.reduce((dot, axis, i) => dot + axis * metadata.rootRotation[i], 0)) - 1) < .001,
      `Comparison camera rotations differ: ${current.capture}`)
    if (current.position && metadata.position) {
      assert.ok(Math.hypot(...current.position.map((axis, i) => axis - metadata.position[i])) <= 2, `Station framing differs: ${current.capture}`)
    }
  })
}
console.log('Capture integrity verified. Compare surface detail, composition and lighting visually against the reference.')
