/**
 * Fresnel Engine — Street-Lamp Light Pools & Wet-Road Streaks at Night (`src/world/lampStreaks.ts`):
 *
 * 1:1 port of Original Curbside's `world/lampField.ts`, `render/shaderLib.ts` (`ubLampTerm`), and
 * `render/island/islandPaving.ts` (`pDamp`, `pGlint`, `pLampGlints`):
 * - 12 m spatial lamp grid (`LAMP_FIELD_CELL = 12`, `LAMP_FIELD_SLOTS = 8` nearest reaching heads per cell)
 *   uploaded to an `RGBAFormat` / `FloatType` `DataTexture` (2 `(x, z)` heads per texel).
 * - Analytic lamp light pool: `ndl * reach^2 * (34 / (d2 + 7))` (`UB_LAMP_H = 5.62 m`, `UB_LAMP_REACH2 = 132 m²`),
 *   warm sodium colour `#ffb866`.
 * - Asymmetric Gaussian wet-road streak (`pGlint`): elongated `3.6 m` toward the camera, `1.3 m` away,
 *   `0.4 m` across (`σ² = 0.16`), active at night (`0.55` base) and boosted by rain (`+0.6 * wetness`).
 * - Provides both a reusable TSL node (`lampGlints`, reading the world's lamp table as the original's `pLampGlints`
 *   does) to fold into a road material's emission (Curbside's paving: no draw of its own), and a standalone 1-draw
 *   `LampStreakOverlay` instanced mesh for dropping streaks onto any road without modifying its shader (streaks
 *   only: the road's own material takes the lamps' light pool).
 */
import * as THREE from 'three/webgpu';
import {
  Break, cameraPosition, dot, exp, float, floor, Fn, If, instancedBufferAttribute, ivec2, length, Loop, max,
  positionWorld, select, smoothstep, uniform, vec2, vec4,
} from 'three/tsl';
import { powerAt, worldFbm, worldLight } from './worldLight';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const LAMP_HEIGHT = 5.87;
export const LAMP_ARM = 1.85;
export const UB_LAMP_H = LAMP_HEIGHT - 0.25; // 5.62 m
export const LAMP_REACH2 = 132;
export const LAMP_FIELD_CELL = 12;
export const LAMP_FIELD_SLOTS = 8;
export const LAMP_FAR = 1e5;
export const LAMP_COLOR_HEX = 0xffb866;

export interface LampHead {
  x: number;
  z: number;
}

export interface LampFieldGrid {
  readonly texture: THREE.DataTexture;
  readonly minX: number;
  readonly minZ: number;
  readonly cols: number;
  readonly rows: number;
  readonly data: Float32Array;
  dispose(): void;
}

