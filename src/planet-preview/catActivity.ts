import { MathUtils, Matrix4, Mesh, Object3D, Quaternion, Vector3 } from 'three'
import catScale from './cat-scale.json' with { type: 'json' }
import type { CatStep } from './types'

type Stride = { phase: number; pace: number; time: number; room: number; speed: number }

const PAWS = ['front_left', 'front_right', 'back_left', 'back_right']

export function createActivityCat(root: Object3D) {
  const body = root.getObjectByName('cat_body')
  const head = root.getObjectByName('head_pivot')
  const tail = root.getObjectByName('tail_pivot')
  const legs = PAWS.map(name => root.getObjectByName('leg_' + name))
  const paws = legs.map(leg => leg?.children.find(child => child instanceof Mesh))
  const contact = { paws, walking: false, bridge: false, phase: 0 }
  const position = new Vector3(), normal = new Vector3(), forward = new Vector3(), side = new Vector3()
  const previousHeading = new Vector3(), rotation = new Matrix4(), destination = new Quaternion()

  const ahead = new Vector3(), behind = new Vector3()
  function sample(path: number[][], at: number, result: Vector3) {
    const u = MathUtils.clamp(at, 0, path.length - 1)
    const base = Math.floor(u)
    return result.fromArray(path[base]).lerp(side.fromArray(path[Math.min(base + 1, path.length - 1)]), u - base)
  }

  // Round a shared walking waypoint across both steps. Keep bridge ends,
  // landings and shelter entrances on their exact authored paths.
  const corner = new Vector3()
  function roundCorner(a: CatStep | undefined, b: CatStep | undefined, seconds: number) {
    if (a?.kind !== 'walk' || b?.kind !== 'walk' || !a.followPath || !b.followPath) return false
    const span = Math.min(.41, .4 * a.duration, .4 * b.duration)
    if (Math.abs(seconds) > span) return false
    corner.fromArray(b.points[0])
    if (corner.distanceToSquared(side.fromArray(a.points.at(-1)!)) > 1e-6) return false
    sample(a.points, (a.points.length - 1) * (1 - span / a.duration), behind)
    sample(b.points, (b.points.length - 1) * span / b.duration, ahead)
    const u = .5 + .5 * seconds / span
    const radius = position.length()
    behind.lerp(corner, u)
    ahead.lerp(corner, 1-u)
    position.copy(behind).lerp(ahead, u).setLength(radius)
    normal.copy(position).normalize()
    forward.subVectors(ahead, behind).projectOnPlane(normal).normalize()
    return true
  }

  const pose = (steps: CatStep[], scale: number, index: number, fraction: number, initialFacing?: number[], stride?: Stride) => {
    const step = steps[index]
    const t = MathUtils.clamp(fraction, 0, 1)
    const along = t * (step.points.length - 1)
    const i = Math.floor(along)
    position.fromArray(step.points[i]).lerp(normal.fromArray(step.points[Math.min(i + 1, step.points.length - 1)]), along - i)
    normal.copy(position).normalize()
    const priorStep = steps[index - 1]
    const priorFacing = priorStep?.facing ?? initialFacing ?? step.facing
    previousHeading.fromArray(priorFacing)
    if (priorStep?.followPath) {
      const previous = priorStep.points
      previousHeading.fromArray(previous[previous.length - 1])
        .sub(side.fromArray(previous[Math.max(previous.length - 4, 0)]))
    }
    previousHeading.projectOnPlane(normal).normalize()
    const rounded = !stride && (roundCorner(priorStep, step, t * step.duration)
      || roundCorner(step, steps[index+1], (t - 1) * step.duration))
    if (rounded) previousHeading.copy(forward)
    else if (step.followPath) {
      // Interpolate the tangent between samples, including on tight bends.
      const look = stride ? 1.35 : 2.5
      sample(step.points, along + look, ahead)
      sample(step.points, along - look, behind)
      forward.subVectors(ahead, behind).projectOnPlane(normal).normalize()
      if (!priorStep && !initialFacing) previousHeading.copy(forward)
    } else forward.fromArray(step.facing).projectOnPlane(normal).normalize()
    const airborne = step.kind === 'jump' || step.kind === 'drop'
    const turnWindow = step.followPath ? (stride ? .06 : Math.min(.38, .24 / step.duration)) : airborne ? .29 : .92
    const blend = MathUtils.smoothstep(t, 0, turnWindow)
    const turn = Math.atan2(side.crossVectors(previousHeading, forward).dot(normal), previousHeading.dot(forward))
    const stepping = (step.kind === 'turn' || step.kind === 'wake') && Math.abs(turn) > .065
    if (stepping) {
      // Step around the anchor on narrow ledges or while facing a playmate.
      // Both endpoints stay at the authored landing, even on a half-turn.
      const reach = Math.min(stride?.room ?? .021, scale * .04) * Math.sin(Math.abs(turn) * .5)
      const arc = Math.PI * blend
      ahead.subVectors(previousHeading, forward).normalize()
      side.crossVectors(normal, ahead)
      position.addScaledVector(ahead, reach * Math.sin(arc))
        .addScaledVector(side, Math.sign(turn) * reach * .31 * Math.sin(2 * arc))
    }
    forward.copy(previousHeading).applyAxisAngle(normal, turn * blend)
    side.crossVectors(normal, forward)
    destination.setFromRotationMatrix(rotation.makeBasis(side, normal, forward))
    root.quaternion.copy(destination)

    const walking = step.kind === 'walk' || step.kind === 'bridge'
      || (step.followPath && (step.kind === 'enter' || step.kind === 'exit'))
    const priorTime = !stride && step.followPath ? steps.slice(0,index).reduce((sum, prior) => sum + prior.duration, 0) : 0
    const pace = stride?.pace ?? 2.25
    const envelopes = step.followPath
      ? MathUtils.smoothstep(priorTime + t * step.duration, 0, .17)
        * (index === steps.length - 1 ? MathUtils.smoothstep(1 - t, 0, .18) : 1)
      : Math.sin(t * Math.PI)
    contact.walking = !!walking
    contact.bridge = step.kind === 'bridge' || airborne
    contact.phase = (stride?.phase ?? 0) + 2 * Math.PI * pace * (priorTime + t * step.duration)
    const amplitude = Math.max(stride?.speed ?? (walking ? envelopes : 0), stepping ? .6 * Math.sin(blend * Math.PI) : 0)
    const walk = Math.sin(contact.phase) * amplitude
    const jump = airborne ? Math.sin(t * Math.PI) : 0
    const reclining = step.kind === 'settle' || step.kind === 'wake'
    const tucking = reclining ? MathUtils.smoothstep(step.kind === 'wake' ? 1 - t : t, 0, .65) : 0
    let crouch = 0
    if (step.kind === 'enter') crouch = MathUtils.smoothstep(t, 0, .35) * .42
    if (step.kind === 'exit') crouch = MathUtils.smoothstep(1 - t, 0, .35) * .42
    if (reclining) crouch = .42 + (step.grassShelter ? .15 : .08) * tucking
    root.scale.set(scale, scale * (1 - crouch), scale)
    const studio = paws.every(paw => paw?.geometry.morphAttributes.position?.length === 2)
    const swing = Math.cos(contact.phase) * amplitude
    root.position.copy(position).addScaledVector(normal, studio ? .002 : .002 + .006 * catScale.factor * Math.abs(walk))
    legs.forEach((leg, k) => {
      if (!leg) return
      if (studio) {
        leg.rotation.set(0, 0, 0)
        const weights = paws[k]!.morphTargetInfluences!
        const diagonal = k === 0 || k === 3 ? 1 : -1
        const outward = k < 2 ? 1 : -1
        weights[0] = diagonal * walk + outward * (.95 * jump + .55 * tucking)
        weights[1] = Math.max(0, diagonal * swing) ** 2 + .6 * jump + .85 * tucking
        return
      }
      leg.rotation.x = (k === 0 || k === 3 ? 1 : -1) * walk * .50
        + (k < 2 ? -.46 : .40) * jump + (k < 2 ? -.78 : .90) * tucking
      leg.rotation.z = (k % 2 ? .30 : -.30) * tucking
    })
    if (body) body.position.y = (studio ? -.009 : -.024) * tucking
    if (head) {
      const glance = stride ? (.17 - .125 * stride.speed) * Math.sin(stride.time * 1.56) : 0
      let lead = turn * (1 - blend) * .4
      if (stride && step.followPath) {
        const lookAt = along + (step.points.length - 1) * .16 / step.duration
        if (lookAt < step.points.length - 1) {
          sample(step.points, lookAt, ahead).sub(position).projectOnPlane(normal).normalize()
          lead = Math.atan2(side.crossVectors(forward, ahead).dot(normal), forward.dot(ahead)) * Math.min(1, t * 12)
        }
      }
      head.rotation.y = MathUtils.clamp(lead, -.36, .36) + glance
      head.rotation.z = 0
      head.position.y = .187 - .016 * crouch - (step.grassShelter ? .051 : .033) * tucking
      head.rotation.x = .09 * walk - .23 * jump + .12 * crouch + .09 * tucking
    }
    if (tail) {
      tail.rotation.x = .62 * crouch + .23 * jump - (step.grassShelter ? 1.35 * tucking : 0)
      tail.rotation.z = .20 * walk + (stride ? .16 * Math.sin(stride.time * 2.3) : 0)
    }
    root.visible = true
  }
  const play = (seconds: number, index: number, reach: number, fraction: number) => {
    const phase = seconds * 5.5 + index * 2.09
    const envelope = MathUtils.smoothstep(fraction, 0, .1) * MathUtils.smoothstep(1 - fraction, 0, .12)
    const bounce = Math.max(0, Math.sin(phase)) ** 2 * envelope
    const paw = legs[(Math.floor(phase / (2 * Math.PI)) + index) % 2]
    if (paw) paw.rotation.x -= bounce * 1.15
    if (head) head.rotation.z = .19 * Math.cos(phase) * envelope
    if (tail) tail.rotation.z += .45 * Math.sin(phase) * envelope
    root.position.addScaledVector(normal, bounce * .018).addScaledVector(forward, bounce * reach)
    root.rotateX(-.22 * bounce)
  }
  return { root, pose, contact, play }
}

export function activityProgress(steps: CatStep[], elapsed: number) {
  for (let index = 0; index < steps.length; index++) {
    const duration = steps[index].duration
    if (elapsed < duration) return { index, fraction: elapsed / duration, done: false }
    elapsed -= duration
  }
  return { index: steps.length - 1, fraction: 1, done: true }
}
