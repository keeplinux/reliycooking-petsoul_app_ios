import { MathUtils, Object3D, Vector3 } from 'three'
import { activityProgress, createActivityCat } from './catActivity'
import { applyCatBreed, catSizes, NPC_CAT_BREEDS } from './catBreeds'
import catScale from './cat-scale.json' with { type: 'json' }
import type { CatStep, RoamingCatLink, RoamingCats } from './types'

const clearance = .26

function heading(points: number[][], start: number, end: number): number[] {
  return new Vector3().fromArray(points[end]).sub(new Vector3().fromArray(points[start])).normalize().toArray()
}

function randomItem<T>(items: T[], random: () => number) {
  return items[Math.floor(random() * items.length)]
}

function distancesFrom(graph: RoamingCatLink[][], start: number) {
  const distances = new Map([[start, 0]])
  const queue = [start]
  for (const node of queue) {
    for (const { to } of graph[node]) {
      if (distances.has(to)) continue
      distances.set(to, distances.get(node)! + 1)
      queue.push(to)
    }
  }
  return distances
}

function stand(point: number[], facing: number[], duration: number): CatStep {
  return { kind: 'turn', points: [point], facing, duration }
}

function conflicts(path: readonly number[][], occupied: readonly number[][], margin = clearance) {
  const limit = margin * margin
  // Use the full curve, including the return trip at a river bank.
  for (let axis = 0; axis < 3; axis++) {
    let low = Infinity, high = -Infinity
    for (const p of path) {
      low = Math.min(low, p[axis])
      high = Math.max(high, p[axis])
    }
    if (occupied.every(q => q[axis] < low - margin) || occupied.every(q => q[axis] > high + margin)) return false
  }
  return path.some(p => occupied.some(q =>
    (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 < limit,
  ))
}

// Integrate a moving turn in the local tangent plane. Blend back onto the
// route after the bend so its height, destination and exit tangent are kept.
function bend(path: number[][], facing: number[], tight = false) {
  const start = new Vector3().fromArray(path[0])
  const up = start.clone().normalize()
  const initial = new Vector3().fromArray(facing).projectOnPlane(up).normalize()
  const ahead = new Vector3().fromArray(path[Math.min(2, path.length - 1)]).sub(start).projectOnPlane(up).normalize()
  const angle = Math.atan2(new Vector3().crossVectors(initial, ahead).dot(up), initial.dot(ahead))
  const sharpness = Math.abs(angle) / Math.PI
  if (sharpness < .035) return { points: path, sharpness }
  const end = new Vector3().fromArray(path.at(-1)!)
  const length = start.distanceTo(end)
  const arc = Math.min(.48, (tight ? .022 : .032 + .03 * sharpness) / length)
  const count = Math.max(48, Math.ceil(12 / arc), path.length - 1)
  const current = start.clone(), offset = new Vector3(), direction = new Vector3()
  const guide = new Vector3(), next = new Vector3()
  const points = [path[0]]
  for (let i = 1; i < count; i++) {
    const t = i / count
    const u = t * (path.length - 1)
    const k = Math.floor(u)
    guide.fromArray(path[k]).lerp(next.fromArray(path[k+1]), u-k)
    if ((i-.5)/count <= arc) {
      const yaw = angle * ((i-.5)/count / arc)
      current.addScaledVector(direction.copy(initial).applyAxisAngle(up, yaw), length / count)
      offset.subVectors(current, guide).projectOnPlane(up)
    }
    const radius = guide.length()
    guide.addScaledVector(offset, 1 - MathUtils.smoothstep(t, arc, .97)).setLength(radius)
    points.push(guide.toArray())
  }
  points.push(path.at(-1)!)
  // Leave time for small paw steps on a tight reversal. Accelerate gently
  // as the cat straightens, instead of racing around a short arc.
  const portion = Math.max(arc, .14 + .39 * sharpness)
  const timed = [points[0]]
  for (let i = 1; i < count; i++) {
    const t = i / count
    const after = Math.max(0, (t - portion) / (1 - portion))
    const ramp = after < .28 ? after * after / .56 : after - .14
    const distance = t * arc / portion + (1 - arc / portion) * ramp / .86
    const u = distance * count, k = Math.floor(u)
    timed.push(guide.fromArray(points[k]).lerp(next.fromArray(points[k+1]), u-k).toArray())
  }
  timed.push(points[count])
  return { points: timed, sharpness }
}

export function roamingGraph(config: RoamingCats): RoamingCatLink[][] {
  const graph: RoamingCatLink[][] = Array.from({ length: config.nodes }, () => [])
  for (const { from, to, points, duration } of config.edges) {
    graph[from].push({ to, points, duration })
    graph[to].push({ to: from, points: [...points].reverse(), duration })
  }
  return graph
}

const NPC_CAT_IDS = ['npc-siamese', 'npc-shorthair', 'npc-cow'] as const

export function createRoamingCats(model: Object3D, config: RoamingCats, random = Math.random) {
  const graph = roamingGraph(config)
  const nodePoint = (id: number) => graph[id][0].points[0]
  // Pick a connected patch each session. Never move cats across disconnected
  // islands of the navigation graph or through blocked terrain to meet up.
  const points = graph.map((_, id) => new Vector3().fromArray(nodePoint(id)))
  const spacing = (a: number, b: number) => points[a].distanceTo(points[b])

  function hasExits(group: number[]) {
    return group.every(id => graph[id].some(link =>
      group.every(other => id === other || !conflicts(link.points, [nodePoint(other)])),
    ))
  }
  const groups: number[][] = []
  const preferred = randomItem(config.starts, random)
  for (const a of preferred) {
    const nearby = [...distancesFrom(graph, a).keys()].filter(id => spacing(a,id) >= clearance && spacing(a,id) < .49)
    for (const b of nearby) for (const c of nearby) {
      if (b >= c || spacing(b,c) < clearance || spacing(b,c) >= .49) continue
      const group = [a,b,c]
      // Adjacent cul-de-sacs can leave two cats blocking each other's only exit.
      if (hasExits(group)) groups.push(group)
    }
  }
  const starts = groups.length ? randomItem(groups, random) : config.starts.map(ids => ids[0])
  function makeActor(root: Object3D, from: number, index: number, size: number) {
    const cat = createActivityCat(root)
    const facing = heading(graph[from][0].points, 0, 1)
    const delay = index * .37 + random() * .21
    const tempo = [.92, 1.09, 1][index % 3] * (.97 + random() * .06)
    return { from, to: from, previous: -1, facing, cat, tempo, started: 0, until: delay,
      steps: [stand(nodePoint(from), facing, delay)], reserved: [nodePoint(from)],
      stride: { phase: random() * Math.PI * 2, pace: 2.2 * tempo, time: 0, room: .021, speed: 0 },
      wasWalking: false, restSince: 0, playUntil: 0, reach: 0, scale: config.scale * catScale.factor * size }
  }
  const actors = NPC_CAT_BREEDS.map((breed, index) => {
    const root = applyCatBreed(model.clone(true), breed)
    const id = NPC_CAT_IDS[index]
    root.traverse(part => {
      part.userData.pickKind = 'resident'
      part.userData.target = { kind: 'pet', id }
    })
    return makeActor(root, starts[index], index, catSizes[breed])
  })
  type Actor = typeof actors[number]
  let updatedAt = -1, playAt = 5 + random()*4, bankAt = 2
  let waterNear: ((p: Vector3) => Vector3 | undefined) | undefined
  // Each connected area has a separate goal. Additional pets can join a
  // nearby game without making the original trio wait for another island.
  const goals = new Map<number, { goal: number; distances: Map<number,number> }>()
  const area = new Map<number,number>()
  for (const id of graph.keys()) {
    if (!area.has(id)) for (const node of distancesFrom(graph, id).keys()) area.set(node, id)
  }
  const trio = actors.slice()
  const companions = (actor: Actor) => trio.includes(actor) ? trio : actors.filter(a => area.get(a.to) === area.get(actor.to))

  const fixed: number[][] = []
  const cluster = distancesFrom(graph, starts[0])
  // Place each model on a tested walkable node. Reserve the complete path
  // of moving cats, including their approach to the bank.
  function setResidents(pets: Object3D[], devices: Object3D[], route: number[][], station: Vector3) {
    actors.splice(NPC_CAT_BREEDS.length)
    fixed.length = 0
    if (pets.length || devices.length) fixed.push(station.toArray(), ...route)
    const available = points.map((point, i) => ({ i, distance: point.distanceTo(station) }))
      .filter(({ i, distance }) => distance > .35 && !conflicts([nodePoint(i)], route))
    function reserve(cat: boolean) {
      const candidates = available.filter(({ i }) => clear(undefined, [nodePoint(i)]))
      const ranked = candidates.length ? candidates : available
      const origin = points[actors[0].to]
      const cost = (item: typeof ranked[number]) => cat
        ? points[item.i].distanceTo(origin) + (cluster.has(item.i) ? 0 : 5)
        : item.distance + (cluster.has(item.i) ? 5 : 0)
      const id = ranked.sort((a,b) => cost(a)-cost(b))[0]?.i ?? 0
      const index = available.findIndex(node => node.i === id)
      if (index >= 0) available.splice(index, 1)
      return id
    }
    for (const device of devices) {
      const id = reserve(false)
      fixed.push(nodePoint(id))
      device.position.copy(points[id])
      device.quaternion.setFromUnitVectors(new Vector3(0,1,0), points[id].clone().normalize())
    }
    for (const root of pets) {
      const actor = makeActor(root, reserve(true), actors.length, 1)
      actor.started = actor.restSince = Math.max(0, updatedAt)
      actor.until += actor.started
      actor.cat.pose(actor.steps, actor.scale, 0, 0)
      actors.push(actor)
    }
  }

  function schedule(actor: Actor, time: number, steps: CatStep[], reserved: number[][]) {
    actor.steps = steps
    actor.reserved = reserved
    actor.started = time
    actor.until = time + steps.reduce((sum, step) => sum + step.duration, 0)
  }

  function clear(actor: Actor | undefined, path: number[][]) {
    if (fixed.length && conflicts(path, fixed)) return false
    return actors.every(other => {
      if (other === actor) return true
      return !conflicts(path, other.reserved, other.playUntil ? clearance + other.reach : .248)
    })
  }

  function visitBank(actor: Actor, time: number) {
    if (!waterNear || time < bankAt) return false
    const origin = points[actor.from]
    const shore = waterNear(origin)
    if (!shore) return false
    const normal = shore.clone().sub(origin).normalize()
    const bank = shore.clone().addScaledVector(normal, -.057)
    const edge = bank.toArray()
    const line = [nodePoint(actor.from), edge]
    const approach = bend(line, actor.facing)
    const path = [...approach.points]
    for (let i = 1; i <= 12; i++) path.push(bank.clone().lerp(origin, i / 12).toArray())
    if (!clear(actor, path)) return false
    const facing = normal.toArray()
    const duration = 1 / actor.tempo
    schedule(actor, time, [
      { kind: 'walk', points: approach.points, facing, followPath: true, duration: duration + .4 * approach.sharpness },
      stand(edge, facing, .8 + random() * .4),
      { kind: 'walk', points: [edge, line[0]], facing, duration },
    ], path)
    bankAt = time + 32
    return true
  }

  // Reserve only this cat's next path. A companion can start another stride
  // while the first is still walking, resting, playing or investigating water.
  function plan(actor: Actor, time: number) {
    const prior = actor.steps.at(-1)!
    actor.wasWalking = prior.kind === 'walk'
    actor.facing = prior.followPath
      ? heading(prior.points, Math.max(0, prior.points.length - 3), prior.points.length - 1) : prior.facing
    if (actor.from !== actor.to) {
      actor.previous = actor.from
      actor.restSince = time
    }
    actor.from = actor.to
    actor.stride.phase += 2 * Math.PI * actor.stride.pace * prior.duration
    const here = nodePoint(actor.from)
    const rest = (seconds: number) => schedule(actor, time, [stand(here, actor.facing, seconds)], [here])
    if (actor.playUntil > time) {
      const friends = actors.filter(other => other !== actor && other.playUntil)
      const friend = friends.sort((a,b) => spacing(a.to,actor.to) - spacing(b.to,actor.to))[0]
      if (!friend) { actor.playUntil = 0; return rest(.35) }
      const look = points[friend.to].clone().sub(points[actor.from]).normalize().toArray()
      // A playmate may still be rounding the corner. Keep the whole incoming
      // path clear, including the sideways step before the first pounce.
      let room = .04
      const sample = new Vector3()
      for (const other of actors) {
        if (actor === other) continue
        const available = (spacing(actor.from, other.to) - clearance) * .42
        room = Math.min(room, available)
        for (const p of other.reserved) {
          const gap = points[actor.from].distanceTo(sample.fromArray(p)) - .245
          room = Math.min(room, gap - (other.steps.length === 2 ? other.reach : 0))
        }
      }
      actor.reach = Math.max(0, room)
      actor.stride.room = actor.reach
      const approach = (.65 + random() * .34) / actor.tempo
      schedule(actor, time, [stand(here, look, approach), stand(here, look, Math.max(.6, actor.playUntil-time-approach))], [here])
      return
    }
    actor.playUntil = 0
    if (visitBank(actor, time)) return
    if (prior.followPath && time < playAt && random() < .22) return rest(.36 + random() * 1.2)
    const group = companions(actor)
    const region = area.get(actor.from)!
    let destination = goals.get(region)
    if (!destination || group.some(a => a.to === destination?.goal)) {
      const options = [...distancesFrom(graph, actor.from)].filter(([, d]) => d >= 4)
      const goal = options.length ? randomItem(options, random)[0] : actor.from
      destination = { goal, distances: distancesFrom(graph, goal) }
      goals.set(region, destination)
    }
    const { distances } = destination
    const options = graph[actor.from].flatMap(link => {
      const spread = Math.max(...group.map(a => a === actor ? 0 : Math.max(spacing(link.to, a.from), spacing(link.to, a.to))))
      if ((spread > .82 && trio.includes(actor)) || actors.some(other => other !== actor && spacing(link.to,other.to) < clearance)) return []

      // Give a companion waiting in a cul-de-sac priority on its exit.
      for (const other of actors) {
        if (other === actor || other.from !== other.to || time - other.restSince < 2 || other.playUntil) continue
        if (!graph[other.from].some(exit => !conflicts(exit.points, [nodePoint(link.to)]))) return []
      }
      const path = bend(link.points, actor.facing)
      const score = (distances.get(link.to) ?? 0) + (link.to === actor.previous ? 1.4 : 0)
        + path.sharpness * 1.72 + random() * 2.1 + spread * (time >= playAt && time < playAt + 10 ? 32 : 3)
      return [{ ...path, link, score }]
    }).sort((a,b) => a.score - b.score)
    const next = options.find(option => clear(actor, option.points))
      ?? options.map(option => ({ ...option, ...bend(option.link.points, actor.facing, true) }))
        .find(option => clear(actor, option.points))
    if (!next) return rest(.18 + random() * .44)
    const speed = actor.tempo * (.89 + random() * .22)
    actor.to = next.link.to
    const duration = (next.link.duration + next.sharpness * .46) / speed
    actor.stride.pace = 2.2 * speed * (1 - .12 * next.sharpness)
    const facing = heading(next.link.points, 0, 1)
    schedule(actor, time, [{ kind: 'walk', points: next.points, facing, followPath: true, duration }], next.points)
  }

  function update(time: number) {
    if (updatedAt === time) return
    if (updatedAt < 0) {
      // Asset loading can finish after the simulation clock has started.
      for (const actor of actors) {
        actor.started = actor.restSince = time
        actor.until += time
      }
      playAt += time
      bankAt += time
    }
    updatedAt = time
    const radius = time < playAt + 8 ? .47 : time < playAt + 16 ? .57 : .69
    if (time >= playAt && trio.every(a => a.steps.length === 1 && trio.every(b => spacing(a.to, b.to) <= radius))) {
      for (const actor of actors) {
        if (trio.includes(actor) || trio.some(other => spacing(actor.to, other.to) < radius)) {
          actor.playUntil = Math.max(time, actor.until) + 2.7 + random() * 1.6
        }
      }
      playAt = time + 26 + 18 * random()
    }
    actors.forEach((actor, index) => {
      if (time >= actor.until) plan(actor, time)
      const elapsed = time - actor.started
      const pose = activityProgress(actor.steps, elapsed)
      const step = actor.steps[pose.index]
      const ramp = MathUtils.smoothstep(pose.fraction * step.duration, 0, .14)
      const previous = pose.index ? actor.steps[pose.index-1].kind === 'walk' : actor.wasWalking
      actor.stride.speed = MathUtils.lerp(Number(previous), Number(step.kind === 'walk'), ramp)
      actor.stride.time = time * actor.tempo + index * 1.8
      actor.cat.pose(actor.steps, actor.scale, pose.index, pose.fraction, actor.facing, actor.stride)
      if (actor.playUntil && actor.steps.length === 2 && pose.index === 1) {
        actor.cat.play((elapsed - actor.steps[0].duration) * actor.tempo, index, actor.reach, pose.fraction)
      }
    })
  }
  return {
    roots: actors.map(actor => actor.cat.root),
    npcs: NPC_CAT_IDS.map((id, index) => ({ id, root: trio[index].cat.root })),
    get cats() { return actors.map(actor => actor.cat) }, update, setResidents,
    setWaterProbe(probe: typeof waterNear) { waterNear = probe },
    playing: () => actors.some(a => a.playUntil > 0 && a.steps.length === 2),
    positions: () => actors.map(actor => actor.cat.root.position.toArray()),
  }
}
