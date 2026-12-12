// Run from the repository root. Blender renders the same indexed meshes used by the app.
import { createServer } from 'vite'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const out = '.build/cat-library'
await mkdir(out, { recursive: true })
const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } })
try {
  const { parseStudioMesh, pivots, studioPart } = await server.ssrLoadModule('/src/cat-studio/studioMesh.ts')
  const { bodies, breeds, initialShape } = await server.ssrLoadModule('/src/cat-studio/shape.ts')
  const bytes = await readFile('src/cat-studio/bluewhite-v1.bin')
  const parts = parseStudioMesh(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  const entries = [...bodies.map(body => ({ ...initialShape, body })), ...Object.keys(breeds).map(breed => ({ ...initialShape, breed }))]
  for (const [id, shape] of entries.entries()) {
    const chunks = []
    for (const [slot, pivot] of pivots.entries()) {
      const mesh = studioPart(parts, slot, shape)
      mesh.translate(...pivot)
      const { position, color } = mesh.attributes
      const index = mesh.index
      chunks.push(Buffer.from(new Uint32Array([position.count, index.count]).buffer),
        ...[position, color, index].map(attribute => Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength)))
      mesh.dispose()
    }
    await writeFile(out + '/' + id + '.bin', Buffer.concat(chunks))
  }
  await writeFile(out + '/names.json', JSON.stringify([...bodies, ...Object.keys(breeds)]))
} finally {
  await server.close()
}
execFileSync(process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender',
  ['-b', '--factory-startup', '-t', '6', '--python-exit-code', '1', '-P', 'scripts/render-cat-library.py'], { stdio: 'inherit' })
