/**
 * The 3D behind the service pages' steps: ONE small WebGL renderer that draws for any number of rows. Each row has a
 * plain 2D canvas, and the renderer's picture is copied into it, so two rows can move at once without a second WebGL
 * context or a second upload of anything. All the models wear the tiger's chrome.
 *
 * A model's loop runs only while its row is showing AND on screen. Otherwise nothing is animated or drawn.
 * While it is, it also leans toward the cursor, about its own middle, and a circle round the cursor redraws it in ASCII
 * (ascii-reveal/).
 *
 * The scene is measured in the design's own pixels: a 357 × 280 plate (Figma 406:509), with room to each side for a
 * model that hangs over its edge. Each model is fitted into a rectangle of that plate.
 */
import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js"
import { HDRLoader } from "three/addons/loaders/HDRLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js"
import { createAsciiReveal } from "./ascii-reveal/pass"
import { getRevealPreview, subscribeRevealPreview } from "./ascii-reveal/preview"
import { getGradientSettings, subscribeGradientSettings } from "./gradient-settings"
import { studioNormalization } from "./hero/chrome-environment"
import { watchChromeLook } from "./hero/chrome-look"
import type { ModelSettings } from "./hero/live-settings"
import { applyChrome } from "./hero/tiger-surface"

export type StageModel = "colony" | "bee" | "hive"

const PLATE = { width: 357, height: 280 }
/** Room beside the plate, per side. Must match .service-step-stage in globals.css. */
export const STAGE_BLEED = 36
const STAGE = { width: PLATE.width + STAGE_BLEED * 2, height: PLATE.height }
/** A long lens: depth in the chrome without bending the shapes. */
const FOV = 20
type Spec = {
  url: string
  /** Where it sits, in plate px from the plate's top left. */
  fit: { x: number; y: number; width: number; height: number }
  /** The view, in degrees: round to the side, and down on it. */
  yaw?: number
  pitch?: number
  /** Degrees the studio is turned for this model, on top of the panel's: same chrome, lit where its shape can show it. */
  studio?: number
  clip?: string
  /** For a clip that is not a loop of its own: play it, hold this many seconds, play it backwards, and again. */
  bounce?: number
  /** Seconds into the clip shown as the still frame (reduced motion, and the rendered stills). A model with no clip stays still. */
  rest: number
  /** Keeps the model's own normal map under the chrome: surface relief only, no colour. */
  relief?: boolean
  /** The share of triangles kept in its textured characters, for ones drawn too small to need them all. */
  thin?: number
}

const SPECS: Record<StageModel, Spec> = {
  // Grows from a seed disc into its branches (5s as authored), holds 2s, shrinks back over 5s, and again. Framed on
  // the grown shape, so it visibly gets bigger.
  colony: { url: "/models/services/colony.glb", fit: { x: 54.5, y: 16, width: 248, height: 248 }, clip: "colony_growth", bounce: 2, rest: 5 },
  // Seen three-quarters, with the studio turned so its flat wings catch light instead of mirroring the dark.
  // Framed on the whole wingbeat, so a wing never leaves the stage.
  bee: { url: "/models/services/bee.glb", fit: { x: -6, y: 30, width: 369, height: 224 }, yaw: -28, pitch: 28, studio: 270, clip: "_bee_hover", rest: 0.4, relief: true },
  // The design's 380 × 228 at -10, 31. Eight bees fly about it (all inside its outline, so the framing is the hive's)
  // while the foliage stirs, on a seamless 5.8s loop. Each bee is about 25px wide but arrives with the close-up bee's
  // 52k triangles, so they are thinned; the hive itself is left whole. The bees are lit like the close-up one.
  hive: { url: "/models/services/hive.glb", fit: { x: -10, y: 31, width: 380, height: 228 }, studio: 270, clip: "loop", rest: 0, relief: true, thin: 0.12 },
}

type Loaded = { root: THREE.Group; view: THREE.Quaternion; mixer: THREE.AnimationMixer | null; action: THREE.AnimationAction | null; duration: number }

