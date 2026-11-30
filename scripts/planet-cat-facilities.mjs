import { Matrix4, Quaternion, Vector3 } from 'three'
import { readFile } from 'node:fs/promises'
import { publishModel } from './planet-model-file.mjs'

const up = new Vector3(0,1,0)
const front = new Vector3(0,0,1)
const specs = {
  climb_mountain_a: {region:'ridge', radius:.17, height:.30},
  climb_mountain_b: {region:'ridge', radius:.22, height:.27},
  cat_den_a: {region:'dens', radius:.16, height:.20},
  cat_perch_a: {region:'perches', radius:.19, height:.32},
}

export async function buildCatFacilities(output, radiusAt, inWaterway, roots, trees, cats) {
  const anchors = JSON.parse(await readFile(
    '素材/星球/技术规划/阶段2交付/config/cat-facility-anchors.json','utf8'))
  const sites = [
    ['climb_mountain_b', 'ridge-north', roots[0].position, 1],
    ['climb_mountain_a', 'ridge-high', roots[1].position, 1.22],
    ['climb_mountain_b', 'ridge-west', roots[2].position, .86],
    ['climb_mountain_a', 'ridge-low', roots[3].position, .89],
    ['cat_den_a', 'den-north', roots[4].position, .93],
    ['cat_den_a', 'den-grove', roots[5].position, 1],
    ['cat_den_a', 'den-south', roots[6].position, .94],
    ['cat_perch_a', 'perch-north', new Vector3(-.73,1.35,2.62), .88],
  ]
  const occupied = []
  const facilities = []
  for (const [asset, id, reference, scale] of sites) {
    const n = reference.clone().normalize()
    const east = new Vector3().crossVectors(up,n).normalize()
    const north = new Vector3().crossVectors(n,east)
    const {radius, region, height} = specs[asset]
    const footprint = radius*scale
    const fits = normal => {
      const r=radiusAt(normal)
      if (r<3.029 || inWaterway(normal, footprint+.03)) return false
      const p=normal.clone().multiplyScalar(r)
      return trees.every(t=>t.distanceTo(p)>footprint+.047) &&
        cats.every(t=>t.distanceTo(p)>footprint+.10) &&
        occupied.every(site=>site.p.distanceTo(p)>site.footprint+footprint+.048)
    }
    const candidates = [n]
    for(let step=1;step<=22;step++){
      for(let i=0;i<24;i++){
        const angle=i*Math.PI/12
        candidates.push(reference.clone().addScaledVector(east,step*.04*Math.cos(angle))
          .addScaledVector(north,step*.04*Math.sin(angle)).normalize())
      }
    }
    const isDen = asset === 'cat_den_a'
    const options = isDen ? [0, -.62, .62, -1.15, 1.15] : [0]
    let site
    for (const normal of candidates) {
      if (!fits(normal)) continue
      const p = normal.clone().multiplyScalar(radiusAt(normal)-.004)
      for (const yaw of options) {
        const forward = front.clone().projectOnPlane(normal).normalize().applyAxisAngle(normal,yaw)
        const clear = [.18,.32,.48].every(distance => {
          const entry=p.clone().addScaledVector(forward,distance)
          return trees.every(t=>t.distanceTo(entry)>.18) &&
            cats.every(t=>t.distanceTo(entry)>.22) &&
            occupied.every(other=>other.p.distanceTo(entry)>other.footprint+.055)
        })
        if (!isDen || clear) {
          site = {normal,p,forward}
          break
        }
      }
      if (site) break
    }
    if (!site) throw Error('No dry clearing near '+id)
    const {normal,p,forward} = site
    const frame=new Matrix4().makeBasis(new Vector3().crossVectors(normal,forward),normal,forward)
    const orientation=new Quaternion().setFromRotationMatrix(frame)
    occupied.push({p,footprint})
    const contact = Object.fromEntries(Object.entries(anchors[asset]).map(([name, v])=>{
      const point=new Vector3().fromArray(v).multiplyScalar(scale).applyQuaternion(orientation).add(p)
      if (name==='approach') point.normalize().multiplyScalar(radiusAt(point)+.004)
      return [name,point.toArray()]
    }))
    const actions = asset==='cat_den_a' ? [['entrance','rest']] :
      [['approach','level-1'],['level-1','level-2'],['level-2','level-3']]
    facilities.push({id,asset,region,height,footprint,position:p.toArray(),quaternion:orientation.toArray(),scale,anchors:contact,actions})
  }

  const models=[]
  for (const [asset,{height}] of Object.entries(specs)) {
    const instances=facilities.filter(site=>site.asset===asset).map(({id,region,position,quaternion,scale})=>
      ({id,region,position,quaternion,scale}))
    for(const lod of [0,1]) models.push({...await publishModel(output,asset,lod),role:'facility',height,instances})
  }
  return {models, facilities}
}
