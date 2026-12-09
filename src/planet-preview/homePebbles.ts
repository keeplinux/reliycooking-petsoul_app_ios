import * as T from 'three'

type RiverSurface = { geometry: T.BufferGeometry; toPlanet: T.Matrix4 }
type StoneSite = { point: T.Vector3; radius: number; channel: number; fringe: boolean }


function createPebbleSurface(submerged: boolean) {
  const geometry = new T.IcosahedronGeometry(1, submerged ? 2 : 3)
  const positions = geometry.attributes.position
  const normals = geometry.attributes.normal
  const point = new T.Vector3(), normal = new T.Vector3()
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i)
    const uneven = 1 + .079 * Math.sin(3.9 * point.x + 2.6 * point.y) * Math.cos(4.3 * point.z - point.y)
      + .035 * Math.sin(7 * point.y + 2.1 * point.x + 3.1 * point.z)
    point.multiplyScalar(uneven)
    positions.setXYZ(i, point.x, point.y, point.z)
    normal.copy(point).normalize()
    normals.setXYZ(i, normal.x, normal.y, normal.z)
  }

  const material = new T.MeshPhysicalMaterial({
    roughness: submerged ? .61 : .39,
    clearcoat: submerged ? .14 : .52,
    clearcoatRoughness: .25,
  })
  material.customProgramCacheKey = () => submerged ? 'home-submerged-stone' : 'home-bank-pebble'
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vPepPoint; varying float vPepSeed;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vPepPoint = position;
      vPepSeed = fract(sin(dot(instanceMatrix[3].xyz, vec3(147.7, 61.9, 27.1))) * 5237.35);
    `)
    shader.fragmentShader = `
      varying vec3 vPepPoint;
      varying float vPepSeed;
      float pebbleNoise(vec3 p) {
        vec3 wave = sin(p + 1.8 * cos(p.zxy * .69));
        return dot(wave, wave.yzx) * .3333 * (1.0 - smoothstep(.65, 4.0, length(fwidth(p))));
      }
    ` + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float pits = pebbleNoise(vPepPoint * 71.0 + vPepSeed * 11.1);
      float patches = pebbleNoise(vPepPoint.zyx * 12.5 + vPepSeed * 9.7);
      float freckles = smoothstep(.24, .65, pebbleNoise(vPepPoint * 43.0) + .28 * patches);
      float wet = ${submerged ? '1.0' : '1.0 - smoothstep(-.32, .62 + vPepSeed * .22, vPepPoint.y + .14 * patches)'};
      float seam = abs(sin(vPepPoint.y * 13.7 + vPepPoint.x * 3.2 + vPepSeed * 6.3 + 1.9 * patches));
      float quartz = (1.0 - smoothstep(.025, .21 + fwidth(seam), seam)) * smoothstep(.45, .86, vPepSeed);
      vec3 limestone = mix(vec3(.82, .78, .69), vec3(1.17, 1.18, 1.20), smoothstep(-.4, .55, patches));
      diffuseColor.rgb *= limestone * (1.0 - ${submerged ? '.17' : '.36'} * wet) * (1.0 - .21 * freckles + .075 * pits + .16 * quartz);
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor = ${submerged ? '.38 + .16 * freckles' : 'mix(.60, .21, wet) + .12 * freckles'};
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      float pebbleRelief = ${submerged ? '.000040' : '.000064'} * (pits - freckles * .58 + patches * .53);
      vec3 pebbleDx = dFdx(-vViewPosition);
      vec3 pebbleDy = dFdy(-vViewPosition);
      vec3 pebbleRight = cross(pebbleDy, normal);
      vec3 pebbleUp = cross(normal, pebbleDx);
      float pebbleDet = dot(pebbleDx, pebbleRight);
      vec3 pebbleSlope = dFdx(pebbleRelief) * pebbleRight + dFdy(pebbleRelief) * pebbleUp;
      normal = normalize(normal - sign(pebbleDet) * pebbleSlope / max(abs(pebbleDet), 1e-9));
    `)
  }
  return { geometry, material }
}

