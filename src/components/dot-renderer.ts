/**
 * The dot-matrix video treatment (dot-video.tsx) on the GPU. ONE WebGL context for every dot video on the page.
 *
 * The CPU version read each frame back (getImageData) and drew every cell with its own fillText / rect call: a full
 * card was ~9,000 canvas commands per video frame, the costliest thing on the page. Here one fragment shader does all
 * cells at once: it samples the video at the cell centre, applies the threshold (and gain), the dissolve mask, and draws
 * either the glyph (from a pre-rendered glyph texture) or the faint background grid dot, with the same falloff and
 * opacity variation. The picture is copied into the video's own 2D canvas, so layout and compositing are unchanged.
 *
 * Same lattice, same hashes, same colours as the CPU path; the CPU path stays as the fallback without WebGL.
 */

const vertex = `attribute vec2 position;
void main() { gl_Position = vec4(position, 0., 1.); }`

const fragment = `precision highp float;
uniform vec2 uPixel;          // drawn area in device px
uniform float uScale;         // device px per css px
uniform vec2 uSize;           // box in css px
uniform vec2 uCell;           // cell width, row height (css px)
uniform vec2 uGrid;           // columns, rows
uniform float uHasVideo;
uniform sampler2D uVideo;
uniform vec2 uVideoSize;
uniform vec3 uCover;          // scale, left, top (css px)
uniform float uGain;
uniform float uThreshold;     // 0..255
uniform float uMode;          // 0 none, 1 out, 2 in
uniform float uProgress;
uniform vec3 uGridColor;
uniform float uGridOpacity;
uniform float uGridSize;
uniform float uFalloff;
uniform float uVariation;
uniform vec3 uDotColor;
uniform float uDotOpacity;
uniform sampler2D uAtlas;     // 16 square slots in a row; slot g holds glyph g, drawn at 1/1.6 of the slot
float rnd(vec2 ij, vec2 k) { return fract(sin(ij.x * k.x + ij.y * k.y + 19.) * 43758.5453); }
void main() {
  vec2 p = vec2(gl_FragCoord.x, uPixel.y - gl_FragCoord.y) / uScale;
  vec2 ij = floor(p / uCell);
  if (ij.x >= uGrid.x || ij.y >= uGrid.y) { gl_FragColor = vec4(0.); return; }
  vec2 center = (ij + .5) * uCell;
  vec3 rgb = vec3(0.);
  bool lit = false;
  if (uHasVideo > .5) {
    vec2 uv = (center - uCover.yz) / uCover.x / uVideoSize;
    if (uv.x >= 0. && uv.y >= 0. && uv.x <= 1. && uv.y <= 1.) rgb = texture2D(uVideo, uv).rgb * 255.;
    lit = dot(rgb, vec3(.299, .587, .114)) * uGain > uThreshold;
  }
  // The dissolve: the outgoing picture's cells drop out at random, then the incoming one's cells arrive at random.
  if (lit && uMode > .5) lit = uMode < 1.5 ? rnd(ij, vec2(127.1, 311.7)) >= uProgress * 2. : rnd(ij, vec2(311.7, 127.1)) < (uProgress - .5) * 2.;
  vec4 color = vec4(0.);
  if (lit) {
    float light = min(1., dot(rgb, vec3(.2126, .7152, .0722)) * uGain / 255.);
    float glyph = min(9., floor(light * 10.));
    float slot = min(uCell.x, uCell.y) * 1.6;
    vec2 local = (p - center) / slot + .5;
    if (glyph > 0. && local.x >= 0. && local.y >= 0. && local.x <= 1. && local.y <= 1.)
      color = vec4(uDotColor, texture2D(uAtlas, vec2((glyph + local.x) / 16., local.y)).a * uDotOpacity);
  } else if (uGridOpacity > 0.) {
    float distance = min(1., length((center - uSize * .5) / (uSize * .5)));
    if (rnd(ij, vec2(269.5, 183.3)) < 1. - uFalloff * distance) {
      vec2 corner = floor(center - uGridSize * .5 + .5);
      if (p.x >= corner.x && p.y >= corner.y && p.x < corner.x + uGridSize && p.y < corner.y + uGridSize) {
        float bin = min(15., floor(rnd(ij, vec2(91.7, 247.3)) * 16.));
        color = vec4(uGridColor, uGridOpacity * (uVariation > 0. ? 1. - uVariation * (bin + .5) / 16. : 1.));
      }
    }
  }
  gl_FragColor = vec4(color.rgb * color.a, color.a);
}`

export type DotFrame = {
  target: CanvasRenderingContext2D
  /** Box in css px and the canvas size in device px. */
  width: number; height: number; pixelWidth: number; pixelHeight: number
  cell: number; row: number; columns: number; rows: number
  video: HTMLVideoElement | null
  /** Cover mapping of the frame onto the box (css px). */
  cover: { scale: number; left: number; top: number }
  gain: number; threshold: number
  mode: "none" | "out" | "in"; progress: number
  grid: { color: string; opacity: number; size: number; falloff: number; variation: number }
  dot: { color: string; opacity: number }
}

