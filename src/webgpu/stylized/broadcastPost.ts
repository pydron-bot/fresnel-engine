/**
 * Broadcast VHS / CRT & combat-impact post-processing (`BroadcastPost`), ported from Sign Off — WebGPU / TSL:
 *  - 4-level Dual-Kawase HDR bloom (soft-knee threshold prefilter, 4-tap down, 8-tap up + add), drawn in the node's
 *    `updateBefore` into half-float targets at ½ … ¹⁄₁₆ resolution
 *  - NTSC YIQ composite chroma smear, rolling scanline tracking tears, RGB gun split, radial heavy-hit shockwave,
 *    ender zoom blur, meter spotlight focus, hitstop colour drain, negative impact frame, speed lines, colour grading,
 *    film grain, and optional CRT tube curvature / bezel
 *
 * Two ways to use it:
 *  - as a {@link GamePipeline} post effect: `pipeline.addPostEffect('broadcast', post.effect())` — it reads the
 *    pipeline's finished display-referred image, works in linear light (decoding/encoding the output transfer), and
 *    replaces it;
 *  - into any render target: `post.renderToTarget(renderer, scene, camera, target)` (its own scene pass + node; e.g.
 *    a live match on a 3D CRT television inside a room).
 *
 * The public fields are the old `BroadcastPostPass`'s; call {@link BroadcastPost.update} once per frame before
 * rendering to push them into the shared uniforms.
 */
import * as THREE from 'three/webgpu';
import {
  abs, atan, clamp, context, dot, exp, float, floor, Fn, fract, If, length, max, min, mix, normalize, pass, screenUV, select, sin,
  smoothstep, step, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface BroadcastGrade {
  lift: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  contrast: number;
  bloom: number;
}

export const NEUTRAL_BROADCAST_GRADE: Readonly<BroadcastGrade> = {
  lift: [0, 0, 0],
  gain: [1, 1, 1],
  saturation: 1.06,
  contrast: 1.06,
  bloom: 0.52,
};

/** Bloom pyramid depth (½ … ¹⁄₁₆ resolution). */
export const BROADCAST_BLOOM_LEVELS = 4;

/** How a {@link BroadcastNode} reads its source and writes its result. */
export interface BroadcastNodeOptions {
  /** Source sample → linear light (default identity: the source is already linear, e.g. a scene pass). */
  decode?: (rgb: N) => N;
  /** Linear result in [0, 1] → output encoding (default identity). */
  encode?: (rgb: N) => N;
  /** Source size relative to the drawing buffer (a scene pass's resolution scale). Default 1. */
  resolutionScale?: number;
}

/** The uniforms one {@link BroadcastPost} shares between all its nodes. */
export interface BroadcastUniforms {
  time: N; vhs: N; tear: N; split: N; impact: N; dim: N; bloom: N; lift: N; gain: N; saturation: N; contrast: N;
  grain: N; crt: N; shock: N; zoom: N; focus: N; drain: N; speed: N; threshold: N;
}

const quad = new THREE.QuadMesh(new THREE.NodeMaterial());
let rendererState = undefined as unknown as THREE.RendererUtils.RendererState;
const hash1 = (n: N): N => fract(sin(n).mul(43758.5453));
const hash2 = (p: N): N => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));
const LUMA709 = vec3(0.2126, 0.7152, 0.0722);
/** 1 - smoothstep(lo, hi, x): GLSL's reversed-edge smoothstep(hi, lo, x), which WGSL leaves undefined. */
const smoothFall = (lo: number, hi: number, x: N): N => float(1).sub(smoothstep(lo, hi, x));

/**
 * Dual-Kawase bloom + the broadcast composite as one TSL node over a sampleable `source` texture. Its value is the
 * finished frame (`encode(clamp(col, 0, 1))`, alpha 1).
 */
