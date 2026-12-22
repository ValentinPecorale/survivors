import { createLayerReveal } from "./layer-reveal"
import { getGradientSettings } from "./gradient-settings"
import { setDotTransition } from "./hero/dot-layer"

/**
 * The page-to-page transition, the one the section cards used (navbar.tsx on the run-locally branch), now between routes:
 *
 *  Leaving  the page's content unreveals (layer-reveal.ts leave(): text in shuffled steps, each picture as one piece).
 *           The site's dot grid (hero/dot-layer.ts) starts switching ON just before the last of it goes; the route
 *           changes when the last batch is on.
 *  Arriving the dots hold, then switch OFF in batches. The new page's content (layer-reveal.ts enter(), pictures by the
 *           cell reveal) starts coming in just before the last dot goes.
 *
 * "Just before" is one overlap for both handovers: the Site tab's Text reveal lead (textRevealLead, seconds).
 * All timing is the Site tab's: Text reveal seconds / steps / lead, Page transition hold / dot seconds / dot steps.
 */
const DOT_LEAD_MS = 200

type Reveal = ReturnType<typeof createLayerReveal>
let leaving: Reveal | null = null
let arriving: { root: HTMLElement; reveal: Reveal } | null = null
let running = false
let timer = 0

const lookOf = () => {
  const s = getGradientSettings()
  return { s, look: { unit: s.textRevealUnit, order: s.textRevealOrder, duration: s.textRevealDuration, steps: s.textRevealSteps, skew: s.textRevealSkew, seed: s.textRevealSeed } }
}
const dots = (direction: "in" | "out") => {
  const s = getGradientSettings()
  setDotTransition({ direction, hold: s.projectionHold, duration: s.projectionDotDuration, steps: s.projectionDotSteps, page: true }, true)
}

// The page the URL shows. Next keeps the previous route mounted but hidden, so pick by path, never by DOM order.
const currentRoot = () => window.location.pathname === "/"
  ? document.querySelector<HTMLElement>("main:not([hidden])")
  : Array.from(document.querySelectorAll<HTMLElement>(".project-detail")).find(element => element.getClientRects().length > 0) ?? null

/** True while a page transition runs: anything that moves the page then should jump, not glide (it is under the dots). */
export const pageTransitionRunning = () => running

export function playExit(root: HTMLElement | null, done: () => void) {
  if (running) return
  if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { done(); return }
  running = true
  window.clearTimeout(timer)
  const { s, look } = lookOf()
  // The page that arrived by transition keeps its controller: what has not revealed yet stays hidden on the way out.
  leaving = arriving?.root === root ? arriving.reveal : createLayerReveal(root)
  if (arriving?.root !== root) arriving?.reveal.destroy()
  arriving = null
  leaving.leave(look)
  // Content going → dots start (one overlap before the last cells go; the dots' own 0.2 s lead counts in it) → all on → route.
  const overlap = Math.max(0, s.textRevealLead)
  timer = window.setTimeout(() => {
    dots("out")
    timer = window.setTimeout(() => {
      // From here until the new page's reveal has hidden its content, no page shows (globals.css).
      document.documentElement.classList.add("page-swapping")
      done()
    }, s.projectionDotDuration * 1000 + DOT_LEAD_MS)
  }, Math.max(0, (look.duration - overlap) * 1000 - DOT_LEAD_MS))
}

/** site-shell.tsx, once the new route shows: dots off, and the new page's content in, shortly before they are gone. */
export function cleanupExit() {
  leaving?.destroy(); leaving = null
  if (!running) return
  const { s, look } = lookOf()
  dots("in")
  const dotsStart = performance.now()
  // The content starts one overlap before the last dots switch off.
  // (The dot layer ends its switching at hold + dot seconds: its 0.2 s lead is inside its duration.)
  const contentDelay = Math.max(0, s.projectionHold + s.projectionDotDuration - Math.max(0, s.textRevealLead))
  let tries = 0
  // The new page may take a frame or two to mount (Suspense).
  const begin = () => {
    const root = currentRoot()
    if (!root && tries++ < 30) { requestAnimationFrame(begin); return }
    // The page must be readable (not hidden by CSS) while the reveal reads it, or what is hidden is skipped and shows
    // untouched later. Reading and hiding happen in this same task, so nothing is painted in between.
    document.documentElement.classList.remove("page-swapping")
    if (root) {
      const reveal = createLayerReveal(root, { cells: true })
      // Hides everything at once, then reveals; the delay counts from the dots' start, not from the page mounting.
      reveal.enter(look, Math.max(0, contentDelay - (performance.now() - dotsStart) / 1000))
      arriving = { root, reveal }
    }
  }
  begin()
  timer = window.setTimeout(() => {
    setDotTransition(null, false)
    running = false
  }, (contentDelay + look.duration) * 1000)
}
