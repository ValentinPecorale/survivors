"use client"

import Image from "next/image"
import dynamic from "next/dynamic"
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react"
import about from "@/content/sections/about.json"
import { useDotGrid } from "./dot-grid"
import RevealText from "./reveal-text"
import { SiteFooter } from "./site-footer"
import { Gradient, scrollToFeedSection } from "./home-feed"
import { whenHome } from "./site-route"
import { MetadataRule } from "./featured-projects"
import { useGradientSettings } from "./gradient-settings"
import { IntroDots } from "./intro-dots"
import { paintCells, revealCells } from "./layer-reveal"

type Project = (typeof about.projects)[number] & { overview?: string; parts?: string[]; closing?: string; website?: string; gallery?: string[]; date?: string; art?: string; model?: string; modelClip?: string; modelPose?: { pitch?: number; yaw?: number; roll?: number }; testimonial?: { quote: string[]; name: string; role: string; portrait?: string } }

/**
 * Gallery slots in the frame's rhythm: one wide, then a pair, and again, every slot 16:9. At least six; as
 * many as the gallery has. A lone picture at the end of the list takes a wide slot rather than half a row.
 */
const slotsFor = (count: number): ("wide" | "half")[] => {
  const total = Math.max(6, count)
  return Array.from({ length: total }, (_, i) => i % 3 === 0 || (i === total - 1 && i % 3 === 1) ? "wide" : "half")
}

/**
 * A gallery entry is a path, with optional hints after a # (joined with &): `#contain` shows the whole picture instead of
 * filling the slot (on white, for work drawn on a white page such as a website), `#bg=d4d7da` sets that background to a
 * hex colour (a plan or chart on its own grey), `#x=30` puts the crop's centre 30% from the left.
 */
function parseEntry(entry: string) {
  const [src, hints = ""] = entry.split("#")
  const parts = hints.split("&")
  const x = Number(/^x=(\d+)$/.exec(parts.find(part => part.startsWith("x=")) ?? "")?.[1] ?? 50)
  const bg = /^bg=([0-9a-f]{6})$/i.exec(parts.find(part => part.startsWith("bg=")) ?? "")?.[1]
  return { src, contain: parts.includes("contain"), bg: bg ? "#" + bg : undefined, x: Math.min(100, Math.max(0, x)) }
}

/** A video plays only while it is near the screen, and loads only then: ten clips on one page must not all run at once. */
function Clip({ src, alt, style }: { src: string; alt: string; style: CSSProperties }) {
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const element = video.current
    if (!element) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { element.preload = "metadata"; return }
    const seen = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) void element.play().catch(() => {}); else element.pause() }, { rootMargin: "200px" })
    seen.observe(element)
    return () => seen.disconnect()
  }, [])
  return <video ref={video} src={src} muted loop playsInline preload="none" aria-label={alt} style={style} />
}

function Media({ entry, alt, sizes }: { entry?: string; alt: string; sizes: string }) {
  if (!entry) return <i className="work-dots project-media-empty" aria-hidden="true" />
  const { src, x } = parseEntry(entry)
  const style = { objectPosition: `${x}% 50%` }
  if (/\.(webm|mp4)$/i.test(src)) return <Clip src={src} alt={alt} style={style} />
  return <Image src={src} alt={alt} fill sizes={sizes} quality={90} style={style} />
}

/** Labels and the title: the site's text reveal. Body copy: the homepage's fast word reveal (360 ms). */
const Label = ({ text, as = "span" }: { text: string; as?: "span" | "h1" }) => <RevealText as={as} text={text} trigger="load" />
const Body = ({ text, as = "p", replay }: { text: string; as?: "p" | "span"; replay?: number }) => <RevealText as={as} text={text} trigger="load" duration={360} replayKey={replay} />

/**
 * A picture's reveal: the block reveal of the Featured Projects preview (featured-projects.tsx). A mask of random-sized blocks
 * uncovers the picture in a random order, in the text reveal's steps and time (Site tab), once it comes into view.
 */
