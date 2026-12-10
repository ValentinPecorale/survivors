"use client"

/**
 * The Work page under its opening screen: the title, the service filters and the view switch, then the projects in one of
 * two views.
 *
 *   cards (Figma 437:1500)  the first two large, side by side; the rest four to a row
 *   rows  (Figma 442:2854)  one project to a line: number and name on a plate of dots, details, photo
 *
 * At rest a large card and a row show number, name and photo; a small card only its number and photo. Hover or keyboard
 * focus brings in the details (and a small card's name) with the site's text reveal, from the start every time, and
 * plays the project's video. Their room is always reserved, so nothing below moves. Without a hover (phones, touch
 * screens) everything shows.
 */
import Image from "next/image"
import Link from "next/link"
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { useDotGrid } from "./dot-grid"
import type { FeaturedProject } from "./featured-projects"
import { useGradientSettings } from "./gradient-settings"
import { MeshGradient } from "./highlight-gradient"
import { createScrollTextReveal, type RevealLook } from "./layer-reveal"
import { openProject, projectHref } from "./project-link"

export type WorkFilter = { label: string; tag: string }

/** The chosen view outlives the page, so coming back from a project finds it as it was left. */
let lastView: "cards" | "rows" = "cards"

/** The design's page: two large cards and a row of four. Fewer real projects are made up to this with placeholders. */
const SLOTS = 6
const PLACEHOLDER: FeaturedProject = { title: "Project name", tag: "Category", image: "", href: "" }

export function WorkShowcase({ projects, title, filters }: { projects: readonly FeaturedProject[]; title: string; filters: readonly WorkFilter[] }) {
  const page = useRef<HTMLElement>(null)
  // Publishes the site's dot-grid tiles for the strips, rules and plates.
  useDotGrid(page)
  const [filter, setFilter] = useState<string | null>(null)
  const [view, showView] = useState(lastView)
  const setView = (next: "cards" | "rows") => { lastView = next; showView(next) }
  const shown = useMemo(() => {
    if (!filter) return [...projects, ...Array.from({ length: Math.max(0, SLOTS - projects.length) }, () => PLACEHOLDER)]
    // A filtered list is only what really matches: no placeholders.
    return projects.filter(project => project.tag.toLowerCase().includes(filter.toLowerCase()))
  }, [projects, filter])
  const large = shown.slice(0, 2), small = shown.slice(2)

  return (
    <section ref={page} className="work-showcase" aria-label={title}>
      <div className="work-head"><h2>{title}</h2></div>
      <div className="work-bar">
        <span className="work-dots work-divider" aria-hidden="true" />
        <div className="work-controls">
          <ul className="work-filters" aria-label="Filter by service">
            {filters.map(item => (
              <li key={item.label}>
                <span className="work-dots work-filter-mark" aria-hidden="true" />
                {/* One at a time; pressing the chosen one again shows everything. */}
                <button type="button" aria-pressed={filter === item.tag} onClick={() => setFilter(current => (current === item.tag ? null : item.tag))}>{item.label}</button>
              </li>
            ))}
          </ul>
          <div className="work-views" role="group" aria-label="View">
            <button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")}><span className="work-view-label">cards</span><span className="work-icon-cards" aria-hidden="true" /></button>
            <button type="button" aria-pressed={view === "rows"} onClick={() => setView("rows")}><span className="work-view-label">rows</span><span className="work-icon-rows" aria-hidden="true"><i /><i /><i /></span></button>
          </div>
        </div>
      </div>
      <p className="work-sr" role="status">{filter ? `${shown.length} ${shown.length === 1 ? "project" : "projects"}` : ""}</p>
      {!shown.length && <p className="work-empty">No projects here yet.</p>}
      {view === "cards" && large.length > 0 && <ul className="work-large">{large.map((project, i) => <li key={`${filter}-${i}-${project.title}`}><WorkCard project={project} number={i + 1} size="large" /></li>)}</ul>}
      {view === "cards" && small.length > 0 && <ul className="work-small">{small.map((project, i) => <li key={`${filter}-${i}-${project.title}`}><WorkCard project={project} number={i + 3} size="small" /></li>)}</ul>}
      {view === "rows" && shown.length > 0 && <ul className="work-rows">{shown.map((project, i) => <li key={`${filter}-${i}-${project.title}`}><WorkCard project={project} number={i + 1} size="row" /></li>)}</ul>}
    </section>
  )
}

/**
 * Plays the page's text reveal (letters in random order, in steps: the panel's numbers) on `target` each time `active`
 * turns on. Leaving takes the text away at once. `name` is its highlight, with a rule of its own in globals.css; only
 * the card being pointed at uses it.
 */
