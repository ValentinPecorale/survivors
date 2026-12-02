import { useSyncExternalStore } from "react"

let hidden = false
const listeners = new Set<() => void>()

export function setHeroCopyHidden(value: boolean) {
  if (hidden === value) return
  hidden = value
  listeners.forEach(listener => listener())
}

export function useHeroCopyHidden() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => hidden, () => false)
}
