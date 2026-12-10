/**
 * The hero camera has three views along one scroll axis:
 *
 *   scroll up   ← SKY  ·  SIDE (start)  ·  ZENITH →  scroll down (scrollCamera in card-settings.ts, with the About card)
 *
 * The sky is a pitch about the camera's own horizontal axis, applied last on top of the framing. `target` is the position on the
 * sky half of the axis (0 = side view, 1 = sky). Scrolling drives it 1:1 like the zenith side; Contact sends it there on a slower glide.
 * Mutable on purpose, like scrollCamera: no React render per frame.
 */
export const skyLook = {
  /** 0 = side view, 1 = looking at the sky. */
  target: 0,
  /** Where the camera is now, following `target`. */
  progress: 0,
  /** How far the camera pitches up at 1. 68° clears the tree line and leaves the horizon just out of frame. */
  pitchDeg: 68,
  /** Follow time constant while Contact / Home move it: ~95% of the way in 3τ ≈ 1.5s, a head lifting. */
  glideSeconds: 0.5,
  /** Follow time constant while scrolling: ~90ms, only enough to smooth wheel notches (same as the card scrub). */
  scrubSeconds: 0.09,
  /** Which constant is live. */
  scrubbing: false,
  /** The step the user has asked for: 0 side view, 1 the searchlight (camera on the lamp, chrome revealed), 2 the sky (lamp lit, camera on the projection). */
  want: 0 as 0 | 1 | 2,
  /** Leaving was asked for by navigation (Home, Esc, a section): skip the retrace and go straight back. */
  skip: false,
  /** The user is resting at the searchlight (the scroll route's stop), not passing through it on the way to or from a page. */
  stop: false,
  /** A section projection uses the same camera journey without opening Contact. */
  section: false,
  /** The journey was started by the Contact button (not the scroll route): the lever pulls itself on arrival. */
  auto: false,
  /** The camera has arrived at the searchlight and the lamp is ready (searchlights.tsx, every frame). */
  atSearchlight: false,
  /** The step up to the sky stays locked until this time (ms, performance.now): a pause after arriving, renewed by every
   *  scroll up that comes in while locked, so scrolling on from the hero never carries past the searchlight. */
  heldUntil: 0,
}

import { useSyncExternalStore } from "react"
import { setHeroCopyHidden } from "./hero-copy-state"

/** The navbar shows Contact as the current place for as long as the sky view is up (target > 0), so it re-renders when that flips. */
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(listener => listener())
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
/** Contact is current while the sky view is up, but not while the user rests at the searchlight on the scroll route. */
export const useSkyActive = () => useSyncExternalStore(subscribe, () => skyLook.target > 0 && !skyLook.section, () => false)
/** The searchlight lets the sky view go once the way back has finished (see searchlights.tsx). */
export function releaseSkyLook() { skyLook.scrubbing = false; skyLook.target = 0; skyLook.section = false; skyLook.stop = false; emit() }

/** Navigation and Contact: straight to the sky (every step plays in order) or straight back, no retrace. */
export const setSkyLook = (on: boolean) => {
  if (on) setHeroCopyHidden(true)
  else if (!skyLook.section && skyLook.progress <= 0.001) setHeroCopyHidden(false)
  skyLook.scrubbing = false; skyLook.target = on ? 1 : 0
  skyLook.want = on ? 2 : 0; skyLook.skip = !on
  skyLook.stop = false
  skyLook.auto = on
  skyLook.section = false
  emit()
}
/** Contact: open the sky, or (if it is already open as Contact) go back. From the searchlight stop it carries on up to the sky. */
export const toggleSkyLook = () => setSkyLook(!(skyLook.target > 0.5 && !skyLook.section))
export const skyLooking = () => skyLook.target > 0
/** The user is on Contact. A section page borrows the same camera journey (`section`), and that is not Contact. */
export const onContact = () => !skyLook.section && skyLook.want > 0

/**
 * One scroll gesture = one step. Up: side view -> searchlight -> sky. Down retraces it: sky -> searchlight -> side view.
 * The camera and the effects play the way back in reverse order (see searchlights.tsx, which lets `target` go once the last effect has reversed).
 * Returns whether the gesture was taken.
 */
export function stepSkyView(direction: 1 | -1) {
  skyLook.stop = false
  skyLook.auto = false
  if (direction > 0) {
    setHeroCopyHidden(true)
    skyLook.skip = false; skyLook.scrubbing = false
    skyLook.want = Math.min(2, skyLook.want + 1) as 1 | 2
    skyLook.target = 1
    emit()
    return true
  }
  if (skyLook.target === 0) return false
  skyLook.skip = false
  skyLook.want = Math.max(0, skyLook.want - 1) as 0 | 1
  return true
}

/** Advance toward the target by `delta` seconds; returns the amount (0..1). */
export function stepSky(delta: number, instant: boolean) {
  if (instant) skyLook.progress = skyLook.target
  else {
    const tau = skyLook.scrubbing ? skyLook.scrubSeconds : skyLook.glideSeconds
    skyLook.progress += (skyLook.target - skyLook.progress) * (1 - Math.exp(-Math.min(delta, 0.1) / tau))
    if (Math.abs(skyLook.target - skyLook.progress) < 0.0005) skyLook.progress = skyLook.target
  }
  return skyLook.progress
}

/**
 * The scroll route from the top of the page (navbar.tsx): one gesture is one step.
 *   up:   hero → the searchlight (the camera rests on the lamp; the lever is offered) → the sky (skull, then the form)
 *   down: the sky → the searchlight → hero
 * Returns whether the gesture belongs to the route (so the page must not scroll with it).
 */
const HOLD_AFTER_SCROLL_MS = 800
/** After arriving at the searchlight, the step up stays locked for this long at least. */
export const HOLD_AFTER_ARRIVAL_MS = 500
export function stepSkyRoute(direction: 1 | -1) {
  if (direction > 0) {
    if (skyLook.target === 0) { stepSkyView(1); skyLook.section = true; skyLook.stop = true; emit(); return true }
    // The step up to the sky unlocks only once the camera rests at the searchlight and the scrolling has paused; until then a
    // scroll up is used up (and keeps it locked a little longer).
    const now = performance.now()
    if (skyLook.want === 1 && skyLook.atSearchlight && now >= skyLook.heldUntil) { stepSkyView(1); skyLook.section = false; emit(); return true }
    skyLook.heldUntil = Math.max(skyLook.heldUntil, now + HOLD_AFTER_SCROLL_MS)
    return true
  }
  if (skyLook.target === 0) return false
  if (skyLook.want === 2) { stepSkyView(-1); skyLook.section = true; skyLook.stop = true; emit(); return true }
  if (skyLook.want === 1) { stepSkyView(-1); emit(); return true }
  return true
}

/** From the searchlight stop, straight on up to the sky (a pulled lever sends you there; searchlights.tsx). */
export function leaveSearchlightForSky() {
  if (skyLook.want !== 1 || !skyLook.stop) return
  stepSkyView(1); skyLook.section = false; emit()
}