function BlockReveal({ children, className, style }: { children: ReactNode; className: string; style?: CSSProperties }) {
  const box = useRef<HTMLDivElement>(null)
  const { textRevealDuration, textRevealSteps, textRevealSkew, textRevealSeed } = useGradientSettings()
  const timing = useRef({ textRevealDuration, textRevealSteps, textRevealSkew, textRevealSeed })
  useEffect(() => { timing.current = { textRevealDuration, textRevealSteps, textRevealSkew, textRevealSeed } }, [textRevealDuration, textRevealSteps, textRevealSkew, textRevealSeed])
  useEffect(() => {
    const element = box.current
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const hide = () => { element.style.maskImage = "linear-gradient(transparent, transparent)" }
    const clear = () => { element.style.maskImage = ""; element.style.maskSize = "" }
    hide()
    let frame = 0
    const play = () => {
      const { width, height } = element.getBoundingClientRect()
      const w = Math.max(1, Math.ceil(width)), h = Math.max(1, Math.ceil(height))
      const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h
      const context = canvas.getContext("2d")
      if (!context) { clear(); return }
      const t = timing.current, start = performance.now(), duration = Math.max(100, t.textRevealDuration * 1000), steps = Math.max(1, Math.round(t.textRevealSteps))
      const cells = revealCells(w, h, t.textRevealSeed, t.textRevealSkew)
      let lastStep = -1
      const draw = (now: number) => {
        const progress = Math.min(1, (now - start) / duration), step = Math.floor(progress * steps)
        if (step !== lastStep) {
          lastStep = step
          const fraction = step / steps
          context.clearRect(0, 0, w, h)
          paintCells(context, cells, fraction)
          element.style.maskImage = `url(${canvas.toDataURL()})`
          element.style.maskSize = "100% 100%"
        }
        if (progress < 1) frame = requestAnimationFrame(draw); else clear()
      }
      frame = requestAnimationFrame(draw)
    }
    const seen = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { seen.disconnect(); play() } }, { threshold: 0.15 })
    seen.observe(element)
    return () => { seen.disconnect(); cancelAnimationFrame(frame); clear() }
  }, [])
  return <div ref={box} className={className} style={style}>{children}</div>
}

/**
 * A testimonial under the project (Figma 829:1024): the quote in lines, each on its own gradient band, and beside it the
 * person: a dotted portrait and the name and role in white. Shown when the project has one. The portrait is drawn by the
 * intro slots' renderer (intro-dots.tsx), so it has the same dot grid, glyphs and levels, set in the panel's About videos.
 */
function Testimonial({ data }: { data: NonNullable<Project["testimonial"]> }) {
  // A picture chosen in the panel (Projects tab → Testimonial portrait) replaces the project's own.
  const portrait = useGradientSettings().portraitImage || data.portrait
  return <section className="project-quote" aria-label="Testimonial">
    {/* The same inner shadow as the homepage headline bands (home-feed.tsx), drawn inside the letters only. */}
    <svg className="feed-filter-defs" aria-hidden="true" focusable="false"><filter id="quote-inner-shadow" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feComponentTransfer in="SourceAlpha" result="outside"><feFuncA type="table" tableValues="1 0" /></feComponentTransfer>
      <feGaussianBlur in="outside" stdDeviation="2" />
      <feOffset dy="4" result="shadow" />
      <feFlood floodColor="#000" floodOpacity="0.25" />
      <feComposite in2="shadow" operator="in" />
      <feComposite in2="SourceAlpha" operator="in" result="inner" />
      <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="inner" /></feMerge>
    </filter></svg>
    <blockquote className="project-quote-lines">
      {data.quote.map((line, i) => <Gradient key={i} className="project-quote-band"><RevealText as="p" text={line} className="project-quote-line" trigger="load" /></Gradient>)}
    </blockquote>
    <div className="project-quote-by">
      {portrait && <div className="project-quote-portrait"><IntroDots key={portrait} src={portrait} label={data.name} /></div>}
      <h3 className="project-quote-name"><RevealText as="span" text={data.name} trigger="load" /><br /><RevealText as="span" text={data.role} trigger="load" /></h3>
    </div>
  </section>
}

