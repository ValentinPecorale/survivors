/**
 * Layer 2: how a section page's text and content arrive and leave. The effect is RevealText's: units are shuffled and
 * snap on in a few discrete steps, with no fade. The dot grid underneath is layer 1 (hero/dot-layer.ts).
 *
 * It covers every piece of text on the page without wrapping it in a component: single characters are hidden with the
 * CSS Custom Highlight API, so the markup and the line breaks never change. Images, videos and graphics cannot be
 * split, so each one is a single unit in the same steps.
 *
 *   enter()  hide everything, then reveal what is on screen; the rest reveals as it scrolls into view
 *   leave()  take what is on screen away, in the reverse order
 *
 * A transition has to look the same from anywhere on a page. So leave() reads the page as it is at that moment (the
 * view may have been switched, and some graphics only exist once reached), and sections painted in the page's own black
 * are marked, to be see-through while a transition runs: the dot grid is behind them.
 */

export type RevealLook = {
  unit: "char" | "word" | "block"
  order: "random" | "linear"
  /** Seconds from the first step to the last. */
  duration: number
  steps: number
  /** >1 most units land early · <1 most land late */
  skew: number
  seed: number
}

/** Consecutive words per unit when unit = "block". */
const BLOCK_MIN = 2
const BLOCK_MAX = 5
/** While scrolling, a block starts once it is this far inside the bottom of the screen. */
const SCROLL_MARGIN = "0px 0px -8% 0px"
const HIGHLIGHT = "reveal-hidden"
/**
 * Fired on a block's element each time some of it has been hidden or shown, for graphics that are drawn to follow the
 * letters (the bars behind a page's heading, page-intro.tsx).
 */
export const REVEAL_CHANGE = "layer-reveal-change"
/** A graphic marked this way follows its text: it is not a unit of its own. */
const FOLLOWS_TEXT = "[data-reveal-with-text]"
/** Text that ends a full screen on its bottom margin: a screen lined up exactly would leave it inside the scroll margin. */
const ON_SIGHT = "[data-reveal-on-sight]"
/** Content that is hidden as one piece. Other text-free elements with a mask or background image are picked up too. */
const MEDIA = "img, video, canvas, .featured-card-image, .footer-link-dots, .footer-link-fill, .section-line--plain, .dot-rule, .service-dots, .footer-duty-gradient, .work-card-number, .featured-card-num, .work-views button, .work-filters button"
/** The page's black (the card's background, globals.css) and no colour at all, as the browser reports them. */
const GROUND = "rgb(10, 10, 10)"
const CLEAR = "rgba(0, 0, 0, 0)"

/** One thing that can be hidden or shown: a character, or a whole element. */
type Piece = Range | HTMLElement
type Block = { element: HTMLElement; units: Piece[][] }

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** RevealText's buildSteps: group the words into units, shuffle them, deal them into `steps` buckets. */
function buildSteps(words: Piece[][], look: RevealLook) {
  const rand = mulberry32(look.seed)
  let units: Piece[][]
  if (look.unit === "char") units = words.flat().map(piece => [piece])
  else if (look.unit === "word") units = words.slice()
  else {
    units = []
    for (let i = 0; i < words.length;) {
      const size = BLOCK_MIN + Math.floor(rand() * (BLOCK_MAX - BLOCK_MIN + 1))
      units.push(words.slice(i, i + size).flat())
      i += size
    }
  }
  if (look.order !== "linear") {
    for (let i = units.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[units[i], units[j]] = [units[j], units[i]]
    }
  }
  const count = Math.max(1, Math.round(look.steps))
  const buckets: Piece[][] = Array.from({ length: count }, () => [])
  units.forEach((unit, rank) => {
    buckets[Math.min(count - 1, Math.floor(Math.pow(rank / units.length, look.skew) * count))].push(...unit)
  })
  return buckets
}

/** The page's text, as words of single-character ranges grouped under the nearest non-inline element. */
function collectText(root: HTMLElement, splitCharacters: boolean) {
  const blocks = new Map<HTMLElement, Piece[][]>()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? ""
    if (!text.trim()) continue
    let element = node.parentElement
    if (!element || element.closest("svg, script, style, noscript, canvas, [data-reveal-manual]")) continue
    while (element !== root && element.parentElement && getComputedStyle(element).display === "inline") element = element.parentElement
    const words = blocks.get(element) ?? []
    blocks.set(element, words)
    // Without highlight support the text's element is hidden as one piece.
    if (!splitCharacters) { words.push([node.parentElement!]); continue }
    for (const match of text.matchAll(/\S+/g)) {
      const word: Piece[] = []
      let offset = match.index
      for (const character of match[0]) {
        const range = document.createRange()
        range.setStart(node, offset)
        offset += character.length
        range.setEnd(node, offset)
        word.push(range)
      }
      words.push(word)
    }
  }
  return blocks
}

