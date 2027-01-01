/**
 * Unified everyday clothing & dressing API (`src/experimental/cloth/dress.ts`, Job 319):
 * Combines the best of three prior branches into one small, clean engine module:
 *   1. Tailored fitted garments (`feat/clothes` ring/collar/belt fitting + thickness clearance)
 *   2. Woven fabric PBR styling (`feat/person-wardrobe` weave presets via `createFabricMaterial`)
 *   3. Swinging cloth & colliders (`feat/worn-cloth` `WornClothRig` skirts, coat tails, scarf strands)
 *
 * One entry point puts them on any humanoid skeleton:
 *   `const dressed = dressPerson({ root, bones }, 'pleated-skirt', { tier: 'high' });`
 *   `dressed.update(dt, [windX, windY, windZ]);`
 *
 * Strictly zero edits to head, face, neck, or hair.
 */
import * as THREE from 'three/webgpu';
import { createFabricMaterial, type FabricStyle, type FabricWeaveKind } from './fabricMaterial';
import {
  WornClothRig,
  createHumanoidClothColliders,
  recommendSkirtGrid,
  type WornCapsuleCollider,
} from './worn';

export type EverydayOutfitId = 'none' | 'cardigan' | 'pleated-skirt' | 'wool-coat';
export type DressTier = 'phone' | 'high';

export interface GarmentFit {
  /** Overall height scale relative to the standard `1.77 m` humanoid rig. */
  readonly heightScale: number;
  /** Shoulder / chest width scale (default `1`). */
  readonly widthScale: number;
  /** Front-to-back depth scale (default `1`). */
  readonly depthScale: number;
  /** Hip width scale (default `1`). */
  readonly hipScale: number;
  /** Waist center offset above `hips` bone origin (m). */
  readonly waistY: number;
  /** Elliptical waist radii in meters (with garment ease clearance). */
  readonly waistRx: number;
  readonly waistRz: number;
  /** Neck collar center offset above `chest` bone origin (m). */
  readonly collarY: number;
}

export interface DressPersonInput {
  /** Root `Object3D` of the person (used by `WornClothRig` for teleport carry & matrix updates). */
  readonly root: THREE.Object3D;
  /** Named humanoid bones (`hips`, `spine`, `chest`, `thighL/R`, `shinL/R`, `upperArmL/R`, ...). */
  readonly bones: Record<string, THREE.Object3D>;
  /** Optional explicit body proportions. Otherwise inferred lightly from bone spacing. */
  readonly heightScale?: number;
  readonly widthScale?: number;
  readonly depthScale?: number;
  readonly hipScale?: number;
  /** Pre-fitted capsule colliders; if omitted, measured from `bones` via `createTailoredClothColliders`. */
  readonly colliders?: readonly WornCapsuleCollider[];
}

export interface DressPersonOptions {
  /** Quality tier controlling mesh segments and cloth grid resolution (default `'high'`). */
  readonly tier?: DressTier;
  /** Visual fabric style (`'realistic'` woven PBR or `'drawn'`, default `'realistic'`). */
  readonly style?: FabricStyle;
  /** Optional tint overrides for primary garment and accent (belt/scarf/waistband). */
  readonly primaryColor?: THREE.ColorRepresentation;
  readonly accentColor?: THREE.ColorRepresentation;
  /** Optional override for skirt/coat material (useful in unit tests without GPU shaders). */
  readonly materialFactory?: (spec: {
    color: THREE.ColorRepresentation;
    accentColor: THREE.ColorRepresentation;
    weave: FabricWeaveKind;
    closedWrap?: boolean;
    doubleSide?: boolean;
  }) => THREE.Material;
  /** Substeps/iterations for `WornClothRig` (default `3` on phone, `4` on high). */
  readonly iterations?: number;
  /** Initial settling steps on creation so frame 0 drapes naturally (default `16`). */
  readonly settleSteps?: number;
}

export interface DressedStats {
  readonly outfit: EverydayOutfitId;
  readonly tier: DressTier;
  triangles: number;
  drawCalls: number;
  clothPoints: number;
  lastStepMs: number;
  /** Minimum cloth-to-capsule clearance observed across panels/strands (`>= 0` means no poke-through). */
  minClearanceM: number;
}

