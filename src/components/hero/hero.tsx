"use client"

import dynamic from "next/dynamic"
import Image from "next/image"
import { unlockAudio, updateAmbient } from "./sound"
import { SettingsPreset } from "./settings-preset"
import { ContactForm } from "./contact-form"
import { useHeldKey } from "./held-key"
import { useHeroCopyHidden } from "./hero-copy-state"
import { PropertiesPanel } from "./properties-panel"
import { defaultAscii, defaultModel } from "./live-settings"
import { publishChromeLook } from "./chrome-look"
import { useGradientSettings } from "../gradient-settings"
import { createLayerReveal, type RevealLook } from "../layer-reveal"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

/** Resting ASCII white point while a key is held; hover is clamped so the cursor never dims the glyphs. */
const HELD_WHITE_POINT = 0.09

const HeroScene = dynamic(() => import("./hero-scene"), { ssr: false })

/**
 * Shader Lab's postprocessing runs on WebGPU only. Browsers without it get
 * a static scene poster, including the clean tiger.
 */
export function Hero() {
  const copyHidden = useHeroCopyHidden()
  // The headline and services use the same reveal as the section pages (layer-reveal.ts): in on arrival, out when the
  // camera leaves the forest, in again when it comes back.
  const copy = useRef<HTMLDivElement>(null)
  const copyReveal = useRef<ReturnType<typeof createLayerReveal> | null>(null)
  const { textRevealUnit, textRevealOrder, textRevealDuration, textRevealSteps, textRevealSkew, textRevealSeed } = useGradientSettings()
  const copyLook = useRef<RevealLook>({ unit: textRevealUnit, order: textRevealOrder, duration: textRevealDuration, steps: textRevealSteps, skew: textRevealSkew, seed: textRevealSeed })
  useLayoutEffect(() => {
    copyLook.current = { unit: textRevealUnit, order: textRevealOrder, duration: textRevealDuration, steps: textRevealSteps, skew: textRevealSkew, seed: textRevealSeed }
  }, [textRevealUnit, textRevealOrder, textRevealDuration, textRevealSteps, textRevealSkew, textRevealSeed])
  useLayoutEffect(() => {
    const reveal = createLayerReveal(copy.current!)
    copyReveal.current = reveal
    return () => { reveal.destroy(); copyReveal.current = null }
  }, [])
  useLayoutEffect(() => {
    if (copyHidden) copyReveal.current?.leave(copyLook.current)
    else copyReveal.current?.enter(copyLook.current, 0)
    // The server's HTML is held back until the letters are under the reveal's control, so it never flashes whole.
    copy.current?.setAttribute("data-ready", "")
  }, [copyHidden])
  const [ascii, setAscii] = useState(defaultAscii)
  const [model, setModel] = useState(defaultModel)
  useEffect(() => {
    const update = () => updateAmbient(true, model.ambientVolume, model.ambientTrack)
    const unlock = () => { unlockAudio(); update() }
    update()
    const timer = window.setInterval(update, 500)
    window.addEventListener("pointerdown", unlock)
    window.addEventListener("keydown", unlock)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("pointerdown", unlock)
      window.removeEventListener("keydown", unlock)
    }
  }, [model.ambientVolume, model.ambientTrack])
  const [gpu, setGpu] = useState<"checking" | "yes" | "no">("checking")

  useEffect(() => {
    let cancelled = false
    async function checkGpu() {
      const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }
      try {
        const adapter = await nav.gpu?.requestAdapter()
        if (!cancelled) setGpu(adapter ? "yes" : "no")
      } catch { if (!cancelled) setGpu("no") }
    }
    void checkGpu()
    return () => { cancelled = true }

  }, [])

  const liveAscii = { ...defaultAscii, ...ascii, ...(ascii.hoverEnabled === undefined ? { signalWhitePoint: 0.2 } : {}) }
  const liveModel = { ...defaultModel, ...model }
  // Chrome drawn outside the hero (the service pages) follows the tiger's.
  useEffect(() => { publishChromeLook({ ...defaultModel, ...model }) }, [model])
  // Holding a key re-types the scene in that glyph and in that key's own colour. A leading space keeps the darkest tones empty so the forms still read.
  const heldKey = useHeldKey()
  const sceneAscii = heldKey ? { ...liveAscii, charset: "custom", customChars: " " + heldKey.key, monoColor: heldKey.color, signalWhitePoint: HELD_WHITE_POINT, hoverWhitePoint: Math.min(liveAscii.hoverWhitePoint, HELD_WHITE_POINT) } : liveAscii

  return (
    <section className="relative h-svh w-full overflow-hidden bg-[#0a0a0a]">
      <SettingsPreset ascii={liveAscii} model={liveModel} onAscii={setAscii} onModel={setModel} />
      {/* The scene and the poster render on pure black; lighten against the #0a0a0a section keeps every glyph and lifts only the black. */}
      <div className="absolute inset-0 mix-blend-lighten">
        {gpu === "no" && <Image src="/models/scene-poster.webp" alt="A running tiger surrounded by an ASCII forest" fill sizes="100vw" className="object-contain" />}
        {gpu === "yes" && <HeroScene ascii={sceneAscii} model={liveModel} onError={() => setGpu("no")} />}
      </div>
      {/* The signal lit on the sky while the camera looks up: crisp, above the ASCII scene (and its lighten blend), under the headline. */}
      {/* Figma 21:400 — headline bottom-left, services bottom-right; clicks fall through so cursor orbit still works. */}
      <div ref={copy} className="hero-overlay" data-hidden={copyHidden || undefined} aria-hidden={copyHidden || undefined}>
        <h1 className="hero-title">Creating stuff that<br />will survive.</h1>
        <ul className="hero-services" aria-label="Services">
          {["Branding", "Websites", "Interior design", "AI Photo studios"].map(name => <li key={name}>{name}</li>)}
        </ul>
      </div>
      <ContactForm />
      <PropertiesPanel ascii={liveAscii} model={liveModel} onAscii={setAscii} onModel={setModel} status={gpu} />
    </section>
  )
}
