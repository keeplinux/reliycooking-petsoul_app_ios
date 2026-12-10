import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const TAU = Math.PI * 2
const UP = new T.Vector3(0, 1, 0)
const species = {
  broadleaf_a: { seed: 32, height: .50, spread: .144, crown: .78, trunk: .027, wood: '#efe2bf', bark: 'tree_bark_birch',
    greens: ['#597430','#8ba944','#a8bf50','#c1ce62'], tiers: [[.50,.64,4],[.66,.83,5],[.81,.63,4],[.92,.30,3]] },
  broadleaf_b: { seed: 61, height: .43, spread: .161, crown: 1, trunk: .038, wood: '#926038', bark: 'tree_bark',
    greens: ['#385e36','#527c40','#92a944','#b5bf4d'], tiers: [[.52,.67,5],[.67,.86,6],[.83,.63,5],[.92,.30,3]] },
  broadleaf_c: { seed: 93, height: .35, spread: .186, crown: 1.27, trunk: .039, wood: '#775034', bark: 'tree_bark',
    greens: ['#465f31','#64823b','#829c46','#a8b452'], tiers: [[.55,.76,5],[.68,.96,6],[.82,.69,5],[.91,.29,3]] },
}
const resolution = [
  { sides: 12, rings: 7, radial: 12, vertical: 8, buds: 13, leaves: 20, frond: 20, cross: 12 },
  { sides: 7, rings: 4, radial: 8, vertical: 5, buds: 3, leaves: 4, frond: 11, cross: 8 },
  { sides: 5, rings: 2, radial: 6, vertical: 4, buds: 0, leaves: 0, frond: 6, cross: 5 },
]

function randomFrom(seed) {
  return () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296)
}

function tint(geometry, getColor) {
  const count = geometry.attributes.position.count
  const colors = new Uint8Array(count * 3)
  for (let i = 0; i < count; i++) {
    const color = getColor(i)
    colors[i*3] = Math.round(T.MathUtils.clamp(color.r,0,1)*255)
    colors[i*3+1] = Math.round(T.MathUtils.clamp(color.g,0,1)*255)
    colors[i*3+2] = Math.round(T.MathUtils.clamp(color.b,0,1)*255)
  }
  geometry.setAttribute('color',new T.Uint8BufferAttribute(colors,3,true))
  return geometry
}

function mesh(positions, uvs, indices) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function tube(path, startRadius, endRadius, detail, color, banded = false) {
  const curve = new T.CatmullRomCurve3(path.map(p=>new T.Vector3(...p)))
  const {rings,sides} = detail
  const frames = curve.computeFrenetFrames(rings,false)
  const positions=[], uvs=[], indices=[]
  for (let i=0;i<=rings;i++) {
    const fraction=i/rings, center=curve.getPointAt(fraction)
    const base=T.MathUtils.lerp(startRadius,endRadius,fraction**.74)
    for(let j=0;j<=sides;j++) {
      const s=j/sides, angle=TAU*s
      const radius=base*(1+.14*Math.cos(5*angle+fraction*4)+.085*Math.sin(3*angle-fraction*6))
        *(banded ? 1+.075*Math.sin(fraction*TAU*7) : 1)
      center.clone().addScaledVector(frames.normals[i],Math.cos(angle)*radius)
        .addScaledVector(frames.binormals[i],Math.sin(angle)*radius).toArray(positions,positions.length)
      uvs.push(s,fraction)
      if(i<rings && j<sides) {
        const v=i*(sides+1)+j, next=v+sides+1
        indices.push(v,v+1,next,v+1,next+1,next)
      }
    }
  }
  return tint(mesh(positions,uvs,indices),i=>{
    const side=i%(sides+1), rise=Math.floor(i/(sides+1))/rings
    return color.clone().multiplyScalar(.79+.16*rise+.15*Math.cos(side/sides*TAU*3))
  })
}

function tuft(center, radii, detail, base, seed) {
  const g = new T.SphereGeometry(1,detail.radial,detail.vertical)
  const p=g.attributes.position, normals=g.attributes.normal
  const normal=new T.Vector3()
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i)
    const swell=1+.065*Math.sin(7*x+3*z+seed)*Math.cos(6*y-3*z)+.050*Math.cos(8*z-4*y+seed)
    p.setXYZ(i,center.x+x*radii.x*swell,center.y+y*radii.y*swell,center.z+z*radii.z*swell)
    normal.set(x/radii.x,y/radii.y,z/radii.z).normalize()
    normals.setXYZ(i,normal.x,normal.y,normal.z)
  }
  return tint(g,i=>base.clone().multiplyScalar(.76+.33*T.MathUtils.clamp((p.getY(i)-center.y)/radii.y*.5+.5,0,1)))
}

