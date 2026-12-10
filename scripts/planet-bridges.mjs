import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

const TAU = Math.PI * 2
const designs = {
  north: { count: 7, rise: .038, width: .174, post: .012, wood: '#bd8244', beam: '#9a622e', material: 'bridge_oak' },
  south: { count: 11, rise: .020, width: .151, post: .0095, wood: '#906343', beam: '#704a31', material: 'bridge_walnut' },
}
const halfLength = .098
const footfall = .092

function colored(geometry, color) {
  const data = new Float32Array(geometry.attributes.position.count * 3)
  const tint = new T.Color(color)
  for (let i = 0; i < data.length; i += 3) tint.toArray(data, i)
  geometry.setAttribute('color',new T.BufferAttribute(data,3))
  return geometry
}

function box(width,height,depth,radius) {
  return mergeVertices(new RoundedBoxGeometry(width,height,depth,2,radius))
}

function sisalCurve(pointAt,segments,radius) {
  const curve = new T.CatmullRomCurve3(Array.from({length:segments+1},(_,i)=>pointAt(i/segments)))
  const rope = new T.TubeGeometry(curve,segments,radius,7,false)
  const uv=rope.attributes.uv
  const twists=curve.getLength()/.013
  for(let i=0;i<uv.count;i++) uv.setX(i,uv.getX(i)*twists)
  return rope
}

function stringer(x, curve, width, depth) {
  const positions=[], uvs=[], indices=[]
  const segments=28, sides=8
  for(let i=0;i<=segments;i++) {
    const t=i/segments, z=(2*t-1)*halfLength
    for(let side=0;side<=sides;side++) {
      const angle=side/sides*TAU
      positions.push(x+Math.cos(angle)*width,curve(z)-.010+Math.sin(angle)*depth,z)
      uvs.push(t,side/sides)
      if(i<segments && side<sides) {
        const a=i*(sides+1)+side,b=a+sides+1
        indices.push(a,a+1,b,a+1,b+1,b)
      }
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

export function buildBridge(kind) {
  const design=designs[kind]
  const bridge=new T.Group()
  const walkable=new T.Group(), beams=[], ropes=[]
  const woodMaterial=new T.MeshStandardMaterial({name:design.material,vertexColors:true})
  const ropeMaterial=new T.MeshStandardMaterial({name:'bridge_sisal',vertexColors:true})
  const curve=z=>.0185+design.rise*(1-(z/halfLength)**2)
  const thickness=.0105, step=2*halfLength/design.count
  for(let i=0;i<design.count;i++) {
    const z=-halfLength+(i+.5)*step
    const flare=kind==='south'?.012*(Math.abs(z)/halfLength)**3:0
    const angle=Math.atan(-2*design.rise*z/(halfLength*halfLength))
    const board=box(design.width+flare,thickness,step-.0011,.0027)
    board.rotateX(-angle).translate(0,curve(z)-.5*thickness/Math.cos(angle),z)
    const color=new T.Color(design.wood).multiplyScalar(.91+.16*((i*17%7)/6))
    const part=new T.Mesh(colored(board,color),woodMaterial)
    walkable.add(part)
  }
  const postZ=.0815, postX=design.width*.445
  const helicalRadius=design.post*.94
  const ropeRadius=kind==='north'?.0029:.0025
  const wrapBase=.009, wrapTop=kind==='north'?.085:.077
  const turns=kind==='north'?14:15
  const ropeColor=kind==='north'?'#d2b386':'#d0b68e'
  for(const side of [-1,1]) {
    const beamX=side*design.width*.445
    beams.push(colored(stringer(beamX,curve,.010,.010),design.beam))
    if(kind==='south') {
      beams.push(colored(stringer(beamX,z=>curve(z)-.009,.0085,.0065),design.wood))
    }
    const x=side*postX
    for(const z of [-postZ,postZ]) {
      const core=new T.CylinderGeometry(design.post,design.post*1.11,wrapTop+.025,14,1)
      core.translate(x,(wrapTop-.025)*.5,z)
      beams.push(colored(core,design.beam))
      const cap=new T.SphereGeometry(design.post*1.21,18,8).scale(1,kind==='north'?.41:.26,1)
        .translate(x,wrapTop+.0045,z)
      beams.push(colored(cap,design.wood))
      const collar=new T.CylinderGeometry(design.post*1.28,design.post*1.30,.009,16)
        .translate(x,.003,z)
      beams.push(colored(collar,design.wood))
      ropes.push(colored(sisalCurve(t=>new T.Vector3(
        x+Math.cos(t*TAU*turns)*helicalRadius,
        T.MathUtils.lerp(wrapBase,wrapTop,t),
        z+Math.sin(t*TAU*turns)*helicalRadius,
      ),turns*13,ropeRadius),ropeColor))
    }
    ropes.push(colored(sisalCurve(t=>{
      const z=(2*t-1)*postZ
      const height=wrapTop-.004+(kind==='north'?.004:-.009)*Math.sin(t*Math.PI)
      return new T.Vector3(x+side*.001,height,z)
    },44,ropeRadius*1.13),ropeColor))
  }
  const wood = mergeGeometries([...walkable.children.map(part=>part.geometry),...beams])
  const rope = mergeGeometries(ropes)
  bridge.add(new T.Mesh(wood,woodMaterial),new T.Mesh(rope,ropeMaterial))
  bridge.children[0].name=`${kind}-bridge-wood`
  bridge.children[1].name=`${kind}-bridge-rope`
  walkable.updateMatrixWorld(true)
  const ray=new T.Raycaster()
  function deckHeight(z) {
    for(const shift of [0,-.0009,.0009]) {
      ray.set(new T.Vector3(0,.22,z+shift),new T.Vector3(0,-1,0))
      const hit=ray.intersectObject(walkable,true)[0]
      if(hit) return hit.point.y
    }
    throw Error(`桥面落脚点缺失：${kind} z=${z}`)
  }
  return { bridge, deckHeight, footfall, width:design.width, id:`bridge-${kind}` }
}
