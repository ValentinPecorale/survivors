import { useEffect, type RefObject } from "react"
import { useGradientSettings, type GradientSettings } from "./gradient-settings"

/** The video field's original six-column width, before the final video expands to the viewport. */
export function aboutVideoGridWidth() {
  const section = document.querySelector<HTMLElement>(".about-traits")
  if (!section) {
    const root = getComputedStyle(document.documentElement)
    const margin = parseFloat(root.getPropertyValue("--page-margin")) || 32, gap = parseFloat(root.getPropertyValue("--page-gutter")) || 20
    const width = document.documentElement.clientWidth
    return Math.max(1, window.matchMedia("(max-width: 700px)").matches ? width - margin * 2 : (width - margin * 2 - gap) / 2)
  }
  const style = getComputedStyle(section)
  const columns = style.gridTemplateColumns.split(/\s+/).map(parseFloat).filter(Number.isFinite)
  const gap = parseFloat(style.columnGap) || 0
  if (window.matchMedia("(max-width: 700px)").matches || columns.length < 6) return Math.max(1, section.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0))
  return columns.slice(0, 6).reduce((sum, width) => sum + width, 0) + gap * 5
}

/** The dot grid's tile: one dot in a tiny canvas, sized in whole DEVICE pixels (see the note in featured-projects.tsx). */
export function dotTile(g: GradientSettings, cardWidth: number) {
  const dpr = window.devicePixelRatio || 1
  const cellW = Math.max(2, cardWidth / g.dotsColumns), cellH = cellW * g.dotsRatio
  const w = Math.max(2, Math.round(cellW * dpr)), h = Math.max(2, Math.round(cellH * dpr))
  const variation = g.gridOpacityVariation || 0, repeat = variation > 0 ? 16 : 1
  const canvas = document.createElement("canvas"); canvas.width = w * repeat; canvas.height = h * repeat
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  const [r, gr, bl] = [1, 3, 5].map(i => parseInt(g.dotsColor.slice(i, i + 2), 16))
  ctx.fillStyle = `rgb(${r},${gr},${bl})`
  const d = g.dotsSize * dpr
  for (let y = 0; y < repeat; y++) for (let x = 0; x < repeat; x++) {
    const value = Math.sin(x * 91.7 + y * 247.3 + 19) * 43758.5453
    ctx.globalAlpha = g.dotsOpacity * (1 - variation * (value - Math.floor(value)))
    ctx.fillRect(x * w + Math.round(w / 2 - d / 2), y * h + Math.round(h / 2 - d / 2), d, d)
  }
  return { url: canvas.toDataURL(), w: w / dpr, h: h / dpr, repeat }
}

/**
 * The same dot grid for any page: publishes --strip-dots (fully opaque tile, to mask a gradient), --grey-dots (the footer tile), --dot-w and --dot-h on `target`, computed for a card-wide cell
 * (the width of one of the two Featured Projects cards, so the pitch is identical everywhere). Rebuilt on resize, zoom and panel changes.
 */
