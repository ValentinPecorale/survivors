"use client"

import { useEffect, useRef } from "react"

/** Still-image version of the supplied dot field and brightness-mapped ASCII. */
export function ImageDots({ src, label, fit = "cover" }: { src: string; label: string; fit?: "cover" | "contain" }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current, box = canvas?.parentElement
    if (!canvas || !box) return
    const image = new window.Image()
    let cancelled = false
    const render = () => {
      if (cancelled || !image.naturalWidth) return
      const width = box.clientWidth, height = box.clientHeight
      if (!width || !height) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr)
      const context = canvas.getContext("2d")
      if (!context) return
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.fillStyle = "#000000"; context.fillRect(0, 0, width, height)
      const base = Math.max(2, width / 46)
      const cell = Math.max(2, Math.round(base * dpr)) / dpr
      const row = Math.max(2, Math.round(base * 0.8 * dpr)) / dpr
      const columns = Math.ceil(width / cell), rows = Math.ceil(height / row)
      const sample = document.createElement("canvas")
      sample.width = columns; sample.height = rows
      const sampler = sample.getContext("2d", { willReadFrequently: true })
      if (!sampler) return
      const scale = fit === "contain" ? Math.min(width / image.naturalWidth, height / image.naturalHeight) : Math.max(columns / image.naturalWidth, rows / image.naturalHeight)
      const w = image.naturalWidth * scale / (fit === "contain" ? cell : 1), h = image.naturalHeight * scale / (fit === "contain" ? row : 1)
      sampler.drawImage(image, (columns - w) / 2, (rows - h) / 2, w, h)
      const data = sampler.getImageData(0, 0, columns, rows).data
      const glyphs = " .:-=+*#%@"
      context.fillStyle = "#ffffff"
      context.font = `${Math.max(1, Math.min(cell, row))}px monospace`
      context.textAlign = "center"; context.textBaseline = "middle"
      for (let y = row / 2, iy = 0; y < height; y += row, iy++) for (let x = cell / 2, ix = 0; x < width; x += cell, ix++) {
        const at = (iy * columns + ix) * 4
        const light = (data[at] * 0.2126 + data[at + 1] * 0.7152 + data[at + 2] * 0.0722) / 255
        const value = Math.sin(ix * 269.5 + iy * 183.3 + 19) * 43758.5453
        const distance = Math.min(1, Math.hypot((x - width / 2) / (width / 2), (y - height / 2) / (height / 2)))
        if (value - Math.floor(value) < 1 - distance) {
          const dx = Math.round(cell * dpr / 2 - dpr / 2) / dpr
          const dy = Math.round(row * dpr / 2 - dpr / 2) / dpr
          context.fillRect(x - cell / 2 + dx, y - row / 2 + dy, 1, 1)
        }
        if (light > 0.08) context.fillText(glyphs[Math.min(glyphs.length - 1, Math.floor(light * glyphs.length))], x, y)
      }
    }
    image.onload = render
    image.src = src
    const observer = new ResizeObserver(render)
    observer.observe(box)
    return () => { cancelled = true; observer.disconnect(); image.onload = null }
  }, [src, fit])

  return <canvas ref={ref} className="featured-card-ascii" role="img" aria-label={label} />
}
