"use client"

import Image from "next/image"
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react"
import RevealText from "./reveal-text"
import { useGradientSettings, type GradientSettings } from "./gradient-settings"
import { buildTimeline } from "./typewriter-timeline"
import { addMeshGradient, rgb } from "./mesh-renderer"

/*
 * The interactive mesh gradient from the chrome-gradient exploration, as the backdrop of the About "Websites"
 * word. One fragment shader (rung 5 — the effect is per-pixel colour mixing that no transform can do) on a
 * canvas only ~190×50 css px, so it costs next to nothing; it renders only while the frame is on screen.
 *
 * Differences from the exploration:
 *  - The cursor is tracked over the whole frame and mapped across the gradient's full range, so moving the
 *    mouse anywhere in the frame sweeps the light across the word (the box alone is a tiny target).
 *  - The loop runs only while the frame is visible (IntersectionObserver) and the tab is shown.
 *  - Settings are read from the shared store (panel → Gradient tab), not component state.
 */

const linear = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
const encode = (v: number) => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055

/** CPU-rendered poster of the same field: shown before WebGL starts, without WebGL, and after context loss. */
function drawPoster(canvas: HTMLCanvasElement, settings: GradientSettings, aspect: number, stretch = false) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  if (!(aspect > 0) || !Number.isFinite(aspect)) return // empty text: the box has no width
  canvas.width = Math.max(1, Math.round(240 * Math.min(1, aspect))); canvas.height = Math.max(1, Math.round(240 / Math.max(1, aspect)))
  const image = ctx.createImageData(canvas.width, canvas.height)
  const colors = [settings.highlight, settings.shadow, settings.slate, settings.base].map(hex => rgb(hex).map(linear))
  const points = [[-.537, .296], [1.22, .587], [.443, -.371], [-1.089, -.654]]
  const weights = [1.2 * (settings.size / 100) ** 2 * settings.intensity / 100, 1, .9, 1]
  const hash = (x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v) }
  const noise = (x: number, y: number) => {
    const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    const a = hash(ix, iy) * (1 - fx) + hash(ix + 1, iy) * fx
    const b = hash(ix, iy + 1) * (1 - fx) + hash(ix + 1, iy + 1) * fx
    return (a * (1 - fy) + b * fy) * 2 - 1
  }
  for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
    let u = stretch ? (x + .5) / canvas.width * 7.6 - 3.5 : (x + .5) / canvas.height * 2 - 3.5, v = 1 - (y + .5) / canvas.height * 2
    const scale = .71 + settings.warp * .6, nx = u * scale + 70.3 * 73.7, ny = v * scale + 70.3 * 73.7
    u += settings.warp * .75 * noise(nx + .16, ny)
    v += settings.warp * .75 * noise(nx + 13.7 + .16, ny + 7.1)
    let total = 0; const result = [0, 0, 0]
    points.forEach(([px, py], i) => {
      const dx = u - px - Math.sin((i + 1) * 1.3) * .41
      const dy = v - py - Math.cos((i + 1) * 2.1) * .8 * .41
      const d = Math.sqrt(dx * dx + dy * dy + (.08 + settings.softness * .22) ** 2)
      const w = weights[i] / Math.max(d ** (4.6 - settings.softness * 3.4), .0001)
      total += w; result.forEach((_, c) => result[c] += colors[i][c] * w)
    })
    result.forEach((_, c) => result[c] /= total)
    const luma = result[0] * .2126 + result[1] * .7152 + result[2] * .0722
    const glow = luma * luma * (3 - 2 * luma)
    const offset = (y * canvas.width + x) * 4
    result.forEach((value, c) => image.data[offset + c] = Math.min(255, encode(value + glow) * 255))
    image.data[offset + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
}

