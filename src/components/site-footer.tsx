"use client"

import Link from "next/link"
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { useDotGrid } from "./dot-grid"
import { DotVideo } from "./dot-video"
import { useGradientSettings } from "./gradient-settings"
import RevealText from "./reveal-text"
import { FooterDuty } from "./footer-duty"
import footer from "@/content/footer.json"

/** A link or a plain label: an empty href is shown but not clickable (same rule as the logo strip and the project cards). */
function Item({ href, className, children, button }: { href: string; className?: string; children: ReactNode; button?: boolean }) {
  const target = href.trim()
  // Without a destination a button stays a real <button> (like the navbar's Contact), so it keeps its hover, focus and press states.
  if (!target) return button ? <button type="button" className={className}>{children}</button> : <span className={className}>{children}</span>
  if (target === "/") return <Link className={className} href="/" scroll={false} onNavigate={event => { event.preventDefault(); window.dispatchEvent(new Event("survivors:home")) }}>{children}</Link>
  // "#name" is a place on the One page: the navbar opens the About card (if needed) and scrolls to it, like the navbar buttons.
  if (target.startsWith("#")) return <a className={className} href={`/${target.slice(1)}`} onClick={event => { event.preventDefault(); window.dispatchEvent(new CustomEvent("survivors:go", { detail: target.slice(1) })) }}>{children}</a>
  if (target.startsWith("/")) return <Link className={className} href={target} scroll={false}>{children}</Link>
  return <a className={className} href={target} target="_blank" rel="noopener noreferrer">{children}</a>
}

/**
 * The dotted field changes height whenever the band's phrase changes size. The dots it gains switch on, and the dots
 * it loses switch off, in random batches: the strip reveal of the project cards (Projects tab: strip duration, steps,
 * skew). The field's dots hang from its bottom edge (globals.css), so the ones that stay never move. A canvas over the
 * changing strip does it: over new rows it paints the background and uncovers dots batch by batch; over lost rows it
 * paints the old dots and removes them batch by batch.
 */
function useFillReveal(fill: RefObject<HTMLElement | null>) {
  const { stripDuration, stripSteps, stripSkew } = useGradientSettings()
  const timing = useRef({ stripDuration, stripSteps, stripSkew })
  useEffect(() => { timing.current = { stripDuration, stripSteps, stripSkew } }, [stripDuration, stripSteps, stripSkew])
  useEffect(() => {
    const el = fill.current
    if (!el) return
    const canvas = document.createElement("canvas")
    canvas.className = "sf-fill-reveal"
    el.appendChild(canvas)
    const ctx = canvas.getContext("2d")
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")
    let previous = el.clientHeight, raf = 0, run = 0
    const stop = () => { cancelAnimationFrame(raf); canvas.style.height = "0px" }
    const play = async (grow: boolean, top: number, height: number) => {
      const id = ++run
      cancelAnimationFrame(raf)
      if (!ctx) return
      const style = getComputedStyle(el), px = (name: string, fallback: number) => parseFloat(style.getPropertyValue(name)) || fallback
      const cellW = px("--grey-dot-w", 6), cellH = px("--grey-dot-h", 6), tileH = px("--footer-dot-pattern-h", cellH)
      const url = /url\(["']?([^"')]+)["']?\)/.exec(style.getPropertyValue("--grey-dots"))?.[1]
      const background = getComputedStyle(el.closest(".survivors-footer") ?? el).backgroundColor
      let pattern: CanvasPattern | null = null
      if (!grow) {
        if (!url) return
        const image = new Image(); image.src = url
        try { await image.decode() } catch { return }
        if (id !== run) return
        pattern = ctx.createPattern(image, "repeat")
      }
      const dpr = window.devicePixelRatio || 1, width = el.clientWidth, bottom = el.clientHeight
      canvas.style.top = `${top}px`; canvas.style.height = `${height}px`
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr)
      // The grid hangs from the field's bottom edge: where its rows and tiles start inside this canvas.
      const cellOffset = ((bottom - top) % cellH) - cellH, tileOffset = ((bottom - top) % tileH) - tileH
      pattern?.setTransform(new DOMMatrix().translate(0, tileOffset * dpr))
      const cols = Math.ceil(width / cellW), rows = Math.ceil((height - cellOffset) / cellH), count = cols * rows
      const order = Array.from({ length: count }, (_, i) => i)
      for (let i = count - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]] }
      const { stripDuration: duration, stripSteps: steps, stripSkew: skew } = timing.current
      const due = new Float32Array(count)
      order.forEach((cell, rank) => { due[cell] = steps > 1 ? Math.floor(Math.pow(rank / count, skew) * (steps - 1)) / (steps - 1) * duration : 0 })
      const start = performance.now()
      const draw = (now: number) => {
        const elapsed = now - start
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.fillStyle = grow ? background : pattern!
        // Growing: cover the cells still waiting to switch on. Shrinking: paint the cells not yet switched off.
        for (let cell = 0; cell < count; cell++) {
          if (elapsed >= due[cell]) continue
          const x = (cell % cols) * cellW, y = cellOffset + Math.floor(cell / cols) * cellH
          ctx.fillRect(Math.floor(x * dpr), Math.floor(y * dpr), Math.ceil(cellW * dpr), Math.ceil(cellH * dpr))
        }
        if (elapsed < duration) raf = requestAnimationFrame(draw); else stop()
      }
      raf = requestAnimationFrame(draw)
    }
    const observer = new ResizeObserver(() => {
      const height = el.clientHeight, change = height - previous
      previous = height
      if (Math.abs(change) < 1 || reduce.matches) return
      // The field's top edge moves: new rows appear at the top; lost rows are the strip just above it.
      void (change > 0 ? play(true, 0, change) : play(false, change, -change))
    })
    observer.observe(el)
    return () => { observer.disconnect(); cancelAnimationFrame(raf); run++; canvas.remove() }
  }, [fill])
}

