/**
 * 6.25 far fog: the second tier of the fog (RDR2, Bauer SIGGRAPH 2019 slides 27, 49–51). The froxel volume covers the
 * first 180 m of view depth; past it the same global medium (`fogGlobalDensity`: ground mist + haze) is ray-marched per pixel at half
 * resolution, out to the scene (sky pixels are left to the sky, as the height fog always did), with the froxels'
 * lighting model: sun × phase × visibility (clouds' shadow and light maps, the terrain shadow map) plus the ambient
 * fog colour × the sky probes' local sky light. Until 6.25 nothing fogged the scene past 180 m whenever the froxels
 * were on (Medium and up): the height fog only runs without them.
 *
 * Integration: 16 steps spaced geometrically from the froxels' far edge to the surface; each segment's optical depth
 * is each exponential layer integrated exactly along it, and its in-scattering is the energy-conserving
 * `S·(1 − e^(−τ))` (Hillaire 2016 Eq. 17 with albedo 1) at one jittered point in it. Upsampled with a depth-aware
 * 4-tap filter so mountain silhouettes keep their edge.
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, context, dot, exp, float, floor, Fn, fract, getViewPosition, If, length, Loop, max, min, mix, normalize, pow,
  screenUV, select, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { TERRAIN_HALF, TERRAIN_SIZE } from '../terrain/terrainLod';
import { CLOUD_SKY_DEPTH, type CloudSystem } from './clouds';
import {
  FOG_FALLOFF, FOG_FLOOR, fogGroundSigma, fogHazeSigma, fogPhase, FROXEL_FAR, HAZE_FALLOFF, HAZE_FLOOR, type FroxelUniforms,
} from './froxels';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * March steps per pixel, and the farthest fogged distance (m). Sky is depth ≥ `CLOUD_SKY_DEPTH` (1 − 1e-5): the post
 * chain's usual 0.9995 is only ~2000 × the near plane, which would call every far hill sky and leave it unfogged.
 */
export const FAR_FOG_STEPS = 16;
const FAR_FOG_MAX = 40000.0;
const SKY_DEPTH = CLOUD_SKY_DEPTH;

const farQuad = new THREE.QuadMesh(new THREE.NodeMaterial());
let farState = undefined as unknown as THREE.RendererUtils.RendererState;

/**
 * Optical depth of one exponential layer (`σ0 · e^(−k · max(y − floor, 0))`) along `len` metres of a ray from height
 * `y0` with direction height `dirY`: `σ0·(e^(−k·h0) − e^(−k·h1)) / (k·dirY)`, heights above the floor clamped at 0.
 */
const layerOpticalDepth = (sigma0: N, k: number, floor: number, y0: N, dirY: N, len: N): N => {
  const ha = max(y0.sub(floor), 0.0);
  const hb = max(y0.add(dirY.mul(len)).sub(floor), 0.0);
  const e0 = exp(min(ha.mul(-k), 80.0));
  const e1 = exp(min(hb.mul(-k), 80.0));
  const kd = dirY.mul(k);
  // Near-level rays (and rays entirely below the floor, where both heights clamp to 0): density × length.
  const flat = abs(kd).lessThan(1e-7).or(abs(ha.sub(hb)).lessThan(1e-3));
  return select(flat, sigma0.mul(e0).mul(len), max(sigma0.mul(e0.sub(e1)).div(kd), 0.0));
};

export class FarFogNode extends THREE.TempNode {
  static get type(): string { return 'FarFogNode'; }
  private readonly rt: THREE.RenderTarget;
  private readonly mat = new THREE.NodeMaterial();
  private readonly size = new THREE.Vector2();
  private lastW = 0;
  private lastH = 0;
  private built = false;
  private readonly uTexel = uniform(new THREE.Vector2(1, 1));
  private readonly uHalfRes = uniform(new THREE.Vector2(1, 1));

