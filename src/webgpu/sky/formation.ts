import * as THREE from 'three/webgpu';
import {
  abs,
  Break,
  clamp,
  context,
  cos,
  dot,
  exp,
  float,
  Fn,
  getViewPosition,
  If,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  outputStruct,
  pow,
  property,
  renderOutput,
  select,
  screenCoordinate,
  screenUV,
  step,
  sin,
  smoothstep,
  texture,
  texture3DLevel,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { type CloudSystem, type CloudPostUniforms } from './clouds';
import { blueNoiseTexture } from '../core/bluenoise';
import { sculptCloud, type CloudShape } from './sculpt';
import { formationLighting } from './formationScatter';
import { marchStorm } from './stormMarch';
import type { StormFront } from './stormFront';
import { bakeFormationLight } from './formationLight';
export type { CloudShape } from './sculpt';

export type FormationQuality = 'phone' | 'balanced' | 'fine';
const budgets = {
  phone: { size: 56, steps: 42, scale: 0.64, pixels: 320000 },
  balanced: { size: 80, steps: 68, scale: 0.85, pixels: 920000 },
  fine: { size: 112, steps: 108, scale: 1, pixels: 2100000 },
};
export interface CloudFormationOptions {
  shape?: CloudShape;
  seed?: number;
  quality?: FormationQuality;
  /** Cube centre in world metres. */
  center?: THREE.Vector3;
  /** Cube edge length, metres. */
  size?: number;
}

/**
 * One bounded, illuminated cloud embedded in the distant sky. Attach to
 * sky.cloudSystem.formation before first render. The caller owns dispose().
 */
export class CloudFormation {
  readonly quality: FormationQuality;
  readonly center: THREE.Vector3;
  readonly field: THREE.Data3DTexture;
  private readonly data: Uint8Array;
  private density: Float32Array;
  private readonly lastSun = new THREE.Vector3();
  private kind: CloudShape;
  private key: number;
  readonly controls = {
    center: uniform(new THREE.Vector3()),
    size: uniform(5000),
    erosion: uniform(1),
    density: uniform(1),
    time: uniform(0),
    spin: uniform(0),
    shear: uniform(1),
    bounce: uniform(1),
    shadow: uniform(0.44),
    haze: uniform(1),
  };
  get shape() {
    return this.kind;
  }
  get seed() {
    return this.key;
  }
  constructor(options: CloudFormationOptions = {}) {
    this.center = this.controls.center.value;
    this.center.copy(options.center ?? new THREE.Vector3(0, 3300, 0));
    this.controls.size.value = Math.max(1, options.size ?? 5000);
    this.quality = options.quality ?? 'balanced';
    const n = budgets[this.quality].size;
    this.data = new Uint8Array(n ** 3 * 4);
    this.field = new THREE.Data3DTexture(this.data, n, n, n);
    this.field.minFilter = this.field.magFilter = THREE.LinearFilter;
    this.field.name = 'cloud formation: density and light';
    this.kind = options.shape ?? 'cumulus';
    this.key = (options.seed ?? 18) >>> 0;
    this.controls.spin.value = this.kind === 'supercell' ? 1 : 0;
    this.density = sculptCloud(this.kind, this.key, n);
  }
  regenerate(shape: CloudShape, seed: number): void {
    if (this.key === seed >>> 0 && this.kind === shape) return;
    this.kind = shape;
    this.key = seed >>> 0;
    this.controls.spin.value = shape === 'supercell' ? 1 : 0;
    this.density = sculptCloud(shape, this.key, budgets[this.quality].size);
    this.lastSun.set(0, 0, 0);
  }
  /** Refresh at roughly two degrees of solar travel. A camera move costs no rebake. */
  illuminate(direction: THREE.Vector3): boolean {
    if (this.lastSun.distanceToSquared(direction) < 0.0012) return false;
    this.lastSun.copy(direction).normalize();
    bakeFormationLight(this.density, budgets[this.quality].size, this.lastSun.toArray(), this.data);
    this.field.needsUpdate = true;
    return true;
  }
  dispose(): void {
    this.field.dispose();
  }
}

type N = any;
/** Ray-box intersection in unit space, including origins inside the medium. */
function interval(origin: N, dir: N) {
  const inv = step(vec3(0), dir)
    .mul(2)
    .sub(1)
    .div(max(abs(dir), vec3(1e-6)));
  const t0 = origin.negate().mul(inv),
    t1 = float(1).sub(origin).mul(inv);
  const lo = min(t0, t1).toVar(),
    hi = max(t0, t1).toVar();
  return { start: max(0, max(lo.x, max(lo.y, lo.z))).toVar(), end: min(hi.x, min(hi.y, hi.z)).toVar() };
}

/** Scene-linear scattering and background transmission, before fog and tone mapping. */
export class FormationNode extends THREE.TempNode {
  static get type() {
    return 'FormationNode';
  }
  private readonly isolated = uniform(0);
  private readonly rt: THREE.RenderTarget;
  private readonly mat = new THREE.NodeMaterial();
  private readonly quad = new THREE.QuadMesh(this.mat);
  private readonly size = new THREE.Vector2();
  private state = undefined as unknown as THREE.RendererUtils.RendererState;
  private built = false;
  constructor(
    private readonly formation: CloudFormation | StormFront,
    private readonly sky: CloudSystem,
    private readonly depthTex: N,
    private readonly camera: CloudPostUniforms,
    private readonly flat: boolean,
    withDecks = false,
  ) {
    super('vec4');
    this.rt = new THREE.RenderTarget(1, 1, {
      type: THREE.HalfFloatType, depthBuffer: false, count: withDecks ? 2 : 1,
    });
    this.rt.texture.name = 'cloud formation';
    if (withDecks) {
      const moments = this.rt.textures[1];
      moments.name = 'cloud formation: distance and opacity';
      moments.format = THREE.RGFormat;
      moments.minFilter = moments.magFilter = THREE.LinearFilter;
      moments.generateMipmaps = false;
    }
    this.updateBeforeType = flat ? THREE.NodeUpdateType.NONE : THREE.NodeUpdateType.FRAME;
    if (flat) this.buildMaterial();
  }
  render(renderer: THREE.Renderer): void {
    if (!this.built) this.buildMaterial();
    this.formation.illuminate(this.sky.uniforms.sunDir.value);
    renderer.getDrawingBufferSize(this.size);
    const b = budgets[this.formation.quality];
    const pixels = Math.max(1, this.size.x * this.size.y);
    const f = this.formation;
    const detail = 'companions' in f && f.adaptive ? f.budget.scale : 1;
    const scale = this.isolated.value
      ? Math.min(2, Math.sqrt(2100000 / pixels))
      : Math.min(b.scale, Math.sqrt(b.pixels / pixels)) * detail;
    this.rt.setSize(Math.max(1, Math.round(this.size.x * scale)), Math.max(1, Math.round(this.size.y * scale)));
    this.state = THREE.RendererUtils.resetRendererState(renderer, this.state);
    try {
      renderer.autoClear = false;
      renderer.setRenderTarget(this.rt);
      this.quad.render(renderer);
    } finally {
      THREE.RendererUtils.restoreRendererState(renderer, this.state);
    }
  }
  /** Read back a straight-alpha sRGB cutout of the current view, without terrain or sky. */
  async cutout(renderer: THREE.Renderer): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
    this.isolated.value = 1;
    try {
      this.render(renderer);
    } finally {
      this.isolated.value = 0;
    }
    // Resolve four neighbouring samples per output pixel on smaller screens.
    const factor = this.rt.width >= this.size.x * 1.98 ? 2 : 1;
    const width = Math.round(this.rt.width / factor),
      height = Math.round(this.rt.height / factor);
    const out = new THREE.RenderTarget(width, height, { depthBuffer: false });
    const mat = new THREE.NodeMaterial();
    const source = texture(this.rt.texture, screenUV);
    const alpha = float(1).sub(source.a);
    mat.fragmentNode = renderOutput(
      vec4(source.rgb.div(max(alpha, 0.0001)), alpha),
      THREE.ACESFilmicToneMapping,
      THREE.SRGBColorSpace,
    );
    const quad = new THREE.QuadMesh(mat);
    try {
      const state = THREE.RendererUtils.resetRendererState(
        renderer,
        undefined as unknown as THREE.RendererUtils.RendererState,
      );
      try {
        renderer.setRenderTarget(out);
        quad.render(renderer);
      } finally {
        THREE.RendererUtils.restoreRendererState(renderer, state);
      }
      const pixels = (await renderer.readRenderTargetPixelsAsync(out, 0, 0, width, height)) as Uint8Array;
      const row = width * 4;
      const data = new Uint8ClampedArray(row * height);
      const flip = renderer.coordinateSystem === THREE.WebGLCoordinateSystem;
      // WebGPU pads all but the last row to its 256-byte alignment.
      const stride = height > 1 ? (pixels.length - row) / (height - 1) : row;
      for (let y = 0; y < height; y++) {
        const off = stride * (flip ? height - 1 - y : y);
        data.set(pixels.subarray(off, off + row), row * y);
      }
      return { width, height, data };
    } finally {
      mat.dispose();
      out.dispose();
    }
  }
  updateBefore(frame: THREE.NodeFrame): undefined {
    if (!this.flat) this.render(frame.renderer as THREE.Renderer);
    return undefined;
  }
  setup(builder: THREE.NodeBuilder): N {
    if (!this.built) this.buildMaterial(context((builder as N).getSharedContext()));
    return this.sampleOutput(screenUV);
  }
  sampleOutput(uv: N): N {
    return texture(this.rt.texture, uv);
  }
  /** Visible distance × opacity (km) and opacity before surface shadowing. Only built alongside decks. */
  sampleMoments(uv: N): N {
    return texture(this.rt.textures[1], uv).rg;
  }
  private buildMaterial(shared?: N): void {
    this.built = true;
    if (shared) this.mat.contextNode = shared;
    const { formation: f, sky, camera: cam } = this;
    const u = sky.uniforms,
      c = f.controls;
    const { steps } = budgets[f.quality];
    const light = (p: N) => texture3DLevel(f.field, p, float(0));
    // Accumulate in cube widths, then store kilometres. Divide by opacity only
    // after bilinear filtering so empty texels never pull a cloud toward the eye.
    const localDepth = this.rt.textures.length > 1 ? property('vec2') : undefined;
    const march = Fn(() => {
      if (localDepth) localDepth.assign(vec2(0));
      const depth = select(this.isolated.greaterThan(0.5), float(1), this.depthTex.sample(screenUV).r).toVar();
      const vp = getViewPosition(screenUV, depth, cam.projInv);
      const ray = cam.camWorld.mul(vec4(vp, 0)).xyz.toVar();
      const rd = normalize(ray).toVar();
      const size = max(1, c.size);
      const origin = cam.camPos.sub(c.center).div(size).add(0.5).toVar();
      const wall = length(ray).div(size).toVar();
      const jitter = texture(blueNoiseTexture(), screenCoordinate.div(64)).level(float(0)).r.toVar();
      if ('companions' in f)
        return marchStorm(f, sky, origin.sub(0.5), rd, wall, depth.lessThan(0.999999), jitter, localDepth);
      const range = interval(origin, rd);
      const end = min(range.end, wall).toVar();
      const trans = float(1).toVar(),
        scattering = vec3(0).toVar();
      const day = smoothstep(-0.07, 0.13, u.sunDir.y).toVar();
      const thickness = max(c.density, 0).toVar();
      const sun = u.sunDir;
      // Shadow on surfaces beyond or underneath the cell. Sample the integrated
      // column at the sun ray's entry point, even when the camera misses the box.
      const shadow = float(1).toVar();
      If(depth.lessThan(0.999999).and(day.greaterThan(0)), () => {
        const surface = origin.add(rd.mul(wall)).toVar();
        const s = interval(surface, sun);
        If(s.end.greaterThan(s.start), () => {
          const visibility = light(surface.add(sun.mul(s.start))).g;
          shadow.assign(mix(1, pow(max(0.001, visibility), thickness), day.mul(c.shadow)));
        });
      });
      If(end.greaterThan(range.start).and(thickness.greaterThan(0)), () => {
        const dt = end.sub(range.start).div(steps).toVar();
        // Stable screen-space stratification. No history is needed for this volume.
        const t = range.start.add(dt.mul(jitter)).toVar();
        const lightAt = formationLighting(u, rd, c.haze);
        const drift = c.time.mul(0.009).toVar();
        const rotation = c.time.mul(c.spin).mul(0.049).toVar();
        const flow = vec3(drift.mul(c.shear), drift, drift.mul(0.25)).toVar();
        const extinction = dt.mul(115).mul(thickness).toVar();
        const detail = clamp(c.erosion, 0, 2).toVar();
        Loop(steps, () => {
          If(trans.lessThan(0.002), () => {
            Break();
          });
          const p = origin.add(rd.mul(t)).toVar();
          const h = p.y.sub(0.5) as THREE.Node<'float'>;
          const angle = rotation.add(h.mul(c.spin).mul(0.65));
          const xz = p.xz.sub(0.5);
          const local = vec3(
            xz.x.mul(cos(angle)).sub(xz.y.mul(sin(angle))),
            h,
            xz.y.mul(cos(angle)).add(xz.x.mul(sin(angle))),
          )
            .add(0.5)
            .toVar();
          const q = local.sub(flow.mul(vec3(h.add(0.65), 1, 0.7))).toVar();
          const billow = texture3DLevel(sky.shapeTex, q.mul(1.95), float(0)).toVar();
          // Shallow buoyant rolls displace the broad lobes independently of the
          // rising, finer detail. Keep the deformation bounded at every face.
          const lift = sin(drift.mul(7).add(local.x.mul(14)).add(local.z.mul(9))).mul(0.014);
          const offset = billow.rgb
            .sub(vec3(0.32, 0.48, 0.48))
            .mul(0.128)
            .add(vec3(lift.mul(h).mul(c.shear), lift, 0))
            .mul(smoothstep(vec3(0), vec3(0.13), min(p, vec3(1).sub(p))))
            .mul(detail);
          const uvw = p.add(offset).toVar();
          const field = light(uvw).toVar();
          If(field.r.greaterThan(0.001), () => {
            const cells = texture3DLevel(sky.detailTex, q.mul(7.3).add(billow.rgb.mul(0.12)), float(0)).toVar();
            const structure = billow.g
              .mul(0.37)
              .add(cells.r.mul(0.36))
              .add(cells.g.mul(0.18))
              .add(cells.a.mul(0.09))
              .toVar();
            let erosion: N = float(0.57).sub(structure.sub(0.5).mul(2.1));
            if (f.quality !== 'phone') {
              const fringe = texture3DLevel(
                sky.detailTex,
                q.mul(21.1).sub(flow).add(cells.rgb.mul(0.16)),
                float(0),
              ).toVar();
              erosion = erosion.add(float(0.49).sub(fringe.r).mul(0.59)).add(float(0.45).sub(fringe.g).mul(0.18));
            }
            const d = max(0, field.r.sub(clamp(erosion, 0.03, 0.96).mul(0.72).mul(detail))).toVar();
            const opacity = float(1)
              .sub(exp(extinction.mul(d).negate()))
              .toVar();
            const source = lightAt(field, thickness, cells.r, detail, c.bounce, t.mul(size));
            if (localDepth) localDepth.addAssign(vec2(t, 1).mul(opacity).mul(trans));
            scattering.addAssign(source.mul(opacity.mul(trans)));
            trans.mulAssign(float(1).sub(opacity));
          });
          t.addAssign(dt);
        });
      });
      return vec4(scattering, trans.mul(shadow));
    })();
    this.mat.fragmentNode = localDepth
      ? outputStruct(march, localDepth.mul(vec2(max(1, c.size).mul(0.001), 1)))
      : march;
    this.mat.needsUpdate = true;
  }
  dispose(): void {
    this.rt.dispose();
    this.mat.dispose();
    super.dispose();
  }
}
