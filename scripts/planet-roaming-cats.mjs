import { Ray, Vector3 } from 'three'
import { sampledWalk } from './planet-cat-walk.mjs'

const gridSpacing = .16
const sampleSpacing = .018
const catClearance = .119
const clipMargin = .012
// Allow for body and tail, rounded turns, play steps and interpolation.
// The exported surfaces and off-graph bank approaches are checked in tests.
const iceMargin = .28

function collisionGrid(obstacles) {
  const cells = new Map()
  const size = .20
  const cell = value => Math.floor(value / size)
  const key = (x,y,z) => x+','+y+','+z
  for (const {position, radius} of obstacles) {
    const expanded = radius + catClearance + clipMargin
    for (let x=cell(position.x-expanded);x<=cell(position.x+expanded);x++)
      for (let y=cell(position.y-expanded);y<=cell(position.y+expanded);y++)
        for (let z=cell(position.z-expanded);z<=cell(position.z+expanded);z++) {
          const id=key(x,y,z), obstaclesAtCell=cells.get(id)??[]
          obstaclesAtCell.push({position, limit:expanded**2})
          cells.set(id,obstaclesAtCell)
        }
  }
  return point => !(cells.get(key(cell(point.x),cell(point.y),cell(point.z)))??[])
    .some(obstacle=>obstacle.position.distanceToSquared(point)<obstacle.limit)
}

// Bin the rendered mainland triangles by radial direction for exact ground queries.
function surfaceSampler(terrain) {
  const size=.12
  const cells=new Map()
  const cell=v=>Math.floor(v/size)
  const key=(x,y)=>x+','+y
  const vertices=Array.from({length:terrain.attributes.position.count},(_,i)=>new Vector3().fromBufferAttribute(terrain.attributes.position,i))
  const index=terrain.index.array
  for(let i=0;i<index.length;i+=3) {
    const a=vertices[index[i]],b=vertices[index[i+1]],c=vertices[index[i+2]]
    if(Math.max(a.z,b.z,c.z)<=0) continue
    const [u,v,w]=[a,b,c].map(p=>p.clone().setLength(3))
    for(let x=cell(Math.min(u.x,v.x,w.x)-.012);x<=cell(Math.max(u.x,v.x,w.x)+.012);x++)
      for(let y=cell(Math.min(u.y,v.y,w.y)-.012);y<=cell(Math.max(u.y,v.y,w.y)+.012);y++) {
        const id=key(x,y)
        if(!cells.has(id)) cells.set(id,[])
        cells.get(id).push([a,b,c])
      }
  }
  const ray=new Ray(), intersection=new Vector3()
  return normal=>{
    ray.direction.copy(normal)
    let height=0
    for(const triangle of cells.get(key(cell(normal.x*3),cell(normal.y*3)))??[]) {
      if(ray.intersectTriangle(...triangle,false,intersection)) height=Math.max(height,intersection.length())
    }
    return height
  }
}

