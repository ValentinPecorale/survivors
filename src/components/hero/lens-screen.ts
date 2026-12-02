/**
 * What the searchlight's screen shows. It rests on the skull; each pull of the lever spins a slot-machine reel that runs
 * from top to bottom and lands on a random emoji. One small shared canvas texture, redrawn only while the reel moves.
 * The lamp's materials read it (device-transition.ts).
 */
import * as THREE from "three"
import { uniform } from "three/tsl"
import { getProjectionTexture } from "./projection-image"

const EMOJIS = ["🔥", "⚡", "👀", "🚀", "🌵", "🐅", "🌴", "👽", "🤖", "🦄", "🍕", "🎯", "💡", "🛟", "🧭", "🌙", "⭐", "🎸", "🦖", "🐙", "😎", "🤯", "🥳", "👻", "❤️", "🌈", "🍀", "🏆"]
const SIZE = 256
/** The emoji's size inside the square: small enough to sit inside the screen's frame with room around it. */
const GLYPH = 150
/** The reel's window, centred in the square: symbols enter and leave at its edges, never over the screen's frame. */
const WINDOW = 170
/** Distance from one symbol to the next on the strip. */
const PITCH = 176
/** The stand-in for the resting skull, as the first symbol of a reel that starts from it. */
const SKULL = "skull"
/** The reel runs past its stop by this share of a symbol, then drops back into place. */
const OVERSHOOT = 0.16
/** Share of the reel's time spent spinning; the rest is the settle. */
const SPIN_SHARE = 0.84

/** 1 while the reel's picture is on the screen, 0 for the resting skull. */
export const emojiOn = uniform(0)

let canvas: HTMLCanvasElement | null = null
let texture: THREE.CanvasTexture | null = null
/** What the screen rests on: an emoji, or "" for the skull. */
let current = ""
let strip: string[] = []
const pictures = new Map<string, HTMLCanvasElement>()

export function getEmojiTexture() {
  if (texture) return texture
  canvas = document.createElement("canvas")
  canvas.width = canvas.height = SIZE
  texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** One symbol drawn in the middle of its own square. Emoji are drawn once and kept. */
function picture(symbol: string) {
  const kept = pictures.get(symbol)
  if (kept) return kept
  const square = document.createElement("canvas")
  square.width = square.height = SIZE
  const context = square.getContext("2d")!
  if (symbol === SKULL) {
    const skull = getProjectionTexture().image as HTMLCanvasElement
    const width = GLYPH * 0.86, height = width * skull.height / skull.width
    context.drawImage(skull, (SIZE - width) / 2, (SIZE - height) / 2, width, height)
    return square // not kept: the skull's picture may still be loading
  }
  context.font = `${GLYPH}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`
  context.textAlign = "left"
  context.textBaseline = "alphabetic"
  // Centre on the ink, not the font's box: emoji fonts sit at different heights on each system.
  const box = context.measureText(symbol)
  context.fillText(symbol, (SIZE - box.actualBoundingBoxRight + box.actualBoundingBoxLeft) / 2, (SIZE + box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2)
  pictures.set(symbol, square)
  return square
}

/** The strip at `position` symbols along. As it grows, what is showing moves down and the next one arrives from above. */
function draw(position: number) {
  const map = getEmojiTexture(), context = canvas!.getContext("2d")!
  context.clearRect(0, 0, SIZE, SIZE)
  context.save()
  context.beginPath()
  context.rect(0, (SIZE - WINDOW) / 2, SIZE, WINDOW)
  context.clip()
  const first = Math.max(0, Math.floor(position) - 1)
  for (let index = first; index <= Math.min(strip.length - 1, first + 3); index++) {
    const y = (position - index) * PITCH
    if (Math.abs(y) < SIZE) context.drawImage(picture(strip[index]), 0, y)
  }
  context.restore()
  map.needsUpdate = true
}

/**
 * Set up a reel of `length` symbols from what is showing now to a different random emoji, and put its first frame on the
 * screen. Returns where it will land.
 */
export function startReel(length: number) {
  const pick = (previous: string) => {
    const others = EMOJIS.filter(emoji => emoji !== previous && emoji !== current)
    return others[Math.floor(Math.random() * others.length)]
  }
  strip = [current || SKULL]
  for (let i = 0; i < Math.max(1, length); i++) strip.push(pick(strip[i]))
  // One more past the stop, so the overshoot has something above it.
  strip.push(pick(strip[strip.length - 1]))
  current = strip[strip.length - 2]
  draw(0)
  emojiOn.value = 1
  return current
}

/** `progress` 0..1 through the reel's time: a fast start that slows, runs just past the stop, and drops back. */
export function turnReel(progress: number) {
  const stop = strip.length - 2
  if (stop < 1) return
  const t = Math.min(1, Math.max(0, progress))
  if (t < SPIN_SHARE) draw((stop + OVERSHOOT) * (1 - (1 - t / SPIN_SHARE) ** 3))
  else {
    const u = (t - SPIN_SHARE) / (1 - SPIN_SHARE)
    draw(stop + OVERSHOOT * (1 - u * u * (3 - 2 * u)))
  }
}

/** Back to the skull. */
export function clearScreen() {
  current = ""
  strip = []
  emojiOn.value = 0
}
