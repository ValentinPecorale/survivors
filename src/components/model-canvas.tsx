/* HDR maps, materials, the mixer and the render loop are mutable Three.js resources. */
/* eslint-disable react-hooks/immutability */
"use client"

import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber"
import { useGLTF } from "@react-three/drei"
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react"
import * as THREE from "three"
import { HDRLoader } from "three/addons/loaders/HDRLoader.js"
import { clone } from "three/addons/utils/SkeletonUtils.js"
import { studioNormalization } from "./hero/chrome-environment"
import { useGradientSettings } from "./gradient-settings"

/**
 * A project's own animated 3D model in its panel (project-detail.tsx): the eagle (eagle.glb, one skinned mesh of 2.6k
 * vertices, one 8.7 s flight loop), the shark (shark.glb, 42k vertices, a 7 s swim cruise), any other .glb with a clip.
 * It is drawn in the tiger's chrome: opaque, colour #fff, roughness 0.04, metalness 1, lit by the same studio HDR, the
 * same irradiance normalisation and alignment, and the same white key light (the skull's standalone-canvas recipe,
 * skull-canvas.tsx, so it also follows the chrome settings in the panel). The file's own material is replaced entirely,
 * nothing of it is kept.
 *
 * The canvas is a STAGE: it covers the whole panel and never changes size while the panel's text opens and closes. The
 * picture the eagle belongs to (target) does change size then, so every frame the model is scaled and placed to follow
 * that box: its flight envelope (the union of its box over the whole loop, measured once) is the largest that fits the
 * picture, in both width and height, and is centred on it. No drawing buffer is rebuilt during the animation, so the size change is perfectly smooth, and the stage
 * being panel-wide means a tilted wing is never cut off.
 *
 * It is seen as the pose says (side-on by default) and tilts to follow the cursor anywhere on the page: up to 17 degrees about the vertical
 * (left and right) and 11 about the horizontal (up and down), eased with a 0.2 s time constant. The loop runs only while
 * the panel is on screen (active); a still (freeze) draws one frame.
 */
const STUDIO_URL = "/environments/studio_small_03_1k.hdr"
const CAMERA_FOV = 20
const CAMERA_DISTANCE = 19
/** The flight's envelope as a share of the room the picture gives it (1 = it touches the picture's edge). */
const FILL = 1
const TILT_YAW = 0.3, TILT_PITCH = 0.2, TILT_EASE = 0.2
const WORLD_HEIGHT = 2 * CAMERA_DISTANCE * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2))

export type EaglePose = [number, number, number] // radians about x, y, z
/** Turns the file's own heading: a quarter turn about Y shows a model that faces the camera or flies across it side-on. */
export const MODEL_POSE: EaglePose = [0, Math.PI / 2, 0]

/**
 * Follows the picture: scales the model so its envelope is as tall as the picture's box, and moves it so the envelope's
 * centre is on the box's centre. Both boxes are read from the page each time, so this is right at every moment of the
 * panel's size animation.
 */
function follow(placed: THREE.Group | null, envelope: { width: number; height: number } | null, picture: HTMLElement | null, stage: HTMLElement) {
  const box = picture?.getBoundingClientRect()
  if (!placed || !envelope || !box || !box.height) return
  const area = stage.getBoundingClientRect()
  if (!area.height) return
  const perPixel = WORLD_HEIGHT / area.height // world units per CSS pixel at the model's depth
  // The largest the flight's envelope can be and still fit the picture, whatever its shape (a tall bird or a long fish).
  placed.scale.setScalar(FILL * Math.min(box.height / Math.max(0.0001, envelope.height), box.width / Math.max(0.0001, envelope.width)) * perPixel)
  placed.position.set(((box.left + box.width / 2) - (area.left + area.width / 2)) * perPixel, -((box.top + box.height / 2) - (area.top + area.height / 2)) * perPixel, 0)
}

type Props = { url: string; clip?: string; target: RefObject<HTMLElement | null>; pose?: EaglePose; active?: boolean; freeze?: number; onReady: () => void }

