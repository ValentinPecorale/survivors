/* Frame-loop state and Three.js objects are mutable render-loop resources (as in searchlights.tsx). */
/* eslint-disable react-hooks/immutability */
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef } from "react"
import * as THREE from "three"
import { useDotGrid } from "../dot-grid"
import { clearScreen } from "./lens-screen"
import { playLeverSound, preloadLeverSound } from "./sound"
import type { ModelSettings } from "./live-settings"

/** The authored pull (the BeaconLever clip's first cycle), one key per 1/24s, in degrees: down, a beat, and a spring back. */
const PULL = [0, 4.47, 16, 29.02, 40.39, 45.18, 45.18, 40.39, 28.36, 14.71, 3.19, -1.91, -1.28, 0]
const FPS = 24
export const PULL_SECONDS = (PULL.length - 1) / FPS
/**
 * What the light does on a pull, in seconds from the click, from the panel's numbers: it stays on for `leverLightDelay`,
 * goes out once for `leverLightOff`, and comes back. The defaults keep it dark exactly while the lever swings.
 */
function lightPlan(s: ModelSettings) {
  const offAt = s.leverLightDelay, backAt = offAt + s.leverLightOff
  return {
    /** The lever can be pulled again once the swing and the light are both done. (No screen reel: the screen keeps the skull.) */
    end: Math.max(PULL_SECONDS, backAt),
    dark: (time: number) => time >= offAt && time < backAt,
  }
}

/** The lever is thin, so its hit area is never smaller than this, in px. */
const MIN_TARGET = 44

const pullAngle = (seconds: number) => {
  const at = Math.min(PULL.length - 1, Math.max(0, seconds * FPS)), key = Math.floor(at)
  return THREE.MathUtils.degToRad(THREE.MathUtils.lerp(PULL[key], PULL[Math.min(PULL.length - 1, key + 1)], at - key))
}

/** The marker's square (Figma 461:1034), in px. It sits centred on the knob, with "pull" under it. */
const MARK_SIZE = 35
const MARKUP = '<span class="lever-mark" aria-hidden="true"><span class="lever-mark-square"><i></i><i></i><i></i><i></i></span><span class="lever-mark-label">pull</span></span>'

/** Once the marker is up, the pointer may stray this far outside the searchlight before it goes, in px. */
const HOVER_SLACK = 12

/**
 * Makes the lamp's lever clickable. A real button follows it on screen, which gives it the pointer cursor, keyboard
 * access and a name for screen readers without any 3D picking. The button itself is invisible; inside it, the marker
 * frames the lever's knob, and rides it through a pull. The marker is part of the button, so pressing either one pulls.
 *
 * The whole searchlight pulls too: over it the cursor is a hand, the marker shows, and a click pulls (the marker is
 * always there where there is no pointer to hover with: globals.css). Nothing is laid over the lamp for this, so the 3D
 * scene underneath still gets the pointer it reacts to.
 */
