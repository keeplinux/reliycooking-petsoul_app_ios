import { Vector3 } from 'three'
import { routeOnLand, sampledWalk } from './planet-cat-walk.mjs'

const vector = point => new Vector3().fromArray(point)
const startOf = step => step.points[0]
const endOf = step => step.points.at(-1)

export function buildCatRoutine(activities,scale,radiusAt,inWaterway,obstacles) {
  const perch=activities.find(track=>track.facilityId==='perch-north')
  const den=activities.find(track=>track.facilityId==='den-north')
  const creek=activities.find(track=>track.kind==='walk')
  const north=creek.steps.find(step=>step.crossing==='north')
  const ground=p=>{
    const n=p.normalize()
    return n.multiplyScalar(radiusAt(n)+.003)
  }
  function safe(p) {
    const n=p.clone().normalize()
    return radiusAt(n)>=3.022 && !inWaterway(n,.034) &&
      obstacles.every(other=>other.position.distanceTo(p)>other.radius+.041)
  }
  function connect(a,b,label) {
    const from=vector(a),to=vector(b)
    if(!safe(from)||!safe(to)) throw Error('Cat routine cannot enter '+label)
    const path=routeOnLand(from,to,ground,safe)
    path[0]=from
    path[path.length-1]=to
    return {...sampledWalk('walk',path,undefined,.24),message:label}
  }

  const climb=perch.steps.map((step,index)=>({...step,cameraFacility:index===0 ? undefined : perch.facilityId}))
  Object.assign(climb.at(-1),{milestone:true,message:'小猫已经站在猫爬架顶层。'})
  const descend=perch.returnSteps.map(step=>({...step,cameraFacility:perch.facilityId}))
  Object.assign(descend.find(step=>step.kind==='drop'),{milestone:true,message:'小猫正在逐层下架。'})
  // Follow the cat on the ground before the approach to the bridge begins.
  Object.assign(descend.at(-1),{cameraFacility:undefined,message:'小猫从爬架旁走向空地。'})
  const toBridge=connect(endOf(descend.at(-1)),endOf(north),'小猫沿草地走向北桥。')
  const bridge={
    ...sampledWalk('bridge',[...north.points].reverse().map(vector),'north',.24),
    milestone:true,message:'小猫踩着木桥走到西岸。',
  }
  const toDen=connect(startOf(north),startOf(den.steps[0]),'小猫从桥边走向林间的树洞。')
  const rest=den.steps.map(step=>({...step,cameraFacility:den.facilityId}))
  rest.at(-1).milestone=true
  const steps=[...climb,...descend,toBridge,bridge,toDen,...rest]
  for(let i=1;i<steps.length;i++){
    if(vector(endOf(steps[i-1])).distanceTo(vector(startOf(steps[i])))>1e-6)
      throw Error('Discontinuous cat routine at step '+i)
  }
  return {facilityId:'cat-routine',kind:'routine',scale:Math.min(scale,perch.scale,den.scale,creek.scale),steps}
}
