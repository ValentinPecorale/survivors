"use client"

import { useEffect, type ReactNode } from "react"
import { usePathname, useRouter } from "next/navigation"
import { registerRouter, runPendingHomeAction } from "./site-route"
import { cleanupExit } from "./page-exit"

/**
 * The homepage (hero + feed) lives in the persistent layout and stays mounted on project pages, only hidden: its WebGPU
 * hero keeps its state, and coming back is instant. A project page (the route's children) shows in its place.
 */
export function SiteShell({ home, children }: { home: ReactNode; children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const isHome = pathname === "/"
  useEffect(() => { registerRouter(href => router.push(href, { scroll: false })); return () => registerRouter(null) }, [router])
  // The page that unrevealed on the way out (page-exit.ts) is put back once the new one is showing.
  useEffect(() => { cleanupExit() }, [pathname])
  // Back on the homepage: run whatever sent us here (a section, Contact) once the feed has laid out again.
  useEffect(() => {
    if (!isHome) { window.scrollTo(0, 0); return }
    const frame = requestAnimationFrame(() => requestAnimationFrame(runPendingHomeAction))
    return () => cancelAnimationFrame(frame)
  }, [isHome])
  return <>
    <main hidden={!isHome} inert={!isHome}>{home}</main>
    {/* Always rendered: on the homepage the page segment is empty (page.tsx returns null). */}
    {children}
  </>
}
