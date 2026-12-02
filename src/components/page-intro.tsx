"use client"

/**
 * The first screen of every section page (Figma 345:491): the page's H1 at the bottom left, each rendered line on its
 * own bar of the interactive mesh gradient (the same one behind the typewriter words, with the same panel palette).
 *
 * The bars arrive and leave with the letters: each letter owns the slice of bar behind it, so the page reveal builds
 * the gradient and the words as one thing.
 *
 * One gradient canvas covers the whole heading and is clipped to the bars, so the light stays continuous from line to
 * line and the page pays for one WebGL context, not one per line. The bars are measured from the lines the browser
 * actually sets, so they follow the copy at any width.
 */
import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react"
import { useGradientSettings } from "./gradient-settings"
import { MeshGradient } from "./highlight-gradient"
import { REVEAL_CHANGE } from "./layer-reveal"

/** From the design, as shares of the 63px type: a 74px bar, centred on its 77.3px line, that ends a hair past the first and last letter. */
const BAR_HEIGHT = 74 / 63
const BAR_REACH = 1 / 63
const SHORT_BAR_HEIGHT = 56 / 63
/** The gradient never idles here: it is on screen as long as the heading is. */
const NEVER_IDLE = { current: false }

/**
 * A short closing line is underlined, as in the design (“That’s why it survives.”). A long last sentence stays plain:
 * underlined across several lines it stops reading as emphasis.
 */
const CLOSING_MAX = 40
function splitClosing(text: string) {
  const match = text.trim().match(/^([\s\S]*[.!?])\s+([^.!?]+[.!?])$/)
  return match && match[2].length <= CLOSING_MAX ? { lead: match[1], closing: match[2] } : { lead: text.trim(), closing: "" }
}

/** A slice of one bar: the room behind one letter (and the space that follows it), in the bars box's coordinates. */
type Slice = { node: Node; offset: number; line: number; from: number; to: number; y: number; height: number }

/**
 * How far a letter's visible shape sits inside its text box at each side, in px. The box carries the typeface's own
 * spacing (different for a W, a t and a full stop), so the bars are measured to the shapes to end evenly on every line.
 */
function sideSpacing(letter: string, font: string, boxWidth: number, brush: CanvasRenderingContext2D) {
  brush.font = font
  const ink = brush.measureText(letter)
  return { left: -ink.actualBoundingBoxLeft, right: boxWidth - ink.actualBoundingBoxRight }
}

/** Cut each line's bar into one slice per letter. The edges are whole px and shared, so neighbours join without a seam. */
function measureSlices(heading: HTMLElement, box: HTMLElement, barHeight: number): Slice[] {
  const origin = box.getBoundingClientRect(), size = parseFloat(getComputedStyle(heading).fontSize)
  const lines: { middle: number; letters: { node: Node; offset: number; left: number; right: number }[] }[] = []
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT), range = document.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // Spaces get no slice of their own: one left hanging at the end of a line must not stretch its bar.
    for (const letter of (node.textContent ?? "").matchAll(/\S/gu)) {
      range.setStart(node, letter.index)
      range.setEnd(node, letter.index + letter[0].length)
      const rect = range.getBoundingClientRect()
      if (!rect.width) continue
      const middle = (rect.top + rect.bottom) / 2
      let line = lines.find(candidate => Math.abs(candidate.middle - middle) < size / 2)
      if (!line) lines.push(line = { middle, letters: [] })
      line.letters.push({ node, offset: letter.index, left: rect.left, right: rect.right })
    }
  }
  const height = size * barHeight, reach = size * BAR_REACH
  const style = getComputedStyle(heading), font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const brush = document.createElement("canvas").getContext("2d")!
  return lines.flatMap((line, index) => {
    const letters = line.letters.toSorted((a, b) => a.left - b.left)
    const first = letters[0], last = letters[letters.length - 1]
    const glyph = (letter: typeof first) => String.fromCodePoint((letter.node.textContent ?? "").codePointAt(letter.offset)!)
    const start = first.left + sideSpacing(glyph(first), font, first.right - first.left, brush).left
    // An underline runs the whole width of its last letter's box, so the bar must too.
    const underlined = !!last.node.parentElement?.closest("u")
    const end = last.right - (underlined ? 0 : sideSpacing(glyph(last), font, last.right - last.left, brush).right)
    const edges = letters.map((letter, i) => Math.round((i ? letter.left : start - reach) - origin.left))
    edges.push(Math.round(end + reach - origin.left))
    const y = Math.round(line.middle - height / 2 - origin.top)
    return letters.map((letter, i) => ({ node: letter.node, offset: letter.offset, line: index, from: edges[i], to: edges[i + 1], y, height: Math.round(height) }))
  })
}

