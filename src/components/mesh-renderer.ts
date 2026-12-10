/**
 * ONE WebGL context for every interactive mesh gradient on the page (highlight-gradient.tsx's MeshGradient).
 *
 * Before, each gradient band opened its own context, compiled its own shader and ran its own 60fps loop, so two or
 * more on screen at once fought for the GPU (and a browser keeps only ~16 contexts alive). Now:
 *  - one hidden WebGL canvas, one program, one requestAnimationFrame loop, one pointer listener;
 *  - each gradient is drawn into a corner of it and copied straight into that gradient's own 2D canvas;
 *  - a gradient draws only while some of it can be seen: on screen, tab shown, and not under a pinned panel that
 *    covers it (marked with data-pinned-panel; the later ones stack on top). A covered one holds its last frame;
 *  - each gradient renders at most PIXEL_BUDGET pixels. The field is soft by design, so a larger box is drawn at a
 *    lower resolution and scaled up by the browser without visible loss (text sits above it in HTML and stays sharp).
 */
import type { GradientSettings } from "./gradient-settings"
import { hiddenUnderPinned, navHeight as readNavHeight } from "./pinned-cover"

export const vertex = `attribute vec2 position;
void main() { gl_Position = vec4(position, 0., 1.); }`

// Normalized inverse-distance colour field over warped coordinates: one blended field, not composited layers.
export const fragment = `precision highp float;
uniform vec2 resolution;
uniform vec2 cursor;
uniform float phase;
uniform float warp;
uniform float softness;
uniform float size;
uniform float intensity;
uniform float stretch;
uniform vec3 colors[4];
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y)*2.-1.;
}
vec3 linearize(vec3 c) { return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c)); }
vec3 encode(vec3 c) { return mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(vec3(.0031308),c)); }
void main() {
  // Anchored to the box's left edge at a fixed scale (1 unit = half the box height), not stretched to the box width:
  // when the word grows or shrinks the field stays put and the box only reveals more or less of it.
  // stretch = 1 (wide boxes like the Featured Projects title): the whole box width maps onto the field, 7.6 units (a normal word box is ~7.6 units wide).
  vec2 uv = vec2(mix(gl_FragCoord.x/(resolution.y*.5), gl_FragCoord.x/resolution.x*7.6, stretch)-3.5, gl_FragCoord.y/resolution.y*2.-1.);
  vec2 n = uv*(.55+warp*.6+.1*1.6) + 70.3*73.7;
  vec2 flow = vec2(cos(phase),sin(phase))*.16;
  uv += warp*.75*vec2(noise(n+flow),noise(n+vec2(13.7,7.1)+flow));
  vec2 points[4];
  points[0]=cursor;
  points[1]=vec2(1.22,.587);
  points[2]=vec2(.443,-.371);
  points[3]=vec2(-1.089,-.654);
  vec3 color=vec3(0.); float total=0.;
  float core=.08+softness*.22;
  float falloff=4.6-softness*3.4;
  for(int i=0;i<4;i++) {
    float index=float(i+1);
    float harmonic=mod(float(i),2.)<.5?1.:2.;
    vec2 drift=vec2(sin(phase+index*1.3),cos(phase*harmonic+index*2.1)*.8)*.41;
    vec2 delta=uv-points[i]-drift;
    float d=sqrt(dot(delta,delta)+core*core);
    float influence=i==0?1.2*size*size*intensity:(i==2?.9:1.);
    float weight=influence/max(pow(d,falloff),.0001);
    color+=linearize(colors[i])*weight; total+=weight;
  }
  color/=max(total,.0001);
  float luma=dot(color,vec3(.2126,.7152,.0722));
  color+=vec3(smoothstep(0.,1.,luma));
  gl_FragColor=vec4(clamp(encode(color),0.,1.),1.);
}`

/** Most pixels one gradient is rendered at (about 400 × 400). */
const PIXEL_BUDGET = 160_000