export function useDotGrid(target: RefObject<HTMLElement | null>) {
  const { dotsColumns, dotsRatio, dotsSize, ftDotsColor, ftDotsOpacity, ftDotsSize, gridOpacityVariation, aboutDotColumns, aboutDotRatio, aboutGridSize, aboutGridColor, aboutGridOpacity, nextGridVariation } = useGradientSettings()
  useEffect(() => {
    const el = target.current
    if (!el) return
    let query: MediaQueryList | null = null
    const build = () => {
      query?.removeEventListener("change", build)
      query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
      query.addEventListener("change", build)
      const root = getComputedStyle(document.documentElement)
      const margin = parseFloat(root.getPropertyValue("--page-margin")) || 32, gutter = parseFloat(root.getPropertyValue("--page-gutter")) || 20
      const phone = window.matchMedia("(max-width: 700px)").matches
      const card = phone ? document.documentElement.clientWidth - 2 * margin : (document.documentElement.clientWidth - 2 * margin - gutter) / 2
      // The layout unit (--dot-w × --dot-h: the footer's text bands are whole numbers of these rows) comes from the grid's own cell shape...
      const tile = card > 0 ? dotTile({ dotsColor: "#FFFFFF", dotsOpacity: 1, dotsColumns, dotsRatio, dotsSize } as GradientSettings, card) : null
      // ...but the dots themselves are painted on SQUARE cells, half a layout row apart, so every grid on the site (cards, footer, rules) shows the same dense grid.
      const square = card > 0 ? dotTile({ dotsColor: "#FFFFFF", dotsOpacity: 1, dotsColumns, dotsRatio: 1, dotsSize, gridOpacityVariation } as GradientSettings, card) : null
      // The plain grid of the footer (its dot colour and opacity from the panel; the designs use #8E8E8E), for fields that do not carry a gradient.
      // A service page's plates are drawn like it (Figma 406:509: single 1px dots, evenly lit, about 6px apart).
      const footer = el.matches(".site-footer, .service-page, .work-showcase, .home-feed, .project-page, .lever-button, .sky-contact-form, .survivors-footer, .project-detail")
      const grey = card > 0 ? footer
        ? dotTile({ dotsColor: aboutGridColor, dotsOpacity: aboutGridOpacity, dotsColumns: aboutDotColumns, dotsRatio: aboutDotRatio, dotsSize: aboutGridSize, gridOpacityVariation: nextGridVariation } as GradientSettings, aboutVideoGridWidth())
        : dotTile({ dotsColor: ftDotsColor, dotsOpacity: ftDotsOpacity, dotsColumns, dotsRatio: 1, dotsSize: ftDotsSize, gridOpacityVariation } as GradientSettings, card) : null
      // The same dots, pure white and fully opaque: laid over a footer row while its button is hovered.
      const white = card > 0 ? footer
        ? dotTile({ dotsColor: "#FFFFFF", dotsOpacity: 1, dotsColumns: aboutDotColumns, dotsRatio: aboutDotRatio, dotsSize: aboutGridSize, gridOpacityVariation: nextGridVariation } as GradientSettings, aboutVideoGridWidth())
        : dotTile({ dotsColor: "#FFFFFF", dotsOpacity: 1, dotsColumns, dotsRatio: 1, dotsSize: ftDotsSize, gridOpacityVariation } as GradientSettings, card) : null
      // The dots of a button's strip (Back, footer links, filter markers): the text's own grey, #8E8E8E, solid. Hovered, the white tile above takes over.
      const button = card > 0 && footer
        ? dotTile({ dotsColor: "#8E8E8E", dotsOpacity: 1, dotsColumns: aboutDotColumns, dotsRatio: aboutDotRatio, dotsSize: aboutGridSize, gridOpacityVariation: nextGridVariation } as GradientSettings, aboutVideoGridWidth()) : null
      if (!tile || !square) return
      if (button) el.style.setProperty("--btn-dots", `url(${button.url})`)
      if (white) el.style.setProperty("--white-dots", `url(${white.url})`)
      if (grey) el.style.setProperty("--grey-dots", `url(${grey.url})`)
      if (footer && grey) {
        el.style.setProperty("--footer-dot-pattern-w", `${grey.w * grey.repeat}px`)
        el.style.setProperty("--footer-dot-pattern-h", `${grey.h * grey.repeat}px`)
        // One cell of that grid, for marks sized in whole dots (the 2 × 2 filter markers).
        el.style.setProperty("--grey-dot-w", `${grey.w}px`)
        el.style.setProperty("--grey-dot-h", `${grey.h}px`)
      }
      el.style.setProperty("--strip-dots", `url(${square.url})`)
      el.style.setProperty("--dot-w", `${tile.w}px`)
      el.style.setProperty("--dot-pattern-w", `${square.w * square.repeat}px`)
      el.style.setProperty("--dot-pattern-h", `${square.h * square.repeat}px`)
      // One layout row = exactly two square dot cells, so the painted grid (dot-w × dot-h/2) is the tile at its natural size: whole device pixels, never resampled.
      el.style.setProperty("--dot-h", `${square.h * 2}px`)
    }
    build()
    window.addEventListener("resize", build)
    return () => { window.removeEventListener("resize", build); query?.removeEventListener("change", build) }
  }, [target, dotsColumns, dotsRatio, dotsSize, ftDotsColor, ftDotsOpacity, ftDotsSize, gridOpacityVariation, aboutDotColumns, aboutDotRatio, aboutGridSize, aboutGridColor, aboutGridOpacity, nextGridVariation])
}