function useHoverReveal(target: RefObject<HTMLElement | null>, active: boolean, name: string, look: RevealLook) {
  const { unit, order, duration, steps, skew, seed } = look
  // Before the paint that shows the text, so it is never seen whole first.
  useLayoutEffect(() => {
    const element = target.current
    if (!active || !element || window.matchMedia("(hover: none), (prefers-reduced-motion: reduce)").matches) return
    const reveal = createScrollTextReveal(element, name), settings = { unit, order, duration, steps, skew, seed }
    reveal.update(0, settings, "in")
    const start = performance.now()
    let frame = 0
    const draw = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - start) / (Math.max(0.01, duration) * 1000)))
      reveal.update(progress, settings, "in")
      if (progress < 1) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frame); reveal.destroy() }
  }, [target, active, name, unit, order, duration, steps, skew, seed])
}

/** One project: a large or small card, or a row. They share the parts, and the same link, hover and video. */
function WorkCard({ project, number, size }: { project: FeaturedProject; number: number; size: "large" | "small" | "row" }) {
  const settings = useGradientSettings()
  const card = useRef<HTMLElement | null>(null)
  const numberBox = useRef<HTMLSpanElement>(null)
  const idle = useRef(false)
  const [active, setActive] = useState(false)
  const [videoReady, setVideoReady] = useState(false)
  const enter = () => setActive(true)
  const leave = () => { setActive(false); setVideoReady(false) }
  const play = active && !!project.hoverVideo && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const details = [project.description, project.tag, project.date].some(Boolean)
  const detailsText = useRef<HTMLSpanElement>(null)
  const nameText = useRef<HTMLSpanElement>(null)
  const look: RevealLook = { unit: settings.textRevealUnit, order: settings.textRevealOrder, duration: settings.textRevealDuration, steps: settings.textRevealSteps, skew: settings.textRevealSkew, seed: settings.textRevealSeed }
  useHoverReveal(detailsText, active, "work-details-hidden", look)
  // Only a small card's name comes with the hover; the others are always there.
  useHoverReveal(nameText, active && size === "small", "work-name-hidden", look)

  const label = (
    <span className="work-card-label">
      <span ref={numberBox} className="work-card-number">
        <span className="work-card-gradient" aria-hidden="true"><MeshGradient settings={settings} surface={card} box={numberBox} idle={idle} /></span>
        <span>{number}.</span>
      </span>
      <span className="work-card-name">
        {size !== "row" && <span className="work-dots work-name-dots" aria-hidden="true" />}
        <span ref={nameText}>{project.title}</span>
      </span>
    </span>
  )
  const picture = (
    <span className="work-card-image">
      {project.image
        ? <Image src={project.image} alt="" fill sizes={size === "large" ? "(max-width: 700px) 100vw, 50vw" : "(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 25vw"} quality={90} draggable={false} />
        : <span className="work-card-placeholder" />}
      {play && <video src={project.hoverVideo} data-ready={videoReady || undefined} autoPlay muted loop playsInline preload="auto" aria-hidden="true" onCanPlay={() => setVideoReady(true)} />}
    </span>
  )
  const facts = details && (
    <span ref={detailsText} className="work-card-details">
      {/* The large card keeps its three columns; a stacked one skips what is empty. */}
      {[project.description, project.tag, project.date].filter(text => size === "large" || !!text).map((text, i) => (
        <span key={i} className="work-card-field">
          <span>{text}</span>
        </span>
      ))}
    </span>
  )

  const body: ReactNode = size === "row"
    ? (
      <>
        <span className="work-row-title">
          <span className="work-dots work-row-plate" aria-hidden="true" />
          {label}
        </span>
        <span className="work-card-below">{facts}</span>
        {picture}
      </>
    )
    : (
      <>
        {label}
        {picture}
        <span className="work-card-below">
          {size === "large" && <span className="work-dots work-card-plate" aria-hidden="true" />}
          {facts}
        </span>
      </>
    )

  const props = { className: "work-card", "data-size": size, "data-details": details || undefined, "data-active": active || undefined, onPointerEnter: enter, onPointerLeave: leave, onFocus: enter, onBlur: leave }
  const ref = (node: HTMLElement | null) => { card.current = node }
  const href = projectHref(project)
  const slug = project.slug
  if (!href) return <span ref={ref} tabIndex={0} {...props}>{body}</span>
  if (slug) return <Link ref={ref} href={href} scroll={false} data-return={slug} onNavigate={event => { event.preventDefault(); openProject(slug) }} {...props}>{body}</Link>
  if (href.startsWith("/")) return <Link ref={ref} href={href} {...props}>{body}</Link>
  return <a ref={ref} href={href} target="_blank" rel="noopener noreferrer" {...props}>{body}</a>
}
