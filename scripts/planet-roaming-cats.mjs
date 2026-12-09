import { Vector3 } from 'three'
import { sampledWalk } from './planet-cat-walk.mjs'

const up = new Vector3(0,1,0)
const sampleSpacing = .014

export function buildRoamingCats(roots, scale, radiusAt, coast, inWaterway, obstacles) {
  function ground(point) {
    const normal = point.normalize()
    return normal.multiplyScalar(radiusAt(normal)+.003)
  }

  return {
    scale,
    areas: roots.map((origin,index)=>{
      function walkable(point) {
        const normal = point.clone().normalize()
        return normal.z>.03 && normal.dot(coast.island)<.973 && coast.shape(normal).distance>=.10 &&
          !inWaterway(normal,.08) &&
          roots.every((other,i)=>i===index || point.distanceTo(origin)+.14<point.distanceTo(other)) &&
          obstacles.every(site=>site.position.distanceTo(point)>site.radius+.085)
      }

      const normal = origin.clone().normalize()
      const east = new Vector3().crossVectors(up,normal).normalize()
      const north = new Vector3().crossVectors(normal,east)
      const nodes = []
      for(let row=-4;row<=4;row++) for(let col=-4;col<=4;col++) {
        if(Math.hypot(row,col)>4.2) continue
        const point=ground(origin.clone().addScaledVector(east,col*.14).addScaledVector(north,row*.14))
        if(walkable(point)) nodes.push({point,links:[]})
      }

      for (const [i,node] of nodes.entries()) for (let j=i+1;j<nodes.length;j++) {
        const other=nodes[j]
        const length=node.point.distanceTo(other.point)
        if(length<.115 || length>.225) continue
        const count=Math.ceil(length/sampleSpacing)
        const points=Array.from({length:count+1},(_,n)=>ground(node.point.clone().lerp(other.point,n/count)))
        if(!points.every(walkable)) continue
        const path=sampledWalk('walk',points,undefined,.23)
        if(!path.points.every(point=>walkable(new Vector3().fromArray(point)))) continue
        const samples=path.points.map(point=>point.map(axis=>Number(axis.toFixed(5))))
        const duration=Number(path.duration.toFixed(4))
        node.links.push({to:j,points:samples,duration})
        other.links.push({to:i,points:[...samples].reverse(),duration})
      }

      const visited=new Set()
      const components=[]
      for(let root=0;root<nodes.length;root++) {
        if(visited.has(root)) continue
        const component=[root]
        visited.add(root)
        for(const current of component) for(const {to} of nodes[current].links) {
          if(visited.has(to)) continue
          visited.add(to)
          component.push(to)
        }
        components.push(component)
      }
      const region=components.sort((a,b)=>b.length-a.length)[0]
      if(!region || region.length<4) throw Error('No dry walking network for mainland cat '+(index+1))
      const remap=new Map(region.map((id,i)=>[id,i]))
      return region.map(id=>nodes[id].links.map(link=>({...link,to:remap.get(link.to)})))
    }),
  }
}
