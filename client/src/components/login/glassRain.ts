/**
 * Rain on a fogged window, over a photo. No dependencies, WebGL2.
 *
 *   const glass = new GlassRain(canvas, image, { rtl: true });
 *   glass.setReveal(0.6)   how much a hand has wiped away, 0 to 1
 *   glass.refog()          wrong password: fog rolls back, rain gets heavier
 *   glass.clearAll()       signed in: rain stops, everything clears
 *   glass.wipeAt(x, y)     the visitor wipes with a finger or the mouse (CSS px inside the canvas)
 *   glass.destroy()
 */
type Layer = { c: HTMLCanvasElement; x: CanvasRenderingContext2D };
type Runner = { x: number; y: number; r: number; v: number; goal: number; wait: number; drift: number; left: number };
type Stroke = [number, number, number][];
type Box = [number, number, number, number];

export class GlassRain {
  private gl: WebGL2RenderingContext; private rtl: boolean; private calm: boolean;
  private fog: number; private fogGoal = 1; private storm: number; private stormGoal: number;
  private reveal: number; private revealGoal: number; private wipeFade = 1; private wipeFading = false;
  private time = 0; private last = 0; private frame = 0; private debt = 0; private runDebt = 0; private dryClock = 0;
  private done = false; private dead = false; private away = false; private runners: Runner[] = [];
  private water = layer(); private still = layer(); private trail = layer(); private clear = layer();
  private sprite = dropSprite(); private brush = softBrush();
  private W = 0; private H = 0; private photo: Box = [0, 0, 1, 1]; private full: Box | null = null; private paths: Stroke[] = []; private pathLength = 0;
  private u: Record<string, WebGLUniformLocation | null> = {}; private tex!: Record<"water" | "clear" | "photo", WebGLTexture | null>;
  private size: ResizeObserver; private seen: IntersectionObserver; private onVisible: () => void;

  constructor(private canvas: HTMLCanvasElement, private image: HTMLImageElement, { rtl = false, calm = false }: { rtl?: boolean; calm?: boolean } = {}) {
    this.rtl = rtl; this.calm = calm;
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.fog = calm ? 1 : 0.12; this.storm = calm ? 0 : 2.4; this.stormGoal = calm ? 0 : 1;
    this.reveal = calm ? 0.45 : 0; this.revealGoal = this.reveal; this.build();
    this.size = new ResizeObserver(() => this.resize()); this.size.observe(canvas); this.resize();
    for (let i = 0; i < (calm ? 260 : 90); i++) this.splash();
    this.onVisible = () => { if (!document.hidden) this.wake(); }; document.addEventListener("visibilitychange", this.onVisible);
    this.seen = new IntersectionObserver(([e]) => { this.away = !e.isIntersecting; if (!this.away) this.wake(); }); this.seen.observe(canvas);
    this.wake();
  }

  setReveal(p: number) { this.revealGoal = Math.max(0, Math.min(1, p)); this.wipeFading = false; if (this.reveal < 0.02) this.wipeFade = 1; if (this.calm) this.reveal = this.revealGoal; this.wake(); }
  refog() { this.wipeFading = true; this.revealGoal = 0; this.storm = 3.2; this.trail.x.clearRect(0, 0, this.W, this.H); this.wake(); }
  clearAll() { this.done = true; this.fogGoal = 0; this.stormGoal = 0; this.storm = 0; this.wake(); }
  wipeAt(x: number, y: number) { if (this.done) return; const r = Math.min(46, this.W * 0.09); this.trail.x.globalAlpha = 0.55; this.trail.x.drawImage(this.brush, x - r, y - r, r * 2, r * 2); this.trail.x.globalAlpha = 1; this.erase(x, y, r * 0.7); this.wake(); }
  destroy() { this.dead = true; cancelAnimationFrame(this.frame); this.size.disconnect(); this.seen.disconnect(); document.removeEventListener("visibilitychange", this.onVisible); }

