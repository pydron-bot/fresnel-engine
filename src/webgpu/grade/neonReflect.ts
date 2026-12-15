/**
 * `neonReflect.ts` — Standalone 1:1 port of Curbside's mirror-projected wet-road neon reflections
 * (`neonReflect.ts` + `look.ts:214-230` + `GLOW.beam` shader).
 *
 * Computes where each elevated neon source (shopfront tube, roof edge, roof sign, traffic signal)
 * reflects on the horizontal road plane relative to the camera eye `(ex, ey, ez)`, masks to road
 * corridors, and renders all active streaks in **1 additive instanced draw call** with `GLOW.beam`
 * falloff `(1 - uv.y)² * (1 - smoothstep(0.2, 1.0, abs(uv.x * 2 - 1)))`.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, float, Fn, smoothstep, uv, vec4 } from 'three/tsl';

/** Floats per packed neon reflection source: `[x, z, height, length, r, g, b]` (linear RGB). */
export const NEON_SOURCE_STRIDE = 7;
/** Long roof edges are split into pieces of roughly this length (m), matching original `PIECE = 7`. */
export const NEON_REFLECT_PIECE = 7;

export interface NeonGlint {
  x: number;
  z: number;
  heading: number;
  length: number;
}

export interface NeonSourceInput {
  x: number;
  z: number;
  height: number;
  length: number;
  /** Hex colour (`0xff2d95` or `'#ff2d95'`). Converted to linear via `(ch / 255) ** 2.2` (1:1 with original). */
  color: number | string;
}

