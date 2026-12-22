"use client"

/**
 * A video drawn as a dot matrix, with the settings of the supplied DotText code (editable in the panel: About videos).
 * That code puts a dot on its lattice wherever its picture is opaque; this footage is opaque everywhere (it is shot on
 * black), so here a dot is drawn wherever the frame is brighter than a set level, over a faint grid of every point of
 * the lattice. Without a `src` it is a placeholder: the grid alone.
 */
import { useEffect, useRef } from "react"
import { getGradientSettings, useGradientSettings } from "./gradient-settings"
import { hiddenUnderPinned } from "./pinned-cover"
import { drawDotsOnGpu } from "./dot-renderer"

export function DotVideo({ src, label, running, backgroundGrid = true, gain = 1, cardPitch = false, fit = "cover", onPageGrid = false, travel = 0, levels, speed, onCross }: { src?: string; label: string; /** false = hold the frame (the slot is covered). */ running: boolean; backgroundGrid?: boolean; /** Brightness multiplier before the dot threshold, for footage darker than the rest (1 = as shot). */ gain?: number; /** Use the Featured Work card's dot pitch (half the content width / columns) instead of this box's width / columns: a narrow box then gets fewer, larger cells, matching the cards. */ cardPitch?: boolean; /** "cover" fills the box and crops (default); "contain" shows the whole frame, the grid still filling the box. */ fit?: "cover" | "contain"; /** Draw only the subject, as glyphs, one per cell of the page's own CSS dot grid behind it (--grey-dot-w / -h, from its top-left): no grid of its own, no falloff. */ onPageGrid?: boolean; /** Seconds for the frame to cross the box from left to right, entering and leaving off the edges, then again (0 = it stays put). It moves in whole cells, so the picture stays on the grid. Off for reduced motion. */ travel?: number; /** Black and white points (0..1 of the lifted brightness) for the glyphs, in place of the shared threshold: darker than `black` shows nothing; `white` and above is the densest glyph. */ levels?: { black: number; white: number }; /** A speed multiplier read every frame (1 = as shot): scales both the crossing and the clip's own playback. */ speed?: () => number; /** Called each time a travelling frame has fully left the box on the right. */ onCross?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wanted = useRef(running)
  const sync = useRef(() => {})
  const redraw = useRef(() => {})
  // A change in the panel redraws at once, also while the video is held on one frame.
  const { aboutDotColumns, aboutDotSize, aboutDotRatio, aboutDotColor, aboutDotOpacity, aboutDotThreshold, aboutDotZoom, aboutDotFocusX, aboutDotFocusY, aboutGridColor, aboutGridOpacity, aboutGridSize, aboutGridFalloff, gridOpacityVariation } = useGradientSettings()
  useEffect(() => { redraw.current() }, [aboutGridColor, aboutGridOpacity, aboutGridSize, aboutGridFalloff, gridOpacityVariation, aboutDotColumns, aboutDotSize, aboutDotRatio, aboutDotColor, aboutDotOpacity, aboutDotThreshold, aboutDotZoom, aboutDotFocusX, aboutDotFocusY])
  useEffect(() => { wanted.current = running; sync.current() }, [running])
  const speedRef = useRef(speed), crossRef = useRef(onCross)
  useEffect(() => { speedRef.current = speed; crossRef.current = onCross }, [speed, onCross])
  const levelsRef = useRef(levels)
  useEffect(() => { levelsRef.current = levels; redraw.current() }, [levels?.black, levels?.white]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const canvas = canvasRef.current, box = canvas?.parentElement, context = canvas?.getContext("2d")
    if (!canvas || !box || !context) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    // One pixel per lattice point: the browser picks the frame's pixel under each dot, and only those are read back.
    const sample = document.createElement("canvas"), sampler = sample.getContext("2d", { willReadFrequently: true })!
    const video = src ? document.createElement("video") : null
    let visible = false, frame = 0, videoFrame = 0, check = 0
    // Travel runs on its own clock, so speed can change mid-crossing: progress 0 = just off the left edge, 1 = just off the right.
    let travelProgress = 0, travelTick = 0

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
      const page = document.documentElement.clientWidth
      const reference = cardPitch ? (page <= 700 ? page - 40 : (page - 68) / 2) : width
      const pageCell = onPageGrid ? [parseFloat(getComputedStyle(box).getPropertyValue("--grey-dot-w")), parseFloat(getComputedStyle(box).getPropertyValue("--grey-dot-h"))] : null
      const cell = pageCell?.[0] ? pageCell[0] : Math.max(2, reference / s.aboutDotColumns), row = pageCell?.[1] ? pageCell[1] : cell * s.aboutDotRatio
      const columns = Math.ceil(width / cell - 0.5), rows = Math.ceil(height / row - 0.5)
      if (columns <= 0 || rows <= 0) return
      if (video && video.readyState < 2) return
      // GPU first (dot-renderer.ts: every cell in one shader pass); the CPU drawing below is the fallback without WebGL.
      const fitScale = fit === "contain" ? Math.min : Math.max
      // "contain" always shows the whole frame, so the shared zoom (About videos) does not apply to it.
      const zoom = fit === "contain" ? 1 : s.aboutDotZoom
      const coverScale = video ? fitScale(width / video.videoWidth, height / video.videoHeight) * zoom : 1
      const transition = canvas.dataset.transition
      if (!onPageGrid && drawDotsOnGpu({
        target: context, width, height, pixelWidth, pixelHeight, cell, row, columns, rows, video,
        cover: video ? { scale: coverScale, left: (width - video.videoWidth * coverScale) * s.aboutDotFocusX / 100, top: (height - video.videoHeight * coverScale) * s.aboutDotFocusY / 100 } : { scale: 1, left: 0, top: 0 },
        gain, threshold: s.aboutDotThreshold,
        mode: transition === "out" || transition === "in" ? transition : "none", progress: Number(canvas.dataset.progress) || 0,
        grid: { color: s.aboutGridColor, opacity: backgroundGrid ? s.aboutGridOpacity : 0, size: s.aboutGridSize, falloff: s.aboutGridFalloff, variation: s.gridOpacityVariation },
        dot: { color: s.aboutDotColor, opacity: s.aboutDotOpacity },
      })) return
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      let pixels: Uint8ClampedArray | null = null
      if (video) {
        if (video.readyState < 2) return
        if (sample.width !== columns || sample.height !== rows) { sample.width = columns; sample.height = rows }
        sampler.imageSmoothingEnabled = false
        // At zoom 1 the frame covers the box, like object-fit: cover; focus picks which part of what overflows is
        // shown, like object-position. The sample is the lattice's own area of that.
        const scale = fitScale(width / video.videoWidth, height / video.videoHeight) * zoom
        const framed = video.videoWidth * scale
        // Travelling: from just off the left edge to just off the right, once every `travel` seconds at speed 1, snapped to whole cells.
        if (travel > 0 && !reduced.matches) {
          const now = performance.now(), rate = speedRef.current?.() ?? 1
          if (playing() && travelTick) travelProgress += Math.min(0.1, (now - travelTick) / 1000) / travel * rate
          travelTick = playing() ? now : 0
          if (Math.abs(video.playbackRate - rate) > 0.05) video.playbackRate = rate
          if (travelProgress >= 1) { travelProgress = 0; crossRef.current?.() }
        }
        const left = travel > 0 && !reduced.matches
          ? Math.round((-framed + (width + framed) * travelProgress) / cell) * cell
          : (width - framed) * s.aboutDotFocusX / 100
        const top = fit === "contain" ? (height - video.videoHeight * scale) / 2 : (height - video.videoHeight * scale) * s.aboutDotFocusY / 100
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
        const lifted = (0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2]) * gain
        return levelsRef.current ? lifted / 255 > levelsRef.current.black : lifted > s.aboutDotThreshold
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
      paint(s.aboutGridColor, backgroundGrid && !onPageGrid ? s.aboutGridOpacity : 0, s.aboutGridSize, (i, j) => {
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
          const raw = Math.min(1, (pixels[at] * 0.2126 + pixels[at + 1] * 0.7152 + pixels[at + 2] * 0.0722) * gain / 255)
          const range = levelsRef.current
          const light = range ? Math.min(1, Math.max(0, (raw - range.black) / Math.max(0.01, range.white - range.black))) : raw
          context.fillText(glyphs[Math.min(glyphs.length - 1, Math.floor(light * glyphs.length))], (i + 0.5) * cell, (j + 0.5) * row)
        }
      }
    }

    const playing = () => !!video && !video.paused
    // Redraw once per NEW video frame (the clips run at 24-30fps; a 60fps loop drew every frame twice).
    // Browsers without requestVideoFrameCallback fall back to one draw per display frame.
    const stopLoop = () => {
      cancelAnimationFrame(frame); frame = 0
      if (videoFrame && video && "cancelVideoFrameCallback" in video) video.cancelVideoFrameCallback(videoFrame)
      videoFrame = 0
    }
    const loop = () => {
      frame = 0; videoFrame = 0
      draw()
      if (!playing()) return
      if (video && "requestVideoFrameCallback" in video) videoFrame = video.requestVideoFrameCallback(loop)
      else frame = requestAnimationFrame(loop)
    }
    /** Seen = on screen AND not under a later pinned panel (a covered panel still counts as on screen). */
    const seenNow = () => visible && !hiddenUnderPinned(box)
    /** Play only while the slot can be seen: a hidden video must not decode. */
    const shouldPlay = () => seenNow() && wanted.current && !document.hidden && !reduced.matches
    const update = () => {
      if (!video) { draw(); return }
      if (shouldPlay()) void video.play().then(() => { if (!frame && !videoFrame) loop() }).catch(() => {})
      else { video.pause(); stopLoop(); draw() }
    }
    // Scrolling can cover or uncover the slot without changing its intersection: re-check once per frame while it does.
    const onScroll = () => { if (!check && visible && video) check = requestAnimationFrame(() => { check = 0; if (shouldPlay() !== playing()) update() }) }
    window.addEventListener("scroll", onScroll, { passive: true })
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
      stopLoop(); cancelAnimationFrame(check)
      window.removeEventListener("scroll", onScroll)
      canvas.removeEventListener("dot-transition", draw)
      resize.disconnect()
      seen.disconnect()
      document.removeEventListener("visibilitychange", update)
      reduced.removeEventListener("change", update)
      if (video) { video.pause(); video.removeAttribute("src"); video.load() }
      sync.current = () => {}
      redraw.current = () => {}
    }
  }, [src, backgroundGrid, gain, cardPitch, fit, onPageGrid, travel])

  return <canvas ref={canvasRef} role="img" aria-label={label} />
}
