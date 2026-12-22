"use client"

import { useEffect, useRef, useState, useSyncExternalStore, type ElementType, type ReactNode, type RefObject } from "react"
import Image from "next/image"
import type { ServiceStage, ServiceView, StageModel } from "./service-stage"
import { MeshGradient } from "./highlight-gradient"
import RevealText from "./reveal-text"
import { MetadataRule } from "./featured-projects"
import { useGradientSettings } from "./gradient-settings"
import { useDotGrid } from "./dot-grid"
import { DotVideo } from "./dot-video"
import { IntroDots } from "./intro-dots"
import { AsciiVideo as Orca } from "./ascii-video-orca"
import { AsciiVideo as Chrome } from "./ascii-video"
import about from "@/content/sections/about.json"
import { SiteFooter } from "./site-footer"
import { setSkyLook, toggleSkyLook } from "./hero/sky-look"
import Link from "next/link"
import { openPage, whenHome } from "./site-route"
import { pageTransitionRunning } from "./page-exit"

// Swap these sources when new footage is supplied. Each slot uses the existing dot renderer; clips repeat on purpose until then.
const VIDEOS = ["/videos/aguilanegro.webm", "/videos/chrome_ydCa5YPi9i.webm", "/videos/orcanegro.webm", "/videos/aguilanegro.webm"] as const
const IDLE = { current: false }
const INTRO_LINES =["Every project carries a piece of the people", "behind it, so when we’re gone, it stays.", "That’s why it survives."] as const
// The heading lead (Figma 596:2278).
const LEAD = "Work that survives.Real brands, built to look like themselves and work for their business."
// Figma 560:1890. Placeholder copy from the design; move it into the CMS when the service write-ups are final.
const SERVICE_STORY = [
  "Every brand already has a story. Most of them just haven't told it properly. So before we sketch a single line, we excavate. We ask where you came from, what you're trying to build, who you're building it for and what keeps you going when it gets hard. We study your market to understand what everyone else is saying, and we find your enemies: the clichés, the shortcuts and the sameness you refuse to be part of.",
  "Then we choose. We define what you stand for, who your people are and the territory only you can claim. This is the hard part, because choosing means leaving things out.",
  "Only then do we build. Logo system, color, typography, graphic language and voice, each one growing from the same idea, so your brand feels like itself everywhere it shows up.",
]

// The service rows' chrome models (Figma images 11–13; the fourth row repeats the hive, as in the frame).
// They run on the service pages' shared renderer: one WebGL context for every row. Touch screens and phones get the rendered stills and download no 3D.
const SERVICE_MODELS: readonly { model: StageModel; still: string }[] = [
  { model: "colony", still: "/images/services/branding-colony.webp" },
  { model: "bee", still: "/images/services/branding-bee.webp" },
  { model: "hive", still: "/images/services/branding-hive.webp" },
  { model: "hive", still: "/images/services/branding-hive.webp" },
]
const SERVICE_DETAILS: Record<string, string> = {
  "websites-automations": "We map what visitors come to do and what your team handles behind the scenes. Those two paths shape the interface and the tasks we automate.",
  "interior-design": "How people enter, move through and use a space guides the layout, materials and details they encounter along the way.",
  "ai-photo-studio": "We define the lighting, framing and art direction around your brand so that each image feels like part of the same shoot.",
}
const LIVE = "(hover: hover) and (pointer: fine) and (min-width: 701px)"
const watchLive = (notify: () => void) => { const query = window.matchMedia(LIVE); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify) }
const isLive = () => window.matchMedia(LIVE).matches

/**
 * Starts the renderer when the Services panel is a screen away, loads the models one at a time in reading order, and
 * keeps each row's loop running only while that row can actually be seen: below the navbar and not yet under the
 * About panel that pins over it. A covered row holds its last frame.
 */
