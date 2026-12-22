"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { SoundToggle } from "./sound-toggle"
import { contactHoverVoice, toggleAudio, unlockAudio } from "./hero/sound"
import { setSkyLook, skyLook, stepSkyRoute, toggleSkyLook, useSkyActive } from "./hero/sky-look"
import { loadCardSettings, scrollCamera } from "./card-settings"
import { getGradientSettings, loadGradientSettings, useGradientSettings } from "./gradient-settings"
import { scrollToFeedSection } from "./home-feed"
import { onHome, whenHome } from "./site-route"

// About, Services and Work are homepage sections. Contact, and scrolling up from the top of the page, drive the searchlight.
/** A gesture ends after this pause (or when it turns around); one gesture is one step, so a swipe and its momentum take one. */
const GESTURE_GAP_MS = 220
/** How far a gesture must travel before it counts as a step. */
const STEP_MIN_PX = 30
const SECTIONS = { w: "about", s: "services", d: "work" } as const
// On a project page each of these returns to the homepage first (site-route.ts), then acts there.
const goTo = (id: string) => whenHome(() => { setSkyLook(false); scrollToFeedSection(id) })
const goHome = () => whenHome(() => { setSkyLook(false); window.dispatchEvent(new Event("survivors:camera-home")) })
const openContact = () => whenHome(() => { window.dispatchEvent(new Event("survivors:camera-home")); toggleSkyLook() })

/**
 * Contact (Figma 747:1562 at rest, 758:1342 hovered). At rest: the word and its key, [␣] (Space; C works too). Hovered (or keyboard-
 * focused): a white 108 × 19 alarm, skull ! skull ! skull ! skull, laid over the button so nothing beside it moves. The
 * skulls play the 3 s tilt loop (white skull on black) and the "!" tilt on the same rhythm (contact-alert-tilt in
 * globals.css), so all seven keep tilting for as long as it is hovered. Touch screens and reduced motion keep it still.
 */
const ALERT = ["skull", "!", "skull", "!", "skull", "!", "skull"] as const

function ContactButton({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  const open = useRef(active)
  // The hover sound's level (Site tab → Contact hover sound): a change is heard at once while the pointer is on the button.
  const { contactHoverVolume } = useGradientSettings()
  useEffect(() => { contactHoverVoice.setVolume(contactHoverVolume) }, [contactHoverVolume])
  // While Contact is open the alarm stays up (the button's "you are here"), hovered or not.
  useEffect(() => {
    open.current = active
    const el = button.current
    if (!el) return
    if (active) el.dispatchEvent(new CustomEvent("contact-alert", { detail: true }))
    else if (!el.matches(":hover, :focus-visible")) el.dispatchEvent(new CustomEvent("contact-alert", { detail: false }))
  }, [active])
  useEffect(() => {
    const el = button.current
    if (!el) return
    const clips = Array.from(el.querySelectorAll<HTMLVideoElement>(".site-nav-alert video"))
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const on = (event: Event) => {
      if ((event as PointerEvent).pointerType === "touch") return
      el.dataset.alert = ""
      if (reduced.matches) return
      clips.forEach(clip => { clip.currentTime = 0; void clip.play().catch(() => {}) })
    }
    // The sound follows the pointer only (not keyboard focus, not the open state): it loops while hovered.
    const hum = () => { unlockAudio(); contactHoverVoice.start(getGradientSettings().contactHoverVolume, 0.05) }
    const hush = () => contactHoverVoice.stop(0.15)
    const enter = (event: Event) => { if ((event as PointerEvent).pointerType !== "touch") hum() }
    contactHoverVoice.preload()
    const off = () => { if (open.current) return; delete el.dataset.alert; clips.forEach(clip => { clip.pause(); clip.currentTime = 0 }) }
    const set = (event: Event) => { if ((event as CustomEvent<boolean>).detail) { if (el.dataset.alert === undefined) on(event) } else off() }
    el.addEventListener("pointerenter", on); el.addEventListener("pointerleave", off)
    el.addEventListener("pointerenter", enter); el.addEventListener("pointerleave", hush)
    el.addEventListener("focus", on); el.addEventListener("blur", off)
    el.addEventListener("contact-alert", set)
    if (open.current) on(new Event("init"))
    return () => {
      el.removeEventListener("pointerenter", on); el.removeEventListener("pointerleave", off)
      el.removeEventListener("pointerenter", enter); el.removeEventListener("pointerleave", hush); hush()
      el.removeEventListener("focus", on); el.removeEventListener("blur", off)
      el.removeEventListener("contact-alert", set)
    }
  }, [])
  return <button ref={button} type="button" className="site-nav-contact" aria-pressed={active} aria-keyshortcuts="Space C" onClick={onOpen}>
    <span className="site-nav-contact-rest"><span>Contact</span><kbd aria-hidden="true">[␣]</kbd></span>
    <span className="site-nav-alert" aria-hidden="true">
      {ALERT.map((part, i) => part === "skull"
        ? <span key={i} className="site-nav-alert-skull"><video src="/brand/skull-loop.webm" muted loop playsInline preload="auto" /></span>
        : <span key={i} className="site-nav-alert-bang">!</span>)}
    </span>
  </button>
}

/**
 * Which section the page is on, for the navbar's "you are here": the last feed panel whose top has reached the navbar
 * (home-feed.tsx lays them out in this order), measured on the natural layout because pinned panels report their stuck
 * position. The hero and the intro count as Home; the footer belongs to no button. Follows the scroll, so it is right
 * however the page got there (shortcut, click or scrolling).
 */
function useCurrentSection() {
  const [current, setCurrent] = useState<string | null>("home")
  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const feed = document.querySelector<HTMLElement>(".home-feed")
      if (!feed) return
      const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-h")) || 0
      const feedTop = feed.getBoundingClientRect().top + window.scrollY
      let natural = 0, found: string | null = "home"
      for (const child of Array.from(feed.children) as HTMLElement[]) {
        if (feedTop + natural - nav <= window.scrollY + 2) found = child.id === "about" || child.id === "services" || child.id === "work" ? child.id : child.id === "footer" ? null : "home"
        natural += child.offsetHeight
      }
      setCurrent(found)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    window.addEventListener("scroll", schedule, { passive: true }); window.addEventListener("resize", schedule)
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule) }
  }, [])
  return current
}

