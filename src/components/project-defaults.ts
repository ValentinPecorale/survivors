/**
 * The site's defaults as chosen in the properties panel. "Make site default" writes every panel value to
 * src/content/site-defaults.json (through app/api/project-defaults, on this computer only). Each settings store lays
 * that file over the defaults written in code, so the file is what visitors get, and what Reset goes back to.
 */
import file from "@/content/site-defaults.json"

export type DefaultsSection = "ascii" | "model" | "gradient" | "cards"
export type ProjectDefaults = { savedAt?: string } & Partial<Record<DefaultsSection, Record<string, unknown>>>

const saved = file as ProjectDefaults
/** Version stamps drive one-time upgrades of saved presets. They belong to the code, never to the file. */
export const isVersionKey = (key: string) => key.endsWith("PresetVersion")

const sameShape = (a: unknown, b: unknown) => Array.isArray(b)
  ? Array.isArray(a) && a.length === b.length && a.every((item, i) => typeof item === typeof b[i])
  : typeof a === typeof b && (typeof a !== "number" || Number.isFinite(a))

/** `code` with the file's values for the same names. Unknown names and values of the wrong kind are ignored. */
export function withProjectDefaults<T extends object>(section: DefaultsSection, code: T): T {
  const result = { ...code } as Record<string, unknown>
  const values = saved[section] ?? {}
  for (const key of Object.keys(result)) {
    if (!isVersionKey(key) && key in values && sameShape(values[key], result[key])) result[key] = values[key]
  }
  return result as T
}

/** Where each section is kept in a browser that has saved settings of its own. */
const STORES: { key: string; sections: DefaultsSection[]; nested: boolean }[] = [
  { key: "survivors:default-settings:v3", sections: ["ascii", "model"], nested: true },
  { key: "survivors:gradient-settings:v2", sections: ["gradient"], nested: false },
  { key: "survivors:card-settings:v3", sections: ["cards"], nested: false },
]
export const APPLIED_KEY = "survivors:project-defaults-applied"

// A browser that saved settings earlier would keep them over new site defaults, so each new version of the file is
// laid over its saved settings once. What is changed and saved after that stays. This runs on import, before any
// store reads the browser's storage.
if (typeof window !== "undefined" && saved.savedAt) {
  try {
    if (localStorage.getItem(APPLIED_KEY) !== saved.savedAt) {
      for (const store of STORES) {
        const raw = localStorage.getItem(store.key)
        if (!raw) continue
        const current = JSON.parse(raw)
        for (const section of store.sections) {
          const target = store.nested ? current[section] : current
          if (target) Object.assign(target, Object.fromEntries(Object.entries(saved[section] ?? {}).filter(([key]) => !isVersionKey(key))))
        }
        localStorage.setItem(store.key, JSON.stringify(current))
      }
      localStorage.setItem(APPLIED_KEY, saved.savedAt)
    }
  } catch { /* storage unavailable: the file's defaults still apply to a fresh visit */ }
}

/** Send the panel's values to the project. Only works while the site runs on this computer. */
export async function saveProjectDefaults(sections: Record<DefaultsSection, object>) {
  const body: ProjectDefaults = { savedAt: new Date().toISOString() }
  for (const [section, values] of Object.entries(sections) as [DefaultsSection, object][]) {
    body[section] = Object.fromEntries(Object.entries(values).filter(([key]) => !isVersionKey(key)))
  }
  // This browser already shows these values.
  try { localStorage.setItem(APPLIED_KEY, body.savedAt!) } catch {}
  const response = await fetch("/api/project-defaults", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  return response.ok
}
