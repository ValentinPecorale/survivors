"use client"

/**
 * One project's own page (Figma 465:1220), at /work/<slug>: two columns parted by a dotted rule. The left one stays put
 * while the right one scrolls, and leaves with it at the end. Left: a way back, the name, the overview with its
 * bulleted parts, the date and the live site. Right: the gallery, one wide picture and a pair of tall ones in turn. Everything comes from the content file; a part with
 * nothing in it is left out.
 */
import Image from "next/image"
import Link from "next/link"
import { Fragment, useEffect, useRef, type RefObject } from "react"
import { useDotGrid } from "./dot-grid"
import type { FeaturedProject } from "./featured-projects"
import { leaveProject } from "./project-link"

/** Where the left column is held: where it starts, SIDE_TOP down. */
const SIDE_TOP = 75
/** The room kept under a column that is taller than the screen. */
const SIDE_BOTTOM = 32

/**
 * Holds the left column still while the gallery scrolls (position: sticky, in globals.css). A column taller than the
 * screen would keep its end out of reach, so it is held lower: it scrolls until its end shows, and stays from there.
 */
function useStayingColumn(column: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const element = column.current, scroller = element?.closest<HTMLElement>(".site-card")
    if (!element || !scroller) return
    const place = () => { element.style.setProperty("top", `${Math.min(SIDE_TOP, scroller.clientHeight - element.offsetHeight - SIDE_BOTTOM)}px`) }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(element)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [column])
}

type Row = readonly string[]
/** The gallery's rhythm: one, two, one, two… An empty path keeps its place as a placeholder. */
function galleryRows(gallery: readonly string[]) {
  const rows: Row[] = []
  for (let i = 0; i < gallery.length;) {
    const size = rows.length % 2 ? 2 : 1
    rows.push(gallery.slice(i, i + size))
    i += size
  }
  return rows
}

export function ProjectPage({ project }: { project: FeaturedProject }) {
  const page = useRef<HTMLElement>(null)
  // Publishes the site's dot-grid tiles for the rules, the plates and the strip beside "back".
  useDotGrid(page)
  const side = useRef<HTMLDivElement>(null)
  useStayingColumn(side)
  const rows = galleryRows(project.gallery ?? [])
  const parts = project.parts ?? []
  const overview = project.overview || project.description || ""
  const site = (project.website ?? "").trim()

  return (
    <article ref={page} className="project-page" aria-label={project.title}>
      <div className="project-columns">
        <div ref={side} className="project-side">
        <Link className="service-back" href="/work" scroll={false} aria-label="Back" onNavigate={event => { event.preventDefault(); leaveProject(project.slug ?? "") }}>
          <span aria-hidden="true">←</span><span>back</span><span className="service-dots service-back-dots" aria-hidden="true" />
        </Link>
        <div className="project-info">
          <h1 className="project-name">{project.title}</h1>
          {(overview || parts.length > 0) && (
            <div className="project-fact">
              <h2>Overview</h2>
              <div className="project-overview">
                {overview && <p>{overview}</p>}
                {parts.length > 0 && (
                  <ul>
                    {parts.map(part => (
                      <li key={part}>
                        {/* The bullet is a character of its own, so it arrives with the page's reveal like the words. */}
                        <span className="project-bullet" aria-hidden="true">•</span>
                        <span>{part}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {project.closing && <p>{project.closing}</p>}
              </div>
            </div>
          )}
          {project.date && (
            <>
              <span className="service-dots project-divider" aria-hidden="true" />
              <div className="project-fact"><h2>Date</h2><p>{project.date}</p></div>
            </>
          )}
          {site && (
            <>
              <span className="service-dots project-divider" aria-hidden="true" />
              <div className="project-fact project-fact--link">
                <h2>Link</h2>
                <a href={site} target="_blank" rel="noopener noreferrer">{site.replace(/^https?:\/\//, "").replace(/\/$/, "").split(/(?<=\.)/).map((part, i) => <Fragment key={i}>{part}<wbr /></Fragment>)}</a>
              </div>
            </>
          )}
        </div>
        </div>
        {rows.length > 0 && <>
          <span className="service-dots project-column-rule" aria-hidden="true" />
          <div className="project-gallery">
            {rows.map((row, i) => (
              <div key={i} className="project-gallery-row" data-pair={row.length === 2 || undefined}>
                {row.map((source, j) => <GalleryItem key={j} source={source} label={`${project.title}, picture ${rows.slice(0, i).flat().length + j + 1}`} pair={row.length === 2} />)}
              </div>
            ))}
          </div>
        </>}
      </div>
      <span className="service-dots project-divider project-end" aria-hidden="true" />
    </article>
  )
}

function GalleryItem({ source, label, pair }: { source: string; label: string; pair: boolean }) {
  return (
    <figure className="project-picture">
      {!source ? <span className="project-placeholder" />
        : /\.(webm|mp4)$/i.test(source) ? <GalleryVideo source={source} label={label} />
          : <Image src={source} alt={label} fill sizes={pair ? "(max-width: 900px) 50vw, (max-width: 1328px) 23vw, 291px" : "(max-width: 900px) 100vw, (max-width: 1328px) 46vw, 609px"} quality={90} />}
    </figure>
  )
}

/** A video plays only while it is on screen, muted; with reduced motion it holds its first frame, with controls. */
function GalleryVideo({ source, label }: { source: string; label: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current
    if (!video) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { video.controls = true; return }
    const seen = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void video.play().catch(() => {})
      else video.pause()
    })
    seen.observe(video)
    return () => seen.disconnect()
  }, [source])
  return <video ref={ref} src={source} muted loop playsInline preload="metadata" aria-label={label} />
}
