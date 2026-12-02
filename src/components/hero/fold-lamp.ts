import { useEffect, useMemo } from "react"
import * as THREE from "three"

/**
 * The searchlight itself: one rigged lamp that only exists while the camera is going to a searchlight. The twelve
 * BeaconLight nodes are just places on the moving ground; whichever one the camera picks receives this lamp.
 *
 * The authored "Fold" clip runs from the standing lamp to nothing (top segments first), so the reveal plays it
 * backwards: the lamp grows from its base.
 */

/** Where the lever turns, in the lamp's space. It turns about x. */
const LEVER_PIVOT = new THREE.Vector3(-0.715, 1.004, 0.157)

/** How far in from the lever's tip its knob reaches, in the lamp's units. */
const KNOB_SIZE = 0.12

/** The middle of the knob, in the lever's own space: the part of the mesh farthest round from the pivot. */
function leverKnob(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position"), point = new THREE.Vector3()
  const reach = (i: number) => { point.fromBufferAttribute(position, i); return Math.hypot(point.y - LEVER_PIVOT.y, point.z - LEVER_PIVOT.z) }
  let tip = 0
  for (let i = 0; i < position.count; i++) tip = Math.max(tip, reach(i))
  const knob = new THREE.Box3()
  for (let i = 0; i < position.count; i++) if (reach(i) > tip - KNOB_SIZE) knob.expandByPoint(point)
  return knob.getCenter(new THREE.Vector3())
}

/** The standing lamp's bounds in a BeaconLight's space. The camera frames this, so the framing holds still while the lamp unfolds. */
const LAMP_BOUNDS = new THREE.Box3(new THREE.Vector3(-0.801, 0, -0.773), new THREE.Vector3(0.801, 1.898, 0.773))
export const lampBounds = (place: THREE.Object3D, box: THREE.Box3) => box.copy(LAMP_BOUNDS).applyMatrix4(place.matrixWorld)

export function useFoldLamp(scene: THREE.Group, animations: THREE.AnimationClip[]) {
  const lamp = useMemo(() => {
    const rig = scene.getObjectByName("Rig_Spotlight")!
    rig.visible = false
    // A skinned mesh's resting bounds say nothing about its pose.
    rig.traverse(object => { object.frustumCulled = false })
    const clip = animations.find(animation => animation.name === "Fold")!
    // The first key is the standing lamp, the end of the clip is fully folded.
    const standing = Math.min(...clip.tracks.map(track => track.times[0]))
    const mixer = new THREE.AnimationMixer(rig)
    const action = mixer.clipAction(clip)
    action.loop = THREE.LoopOnce
    action.clampWhenFinished = true
    // The rig has no pull in it. Once the lamp stands, a still copy of the lever on its own pivot takes over: at that pose
    // it matches the rigged one exactly, and it can be turned.
    const rigged = rig.getObjectByName("SpotFold_Lever") as THREE.SkinnedMesh
    let pivot = rig.getObjectByName("LeverPivot")
    if (!pivot) {
      pivot = new THREE.Group()
      pivot.name = "LeverPivot"
      pivot.position.copy(LEVER_PIVOT)
      const still = new THREE.Mesh(rigged.geometry, rigged.material)
      still.name = "LeverStill"
      still.position.copy(LEVER_PIVOT).negate()
      still.frustumCulled = false
      pivot.add(still)
      rig.add(pivot)
    }
    const hinge = pivot, still = hinge.getObjectByName("LeverStill") as THREE.Mesh
    return {
      rig,
      /** The standing lamp's bounds, in the rig's space. */
      bounds: LAMP_BOUNDS,
      body: rig.getObjectByName("SpotFold_Body") ?? null,
      /** The lever of the standing lamp, and the way to pull it (radians). */
      lever: still,
      knob: leverKnob(still.geometry),
      turn(angle: number) { hinge.rotation.x = angle },
      /** Stand the lamp at `place` (moved by `offset`, in the place's space), `amount` unfolded: 0 = gone, 1 = standing. */
      pose(place: THREE.Object3D | null, offset: THREE.Vector3, amount: number) {
        rig.visible = !!place && amount > 0
        const standingUp = amount >= 1
        hinge.visible = standingUp
        rigged.visible = !standingUp
        if (!standingUp) hinge.rotation.x = 0
        if (!place) return
        if (rig.parent !== place) place.add(rig)
        rig.position.copy(offset)
        action.play()
        action.paused = true
        action.time = THREE.MathUtils.lerp(clip.duration, standing, amount)
        mixer.update(0)
        rig.updateWorldMatrix(false, true)
      },
      dispose() { mixer.stopAllAction(); rig.visible = false; scene.add(rig) },
    }
  }, [scene, animations])
  useEffect(() => () => lamp.dispose(), [lamp])
  return lamp
}
