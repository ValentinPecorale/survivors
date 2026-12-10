/* TSL uniforms and materials are mutable Three.js render-loop resources. */
/* eslint-disable react-hooks/immutability */
"use client" 

import { useAnimations, useGLTF } from "@react-three/drei"
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo } from "react"
import * as THREE from "three"
import { abs, dot, float, floor, fract, length, max, positionWorld, screenCoordinate, sin, smoothstep, step, texture as tslTexture, uniform, uv, vec2, vec4 } from "three/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { getGradientSettings, useGradientSettings } from "../gradient-settings"
import { scrollCamera } from "../card-settings"
import { lightTarget } from "./light-target"
import { HOLD_AFTER_ARRIVAL_MS, leaveSearchlightForSky, onContact, releaseSkyLook, skyLook } from "./sky-look"
import { SkyDotGrid } from "./sky-dot-grid"
import { CONTACT_TRACKS, contactVoice, deviceCursorVoice, industrialHum, playLightCue, preloadLightCue, setHeroAudioMuted, setMusicMuted, stopLightCue, unlockAudio } from "./sound"
import { useChromeMaterial } from "./tiger-surface"
import { lampBounds, useFoldLamp } from "./fold-lamp"
import { useLeverControl } from "./lever-control"
import { clearScreen } from "./lens-screen"
import { deviceReveal, screenOn, useDeviceTransition } from "./device-transition"
import { getProjectionTexture, PROJECTION_ASPECT, projectionContent } from "./projection-image"
import { setContactFormVisible } from "./contact-state"
import { setHeroCopyHidden } from "./hero-copy-state"
import { setSkyHole } from "./dot-layer"

import type { ModelSettings } from "./live-settings"

const SEARCHLIGHTS_URL = "/models/searchlights-fold.glb?v=fold1"
useGLTF.preload(SEARCHLIGHTS_URL)

/** Failing-bulb schedule in seconds since the chrome landed: two short flashes, then steady. */
const BULB: [number, number][] = [[0, 0.07], [0.18, 0.25]]
const BULB_STEADY = 0.34

/** Sky view progress (0..1) at which the camera has arrived at the device and the lamp starts to flicker. */
export const SKY_ARRIVE = 0.98

/** After the lamp goes dark on the way back, wait this long (s) before the camera leaves it. */
const EXIT_BEAT = 0.3

/** Section navigation passes through the device automatically; Contact can also stop there. */
function deviceCursorAudible() {
  return (onContact() && skyLook.want === 1) || (skyLook.section && skyLook.target > 0 && (skyLook.want === 1 || (skyLook.want === 2 && lightTarget.look < 0.999)))
}


/** One card-wide cell of the site's dot grid, in px: the same pitch the Featured cards and the footer use (see useDotGrid). */
function gridPitch(viewportWidth: number, columns: number) {
  const root = getComputedStyle(document.documentElement)
  const margin = parseFloat(root.getPropertyValue("--page-margin")) || 32, gutter = parseFloat(root.getPropertyValue("--page-gutter")) || 20
  const card = viewportWidth <= 700 ? viewportWidth - 2 * margin : (viewportWidth - 2 * margin - gutter) / 2
  // Whole pixels: the dots are drawn on the render target, so a fractional pitch would make them uneven.
  return Math.max(3, Math.round(card / columns))
}

/**
 * Twelve searchlight places and their beams from tiger_scene_loop.glb (the lamp itself is fold-lamp.ts), kept apart so the forest
 * and tiger files stay untouched. They live in the forest's space and are slaved to its Loop clock, so they
 * slide past in lockstep with the trees instead of running a second timeline.
 *
 * There is no light: each beam and glow is built from the same square dot grid as the Featured cards and the
 * footer. The grid is fixed to the screen; the beam's own gradient decides which dots exist (a per-cell random
 * threshold, so the fade is dots thinning out, never smaller or dimmer dots). Dots draw on layer 1, outside
 * the ASCII pass, so they stay crisp squares, while trees in front still cover them (environment depth is kept).
 */
