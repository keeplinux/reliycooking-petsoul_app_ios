import { Quaternion, Vector3, MathUtils } from 'three'

const up = new Vector3(0, 1, 0)
const front = new Vector3(0, 0, 1)
const scale = .40
const paw = .044
const featured = ['den-north', 'perch-north', 'ridge-high', 'ridge-north']

export function buildCatActivities(facilities, radiusAt, inWaterway, trees, cats) {
  return featured.map(id => {
    const site = facilities.find(item => item.id === id)
    const den = site.region === 'dens'
    const orientation = new Quaternion().fromArray(site.quaternion)
    const normal = up.clone().applyQuaternion(orientation)
    const outward = front.clone().applyQuaternion(orientation)
    const side = new Vector3().crossVectors(normal, outward)
    const anchors = Object.fromEntries(Object.entries(site.anchors).map(([key, p]) => [key, new Vector3().fromArray(p)]))
    const flat = p => p.clone().normalize().multiplyScalar(radiusAt(p.clone().normalize()) + .004)
    const contact = anchors[den ? 'entrance' : 'approach']
    const landing = flat(contact)
    function safe(p) {
      const n = p.clone().normalize()
      const r = radiusAt(n)
      return r >= 3.022 && !inWaterway(n, paw + .025) &&
        trees.every(t => t.distanceTo(p) > .111) &&
        cats.every(t => t.distanceTo(p) > .165) &&
        facilities.every(other => other === site ||
          new Vector3().fromArray(other.position).distanceTo(p) > other.footprint + paw)
    }
    let walk
    for (const reach of [.42, .34, .26, .19, .13]) {
      for (const bias of [-.12, .12, 0, -.23, .23]) {
        const start = flat(landing.clone().addScaledVector(outward, reach).addScaledVector(side, bias))
        const path = Array.from({length: 27}, (_, i) => flat(start.clone().lerp(landing, i / 26)))
        if (path.every(safe)) { walk = path; break }
      }
      if (walk) break
    }
    if (!walk) throw Error('No dry approach for ' + id)
    const steps = [], returnSteps = []
    const push = (track, kind, points, duration, facing) =>
      track.push({kind, points: points.map(p => p.toArray()), duration, facing: facing.toArray()})
    const walkTime = Math.max(1.35, walk[0].distanceTo(landing) / .19)
    const inward = outward.clone().negate()
    const walkHeading = landing.clone().sub(walk[0]).projectOnPlane(normal).normalize()
    push(steps, 'walk', walk, walkTime, walkHeading)
    if (den) {
      const points = [landing, contact, anchors.rest]
      push(steps, 'enter', points, 1.25, inward)
      push(steps, 'settle', [anchors.rest], .95, outward)
      push(returnSteps, 'wake', [anchors.rest], .47, outward)
      push(returnSteps, 'exit', [...points].reverse(), 1.20, outward)
    } else {
      const jumps = site.actions.map(([from, to]) => {
        const a = anchors[from], b = anchors[to]
        const elevation = b.clone().sub(a).dot(normal)
        const forward = b.clone().sub(a).projectOnPlane(normal).normalize()
        // Rise ahead of the leading paws. The landing lip is the top of the hop.
        const peak = elevation + .017
        const points = Array.from({length: 33}, (_, i) => {
          const t = i / 32
          const along = MathUtils.smoothstep(t, .16, .92)
          const rise = t < .49
            ? peak * MathUtils.smoothstep(t, 0, .49)
            : MathUtils.lerp(peak, elevation, MathUtils.smoothstep(t, .49, 1))
          return a.clone().lerp(b, along).addScaledVector(normal, rise - elevation * along)
        })
        return {b, forward, points, duration: .39 + elevation * .62}
      })
      for (const [i, hop] of jumps.entries()) {
        push(steps, 'jump', hop.points, hop.duration, hop.forward)
        push(steps, 'balance', [hop.b], i === jumps.length - 1 ? .62 : .24, hop.forward)
      }
      let heading = jumps.at(-1).forward
      for (const hop of [...jumps].reverse()) {
        const back = hop.forward.clone().negate()
        push(returnSteps, 'turn', [hop.b], .33, back)
        // Reuse the checked path, with a shorter push off before dropping to the lower step.
        push(returnSteps, 'drop', [...hop.points].reverse(), hop.duration, back)
        heading = back
      }
      push(returnSteps, 'balance', [landing], .22, heading)
    }
    push(returnSteps, 'walk', [...walk].reverse(), walkTime, walkHeading.clone().negate())
    return {facilityId: id, scale, steps, returnSteps}
  })
}