export function useLeverControl(lever: { object: THREE.Object3D; knob: THREE.Vector3; device: THREE.Object3D; bounds: THREE.Box3; turn: (angle: number) => void }, settings: ModelSettings) {
  const canvas = useThree(state => state.gl.domElement)
  const button = useRef<HTMLButtonElement | null>(null)
  // The pull itself, so Contact can pull the lever on its own (searchlights.tsx).
  const pullRef = useRef<() => void>(() => {})
  // The panel's latest numbers, for the click handler and the frame loop. A pull keeps the plan it started with.
  const latest = useRef(settings)
  useEffect(() => { latest.current = settings }, [settings])
  const state = useMemo(() => ({ plan: null as ReturnType<typeof lightPlan> | null, ready: false, interactive: false, time: -1, area: { left: 0, top: 0, right: 0, bottom: 0 }, held: false, home: { x: 0, y: 0 }, box: new THREE.Box3(), point: new THREE.Vector3() }), [])

  useEffect(() => {
    const element = document.createElement("button")
    element.type = "button"
    element.className = "lever-button"
    element.setAttribute("aria-label", "Pull the searchlight lever")
    element.innerHTML = MARKUP
    element.hidden = true
    // Starts a pull. Clicks only start one while the lever is offered to the user (`interactive`); Contact starts its own.
    const start = () => {
      if (!state.ready || state.time >= 0) return
      state.time = 0
      // A marker that is up stays up for the whole pull, though it swings out from under the pointer.
      state.held = element.hasAttribute("data-near")
      const s = latest.current
      state.plan = lightPlan(s)
      if (s.leverSound) playLeverSound(s.leverVolume, s.leverSoundDelay, s.leverSoundSpeed)
    }
    const pull = () => { if (state.interactive) start() }
    pullRef.current = start
    element.addEventListener("click", pull)
    // A click or tap anywhere on the searchlight. Anything that is a control of its own keeps its click.
    const onLamp = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("button, a, input, select, textarea, label, .properties-panel")) return
      const { left, top, right, bottom } = state.area
      if (event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom) pull()
    }
    window.addEventListener("click", onLamp)
    document.body.appendChild(element)
    button.current = element
    preloadLeverSound()
    return () => { window.removeEventListener("click", onLamp); document.documentElement.classList.remove("lever-hover"); element.remove(); button.current = null; clearScreen() }
  }, [state])
  // The dots inside the marker: the same grid as the rest of the site (declared after the button, which it needs).
  useDotGrid(button)

  // Where the mouse is. A finger is not a hover.
  const pointer = useRef<{ x: number; y: number; free: boolean } | null>(null)
  useEffect(() => {
    // `free`: not over some other control, which would keep the click.
    const move = (event: PointerEvent) => { pointer.current = event.pointerType === "touch" ? null : { x: event.clientX, y: event.clientY, free: !(event.target instanceof Element && event.target.closest("button:not(.lever-button), a, input, select, textarea, label, .properties-panel")) } }
    const gone = () => { pointer.current = null }
    window.addEventListener("pointermove", move, { passive: true })
    document.documentElement.addEventListener("pointerleave", gone)
    return () => { window.removeEventListener("pointermove", move); document.documentElement.removeEventListener("pointerleave", gone) }
  }, [])

  /** Centres the marker's square on the knob as it is posed this frame, from where the button rests. */
  const placeMark = (element: HTMLElement, camera: THREE.Camera, moving: boolean) => {
    // The lever has just been turned, and the renderer has not caught up yet.
    lever.object.updateWorldMatrix(true, false)
    const frame = canvas.getBoundingClientRect()
    state.point.copy(lever.knob).applyMatrix4(lever.object.matrixWorld).project(camera)
    let x = frame.left + (state.point.x + 1) / 2 * frame.width - MARK_SIZE / 2, y = frame.top + (1 - state.point.y) / 2 * frame.height - MARK_SIZE / 2
    // At rest on whole px, so the half-px frame and its corner points stay crisp. Moving, on fractions, so it glides.
    if (!moving) { x = Math.round(x); y = Math.round(y) }
    const mark = element.firstElementChild as HTMLElement
    mark.style.transform = `translate(${x - state.home.x}px, ${y - state.home.y}px)`
  }

  // Priority 0.6: after the camera has been posed, so the button sits where the lever is drawn.
  useFrame(({ camera }, delta) => {
    // The view has moved on: drop the pull in progress.
    if (state.time >= 0 && !state.ready) { state.time = -1; lever.turn(0) }
    if (state.time >= 0 && state.plan) {
      state.time += Math.min(delta, 0.05)
      lever.turn(state.time < PULL_SECONDS ? pullAngle(state.time) : 0)
      if (state.time >= state.plan.end) state.time = -1
    }
    const element = button.current
    if (!element) return
    // Not on the frame the button appears: the marker needs to be there, unseen, to fade in from.
    // The button (and its marker) is there only while the user is offered the lever: resting at the searchlight.
    const shown = state.ready && state.interactive
    const appearing = element.hidden && shown
    if (element.hidden === shown) element.hidden = !shown
    // The searchlight's outline on screen: the box round its standing bounds, a little wider once the pointer is in.
    const slack = element.hasAttribute("data-near") ? HOVER_SLACK : 0, area = state.area
    if (shown) {
      const frame = canvas.getBoundingClientRect(), { min, max } = lever.bounds
      area.left = area.top = Infinity; area.right = area.bottom = -Infinity
      for (let corner = 0; corner < 8; corner++) {
        state.point.set(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z).applyMatrix4(lever.device.matrixWorld).project(camera)
        const px = frame.left + (state.point.x + 1) / 2 * frame.width, py = frame.top + (1 - state.point.y) / 2 * frame.height
        area.left = Math.min(area.left, px - slack); area.right = Math.max(area.right, px + slack)
        area.top = Math.min(area.top, py - slack); area.bottom = Math.max(area.bottom, py + slack)
      }
    } else { area.left = area.top = 0; area.right = area.bottom = -1 }
    const at = pointer.current
    // The marker counts too, as "pull" reaches past the lamp.
    const over = shown && !appearing && !!at && at.free && (element.matches(":hover") || (at.x >= area.left && at.x <= area.right && at.y >= area.top && at.y <= area.bottom))
    const near = over || (shown && state.time >= 0 && state.held)
    if (element.hasAttribute("data-near") !== near) element.toggleAttribute("data-near", near)
    // The hand cursor, only while a click would pull.
    const hand = near && state.time < 0
    if (document.documentElement.classList.contains("lever-hover") !== hand) document.documentElement.classList.toggle("lever-hover", hand)
    // No hand cursor while a pull is running (globals.css).
    if (element.hasAttribute("data-pulling") !== state.time >= 0) element.toggleAttribute("data-pulling", state.time >= 0)
    if (!shown) return
    // The button keeps to the lever's resting place while it moves; the marker, inside it, goes with the knob.
    if (state.time >= 0) { placeMark(element, camera, true); return }
    state.box.setFromObject(lever.object)
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    const frame = canvas.getBoundingClientRect()
    for (let corner = 0; corner < 8; corner++) {
      state.point.set(corner & 1 ? state.box.max.x : state.box.min.x, corner & 2 ? state.box.max.y : state.box.min.y, corner & 4 ? state.box.max.z : state.box.min.z).project(camera)
      const x = frame.left + (state.point.x + 1) / 2 * frame.width, y = frame.top + (1 - state.point.y) / 2 * frame.height
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
    const width = Math.max(MIN_TARGET, right - left), height = Math.max(MIN_TARGET, bottom - top)
    element.style.transform = `translate(${(left + right - width) / 2}px, ${(top + bottom - height) / 2}px)`
    element.style.width = `${width}px`
    element.style.height = `${height}px`
    state.home.x = (left + right - width) / 2
    state.home.y = (top + bottom - height) / 2
    placeMark(element, camera, false)
  }, 0.6)

  return useMemo(() => ({
    /** `ready`: the camera rests on the finished chrome lamp, so a pull can run. `interactive`: the user is offered the lever
     *  (the scroll route's stop at the searchlight): its marker shows on hover and a click pulls. */
    setReady(ready: boolean, interactive = true) { state.ready = ready; state.interactive = ready && interactive },
    /** Pulls the lever on its own (Contact does this once on arrival), marker or not. Ignored while not ready or mid-pull. */
    pull() { pullRef.current() },
    /** True from the click until the pull is over. */
    get pulling() { return state.time >= 0 },
    /** True while a pull has the searchlight dark. */
    get lightOut() { return state.time >= 0 && !!state.plan?.dark(state.time) },
  }), [state])
}