function useServiceModels(list: RefObject<HTMLDivElement | null>, live: boolean) {
  useEffect(() => {
    const element = list.current
    if (!live || !element) return
    let stage: ServiceStage | null = null, disposed = false, frame = 0
    const rows: { row: HTMLElement; picture: ServiceView; shown: boolean }[] = []
    const update = () => {
      frame = 0
      const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-h")) || 0
      const cover = element.closest(".feed-panel")?.nextElementSibling?.getBoundingClientRect().top ?? Infinity
      const limit = Math.min(window.innerHeight, cover)
      for (const entry of rows) {
        const box = entry.row.getBoundingClientRect(), visible = box.bottom > nav && box.top < limit
        if (visible !== entry.shown) { entry.shown = visible; if (visible) entry.picture.show(); else entry.picture.hide() }
      }
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update) }
    const start = async () => {
      const made = (await import("./service-stage")).createServiceStage()
      if (disposed) { made.dispose(); return }
      stage = made
      element.querySelectorAll<HTMLElement>("[data-model]").forEach(row => {
        const host = row.querySelector<HTMLElement>(".feed-service-stage")
        if (host) rows.push({ row, picture: made.attach(row.dataset.model as StageModel, host, row), shown: false })
      })
      window.addEventListener("scroll", schedule, { passive: true }); window.addEventListener("resize", schedule)
      update()
      for (const kind of new Set(SERVICE_MODELS.map(entry => entry.model))) if (!disposed) await made.preload(kind).catch(() => {})
    }
    const near = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { near.disconnect(); void start() } }, { rootMargin: "100% 0px" })
    near.observe(element)
    return () => {
      disposed = true; near.disconnect(); cancelAnimationFrame(frame)
      window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule)
      stage?.dispose()
    }
  }, [list, live])
}

/** Mounts its children only while the box is near the viewport, so off-screen canvases cost nothing. */
function useNearViewport() {
  const box = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => { const el = box.current; if (!el) return; const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "100px" }); observer.observe(el); return () => observer.disconnect() }, [])
  return [box, visible] as const
}
export function Gradient({ children, className = "" }: { children?: ReactNode; className?: string }) {
  const [box, visible] = useNearViewport()
  const settings = useGradientSettings()
  return <div ref={box} className={`feed-gradient ${className}`}>{visible && <MeshGradient settings={settings} surface={box} box={box} idle={IDLE} stretch maxWidth={1200} />}{children}</div>
}
function LazyAscii({ children, className = "" }: { children: ReactNode; className?: string }) {
  const [box, visible] = useNearViewport()
  return <div ref={box} className={`feed-ascii-slot ${className}`}>{visible && children}</div>
}

const MODEL_IMAGES = Array.from({ length: 9 }, (_, i) => `/images/about-models/0${i + 1}.webp`)
/** Every this many px of cursor travel anywhere on the page (or of scroll, on touch screens) shows another model. */
const MODEL_STEP_PX = 24
const HAS_CURSOR = "(hover: hover) and (pointer: fine)"

function AboutModelImages() {
  const [preload, setPreload] = useState(false)
  const [shown, setShown] = useState(0)
  const ready = useRef(new Set<number>())
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = box.current
    if (!element) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const cursor = window.matchMedia(HAS_CURSOR)
    let distance = 0, current = 0
    let previousY = window.scrollY
    let last: { x: number; y: number } | null = null
    // Swaps only while the artwork is on screen, so moving the cursor elsewhere on the page costs no re-renders.
    let onScreen = false
    const watch = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting })
    watch.observe(element)
    const prepare = () => { if (!reduced.matches) setPreload(true) }
    prepare()
    reduced.addEventListener("change", prepare)
    const advance = (traveled: number) => {
      if (!traveled || reduced.matches || !onScreen) return
      distance += traveled
      if (distance < MODEL_STEP_PX) return
      distance %= MODEL_STEP_PX
      const choices = Array.from(ready.current).filter(index => index !== current)
      if (!choices.length) return
      current = choices[Math.floor(Math.random() * choices.length)]
      setShown(current)
    }
    // With a mouse or trackpad: the cursor's path anywhere on the page drives it.
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return
      if (last) advance(Math.hypot(event.clientX - last.x, event.clientY - last.y))
      last = { x: event.clientX, y: event.clientY }
    }
    const onLeave = () => { last = null }
    // Touch screens have no cursor, so scrolling drives it there.
    const onScroll = () => {
      const y = window.scrollY, traveled = Math.abs(y - previousY)
      previousY = y
      if (!cursor.matches) advance(traveled)
    }
    window.addEventListener("pointermove", onMove, { passive: true })
    document.documentElement.addEventListener("pointerleave", onLeave)
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      watch.disconnect()
      window.removeEventListener("pointermove", onMove)
      document.documentElement.removeEventListener("pointerleave", onLeave)
      window.removeEventListener("scroll", onScroll)
      reduced.removeEventListener("change", prepare)
    }
  }, [])

  return <div ref={box} className="feed-about-models">
    {(preload ? MODEL_IMAGES : MODEL_IMAGES.slice(0, 1)).map((src, i) =>
      <Image key={src} src={src} alt="" width={768} height={768} unoptimized draggable={false}
        loading={preload ? "eager" : "lazy"} data-shown={i === shown || undefined}
        onLoad={() => { ready.current.add(i) }} />
    )}
  </div>
}
function Video({ src, label, dotted = false, className = "" }: { src: string; label: string; dotted?: boolean; className?: string }) {
  return <div className={`feed-video ${dotted ? "work-dots" : ""} ${className}`}><DotVideo src={src} label={label} backgroundGrid={!dotted} running /></div>
}
/** Body copy shares the service detail's fast, word-by-word reveal. */
function BodyReveal({ text, className, replay }: { text: string; className?: string; replay?: number }) {
  return <RevealText as="p" text={text} className={className} trigger="inView" replayKey={replay} duration={360} />
}