/**
 * The animals that cross the footer's dotted field, one per crossing, in this order. Each clip is cropped to the animal
 * and lifted by `gain` so its body clears the glyph threshold (they are shot dark on black; the wolf and shark are lighter).
 */
const RUNNERS = [
  { src: "/videos/run-wolf.webm", label: "wolf", gain: 1.3 },
  { src: "/videos/run-tiger.webm", label: "tiger", gain: 2 },
  { src: "/videos/run-bull.webm", label: "bull", gain: 3.2 },
  { src: "/videos/run-eagle.webm", label: "eagle", gain: 3.5 },
  { src: "/videos/run-rhino.webm", label: "rhino", gain: 2 },
  { src: "/videos/run-orca.webm", label: "orca", gain: 3 },
  { src: "/videos/run-shark.webm", label: "shark", gain: 1.8 },
] as const
/** Seconds per crossing (dot-video.tsx `travel`). The next animal enters as the last one leaves. */
const RUN_SECONDS = 3.5

/**
 * The footer (Figma 736:1960 / 736:2187), one screen tall. At the top, 8 apart: a 24px strip of dots, the typed band, a
 * #1f1f1f rule, then the statement (left) beside a dotted field exactly as tall as it (right). At the bottom, 32 / 24 in:
 * the small print at the left, level with the last of the link rows at the right: send a flare, home, about | github
 * (github 5 after the dots, not 8), services | linkedin, work | discord. Each row is its labels with dots between;
 * hovering a link lights that row's dots. The space between the two parts takes up whatever the band does not.
 */
export function SiteFooter() {
  const section = useRef<HTMLElement>(null)
  useDotGrid(section)
  const fill = useRef<HTMLDivElement>(null)
  useFillReveal(fill)
  // The animals run only while the field is on screen; off it, the clip holds its frame.
  const [fillVisible, setFillVisible] = useState(false)
  // Which animal: the crossing number on the same clock dot-video.tsx moves them by, so each swap lands between crossings.
  const [runner, setRunner] = useState(0)
  const settings = useGradientSettings()
  useEffect(() => {
    if (!fillVisible) return
    let timer = 0
    const next = () => {
      const crossing = performance.now() / 1000 / RUN_SECONDS
      setRunner(Math.floor(crossing) % RUNNERS.length)
      timer = window.setTimeout(next, (Math.ceil(crossing + 1e-6) - crossing) * RUN_SECONDS * 1000 + 5)
    }
    next()
    return () => window.clearTimeout(timer)
  }, [fillVisible])
  useEffect(() => {
    const el = fill.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => setFillVisible(entry.isIntersecting))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const link = (label: string) => [...footer.links, footer.call, ...footer.socials].find(item => item.label.toLowerCase() === label)!
  const go = (label: string) => { const item = link(label); return <Item button={!footer.socials.includes(item)} href={item.href} className="sf-link">{item.label}</Item> }
  const rows: { left?: string; right?: string; tight?: boolean }[] = [
    { left: "send a flare" }, { left: "home" }, { left: "about", right: "github", tight: true }, { left: "services", right: "linked in" }, { left: "work", right: "discord" },
  ]
  return <footer ref={section} className="survivors-footer" aria-label="Footer">
    <div className="sf-top">
      <i className="sf-topdots" aria-hidden="true" />
      <FooterDuty />
      <hr className="sf-rule" />
      <div className="sf-intro">
        <RevealText as="p" className="sf-statement" text={footer.text} trigger="inView" />
        {/* The animals as glyphs (dot-video.tsx), one per cell of the field's own grey grid, crossing left to right. */}
        <div ref={fill} className="sf-fill sf-fill-video"><DotVideo src={RUNNERS[runner].src} label={`Running ${RUNNERS[runner].label}, animated dot illustration`} running={fillVisible} fit="contain" gain={RUNNERS[runner].gain} onPageGrid travel={RUN_SECONDS} levels={{ black: settings.ftRunBlack, white: settings.ftRunWhite }} /></div>
      </div>
    </div>
    <div className="sf-body">
      <p className="sf-note">{footer.location}. {footer.copyright}</p>
      <nav className="sf-links" aria-label="Footer">
        {rows.map(row => <div className={row.tight ? "sf-row sf-row-tight" : "sf-row"} key={row.left ?? row.right ?? "dots"}>{row.left && go(row.left)}<i className="sf-dots" aria-hidden="true" />{row.right && go(row.right)}</div>)}
      </nav>
    </div>
  </footer>
}
