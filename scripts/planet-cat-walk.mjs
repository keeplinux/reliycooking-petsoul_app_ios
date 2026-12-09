import { MathUtils, Raycaster, Vector3 } from 'three'

const SAMPLE = .014
const GRID = .045
const CLEARANCE = .003
const UP = new Vector3(0, 1, 0)

function sampleLine(a, b, project) {
  const count = Math.max(1, Math.ceil(a.distanceTo(b) / SAMPLE))
  return Array.from({length:count+1}, (_, i) => project(a.clone().lerp(b, i / count)))
}

export function routeOnLand(start, end, ground, safe) {
  const line = (a, b) => sampleLine(a, b, ground)
  const visible = (a, b) => line(a, b).every(safe)
  if (visible(start, end)) return line(start, end)

  const originX = Math.min(start.x, end.x) - .55, originY = Math.min(start.y, end.y) - .42
  const width = Math.ceil((Math.abs(end.x-start.x)+1.10)/GRID)
  const height = Math.ceil((Math.abs(end.y-start.y)+.84)/GRID)
  const nodes = new Map()
  const startNode = {point:start, cost:0}
  const destination = {point:end, cost:Infinity}
  const gridNode = (x, y) => {
    const key = y*width+x
    if (nodes.has(key)) return nodes.get(key)
    const px = originX+x*GRID, py = originY+y*GRID
    const z = Math.sqrt(Math.max(0, start.lengthSq()-px*px-py*py))
    const point = ground(new Vector3(px,py,z))
    const node = safe(point) ? {point,x,y,cost:Infinity} : null
    nodes.set(key,node)
    return node
  }

  const open = new Set([startNode])
  while (open.size) {
    let current, score = Infinity
    for (const node of open) {
      const priority = node.cost+node.point.distanceTo(end)
      if (priority<score) { current=node; score=priority }
    }
    open.delete(current)
    if (current === destination) break
    const x = current.x ?? Math.round((start.x-originX)/GRID)
    const y = current.y ?? Math.round((start.y-originY)/GRID)
    const neighbors = current.point.distanceTo(end)<.22 ? [destination] : []
    for (let dx=-1;dx<=1;dx++) for (let dy=-1;dy<=1;dy++) {
      if (x+dx<0 || x+dx>=width || y+dy<0 || y+dy>=height) continue
      const neighbor = gridNode(x+dx,y+dy)
      if (neighbor) neighbors.push(neighbor)
    }
    for (const neighbor of neighbors) {
      const cost = current.cost+current.point.distanceTo(neighbor.point)
      if (cost>=neighbor.cost || !visible(current.point,neighbor.point)) continue
      neighbor.cost=cost
      neighbor.parent=current
      open.add(neighbor)
    }
  }
  if (!destination.parent) throw Error('No continuous dry path between the requested endpoints')

  const waypoints = []
  for (let node=destination;node;node=node.parent) waypoints.unshift(node.point)
  const simplified=[start]
  for (let i=0;i<waypoints.length-1;) {
    let next=waypoints.length-1
    while (next>i+1 && !visible(waypoints[i],waypoints[next])) next--
    simplified.push(waypoints[next])
    i=next
  }
  const path = []
  for(let i=1;i<simplified.length;i++) {
    const points=line(simplified[i-1],simplified[i])
    path.push(...(i===1 ? points : points.slice(1)))
  }
  return path
}

export function sampledWalk(kind,points,crossing,pace=.27) {
  const length=points.slice(1).reduce((sum,p,i)=>sum+p.distanceTo(points[i]),0)
  const count=Math.ceil(length/SAMPLE)
  // Equal-distance sampling keeps the stride at one speed around bends and ramps.
  const lengths = [0]
  for (let j=1;j<points.length;j++) lengths.push(lengths[j-1]+points[j].distanceTo(points[j-1]))
  let i=0
  const samples=Array.from({length:count+1},(_,n)=>{
    const distance=length*n/count
    while(i<points.length-2 && lengths[i+1]<distance) i++
    return points[i].clone().lerp(points[i+1],MathUtils.clamp((distance-lengths[i])/(lengths[i+1]-lengths[i]),0,1)).toArray()
  })
  const facing=points[1].clone().sub(points[0]).normalize().toArray()
  return {kind,crossing,points:samples,facing,followPath:true,duration:length/pace}
}

