"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { sections, navItems, sectionFromPath, SectionContent, type SectionId } from "./sections"
import { createCardEngine } from "./card-engine"
import { getCardSettings, loadCardSettings, useCardSettings } from "./card-settings"
import { loadGradientSettings, useGradientSettings } from "./gradient-settings"
import { SoundToggle } from "./sound-toggle"
import { SHORTCUT_KEYS, SOUND_KEY } from "./shortcuts"
import { toggleAudio } from "./hero/sound"
import { setSkyLook, stepSkyView, toggleSkyLook, skyLook, skyLooking, useSkyActive } from "./hero/sky-look"
import { lightTarget } from "./hero/light-target"
import { createLayerReveal } from "./layer-reveal"
import { StaticSectionTextProvider } from "./reveal-text"
import { setDotTransition } from "./hero/dot-layer"

/** Keyboard scrolling: one arrow press moves this many px (holding repeats); PageUp / PageDown move this share of the screen. */
const KEY_STEP = 100
const KEY_PAGE = 0.85
/** A pause this long in scroll input ends a gesture: longer than the gaps inside a wheel spin or a trackpad glide. */
const GESTURE_GAP_MS = 250
/** Scroll a gesture needs before it counts as a step, in px: ignores a resting hand. */
const STEP_MIN_PX = 12
/** How much of the way to the searchlight (0..1) the camera must have covered before scrolling on: about 1.2s. */
const SEARCHLIGHT_REACHED = 0.9

/**
 * Centered nav over the hero. Each link owns one full-screen card (three max)
 * stacked over the others.
 *
 * - Nav link or letter key (W/S/D; A returns home): timed slide, triggered instantly on press. Delay, duration,
 *   ease and unlock time are in the properties panel (Cards tab; default 1.5s quartic ease-in).
 *   Buttons are locked until 100ms before it ends.
 * - Scroll / swipe: one route, one gesture per step. Home → searchlight → About,
 *   which scrolls to its footer. Up from the top of a page goes Home (see the wheel handling below).
 * - Close, Esc or Home clears the whole stack, top card first (70ms stagger).
 *
 * A small rAF engine instead of ScrollTrigger: the page has no document scroll
 * to pin or scrub against, and button tweens must share the same positions.
 */
const atSearchlight = () => skyLooking() && skyLook.section && skyLook.want === 1

/** Between the Work page and a project's page (either way) the transition is the content's reveal alone: no dot grid. */
const revealOnly = (from: string, to: string) => from !== to && from.split("/")[0] === "work" && to.split("/")[0] === "work"

