import { PageIntro } from "./page-intro"
import { AboutTraits } from "./about-traits"
import { ServicesGrid } from "./services-grid"
import { ServiceDetail } from "./service-detail"
import { ProjectPage } from "./project-page"
import { FeaturedProjectsPreview } from "./featured-projects"
import { WorkShowcase } from "./work-showcase"
import { SiteFooter } from "./site-footer"
import { SHORTCUT_KEYS } from "./shortcuts"
import about from "@/content/sections/about.json"

/** Each destination has its own card and route. */
export const sections: readonly { id: SectionId; title: string }[] = [
  { id: "about", title: "The studio" },
  { id: "services", title: "Services" },
  { id: "work", title: "Work" },
  // One page per service, at /services/<slug>.
  ...about.services.map(service => ({ id: `services/${service.slug}` as const, title: service.title })),
  // And one per project that has a slug, at /work/<slug>.
  ...about.projects.flatMap(project => ("slug" in project && project.slug ? [{ id: `work/${project.slug}` as const, title: project.title }] : [])),
]

export type SectionId = "about" | "services" | "work" | `services/${string}` | `work/${string}`
export const sectionFromPath = (path: string) => sections.find(s => `/${s.id}` === path)?.id

/** Navbar buttons open their own section, rather than anchors in a shared card. */
export const navItems = [
  { id: "about", label: "About", key: SHORTCUT_KEYS[1], card: "about", anchor: undefined },
  { id: "services", label: "Services", key: SHORTCUT_KEYS[2], card: "services", anchor: undefined },
  { id: "work", label: "Work", key: SHORTCUT_KEYS[3], card: "work", anchor: undefined },
] as const satisfies readonly { id: string; label: string; key: string; card: SectionId; anchor?: string }[]

/** The Work page's filters, in the design's order. Each matches the projects whose services contain its service's tag. */
const WORK_FILTERS = ([["branding", "branding"], ["ai-photo-studio", "ai photo studio"], ["websites-automations", "websites"], ["interior-design", "interior design"]] as const)
  .flatMap(([slug, label]) => { const service = about.services.find(item => item.slug === slug); return service ? [{ label, tag: service.projectTag }] : [] })

/** Shared by the route pages and the cards retained during an outgoing slide. */
export function SectionContent({ id }: { id: SectionId }) {
  const service = about.services.find(item => id === `services/${item.slug}`)
  const project = about.projects.find(item => "slug" in item && item.slug && id === `work/${item.slug}`)
  return <>
    {project && <ProjectPage project={project} />}
    {service && <ServiceDetail service={service} projects={about.projects} />}
    {/* Every page opens on the same screen: its H1 on the interactive gradient (page-intro.tsx). */}
    {id === "about" && <PageIntro label="About introduction" text={about.whoText} />}
    {id === "work" && <PageIntro label="Work introduction" text={about.workText} />}
    {id === "services" && <>
      <PageIntro label="Services introduction" text={about.text} />
      <ServicesGrid services={about.services} />
    </>}
    {id === "about" && <><AboutTraits traits={about.traits} finalVideo={about.finalVideo} /><section className="about-featured" aria-label={about.projectsTitle}><FeaturedProjectsPreview projects={about.projects} title={about.projectsTitle} /></section></>}
    {id === "work" && <WorkShowcase projects={about.projects} title={about.projectsTitle} filters={WORK_FILTERS} />}
    <SiteFooter />
  </>
}