export function buildCatWalk(bridge, crossingFrames, radiusAt, inWaterway, wetChannel, obstacles) {
  const ground = p => {
    const n = p.normalize()
    return n.multiplyScalar(radiusAt(n)+CLEARANCE)
  }
  const free = p => obstacles.every(o=>o.position.distanceTo(p)>o.radius+.045)
  const safe = p => {
    const n = p.clone().normalize()
    return radiusAt(n)>=3.02 && !inWaterway(n,.026) && free(p)
  }
  const ray = new Raycaster()
  function deckHeight(z) {
    // Tiny decorative gaps between planks are narrower than a paw.
    for (const shift of [0,-.0009,.0009]) {
      ray.set(new Vector3(0,.25,z+shift),UP.clone().negate())
      const hit = ray.intersectObject(bridge,true)[0]
      if (hit) return hit.point.y
    }
    throw Error('Bridge deck missing under a cat footfall')
  }
  function crossing(frame) {
    const {matrix} = frame
    const local = (z,y=0) => new Vector3(0,y,z).applyMatrix4(matrix)
    const edges = [-.092,.092]
    const [first, last] = edges.map(z=>local(z,deckHeight(z)+CLEARANCE))
    const inverse = matrix.clone().invert()
    const deck = sampleLine(first,last,p=>{
      const z=p.applyMatrix4(inverse).z
      return local(z,deckHeight(z)+CLEARANCE)
    })
    function approach(z, endpoint) {
      const sign=Math.sign(z)
      for (const reach of [.16,.11,.20,.26,.32]) for (const offset of [0,.08,-.08,.15,-.15,.22,-.22]) {
        const endLocal = new Vector3(offset,0,z+reach/frame.span*.176*sign)
        const end=ground(endLocal.applyMatrix4(matrix))
        if (!safe(end)) continue
        const slope=sampleLine(endpoint,end,p=>{
          const blend=MathUtils.smoothstep(p.distanceTo(endpoint),0,.052)
          return p.lerp(ground(p.clone()),blend)
        })
        if (slope.every(p=>!wetChannel(p.clone().normalize(),.012) && free(p))) return slope
      }
      throw Error('No dry approach at bridge station '+frame.station+' side '+sign)
    }
    const near=approach(edges[0],first), far=approach(edges[1],last)
    const points=[...near.reverse(),...deck.slice(1),...far.slice(1)]
    const east=points.at(-1).x>points[0].x
    return east ? points : points.reverse()
  }
  const north=crossing(crossingFrames[0])
  const south=crossing(crossingFrames[1]).reverse()
  const link=routeOnLand(north.at(-1),south[0],ground,safe)
  function extension(point,id) {
    for(const dx of [-.18,-.12,-.26,-.05,0,.15]) for(const dy of [.10,-.13,.18,-.22,.26]) {
      const end=ground(point.clone().add(new Vector3(dx,dy,0)))
      const path=sampleLine(point,end,ground)
      if (path.every(safe)) return path
    }
    throw Error('No dry clearing near '+id)
  }
  const paths=[
    ['walk',extension(north[0],'north bridge').reverse()],
    ['bridge',north,'north'],
    ['walk',link],
    ['bridge',south,'south'],
    ['walk',extension(south.at(-1),'south bridge')],
  ]
  const steps=paths.map(([kind,points,crossing])=>sampledWalk(kind,points,crossing))
  return {facilityId:'creek-walk',kind:'walk',scale:.46,steps}
}
