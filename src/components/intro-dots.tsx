"use client"

import { useEffect, useRef } from "react"
import { useGradientSettings } from "./gradient-settings"

/**
 * The intro's video slots: the site's own dot grid (the same cell, dot colour, size, opacity and random fade as the page
 * grid, dot-grid.ts), thinned from the centre outward by the panel's Center falloff, and the clip, covering the slot,
 * drawn on it as ASCII glyphs from " .:-=+*#%@" by brightness, one glyph per cell of that grid (--grey-dot-w / -h), for every cell brighter than the black point; the white point and above get the densest glyph
 * (both in the panel: About videos → Intro · videos).
 *
 * Cost: each frame is composed straight into one pixel buffer and painted once. The dot grid is a fixed alpha layer
 * (built per size); each glyph is pre-rendered once as an alpha stamp the size of a cell; a frame copies the grid and
 * stamps the glyphs, then putImageData. No per-cell fillText or drawImage. It redraws only when the video has a new frame
 * (at most ~30fps), only while the slot is on screen; reduced motion holds one frame.
 *
 * The source may also be a picture (png, webp, jpg): drawn once, and again when the size or a setting changes, with the
 * same grid and glyphs. Its tuning is its own set in the panel (Intro tab → Testimonial portrait): black and white points,
 * gain, midtone lift, the bright reference, which part of a taller picture shows, and the grid's centre falloff.
 */
const CONFIG = {
  columns: 100,
  dotSize: 1,
  ratio: 0.8,
  opacity: 0.45,
  density: 1,
  radial: 0.1,
  opacityVariation: 0,
  glyphs: " .:-=+*#%@",
  frameMs: 33,
} as const

type Layout = { width: number; height: number; dpr: number; cw: number; ch: number; columns: number; rows: number; pw: number; ph: number }

const IS_PICTURE = /\.(png|webp|jpe?g|avif|gif)(\?.*)?$/i

/**
 * x, y: where a video sits in the box as a % (50 = centred). zoom: the source's own size inside the box as a % (a video's; a picture's is the portrait setting). width: the box's width as a % of its column. height: its height as a % of what the source's own proportions give at that
 * width (below 100 the source covers the box, cropped top and bottom).
 */
