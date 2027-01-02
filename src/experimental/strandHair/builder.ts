/**
 * GPU-driven camera-facing ribbon hair mesh (`src/experimental/strandHair/builder.ts`).
 *
 * - 10,000 ribbons on High, 20,000 on Ultra, <= 2,800 on Phone, 64 far locks for handover.
 * - 3-nearest-guide scalp interpolation in the vertex shader: pinned to each hair's own scalp
 *   root near t = 0, joining its lock further down.
 * - Smooth length-preserving Catmull-Rom curve over the 16 simulated guide nodes.
 * - Camera-facing ribbons narrowing to tips, min 1 px width with smooth coverage fade when subpixel.
 * - 300–400 loose flyaway hairs in families of ~5 standing off the silhouette with stronger wind sway.
 * - Physical dual-melanin Beer-Lambert pigment (darker roots, per-hair variation, deeper layers darker/warmer).
 * - Dual-lobe satin shine via `HairLightingModel` (extending `FurLightingModel`).
 * - Short depth walk toward light softened over 16 px on High/Ultra (golden in fair hair, dark in dark hair);
 *   cheap depth-in-hair term on Phone (`0` extra passes/textures).
 */
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, FloatType,
  HalfFloatType, Mesh, MeshBasicNodeMaterial, NearestFilter, NodeMaterial,
  RGBAFormat, RenderTarget, Vector2, Vector3,
  type Camera, type LightingModel, type Renderer, type Scene,
} from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, clamp, cos, cross, dot, exp, float, floor, fract,
  length, max, min, mix, modelViewMatrix, normalize, positionView, positionWorld,
  screenUV, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import {
  EUMELANIN_SIGMA, HAIR_PALETTES, PHEOMELANIN_SIGMA, melaninToLinearRgb,
  type HairColorKind, type HairLod, type HairMelanin, type StrandHairMeshOptions,
} from './types';
import { HairLightingModel, type HairSpot } from './hairLight';
import type { StrandHairSim } from './sim';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

class StrandHairMaterial extends NodeMaterial {
  constructor(name: string, private readonly spot: () => HairSpot) {
    super();
    this.name = name;
    this.lights = true;
    this.side = DoubleSide;
  }
  override setupLightingModel(): LightingModel {
    return new HairLightingModel(this.spot);
  }
}

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Counts per LOD tier (Phone strictly <= 3,000). */
export function ribbonBudgetForLod(lod: HairLod): { body: number; segs: number } {
  switch (lod) {
    case 'ultra': return { body: 19_600, segs: 12 };
    case 'high':
    case 'strands': return { body: 9_640, segs: 10 };
    case 'phone':
    case 'ribbons': return { body: 2_550, segs: 6 };
    case 'locks': return { body: 64, segs: 6 };
  }
}

/** Screen-space linear depth + hair mask pass (`256×256` RGBA16F) for soft 16 px hair self-shadowing. */
export interface HairDepthShadowPass {
  readonly target: RenderTarget;
  readonly uLightDirScreen: N;
  readonly uTexelSize: N;
  readonly uEnabled: N;
  readonly uMelanin: N;
  update(renderer: Renderer, scene: Scene, camera: Camera, lightDirWorld: Vector3, hairMeshes: readonly Mesh[], headMeshes?: readonly Mesh[]): void;
  disable(): void;
  dispose(): void;
}