function leaf(origin, direction, length, width, color) {
  const side=new T.Vector3().crossVectors(UP,direction).normalize()
  const p=[], uv=[.5,0, 0,.38, .5,.39, 1,.38, .14,.73, .5,.72, .86,.73, .5,1]
  const shape=[[0,0,0],[-1,.39,0],[0,.39,.15],[1,.39,0],[-.60,.73,-.08],[0,.73,.05],[.60,.73,-.08],[0,1,-.18]]
  for (const [x,y,ridge] of shape) origin.clone().addScaledVector(direction,length*y)
    .addScaledVector(side,x*width).addScaledVector(UP,ridge*length).toArray(p,p.length)
  return tint(mesh(p,uv,[0,2,1,0,3,2,1,2,4,2,5,4,2,3,6,2,6,5,4,5,7,5,6,7]),
    i=>color.clone().multiplyScalar(i===2 || i===5 ? 1.12 : .90+.10*uv[i*2+1]))
}

function broadleaf(spec, detail) {
  const wood=[], leaves=[]
  const bark=new T.Color(spec.wood), shades=spec.greens.map(c=>new T.Color(c))
  const {height,spread,trunk,tiers,crown}=spec
  const trunkTop = height * (spec.bark==='tree_bark_birch' ? .93 : .83)
  wood.push(tube([[0,-.007,0],[-.005,height*.16,.002],[.005,height*.48,-.006],[-.013,trunkTop,.009]],trunk,.006,detail,bark))
  for(let i=0;i<5;i++) {
    const a=(i+.12)*TAU/5
    const root=new T.Vector3(Math.cos(a),0,Math.sin(a)).multiplyScalar(trunk*(1.88+.30*Math.sin(i*2)))
    wood.push(tube([[0,.036,0],[root.x*.42,.018,root.z*.42],[root.x,-.005,root.z]],trunk*.61,.002,detail,bark))
  }
  tiers.forEach(([rise,reach,count],tier)=>{
    for(let i=0;i<count;i++) {
      const random=randomFrom(spec.seed+tier*731+i*67)
      const angle=TAU*(i+(tier%2)*.47)/count + (random()-.5)*.35
      const radius=spread*reach*(.77+random()*.16)
      const center=new T.Vector3(Math.cos(angle)*radius,height*(rise+(random()-.5)*.07),Math.sin(angle)*radius)
      const budRadius=spread*((spec.bark==='tree_bark_birch'?.395:.34)+(random()-.5)*.12)*(tier===3?.82:1)
      const dims=new T.Vector3(budRadius*crown,budRadius*(spec.crown>1.1?.63:.82),budRadius)
      const color=shades[(i+2*tier+Math.floor(random()*3))%shades.length]
      const start=center.clone().multiplyScalar(.18)
      start.y=height*(rise-.25)
      const mid=center.clone().multiplyScalar(.60)
      mid.y=center.y-height*.11
      wood.push(tube([[.004,Math.max(height*.27,start.y-.022),-.004],mid.toArray(),center.toArray()],
        trunk*(.34-.044*tier),.002,detail,bark))
      leaves.push(tuft(center,dims,detail,color,i+3*tier))
      const smallTuft = { radial: detail.radial >= 12 ? 7 : 5, vertical: detail.radial >= 12 ? 5 : 3 }
      for(let n=0;n<detail.buds;n++) {
        const phase=n*2.39996+angle
        const depth=.12+.77*((n*.618)%1)
        const ring=Math.sqrt(1-depth**2)
        const sprig=center.clone().add(new T.Vector3(Math.cos(phase)*dims.x*.84*ring,dims.y*depth,Math.sin(phase)*dims.z*.84*ring))
        const size=.30+.18*Math.sin(n*2.5+angle)**2
        const shade=color.clone().lerp(shades[(i+n+2)%4],.19)
        leaves.push(tuft(sprig,dims.clone().multiplyScalar(size),smallTuft,shade,n+angle))
      }
      for(let n=0;n<(spec.crown===1 ? 0 : detail.leaves);n++) {
        const phase=n*2.39996 + angle + random()*.24
        const riseLeaf=.04+.93*random(), ring=Math.sqrt(1-riseLeaf**2)
        const direction=new T.Vector3(Math.cos(phase),.19+random()*.34,Math.sin(phase)).normalize()
        const origin=center.clone().add(new T.Vector3(Math.cos(phase)*dims.x*.87*ring,(riseLeaf-.08)*dims.y,Math.sin(phase)*dims.z*.87*ring))
        const size=budRadius*(.21+random()*.31)
        leaves.push(leaf(origin,direction,size,size*.34,color.clone().lerp(shades[3],random()*.26)))
      }
    }
  })
  return { wood, leaves, bark:spec.bark, foliage:spec.crown===1?'foliage_tree_oak':spec.bark==='tree_bark_birch'?'foliage_tree_birch':'foliage_tree_camphor' }
}

