/**
 * The panel's "hold circle for preview": while on, the circle sits in the middle of every model that is showing, so
 * the sliders can be judged with the pointer on the panel. A tuning aid: never saved, and off again after a reload.
 */
import { useSyncExternalStore } from "react"

let held = false
const listeners = new Set<() => void>()

export const getRevealPreview = () => held
export function setRevealPreview(next: boolean) { held = next; listeners.forEach(listener => listener()) }
export const subscribeRevealPreview = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const useRevealPreview = () => useSyncExternalStore(subscribeRevealPreview, getRevealPreview, () => false)