/** A scroll-controlled reverse of the same text reveal, with its own highlight registry. */
export function createScrollTextReveal(root: HTMLElement, name = "traits-scroll-hidden") {
  const supported = typeof CSS !== "undefined" && "highlights" in CSS
  const hidden = supported ? new Highlight() : null
  if (hidden) CSS.highlights.set(name, hidden)
  let signature = "", buckets: Piece[][] = []
  return {
    update(progress: number, look: RevealLook, direction: "in" | "out" = "out") {
      const key = [look.unit, look.order, look.steps, look.skew, look.seed].join()
      if (key !== signature) {
        signature = key
        const words = [...collectText(root, supported).values()].flat()
        buckets = buildSteps(words, look)
      }
      root.style.visibility = (direction === "out" ? progress >= 1 : progress <= 0) ? "hidden" : direction === "in" ? "visible" : ""
      if (!hidden) return
      const switched = Math.floor(Math.max(0, Math.min(1, progress)) * buckets.length)
      buckets.forEach((bucket, i) => bucket.forEach(piece => {
        if (!(piece instanceof Range)) return
        if (direction === "out" ? i >= buckets.length - switched : i >= switched) hidden.add(piece)
        else hidden.delete(piece)
      }))
    },
    destroy() { if (hidden && CSS.highlights.get(name) === hidden) CSS.highlights.delete(name); root.style.visibility = "" },
  }
}

function collectMedia(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>("*")).filter(element => {
    if (element.closest("svg") || element.closest(FOLLOWS_TEXT)) return false
    // A project image or number badge is one visual piece, including its nested canvas or image.
    const projectVisual = element.closest<HTMLElement>(".about-featured .featured-card-image, .about-featured .featured-card-num")
    if (projectVisual) return element === projectVisual
    if (element.matches(MEDIA)) return true
    if (element.childElementCount || element.textContent?.trim()) return false
    const style = getComputedStyle(element)
    // A plain block of colour (a picture's placeholder) is a piece too. The page's own black is not: it is the ground.
    return (!!style.maskImage && style.maskImage !== "none") || style.backgroundImage !== "none" || (style.backgroundColor !== CLEAR && style.backgroundColor !== GROUND)
  })
}

/** Marks what is painted in the page's black, for globals.css to clear while a transition runs. Marks stay. */
function markGrounds(root: HTMLElement) {
  for (const element of root.querySelectorAll<HTMLElement>("*")) if (getComputedStyle(element).backgroundColor === GROUND) element.setAttribute("data-reveal-ground", "")
}

/**
 * Inside a pinned (sticky) frame content does not climb as the page scrolls: whatever sits along the frame's bottom edge
 * stays there, below the scroll margin for good. Such content starts as soon as it is on screen.
 */
function isPinned(element: Element, root: HTMLElement) {
  for (let node: Element | null = element; node && node !== root; node = node.parentElement) if (getComputedStyle(node).position === "sticky") return true
  return false
}

