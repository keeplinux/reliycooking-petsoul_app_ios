import * as T from 'three'
import { publishModel } from './planet-model-file.mjs'
import { publishDetailedTree } from './planet-trees.mjs'

// Normalized local distribution on the front continent, relative to the approved sand basin.
export function desertWeight(n) {
  if(n.z<=0) return 0
  const ellipse=((n.x-.28)/.44)**2+((n.y+.47)/.37)**2
  const edge=ellipse+.045*Math.sin(18*n.y+4*n.x)*Math.cos(12*n.x)
  return 1-T.MathUtils.smoothstep(edge,.50,1.23)
}

export async function buildDesertEdge(output,radius,inWaterway,occupied) {
  let seed=19781
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
  const groups=new Map(), used=[]
  const candidates=[]
  for(let i=0;i<4200;i++) {
    const x=-.25+random()*1.06,y=-.93+random()*.93
    if(x*x+y*y>=.96) continue
    const n=new T.Vector3(x,y,Math.sqrt(1-x*x-y*y))
    const r=radius(n)
    if(r<3.037) continue
    candidates.push({n,p:n.clone().multiplyScalar(r),sand:desertWeight(n)})
  }
  function place(asset,site,clearance,scale) {
    if(inWaterway(site.n,clearance) ||
      occupied.some(p=>p.distanceTo(site.p)<clearance+.22) ||
      used.some(other=>other.p.distanceTo(site.p)<clearance+other.clearance)) return false
    const q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),site.n)
    q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),random()*Math.PI*2))
    if(!groups.has(asset)) groups.set(asset,[])
    const sites=groups.get(asset)
    sites.push({id:asset+'-edge-'+(sites.length+1),region:'desert-edge',position:site.p.toArray(),quaternion:q.toArray(),scale})
    used.push({p:site.p,clearance})
    return true
  }
  // Landmarks frame the sand; the center stays open for the cats.
  const palms=[[.19,-.25],[.48,-.32],[.60,-.48],[.32,-.71],[.11,-.63]]
  for(const [index,[x,y]] of palms.entries()) {
    const nearest=candidates.filter(c=>c.sand>.48).sort((a,b)=>
      ((a.n.x-x)**2+(a.n.y-y)**2)-((b.n.x-x)**2+(b.n.y-y)**2))
    nearest.some(c=>place('palm_b',c,.18,.90+.06*(index%3)))
  }
  const tiles=candidates.filter(c=>c.sand>.015 && c.sand<.94)
  for(const site of tiles) {
    const shrub=used.length<25
    if (used.length>=82) break
    const dry=site.sand
    const asset=shrub ? (dry>.43?'shrub_b':'shrub_a') :
      dry>.62?'grass_clump_c':dry>.26?'grass_clump_a':'grass_clump_b'
    place(asset,site,shrub?.108:.067,.77+random()*.46)
  }
  const models=[]
  for(const [asset,instances] of groups){
    const height=asset.startsWith('palm')?.41:asset.startsWith('shrub')?.096:.09
    for(const lod of [0,1,2]) {
      const publish=asset==='palm_b'?publishDetailedTree:publishModel
      const model=await publish(output,asset,lod)
      models.push({...model,role:'vegetation',height:model.height ?? height,instances})
    }
  }
  const focus=new T.Vector3(.38,-.31,Math.sqrt(1-.38**2-.31**2))
  return {models,focus:focus.multiplyScalar(radius(focus)).toArray()}
}
