"use client"
import { useEffect, useMemo } from "react"
import * as THREE from "three"
import { abs, dot, float, floor, fract, length, normalGeometry, positionGeometry, screenCoordinate, screenSize, sin, step, texture as tslTexture, uniform, uv, vec2, vec3 } from "three/tsl"
import { MeshBasicNodeMaterial, MeshPhysicalNodeMaterial } from "three/webgpu"
import { emojiOn, getEmojiTexture } from "./lens-screen"
import { getGradientSettings } from "../gradient-settings"

export const deviceReveal = { active: false, progress: 0 }
// AsciiMaterialReveal: 0.6s hold on ASCII, then chrome replaces random ASCII cells in 8 steps over 0.6s (seed 1, 147-column grid).
export const deviceTransition = { delay: 0.6, duration: 0.6, steps: 8, seed: 1, columns: 147 } as const
/**
 * The searchlight's lens, measured from the model (Plant_Searchlight_v2, in the units below): a flat glass disc facing +z and tilted up by
 * about 19 degrees. The skull is a planar projection along that axis onto the glass, so it takes the lens's own perspective: it
 * foreshortens with the lamp's orientation, not with the camera.
 */
const LENS_AXIS = new THREE.Vector3(0, 0.323, 0.946).normalize()
const LENS_RIGHT = new THREE.Vector3(1, 0, 0)
const LENS_UP = new THREE.Vector3(0, LENS_AXIS.z, -LENS_AXIS.y)
const LENS_PLANE = 0.5 // the glass is a flat disc at 0.54 along the axis; the rim and barrel front edge sit just in front of it
const LENS_CENTRE_V = 0.1 // the disc is centred this far up its own v axis
const LENS_RADIUS = 0.58 // inside the rim
/** The lit screen is a rectangle, like the lamp's housing: its half width, and how far it reaches up and down from the centre. */
const SCREEN_HALF = { x: 0.5, y: 0.4 }
/** The framed screen's centre on the glass: lower and a little to the side of the lens centre (as the old emoji sat). */
const SCREEN_CENTRE = { u: 0.03, v: -0.14 }
/** Kept clear inside the screen's edges, so no glyph lands on the frame. */
const SCREEN_MARGIN = 0.02
const DECAL_SIZE = 0.92 // skull width; the glass is about 1.24 across, the skull's corners stay inside the rim

/** The folding lamp's mesh is in lamp units; the lens was measured on the same lamp normalised to [-1, 1]. */
const LENS_ORIGIN = new THREE.Vector3(0, 0.949, 0)
const LENS_UNIT = 0.949

export const screenOn = uniform(0)
const revealed = uniform(0)

/** The reveal's cell test: 1 where chrome has already replaced the ASCII. Same grid and seed as the original transition. */
function revealCells() {
  const cellW = screenSize.x.div(deviceTransition.columns)
  const cell = floor(screenCoordinate.div(vec2(cellW, cellW.mul(2))))
  const random = fract(sin(dot(cell.add(deviceTransition.seed * 17.17), vec2(12.9898, 78.233))).mul(43758.5453))
  return step(random, revealed.sub(1e-4)).max(step(0.9999, revealed))
}

/** The emoji sits in the middle of the framed screen, which is lower and a little to the side of where the skull is projected. */
const EMOJI_CENTRE = { u: 0.03, v: -0.04 }

/** Where a screen picture sits, centred at (u, v): its uv, and 1 where that is on the lens glass. */
function lensDecal(u = 0, v: number = LENS_CENTRE_V) {
  // The resting (unskinned) position, so the skull stays on the glass whatever the bones are doing.
  const point = positionGeometry.sub(vec3(LENS_ORIGIN)).div(LENS_UNIT)
  const onLens = vec2(dot(point, vec3(LENS_RIGHT)), dot(point, vec3(LENS_UP)).sub(LENS_CENTRE_V))
  const uvDecal = onLens.sub(vec2(u, v - LENS_CENTRE_V)).div(DECAL_SIZE).add(0.5)
  const inside = step(0, uvDecal.x).mul(step(uvDecal.x, 1)).mul(step(0, uvDecal.y)).mul(step(uvDecal.y, 1))
  const facing = step(LENS_PLANE, dot(point, vec3(LENS_AXIS))).mul(step(0.8, dot(normalGeometry, vec3(LENS_AXIS))))
  const onGlass = facing.mul(step(length(onLens), LENS_RADIUS))
  // The lit screen: the same front face, in a rectangle (not the disc).
  const onScreen = onLens.sub(vec2(SCREEN_CENTRE.u, SCREEN_CENTRE.v))
  const screen = facing.mul(step(abs(onScreen.x), SCREEN_HALF.x - SCREEN_MARGIN)).mul(step(abs(onScreen.y), SCREEN_HALF.y - SCREEN_MARGIN))
  return { uv: uvDecal, area: inside.mul(onGlass), glass: screen, onScreen }
}


