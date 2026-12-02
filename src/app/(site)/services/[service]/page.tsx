import { Suspense } from "react"
import { notFound } from "next/navigation"
import about from "@/content/sections/about.json"

// The persistent navigation renders the matching section card (sections.tsx).
export function generateStaticParams() { return about.services.map(service => ({ service: service.slug })) }

const find = (slug: string) => about.services.find(service => service.slug === slug)

export async function generateMetadata({ params }: { params: Promise<{ service: string }> }) {
  const service = find((await params).service)
  return { title: service ? `${service.title} — Survivors` : "Services — Survivors" }
}

// The address is read inside Suspense, so moving between pages never waits for it.
export default function Service({ params }: { params: Promise<{ service: string }> }) {
  return <Suspense>{params.then(({ service }) => { if (!find(service)) notFound(); return null })}</Suspense>
}