export interface DressedPerson {
  readonly outfit: EverydayOutfitId;
  readonly fit: GarmentFit;
  readonly group: THREE.Group;
  readonly clothRig: WornClothRig;
  readonly meshes: readonly THREE.Mesh[];
  readonly stats: DressedStats;
  /** Advance swinging cloth simulation (`wind` in world m/s²). Safe with `dt = 0`. */
  update(dt: number, wind?: readonly [number, number, number], timeScale?: number): void;
  /** Re-drape smoothly at current pose (e.g. after a scene cut or pose jump). */
  settle(steps?: number): void;
  /** Clear velocities and snap cloth back to rest drape against current colliders. */
  reset(): void;
  /** Measure current worst cloth-vertex penetration relative to capsule colliders. */
  measureClearance(): number;
  /** Release geometries and materials created by `dressPerson`. */
  dispose(): void;
}

export interface EverydayOutfitRecipe {
  readonly id: Exclude<EverydayOutfitId, 'none'>;
  readonly label: string;
  readonly weave: FabricWeaveKind;
  readonly accentWeave: FabricWeaveKind;
  readonly primaryColor: number;
  readonly accentColor: number;
}

export const EVERYDAY_OUTFITS: Readonly<Record<Exclude<EverydayOutfitId, 'none'>, EverydayOutfitRecipe>> = {
  cardigan: {
    id: 'cardigan',
    label: 'Cardigan & belt',
    weave: 'knit',
    accentWeave: 'twill',
    primaryColor: 0x354a41,
    accentColor: 0x5c3d2e,
  },
  'pleated-skirt': {
    id: 'pleated-skirt',
    label: 'Pleated midi skirt',
    weave: 'twill',
    accentWeave: 'knit',
    primaryColor: 0x2c3b4d,
    accentColor: 0x1d2530,
  },
  'wool-coat': {
    id: 'wool-coat',
    label: 'Belted wool coat & scarf',
    weave: 'coating',
    accentWeave: 'knit',
    primaryColor: 0x6f5a49,
    accentColor: 0x8b3a3a,
  },
};

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _pa = new THREE.Vector3();
const _pb = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Fit garment ring dimensions and collar height from the person's skeleton and proportions. */
export function fitGarment(input: DressPersonInput): GarmentFit {
  input.root.updateMatrixWorld(true);
  let hScale = input.heightScale ?? 0;
  if (!hScale && input.bones.hips) {
    input.bones.hips.getWorldPosition(_a);
    hScale = Math.max(0.5, Math.min(1.4, _a.y / 0.92));
  }
  if (!hScale) hScale = 1;
  const wScale = input.widthScale ?? 1;
  const dScale = input.depthScale ?? 1;
  const hipScale = input.hipScale ?? 1;

  let waistY = 0.08 * hScale;
  if (input.bones.hips && input.bones.spine) {
    input.bones.hips.getWorldPosition(_a);
    input.bones.spine.getWorldPosition(_b);
    const dy = _b.y - _a.y;
    if (dy > 0.03 && dy < 0.25) waistY = Math.max(0.055 * hScale, dy * 0.72);
  }
  let collarY = 0.24 * hScale;
  if (input.bones.chest && input.bones.neck) {
    input.bones.chest.getWorldPosition(_a);
    input.bones.neck.getWorldPosition(_b);
    const dy = _b.y - _a.y;
    if (dy > 0.08 && dy < 0.40) collarY = dy - 0.015 * hScale;
  }

  return {
    heightScale: hScale,
    widthScale: wScale,
    depthScale: dScale,
    hipScale,
    waistY,
    waistRx: 0.156 * hipScale * wScale,
    waistRz: 0.114 * dScale,
    collarY,
  };
}