export function createHairDepthShadowPass(size = 256): HairDepthShadowPass {
  const target = new RenderTarget(size, size, {
    format: RGBAFormat,
    type: HalfFloatType,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });
  const hairDepthMats = new WeakMap<Mesh, MeshBasicNodeMaterial>();
  const hairDepthMatList: MeshBasicNodeMaterial[] = [];
  const headDepthMat = new MeshBasicNodeMaterial();
  headDepthMat.name = 'strand-head-depth-only';
  headDepthMat.colorNode = vec4(positionView.z.negate(), float(0.0), float(1.0), float(1.0));

  const getHairDepthMat = (mesh: Mesh): MeshBasicNodeMaterial => {
    let dm = hairDepthMats.get(mesh);
    if (!dm) {
      dm = new MeshBasicNodeMaterial({ side: DoubleSide });
      dm.name = 'strand-hair-depth-only';
      const srcMat = mesh.material as NodeMaterial | undefined;
      if (srcMat && 'positionNode' in srcMat && srcMat.positionNode) {
        dm.positionNode = srcMat.positionNode;
      }
      dm.colorNode = vec4(positionView.z.negate(), float(1.0), float(0.0), float(1.0));
      hairDepthMats.set(mesh, dm);
      hairDepthMatList.push(dm);
      // One pass serves many heads of hair, one after the other: what belongs to this one goes with it.
      const made = dm;
      const release = () => {
        srcMat?.removeEventListener('dispose', release);
        hairDepthMats.delete(mesh);
        const at = hairDepthMatList.indexOf(made);
        if (at >= 0) hairDepthMatList.splice(at, 1);
        made.dispose();
      };
      srcMat?.addEventListener('dispose', release);
    }
    return dm;
  };

  const uLightDirScreen = uniform(new Vector2(0.0, -1.0));
  const uTexelSize = uniform(new Vector2(1 / size, 1 / size));
  const uEnabled = uniform(0.0);
  const uMelanin = uniform(new Vector2(1.95, 1.05));
  const tmpLView = new Vector3();
  const saved = new Map<Mesh, unknown>();
  const hidden: Mesh[] = [];
  const hairSet = new Set<Mesh>();
  const headSet = new Set<Mesh>();
  const visit = (obj: { isMesh?: boolean; visible: boolean; material?: unknown }): void => {
    if (!obj.isMesh || !obj.visible) return;
    const m = obj as Mesh;
    if (hairSet.has(m)) {
      saved.set(m, m.material);
      m.material = getHairDepthMat(m);
    } else if (headSet.has(m)) {
      saved.set(m, m.material);
      m.material = headDepthMat;
    } else {
      hidden.push(m);
      m.visible = false;
    }
  };

  return {
    target,
    uLightDirScreen,
    uTexelSize,
    uEnabled,
    uMelanin,
    update(renderer, scene, camera, lightDirWorld, hairMeshes, headMeshes = []) {
      // `lookAt` leaves the matrices as they were before the turn.
      camera.updateWorldMatrix(true, false);
      tmpLView.copy(lightDirWorld).normalize().transformDirection(camera.matrixWorldInverse);
      const lx = tmpLView.x;
      // Negate ly because screenUV has its origin at the top in Three.js r188.
      const ly = -tmpLView.y;
      const len = Math.hypot(lx, ly);
      if (len > 1e-4) uLightDirScreen.value.set(lx / len, ly / len);
      else uLightDirScreen.value.set(0, -1);

      saved.clear();
      hidden.length = 0;
      hairSet.clear();
      headSet.clear();
      for (let i = 0; i < hairMeshes.length; i++) hairSet.add(hairMeshes[i]);
      for (let i = 0; i < headMeshes.length; i++) headSet.add(headMeshes[i]);
      scene.traverse(visit as never);
      const prevTarget = renderer.getRenderTarget();
      const prevShadow = renderer.shadowMap.enabled;
      const prevBg = scene.background;
      scene.background = null;
      renderer.shadowMap.enabled = false;
      renderer.setRenderTarget(target);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.enabled = prevShadow;
      scene.background = prevBg;
      for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
      for (const [m, mat] of saved) m.material = mat as Mesh['material'];
      uEnabled.value = 1.0;
    },
    disable() {
      uEnabled.value = 0.0;
    },
    dispose() {
      target.dispose();
      for (let i = 0; i < hairDepthMatList.length; i++) hairDepthMatList[i].dispose();
      hairDepthMatList.length = 0;
      headDepthMat.dispose();
    },
  };
}

/**
 * Sample short depth walk toward light softened over ~16 screen pixels.
 * Fair hair transmits warm golden light in shade; dark hair extinguishes almost completely.
 */
function sampleHairShadowTint(pass: HairDepthShadowPass, selfDepth: N, isSkin: boolean): { tint: N; vis: N } {
  const sigma = vec3(
    pass.uMelanin.x.mul(EUMELANIN_SIGMA[0]).add(pass.uMelanin.y.mul(PHEOMELANIN_SIGMA[0])),
    pass.uMelanin.x.mul(EUMELANIN_SIGMA[1]).add(pass.uMelanin.y.mul(PHEOMELANIN_SIGMA[1])),
    pass.uMelanin.x.mul(EUMELANIN_SIGMA[2]).add(pass.uMelanin.y.mul(PHEOMELANIN_SIGMA[2])),
  );
  // Compute occlusion inside a TSL Fn so `.toVar()` + `.addAssign()` always have an active stack!
  const calcAmount = Fn(() => {
    const uvBase: N = screenUV;
    const dir: N = pass.uLightDirScreen;
    const perp: N = vec2(dir.y.negate(), dir.x);
    const softPx: N = pass.uTexelSize.mul(5.2);
    const occ = float(0).toVar();
    // 4-tap jittered soft depth walk toward light across ~16 px (halves fragment bandwidth vs 8 taps).
    const offsets: ReadonlyArray<readonly [number, number, number]> = [
      [1.2, -0.55, 0.34],
      [2.6, 0.45, 0.30],
    ];
    for (const [stepDist, sideOff, weight] of offsets) {
      const uv1 = clamp(uvBase.add(dir.mul(pass.uTexelSize.mul(stepDist * 2.2))).add(perp.mul(softPx.mul(sideOff))), vec2(0.002), vec2(0.998));
      const s1 = texture(pass.target.texture, uv1).level(float(0));
      const hit1 = smoothstep(float(0.004), float(isSkin ? 0.022 : 0.032), selfDepth.sub(s1.r)).mul(s1.g);
      const uv2 = clamp(uvBase.add(dir.mul(pass.uTexelSize.mul(stepDist * 3.5))).add(perp.mul(softPx.mul(-sideOff))), vec2(0.002), vec2(0.998));
      const s2 = texture(pass.target.texture, uv2).level(float(0));
      const hit2 = smoothstep(float(0.004), float(isSkin ? 0.022 : 0.032), selfDepth.sub(s2.r)).mul(s2.g);
      occ.addAssign(hit1.add(hit2).mul(0.78 * weight));
    }
    return clamp(occ.mul(pass.uEnabled).mul(isSkin ? 0.85 : 0.95), float(0), float(1));
  })();
  const depthScale = calcAmount.mul(isSkin ? 0.90 : 1.15);
  const tint = exp(sigma.mul(depthScale.negate()));
  return { tint, vis: float(1).sub(calcAmount.mul(0.78)) };
}

