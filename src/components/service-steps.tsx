"use client"

/**
 * A service page's numbered steps. With a mouse, a row shows only its words until it is hovered (or focused). Its dot
 * grids and its chrome model then switch on, and later off, at once: no reveal effect.
 *
 * A click keeps a row open: its dot grids and model stay after the pointer leaves, and its extra text appears beside
 * the model. Only clicking another row closes it. A row that was not clicked hides as soon as the pointer leaves, and
 * can be previewed while another is kept. A model loops only while its row is showing and on screen; a hidden one is
 * neither animated nor drawn.
 *
 * Phones and touch screens have no hover: they get every dot grid, with a rendered still of each model, download no 3D,
 * and a tap opens a row's extra text.
 */
import Image from "next/image"
import { useEffect, useId, useRef, useState, useSyncExternalStore, type RefObject } from "react"
import type { ServiceStage, ServiceView, StageModel } from "./service-stage"

export type ServiceStep = { title: string; text: string; detail: string; model: string; still: string }

const LIVE = "(hover: hover) and (pointer: fine) and (min-width: 701px)"
const watchLive = (notify: () => void) => { const query = window.matchMedia(LIVE); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify) }
const isLive = () => window.matchMedia(LIVE).matches
const isModel = (value: string): value is StageModel => value === "colony" || value === "bee" || value === "hive"

export function ServiceSteps({ steps }: { steps: readonly ServiceStep[] }) {
  const live = useSyncExternalStore(watchLive, isLive, () => false)
  const [hovered, setHovered] = useState<number | null>(null)
  const [kept, setKept] = useState<number | null>(null)
  const stage = useRef<Promise<ServiceStage> | null>(null)

  // The renderer and the models are fetched only where they can be used, and only once the page is up.
  useEffect(() => {
    if (!live) return
    const made = import("./service-stage").then(module => module.createServiceStage())
    stage.current = made
    let cancelled = false
    const timer = window.setTimeout(() => {
      void made.then(async renderer => {
        // One at a time, in reading order.
        for (const step of steps) if (!cancelled && isModel(step.model)) await renderer.preload(step.model).catch(() => {})
      })
    }, 600)
    return () => { cancelled = true; window.clearTimeout(timer); stage.current = null; void made.then(renderer => renderer.dispose()) }
  }, [live, steps])

  return (
    <ol className="service-steps" data-live={live || undefined}>
      {steps.map((step, i) => <Step key={step.title} step={step} number={i + 1} live={live} hovered={hovered === i} kept={kept === i} stage={stage}
        onEnter={() => setHovered(i)} onLeave={() => setHovered(current => (current === i ? null : current))}
        onSelect={() => setKept(i)} />)}
    </ol>
  )
}

function Step({ step, number, live, hovered, kept, stage, onEnter, onLeave, onSelect }: { step: ServiceStep; number: number; live: boolean; hovered: boolean; kept: boolean; stage: RefObject<Promise<ServiceStage> | null>; onEnter: () => void; onLeave: () => void; onSelect: () => void }) {
  const row = useRef<HTMLLIElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const model = isModel(step.model) ? step.model : null

  const open = live && (hovered || kept)
  // This row's picture on the current renderer, made the first time the row is shown.
  const view = useRef<{ stage: Promise<ServiceStage>; made: Promise<ServiceView> } | null>(null)
  useEffect(() => {
    const element = host.current, area = row.current, current = stage.current
    if (!open || !model || !element || !area || !current) return
    if (view.current?.stage !== current) view.current = { stage: current, made: current.then(renderer => renderer.attach(model, element, area)) }
    const { made } = view.current
    let cancelled = false
    void made.then(picture => { if (!cancelled) picture.show() })
    return () => { cancelled = true; void made.then(picture => picture.hide()) }
  }, [open, model, stage])

  const detailId = useId()

  // The art and the words' backing arrive by hover here, not with the page's reveal.
  const hoverOnly = live ? { "data-reveal-with-text": "" } : {}
  return (
    <li ref={row} className="service-step" data-active={open || undefined} data-kept={kept || undefined}
      // A click that ends a text selection is not meant to choose the row.
      onClick={() => { if (!window.getSelection()?.toString()) onSelect() }}
      onPointerEnter={live ? onEnter : undefined} onPointerLeave={live ? onLeave : undefined} onFocus={live ? onEnter : undefined} onBlur={live ? onLeave : undefined}>
      <div className="service-step-media">
        <div className="service-step-art" {...hoverOnly}>
          <span className="service-dots service-step-plate" aria-hidden="true" />
          <div ref={host} className="service-step-stage" aria-hidden="true">
            {!live && step.still && <Image src={step.still} alt="" fill unoptimized />}
          </div>
        </div>
        {step.detail && <p id={detailId} className="service-step-detail" hidden={!kept}>{step.detail}</p>}
      </div>
      <div className="service-step-copy">
        <span className="service-dots service-copy-plate" aria-hidden="true" {...hoverOnly} />
        {/* For keyboards and screen readers. Its click reaches the row, which does the work. */}
        <h2><button type="button" className="service-step-toggle" aria-expanded={kept} aria-controls={step.detail ? detailId : undefined}>{number}. {step.title}</button></h2>
        <p data-reveal-on-sight>{step.text}</p>
      </div>
    </li>
  )
}