/** Keeps `share` of a mesh's triangles. Only the index changes: the vertices, and so the rig's weights, are untouched. */
function thinOut(geometry: THREE.BufferGeometry, share: number) {
  const index = geometry.index, position = geometry.attributes.position
  if (!index || !(position instanceof THREE.BufferAttribute) || !(position.array instanceof Float32Array)) return
  const target = Math.floor(index.count * share / 3) * 3
  // The error limit is a share of the mesh's size: 2% of a bee a few pixels wide cannot be seen.
  const [kept] = MeshoptSimplifier.simplify(new Uint32Array(index.array), position.array, position.itemSize, target, 0.02)
  geometry.setIndex(new THREE.BufferAttribute(kept, 1))
}

/** Which way the camera faces for a model. */
const viewOf = (spec: Spec) => new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(-(spec.pitch ?? 0)), THREE.MathUtils.degToRad(spec.yaw ?? 0), 0, "YXZ"))

/** The box round the model as it is drawn now: bones and morphs applied. Every few vertices is enough. */
function drawnBounds(object: THREE.Object3D, box: THREE.Box3, intoView: THREE.Quaternion) {
  const point = new THREE.Vector3()
  object.updateMatrixWorld(true)
  object.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return
    if (node instanceof THREE.SkinnedMesh) node.skeleton.update()
    const count = node.geometry.attributes.position.count
    for (let i = 0; i < count; i += 5) box.expandByPoint(node.getVertexPosition(i, point).applyMatrix4(node.matrixWorld).applyQuaternion(intoView))
  })
  return box
}

