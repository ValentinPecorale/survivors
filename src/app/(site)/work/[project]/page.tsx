import { Suspense } from "react"
import { notFound } from "next/navigation"
import about from "@/content/sections/about.json"

// The persistent navigation renders the matching section card (sections.tsx).
const withPages = () => about.projects.filter(project => "slug" in project && project.slug)
export function generateStaticParams() { return withPages().map(project => ({ project: String(project.slug) })) }

const find = (slug: string) => withPages().find(project => project.slug === slug)

export async function generateMetadata({ params }: { params: Promise<{ project: string }> }) {
  const project = find((await params).project)
  return { title: project ? `${project.title} — Survivors` : "Work — Survivors" }
}

// The address is read inside Suspense, so moving between pages never waits for it.
export default function Project({ params }: { params: Promise<{ project: string }> }) {
  return <Suspense>{params.then(({ project }) => { if (!find(project)) notFound(); return null })}</Suspense>
}
