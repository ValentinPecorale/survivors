/**
 * The tiger's chrome as the panel has it now, for chrome drawn outside the hero (the service pages' models). The hero
 * publishes its settings; anything else subscribes. Until it does, this is the site default.
 */
import { defaultModel, type ModelSettings } from "./live-settings"

const KEYS = ["tigerColor", "tigerRoughness", "tigerMetalness", "tigerReflection", "tigerStudioRotation", "keyLight", "keyColor", "keyAngle", "keyHeight", "exposure", "toneMapping"] as const

let current: ModelSettings = defaultModel
const listeners = new Set<(look: ModelSettings) => void>()

export function publishChromeLook(next: ModelSettings) {
  if (KEYS.every(key => next[key] === current[key])) return
  current = next
  listeners.forEach(listener => listener(next))
}

export function watchChromeLook(listener: (look: ModelSettings) => void) {
  listeners.add(listener)
  listener(current)
  return () => { listeners.delete(listener) }
}
