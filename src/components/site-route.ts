/**
 * The site is one page (the homepage) plus project pages (/work/[project]). The homepage stays mounted while a project
 * page is open (site-shell.tsx hides it), so anything that acts on the homepage — a section shortcut, Contact, the
 * footer's links — goes through `whenHome`: it runs at once on the homepage, or returns there first and runs once the
 * homepage is showing again.
 */
import { playExit } from "./page-exit"

type Push = (href: string) => void

let push: Push | null = null
let pending: (() => void) | null = null

/** site-shell.tsx registers the router's push. */
export function registerRouter(next: Push | null) { push = next }

export const onHome = () => typeof window !== "undefined" && window.location.pathname === "/"

export function whenHome(action: () => void) {
  if (onHome() || !push) { action(); return }
  pending = action
  // The project page unreveals first (page-exit.ts), then the homepage returns.
  const go = push
  playExit(document.querySelector<HTMLElement>(".project-detail"), () => go("/"))
}

/** Opens a project page from the homepage: the homepage unreveals what is on screen, then the route changes. */
export function openPage(href: string) {
  if (!push) { window.location.assign(href); return }
  const go = push
  playExit(document.querySelector<HTMLElement>("main:not([hidden])"), () => go(href))
}

/** site-shell.tsx calls this once the homepage is visible again. */
export function runPendingHomeAction() {
  const action = pending
  pending = null
  action?.()
}