/** Convert sRGB hex colour to linear `[r, g, b]` via `(ch / 255) ** 2.2` (exact 1:1 with original `neonReflect.ts`). */
export function hexToNeonLinear(color: number | string, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const hex = typeof color === 'string' ? parseInt(color.replace(/^#/, ''), 16) : color;
  out[0] = Math.pow(((hex >> 16) & 255) / 255, 2.2);
  out[1] = Math.pow(((hex >> 8) & 255) / 255, 2.2);
  out[2] = Math.pow((hex & 255) / 255, 2.2);
  return out;
}

/** Pack a list of neon sources into a flat `Float32Array` with stride {@link NEON_SOURCE_STRIDE}. */
export function packNeonSources(sources: readonly NeonSourceInput[]): Float32Array {
  const out = new Float32Array(sources.length * NEON_SOURCE_STRIDE);
  const rgb: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    hexToNeonLinear(s.color, rgb);
    const o = i * NEON_SOURCE_STRIDE;
    out[o] = s.x;
    out[o + 1] = s.z;
    out[o + 2] = s.height;
    out[o + 3] = s.length;
    out[o + 4] = rgb[0];
    out[o + 5] = rgb[1];
    out[o + 6] = rgb[2];
  }
  return out;
}

/**
 * Mirror projection of a source at `(x, h, z)` onto the `y = 0` road plane seen from camera `(ex, ey, ez)`.
 * Exact 1:1 with original `neonReflect.ts:97-106`.
 */
export function glintOf(
  x: number,
  z: number,
  h: number,
  ex: number,
  ey: number,
  ez: number,
  out: NeonGlint = { x: 0, z: 0, heading: 0, length: 0 },
): NeonGlint {
  const t = ey / (ey + h);
  out.x = ex + (x - ex) * t;
  out.z = ez + (z - ez) * t;
  const dx = ex - out.x;
  const dz = ez - out.z;
  out.heading = dx * dx + dz * dz > 1e-6 ? Math.atan2(dx, dz) : 0;
  out.length = Math.min(8, 2.4 + h * 0.4);
  return out;
}

/**
 * Grid-city road mask (exact 1:1 with original `neonReflect.ts:108-118`, `ROAD_WIDTH = 16`, `BLOCK_SIZE = 64`, `HALF_EXTENT = 512`).
 */
export function onGridRoad(x: number, z: number, roadWidth = 16, blockSize = 64, halfExtent = 512): boolean {
  const half = roadWidth / 2;
  const lx = (((x + halfExtent) % blockSize) + blockSize) % blockSize;
  const lz = (((z + halfExtent) % blockSize) + blockSize) % blockSize;
  return lx < half || lx > blockSize - half || lz < half || lz > blockSize - half;
}

/**
 * Single-draw-call wet-road neon reflection streak renderer (`GLOW.beam` shader, `AdditiveBlending`, `y = 0.05`).
 * Zero per-frame heap allocations; prewarmable (`count = 1` during prewarm).
 */
export class NeonReflectRenderer {
  readonly mesh: THREE.InstancedMesh;
  readonly maxStreaks: number;
  private readonly colorAttr: THREE.InstancedBufferAttribute;
  private readonly colors: Float32Array;
  private readonly glint: NeonGlint = { x: 0, z: 0, heading: 0, length: 0 };
  private readonly mat4 = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scl = new THREE.Vector3();
  private readonly rotX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  private readonly rotY = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(maxStreaks = 512) {
    this.maxStreaks = Math.max(16, maxStreaks);
    const geo = new THREE.PlaneGeometry(1, 1);
    this.colors = new Float32Array(this.maxStreaks * 3);
    this.colorAttr = new THREE.InstancedBufferAttribute(this.colors, 3);
    this.colorAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aStreakColor', this.colorAttr);

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    mat.lights = false;
    mat.fog = false;
    mat.name = 'NeonReflectStreaks';

    // Exact 1:1 `GLOW.beam` falloff (`glowSprites.ts:183`)
    const aCol = attribute('aStreakColor', 'vec3');
    mat.colorNode = Fn(() => {
      const u = uv();
      const px = u.x.mul(2.0).sub(1.0);
      const falloffY = float(1.0).sub(u.y);
      const a = falloffY.mul(falloffY).mul(float(1.0).sub(smoothstep(0.2, 1.0, abs(px))));
      return vec4(aCol.mul(a), 1.0);
    })();

    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxStreaks);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
  }

  /**
   * Project packed neon sources (`packNeonSources`) onto the road plane for this frame.
   * Matches original `look.ts:214-230` (`k = night * (0.13 + 0.25 * wetness) * lookNeonReflect`).
   */
  update(
    sources: Float32Array,
    cameraPos: THREE.Vector3,
    night: number,
    wetness: number,
    lookNeonReflect = 1,
    opts?: {
      /** Road predicate (defaults to {@link onGridRoad}). Pass `() => true` for showcase/custom roads. */
      isOnRoad?: (x: number, z: number) => boolean;
      /** Max horizontal distance from camera to cull distant sources (default 140 m). */
      maxDist?: number;
      /** Ground elevation y (default 0.05). */
      y?: number;
    },
  ): number {
    if (night < 0.05 || lookNeonReflect <= 0.001 || sources.length === 0) {
      this.mesh.count = 0;
      return 0;
    }
    const k = night * (0.13 + 0.25 * wetness) * lookNeonReflect;
    const roadFn = opts?.isOnRoad ?? onGridRoad;
    const maxDistSq = (opts?.maxDist ?? 140) ** 2;
    const y = opts?.y ?? 0.05;
    const ex = cameraPos.x;
    const ey = Math.max(0.5, cameraPos.y);
    const ez = cameraPos.z;

    let count = 0;
    for (let i = 0; i < sources.length && count < this.maxStreaks; i += NEON_SOURCE_STRIDE) {
      const sx = sources[i];
      const sz = sources[i + 1];
      const dx = sx - ex;
      const dz = sz - ez;
      if (dx * dx + dz * dz > maxDistSq) continue;

      const h = sources[i + 2];
      const len = sources[i + 3];
      const g = glintOf(sx, sz, h, ex, ey, ez, this.glint);
      const w = Math.min(2.4, Math.max(1, len * 0.3));
      const s = g.length;
      const mx = g.x + Math.sin(g.heading) * s * 0.5;
      const mz = g.z + Math.cos(g.heading) * s * 0.5;
      if (!roadFn(mx, mz)) continue;

      this.pos.set(mx, y, mz);
      this.rotY.setFromAxisAngle(this.up, g.heading);
      this.quat.copy(this.rotY).multiply(this.rotX);
      this.scl.set(w, s, 1);
      this.mat4.compose(this.pos, this.quat, this.scl);
      this.mesh.setMatrixAt(count, this.mat4);

      const cOff = count * 3;
      this.colors[cOff] = sources[i + 4] * k;
      this.colors[cOff + 1] = sources[i + 5] * k;
      this.colors[cOff + 2] = sources[i + 6] * k;
      count++;
    }

    this.mesh.count = count;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.colorAttr.needsUpdate = true;
    }
    return count;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