export function buildHomeRiverStones(
  planet: T.Group, right: T.Vector3, forward: T.Vector3,
  banks: RiverSurface[], bed: RiverSurface[], crossings: { connections: number[][] }[],
  geometries: Set<T.BufferGeometry>, materials: Set<T.Material>,
) {
  const acrossBridge = crossings.filter(({ connections }) => connections.length === 2)
    .map(({ connections }) => new T.Line3(new T.Vector3().fromArray(connections[0]), new T.Vector3().fromArray(connections[1])))
  const deckPoint = new T.Vector3()
  const blocksLanding = (point: T.Vector3, radius: number) => acrossBridge.some(span =>
    span.closestPointToPoint(point, true, deckPoint).distanceToSquared(point) < (.071 + radius) ** 2)
  const bankPalette = ['#d6c2a0', '#cbbfa3', '#a29d91', '#ae9c78', '#898c7d', '#ded5c4', '#a4a58a'].map(color => new T.Color(color))
  const bedPalette = ['#c5ab81', '#b0956d', '#928e71', '#bfc0a4', '#8c937b', '#c7b48e', '#746f58'].map(color => new T.Color(color))
  const color = new T.Color()
  let seed = 291171
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  const bankSites = collectSites([...banks.map(surface => ({ surface, fringe: false })), ...bed.map(surface => ({ surface, fringe: true }))], false)
  const bedSites = collectSites(bed.map(surface => ({ surface, fringe: false })), true)
  const bankIndex = scatterStones(bankSites, false)
  scatterStones(bedSites, true)

  function collectSites(surfaces: { surface: RiverSurface; fringe: boolean }[], submerged: boolean): StoneSite[] {
    const point = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
    const ab = new T.Vector3(), ac = new T.Vector3()
    const candidates: StoneSite[] = []
    for (const { surface: { geometry, toPlanet }, fringe } of surfaces) {
      const positions = geometry.attributes.position, uv = geometry.attributes.uv, index = geometry.index
      if (!uv) continue
      for (let offset = 0; offset < (index?.count ?? positions.count); offset += 3) {
        const ia = index?.getX(offset) ?? offset
        const ib = index?.getX(offset + 1) ?? offset + 1
        const ic = index?.getX(offset + 2) ?? offset + 2
        a.fromBufferAttribute(positions, ia).applyMatrix4(toPlanet)
        b.fromBufferAttribute(positions, ib).applyMatrix4(toPlanet)
        c.fromBufferAttribute(positions, ic).applyMatrix4(toPlanet)
        const alpha = geometry.attributes.color
        const coverage = alpha?.itemSize === 4 ? (alpha.getW(ia) + alpha.getW(ib) + alpha.getW(ic)) / 3 : 1
        const area = ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() * .5
        const samples = Math.floor(area * coverage ** 2.8 * (submerged ? 5800 : fringe ? 5900 : 11000) + random())
        for (let sample = 0; sample < samples; sample++) {
          const r1 = Math.sqrt(random()), r2 = random()
          const wa = 1 - r1, wb = r1 * (1 - r2), wc = r1 * r2
          const channel = uv.getY(ia) * wa + uv.getY(ib) * wb + uv.getY(ic) * wc
          const waterEdge = Math.min(channel, 1 - channel)
          if (submerged ? waterEdge < .012 : fringe ? waterEdge > .054 : channel < .008 || channel > .96) continue
          point.copy(a).multiplyScalar(wa).addScaledVector(b, wb).addScaledVector(c, wc)
          const along = uv.getX(ia) * wa + uv.getX(ib) * wb + uv.getX(ic) * wc
          const patch = .73 + .27 * Math.sin(along * 18 + channel * 6) * Math.cos(along * 9 - channel * 11)
          const nearWater = Math.abs(2 * channel - 1)
          const waterRow = 1 - T.MathUtils.smoothstep(Math.abs(channel - .14), .10, .25)
          const bankRow = 1 - T.MathUtils.smoothstep(Math.abs(channel - .66), .09, .22)
          const density = submerged ? .64 + .36 * nearWater : fringe ? .89 : Math.max(waterRow, .69 * bankRow, .28)
          if (random() > patch * density) continue
          const radius = submerged
            ? .0034 + random() ** 2.7 * (.0060 + .0082 * nearWater)
            : fringe ? .0070 + random() ** 1.65 * .0145 : .0045 + random() ** 2.15 * (.0195 + .003 * waterRow)
          if (!submerged && blocksLanding(point, radius)) continue
          candidates.push({ point: point.clone(), radius, channel, fringe })
        }
      }
    }
    // Let large stones occupy the banks first, then fill the intervening space with shingle.
    const accepted: StoneSite[] = [], grid = makeStoneGrid()
    candidates.sort((a, b) => b.radius - a.radius).forEach(site => {
      if (!grid.near(site.point, site.radius * (submerged ? .82 : .74), submerged ? 1 : .80)) {
        grid.add(site)
        accepted.push(site)
      }
    })
    return accepted
  }

  function scatterStones(sites: StoneSite[], submerged: boolean) {
    const grid = makeStoneGrid()
    if (!sites.length) return grid
    const { geometry, material } = createPebbleSurface(submerged)
    geometries.add(geometry)
    materials.add(material)
    const up = new T.Vector3(0, 1, 0), normal = new T.Vector3()
    const pose = new T.Object3D()
    const palette = submerged ? bedPalette : bankPalette
    const groups = new Map<string, StoneSite[]>()
    for (const site of sites) {
      const p = site.point
      const key = [p.x, p.y, p.z].map(axis => Math.floor(axis / .48)).join(',')
      const group = groups.get(key)
      if (group) group.push(site)
      else groups.set(key, [site])
    }
    for (const group of groups.values()) {
      const mesh = new T.InstancedMesh(geometry, material, group.length)
      mesh.name = submerged ? 'home-riverbed-stones' : 'home-river-pebbles'
      mesh.receiveShadow = true
      mesh.castShadow = !submerged
      mesh.raycast = () => {}
      group.forEach((site, index) => {
        normal.copy(site.point).normalize()
        const channelDepth = 1 - Math.abs(site.channel * 2 - 1)
        const thickness = submerged
          ? Math.min(site.radius * (.44 + random() * .29), .0027 + .010 * channelDepth)
          : site.radius * ((site.fringe ? .46 : .32) + random() * .17)
        const burial = submerged ? .27 : site.fringe ? .25 : .52
        pose.position.copy(site.point).addScaledVector(normal, -thickness * burial)
        pose.quaternion.setFromUnitVectors(up, normal)
        pose.rotateY(random() * Math.PI * 2)
        pose.scale.set(site.radius, thickness, site.radius * (.63 + random() * .34))
        pose.updateMatrix()
        mesh.setMatrixAt(index, pose.matrix)
        color.copy(palette[Math.floor(random() * palette.length)]).multiplyScalar(.88 + .23 * random())
        mesh.setColorAt(index, color)
        grid.add(site)
      })
      mesh.computeBoundingSphere()
      planet.add(mesh)
    }
    return grid
  }

  function makeStoneGrid() {
    const cell = .068, stride = 512
    const grid = new Map<number, StoneSite[]>()
    const keyAt = (point: T.Vector3) => Math.floor(point.dot(right) / cell) + stride * Math.floor(point.dot(forward) / cell)
    return {
      add(site: StoneSite) {
        const key = keyAt(site.point)
        const row = grid.get(key)
        if (row) row.push(site)
        else grid.set(key, [site])
      },
      near(point: T.Vector3, margin: number, radiusScale = 1) {
        const key = keyAt(point)
        for (let y = -1; y <= 1; y++) {
          for (let x = -1; x <= 1; x++) {
            const row = grid.get(key + x + stride * y)
            if (row?.some(site => site.point.distanceToSquared(point) < (site.radius * radiusScale + margin) ** 2)) return true
          }
        }
        return false
      },
    }
  }

  return { pebbles: bankSites.length, bedStones: bedSites.length, nearPebble: bankIndex.near }
}

export function removeCoarsePebbles(
  geometry: T.BufferGeometry,
) {
  const position = geometry.attributes.position
  const color = geometry.attributes.color
  const index = geometry.index
  if (!color) return
  const coarseColor = new T.Color('#b1a491')
  const result = []
  const count = index?.count ?? position.count
  for (let offset = 0; offset < count; offset += 3) {
    const vertex = index?.getX(offset) ?? offset
    const isCoarsePebble = Math.abs(color.getX(vertex) - coarseColor.r) < .011
      && Math.abs(color.getY(vertex) - coarseColor.g) < .011 && Math.abs(color.getZ(vertex) - coarseColor.b) < .011
    if (isCoarsePebble) continue
    result.push(vertex, index?.getX(offset + 1) ?? offset + 1, index?.getX(offset + 2) ?? offset + 2)
  }
  if (result.length !== count) geometry.setIndex(result)
}