export const rgb = (hex: string) => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)

export type MeshInstance = {
  /** The gradient's visible canvas (2D); the shared render is copied into it. */
  canvas: HTMLCanvasElement
  /** The box the gradient fills (sets the size). */
  box: HTMLElement
  /** The area whose width and height the cursor is mapped across. */
  stage: HTMLElement
  settings: { current: GradientSettings }
  /** true = invisible right now (e.g. between typed words): skip drawing. */
  idle: { current: boolean }
  stretch: boolean
  maxWidth: number
  /** Called when the shared context is lost: the gradient shows its CPU poster instead. */
  onLost: () => void
}

type State = MeshInstance & {
  context: CanvasRenderingContext2D | null
  cursor: { x: number; y: number }
  target: { x: number; y: number }
  phase: number
  last: number
  onScreen: boolean
  pinned: HTMLElement | null
  dirty: boolean
}

type Renderer = {
  gl: WebGLRenderingContext
  canvas: HTMLCanvasElement
  uniforms: Record<string, WebGLUniformLocation | null>
}

const instances = new Set<State>()
let renderer: Renderer | null | undefined
let lost = false
let frame = 0
let pointer: { x: number; y: number } | null = null
/** The fixed navbar's height (--nav-h), read once per frame: content under it cannot be seen. */
let navHeight = 0
let seen: IntersectionObserver | null = null
let sized: ResizeObserver | null = null
const reduced = typeof window === "undefined" ? null : window.matchMedia("(prefers-reduced-motion: reduce)")

function create(): Renderer | null {
  const canvas = document.createElement("canvas")
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power", preserveDrawingBuffer: false })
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
  const uniforms = Object.fromEntries(["resolution", "cursor", "phase", "warp", "softness", "size", "intensity", "stretch", "colors[0]"].map(name => [name, gl.getUniformLocation(program, name)]))
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault(); lost = true; cancelAnimationFrame(frame); frame = 0
    instances.forEach(state => { state.canvas.style.opacity = "0"; state.onLost() })
  })
  return { gl, canvas, uniforms }
}

/** The pixel size a gradient is drawn at: device pixels (at most 1.5×), within its max width and the pixel budget. */
function pixelSize(state: State) {
  const width = Math.max(1, state.box.clientWidth), height = Math.max(1, state.box.clientHeight)
  const ratio = Math.min(window.devicePixelRatio || 1, 1.5, state.maxWidth / width, Math.sqrt(PIXEL_BUDGET / (width * height)))
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) }
}

/** Can any of it be seen? On screen, and not entirely under a later pinned panel (or the navbar). */
function exposed(state: State) {
  if (!state.onScreen || document.hidden) return false
  return !state.pinned || !hiddenUnderPinned(state.box, navHeight)
}

function draw(state: State) {
  if (!renderer || lost) return
  const { gl, canvas, uniforms } = renderer
  const { width, height } = pixelSize(state)
  // The shared canvas only ever grows; each gradient uses its bottom-left corner (WebGL's origin).
  if (canvas.width < width || canvas.height < height) { canvas.width = Math.max(canvas.width, width); canvas.height = Math.max(canvas.height, height) }
  if (state.canvas.width !== width || state.canvas.height !== height) { state.canvas.width = width; state.canvas.height = height }
  const s = state.settings.current
  gl.viewport(0, 0, width, height)
  gl.uniform2f(uniforms.resolution, width, height)
  gl.uniform2f(uniforms.cursor, state.cursor.x, state.cursor.y); gl.uniform1f(uniforms.phase, state.phase)
  gl.uniform1f(uniforms.warp, s.warp); gl.uniform1f(uniforms.softness, s.softness)
  gl.uniform1f(uniforms.size, s.size / 100); gl.uniform1f(uniforms.intensity, s.intensity / 100); gl.uniform1f(uniforms.stretch, state.stretch ? 1 : 0)
  gl.uniform3fv(uniforms["colors[0]"], new Float32Array([s.highlight, s.shadow, s.slate, s.base].flatMap(rgb)))
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  // Copied in the same task as the draw, while the drawing buffer still holds it.
  state.context ??= state.canvas.getContext("2d")
  state.context?.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height)
  state.canvas.style.opacity = "1"
  state.dirty = false
}