type Renderer = { gl: WebGLRenderingContext; canvas: HTMLCanvasElement; uniforms: Record<string, WebGLUniformLocation | null>; video: WebGLTexture }

let renderer: Renderer | null | undefined
let lost = false

const rgb = (hex: string) => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)

function create(): Renderer | null {
  const canvas = document.createElement("canvas")
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" })
  if (!gl) return null
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source); gl.compileShader(shader)
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null
  }
  const vs = compile(gl.VERTEX_SHADER, vertex), fs = compile(gl.FRAGMENT_SHADER, fragment), program = gl.createProgram()
  if (!vs || !fs || !program) return null
  gl.attachShader(program, vs); gl.attachShader(program, fs); gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const location = gl.getAttribLocation(program, "position")
  gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0)
  const names = ["uPixel", "uScale", "uSize", "uCell", "uGrid", "uHasVideo", "uVideo", "uVideoSize", "uCover", "uGain", "uThreshold", "uMode", "uProgress", "uGridColor", "uGridOpacity", "uGridSize", "uFalloff", "uVariation", "uDotColor", "uDotOpacity", "uAtlas"]
  const uniforms = Object.fromEntries(names.map(name => [name, gl.getUniformLocation(program, name)]))

  // The glyphs, once: 16 square slots of 64px (power of two, so it can be mipmapped and stays crisp when drawn small).
  const atlas = document.createElement("canvas"), slot = 64
  atlas.width = slot * 16; atlas.height = slot
  const context = atlas.getContext("2d")!
  context.fillStyle = "#fff"; context.font = `${slot / 1.6}px monospace`; context.textAlign = "center"; context.textBaseline = "middle"
  " .:-=+*#%@".split("").forEach((glyph, g) => context.fillText(glyph, (g + .5) * slot, slot / 2))
  const atlasTexture = gl.createTexture()
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, atlasTexture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.uniform1i(uniforms.uAtlas, 1)

  const video = gl.createTexture()!
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, video)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.uniform1i(uniforms.uVideo, 0)

  canvas.addEventListener("webglcontextlost", event => { event.preventDefault(); lost = true })
  return { gl, canvas, uniforms, video }
}

/** Draws one frame into `frame.target`. Returns false when the GPU path is unavailable (the caller draws on the CPU). */
export function drawDotsOnGpu(frame: DotFrame) {
  if (renderer === undefined) renderer = create()
  if (!renderer || lost) return false
  const { gl, canvas, uniforms, video } = renderer
  const { pixelWidth: w, pixelHeight: h } = frame
  // The shared canvas only grows; each draw uses its bottom-left corner (WebGL's origin).
  if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(canvas.width, w); canvas.height = Math.max(canvas.height, h) }
  gl.viewport(0, 0, w, h)
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
  const hasVideo = !!frame.video && frame.video.readyState >= 2
  if (hasVideo) {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, video)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame.video!)
  }
  gl.uniform2f(uniforms.uPixel, w, h)
  gl.uniform1f(uniforms.uScale, w / frame.width)
  gl.uniform2f(uniforms.uSize, frame.width, frame.height)
  gl.uniform2f(uniforms.uCell, frame.cell, frame.row)
  gl.uniform2f(uniforms.uGrid, frame.columns, frame.rows)
  gl.uniform1f(uniforms.uHasVideo, hasVideo ? 1 : 0)
  gl.uniform2f(uniforms.uVideoSize, frame.video?.videoWidth || 1, frame.video?.videoHeight || 1)
  gl.uniform3f(uniforms.uCover, frame.cover.scale || 1, frame.cover.left, frame.cover.top)
  gl.uniform1f(uniforms.uGain, frame.gain)
  gl.uniform1f(uniforms.uThreshold, frame.threshold)
  gl.uniform1f(uniforms.uMode, frame.mode === "out" ? 1 : frame.mode === "in" ? 2 : 0)
  gl.uniform1f(uniforms.uProgress, frame.progress)
  gl.uniform3fv(uniforms.uGridColor, rgb(frame.grid.color))
  gl.uniform1f(uniforms.uGridOpacity, frame.grid.opacity)
  gl.uniform1f(uniforms.uGridSize, frame.grid.size)
  gl.uniform1f(uniforms.uFalloff, frame.grid.falloff)
  gl.uniform1f(uniforms.uVariation, frame.grid.variation)
  gl.uniform3fv(uniforms.uDotColor, rgb(frame.dot.color))
  gl.uniform1f(uniforms.uDotOpacity, frame.dot.opacity)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  // Copied in the same task as the draw, while the drawing buffer still holds it.
  frame.target.setTransform(1, 0, 0, 1, 0, 0)
  frame.target.globalAlpha = 1
  frame.target.clearRect(0, 0, w, h)
  frame.target.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h)
  return true
}