function Reveal({ text, as = "span", className }: { text: string; as?: ElementType; className?: string }) {
  return <RevealText as={as} text={text} className={className} trigger="inView" />
}
/**
 * Section heading (Figma 596:2281). ONE interactive gradient fills the whole block; the shape comes from black blocks on it:
 *  - 96: the number on black; beside it a 37.5 band, a 37.5 band with the count on black at the right, a 21 band (24 of black at the right);
 *  - 96: the title and the lead on one black block, 24 apart; then 151 of gradient and 24 of black at the right edge;
 *  - 21: a band (24 of black at the right); then 56 of air.
 */
function Heading({ number, title, count }: { number: number; title: string; count?: string }) {
  // The gradient square at the end of the title row is exactly as wide as the count text above it, and lines up with it.
  const header = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = header.current, text = element?.querySelector<HTMLElement>(".feed-heading-count > .rt")
    if (!element || !text) return
    const observer = new ResizeObserver(() => element.style.setProperty("--count-w", `${text.getBoundingClientRect().width}px`))
    observer.observe(text)
    return () => observer.disconnect()
  }, [])
  // Figma 590:1760: 37 band; the count row (37) with the count on black at the right; 45 band; the lead on black (70) with
  // the gradient square from the count text's left edge to the page edge; the title on black (96) with the
  // gradient filling the rest of its row, 20 after it; 56 of air.
  // ONE interactive gradient behind it all; the black blocks on top give it its shape.
  return <header ref={header} className="feed-heading">
    <div className="feed-heading-bands">
      <Gradient className="feed-heading-field" />
      <div className="feed-heading-band feed-heading-band-37" />
      <div className="feed-heading-count-row">{count && <span className="feed-heading-count"><Reveal text={count} /></span>}</div>
      <div className="feed-heading-band feed-heading-band-45" />
      <div className="feed-heading-lead-row"><BodyReveal text={LEAD} /><i className="feed-heading-square" aria-hidden="true" /></div>
      <div className="feed-heading-title-row"><Reveal as="h2" text={`${number}. ${title}`} /></div>
    </div>
  </header>
}
/** Number cap (Figma "Frame 96"): black figure on a white block. */
function Index({ n }: { n: number }) { return <span className="feed-number"><Reveal text={`${n}.`} /></span> }
type Project = (typeof about.projects)[number]
// Figma 590:1849: two large cards, then a row of four. Slots without footage yet repeat the finished projects (as the frame does).
const CARD_SLOTS = 6
const FILLED = about.projects.filter(project => project.image)
const CARDS: Project[] = Array.from({ length: CARD_SLOTS }, (_, i) => about.projects[i]?.image ? about.projects[i] : FILLED[i % FILLED.length])
/**
 * A Featured Projects card (Figma ProjectsCards): number + title, the project's photo, its hover video over the photo
 * while hovered or focused, and the details row. The details and their dotted separators use the site's own reveals
 * only (RevealText for the words, the random dot switch-on for the separators): no fade, slide or scale. Both reveal
 * together when the card first comes into view, and replay together on every hover or focus.
 */