/**
 * The panel's text block. At rest it shows the overview's first paragraph (up to "It has three parts:"); once the panel
 * is clicked open (ProjectPanel) it shows the rest: the parts, the closing line, the link and the date. The black block grows and
 * shrinks smoothly (its height, 420 ms, easeOutQuint-ish); what appears is revealed like text and dividers are everywhere
 * on the site, replayed at every opening (`shown`). The row is only as tall as the block, so what is left for the dots
 * above it, and the 3D model in them, grows when it is closed and shrinks as it opens. Touch screens (no hover) show everything.
 */
function PanelText({ project, shown }: { project: Project; shown: number }) {
  const website = project.website?.trim()
  const lead = project.overview || project.description
  const host = website?.replace(/^https?:\/\//, "").replace(/\/$/, "")
  return <div className="project-wrap-textrow">
    <div className="project-wrap-text">
      {lead && <Body text={lead} replay={shown} />}
      <div className="project-wrap-more"><div className="project-wrap-more-clip"><div className="project-wrap-more-body">
        {!!project.overview && !!project.parts?.length && <ul>{project.parts.map(part => <li key={part}><Body as="span" text={part} replay={shown} /></li>)}</ul>}
        {project.closing && <Body text={project.closing} replay={shown} />}
        {host && <><span className="project-divider" aria-hidden="true"><MetadataRule replay={shown} seed={1} /></span><a className="project-link" href={website} target="_blank" rel="noopener noreferrer"><Body as="span" text={host} replay={shown} /></a></>}
        {project.date && <><span className="project-divider" aria-hidden="true"><MetadataRule replay={shown} seed={2} /></span><Body as="span" text={project.date} replay={shown} /></>}
      </div></div></div>
    </div>
  </div>
}

/** Three.js is only fetched when a model is actually shown. */
const ModelCanvas = dynamic(() => import("./model-canvas").then(module => module.ModelCanvas), { ssr: false })

/**
 * The live model: whether to draw it, and when. Only on desktop with a hover pointer, WebGL and no reduced-motion
 * preference; it mounts once the picture is near the screen, then flies only while that picture is on screen.
 */
function useLiveModel(model: string | undefined, picture: RefObject<HTMLElement | null>) {
  const [mount, setMount] = useState(false)
  const [visible, setVisible] = useState(false)
  const [ready, setReady] = useState(false)
  const onReady = useCallback(() => setReady(true), [])
  useEffect(() => {
    const element = picture.current
    if (!element || !model) return
    if (!window.matchMedia("(hover: hover) and (min-width: 901px)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const probe = document.createElement("canvas"), context = probe.getContext("webgl2") ?? probe.getContext("webgl")
    if (!context) return
    context.getExtension("WEBGL_lose_context")?.loseContext()
    const seen = new IntersectionObserver(([entry]) => { setVisible(entry.isIntersecting); if (entry.isIntersecting) setMount(true) }, { rootMargin: "100px" })
    seen.observe(element)
    return () => seen.disconnect()
  }, [model, picture])
  return { mount, visible, ready, onReady }
}

/**
 * The panel's picture: a still (the poster, the first frame of the model's flight). It is also the box the live model
 * follows (the stage, drawn over the whole panel, scales and places the eagle to it every frame), and it is hidden once
 * the model is drawn. The poster covers phones, touch screens, reduced motion, browsers without WebGL and the moment
 * before the model has loaded; the swap is seamless because the poster is a render of the model framed the same way.
 */
function ProjectArt({ poster, boxRef, ready }: { poster: string; boxRef: RefObject<HTMLDivElement | null>; ready: boolean }) {
  return <div ref={boxRef} className="project-wrap-art" data-ready={ready || undefined}>
    <Image src={poster} alt="" fill sizes="(max-width: 900px) 60vw, 25vw" priority />
  </div>
}

/**
 * The left panel: a dot field with the project's graphic, the year and tag, and the text block. The WHOLE panel is the
 * hover area: the pointer on its dots turns them white (100%). The rest of the text opens ONLY on a click, and stays
 * open until the next click (the link inside does not count as a click). Keyboard: Enter or Space on the panel.
 */
function ProjectPanel({ project, year }: { project: Project; year?: string }) {
  const [hover, setHover] = useState(false)
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState(0)
  const toggle = () => { if (!open) setShown(count => count + 1); setOpen(value => !value) }
  const picture = useRef<HTMLDivElement>(null)
  const live = useLiveModel(project.model, picture)
  // The model's turn, in degrees in the content (default: a quarter turn about Y, side-on), radians for three.js.
  const turn = project.modelPose ?? { pitch: 0, yaw: 90, roll: 0 }
  const pose = useMemo<[number, number, number]>(() => [(turn.pitch ?? 0) * Math.PI / 180, (turn.yaw ?? 90) * Math.PI / 180, (turn.roll ?? 0) * Math.PI / 180], [turn.pitch, turn.yaw, turn.roll])
  return <div className="project-wrap" data-open={open || undefined} data-hover={hover || undefined} tabIndex={0} aria-expanded={open}
    onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    onClick={event => { if (!(event.target as Element).closest("a")) toggle() }}
    onKeyDown={event => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); toggle() } }}>
    {/* The stage: panel-sized, never resized by the text, so the model inside can follow the picture smoothly. */}
    {live.mount && <div className="project-wrap-stage"><Suspense fallback={null}><ModelCanvas url={project.model!} clip={project.modelClip} pose={pose} target={picture} active={live.visible} onReady={live.onReady} /></Suspense></div>}
    <div className="project-wrap-gap project-wrap-gap-top">
      {project.art && <ProjectArt poster={project.art} boxRef={picture} ready={live.ready} />}
    </div>
    <div className="project-wrap-label">{year && <Label text={year} />}{year && project.tag && <i aria-hidden="true" />}{project.tag && <Label text={project.tag} />}</div>
    <div className="project-wrap-gap project-wrap-gap-mid" />
    <PanelText project={project} shown={shown} />
    <div className="project-wrap-gap project-wrap-gap-bottom" />
  </div>
}