export class BroadcastNode extends THREE.TempNode {
  static get type(): string { return 'BroadcastNode'; }
  resolutionScale: number;
  private readonly down: THREE.RenderTarget[] = [];
  private readonly up: THREE.RenderTarget[] = [];
  private readonly srcTexel = uniform(new THREE.Vector2(1, 1));
  private readonly passTexel = uniform(new THREE.Vector2(1, 1));
  private readonly downTex: N;
  private readonly upSrcTex: N;
  private readonly upAddTex: N;
  private readonly prefilterMat = new THREE.NodeMaterial();
  private readonly downMat = new THREE.NodeMaterial();
  private readonly upMat = new THREE.NodeMaterial();
  private readonly size = new THREE.Vector2();
  private readonly decode: (rgb: N) => N;
  private readonly encode: (rgb: N) => N;
  private lastW = 0;
  private lastH = 0;
  private lastFrameId = -1;

  constructor(private readonly source: N, private readonly u: BroadcastUniforms, opts: BroadcastNodeOptions = {}) {
    super('vec4');
    this.decode = opts.decode ?? ((c) => c);
    this.encode = opts.encode ?? ((c) => c);
    this.resolutionScale = opts.resolutionScale ?? 1;
    const rt = () => {
      const r = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      r.texture.minFilter = r.texture.magFilter = THREE.LinearFilter;
      r.texture.generateMipmaps = false;
      return r;
    };
    for (let i = 0; i < BROADCAST_BLOOM_LEVELS; i++) this.down.push(rt());
    for (let i = 0; i < BROADCAST_BLOOM_LEVELS - 1; i++) this.up.push(rt());
    this.downTex = texture(this.down[0].texture);
    this.upSrcTex = texture(this.down[BROADCAST_BLOOM_LEVELS - 1].texture);
    this.upAddTex = texture(this.down[0].texture);
    for (const m of [this.prefilterMat, this.downMat, this.upMat]) { m.depthTest = false; m.depthWrite = false; }
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;
  }

  /** The bloom result (½ resolution, already summed over all levels; scale by `grade.bloom / LEVELS`). */
  get bloomTexture(): THREE.Texture {
    return this.up[0].texture;
  }

  private setSize(w: number, h: number): void {
    if (w === this.lastW && h === this.lastH) return;
    this.lastW = w;
    this.lastH = h;
    let lw = w;
    let lh = h;
    for (let i = 0; i < BROADCAST_BLOOM_LEVELS; i++) {
      lw = Math.max(1, lw >> 1);
      lh = Math.max(1, lh >> 1);
      this.down[i].setSize(lw, lh);
      if (i < BROADCAST_BLOOM_LEVELS - 1) this.up[i].setSize(lw, lh);
    }
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    if (frame.frameId === this.lastFrameId) return undefined;
    this.lastFrameId = frame.frameId;
    const renderer = frame.renderer as THREE.Renderer;
    rendererState = THREE.RendererUtils.resetRendererState(renderer, rendererState);
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, Math.round(this.size.x * this.resolutionScale));
    const h = Math.max(1, Math.round(this.size.y * this.resolutionScale));
    this.setSize(w, h);
    this.srcTexel.value.set(1 / w, 1 / h);

