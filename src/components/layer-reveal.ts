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

/**
 * Boxes that draw a picture behind their own content, and may mount that drawing only once near the screen (the feed's
 * gradient fields, home-feed.tsx Gradient). The box is the piece, but only its drawing is hidden or masked
 * (globals.css: [data-reveal-slot-hidden], --reveal-mask), so a drawing that mounts later is covered and the text on it
 * keeps its own steps.
 */
const SLOT = ".feed-gradient"
const SLOT_ATTRIBUTE = "data-reveal-slot-hidden"

function collectMedia(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>("*")).filter(element => {
    if (element.closest("svg") || element.closest(FOLLOWS_TEXT)) return false
    if (element.matches(SLOT)) return true
    if (element.parentElement?.closest(SLOT) && element.matches("canvas")) return false // the slot's own drawing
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

/**
 * Boxes that hold text but paint something of their own (a white number badge, a border, a list bullet, a drawn
 * ::before/::after). Hiding the element would take its text with it, so only its paint is switched off
 * (globals.css, [data-reveal-paint-hidden]); the text inside keeps its own steps.
 */
const PAINT_ATTRIBUTE = "data-reveal-paint-hidden"
const drawn = (style: CSSStyleDeclaration) => style.content !== "none" && style.content !== "normal" && style.display !== "none" && style.visibility !== "hidden"
function collectPaint(root: HTMLElement, media: Set<HTMLElement>) {
  return Array.from(root.querySelectorAll<HTMLElement>("*")).filter(element => {
    if (media.has(element) || element.closest("svg") || element.closest(FOLLOWS_TEXT)) return false
    if (!element.childElementCount && !element.textContent?.trim()) return false // empty: a media piece, or nothing
    const style = getComputedStyle(element)
    if (style.display === "none" || style.visibility === "hidden") return false
    const fill = style.backgroundColor !== CLEAR && style.backgroundColor !== GROUND
    const border = ["Top", "Right", "Bottom", "Left"].some(side => parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && !/rgba(.*, 0)$/.test(style.getPropertyValue(`border-${side.toLowerCase()}-color`)))
    const bullet = style.display === "list-item" && style.listStyleType !== "none"
    return fill || border || bullet || style.backgroundImage !== "none" || style.boxShadow !== "none" || drawn(getComputedStyle(element, "::before")) || drawn(getComputedStyle(element, "::after"))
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

/**
 * The cell reveal (the project gallery's and the featured preview's): a mask of 64px cells uncovers a graphic in a random
 * order, in the text reveal's steps and time. Returns a stop that clears the mask.
 */
/**
 * The cells of every picture and video reveal on the site (this one, the project gallery's and the Featured Projects
 * preview). Not a grid of squares: the picture is cut into rows of random heights, each row into cells of random widths,
 * so the pieces are rectangles of all sizes. REVEAL_CELL is the mean height in px (rows run from half to one and a half
 * of it); cells run from half to twice it wide. Every cell has a random rank (skewed by the look's skew): it is open once
 * the revealed share passes it. The shapes depend on the seed and the picture's size, so the same picture always reveals
 * with the same pieces.
 */
export const REVEAL_CELL = 64
export type RevealCell = { x: number; y: number; w: number; h: number; rank: number }
export function revealCells(width: number, height: number, seed: number, skew: number): RevealCell[] {
  const rand = mulberry32((Math.floor(seed * 1000003) ^ Math.imul(Math.round(width), 7919) ^ Math.imul(Math.round(height), 104729)) >>> 0)
  const least = REVEAL_CELL / 2, cells: RevealCell[] = []
  for (let y = 0; y < height;) {
    let h = Math.round(least + rand() * REVEAL_CELL)
    if (height - y - h < least * 0.75) h = height - y // no sliver left at the bottom edge
    for (let x = 0; x < width;) {
      let w = Math.round(least + rand() * REVEAL_CELL * 1.5)
      if (width - x - w < least * 0.75) w = width - x // nor at the right edge
      cells.push({ x, y, w, h, rank: Math.pow(rand(), skew) })
      x += w
    }
    y += h
  }
  return cells
}
/** Fills the cells already open at this share (0..1) of the reveal, white, into a mask canvas. */
export function paintCells(context: CanvasRenderingContext2D, cells: RevealCell[], fraction: number) {
  context.fillStyle = "#fff"
  for (const cell of cells) if (cell.rank < fraction) context.fillRect(cell.x, cell.y, cell.w, cell.h)
}
function cellReveal(element: HTMLElement, look: RevealLook) {
  const { width, height } = element.getBoundingClientRect()
  const w = Math.max(1, Math.ceil(width)), h = Math.max(1, Math.ceil(height))
  const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h
  const context = canvas.getContext("2d")
  // A slot masks only its drawing (globals.css reads --reveal-mask); anything else masks itself.
  const slot = element.matches(SLOT)
  const apply = (url: string) => { if (slot) element.style.setProperty("--reveal-mask", url); else { element.style.maskImage = url; element.style.maskSize = "100% 100%" } }
  const clear = () => { if (slot) element.style.removeProperty("--reveal-mask"); else { element.style.maskImage = ""; element.style.maskSize = "" } }
  if (!context) return clear
  const duration = Math.max(100, look.duration * 1000), steps = Math.max(1, Math.round(look.steps)), start = performance.now()
  let frame = 0, lastStep = -1
  const cells = revealCells(w, h, look.seed, look.skew)
  const paint = (fraction: number) => {
    context.clearRect(0, 0, w, h)
    paintCells(context, cells, fraction)
    apply(`url(${canvas.toDataURL()})`)
  }
  // The first batch shows at once, like the text's first step; the last lands at the reveal's end.
  const draw = (now: number) => {
    const progress = Math.min(1, (now - start) / duration), step = Math.min(steps, Math.floor(progress * steps) + 1)
    if (step !== lastStep) { lastStep = step; paint(step / steps) }
    if (progress < 1) frame = requestAnimationFrame(draw); else clear()
  }
  draw(start)
  return () => { cancelAnimationFrame(frame); clear() }
}

/** `cells`: graphics arrive by the cell reveal instead of appearing whole in one step (page transitions, page-exit.ts). */
export function createLayerReveal(root: HTMLElement, options: { cells?: boolean } = {}) {
  const highlights = typeof CSS !== "undefined" && "highlights" in CSS
  let hidden: Highlight | null = null
  if (highlights) {
    hidden = CSS.highlights.get(HIGHLIGHT) ?? new Highlight()
    CSS.highlights.set(HIGHLIGHT, hidden)
  }
  const ranges = new Set<Range>()
  const elements = new Set<HTMLElement>()
  const timers = new Set<number>()
  const cellStops = new Set<() => void>()
  const announce = (element: HTMLElement) => element.dispatchEvent(new CustomEvent(REVEAL_CHANGE, { bubbles: true }))
  let observers: IntersectionObserver[] = []
  let blocks: Block[] = []
  let removeListeners = () => {}

  /** Boxes whose own paint is the piece, not the whole element (collectPaint). */
  const paint = new Set<HTMLElement>()
  const set = (piece: Piece, visible: boolean) => {
    if (piece instanceof Range) {
      if (visible) { hidden?.delete(piece); ranges.delete(piece) } else { hidden?.add(piece); ranges.add(piece) }
      return
    }
    const attribute = paint.has(piece) ? PAINT_ATTRIBUTE : piece.matches(SLOT) ? SLOT_ATTRIBUTE : "data-reveal-hidden"
    if (visible) { piece.removeAttribute(attribute); elements.delete(piece) }
    else { piece.setAttribute(attribute, ""); elements.add(piece) }
  }
  const later = (seconds: number, run: () => void) => {
    const timer = window.setTimeout(() => { timers.delete(timer); run() }, seconds * 1000)
    timers.add(timer)
  }

  /** Run the steps. Arriving shows bucket 0 first; leaving hides the last bucket first. */
  const play = (block: Block, look: RevealLook, direction: "in" | "out") => {
    let units = block.units
    if (options.cells && direction === "in") {
      // Graphics start with the block and uncover cell by cell over the whole reveal. One already drawn through a mask
      // (a dot strip) cannot take a second one: it stays in the steps.
      const celled = new Set<Piece>()
      for (const word of units) for (const piece of word) if (piece instanceof HTMLElement && !paint.has(piece) && getComputedStyle(piece).maskImage === "none") {
        celled.add(piece)
        cellStops.add(cellReveal(piece, look))
        set(piece, true)
      }
      if (celled.size) {
        units = units.map(word => word.filter(piece => !celled.has(piece))).filter(word => word.length)
        announce(block.element)
      }
    }
    const buckets = buildSteps(units, look)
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
    cellStops.forEach(stopCells => stopCells())
    cellStops.clear()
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
    const media = new Set(collectMedia(root))
    for (const element of media) add(element, [[element]])
    // A painted box joins the steps of the text inside it, so it goes and comes with its own words.
    for (const element of collectPaint(root, media)) {
      paint.add(element)
      const inside = [...grouped.values()].find(block => element.contains(block.element) || block.element.contains(element))
      if (inside) inside.units.push([element])
      else add(element, [[element]])
    }
    blocks = [...grouped.values()]
  }

  return {
    /** `delay` seconds of everything hidden before the first step. */
    enter(look: RevealLook, delay: number) {
      // The delay counts from this call: reading a long page (gather) takes time, which comes out of it.
      const called = performance.now()
      reset()
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
      gather()
      delay = Math.max(0, delay - (performance.now() - called) / 1000)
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
