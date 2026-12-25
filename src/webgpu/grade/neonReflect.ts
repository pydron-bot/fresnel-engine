/**
 * `neonReflect.ts` — Mirror-projected wet-road neon reflections.
 *
 * Computes where each elevated neon source (shopfront tube, roof edge, roof sign, traffic signal)
 * reflects on the horizontal road plane relative to the camera eye `(ex, ey, ez)`, masks to road
 * corridors, and renders soft, view-dependent highlights in one additive instanced draw.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, Fn, positionView, positionWorld, smoothstep, texture, uniform, uv, vec4 } from 'three/tsl';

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

/** One filtered channel of road roughness, stable in world space across views and devices. */
function asphaltGrain(): THREE.DataTexture {
  const size = 128;
  const pixels = new Uint8Array(size * size);
  let seed = 0x7c08eb1;
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  const map = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/**
 * Single-draw-call wet-road neon reflection streak renderer (`AdditiveBlending`, `y = 0.05`).
 * Zero per-frame heap allocations; prewarmable (`count = 1` during prewarm).
 */
export class NeonReflectRenderer {
  readonly mesh: THREE.InstancedMesh;
  readonly maxStreaks: number;
  private readonly colorAttr: THREE.InstancedBufferAttribute;
  private readonly grain = asphaltGrain();
  /** `opts.near`: 1 / `within`, and `keep`. As they start here, nearness changes nothing. */
  private readonly nearRate = uniform(1e6);
  private readonly nearKeep = uniform(1);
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
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
    });
    mat.lights = false;
    mat.fog = false;
    mat.name = 'NeonReflectStreaks';

    // A continuous elliptical footprint vanishes with zero slope on all four edges.
    const aCol = attribute('aStreakColor', 'vec3');
    mat.colorNode = Fn(() => {
      const q = uv().mul(2).sub(1);
      const lobe = float(1).sub(q.dot(q)).max(0);
      // Break up the reflection in road coordinates so the texture stays still as the car turns.
      const grain = texture(this.grain, positionWorld.xz.mul(1 / 12)).r;
      // 1 from `near.within` metres on: close by, a grain is a blotch many pixels wide, so only its mean (0.5) is left.
      const far = smoothstep(0, 1, positionView.z.negate().mul(this.nearRate));
      const rough = grain.sub(0.5).mul(far).add(0.5).mul(0.54).add(0.25);
      const light = lobe.mul(lobe).mul(lobe).mul(rough).mul(far.oneMinus().mul(this.nearKeep.oneMinus()).oneMinus());
      return vec4(aCol.mul(light), 1.0);
    })();

    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxStreaks);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
  }

  /**
   * Project packed neon sources (`packNeonSources`) onto the road plane for this frame.
   * Keep dry asphalt nearly matte. Wet roads reflect most strongly at grazing angles.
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
      /** Is the sign at (x, z) lit? Every one, unless told otherwise (a power cut: `hasPower`). */
      isLit?: (x: number, z: number) => boolean;
      /** How wet it is at a spot on the plane that has its own shine (a harbour under the signs), 0..1; more than `wetness` or not at all. */
      wetAt?: (x: number, z: number) => number;
      /** Max horizontal distance from camera to cull distant sources (default 140 m). */
      maxDist?: number;
      /** Ground elevation y (default 0.05). */
      y?: number;
      /**
       * Close to the camera several streaks lie over one another across much of the picture, and the grain in them grows
       * into blotches: from `within` metres inwards the grain eases to a smooth sheen and the light to `keep` (0..1) of
       * itself. Left out, a streak looks the same however near it is. Uniforms: changing it compiles nothing.
       */
      near?: { within: number; keep: number };
    },
  ): number {
    if (night < 0.05 || lookNeonReflect <= 0.001 || sources.length === 0) {
      this.mesh.count = 0;
      return 0;
    }
    this.nearRate.value = opts?.near ? 1 / Math.max(1e-6, opts.near.within) : 1e6;
    this.nearKeep.value = opts?.near?.keep ?? 1;
    const rain = THREE.MathUtils.clamp(wetness, 0, 1);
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
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq >= maxDistSq || opts?.isLit?.(sx, sz) === false) continue;

      const h = sources[i + 2];
      const len = sources[i + 3];
      const g = glintOf(sx, sz, h, ex, ey, ez, this.glint);
      if (!roadFn(g.x, g.z)) continue;
      const wet = opts?.wetAt ? Math.max(rain, opts.wetAt(g.x, g.z)) : rain, k = night * (0.009 + 0.19 * wet * wet) * lookNeonReflect;
      // The line to the virtual source below the road gives sin² of the incidence angle.
      const grazing = distanceSq / (distanceSq + (ey + h) ** 2);
      const w = Math.min(2.8, Math.max(1.2, len * 0.35));
      const s = g.length * (0.35 + grazing * (0.65 + wet * 0.45));
      const falloff = 1 - THREE.MathUtils.smoothstep(distanceSq / maxDistSq, 0.48, 1);
      const gain = k * (0.08 + 0.92 * grazing * grazing) * falloff;

      this.pos.set(g.x, y, g.z);
      this.rotY.setFromAxisAngle(this.up, g.heading);
      this.quat.copy(this.rotY).multiply(this.rotX);
      this.scl.set(w, s, 1);
      this.mat4.compose(this.pos, this.quat, this.scl);
      this.mesh.setMatrixAt(count, this.mat4);

      const cOff = count * 3;
      const r = sources[i + 4], green = sources[i + 5], b = sources[i + 6];
      const bounce = 0.36 * (0.213 * r + 0.715 * green + 0.072 * b);
      this.colors[cOff] = (r * 0.64 + bounce) * gain;
      this.colors[cOff + 1] = (green * 0.64 + bounce) * gain;
      this.colors[cOff + 2] = (b * 0.64 + bounce) * gain;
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
    this.grain.dispose();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