/** Smoothstep helper matching GLSL `smoothstep(edge0, edge1, x)`. */
function smoothstepCpu(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** 1:1 CPU reference for `ubLampTerm` (`render/shaderLib.ts`). */
export function evalLampTermCpu(
  wx: number, wy: number, wz: number,
  nx: number, ny: number, nz: number,
  lx: number, lz: number,
): number {
  const dx = lx - wx;
  const dy = UB_LAMP_H - wy;
  const dz = lz - wz;
  const d2 = dx * dx + dy * dy + dz * dz;
  const reach = Math.max(1 - d2 / LAMP_REACH2, 0);
  if (reach <= 0) return 0;
  const ndl = Math.max((nx * dx + ny * dy + nz * dz) / Math.sqrt(d2), 0);
  return ndl * reach * reach * (34 / (d2 + 7));
}

/** 1:1 CPU reference for `pGlint` (`render/island/islandPaving.ts`: 3.6 m toward camera, 1.3 m away, 0.4 m across). */
export function evalLampGlintCpu(
  wx: number, wz: number,
  camX: number, camY: number, camZ: number,
  lx: number, lz: number,
): number {
  const t = camY / (camY + UB_LAMP_H);
  const atX = camX + (lx - camX) * t;
  const atZ = camZ + (lz - camZ) * t;
  const twX = camX - atX;
  const twZ = camZ - atZ;
  const len = Math.hypot(twX, twZ);
  const ux = len > 0.01 ? twX / len : 0;
  const uz = len > 0.01 ? twZ / len : 1;
  const dx = wx - atX;
  const dz = wz - atZ;
  const along = dx * ux + dz * uz;
  const across = dx * uz - dz * ux;
  const a = along > 0 ? along / 3.6 : along / 1.3;
  return Math.exp(-(a * a) - (across * across) / 0.16);
}

/** 1:1 CPU reference for `pDamp` (`render/island/islandPaving.ts`). */
export function evalNightDampCpu(fbmVal: number, kerbDist: number, night: number, lkWet = 1.0): number {
  if (night <= 0.01) return 0;
  const damp = smoothstepCpu(0.42, 0.78, fbmVal);
  const gutterBias = 1.0 - 0.5 * smoothstepCpu(0.8, 4.0, kerbDist);
  return night * (0.3 + 0.7 * damp) * gutterBias * lkWet;
}

const lampGlintFn = Fn(([wp, lamp, cam]: [N, N, N]) => {
  const t = cam.y.div(cam.y.add(UB_LAMP_H));
  const at = cam.xz.add(lamp.sub(cam.xz).mul(t)).toVar();
  const toward = cam.xz.sub(at).toVar();
  const len = length(toward) as N;
  const u = (select(len.greaterThan(0.01), toward.div(max(len, 0.01)), vec2(0, 1)) as N).toVar();
  const d = wp.sub(at).toVar();
  const along = dot(d, u);
  const across = d.x.mul(u.y).sub(d.y.mul(u.x));
  const a = select(along.greaterThan(0), along.div(3.6), along.div(1.3));
  return exp(a.mul(a).negate().sub(across.mul(across).div(0.16)));
}).setLayout({
  name: 'feLampGlint',
  type: 'float',
  inputs: [
    { name: 'wp', type: 'vec2' },
    { name: 'lamp', type: 'vec2' },
    { name: 'cam', type: 'vec3' },
  ],
});

/**
 * One lamp head's streak in the damp road at world `wp` (xz), as the camera sees it (the original's `pGlint`): the
 * head's reflection point on the road, stretched 3.6 m toward the camera, 1.3 m away and 0.4 m across.
 */
export function lampGlint(wp: N, lamp: N): N {
  return lampGlintFn(vec2(wp), vec2(lamp), cameraPosition as N);
}

/**
 * The streaks of every lamp head the world's lamp table (`worldLight.lampGrid`, `useLampField`) lists for `wp`'s
 * 12 m cell (the original's `pLampGlints`): fold into a road material's emission as
 * `lampColor × lampGlints(wp) × sheen × (0.55 + 0.6 × wetness)` (no draw of its own, 0 by day with the sheen).
 */
export function lampGlints(wpIn: N): N {
  return Fn(() => {
    const wp = vec2(wpIn).toVar();
    const info = worldLight.lampGridInfo;
    const sum = float(0).toVar();
    const c = (floor(wp.sub(info.xy).mul(1 / LAMP_FIELD_CELL)) as N).toVar();
    If(c.x.greaterThanEqual(0).and(c.y.greaterThanEqual(0)).and(c.x.lessThan(info.z)).and(c.y.lessThan(info.w)), () => {
      const ci = (ivec2(c) as N).toVar();
      Loop(LAMP_FIELD_SLOTS / 2, ({ i }: { i: N }) => {
        const h = (worldLight.lampGrid as N).load(ivec2(ci.x.mul(LAMP_FIELD_SLOTS / 2).add(i), ci.y)).toVar();
        If(h.x.greaterThan(9.0e4), () => {
          Break();
        });
        sum.addAssign(lampGlint(wp, h.xy).mul(powerAt(h.xy)));
        If(h.z.lessThan(9.0e4), () => {
          sum.addAssign(lampGlint(wp, h.zw).mul(powerAt(h.zw)));
        });
      });
    });
    return sum;
  })();
}

/** Bake up to `LAMP_FIELD_SLOTS` (8) nearest reaching lamp heads per 12 m cell into a `FloatType` `DataTexture`. */
export function bakeLampField(
  heads: readonly LampHead[],
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number },
): LampFieldGrid {
  let minX = bounds?.minX ?? Infinity;
  let maxX = bounds?.maxX ?? -Infinity;
  let minZ = bounds?.minZ ?? Infinity;
  let maxZ = bounds?.maxZ ?? -Infinity;
  if (!bounds) {
    for (const h of heads) {
      minX = Math.min(minX, h.x); maxX = Math.max(maxX, h.x);
      minZ = Math.min(minZ, h.z); maxZ = Math.max(maxZ, h.z);
    }
    if (!Number.isFinite(minX)) { minX = -64; maxX = 64; minZ = -64; maxZ = 64; }
    minX -= LAMP_FIELD_CELL; maxX += LAMP_FIELD_CELL;
    minZ -= LAMP_FIELD_CELL; maxZ += LAMP_FIELD_CELL;
  }

  const cols = Math.max(1, Math.ceil((maxX - minX) / LAMP_FIELD_CELL));
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / LAMP_FIELD_CELL));
  const texW = cols * 4; // 4 RGBA texels per cell = 8 (x, z) lamp heads
  const data = new Float32Array(texW * rows * 4).fill(LAMP_FAR);
  const maxDist = Math.sqrt(LAMP_REACH2) + LAMP_FIELD_CELL * 0.75;
  const maxDist2 = maxDist * maxDist;

  for (let r = 0; r < rows; r++) {
    const cz = minZ + (r + 0.5) * LAMP_FIELD_CELL;
    for (let c = 0; c < cols; c++) {
      const cx = minX + (c + 0.5) * LAMP_FIELD_CELL;
      const near: Array<{ x: number; z: number; d2: number }> = [];
      for (const h of heads) {
        const dx = h.x - cx, dz = h.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 <= maxDist2) near.push({ x: h.x, z: h.z, d2 });
      }
      near.sort((a, b) => a.d2 - b.d2);
      const count = Math.min(LAMP_FIELD_SLOTS, near.length);
      for (let s = 0; s < count; s++) {
        const texel = (r * texW + c * 4 + (s >> 1)) * 4;
        const pair = (s & 1) * 2;
        data[texel + pair] = near[s].x;
        data[texel + pair + 1] = near[s].z;
      }
    }
  }

  const tex = new THREE.DataTexture(data, texW, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.name = 'phase6: lamp-field-grid';
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;

  return {
    texture: tex,
    minX,
    minZ,
    cols,
    rows,
    data,
    dispose() {
      tex.dispose();
    },
  };
}