/** `idle.current` true = the gradient is invisible right now (between words), so skip drawing it. */
export function MeshGradient({ settings, surface, box, idle, stretch = false, maxWidth = Infinity }: { settings: GradientSettings; surface: RefObject<HTMLElement | null>; box: RefObject<HTMLElement | null>; idle: { current: boolean }; stretch?: boolean; maxWidth?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const posterRef = useRef<HTMLCanvasElement>(null)
  const live = useRef(settings)
  useEffect(() => { live.current = settings }, [settings])

  // Poster: redrawn when a setting or the box size changes.
  useEffect(() => {
    const poster = posterRef.current, element = box.current
    if (!poster || !element) return
    let repaint = 0
    const paint = () => {
      cancelAnimationFrame(repaint)
      repaint = requestAnimationFrame(() => {
        if (canvasRef.current?.style.opacity === "1") return // WebGL is drawing over it: nothing to show, nothing to spend
        drawPoster(poster, live.current, element.clientWidth / Math.max(1, element.clientHeight), stretch)
      })
    }
    const observer = new ResizeObserver(paint); observer.observe(element); paint()
    return () => { observer.disconnect(); cancelAnimationFrame(repaint) }
  }, [box, settings, stretch])

  // Drawn by the page-wide renderer (mesh-renderer.ts): one WebGL context and one loop for every gradient, drawing
  // only what can be seen, within a pixel budget. This canvas receives the picture.
  const handle = useRef<ReturnType<typeof addMeshGradient>>(null)
  useEffect(() => {
    const canvas = canvasRef.current, element = box.current, stage = surface.current
    if (!canvas || !element || !stage) return
    const added = addMeshGradient({
      canvas, box: element, stage, settings: live, idle, stretch, maxWidth,
      onLost: () => { if (posterRef.current) drawPoster(posterRef.current, live.current, element.clientWidth / Math.max(1, element.clientHeight), stretch) },
    })
    handle.current = added
    return () => { added?.remove(); handle.current = null }
  }, [surface, box, idle, stretch, maxWidth])
  // A setting changed while the gradient is held still (covered, or paused): show it at once.
  useEffect(() => { handle.current?.redraw() }, [settings])

  return <><canvas ref={posterRef} className="mesh-poster" /><canvas ref={canvasRef} className="mesh-canvas" /></>
}

/** One word or phrase per line, blanks dropped. */
const parseWords = (text: string) => text.split("\n").map(w => w.trim()).filter(Boolean)

/**
 * Figma 27:414, as a pinned typewriter. The frame sticks to the screen while the card scrolls, and every
 * `typeSensitivity` px of scroll is one keypress (see typewriter-timeline.ts): the current word is deleted
 * letter by letter, then the next is typed; scrolling back undoes it. The last word fully typed is the end of
 * the card, so the section ends exactly there.
 *
 * The gradient (one WebGL canvas) is a percentage of the word's own box, which hugs the text, so it grows and
 * shrinks with every keypress and is gone while the field is empty. The inner shadow is an SVG filter on the
 * text only (CSS has no inner shadow for text): it inverts the glyph alpha, offsets and blurs it, and keeps
 * only what falls inside the letters.
 */
export function HighlightFrame({ id, words: contentWords, label, text }: { id: string; words: readonly string[]; label?: string; text?: string }) {
  const g = useGradientSettings()
  const uid = useId().replace(/:/g, "")
  // The panel can override the words (one per line); empty means the About content.
  const words = useMemo(() => { const custom = parseWords(g.typeWords); return custom.length ? custom : contentWords }, [g.typeWords, contentWords])
  const timeline = useMemo(() => buildTimeline(words, g.typeBeat, g.typeHold), [words, g.typeBeat, g.typeHold])
  const [step, setStep] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLElement>(null)
  const box = useRef<HTMLSpanElement>(null)
  const idle = useRef(false)
  const live = useRef({ total: timeline.total, sensitivity: g.typeSensitivity, reversible: g.typeReversible })
  const peak = useRef(0) // furthest step reached, for "not reversible"
  const apply = useRef<() => void>(() => {})

  // Scroll position → keypress count. Native scrolling: no input is captured, the card keeps its own scroll.
  useEffect(() => { peak.current = 0 }, [timeline])
  useEffect(() => { live.current = { total: timeline.total, sensitivity: g.typeSensitivity, reversible: g.typeReversible }; apply.current() }, [timeline.total, g.typeSensitivity, g.typeReversible])
  useEffect(() => {
    const trackEl = track.current
    const scroller = trackEl?.closest<HTMLElement>(".site-card")
    if (!trackEl || !scroller) return
    const run = () => {
      const { total, sensitivity, reversible } = live.current
      let next = Math.min(total, Math.max(0, Math.floor((scroller.scrollTop - trackEl.offsetTop) / sensitivity)))
      if (!reversible) next = Math.max(next, peak.current)
      peak.current = Math.max(peak.current, next)
      setStep(prev => prev === next ? prev : next)
    }
    apply.current = run
    run()
    scroller.addEventListener("scroll", run, { passive: true })
    window.addEventListener("resize", run)
    return () => { scroller.removeEventListener("scroll", run); window.removeEventListener("resize", run); apply.current = () => {} }
  }, [])

  const state = timeline.stateAt(step)
  useEffect(() => { idle.current = state.text.length === 0 }, [state.text])

  return (
    <>
    <div ref={track} className="section-feature-track" style={{ height: `calc(100svh + ${timeline.total * g.typeSensitivity}px)` }}>
      <section ref={frame} className="section-feature" aria-label={`${id} highlight`} style={{ background: g.typeBg, "--type-size": `${g.typeSize}px` } as CSSProperties}>
        <svg className="section-feature-defs" width="0" height="0" aria-hidden="true" focusable="false">
          <filter id={`${uid}-shadow`} colorInterpolationFilters="sRGB">
            <feComponentTransfer in="SourceAlpha" result="inverse"><feFuncA type="table" tableValues="1 0" /></feComponentTransfer>
            <feGaussianBlur in="inverse" stdDeviation={g.shadowBlur} result="blurred" />
            <feOffset in="blurred" dx={g.shadowX} dy={g.shadowY} result="offset" />
            <feFlood floodColor={g.shadowColor} floodOpacity={g.shadowOpacity} result="tint" />
            <feComposite in="tint" in2="offset" operator="in" result="shade" />
            <feComposite in="shade" in2="SourceAlpha" operator="in" result="inner" />
            <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="inner" /></feMerge>
          </filter>
        </svg>
        <p className="visually-hidden">{words.join(", ")}</p>
        {label && <RevealText className="section-feature-label" text={label} trigger="inView" />}
        <div className="section-feature-main">
        <div className="section-feature-word" aria-hidden="true">
          <div className="section-feature-stage">
            <span ref={box} className="section-feature-bg">
              <Image src="/images/about-websites.webp" alt="" fill sizes="240px" />
              <MeshGradient settings={g} surface={frame} box={box} idle={idle} />
            </span>
          </div>
          <p style={{ filter: g.shadowEnabled ? `url(#${uid}-shadow)` : undefined, color: g.typeColor, fontWeight: g.typeWeight, letterSpacing: `${g.typeTracking / 100}em`, textTransform: g.typeCase }}>{state.text || "\u200b"}</p>
        </div>
        {text && <RevealText className="section-feature-text" text={text} trigger="inView" />}
        </div>
        {g.typeHud && <div className="section-feature-hud" aria-hidden="true">{String(step).padStart(3, "0")} / {String(timeline.total).padStart(3, "0")}  {state.phase}</div>}
      </section>
    </div>
    </>
  )
}