  /** Mirrors the scene when the page switches between Arabic and English. */
  setDirection(rtl: boolean) { if (rtl !== this.rtl) { this.rtl = rtl; const w = this.W; this.W = 0; this.trail.x.clearRect(0, 0, w, this.H); this.resize(); } }

  private wake() { if (!this.frame && !this.dead) { this.last = performance.now(); this.frame = requestAnimationFrame((t) => this.tick(t)); } }
  private tick(now: number) {
    this.frame = 0; if (this.dead || document.hidden || this.away) return;
    const dt = Math.min(0.045, (now - this.last) / 1000 || 0.016); this.last = now; this.step(dt); this.draw();
    const finished = this.done && this.fog < 0.004 && !this.runners.length;
    if (!finished && !(this.calm && Math.abs(this.fog - this.fogGoal) < 0.01)) this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  private resize() {
    const b = this.canvas.getBoundingClientRect(); if (!b.width || !b.height) return;
    // A phone keyboard changes only the height: keep the picture instead of rebuilding it.
    if (this.W && Math.abs(b.width - this.W) < 2 && b.height < this.H) return;
    const old = this.W ? [this.still, this.trail].map((l) => { const c = layer(); c.c.width = l.c.width; c.c.height = l.c.height; c.x.drawImage(l.c, 0, 0); return c.c; }) : null;
    this.W = Math.round(b.width); this.H = Math.round(b.height); const d = Math.min(devicePixelRatio || 1, this.W < 700 ? 2 : 1.5); this.canvas.width = this.W * d; this.canvas.height = this.H * d;
    for (const l of [this.water, this.still, this.trail, this.clear]) { l.c.width = this.W; l.c.height = this.H; }
    if (old) { this.still.x.drawImage(old[0], 0, 0); this.trail.x.drawImage(old[1], 0, 0); }
    // Where the photo sits. The people belong on the side the form is not on; on a phone, above the form.
    const iw = this.image.naturalWidth, ih = this.image.naturalHeight, phone = this.W < 700;
    if (phone) { const w = this.W * 2.05, h = (w * ih) / iw; this.photo = [-(w * 0.5 - this.W * 0.5) - w * 0.02, -h * 0.36, w, h]; const H2 = this.H * 1.02, W2 = (H2 * iw) / ih; this.full = [-(W2 - this.W) * 0.47, -this.H * 0.01, W2, H2]; }
    else { const w = Math.max(this.W * 1.16, (this.H * 1.12 * iw) / ih), h = (w * ih) / iw, x = this.rtl ? -Math.min(w - this.W, w * 0.16) : 0; this.photo = [x, -(h - this.H) * 0.82, w, h]; }
    this.paths = strokes(this.W, this.H, this.rtl, phone); this.pathLength = this.paths.reduce((n, p) => n + p.length, 0); this.wake();
  }

  private step(dt: number) {
    this.time += dt; if (this.done && this.full) this.photo = this.photo.map((v, i) => v + (this.full![i] - v) * (1 - Math.exp(-dt * 5))) as Box;
    const ease = (a: number, b: number, s: number) => a + (b - a) * (1 - Math.exp(-dt * s));
    this.fog = ease(this.fog, this.fogGoal, this.done ? 4.2 : 1.9); this.storm = ease(this.storm, this.stormGoal, 0.7);
    if (this.wipeFading) { this.wipeFade = Math.max(0, this.wipeFade - dt / 0.6); if (!this.wipeFade) { this.reveal = 0; this.wipeFading = false; } } else if (this.revealGoal > 0) this.wipeFade = Math.min(1, this.wipeFade + dt * 3);
    if (!this.wipeFading) { const gap = this.revealGoal - this.reveal; this.reveal += Math.sign(gap) * Math.min(Math.abs(gap), dt * 0.62); }
    const area = (this.W * this.H) / 1e6;
    if (!this.done && !this.calm) {
      this.debt += dt * this.storm * 95 * area; while (this.debt > 1) { this.debt--; this.splash(); }
      this.runDebt += dt * this.storm * (0.9 + area * 1.1); while (this.runDebt > 1) { this.runDebt--; if (this.runners.length < 46) this.runners.push({ x: Math.random() * this.W, y: Math.random() * this.H * 0.55 - 20, r: 4.5 + Math.random() * 4.5, v: 0, goal: 0, wait: Math.random() * 0.4, drift: 0, left: 0 }); }
    }
    this.dryClock += dt; if (this.dryClock > 0.25) { this.dryClock = 0; fade(this.still, this.done ? 0.3 : 0.016, this.W, this.H); fade(this.trail, 0.022, this.W, this.H); }
    for (const d of this.runners) {
      d.wait -= dt; if (d.wait < 0) { const stop = Math.random() < 0.34; d.goal = stop ? 8 : (60 + Math.random() * 330) * (d.r / 7); d.wait = stop ? 0.1 + Math.random() * 0.5 : 0.15 + Math.random() * 0.6; d.drift = (Math.random() - 0.5) * 34; }
      d.v = ease(d.v, this.done ? 700 : d.goal, 5); const y0 = d.y, x0 = d.x; d.y += d.v * dt; d.x += d.drift * dt * Math.min(1, d.v / 120);
      const t = this.trail.x; t.globalAlpha = 0.5; const steps = Math.ceil((d.y - y0) / (d.r * 0.6)) || 1; for (let i = 0; i < steps; i++) { const k = i / steps, w = d.r * 1.7; t.drawImage(this.brush, x0 + (d.x - x0) * k - w, y0 + (d.y - y0) * k - w, w * 2, w * 2); } t.globalAlpha = 1;
      this.erase(d.x, d.y, d.r * 1.25); d.left += d.y - y0; if (d.left > 16 + Math.random() * 30) { d.left = 0; const r = d.r * (0.2 + Math.random() * 0.24); this.dot(d.x + (Math.random() - 0.5) * 3, d.y - d.r * 2.2, r); d.r -= r * 0.09; } else d.r = Math.min(10.5, d.r + d.v * dt * 0.0011);
    }
    this.runners = this.runners.filter((d) => d.y < this.H + 30 && d.r > 2.6);
  }

  private splash() { const r = Math.random() < 0.07 ? 3.4 + Math.random() * 2.8 : 0.9 + Math.random() ** 2 * 2.6; this.dot(Math.random() * this.W, Math.random() * this.H, r); }
  private dot(x: number, y: number, r: number) { const w = r * 1.5, h = r * (1.6 + Math.random() * 0.25); this.still.x.drawImage(this.sprite, x - w, y - h, w * 2, h * 2); }
  private erase(x: number, y: number, r: number) { const s = this.still.x; s.globalCompositeOperation = "destination-out"; s.beginPath(); s.arc(x, y, r, 0, 7); s.fill(); s.globalCompositeOperation = "source-over"; }

  private draw() {
    const { gl, W, H } = this; if (!W) return;
    const w = this.water.x; w.clearRect(0, 0, W, H); w.drawImage(this.still.c, 0, 0);
    for (const d of this.runners) { const long = 1 + Math.min(0.55, d.v / 520); w.drawImage(this.sprite, d.x - d.r * 1.5, d.y - d.r * 1.6 * long, d.r * 3, d.r * 3.2 * long); }
    const c = this.clear.x; c.clearRect(0, 0, W, H); c.drawImage(this.trail.c, 0, 0);
    if (this.reveal > 0) { c.globalAlpha = 0.34 * this.wipeFade; let left = this.reveal * this.pathLength; for (const p of this.paths) { const n = Math.min(p.length, Math.floor(left)); for (let i = 0; i < n; i++) { const [x, y, r] = p[i]; c.drawImage(this.brush, x - r, y - r, r * 2, r * 2); } left -= p.length; if (left <= 0) break; } c.globalAlpha = 1; }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    put(gl, 1, this.tex.water, this.water.c); put(gl, 2, this.tex.clear, this.clear.c); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex.photo);
    gl.uniform2f(this.u.uSize, W, H); gl.uniform2f(this.u.uPixel, 1 / this.canvas.width, 1 / this.canvas.height); gl.uniform4f(this.u.uPhotoBox, ...this.photo); gl.uniform1f(this.u.uFog, this.fog); gl.uniform1f(this.u.uStorm, this.calm ? 0 : this.storm); gl.uniform1f(this.u.uTime, this.time % 1000); gl.uniform1f(this.u.uSun, this.done ? 1 - this.fog : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private build() {
    const gl = this.gl, make = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader"); return s; };
    const p = gl.createProgram()!; gl.attachShader(p, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p); gl.useProgram(p); gl.bindVertexArray(gl.createVertexArray());
    for (const n of ["uSize", "uPixel", "uPhotoBox", "uFog", "uStorm", "uTime", "uSun", "uPhoto", "uWater", "uClear"]) this.u[n] = gl.getUniformLocation(p, n);
    gl.uniform1i(this.u.uPhoto, 0); gl.uniform1i(this.u.uWater, 1); gl.uniform1i(this.u.uClear, 2);
    const tex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of ([[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const)) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    this.tex = { water: tex(), clear: tex(), photo: tex() }; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.image); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
}

const layer = (): Layer => { const c = document.createElement("canvas"); return { c, x: c.getContext("2d")! }; };
const fade = (l: Layer, a: number, w: number, h: number) => { l.x.globalCompositeOperation = "destination-out"; l.x.fillStyle = `rgba(0,0,0,${a})`; l.x.fillRect(0, 0, w, h); l.x.globalCompositeOperation = "source-over"; l.x.fillStyle = "#000"; };
const put = (gl: WebGL2RenderingContext, unit: number, tex: WebGLTexture | null, src: HTMLCanvasElement) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
/** One drop: red and green hold which way its surface leans, alpha its thickness. */
const dropSprite = () => { const l = layer(), n = 64; l.c.width = l.c.height = n; const d = l.x.createImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = ((x + 0.5) / n) * 2 - 1, v = ((y + 0.5) / n) * 2 - 1, r = Math.hypot(u, v), i = (y * n + x) * 4; if (r < 1) { d.data[i] = 127 + u * 127; d.data[i + 1] = 127 + v * 127; d.data[i + 2] = 255; d.data[i + 3] = 255 * Math.min(1, (1 - r) * 1.9); } } l.x.putImageData(d, 0, 0); return l.c; };
const softBrush = () => { const l = layer(); l.c.width = l.c.height = 96; const g = l.x.createRadialGradient(48, 48, 0, 48, 48, 48); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.55, "rgba(255,255,255,.72)"); g.addColorStop(1, "rgba(255,255,255,0)"); l.x.fillStyle = g; l.x.fillRect(0, 0, 96, 96); return l.c; };
/** The sweeps of a hand: overlapping arcs over the people in the photo, in the order they are wiped. */
const strokes = (W: number, H: number, rtl: boolean, phone: boolean): Stroke[] => {
  const curves = phone ? [[[-0.04, 0.2], [0.3, 0.13], [0.7, 0.13], [1.04, 0.2]], [[1.04, 0.29], [0.7, 0.24], [0.3, 0.24], [-0.04, 0.3]], [[-0.04, 0.36], [0.3, 0.33], [0.7, 0.33], [1.04, 0.35]]]
    : [[[0.02, 0.72], [0.16, 0.5], [0.38, 0.48], [0.55, 0.66]], [[0.55, 0.8], [0.4, 0.66], [0.18, 0.68], [0.02, 0.88]], [[0.0, 0.55], [0.16, 0.33], [0.4, 0.3], [0.57, 0.48]], [[0.57, 0.34], [0.4, 0.14], [0.16, 0.16], [0.0, 0.36]], [[0.0, 1.0], [0.2, 0.84], [0.42, 0.84], [0.58, 0.96]]];
  const radius = phone ? H * 0.062 : H * 0.135;
  return curves.map((c, k) => { const pts: Stroke = []; for (let i = 0; i <= 60; i++) { const t = i / 60, m = 1 - t, f = (a: number) => m * m * m * c[0][a] + 3 * m * m * t * c[1][a] + 3 * m * t * t * c[2][a] + t * t * t * c[3][a]; const x = f(0); pts.push([(rtl || phone ? x : 1 - x) * W, f(1) * H, radius * (0.86 + 0.14 * Math.sin(i * 0.5 + k * 2) + 0.05 * Math.sin(i * 1.7))]); } return pts; });
};

const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uPhoto, uWater, uClear; uniform vec2 uSize, uPixel; uniform vec4 uPhotoBox; uniform float uFog, uStorm, uTime, uSun; out vec4 o;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// Below the photo there is only grass: carry its colour on, without the streaks of a stretched edge.
vec3 photo(vec2 px, float lod){ vec2 p = (px - uPhotoBox.xy) / uPhotoBox.zw; float below = max(0., p.y - .985); vec3 c = textureLod(uPhoto, vec2(p.x, min(p.y, .985)), lod).rgb; if (below > 0.){ vec3 g = textureLod(uPhoto, vec2(.5, .97), 8.).rgb; c = mix(c, g * mix(1., .72, min(1., below * 1.2)), smoothstep(0., .07, below)); } return c; }
vec3 soft(vec2 px){ vec3 s = vec3(0.); float n = 0.; for (int i = 0; i < 14; i++){ float a = float(i) * 2.399963, r = sqrt(float(i) + .5) * uSize.y * .0185; s += photo(px + vec2(cos(a), sin(a)) * r, 5.2); n++; } return s / n; }
// Rain falling outside, behind the glass.
float streaks(vec2 px){ float s = 0.; for (int i = 0; i < 3; i++){ float k = float(i), size = 26. - k * 6.; vec2 q = px + vec2(px.y * .07, 0.); float col = floor(q.x / size), h = hash(vec2(col, k + 3.)); float y = q.y / (230. - k * 50.) - uTime * (3.4 + h * 1.6 - k * .5) + h * 17.; float on = step(.62 - .12 * min(uStorm, 3.), hash(vec2(col, floor(y) + k * 9.))); float x = abs(fract(q.x / size) - .5 - (h - .5) * .6) * size; float f = fract(y); s += on * smoothstep(1.1, .2, x) * smoothstep(.0, .55, f) * smoothstep(1., .93, f) * (.5 - k * .1); } return s; }
void main(){
  vec2 uv = gl_FragCoord.xy * uPixel; uv.y = 1. - uv.y; vec2 px = uv * uSize;
  float hand = texture(uClear, uv).a, open = smoothstep(.16, .62, hand), seen = 1. - uFog * (1. - open);
  vec3 outside = photo(px, 0.); float rain = streaks(px) * min(uStorm, 1.6) * .6; outside = mix(outside * mix(.93, 1., uSun), vec3(.93, .95, 1.), rain * .6);
  vec3 mist = soft(px) * .5 + vec3(.90, .885, .875) * .45; mist += (hash(floor(px * 1.3)) - .5) * .022;
  vec3 c = mix(mist, outside, seen);
  float rim = smoothstep(.10, .24, hand) * smoothstep(.44, .24, hand); c += rim * .10 * uFog;                       // water pushed to the edge of the wipe
  vec4 w = texture(uWater, uv); float a = smoothstep(.34, .58, w.a), under = smoothstep(.30, .60, texture(uWater, uv - vec2(0., 2.5) / uSize).a);
  c *= 1. - .24 * under * (1. - a);                                                                                 // the shadow a drop throws
  if (a > .003){ vec2 n = (w.rg - .5) * 2.; float edge = clamp(length(n), 0., 1.);
    vec3 d = photo(px - n * vec2(150., 190.), 2.2) * 1.04 + .03; d *= 1. - .46 * pow(edge, 3.) * smoothstep(.5, -.7, n.y);
    vec3 m = normalize(vec3(n * 1.15, .62)); d += pow(max(dot(m, normalize(vec3(-.42, -.62, .66))), 0.), 46.) * .95 + smoothstep(.45, .95, n.y) * .12;
    c = mix(c, d, a); }
  c = mix(c, c * vec3(1.05, 1.02, .97), uSun); o = vec4(c, 1.);
}`;
