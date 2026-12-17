/**
 * Software Variable-Rate Shading (`SoftwareVrsNode`) and tile/raster debug visualization nodes.
 * Extracted from `webgpu/compute/perfLab.ts` into core `webgpu/post/` so the post-processing chain
 * has no dependency on Render Lab showcase exhibits.
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, context, dFdx, dFdy, dot, float, floor, Fn, getViewPosition, length, max, min, mix,
  screenUV, select, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const ATLAS_GRID = 8;

const vrsQuad = new THREE.QuadMesh(new THREE.NodeMaterial());
let vrsState = undefined as unknown as THREE.RendererUtils.RendererState;

/** Minimal structural contract required by `buildPost` for Software VRS and tile/atlas debug views. */
export interface VrsPostInputs {
  particleAtlasTex: THREE.DataTexture;
  uniforms: {
    uVrsThreshold: N & { value: number };
    uVrsRecon: N & { value: number };
  };
}

/** Minimal structural contract required by `buildPost` for progressive path-tracer overlay views. */
export interface PathTracePostInputs {
  readonly isWebGPU: boolean;
  readonly ptTexture: THREE.Texture;
}

/**
 * H3: Drobot Weber-Fechner contrast + depth/normal edge Software VRS classifier & edge-aware reconstructor.
 * Evaluates local 2×2 / 4×4 directional luma contrast (ΔH, ΔV) and depth discontinuities:
 *  - Smooth sky/flat surfaces -> 2×2 quarter rate (green in Show → shading rate)
 *  - Horizontal/vertical gradients -> 2×1 or 1×2 half rate (cyan/yellow)
 *  - High-contrast/geometric edges -> 1×1 full rate (crimson)
 */
export class SoftwareVrsNode extends THREE.TempNode {
  static get type(): string { return 'SoftwareVrsNode'; }
  private readonly rtRate: THREE.RenderTarget;
  private readonly matRate = new THREE.NodeMaterial();
  private readonly texel = uniform(new THREE.Vector2(1, 1));
  private readonly size = new THREE.Vector2();
  private lastW = 0;
  private lastH = 0;

  constructor(
    private readonly srcColor: N,
    private readonly depthTex: N,
    private readonly uThreshold: N,
    private readonly uRecon: N,
    private readonly debugView: boolean,
  ) {
    super('vec4');
    this.rtRate = new THREE.RenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.rtRate.texture.minFilter = this.rtRate.texture.magFilter = THREE.NearestFilter;
    this.rtRate.texture.generateMipmaps = false;
    this.rtRate.texture.name = 'H3 VRS rate classifier';
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    const renderer = frame.renderer as THREE.Renderer;
    vrsState = THREE.RendererUtils.resetRendererState(renderer, vrsState);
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
    THREE.RendererUtils.restoreRendererState(renderer, vrsState);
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
      // Drobot Weber-Fechner relative contrast
      const dH = max(abs(lR.sub(lC)), abs(lL.sub(lC))).div(minL);
      const dV = max(abs(lU.sub(lC)), abs(lD.sub(lC))).div(minL);
      const d0 = this.depthTex.sample(p0).r;
      const dX = abs(this.depthTex.sample(clamp(p0.add(vec2(tx, 0.0)), vec2(0.002), vec2(0.998))).r.sub(d0)).mul(120.0);
      const dY = abs(this.depthTex.sample(clamp(p0.add(vec2(0.0, ty)), vec2(0.002), vec2(0.998))).r.sub(d0)).mul(120.0);
      const eH = max(dH, dX);
      const eV = max(dV, dY);
      const thr = max(this.uThreshold, float(0.015));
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
        // Show → shading rate: green = 2×2 (quarter), cyan = 2×1 (ΔH), yellow = 1×2 (ΔV), crimson = 1×1 (full)
        const hiH = r.r.greaterThan(0.5);
        const hiV = r.g.greaterThan(0.5);
        const rateCol = select(
          hiH.and(hiV),
          vec3(0.95, 0.18, 0.22), // 1×1 full rate
          select(
            hiH,
            vec3(0.16, 0.84, 0.96), // 2×1 directional
            select(hiV, vec3(0.96, 0.82, 0.22), vec3(0.18, 0.78, 0.36)), // 1×2 vs 2×2 quarter
          ),
        );
        return vec4(mix(c0.mul(0.32), rateCol, 0.72), 1.0);
      }

