import * as T from 'three'
import type { MotionUniforms } from './materials'

const up = new T.Vector3(0,1,0)
const tau = 2*Math.PI

function plant(flower: boolean) {
  const points: number[] = [], colors: number[] = [], indices: number[] = []
  function vertex(x: number, y: number, z: number, c: number, light = 1) {
    points.push(x,y,z)
    const color = new T.Color(c).multiplyScalar(light)
    colors.push(color.r,color.g,color.b)
    return points.length/3-1
  }
  function leaf(angle: number, height: number, width: number, length: number, base: number, petal = false) {
    const s = Math.sin(angle), c = Math.cos(angle)
    function point(r: number, w: number, y: number, tint: number, light = 1) {
      return vertex(r*s+w*c,base+y,r*c-w*s,tint,light)
    }
    if (petal) {
      const a = point(.003,0,0,0xffb769)
      point(.029,-width,height*.38,0xffffff,.84)
      point(.029,0,height*.22,0xffffff)
      point(.029,width,height*.38,0xffffff,.84)
      point(length,-width*.59,height,0xffffff)
      point(length,width*.59,height,0xffffff)
      point(length+.004,0,height*1.04,0xffffff)
      indices.push(a,a+1,a+2,a,a+2,a+3,a+1,a+4,a+2,a+2,a+4,a+6,a+2,a+6,a+5,a+2,a+5,a+3)
    } else {
      const a = point(length*.14,-width*.8,0,0x2a4311)
      point(length*.14,width*.8,0,0x294511)
      point(length*.43,-width,height*.67,0x84a32e)
      point(length*.43,width,height*.67,0x61902a)
      point(length,0,height,0xc3d94c)
      indices.push(a,a+2,a+1,a+1,a+2,a+3,a+2,a+4,a+3)
    }
  }
  if (flower) {
    for (let i = 0; i < 9; i++) leaf(i*tau/9,.012+.005*Math.sin(i*3),.013,.044,.114,true)
    const center = vertex(0,.128,0,0xffde51)
    for (let i = 0; i < 10; i++) {
      const a = i*tau/10
      const n = vertex(.014*Math.sin(a),.115,.014*Math.cos(a),0xef9305)
      indices.push(center,n,center+1+(i+1)%10)
    }
    for (let i = 0; i < 3; i++) {
      const s = Math.sin(i*tau/3)*.0028, c = Math.cos(i*tau/3)*.0028
      const n = vertex(s,0,c,0x385617)
      vertex(s,.116,c,0x99a733)
      const next = i === 2 ? n-4 : n+2
      indices.push(n,n+1,next,next,n+1,next+1)
    }
    for (let i = 0; i < 4; i++) leaf(i*2.4,.036,.014,.043,.016+i*.009)
  } else {
    for (let i = 0; i < 6; i++) leaf(i*2.4,.074+.018*Math.sin(i*7),.005,.029+.019*Math.cos(i*4),0)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

export function volcanicMeadow(planet: T.Group, motion: MotionUniforms, random: () => number) {
  const group = new T.Group()
  const material = new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true })
  material.onBeforeCompile = shader => {
    shader.uniforms.meadowWind = motion.windTime
    shader.vertexShader = 'uniform float meadowWind;\n'+shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 base = instanceMatrix[3].xyz;
      float sway = sin(meadowWind*1.8 + dot(base,vec3(7.,3.,1.)));
      transformed.x += sway*position.y*position.y*.82;
    `)
    // 花瓣变色时保持花蕊和茎叶的原色。
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `
      #include <color_vertex>
      if (position.y > .11 && color.b < .25) vColor.rgb = color;
    `)
  }
  const land = planet.getObjectByName('continents')
  if (!(land instanceof T.Mesh)) return { group, blades: 0, flowers: 0, detail() {} }
  const { index, attributes } = land.geometry
  const pos = attributes.position
  const patches = new Map<number, { kind: number; sites: T.Matrix4[]; tints: T.Color[] }>()
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), p = new T.Vector3()
  const cross = new T.Vector3(), transform = new T.Object3D()
  const palette = [0xff7897,0xffc342,0xffefce,0xfffcf1,0xff94bc,0xffe577]
  const vertex = (v: T.Vector3, i: number) => v.fromBufferAttribute(pos,index ? index.getX(i) : i)
  for (let i = 0; i < (index?.count ?? pos.count); i+=3) {
    vertex(a,i)
    if (a.z > -1.35 || a.length() < 3.023) continue
    vertex(b,i+1)
    vertex(c,i+2)
    if (b.length() < 3.023 || c.length() < 3.023) continue
    const area = cross.crossVectors(b.sub(a),c.sub(a)).length()*.5
    const near = 1-T.MathUtils.smoothstep(Math.hypot(a.x,a.y),.9,1.53)
    for (let kind = 0; kind < 2; kind++) {
      const count = Math.floor(area*(kind ? 37+113*near : 440+3100*near)+random())
      for (let j = 0; j < count; j++) {
        let u = random(), v = random()
        if (u+v > 1) { u = 1-u; v = 1-v }
        p.copy(a).addScaledVector(b,u).addScaledVector(c,v)
        if (Math.hypot(p.x,p.y) < .534 || Math.hypot(p.x+.288,p.y+.645) < (kind ? .178 : .105)) continue
        const drift = Math.sin(13*p.x+5*p.y)+Math.cos(17*p.y-4*p.x)
        if (kind && drift < -.46 && random() < .86) continue
        transform.position.copy(p).multiplyScalar(.999)
        transform.quaternion.setFromUnitVectors(up,p.normalize())
        transform.rotateY(random()*tau)
        if (kind) transform.rotateX(random()*.49)
        transform.scale.setScalar((.72+random()*.54)*(.79+.21*near))
        transform.updateMatrix()
        const key = Math.floor(a.x/.85)*32+Math.floor(a.y/.85)*2+kind
        let patch = patches.get(key)
        if (!patch) {
          patch = { kind, sites: [], tints: [] }
          patches.set(key,patch)
        }
        patch.sites.push(transform.matrix.clone())
        const tint = kind ? palette[Math.floor(random()*palette.length)] : 0xd5edb2
        patch.tints.push(new T.Color(tint).multiplyScalar(.96+drift*.14+random()*.4))
      }
    }
  }
  const plants = [plant(false),plant(true)]
  const totals = [0,0]
  const batches = Array.from(patches.values(), ({ kind, sites: list, tints }) => {
    totals[kind] += list.length
    const mesh = new T.InstancedMesh(plants[kind],material,list.length)
    // 低画质保留均匀分布的子集，不能按地形三角形顺序截断。
    for (let i = 0; i < list.length; i++) {
      const j = i+Math.floor(random()*(list.length-i))
      mesh.setMatrixAt(i,list[j])
      mesh.setColorAt(i,tints[j])
      list[j] = list[i]
      tints[j] = tints[i]
    }
    mesh.computeBoundingSphere()
    if (mesh.boundingSphere) mesh.boundingSphere.radius += .025
    mesh.receiveShadow = true
    mesh.raycast = () => {}
    group.add(mesh)
    return mesh
  })
  return {
    group, blades: totals[0]*6, flowers: totals[1],
    detail(low: boolean) {
      for (const mesh of batches) mesh.count = Math.floor(mesh.instanceMatrix.count*(low ? .38 : 1))
    },
  }
}
