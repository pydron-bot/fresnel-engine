/**
 * Cheaper shading for distant pixels (Item 8 of docs/archive/engine/OPTIMIZATION_BACKLOG.md):
 *
 * 1. **Cheaper distant material variants ({@link createDistantMaterial})**:
 *    Strips normal maps, roughness/metalness/AO/bump maps, clearcoat, sheen and IBL fetches into a
 *    lightweight `MeshLambertNodeMaterial` (or matte `MeshStandardNodeMaterial`) that preserves base
 *    albedo, diffuse map, vertex colours, emissive and alphaTest — paired directly with `InstanceCuller`
 *    LOD levels (`AutoLodLevelSpec.distantMaterial: true`) so distant cars/props drop PBR overhead
 *    with zero mid-game shader compiles.
 * 2. **Distance-adaptive detail fade ({@link distantShadingUniforms}, {@link distantDetailFactor})**:
 *    Shared TSL uniform `uDistantShadingBias` (0..1, driven automatically by `GamePipeline`'s
 *    `GpuBudgetGovernor`) that shifts detail/bump/specular fade distances inward under GPU pressure.
 * 3. **Generalised Software Variable-Rate Shading ({@link VariableRateShadingNode})**:
 *    Extracted and generalised from Render Lab's `SoftwareVrsNode` (`perfLab.ts`) into a reusable core
 *    node decoupled from Render Lab's scene, adding depth-aware distant coarsening (`uDistanceBias`)
 *    and pure-CPU rate classifier ({@link classifyVrsRateCpu}) for deterministic tests.
 */