export interface LampStreakUniforms {
  uNight: THREE.UniformNode<'float', number>;
  uWetness: THREE.UniformNode<'float', number>;
  uLkWet: THREE.UniformNode<'float', number>;
  uLampColor: THREE.UniformNode<'color', THREE.Color>;
}

export function createLampStreakUniforms(): LampStreakUniforms {
  return {
    uNight: uniform(0),
    uWetness: uniform(0),
    uLkWet: uniform(1.0),
    uLampColor: uniform(new THREE.Color(LAMP_COLOR_HEX)),
  };
}

/**
 * Standalone 1-draw instanced street-lamp wet-road streak & pool overlay (`LampStreakOverlay`).
 * Projects each visible lamp head onto the `y = 0.05` road surface as an asymmetric Gaussian streak
 * (`3.6 m` toward camera, `1.3 m` away, `0.4 m` across) plus a soft warm lamp pool — works on any
 * road material without modifying its shader, and prewarms cleanly with 0 draws by day.
 */
export class LampStreakOverlay {
  readonly mesh: THREE.InstancedMesh;
  readonly uniforms: LampStreakUniforms;
  private readonly capacity: number;
  private readonly aHead: THREE.InstancedBufferAttribute;
  private readonly heads: LampHead[];
  private readonly dummy = new THREE.Object3D();

