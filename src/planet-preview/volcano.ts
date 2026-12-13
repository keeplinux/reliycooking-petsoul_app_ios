import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { boilingLake, molten } from './lava'
import type { MotionUniforms } from './materials'
import { volcanicMeadow } from './volcanicMeadow'

const tau = 2*Math.PI
const streams = [-1, 0, 1]
const profile = new T.CatmullRomCurve3([
  [.184,.267],[.199,.323],[.23,.354],[.267,.336],[.308,.266],
  [.344,.188],[.42,.112],[.478,.061],[.527,-.028],
].map(([r,y]) => new T.Vector3(r,y,0)))

function basalt(random: () => number) {
  const size = 256
  const data = new Uint8Array(size*size*4)
  for (let i = 0; i < data.length; i+=4) {
    const value = 175+random()*80
    data.fill(value,i,i+3)
    data[i+3] = 255
  }
  // 多孔岩的凹坑和亮边共用一张可平铺的高度纹理。
  for (let i = 0; i < 1150; i++) {
    const cx = Math.floor(random()*size), cy = Math.floor(random()*size)
    const r = 1+random()**3*4
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) {
      const d = Math.hypot(x,y)/r
      if (d > 1) continue
      const offset = ((cy+y+size)%size*size+(cx+x+size)%size)*4
      data.fill(d < .74 ? 60+120*d : 248, offset, offset+3)
    }
  }
  const map = new T.DataTexture(data,size,size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  const material = new T.MeshStandardMaterial({ map, bumpMap: map, bumpScale: .0018, vertexColors: true, roughness: .92 })
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      'totalEmissiveRadiance += vec3(1.,.105,.002) * max(0.,vColor.r - vColor.g*2.1);')
  }
  return material
}

function mountain(root: T.Group, material: T.Material, motion: MotionUniforms) {
  const lava = molten(motion,true)
  // 岩脊、河槽和熔岩带使用同一个曲面，旋转到侧面时也不会露缝。
  function strip(channel?: number) {
    const cols = channel === undefined ? 288 : 10
    const rows = 72
    const points: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = []
    for (let j = 0; j <= rows; j++) {
      const t = channel === undefined ? j/rows : .075+.91*j/rows
      const section = profile.getPoint(t)
      for (let i = 0; i <= cols; i++) {
        const u = i/cols
        const a = channel === undefined ? u*tau : channel*tau/6 + (u-.5)*(.033+.008*Math.sin(t*21+channel*3))/section.x
        const angle = a + .104*Math.sin(t*9+a*2) + .039*Math.cos(17*t-3*a)
        const groove = Math.min(...streams.map(k => Math.abs(Math.sin((a-k*tau/6)/2))*2*section.x))
        const ridge = .5-.5*Math.cos(12*a)
        const folds = .004*Math.sin(21*a+4*t) + .002*Math.cos(53*a-28*t) + .001*Math.cos(113*a+17*t)
        const hot = Math.exp(-groove*37)
        const offset = (.033*ridge + folds - .014*hot) * Math.sin(Math.PI*t)**.44
        const lift = channel === undefined ? 0 : .007+.003*Math.sin(u*Math.PI)
        const r = section.x + (offset+lift)*T.MathUtils.smoothstep(t,.22,.5)
        const y = section.y + (offset+lift)*(1-T.MathUtils.smoothstep(t,.27,.68)) + .006*Math.sin(a*5)
        points.push(Math.sin(angle)*r,y,Math.cos(angle)*r)
        if (channel === undefined) {
          const shade = .55+.48*ridge+folds*30+.12*Math.sin(a*7+t*7)
          const glow = Math.max(hot,1-T.MathUtils.smoothstep(t,.07,.27))
          colors.push(.235*shade+glow*.92,.117*shade+.029*glow,.061*shade)
          uv.push(u*8,t*2.5)
        } else uv.push(u,t)
        const n = j*(cols+1)+i
        if (i && j) indices.push(n-cols-2,n-1,n,n-cols-2,n,n-cols-1)
      }
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(points,3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv,2))
    if (colors.length) g.setAttribute('color', new T.Float32BufferAttribute(colors,3))
    g.setIndex(indices)
    g.computeVertexNormals()
    return g
  }
  const cone = new T.Mesh(strip(),material)
  cone.castShadow = cone.receiveShadow = true
  cone.userData.pickKind = '熔心火山'
  const channels = new T.Mesh(mergeGeometries(streams.map(strip)),lava)
  channels.userData.pickKind = '熔岩流'
  root.add(cone,channels)
}

