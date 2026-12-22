import { Suspense } from "react"
import { notFound } from "next/navigation"
import about from "@/content/sections/about.json"
import { ProjectDetail } from "@/components/project-detail"

const withPages = () => about.projects.filter(project => "slug" in project && project.slug)
const find = (slug: string) => withPages().find(project => project.slug === slug)

export function generateStaticParams() { return withPages().map(project => ({ project: String(project.slug) })) }

export async function generateMetadata({ params }: { params: Promise<{ project: string }> }) {
  const project = find((await params).project)
  return { title: project ? `${project.title} — Survivors` : "Work — Survivors" }
}

// The address is read inside Suspense (Cache Components), so a navigation into a project never blocks on it.
async function Project({ params }: { params: Promise<{ project: string }> }) {
  const project = find((await params).project)
  if (!project) notFound()
  return <ProjectDetail slug={String(project.slug)} />
}

export default function ProjectPage({ params }: { params: Promise<{ project: string }> }) {
  return <Suspense><Project params={params} /></Suspense>
}
