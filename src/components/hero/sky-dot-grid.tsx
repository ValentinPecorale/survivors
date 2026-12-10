"use client"

import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useRef } from "react"
import * as THREE from "three"
import { setSkyPose } from "./dot-layer"
import { lightTarget } from "./light-target"
import { skyLook } from "./sky-look"

/** Hangs the dot grid (dot-layer.ts) in the sky: reports how far the camera still is from the end of its turn. */
export function SkyDotGrid({ enabled }: { enabled: boolean }) {
  const gl = useThree(state => state.gl)
  const scratch = useRef({ turn: new THREE.Quaternion(), matrix: new THREE.Matrix4() })

  useEffect(() => () => setSkyPose(null), [])

  // Priority 0.6: after the camera has been posed for this frame (0.5), so the dots never trail it.
  useFrame(({ camera }) => {
    if (!enabled || !lightTarget.active || skyLook.target <= 0) { setSkyPose(null); return }
    const lens = (camera as THREE.PerspectiveCamera).projectionMatrix.elements
    const { turn, matrix } = scratch.current
    turn.copy(camera.quaternion).invert().multiply(lightTarget.skyQuat)
    // Snap to no rotation once the turn is complete, so the landing is exact.
    if (lightTarget.look >= 0.999) turn.identity()
    setSkyPose({ lens: [lens[0], lens[5], lens[8], lens[9]], turn: matrix.makeRotationFromQuaternion(turn).elements, frame: gl.domElement.getBoundingClientRect() })
  }, 0.6)

  return null
}