    const run = (m: THREE.NodeMaterial, srcW: number, srcH: number, dst: THREE.RenderTarget) => {
      // Half-texel offsets, as the GLSL version: the 4 diagonal taps land between texels (16-texel footprint).
      this.passTexel.value.set(0.5 / srcW, 0.5 / srcH);
      quad.material = m;
      renderer.setRenderTarget(dst);
      quad.render(renderer);
    };
    run(this.prefilterMat, w, h, this.down[0]);
    for (let i = 1; i < BROADCAST_BLOOM_LEVELS; i++) {
      this.downTex.value = this.down[i - 1].texture;
      run(this.downMat, this.down[i - 1].width, this.down[i - 1].height, this.down[i]);
    }
    for (let i = BROADCAST_BLOOM_LEVELS - 2; i >= 0; i--) {
      const src = i === BROADCAST_BLOOM_LEVELS - 2 ? this.down[BROADCAST_BLOOM_LEVELS - 1] : this.up[i + 1];
      this.upSrcTex.value = src.texture;
      this.upAddTex.value = this.down[i].texture;
      run(this.upMat, src.width, src.height, this.up[i]);
    }
    THREE.RendererUtils.restoreRendererState(renderer, rendererState);
    return undefined;
  }

  setup(builder: THREE.NodeBuilder): N {
    const shared = context((builder as N).getSharedContext());
    const u = this.u;
    const src = this.source;
    const dec = this.decode;
    const t = this.passTexel;
    // Every tap at an explicit LOD: no implicit derivatives, so taps inside uniform branches stay WGSL-valid.
    const tap = (p: N): N => dec(src.sample(p).level(0).rgb);

    const prefilter = Fn(() => {
      const keep = (c: N): N => {
        const l = max(c.r, max(c.g, c.b));
        const knee = u.threshold.mul(0.25);
        const s0 = clamp(l.sub(u.threshold).add(knee), 0, knee.mul(2));
        const s = s0.mul(s0).div(knee.mul(4).add(1e-4));
        return c.mul(max(s, l.sub(u.threshold))).div(max(l, 1e-4));
      };
      const p = uv();
      const c = keep(tap(p.add(t.mul(vec2(-1, -1)))))
        .add(keep(tap(p.add(t.mul(vec2(1, -1))))))
        .add(keep(tap(p.add(t.mul(vec2(-1, 1))))))
        .add(keep(tap(p.add(t.mul(vec2(1, 1))))));
      return vec4(min(c.mul(0.25), vec3(16)), 1);
    });
    const down = Fn(() => {
      const p = uv();
      const s = (x: number, y: number) => this.downTex.sample(p.add(t.mul(vec2(x, y)))).rgb;
      const c = s(0, 0).mul(4).add(s(-1, -1)).add(s(1, -1)).add(s(-1, 1)).add(s(1, 1));
      return vec4(c.div(8), 1);
    });
    const up = Fn(() => {
      const p = uv();
      const s = (x: number, y: number) => this.upSrcTex.sample(p.add(t.mul(vec2(x, y)))).rgb;
      const c = s(-2, 0).add(s(2, 0)).add(s(0, -2)).add(s(0, 2))
        .add(s(-1, -1).add(s(1, -1)).add(s(-1, 1)).add(s(1, 1)).mul(2));
      return vec4(c.div(12).add(this.upAddTex.sample(p).rgb), 1);
    });
    for (const [m, f] of [[this.prefilterMat, prefilter], [this.downMat, down], [this.upMat, up]] as const) {
      m.contextNode = shared;
      m.fragmentNode = f();
      m.needsUpdate = true;
    }

    const bloomTex = texture(this.up[0].texture);
    const texel = this.srcTexel;
    // Everything below runs in GL convention (y up, as the GLSL original): `toTex` maps to texture coordinates.
    const toTex = (p: N): N => vec2(p.x, float(1).sub(p.y));
    return Fn(() => {
      const vUv = vec2(screenUV.x, float(1).sub(screenUV.y)).toVar();
      const aspect = texel.y.div(max(texel.x, 1e-6)).toVar();

      // CRT tube: barrel-curved, rounded-rect screen inside a bezel.
      const crt = u.crt.mul(u.crt).mul(float(3).sub(u.crt.mul(2))).toVar();
      const p0 = vUv.sub(0.5).div(mix(1, 0.64, crt));
      const p = p0.mul(float(1).add(crt.mul(0.18).mul(dot(p0, p0)))).toVar();
      const r = crt.mul(0.07);
      const q = abs(p).sub(float(0.5).sub(r));
      const d = select(crt.greaterThan(0), length(max(q, vec2(0))).add(min(max(q.x, q.y), 0)).sub(r), float(-1)).toVar();
      const st = clamp(p.add(0.5), 0, 1).toVar();

      // Tape: per-line jitter + tracking tear band.
      const line = floor(st.y.mul(240));
      const frame = floor(u.time.mul(30)).toVar();
      const jitter = hash1(line.add(frame.mul(7))).sub(0.5).mul(0.0012).mul(u.vhs);
      const band = fract(float(0.9).sub(u.time.mul(0.6)));
      const inBand = float(1).sub(smoothstep(0, 0.07, abs(st.y.sub(band))));
      const tear = u.tear.mul(hash1(line.mul(0.37).add(frame)).sub(0.5).mul(0.012).add(inBand.mul(0.035).mul(hash1(frame).sub(0.3))));
      st.assign(vec2(st.x.add(jitter).add(tear), st.y));

      // Radial heavy-hit shockwave.
      const fromHit = st.sub(u.shock.xy).toVar();
      const dist = length(fromHit.mul(vec2(aspect, 1)));
      const ring = dist.sub(u.shock.z);
      const wave = ring.mul(exp(ring.mul(ring).mul(-900)));
      st.subAssign(normalize(fromHit.add(1e-6)).mul(wave).mul(u.shock.w));

      const c0 = tap(toTex(st)).toVar();
      // Ender zoom blur toward the hit.
      If(u.zoom.greaterThan(0), () => {
        const acc = vec3(c0).toVar();
        for (let i = 1; i <= 4; i++) acc.addAssign(tap(toTex(st.sub(fromHit.mul(u.zoom).mul(i * 0.022)))));
        c0.assign(acc.mul(0.2));
      });
      const col = vec3(c0).toVar();
      // NTSC YIQ composite chroma smear: luma from the pixel, chroma from a 5-tap trail to its left.
      If(u.vhs.greaterThan(0), () => {
        const sum = vec3(c0).toVar();
        for (let i = 1; i <= 4; i++) sum.addAssign(tap(toTex(st.sub(vec2(texel.x.mul(i * 2.5), 0)))));
        sum.mulAssign(0.2);
        const y = dot(c0, vec3(0.299, 0.587, 0.114));
        const ci = dot(sum, vec3(0.596, -0.274, -0.322));
        const cq = dot(sum, vec3(0.211, -0.523, 0.312));
        const bled = vec3(
          y.add(ci.mul(0.956)).add(cq.mul(0.621)),
          y.sub(ci.mul(0.272)).sub(cq.mul(0.647)),
          y.sub(ci.mul(1.106)).add(cq.mul(1.703)),
        );
        col.assign(mix(c0, max(bled, vec3(0)), u.vhs));
      });
      // RGB gun split.
      If(u.split.greaterThan(0), () => {
        col.assign(vec3(
          mix(col.r, tap(toTex(st.add(vec2(u.split, 0)))).r, 0.8),
          col.g,
          mix(col.b, tap(toTex(st.sub(vec2(u.split, 0)))).b, 0.8),
        ));
      });
      col.addAssign((bloomTex as N).sample(toTex(st)).level(0).rgb.mul(u.bloom));

      // Soft shoulder above 0.8, then grade.
      const peak = max(col.r, max(col.g, col.b)).toVar();
      col.mulAssign(select(peak.greaterThan(0.8), float(0.8).add(float(1).sub(exp(peak.sub(0.8).div(-0.2))).mul(0.2)).div(peak), float(1)));
      col.assign(col.mul(u.gain).add(u.lift.mul(float(1).sub(col))));
      col.assign(col.sub(0.18).mul(u.contrast).add(0.18));
      const l = dot(col, LUMA709).toVar();
      col.assign(max(mix(vec3(l), col, u.saturation), vec3(0)));

      // Hitstop colour drain around the hit.
      const kDrain = smoothstep(u.drain.z, u.drain.z.add(0.15), length(vUv.sub(u.drain.xy).mul(vec2(aspect, 1))));
      col.assign(mix(col, vec3(dot(col, LUMA709)).mul(vec3(0.95, 0.97, 1.05)), u.drain.w.mul(kDrain)));
      // Negative impact frame.
      const kImpact = smoothstep(0.12, 0.3, l);
      col.assign(mix(col, vec3(float(1).sub(kImpact)).mul(vec3(1, 0.92, 0.95)), u.impact));
      // Meter spotlight focus.
      const kFocus = smoothstep(u.focus.z, u.focus.z.add(0.35), length(vUv.sub(u.focus.xy).mul(vec2(aspect, 1)))).toVar();
      col.assign(mix(col, vec3(dot(col, LUMA709)).mul(vec3(0.85, 0.9, 1.1)), u.focus.w.mul(kFocus).mul(0.7)));
      col.mulAssign(float(1).sub(u.focus.w.mul(kFocus.mul(0.55).add(0.15))));
      // Speed lines.
      const sv = vUv.sub(u.speed.xy).mul(vec2(aspect, 1)).toVar();
      const ray = step(0.86, hash1(floor(atan(sv.y, sv.x).mul(70)).add(frame.mul(3.1))));
      const edge = smoothstep(0.3, 0.75, length(sv));
      col.assign(mix(col, vec3(0.95, 0.97, 1.0), ray.mul(edge).mul(u.speed.w).mul(0.5)));

      // Vignette, grain, dim.
      const vig = vUv.sub(0.5);
      col.mulAssign(float(1).sub(dot(vig, vig).mul(u.vhs.mul(0.35).add(0.5))));
      col.addAssign(hash2(vUv.mul(913).add(frame)).sub(0.5).mul(u.grain));
      col.mulAssign(u.dim);

      // CRT: dark room glow outside the tube, bezel rim, glass highlight.
      const cc = vUv.sub(0.5).toVar();
      const flicker = hash1(floor(u.time.mul(12))).mul(0.15).add(0.85);
      const room = vec3(0.05, 0.07, 0.13).mul(flicker).mul(exp(max(d, 0).mul(-7))).mul(float(1).sub(dot(cc, cc).mul(1.2)));
      const bezel = vec3(0.035).add(vec3(0.05).mul(smoothFall(0, 0.03, abs(d.sub(0.012)))));
      const outside = mix(bezel, max(room, vec3(0)), smoothstep(0.03, 0.045, d));
      const inTube = smoothstep(-0.002, 0.002, d).toVar();
      col.assign(mix(col, outside, crt.mul(inTube)));
      col.addAssign(vec3(0.05).mul(crt).mul(smoothFall(-0.3, 0, cc.y.sub(0.25))).mul(float(1).sub(inTube)).mul(smoothFall(0.1, 0.35, abs(cc.x))));

      return vec4(this.encode(clamp(col, 0, 1)), 1);
    })();
  }

  dispose(): void {
    for (const r of [...this.down, ...this.up]) r.dispose();
    this.prefilterMat.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    super.dispose();
  }
}

