/**
 * Draws a scene with the ASCII cursor reveal: the scene into a target and a small per-cell analysis of it; then the
 * scene to the canvas as usual, with the ASCII laid over it inside the circle round the cursor. See README.md.
 */
import * as THREE from "three"
import { getGradientSettings } from "../gradient-settings"
import { ASCII_CHARSETS, buildAsciiAtlas, loadAsciiFont } from "./ascii-atlas"
import { analysisShader, presentShader, vertexShader } from "./shaders"

/** The helper's name for the page's monospace face. */
const FONT = "mono"

export type RevealFrame = {
  /** The picture's size in CSS px, and device px per CSS px. */
  width: number
  height: number
  ratio: number
  /** The cursor in the picture's own space: 0..1 across and down. It may be outside. */
  cursor: { x: number; y: number }
  /** 0..1: how far the circle has faded in. */
  amount: number
  /** 0..1: the extra lift of the characters right under the cursor. */
  hover: number
}

export function createAsciiReveal(renderer: THREE.WebGLRenderer) {
  // Multisampled for a smooth outline: its coverage is the ASCII's outline too.
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
  const analysisTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  const cursor = new THREE.Vector2()
  const material = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false, transparent: true,
    // Colour: the ASCII over the chrome by the shader's alpha. Coverage: the chrome's own, left as it is.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: {
      image: { value: target.texture }, atlas: { value: null }, analysis: { value: analysisTarget.texture },
      grid: { value: new THREE.Vector2() }, analysisSize: { value: new THREE.Vector2() }, viewport: { value: new THREE.Vector2() }, cursor: { value: cursor },
      atlasSize: { value: new THREE.Vector2() }, atlasPad: { value: new THREE.Vector2() }, atlasInner: { value: new THREE.Vector2() },
      rampCount: { value: 10 }, boldness: { value: 0 }, cellHeight: { value: 12 }, pixelRatio: { value: 1 }, reveal: { value: 0 },
      cursorRadius: { value: 120 }, cursorFeather: { value: 40 },
      blackPoint: { value: 0 }, whitePoint: { value: 0.2 }, inverted: { value: 0 }, sourceColor: { value: 0 },
      breakLevels: { value: 0 }, breakThreshold: { value: 0.06 }, rowWarp: { value: 0 }, tint: { value: new THREE.Color() },
      // The page's own black, under the characters.
      background: { value: new THREE.Color("#0a0a0a") },
    },
    vertexShader, fragmentShader: presentShader,
  })
  const analysis = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader, fragmentShader: analysisShader,
    uniforms: { ...material.uniforms, hoverWhite: { value: 0.12 }, hoverRadius: { value: 120 }, hoverStrength: { value: 0 } },
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  const screen = new THREE.Scene()
  screen.add(quad)
  const flat = new THREE.Camera()

  let atlas: ReturnType<typeof buildAsciiAtlas> | null = null
  let atlasOf = ""
  let fontLoaded = false, disposed = false
  /** The characters' texture for the chosen set, rebuilt when the set changes. */
  const characters = () => {
    const set = getGradientSettings().srCharset
    if (!fontLoaded || disposed || set === atlasOf) return atlas
    atlas?.texture.dispose(); atlas?.featureTexture.dispose()
    atlas = buildAsciiAtlas({ autoSort: true, cellAspect: 0, chars: ASCII_CHARSETS[set as keyof typeof ASCII_CHARSETS] || ASCII_CHARSETS.light, edgeChars: "|/-\\", fontFamily: FONT, fontWeight: 400 })
    atlasOf = set
    return atlas
  }
  // The characters are drawn in the page's monospace face, so they wait for it.
  const ready = loadAsciiFont({ fontFamily: FONT, fontWeight: 400 }).then(() => { fontLoaded = true; characters() })

  return {
    ready,
    /** Draws to the renderer's canvas. False if the characters are not ready: draw the scene plainly instead. */
    render(scene: THREE.Scene, camera: THREE.Camera, frame: RevealFrame) {
      const atlas = characters()
      if (!atlas || disposed) return false
      const s = getGradientSettings()
      const width = renderer.domElement.width, height = renderer.domElement.height
      if (target.width !== width || target.height !== height) target.setSize(width, height)
      // One character is as wide as on the export's full-screen canvas.
      const cell = window.innerWidth / s.srColumns, cellHeight = Math.max(1, cell / atlas.cellAspect)
      const columns = frame.width / cell, rows = frame.height / cellHeight
      const u = material.uniforms
      u.grid.value.set(columns, rows)
      u.analysisSize.value.set(Math.ceil(columns), Math.ceil(rows))
      analysisTarget.setSize(Math.ceil(columns), Math.ceil(rows))
      u.atlas.value = atlas.texture
      u.atlasSize.value.set(atlas.columns, atlas.rows)
      u.atlasPad.value.set(atlas.padFractionX, atlas.padFractionY)
      u.atlasInner.value.set(atlas.innerFractionX, atlas.innerFractionY)
      u.rampCount.value = atlas.rampCount
      u.cellHeight.value = cellHeight
      u.pixelRatio.value = frame.ratio
      u.viewport.value.set(frame.width, frame.height)
      cursor.set(frame.cursor.x, frame.cursor.y)
      u.reveal.value = frame.amount * s.srStrength
      u.cursorRadius.value = s.srRadius
      u.cursorFeather.value = s.srFeather
      u.boldness.value = s.srBoldness
      u.blackPoint.value = s.srBlack
      u.whitePoint.value = Math.max(s.srBlack + 0.001, s.srWhite)
      u.inverted.value = Number(s.srInvert)
      u.sourceColor.value = Number(s.srColorMode === "source")
      u.tint.value.set(s.srColor)
      u.breakLevels.value = s.srBreakGrid === "off" ? 0 : Math.log2(Number(s.srBreakGrid))
      u.breakThreshold.value = s.srBreakThreshold
      u.rowWarp.value = s.srRowWarp
      analysis.uniforms.hoverWhite.value = s.srHoverWhite
      analysis.uniforms.hoverRadius.value = s.srHoverRadius
      analysis.uniforms.hoverStrength.value = frame.hover

      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, camera)
      renderer.setRenderTarget(analysisTarget)
      quad.material = analysis
      renderer.render(screen, flat)
      quad.material = material
      // The chrome goes straight to the canvas, exactly as without the effect, so its highlights are the same.
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)
      renderer.autoClear = false
      renderer.render(screen, flat)
      renderer.autoClear = true
      return true
    },
    dispose() {
      disposed = true
      target.dispose(); analysisTarget.dispose(); material.dispose(); analysis.dispose(); quad.geometry.dispose()
      atlas?.texture.dispose(); atlas?.featureTexture.dispose()
    },
  }
}