function ProjectCard({ project, index, compact = false }: { project: Project; index: number; compact?: boolean }) {
  const [replay, setReplay] = useState(0)
  const [active, setActive] = useState(false)
  const [videoReady, setVideoReady] = useState(false)
  // The details are there only while the card is hovered or focused, and reveal each time it is.
  const enter = () => { setReplay(count => count + 1); setActive(true) }
  const leave = () => { setActive(false); setVideoReady(false) }
  const motion = active && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  // The card opens the project's live site when it has one (the project pages are not part of the one-page site).
  // The card opens the project's own page (/work/[slug]); the live site is on that page's Link row.
  const slug = (project as { slug?: string }).slug
  const href = slug ? `/work/${slug}` : ""
  const events = { onPointerEnter: enter, onPointerLeave: leave, onFocus: enter, onBlur: leave, "data-active": active || undefined }
  // Large cards split their details with dot columns; the small ones stack them between dot strips.
  const rule = (seed: number) => <MetadataRule replay={replay} seed={seed} />
  const className = compact ? "feed-project feed-project-compact" : "feed-project"
  const body = <>
    <div className="feed-project-title"><Index n={index + 1} /><Reveal as="h3" text={project.title} /></div>
    <div className="feed-project-media">
      {project.image && <Image className="featured-card-photo" src={project.image} alt={`${project.title}, ${project.tag}`} fill sizes={compact ? "(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 25vw" : "(max-width: 700px) 100vw, 50vw"} quality={90} draggable={false} />}
      {motion && project.hoverVideo && <video className="featured-card-video" data-ready={videoReady || undefined} src={project.hoverVideo} autoPlay muted loop playsInline preload="auto" aria-hidden="true" onCanPlay={() => setVideoReady(true)} />}
    </div>
    <div className="feed-project-meta">
      {rule(1)}
      <BodyReveal text={project.description ?? ""} replay={replay} />
      {rule(2)}
      <BodyReveal text={project.tag} replay={replay} />
      {rule(3)}
      <BodyReveal text={project.date ?? ""} replay={replay} />
      {rule(4)}
    </div>
  </>
  return href
    ? <Link className={className} href={href} {...events} onClick={event => {
      // Plain clicks unreveal the homepage first (page-exit.ts); modified clicks (new tab) behave as links do.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
      event.preventDefault(); openPage(href)
    }}>{body}</Link>
    : <article className={className} tabIndex={0} {...events}>{body}</article>
}
/**
 * The intro's dot art (Figma 580:2325): three equal columns split by rules, one clip each, looping, each 649 of the
 * 856 tall area (75.8%) and sitting on its bottom edge. The columns use the Featured Work cards' dot pitch, so three
 * narrow boxes do not each get the full column count (that would triple the glyphs drawn).
 */
// The intro's three clips, drawn with the "Make your mark" dots-grid config (intro-dots.tsx).
const INTRO_SLOTS = [
  { src: "/videos/intro-tiger.webm", label: "Tiger — animated dot and glyph illustration" },
  { src: "/videos/intro-hawk.webm", label: "Hawk — animated dot and glyph illustration" },
  { src: "/videos/intro-orca.webm", label: "Orca — animated dot and glyph illustration" },
] as const

function IntroColumns() {
  // Each clip's size is set in the panel (Intro tab → Intro video sizes).
  const g = useGradientSettings()
  const sizes = [[g.introTigerWidth, g.introTigerHeight, g.introTigerZoom, g.introTigerX, g.introTigerY], [g.introHawkWidth, g.introHawkHeight, g.introHawkZoom, g.introHawkX, g.introHawkY], [g.introOrcaWidth, g.introOrcaHeight, g.introOrcaZoom, g.introOrcaX, g.introOrcaY]]
  return <div className="feed-intro-art">
    {INTRO_SLOTS.map((clip, i) => <div key={clip.src} className="feed-intro-column">
      <div className="feed-video feed-intro-clip"><IntroDots src={clip.src} label={clip.label} width={sizes[i][0]} height={sizes[i][1]} zoom={sizes[i][2]} x={sizes[i][3]} y={sizes[i][4]} /></div>
    </div>)}
  </div>
}

/** Label + dotted rule strip at the end of a block (Figma "Frame 247"/"Frame 254"). */
function EndStrip({ label, className = "" }: { label?: string; className?: string }) {
  return <div className={`feed-end ${className}`} aria-hidden={label ? undefined : true}><i className="work-dots" />{label && <span><b><Reveal text={label} /></b><i className="work-dots" /></span>}</div>
}