export function createLayerReveal(root: HTMLElement) {
  const highlights = typeof CSS !== "undefined" && "highlights" in CSS
  let hidden: Highlight | null = null
  if (highlights) {
    hidden = CSS.highlights.get(HIGHLIGHT) ?? new Highlight()
    CSS.highlights.set(HIGHLIGHT, hidden)
  }
  const ranges = new Set<Range>()
  const elements = new Set<HTMLElement>()
  const timers = new Set<number>()
  const announce = (element: HTMLElement) => element.dispatchEvent(new CustomEvent(REVEAL_CHANGE, { bubbles: true }))
  let observers: IntersectionObserver[] = []
  let blocks: Block[] = []
  let removeListeners = () => {}

  const set = (piece: Piece, visible: boolean) => {
    if (piece instanceof Range) {
      if (visible) { hidden?.delete(piece); ranges.delete(piece) } else { hidden?.add(piece); ranges.add(piece) }
    } else if (visible) { piece.removeAttribute("data-reveal-hidden"); elements.delete(piece) }
    else { piece.setAttribute("data-reveal-hidden", ""); elements.add(piece) }
  }
  const later = (seconds: number, run: () => void) => {
    const timer = window.setTimeout(() => { timers.delete(timer); run() }, seconds * 1000)
    timers.add(timer)
  }

  /** Run the steps. Arriving shows bucket 0 first; leaving hides the last bucket first. */
  const play = (block: Block, look: RevealLook, direction: "in" | "out") => {
    const buckets = buildSteps(block.units, look)
    buckets.forEach((pieces, k) => {
      const order = direction === "in" ? k : buckets.length - 1 - k
      const at = buckets.length === 1 ? 0 : order / (buckets.length - 1) * look.duration
      const apply = () => { pieces.forEach(piece => set(piece, direction === "in")); announce(block.element) }
      if (at === 0) apply()
      else later(at, apply)
    })
  }

  const stop = () => {
    timers.forEach(timer => window.clearTimeout(timer))
    timers.clear()
    observers.forEach(observer => observer.disconnect())
    observers = []
    removeListeners()
    removeListeners = () => {}
  }
  const reset = () => {
    stop()
    root.removeAttribute("data-revealing")
    for (const range of [...ranges]) set(range, true)
    for (const element of [...elements]) set(element, true)
    for (const block of blocks) announce(block.element)
  }

  const gather = () => {
    markGrounds(root)
    const text = collectText(root, highlights)
    const grouped = new Map<HTMLElement, Block>()
    const add = (element: HTMLElement, units: Piece[][]) => {
      // Reveal the project section together instead of starting each label and image separately.
      const trigger = element.closest<HTMLElement>(".about-featured") ?? element
      const block = grouped.get(trigger) ?? { element: trigger, units: [] }
      block.units.push(...units)
      grouped.set(trigger, block)
    }
    for (const [element, units] of text) add(element, units)
    // A graphic is one word of one piece.
    for (const element of collectMedia(root)) add(element, [[element]])
    blocks = [...grouped.values()]
  }

  return {
    /** `delay` seconds of everything hidden before the first step. */
    enter(look: RevealLook, delay: number) {
      reset()
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
      gather()
      // Marks the first reveal (hold and steps) so the page holds still for it. Reveals that happen on scroll do not.
      root.setAttribute("data-revealing", "")
      later(delay + look.duration, () => root.removeAttribute("data-revealing"))
      const waiting = new Map<Element, Block[]>()
      for (const block of blocks) {
        for (const word of block.units) for (const piece of word) set(piece, false)
        announce(block.element)
        waiting.set(block.element, [...(waiting.get(block.element) ?? []), block])
      }
      const arrive = (element: Element) => {
        const queued = waiting.get(element)
        if (!queued) return
        waiting.delete(element)
        queued.forEach(block => play(block, look, "in"))
      }
      later(delay, () => {
        const onScroll = new IntersectionObserver(entries => {
          for (const entry of entries) if (entry.isIntersecting) { onScroll.unobserve(entry.target); arrive(entry.target) }
        }, { rootMargin: SCROLL_MARGIN })
        const onSight = new IntersectionObserver(entries => {
          for (const entry of entries) if (entry.isIntersecting) { onSight.unobserve(entry.target); arrive(entry.target) }
        })
        // First pass: everything on screen right now, edge to edge. Whatever is not waits for the scroll.
        const first = new IntersectionObserver(entries => {
          first.disconnect()
          for (const entry of entries) if (entry.isIntersecting) arrive(entry.target)
          else (entry.target.matches(ON_SIGHT) || isPinned(entry.target, root) ? onSight : onScroll).observe(entry.target)
        })
        observers = [first, onScroll, onSight]
        for (const element of waiting.keys()) first.observe(element)
      })
      // The end of the page can never climb past the scroll margin.
      const atEnd = () => {
        if (root.scrollTop + root.clientHeight < root.scrollHeight - 2) return
        for (const element of [...waiting.keys()]) {
          const box = element.getBoundingClientRect()
          if (box.bottom > 0 && box.top < window.innerHeight) arrive(element)
        }
      }
      // Keyboard focus must never land on hidden content.
      const focus = (event: FocusEvent) => {
        for (const element of [...waiting.keys()]) if (element.contains(event.target as Node)) arrive(element)
      }
      root.addEventListener("scroll", atEnd, { passive: true })
      root.addEventListener("focusin", focus)
      removeListeners = () => { root.removeEventListener("scroll", atEnd); root.removeEventListener("focusin", focus) }
    },
    leave(look: RevealLook) {
      // Keep what is already hidden hidden; only stop what was still on its way in.
      stop()
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
      gather()
      for (const block of blocks) {
        const box = block.element.getBoundingClientRect()
        if (box.bottom > 0 && box.top < window.innerHeight) play(block, look, "out")
      }
    },
    destroy: reset,
  }
}