      // Edge-aware VRS reconstruction (duplicate vs directional deblock vs Hable edge search)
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

/**
 * H4: Uncharted 4 16×16 screen-tile feature classification (`tile shader`) & Nanite micro-triangle HW vs SW raster
 * visualization (`HW vs SW raster`).
 */
export function buildBatchHDebugNode(opts: {
  mode: 'tile shader' | 'HW vs SW raster' | 'particle light atlas';
  sceneColor: N;
  depthTex: N;
  uProjInv: N;
  uCamWorld: N;
  atlasTex: THREE.DataTexture;
}): N {
  if (opts.mode === 'particle light atlas') {
    return Fn(() => {
      // Tile-framed crisp view of the 64×64 decoupled particle light atlas (8×8 world cells)
      const a = texture(opts.atlasTex, screenUV).level(float(0)).rgb;
      const grid: N = abs(fractTile(screenUV.mul(ATLAS_GRID)).sub(0.5));
      const line = smoothstep(0.46, 0.50, max(grid.x, grid.y)).mul(0.28);
      const tone = a.div(a.add(vec3(1.0)));
      return vec4(mix(tone, vec3(0.85, 0.92, 1.0), line), 1.0);
    })();
  }

  return Fn(() => {
    const d0 = opts.depthTex.sample(screenUV).r.toVar();
    const isSky = d0.greaterThanEqual(0.9995);
    const vp = getViewPosition(screenUV, select(isSky, float(0.9999), d0), opts.uProjInv).toVar();
    const dx = length(dFdx(vp));
    const dy = length(dFdy(vp));
    const edgeMetric = dx.add(dy).div(max(vp.z.negate().mul(0.015), 0.018));

    if (opts.mode === 'HW vs SW raster') {
      // Nanite compute SW raster vs HW rasterizer threshold (< ~32 px micro-triangles -> magenta SW raster; large tris -> cyan HW raster)
      const swMask = smoothstep(0.42, 0.95, edgeMetric);
      const col = select(isSky, vec3(0.04, 0.06, 0.11), mix(vec3(0.10, 0.72, 0.90), vec3(0.96, 0.18, 0.62), swMask));
      return vec4(col, 1.0);
    }

    // Show → tile shader (Uncharted 4 16×16 tile feature classification):
    // dark blue = sky-only tile, teal = simple diffuse/terrain, amber = wet/PBR multi-lobe, crimson = complex edge/foliage tile
    const wp = opts.uCamWorld.mul(vec4(vp, 1.0)).xyz;
    const onPlaza = abs(wp.x).lessThan(13.0).and(abs(wp.z).lessThan(13.0));
    const cTile = select(
      isSky,
      vec3(0.06, 0.12, 0.28),
      select(
        edgeMetric.greaterThan(0.72),
        vec3(0.92, 0.22, 0.24),
        select(onPlaza, vec3(0.94, 0.68, 0.18), vec3(0.12, 0.68, 0.56)),
      ),
    );
    // Overlay subtle 16×16 tile grid lines (assuming ~80×45 tiles across 1280×720)
    const gUv = fractTile(screenUV.mul(vec2(80.0, 45.0)));
    const grid = smoothstep(0.92, 0.99, max(gUv.x, gUv.y)).mul(0.18);
    return vec4(mix(cTile, vec3(1.0), grid), 1.0);
  })();
}

function fractTile(v: N): N {
  return v.sub(floor(v));
}