export function createServiceStage() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setClearColor(0x000000, 0)

  const scene = new THREE.Scene()
  const distance = STAGE.height / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2))
  const camera = new THREE.PerspectiveCamera(FOV, STAGE.width / STAGE.height, distance / 4, distance * 4)
  camera.position.z = distance
  // The tiger's two lights: Shader Lab's white key from the upper left of the view, and the scene's own key.
  const viewKey = new THREE.DirectionalLight(0xffffff, 1)
  viewKey.position.set(-0.5, 0.5, Math.SQRT1_2).multiplyScalar(10)
  const sceneKey = new THREE.DirectionalLight()
  scene.add(viewKey, sceneKey)

  const material = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide })
  /** The same chrome over a model's own relief. */
  const reliefs: THREE.MeshPhysicalMaterial[] = []
  const studioTurns = new Map<THREE.Material, number>()
  const turn = new THREE.Quaternion(), turned = new THREE.Quaternion()
  const chromes = () => [material, ...reliefs]
  const reveal = createAsciiReveal(renderer)
  const draco = new DRACOLoader().setDecoderPath("/draco/")
  const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder)

  const models = new Map<StageModel, Promise<Loaded>>()
  let normalization = 1
  let studio: THREE.DataTexture | null = null
  let look: ModelSettings | null = null
  /** One row's picture: what it shows, where in its loop it is, and whether it may move. */
  type View = {
    kind: StageModel; canvas: HTMLCanvasElement; context: CanvasRenderingContext2D
    model: Loaded | null; elapsed: number; showing: boolean; onScreen: boolean
    /** What the cursor is measured against: the whole row. */
    area: HTMLElement
    /** The lean now, -1..1 across (x) and down (y). */
    tilt: { x: number; y: number }
    /** The ASCII circle: its centre (0..1 of the picture, trailing the cursor), its fade, and the lift under the cursor. */
    ascii: { x: number; y: number; placed: boolean; amount: number; from: number; to: number; progress: number; hover: number }
    /** What was last drawn (clip time and lean), so a still moment costs nothing. Empty = draw again. */
    drawn: string
  }
  /** Where the cursor is, in screen px. null = not over the window, or no cursor. */
  let cursor: { x: number; y: number } | null = null
  const lean = new THREE.Quaternion(), leanAngles = new THREE.Euler()
  /** Where a row's model wants to lean: toward the cursor, measured from the row's middle. */
  const aimedAt = (view: View) => {
    if (!cursor || reduced.matches) return { x: 0, y: 0 }
    const box = view.area.getBoundingClientRect()
    const clamp = (value: number) => Math.max(-1, Math.min(1, value))
    return { x: clamp((cursor.x - (box.left + box.width / 2)) / (box.width / 2 || 1)), y: clamp((cursor.y - (box.top + box.height / 2)) / (box.height || 1)) }
  }
  const blankAscii = () => ({ x: 0.5, y: 0.5, placed: false, amount: 0, from: 0, to: 0, progress: 1, hover: 0 })
  const rowHasCursor = (view: View) => {
    if (!cursor) return false
    const box = view.area.getBoundingClientRect()
    return cursor.x >= box.left && cursor.x <= box.right && cursor.y >= box.top && cursor.y <= box.bottom
  }
  const circleUp = (view: View) => view.showing && getGradientSettings().srEnabled && (getRevealPreview() || rowHasCursor(view))
  /** Where the circle's centre is heading, 0..1 of the picture: the cursor, or the middle while the panel holds it. */
  const circleAim = (view: View, picture: DOMRect) => getRevealPreview() ? { x: 0.5, y: 0.5 }
    : cursor ? { x: (cursor.x - picture.left) / picture.width, y: (cursor.y - picture.top) / picture.height } : null
  /** Moves the circle on by `step` seconds (Infinity = straight there, for reduced motion). */
  const advanceAscii = (view: View, step: number) => {
    const a = view.ascii, instant = reduced.matches, s = getGradientSettings()
    const over = circleUp(view)
    // The centre trails its aim, covering about 95% of the way in srFollow ms. It starts there.
    const picture = view.canvas.getBoundingClientRect()
    const aim = picture.width && picture.height ? circleAim(view, picture) : null
    if (aim) {
      const follow = !a.placed || instant || s.srFollow <= 0 ? 1 : 1 - Math.exp(-3 * step / (s.srFollow / 1000))
      a.x += (aim.x - a.x) * follow
      a.y += (aim.y - a.y) * follow
      a.placed = true
    }
    // In over srFadeIn, out over srFadeOut, both power2.out, from wherever it has got to.
    const to = over ? 1 : 0
    if (to !== a.to) { a.from = a.amount; a.to = to; a.progress = 0 }
    const duration = to ? s.srFadeIn : s.srFadeOut
    a.progress = instant || duration <= 0 ? 1 : Math.min(1, a.progress + step / duration)
    a.amount = a.from + (a.to - a.from) * (1 - (1 - a.progress) ** 2)
    const lift = over && s.srHover ? 1 : 0
    a.hover = instant ? lift : a.hover + (lift - a.hover) * (1 - Math.exp(-step * 3 / 0.18))
    if (Math.abs(lift - a.hover) < 0.002) a.hover = lift
  }
  /** Whether the circle still has somewhere to go. */
  const asciiBusy = (view: View) => {
    const a = view.ascii
    const over = circleUp(view)
    if ((over ? 1 : 0) !== a.to || a.progress < 1 || a.hover !== (over && getGradientSettings().srHover ? 1 : 0)) return true
    if (a.amount <= 0) return false
    const picture = view.canvas.getBoundingClientRect()
    const aim = circleAim(view, picture)
    return !!aim && (Math.abs(aim.x - a.x) * picture.width > 0.5 || Math.abs(aim.y - a.y) * picture.height > 0.5)
  }
  const settled = (view: View) => { const to = aimedAt(view); return Math.abs(to.x - view.tilt.x) < 0.002 && Math.abs(to.y - view.tilt.y) < 0.002 }
  const views = new Set<View>()
  let frame = 0
  let last = 0
  let disposed = false
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")

  const dress = () => {
    if (!look) return
    for (const chrome of chromes()) {
      applyChrome(chrome, look, normalization)
      const degrees = studioTurns.get(chrome)
      if (degrees) chrome.envMapRotation.setFromQuaternion(turned.setFromEuler(chrome.envMapRotation).premultiply(turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, THREE.MathUtils.degToRad(degrees))))
    }
    sceneKey.color.set(look.keyColor)
    sceneKey.intensity = look.keyLight
    const angle = THREE.MathUtils.degToRad(look.keyAngle), height = THREE.MathUtils.degToRad(look.keyHeight)
    sceneKey.position.set(Math.sin(angle) * Math.cos(height), Math.sin(height), Math.cos(angle) * Math.cos(height)).multiplyScalar(10)
    // The hero tone-maps its chrome even with tone mapping set to "none".
    renderer.toneMapping = look.toneMapping === "aces" ? THREE.ACESFilmicToneMapping : THREE.NeutralToneMapping
    renderer.toneMappingExposure = Math.pow(2, look.exposure)
  }

  const environment = new HDRLoader().loadAsync("/environments/studio_small_03_1k.hdr").then(texture => {
    texture.mapping = THREE.EquirectangularReflectionMapping
    studio = texture
    normalization = studioNormalization(texture)
    for (const chrome of chromes()) { chrome.envMap = texture; chrome.needsUpdate = true }
    dress()
  })

  const aim = (kind: StageModel) => {
    const view = viewOf(SPECS[kind])
    camera.quaternion.copy(view)
    camera.position.set(0, 0, distance).applyQuaternion(view)
    viewKey.position.set(-0.5, 0.5, Math.SQRT1_2).applyQuaternion(view).multiplyScalar(10)
  }
  /** Where the clip is, `elapsed` seconds into the row's loop. */
  const clipTime = (spec: Spec, duration: number, elapsed: number) => {
    // Just short of the end: exactly at it, a repeating clip is back at its first frame.
    const end = Math.max(0, duration - 1e-4)
    if (spec.bounce === undefined) return Math.min(duration ? elapsed % duration : 0, end)
    const t = elapsed % (duration * 2 + spec.bounce)
    return Math.max(0, Math.min(end, t < duration ? t : t < duration + spec.bounce ? duration : duration * 2 + spec.bounce - t))
  }
  const pose = (model: Loaded, time: number) => {
    if (!model.mixer || !model.action) return
    model.action.time = time
    model.mixer.update(0)
  }

  const paint = (view: View) => {
    const model = view.model
    const width = view.canvas.clientWidth, height = view.canvas.clientHeight
    if (disposed || !model || !width || !height) return
    const spec = SPECS[view.kind]
    const time = reduced.matches ? Math.min(spec.rest, model.duration - 1e-4) : clipTime(spec, model.duration, view.elapsed)
    const a = view.ascii, shows = a.amount > 0.0001
    const key = `${time} ${view.tilt.x.toFixed(4)} ${view.tilt.y.toFixed(4)} ${shows ? [a.x, a.y, a.amount, a.hover].map(value => value.toFixed(4)).join() : ""}`
    if (key === view.drawn) return
    view.drawn = key
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio)
    const source = renderer.domElement
    if (source.width !== pixelWidth || source.height !== pixelHeight) renderer.setSize(pixelWidth, pixelHeight, false)
    if (view.canvas.width !== pixelWidth || view.canvas.height !== pixelHeight) { view.canvas.width = pixelWidth; view.canvas.height = pixelHeight }
    aim(view.kind)
    pose(model, time)
    // The lean is given in the picture's own axes, whichever way this model's camera faces.
    lean.setFromEuler(leanAngles.set(THREE.MathUtils.degToRad(view.tilt.y * getGradientSettings().srTiltPitch), THREE.MathUtils.degToRad(view.tilt.x * getGradientSettings().srTiltYaw), 0, "YXZ"))
    model.root.quaternion.copy(model.view).multiply(lean).multiply(model.view.clone().invert())
    model.root.visible = true
    // With no circle to show, the model is drawn straight to the canvas.
    if (!shows || !reveal.render(scene, camera, { width, height, ratio, cursor: a, amount: a.amount, hover: a.hover })) renderer.render(scene, camera)
    model.root.visible = false
    // Copied in the same task as the render, while the drawing buffer still holds it.
    view.context.clearRect(0, 0, pixelWidth, pixelHeight)
    view.context.drawImage(source, 0, 0)
  }
  const redraw = (view: View) => { view.drawn = ""; paint(view) }
  // A clip to play, or a lean or the circle still on its way: a still model is drawn only while something moves.
  const moving = (view: View) => view.showing && view.onScreen && !!view.model && !reduced.matches && (!!view.model.mixer || !settled(view) || asciiBusy(view))

  const tick = (now: number) => {
    frame = 0
    // Never negative (a first frame can predate `last`), and never a long jump after a stall.
    const step = Math.min(Math.max(0, now - last) / 1000, 0.05)
    last = now
    let more = false
    const ease = 1 - Math.exp(-step * getGradientSettings().srTiltDamping)
    for (const view of views) {
      if (!moving(view)) continue
      const to = aimedAt(view)
      view.tilt.x += (to.x - view.tilt.x) * ease
      view.tilt.y += (to.y - view.tilt.y) * ease
      view.elapsed += step
      advanceAscii(view, step)
      paint(view)
      more = true
    }
    if (more) frame = requestAnimationFrame(tick)
  }
  /** Starts the loop if something needs it. It ends itself when nothing does. */
  const wake = () => {
    if (frame || disposed || ![...views].some(moving)) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }

  const load = (kind: StageModel) => {
    let pending = models.get(kind)
    if (pending) return pending
    const spec = SPECS[kind]
    pending = Promise.all([loader.loadAsync(spec.url), environment, MeshoptSimplifier.ready]).then(([gltf]) => {
      const meshes: THREE.Mesh[] = []
      // Meshes that came with one material share one chrome; copies of a character share one geometry.
      const dressed = new Map<THREE.Material, THREE.MeshPhysicalMaterial>(), thinned = new Set<THREE.BufferGeometry>()
      gltf.scene.traverse(node => { if (node instanceof THREE.Mesh) meshes.push(node) })
      for (const mesh of meshes) {
        const own = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        const relief = spec.relief && own[0] instanceof THREE.MeshStandardMaterial ? own[0] : null
        let chrome = material
        if (relief?.normalMap) {
          const made = dressed.get(relief)
          if (made) chrome = made
          else {
            chrome = material.clone()
            chrome.normalMap = relief.normalMap
            chrome.normalScale.copy(relief.normalScale)
            reliefs.push(chrome)
            studioTurns.set(chrome, spec.studio ?? 0)
            dressed.set(relief, chrome)
            dress()
          }
          // Only the characters carry a normal map; the scenery keeps every triangle.
          if (spec.thin && !thinned.has(mesh.geometry)) { thinOut(mesh.geometry, spec.thin); thinned.add(mesh.geometry) }
        }
        for (const unused of own) { for (const value of Object.values(unused)) if (value instanceof THREE.Texture && value !== chrome.normalMap) value.dispose(); unused.dispose() }
        mesh.material = chrome
        mesh.frustumCulled = false
      }
      const root = new THREE.Group()
      root.add(gltf.scene)
      const view = viewOf(spec), intoView = view.clone().invert()

      const clip = gltf.animations.find(item => item.name === spec.clip)
      let mixer: THREE.AnimationMixer | null = null, action: THREE.AnimationAction | null = null
      const box = new THREE.Box3()
      if (clip) {
        mixer = new THREE.AnimationMixer(gltf.scene)
        action = mixer.clipAction(clip)
        action.play()
        // A loop is framed on everything it reaches; a growth on where it ends up.
        const times = spec.bounce !== undefined ? [clip.duration - 1e-4] : Array.from({ length: 12 }, (_, i) => clip.duration * i / 12)
        for (const time of times) { action.time = Math.min(time, clip.duration); mixer.update(0); drawnBounds(root, box, intoView) }
      } else drawnBounds(root, box, intoView)

      const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3())
      const scale = Math.min(spec.fit.width / size.x, spec.fit.height / size.y)
      root.scale.setScalar(scale)
      // Its middle goes to the origin of a pivot, and the pivot to its place in the picture, carried round to wherever
      // this model's camera stands. So a lean turns it in place.
      root.position.copy(centre).multiplyScalar(-scale).applyQuaternion(view)
      const pivot = new THREE.Group()
      pivot.add(root)
      pivot.position.set(spec.fit.x + spec.fit.width / 2 - PLATE.width / 2, PLATE.height / 2 - (spec.fit.y + spec.fit.height / 2), 0).applyQuaternion(view)
      pivot.visible = false
      scene.add(pivot)
      return { root: pivot, view, mixer, action, duration: clip?.duration ?? 0 }
    })
    // A failed download may be tried again on the next hover.
    pending.catch(() => models.delete(kind))
    models.set(kind, pending)
    return pending
  }

  const find = (target: Element) => [...views].find(view => view.canvas === target)
  const resized = new ResizeObserver(entries => { for (const entry of entries) { const view = find(entry.target); if (view) redraw(view) } })
  const seen = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const view = find(entry.target)
      if (!view) continue
      view.onScreen = entry.isIntersecting
      if (view.onScreen) paint(view)
    }
    wake()
  })

  const unwatch = watchChromeLook(next => { look = next; dress(); views.forEach(view => { if (view.showing && view.onScreen) redraw(view) }) })

  // Reduced motion has no loop: the circle goes straight to the cursor, and is redrawn as it moves.
  const place = () => { if (reduced.matches) views.forEach(view => { if (view.showing && view.onScreen) { advanceAscii(view, 0); paint(view) } }); else wake() }
  const follow = (event: PointerEvent) => { if (event.pointerType === "mouse") { cursor = { x: event.clientX, y: event.clientY }; place() } }
  // Leaving the window: the models settle back to face front, and the circle fades.
  const forget = () => { cursor = null; place() }
  window.addEventListener("pointermove", follow, { passive: true })
  // A change in the panel shows at once, also on a still model.
  const retune = () => { views.forEach(view => { if (view.showing && view.onScreen) { if (reduced.matches) advanceAscii(view, 0); redraw(view) } }); wake() }
  const unwatchSettings = subscribeGradientSettings(retune)
  const unwatchPreview = subscribeRevealPreview(retune)
  document.documentElement.addEventListener("pointerleave", forget)

  return {
    /** Fetches a model ahead of its first showing, and builds its shader, so that showing it does not stall. */
    async preload(kind: StageModel) {
      const [model] = await Promise.all([load(kind), reveal.ready])
      if (disposed) return
      model.root.visible = true
      renderer.compile(scene, camera)
      model.root.visible = false
    },
    /** Gives `host` a picture of `kind`, leaning with the cursor over `area`. It stays blank and idle until it is shown. */
    attach(kind: StageModel, host: HTMLElement, area: HTMLElement) {
      const canvas = document.createElement("canvas")
      canvas.className = "service-stage-canvas"
      canvas.setAttribute("aria-hidden", "true")
      host.appendChild(canvas)
      const view: View = { kind, canvas, context: canvas.getContext("2d")!, model: null, elapsed: 0, showing: false, onScreen: false, area, tilt: { x: 0, y: 0 }, ascii: blankAscii(), drawn: "" }
      views.add(view)
      resized.observe(canvas)
      seen.observe(canvas)
      return {
        /** Starts the loop from its beginning. */
        show() {
          view.showing = true
          view.elapsed = 0
          view.drawn = ""
          // Already leaning where the cursor is: it arrives in place rather than swinging in.
          view.tilt = aimedAt(view)
          // The circle starts empty and on the cursor, then fades in.
          view.ascii = blankAscii()
          view.context.clearRect(0, 0, canvas.width, canvas.height)
          load(kind).then(model => {
            if (disposed) return
            view.model = model
            if (!view.showing) return
            if (reduced.matches) advanceAscii(view, 0)
            paint(view)
            wake()
          }).catch(error => console.warn("Service model failed to load", kind, error))
        },
        /** Stops all movement. The last frame stays while the panel dissolves. */
        hide() { view.showing = false },
      }
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      window.removeEventListener("pointermove", follow)
      document.documentElement.removeEventListener("pointerleave", forget)
      unwatch()
      unwatchSettings()
      unwatchPreview()
      resized.disconnect()
      seen.disconnect()
      views.forEach(view => view.canvas.remove())
      views.clear()
      scene.traverse(node => { if (node instanceof THREE.Mesh) node.geometry.dispose() })
      for (const chrome of chromes()) { chrome.normalMap?.dispose(); chrome.dispose() }
      studio?.dispose()
      draco.dispose()
      reveal.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

export type ServiceStage = ReturnType<typeof createServiceStage>
export type ServiceView = ReturnType<ServiceStage["attach"]>