/**
 * A project page (Figma 829:1115): full width, 16 either side, two equal columns 16 apart. Left, one screen tall and
 * pinned on desktop: Back, the title with the skull mark, then the project's panel: a dot field with its graphic, the
 * year and tag, and the text block (overview, parts, closing, link, date) knocked out of the dots in black. Right: the
 * gallery, which scrolls past; once it ends the left column goes with the page. A testimonial and the footer follow.
 */
export function ProjectDetail({ slug }: { slug: string }) {
  const page = useRef<HTMLDivElement>(null)
  useDotGrid(page)
  const project = about.projects.find(item => (item as Project).slug === slug) as Project | undefined
  if (!project) return null
  const gallery = project.gallery?.length ? project.gallery : [project.image]
  const year = project.date?.match(/\d{4}/)?.[0]
  const back = () => whenHome(() => scrollToFeedSection("work"))
  const mark = <span className="project-mark" aria-hidden="true"><Image src="/brand/project-mark.svg" alt="" width={20} height={23} unoptimized /></span>
  return <div ref={page} className="project-detail">
    <div className="project-detail-inner">
      <div className="project-columns">
        <div className="project-info">
          <button type="button" className="project-back" onClick={back}><span aria-hidden="true">←</span><Label text="Back" /><i className="work-dots" aria-hidden="true" /></button>
          <div className="project-heading">{mark}<h1 className="project-title"><Label text={project.title} /></h1></div>
          <ProjectPanel project={project} year={year} />
        </div>
        <div className="project-gallery">
          {/* The gallery starts level with the panel: invisible copies of Back and the title hold that space. */}
          <div className="project-title-spacer" aria-hidden="true"><span className="project-back">←Back</span><div className="project-heading">{mark}<p className="project-title">{project.title}</p></div></div>
          <div className="project-gallery-grid">
            {slotsFor(gallery.length).map((kind, i) => <BlockReveal key={i} className={`project-media project-media-${kind}${gallery[i] && parseEntry(gallery[i]).contain ? " project-media-contain" : ""}`} style={gallery[i] ? { background: parseEntry(gallery[i]).bg } : undefined}>
              <Media entry={gallery[i] || undefined} alt={`${project.title}, image ${i + 1}`} sizes={kind === "wide" ? "(max-width: 700px) 100vw, 32vw" : "(max-width: 700px) 50vw, 16vw"} />
            </BlockReveal>)}
          </div>
        </div>
      </div>
    </div>
    {project.testimonial && <Testimonial data={project.testimonial} />}
    <SiteFooter />
  </div>
}
