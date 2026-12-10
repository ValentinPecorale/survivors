"use client"

import Image from "next/image"
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { MeshGradient } from "./highlight-gradient"
import { useGradientSettings } from "./gradient-settings"

/** The band's lines, one every PHRASE_MS, in this order. */
const PHRASES = ["We build what lasts.", "Real hearts, real art.", "We stay in the work.", "Make it hard to lose.", "Create or disappear.", "We refuse to vanish.", "Our craft stays here.", "We create to remain."] as const
/** Each phrase is typed at TYPE_MS a letter, held, then erased at ERASE_MS a letter so the next starts on the beat. */
const PHRASE_MS = 4000, TYPE_MS = 45, ERASE_MS = 22

/**
 * How a phrase is set: always on one line, at whatever size makes it fill the width (Figma 736:2161 sets 119 on the
 * 1480px band). `widthAt100` measures a text set at 100px.
 */
function layout(text: string, avail: number, widthAt100: (text: string) => number) {
  return { lines: [text], size: Math.floor(avail / widthAt100(text) * 100 * 100) / 100 }
}

/** One line of the band: the line laid out invisibly sets its place; the gradient behind it is clipped to what is typed. */
function DutyLine({ text, typed, active, surface, shadow }: { text: string; typed: string; active: boolean; surface: React.RefObject<HTMLDivElement | null>; shadow: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const idle = useRef(false)
  const settings = useGradientSettings()
  return <span className="footer-duty-row">
    <span className="footer-duty-size" aria-hidden="true">{text}</span>
    <span className="footer-duty-clip" aria-hidden="true">
      <span ref={box} className="footer-duty-gradient">
        <span className="footer-duty-size">{text}</span>
        <Image src="/images/footer/duty-gradient.png" alt="" fill sizes="100vw" />
        {active && typed.length > 0 && <MeshGradient settings={settings} surface={surface} box={box} idle={idle} stretch maxWidth={1536} />}
      </span>
      <span className="footer-duty-text" style={{ filter: shadow }}>{typed}</span>
    </span>
  </span>
}

/**
 * Figma 736:2159: the gradient band with its inner-shadowed type, one phrase every 4 s, typed out, always on one line
 * sized to fill the width. As it types, the dot strip above it (site-footer.tsx) appears over the typed letters, whole dots
 * at a time, and goes again as it erases: the width typed so far is published as --duty-typed on the footer. The typing
 * runs through the first line, then the second, from each line's left edge, so nothing shifts sideways as letters arrive.
 * Each band is drawn at its whole line's width (it resizes once per phrase) and clipped to what has been typed, so it grows
 * with the text. The live gradient runs only on screen, off phones and without reduced motion; otherwise the still image shows.
 */
export function FooterDuty() {
  const surface = useRef<HTMLDivElement>(null)
  const uid = useId().replace(/:/g, "")
  const [active, setActive] = useState(false)
  const [index, setIndex] = useState(0)
  const [count, setCount] = useState<number>(PHRASES[0].length)
  const line = useRef<HTMLParagraphElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const [set, setSet] = useState<{ lines: string[]; size: number } | null>(null)

  // Layout, measured once per phrase and on resize: a hidden 100px copy of the type measures each candidate line.
  useLayoutEffect(() => {
    const el = line.current, measure = probe.current
    if (!el || !measure) return
    const fit = () => {
      if (!el.clientWidth) return
      const widthAt100 = (text: string) => { measure.textContent = text; return measure.getBoundingClientRect().width }
      setSet(layout(PHRASES[index], el.clientWidth, widthAt100))
      measure.textContent = ""
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    document.fonts?.ready.then(fit)
    return () => observer.disconnect()
  }, [index])
  // The width typed so far, rounded up to whole dot cells, for the dot strip above the band.
  useLayoutEffect(() => {
    const footer = surface.current?.closest<HTMLElement>(".survivors-footer")
    const typedText = surface.current?.querySelector<HTMLElement>(".footer-duty-text")
    if (!footer || !typedText) return
    const cell = parseFloat(getComputedStyle(footer).getPropertyValue("--grey-dot-w")) || 6
    const width = count > 0 ? Math.ceil(typedText.getBoundingClientRect().width / cell) * cell : 0
    footer.style.setProperty("--duty-typed", `${width}px`)
  }, [count, index, set])
  useEffect(() => {
    const el = surface.current
    if (!el) return
    const fallback = matchMedia("(max-width: 700px), (prefers-reduced-motion: reduce)")
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    let visible = false, running = false, phrase = 0, timers: number[] = []
    const clear = () => { timers.forEach(window.clearTimeout); timers = [] }
    const play = () => {
      const text = PHRASES[phrase]
      setIndex(phrase)
      if (reduced) setCount(text.length)
      else {
        setCount(0)
        for (let i = 1; i <= text.length; i++) timers.push(window.setTimeout(() => setCount(i), i * TYPE_MS))
        const eraseAt = PHRASE_MS - text.length * ERASE_MS
        for (let i = 1; i <= text.length; i++) timers.push(window.setTimeout(() => setCount(text.length - i), eraseAt + i * ERASE_MS))
      }
      timers.push(window.setTimeout(() => { phrase = (phrase + 1) % PHRASES.length; play() }, PHRASE_MS))
    }
    const update = () => {
      setActive(visible && !fallback.matches && !document.hidden)
      const on = visible && !document.hidden
      if (on && !running) { running = true; play() } else if (!on && running) { running = false; clear() }
    }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update() })
    observer.observe(el)
    fallback.addEventListener("change", update)
    document.addEventListener("visibilitychange", update)
    return () => { observer.disconnect(); clear(); fallback.removeEventListener("change", update); document.removeEventListener("visibilitychange", update) }
  }, [])

  const text = PHRASES[index]
  const lines = set?.lines ?? [text]
  const shadow = `url(#${uid}-duty-shadow)`
  // Letters typed so far, spread over the lines (the space at a line break is not typed).
  const starts = lines.map((_, i) => lines.slice(0, i).reduce((sum, part) => sum + part.length + 1, 0))
  const typed = lines.map((part, i) => part.slice(0, Math.max(0, count - starts[i])))
  return <div ref={surface} className="footer-duty">
    <svg width="0" height="0" className="footer-duty-defs" aria-hidden="true">
      <filter id={`${uid}-duty-shadow`} colorInterpolationFilters="sRGB">
        <feComponentTransfer in="SourceAlpha" result="inverse"><feFuncA type="table" tableValues="1 0" /></feComponentTransfer>
        <feGaussianBlur in="inverse" stdDeviation="2" result="blur" />
        <feOffset in="blur" dy="4" result="offset" />
        <feFlood floodColor="#000" floodOpacity="0.25" result="tint" />
        <feComposite in="tint" in2="offset" operator="in" result="shade" />
        <feComposite in="shade" in2="SourceAlpha" operator="in" result="inner" />
        <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="inner" /></feMerge>
      </filter>
    </svg>
    <p ref={line} className="footer-duty-line" style={set ? { fontSize: set.size } : undefined}>
      {lines.map((part, i) => <DutyLine key={`${index}-${i}`} text={part} typed={typed[i]} active={active} surface={surface} shadow={shadow} />)}
      <span ref={probe} className="footer-duty-probe" aria-hidden="true" />
      <span className="footer-duty-sr">{text}</span>
    </p>
  </div>
}
