import * as T from 'three'
import type { MotionUniforms } from './materials'
import { buildHomeRiverStones, removeCoarsePebbles } from './homePebbles'

const up = new T.Vector3(0, 1, 0)
const patchRadius = 1.34
const wetCell = .022
const bladeFan = [
  { angle: -.47, length: .85, x: -.33, z: .19 },
  { angle: -.16, length: 1.08, x: .02, z: -.28 },
  { angle: .26, length: .78, x: .35, z: .16 },
  { angle: .59, length: .95, x: -.19, z: -.39 },
]

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

type Surface = { geometry: T.BufferGeometry; toPlanet: T.Matrix4 }

export function createHomeGround(
  planet: T.Group, center: T.Vector3, motion: MotionUniforms, light: T.Vector3,
  geometries: Set<T.BufferGeometry>, materials: Set<T.Material>,
  crossings: { connections: number[][] }[] = [],
  grassShelters: T.Vector3[] = [],
) {
  const terrain: Surface[] = [], hills: Surface[] = [], water: Surface[] = [], banks: Surface[] = [], bed: Surface[] = []
  planet.updateWorldMatrix(true, true)
  const inverse = planet.matrixWorld.clone().invert()
  planet.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    const surface = { geometry: object.geometry, toPlanet: new T.Matrix4().multiplyMatrices(inverse, object.matrixWorld) }
    if (object.name === 'continents') terrain.push(surface)
    if (object.name === 'grass-hills') hills.push(surface)
    if (object.name === 'creek' || object.name === 'estuary') water.push(surface)
    if (object.name.startsWith('riverbank') && object.geometry.attributes.uv) banks.push(surface)
    if (object.name.startsWith('sandy_bed') && object.geometry.attributes.uv) bed.push(surface)
    if (object.name.startsWith('bank_flowers_and_stones')) {
      removeCoarsePebbles(object.geometry)
    }
  })
  if (!terrain.length) return
  const random = seededRandom(91321)
  const point = new T.Vector3()
  const patchRight = new T.Vector3().crossVectors(up, center).normalize()
  if (patchRight.lengthSq() === 0) patchRight.set(1, 0, 0)
  const patchForward = new T.Vector3().crossVectors(center, patchRight).normalize()
  const shingle = buildHomeRiverStones(planet, patchRight, patchForward, banks, bed, crossings, geometries, materials)
  const waterKey = (p: T.Vector3) => Math.floor(p.x / wetCell) + 512 * Math.floor(p.y / wetCell) + 262144 * Math.floor(p.z / wetCell)
  const wetCells = new Set<number>()
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  const ab = new T.Vector3(), ac = new T.Vector3()
  for (const { geometry, toPlanet } of water) {
    const positions = geometry.attributes.position, index = geometry.index
    for (let offset = 0; offset < (index?.count ?? positions.count); offset += 3) {
      a.fromBufferAttribute(positions, index?.getX(offset) ?? offset).applyMatrix4(toPlanet)
      b.fromBufferAttribute(positions, index?.getX(offset + 1) ?? offset + 1).applyMatrix4(toPlanet)
      c.fromBufferAttribute(positions, index?.getX(offset + 2) ?? offset + 2).applyMatrix4(toPlanet)
      ab.subVectors(b, a); ac.subVectors(c, a)
      const steps = Math.max(1, Math.ceil(Math.max(ab.length(), ac.length(), b.distanceTo(c)) / (.44 * wetCell)))
      for (let row = 0; row <= steps; row++) {
        for (let col = 0; col <= steps - row; col++) {
          point.copy(a).addScaledVector(ab, row / steps).addScaledVector(ac, col / steps)
          wetCells.add(waterKey(point))
        }
      }
    }
  }
  const wetSurface = new T.Vector3()
  const isWet = (p: T.Vector3) => {
    const radius = p.length()
    for (let offset = -.015; offset <= .031; offset += .015) {
      if (wetCells.has(waterKey(wetSurface.copy(p).multiplyScalar(1 + offset / radius)))) return true
    }
    return false
  }
  const bladeGeometry = new T.BufferGeometry()
  const bladePositions: number[] = [], bladeUvs: number[] = [], bladeIndices: number[] = [], bladeDirections: number[] = []
  // Long, curved blades occupy the gaps between roots when viewed from above.
  for (const { angle, length, x: rootX, z: rootZ } of bladeFan) {
    const start = bladePositions.length / 3
    const right = Math.cos(angle), forward = Math.sin(angle)
    const shape = [
      [-.116, 0, 0, 0, 0], [.116, 0, 0, 1, 0],
      [-.115, .34, .46, 0, .55], [.115, .34, .46, 1, .55],
      [0, .45, 1.30, .5, 1],
    ]
    for (const [x, y, z, u, v] of shape) {
      bladePositions.push(rootX + (right * x + forward * z) * length, y * length,
        rootZ + (-forward * x + right * z) * length)
      bladeUvs.push(u, v)
      bladeDirections.push(forward * (.45 + .55 * v), 1 - .80 * v, right * (.45 + .55 * v))
    }
    bladeIndices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2,
      start + 2, start + 3, start + 4)
  }
  bladeGeometry.setAttribute('position', new T.Float32BufferAttribute(bladePositions, 3))
  bladeGeometry.setAttribute('uv', new T.Float32BufferAttribute(bladeUvs, 2))
  bladeGeometry.setAttribute('aBladeDirection', new T.Float32BufferAttribute(bladeDirections, 3))
  bladeGeometry.setIndex(bladeIndices)
  bladeGeometry.computeVertexNormals()
  geometries.add(bladeGeometry)
  const bladeMaterial = new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: .66, alphaHash: true })
  materials.add(bladeMaterial)
  const fade = { value: 1 }
  bladeMaterial.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      uGrassTime: motion.windTime, uGrassReduced: motion.reduced, uGrassFade: fade, uGrassLight: { value: light },
    })
    shader.vertexShader = `
      uniform float uGrassTime;
      uniform float uGrassReduced;
      attribute vec3 aBladeDirection;
      varying vec2 vBladeUv;
      varying vec3 vBladeUp;
      varying vec3 vBladeDirection;
    ` + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vBladeUv = uv;
      vec3 anchor = instanceMatrix[3].xyz;
      vec3 gustAxis = normalize(vec3(.95, .0, .24));
      float gust = sin(dot(anchor, vec3(5.0, 1.8, 3.4)) - uGrassTime * 1.65)
        + .34 * sin(dot(anchor, vec3(11.8, 2.5, -7.0)) - uGrassTime * 2.3);
      float bend = uv.y * uv.y * (1.0 - uGrassReduced) * gust * .19;
      transformed.x += bend * dot(gustAxis, normalize(instanceMatrix[0].xyz));
      transformed.z += bend * dot(gustAxis, normalize(instanceMatrix[2].xyz));
      vBladeUp = normalize(mat3(modelMatrix) * instanceMatrix[1].xyz);
      vBladeDirection = normalize(mat3(modelMatrix * instanceMatrix) * (aBladeDirection + vec3(0.0, 0.0, bend)));
    `)
    shader.fragmentShader = `
      uniform float uGrassFade;
      uniform vec3 uGrassLight;
      varying vec2 vBladeUv;
      varying vec3 vBladeUp;
      varying vec3 vBladeDirection;
    ` + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float bladeTip = smoothstep(.22, .98, vBladeUv.y);
      float strandX = vBladeUv.x * 3.0 + .29 * vBladeUv.y * vBladeUv.y;
      float strand = floor(strandX);
      float strandOffset = abs(fract(strandX) - .5);
      float strandFootprint = max(.012, fwidth(strandX) * .75);
      float strandEdge = mix(.39, .26, bladeTip);
      float strandMask = 1.0 - smoothstep(strandEdge - strandFootprint, strandEdge + strandFootprint, strandOffset);
      float strandTips = mix(.70, 1.025, step(.49, strand) * (1.0 - step(1.51, strand)));
      strandMask *= 1.0 - smoothstep(strandTips - .13, strandTips, vBladeUv.y);
      float bladeRidge = 1.0 - smoothstep(.035, .21, strandOffset);
      diffuseColor.rgb *= mix(vec3(.47, .67, .34), vec3(1.38, 1.29, .62), bladeTip);
      diffuseColor.rgb *= .92 + .22 * bladeRidge;
      diffuseColor.a *= uGrassFade * mix(strandMask, .71, smoothstep(.27, .85, strandFootprint));
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      vec3 groundNormal = normalize(mat3(viewMatrix) * vBladeUp);
      normal *= mix(-1.0, 1.0, step(0.0, dot(normal, groundNormal)));
      normal = normalize(mix(normal, groundNormal, .52));
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      vec3 grassLight = normalize(mat3(viewMatrix) * uGrassLight);
      vec3 grassEye = normalize(vViewPosition);
      vec3 grassHalf = normalize(grassLight + grassEye);
      vec3 tangent = normalize(mat3(viewMatrix) * vBladeDirection);
      float gloss = pow(1.0 - abs(dot(grassHalf, tangent)), 6.0);
      float through = pow(max(0.0, dot(grassEye, -grassLight)), 2.0);
      float lit = clamp(dot(reflectedLight.directDiffuse, vec3(.21, .72, .07)) * 4.1, 0.0, 1.0);
      reflectedLight.directSpecular += vec3(.37, .30, .11)
        * bladeTip * (.35 + .65 * bladeRidge) * (gloss * .56 + through * .18) * lit;
    `)
  }

  const patches = new Map<number, { matrices: number[]; colors: number[]; grassHeight: number }>()
  const pose = new T.Object3D(), normal = new T.Vector3()
  const tone = new T.Color()
  const dark = new T.Color('#33531a'), lightGrass = new T.Color('#919d3c')
  const fieldDirection = patchRight.clone().multiplyScalar(.80).addScaledVector(patchForward, .57).normalize()
  const direction = new T.Vector3(), side = new T.Vector3(), bladeBasis = new T.Matrix4()
  const stationFootprint = new T.Vector3()
  const station = planet.children.find(object => object.userData.pickKind === 'water-station')
  const toStation = station && station.matrixWorld.clone().invert().multiply(planet.matrixWorld)
  const stationBounds = new T.Box3()
  if (station) {
    const inverseStation = station.matrixWorld.clone().invert()
    station.traverse(object => {
      if (!(object instanceof T.Mesh)) return
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      if (object.geometry.boundingBox) {
        stationBounds.union(object.geometry.boundingBox.clone().applyMatrix4(inverseStation.clone().multiply(object.matrixWorld)))
      }
    })
  }
  const halfFootprint = stationBounds.getSize(new T.Vector3()).multiplyScalar(.5)
  const footprintCenter = stationBounds.getCenter(new T.Vector3())
  const inFootprint = () => {
    if (!toStation || halfFootprint.x === 0 || halfFootprint.z === 0) return point.distanceToSquared(center) < .005
    stationFootprint.copy(point).applyMatrix4(toStation).sub(footprintCenter)
    const x = stationFootprint.x / halfFootprint.x, z = stationFootprint.z / halfFootprint.z
    return x ** 4 + z ** 4 < .90
  }
  const slopeNormal = new T.Vector3()
  const bladeUp = new T.Vector3()
  const rootSpacing = .0042
  const rootGridStride = 1024
  let count = 0
  for (const surface of [...terrain, ...hills]) {
    const onHill = hills.includes(surface)
    const roots = new Map<number, { x: number; y: number }>()
    const { geometry, toPlanet } = surface
    const positions = geometry.attributes.position
    const index = geometry.index
    const ocean = geometry.attributes._oceandata
    const color = geometry.attributes.color
    for (let offset = 0; offset < (index?.count ?? positions.count); offset += 3) {
      const ia = index?.getX(offset) ?? offset
      const ib = index?.getX(offset + 1) ?? offset + 1
      const ic = index?.getX(offset + 2) ?? offset + 2
      if (ocean && Math.max(ocean.getY(ia), ocean.getY(ib), ocean.getY(ic)) > .15) continue
      a.fromBufferAttribute(positions, ia).applyMatrix4(toPlanet)
      b.fromBufferAttribute(positions, ib).applyMatrix4(toPlanet)
      c.fromBufferAttribute(positions, ic).applyMatrix4(toPlanet)
      const near = Math.min(a.distanceToSquared(center), b.distanceToSquared(center), c.distanceToSquared(center)) < 2.35
      const dense = onHill || near
      if (!dense && (!color || [ia, ib, ic].some(i => color.getY(i) - color.getX(i) < .055 || color.getY(i) < color.getZ(i) * 1.4))) continue
      slopeNormal.subVectors(b, a).cross(ac.subVectors(c, a))
      const area = slopeNormal.length() * .5
      slopeNormal.normalize()
      const nearbyShelters = onHill ? grassShelters.filter(shelter =>
        Math.min(a.distanceToSquared(shelter), b.distanceToSquared(shelter), c.distanceToSquared(shelter)) < .058
      ) : []
      const samples = Math.floor(area * (nearbyShelters.length ? 18700 : onHill ? 12100 : near ? 15700 : 1800) + random())
      for (let index = 0; index < samples; index++) {
        const u = Math.sqrt(random()), v = random()
        point.copy(a).multiplyScalar(1 - u).addScaledVector(b, u * (1 - v)).addScaledVector(c, u * v)
        const radial = normal.copy(point).normalize()
        const edge = point.distanceTo(center)
        const density = near && !onHill ? Math.max(.13, 1 - T.MathUtils.smoothstep(edge, .93, patchRadius)) : 1
        if (density < random() || inFootprint() || isWet(point) || shingle.nearPebble(point, -.0015)) continue
        const rootX = point.dot(patchRight), rootY = point.dot(patchForward)
        const gridX = Math.floor(rootX / rootSpacing), gridY = Math.floor(rootY / rootSpacing)
        const key = gridX + gridY * rootGridStride
        if (dense && roots.has(key)) continue
        let intersects = false
        for (let y = -1; dense && y <= 1 && !intersects; y++) {
          for (let x = -1; x <= 1 && !intersects; x++) {
            const neighbor = roots.get(key + x + y * rootGridStride)
            if (neighbor && (neighbor.x - rootX) ** 2 + (neighbor.y - rootY) ** 2 < rootSpacing ** 2) intersects = true
          }
        }
        if (intersects) continue
        if (dense) roots.set(key, { x: rootX, y: rootY })
        const length = .010 + random() ** 1.10 * (onHill ? .015 : .012)
        pose.position.copy(point).addScaledVector(radial, -.0007)
        bladeUp.copy(radial)
        if (onHill) bladeUp.addScaledVector(slopeNormal, Math.sign(slopeNormal.dot(radial)) * .32).normalize()
        direction.copy(fieldDirection).addScaledVector(bladeUp, -fieldDirection.dot(bladeUp)).normalize()
        if (direction.lengthSq() < .01) direction.copy(patchRight).projectOnPlane(bladeUp).normalize()
        side.crossVectors(bladeUp, direction)
        pose.quaternion.setFromRotationMatrix(bladeBasis.makeBasis(side, bladeUp, direction))
        pose.rotateY((random() - .5) * 1.5 + Math.sin(point.x * 16 - point.z * 19) * .26)
        let tallGrass = 0
        for (const shelter of nearbyShelters) {
          tallGrass = Math.max(tallGrass, 1 - T.MathUtils.smoothstep(point.distanceTo(shelter), .105, .218))
        }
        pose.scale.set(
          length * (.80 + random() * .36) * (1 + tallGrass * .58),
          length * (1 + tallGrass * 8.5),
          length * (1 + tallGrass * .92),
        )
        pose.updateMatrix()
        tone.copy(dark).lerp(lightGrass, random() * .66 + .12 * Math.sin(point.x * 31 + point.z * 23) + .16)
        const patchKey = Math.floor(point.x / .45) + 64 * Math.floor(point.y / .45) + 4096 * Math.floor(point.z / .45)
        let patch = patches.get(patchKey)
        if (!patch) {
          patch = { matrices: [], colors: [], grassHeight: 0 }
          patches.set(patchKey, patch)
        }
        patch.grassHeight = Math.max(patch.grassHeight, pose.scale.y * .55)
        patch.matrices.push(...pose.matrix.elements)
        patch.colors.push(tone.r, tone.g, tone.b)
        count++
      }
    }
  }
  const batches = Array.from(patches.values(), ({ matrices, colors, grassHeight }) => {
    const count = colors.length / 3
    const blades = new T.InstancedMesh(bladeGeometry, bladeMaterial, count)
    blades.name = 'home-grass-blades'
    blades.raycast = () => {}
    blades.receiveShadow = true
    blades.instanceMatrix.array.set(matrices)
    blades.instanceColor = new T.InstancedBufferAttribute(new Float32Array(colors), 3)
    blades.computeBoundingSphere()
    if (blades.boundingSphere) blades.boundingSphere.radius += .03 + grassHeight * .4
    planet.add(blades)
    return { blades, count, center: blades.boundingSphere!.center }
  })

  const view = new T.Vector3(), inverseRotation = new T.Quaternion()
  const frustum = new T.Frustum(), projScreen = new T.Matrix4(), worldSphere = new T.Sphere()
  // Conservative core radius below the ocean/continent surface so silhouette grass never pops.
  const horizonCoreSq = 2.82 * 2.82
  return {
    update(camera: T.PerspectiveCamera, pixels: number, lowQuality: boolean, densityScale = 1) {
      fade.value = 1
      view.copy(camera.position).applyQuaternion(inverseRotation.copy(planet.quaternion).invert())
      const viewLength = view.length()
      projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      frustum.setFromProjectionMatrix(projScreen)
      for (const { blades, count, center } of batches) {
        const radius = blades.boundingSphere!.radius
        // Cull grass patches strictly behind the planet horizon or outside the camera frustum.
        if (center.dot(view) < horizonCoreSq - radius * viewLength) {
          blades.visible = false
          continue
        }
        worldSphere.copy(blades.boundingSphere!).applyMatrix4(planet.matrixWorld)
        if (!frustum.intersectsSphere(worldSphere)) {
          blades.visible = false
          continue
        }
        const apparent = pixels * .02 / Math.max(.2, view.distanceTo(center))
        const fraction = T.MathUtils.smoothstep(apparent, 1.35, 3.3)
        blades.count = Math.floor(count * fraction * (lowQuality ? .53 : 1) * densityScale)
        blades.visible = blades.count > 0
      }
    },
    blades: count * bladeFan.length,
    pebbles: shingle.pebbles,
    bedStones: shingle.bedStones,
  }
}
