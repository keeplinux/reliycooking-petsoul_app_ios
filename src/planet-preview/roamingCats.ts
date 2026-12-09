import { Object3D, Vector3 } from 'three'
import { activityProgress, createActivityCat } from './catActivity'
import { applyCatBreed, catSizes, NPC_CAT_BREEDS } from './catBreeds'
import catScale from './cat-scale.json'
import type { CatStep, RoamingCatLink, RoamingCats } from './types'

function heading(points: number[][], start: number, end: number) {
  return new Vector3().fromArray(points[end]).sub(new Vector3().fromArray(points[start])).normalize().toArray()
}

function randomItem<T>(items: T[], random: () => number) {
  return items[Math.floor(random() * items.length)]
}

function walk(link: RoamingCatLink, random: () => number): CatStep {
  return {
    kind: 'walk', points: link.points, duration: link.duration * (.84 + random() * .42),
    facing: heading(link.points, 0, 1), followPath: true,
  }
}

export function createRoamingCats(model: Object3D, config: RoamingCats, random = Math.random) {
  const actors = NPC_CAT_BREEDS.map((breed, index) => {
    const area = config.areas[index]
    const from = Math.floor(random() * area.length)
    const edge = randomItem(area[from], random)
    const leg = walk(edge, random)
    const root = applyCatBreed(model.clone(true), breed)
    root.traverse(part => { part.userData.pickKind = 'scenic-cats' })
    const cat = createActivityCat(root)
    return {
      area, from, to: edge.to, steps: [leg],
      started: -random() * leg.duration, duration: leg.duration,
      facing: leg.facing, cat, scale: config.scale * catScale.factor * catSizes[breed],
    }
  })
  let updatedAt = -1

  function update(time: number) {
    if (updatedAt === time) return
    updatedAt = time
    actors.forEach(actor => {
      const { steps } = actor
      if (time >= actor.started + actor.duration) {
        const prior = steps[steps.length - 1].points
        const options = actor.area[actor.to]
        const alternatives = options.filter(link => link.to !== actor.from)
        const next = randomItem(alternatives.length ? alternatives : options, random)
        const leg = walk(next, random)
        const turn: CatStep = { kind: 'turn', points: [leg.points[0]], facing: leg.facing, duration: .48 + random() * 1.55 }
        actor.facing = heading(prior, Math.max(0, prior.length - 4), prior.length - 1)
        actor.started += actor.duration
        actor.duration = turn.duration + leg.duration
        actor.from = actor.to
        actor.to = next.to
        actor.steps = [turn, leg]
      }
      const pose = activityProgress(actor.steps, time - actor.started)
      actor.cat.pose(actor.steps, actor.scale, pose.index, pose.fraction, actor.facing)
    })
  }

  return { roots: actors.map(actor => actor.cat.root), update, positions: () => actors.map(actor => actor.cat.root.position.toArray()) }
}
