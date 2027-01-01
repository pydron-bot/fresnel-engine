/**
 * Fits Real Strand Hair v2 (`src/experimental/strandHair/`) directly onto Chestnut's
 * exact sculpted `scalp(s, y, back)` surface (`examples/studio-person/head.ts`).
 * Roots and feathered scalp shadow cap ride strictly outside the true skull mesh
 * (zero ellipsoid-forehead clipping, zero ear-seam gap).
 */
import * as T from 'three/webgpu';
import {
  HAIR_PRESETS, StrandHairMesh, StrandHairSim, createHairDepthShadowPass, melaninToLinearRgb,
  type HairColliders, type HairDepthShadowPass, type HairLod, type HairMelanin,
  type HairPresetId, type ScalpRoot, type V3,
} from '../../src/experimental/strandHair';
import { scalp } from './head';
import { Surface } from './mesh';

const SKULL_CENTER = new T.Vector3(0, 0.016, 0.022);
/** Exact head rotation pivot from `examples/studio-person/mesh.ts` (`xyz(0, 590, 1170)`). */
const HEAD_PIVOT: V3 = [0, -0.0515625, 0.009375];
const HEAD_PIVOT_VEC = new T.Vector3(HEAD_PIVOT[0], HEAD_PIVOT[1], HEAD_PIVOT[2]);

/** Lower hairline `y` coordinate in `head.ts` ruler space (43 = crown, 174 = forehead baby hairs, 665 = nape). */
function frontEdgeY(sNorm: number): number {
  const a = Math.abs(sNorm); // 0 = center forehead, 1 = temple/ear line
  // Right along Chestnut's painted baby hairs (`roots()` starts at y = 174 center forehead)
  // sweeping softly across temples down to the top front of the ear (y = 370).
  const fh = 166 + 24 * a * a;
  const temple = 176 * Math.max(0, (a - 0.36) / 0.64) ** 1.45;
  return Math.min(378, fh + temple);
}

function backEdgeY(sNorm: number): number {
  const a = Math.abs(sNorm); // 0 = center nape, 1 = behind/above ear line
  // Joins frontEdgeY(1) = 366 cleanly behind the ear and sweeps down to nape y = 665.
  return 665 - 299 * Math.pow(a, 1.35);
}

/** Sample a point directly on Chestnut's true `scalp()` surface plus `outOffset` metres along outward normal. */
function pointOnTrueScalp(back: boolean, sNorm: number, v: number, outOffset: number): { pos: T.Vector3; normal: T.Vector3 } {
  const edge = back ? backEdgeY(sNorm) : frontEdgeY(sNorm);
  // Power curve spreads rows gently near the crown (`y = 43`) without pinching the vertex pole.
  const y = 43 + (edge - 43) * Math.pow(1 - v, 1.18);
  const p = scalp(back ? sNorm : 230 * Math.sin((Math.PI * sNorm) / 2), y, back);
  const n = p.clone().sub(SKULL_CENTER).normalize();
  p.addScaledVector(n, outOffset);
  return { pos: p, normal: n };
}

/**
 * Sample ~220 well-spaced roots directly on Chestnut's true `scalp()` mesh, expressed in
 * `HEAD_PIVOT`-local space so rotating the head matches `mesh.ts` with 0.0 mm drift!
 */