import * as THREE from 'three/webgpu';
import { setShadowCut } from './shadowCut';
import {
  abs, cameraPosition, clamp, context, dot, float, floor, Fn, length, max, min, mix,
  positionWorld, screenUV, select, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Shared uniforms updated per-frame by `GamePipeline` (zero-compile). */
export const distantShadingUniforms = {
  /** Governor-driven bias in [0, 1] (0 = default distances, 1 = aggressive distant simplification). */
  uDistantShadingBias: uniform(0.0),
};

export interface DistantMaterialOptions {
  /**
   * Use `MeshLambertNodeMaterial` (cheapest diffuse-only lighting, no GGX/IBL specular) vs matte
   * `MeshStandardNodeMaterial` with maps stripped (default `'lambert'`).
   */
  mode?: 'lambert' | 'matte-standard';
  /** Keep the base albedo `map` texture if present (default true). */
  keepMap?: boolean;
  /** Optional debug suffix for material name. */
  nameSuffix?: string;
}

/**
 * Create a lightweight distant-LOD material variant from any standard/physical/basic material.
 * Preserves base `color`, `map` (optional), `vertexColors`, `emissive`, `side`, `alphaTest`, and
 * `transparent`/`opacity`, while dropping normal/roughness/metalness/bump/AO maps and specular/IBL lobes.
 */
export function createDistantMaterial(
  source: THREE.Material | THREE.Material[],
  opts: DistantMaterialOptions = {},
): THREE.Material | THREE.Material[] {
  if (Array.isArray(source)) {
    return source.map((m) => createDistantMaterial(m, opts) as THREE.Material);
  }
  const src = source as THREE.MeshStandardMaterial;
  const mode = opts.mode ?? 'lambert';
  const keepMap = opts.keepMap !== false;
  const suffix = opts.nameSuffix ?? ' (distant)';

  if (mode === 'matte-standard') {
    const mat = new THREE.MeshStandardNodeMaterial({
      color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
      map: keepMap ? (src.map ?? null) : null,
      vertexColors: !!src.vertexColors,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.0,
      emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: src.emissiveIntensity ?? 1,
      side: src.side,
      alphaTest: src.alphaTest ?? 0,
      transparent: !!src.transparent,
      opacity: src.opacity ?? 1,
      fog: src.fog !== false,
    });
    mat.name = `${src.name || 'material'}${suffix}`;
    mat.userData.twinShape = 'fe-distant-std';
    if (!mat.transparent && !(mat.alphaTest > 0)) setShadowCut(mat, () => {});
    return mat;
  }

  const mat = new THREE.MeshLambertNodeMaterial({
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    map: keepMap ? (src.map ?? null) : null,
    vertexColors: !!src.vertexColors,
    emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
    emissiveIntensity: src.emissiveIntensity ?? 1,
    side: src.side,
    alphaTest: src.alphaTest ?? 0,
    transparent: !!src.transparent,
    opacity: src.opacity ?? 1,
    fog: src.fog !== false,
  });
  mat.name = `${src.name || 'material'}${suffix}`;
  mat.userData.twinShape = 'fe-distant-lambert';
  if (!mat.transparent && !(mat.alphaTest > 0)) setShadowCut(mat, () => {});
  return mat;
}

/**
 * Pure CPU mirror of {@link distantDetailFactor}: returns a detail weight in `[0, 1]`
 * (`1` = full detail near camera, `0` = simplified shading beyond `farDist`).
 * `bias` in `[0, 1]` pulls `nearDist` and `farDist` inward by up to 45% under GPU pressure.
 */
export function evalDistantDetailFactor(
  dist: number,
  nearDist: number,
  farDist: number,
  bias = 0,
): number {
  const b = Math.max(0, Math.min(1, bias));
  const scale = 1 - b * 0.45;
  const near = Math.max(0, nearDist * scale);
  const far = Math.max(near + 1e-3, farDist * scale);
  const t = Math.max(0, Math.min(1, (far - dist) / (far - near)));
  return t * t * (3 - 2 * t);
}

/**
 * TSL node returning a smooth detail weight in `[0, 1]` (`1` close, `0` far), automatically
 * tightened when `distantShadingUniforms.uDistantShadingBias` rises under GPU budget pressure.
 */
export function distantDetailFactor(nearDist: number, farDist: number): N {
  const scale = float(1.0).sub(distantShadingUniforms.uDistantShadingBias.mul(0.45));
  const near = float(nearDist).mul(scale);
  const far = max(near.add(0.001), float(farDist).mul(scale));
  const d = length(cameraPosition.sub(positionWorld));
  return smoothstep(far, near, d);
}

// ============================================================================
// Generalised Software Variable-Rate Shading (VRS)
// ============================================================================

export type VrsRate = '1x1' | '2x1' | '1x2' | '2x2';
export type VrsReconstructionMode = 'duplicate' | 'deblock' | 'edge-search';

export interface VrsClassifyInput {
  /** Center, left, right, down, up pixel luminances. */
  lC: number;
  lL: number;
  lR: number;
  lD: number;
  lU: number;
  /** Horizontal and vertical depth deltas (scaled). */
  dX: number;
  dY: number;
  /** Weber-Fechner contrast threshold (default 0.08). */
  threshold?: number;
  /** Depth value in [0, 1] (higher = farther; optional distance coarsening). */
  depth?: number;
  /** Distance bias in [0, 1] raising threshold for far pixels (default 0). */
  distanceBias?: number;
}

/**
 * Pure CPU mirror of the Drobot Weber-Fechner + depth-edge VRS rate classifier.
 * Returns `'1x1'` (full rate), `'2x1'`, `'1x2'`, or `'2x2'` (quarter rate).
 */
export function classifyVrsRateCpu(inp: VrsClassifyInput): VrsRate {
  const minL = Math.max(Math.min(inp.lC, inp.lL, inp.lR, inp.lD, inp.lU), 0.06);
  const dH = Math.max(Math.abs(inp.lR - inp.lC), Math.abs(inp.lL - inp.lC)) / minL;
  const dV = Math.max(Math.abs(inp.lU - inp.lC), Math.abs(inp.lD - inp.lC)) / minL;
  const eH = Math.max(dH, Math.abs(inp.dX));
  const eV = Math.max(dV, Math.abs(inp.dY));
  const baseThr = Math.max(0.015, inp.threshold ?? 0.08);
  const farBoost = (inp.depth ?? 0) > 0.92 ? 1 + Math.max(0, Math.min(1, inp.distanceBias ?? 0)) * 1.2 : 1;
  const thr = baseThr * farBoost;
  const hiH = eH >= thr;
  const hiV = eV >= thr;
  if (hiH && hiV) return '1x1';
  if (hiH) return '2x1';
  if (hiV) return '1x2';
  return '2x2';
}

export interface VariableRateShadingOptions {
  /** Weber-Fechner contrast threshold (default 0.08). */
  threshold?: number;
  /** Reconstruction mode: `'duplicate'`, `'deblock'`, or `'edge-search'` (default `'edge-search'`). */
  reconstruction?: VrsReconstructionMode;
  /** Visualize shading rates (crimson 1×1, cyan 2×1, yellow 1×2, green 2×2). Default false. */
  debugView?: boolean;
}

const vrsQuad = new THREE.QuadMesh(new THREE.NodeMaterial());
let vrsState: THREE.RendererUtils.RendererState | undefined;

const RECON_INDEX: Record<VrsReconstructionMode, number> = {
  duplicate: 0,
  deblock: 1,
  'edge-search': 2,
};

/**
 * Generalised Drobot Software Variable-Rate Shading post node (decoupled from Render Lab's `BatchHSystem`):
 * classifies 4×4 screen tiles into `1×1`, `2×1`, `1×2`, or `2×2` rates using Weber-Fechner luminance contrast,
 * depth discontinuities, and `distantShadingUniforms.uDistantShadingBias` (coarsening distant low-contrast regions),
 * then reconstructs coarse pixels with selectable duplicate / deblock / edge-search filtering.
 */
export class VariableRateShadingNode extends THREE.TempNode {
  static get type(): string { return 'VariableRateShadingNode'; }
  private readonly rtRate: THREE.RenderTarget;
  private readonly matRate = new THREE.NodeMaterial();
  private readonly texel = uniform(new THREE.Vector2(1, 1));
  readonly uThreshold = uniform(0.08);
  readonly uRecon = uniform(2.0);
  private readonly size = new THREE.Vector2();
  private readonly debugView: boolean;
  private lastW = 0;
  private lastH = 0;

  constructor(
    private readonly srcColor: N,
    private readonly depthTex: N,
    opts: VariableRateShadingOptions = {},
  ) {
    super('vec4');
    this.uThreshold.value = Math.max(0.015, opts.threshold ?? 0.08);
    this.uRecon.value = RECON_INDEX[opts.reconstruction ?? 'edge-search'];
    this.debugView = !!opts.debugView;
    this.rtRate = new THREE.RenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.rtRate.texture.minFilter = this.rtRate.texture.magFilter = THREE.NearestFilter;
    this.rtRate.texture.generateMipmaps = false;
    this.rtRate.texture.name = 'fresnel-vrs-rate';
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;
  }

  setReconstruction(mode: VrsReconstructionMode): void {
    this.uRecon.value = RECON_INDEX[mode];
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    const renderer = frame.renderer as THREE.Renderer;
    vrsState = THREE.RendererUtils.resetRendererState(renderer, vrsState as N);
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, Math.round(this.size.x * 0.25));
    const h = Math.max(1, Math.round(this.size.y * 0.25));
    if (w !== this.lastW || h !== this.lastH) {
      this.lastW = w;
      this.lastH = h;
      this.rtRate.setSize(w, h);
    }
    this.texel.value.set(1 / Math.max(1, this.size.x), 1 / Math.max(1, this.size.y));
    renderer.autoClear = false;
    vrsQuad.material = this.matRate;
    renderer.setRenderTarget(this.rtRate);
    vrsQuad.render(renderer);
    THREE.RendererUtils.restoreRendererState(renderer, vrsState!);
    return undefined;
  }

  setup(builder: THREE.NodeBuilder): N {
    const shared = context((builder as N).getSharedContext());
    this.matRate.contextNode = shared;
    this.matRate.fragmentNode = Fn(() => {
      const p0 = screenUV.toVar();
      const tx = this.texel.x.mul(2.0);
      const ty = this.texel.y.mul(2.0);
      const lum = (c: N) => dot(c, vec3(0.2126, 0.7152, 0.0722));
      const cC = this.srcColor.sample(p0).level(float(0)).rgb;
      const cL = this.srcColor.sample(clamp(p0.sub(vec2(tx, 0.0)), vec2(0.002), vec2(0.998))).level(float(0)).rgb;
      const cR = this.srcColor.sample(clamp(p0.add(vec2(tx, 0.0)), vec2(0.002), vec2(0.998))).level(float(0)).rgb;
      const cD = this.srcColor.sample(clamp(p0.sub(vec2(0.0, ty)), vec2(0.002), vec2(0.998))).level(float(0)).rgb;
      const cU = this.srcColor.sample(clamp(p0.add(vec2(0.0, ty)), vec2(0.002), vec2(0.998))).level(float(0)).rgb;
      const lC = lum(cC), lL = lum(cL), lR = lum(cR), lD = lum(cD), lU = lum(cU);
      const minL = max(min(lC, min(min(lL, lR), min(lD, lU))), float(0.06));
      const dH = max(abs(lR.sub(lC)), abs(lL.sub(lC))).div(minL);
      const dV = max(abs(lU.sub(lC)), abs(lD.sub(lC))).div(minL);
      const d0 = this.depthTex.sample(p0).r;
      const dX = abs(this.depthTex.sample(clamp(p0.add(vec2(tx, 0.0)), vec2(0.002), vec2(0.998))).r.sub(d0)).mul(120.0);
      const dY = abs(this.depthTex.sample(clamp(p0.add(vec2(0.0, ty)), vec2(0.002), vec2(0.998))).r.sub(d0)).mul(120.0);
      const eH = max(dH, dX);
      const eV = max(dV, dY);
      const farBoost = select(d0.greaterThan(0.92), float(1.0).add(distantShadingUniforms.uDistantShadingBias.mul(1.2)), float(1.0));
      const thr = max(this.uThreshold, float(0.015)).mul(farBoost);
      const fullH = smoothstep(thr, thr.mul(1.8), eH);
      const fullV = smoothstep(thr, thr.mul(1.8), eV);
      return vec4(fullH, fullV, clamp(max(eH, eV), 0.0, 1.0), 1.0);
    })();
    this.matRate.needsUpdate = true;

    const rateTex = texture(this.rtRate.texture, screenUV);
    return Fn(() => {
      const r = rateTex.toVar();
      const c0 = this.srcColor.sample(screenUV).level(float(0)).rgb;
      if (this.debugView) {
        const hiH = r.r.greaterThan(0.5);
        const hiV = r.g.greaterThan(0.5);
        const rateCol = select(
          hiH.and(hiV),
          vec3(0.95, 0.18, 0.22),
          select(
            hiH,
            vec3(0.16, 0.84, 0.96),
            select(hiV, vec3(0.96, 0.82, 0.22), vec3(0.18, 0.78, 0.36)),
          ),
        );
        return vec4(mix(c0.mul(0.32), rateCol, 0.72), 1.0);
      }
      const qStep = vec2(this.texel.x.mul(2.0), this.texel.y.mul(2.0));
      const snappedUv = floor(screenUV.div(qStep)).mul(qStep).add(qStep.mul(0.5));
      const cDup = this.srcColor.sample(clamp(snappedUv, vec2(0.002), vec2(0.998))).level(float(0)).rgb;
      const cDeblock = this.srcColor.sample(clamp(mix(screenUV, snappedUv, float(0.45)), vec2(0.002), vec2(0.998))).level(float(0)).rgb;
      const isQuarter = r.r.lessThan(0.5).and(r.g.lessThan(0.5));
      const recon: N = select(
        this.uRecon.lessThan(0.5),
        cDup,
        select(this.uRecon.lessThan(1.5), cDeblock, mix(c0, cDeblock, float(0.35))),
      );
      return vec4(select(isQuarter, recon, c0) as N, 1.0);
    })();
  }

  dispose(): void {
    this.rtRate.dispose();
    this.matRate.dispose();
    super.dispose();
  }
}
