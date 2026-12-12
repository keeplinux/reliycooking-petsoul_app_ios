import { MathUtils, Matrix4, Mesh, Object3D, Quaternion, Vector3 } from 'three'
import catScale from './cat-scale.json' with { type: 'json' }
import type { CatStep } from './types'

const PAWS = ['front_left', 'front_right', 'back_left', 'back_right']

export function createActivityCat(root: Object3D) {
  const body = root.getObjectByName('cat_body')
  const head = root.getObjectByName('head_pivot')
  const tail = root.getObjectByName('tail_pivot')
  const legs = PAWS.map(name => root.getObjectByName('leg_' + name))
  const paws = legs.map(leg => leg?.children.find(child => child instanceof Mesh))
  const position = new Vector3(), normal = new Vector3(), forward = new Vector3(), side = new Vector3()
  const previousHeading = new Vector3(), rotation = new Matrix4(), destination = new Quaternion()

  const pose = (steps: CatStep[], scale: number, index: number, fraction: number, initialFacing?: number[]) => {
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
    if (step.followPath) {
      // Look along the route through the next few footfalls to keep bends smooth.
      forward.fromArray(step.points[Math.min(i + 3, step.points.length - 1)])
        .sub(side.fromArray(step.points[Math.max(i - 2, 0)]))
      forward.projectOnPlane(normal).normalize()
      if (!steps[index - 1]) previousHeading.copy(forward)
    } else forward.fromArray(step.facing).projectOnPlane(normal).normalize()
    const airborne = step.kind === 'jump' || step.kind === 'drop'
    const turnWindow = step.followPath ? Math.min(.38, .24 / step.duration) : airborne ? .29 : .76
    const blend = MathUtils.smoothstep(t, 0, turnWindow)
    const turn = Math.atan2(side.crossVectors(previousHeading, forward).dot(normal), previousHeading.dot(forward))
    forward.copy(previousHeading).applyAxisAngle(normal, turn * blend)
    side.crossVectors(normal, forward)
    destination.setFromRotationMatrix(rotation.makeBasis(side, normal, forward))
    root.quaternion.copy(destination)

    const walking = step.kind === 'walk' || step.kind === 'bridge'
      || (step.followPath && (step.kind === 'enter' || step.kind === 'exit'))
    const priorTime = step.followPath ? steps.slice(0,index).reduce((sum, prior) => sum + prior.duration, 0) : 0
    const pace = 2.25
    const envelopes = step.followPath
      ? MathUtils.smoothstep(priorTime + t * step.duration, 0, .17)
        * (index === steps.length - 1 ? MathUtils.smoothstep(1 - t, 0, .18) : 1)
      : Math.sin(t * Math.PI)
    const walk = walking ? Math.sin(2 * Math.PI * pace * (priorTime + t * step.duration)) * envelopes : 0
    const jump = airborne ? Math.sin(t * Math.PI) : 0
    const reclining = step.kind === 'settle' || step.kind === 'wake'
    const tucking = reclining ? MathUtils.smoothstep(step.kind === 'wake' ? 1 - t : t, 0, .65) : 0
    let crouch = 0
    if (step.kind === 'enter') crouch = MathUtils.smoothstep(t, 0, .35) * .42
    if (step.kind === 'exit') crouch = MathUtils.smoothstep(1 - t, 0, .35) * .42
    if (reclining) crouch = .42 + (step.grassShelter ? .15 : .08) * tucking
    root.scale.set(scale, scale * (1 - crouch), scale)
    const studio = paws.every(paw => paw?.geometry.morphAttributes.position?.length === 2)
    const swing = walking ? Math.cos(2 * Math.PI * pace * (priorTime + t * step.duration)) * envelopes : 0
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
      head.position.y = .187 - .016 * crouch - (step.grassShelter ? .051 : .033) * tucking
      head.rotation.x = .09 * walk - .23 * jump + .12 * crouch + .09 * tucking
    }
    if (tail) {
      tail.rotation.x = .62 * crouch + .23 * jump - (step.grassShelter ? 1.35 * tucking : 0)
      tail.rotation.z = .20 * walk
    }
    root.visible = true
  }
  return { root, pose }
}

export function activityProgress(steps: CatStep[], elapsed: number) {
  for (let index = 0; index < steps.length; index++) {
    const duration = steps[index].duration
    if (elapsed < duration) return { index, fraction: elapsed / duration, done: false }
    elapsed -= duration
  }
  return { index: steps.length - 1, fraction: 1, done: true }
}
