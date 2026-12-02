/**
 * Writes the properties panel's values to src/content/site-defaults.json (see components/project-defaults.ts).
 * It changes a file of the project, so it exists only under `next dev`: a deployed site answers 404.
 */
import { writeFile } from "node:fs/promises"
import path from "node:path"

const SECTIONS = ["ascii", "model", "gradient", "cards"] as const
const MAX_BYTES = 200_000

const isPlain = (value: unknown) => ["string", "number", "boolean"].includes(typeof value)
  || (Array.isArray(value) && value.every(item => typeof item === "string" || typeof item === "number"))

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") return new Response("Not found", { status: 404 })
  // Another website open in the same browser must not be able to write to the project.
  const origin = request.headers.get("origin")
  if (!origin || new URL(origin).host !== request.headers.get("host") || !request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response("Forbidden", { status: 403 })
  }
  const text = await request.text()
  if (text.length > MAX_BYTES) return new Response("Too large", { status: 413 })
  let body: Record<string, unknown>
  try { body = JSON.parse(text) } catch { return new Response("Not JSON", { status: 400 }) }
  const clean: Record<string, unknown> = {}
  if (typeof body?.savedAt !== "string") return new Response("Missing date", { status: 400 })
  clean.savedAt = body.savedAt
  for (const section of SECTIONS) {
    const values = body[section]
    if (!values || typeof values !== "object" || !Object.values(values).every(isPlain)) return new Response(`Bad section: ${section}`, { status: 400 })
    clean[section] = values
  }
  await writeFile(path.join(process.cwd(), "src", "content", "site-defaults.json"), JSON.stringify(clean, null, 2) + "\n", "utf8")
  return Response.json({ saved: true })
}
