import { expect, test } from '@playwright/test'
import { Box3, Group, Matrix4, Mesh, Quaternion, Triangle, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { PreviewManifest } from '../../src/planet-preview/types'
import { pawSurface } from '../../src/planet-preview/pawSurface'
import { createRoamingCats, roamingGraph } from '../../src/planet-preview/roamingCats'

test('两档南北冰盖、冰脊及浮冰都避开巡游、脚本动作和新增伙伴', async ({ request }) => {
  const manifest: PreviewManifest = await (await request.get('/planet-preview/world.json')).json()
  const config = manifest.roamingCats!
  const station = new Vector3().fromArray(manifest.waterStation!.position)
  const route = manifest.waterStationCat!.steps.flatMap(step => step.points)
  const paths = [...manifest.catActivities!, manifest.waterStationCat!]
    .flatMap(track => [...track.steps, ...(track.returnSteps ?? [])].map(step => step.points))
  paths.push(...config.edges.map(edge => edge.points))
  const samples: Vector3[] = []
  const next = new Vector3()
  for (const path of paths) {
    for (const [i,p] of path.entries()) {
      const position = new Vector3().fromArray(p)
      samples.push(position)
      if (i) samples.push(position.clone().lerp(next.fromArray(path[i-1]), .5))
    }
  }

  // Verify the exported triangles in 3D independently of the generator's
  // projected footprints. Include the actual rounded turns and play poses.
  const planet = new Group()
  for (const spec of manifest.models.filter(s => s.role === 'water' || s.role === 'ground')) {
    const bytes = await (await request.get('/planet-preview/' + spec.url)).body()
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
    if (spec.placement) {
      scene.position.fromArray(spec.placement.position)
      scene.quaternion.fromArray(spec.placement.quaternion)
      scene.scale.setScalar(spec.placement.scale)
    }
    scene.traverse(mesh => {
      if (mesh instanceof Mesh && ['creek_flow', 'estuary_flow'].includes(mesh.material.name)) mesh.userData.pickKind = 'water'
    })
    planet.add(scene)
  }
  const surface = pawSurface(planet)
  const shore = (point: Vector3) => {
    const hit = new Vector3()
    return surface(point, true, .181, hit) ? hit : undefined
  }
  // Bank approaches leave the graph. Check every reachable bank, even when
  // the random play schedule doesn't pick that node during this run.
  const banks = roamingGraph(config).flatMap(links => {
    const start = new Vector3().fromArray(links[0].points[0])
    const end = shore(start)
    return end ? [start, start.clone().lerp(end, .5), end] : []
  })
  expect(banks.length).toBeGreaterThan(0)
  samples.push(...banks)
  const moving: Vector3[] = []
  for (const starts of config.starts) {
    let seed = 253
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const group = createRoamingCats(new Group(), { ...config, starts: [starts] }, random)
    group.setWaterProbe(shore)
    group.update(0)
    const unit = new Group()
    group.setResidents([new Group(), new Group()], [unit], route, station)
    samples.push(unit.position.clone())
    for (let frame = 0; frame < 900; frame++) {
      group.update(frame / 10)
      for (const cat of group.cats) moving.push(cat.root.position.clone())
    }
  }
  const ice = manifest.models.filter(spec => spec.role === 'polar')
  for (const pole of ['north', 'south']) {
    expect(ice.filter(spec => spec.id.startsWith(pole + '_cap')).map(spec => spec.lod)).toEqual([0, 1])
  }
  const closest = new Vector3()
  for (const spec of ice) {
    const bytes = await (await request.get('/planet-preview/' + spec.url)).body()
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
    scene.updateMatrixWorld(true)
    for (const site of spec.instances!) {
      const placement = new Matrix4().compose(new Vector3().fromArray(site.position),
        new Quaternion().fromArray(site.quaternion), new Vector3().setScalar(site.scale))
      scene.traverse(mesh => {
        if (!(mesh instanceof Mesh)) return
        const matrix = placement.clone().multiply(mesh.matrixWorld)
        const positions = mesh.geometry.attributes.position
        const points = Array.from({ length: positions.count }, (_, i) =>
          new Vector3().fromBufferAttribute(positions,i).applyMatrix4(matrix))
        const box = new Box3().setFromPoints(points)
        const indices = mesh.geometry.index!.array
        const tri = new Triangle()
        for (const [probes, clearance] of [[samples, .27], [moving, .20]] as const) {
          const nearby = probes.filter(point => box.distanceToPoint(point) < clearance)
          if (!nearby.length) continue
          let min = Infinity
          for (let i = 0; i < indices.length; i += 3) {
            tri.set(points[indices[i]], points[indices[i+1]], points[indices[i+2]])
            for (const point of nearby) min = Math.min(min, tri.closestPointToPoint(point, closest).distanceToSquared(point))
          }
          expect(Math.sqrt(min), site.id + ' ' + spec.id).toBeGreaterThan(clearance)
        }
      })
    }
  }
})
