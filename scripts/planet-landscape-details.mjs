import { MathUtils, Quaternion, Vector3 } from 'three'
import { publishModel } from './planet-model-file.mjs'

const UP = new Vector3(0,1,0)
const landform = new Set(['grass_slope_a','grass_slope_b','desert_a','sand_dune_a','sand_dune_b'])

const DETAILS = {
  grass_slope_a: {radius:.22,height:.09,region:'grass-hills'},
  grass_slope_b: {radius:.30,height:.09,region:'grass-hills'},
  desert_a: {radius:.24,height:.041,region:'sand-patches'},
  sand_dune_a: {radius:.26,height:.110,region:'dunes'},
  sand_dune_b: {radius:.30,height:.095,region:'dunes'},
  flower_a: {radius:.043,height:.10,region:'meadow-flowers'},
  flower_b: {radius:.043,height:.10,region:'meadow-flowers'},
  flower_cluster_a: {radius:.080,height:.10,region:'meadow-flowers'},
  flower_cluster_b: {radius:.080,height:.10,region:'meadow-flowers'},
  flower_cluster_c: {radius:.080,height:.10,region:'meadow-flowers'},
  rock_a: {radius:.086,height:.12,region:'meadow-stones'},
  rock_b: {radius:.095,height:.07,region:'meadow-stones'},
  rock_c: {radius:.064,height:.16,region:'meadow-stones'},
  rock_cluster_a: {radius:.134,height:.121,region:'meadow-stones'},
  rock_cluster_b: {radius:.170,height:.10,region:'meadow-stones'},
}

export async function buildLandscapeDetails(output, radiusAt, desertWeight, inWaterway, obstacles, tracks) {
  const occupied = []
  const groups = new Map()
  const walkPoints=tracks.flatMap(track=>[...track.steps,...(track.returnSteps ?? [])])
    .filter(step=>step.kind==='walk'||step.kind==='bridge'||step.kind==='enter'||step.kind==='exit')
    .flatMap(step=>step.points.map(point=>new Vector3().fromArray(point)))
  function place(asset,x,y,scale,rotation,dry) {
    const {radius,region}=DETAILS[asset]
    const size=radius*scale
    for(const reach of [0,.025,.045,.067,.09,.12,.15]) {
      for(let i=0;i<(reach===0?1:16);i++){
        const angle=i*Math.PI/8
        const nx=x+reach*Math.cos(angle),ny=y+reach*Math.sin(angle)
        if(nx*nx+ny*ny>.94) continue
        const n=new Vector3(nx,ny,Math.sqrt(1-nx*nx-ny*ny))
        const r=radiusAt(n)
        if(r<3.034 || inWaterway(n,size+.023)) continue
        const desert=desertWeight(n)
        if(dry ? desert<.64 : desert>.22) continue
        const east=new Vector3().crossVectors(UP,n).normalize()
        const north=new Vector3().crossVectors(n,east)
        const supported=[0,1,2,3,4,5,6,7].every(j=>{
          const theta=j*Math.PI/4
          const edge=n.clone().addScaledVector(east,size*.32*Math.cos(theta))
            .addScaledVector(north,size*.32*Math.sin(theta)).normalize()
          return radiusAt(edge)>=3.031
        })
        if(!supported) continue
        const p=n.clone().multiplyScalar(r)
        if(obstacles.some(o=>o.position.distanceTo(p)<o.radius+size+.022) ||
           occupied.some(o=>o.position.distanceTo(p)<o.radius+size+.019) ||
           walkPoints.some(q=>q.distanceTo(p)<size+.077)) continue
        const q=new Quaternion().setFromUnitVectors(UP,n)
          .multiply(new Quaternion().setFromAxisAngle(UP,rotation))
        const list=groups.get(asset) ?? []
        const siteRegion=dry&&region==='meadow-stones'?'sand-stones':region
        list.push({id:asset+'-'+(list.length+1),region:siteRegion,position:p.clone().addScaledVector(n,-.010).toArray(),
          quaternion:q.toArray(),scale})
        groups.set(asset,list)
        occupied.push({position:p,radius:size})
        return p
      }
    }
  }

  const anchors = [
    ['grass_slope_a',.13,.22,.75,.34,false],
    ['grass_slope_b',.22,.09,.77,-.48,false],
    ['grass_slope_a',-.155,.36,.68,.88,false],
    ['grass_slope_b',-.26,-.30,.60,-.30,false],
    ['sand_dune_a',.130,-.47,.79,.73,true],
    ['sand_dune_b',.46,-.44,.87,-.16,true],
    ['sand_dune_a',.26,-.67,.65,1.25,true],
    ['sand_dune_b',.46,-.64,.70,.39,true],
    ['desert_a',.23,-.53,.65,-.18,true],
    ['rock_cluster_a',.235,.16,.69,-.20,false],
    ['rock_cluster_b',.292,.277,.71,.88,false],
    ['rock_b',.16,.10,.56,1.23,false],
    ['rock_c',.23,.245,.58,-.65,false],
    ['rock_a',.18,.30,.65,.19,false],
    ['rock_cluster_a',.525,-.55,.60,.29,true],
    ['rock_b',.17,-.51,.44,-.49,true],
  ]
  const major=[]
  for(const anchor of anchors) {
    const position=place(...anchor)
    if(position) major.push({asset:anchor[0],position})
  }
  const meadowSeeds=[[.125,.27],[.19,.18],[.22,.13],[.235,.07],[.12,.175],[-.13,.31],[-.25,-.28]]
  const bloom=['flower_cluster_a','flower_b','flower_cluster_c','flower_a','flower_cluster_b']
  for(const [i,[x,y]] of meadowSeeds.entries()){
    for(let j=0;j<5;j++){
      const a=j*2.39996+i*.48
      const spread=.016+j*.011
      place(bloom[(i+j)%bloom.length],x+spread*Math.cos(a),y+spread*Math.sin(a),.42+.17*(.5+.5*Math.cos(j*3.7+i)),a,false)
    }
  }

  const models=[], landforms=[]
  for(const [asset,{height}] of Object.entries(DETAILS)) {
    const instances=groups.get(asset)
    if(!instances?.length) throw new Error('No compatible placement for '+asset)
    if(landform.has(asset)) {
      landforms.push({asset,instances})
      continue
    }
    for(const lod of [0,1]) models.push({...await publishModel(output,asset,lod),role:'landscape',height,instances})
  }
  function reviewCenter(assets,x,y) {
    const focus=new Vector3(x,y,Math.sqrt(1-x*x-y*y)).multiplyScalar(3.05)
    const sites=major.filter(site=>assets.some(key=>site.asset.startsWith(key)))
      .sort((a,b)=>focus.distanceToSquared(a.position)-focus.distanceToSquared(b.position)).slice(0,3)
    return sites.reduce((sum,site)=>sum.add(site.position),new Vector3()).divideScalar(sites.length).toArray()
  }
  const focus = {
    meadow:reviewCenter(['grass','rock'],.17,.18),
    dunes:reviewCenter(['sand','desert'],.36,-.51),
  }
  const overlaps=(p,radius)=>occupied.some(site=>site.position.distanceTo(p)<site.radius+radius)
  return {models,landforms,focus,overlaps,occupied}
}
