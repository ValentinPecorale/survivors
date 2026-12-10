"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useContactFormVisible } from "./contact-state"
import { setDotTransition } from "./dot-layer"
import { createScrollTextReveal } from "../layer-reveal"
import RevealText from "../reveal-text"
import { getGradientSettings } from "../gradient-settings"
import { useDotGrid } from "../dot-grid"

const customOption = "type your problem"
const services = ["website", "brand", "interior", "photo studio", customOption] as const

/**
 * The Contact form in the sky. When it arrives, the sky's dot grid goes out with the page-transition effect (dot-layer.ts:
 * the dots switch off in random batches) and, on the same clock, the form's words come in with the site's text reveal
 * (layer-reveal.ts: letters switch on in batches). The fields (whose placeholders are not text the reveal can reach) switch
 * on as the reveal passes their place in the copy. Nothing fades, moves or scales. Leaving, the grid is handed back to the sky.
 */
export function ContactForm() {
  const [serviceIndex, setServiceIndex] = useState<number | null>(null)
  const service = services[serviceIndex ?? 0]
  const isCustom = service === customOption
  const [problem, setProblem] = useState("")
  const visible = useContactFormVisible()
  const form = useRef<HTMLFormElement>(null)
  useDotGrid(form)
  const [hoveringSubmit, setHoveringSubmit] = useState(false)
  const [hint, setHint] = useState<{ x: number; y: number } | null>(null)
  const [fieldsValid, setFieldsValid] = useState(false)
  const canSubmit = serviceIndex !== null && fieldsValid

  useLayoutEffect(() => {
    setFieldsValid(form.current?.matches(":valid") ?? false)
  }, [isCustom, visible])

  useLayoutEffect(() => {
    const root = form.current
    if (!root) return
    const fields = Array.from(root.querySelectorAll<HTMLElement>("input, .sky-contact-service"))
    const reveal = createScrollTextReveal(root, "contact-hidden")
    const s = getGradientSettings()
    const look = { unit: s.textRevealUnit, order: s.textRevealOrder, duration: s.textRevealDuration, steps: s.textRevealSteps, skew: s.textRevealSkew, seed: s.textRevealSeed }
    // Each field switches on at its share of the copy, in reading order.
    const showFields = (progress: number) => fields.forEach((field, i) => { field.style.visibility = progress >= (i + 1) / (fields.length + 1) ? "" : "hidden" })
    if (!visible) {
      reveal.update(0, look, "in")
      showFields(0)
      setDotTransition(null, false)
      return () => reveal.destroy()
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    // The grid's switch-off (its own clock waits 0.2s, then runs its batches over the rest of the duration).
    setDotTransition({ direction: "in", hold: 0, duration: s.projectionDotDuration, steps: s.projectionDotSteps }, false)
    let frame = 0
    const start = performance.now() + (reduced ? 0 : 200), duration = Math.max(0.01, look.duration) * 1000
    const draw = (now: number) => {
      const progress = reduced ? 1 : Math.min(1, Math.max(0, (now - start) / duration))
      reveal.update(progress, look, "in")
      showFields(progress)
      if (progress < 1) frame = requestAnimationFrame(draw)
    }
    reveal.update(0, look, "in")
    showFields(0)
    frame = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frame); reveal.destroy(); fields.forEach(field => { field.style.visibility = "" }) }
  }, [visible])

  // Leaving the page altogether: give the grid back to the sky.
  useLayoutEffect(() => () => setDotTransition(null, false), [])

  return (
    <div className="sky-contact" data-visible={visible} aria-hidden={!visible} inert={!visible}>
      <form ref={form} className="sky-contact-form" onInput={event => setFieldsValid(event.currentTarget.matches(":valid"))} onSubmit={event => {
        event.preventDefault()
        if (!canSubmit || !event.currentTarget.checkValidity()) return
        const fields = new FormData(event.currentTarget)
        const name = String(fields.get("name") ?? "").trim()
        const company = String(fields.get("company") ?? "").trim()
        const email = String(fields.get("email") ?? "").trim()
        if (!name || !company || !email) return
        const subject = encodeURIComponent(`A signal from ${name} at ${company}`)
        const description = isCustom ? problem.trim() : `Our ${service} is in trouble.`
        const body = encodeURIComponent(`Hello, it’s ${name} from ${company}.\n${description}\nSend help to ${email}.`)
        window.location.href = `mailto:pecoralev@gmail.com?subject=${subject}&body=${body}`
      }}>
        <div className="sky-contact-copy">
          <div className="sky-contact-line"><span>Hello, it’s</span><input aria-label="Your name" name="name" placeholder="your name" autoComplete="name" pattern={String.raw`.*\S.*`} required /><span>from</span><input aria-label="Company" name="company" placeholder="company" autoComplete="organization" pattern={String.raw`.*\S.*`} required /><span>.</span></div>
          <div className="sky-contact-line">
            <span hidden={isCustom}>Our</span>
            <span className="sky-contact-service-group" data-custom={isCustom}>
              {isCustom && (
                <>
                  <span className="sky-contact-problem-measure" aria-hidden="true" data-reveal-manual>{problem || customOption}</span>
                  <input
                    className="sky-contact-problem"
                    name="problem"
                    aria-label="Type your problem"
                    placeholder={customOption}
                    value={problem}
                    onChange={event => setProblem(event.target.value)}
                    pattern={String.raw`.*\S.*`}
                    required
                    autoFocus
                  />
                </>
              )}
              <button
                type="button"
                className="sky-contact-service"
                data-selected={serviceIndex !== null}
                data-reveal-manual
                aria-label={`Change service, currently ${service}`}
                onClick={() => setServiceIndex(index => ((index ?? 0) + 1) % services.length)}
              >
                {isCustom ? "" : service} <span aria-hidden="true">↻</span>
              </button>
            </span>
            <span hidden={isCustom}>is in trouble.</span>
          </div>
          <div className="sky-contact-line"><span>Send help to</span><input className="sky-contact-email" aria-label="Your email" name="email" type="email" placeholder="you@company.com" autoComplete="email" required /></div>
        </div>
        <span
          className="sky-contact-submit-wrap"
          onPointerEnter={event => setHoveringSubmit(canSubmit && event.pointerType !== "touch")}
          onPointerMove={event => setHint(!canSubmit && event.pointerType !== "touch" ? { x: event.clientX, y: event.clientY } : null)}
          onPointerLeave={() => { setHoveringSubmit(false); setHint(null) }}
        >
          <button className="sky-contact-submit" type="submit" disabled={!canSubmit} aria-label="Send a signal">
            {hoveringSubmit && canSubmit ? (
              <RevealText as="span" text="Send a signal" duration={360} />
            ) : "Send a signal"}
          </button>
          {hint && !canSubmit ? createPortal(<span className="sky-contact-hint" role="status" style={{ left: hint.x + 16, top: hint.y + 16 }}>Complete the form</span>, document.body) : null}
        </span>
      </form>
    </div>
  )
}