function Model({ url, clip: clipName, target, pose = MODEL_POSE, active = true, freeze, onReady }: Props) {
  const { scene: shared, animations } = useGLTF(url)
  // One skinned scene cannot be in two canvases: clone it with its skeleton (geometry stays shared).
  const scene = useMemo(() => clone(shared), [shared])
  const texture = useLoader(HDRLoader, STUDIO_URL)
  const normalization = useMemo(() => studioNormalization(texture), [texture])
  const settings = useGradientSettings()
  const { size, invalidate, gl } = useThree()
  // place (position and scale, follows the picture) > tilt (the cursor) > turn (the pose, offset by the envelope's centre) > model
  const place = useRef<THREE.Group>(null)
  const tilt = useRef<THREE.Group>(null)
  const turn = useRef<THREE.Group>(null)
  const envelope = useRef<{ width: number; height: number; center: THREE.Vector3 } | null>(null)
  const cursor = useRef({ x: 0, y: 0 })
  const eased = useRef({ x: 0, y: 0 })
  const mixer = useMemo(() => new THREE.AnimationMixer(scene), [scene])
  const clip = animations.find(animation => animation.name === clipName) ?? animations[0] ?? null
  const alignment = useMemo(() => new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(26.4), THREE.MathUtils.degToRad(-71.8), THREE.MathUtils.degToRad(37.4), "XYZ")).invert(), [])
  const studio = useMemo(() => new THREE.Quaternion(), [])
  const axis = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const material = useMemo(() => {
    texture.mapping = THREE.EquirectangularReflectionMapping
    // Opaque and two-sided (the wings are thin sheets), with no map: the chrome replaces the file's blended material.
    return new THREE.MeshPhysicalMaterial({ envMap: texture, side: THREE.DoubleSide, transparent: false, opacity: 1 })
  }, [texture])

  useLayoutEffect(() => {
    scene.traverse(object => { if (object instanceof THREE.Mesh) { object.material = material; object.frustumCulled = false } })
    return () => material.dispose()
  }, [scene, material])

  useLayoutEffect(() => {
    material.color.set(settings.skullColor)
    material.roughness = settings.skullRoughness
    material.metalness = settings.skullMetalness
    material.envMapIntensity = settings.skullLight * normalization
    studio.setFromAxisAngle(axis, THREE.MathUtils.degToRad(settings.skullStudioRotation)).premultiply(alignment)
    material.envMapRotation.setFromQuaternion(studio)
    invalidate()
  }, [material, normalization, alignment, studio, axis, invalidate, settings.skullColor, settings.skullRoughness, settings.skullMetalness, settings.skullLight, settings.skullStudioRotation])

  // The flight's envelope, measured once: the bird's box over 36 poses of the loop, in the turned frame.
  useLayoutEffect(() => {
    const placed = place.current, turned = turn.current
    if (!placed || !turned) return
    placed.scale.setScalar(1); placed.position.set(0, 0, 0); tilt.current?.rotation.set(0, 0, 0)
    turned.rotation.set(...pose); turned.position.set(0, 0, 0)
    const action = clip ? mixer.clipAction(clip) : null
    action?.play()
    const box = new THREE.Box3()
    const steps = clip ? 36 : 1
    for (let i = 0; i < steps; i++) {
      mixer.setTime(clip ? clip.duration * i / steps : 0)
      placed.updateMatrixWorld(true)
      scene.traverse(object => { if (object instanceof THREE.SkinnedMesh) object.skeleton.update() })
      box.expandByObject(turned, true)
    }
    const center = box.getCenter(new THREE.Vector3())
    const extent = box.getSize(new THREE.Vector3())
    envelope.current = { width: extent.x, height: extent.y, center }
    turned.position.copy(center).negate()
    mixer.setTime(freeze ?? 0)
    follow(placed, envelope.current, target.current, gl.domElement)
    invalidate()
    onReady()
  }, [pose, scene, mixer, clip, freeze, gl, target, invalidate, onReady])
  // Resized (the window): the stage's own size changed.
  useLayoutEffect(() => { follow(place.current, envelope.current, target.current, gl.domElement); invalidate() }, [size.width, size.height, gl, target, invalidate])

  useEffect(() => {
    if (freeze !== undefined) return
    const move = (event: PointerEvent) => { cursor.current.x = event.clientX / window.innerWidth * 2 - 1; cursor.current.y = event.clientY / window.innerHeight * 2 - 1 }
    const leave = () => { cursor.current.x = 0; cursor.current.y = 0 }
    window.addEventListener("pointermove", move, { passive: true })
    document.documentElement.addEventListener("pointerleave", leave)
    return () => { window.removeEventListener("pointermove", move); document.documentElement.removeEventListener("pointerleave", leave) }
  }, [freeze])

  // Switching on (the panel came into view) starts the frames again.
  useLayoutEffect(() => { if (active) invalidate() }, [active, invalidate])

  // Playing: advance the flight, follow the picture and the cursor, and ask for the next frame, only while on screen.
  useFrame((_, delta) => {
    if (!active || freeze !== undefined) return
    const dt = Math.min(delta, 0.1)
    mixer.update(dt)
    follow(place.current, envelope.current, target.current, gl.domElement)
    // Cursor right turns the near side right; cursor below tips it down. Both about the bird's own centre.
    const k = 1 - Math.exp(-dt / TILT_EASE)
    eased.current.x += (cursor.current.y * TILT_PITCH - eased.current.x) * k
    eased.current.y += (cursor.current.x * TILT_YAW - eased.current.y) * k
    tilt.current?.rotation.set(eased.current.x, eased.current.y, 0)
    invalidate()
  })

  return <group ref={place}><group ref={tilt}><group ref={turn}><primitive object={scene} /></group></group></group>
}

/** still keeps the drawing buffer so the canvas can be read back (the poster picture); dpr overrides the 1 to 1.5 cap. */
export function ModelCanvas({ still = false, dpr, ...props }: Props & { still?: boolean; dpr?: number }) {
  return (
    <Canvas flat frameloop="demand" dpr={dpr ?? [1, 1.5]} camera={{ fov: CAMERA_FOV, position: [0, 0, CAMERA_DISTANCE], near: 0.1, far: 80 }}
      gl={{ alpha: true, antialias: true, powerPreference: "low-power", preserveDrawingBuffer: still }}
      style={{ width: "100%", height: "100%", pointerEvents: "none" }}>
      <directionalLight color="#ffffff" intensity={1} position={[-5, 5, 7.07]} />
      <Model {...props} />
    </Canvas>
  )
}