  constructor(
    private readonly u: FroxelUniforms,
    private readonly depthTex: N,
    private readonly clouds: CloudSystem | null,
    private readonly terrainShadowTex: THREE.Texture | null,
    /** True when the post chain renders this pass itself, flat, after its depth pre-pass (see GodRaysNode). */
    private readonly depthZero = false,
  ) {
    super('vec4');
    this.rt = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.rt.texture.minFilter = this.rt.texture.magFilter = THREE.LinearFilter;
    this.rt.texture.generateMipmaps = false;
    this.rt.texture.name = 'far fog';
    this.updateBeforeType = depthZero ? THREE.NodeUpdateType.NONE : THREE.NodeUpdateType.FRAME;
    if (depthZero) this.buildMaterial();
  }

  render(renderer: THREE.Renderer): void {
    if (!this.built) this.buildMaterial();
    farState = THREE.RendererUtils.resetRendererState(renderer, farState);
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, Math.round(this.size.x * 0.5));
    const h = Math.max(1, Math.round(this.size.y * 0.5));
    if (w !== this.lastW || h !== this.lastH) {
      this.lastW = w;
      this.lastH = h;
      this.rt.setSize(w, h);
      this.uTexel.value.set(1 / w, 1 / h);
      this.uHalfRes.value.set(w, h);
    }
    renderer.autoClear = false;
    farQuad.material = this.mat;
    renderer.setRenderTarget(this.rt);
    farQuad.render(renderer);
    THREE.RendererUtils.restoreRendererState(renderer, farState);
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    if (!this.depthZero) this.render(frame.renderer as THREE.Renderer);
    return undefined;
  }

  /** View-space distance along the pixel's ray at `uv`, and whether it is sky. */
  private rayDist(uv: N): { dist: N; sky: N; dir: N } {
    const d = this.depthTex.sample(uv).r;
    const sky = d.greaterThanEqual(SKY_DEPTH);
    const vp = getViewPosition(uv, select(sky, float(SKY_DEPTH), d), this.u.uProjInv);
    const wp = this.u.uCamWorld.mul(vec4(vp, 1.0)).xyz;
    const ray = wp.sub(this.u.uCamPos);
    const dist = length(ray);
    return { dist, sky, dir: ray.div(max(dist, 1e-4)) };
  }

  private buildMaterial(shared?: N): void {
    this.built = true;
    if (shared) this.mat.contextNode = shared;
    const u = this.u;
    this.mat.fragmentNode = Fn(() => {
      const r = this.rayDist(screenUV);
      const dir = r.dir.toVar();
      const out = vec4(0, 0, 0, 1).toVar();
      // The froxels end at view depth FROXEL_FAR: along this ray that is FROXEL_FAR / cos(angle to the view axis).
      const fwd = normalize(u.uCamWorld.mul(vec4(0, 0, -1, 0)).xyz);
      const tStart = float(FROXEL_FAR).div(max(dot(dir, fwd), 0.08)).toVar();
      const tEnd = min(r.dist, float(FAR_FOG_MAX)).toVar();
      If(r.sky.not().and(tEnd.greaterThan(tStart.add(1.0))), () => {
        const sigG = fogGroundSigma(u).toVar();
        const sigH = fogHazeSigma(u).toVar();
        const cosT = dot(dir, u.uSunDir);
        const phase = fogPhase(cosT, u.uPhaseMode).toVar();
        const sunUp = smoothstep(-0.04, 0.14, u.uSunDir.y).mul(float(1.0).sub(u.uNight)).toVar();
        const sunCol = (u.uSunCol as N).mul(phase.mul(1.65)).mul(sunUp).toVar();
        const ambCol = (u.uFogCol as N).mul(0.55).toVar();
        // Interleaved gradient noise (fixed per pixel: no history to average a per-frame pattern away).
        const px = floor(screenUV.mul(this.uHalfRes));
        const jit = fract(float(52.9829189).mul(fract(dot(px, vec2(0.06711056, 0.00583715))))).toVar();
        const ratio = tEnd.div(tStart).toVar();
        const scat = vec3(0).toVar();
        const trans = float(1).toVar();
        Loop(FAR_FOG_STEPS, ({ i }: { i: N }) => {
          If(trans.greaterThan(0.004), () => {
            const t0 = tStart.mul(pow(ratio, float(i).div(FAR_FOG_STEPS))).toVar();
            const t1 = tStart.mul(pow(ratio, float(i).add(1.0).div(FAR_FOG_STEPS))).toVar();
            const len = t1.sub(t0);
            const y0 = u.uCamPos.y.add(dir.y.mul(t0));
            const tau = layerOpticalDepth(sigG, FOG_FALLOFF, FOG_FLOOR, y0, dir.y, len)
              .add(layerOpticalDepth(sigH, HAZE_FALLOFF, HAZE_FLOOR, y0, dir.y, len)).toVar();
            If(tau.greaterThan(1e-5), () => {
              const p = u.uCamPos.add(dir.mul(mix(t0, t1, jit))).toVar();
              const vis = float(1).toVar();
              if (this.clouds) vis.mulAssign(mix(float(0.35), float(1.0), this.clouds.sunVisibilityAt(p)));
              if (this.terrainShadowTex) {
                const tUv = p.xz.add(TERRAIN_HALF).div(TERRAIN_SIZE);
                const inT = tUv.x.greaterThan(0).and(tUv.x.lessThan(1)).and(tUv.y.greaterThan(0)).and(tUv.y.lessThan(1));
                vis.mulAssign(select(inT, texture(this.terrainShadowTex, clamp(tUv, 0.005, 0.995)).level(float(0)).r, float(1.0)));
              }
              const sky: N = this.clouds ? this.clouds.skyAmbientAt(p) : float(1);
              const S = ambCol.mul(sky).add(sunCol.mul(vis));
              const segT = exp(tau.negate());
              scat.addAssign(trans.mul(S).mul(float(1).sub(segT)));
              trans.mulAssign(segT);
            });
          });
        });
        out.assign(vec4(scat, trans));
      });
      return out;
    })();
    this.mat.needsUpdate = true;
  }

  setup(builder: THREE.NodeBuilder): N {
    if (!this.built) this.buildMaterial(context((builder as N).getSharedContext()));
    // Depth-aware upsample: the 4 half-res texels round this pixel, bilinear weights × how close each texel's surface
    // is to this pixel's (relative distance), so fogged far hills don't bleed onto near silhouettes and vice versa.
    return Fn(() => {
      const me = this.rayDist(screenUV);
      const myDist = select(me.sky, float(1e7), me.dist).toVar();
      const tx = this.uTexel as N;
      const base = screenUV.div(tx).sub(0.5).toVar();
      const i0 = floor(base);
      const f = base.sub(i0).toVar();
      const acc = vec4(0).toVar();
      const wSum = float(0).toVar();
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const tuv = i0.add(vec2(ox, oy)).add(0.5).mul(tx);
        const o = this.rayDist(tuv);
        const oDist = select(o.sky, float(1e7), o.dist);
        const bw = mix(float(1).sub(f.x), f.x, float(ox)).mul(mix(float(1).sub(f.y), f.y, float(oy)));
        const rel = abs(oDist.sub(myDist)).div(max(myDist, 1.0));
        const w = bw.mul(exp(rel.mul(-12.0))).add(1e-4);
        acc.addAssign(texture(this.rt.texture, clamp(tuv, 0, 1)).mul(w));
        wSum.addAssign(w);
      }
      const v = acc.div(wSum).toVar();
      // Sky stays untouched (and pixels inside the froxels' range get trans 1 from the march).
      return select(me.sky, vec4(0, 0, 0, 1), v);
    })();
  }

  dispose(): void {
    this.rt.dispose();
    this.mat.dispose();
    super.dispose();
  }
}