/** What {@link BroadcastPost.effect} needs from the pipeline (structurally a `GamePipeline` post-effect context). */
export interface BroadcastEffectContext {
  toTexture(node: N): N;
  toLinear(rgb: N): N;
  toDisplay(rgb: N): N;
  own<T extends { dispose(): void }>(x: T): T;
}

export class BroadcastPost {
  vhs = 0.85;
  tear = 0;
  split = 0;
  impact = 0;
  dim = 1;
  saturation = 1;
  crt = 0;
  shockX = 0.5;
  shockY = 0.5;
  shockR = 0;
  shock = 0;
  zoom = 0;
  focusX = 0.5;
  focusY = 0.5;
  focusR = 0.2;
  focus = 0;
  drainX = 0.5;
  drainY = 0.5;
  drainR = 0.12;
  drain = 0;
  speedX = 0.5;
  speedY = 0.5;
  speed = 0;
  stillGrain = false;
  grade: BroadcastGrade = { ...NEUTRAL_BROADCAST_GRADE };

  /** Shared by every node this instance builds (set by {@link update}). */
  readonly uniforms: BroadcastUniforms = {
    time: uniform(0), vhs: uniform(0.85), tear: uniform(0), split: uniform(0), impact: uniform(0), dim: uniform(1),
    bloom: uniform(0.5), lift: uniform(new THREE.Vector3()), gain: uniform(new THREE.Vector3(1, 1, 1)),
    saturation: uniform(1), contrast: uniform(1), grain: uniform(0.018), crt: uniform(0),
    shock: uniform(new THREE.Vector4()), zoom: uniform(0), focus: uniform(new THREE.Vector4()),
    drain: uniform(new THREE.Vector4()), speed: uniform(new THREE.Vector4()), threshold: uniform(1),
  };