/** Where the chrome is cut away for the ASCII-pass overlay. The screen now draws its own picture (screenMaterial), so: nowhere. */
function decalMask() {
  return float(0).mul(emojiOn)
}

/**
 * The screen's picture, in the site's dot-video treatment (dot-video.tsx): a faint grid of dots over the whole screen, and the
 * skull drawn as ASCII glyphs where it is lit (" .:-=+*#%@" by brightness). Drawn once into a canvas the size of the screen.
 */
const SCREEN_COLUMNS = 22
const SCREEN_SKULL_SHARE = 0.9 // the skull's height as a share of the screen's (its own outline, not its picture)
let screenTexture: THREE.CanvasTexture | null = null
/**
 * The model's own screen: the white panel in the body's texture (Spotlight_base, 1024 px), in uv. The texture holds it turned
 * 90°: its long side (the screen's width) runs along v. Mapping the picture through these uvs puts it exactly on the screen,
 * in the screen's own perspective.
 */
const SCREEN_UV = { u0: 605 / 1024, u1: 733 / 1024, v0: 558 / 1024, v1: 758 / 1024 }
/** Inset inside the panel's edges, as a share of each side, so nothing touches the bezel. */
const SCREEN_UV_INSET = 0.03
/** How the picture's axes lie on the panel (checked on the model): which uv runs along the picture's width, and flips. */
const SCREEN_UV_TURN = { widthAlongV: true, flipX: true, flipY: true }

function getScreenTexture() {
  if (screenTexture) return screenTexture
  // The picture in the panel's own proportions (its long side over its short side, at even texel density).
  const width = SCREEN_UV.v1 - SCREEN_UV.v0, height = SCREEN_UV.u1 - SCREEN_UV.u0
  const canvas = document.createElement("canvas")
  canvas.width = 704; canvas.height = Math.round(704 * height / width)
  screenTexture = new THREE.CanvasTexture(canvas)
  screenTexture.colorSpace = THREE.SRGBColorSpace
  const texture = screenTexture, image = new Image()
  image.onload = () => {
    const context = canvas.getContext("2d")!, s = getGradientSettings()
    const cell = canvas.width / SCREEN_COLUMNS, rows = Math.floor(canvas.height / cell)
    const top = (canvas.height - rows * cell) / 2
    // The skull's own outline in its picture (its dark pixels), so the shape fills the screen and not the picture's margins.
    const probe = document.createElement("canvas"); probe.width = image.width; probe.height = image.height
    const probeContext = probe.getContext("2d", { willReadFrequently: true })!
    probeContext.drawImage(image, 0, 0)
    const all = probeContext.getImageData(0, 0, image.width, image.height).data
    let left = image.width, right = 0, up = image.height, down = 0
    for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
      const at = (y * image.width + x) * 4
      if (all[at + 3] > 64 && all[at] + all[at + 1] + all[at + 2] < 384) { left = Math.min(left, x); right = Math.max(right, x); up = Math.min(up, y); down = Math.max(down, y) }
    }
    const cropW = Math.max(1, right - left + 1), cropH = Math.max(1, down - up + 1)
    // The skull, read one sample per cell (its dark pixels are the shape).
    const skullH = rows * SCREEN_SKULL_SHARE, skullW = skullH * cropW / cropH
    const sample = document.createElement("canvas"), columns = SCREEN_COLUMNS
    sample.width = columns; sample.height = rows
    const sampler = sample.getContext("2d", { willReadFrequently: true })!
    sampler.fillStyle = "#fff"; sampler.fillRect(0, 0, columns, rows)
    sampler.drawImage(image, left, up, cropW, cropH, (columns - skullW) / 2, (rows - skullH) / 2, skullW, skullH)
    const pixels = sampler.getImageData(0, 0, columns, rows).data
    const glyphs = " .:-=+*#%@"
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.font = `bold ${Math.round(cell * 1.1)}px monospace`; context.textAlign = "center"; context.textBaseline = "middle"
    for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
      const at = (j * columns + i) * 4
      const ink = 1 - (pixels[at] * 0.2126 + pixels[at + 1] * 0.7152 + pixels[at + 2] * 0.0722) / 255
      const x = (i + 0.5) * cell, y = top + (j + 0.5) * cell
      const glyph = glyphs[Math.min(glyphs.length - 1, Math.floor(ink * glyphs.length))]
      if (ink > 0.35 && glyph !== " ") { context.globalAlpha = 1; context.fillStyle = s.aboutDotColor; context.fillText(glyph, x, y) }
      else { context.globalAlpha = Math.min(1, s.aboutGridOpacity * 1.6); context.fillStyle = s.aboutGridColor; const size = Math.max(3, cell * 0.22); context.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size) }
    }
    texture.needsUpdate = true
  }
  image.src = "/images/skull-projection.png"
  return screenTexture
}

