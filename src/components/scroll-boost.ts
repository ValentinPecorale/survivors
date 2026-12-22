/**
 * How hard the visitor is scrolling right now, as a speed multiplier for things that should run faster while they do
 * (the footer's running animals). 1 at rest, up to MAX_BOOST.
 *
 * Input is the wheel / trackpad / touch movement itself (in either direction), not only the page's scroll position, so it
 * still registers at the very bottom of the page where the document can no longer move. The multiplier climbs fast
 * (RISE_MS) so it feels attached to the hand, and settles back slowly (FALL_MS), like momentum running out.
 */
const MAX_BOOST = 4
/** px/s of scrolling that adds 1× of speed: a gentle scroll gives ~1.5×, a fast flick reaches the cap. */
const PX_PER_S_PER_STEP = 600
const RISE_MS = 120, FALL_MS = 700
/** Input older than this no longer counts as "scrolling". */
const IDLE_MS = 120

let started = false
let target = 1, current = 1, lastInput = 0, lastRead = 0, lastScrollY = 0, lastScrollAt = 0

function feed(pixels: number, at: number, since: number) {
  const seconds = Math.max(0.008, (at - since) / 1000)
  const velocity = Math.abs(pixels) / seconds
  target = Math.max(target, Math.min(MAX_BOOST, 1 + velocity / PX_PER_S_PER_STEP))
  lastInput = at
}

function start() {
  if (started || typeof window === "undefined") return
  started = true
  lastScrollY = window.scrollY
  let wheelAt = 0, touchY: number | null = null, touchAt = 0
  window.addEventListener("wheel", event => {
    const now = performance.now()
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1)
    feed(pixels, now, wheelAt && now - wheelAt < 200 ? wheelAt : now - 16)
    wheelAt = now
  }, { passive: true })
  window.addEventListener("touchstart", event => { touchY = event.touches[0]?.clientY ?? null; touchAt = performance.now() }, { passive: true })
  window.addEventListener("touchmove", event => {
    const y = event.touches[0]?.clientY, now = performance.now()
    if (touchY === null || y === undefined) return
    feed(y - touchY, now, touchAt)
    touchY = y; touchAt = now
  }, { passive: true })
  // Keyboard and scrollbar scrolling only show up as the page moving.
  window.addEventListener("scroll", () => {
    const now = performance.now(), y = window.scrollY
    feed(y - lastScrollY, now, lastScrollAt && now - lastScrollAt < 200 ? lastScrollAt : now - 16)
    lastScrollY = y; lastScrollAt = now
  }, { passive: true })
}

/** The current multiplier (1 = normal speed). Call it every frame; it eases toward the input on its own clock. */
export function scrollBoost() {
  start()
  const now = performance.now()
  if (now - lastInput > IDLE_MS) target = 1
  const dt = lastRead ? Math.min(100, now - lastRead) : 16
  lastRead = now
  const rate = target > current ? RISE_MS : FALL_MS
  current += (target - current) * (1 - Math.exp(-dt / rate))
  // Fresh input is a peak, not a floor: let the next reading of the wheel set it again.
  if (target > 1) target = 1 + (target - 1) * Math.exp(-dt / IDLE_MS)
  return current
}
