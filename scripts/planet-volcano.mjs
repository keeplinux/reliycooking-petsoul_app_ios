import { Quaternion, Vector3 } from 'three'
import { publishModel } from './planet-model-file.mjs'

const up = new Vector3(0,1,0)
const back = new Vector3(0,0,-1)
const craterFrame = new Quaternion().setFromUnitVectors(up,back)

export async function buildVolcano(output,radiusAt) {
  const base = (id,region,height=3) => ({
    id, region, position:[0,0,-height], quaternion:craterFrame.toArray(), scale:1,
  })
  const sites = {
    volcano_a:[base('back-crater','caldera')],
    lava_lake_a:[base('crater-pool','lava',3.280)],
    lava_flow_a:[base('short-run','lava-channel')],
    lava_flow_b:[base('winding-run','lava-channel')],
    lava_flow_c:[base('forked-run','lava-channel')],
  }
  // Loose pillows at the skirt in three small groups with gaps between them.
  const rocks = {
    volcanic_rock_a:[[.48,.17,1.02],[-.37,-.37,.88],[.13,-.53,.72]],
    volcanic_rock_b:[[.54,.09,.90],[-.46,-.31,.74]],
    volcanic_rock_c:[[-.49,-.17,.93],[.23,-.47,.83]],
  }
  for (const [key,group] of Object.entries(rocks)) {
    sites[key]=group.map(([x,y,scale],i)=>{
      const n=new Vector3(x,y,-3).normalize()
      const q=new Quaternion().setFromUnitVectors(up,n)
        .multiply(new Quaternion().setFromAxisAngle(up,i*2.4+x*7))
      return {id:key+'-'+i,region:'basalt',position:n.clone().multiplyScalar(radiusAt(n)-.003).toArray(),quaternion:q.toArray(),scale}
    })
  }
  const models=[]
  for(const [id,instances] of Object.entries(sites)) {
    const height=id==='volcano_a'?.98:id.startsWith('lava_flow')?.38:id==='lava_lake_a'?.18:.11
    for(const lod of [0,1]) models.push({...await publishModel(output,id,lod),role:'volcanic',height,instances})
  }
  return models
}