function tick(time: number) {
  frame = 0
  let running = false
  navHeight = readNavHeight()
  for (const state of instances) {
    if (state.idle.current || !exposed(state)) { state.last = 0; continue }
    running = true
    const s = state.settings.current
    if (pointer) {
      const rect = state.stage.getBoundingClientRect()
      if (rect.width && rect.height) {
        // The whole stage maps onto the gradient's full range, so the light crosses the box as the cursor crosses the stage.
        state.target.x = (Math.max(0, Math.min(1, (pointer.x - rect.left) / rect.width)) * 2 - 1) * 3.5
        state.target.y = 1 - Math.max(0, Math.min(1, (pointer.y - rect.top) / rect.height)) * 2
      }
    }
    const dt = state.last ? Math.min(time - state.last, 50) : 16.67
    state.last = time
    const still = !!reduced?.matches
    const ease = still || s.smoothing === 0 ? 1 : 1 - Math.exp(-dt / (s.smoothing / 3))
    state.cursor.x += (state.target.x - state.cursor.x) * ease
    state.cursor.y += (state.target.y - state.cursor.y) * ease
    if (!s.paused && !still) state.phase += dt / 1000 * s.speed * Math.PI * 2 / 7.766667
    draw(state)
  }
  if (running) frame = requestAnimationFrame(tick)
}

function wake() { if (!frame && !lost && renderer) frame = requestAnimationFrame(tick) }
const follow = (event: PointerEvent) => { pointer = { x: event.clientX, y: event.clientY }; wake() }

/** Adds a gradient. Returns `redraw` (after a resize or a setting change) and `remove`. Returns null without WebGL. */
export function addMeshGradient(instance: MeshInstance) {
  if (renderer === undefined) renderer = create()
  if (!renderer || lost) return null
  const state: State = {
    ...instance, context: null, cursor: { x: -.537, y: .296 }, target: { x: -.537, y: .296 }, phase: 0, last: 0,
    onScreen: false, pinned: instance.box.closest<HTMLElement>("[data-pinned-panel]"), dirty: true,
  }
  if (instances.size === 0) {
    window.addEventListener("pointermove", follow, { passive: true }); window.addEventListener("pointerdown", follow, { passive: true })
    window.addEventListener("scroll", wake, { passive: true }); document.addEventListener("visibilitychange", wake)
    seen = new IntersectionObserver(entries => {
      for (const entry of entries) for (const item of instances) if (item.stage === entry.target || item.box === entry.target) item.onScreen = entry.isIntersecting
      wake()
    })
    // Setting a canvas's size clears it, so a resized gradient is redrawn before the browser paints (no blank frame).
    sized = new ResizeObserver(entries => { for (const entry of entries) for (const item of instances) if (item.box === entry.target && !lost) draw(item) })
  }
  instances.add(state)
  seen?.observe(instance.box)
  sized?.observe(instance.box)
  draw(state)
  wake()
  return {
    redraw() { if (!lost) draw(state) },
    remove() {
      instances.delete(state)
      seen?.unobserve(instance.box); sized?.unobserve(instance.box)
      if (instances.size === 0) {
        cancelAnimationFrame(frame); frame = 0
        window.removeEventListener("pointermove", follow); window.removeEventListener("pointerdown", follow)
        window.removeEventListener("scroll", wake); document.removeEventListener("visibilitychange", wake)
        seen?.disconnect(); sized?.disconnect(); seen = null; sized = null
      }
    },
  }
}
