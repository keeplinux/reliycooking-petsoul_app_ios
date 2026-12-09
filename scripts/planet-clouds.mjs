import { publishModel } from './planet-model-file.mjs'
import { Matrix4, Quaternion, Vector3, MathUtils } from 'three'

// The layer drifts around the polar axis, so it must clear the tallest canopy (radius 3.56) and the volcano (3.36).
const ALTITUDE = .72

const catalog = {
  cloud_cumulus_a: [
    ['eastern-cumulus', 83, 36, 1.04, 8],
    ['western-cumulus', -142, 37, .82, -12],
  ],
  cloud_layered_a: [
    ['western-bank', -94, -22, 1, -8],
    ['southern-bank', 81, -36, .86, 18],
  ],
  cloud_wispy_a: [
    ['volcanic-wisp', 134, 8, .90, 15],
    ['island-wisp', 41, 20, .82, -18],
  ],
}

export async function buildCloudModels(output, radiusAt) {
  const specs = []
  for (const [asset, sites] of Object.entries(catalog)) {
    const instances = sites.map(([id, longitude, latitude, scale, yaw]) => {
      const lon = MathUtils.degToRad(longitude), lat = MathUtils.degToRad(latitude)
      const up = new Vector3(Math.cos(lat)*Math.sin(lon),Math.sin(lat),Math.cos(lat)*Math.cos(lon))
      const east = new Vector3(Math.cos(lon),0,-Math.sin(lon))
      const frame = new Matrix4().makeBasis(east,up,east.clone().cross(up))
      const orientation = new Quaternion().setFromRotationMatrix(frame)
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(0,1,0), MathUtils.degToRad(yaw)))
      return {id, position:up.clone().multiplyScalar(radiusAt(up)+ALTITUDE).toArray(), quaternion:orientation.toArray(), scale}
    })
    for (const lod of [0, 1]) {
      specs.push({...await publishModel(output,asset,lod),role:'cloud',instances})
    }
  }
  return specs
}
