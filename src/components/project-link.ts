/**
 * The way to a project's own page (project-page.tsx), shared by every card that shows a project, and the way back: the
 * page remembers which page it was opened from, so "back" returns there, scrolled to the card that was pressed.
 */
export type Linkable = { slug?: string; href: string }

/** A project with a page of its own goes there; otherwise its own link, if it has one. "" = not clickable. */
export const projectHref = (project: Linkable) => (project.slug ? `/work/${project.slug}` : project.href.trim())

let origin = "work"

/** Opens a page with the site's page transition. `detail` is "page" or "page#card" (see navbar.tsx). */
export const openPage = (detail: string) => { window.dispatchEvent(new CustomEvent("survivors:go", { detail })) }

export function openProject(slug: string) {
  const from = window.location.pathname.slice(1)
  // Opened from another project, "back" still leads to where the first one was opened from.
  if (!from.startsWith("work/")) origin = from || "work"
  openPage(`work/${slug}`)
}

export const leaveProject = (slug: string) => openPage(`${origin}#${slug}`)
