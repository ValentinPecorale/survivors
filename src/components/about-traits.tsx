"use client"

/**
 * About, second screen (Figma 349:552): a stack of dot-matrix videos on the left six columns, and what we are on the
 * right three. One video per trait. The screen pins while scrolling dissolves one video into the next.
 * The sentence of the trait that belongs to the video on top turns white, including its underlined word.
 *
 * The transition follows scroll directly and reverses on the way up. With reduced motion the videos swap at the midpoint.
 */
import { Fragment, useLayoutEffect, useRef, useState } from "react"
import { DotVideo } from "./dot-video"
import { createScrollTextReveal, REVEAL_CHANGE } from "./layer-reveal"
import { getGradientSettings } from "./gradient-settings"

export type Trait = { word: string; text: string; video?: string }

/** Scroll, in screens (svh): the rest on each video, and the transition to the next. */
const HOLD = 40
const TRAVEL = 80
const EXPAND = 100
const FINALE_STAGE = 80
const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

export function AboutTraits({ traits, finalVideo }: { traits: readonly Trait[]; finalVideo?: string }) {
  const track = useRef<HTMLDivElement>(null)
  const cards = useRef<(HTMLDivElement | null)[]>([])
  const copy = useRef<HTMLParagraphElement>(null)
  const topHeading = useRef<HTMLHeadingElement>(null)
  const bottomHeading = useRef<HTMLHeadingElement>(null)
  const flowCopy = useRef<HTMLElement>(null)
  /** The video on top: its trait is lit. */
  const [active, setActive] = useState(0)
  /** Only the visible video needs to decode. */
  const [range, setRange] = useState<[number, number]>([0, 0])
  const count = traits.length + 1

  useLayoutEffect(() => {
    const element = track.current, nav = document.querySelector<HTMLElement>(".site-nav")
    if (!element || !nav) return
    const measure = () => element.style.setProperty("--traits-nav-height", `${nav.offsetHeight}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const element = track.current
    const scroller = element?.closest<HTMLElement>(".site-card")
    const art = element?.querySelector<HTMLElement>(".about-traits-art"), paragraph = copy.current
    const headingTop = topHeading.current, headingBottom = bottomHeading.current, copyFrame = flowCopy.current
    if (!element || !scroller || !art || !paragraph || !headingTop || !headingBottom || !copyFrame) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const textReveal = createScrollTextReveal(paragraph)
    const topReveal = createScrollTextReveal(headingTop, "traits-heading-top-hidden")
    const bottomReveal = createScrollTextReveal(headingBottom, "traits-heading-bottom-hidden")
    let frame = 0
    let textExitStarted: number | null = null
    let topProgress = 0, bottomProgress = 0, lastTick = 0, lastStep = 0
    const expansionStart = HOLD + (count - 1) * (TRAVEL + HOLD)
    const apply = () => {
      frame = 0
      const scrolled = (scroller.scrollTop - element.offsetTop + (parseFloat(getComputedStyle(element).getPropertyValue("--traits-nav-height")) || 0)) / window.innerHeight * 100
      const expansion = clamp01((scrolled - expansionStart) / EXPAND)
      const expand = reduced.matches ? Math.round(expansion) : expansion
      const section = art.parentElement!
      const padding = parseFloat(getComputedStyle(section).paddingLeft) || 0
      art.style.width = `calc(${(1 - expand) * 100}% + ${expand * 100}vw)`
      art.style.transform = `translateX(${-padding * expand}px)`
      const finale = scrolled - expansionStart - EXPAND
      const shrink = reduced.matches ? Math.round(clamp01(finale / FINALE_STAGE)) : clamp01(finale / FINALE_STAGE)
      const reserved = headingTop.offsetHeight + headingBottom.offsetHeight + 40
      art.style.alignSelf = shrink > 0 ? "center" : ""
      const settings = getGradientSettings()
      if (expand <= 0) textExitStarted = null
      else if (textExitStarted === null) textExitStarted = performance.now()
      const textProgress = textExitStarted === null ? 0 : reduced.matches ? 1 : clamp01((performance.now() - textExitStarted) / (Math.max(0.01, settings.textRevealDuration) * 1000))
      const look = { unit: settings.textRevealUnit, order: settings.textRevealOrder, duration: settings.textRevealDuration, steps: settings.textRevealSteps, skew: settings.textRevealSkew, seed: settings.textRevealSeed }
      textReveal.update(textProgress, look)
      const now = performance.now(), duration = Math.max(0.01, settings.textRevealDuration) * 1000
      const topTarget = finale > FINALE_STAGE + 0.5 ? 1 : 0
      const bottomTarget = finale > FINALE_STAGE * 2 + 0.5 ? 1 : 0
      const advance = reduced.matches ? 1 : Math.min(32, lastTick ? now - lastTick : 0) / duration
      topProgress = clamp01(topProgress + Math.sign(topTarget - topProgress) * Math.min(advance, Math.abs(topTarget - topProgress)))
      bottomProgress = clamp01(bottomProgress + Math.sign(bottomTarget - bottomProgress) * Math.min(advance, Math.abs(bottomTarget - bottomProgress)))
      lastTick = now
      const collapse = (topProgress + bottomProgress) / 2
      art.style.height = `calc(${(1 - collapse) * 100}% - ${reserved * shrink * (1 - collapse)}px)`
      const headingGap = 20
      const centeredTop = (section.clientHeight - headingTop.offsetHeight - headingBottom.offsetHeight - headingGap) / 2
      const centeredHeadingTop = padding + (centeredTop - padding) * collapse
      const bottomStart = section.clientHeight - padding - headingBottom.offsetHeight
      const bottomEnd = centeredTop + headingTop.offsetHeight + headingGap
      const centeredHeadingBottom = bottomStart + (bottomEnd - bottomStart) * collapse
      const topPosition = centeredHeadingTop
      headingTop.style.top = `${topPosition}px`
      const bottomPosition = centeredHeadingBottom
      headingBottom.style.top = `${bottomPosition}px`
      headingBottom.style.bottom = "auto"
      topReveal.update(topProgress, look, "in")
      bottomReveal.update(bottomProgress, look, "in")
      headingBottom.toggleAttribute("data-reveal-incomplete", bottomProgress < 1)
      // Hand the finished copy to a content-height frame at the same on-screen position.
      const handoffScroll = (expansionStart + EXPAND + FINALE_STAGE * 3) / 100 * window.innerHeight
      copyFrame.style.marginTop = `${centeredTop - element.offsetHeight + handoffScroll}px`
      const handedOff = finale >= FINALE_STAGE * 3 && bottomProgress >= 1
      copyFrame.style.visibility = handedOff ? "visible" : "hidden"
      copyFrame.setAttribute("aria-hidden", handedOff ? "false" : "true")
      if (handedOff) { headingTop.style.visibility = "hidden"; headingBottom.style.visibility = "hidden" }
      if ((textExitStarted !== null && textProgress < 1) || topProgress !== topTarget || bottomProgress !== bottomTarget) frame = requestAnimationFrame(apply)
      // Progress through each transition; the first video is always initially present.
      const arrived = Array.from({ length: count }, (_, i) => {
        if (i === 0) return 1
        const travelled = clamp01((scrolled - HOLD - (i - 1) * (TRAVEL + HOLD)) / TRAVEL)
        return reduced.matches ? Math.round(travelled) : travelled
      })
      const next = arrived.findIndex((amount, i) => i > 0 && amount > 0 && amount < 1)
      const progress = next < 0 ? 0 : arrived[next]
      const first = next < 0 ? arrived.reduce((found, amount, i) => amount >= 1 ? i : found, 0) : next - 1
      const top = next < 0 ? first : progress < 0.5 ? first : next
      cards.current.forEach((card, i) => {
        if (!card) return
        card.style.visibility = i === top ? "visible" : "hidden"
        const canvas = card.querySelector("canvas")
        if (canvas && i === top) {
          canvas.dataset.transition = next < 0 ? "none" : progress < 0.5 ? "out" : "in"
          canvas.dataset.progress = String(progress)
          canvas.dispatchEvent(new Event("dot-transition"))
        }
      })
      setActive(top)
      setRange(previous => previous[0] === top && previous[1] === top ? previous : [top, top])
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(apply) }
    const stepHeading = (event: WheelEvent) => {
      if (!event.deltaY || event.ctrlKey) return
      const nav = parseFloat(getComputedStyle(element).getPropertyValue("--traits-nav-height")) || 0
      const scrolled = (scroller.scrollTop - element.offsetTop + nav) / window.innerHeight * 100
      const finale = scrolled - expansionStart - EXPAND
      const goingUp = event.deltaY < 0
      if (goingUp ? finale <= FINALE_STAGE + 2 || finale > FINALE_STAGE * 2.55 : finale < FINALE_STAGE - 2 || finale >= FINALE_STAGE * 2.5) return
      event.preventDefault()
      const now = performance.now()
      if (now - lastStep < Math.max(600, getGradientSettings().textRevealDuration * 1000 + 150)) return
      lastStep = now
      const targetStage = goingUp ? (finale > FINALE_STAGE * 2 ? 1.5 : 1) : (finale < FINALE_STAGE * 1.25 ? 1.5 : 2.5)
      const destination = expansionStart + EXPAND + FINALE_STAGE * targetStage
      scroller.scrollTop = element.offsetTop - nav + destination / 100 * window.innerHeight
      schedule()
    }
    apply()
    scroller.addEventListener("scroll", schedule, { passive: true })
    scroller.addEventListener("wheel", stepHeading, { passive: false })
    window.addEventListener("resize", schedule)
    reduced.addEventListener("change", schedule)
    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener("scroll", schedule)
      scroller.removeEventListener("wheel", stepHeading)
      window.removeEventListener("resize", schedule)
      reduced.removeEventListener("change", schedule)
      textReveal.destroy()
      topReveal.destroy()
      bottomReveal.destroy()
    }
  }, [count])

  // An underline is not a letter, so the page reveal cannot hide it: it waits until every letter has arrived.
  useLayoutEffect(() => {
    const paragraph = copy.current
    if (!paragraph) return
    const update = () => {
      const hidden = (typeof CSS !== "undefined" && CSS.highlights?.get("reveal-hidden")) || []
      const waiting = Array.from(hidden).some(held => paragraph.contains((held as Range).startContainer))
      paragraph.toggleAttribute("data-incomplete", waiting)
    }
    paragraph.addEventListener(REVEAL_CHANGE, update)
    return () => paragraph.removeEventListener(REVEAL_CHANGE, update)
  }, [])

  return <>
    <div ref={track} className="about-traits-track" style={{ height: `calc(${100 + HOLD + (count - 1) * (TRAVEL + HOLD) + EXPAND + FINALE_STAGE * 3 + HOLD}svh - var(--traits-nav-height, 64px))` }}>
      <section className="about-traits" aria-label="What we are like">
        <div className="about-traits-art">
          {traits.map((trait, i) => (
            <div key={trait.word} ref={node => { cards.current[i] = node }} className="about-traits-card" style={i ? { visibility: "hidden" } : undefined}>
              <DotVideo src={trait.video || undefined} label={trait.video ? `${trait.word} video` : `${trait.word} video, coming soon`} running={i >= range[0] && i <= range[1]} />
              {!trait.video && <span className="about-traits-placeholder">Video {i + 1} · {trait.word.replace(/\.$/, "")}</span>}
            </div>
          ))}
          <div ref={node => { cards.current[traits.length] = node }} className="about-traits-card" style={{ visibility: "hidden" }}>
            <DotVideo src={finalVideo} label="Final video" running={range[0] === traits.length} />
            {!finalVideo && <span className="about-traits-placeholder">Final video · coming soon</span>}
          </div>
        </div>
        <div className="about-traits-text">
        <p ref={copy} className="about-traits-copy" data-complete={active === traits.length || undefined}>
          {traits.map((trait, i) => (
            <Fragment key={trait.word}>
              {i > 0 && " "}
              {/* As drawn, the last trait's sentence starts on its own line. */}
              <span data-active={i === active || undefined}><u>{trait.word}</u>{i === traits.length - 1 ? <br /> : " "}{trait.text}</span>
            </Fragment>
          ))}
        </p>
        </div>
        <h2 ref={topHeading} className="about-traits-finale about-traits-finale--top">Nothing is 100% original,</h2>
        <h2 ref={bottomHeading} className="about-traits-finale about-traits-finale--bottom"><u>but it has to have a part of you.</u></h2>
      </section>
    </div>
    <section ref={flowCopy} className="about-finale-copy" aria-label="Our approach" aria-hidden="true" data-reveal-manual>
      <h2>Nothing is 100% original,</h2>
      <h2><u>but it has to have a part of you.</u></h2>
    </section>
  </>
}
