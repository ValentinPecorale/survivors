/**
 * THE dot grid. There is exactly one: one list of dots on one canvas. It is never swapped for a copy.
 *
 *   sky     the camera is turning: each dot is carried through the camera's rotation, so the grid sits in the sky
 *   flat    the turn is over: the rotation is zero, so the same dots sit where the page shows them
 *   reveal  a page transition is running: the same dots switch off (arriving) or on (leaving) in batches
 *
 * The sky (sky-dot-grid.tsx) reports the camera; the navbar reports the transition.
 */
import { getGradientSettings } from "../gradient-settings"

/** The camera this frame, relative to the pose at the end of its turn. */
export type SkyPose = {
  /** Projection matrix terms of the (shifted) lens: elements 0, 5, 8 and 9. */
  lens: [number, number, number, number]
  /** Elements of the rotation from the final pose to the current one (identity once the turn is over). */
  turn: ArrayLike<number>
  /** Where the WebGL canvas sits on screen. */
  frame: { left: number; top: number; width: number; height: number }
}

/** `page`: a page-to-page transition (page-exit.ts). Its dots are the same on both pages, so the skull's gap is left out. */
export type DotReveal = { direction: "in" | "out"; hold: number; duration: number; steps: number; page?: boolean }

/** The halo outside the final frame, as an oval in half-viewport units. √2 is the oval that just contains the frame's corners. */
const HALO_START = Math.SQRT2
const HALO_WIDTH = 0.6
/** Above the transition backdrop (14) and under the card in transition (17). */
const Z_REVEAL = "16"
/** Above the WebGL scene, under the contact form (4) and the headline (5). */
const Z_SKY = "3"

let canvas: HTMLCanvasElement | null = null
let pose: SkyPose | null = null
let reveal: (DotReveal & { start: number }) | null = null
let covered = false
/** The skull's place on screen at the end of the camera's turn (searchlights.tsx), in CSS px: centre and half sizes. null = no gap. */
let hole: { x: number; y: number; rx: number; ry: number } | null = null
/** The gap is a little larger than the skull, with an uneven edge, so the dots stop around it rather than at a box. */
const HOLE_MARGIN = 1.01
let loop = 0
let drawn = ""
/** Each dot: centre x and y in final-frame CSS px, and its reveal rank (0..1), or -1 outside the frame. */
let dots = new Float32Array(0)
let dotsKey = ""

const mix = (value: number) => {
  let hash = Math.imul(value, 0x45d9f3b)
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b)
  return ((hash ^ (hash >>> 16)) >>> 0) / 0xffffffff
}
const smoothstep = (value: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

function build(width: number, height: number) {
  const s = getGradientSettings()
  const key = [width, height, s.projectionColumns, s.projectionDotRatio, s.projectionDotSize, s.projectionDotDensity, s.projectionDotSeed, s.skyEdgeIrregularity].join()
  if (key === dotsKey) return key
  dotsKey = key
  const pitch = Math.max(2, width / s.projectionColumns), rowPitch = pitch * s.projectionDotRatio, size = s.projectionDotSize
  const reach = HALO_START + HALO_WIDTH + 0.2
  const marginX = Math.ceil(width / 2 * (reach - 1) / pitch), marginY = Math.ceil(height / 2 * (reach - 1) / rowPitch)
  const columns = Math.ceil(width / pitch), rows = Math.ceil(height / rowPitch)
  const seed = Math.imul(s.projectionDotSeed, 0x9e3779b9)
  const next: number[] = []
  for (let y = -marginY; y < rows + marginY; y++) for (let x = -marginX; x < columns + marginX; x++) {
    // The pattern repeats every 16 cells.
    if (mix(((y & 15) * 16 + (x & 15)) ^ 0x65d2a9 ^ seed) >= s.projectionDotDensity / 100) continue
    const centerX = Math.round((x + 0.5) * pitch - size / 2) + size / 2
    const centerY = Math.round((y + 0.5) * rowPitch - size / 2) + size / 2
    const inside = x >= 0 && y >= 0 && x < columns && y < rows
    // Inside the final frame the field is even. Outside it, dots thin out into an uneven oval.
    if (!inside) {
      const u = centerX / width * 2 - 1, v = centerY / height * 2 - 1, angle = Math.atan2(v, u)
      const uneven = s.skyEdgeIrregularity / 100 * (0.18 * Math.sin(angle * 3 + 0.8) + 0.1 * Math.sin(angle * 5 - 1.2) + 0.06 * Math.sin(angle * 9 + 2))
      const keep = 1 - smoothstep(Math.hypot(u, v), HALO_START + uneven, HALO_START + HALO_WIDTH + uneven)
      if (mix(Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495)) >= keep) continue
    }
    next.push(centerX, centerY, inside ? mix((y * columns + x) ^ 0x531c3a ^ seed) : -1)
  }
  dots = Float32Array.from(next)
  return key
}

function surface() {
  if (canvas?.isConnected) return canvas
  canvas = document.createElement("canvas")
  canvas.className = "dot-layer"
  canvas.setAttribute("aria-hidden", "true")
  canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none"
  document.body.appendChild(canvas)
  drawn = ""
  return canvas
}

