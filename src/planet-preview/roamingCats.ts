import { Object3D, Vector3 } from 'three'
import { activityProgress, createActivityCat } from './catActivity'
import { applyCatBreed, catSizes, NPC_CAT_BREEDS } from './catBreeds'
import catScale from './cat-scale.json' with { type: 'json' }
import type { CatStep, RoamingCatLink, RoamingCats } from './types'

const clearance = .26

function heading(points: number[][], start: number, end: number) {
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

function conflicts(path: readonly number[][], occupied: readonly number[][]) {
  const a = path[0], b = occupied[0]
  const limit = clearance * clearance
  // Bounds reject distant routes before testing their swept positions.
  for (let axis = 0; axis < 3; axis++) {
    const x = path.at(-1)![axis], y = occupied.at(-1)![axis]
    if (Math.min(a[axis], x) > Math.max(b[axis], y) + clearance + .025 ||
        Math.min(b[axis], y) > Math.max(a[axis], x) + clearance + .025) return false
  }
  return path.some(p => occupied.some(q =>
    (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 < limit,
  ))
}

export function roamingGraph(config: RoamingCats): RoamingCatLink[][] {
  const graph: RoamingCatLink[][] = Array.from({ length: config.nodes }, () => [])
  for (const { from, to, points, duration } of config.edges) {
    graph[from].push({ to, points, duration })
    graph[to].push({ to: from, points: [...points].reverse(), duration })
  }
  return graph
}

export function createRoamingCats(model: Object3D, config: RoamingCats, random = Math.random) {
  const graph = roamingGraph(config)
  const nodePoint = (id: number) => graph[id][0].points[0]
  const starts: number[] = []
  const actors = NPC_CAT_BREEDS.map((breed, index) => {
    const preferred = config.starts[index] ?? []
    const safe = (id: number) => starts.every(other => !conflicts([nodePoint(id)], [nodePoint(other)]))
    const options = preferred.filter(safe)
    const from = randomItem(options.length ? options : graph.map((_, id) => id).filter(safe), random)
    starts.push(from)
    const root = applyCatBreed(model.clone(true), breed)
    root.traverse(part => { part.userData.pickKind = 'scenic-cats' })
    const cat = createActivityCat(root)
    const facing = heading(graph[from][0].points, 0, 1)
    const position = nodePoint(from)
    const idle = stand(position, facing, random() * .6)
    return {
      from, to: from, previous: -1, steps: [idle], reserved: [position], started: 0,
      duration: idle.duration, facing, cat, destination: -1,
      distances: new Map<number, number>(), scale: config.scale * catScale.factor * catSizes[breed],
    }
  })
  let updatedAt = -1

  function update(time: number) {
    if (updatedAt === time) return
    updatedAt = time
    actors.forEach(actor => {
      if (time >= actor.started + actor.duration) {
        const prior = actor.steps.at(-1)!.points
        if (prior.length > 1) actor.facing = heading(prior, Math.max(0, prior.length - 4), prior.length - 1)
        actor.previous = actor.to !== actor.from ? actor.from : actor.previous
        actor.from = actor.to
        actor.started = time
        if (actor.destination === actor.from || !actor.distances.size) {
          const options = [...distancesFrom(graph, actor.from)].filter(([, distance]) => distance >= 5)
          actor.destination = randomItem(options.length ? options : [[actor.from, 0]], random)[0]
          actor.distances = distancesFrom(graph, actor.destination)
        }
        const options = graph[actor.from].filter(link =>
          actors.every(other => other === actor || !conflicts(link.points, other.reserved)),
        )
        const scored = options.map(link => ({
          link, score: (actor.distances.get(link.to) ?? graph.length) + (link.to === actor.previous ? 1.8 : 0) + random() * 1.7,
        })).sort((a, b) => a.score - b.score)
        const next = scored[0]?.link
        if (!next) {
          const point = nodePoint(actor.from)
          const idle = stand(point, actor.facing, .35 + random() * .55)
          actor.steps = [idle]
          actor.duration = idle.duration
          actor.reserved = [point]
        } else {
          const facing = heading(next.points, 0, 1)
          const turn = stand(next.points[0], facing, .36 + random() * (random() < .19 ? 2.4 : .55))
          const leg: CatStep = { kind: 'walk', points: next.points, facing, followPath: true, duration: next.duration * (.84 + random() * .42) }
          actor.to = next.to
          actor.steps = [turn, leg]
          actor.duration = turn.duration + leg.duration
          actor.reserved = next.points
        }
      }
      const pose = activityProgress(actor.steps, time - actor.started)
      actor.cat.pose(actor.steps, actor.scale, pose.index, pose.fraction, actor.facing)
    })
  }

  return { roots: actors.map(actor => actor.cat.root), update, positions: () => actors.map(actor => actor.cat.root.position.toArray()) }
}
