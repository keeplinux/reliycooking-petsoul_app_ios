import * as T from 'three'

export function createPebbleSurface() {
  const geometry = new T.IcosahedronGeometry(1, 3)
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

  const material = new T.MeshPhysicalMaterial({ roughness: .36, clearcoat: .36, clearcoatRoughness: .25 })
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
      float wet = 1.0 - smoothstep(-.15, .72 + vPepSeed * .22, vPepPoint.y + .14 * patches);
      vec3 limestone = mix(vec3(.78, .72, .61), vec3(1.23, 1.25, 1.27), smoothstep(-.4, .55, patches));
      diffuseColor.rgb *= limestone * (1.0 - .45 * wet) * (1.0 - .34 * freckles + .115 * pits);
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor = mix(.55, .20, wet) + .12 * freckles;
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      float pebbleRelief = .00011 * (pits - freckles * .72 + patches * .65);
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

export function removeCoarsePebbles(
  geometry: T.BufferGeometry, toPlanet: T.Matrix4, center: T.Vector3, radius: number,
) {
  const position = geometry.attributes.position
  const color = geometry.attributes.color
  const index = geometry.index
  if (!color) return
  const coarseColor = new T.Color('#b1a491')
  const point = new T.Vector3()
  const result = []
  const count = index?.count ?? position.count
  for (let offset = 0; offset < count; offset += 3) {
    const vertex = index?.getX(offset) ?? offset
    const isCoarsePebble = Math.abs(color.getX(vertex) - coarseColor.r) < .011
      && Math.abs(color.getY(vertex) - coarseColor.g) < .011 && Math.abs(color.getZ(vertex) - coarseColor.b) < .011
    if (isCoarsePebble && point.fromBufferAttribute(position, vertex).applyMatrix4(toPlanet).distanceToSquared(center) < radius ** 2) continue
    result.push(vertex, index?.getX(offset + 1) ?? offset + 1, index?.getX(offset + 2) ?? offset + 2)
  }
  if (result.length !== count) geometry.setIndex(result)
}