export function sampleChestnutScalp(targetCount = 220): ScalpRoot[] {
  const roots: ScalpRoot[] = [];
  const pushRoot = (back: boolean, sNorm: number, v: number) => {
    const { pos, normal } = pointOnTrueScalp(back, sNorm, Math.max(0.012, Math.min(0.988, v)), 0.0024);
    const el = Math.asin(Math.max(-1, Math.min(1, normal.y)));
    const az = Math.atan2(normal.x, normal.z);
    roots.push({
      pos: [pos.x - HEAD_PIVOT[0], pos.y - HEAD_PIVOT[1], pos.z - HEAD_PIVOT[2]],
      normal: [normal.x, normal.y, normal.z],
      az,
      el,
      layer: 1 - v * 0.65,
    });
  };
  const rimCount = Math.min(56, Math.floor(targetCount * 0.25));
  for (let i = 0; i < rimCount; i++) {
    const angle = ((i / rimCount) * 2 - 1) * Math.PI;
    const back = Math.abs(angle) > Math.PI * 0.5;
    const sNorm = back
      ? Math.sign(angle) * (1 - (Math.abs(angle) - Math.PI * 0.5) / (Math.PI * 0.5))
      : angle / (Math.PI * 0.5);
    pushRoot(back, sNorm, 0.015);
  }
  const innerCount = Math.max(16, targetCount - rimCount);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < innerCount; i++) {
    const u = (i + 0.5) / innerCount;
    // Slight crown bias (`u^0.65`) ensures full top-crown & occiput coverage with zero brown gap!
    const v = 0.08 + 0.908 * (1 - Math.pow(u, 0.65));
    const angle = (((golden * i) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    const back = Math.abs(angle) > Math.PI * 0.5;
    const sNorm = back
      ? Math.sign(angle) * (1 - (Math.abs(angle) - Math.PI * 0.5) / (Math.PI * 0.5))
      : angle / (Math.PI * 0.5);
    pushRoot(back, sNorm, v);
  }
  return roots;
}

/** Seamless continuous feathered hairline cap built strictly outside Chestnut's true `scalp()` surface! */
function buildScalpCap(melanin: HairMelanin): T.Mesh {
  const cap = new Surface();
  for (const back of [false, true]) {
    cap.grid(32, 16, (u, v) => {
      const sNorm = u * 2 - 1;
      const { pos } = pointOnTrueScalp(back, sNorm, v, 0.0001 + 0.0002 * v);
      return { p: pos, uv: [u, v] };
    }, back);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 16; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(16, 128);
  for (let py = 0; py < 128; py++) {
    const v = 1 - py / 127;
    const fv = Math.min(1, v / 0.22);
    const a = fv * fv * (3 - 2 * fv);
    for (let px = 0; px < 16; px++) {
      const idx = (py * 16 + px) * 4;
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = Math.round(a * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const alphaMap = new T.CanvasTexture(canvas);
  const [r, g, b] = melaninToLinearRgb(melanin[0], melanin[1], 1.56);
  const mat = new T.MeshStandardMaterial({
    color: new T.Color().setRGB(r * 0.68, g * 0.68, b * 0.68),
    alphaMap,
    transparent: true,
    depthWrite: false,
    roughness: 0.96,
    metalness: 0.0,
    side: T.DoubleSide,
  });
  const built = cap.build(mat, 'Hair scalp base');
  built.mesh.castShadow = false;
  built.mesh.receiveShadow = true;
  return built.mesh;
}

/** Colliders in `HEAD_PIVOT`-local space (head/face) & world space (neck/chest/shoulders) matching `mesh.ts`. */
export const CHESTNUT_COLLIDERS: HairColliders = {
  head: { center: [0, 0.016 - HEAD_PIVOT[1], 0.022 - HEAD_PIVOT[2]], radii: [0.073, 0.105, 0.097] },
  neck: { a: [0, -0.078, 0.014], b: [0, -0.185, 0.010], radius: 0.048 },
  chest: { a: [-0.075, -0.25, -0.005], b: [0.075, -0.25, -0.005], radius: 0.088 },
  shoulders: [
    { a: [-0.06, -0.20, -0.015], b: [-0.195, -0.235, -0.018], radius: 0.048 },
    { a: [0.06, -0.20, -0.015], b: [0.195, -0.235, -0.018], radius: 0.048 },
  ],
  faceKeepOut: { halfX: 0.066, minY: -0.190, maxY: 0.120, minZ: 0.044 },
};

export interface ChestnutHairRig {
  readonly group: T.Group;
  sim: StrandHairSim;
  mesh: StrandHairMesh;
  readonly scalpCap: T.Mesh;
  readonly shadowPass: HairDepthShadowPass | null;
  tieBand: T.Mesh | null;
  headCenter: V3;
  step(dt: number, headYawRad: number, wind: V3, wetness: number, timeSec: number): void;
  updateShadow(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.PerspectiveCamera, lightDir: T.Vector3, headMeshes: readonly T.Mesh[]): void;
  setMelanin(eu: number, pheo: number): void;
  setViewport(fovDeg: number, heightPx: number): void;
  dispose(): void;
}

const HEAD_QUAT: [number, number, number, number] = [0, 0, 0, 1];
const tmpQ = new T.Quaternion();
const tmpY = new T.Vector3(0, 1, 0);
const tmpTieLocal = new T.Vector3();
const tmpPivotOff = new T.Vector3();

export function createChestnutStrandHair(
  preset: HairPresetId,
  tier: 'high' | 'ultra' | 'phone',
  melaninOverride?: HairMelanin,
  seed = 353,
): ChestnutHairRig {
  const roots = sampleChestnutScalp(220);
  const rawStyle = HAIR_PRESETS[preset];
  // Convert tie ring from head-center coords to `HEAD_PIVOT`-local coords!
  const style = rawStyle.tie
    ? {
        ...rawStyle,
        tie: {
          ...rawStyle.tie,
          localPos: [
            rawStyle.tie.localPos[0] - HEAD_PIVOT[0],
            rawStyle.tie.localPos[1] - HEAD_PIVOT[1],
            rawStyle.tie.localPos[2] - HEAD_PIVOT[2],
          ] as V3,
        },
      }
    : { ...rawStyle };
  const sim = new StrandHairSim(roots, {
    style,
    guideCount: 220,
    segments: 16,
    seed,
    skipHairlineFilter: true,
    headCenter: CHESTNUT_COLLIDERS.head.center,
    headRadii: CHESTNUT_COLLIDERS.head.radii,
  });
  sim.reset(HEAD_PIVOT, [0, 0, 0, 1]);

  for (let i = 0; i < 45; i++) {
    sim.step(1 / 60, HEAD_PIVOT, [0, 0, 0, 1], CHESTNUT_COLLIDERS, [0, 0, 0], 0, i / 60);
  }

  const shadowPass = tier === 'phone' ? null : createHairDepthShadowPass(256);
  const lod: HairLod = tier === 'ultra' ? 'ultra' : tier === 'phone' ? 'phone' : 'high';
  const melanin: HairMelanin = melaninOverride ?? style.melanin;
  const hairMesh = new StrandHairMesh(sim, lod, melanin, seed, shadowPass);
  const scalpCap = buildScalpCap(melanin);

  const group = new T.Group();
  group.name = `chestnut-strand-hair-${preset}-${tier}`;
  scalpCap.renderOrder = 1;
  hairMesh.mesh.renderOrder = 2;
  group.add(scalpCap);
  group.add(hairMesh.mesh);

  let tieBand: T.Mesh | null = null;
  if (style.tie) {
    const bandGeo = new T.TorusGeometry(style.tie.ringRadius + 0.004, 0.0055, 10, 24);
    const bandMat = new T.MeshStandardMaterial({ color: 0x241d1c, roughness: 0.72, metalness: 0.0 });
    tieBand = new T.Mesh(bandGeo, bandMat);
    tieBand.name = 'hair-tie-band';
    tieBand.position.set(rawStyle.tie!.localPos[0], rawStyle.tie!.localPos[1], rawStyle.tie!.localPos[2]);
    group.add(tieBand);
  }

  const headCenter: V3 = [0, 0.016, 0.022];
  hairMesh.sync(sim, 0, headCenter, true, 0, 0);

  const tmpHc = new T.Vector3();
  return {
    group,
    sim,
    mesh: hairMesh,
    scalpCap,
    shadowPass,
    tieBand,
    headCenter,
    step(dt, headYawRad, wind, wetness, timeSec) {
      tmpQ.setFromAxisAngle(tmpY, headYawRad);
      HEAD_QUAT[0] = tmpQ.x; HEAD_QUAT[1] = tmpQ.y; HEAD_QUAT[2] = tmpQ.z; HEAD_QUAT[3] = tmpQ.w;
      const windAmp = Math.hypot(wind[0], wind[1], wind[2]);
      sim.step(dt, HEAD_PIVOT, HEAD_QUAT, CHESTNUT_COLLIDERS, wind, wetness, timeSec);
      // Match `mesh.ts` exact rigid pivot rotation: `pos = pivot - rotate(pivot)`!
      tmpPivotOff.copy(HEAD_PIVOT_VEC).sub(tmpHc.copy(HEAD_PIVOT_VEC).applyQuaternion(tmpQ));
      scalpCap.position.copy(tmpPivotOff);
      scalpCap.quaternion.copy(tmpQ);
      tmpHc.set(CHESTNUT_COLLIDERS.head.center[0], CHESTNUT_COLLIDERS.head.center[1], CHESTNUT_COLLIDERS.head.center[2]).applyQuaternion(tmpQ).add(HEAD_PIVOT_VEC);
      headCenter[0] = tmpHc.x; headCenter[1] = tmpHc.y; headCenter[2] = tmpHc.z;
      hairMesh.sync(sim, wetness, headCenter, false, windAmp, timeSec);
      if (tieBand && style.tie) {
        tmpTieLocal.set(style.tie.localPos[0], style.tie.localPos[1], style.tie.localPos[2]).applyQuaternion(tmpQ).add(HEAD_PIVOT_VEC);
        tieBand.position.copy(tmpTieLocal);
        tieBand.quaternion.copy(tmpQ);
      }
    },
    updateShadow(renderer, scene, camera, lightDir, headMeshes) {
      if (!shadowPass) return;
      shadowPass.update(renderer as never, scene as never, camera as never, lightDir, [hairMesh.mesh], headMeshes);
    },
    setMelanin(eu, pheo) {
      hairMesh.setMelanin(eu, pheo);
      const [r, g, b] = melaninToLinearRgb(eu, pheo, 1.56);
      (scalpCap.material as T.MeshStandardMaterial).color.setRGB(r * 0.68, g * 0.68, b * 0.68);
    },
    setViewport(fovDeg, heightPx) {
      hairMesh.setViewport(fovDeg, heightPx);
    },
    dispose() {
      hairMesh.dispose();
      shadowPass?.dispose();
      scalpCap.geometry.dispose();
      (scalpCap.material as T.Material).dispose();
      if (tieBand) {
        tieBand.geometry.dispose();
        (tieBand.material as T.Material).dispose();
      }
    },
  };
}