  constructor(heads: readonly LampHead[], capacity = 256) {
    this.heads = [...heads];
    this.capacity = Math.max(1, capacity);
    this.uniforms = createLampStreakUniforms();

    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.aHead = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 2), 2);
    this.aHead.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aHead', this.aHead);

    const mat = this.buildMaterial();
    const inst = new THREE.InstancedMesh(geo, mat, this.capacity);
    inst.name = 'phase6: lamp-streak-overlay';
    inst.frustumCulled = false;
    inst.count = 0;
    inst.visible = false;
    inst.renderOrder = 2;
    this.mesh = inst;
  }

  /** Pack visible lamp streaks within `range` m of `camera` (call once per frame). */
  update(camera: THREE.Camera, night: number, wetness: number, range = 110): void {
    this.uniforms.uNight.value = night;
    this.uniforms.uWetness.value = wetness;
    if (night <= 0.01) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }
    const cx = camera.position.x;
    const cy = Math.max(1.0, camera.position.y);
    const cz = camera.position.z;
    const r2 = range * range;
    const t = cy / (cy + UB_LAMP_H);
    let count = 0;

    for (let i = 0; i < this.heads.length && count < this.capacity; i++) {
      const h = this.heads[i];
      const dx = h.x - cx, dz = h.z - cz;
      if (dx * dx + dz * dz > r2) continue;
      // Place quad centered on the mirror-projected glint point, large enough for both pool & streak
      const atX = cx + dx * t;
      const atZ = cz + dz * t;
      const mx = (h.x + atX) * 0.5;
      const mz = (h.z + atZ) * 0.5;
      const span = Math.min(28, Math.hypot(h.x - atX, h.z - atZ) + 18);
      this.dummy.position.set(mx, 0.058, mz);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(span, 1, span);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(count, this.dummy.matrix);
      this.aHead.setXY(count, h.x, h.z);
      count++;
    }

    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.aHead.needsUpdate = true;
    }
  }

  forPrewarm(): () => void {
    const prevVis = this.mesh.visible;
    const prevCnt = this.mesh.count;
    this.mesh.visible = true;
    this.mesh.count = Math.max(1, prevCnt);
    return () => {
      this.mesh.visible = prevVis;
      this.mesh.count = prevCnt;
    };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  private buildMaterial(): THREE.MeshBasicNodeMaterial {
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    mat.name = 'phase6: lamp-streak-overlay';
    mat.toneMapped = false;

    const { uNight, uWetness, uLkWet, uLampColor } = this.uniforms;
    const aHead = instancedBufferAttribute(this.aHead) as N;

    mat.colorNode = Fn(() => {
      const wp = positionWorld.xz as N;
      const lx = aHead.x;
      const lz = aHead.y;
      const lampXZ = vec2(lx, lz);

      // (No lamp pool here: the road's own material takes the lamps' light, `addWorldLight` / `streetLight`.)
      // 2. Asymmetric wet-road streak (`pGlint`: 3.6 m toward camera, 1.3 m away, 0.4 m across)
      const camXZ = cameraPosition.xz as N;
      const camY = max(cameraPosition.y, float(1.0));
      const t = camY.div(camY.add(UB_LAMP_H));
      const at = camXZ.add(lampXZ.sub(camXZ).mul(t));
      const toward = camXZ.sub(at);
      const tLen = length(toward);
      const uDir = select(tLen.greaterThan(0.01), toward.div(max(tLen, float(0.01))), vec2(0.0, 1.0));
      const d = wp.sub(at);
      const along = dot(d, uDir);
      const across = d.x.mul(uDir.y).sub(d.y.mul(uDir.x));
      const a = select(along.greaterThan(0.0), along.div(3.6), along.div(1.3));
      const glint = exp(a.mul(a).negate().sub(across.mul(across).div(0.16)));

      // 3. Night damp sheen (`pDamp`: the original's `ubFbm`)
      const nDamp = smoothstep(0.42, 0.78, worldFbm(wp.mul(0.22).add(7.0)));
      const pSheen = uNight.mul(float(0.3).add(nDamp.mul(0.7))).mul(uLkWet);
      const streakBoost = float(0.55).add(uWetness.mul(0.6));

      const total = glint.mul(pSheen).mul(streakBoost);
      return vec4(uLampColor.mul(total), 1.0);
    })();

    return mat;
  }
}