function palm(detail) {
  const bark=new T.Color('#b27848'), olive=new T.Color('#4e792e'), sun=new T.Color('#a6ac48')
  const top=new T.Vector3(.081,.320,-.005), wood=[], leaves=[]
  wood.push(tube([[0,-.011,0],[-.011,.072,.001],[.014,.181,-.002],top.toArray()],.029,.017,{...detail,rings:detail.rings*3},bark,true))
  for(let i=0;i<4;i++) {
    const a=(i+.15)*TAU/4
    wood.push(tube([[0,.024,0],[Math.cos(a)*.023,.010,Math.sin(a)*.023],[Math.cos(a)*.041,-.006,Math.sin(a)*.041]],
      .015,.0012,detail,bark))
  }
  for(let i=0;i<8;i++) {
    const phase=TAU*(i+.12)/8
    const side=new T.Vector3(-Math.sin(phase),0,Math.cos(phase))
    const along=new T.Vector3(Math.cos(phase),0,Math.sin(phase))
    const length=.138+.018*Math.sin(i*4), width=.035+.006*Math.cos(i*2)
    const pos=[],uv=[],idx=[]
    for(let step=0;step<=detail.frond;step++) {
      const t=step/detail.frond
      const fringe=Math.max(.018,Math.sin(Math.PI*(.025+.972*t))**.47)
      const ridge=top.clone().addScaledVector(along,length*t)
      ridge.y+=.063*Math.sin(t*Math.PI*.90)-.071*t**2
      for(let column=0;column<=detail.cross;column++) {
        const angle=column/detail.cross*TAU, x=Math.cos(angle)
        const corner=ridge.clone().addScaledVector(side,x*width*fringe)
        corner.y+=(Math.sin(angle)*.014-Math.abs(x)**1.4*.014)*fringe
        corner.y+=.0015*Math.sin(t*34+x*7)*x*x
        corner.toArray(pos,pos.length); uv.push(x*.5+.5,t)
        if(step<detail.frond && column<detail.cross) {
          const j=step*(detail.cross+1)+column,k=j+detail.cross+1
          idx.push(j,k,j+1,j+1,k,k+1)
        }
      }
    }
    leaves.push(tint(mesh(pos,uv,idx),i=>olive.clone().lerp(sun,.20+.45*uv[i*2+1]+.17*Math.sin(phase)).multiplyScalar(.85+.18*Math.sin(uv[i*2]*Math.PI))))
  }
  return { wood, leaves, bark:'tree_bark_palm', foliage:'foliage_tree_palm' }
}

export async function publishDetailedTree(output,asset,lod) {
  const detail=resolution[lod]
  const {wood,leaves,bark,foliage}=species[asset] ? broadleaf(species[asset],detail) : palm(detail)
  const name=asset+(lod?'_lod'+lod:'')
  const root=new T.Group()
  for(const [parts,materialName,partName] of [[wood,bark,'trunk_and_branches'],[leaves,foliage,'canopy']]) {
    const material=new T.MeshStandardMaterial({name:materialName,vertexColors:true,side:partName==='canopy'?T.DoubleSide:T.FrontSide})
    const part=new T.Mesh(mergeGeometries(parts),material)
    part.name=partName
    root.add(part)
  }
  const bytes=Buffer.from(await new GLTFExporter().parseAsync(root,{binary:true}))
  const sha256=createHash('sha256').update(bytes).digest('hex')
  const url=name+'-'+sha256.slice(0,10)+'.glb'
  await writeFile(output+url,bytes)
  const height=new T.Box3().setFromObject(root).getSize(new T.Vector3()).y
  return {id:name,lod,height,placement:null,url,sha256,bytes:bytes.length,
    triangles:root.children.reduce((sum,m)=>sum+m.geometry.index.count/3,0),meshes:root.children.length}
}