export function IntroDots({ src, label, width = 100, height = 100, zoom = 100, x = 50, y = 50 }: { src: string; label: string; width?: number; height?: number; zoom?: number; x?: number; y?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const picture = useRef<HTMLImageElement>(null)
  const isPicture = IS_PICTURE.test(src)
  // Black / white points from the panel (About videos → Intro · videos); a change redraws at once, also while paused.
  // A picture (the testimonial portrait) has its own set: Intro tab → Testimonial portrait.
  const g = useGradientSettings()
  const { aboutGridColor, aboutGridOpacity, aboutGridSize, nextGridVariation } = g
  const black = isPicture ? g.portraitBlack : g.introBlack, white = isPicture ? g.portraitWhite : g.introWhite, falloff = isPicture ? g.portraitFalloff : g.introFalloff
  const levels = useRef({ black, white })
  const look = useRef({ falloff, color: aboutGridColor, opacity: aboutGridOpacity, size: aboutGridSize, variation: nextGridVariation })
  // What only a picture needs (it is ignored for a video).
  const tune = useRef({ gain: g.portraitGain, lift: g.portraitLift, reference: g.portraitReference, focus: g.portraitFocus, zoom: g.portraitZoom / 100, color: g.portraitColor, opacity: g.portraitOpacity })
  const size = useRef({ width, height, zoom, x, y })
  const redraw = useRef(() => {})
  useEffect(() => { size.current = { width, height, zoom, x, y }; redraw.current() }, [width, height, zoom, x, y])
  useEffect(() => { levels.current = { black, white }; redraw.current() }, [black, white])
  useEffect(() => { look.current = { falloff, color: aboutGridColor, opacity: aboutGridOpacity, size: aboutGridSize, variation: nextGridVariation }; redraw.current() }, [falloff, aboutGridColor, aboutGridOpacity, aboutGridSize, nextGridVariation])
  useEffect(() => { tune.current = { gain: g.portraitGain, lift: g.portraitLift, reference: g.portraitReference, focus: g.portraitFocus, zoom: g.portraitZoom / 100, color: g.portraitColor, opacity: g.portraitOpacity }; redraw.current() }, [g.portraitGain, g.portraitLift, g.portraitReference, g.portraitFocus, g.portraitZoom, g.portraitColor, g.portraitOpacity])

  useEffect(() => {
    const out = canvas.current, still = picture.current, movie = video.current, box = out?.parentElement
    const context = out?.getContext("2d")
    if (!out || !(still || movie) || !box || !context) return
    // The source: a video (played) or a picture (drawn). Its size and whether it has anything to draw yet.
    const source: CanvasImageSource = (still ?? movie)!
    const ready = () => still ? still.complete && still.naturalWidth > 0 : !!movie && movie.readyState >= 2 && movie.videoWidth > 0
    const sourceWidth = () => still ? still.naturalWidth : movie!.videoWidth
    const sourceHeight = () => still ? still.naturalHeight : movie!.videoHeight
    const middle = document.createElement("canvas")
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const sampler = document.createElement("canvas"), sample = sampler.getContext("2d", { willReadFrequently: true })!
    let visible = false, raf = 0, videoFrame = 0, last = 0
    let built: { key: string; l: Layout; base: Uint8ClampedArray; stamps: Uint8ClampedArray[]; image: ImageData } | null = null
    const hash = (ix: number, iy: number, n: number, m: number) => { const z = Math.sin(ix * n + iy * m + 19) * 43758.5453; return z - Math.floor(z) }


    const layout = (): Layout => {
      const width = box.clientWidth, height = box.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2)
      // The page grid's cell (dot-grid.ts publishes it); the config's 100 columns only if it is missing.
      const style = getComputedStyle(box), base = Math.max(2, width / CONFIG.columns)
      const cellW = parseFloat(style.getPropertyValue("--grey-dot-w")) || base, cellH = parseFloat(style.getPropertyValue("--grey-dot-h")) || base * CONFIG.ratio
      const cw = cellW * dpr, ch = cellH * dpr
      const pw = Math.round(width * dpr), ph = Math.round(height * dpr)
      return { width, height, dpr, cw, ch, columns: Math.ceil(pw / cw), rows: Math.ceil(ph / ch), pw, ph }
    }

    /** Per size and look: the grid as a full RGBA layer (copied under every frame), one alpha stamp per glyph, the frame buffer. */
    const build = (l: Layout) => {
      const v = look.current
      const key = `${l.pw}x${l.ph}:${l.cw}x${l.ch}:${v.falloff}:${v.color}:${v.opacity}:${v.size}:${v.variation}`
      if (built?.key === key) return built
      const [r, gr, b] = [1, 3, 5].map(i => parseInt(v.color.slice(i, i + 2), 16) || 255)
      const base = new Uint8ClampedArray(l.pw * l.ph * 4)
      for (let i = 0; i < base.length; i += 4) { base[i] = 255; base[i + 1] = 255; base[i + 2] = 255 }
      const dot = Math.max(1, Math.round(v.size * l.dpr))
      for (let iy = 0; iy < l.rows; iy++) for (let ix = 0; ix < l.columns; ix++) {
        const cx = (ix + 0.5) * l.cw, cy = (iy + 0.5) * l.ch
        // Center falloff: the farther from the middle, the likelier a dot is left out (the config's radial thinning).
        const distance = Math.min(1, Math.hypot((cx - l.pw / 2) / (l.pw / 2), (cy - l.ph / 2) / (l.ph / 2)))
        if (hash(ix, iy, 269.5, 183.3) >= 1 - v.falloff * distance) continue
        const alpha = Math.round(255 * v.opacity * (1 - v.variation * hash(ix, iy, 91.7, 247.3)))
        const x0 = Math.round(cx - dot / 2), y0 = Math.round(cy - dot / 2)
        for (let y = Math.max(0, y0); y < y0 + dot && y < l.ph; y++) for (let x = Math.max(0, x0); x < x0 + dot && x < l.pw; x++) {
          const p = (y * l.pw + x) * 4
          base[p] = r; base[p + 1] = gr; base[p + 2] = b; base[p + 3] = alpha
        }
      }
      // Glyph stamps: each glyph rasterised once into a cell, kept as alpha at the configured opacity.
      const sw = Math.ceil(l.cw), sh = Math.ceil(l.ch)
      const glyph = document.createElement("canvas"); glyph.width = sw; glyph.height = sh
      const g = glyph.getContext("2d", { willReadFrequently: true })!
      g.font = `${Math.max(1, Math.min(l.cw, l.ch))}px monospace`
      g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff"
      const stamps = Array.from(CONFIG.glyphs, char => {
        g.clearRect(0, 0, sw, sh)
        g.fillText(char, sw / 2, sh / 2)
        const pixels = g.getImageData(0, 0, sw, sh).data, stamp = new Uint8ClampedArray(sw * sh)
        for (let i = 0; i < stamp.length; i++) stamp[i] = Math.round(pixels[i * 4 + 3] * CONFIG.opacity)
        return stamp
      })
      const image = new ImageData(l.pw, l.ph)
      for (let i = 0; i < image.data.length; i += 4) { image.data[i] = 255; image.data[i + 1] = 255; image.data[i + 2] = 255 }
      built = { key, l, base, stamps, image }
      return built
    }

    const draw = () => {
      // A picture or a video keeps its own proportions: the box takes the source's aspect ratio (its width stays, the height
      // follows), so nothing is cropped or stretched at Image size 100.
      if (ready()) {
        const aspect = sourceWidth() / sourceHeight() / (size.current.height / 100)
        const fit = aspect.toFixed(4)
        if (box.dataset.ratio !== fit) { box.dataset.ratio = fit; box.style.aspectRatio = String(aspect) }
        const wide = `${size.current.width}%`
        if (box.style.width !== wide) box.style.width = wide
      }
      const l = layout()
      if (!l.width || !l.height) return
      if (out.width !== l.pw || out.height !== l.ph) { out.width = l.pw; out.height = l.ph }
      const { base, stamps, image } = build(l)
      // The glyphs' colour: a picture's is chosen in the panel (Testimonial portrait → Dot color), a video's is white.
      const lit = still ? [1, 3, 5].map(i => parseInt(tune.current.color.slice(i, i + 2), 16) || 0) : [255, 255, 255]
      const litOpacity = still ? tune.current.opacity / CONFIG.opacity : 1 // the stamps are kept at CONFIG.opacity, so the slider reads true: 1 is a full-strength dot
      const data = image.data
      data.set(base)
      if (ready()) {
        // The source covers the slot (like object-fit: cover), one sample per cell.
        if (sampler.width !== l.columns || sampler.height !== l.rows) { sampler.width = l.columns; sampler.height = l.rows }
        // The source is scaled in pixels, then counted in cells: the grid's cells are not square (wider than tall), so scaling it
        // in cells would stretch it sideways. The box has the source's aspect ratio, so at zoom 1 it fits exactly.
        const pixelScale = Math.max(l.pw / sourceWidth(), l.ph / sourceHeight()) * (still ? tune.current.zoom : size.current.zoom / 100)
        const w = sourceWidth() * pixelScale / l.cw, h = sourceHeight() * pixelScale / l.ch
        const scale = w / sourceWidth()
        // A video's position is an offset from the centre, as a % of the box (so it moves even when it fills the box): 50 = centred.
        const left = (l.columns - w) / 2 + (still ? 0 : (size.current.x - 50) / 100 * l.columns), top = (l.rows - h) * (still ? tune.current.focus : 0.5) + (still ? 0 : (size.current.y - 50) / 100 * l.rows)
        if (still && scale < 0.25) {
          // A big picture to a few cells: through a mid-size canvas first, so no dot is skipped by the shrink.
          const mw = Math.ceil(w * 4), mh = Math.ceil(h * 4)
          if (middle.width !== mw || middle.height !== mh) { middle.width = mw; middle.height = mh }
          const m = middle.getContext("2d")!
          m.imageSmoothingQuality = "high"; m.clearRect(0, 0, mw, mh); m.drawImage(source, 0, 0, mw, mh)
          sample.imageSmoothingQuality = "high"; sample.clearRect(0, 0, l.columns, l.rows); sample.drawImage(middle, left, top, w, h)
        } else { sample.clearRect(0, 0, l.columns, l.rows); sample.drawImage(source, left, top, w, h) }
        const pixels = sample.getImageData(0, 0, l.columns, l.rows).data
        // A picture is normalised first: its brightest 1% of cells (the 99th percentile) count as full brightness, so a picture
        // of small dots (a low average per cell) reaches the same range a video does, then its midtones are lifted (square root:
        // a cell at a quarter of that becomes half). A video is taken as shot.
        const brightness = (i: number) => (pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722) / 255 * pixels[i + 3] / 255 // times its opacity: dots on transparent stay white while their cover thins
        let normal = 1
        if (still) {
          const histogram = new Uint32Array(256); let count = 0
          for (let i = 0; i < pixels.length; i += 4) { const v = brightness(i); if (v > 0.002) { histogram[Math.min(255, Math.floor(v * 255))]++; count++ } }
          let seen = 0, bin = 255
          for (; bin > 0; bin--) { seen += histogram[bin]; if (seen >= count * tune.current.reference / 100) break }
          normal = 1 / Math.max(0.02, (bin + 1) / 255)
        }
        for (let iy = 0; iy < l.rows; iy++) for (let ix = 0; ix < l.columns; ix++) {
          const i = (iy * l.columns + ix) * 4, light = Math.min(1, still ? tune.current.gain * Math.pow(Math.min(1, normal * brightness(i)), tune.current.lift) : brightness(i))
          const { black, white } = levels.current
          if (light <= black) continue
          const level = Math.min(1, (light - black) / Math.max(0.01, white - black))
          const stamp = stamps[Math.min(stamps.length - 1, Math.max(1, Math.floor(level * stamps.length)))]
          // Cell origins follow the grid's fractional pitch (rounded per cell), so glyphs stay centred on its dots.
          const x0 = Math.round(ix * l.cw), y0 = Math.round(iy * l.ch), sw = Math.ceil(l.cw), sh = Math.ceil(l.ch)
          for (let sy = 0; sy < sh; sy++) {
            const y = y0 + sy
            if (y >= l.ph) break
            let p = (y * l.pw + x0) * 4 + 3, s = sy * sw
            for (let sx = 0; sx < sw && x0 + sx < l.pw; sx++, p += 4, s++) { const a = Math.min(255, stamp[s] * litOpacity); if (a > data[p]) { data[p - 3] = lit[0]; data[p - 2] = lit[1]; data[p - 1] = lit[2]; data[p] = a } }
          }
        }
      }
      context.putImageData(image, 0, 0)
    }

    const stop = () => {
      cancelAnimationFrame(raf); raf = 0
      if (movie && videoFrame && "cancelVideoFrameCallback" in movie) movie.cancelVideoFrameCallback(videoFrame)
      videoFrame = 0
    }
    // Redraw once per new video frame, at most every frameMs.
    const tick = (now: number) => {
      raf = 0; videoFrame = 0
      if (now - last >= CONFIG.frameMs) { last = now; draw() }
      if (!movie || movie.paused) return
      if ("requestVideoFrameCallback" in movie) videoFrame = movie.requestVideoFrameCallback(tick)
      else raf = requestAnimationFrame(tick)
    }
    const sync = () => {
      if (!movie) { draw(); return } // a picture has nothing to play
      const run = visible && !document.hidden && !reduced.matches
      if (run) void movie.play().then(() => { if (!raf && !videoFrame) tick(performance.now()) }).catch(() => {})
      else { movie.pause(); stop(); draw() }
    }
    redraw.current = draw
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync() })
    seen.observe(box)
    const resize = new ResizeObserver(() => draw())
    resize.observe(box)
    const loaded = still ? "load" : "loadeddata"
    ;(still ?? movie)!.addEventListener(loaded, draw)
    if (still?.complete) draw() // already loaded (cached): its load event will not come
    document.addEventListener("visibilitychange", sync)
    reduced.addEventListener("change", sync)
    return () => {
      stop(); seen.disconnect(); resize.disconnect()
      ;(still ?? movie)!.removeEventListener(loaded, draw)
      document.removeEventListener("visibilitychange", sync)
      reduced.removeEventListener("change", sync)
      movie?.pause()
      redraw.current = () => {}
    }
  }, [src])

  return <>
    {isPicture
      // eslint-disable-next-line @next/next/no-img-element
      ? <img ref={picture} src={src} alt="" style={{ display: "none" }} />
      : <video ref={video} src={src} muted loop playsInline preload="auto" style={{ display: "none" }} />}
    <canvas ref={canvas} role="img" aria-label={label} style={{ display: "block", width: "100%", height: "100%" }} />
  </>
}
