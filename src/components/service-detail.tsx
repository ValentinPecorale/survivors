"use client"

/**
 * One service's own page (Figma 406:493), at /services/<slug>: a way back, the service's name on the interactive
 * gradient, its one-line statement, numbered steps (service-steps.tsx: words, and on hover a dot-grid plate with a model),
 * then the projects that used the service. Everything comes from the content file; a part with nothing in it is left out.
 */
import Link from "next/link"
import { useRef } from "react"
import { useDotGrid } from "./dot-grid"
import { Card, type FeaturedProject } from "./featured-projects"
import { GradientHeading } from "./page-intro"
import { openPage } from "./project-link"
import { ServiceSteps, type ServiceStep } from "./service-steps"

export type Service = { slug: string; title: string; text: string; statementLabel: string; statement: string; projectTag: string; steps: readonly ServiceStep[] }

export function ServiceDetail({ service, projects }: { service: Service; projects: readonly FeaturedProject[] }) {
  const page = useRef<HTMLDivElement>(null)
  // Publishes the site's dot-grid tiles for the plates and the strip beside "back".
  useDotGrid(page)
  const tag = service.projectTag.trim().toLowerCase()
  const used = tag ? projects.filter(project => project.tag.toLowerCase().includes(tag)) : []

  return (
    <div ref={page} className="service-page">
      <section className="service-body" aria-label={service.title}>
        <header className="service-header">
          <Link className="service-back" href="/services" scroll={false} aria-label="Back to Services" onNavigate={event => {
            event.preventDefault()
            // Back to the screen of Services this page was opened from.
            openPage(`services#${service.slug}`)
          }}>
            <span aria-hidden="true">←</span><span>back</span><span className="service-dots service-back-dots" aria-hidden="true" />
          </Link>
          <div className="service-heading">
            <GradientHeading text={service.title} />
            <p className="service-statement">
              {service.statementLabel && <strong>{service.statementLabel}</strong>}
              <span>{service.statement || service.text}</span>
            </p>
          </div>
        </header>
        {service.steps.length > 0 && <ServiceSteps steps={service.steps} />}
      </section>
      {used.length > 0 && (
        <section className="service-projects" aria-labelledby={`${service.slug}-projects`}>
          <div className="service-projects-head"><h2 id={`${service.slug}-projects`}>{service.title} projects</h2></div>
          <ul>
            {used.map((project, i) => <li key={project.title}><Card project={project} number={i + 1} playsVideo /></li>)}
          </ul>
        </section>
      )}
    </div>
  )
}