  private target: { pipeline: THREE.RenderPipeline; scene: THREE.Scene; camera: THREE.Camera; scenePass: N; node: BroadcastNode; scale: number } | null = null;
  private readonly nodes = new Set<BroadcastNode>();

  /** Push the public fields into the uniforms (`timeMs` drives tape noise, tears and grain). */
  update(timeMs: number): void {
    const u = this.uniforms as Record<keyof BroadcastUniforms, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const g = this.grade;
    u.time.value = this.stillGrain ? 0 : (timeMs / 1000) % 1000;
    u.vhs.value = this.vhs;
    u.tear.value = this.tear;
    u.split.value = this.split * 0.006;
    u.impact.value = this.impact;
    u.dim.value = this.dim;
    u.crt.value = this.crt;
    u.shock.value.set(this.shockX, this.shockY, this.shockR, this.shock * 0.8);
    u.zoom.value = this.zoom;
    u.focus.value.set(this.focusX, this.focusY, this.focusR, this.focus);
    u.drain.value.set(this.drainX, this.drainY, this.drainR, this.drain);
    u.speed.value.set(this.speedX, this.speedY, 0, this.speed);
    u.bloom.value = g.bloom / BROADCAST_BLOOM_LEVELS;
    u.lift.value.set(...g.lift);
    u.gain.value.set(...g.gain);
    u.saturation.value = g.saturation * this.saturation;
    u.contrast.value = g.contrast;
    u.grain.value = 0.008 + 0.01 * this.vhs;
  }