export function Navbar() {
  const contactActive = useSkyActive()
  const pathname = usePathname()
  const scrolled = useCurrentSection()
  // A project page belongs to Work.
  const section = pathname.startsWith("/work/") ? "work" : scrolled
  const here = (id: string) => !contactActive && section === id ? "location" as const : undefined

  useEffect(() => {
    // The properties panel's saved settings (both stores), as the original navbar loaded them.
    loadCardSettings(); loadGradientSettings()
    let frame = 0
    const sync = () => { frame = 0; scrollCamera.progress = Math.min(1, Math.max(0, window.scrollY / Math.max(1, window.innerHeight))) }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(sync) }
    const reset = () => window.scrollTo({ top: 0, behavior: "smooth" })
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("survivors:camera-home", reset)
    sync()
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", onScroll); window.removeEventListener("survivors:camera-home", reset) }
  }, [])

  // The scroll route (sky-look.ts stepSkyRoute): at the top of the page, up goes to the searchlight, then the sky; down comes
  // back. While the camera is off the hero, the page itself does not scroll.
  useEffect(() => {
    const gesture = { last: 0, dir: 0, spent: false, distance: 0 }
    const ignored = (target: EventTarget | null) => target instanceof Element && !!target.closest(".properties-panel, .properties-launcher")
    const routed = (direction: number) => onHome() && (skyLook.target > 0 || (direction < 0 && window.scrollY <= 1))
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || ignored(event.target) || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1)
      if (!pixels || !routed(pixels)) return
      event.preventDefault()
      const dir = Math.sign(pixels)
      if (event.timeStamp - gesture.last > GESTURE_GAP_MS || dir !== gesture.dir) { gesture.spent = false; gesture.distance = 0; gesture.dir = dir }
      gesture.last = event.timeStamp
      gesture.distance += Math.abs(pixels)
      if (gesture.spent || gesture.distance < STEP_MIN_PX) return
      gesture.spent = true
      stepSkyRoute(dir < 0 ? 1 : -1)
    }
    const touch = { y: null as number | null, spent: false }
    const onTouchStart = (event: TouchEvent) => { touch.y = ignored(event.target) ? null : event.touches[0].clientY; touch.spent = false }
    const onTouchMove = (event: TouchEvent) => {
      if (touch.y === null) return
      // A finger moving down scrolls up.
      const dy = event.touches[0].clientY - touch.y
      if (!routed(-dy)) return
      if (event.cancelable) event.preventDefault()
      if (touch.spent || Math.abs(dy) < 40) return
      touch.spent = true
      stepSkyRoute(dy > 0 ? 1 : -1)
    }
    window.addEventListener("wheel", onWheel, { passive: false })
    window.addEventListener("touchstart", onTouchStart, { passive: true })
    window.addEventListener("touchmove", onTouchMove, { passive: false })
    return () => { window.removeEventListener("wheel", onWheel); window.removeEventListener("touchstart", onTouchStart); window.removeEventListener("touchmove", onTouchMove) }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName)))) return
      if (event.key === "Escape" || event.key.toLowerCase() === "a") { setSkyLook(false); window.dispatchEvent(new Event("survivors:camera-home")) }
      if (event.key.toLowerCase() === "m") toggleAudio()
      // Arrow / Page keys walk the same route as the wheel.
      const up = event.key === "ArrowUp" || event.key === "PageUp", down = event.key === "ArrowDown" || event.key === "PageDown"
      if (onHome() && ((up && (skyLook.target > 0 || window.scrollY <= 1)) || (down && skyLook.target > 0))) { event.preventDefault(); stepSkyRoute(up ? 1 : -1) }
      const section = SECTIONS[event.key.toLowerCase() as keyof typeof SECTIONS]
      if (section) goTo(section)
      // Contact: Space (the key shown beside it) or C. Space is taken only here, never while typing or on a focused button.
      if (event.key === " " || event.key.toLowerCase() === "c") { event.preventDefault(); openContact() }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  return <>
    <header className="site-nav">
      <button type="button" className="site-nav-logo" aria-label="Survivors, back to top" onClick={goHome}><img src="/brand/survivors-mark.svg" alt="" width={137} height={18} /></button>
      <nav aria-label="Primary"><ul>
        <li><button type="button" aria-current={here("home")} onClick={goHome}><span>Home</span><kbd aria-hidden="true">[A]</kbd></button></li>
        <li><button type="button" aria-current={here("work")} onClick={() => goTo("work")}><span>Work</span><kbd aria-hidden="true">[D]</kbd></button></li>
        <li><button type="button" aria-current={here("services")} onClick={() => goTo("services")}><span>Services</span><kbd aria-hidden="true">[S]</kbd></button></li>
        <li><button type="button" aria-current={here("about")} onClick={() => goTo("about")}><span>About</span><kbd aria-hidden="true">[W]</kbd></button></li>
        <li><SoundToggle /></li>
      </ul></nav>
      <div className="site-nav-end">
        {/* Figma 754:163: the word and the pixel skull (18 × 23), no box. C still opens it. */}
        <ContactButton active={contactActive} onOpen={openContact} />
      </div>
    </header>
  </>
}