/** Build capsule colliders tailored to a humanoid rig with comfortable garment ease clearance. */
export function createTailoredClothColliders(
  bones: Record<string, THREE.Object3D>,
  fit: GarmentFit,
): WornCapsuleCollider[] {
  const base = createHumanoidClothColliders(bones, fit.heightScale);
  const wx = Math.max(0.8, fit.widthScale * fit.hipScale);
  const out: WornCapsuleCollider[] = [];
  for (const c of base) {
    const isHipOrTorso = c.bone === bones.hips || c.bone === bones.spine || c.bone === bones.chest;
    const isThigh = c.bone === bones.thighL || c.bone === bones.thighR;
    const isShin = c.bone === bones.shinL || c.bone === bones.shinR;
    const scaleR = isHipOrTorso ? Math.max(0.9, Math.min(1.3, 0.5 * (wx + fit.depthScale))) : 1.0;
    // Extra thigh/shin ease keeps low-poly cloth triangle chords strictly outside clothed legs during stride & sit.
    const pad = isThigh ? 0.034 : isShin ? 0.018 : 0.008;
    // Extend thigh collider down to cover the kneecap so knees never poke out between thigh & shin capsules.
    const bY = isThigh ? Math.min(c.b[1], -0.42 * fit.heightScale) : c.b[1];
    out.push({
      bone: c.bone,
      a: [c.a[0] * (isHipOrTorso ? wx : 1), c.a[1], c.a[2] * fit.depthScale],
      b: [c.b[0] * (isHipOrTorso ? wx : 1), bY, c.b[2] * fit.depthScale],
      radius: c.radius * scaleR + pad,
    });
  }
  return out;
}

/** Build a fitted elliptical band/belt or collar mesh with clean seams and UVs. */
function buildFittedBand(
  rx: number,
  rz: number,
  height: number,
  thickness: number,
  segments: number,
  yOffset: number,
  zOffset = 0,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const rings = [
    { dy: -height * 0.5, scale: 1 + thickness },
    { dy: height * 0.5, scale: 1 + thickness },
  ];
  for (let r = 0; r < 2; r++) {
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const a = t * Math.PI * 2;
      pos.push(Math.sin(a) * rx * rings[r].scale, yOffset + rings[r].dy, zOffset + Math.cos(a) * rz * rings[r].scale);
      uv.push(t * 2.5, r * 0.35);
    }
  }
  const stride = segments + 1;
  for (let s = 0; s < segments; s++) {
    const i0 = s;
    const i1 = s + 1;
    const i2 = stride + s;
    const i3 = stride + s + 1;
    idx.push(i0, i1, i3, i0, i3, i2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function pointToSegmentDist(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
): number {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const denom = abx * abx + aby * aby + abz * abz;
  const t = denom > 1e-8 ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / denom)) : 0;
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t), pz - (az + abz * t));
}

function countTriangles(mesh: THREE.Mesh): number {
  const g = mesh.geometry;
  const idx = g.index;
  if (idx) return Math.floor(idx.count / 3);
  const pos = g.getAttribute('position');
  return pos ? Math.floor(pos.count / 3) : 0;
}

/**
 * Unified dressing API (`dressPerson`): puts tailored everyday garments + swinging `WornClothRig`
 * cloth on any humanoid skeleton without touching face, neck, or hair.
 */
