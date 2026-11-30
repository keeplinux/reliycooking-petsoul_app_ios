import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

// Publish a Blender export under a content-addressed name in the preview package.
export async function publishModel(output,asset,lod) {
  const name = asset+(lod ? '_lod'+lod : '')
  const bytes = await readFile('素材/星球/技术规划/阶段2交付/export/'+asset.slice(0,-2)+'/'+name+'.glb')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const url = name+'-'+sha256.slice(0,10)+'.glb'
  const json = JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)))
  const triangles = json.meshes.flatMap(m=>m.primitives).reduce((sum,p)=>sum+json.accessors[p.indices].count/3,0)
  await writeFile(output+url,bytes)
  return {id:name,lod,placement:null,url,sha256,bytes:bytes.length,triangles,meshes:json.meshes.length}
}