export function Navbar({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const routedPath = useRef(pathname)
  const syncingRoute = useRef(false)
  const [engine] = useState(() => createCardEngine<SectionId>(
    sections.map(s => s.id), () => {}, sectionFromPath(pathname),
  ))
  const [cards, setCards] = useState(() => engine.snapshot())
  const { projectionDotDuration, projectionDotSteps, projectionHold, textRevealUnit, textRevealOrder, textRevealDuration, textRevealLead, textRevealSteps, textRevealSkew, textRevealSeed } = useGradientSettings()
  const [projecting, setProjecting] = useState(false)
  /** The running transition leaves the dot grid out (revealOnly). */
  const [plain, setPlain] = useState(false)
  // Arriving: the dot grid leaves first, and the page content joins shortly before it is gone. Counted from the page's
  // arrival: the hold, then the dots' time, less the lead.
  // Without the dots there is nothing to wait for.
  const contentDelay = plain ? 0 : Math.max(0, projectionHold + projectionDotDuration - textRevealLead)

  useLayoutEffect(() => {
    return engine.subscribe(next => {
      setCards(next)
      const front = next.filter(c => !c.closing).at(-1)
      const destination = front ? `/${front.id}` : "/"
      if (!syncingRoute.current && destination !== routedPath.current) {
        routedPath.current = destination
        router.push(destination, { scroll: false })
      }
    })
  }, [router, engine])

  useLayoutEffect(() => {
    if (pathname === routedPath.current) return
    routedPath.current = pathname
    syncingRoute.current = true
    engine.navigate(sectionFromPath(pathname))
    syncingRoute.current = false
  }, [pathname, engine])
  useEffect(() => () => engine.destroy(), [engine])

  // Footer links may still request an anchor within an open card.
  const goRaf = useRef(0)
  const projectionRaf = useRef(0)
  const homeRaf = useRef(0)
  /** True while the way home is playing. */
  const leaving = useRef(false)
  const projectionTimer = useRef(0)
  const [projectionDirection, setProjectionDirection] = useState<"in" | "out">("in")
  // The one dot grid (hero/dot-layer.ts) is layer 1. It runs its reveal on the same commit that starts the page content.
  const cardUp = cards.length > 0
  useLayoutEffect(() => {
    setDotTransition(projecting && !plain ? { direction: projectionDirection, hold: projectionHold, duration: projectionDotDuration, steps: projectionDotSteps } : null, cardUp)
  }, [projecting, plain, projectionDirection, projectionHold, projectionDotDuration, projectionDotSteps, cardUp])
  const cancelProjection = useCallback(() => {
    cancelAnimationFrame(projectionRaf.current)
    cancelAnimationFrame(homeRaf.current)
    leaving.current = false
    window.clearTimeout(projectionTimer.current)
    skyLook.section = false
    setProjecting(false)
    setPlain(false)
    setProjectionDirection("in")
  }, [])
  const [anchor, setAnchor] = useState<string | undefined>()
  const go = useCallback((card: SectionId, selector?: string) => {
    cancelAnimationFrame(goRaf.current)
    setSkyLook(false)
    const frontEl = () => Array.from(document.querySelectorAll<HTMLElement>(".site-card:not([data-closing])")).pop()
    const offsetOf = (el: HTMLElement, target: HTMLElement) => target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
    const inFront = engine.snapshot().filter(c => !c.closing).at(-1)?.id === card
    if (inFront) {
      const el = frontEl(), target = selector ? el?.querySelector<HTMLElement>(selector) : null
      if (!el || !target || !engine.frontSettled()) return
      // Glide there: ease-in-out, 0.9s plus 80ms per screen travelled (cap 2.2s). Any other scroll input (wheel, drag) cancels it.
      const from = el.scrollTop, to = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, offsetOf(el, target)))
      const dur = Math.min(2200, 900 + Math.abs(to - from) / window.innerHeight * 80)
      const start = performance.now()
      let written = from
      const step = (now: number) => {
        if (Math.abs(el.scrollTop - written) > 2) return
        const u = Math.min(1, (now - start) / dur)
        el.scrollTop = from + (to - from) * (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2)
        written = el.scrollTop
        if (u < 1) goRaf.current = requestAnimationFrame(step)
      }
      goRaf.current = requestAnimationFrame(step)
      return
    }
    engine.open(card)
    if (!selector) return
    // The card is still sliding in: park its scroll position behind the slide, so it arrives already in place.
    const deadline = performance.now() + 8000
    const locate = () => {
      const el = frontEl(), target = el?.querySelector<HTMLElement>(selector)
      if (el && target && !el.hasAttribute("inert")) el.scrollTop = offsetOf(el, target)
      if (!(target && engine.frontSettled()) && performance.now() < deadline) goRaf.current = requestAnimationFrame(locate)
    }
    goRaf.current = requestAnimationFrame(locate)
  }, [engine])
  const projectSection = useCallback((card: SectionId, selector?: string) => {
    // From the searchlight stop the camera carries straight on. From anywhere else in the sky it goes back to the start first.
    const returning = skyLooking() && !atSearchlight()
    const currentCard = engine.snapshot().filter(item => !item.closing).at(-1)
    if (currentCard?.id === card && !selector) return
    cancelProjection()
    cancelAnimationFrame(goRaf.current)
    // Puts the arriving page at `selector` (less its scroll margin), behind the transition.
    const arrive = () => {
      engine.project(card)
      if (!selector) return
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(".site-card:not([data-closing])")
        const target = el?.querySelector<HTMLElement>(selector)
        if (el && target) el.scrollTop = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - (parseFloat(getComputedStyle(target).scrollMarginTop) || 0)
      })
    }
    if (currentCard) {
      skyLook.section = returning
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      if (reduce) { arrive(); return }
      const noDots = revealOnly(currentCard.id, card)
      setPlain(noDots)
      setProjectionDirection("out")
      setProjecting(true)
      // How long the page takes to leave: the content's reveal, and with the dots, theirs too.
      const leaveMs = noDots ? textRevealDuration * 1000 : Math.max(textRevealDuration, projectionDotDuration) * 1000 + 200
      const start = performance.now()
      const switchPage = (now: number) => {
        if (now - start < leaveMs) { projectionRaf.current = requestAnimationFrame(switchPage); return }
        arrive()
        setProjectionDirection("in")
      }
      projectionRaf.current = requestAnimationFrame(switchPage)
      return
    }
    engine.closeAll()
    skyLook.section = true
    if (returning) setSkyLook(false)
    else setSkyLook(true)
    const start = performance.now()
    let started = !returning
    const waitForSky = () => {
      const elapsed = performance.now() - start
      if (!started && elapsed >= 1500) { started = true; setSkyLook(true) }
      if (started && ((lightTarget.look >= 0.999 && skyLook.want === 2) || elapsed > 12000)) {
        setProjecting(true)
        engine.project(card)
        requestAnimationFrame(() => {
          const el = document.querySelector<HTMLElement>(".site-card:not([data-closing])")
          const target = selector ? el?.querySelector<HTMLElement>(selector) : null
          if (el && target) el.scrollTop = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
        })
        return
      }
      projectionRaf.current = requestAnimationFrame(waitForSky)
    }
    projectionRaf.current = requestAnimationFrame(waitForSky)
  }, [cancelProjection, engine, textRevealDuration, projectionDotDuration])
  const returnHome = useCallback(() => {
    const fromSection = skyLook.section
    cancelProjection()
    // Keep the sky in section mode while the card closes and camera retraces;
    // otherwise the settled sky is mistaken for Contact and shows its form.
    if (fromSection) skyLook.section = true
    cancelAnimationFrame(goRaf.current)
    const hasSection = engine.snapshot().some(card => !card.closing)
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (hasSection && !reduce) { setProjectionDirection("out"); setProjecting(true) }
    else engine.closeAll()
    leaving.current = true
    const done = () => { leaving.current = false }
    const start = performance.now()
    let stage: "reveal" | "closing" | "device" = hasSection && !reduce ? "reveal" : "closing"
    let deviceAt = 0
    const retrace = (now: number) => {
      if (stage === "reveal") {
        if (now - start < Math.max(textRevealDuration, projectionDotDuration) * 1000 + 200) { homeRaf.current = requestAnimationFrame(retrace); return }
        engine.clear()
        setProjecting(false)
        setProjectionDirection("in")
        stage = "closing"
      }
      if (stage === "closing") {
        if (engine.snapshot().length && now - start < 5000) { homeRaf.current = requestAnimationFrame(retrace); return }
        if (!skyLooking()) { skyLook.section = false; setSkyLook(false); done(); return }
        if (!lightTarget.active) { skyLook.section = false; setSkyLook(false); done(); return }
        if (skyLook.want === 2) { stepSkyView(-1); stage = "device" }
        else { skyLook.section = false; if (skyLook.want === 1) stepSkyView(-1); else setSkyLook(false); done(); return }
      }
      if (lightTarget.look <= 0.001) {
        if (!deviceAt) deviceAt = now
        if (now - deviceAt >= 300) { stepSkyView(-1); skyLook.section = false; done(); return }
      }
      if (now - start > 15000) { skyLook.section = false; setSkyLook(false); done(); return }
      homeRaf.current = requestAnimationFrame(retrace)
    }
    homeRaf.current = requestAnimationFrame(retrace)
  }, [cancelProjection, engine, textRevealDuration, projectionDotDuration])
  useEffect(() => {
    window.addEventListener("survivors:home", returnHome)
    return () => { window.removeEventListener("survivors:home", returnHome); cancelAnimationFrame(homeRaf.current) }
  }, [returnHome])
  useEffect(() => {
    if (!projecting || projectionDirection === "out") return
    projectionTimer.current = window.setTimeout(() => setProjecting(false), Math.max(plain ? 0 : projectionHold + projectionDotDuration, contentDelay + textRevealDuration) * 1000)
    return () => window.clearTimeout(projectionTimer.current)
  }, [projecting, plain, projectionDirection, projectionHold, contentDelay, textRevealDuration, projectionDotDuration, projectionDotSteps])
  useEffect(() => {
    let raf = 0
    const preview = () => {
      if (!engine.snapshot().some(card => !card.closing)) return
      setProjecting(false)
      setPlain(false)
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => setProjecting(true))
    }
    window.addEventListener("survivors:preview-section-reveal", preview)
    return () => { cancelAnimationFrame(raf); window.removeEventListener("survivors:preview-section-reveal", preview) }
  }, [engine])
  useEffect(() => () => { cancelAnimationFrame(projectionRaf.current); window.clearTimeout(projectionTimer.current); skyLook.section = false }, [])
  useEffect(() => () => cancelAnimationFrame(goRaf.current), [])
  useEffect(() => {
    const here = (event: Event) => {
      // "page" or "page#card": the second arrives scrolled to the card marked data-return="card".
      const [path, card] = (event as CustomEvent<string>).detail.split("#")
      const destination = sectionFromPath(`/${path}`)
      if (destination) projectSection(destination, card ? `[data-return="${CSS.escape(card)}"]` : undefined)
    }
    window.addEventListener("survivors:go", here)
    return () => window.removeEventListener("survivors:go", here)
  }, [projectSection])
  useEffect(() => {
    const show = () => go("about", "#clients")
    window.addEventListener("survivors:show-clients", show)
    return () => window.removeEventListener("survivors:show-clients", show)
  }, [go])

  // Layer 2 (layer-reveal.ts): one controller per page. It runs the transition and then the reveal on scroll.
  const frontKey = cards.filter(c => !c.closing).at(-1)?.key
  const layer = useRef<{ key: typeof frontKey; reveal: ReturnType<typeof createLayerReveal>; entered: boolean } | null>(null)
  useLayoutEffect(() => {
    const front = Array.from(document.querySelectorAll<HTMLElement>(".site-card:not([data-closing])")).pop()
    if (!front || frontKey === undefined) return
    const current = { key: frontKey, reveal: createLayerReveal(front), entered: false }
    layer.current = current
    return () => { current.reveal.destroy(); layer.current = null }
  }, [frontKey])
  const revealLook = useMemo(() => ({ unit: textRevealUnit, order: textRevealOrder, duration: textRevealDuration, steps: textRevealSteps, skew: textRevealSkew, seed: textRevealSeed }), [textRevealUnit, textRevealOrder, textRevealDuration, textRevealSteps, textRevealSkew, textRevealSeed])
  const latestLook = useRef(revealLook)
  useLayoutEffect(() => { latestLook.current = revealLook }, [revealLook])
  useLayoutEffect(() => {
    const current = layer.current
    if (!current) return
    if (projecting && projectionDirection === "out") { current.reveal.leave(latestLook.current); return }
    // Arriving by transition waits for its turn after the dots. A page opened directly starts at once.
    // The end of a transition changes nothing: the same controller carries on with the scroll.
    if (!projecting && current.entered) return
    current.entered = true
    current.reveal.enter(latestLook.current, projecting ? contentDelay : 0)
  }, [projecting, projectionDirection, contentDelay, frontKey])

  // Which anchor the front card is showing: the last marker that has reached its top edge. Lights the matching nav button.
  useEffect(() => {
    let raf = 0
    const measure = () => {
      raf = 0
      const el = Array.from(document.querySelectorAll<HTMLElement>(".site-card:not([data-closing])")).pop()
      if (!el) { setAnchor(undefined); return }
      const edge = el.getBoundingClientRect().top + 4
      const hit = Array.from(el.querySelectorAll<HTMLElement>("[data-anchor]")).filter(m => m.getBoundingClientRect().top <= edge).at(-1)
      setAnchor(hit?.dataset.anchor)
    }
    const queue = () => { if (!raf) raf = requestAnimationFrame(measure) }
    window.addEventListener("scroll", queue, true)
    queue()
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", queue, true) }
  }, [cards])

  // Contact: clear the cards, then tilt the hero camera up to the sky. Pressing it again (or Home / Esc / any section) looks back down.
  const contact = useCallback(() => {
    const fromSection = skyLook.section
    cancelProjection()
    if (fromSection) { engine.closeAll(); setSkyLook(true); return }
    if (skyLooking()) { setSkyLook(false); return }
    engine.closeAll()
    toggleSkyLook()
  }, [engine, cancelProjection])

  const { openMs, openDelayMs } = useCardSettings()
  useEffect(() => { loadCardSettings(); loadGradientSettings() }, [])
  const locked = cards.some(c => c.entering)
  // Safety net: if the browser never reports animation frames (hidden tab), unlock after the slide should have finished.
  useEffect(() => {
    if (!locked) return
    const timer = window.setTimeout(() => engine.finishTweens(), openDelayMs + openMs + 600)
    return () => window.clearTimeout(timer)
  }, [locked, openMs, openDelayMs, engine])

  const live = cards.filter(c => !c.closing)
  const top = live[live.length - 1]
  const hasCards = live.length > 0
  const skyActive = useSkyActive() // scroll up, Contact or Space: the sky view is up, so Contact is where you are (not Home)


  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") returnHome() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [returnHome])

  // Pressing a section's letter opens its card instantly, same slide as the nav button. No hold.
  useEffect(() => {
    // Sliders, switches and colour pickers do not swallow letters, so shortcuts keep working after tuning a control.
    const editable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target.tagName) || (target instanceof HTMLInputElement && !/^(range|checkbox|radio|color|button)$/.test(target.type)))
    const down = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || editable(event.target)) return
      if (event.key.toLowerCase() === SOUND_KEY) { toggleAudio(); return }
      if (event.key.toLowerCase() === SHORTCUT_KEYS[0]) { returnHome(); return }
      if (event.key === " " && !(event.target instanceof HTMLElement && event.target.closest("button, a"))) { event.preventDefault(); contact(); return }
      const item = navItems.find(n => n.key === event.key.toLowerCase())
      if (item) projectSection(item.card, item.anchor && `[data-anchor="${item.anchor}"]`)
    }
    window.addEventListener("keydown", down)
    return () => window.removeEventListener("keydown", down)
  }, [engine, projectSection, contact, returnHome])

  useEffect(() => {
    const touch = { y: null as number | null }
    // Route input explicitly: wheel momentum can remain targeted at the outgoing
    // card, so native scrolling alone cannot reliably reach the newly active card.
    // Smooth scroll: wheel notches move a target, the card's scrollTop eases toward it
    // (exponential follow, time constant = scrollSmoothMs). Position is kept as a float
    // because scrollTop rounds, which would stall small steps.
    const glider = { el: null as HTMLElement | null, pos: 0, target: 0, written: 0, raf: 0, last: 0 }
    const stopGlide = () => { cancelAnimationFrame(glider.raf); glider.raf = 0 }
    const glide = (front: HTMLElement, pixels: number, max: number) => {
      const { scrollSmoothMs, scrollSpeed } = getCardSettings()
      const distance = pixels * scrollSpeed
      if (scrollSmoothMs <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        stopGlide(); glider.el = null
        front.scrollTop = Math.max(0, Math.min(max, front.scrollTop + distance))
        return
      }
      // Resync when something else moved the card (anchor jump, scrollbar, new front card).
      if (glider.el !== front || Math.abs(front.scrollTop - glider.written) > 1.5) { glider.el = front; glider.pos = front.scrollTop; glider.target = glider.pos; glider.written = front.scrollTop }
      glider.target = Math.max(0, Math.min(max, glider.target + distance))
      if (glider.raf) return
      glider.last = performance.now()
      const step = (now: number) => {
        const el = glider.el
        if (!el || !el.isConnected || Math.abs(el.scrollTop - glider.written) > 1.5) { glider.raf = 0; return }
        const dt = Math.min(now - glider.last, 50); glider.last = now
        const tau = Math.max(1, getCardSettings().scrollSmoothMs)
        glider.pos += (glider.target - glider.pos) * (1 - Math.exp(-dt / tau))
        const done = Math.abs(glider.target - glider.pos) < 0.5
        if (done) glider.pos = glider.target
        el.scrollTop = glider.pos
        glider.written = el.scrollTop
        glider.raf = done ? 0 : requestAnimationFrame(step)
      }
      glider.raf = requestAnimationFrame(step)
    }
    const scrollContent = (pixels: number, apply = true) => {
      if (!engine.frontSettled()) return false
      const front = Array.from(document.querySelectorAll<HTMLElement>(".site-card:not([data-closing])")).pop()
      if (!front) return false
      const max = front.scrollHeight - front.clientHeight
      // While gliding, judge room from where the content is heading, not where it is now.
      const at = glider.el === front && glider.raf ? glider.target : front.scrollTop
      const room = pixels > 0 ? at < max - 1 : at > 1
      if (!room) return false
      if (apply) glide(front, pixels, max)
      return true
    }
    const ignored = (target: EventTarget | null) => target instanceof Element && !!target.closest(".properties-panel, .properties-launcher, input, select, textarea")
    // The route: Home, the searchlight, About. Down goes forward, up comes home.
    //   Home        down: the camera goes to the searchlight and stays there
    //   Searchlight down: on to About · up: Home
    //   A page      scrolls to its footer and stops there · up, from the top: Home
    //   Contact     (button or Space only) up: Home
    // One gesture is one step. A gesture lasts until the input pauses for GESTURE_GAP_MS or turns around, so a trackpad
    // swipe and its momentum can never take two steps, and the swipe that brings a page to its top cannot also leave it.
    // `stepped`: this gesture moved along the route, so its momentum must not also scroll the page that arrives.
    const gesture = { last: 0, dir: 0, spent: false, stepped: false, distance: 0 }
    const read = (pixels: number, now: number) => {
      const dir = Math.sign(pixels)
      if (now - gesture.last > GESTURE_GAP_MS || dir !== gesture.dir) { gesture.spent = false; gesture.stepped = false; gesture.distance = 0; gesture.dir = dir }
      gesture.last = now
      gesture.distance += Math.abs(pixels)
    }
    const step = (pixels: number) => {
      if (gesture.spent || leaving.current || gesture.distance < STEP_MIN_PX) return
      const down = pixels > 0
      const take = (run: () => void) => { gesture.spent = true; gesture.stepped = true; run() }
      if (engine.snapshot().some(card => !card.closing)) { if (!down) take(returnHome); return }
      // The searchlight is a stop: a swipe made while the camera is still on its way there is used up, not saved.
      if (atSearchlight()) { take(!down ? returnHome : skyLook.progress >= SEARCHLIGHT_REACHED ? () => projectSection("about") : () => {}); return }
      // On the way to a page, or on Contact: only the way home is open.
      if (skyLooking() && skyLook.want > 0) { if (!down) take(returnHome); return }
      if (down) take(() => { skyLook.section = true; stepSkyView(1); skyLook.stop = true })
    }
    // A page cannot be scrolled while it is being revealed or taken away: from the moment it appears until both layers
    // have finished. A swipe that starts in that time is dropped whole, so its momentum cannot move the page afterwards.
    const revealing = () => !!document.querySelector(".site-card:not([data-closing]):is([data-projection], [data-revealing])")
    const swallow = () => { gesture.spent = true; gesture.stepped = true }
    /** Every source of scrolling comes through here. `scrolled` = the open page used it. */
    const route = (pixels: number, time: number) => {
      read(pixels, time)
      if (gesture.stepped) return
      if (revealing()) { swallow(); return }
      if ((engine.frontReached() && !engine.frontSettled()) || scrollContent(pixels)) { gesture.spent = true; return }
      step(pixels)
    }
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || ignored(event.target) || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return
      // Normalize line/page wheel modes to pixels.
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1)
      event.preventDefault()
      if (pixels) route(pixels, event.timeStamp)
    }
    // Keyboard: Arrow Up / Down and Page Up / Down scroll exactly like the mouse wheel (same routing, same smoothing and speed).
    // Controls that use the arrows themselves (sliders, selects, text fields) keep them; Space stays the Contact shortcut.
    const typing = (target: EventTarget | null) => target instanceof Element && !!target.closest("input, select, textarea, [contenteditable=''], [contenteditable='true'], [role='slider']")
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || typing(event.target)) return
      const pixels = event.key === "ArrowDown" ? KEY_STEP : event.key === "ArrowUp" ? -KEY_STEP : event.key === "PageDown" ? window.innerHeight * KEY_PAGE : event.key === "PageUp" ? -window.innerHeight * KEY_PAGE : 0
      if (!pixels) return
      event.preventDefault()
      // Each press is its own gesture; a held key stays one.
      if (!event.repeat) gesture.last = 0
      route(pixels, event.timeStamp)
      if (event.repeat) gesture.spent = true
    }
    const onTouchStart = (event: TouchEvent) => { touch.y = ignored(event.target) ? null : event.touches[0].clientY; gesture.last = 0 }
    const onTouchMove = (event: TouchEvent) => {
      if (touch.y === null) return
      const y = event.touches[0].clientY
      const delta = touch.y - y // finger moving up = scrolling down
      touch.y = y
      if (event.touches.length !== 1 || !delta) return
      // A finger resting mid-swipe is still the same swipe.
      if (gesture.last) gesture.last = event.timeStamp
      read(delta, event.timeStamp)
      if (gesture.stepped) { event.preventDefault(); return }
      if (revealing()) { swallow(); event.preventDefault(); return }
      if (engine.frontReached() && !engine.frontSettled()) { gesture.spent = true; event.preventDefault(); return }
      // The page scrolls natively under a finger.
      if (scrollContent(delta, false)) { gesture.spent = true; return }
      event.preventDefault()
      step(delta)
    }
    window.addEventListener("wheel", onWheel, { passive: false })
    window.addEventListener("keydown", onKey)
    window.addEventListener("touchstart", onTouchStart, { passive: true })
    window.addEventListener("touchmove", onTouchMove, { passive: false })
    return () => {
      window.removeEventListener("wheel", onWheel)
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("touchstart", onTouchStart)
      window.removeEventListener("touchmove", onTouchMove)
    }
  }, [engine, projectSection, returnHome])

  return (
    <>
      <header className="site-nav">
        <nav aria-label="Primary">
          <ul>
            <li>
              <Link href="/" scroll={false} aria-current={!hasCards && !skyActive ? "page" : undefined} aria-keyshortcuts={SHORTCUT_KEYS[0].toUpperCase()} onNavigate={event => { event.preventDefault(); returnHome() }}><span>Home</span><kbd aria-hidden="true">[{SHORTCUT_KEYS[0].toUpperCase()}]</kbd></Link>
            </li>
            {navItems.map(s => (
              <li key={s.id}>
                <Link href={`/${s.card}${s.anchor ? `#${s.anchor}` : ""}`} scroll={false} aria-current={top?.id.split("/")[0] === s.card && (!s.anchor || anchor === s.anchor) ? "page" : undefined} aria-keyshortcuts={s.key.toUpperCase()} aria-disabled={locked || undefined} onNavigate={event => { event.preventDefault(); if (!locked) projectSection(s.card, s.anchor && `[data-anchor="${s.anchor}"]`) }}><span>{s.label}</span><kbd aria-hidden="true">[{s.key.toUpperCase()}]</kbd></Link>
              </li>
            ))}
            <li>
              <button type="button" aria-keyshortcuts="Space" aria-current={skyActive && !hasCards && !skyLook.section ? "page" : undefined} onClick={contact}><span>Contact</span><kbd aria-hidden="true">[SPACE]</kbd></button>
            </li>
            <li><SoundToggle /></li>
          </ul>
        </nav>
      </header>
      {/* Keep the route outlet rendered even when Home has no card. The page
          can return null, but Next still needs to visit its segment boundary. */}
      {/* The section pages render null (their content lives in the cards below), so this costs nothing. */}
      <div hidden>{children}</div>
      {projecting && <>
        <div className="projection-backdrop" aria-hidden="true" />
      </>}
      {cards.map((card, index) => {
        const section = sections.find(s => s.id === card.id) ?? sections[0]
        return (
          <aside
            key={card.key}
            ref={el => engine.register(card.key, el)}
            className="site-card"
            data-projection={projecting || undefined}
            data-closing={card.closing ? "true" : undefined}
            inert={card !== top}
            aria-label={section.title}
            style={{ zIndex: (projecting ? 17 : 15) + index, transform: "none" }}
          >
            <div className="site-card-inner">
              <StaticSectionTextProvider><SectionContent id={card.id} /></StaticSectionTextProvider>

            </div>
          </aside>
        )
      })}
    </>
  )
}
