"use client"

/**
 * A video drawn as a dot matrix, with the settings of the supplied DotText code (editable in the panel: About videos).
 * That code puts a dot on its lattice wherever its picture is opaque; this footage is opaque everywhere (it is shot on
 * black), so here a dot is drawn wherever the frame is brighter than a set level, over a faint grid of every point of
 * the lattice. Without a `src` it is a placeholder: the grid alone.
 */
import { useEffect, useRef } from "react"
import { getGradientSettings, useGradientSettings } from "./gradient-settings"

export function DotVideo({ src, label, running }: { src?: string; label: string; /** false = hold the frame (the slot is covered). */ running: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wanted = useRef(running)
  const sync = useRef(() => {})
  const redraw = useRef(() => {})
  // A change in the panel redraws at once, also while the video is held on one frame.
  const { aboutDotColumns, aboutDotSize, aboutDotRatio, aboutDotColor, aboutDotOpacity, aboutDotThreshold, aboutDotZoom, aboutDotFocusX, aboutDotFocusY, aboutGridColor, aboutGridOpacity, aboutGridSize, aboutGridFalloff, gridOpacityVariation } = useGradientSettings()
  useEffect(() => { redraw.current() }, [aboutGridColor, aboutGridOpacity, aboutGridSize, aboutGridFalloff, gridOpacityVariation, aboutDotColumns, aboutDotSize, aboutDotRatio, aboutDotColor, aboutDotOpacity, aboutDotThreshold, aboutDotZoom, aboutDotFocusX, aboutDotFocusY])
  useEffect(() => { wanted.current = running; sync.current() }, [running])

  useEffect(() => {
    const canvas = canvasRef.current, box = canvas?.parentElement, context = canvas?.getContext("2d")
    if (!canvas || !box || !context) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    // One pixel per lattice point: the browser picks the frame's pixel under each dot, and only those are read back.
    const sample = document.createElement("canvas"), sampler = sample.getContext("2d", { willReadFrequently: true })!
    const video = src ? document.createElement("video") : null
    let visible = false, frame = 0

    const draw = () => {
      const width = box.clientWidth, height = box.clientHeight
      if (!width || !height) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr)
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight }
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      // No fill: the card behind is the site's own black, so only dots are ever seen.
      context.clearRect(0, 0, width, height)
      const s = getGradientSettings()
      const cell = Math.max(2, width / s.aboutDotColumns), row = cell * s.aboutDotRatio
      const columns = Math.ceil(width / cell - 0.5), rows = Math.ceil(height / row - 0.5)
      if (columns <= 0 || rows <= 0) return
      let pixels: Uint8ClampedArray | null = null
      if (video) {
        if (video.readyState < 2) return
        if (sample.width !== columns || sample.height !== rows) { sample.width = columns; sample.height = rows }
        sampler.imageSmoothingEnabled = false
        // At zoom 1 the frame covers the box, like object-fit: cover; focus picks which part of what overflows is
        // shown, like object-position. The sample is the lattice's own area of that.
        const scale = Math.max(width / video.videoWidth, height / video.videoHeight) * s.aboutDotZoom
        const left = (width - video.videoWidth * scale) * s.aboutDotFocusX / 100, top = (height - video.videoHeight * scale) * s.aboutDotFocusY / 100
        sampler.fillStyle = "#000"
        sampler.fillRect(0, 0, columns, rows)
        sampler.drawImage(video, -left / scale, -top / scale, columns * cell / scale, rows * row / scale, 0, 0, columns, rows)
        pixels = sampler.getImageData(0, 0, columns, rows).data
      }
      /** Fill the lattice points `keep` accepts, all in one path. */
      const paint = (color: string, opacity: number, size: number, keep: (i: number, j: number) => boolean, variation = 0) => {
        if (opacity <= 0) return
        context.fillStyle = color
        if (variation > 0) {
          const paths = Array.from({ length: 16 }, () => new Path2D())
          for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
            if (!keep(i, j)) continue
            const value = Math.sin(i * 91.7 + j * 247.3 + 19) * 43758.5453
            const bin = Math.min(15, Math.floor((value - Math.floor(value)) * 16))
            paths[bin].rect(Math.round((i + 0.5) * cell - size / 2), Math.round((j + 0.5) * row - size / 2), size, size)
          }
          paths.forEach((path, bin) => { context.globalAlpha = opacity * (1 - variation * (bin + 0.5) / 16); context.fill(path) })
          return
        }
        context.globalAlpha = opacity
        context.beginPath()
        for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
          if (keep(i, j)) context.rect(Math.round((i + 0.5) * cell - size / 2), Math.round((j + 0.5) * row - size / 2), size, size)
        }
        context.fill()
      }
      const lit = (i: number, j: number) => {
        if (!pixels) return false
        const at = (j * columns + i) * 4
        return 0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2] > s.aboutDotThreshold
      }
      // The reference removes the outgoing cells, then independently reveals incoming cells.
      const mode = canvas.dataset.transition
      const progress = Number(canvas.dataset.progress) || 0
      const picture = (i: number, j: number) => {
        if (!lit(i, j)) return false
        if (mode !== "out" && mode !== "in") return true
        const value = Math.sin(i * (mode === "out" ? 127.1 : 311.7) + j * (mode === "out" ? 311.7 : 127.1) + 19) * 43758.5453
        const random = value - Math.floor(value)
        return mode === "out" ? random >= progress * 2 : random < (progress - 0.5) * 2
      }
      paint(s.aboutGridColor, s.aboutGridOpacity, s.aboutGridSize, (i, j) => {
        if (picture(i, j)) return false
        const x = (i + 0.5) * cell, y = (j + 0.5) * row
        const distance = Math.min(1, Math.hypot((x - width / 2) / (width / 2), (y - height / 2) / (height / 2)))
        const hash = Math.sin(i * 269.5 + j * 183.3 + 19) * 43758.5453
        return hash - Math.floor(hash) < 1 - s.aboutGridFalloff * distance
      }, s.gridOpacityVariation)
      if (pixels) {
        const glyphs = " .:-=+*#%@"
        context.fillStyle = s.aboutDotColor
        context.globalAlpha = s.aboutDotOpacity
        context.font = `${Math.max(1, Math.min(cell, row))}px monospace`
        context.textAlign = "center"
        context.textBaseline = "middle"
        for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
          if (!picture(i, j)) continue
          const at = (j * columns + i) * 4
          const light = (pixels[at] * 0.2126 + pixels[at + 1] * 0.7152 + pixels[at + 2] * 0.0722) / 255
          context.fillText(glyphs[Math.min(glyphs.length - 1, Math.floor(light * glyphs.length))], (i + 0.5) * cell, (j + 0.5) * row)
        }
      }
    }

    const playing = () => !!video && !video.paused
    const loop = () => { draw(); frame = playing() ? requestAnimationFrame(loop) : 0 }
    /** Play only while the slot is on screen and uncovered: a hidden video must not decode. */
    const update = () => {
      if (!video) { draw(); return }
      if (visible && wanted.current && !document.hidden && !reduced.matches) void video.play().then(() => { if (!frame) loop() }).catch(() => {})
      else { video.pause(); cancelAnimationFrame(frame); frame = 0; draw() }
    }
    sync.current = update
    redraw.current = draw
    if (video) {
      video.muted = true
      video.loop = true
      video.playsInline = true
      video.preload = "auto"
      video.src = src!
      // With reduced motion the video holds one frame, a second in, where the bird is in view.
      video.addEventListener("loadeddata", () => { if (reduced.matches) video.currentTime = 1; update() })
      video.addEventListener("seeked", draw)
    }
    canvas.addEventListener("dot-transition", draw)
    const resize = new ResizeObserver(draw)
    resize.observe(box)
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update() })
    seen.observe(box)
    document.addEventListener("visibilitychange", update)
    reduced.addEventListener("change", update)
    return () => {
      cancelAnimationFrame(frame)
      canvas.removeEventListener("dot-transition", draw)
      resize.disconnect()
      seen.disconnect()
      document.removeEventListener("visibilitychange", update)
      reduced.removeEventListener("change", update)
      if (video) { video.pause(); video.removeAttribute("src"); video.load() }
      sync.current = () => {}
      redraw.current = () => {}
    }
  }, [src])

  return <canvas ref={canvasRef} role="img" aria-label={label} />
}