export function buildRoamingCats(roots, scale, terrain, radiusAt, coast, inWaterway, obstacles, scriptedTracks, nearIce) {
  const reserved = scriptedTracks.flatMap(track => [...track.steps,...(track.returnSteps??[])].flatMap(step=>
    step.points.flatMap((point,index)=>{
      const position=new Vector3().fromArray(point)
      const next=step.points[index+1]
      const radius=track.scale*.098+.009
      const count=next ? Math.ceil(position.distanceTo(new Vector3().fromArray(next))/.025) : 1
      return Array.from({length:Math.max(1,count)},(_,sample)=>({
        position:next && sample ? position.clone().lerp(new Vector3().fromArray(next),sample/count) : position,radius,
      }))
    })))
  const surfaceHeight=surfaceSampler(terrain)
  const clear = collisionGrid([...obstacles,...reserved])
  const candidates = new Map()
  const nodes = []
  const ground = point => {
    const normal=point.normalize()
    return normal.multiplyScalar((surfaceHeight(normal)||radiusAt(normal))+.007)
  }
  const walkable = point => {
    const normal=point.clone().normalize()
    return normal.z>.09 && normal.dot(coast.island)<.973 && coast.shape(normal).distance>.098 &&
      !inWaterway(normal,.064) && point.length()>=surfaceHeight(normal)+.001 && clear(point) && !nearIce(point,iceMargin)
  }
  for (let row=-18;row<=18;row++) for(let col=-18;col<=18;col++) {
    const x=col*gridSpacing,y=row*gridSpacing,z2=9-x*x-y*y
    if (z2<.10) continue
    const point=ground(new Vector3(x,y,Math.sqrt(z2)))
    if (!walkable(point)) continue
    candidates.set(row+','+col,nodes.length)
    nodes.push({point,row,col,links:[]})
  }
  let auditedSamples=0
  for (const [i,node] of nodes.entries()) for (const [dy,dx] of [[0,1],[1,0],[1,1],[1,-1]]) {
    const j=candidates.get((node.row+dy)+','+(node.col+dx))
    if (j===undefined) continue
    const next=nodes[j].point
    const length=node.point.distanceTo(next)
    if (length>.38) continue
    const count=Math.ceil(length/sampleSpacing)
    const points=Array.from({length:count+1},(_,n)=>ground(node.point.clone().lerp(next,n/count)))
    if (!points.every(walkable)) continue
    const path=sampledWalk('walk',points,undefined,.23)
    const samples=path.points.map(point=>point.map(axis=>Number(axis.toFixed(5))))
    const probes=samples.flatMap((point,n)=> {
      const current=new Vector3().fromArray(point)
      const following=samples[n+1]
      return following ? [current,current.clone().lerp(new Vector3().fromArray(following),.5)] : [current]
    })
    if (!probes.every(walkable)) continue
    if (probes.some((p,k)=>k>0 && Math.abs(p.length()-probes[k-1].length())>p.distanceTo(probes[k-1])*.47)) continue
    auditedSamples+=probes.length
    const duration=Number(path.duration.toFixed(4))
    node.links.push({to:j,points:samples,duration})
    nodes[j].links.push({to:i,points:[...samples].reverse(),duration})
  }

  const visited=new Set()
  const regions=[]
  for (let i=0;i<nodes.length;i++) {
    if (visited.has(i)) continue
    const region=[i]
    visited.add(i)
    for (const id of region) for (const {to} of nodes[id].links) {
      if (visited.has(to)) continue
      visited.add(to)
      region.push(to)
    }
    if (region.length>=12) regions.push(region)
  }
  regions.sort((a,b)=>b.length-a.length)
  if (!regions.length) throw Error('No dry walking network on the mainland')
  const selected=regions.flat()
  const remap=new Map(selected.map((id,i)=>[id,i]))
  const graph=selected.map(id=>nodes[id].links.map(link=>({...link,to:remap.get(link.to)})))
  const districts=regions.slice(0,roots.length)
  const available=new Set(districts)
  const starts=roots.map(origin=>{
    const candidates=[...(available.size ? available : districts)].map(region=>({
      region,
      nearby:region.map(id=>({id,distance:nodes[id].point.distanceToSquared(origin)})).sort((a,b)=>a.distance-b.distance),
    })).sort((a,b)=>a.nearby[0].distance-b.nearby[0].distance)
    const {region,nearby}=candidates[0]
    available.delete(region)
    return nearby.slice(0,10).map(({id})=>remap.get(id))
  })
  console.log('Mainland patrol:', JSON.stringify({nodes:graph.length,regions:regions.map(region=>region.length),edges:graph.reduce((n,links)=>n+links.length,0)/2,auditedSamples,
    scriptedSamples:reserved.length, starts:starts.map(list=>list[0])}))
  const edges=graph.flatMap((links,from)=>links.filter(link=>link.to>from).map(link=>({...link,from})))
  return {scale:Math.min(scale,1.08), nodes:graph.length, edges, starts}
}