export function dressPerson(
  input: DressPersonInput,
  outfit: EverydayOutfitId,
  options: DressPersonOptions = {},
): DressedPerson {
  const tier: DressTier = options.tier ?? 'high';
  const style: FabricStyle = options.style ?? 'realistic';
  const fit = fitGarment(input);
  const colliders = input.colliders ? [...input.colliders] : createTailoredClothColliders(input.bones, fit);
  const skinClearance = 0.015 * fit.heightScale;
  const clothRig = new WornClothRig(input.root, colliders, {
    iterations: options.iterations ?? (tier === 'phone' ? 3 : 4),
    skinClearance,
  });

  const group = new THREE.Group();
  group.name = `wardrobe-${outfit}`;
  const meshes: THREE.Mesh[] = [];
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  const makeMat = (
    color: THREE.ColorRepresentation,
    accentColor: THREE.ColorRepresentation,
    weave: FabricWeaveKind,
    closedWrap = false,
    doubleSide = true,
  ): THREE.Material => {
    const mat = options.materialFactory
      ? options.materialFactory({ color, accentColor, weave, closedWrap, doubleSide })
      : createFabricMaterial({ color, accentColor, style, weave, uvScale: 10, closedWrap, seams: !closedWrap });
    if (doubleSide && !options.materialFactory) {
      mat.side = THREE.DoubleSide;
    }
    ownedMats.push(mat);
    return mat;
  };

  const trackMesh = (m: THREE.Mesh | null, parent: THREE.Object3D = group): void => {
    if (!m) return;
    m.castShadow = tier === 'high';
    m.receiveShadow = true;
    m.frustumCulled = false;
    parent.add(m);
    meshes.push(m);
  };

  const hips = input.bones.hips;
  const chest = input.bones.chest;

  if (outfit !== 'none' && hips) {
    const recipe = EVERYDAY_OUTFITS[outfit];
    const primary = options.primaryColor ?? recipe.primaryColor;
    const accent = options.accentColor ?? recipe.accentColor;

    if (outfit === 'pleated-skirt') {
      const budget = recommendSkirtGrid(tier);
      const skirtMat = makeMat(primary, accent, recipe.weave, true, true);
      const bandMat = makeMat(accent, primary, recipe.accentWeave, false, false);
      const bandGeo = buildFittedBand(
        fit.waistRx,
        fit.waistRz,
        0.048 * fit.heightScale,
        0.06,
        tier === 'phone' ? 18 : 36,
        fit.waistY,
      );
      ownedGeos.push(bandGeo);
      const bandMesh = new THREE.Mesh(bandGeo, bandMat);
      bandMesh.name = 'waistband';
      trackMesh(bandMesh, hips);

      const skirtMesh = clothRig.addSkirt(
        {
          id: 'pleated-midi-skirt',
          pinBone: hips,
          segments: Math.max(tier === 'phone' ? 16 : 26, budget.segments),
          rows: Math.max(tier === 'phone' ? 6 : 9, budget.rows),
          radiusXTop: fit.waistRx * 1.05,
          radiusZTop: fit.waistRz * 1.08,
          radiusXBottom: fit.waistRx * 1.88,
          radiusZBottom: fit.waistRz * 2.15,
          length: 0.48 * fit.heightScale,
          offset: [0, fit.waistY - 0.01 * fit.heightScale, 0],
          pleats: tier === 'phone' ? 10 : 16,
          pleatDepth: (tier === 'phone' ? 0.008 : 0.014) * fit.heightScale,
          stiffness: 0.42,
          damping: 0.08,
        },
        skirtMat,
      );
      if (skirtMesh) skirtMesh.name = 'pleated-midi-skirt';
      trackMesh(skirtMesh, group);
    } else if (outfit === 'wool-coat') {
      const coatMat = makeMat(primary, accent, recipe.weave, false, true);
      const beltMat = makeMat(0x2a2320, accent, 'twill', false, false);
      const scarfMat = makeMat(accent, primary, recipe.accentWeave, false, true);

      const beltGeo = buildFittedBand(
        fit.waistRx * 1.05,
        fit.waistRz * 1.07,
        0.056 * fit.heightScale,
        0.065,
        tier === 'phone' ? 18 : 36,
        fit.waistY,
      );
      ownedGeos.push(beltGeo);
      const beltMesh = new THREE.Mesh(beltGeo, beltMat);
      beltMesh.name = 'coat-belt';
      trackMesh(beltMesh, hips);

      // Single continuous wrapped wool coat skirt (zero floating hip flaps!) + crisp tailored lapel collar & scarf.
      const coatMesh = clothRig.addSkirt(
        {
          id: 'wool-coat-skirt',
          pinBone: hips,
          segments: tier === 'phone' ? 16 : 26,
          rows: tier === 'phone' ? 6 : 9,
          radiusXTop: fit.waistRx * 1.06,
          radiusZTop: fit.waistRz * 1.10,
          radiusXBottom: fit.waistRx * 1.84,
          radiusZBottom: fit.waistRz * 2.12,
          length: 0.50 * fit.heightScale,
          offset: [0, fit.waistY - 0.005 * fit.heightScale, 0],
          pleats: tier === 'phone' ? 4 : 6,
          pleatDepth: (tier === 'phone' ? 0.005 : 0.008) * fit.heightScale,
          stiffness: 0.52,
          damping: 0.095,
        },
        coatMat,
      );
      if (coatMesh) coatMesh.name = 'wool-coat-skirt';
      trackMesh(coatMesh, group);

      if (chest) {
        const collarGeo = buildFittedBand(
          0.088 * fit.widthScale,
          0.092 * fit.depthScale,
          0.058 * fit.heightScale,
          0.08,
          tier === 'phone' ? 16 : 28,
          fit.collarY,
          -0.012 * fit.depthScale,
        );
        ownedGeos.push(collarGeo);
        const collarMesh = new THREE.Mesh(collarGeo, scarfMat);
        collarMesh.name = 'neck-scarf-loop';
        trackMesh(collarMesh, chest);

        const scarfTail = clothRig.addStrand(
          {
            id: 'scarf-tail',
            pinBone: chest,
            links: tier === 'phone' ? 6 : 9,
            length: 0.34 * fit.heightScale,
            offset: [0.055 * fit.widthScale, fit.collarY - 0.015 * fit.heightScale, 0.145 * fit.depthScale],
            radiusTop: 0.036 * fit.heightScale,
            radiusBottom: 0.030 * fit.heightScale,
            outBiasDir: [0.06, -0.88, 0.48],
            crossSection: 'ribbon',
            tipWeight: 2.0,
            stiffness: 0.80,
            damping: 0.09,
          },
          scarfMat,
        );
        trackMesh(scarfTail.mesh, group);
      }
    } else if (outfit === 'cardigan') {
      const cardMat = makeMat(primary, accent, recipe.weave, true, true);
      const beltMat = makeMat(accent, primary, recipe.accentWeave, false, false);
      const beltGeo = buildFittedBand(
        fit.waistRx * 1.03,
        fit.waistRz * 1.05,
        0.042 * fit.heightScale,
        0.045,
        tier === 'phone' ? 16 : 32,
        fit.waistY,
      );
      ownedGeos.push(beltGeo);
      const beltMesh = new THREE.Mesh(beltGeo, beltMat);
      beltMesh.name = 'everyday-belt';
      trackMesh(beltMesh, hips);

      // Cohesive longline knit peplum/cardigan hem wrapping smoothly around the waist and hips.
      const hemWrap = clothRig.addSkirt(
        {
          id: 'cardigan-hem-wrap',
          pinBone: hips,
          segments: tier === 'phone' ? 14 : 22,
          rows: tier === 'phone' ? 3 : 5,
          radiusXTop: fit.waistRx * 1.04,
          radiusZTop: fit.waistRz * 1.06,
          radiusXBottom: fit.waistRx * 1.38,
          radiusZBottom: fit.waistRz * 1.46,
          length: 0.25 * fit.heightScale,
          offset: [0, fit.waistY + 0.015 * fit.heightScale, 0],
          pleats: tier === 'phone' ? 4 : 6,
          pleatDepth: (tier === 'phone' ? 0.004 : 0.006) * fit.heightScale,
          stiffness: 0.58,
          damping: 0.10,
        },
        cardMat,
      );
      if (hemWrap) hemWrap.name = 'cardigan-hem-wrap';
      trackMesh(hemWrap, group);
    }
  }

  const measureClearance = (): number => {
    input.root.updateMatrixWorld(true);
    let worst = Infinity;
    for (const c of colliders) {
      _m.copy(c.bone.matrixWorld);
      _pa.set(c.a[0], c.a[1], c.a[2]).applyMatrix4(_m);
      _pb.set(c.b[0], c.b[1], c.b[2]).applyMatrix4(_m);
      for (const panel of clothRig.panels) {
        const p = panel.pos;
        const pinned = panel.pinned;
        for (let i = 0, vi = 0; i < p.length; i += 3, vi++) {
          if (pinned[vi]) continue;
          const d = pointToSegmentDist(p[i], p[i + 1], p[i + 2], _pa.x, _pa.y, _pa.z, _pb.x, _pb.y, _pb.z) - c.radius;
          if (d < worst) worst = d;
        }
      }
      for (const strand of clothRig.strands) {
        const p = strand.pos;
        for (let i = 3; i < p.length; i += 3) {
          const d = pointToSegmentDist(p[i], p[i + 1], p[i + 2], _pa.x, _pa.y, _pa.z, _pb.x, _pb.y, _pb.z) - c.radius;
          if (d < worst) worst = d;
        }
      }
    }
    return Number.isFinite(worst) ? worst : 0;
  };

  let clothPoints = 0;
  for (const p of clothRig.panels) clothPoints += p.pos.length / 3;
  for (const s of clothRig.strands) clothPoints += s.pos.length / 3;
  let triangles = 0;
  for (const m of meshes) triangles += countTriangles(m);

  const stats: DressedStats = {
    outfit,
    tier,
    triangles,
    drawCalls: meshes.length,
    clothPoints,
    lastStepMs: 0,
    minClearanceM: 0,
  };

  const drapeOverLapIfSeated = (seedForward = false): void => {
    const tL = input.bones.thighL;
    const tR = input.bones.thighR;
    if (!tL || !tR || !hips) return;
    // Detect bent seated hips (`thighL/R` flexed sharply forward): keep front skirt vertices above the thighs
    // so cloth drapes cleanly OVER the lap & knees instead of slipping underneath or poking through.
    input.root.updateMatrixWorld(true);
    const hipW = _a.setFromMatrixPosition(hips.matrixWorld);
    _pa.set(0, -0.35 * fit.heightScale, 0).applyMatrix4(tL.matrixWorld);
    _pb.set(0, -0.35 * fit.heightScale, 0).applyMatrix4(tR.matrixWorld);
    const kneeFwd = 0.5 * ((_pa.z - hipW.z) + (_pb.z - hipW.z));
    const fwdDir = _b.set(0, 0, 1).transformDirection(hips.matrixWorld);
    const forwardDot = ((_pa.x - hipW.x) + (_pb.x - hipW.x)) * 0.5 * fwdDir.x + kneeFwd * fwdDir.z;
    if (forwardDot < 0.16 * fit.heightScale) return;
    const thighTopY = Math.max(_pa.y, _pb.y) + 0.095 * fit.heightScale;
    const maxReach = 0.42 * fit.heightScale;
    for (const panel of clothRig.panels) {
      if (!panel.wrapped) continue;
      const p = panel.pos, pr = panel.prev, pinned = panel.pinned;
      for (let vi = 0; vi < pinned.length; vi++) {
        if (pinned[vi]) continue;
        const i = vi * 3;
        const relZ = (p[i] - hipW.x) * fwdDir.x + (p[i + 2] - hipW.z) * fwdDir.z;
        if (relZ > -0.02 && relZ < maxReach && p[i + 1] < thighTopY) {
          p[i + 1] = thighTopY;
          pr[i + 1] = thighTopY;
          if (seedForward) {
            p[i] += fwdDir.x * 0.14 * fit.heightScale;
            p[i + 2] += fwdDir.z * 0.14 * fit.heightScale;
            pr[i] = p[i];
            pr[i + 2] = p[i + 2];
          }
        }
      }
      clothRig.syncMesh(panel);
    }
  };

  const settle = (steps = 16): void => {
    clothRig.reset();
    drapeOverLapIfSeated(true);
    for (let i = 0; i < steps; i++) {
      drapeOverLapIfSeated(false);
      clothRig.step(1 / 60, 0, 0, 0, 1);
    }
    stats.minClearanceM = measureClearance();
  };

  const reset = (): void => {
    clothRig.reset();
    drapeOverLapIfSeated(true);
    clothRig.step(1 / 60, 0, 0, 0, 1);
    stats.minClearanceM = measureClearance();
  };

  const update = (dt: number, wind?: readonly [number, number, number], timeScale = 1): void => {
    if (outfit === 'none') return;
    const wx = wind ? wind[0] : 0;
    const wy = wind ? wind[1] : 0;
    const wz = wind ? wind[2] : 0;
    drapeOverLapIfSeated(false);
    clothRig.step(dt, wx, wy, wz, timeScale);
    stats.lastStepMs = clothRig.lastStepMs;
  };

  const dispose = (): void => {
    clothRig.dispose();
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const m of meshes) m.removeFromParent();
    group.removeFromParent();
  };

  if (outfit !== 'none') {
    settle(options.settleSteps ?? 16);
  }

  return { outfit, fit, group, clothRig, meshes, stats, update, settle, reset, measureClearance, dispose };
}