/** The clip path for the slices whose letter is showing. Slices that touch are drawn as one rectangle. */
function barPath(heading: HTMLElement, slices: Slice[]) {
  // Without highlight support the reveal hides the whole heading instead of single letters.
  if (heading.closest("[data-reveal-hidden]")) return ""
  const hidden = new Map<Node, Set<number>>()
  for (const range of (typeof CSS !== "undefined" && CSS.highlights?.get("reveal-hidden")) || []) {
    const { startContainer: node, startOffset: offset } = range as Range
    if (!heading.contains(node)) continue
    if (!hidden.has(node)) hidden.set(node, new Set())
    hidden.get(node)!.add(offset)
  }
  const runs: Slice[] = []
  for (const slice of slices) {
    if (hidden.get(slice.node)?.has(slice.offset)) continue
    const last = runs.at(-1)
    if (last && last.line === slice.line && last.to === slice.from) last.to = slice.to
    else runs.push({ ...slice })
  }
  return runs.map(run => `M${run.from} ${run.y}h${run.to - run.from}v${run.height}h${run.from - run.to}Z`).join("")
}

/** An H1 on gradient bars. `barHeight` is a share of the type size; `surface` is where the pointer steers the light. */
function BarredHeading({ children, text, barHeight, surface, className }: { children: ReactNode; text: string; barHeight: number; surface: RefObject<HTMLElement | null>; className: string }) {
  const settings = useGradientSettings()
  const id = useId().replace(/:/g, "")
  const bars = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    const title = heading.current, box = bars.current
    if (!title || !box) return
    let alive = true
    let slices: Slice[] = []
    const draw = () => {
      const path = barPath(title, slices)
      box.style.clipPath = path ? `path("${path}")` : "inset(100%)"
    }
    const measure = () => {
      if (!alive) return
      slices = measureSlices(title, box, barHeight)
      draw()
    }
    measure()
    // The page reveal hides and shows letters: the bars follow in the same step.
    title.addEventListener(REVEAL_CHANGE, draw)
    // Re-measure when the box reflows, and once the real typeface has replaced the fallback.
    const observer = new ResizeObserver(measure)
    observer.observe(title)
    void document.fonts.ready.then(measure)
    return () => { alive = false; observer.disconnect(); title.removeEventListener(REVEAL_CHANGE, draw) }
  }, [text, barHeight])

  return (
    <>
      <svg className="section-feature-defs" width="0" height="0" aria-hidden="true" focusable="false">
        {/* CSS has no inner shadow for text. The design's: 0 4px 4px, black at 25%. */}
        <filter id={`${id}-shadow`} colorInterpolationFilters="sRGB">
          <feComponentTransfer in="SourceAlpha" result="inverse"><feFuncA type="table" tableValues="1 0" /></feComponentTransfer>
          <feGaussianBlur in="inverse" stdDeviation="2" result="blurred" />
          <feOffset in="blurred" dy="4" result="offset" />
          <feFlood floodColor="#000000" floodOpacity="0.25" result="tint" />
          <feComposite in="tint" in2="offset" operator="in" result="shade" />
          <feComposite in="shade" in2="SourceAlpha" operator="in" result="inner" />
          <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="inner" /></feMerge>
        </filter>
      </svg>
      <div className={className}>
        <div ref={bars} className="page-intro-bars" aria-hidden="true" data-reveal-with-text>
          <MeshGradient settings={settings} surface={surface} box={bars} idle={NEVER_IDLE} stretch />
        </div>
        <h1 ref={heading} style={{ filter: `url(#${id}-shadow)` }}>{children}</h1>
      </div>
    </>
  )
}

export function PageIntro({ text, label }: { text: string; label: string }) {
  const section = useRef<HTMLElement>(null)
  const { lead, closing } = splitClosing(text)
  return (
    <section ref={section} className="section-intro page-intro" aria-label={label}>
      <BarredHeading text={text} barHeight={BAR_HEIGHT} surface={section} className="page-intro-block">{lead}{closing && <> <u>{closing}</u></>}</BarredHeading>
    </section>
  )
}

/** A service page's name (Figma 406:499): the same type and light, on a shorter bar the descenders hang out of. */
export function GradientHeading({ text }: { text: string }) {
  const surface = useRef<HTMLDivElement>(null)
  return (
    <div ref={surface} className="gradient-heading">
      <BarredHeading text={text} barHeight={SHORT_BAR_HEIGHT} surface={surface} className="gradient-heading-block">{text}</BarredHeading>
    </div>
  )
}