  /** A broadcast node over `source` (a sampleable texture node), sharing this instance's uniforms. */
  createNode(source: N, opts: BroadcastNodeOptions = {}): BroadcastNode {
    const n = new BroadcastNode(source, this.uniforms, opts);
    this.nodes.add(n);
    return n;
  }

  /**
   * A `GamePipeline` post effect (`pipeline.addPostEffect('broadcast', post.effect())`): bloom + broadcast composite
   * over the pipeline's display-referred image, in linear light. Use with `toneMap: 'none'` for the original look.
   */
  effect(): (input: N, ctx: BroadcastEffectContext) => N {
    return (input, ctx) => {
      const node = ctx.own(this.createNode(ctx.toTexture(input), { decode: ctx.toLinear, encode: ctx.toDisplay }));
      const dispose = node.dispose.bind(node);
      node.dispose = () => { this.nodes.delete(node); dispose(); };
      return node;
    };
  }

  /**
   * Render `scene` through the broadcast chain into `target` (linear colour). The scene pass and node are built on
   * first use (and rebuilt if `scene` / `camera` change); the pass renders at `resolutionScale` × the drawing buffer.
   */
  renderToTarget(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, target: THREE.RenderTarget, resolutionScale = 1): void {
    let t = this.target;
    if (!t || t.scene !== scene || t.camera !== camera) {
      this.disposeTarget();
      const scenePass = pass(scene, camera);
      const node = this.createNode(scenePass.getTextureNode('output'), { resolutionScale });
      const pipeline = new THREE.RenderPipeline(renderer, node);
      pipeline.outputColorTransform = false;
      t = this.target = { pipeline, scene, camera, scenePass, node, scale: -1 };
    }
    if (t.scale !== resolutionScale) {
      t.scale = resolutionScale;
      t.scenePass.setResolutionScale(resolutionScale);
      t.node.resolutionScale = resolutionScale;
    }
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    try {
      t.pipeline.render();
    } finally {
      renderer.setRenderTarget(prev);
    }
  }

  private disposeTarget(): void {
    const t = this.target;
    if (!t) return;
    this.target = null;
    t.pipeline.dispose();
    t.scenePass.dispose();
    this.nodes.delete(t.node);
    t.node.dispose();
  }

  dispose(): void {
    this.disposeTarget();
    for (const n of [...this.nodes]) n.dispose();
    this.nodes.clear();
  }
}