/** Optional helper to let a character's skin material receive soft melanin-tinted hair shadows. */
export function buildHairShadowSkinMultiplier(pass: HairDepthShadowPass): N {
  return sampleHairShadowTint(pass, positionView.z.negate(), true).tint;
}

export class StrandHairMesh {
  readonly mesh: Mesh;
  readonly tieMesh: Mesh | null = null;
  readonly material: NodeMaterial;
  readonly uWet = uniform(0.0);
  readonly uMelanin = uniform(new Vector2(1.95, 1.05));
  readonly uRootCol = uniform(new Color(0x2f190e));
  readonly uTipCol = uniform(new Color(0x62371e));
  readonly uShine = uniform(1.0);
  readonly uGlow = uniform(0.50);
  readonly uHeadCenter = uniform(new Vector3(0, 0, 0));
  readonly uPixelScale = uniform(0.0012);
  readonly uWindAmp = uniform(0.0);
  readonly uTime = uniform(0.0);
  readonly uLodFade = uniform(1.0);

  private readonly lod: HairLod;
  private readonly count: number;
  private readonly flyaways: number;
  private readonly babyHairs: number;
  private readonly segs: number;
  private readonly guideSegs: number;
  private readonly guideCount: number;
  private readonly guideData: Float32Array;
  private readonly guideTex: DataTexture;
  private readonly geo: BufferGeometry;
  private readonly shadowPass: HairDepthShadowPass | null;
  private readonly triCount: number;