/** Scroll so a feed section sits right under the navbar. Uses the natural (un-pinned) layout, because a pinned panel reports its stuck position. */
export function scrollToFeedSection(id: string) {
  const feed = document.querySelector<HTMLElement>(".home-feed")
  const panels = Array.from(feed?.querySelectorAll<HTMLElement>(".feed-panel") ?? [])
  const index = panels.findIndex(panel => panel.id === id)
  if (!feed || index < 0) return
  const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-h")) || 0
  // Everything before the panel in the feed.
  let natural = 0
  for (const child of Array.from(feed.children) as HTMLElement[]) { if (child === panels[index]) break; natural += child.offsetHeight }
  // Under a page transition's dots the page jumps straight there, so it is in place when its content reveals.
  const jump = window.matchMedia("(prefers-reduced-motion: reduce)").matches || pageTransitionRunning()
  window.scrollTo({ top: feed.getBoundingClientRect().top + window.scrollY + natural - nav, behavior: jump ? "auto" : "smooth" })
}

export function HomeFeed() {
  const [openServices, setOpenServices] = useState<Record<string, boolean>>({})
  const root = useRef<HTMLDivElement>(null)
  const serviceList = useRef<HTMLDivElement>(null)
  const live = useSyncExternalStore(watchLive, isLive, () => false)
  useDotGrid(root)
  useServiceModels(serviceList, live)
  useEffect(() => {
    const panels = Array.from(root.current?.querySelectorAll<HTMLElement>(".feed-panel") ?? [])
    const nav = document.querySelector<HTMLElement>(".site-nav")
    // Each panel pins under the navbar; one taller than the space left pins only once its bottom reaches the bottom of the screen.
    const update = () => {
      const navH = nav?.offsetHeight ?? 0
      document.documentElement.style.setProperty("--nav-h", `${navH}px`)
      panels.forEach(panel => panel.style.setProperty("--feed-top", `${Math.min(navH, window.innerHeight - panel.offsetHeight)}px`))
    }
    const observer = new ResizeObserver(update)
    panels.forEach(panel => observer.observe(panel)); if (nav) observer.observe(nav)
    window.addEventListener("resize", update); update()
    return () => { observer.disconnect(); window.removeEventListener("resize", update) }
  }, [])
  // The footer's links (site-footer.tsx) speak in events: "#section" scrolls there, "#contact" opens Contact, "/" goes home.
  useEffect(() => {
    const go = (event: Event) => whenHome(() => {
      const id = (event as CustomEvent<string>).detail
      if (id === "contact") { window.dispatchEvent(new Event("survivors:camera-home")); toggleSkyLook(); return }
      setSkyLook(false); scrollToFeedSection(id)
    })
    const home = () => whenHome(() => { setSkyLook(false); window.dispatchEvent(new Event("survivors:camera-home")) })
    window.addEventListener("survivors:go", go); window.addEventListener("survivors:home", home)
    return () => { window.removeEventListener("survivors:go", go); window.removeEventListener("survivors:home", home) }
  }, [])

  return <div ref={root} className="home-feed">
    <section data-pinned-panel className="feed-panel feed-intro" aria-label="Introduction">
      {/* Figma 580:2313: two plain white lines 4 apart, then 11 below, the last line on a gradient band with the inner shadow. */}
      <div className="feed-title" role="heading" aria-level={1}>
        <Reveal as="span" className="feed-title-plain" text={INTRO_LINES[0]} />
        <Reveal as="span" className="feed-title-plain" text={INTRO_LINES[1]} />
        <Gradient className="feed-title-band"><Reveal text={INTRO_LINES[2]} className="feed-title-text" /></Gradient>
      </div>
      {/* Figma "Inner" effect on the headline: inner shadow #000 at 25%, offset 0/4, blur 4, spread 0. CSS has no inset text
          shadow, so this filter draws it inside the glyphs only (the alpha is inverted, blurred, shifted down and clipped back to the letters). */}
      <svg className="feed-filter-defs" aria-hidden="true" focusable="false"><filter id="feed-inner-shadow" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feComponentTransfer in="SourceAlpha" result="outside"><feFuncA type="table" tableValues="1 0" /></feComponentTransfer>
        <feGaussianBlur in="outside" stdDeviation="2" />
        <feOffset dy="4" result="shadow" />
        <feFlood floodColor="#000" floodOpacity="0.25" />
        <feComposite in2="shadow" operator="in" />
        <feComposite in2="SourceAlpha" operator="in" result="inner" />
        <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="inner" /></feMerge>
      </filter></svg>
      <IntroColumns />
      <div className="feed-intro-end" aria-hidden="true" />
    </section>

    <section data-pinned-panel className="feed-panel feed-work" id="work">
      <Heading number={1} title="Featured Projects" count={`(${CARDS.length} projects)`} />
      <div className="feed-work-controls">
        {/* Visual labels for now: filtering and the rows/cards switch are not wired yet. */}
        <div className="feed-filters">{["branding", "interior design", "ai photo studio", "websites & automations"].map(label => <span key={label}><i className="work-dots" aria-hidden="true" /><Reveal text={label} /></span>)}</div>
        <div className="feed-views"><span><Reveal text="rows" /><i className="feed-rows-icon" aria-hidden="true" /></span><span><Reveal text="cards" /><i className="work-dots" aria-hidden="true" /></span></div>
      </div>
      <div className="feed-projects">{CARDS.slice(0, 2).map((project, i) => <ProjectCard key={i} project={project} index={i} />)}</div>
      <div className="feed-projects feed-projects-compact">{CARDS.slice(2).map((project, i) => <ProjectCard key={i} project={project} index={i + 2} compact />)}</div>
      <div className="feed-end feed-projects-end" aria-hidden="true" />
    </section>

    <section data-pinned-panel className="feed-panel feed-services" id="services">
      <Heading number={2} title="Services" count={`(${about.services.length} services)`} />
      <div ref={serviceList} className="feed-service-list">{about.services.map((service, i) => <article className="feed-service" key={service.slug} data-open={openServices[service.slug] || undefined} data-model={SERVICE_MODELS[i % SERVICE_MODELS.length].model}>
        <div className="feed-service-media">
          <div className="feed-service-art work-dots"><div className="feed-service-stage" aria-hidden="true">{!live && <Image src={SERVICE_MODELS[i % SERVICE_MODELS.length].still} alt="" fill sizes="(max-width: 700px) 90vw, 430px" unoptimized />}</div></div>
          <div className="feed-service-story" id={'story-' + service.slug} aria-hidden={!openServices[service.slug]}>
            {(i === 0 ? SERVICE_STORY : [SERVICE_DETAILS[service.slug]]).map(text => openServices[service.slug]
              ? <BodyReveal key={text} text={text} />
              : <p key={text}>{text}</p>)}
          </div>
          <Index n={i + 1} />
        </div>
        {i === 0 && <Gradient className="feed-why"><span aria-hidden="true"><Reveal text="Your story" /></span></Gradient>}
        <div className={i === 0 ? "feed-service-copy work-dots" : "feed-service-copy"}><Reveal as="h3" text={service.title} /><BodyReveal text={service.text} /></div>
        <button className="feed-service-toggle" type="button" aria-label={service.title} aria-controls={'story-' + service.slug} aria-expanded={!!openServices[service.slug]} onClick={() => setOpenServices(current => ({ ...current, [service.slug]: !current[service.slug] }))} />
      </article>)}</div>
    </section>

    <section data-pinned-panel className="feed-panel feed-about" id="about">
      <Heading number={3} title="About us" count="(impossible to quantify)" />
      <div className="feed-about-grid">
        <div className="feed-about-main">
          <Gradient className="feed-about-art"><AboutModelImages /></Gradient>
          <div className="work-dots feed-about-field"><Video src={VIDEOS[1]} label="Chrome" /></div>
          <BodyReveal text={about.traits[0].text} />
          <EndStrip label="Our manifesto" className="feed-manifesto" />
        </div>
        <div className="feed-about-trait"><LazyAscii className="feed-trait-short"><Chrome className="feed-ascii" /></LazyAscii><Reveal as="h3" text={about.traits[1].word} /></div>
        <div className="feed-about-trait"><BodyReveal className="feed-about-quote" text="Every project carries a piece of the people behind it. So when we’re gone, it stays, that’s why it survives." /><LazyAscii className="feed-trait-tall"><Orca className="feed-ascii" /></LazyAscii><Reveal as="h3" text={about.traits[2].word} /></div>
      </div>
      {/* The footer closes the About panel rather than stacking over it as a panel of its own: the page simply scrolls
          on from About into it. */}
      <div className="feed-footer" id="footer"><SiteFooter /></div>
    </section>
  </div>
}
