import { withProjectDefaults } from "../project-defaults"

/**
 * The service models' hover look: the ASCII circle round the cursor and the lean toward it. The values are the supplied
 * export's (see README.md). They live in the design settings store (gradient-settings.ts), so the panel's Services tab
 * edits them, and Save as default, Make site default and Reset treat them like every other setting.
 */
export const defaultRevealSettings = withProjectDefaults("gradient", {
  srEnabled: true,
  // the circle, in CSS px
  srRadius: 392, srFeather: 226, srStrength: 1,
  // timing: ms to cover about 95% of the way to the cursor; seconds to fade in and out (power2.out)
  srFollow: 355, srFadeIn: 0.85, srFadeOut: 1.35,
  // the characters. srColumns is how many fit across the browser window, so it sets their size.
  srColumns: 280, srCharset: "light" as string, srBoldness: 0,
  srColorMode: "monochrome" as "monochrome" | "source", srColor: "#f5f5f0",
  srBlack: 0, srWhite: 0.2, srInvert: false,
  srBreakGrid: "off" as "off" | "2" | "4" | "8" | "16", srBreakThreshold: 0.06, srRowWarp: 0,
  // the brighter spot right under the cursor
  srHover: true, srHoverRadius: 120, srHoverWhite: 0.12,
  // the lean: degrees at the row's edges, and how quickly it follows (the export's damping: higher is quicker)
  srTiltYaw: 20, srTiltPitch: 11.5, srTiltDamping: 4,
})

export const REVEAL_CHARSETS = ["light", "dense", "blocks", "shades", "binary", "boxes", "hatching", "hex", "katakana"]