/** The screen picture laid on the glass, in its own colours (the clean pass: not re-drawn as ASCII), in the reveal's cells. */
function screenMaterial(side: THREE.Side) {
  // Where this point is on the panel, 0..1 each way, from the mesh's own uvs.
  const panelU = uv().x.sub(SCREEN_UV.u0).div(SCREEN_UV.u1 - SCREEN_UV.u0), panelV = uv().y.sub(SCREEN_UV.v0).div(SCREEN_UV.v1 - SCREEN_UV.v0)
  const inset = SCREEN_UV_INSET
  const onPanel = step(inset, panelU).mul(step(panelU, 1 - inset)).mul(step(inset, panelV)).mul(step(panelV, 1 - inset))
  // Into the picture's own axes (x along its width, y up).
  const along = SCREEN_UV_TURN.widthAlongV ? panelV : panelU, across = SCREEN_UV_TURN.widthAlongV ? panelU : panelV
  const pictureX = SCREEN_UV_TURN.flipX ? float(1).sub(along) : along, pictureY = SCREEN_UV_TURN.flipY ? float(1).sub(across) : across
  const pictureUV = vec2(pictureX, pictureY).sub(inset).div(1 - 2 * inset)
  const picture = tslTexture(getScreenTexture(), pictureUV)
  const material = new MeshBasicNodeMaterial({ color: "#ffffff", fog: false, toneMapped: false })
  material.colorNode = picture.rgb
  material.opacityNode = revealCells().mul(onPanel).mul(screenOn).mul(float(1).sub(emojiOn)).mul(step(0.08, picture.a))
  material.alphaTest = 0.04
  material.side = side
  material.polygonOffset = true; material.polygonOffsetFactor = -4; material.polygonOffsetUnits = -4
  return material
}

/** The emoji, in its own colours, laid over the glass in the same reveal cells as the chrome. */
function emojiMaterial(side: THREE.Side) {
  const lens = lensDecal(EMOJI_CENTRE.u, EMOJI_CENTRE.v), picture = tslTexture(getEmojiTexture(), lens.uv)
  const material = new MeshBasicNodeMaterial({ color: "#ffffff", fog: false, toneMapped: false })
  material.colorNode = picture.rgb
  material.opacityNode = revealCells().mul(lens.area).mul(emojiOn).mul(step(0.5, picture.a))
  material.alphaTest = 0.5
  material.side = side
  material.polygonOffset = true; material.polygonOffsetFactor = -4; material.polygonOffsetUnits = -4
  return material
}

/**
 * Chrome that only exists in the cells already picked by the reveal, and not under the skull. The device keeps its ASCII material on
 * layer 0 the whole time, so unrevealed cells still show ASCII; the chrome copy is a child on layer 1 (the clean pass) that discards the
 * other cells. Where the skull is on the glass, the chrome is cut away and an ASCII-pass overlay (layer 0, bright) shows through as glyphs instead.
 */
