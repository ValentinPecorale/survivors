"use client"

import Image from "next/image"
import Link from "next/link"
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import { useGradientSettings, type GradientSettings } from "./gradient-settings"
import { MeshGradient } from "./highlight-gradient"
import { aboutVideoGridWidth, dotTile } from "./dot-grid"
import { openProject, projectHref } from "./project-link"
import RevealText from "./reveal-text"
import { createScrollTextReveal } from "./layer-reveal"

export type FeaturedProject = {
  title: string; tag: string; description?: string; date?: string; image: string; href: string; hoverVideo?: string
  /** Gives the project its own page at /work/<slug>, made of the fields below. */
  slug?: string; overview?: string; parts?: readonly string[]; closing?: string; website?: string; gallery?: readonly string[]
}

/** Compact version of the same cards for the end of the About introduction. */
export function FeaturedProjectsPreview({ projects, title }: { projects: readonly FeaturedProject[]; title: string }) {
  const surface = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLUListElement>(null)
  const animation = useRef<number | null>(null)
  const maskedSlots = useRef<HTMLElement[]>([])
  const [primaryIndex, setPrimaryIndex] = useState(0)
  const [nextIndex, setNextIndex] = useState(1)
  const [moving, setMoving] = useState(false)
  const { dotsEnabled, dotsColor, dotsOpacity, dotsColumns, dotsRatio, dotsSize, gridOpacityVariation, aboutDotColumns, aboutDotRatio, aboutGridSize, aboutGridColor, aboutGridOpacity, nextGridVariation, textRevealDuration, textRevealSteps, textRevealSkew, textRevealSeed } = useGradientSettings()
  useEffect(() => {
    const element = surface.current, list = grid.current
    if (!element || !list) return
    const draw = () => {
      const slot = list.firstElementChild as HTMLElement | null
      const tile = slot?.clientWidth ? dotTile({ dotsColor, dotsOpacity, dotsColumns, dotsRatio, dotsSize, gridOpacityVariation } as GradientSettings, slot.clientWidth) : null
      if (!tile) return
      element.style.setProperty("--dots", dotsEnabled ? `url(${tile.url})` : "linear-gradient(transparent, transparent)")
      element.style.setProperty("--preview-card-dots", `url(${tile.url})`)
      element.style.setProperty("--dot-w", `${tile.w}px`)
      element.style.setProperty("--dot-h", `${tile.h}px`)
      element.style.setProperty("--image-dot-pattern-w", `${tile.w * tile.repeat}px`)
      element.style.setProperty("--image-dot-pattern-h", `${tile.h * tile.repeat}px`)
      const buttonTile = dotTile({ dotsColor: "#ffffff", dotsOpacity: 1, dotsColumns: aboutDotColumns, dotsRatio: aboutDotRatio, dotsSize: aboutGridSize, gridOpacityVariation: nextGridVariation } as GradientSettings, aboutVideoGridWidth())
      if (buttonTile) {
        element.style.setProperty("--next-dots", `url(${buttonTile.url})`)
        element.style.setProperty("--next-dot-pattern-w", `${buttonTile.w * buttonTile.repeat}px`)
        element.style.setProperty("--next-dot-pattern-h", `${buttonTile.h * buttonTile.repeat}px`)
        element.style.setProperty("--next-grid-height", `${buttonTile.h * 3}px`)
      }
      element.style.setProperty("--next-dot-color", aboutGridColor)
      element.style.setProperty("--next-dot-opacity", String(aboutGridOpacity))
      element.style.setProperty("--next-dot-hover-color", "#ffffff")
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(list)
    return () => observer.disconnect()
  }, [dotsEnabled, dotsColor, dotsOpacity, dotsColumns, dotsRatio, dotsSize, gridOpacityVariation, aboutDotColumns, aboutDotRatio, aboutGridSize, aboutGridColor, aboutGridOpacity, nextGridVariation])
  useEffect(() => () => {
    if (animation.current !== null) cancelAnimationFrame(animation.current)
    for (const element of maskedSlots.current) { element.style.removeProperty("mask-image"); element.style.removeProperty("mask-size") }
  }, [])
  const changeProject = (destination: number, upcoming: number) => {
    if (moving || projects.length < 2) return
    const advance = () => {
      setPrimaryIndex(destination)
      setNextIndex(upcoming)
      setMoving(false)
    }
    const target = grid.current?.querySelector<HTMLElement>(".featured-slot:first-child")
    const preview = grid.current?.querySelector<HTMLElement>(".featured-preview-next-card")
    if (!target || !preview || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { advance(); return }
    const makeMask = (element: HTMLElement) => {
      const width = Math.ceil(element.clientWidth), height = Math.ceil(element.clientHeight)
      const canvas = document.createElement("canvas")
      canvas.width = width; canvas.height = height
      const context = canvas.getContext("2d")
      return width && height && context ? { element, width, height, canvas, context } : null
    }
    const left = makeMask(target), right = makeMask(preview)
    if (!left || !right) { advance(); return }
    maskedSlots.current = [target, preview]
    setMoving(true)
    const start = performance.now(), duration = Math.max(100, textRevealDuration * 1000), steps = Math.max(1, Math.round(textRevealSteps)), cell = 16
    let leftSwapped = false, rightSwapped = false, lastStep = -1
    const paintMask = (mask: NonNullable<typeof left>, fraction: number) => {
      const { element, width, height, canvas, context } = mask
      context.clearRect(0, 0, width, height)
      context.fillStyle = "#fff"
      for (let y = 0; y < height; y += cell) for (let x = 0; x < width; x += cell) {
        const value = Math.sin((x / cell + textRevealSeed * 37) * 127.1 + (y / cell) * 311.7 + 19) * 43758.5453
        if (Math.pow(value - Math.floor(value), textRevealSkew) < fraction) context.fillRect(x, y, cell, cell)
      }
      element.style.maskImage = `url(${canvas.toDataURL()})`
      element.style.maskSize = "100% 100%"
    }
    const draw = (now: number) => {
      const progress = Math.min(3, (now - start) / duration)
      const phase = Math.min(2, Math.floor(progress))
      if (progress >= 1 && !leftSwapped) { leftSwapped = true; setPrimaryIndex(destination) }
      if (progress >= 2 && !rightSwapped) { rightSwapped = true; setNextIndex(upcoming) }
      const stage = progress >= 3 ? steps : Math.min(steps, Math.floor((progress - phase) * steps))
      const key = stage + phase * (steps + 1)
      if (key !== lastStep) {
        lastStep = key
        const fraction = stage / steps
        if (phase === 0) paintMask(left, 1 - fraction)
        else if (phase === 1) { paintMask(left, fraction); paintMask(right, 1 - fraction) }
        else { paintMask(left, 1); paintMask(right, fraction) }
      }
      if (progress < 3) animation.current = requestAnimationFrame(draw)
      else {
        for (const element of [target, preview]) { element.style.removeProperty("mask-image"); element.style.removeProperty("mask-size") }
        maskedSlots.current = []; animation.current = null; setMoving(false)
      }
    }
    animation.current = requestAnimationFrame(draw)
  }
  const nextProject = () => changeProject(nextIndex, (nextIndex + 1) % projects.length)
  const previousProject = () => changeProject((primaryIndex - 1 + projects.length) % projects.length, primaryIndex)
  if (!projects.length) return null
  return <div ref={surface} className="featured-preview" aria-label={title}>
    {projects.length > 1 && <button className="featured-preview-next featured-preview-previous" type="button" disabled={moving} onClick={previousProject}><span className="featured-preview-next-label"><svg className="featured-preview-next-chevron" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M4.5 2.5 8 6l-3.5 3.5" stroke="currentColor" strokeWidth="1.5" /></svg>Previous work</span><span className="featured-preview-next-grid" aria-hidden="true" /></button>}
    <ul ref={grid} className="featured-cards">
      <li className="featured-slot"><Card key={`${projects[primaryIndex].title}-${primaryIndex}`} project={projects[primaryIndex]} number={primaryIndex + 1} retainGradient /></li>
      {projects.length > 1 && <li className="featured-slot featured-preview-next-slot">
        <div className="featured-preview-next-card"><Card key={`${projects[nextIndex].title}-${nextIndex}`} project={projects[nextIndex]} number={nextIndex + 1} asciiPreview onActivate={nextProject} disabled={moving} /></div>
        <button className="featured-preview-next" type="button" disabled={moving} onClick={nextProject}><span className="featured-preview-next-grid" aria-hidden="true" /><span className="featured-preview-next-label">Next work<svg className="featured-preview-next-chevron" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M4.5 2.5 8 6l-3.5 3.5" stroke="currentColor" strokeWidth="1.5" /></svg></span></button>
      </li>}
      <li className="featured-preview-heading"><h2 className="featured-preview-title">{title}</h2></li>
    </ul>
  </div>
}

/** Scroll spent on each incoming card, in screens (svh). Linear, like the "Who we are" frame: no easing. */
const SCROLL_PER_CARD = 70
/** Reading room before every incoming card and after the last one lands. */
const HOLD_PER_CARD = 50
/** Two slots side by side (one on phones); project k lives in slot k % slots, and later projects stack over earlier ones. */
const PHONE = "(max-width: 700px)"
const watchPhone = (notify: () => void) => { const query = window.matchMedia(PHONE); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify) }
const slotsNow = () => (window.matchMedia(PHONE).matches ? 1 : 2)
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/**
 * The dot grid on the regular cards is the ASCII effect's own dot field, as it reads over the video slots: one "." per cell, 155 columns over ~917px of
 * composition = 5.92px cells, 12.25px tall (the glyph aspect). Everything about it is in the panel (About → Featured cards · ASCII dots): colour, opacity,
 * columns across a card, row height, dot size. A static field, so it is drawn once into a tiny canvas tile instead of running a second shader per card.
 * The tile is built in DEVICE pixels (cell size rounded to whole device pixels, then sized back in CSS px), so the grid stays perfectly regular at any
 * browser zoom or display scaling: a fractional CSS tile is what made the first dots turn uneven. Cells come from the card width, not from a fixed px.
 */

/** The label's reveal when a card is hovered: the ASCII phase (hidden → random symbol → letter), quick enough for a hover. */
const HOVER_REVEAL = { duration: 700, steps: 14, scramble: 360, cycle: 88, charset: "symbols" } as const

/**
 * About, fourth frame (Figma 163:2614): "FEATURED PROJECTS" across the full width, then two project cards. One screen tall.
 *
 * Title: the Figma letters are 16 pieces; they are merged into one alpha mask (public/images/featured/featured-projects-mask.png, 2748×202,
 * the exact 13.6 : 1 shape) and the interactive mesh gradient (the one behind "Websites") is painted through it with a CSS mask. The box
 * keeps that ratio, so the title always spans the full width and scales with it. The gradient is stretched across the whole word (not
 * anchored to one edge) and follows the cursor anywhere in the frame, like the other one.
 * Cost: one small WebGL canvas (~1374×101 css px), drawn only while the frame is on screen.
 *
 * Cards (Figma 162:2459): label (Space Grotesk 15px, caps, 0.3em tracking, numbered "1." "2." in a 22.5px gutter like a list marker) · image · category
 * (Geist 26px, #8E8E8E). The image takes whatever height is left, so the frame is always exactly one screen. States (Figma 164:2670, inverted as asked):
 * the photo is in colour in every state (no grayscale filter); the number sits on the interactive gradient and turns white on hover, when the metadata plate slides in. Instant; pointer cursor. A card links wherever its `href`
 * says (empty = shown but not clickable, same rule as the logo strip). A card with no image shows a dark placeholder block. The photo is a plain image: no reveal effect (the texts keep theirs).
 *
 * Overlap: the frame is pinned with the title and the two slots fixed on screen. Project 3 rises from the bottom over project 1 (which stays where it is
 * underneath); each overlap is preceded by a 50svh reading hold. Linear in scroll, 70svh per card; after a final 50svh hold the pin releases and the
 * page carries on. Each moving card is one transform per frame. Phones and reduced motion: no pin, every card stacked.
 */
export function FeaturedProjects({ projects, title, intro }: { projects: readonly FeaturedProject[]; title: string; intro: string }) {
  const g = useGradientSettings()
  const surface = useRef<HTMLElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const layers = useRef<(HTMLDivElement | null)[]>([])
  const slots = useSyncExternalStore(watchPhone, slotsNow, () => 2)
  const incoming = Math.max(0, projects.length - slots)

  useEffect(() => {
    const el = track.current
    const scroller = el?.closest<HTMLElement>(".site-card")
    if (!el || !scroller) return
    const plain = window.matchMedia("(prefers-reduced-motion: reduce)") // phones pin too, with one project at a time
    let frame = 0
    const apply = () => {
      frame = 0
      // Scroll since the pin began, in screens (svh).
      const s = plain.matches ? Infinity : (scroller.scrollTop - el.offsetTop) / window.innerHeight * 100
      layers.current.forEach((layer, k) => {
        if (!layer || k < slots) return
        const p = plain.matches ? 1 : clamp01((s - HOLD_PER_CARD - (k - slots) * (SCROLL_PER_CARD + HOLD_PER_CARD)) / SCROLL_PER_CARD)
        layer.style.transform = plain.matches ? "" : `translateY(${(1 - p) * 102}%)`
      })
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(apply) }
    apply()
    scroller.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    plain.addEventListener("change", schedule)
    return () => { cancelAnimationFrame(frame); scroller.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule); plain.removeEventListener("change", schedule) }
  }, [projects.length, slots])

  // Dot grid tile: rebuilt when a panel value, the card width or the display scaling changes.
  const { dotsEnabled, dotsColor, dotsOpacity, dotsColumns, dotsRatio, dotsSize, gridOpacityVariation } = g
  useEffect(() => {
    const el = surface.current, ul = list.current
    if (!el || !ul) return
    let query: MediaQueryList | null = null
    const build = () => {
      query?.removeEventListener("change", build)
      query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
      query.addEventListener("change", build)
      const slot = ul.firstElementChild as HTMLElement | null
      const width = (slot && slot.clientWidth) || ul.clientWidth // phones: one column, the slots have no box of their own
      const tile = width ? dotTile({ dotsEnabled, dotsColor, dotsOpacity, dotsColumns, dotsRatio, dotsSize, gridOpacityVariation } as GradientSettings, width) : null
      if (tile) {
        el.style.setProperty("--dots", dotsEnabled ? `url(${tile.url})` : "linear-gradient(transparent, transparent)")
        el.style.setProperty("--dot-w", `${tile.w}px`)
        el.style.setProperty("--dot-h", `${tile.h}px`)
        el.style.setProperty("--image-dot-pattern-w", `${tile.w * tile.repeat}px`)
        el.style.setProperty("--image-dot-pattern-h", `${tile.h * tile.repeat}px`)
      }
    }
    build()
    const resize = new ResizeObserver(build); resize.observe(ul)
    return () => { resize.disconnect(); query?.removeEventListener("change", build) }
  }, [projects.length, slots, dotsEnabled, dotsColor, dotsOpacity, dotsColumns, dotsRatio, dotsSize, gridOpacityVariation])

  if (!projects.length) return null
  return (
    <div ref={track} className="featured-track" style={{ height: `calc(100svh + ${incoming * SCROLL_PER_CARD + (incoming + 1) * HOLD_PER_CARD}svh)` }}>
      <section ref={surface} className="featured" aria-label="Featured projects">
        <div className="featured-main">
          <ul ref={list} className="featured-cards">
            {Array.from({ length: Math.min(slots, projects.length) }, (_, slot) => (
              <li key={slot} className="featured-slot">
                {projects.map((project, k) => k % slots === slot && (
                  <div key={`${k}-${project.title}`} ref={node => { layers.current[k] = node }} className="featured-layer" style={{ zIndex: k, order: k, transform: k >= slots ? "translateY(102%)" : undefined }}>
                    <Card project={project} number={k + 1} />
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </div>
        {(title || intro) && (
          <div className="about-who-text featured-text">
            <RevealText as="h2" className="who-title" text={title} trigger="inView" />
            <RevealText className="who-intro" text={intro} trigger="inView" />
          </div>
        )}
      </section>
    </div>
  )
}

export function Card({ project, number, asciiPreview = false, retainGradient = false, playsVideo = false, onActivate, disabled = false }: { project: FeaturedProject; number: number; asciiPreview?: boolean; retainGradient?: boolean; /** Plays the hover video without the About preview's other behaviour. */ playsVideo?: boolean; onActivate?: () => void; disabled?: boolean }) {
  // Each hover (or keyboard focus) replays the label's reveal with the ASCII phase.
  const [replay, setReplay] = useState(0)
  // The number sits on the interactive gradient by default; while the card is hovered or focused its background is plain white (the gradient is hidden and stops drawing).
  const [active, setActive] = useState(false)
  const [videoReady, setVideoReady] = useState(false)
  const idle = useRef(false)
  useEffect(() => { idle.current = active && !retainGradient }, [active, retainGradient])
  const g = useGradientSettings()
  const card = useRef<HTMLElement | null>(null)
  const numBox = useRef<HTMLSpanElement>(null)
  const fit = asciiPreview ? g.previewImageFit === "auto" ? "cover" : g.previewImageFit : g.projectImageFit
  const imageStyle = {
    objectFit: fit,
    objectPosition: `${asciiPreview ? g.previewImageX : g.projectImageX}% ${asciiPreview ? g.previewImageY : g.projectImageY}%`,
    filter: `grayscale(${asciiPreview ? g.previewImageGrayscale : g.projectImageGrayscale}) brightness(${asciiPreview ? g.previewImageBrightness : g.projectImageBrightness}) contrast(${asciiPreview ? g.previewImageContrast : g.projectImageContrast})`,
    transform: `scale(${asciiPreview ? g.previewImageZoom : g.projectImageZoom})`,
  }
  const metadata = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const element = metadata.current
    if (!retainGradient || !element) return
    const reveal = createScrollTextReveal(element, "featured-meta-hover-hidden")
    const look = { unit: g.textRevealUnit, order: g.textRevealOrder, duration: g.textRevealDuration, steps: g.textRevealSteps, skew: g.textRevealSkew, seed: g.textRevealSeed }
    if (window.matchMedia("(hover: none)").matches) {
      reveal.update(1, look, "in")
      return () => reveal.destroy()
    }
    reveal.update(0, look, "in")
    let frame = 0
    if (active) {
      const start = performance.now(), duration = Math.max(0.01, look.duration) * 1000
      const draw = (now: number) => {
        const progress = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : Math.min(1, (now - start) / duration)
        reveal.update(progress, look, "in")
        if (progress < 1) frame = requestAnimationFrame(draw)
      }
      frame = requestAnimationFrame(draw)
    }
    return () => { cancelAnimationFrame(frame); reveal.destroy() }
  }, [retainGradient, active, g.textRevealUnit, g.textRevealOrder, g.textRevealDuration, g.textRevealSteps, g.textRevealSkew, g.textRevealSeed])
  const enter = () => { setReplay(n => n + 1); setActive(true) }
  const leave = () => { setActive(false); setVideoReady(false) }
  const hover = { onPointerEnter: enter, onFocus: enter, onPointerLeave: leave, onBlur: leave }
  const body = (
    <>
      <span className="featured-card-title">
        <span ref={numBox} className="featured-card-num" data-active={active && !retainGradient ? "" : undefined}>
          <span className="featured-num-gradient" aria-hidden="true"><MeshGradient settings={g} surface={card} box={numBox} idle={idle} /></span>
          <RevealText as="span" text={`${number}.`} trigger="inView" />
        </span>
        {!asciiPreview && <span className="featured-card-name"><RevealText as="span" text={project.title} trigger="inView" /></span>}
      </span>
      <span className="featured-card-image" data-preview={asciiPreview || undefined}>
        {project.image
          ? <Image className="featured-card-photo" src={project.image} alt={`${project.title}, ${project.tag}`} fill sizes="(max-width: 700px) 100vw, 50vw" quality={90} draggable={false} style={imageStyle} />
          : <span className="featured-card-placeholder" />}
        {(retainGradient || playsVideo) && active && project.hoverVideo && !window.matchMedia("(prefers-reduced-motion: reduce)").matches && <video className="featured-card-video" data-ready={videoReady || undefined} src={project.hoverVideo} autoPlay muted loop playsInline preload="auto" aria-hidden="true" onCanPlay={() => setVideoReady(true)} />}
      </span>
      <span ref={metadata} className="featured-meta-reveal"><span className="featured-meta-clip">
      <span className="featured-card-meta">
        <span className="featured-description-group">
          <MetadataRule replay={replay} seed={1} />
          <span className="featured-card-description"><RevealText as="span" text={project.description ?? ""} trigger="inView" {...(retainGradient ? {} : { replayKey: replay, ...HOVER_REVEAL })} /></span>
          <MetadataRule replay={replay} seed={2} />
        </span>
        <span className="featured-card-details">
          <span className="featured-meta-field"><span><RevealText as="span" text={project.tag} trigger="inView" {...(retainGradient ? {} : { replayKey: replay, ...HOVER_REVEAL })} /></span><MetadataRule replay={replay} seed={3} /></span>
          <span className="featured-meta-field"><span><RevealText as="span" text={project.date ?? ""} trigger="inView" {...(retainGradient ? {} : { replayKey: replay, ...HOVER_REVEAL })} /></span><MetadataRule replay={replay} seed={4} /></span>
        </span>
      </span>
      </span></span>
    </>
  )
  if (onActivate) return <button type="button" ref={node => { card.current = node }} className="featured-card" aria-label={`Show ${project.title}`} disabled={disabled} onClick={onActivate} {...hover}>{body}</button>
  const href = projectHref(project)
  const slug = project.slug
  if (!href) return <span ref={node => { card.current = node }} className="featured-card" tabIndex={0} {...hover}>{body}</span>
  if (slug) return <Link ref={node => { card.current = node }} className="featured-card" data-return={slug} href={href} scroll={false} onNavigate={event => { event.preventDefault(); openProject(slug) }} {...hover}>{body}</Link>
  if (href.startsWith("/")) return <Link ref={node => { card.current = node }} className="featured-card" href={href} {...hover}>{body}</Link>
  return <a ref={node => { card.current = node }} className="featured-card" href={href} target="_blank" rel="noopener noreferrer" {...hover}>{body}</a>
}

/**
 * The dotted separators in the metadata are drawn by this canvas: square cells, dot size / opacity / color from the panel, and the same random reveal. Every dot gets a stable random rank (seeded); dots switch on, and stay on, in rank order over the
 * duration in the steps set in the Properties panel (About → Featured cards · title dots reveal), with the skew moving when most of them land. No dot is ever cut: the strip is
 * a separator is one column with its rows spread top to bottom, so no dot is ever cut. Replays on every hover or focus (the card's replay counter).
 * Touch screens (no hover) and reduced motion get the finished dots at once.
 */
function DotCanvas({ replay, mode, seed = 0 }: { replay: number; mode: "strip" | "rule"; seed?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const last = useRef({ sig: "", replay: 0 })
  const { aboutDotColumns, aboutDotRatio, aboutGridSize, aboutGridOpacity, aboutGridColor, stripDuration, stripSteps, stripSkew, stripSeed, gridOpacityVariation } = useGradientSettings()
  useEffect(() => {
    const canvas = ref.current, parent = canvas?.parentElement
    const ctx = canvas?.getContext("2d")
    if (!canvas || !parent || !ctx) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")
    const touch = window.matchMedia("(hover: none)")
    const total = stripDuration
    // A change in the panel (not a hover) previews the reveal on the strips: the dots show and replay for a moment, so the sliders can be judged without hovering a card.
    const sig = [aboutDotColumns, aboutDotRatio, aboutGridSize, aboutGridOpacity, aboutGridColor, stripDuration, stripSteps, stripSkew, stripSeed].join()
    const preview = mode === "strip" && last.current.sig !== "" && last.current.sig !== sig && last.current.replay === replay
    last.current = { sig, replay }
    const settled = mode === "rule" && (touch.matches || !!canvas.closest(".featured-preview")) // Preview details and touch layouts show their separators at rest.
    const start = replay > 0 || preview ? performance.now() : -1
    let hide = 0
    if (preview) { canvas.dataset.preview = ""; hide = window.setTimeout(() => { delete canvas.dataset.preview }, total + 700) }
    let raf = 0
    const draw = (now: number) => {
      raf = 0
      const w = parent.clientWidth, h = parent.clientHeight
      if (!w || !h) return
      const dpr = window.devicePixelRatio || 1
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) }
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      if (start < 0 && !settled) return
      const elapsed = reduce.matches || settled ? total : now - start
      // Square cells: the strip is 5 rows tall, a separator is one cell wide.
      // The same vertical pitch as the footer grid: half a layout row (--dot-h / 2), so every grid on the site has the same dots.
      const columnPitch = Math.max(2, aboutVideoGridWidth() / aboutDotColumns), pitch = columnPitch * aboutDotRatio
      const rows = Math.max(1, Math.ceil(h / pitch))
      const cols = mode === "strip" ? Math.max(1, Math.ceil(w / columnPitch)) : 1
      const count = rows * cols
      // Stable shuffled rank of every dot.
      const order = Array.from({ length: count }, (_, i) => i)
      let state = (Math.imul(stripSeed + seed * 131 + 1, 2654435761) >>> 0) || 1
      for (let i = count - 1; i > 0; i--) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        const j = state % (i + 1)
        ;[order[i], order[j]] = [order[j], order[i]]
      }
      const side = aboutGridSize * dpr
      ctx.fillStyle = aboutGridColor
      ctx.globalAlpha = aboutGridOpacity
      for (let rank = 0; rank < count; rank++) {
        const fraction = Math.pow(rank / count, stripSkew)
        const delay = stripSteps > 1 ? Math.floor(fraction * (stripSteps - 1)) / (stripSteps - 1) * stripDuration : 0
        if (elapsed < delay) continue
        const index = order[rank]
        const row = Math.floor(index / cols), col = index % cols
        const value = Math.sin(col * 91.7 + row * 247.3 + 19) * 43758.5453
        // Detail separators must stay complete: randomness is only for the decorative hover field.
        ctx.globalAlpha = mode === "rule" ? aboutGridOpacity : aboutGridOpacity * (1 - gridOpacityVariation * (value - Math.floor(value)))
        ctx.fillRect(Math.round((mode === "rule" ? w / 2 : (col + 0.5) * columnPitch) * dpr - side / 2), Math.round((row + 0.5) * pitch * dpr - side / 2), side, side)
      }
      if (elapsed < total) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    const ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(draw) })
    ro.observe(parent)
    return () => { cancelAnimationFrame(raf); clearTimeout(hide); ro.disconnect() }
  }, [replay, mode, seed, aboutDotColumns, aboutDotRatio, aboutGridSize, aboutGridOpacity, aboutGridColor, stripDuration, stripSteps, stripSkew, stripSeed, gridOpacityVariation])
  return <canvas ref={ref} className={mode === "strip" ? "featured-title-dots" : "featured-rule-dots"} aria-hidden="true" />
}

/** The dotted separator between the metadata columns: one column of the same dots, same reveal. */
function MetadataRule({ replay, seed }: { replay: number; seed: number }) {
  return <span className="featured-meta-rule" aria-hidden="true"><DotCanvas replay={replay} mode="rule" seed={seed} /></span>
}
