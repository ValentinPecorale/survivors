/**
 * Saves the picture chosen in the properties panel (Projects tab → Testimonial portrait → Choose image) into
 * public/images/portrait/ and answers its path. It writes into the project, so it exists only under `next dev`.
 */
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

const MAX_BYTES = 8_000_000
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif" }

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") return new Response("Not found", { status: 404 })
  // Another website open in the same browser must not be able to write to the project.
  const origin = request.headers.get("origin")
  if (!origin || new URL(origin).host !== request.headers.get("host")) return new Response("Forbidden", { status: 403 })
  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return new Response("No file", { status: 400 })
  const ext = TYPES[file.type]
  if (!ext) return new Response("Use a png, jpg, webp or avif picture", { status: 415 })
  if (file.size > MAX_BYTES) return new Response("Too large (8 MB at most)", { status: 413 })
  // The stored name is made here, never taken from the upload: letters, digits and dashes only.
  const base = file.name.replace(/\.[^.]*$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "portrait"
  const name = `${base}-${Date.now().toString(36)}.${ext}`
  const dir = path.join(process.cwd(), "public", "images", "portrait")
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, name), Buffer.from(await file.arrayBuffer()))
  return Response.json({ path: `/images/portrait/${name}` })
}