function stones(root: T.Group, material: T.Material, random: () => number) {
  const pads = [[0,.1,.21],[-.28,-.11,.095],[-.105,-.255,.101],[.105,-.255,.101],[.28,-.11,.095]]
  const rocks = Array.from({ length: 65 }, (_, i) => {
    const paw = i === 0
    const a = i*2.4
    const r = paw ? .704 : .47+.106*random()
    const radius = paw ? .108 : .02+.049*random()
    const g = new T.SphereGeometry(radius,paw ? 88 : 12,paw ? 60 : 9)
    const p = g.attributes.position
    const colors = []
    const value = .72+random()*.56
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j)/radius, y = p.getY(j)/radius, z = p.getZ(j)/radius
      const pit = paw && y > 0 ? Math.max(...pads.map(([cx,cz,s]) => 1-T.MathUtils.smoothstep(Math.hypot(x-cx,z-cz),s*.68,s))) : 0
      const k = 1+.065*Math.sin(x*5+i)*Math.cos(z*6)*Math.sin(y*4)
      p.setXYZ(j,x*k*radius,(y*k-.12*pit)*radius*.84,z*k*radius*.88)
      const shade = value*(1-.78*pit)*(.65+.35*y)
      colors.push(.266*shade,.148*shade,.086*shade)
    }
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.computeVertexNormals()
    if (paw) g.rotateX(.53).translate(.288,-.014,.645)
    else g.translate(r*Math.sin(a),.045-r*r/6+.18*radius,r*Math.cos(a))
    return g
  })
  const mesh = new T.Mesh(mergeGeometries(rocks),material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.userData.pickKind = '火山岩块'
  root.add(mesh)
}

export function createVolcano(planet: T.Group, motion: MotionUniforms) {
  let seed = 3619
  const random = () => {
    seed = (Math.imul(1664525,seed)+1013904223) >>> 0
    return seed / 4294967296
  }
  const root = new T.Group()
  root.position.z = -3
  root.rotation.x = -Math.PI/2
  root.rotateY(Math.PI)
  const rock = basalt(random)
  mountain(root,rock,motion)
  stones(root,rock,random)
  const animate = boilingLake(root,motion)
  const meadow = volcanicMeadow(planet, motion, random)
  planet.add(root,meadow.group)
  const eye = new T.Vector3()
  const stats = { visible: false, blades: meadow.blades, flowers: meadow.flowers }
  return {
    stats,
    update(camera: T.Camera, lowQuality: boolean) {
      planet.worldToLocal(eye.copy(camera.position))
      const side = Math.hypot(eye.x,eye.y)
      stats.visible = root.visible = -eye.z + .65*side > 2.1
      meadow.group.visible = -eye.z > -.65*eye.length()
      if (meadow.group.visible) meadow.detail(lowQuality || eye.length() > 8)
      if (root.visible) animate(motion.time.value)
    },
    dispose() {
      const materials = new Set<T.Material>()
      for (const group of [root,meadow.group]) {
        group.removeFromParent()
        group.traverse(o => {
          if (o instanceof T.Mesh) {
            o.geometry.dispose()
            materials.add(o.material)
            if (o instanceof T.InstancedMesh) o.dispose()
          }
        })
      }
      rock.map?.dispose()
      materials.forEach(m => m.dispose())
    },
  }
}
