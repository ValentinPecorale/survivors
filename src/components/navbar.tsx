"use client"

import { useEffect, type ReactNode } from "react"
import { SoundToggle } from "./sound-toggle"
import { toggleAudio } from "./hero/sound"
import { setSkyLook, skyLook, stepSkyRoute, toggleSkyLook, useSkyActive } from "./hero/sky-look"
import { loadCardSettings, scrollCamera } from "./card-settings"
import { loadGradientSettings } from "./gradient-settings"
import { scrollToFeedSection } from "./home-feed"

// About, Services and Work are homepage sections. Contact, and scrolling up from the top of the page, drive the searchlight.
/** A gesture ends after this pause (or when it turns around); one gesture is one step, so a swipe and its momentum take one. */
const GESTURE_GAP_MS = 220
/** How far a gesture must travel before it counts as a step. */
const STEP_MIN_PX = 30
const SECTIONS = { w: "about", s: "services", d: "work" } as const
const goTo = (id: string) => { setSkyLook(false); scrollToFeedSection(id) }
const goHome = () => { setSkyLook(false); window.dispatchEvent(new Event("survivors:camera-home")) }
const openContact = () => { window.dispatchEvent(new Event("survivors:camera-home")); toggleSkyLook() }

export function Navbar({ children }: { children: ReactNode }) {
  const contactActive = useSkyActive()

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
    const routed = (direction: number) => skyLook.target > 0 || (direction < 0 && window.scrollY <= 1)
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
      if ((up && (skyLook.target > 0 || window.scrollY <= 1)) || (down && skyLook.target > 0)) { event.preventDefault(); stepSkyRoute(up ? 1 : -1) }
      const section = SECTIONS[event.key.toLowerCase() as keyof typeof SECTIONS]
      if (section) goTo(section)
      if (event.key.toLowerCase() === "c") openContact()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  return <>
    <header className="site-nav">
      <button type="button" className="site-nav-logo" aria-label="Survivors, back to top" onClick={goHome}><img src="/brand/survivors-mark.svg" alt="" width={137} height={18} /></button>
      <nav aria-label="Primary"><ul>
        <li><button type="button" onClick={goHome}><span>Home</span><kbd aria-hidden="true">[A]</kbd></button></li>
        <li><button type="button" onClick={() => goTo("about")}><span>About</span><kbd aria-hidden="true">[W]</kbd></button></li>
        <li><button type="button" onClick={() => goTo("services")}><span>Services</span><kbd aria-hidden="true">[S]</kbd></button></li>
        <li><button type="button" onClick={() => goTo("work")}><span>Work</span><kbd aria-hidden="true">[D]</kbd></button></li>
      </ul></nav>
      <div className="site-nav-end">
        <SoundToggle />
        <button type="button" className="site-nav-contact" aria-pressed={contactActive} onClick={openContact}><span>Contact</span><kbd aria-hidden="true">[C]</kbd></button>
      </div>
    </header>
    <div hidden>{children}</div>
  </>
}