function render() {
  const element = surface(), ctx = element.getContext("2d")
  if (!ctx) return
  const s = getGradientSettings()
  const width = window.innerWidth, height = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2)
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const mode = reveal ? (reduced ? "off" : "reveal") : !covered && pose ? "sky" : "off"
  if (mode === "off") {
    if (drawn !== "off") { ctx.clearRect(0, 0, element.width, element.height); drawn = "off" }
    return
  }

  // How many batches have switched so far. Same clock as the content cells.
  let switched = 0
  if (mode === "reveal" && reveal) {
    const elapsed = (performance.now() - reveal.start) / 1000 - (reveal.direction === "in" ? reveal.hold : 0) - 0.2
    const span = Math.max(0, reveal.duration - 0.2)
    switched = elapsed < 0 ? 0 : span === 0 || reveal.steps === 1 ? reveal.steps : Math.min(reveal.steps, Math.floor(elapsed / span * (reveal.steps - 1) + 1e-6) + 1)
  }

  const fieldKey = build(width, height)
  const view = mode === "sky" && pose ? pose : null
  const state = [fieldKey, dpr, reveal?.page, hole && [hole.x, hole.y, hole.rx, hole.ry].map(Math.round).join(":"), s.projectionDotColor, s.projectionDotOpacity, s.gridOpacityVariation, mode, reveal?.direction, switched,
    view && [...view.lens, view.frame.left, view.frame.top, view.frame.width, view.frame.height, ...Array.from(view.turn)].map(value => value.toFixed(6))].join()
  element.style.zIndex = mode === "reveal" ? Z_REVEAL : Z_SKY
  if (state === drawn) return
  drawn = state

  const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr)
  if (element.width !== pixelWidth || element.height !== pixelHeight) { element.width = pixelWidth; element.height = pixelHeight }
  ctx.clearRect(0, 0, pixelWidth, pixelHeight)
  ctx.fillStyle = s.projectionDotColor
  ctx.globalAlpha = s.projectionDotOpacity
  ctx.beginPath()
  const paths = s.gridOpacityVariation > 0 ? Array.from({ length: 16 }, () => new Path2D()) : null
  const size = s.projectionDotSize, half = size / 2
  // Every dot covers whole device pixels, moving or still, so it never changes sharpness or brightness.
  const side = Math.max(1, Math.round(size * dpr))
  const r = view?.turn
  // The skull sits at the centre of the final frame: no dots there (an oval around it, in final-frame px).
  const gap = reveal?.page ? null : hole
  const holeRx = gap ? gap.rx * HOLE_MARGIN : 0, holeRy = gap ? gap.ry * HOLE_MARGIN : 0
  const holeX = gap?.x ?? 0, holeY = gap?.y ?? 0
  for (let i = 0; i < dots.length; i += 3) {
    let screenX = dots[i], screenY = dots[i + 1]
    if (gap) {
      const u = (screenX - holeX) / holeRx, v = (screenY - holeY) / holeRy
      // A slightly ragged edge: each dot gets its own small offset on the oval.
      if (u * u + v * v < 1 + 0.18 * (mix((i / 3) ^ 0x2c1b3c6d) - 0.5)) continue
    }
    if (mode === "reveal" && reveal) {
      const rank = dots[i + 2]
      if (rank < 0) continue
      const batch = Math.min(reveal.steps - 1, Math.floor(rank * reveal.steps))
      // Arriving, batches switch off first to last. Leaving, they switch on last to first.
      const on = reveal.direction === "in" ? batch >= switched : batch >= reveal.steps - switched
      if (!on) continue
    } else if (view && r) {
      // Final-frame pixel → ray through the lens → rotate into today's camera → back onto the screen.
      const [e0, e5, e8, e9] = view.lens, { left, top, width: w, height: h } = view.frame
      const rayX = ((screenX - left) / w * 2 - 1 + e8) / e0
      const rayY = (1 - (screenY - top) / h * 2 + e9) / e5
      const z = r[2] * rayX + r[6] * rayY - r[10]
      if (z >= -0.05) continue // behind the camera
      const x = r[0] * rayX + r[4] * rayY - r[8], y = r[1] * rayX + r[5] * rayY - r[9]
      screenX = left + ((e0 * x + e8 * z) / -z + 1) / 2 * w
      screenY = top + (1 - (e5 * y + e9 * z) / -z) / 2 * h
    }
    if (screenX < -half || screenY < -half || screenX > width + half || screenY > height + half) continue
    // The small bias keeps a dot from flipping between two pixels on floating point noise.
    const x = Math.round((screenX - half) * dpr + 0.001), y = Math.round((screenY - half) * dpr + 0.001)
    if (paths) {
      const bin = Math.min(15, Math.floor(mix((i / 3) ^ 0x4e49f3) * 16))
      paths[bin].rect(x, y, side, side)
    } else ctx.rect(x, y, side, side)
  }
  if (paths) paths.forEach((path, bin) => { ctx.globalAlpha = s.projectionDotOpacity * (1 - s.gridOpacityVariation * (bin + 0.5) / 16); ctx.fill(path) })
  else ctx.fill()
}

/** Called by the searchlight: where the skull is, so the dots leave room for it. */
export function setSkyHole(next: { x: number; y: number; rx: number; ry: number } | null) {
  if (next && hole && Math.abs(next.x - hole.x) + Math.abs(next.y - hole.y) + Math.abs(next.rx - hole.rx) + Math.abs(next.ry - hole.ry) < 0.5) return
  hole = next
  drawn = ""
}

/** Called by the sky once per frame, after the camera is posed. null = the camera is not heading to the sky. */
export function setSkyPose(next: SkyPose | null) {
  pose = next
  render()
}

/** Called by the navbar. `cardUp` = a page is on screen, so outside a transition the grid is hidden behind it. */
export function setDotTransition(next: DotReveal | null, cardUp: boolean) {
  cancelAnimationFrame(loop)
  reveal = next ? { ...next, start: performance.now() } : null
  covered = cardUp
  render()
  if (!reveal) return
  const tick = () => { render(); loop = requestAnimationFrame(tick) }
  loop = requestAnimationFrame(tick)
}