/** The beam's clear zone round the lamp, in device widths (see the dots material). */
const BEAM_SAFE = 1.1
const BEAM_SAFE_RAMP = 0.6

export function Searchlights({ clipTime, settings }: { clipTime: () => number; settings: ModelSettings }) {
  const { scene, animations } = useGLTF(SEARCHLIGHTS_URL)
  const { actions, mixer } = useAnimations(animations, scene)
  const clip = actions.Loop ?? Object.values(actions)[0]
  const width = useThree(state => state.size.width)
  const { dotsColumns, dotsSize } = useGradientSettings()
  const lamp = useFoldLamp(scene, animations)
  const leverControl = useLeverControl(useMemo(() => ({ object: lamp.lever, knob: lamp.knob, device: lamp.rig, bounds: lamp.bounds, turn: lamp.turn }), [lamp]), settings)
  const chrome = useChromeMaterial({ ...settings, tigerColor: "#ffffff", tigerRoughness: 0.04, tigerMetalness: 1, tigerReflection: 1, tigerStudioRotation: 0, tigerWireframe: false })
  const transition = useDeviceTransition(chrome)
  // A soft floor oval on the ASCII layer, so the postprocess turns its gradient into glyphs.
  const groundShadow = useMemo(() => {
    const size = 128, pixels = new Uint8Array(size * size * 4)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1)
      const feather = 1 - THREE.MathUtils.smoothstep(r, 0.3, 1)
      const i = (y * size + x) * 4
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 255
      pixels[i + 3] = Math.round(255 * feather)
    }
    const texture = new THREE.DataTexture(pixels, size, size)
    texture.magFilter = texture.minFilter = THREE.LinearFilter
    texture.needsUpdate = true
    const material = new MeshBasicNodeMaterial({ map: texture, transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    mesh.rotation.x = -Math.PI / 2
    mesh.layers.set(0)
    mesh.visible = false
    return mesh
  }, [])
  useEffect(() => () => {
    groundShadow.geometry.dispose()
    groundShadow.material.map?.dispose()
    groundShadow.material.dispose()
  }, [groundShadow])
  const reducedMotion = useMemo(() => typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null, [])
  const grid = useMemo(() => ({ pitch: uniform(6), size: uniform(2), density: uniform(1.4), color: uniform(new THREE.Color()), lamp: uniform(new THREE.Vector3()), reach: uniform(1) }), [])

  useEffect(() => {
    // Spacing 0 = the site's own grid (cards, footer); anything else is a pitch in whole px. Dot size 0 = the site's dot size.
    grid.pitch.value = settings.searchlightSpacing > 0 ? Math.round(settings.searchlightSpacing) : gridPitch(width, dotsColumns)
    grid.size.value = Math.max(1, Math.round(settings.searchlightDotSize > 0 ? settings.searchlightDotSize : dotsSize))
    grid.density.value = settings.searchlightDensity
    grid.color.value.set(settings.searchlightColor)
  }, [grid, width, dotsColumns, dotsSize, settings.searchlightSpacing, settings.searchlightDotSize, settings.searchlightDensity, settings.searchlightColor])

  useEffect(() => {
    clip?.reset().play()
    if (clip) clip.paused = true // time is driven by the forest clip below
    return () => { clip?.stop() }
  }, [clip])

  useEffect(() => {
    const originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
    const created: MeshBasicNodeMaterial[] = []
    const dots = (source: THREE.Material & { map?: THREE.Texture | null }) => {
      const cell = floor(screenCoordinate.div(grid.pitch))
      const offset = abs(screenCoordinate.sub(cell.mul(grid.pitch)).sub(grid.pitch.mul(0.5)))
      const inDot = step(max(offset.x, offset.y), grid.size.mul(0.5))
      const random = fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5453))
      // The authored gradient lives in the texture's alpha; the density multiplier decides how far the dotted core reaches.
      // Preserve full density near the lamp; thin the dots progressively over 1–12 device widths.
      const distance = length(positionWorld.sub(grid.lamp)).div(grid.reach)
      const falloff = float(1).sub(smoothstep(float(1), float(12), distance)).mul(0.85).add(0.15)
        // A safe area round the lamp: no beam dots within BEAM_SAFE device widths, then they thin in over BEAM_SAFE_RAMP, so the
        // light starts a little in front of the lamp and its screen stays readable.
        .mul(smoothstep(float(BEAM_SAFE), float(BEAM_SAFE + BEAM_SAFE_RAMP), distance))
      const shape = (source.map ? tslTexture(source.map, uv()).a : float(1)).mul(grid.density).mul(falloff)
      const material = new MeshBasicNodeMaterial()
      material.colorNode = vec4(grid.color, 1)
      material.opacityNode = inDot.mul(step(random, shape))
      material.alphaTest = 0.5
      material.side = THREE.DoubleSide
      created.push(material)
      return material
    }
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return
      const list = Array.isArray(object.material) ? object.material : [object.material]
      if (!list.some(material => material.transparent)) return
      originals.set(object, object.material)
      object.material = Array.isArray(object.material) ? object.material.map(dots) : dots(object.material)
      object.layers.set(1)
    })
    return () => {
      originals.forEach((material, mesh) => { mesh.material = material; mesh.layers.set(0) })
      created.forEach(material => material.dispose())
    }
  }, [scene, grid])

  useEffect(() => { if (settings.lightSound) preloadLightCue(settings.lightTrack) }, [settings.lightSound, settings.lightTrack])
  useEffect(() => { if (settings.contactMusic) contactVoice(settings.contactTrack).preload(); else contactVoice(settings.contactTrack).stop(0.5) }, [settings.contactMusic, settings.contactTrack])
  useEffect(() => { contactVoice(settings.contactTrack).setVolume(settings.contactMusicVolume) }, [settings.contactMusicVolume, settings.contactTrack])
  useEffect(() => { if (settings.humSound) industrialHum.preload(); else industrialHum.stop(0.5) }, [settings.humSound])
  useEffect(() => { industrialHum.setVolume(settings.humVolume) }, [settings.humVolume])
  useEffect(() => {
    if (!settings.deviceCursorSound) { deviceCursorVoice.stop(0.12); return }
    deviceCursorVoice.preload()
    const canvas = document.querySelector(".sky-contact")?.parentElement?.querySelector("canvas")
    if (!canvas) return
    let last: { x: number; y: number; time: number } | null = null
    let timer = 0
    const stop = () => { last = null; window.clearTimeout(timer); deviceCursorVoice.stop(0.12) }
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !deviceCursorAudible() || skyLook.progress < SKY_ARRIVE || !lightTarget.active || !settings.searchlights || !settings.searchlightSkyFocus) { stop(); return }
      const now = performance.now()
      if (last) {
        const speed = Math.hypot(event.clientX - last.x, event.clientY - last.y) / Math.max(8, now - last.time) * 1000
        const volume = settings.deviceCursorVolume * Math.min(1, speed / 900)
        if (volume > 0.005) { deviceCursorVoice.start(volume, 0.06); deviceCursorVoice.setVolume(volume) }
      }
      last = { x: event.clientX, y: event.clientY, time: now }
      window.clearTimeout(timer)
      timer = window.setTimeout(stop, 140)
    }
    canvas.addEventListener("pointermove", move)
    canvas.addEventListener("pointerleave", stop)
    window.addEventListener("blur", stop)
    return () => { canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerleave", stop); window.removeEventListener("blur", stop); stop() }
  }, [settings.deviceCursorSound, settings.deviceCursorVolume, settings.searchlights, settings.searchlightSkyFocus])
  // The skull's dissolve: the share of its dots switched off (0..1), in the same random batches as the sky's dot grid.
  const skullGone = useMemo(() => uniform(0), [])
  // The projection: a camera-facing plane on layer 0, so it goes through the same ASCII pass as the forest (glyphs, not pixels).
  const projection = useMemo(() => {
    const material = new MeshBasicNodeMaterial({ color: "#ffffff", transparent: false, alphaTest: 0.5, fog: false, toneMapped: false, depthTest: false, side: THREE.DoubleSide })
    const cell = floor(screenCoordinate.div(grid.pitch))
    const offset = abs(screenCoordinate.sub(cell.mul(grid.pitch)).sub(grid.pitch.mul(0.5)))
    // Each dot has its own random rank; a dot goes out once the dissolve passes it.
    const rank = fract(sin(dot(cell, vec2(127.1, 311.7))).mul(43758.5453))
    material.opacityNode = step(max(offset.x, offset.y), grid.size.mul(0.5)).mul(tslTexture(getProjectionTexture(), uv()).a).mul(step(skullGone, rank))
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    mesh.layers.set(1)
    mesh.visible = false; mesh.frustumCulled = false; mesh.scale.set(1, PROJECTION_ASPECT, 1)
    return mesh
  }, [grid, skullGone])
  useEffect(() => {
    ;(projection.material as MeshBasicNodeMaterial).map = getProjectionTexture()
    scene.add(projection)
    return () => { setContactFormVisible(false); setHeroCopyHidden(false); scene.remove(projection); (projection.material as THREE.Material).dispose(); projection.geometry.dispose() }
  }, [scene, projection])

  const lights = useMemo(() => scene.children.filter(child => child.name.startsWith("BeaconLight_")), [scene])
  // For measuring where the skull lands on screen at the end of the camera's turn (the sky dot grid's gap).
  const gl = useThree(state => state.gl)
  const holeCamera = useMemo(() => new THREE.PerspectiveCamera(), [])
  const holePoint = useMemo(() => new THREE.Vector3(), [])
  const track = useMemo(() => ({ light: null as THREE.Object3D | null, box: new THREE.Box3(), center: new THREE.Vector3(), last: new THREE.Vector3(), shift: new THREE.Vector3(), fresh: true, wasUp: false, wasContact: false, unfold: 0, humFor: 0, ride: new THREE.Vector3(), lit: 0, screenTime: 0, skyHold: 0, formFor: 0, userPull: false, contactPulled: false, lamp: "off" as "off" | "in" | "out", scale: new THREE.Vector3(), right: new THREE.Vector3(), exit: 0, cue: 0, music: 0, skyMusic: false, quat: new THREE.Quaternion() }), [])

  // Picking another Contact track while the sky step is playing swaps it over.
  useEffect(() => {
    if (!track.skyMusic) return
    for (const [id, t] of Object.entries(CONTACT_TRACKS)) if (id !== settings.contactTrack) t.voice.stop(0.6)
    contactVoice(settings.contactTrack).start(settings.contactMusicVolume, 0.6)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.contactTrack])

  // Priority 0.4: after the forest clock moved (0) and before the camera reads the target (0.5).
  useFrame(({ camera, pointer }, delta) => {
    setHeroCopyHidden(skyLook.section || skyLook.target > 0 || skyLook.progress > 0.001 || scrollCamera.progress > 0.001)
    const contact = onContact()
    if (!deviceCursorAudible()) deviceCursorVoice.stop(0.12)
    scene.visible = settings.searchlights
    if (!clip) return
    clip.time = clipTime()
    mixer.update(0)
    scene.updateWorldMatrix(true, true)

    // Sky view: follow ONE light for as long as the view is up. Pick the nearest to the tiger framing target when it starts, release once it is back.
    const follow = settings.searchlights && settings.searchlightSkyFocus
    // Pick again at every entry into the sky view. The glide back takes seconds to reach exactly 0, so a quick second scroll-up arrives
    // while the old device is still held; it must not keep it.
    const entering = skyLook.target > 0 && !track.wasUp
    track.wasUp = skyLook.target > 0
    if ((!track.light || entering) && skyLook.target > 0 && follow) {
      // Real time: each device's current world position (the clip was just evaluated above), compared with the tiger across the screen,
      // along the camera's own right axis. Depth and height are the same for every device, so this is the one that looks nearest the tiger.
      track.shift.set(1, 0, 0).transformDirection(camera.matrixWorld)
      let best = Infinity
      for (const light of lights) {
        lampBounds(light, track.box).getCenter(track.center)
        const distance = Math.abs(track.center.sub(lightTarget.reference).dot(track.shift))
        if (distance < best) { best = distance; track.light = light }
      }
      track.fresh = true
      track.shift.set(0, 0, 0)
    } else if (track.light && (!follow || (skyLook.target === 0 && skyLook.progress === 0))) {
      track.light = null
      lightTarget.active = false
    }
    const reduced = reducedMotion?.matches ?? false, dt = Math.min(delta, 0.1)
    // The machine hum follows the searchlight view for both Contact and section navigation.
    // It is asked to start every frame (a no-op once playing), because a browser that has only been scrolled will not play
    // anything yet: it begins with the first click or key.
    const sectionJourney = skyLook.section && skyLook.target > 0 && skyLook.want > 0
    const humActive = (contact || sectionJourney || skyLook.stop) && settings.humSound && follow
    industrialHum.setMix(follow && skyLook.want === 2 && lightTarget.look > 0.001 ? 0.4 : 1)
    track.humFor = humActive ? track.humFor + dt : 0
    if (humActive && track.humFor >= settings.humDelay) industrialHum.start(settings.humVolume, settings.humFadeIn)
    else if (!humActive) industrialHum.stop(skyLook.skip ? 0.3 : settings.humFadeOut)
    // Footsteps and plant hover leave with the forest. The home music gives way as soon as the camera leaves the hero: at the
    // searchlight (its hum and light cue take over) and in the sky (the Contact music); it comes back on the way home.
    setHeroAudioMuted(skyLook.target > 0)
    setMusicMuted(contact || skyLook.target > 0)
    // Contact can also begin with the camera already up (pressed from a section page), so watch Contact itself, not the camera.
    const enteringContact = contact && !track.wasContact
    track.wasContact = contact
    // The cue marks the camera leaving the initial view for the targeted device; stepping back before it ends fades it out.
    // Once per journey, as the camera leaves the hero: going on from the searchlight stop up to the sky does not cue it again.
    if (entering && (enteringContact || sectionJourney) && follow && settings.lightSound) {
      window.clearTimeout(track.cue); unlockAudio()
      const deadline = performance.now() + settings.lightDelay * 1000 + 2500
      const play = () => {
        if (!playLightCue(settings.lightVolume, settings.lightTrack) && performance.now() < deadline) track.cue = window.setTimeout(play, 100)
      }
      track.cue = window.setTimeout(play, settings.lightDelay * 1000)
    } else if (!contact && !sectionJourney) { window.clearTimeout(track.cue); stopLightCue() }
    // The Contact music (the form's) plays from the searchlight camera on: it starts as the camera leaves the hero for the
    // searchlight (plus the panel's delay), carries on through the sky and the form, and fades out once you head home.
    const skyActive = settings.contactMusic && follow && skyLook.target > 0 && skyLook.want >= 1
    if (skyActive !== track.skyMusic) {
      track.skyMusic = skyActive
      window.clearTimeout(track.music)
      if (skyActive) { unlockAudio(); track.music = window.setTimeout(() => contactVoice(settings.contactTrack).start(settings.contactMusicVolume, settings.contactMusicFadeIn), settings.contactMusicDelay * 1000) }
      else contactVoice(settings.contactTrack).stop(skyLook.skip ? 0.3 : settings.contactMusicFadeOut)
    }
    // The lamp is not there while the tiger runs. It stands up as the plants and trees disappear and folds away as they
    // grow back: one clock for both (hero-scene), so they cannot drift apart.
    track.unfold = !track.light || !follow ? 0 : reduced ? (skyLook.target > 0 ? 1 : 0) : lightTarget.forestGone
    // The lights ride a looping treadmill: when the clip wraps, the tracked place snaps back one loop. The camera carries
    // straight on, so the lamp, its beam and its shadow must too. `shift` is that carried distance; `ride` is the same in
    // the place's own space. It is worked out before anything is placed this frame.
    track.ride.set(0, 0, 0)
    if (track.light) {
      lampBounds(track.light, track.box).getCenter(track.center)
      if (!track.fresh && track.center.distanceToSquared(track.last) > 400) track.shift.add(track.last).sub(track.center)
      track.fresh = false
      track.last.copy(track.center)
      track.light.worldToLocal(track.light.getWorldPosition(track.ride).add(track.shift))
    }
    // A beam is moved with its lamp, and goes back to its own spot when the camera lets it go.
    for (const light of lights) for (const child of light.children) if (child.name.startsWith("BeaconBeam")) {
      const home = (child.userData.home ??= child.position.clone()) as THREE.Vector3
      child.position.copy(home)
      if (light === track.light) child.position.add(track.ride)
    }
    lamp.pose(track.light, track.ride, track.unfold)

    // Step 1 (scroll up once): the camera is on the lamp, the ASCII device turns to chrome, then the lamp comes on like a failing bulb.
    // Leaving it, all of that runs backwards: the bulb fails in reverse, then the chrome turns back to ASCII.
    const device3d = track.light && follow && settings.searchlightChrome && skyLook.target > 0 && skyLook.progress > 0.5 && track.unfold >= 1 ? lamp.rig : null
    const arrived = !!track.light && follow && skyLook.target > 0 && skyLook.progress >= SKY_ARRIVE
    const chromeDone = !settings.searchlightChrome || (deviceReveal.active && deviceReveal.progress >= 1)
    // Step 2 (scroll up again): the camera moves on from the lamp to the projection in the sky. Leaving it, the camera comes back to the lamp.
    // The bulb in reverse is steady, dark 90ms, flash 70ms, dark 110ms, flash 70ms, off, and only starts once the camera is back on the lamp.
    if (skyLook.want >= 1 && arrived && chromeDone && track.unfold >= 1) {
      if (track.lamp !== "in") { track.lit = track.lamp === "out" ? BULB_STEADY : 0; track.lamp = "in" }
      track.lit += dt
    } else if (track.lamp === "in" && (skyLook.skip || !arrived || lightTarget.look <= 0.001)) { track.lamp = "out"; track.lit = 0 }
    else if (track.lamp === "out") { track.lit += dt; if (track.lit >= BULB_STEADY) track.lamp = "off" }
    if (track.lamp === "out" && (skyLook.skip || !arrived)) track.lamp = "off"
    const flicker = (time: number) => BULB.some(([from, to]) => time >= from && time < to) || time >= BULB_STEADY
    // Once the bulb has settled it fails again every few seconds: a burst of dark flicks (70ms dark, 110ms lit, as in the start-up), then steady.
    const burstDark = (since: number) => {
      const every = Math.max(1, settings.lampFlickerEvery)
      if (!settings.lampFlicker || since < every) return false
      const w = since % every
      return w < settings.lampFlickerCount * 0.18 && w % 0.18 < 0.07
    }
    const on = track.lamp === "in" ? flicker(track.lit) && !(track.lit >= BULB_STEADY && burstDark(track.lit - BULB_STEADY)) : track.lamp === "out" ? flicker(BULB_STEADY - track.lit) : false
    // The chrome reverses only once the lamp is dark and the camera is back on it.
    const retrace = skyLook.want === 0 && !skyLook.skip && track.lamp === "off" && lightTarget.look <= 0.001
    transition.update(device3d, delta, pointer, reduced, retrace)
    // The lever works while the camera rests on the finished chrome lamp. Resting there on the scroll route (stop), the user
    // gets it: its marker shows on hover and a click pulls. The Contact button pulls it on its own instead, once, with no
    // marker. The screen goes back to the skull once the chrome is gone, so an emoji leaves with the cells that brought it.
    // A pull restarts the wait for the bulb's next failing burst, so the pull's one blink is the only one.
    if (leverControl.pulling && track.lamp === "in") track.lit = Math.min(track.lit, BULB_STEADY)
    if (!device3d || !chromeDone || entering) track.screenTime = 0
    else if (arrived && skyLook.want > 0) track.screenTime = reduced ? BULB_STEADY : Math.min(BULB_STEADY, track.screenTime + dt)
    const skullReady = track.screenTime >= BULB_STEADY
    screenOn.value = Number(track.screenTime > 0 && flicker(track.screenTime))
    const leverReady = skullReady && !!device3d && arrived && chromeDone && lightTarget.look <= 0.001
    leverControl.setReady(leverReady, skyLook.stop && skyLook.want === 1)
    // A lever pulled at the searchlight stop sends you on up to the sky once the pull is over.
    if (track.userPull && !leverControl.pulling) { track.userPull = false; leaveSearchlightForSky() }
    else if (leverControl.pulling && skyLook.stop && skyLook.want === 1 && !skyLook.auto) track.userPull = true
    if (leverReady && !skyLook.atSearchlight) skyLook.heldUntil = Math.max(skyLook.heldUntil, performance.now() + HOLD_AFTER_ARRIVAL_MS)
    skyLook.atSearchlight = leverReady
    if (!skyLook.auto || !onContact()) track.contactPulled = false
    else if (!track.contactPulled && leverReady) { track.contactPulled = true; leverControl.pull() }
    if (!deviceReveal.active) clearScreen()
    // A pull of the lever flicks the beam once (lever-control.ts). The bulb's own state carries on underneath.
    for (const light of lights) for (const child of light.children) if (child.name.startsWith("BeaconBeam")) child.visible = light === track.light && on && !leverControl.lightOut
    // Hold the skull steady for 0.5s after the sky move, then reveal the form.
    const skySettled = skyLook.want === 2 && lightTarget.look >= 0.999 && !skyLook.skip
    track.skyHold = skySettled ? track.skyHold + dt : 0
    const formVisible = !skyLook.section && track.skyHold >= 0.5
    setContactFormVisible(formVisible)
    // When the form arrives the skull's dots go out in random batches, on the sky grid's clock (dot-layer.ts: it waits 0.2s,
    // then switches its batches over the rest of the duration), rather than the skull vanishing at once.
    track.formFor = formVisible ? track.formFor + dt : 0
    let gone = 0
    if (formVisible) {
      const g = getGradientSettings()
      const steps = Math.max(1, g.projectionDotSteps), span = Math.max(0, g.projectionDotDuration - 0.2), elapsed = track.formFor - 0.2
      const switched = reduced ? steps : elapsed < 0 ? 0 : span === 0 || steps === 1 ? steps : Math.min(steps, Math.floor(elapsed / span * (steps - 1) + 1e-6) + 1)
      gone = switched / steps
    }
    skullGone.value = gone
    projection.visible = (!settings.searchlightChrome || skullReady) && !!track.light && on && !skyLook.section && gone < 1
    if (track.light) {
      // Use the centre ray of the shifted lens, rotated into the final sky pose. The optical axis alone
      // is off-centre when the device framing uses setViewOffset; leave the camera and its target untouched.
      const height = 2 * settings.skyDistance * Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov) / 2) * settings.skySize
      const width = height / PROJECTION_ASPECT
      track.center.set(0, 0, 0.5).applyMatrix4(camera.projectionMatrixInverse).normalize().applyQuaternion(lightTarget.skyQuat)
      track.center.multiplyScalar(settings.skyDistance).add(camera.position)
      scene.getWorldScale(track.scale)
      projection.position.copy(scene.worldToLocal(track.center))
      projection.scale.set(width / track.scale.x, height / track.scale.y, 1)
      projection.quaternion.copy(scene.getWorldQuaternion(track.quat).invert()).multiply(lightTarget.skyQuat)
      // The sky's dot grid leaves the skull's place empty (dot-layer.ts). The grid is laid out in the camera's final pose, so the
      // skull's own outline (not its whole picture) is measured there: the camera turned to skyQuat, same lens, same place.
      const c = projectionContent, frame = gl.domElement.getBoundingClientRect()
      holeCamera.copy(camera as THREE.PerspectiveCamera); holeCamera.quaternion.copy(lightTarget.skyQuat); holeCamera.updateMatrixWorld()
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
      for (const [fx, fy] of [[c.left, c.top], [c.right, c.top], [c.left, c.bottom], [c.right, c.bottom]]) {
        // Plane corners: x from -width/2 (picture left), y from +height/2 (picture top), in the sky pose.
        holePoint.set((fx - 0.5) * width, (0.5 - fy) * height, 0).applyQuaternion(lightTarget.skyQuat).add(track.center).project(holeCamera)
        const px = frame.left + (holePoint.x + 1) / 2 * frame.width, py = frame.top + (1 - holePoint.y) / 2 * frame.height
        left = Math.min(left, px); right = Math.max(right, px); top = Math.min(top, py); bottom = Math.max(bottom, py)
      }
      setSkyHole({ x: (left + right) / 2, y: (top + bottom) / 2, rx: (right - left) / 2, ry: (bottom - top) / 2 })
    }
    // The step-2 camera move (hero-scene reads lightTarget.look) runs on time, not on scroll.
    // The camera waits for a pull in progress (Contact's own, on arrival) before it looks up.
    const lookGoal = (!settings.searchlightChrome || skullReady) && skyLook.want === 2 && arrived && chromeDone && track.lamp === "in" && track.lit >= BULB_STEADY && !leverControl.pulling ? 1 : 0
    lightTarget.look = reduced ? lookGoal : THREE.MathUtils.clamp(lightTarget.look + dt * (lookGoal ? 1 / Math.max(0.1, settings.lookIn) : -1 / Math.max(0.1, settings.lookOut)), 0, 1)
    // The sky view lets go (and the tiger comes back) a beat after the chrome is back to ASCII.
    if (skyLook.want === 0 && skyLook.target > 0 && !skyLook.skip) {
      const done = !track.light || !follow || (retrace && (!settings.searchlightChrome || deviceReveal.progress <= 0))
      track.exit = done ? track.exit + dt : 0
      if (track.exit >= EXIT_BEAT || !track.light || !follow) { track.exit = 0; releaseSkyLook() }
    } else track.exit = 0
    groundShadow.visible = !!track.light && follow && track.unfold > 0
    if (!track.light) return
    lampBounds(track.light, track.box).getCenter(track.center)
    const deviceWidth = Math.max(track.box.max.x - track.box.min.x, track.box.max.z - track.box.min.z)
    track.center.add(track.shift)
    grid.lamp.value.copy(track.center)
    grid.reach.value = Math.max(deviceWidth, 0.001)
    groundShadow.position.set(track.center.x, track.box.min.y, track.center.z)
    groundShadow.parent?.worldToLocal(groundShadow.position)
    groundShadow.scale.set(deviceWidth * 1.7, deviceWidth * 1.25, 1)
    groundShadow.material.opacity = 0.12 * skyLook.progress * track.unfold
    lightTarget.point.copy(track.center)
    lightTarget.active = true
  }, 0.4)

  return <><primitive object={scene} /><primitive object={groundShadow} /><SkyDotGrid enabled={settings.searchlights && settings.searchlightSkyFocus} /></>
}



