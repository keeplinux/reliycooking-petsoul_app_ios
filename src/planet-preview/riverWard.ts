import * as T from 'three'
import type { createActivityCat } from './catActivity'
import { pawSurface, sandTracks } from './pawSurface'

type Cat = ReturnType<typeof createActivityCat>

export function createRiverWard(planet: T.Group, mount: HTMLElement) {
  const surface = pawSurface(planet)
  const tracks = sandTracks(planet)
  const ringMaterial = new T.MeshBasicMaterial({color: '#ffe8a1', transparent: true, depthWrite: false, side: T.DoubleSide})
  const ring = new T.Mesh(new T.RingGeometry(.075,.081,48),ringMaterial)
  ring.raycast = () => {}
  ring.visible = false
  planet.add(ring)
  const text = document.createElement('div')
  text.className = 'planet-lab__ward'
  text.dataset.testid = 'river-ward'
  text.textContent = '法阵保护中，防止饮用户外水'
  text.hidden = true
  mount.appendChild(text)
  const up = new T.Vector3(), out = new T.Vector3(0,0,1)
  const projected = new T.Vector3(), toEye = new T.Vector3()
  const toe = new T.Vector3(), foot = new T.Vector3(), hit = new T.Vector3(), direction = new T.Vector3()
  const previous = new WeakMap<Cat, { stride: number; wet: boolean }>()
  let since = -Infinity, lastCat = -Infinity, lastCheck = -Infinity
  let source: 'finger' | 'cat' | undefined

  function trigger(local: T.Vector3, from: 'finger' | 'cat') {
    const now = performance.now()
    if (from === 'cat') {
      if (now-lastCat < 4000 || now-since < 2200) return
      lastCat = now
    }
    since = now
    source = from
    up.copy(local).normalize()
    ring.position.copy(local).addScaledVector(up,.012)
    ring.quaternion.setFromUnitVectors(out,up)
  }

  function contact(cat: Cat, time: number) {
    const { root, contact } = cat
    const state = previous.get(cat) ?? { stride: -1, wet: false }
    previous.set(cat,state)
    if (!root.visible || contact.bridge) {
      state.wet = false
      state.stride = -1
      return
    }
    const stride = Math.floor((contact.phase + Math.PI/2)/Math.PI)
    const landed = contact.walking && stride !== state.stride
    state.stride = contact.walking ? stride : -1
    let wet = false
    direction.set(0,0,1).applyQuaternion(root.quaternion)
    contact.paws.forEach((paw,k) => {
      const joint = paw?.parent
      const index = paw?.geometry.userData.padIndex
      if (!joint || !paw || index === undefined) return
      paw.getVertexPosition(index,foot)
      paw.localToWorld(foot)
      planet.worldToLocal(foot)
      paw.getVertexPosition(paw.geometry.userData.toeIndex,toe)
      planet.worldToLocal(toe.applyMatrix4(paw.matrixWorld))
      if (surface(foot,true,.024,hit) || surface(toe,true,.024,hit)) {
        wet = true
        if (!state.wet) trigger(hit,'cat')
        return
      }
      if (!landed || (k === 0 || k === 3) !== (stride % 2 === 1)) return
      const sand = surface(foot,false,.037,hit)
      if (sand) tracks.stamp(hit,sand,direction,time,root.scale.x*.074)
    })
    state.wet = wet
  }

  function update(camera: T.Camera, time: number, main: Cat | undefined, friends: Cat[], reduced: boolean) {
    if (time-lastCheck >= .055) {
      lastCheck = time
      if (main) contact(main,time)
      for (const cat of friends) contact(cat,time)
      tracks.update(time)
    }
    const age = (performance.now()-since)/1000
    ring.visible = age < 1.45
    if (age >= 2.2) {
      if (!text.hidden) text.hidden = true
      return
    }
    ring.scale.setScalar(reduced ? 1 : .35+age*1.12)
    ringMaterial.opacity = .86*(1-T.MathUtils.smoothstep(age,.25,1.45))
    ring.getWorldPosition(projected)
    toEye.copy(camera.position).sub(projected)
    const behind = toEye.dot(projected) <= 0
    projected.project(camera)
    if (behind || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.z) > 1) {
      text.hidden = true
      return
    }
    const x = (1+projected.x)*mount.clientWidth*.5
    const y = (1-projected.y)*mount.clientHeight*.5
    if (text.hidden) text.hidden = false
    text.style.left = Math.min(mount.clientWidth-120,Math.max(120,x))+'px'
    text.style.top = Math.max(54,y-32-(reduced ? 0 : 13*age))+'px'
    text.style.opacity = String(1-T.MathUtils.smoothstep(age,1.48,2.2))
  }

  return {
    tap(point: T.Vector3) { trigger(point,'finger') },
    shore(p: T.Vector3) {
      const edge = new T.Vector3()
      return surface(p,true,.181,edge) ? edge : undefined
    },
    update,
    stats() { return { pawPrints: tracks.count(), riverWard: text.hidden ? undefined : source } },
    dispose() {
      tracks.dispose()
      text.remove()
      ring.removeFromParent()
      ring.geometry.dispose()
      ringMaterial.dispose()
    },
  }
}