  constructor(
    sim: StrandHairSim,
    lod: HairLod,
    colorOrMelanin: HairColorKind | HairMelanin = 'chestnut',
    seed = 77,
    shadowPass: HairDepthShadowPass | null = null,
    options: StrandHairMeshOptions = {},
  ) {
    this.lod = lod;
    this.shadowPass = lod === 'phone' || lod === 'ribbons' || lod === 'locks' ? null : shadowPass;
    this.guideSegs = sim.segments;
    this.guideCount = sim.guideCount;
    const budget = ribbonBudgetForLod(lod);
    const fullCover = Boolean(options.fullCover);
    const taperFrom = options.taperFrom ?? (fullCover ? 0.85 : 0.08);
    const lockClump = Boolean(options.lockClump);
    const curlPhaseLocked = Boolean(options.curlPhaseLocked);
    this.segs = options.segs ?? budget.segs;
    const bodyBudget =
      lod === 'ultra' && options.ultraCount !== undefined ? options.ultraCount
        : (lod === 'high' || lod === 'strands') && options.highCount !== undefined ? options.highCount
          : (lod === 'phone' || lod === 'ribbons') && options.phoneCount !== undefined ? options.phoneCount
            : budget.body;
    const hairlineGuides: number[] = [];
    const bodyGuides: number[] = [];
    for (let g = 0; g < this.guideCount; g++) {
      if (sim.guides[g].root.hairline) hairlineGuides.push(g);
      else bodyGuides.push(g);
    }
    this.babyHairs = lod === 'locks' || hairlineGuides.length === 0 ? 0 : (options.babyHairCount ?? (lod === 'phone' || lod === 'ribbons' ? 80 : 220));
    this.flyaways = lod === 'locks' ? 0 : lod === 'phone' || lod === 'ribbons' ? Math.min(240, fullCover ? 160 : 240) : Math.min(400, Math.max(300, sim.style.flyawayCount));
    this.count = bodyBudget + this.flyaways + this.babyHairs;

    // `guideSegs × guideCount` RGBA32F texture (16 × 220 × 16 B ≈ 56 KB, uploaded ONLY while awake!).
    this.guideData = new Float32Array(this.guideSegs * this.guideCount * 4);
    this.guideTex = new DataTexture(this.guideData, this.guideSegs, this.guideCount, RGBAFormat, FloatType);
    this.guideTex.minFilter = NearestFilter;
    this.guideTex.magFilter = NearestFilter;
    this.guideTex.generateMipmaps = false;

    const rng = seededRng(seed + lod.length * 197 + sim.style.id.length * 31);
    const G = this.guideCount;
    const st = sim.style;

    // Precompute 3 nearest guides per anchor — when `lockClump` is enabled, strictly keep neighbors on
    // the SAME side of the part and prefer the same lock clump so left/right waves never bridge!
    const triGuides = new Int32Array(G * 3);
    for (let a = 0; a < G; a++) {
      const ga = sim.guides[a];
      const pa = ga.root.pos;
      const cand: Array<[number, number]> = [];
      for (let b = 0; b < G; b++) {
        if (b === a) continue;
        const gb = sim.guides[b];
        if (lockClump && (gb.sideSign !== ga.sideSign || Boolean(gb.root.hairline) !== Boolean(ga.root.hairline))) continue;
        const pb = gb.root.pos;
        const d2 = (pb[0] - pa[0]) ** 2 + (pb[1] - pa[1]) ** 2 + (pb[2] - pa[2]) ** 2;
        const clumpBias = lockClump && gb.clumpIdx !== ga.clumpIdx ? 0.0025 : 0;
        cand.push([d2 + clumpBias, b]);
      }
      cand.sort((x, y) => x[0] - y[0]);
      triGuides[a * 3] = a;
      triGuides[a * 3 + 1] = cand[0]?.[1] ?? a;
      triGuides[a * 3 + 2] = cand[1]?.[1] ?? (cand[0]?.[1] ?? a);
    }

    const vertsPerStrand = this.segs * 2;
    const totalV = this.count * vertsPerStrand;
    const totalIdx = this.count * (this.segs - 1) * 6;
    this.triCount = this.count * (this.segs - 1) * 2;

    const positions = new Float32Array(totalV * 3);
    // aG0 = (g0v, g1v, g2v, w1)
    const aG0 = new Float32Array(totalV * 4);
    // aG1 = (w2, curlAmp, curlTurnsPacked, curlPhase)
    const aG1 = new Float32Array(totalV * 4);
    // aOff = (rootOffX, rootOffY, rootOffZ, depthInHair)
    const aOff = new Float32Array(totalV * 4);
    // aMeta = (t, sideSign, width, perHairVar)
    const aMeta = new Float32Array(totalV * 4);
    // aExtra = (tilt, isFlyaway, lenScale, seedPhase)
    const aExtra = new Float32Array(totalV * 4);
    const indices = new Uint32Array(totalIdx);

    const familyPool = bodyGuides.length > 0 ? bodyGuides : Array.from({ length: G }, (_, i) => i);
    const familyCount = Math.max(1, Math.round(this.flyaways / 5));
    const families: Array<{ g: number; ox: number; oy: number; oz: number; phase: number; lift: number }> = [];
    for (let f = 0; f < familyCount; f++) {
      const g = familyPool[Math.floor(rng() * familyPool.length)];
      const gm = sim.guides[g];
      // Keep flyaways delicate & close on forehead/brows/temples and soft on coily silhouettes (zero horizontal wire tufts!).
      const frontSuppress = gm.root.normal[2] > -0.15 ? 0.25 : 0.65;
      const fLift = (st.coily > 0.5 ? (0.002 + rng() * 0.004) : (0.002 + rng() * 0.005)) * frontSuppress;
      families.push({
        g,
        ox: gm.root.normal[0] * fLift + (rng() - 0.5) * 0.008,
        oy: gm.root.normal[1] * fLift + (rng() - 0.5) * 0.006,
        oz: gm.root.normal[2] * fLift * (gm.root.normal[2] > 0.3 ? 0.25 : 1.0) + (rng() - 0.5) * 0.008,
        phase: gm.curlPhase,
        lift: fLift,
      });
    }

    const optW = options.ribbonWidth;
    const baseWidth = lod === 'locks' ? 0.011
      : optW !== undefined ? optW
        : lod === 'phone' || lod === 'ribbons' ? st.ribbonWidth * 2.55
          : lod === 'ultra' ? st.ribbonWidth * 0.80 : st.ribbonWidth;
    // Weight body-guide picks proportionally to lock cross-section area (`rx * ry`) when `lockClump` is set,
    // so broad back/side waves get lush density while narrow framing wisps stay airy & crisp!
    const pickBodyGuide = (): number => {
      if (!lockClump || bodyGuides.length === 0) return familyPool[Math.floor(rng() * familyPool.length)];
      return bodyGuides[Math.floor(rng() * bodyGuides.length)];
    };
    const weightCdf: number[] = [];
    if (lockClump && bodyGuides.length > 0) {
      let sum = 0;
      for (const g of bodyGuides) {
        const gm = sim.guides[g];
        const rx = gm.root.clumpRx ?? 0.01;
        const ry = gm.root.clumpRy ?? 0.01;
        sum += Math.max(0.0001, rx * ry * 4000 + 0.35);
        weightCdf.push(sum);
      }
      for (let k = 0; k < weightCdf.length; k++) weightCdf[k] /= sum;
    }
    const sampleWeightedBody = (): number => {
      if (weightCdf.length === 0) return pickBodyGuide();
      const u = rng();
      let lo = 0, hi = weightCdf.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (weightCdf[mid] < u) lo = mid + 1;
        else hi = mid;
      }
      return bodyGuides[lo];
    };
    let ii = 0;
    for (let i = 0; i < this.count; i++) {
      const isFly = i >= bodyBudget && i < bodyBudget + this.flyaways;
      const isBaby = i >= bodyBudget + this.flyaways;
      const fam = isFly ? families[Math.floor((i - bodyBudget) / 5) % familyCount] : null;
      const g0 = fam ? fam.g : isBaby ? hairlineGuides[Math.floor(rng() * hairlineGuides.length)] : sampleWeightedBody();
      const g1 = triGuides[g0 * 3 + 1];
      const g2 = triGuides[g0 * 3 + 2];
      // Barycentric-like 3-guide weights: keep `lockClump` body strands centered on their own lock clump!
      const r1 = fam || isBaby ? rng() * 0.2 : lockClump ? rng() * 0.28 : Math.sqrt(rng());
      const r2 = fam || isBaby ? rng() * 0.15 : rng();
      const w1 = fam || isBaby ? r1 : r1 * (1 - r2);
      const w2 = fam || isBaby ? r2 : r1 * r2;
      const gm = sim.guides[g0];

      // Elliptical clump cross-section directly from the lock's sculpted width/depth (`clumpRx`, `clumpRy`)!
      const depthInHair = isFly || isBaby ? 0.0 : rng();
      let ox: number, oy: number, oz: number;
      if (lockClump && !isFly && !isBaby && gm.root.clumpRx !== undefined && gm.root.clumpRy !== undefined) {
        const ang = rng() * Math.PI * 2;
        const rad = Math.sqrt(rng());
        const rx = gm.root.clumpRx * 0.78;
        const ry = gm.root.clumpRy * 0.65;
        const nx = gm.root.normal[0], ny = gm.root.normal[1], nz = gm.root.normal[2];
        // Spread strictly horizontally across the lock (`sx`) and radially outward (`nrm`),
        // NEVER vertically down along hanging locks so the sculpted chin-length hem stays crisp!
        const sl = Math.hypot(nz, nx) || 1;
        const sx = nz / sl, sz = -nx / sl;
        const du = Math.cos(ang) * rad * rx;
        const dv = Math.sin(ang) * rad * ry * 0.45;
        const lift = 0.0006 + (1 - depthInHair) * 0.0018;
        ox = sx * du + nx * (lift + Math.abs(dv));
        oy = ny * (lift + Math.abs(dv) * 0.15);
        oz = sz * du + nz * (lift + Math.abs(dv));
      } else {
        const spread = isBaby ? 0.005 : st.coily > 0.5 ? 0.007 : lod === 'locks' ? 0.005 : 0.005;
        const rawOx = fam ? fam.ox + (rng() - 0.5) * 0.004 : (rng() * 2 - 1) * spread;
        const rawOy = fam ? fam.oy + (rng() - 0.5) * 0.003 : (rng() * 2 - 1) * spread * 0.6;
        const rawOz = fam ? fam.oz + (rng() - 0.5) * 0.004 : (rng() * 2 - 1) * spread;
        const nrmDot = isFly ? 0 : (rawOx * gm.root.normal[0] + rawOy * gm.root.normal[1] + rawOz * gm.root.normal[2]);
        const lift = isFly ? 0.003 : (0.0008 + (1 - depthInHair) * 0.0022);
        ox = rawOx - gm.root.normal[0] * nrmDot + gm.root.normal[0] * lift;
        oy = rawOy - gm.root.normal[1] * nrmDot + gm.root.normal[1] * lift;
        oz = rawOz - gm.root.normal[2] * nrmDot + gm.root.normal[2] * lift;
      }

      // Helical curl around the guide: locked per-clump phase when `curlPhaseLocked` is enabled!
      const curlAmp = isBaby ? 0.0012 : isFly ? gm.curlAmp * (st.coily > 0.5 ? 0.65 : 0.90) : curlPhaseLocked ? gm.curlAmp : gm.curlAmp * (0.88 + rng() * 0.20);
      const curlTurns = isBaby ? 0.6 : curlPhaseLocked ? gm.curlTurns : gm.curlTurns * (0.95 + rng() * 0.08);
      const curlPhase = curlPhaseLocked ? gm.curlPhase : (fam ? fam.phase + (rng() - 0.5) * 0.26 : gm.curlPhase + (rng() - 0.5) * (st.coily > 0.5 ? 0.38 : 0.16));
      const width = baseWidth * (isBaby ? 0.24 : isFly ? (fullCover ? 0.36 : 0.62) : (0.84 + rng() * 0.30));
      const perHairVar = fullCover ? (isBaby ? 1.05 + rng() * 0.16 : 0.80 + rng() * 0.42) : (0.82 + rng() * 0.36);
      const tilt = rng() * 2 - 1;
      // Full-cover bob keeps strands reaching cleanly to the staggered hem (zero sparse lower half!).
      const lenScale = isBaby ? 0.65 + rng() * 0.35 : isFly ? 0.82 + rng() * 0.20 : fullCover ? 0.90 + rng() * 0.10 : st.coily > 0.5 ? 0.84 + rng() * 0.18 : 0.88 + rng() * 0.14;
      const g0v = (g0 + 0.5) / G;
      const g1v = (g1 + 0.5) / G;
      const g2v = (g2 + 0.5) / G;
      const seedPhase = rng() * 6.28318;

      const vBase = i * vertsPerStrand;
      for (let s = 0; s < this.segs; s++) {
        const t = s / (this.segs - 1);
        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
          const vi = vBase + s * 2 + sideIdx;
          const v3 = vi * 3;
          const v4 = vi * 4;
          positions[v3] = gm.root.pos[0];
          positions[v3 + 1] = gm.root.pos[1];
          positions[v3 + 2] = gm.root.pos[2];
          aG0[v4] = g0v; aG0[v4 + 1] = g1v; aG0[v4 + 2] = g2v; aG0[v4 + 3] = w1;
          aG1[v4] = w2; aG1[v4 + 1] = curlAmp; aG1[v4 + 2] = curlTurns; aG1[v4 + 3] = curlPhase;
          aOff[v4] = ox; aOff[v4 + 1] = oy; aOff[v4 + 2] = oz; aOff[v4 + 3] = depthInHair;
          aMeta[v4] = t; aMeta[v4 + 1] = sideIdx === 0 ? -1 : 1; aMeta[v4 + 2] = width; aMeta[v4 + 3] = perHairVar;
          aExtra[v4] = tilt; aExtra[v4 + 1] = isFly ? 1.0 : 0.0; aExtra[v4 + 2] = lenScale; aExtra[v4 + 3] = seedPhase;
        }
        if (s < this.segs - 1) {
          const a = vBase + s * 2;
          indices[ii++] = a; indices[ii++] = a + 1; indices[ii++] = a + 2;
          indices[ii++] = a + 1; indices[ii++] = a + 3; indices[ii++] = a + 2;
        }
      }
    }

    this.geo = new BufferGeometry();
    this.geo.setAttribute('position', new BufferAttribute(positions, 3));
    this.geo.setAttribute('aG0', new BufferAttribute(aG0, 4));
    this.geo.setAttribute('aG1', new BufferAttribute(aG1, 4));
    this.geo.setAttribute('aOff', new BufferAttribute(aOff, 4));
    this.geo.setAttribute('aMeta', new BufferAttribute(aMeta, 4));
    this.geo.setAttribute('aExtra', new BufferAttribute(aExtra, 4));
    this.geo.setIndex(new BufferAttribute(indices, 1));

    // ---- GPU vertex shader: 3-guide Catmull-Rom interpolation + camera-facing ribbon + min 1px AA ----
    const g0Attr: N = attribute('aG0', 'vec4');
    const g1Attr: N = attribute('aG1', 'vec4');
    const offAttr: N = attribute('aOff', 'vec4');
    const metaAttr: N = attribute('aMeta', 'vec4');
    const extraAttr: N = attribute('aExtra', 'vec4');

    const g0v: N = g0Attr.x;
    const g1v: N = g0Attr.y;
    const g2v: N = g0Attr.z;
    const w1: N = g0Attr.w;
    const w2: N = g1Attr.x;
    const w0: N = max(float(0), float(1).sub(w1).sub(w2));
    const curlAmp: N = g1Attr.y;
    const curlTurns: N = g1Attr.z;
    const curlPhase: N = g1Attr.w;

    const rootOff: N = offAttr.xyz;
    const depthInHair: N = offAttr.w;

    const rawT: N = metaAttr.x;
    const sideSign: N = metaAttr.y;
    const baseW: N = metaAttr.z;
    const perHairVar: N = metaAttr.w;

    const tilt: N = extraAttr.x;
    const isFly: N = extraAttr.y;
    const lenScale: N = extraAttr.z;
    const seedPhase: N = extraAttr.w;

    // Layer length scaling keeps roots flush at scalp while staggering ends organically.
    const tParam: N = clamp(rawT.mul(lenScale), float(0), float(1));
    const fS = float(this.guideSegs);
    const fMax = float(this.guideSegs - 1);
    const fgs: N = tParam.mul(fMax);
    const s1: N = min(floor(fgs), float(this.guideSegs - 2));
    const s2: N = min(fMax, s1.add(1.0));
    const ft: N = fract(fgs);
    const ft2: N = ft.mul(ft);

    const sampleTex = (segIdx: N, gv: N): N => texture(this.guideTex, vec2(segIdx.add(0.5).div(fS), gv)).level(float(0)).xyz;
    // Fast smoothstep-hermite 2-tap interpolation over the 16 simulated rod nodes (half the RGBA32F fetches
    // of 4-tap Catmull-Rom, universal on WebGPU + WebGL 2 without requiring float32-filterable!).
    const ftSmooth: N = ft2.mul(float(3.0).sub(ft.mul(2.0)));
    const catmullAndTan = (gv: N): { pos: N; tan: N } => {
      const p1 = sampleTex(s1, gv);
      const p2 = sampleTex(s2, gv);
      return {
        pos: mix(p1, p2, ftSmooth),
        tan: p2.sub(p1),
      };
    };

    const gA = catmullAndTan(g0v);
    const gB = catmullAndTan(g1v);
    const gC = catmullAndTan(g2v);
    const lockedPos: N = gA.pos.mul(w0).add(gB.pos.mul(w1)).add(gC.pos.mul(w2));

    // Interpolate smoothly across the 3-guide scalp triangle RIGHT FROM t = 0 so 10,000 hairs fill
    // 100% of the scalp between guides with ZERO spiky tufts or bald strips!
    const joinBlend: N = smoothstep(float(0.0), float(lockClump ? 0.30 : 0.45), tParam);
    const wetTight: N = float(1.0).sub(this.uWet.mul(0.55));
    const lockSpread: N = mix(float(lockClump ? 0.28 : 0.35), float(st.coily > 0.5 ? 1.55 : lockClump ? 0.72 : 0.90), joinBlend).mul(wetTight);
    const guidePos: N = lockedPos;
    const rootOut: N = normalize(guidePos.sub(this.uHeadCenter).add(vec3(0.0, 1e-4, 0.0)));
    const loft: N = rootOut.mul(float(0.0016).mul(smoothstep(float(0.0), float(0.24), rawT)).add(float(0.0006)));
    const baseCenter: N = guidePos.add(rootOff.mul(lockSpread)).add(loft);

    const tanRaw: N = gA.tan.mul(w0).add(gB.tan.mul(w1)).add(gC.tan.mul(w2)).add(vec3(0.0, -1e-4, 0.0));
    const tanVec: N = tanRaw.div(max(length(tanRaw), 1e-4));

    const radDiff: N = baseCenter.sub(this.uHeadCenter);
    const nrmVec: N = radDiff.div(max(length(radDiff), 1e-4));
    const sideBasisRaw: N = cross(tanVec, nrmVec).add(vec3(1e-4, 0.0, 0.0));
    const sideBasis: N = sideBasisRaw.div(max(length(sideBasisRaw), 1e-4));

    // Smooth coherent helical curls / waves ramping gently in after the follicle root!
    const coilAngle: N = tParam.mul(curlTurns.mul(6.28318)).add(curlPhase);
    const coilMask: N = smoothstep(float(fullCover ? 0.28 : 0.14), float(fullCover ? 0.62 : 0.42), tParam).mul(float(1.0).sub(this.uWet.mul(0.48)));
    const coilRad: N = curlAmp.mul(coilMask);
    const flyFlutter: N = isFly
      .mul(sin(this.uTime.mul(5.2).add(seedPhase).add(tParam.mul(4.5))))
      .mul(this.uWindAmp.mul(0.014).add(0.002))
      .mul(tParam);
    // Restrict helical cross-curl softly when `fullCover` so sculpted bob S-waves stay clean and defined.
    const curledCenter: N = baseCenter
      .add(sideBasis.mul(cos(coilAngle).mul(coilRad.mul(fullCover ? 0.68 : 1.0)).add(flyFlutter)))
      .add(nrmVec.mul(sin(coilAngle).mul(coilRad.mul(fullCover ? 0.42 : st.coily > 0.5 ? 0.85 : 0.68)).add(isFly.mul(tParam).mul(0.0025))));

    // Camera-facing billboard ribbon expansion with root & tip taper + min 1 px AA floor!
    const toCamRaw: N = cameraPosition.sub(curledCenter);
    const camDist: N = max(length(toCamRaw), float(0.05));
    const toCam: N = toCamRaw.div(camDist);
    const billSideRaw: N = cross(tanVec, toCam).add(vec3(1e-5, 0.0, 0.0));
    const billSide: N = billSideRaw.div(max(length(billSideRaw), 1e-5));

    const rootFadeIn: N = fullCover
      ? mix(float(0.72), float(1.0), smoothstep(float(0.0), float(0.03), rawT))
      : mix(float(0.28), float(1.0), smoothstep(float(0.0), float(0.08), rawT));
    const tipTaper: N = fullCover
      ? mix(float(1.0), float(0.14), smoothstep(float(taperFrom), float(1.0), rawT))
      : mix(float(1.0), float(0.14), rawT.pow(1.45));
    const taper: N = rootFadeIn.mul(tipTaper);
    const rawHalfW: N = baseW.mul(taper).mul(this.uLodFade);
    const minHalfW: N = camDist.mul(this.uPixelScale).mul(0.5);
    const clampedHalfW: N = max(rawHalfW, minHalfW);
    const subpxCov: N = fullCover
      ? float(1.0)
      : clamp(rawHalfW.div(max(clampedHalfW, float(1e-6))), float(0.20), float(1.0));
    const worldPos: N = curledCenter.add(billSide.mul(sideSign.mul(clampedHalfW)));

    const vAlong: N = varying(tanVec, 'vHair2Along');
    const vNorm: N = varying(nrmVec, 'vHair2Norm');
    const vSide: N = varying(billSide, 'vHair2Side');
    const vCross: N = varying(sideSign, 'vHair2Cross');
    const vHeight: N = varying(rawT, 'vHair2Height');
    const vVar: N = varying(perHairVar, 'vHair2Var');
    const vTilt: N = varying(tilt, 'vHair2Tilt');
    const vDepth: N = varying(depthInHair, 'vHair2Depth');
    const vCov: N = varying(subpxCov, 'vHair2Cov');

    const toViewUnit = (v: N): N => {
      const e: N = modelViewMatrix.mul(vec4(v, 0)).xyz;
      return e.div(max(length(e), 1e-6));
    };

    // Cylindrical ribbon normal curving smoothly across strand edges [-1..1] for silky sheen!
    const cylNorm: N = normalize(vNorm.add(vSide.mul(vCross.mul(0.55))));
    const selfDepth = positionView.z.negate();
    const shadowSample = this.shadowPass ? sampleHairShadowTint(this.shadowPass, selfDepth, false) : null;

    const mat = new StrandHairMaterial(`strand-hair-v2-${lod}`, () => ({
      along: toViewUnit(vAlong),
      normal: toViewUnit(cylNorm),
      height: vHeight,
      open: fullCover ? mix(float(0.82), float(0.98), vHeight) : mix(float(0.55), float(1.0), vHeight),
      wet: this.uWet as N,
      shine: this.uShine as N,
      glow: this.uGlow as N,
      thin: float(0.0),
      tilt: vTilt,
      shadowTint: shadowSample ? shadowSample.tint : vec3(1.0),
      shadowVis: shadowSample ? shadowSample.vis : float(1.0),
      depthInHair: vDepth,
    }));
    mat.positionNode = worldPos as N;
    mat.normalNode = cylNorm as N;

    // Dual-melanin Beer-Lambert pigment computed per fragment:
    //   - Roots slightly darker (1.35× depth), tips slightly lighter (0.88× depth)
    //   - Deeper inner hair darker & warmer (+0.48× depth)
    //   - Per-hair pigment variance (`vVar`)
    const sigma = vec3(
      this.uMelanin.x.mul(EUMELANIN_SIGMA[0]).add(this.uMelanin.y.mul(PHEOMELANIN_SIGMA[0])),
      this.uMelanin.x.mul(EUMELANIN_SIGMA[1]).add(this.uMelanin.y.mul(PHEOMELANIN_SIGMA[1])),
      this.uMelanin.x.mul(EUMELANIN_SIGMA[2]).add(this.uMelanin.y.mul(PHEOMELANIN_SIGMA[2])),
    );
    const rootDepth = fullCover
      ? mix(float(1.20), float(0.96), vHeight.pow(0.8))
      : mix(float(1.36), float(0.88), vHeight.pow(0.75));
    const layerDepth = float(1.0).add(vDepth.mul(0.46));
    const wetDark = float(1.0).add(this.uWet.mul(0.32));
    const optDepth = rootDepth.mul(layerDepth).mul(vVar).mul(wetDark);
    const pigmentRgb = exp(sigma.mul(optDepth.negate()));
    // Subtle warm boost inside deeper hair layers + cylindrical edge rounding so adjacent strands stay distinct.
    const deepWarm = mix(vec3(1.0), vec3(1.12, 0.90, 0.72), vDepth.mul(0.35));
    const cylShade = float(1.0).sub(vCross.mul(vCross).mul(fullCover ? 0.36 : 0.22));
    mat.colorNode = pigmentRgb.mul(deepWarm).mul(cylShade).mul(vCov.mul(0.35).add(0.65)) as N;

    this.material = mat;
    this.mesh = new Mesh(this.geo, this.material);
    this.mesh.name = `strand-hair-v2-${lod}`;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = lod !== 'locks' && lod !== 'phone' && lod !== 'ribbons';
    this.mesh.receiveShadow = true;

    if (typeof colorOrMelanin === 'string') this.setColor(colorOrMelanin);
    else this.setMelanin(colorOrMelanin[0], colorOrMelanin[1]);

    // Upload initial rest pose immediately so frame 0 renders cleanly.
    this.sync(sim, 0, [0, 0, 0], true);
  }

  get strandCount(): number { return this.count; }
  get flyawayCount(): number { return this.flyaways; }
  get babyHairCount(): number { return this.babyHairs; }
  get triangleCount(): number { return this.triCount; }
  get textureBytes(): number { return this.guideData.byteLength; }
  get geometryBytes(): number {
    let bytes = 0;
    for (const k of Object.keys(this.geo.attributes)) {
      bytes += (this.geo.attributes[k] as BufferAttribute).array.byteLength;
    }
    if (this.geo.index) bytes += this.geo.index.array.byteLength;
    return bytes;
  }
  get lodName(): HairLod { return this.lod; }

  setColor(kind: HairColorKind): void {
    const p = HAIR_PALETTES[kind];
    this.uMelanin.value.set(p.melanin[0], p.melanin[1]);
    this.uRootCol.value.setHex(p.rootHex);
    this.uTipCol.value.setHex(p.tipHex);
    this.uShine.value = p.shine;
    this.uGlow.value = p.glow;
    if (this.shadowPass) this.shadowPass.uMelanin.value.set(p.melanin[0], p.melanin[1]);
  }

  setMelanin(eumelanin: number, pheomelanin: number): void {
    this.uMelanin.value.set(eumelanin, pheomelanin);
    const [rr, rg, rb] = melaninToLinearRgb(eumelanin, pheomelanin, 1.35);
    const [tr, tg, tb] = melaninToLinearRgb(eumelanin, pheomelanin, 0.88);
    this.uRootCol.value.setRGB(rr, rg, rb);
    this.uTipCol.value.setRGB(tr, tg, tb);
    if (this.shadowPass) this.shadowPass.uMelanin.value.set(eumelanin, pheomelanin);
  }

  /** Set screen-space pixel size factor (`2 * tan(fov/2) / viewportHeightPx`) for 1 px AA floor. */
  setViewport(fovDeg: number, heightPx: number): void {
    const rad = (fovDeg * Math.PI) / 180;
    this.uPixelScale.value = (2 * Math.tan(rad * 0.5)) / Math.max(1, heightPx);
  }

  /** Smoothly fade hair out across far handover `[startDist, endDist]` metres. */
  setLodDistance(dist: number, startDist = 3.5, endDist = 5.5): number {
    const t = Math.max(0, Math.min(1, (dist - startDist) / Math.max(0.01, endDist - startDist)));
    const fade = 1 - t * t * (3 - 2 * t);
    this.uLodFade.value = fade;
    this.mesh.visible = fade > 0.02;
    return fade;
  }

  /** Upload guide table ONLY when the simulator is awake (`force = true` on init). */
  sync(
    sim: StrandHairSim,
    wetness: number,
    headCenter: readonly [number, number, number],
    force = false,
    windAmp = 0,
    timeSec = 0,
  ): void {
    this.uWet.value = wetness;
    this.uHeadCenter.value.set(headCenter[0], headCenter[1], headCenter[2]);
    this.uWindAmp.value = windAmp;
    this.uTime.value = timeSec;
    if (!force && !sim.needsUpload) return;
    const gp = sim.pos;
    const dst = this.guideData;
    const n = this.guideSegs * this.guideCount;
    for (let i = 0; i < n; i++) {
      const s3 = i * 3;
      const d4 = i * 4;
      dst[d4] = gp[s3];
      dst[d4 + 1] = gp[s3 + 1];
      dst[d4 + 2] = gp[s3 + 2];
      dst[d4 + 3] = 1.0;
    }
    this.guideTex.needsUpdate = true;
    sim.clearUploadFlag();
  }

  dispose(): void {
    this.guideTex.dispose();
    this.geo.dispose();
    this.material.dispose();
  }
}

/** Suppress unused warning while keeping `positionWorld` imported for future extensions. */
export const _KEEP_WORLD_REF = positionWorld;
export const _KEEP_DOT_REF = dot;