function revealMaterial(chrome: MeshPhysicalNodeMaterial, side: THREE.Side, mask?: ReturnType<typeof decalMask>) {
  const material = chrome.clone()
  material.opacityNode = mask ? revealCells().mul(float(1).sub(step(0.5, mask))) : revealCells()
  material.alphaTest = 0.5
  material.side = side
  return material
}
function skullOverlayMaterial(side: THREE.Side, mask: ReturnType<typeof decalMask>) {
  const material = new MeshBasicNodeMaterial({ color: "#ffffff", fog: false, toneMapped: false })
  material.colorNode = vec3(1, 1, 1)
  material.opacityNode = revealCells().mul(step(0.5, mask))
  material.alphaTest = 0.5
  material.side = side
  material.polygonOffset = true; material.polygonOffsetFactor = -2; material.polygonOffsetUnits = -2
  return material
}

/** A second draw of a mesh with another material. A rigged mesh's copy follows the same bones. */
function twin(source: THREE.Mesh, material: THREE.Material | THREE.Material[]) {
  if (!(source instanceof THREE.SkinnedMesh)) return new THREE.Mesh(source.geometry, material)
  const copy = new THREE.SkinnedMesh(source.geometry, material)
  copy.bind(source.skeleton, source.bindMatrix)
  return copy
}

export function useDeviceTransition(chrome: MeshPhysicalNodeMaterial) {
  const controller = useMemo(() => {
    let active: THREE.Object3D | null = null
    let copies: THREE.Mesh[] = []
    let materials: THREE.Material[] = []
    let t = 0, hold = 0
    const restore = () => {
      copies.forEach(copy => copy.removeFromParent())
      materials.forEach(m => m.dispose())
      active = null; copies = []; materials = []; t = 0; hold = 0
      revealed.value = 0; deviceReveal.active = false; deviceReveal.progress = 0
    }
    /** A twin of `part` in `make`'s materials, one per material the part has, drawn as its child. */
    const cover = (part: THREE.Mesh, make: (side: THREE.Side) => THREE.Material, layer: number, order = 0) => {
      const list = (Array.isArray(part.material) ? part.material : [part.material]).map(source => make(source.side))
      materials.push(...list)
      const copy = twin(part, Array.isArray(part.material) ? list : list[0])
      copy.layers.set(layer); copy.frustumCulled = false; copy.renderOrder = order
      part.add(copy); copies.push(copy)
    }
    return { restore, update(target: THREE.Object3D | null, delta: number, _pointer: THREE.Vector2, reduced: boolean, reverse = false) {
      if (target !== active) {
        restore()
        if (target) {
          active = target
          const mask = decalMask()
          // Every part of the lamp gets the chrome, whatever material it came with. Collected first: the twins are meshes too.
          const parts: { mesh: THREE.Mesh; isLever: boolean }[] = []
          const collect = (object: THREE.Object3D, isLever: boolean) => {
            const lever = isLever || object.name.startsWith("SpotFold_Lever") || object.name === "LeverStill"
            if (object instanceof THREE.Mesh) parts.push({ mesh: object, isLever: lever })
            object.children.forEach(child => collect(child, lever))
          }
          collect(target, false)
          for (const { mesh, isLever } of parts) {
            // The screen is somewhere on the body; the masks pick out the glass itself.
            cover(mesh, side => revealMaterial(chrome, side, isLever ? undefined : mask), 1)
            if (isLever) continue
            cover(mesh, side => skullOverlayMaterial(side, mask), 0, 1)
            cover(mesh, side => emojiMaterial(side), 1, 2)
            cover(mesh, side => screenMaterial(side), 1, 3)
          }
          deviceReveal.active = true
        }
      }
      if (!active) return
      const dt = Math.min(delta, 0.1)
      if (reduced) t = reverse ? 0 : 1
      else if (reverse) { t = Math.max(0, t - dt / deviceTransition.duration); if (t === 0) hold = 0 } // the same cells, the same 8 steps, backwards
      else { hold += dt; if (hold > deviceTransition.delay) t = Math.min(1, t + dt / deviceTransition.duration) }
      deviceReveal.progress = t
      // Stop-motion: 8 discrete steps, not a continuous fade.
      revealed.value = Math.ceil(t * deviceTransition.steps) / deviceTransition.steps
    } }
  }, [chrome])
  useEffect(() => () => controller.restore(), [controller])
  return controller
}
