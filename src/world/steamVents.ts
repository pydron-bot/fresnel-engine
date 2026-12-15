/**
 * Fresnel Engine — Ground Steam Vents & Manhole Steam (`src/world/steamVents.ts`):
 *
 * 1:1 port of Original Curbside's `world/steamVents.ts` and `render/steamLook.ts`:
 * - Deterministic road-lattice vent placement (`BLOCKS_PER_SIDE = 16`, `BLOCK_SIZE = 64`, `HALF_EXTENT = 512`,
 *   `ROAD_WIDTH = 16`, `ODDS = 0.25`, `clear = 12 m`, `across = c ± (2..5 m)`).
 * - Night-only emission (`night >= 0.1`, `EVERY = 0.18 s`, no cold/temperature scaling).
 * - District linear RGB tints: `arts` alternating pink `[1.0, 0.28, 0.6]` & cyan `[0.3, 0.85, 1.0]`,
 *   `downtown` cyan, all others warm `[1.0, 0.72, 0.45]`; puff RGB = `0.5 + 0.42 * tint`.
 * - Puff physics: `vy = 0.7..1.2 m/s`, wind drift `0.5 * wind`, drag `0.5 / s`, ease-out spread
 *   `size0 = 0.9..1.3 → size1 = 4.2..5.8 m`, `RAMP.smoke` alpha (`0.5 * smoothstep(0, 0.14, t) * (1 - smoothstep(0.4, 1, t))`).
 * - Rendered in **1 instanced soft-billboard draw** (`0` draws by day / when idle), prewarmed.
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition, cross, float, Fn, instancedBufferAttribute, length, normalize, positionGeometry,
  smoothstep, uv, vec3, vec4,
} from 'three/tsl';
import type { DistrictId } from './city';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const STEAM_BLOCKS_PER_SIDE = 16;
export const STEAM_BLOCK_SIZE = 64;
export const STEAM_HALF_EXTENT = 512;
export const STEAM_ROAD_WIDTH = 16;
export const STEAM_VENT_ODDS = 0.25;
export const STEAM_EVERY = 0.18;

export const STEAM_TINT_PINK: readonly [number, number, number] = [1.0, 0.28, 0.6];
export const STEAM_TINT_CYAN: readonly [number, number, number] = [0.3, 0.85, 1.0];
export const STEAM_TINT_WARM: readonly [number, number, number] = [1.0, 0.72, 0.45];

export interface SteamVent {
  x: number;
  z: number;
  district: DistrictId;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function keyedStream(seed: number, salt: number, a: number, b: number): () => number {
  let h = Math.imul(seed ^ 0x2545f491, 0x9e3779b1) ^ salt;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) ^ (a | 0);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ (b | 0);
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f);
  return mulberry32((h ^ (h >>> 15)) >>> 0);
}

/** Default Original Curbside block district mapping (`world/districts.ts` `districtOf(bx, bz)`). */
export function defaultCityDistrictOf(bx: number, bz: number): DistrictId {
  const centre = (STEAM_BLOCKS_PER_SIDE - 1) / 2;
  const dx = bx - centre;
  const dz = bz - centre;
  if (Math.hypot(dx, dz) < 3.1) return 'downtown';
  const wx = dx + Math.sin(bz * 0.9 + 1.3) * 0.9;
  const wz = dz + Math.sin(bx * 0.8 + 0.4) * 0.9;
  if (wz < 0) return wx < 0 ? 'oldtown' : 'arts';
  return wx < 0 ? 'residential' : 'industrial';
}

/** 1:1 port of Original Curbside `planSteamVents(citySeed)` (`world/steamVents.ts:20-41`). */
export function planSteamVents(
  citySeed: number,
  districtOf: (bx: number, bz: number) => DistrictId = defaultCityDistrictOf,
): SteamVent[] {
  const out: SteamVent[] = [];
  const clear = STEAM_ROAD_WIDTH / 2 + 4; // 12 m
  for (let line = 1; line < STEAM_BLOCKS_PER_SIDE; line++) {
    const c = line * STEAM_BLOCK_SIZE - STEAM_HALF_EXTENT;
    for (let b = 0; b < STEAM_BLOCKS_PER_SIDE; b++) {
      const o = b * STEAM_BLOCK_SIZE - STEAM_HALF_EXTENT;
      for (const ns of [true, false]) {
        const rand = keyedStream(citySeed, ns ? 0x57ea : 0x57eb, line, b);
        if (rand() >= STEAM_VENT_ODDS) continue;
        const along = o + clear + rand() * (STEAM_BLOCK_SIZE - 2 * clear);
        const across = c + (rand() < 0.5 ? -1 : 1) * (2 + rand() * 3);
        const x = ns ? across : along;
        const z = ns ? along : across;
        const bx = Math.floor((x + STEAM_HALF_EXTENT) / STEAM_BLOCK_SIZE);
        const bz = Math.floor((z + STEAM_HALF_EXTENT) / STEAM_BLOCK_SIZE);
        out.push({
          x,
          z,
          district: districtOf(Math.min(STEAM_BLOCKS_PER_SIDE - 1, bx), Math.min(STEAM_BLOCKS_PER_SIDE - 1, bz)),
        });
      }
    }
  }
  return out;
}

/** Exact linear RGB colour for a steam puff emitted from vent `ventIndex` (`render/steamLook.ts`). */
export function steamPuffColor(district: DistrictId, ventIndex: number): [number, number, number] {
  const tint =
    district === 'arts'
      ? (ventIndex % 2 === 1 ? STEAM_TINT_PINK : STEAM_TINT_CYAN)
      : district === 'downtown'
        ? STEAM_TINT_CYAN
        : STEAM_TINT_WARM;
  return [0.5 + 0.42 * tint[0], 0.5 + 0.42 * tint[1], 0.54 + 0.42 * tint[2]];
}

/** Exact `RAMP.smoke` alpha curve (`0.5 * smoothstep(0, 0.14, t) * (1 - smoothstep(0.4, 1, t))`). */
export function steamAlphaRamp(t: number): number {
  const s = (e0: number, e1: number, x: number) => {
    const u = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return u * u * (3 - 2 * u);
  };
  return 0.5 * s(0, 0.14, t) * (1 - s(0.4, 1, t));
}

interface SteamPuff {
  alive: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number;
  s0: number; s1: number;
  r: number; g: number; b: number;
}

/** Standalone 1-draw instanced ground steam vent renderer (`0` draws by day / when idle, prewarmed). */
export class SteamVentRenderer {
  readonly mesh: THREE.InstancedMesh;
  readonly vents: readonly SteamVent[];
  private readonly capacity: number;
  private readonly puffs: SteamPuff[];
  private readonly aPos: THREE.InstancedBufferAttribute;
  private readonly aCol: THREE.InstancedBufferAttribute;
  private cursor = 0;

  constructor(vents: readonly SteamVent[], capacity = 256) {
    this.vents = vents;
    this.capacity = Math.max(16, capacity);
    this.puffs = Array.from({ length: this.capacity }, () => ({
      alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 2.5, s0: 1, s1: 5, r: 0.9, g: 0.85, b: 0.78,
    }));

    const geo = new THREE.PlaneGeometry(1, 1);
    geo.deleteAttribute('normal');
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    this.aCol.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aCol', this.aCol);

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.name = 'phase6: steam-vents';
    mat.forceSinglePass = true;
    const posAttr = instancedBufferAttribute(this.aPos) as N;
    const colAttr = instancedBufferAttribute(this.aCol) as N;

    mat.positionNode = Fn(() => {
      const center = posAttr.xyz;
      const size = posAttr.w;
      const corner = positionGeometry.xy;
      const toCam = normalize(cameraPosition.sub(center));
      const right = normalize(cross(vec3(0, 1, 0), toCam));
      const up = cross(toCam, right);
      return center.add(right.mul(corner.x.mul(size))).add(up.mul(corner.y.mul(size)));
    })();

    mat.colorNode = Fn(() => {
      const q = uv().sub(0.5).mul(2.0);
      const r = length(q);
      const soft = float(1.0).sub(smoothstep(0.15, 1.0, r));
      const a = soft.mul(soft).mul(colAttr.w);
      return vec4(colAttr.rgb, a);
    })();

    this.mesh = new THREE.InstancedMesh(geo, mat, this.capacity);
    this.mesh.name = 'phase6: steam-vents';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Step steam emission & puff physics (call once per frame). */
  update(
    dt: number,
    viewX: number,
    viewZ: number,
    night: number,
    opts?: { windX?: number; windZ?: number; particleScale?: number; lookSteam?: number; range?: number; rand?: () => number },
  ): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    const windX = opts?.windX ?? 0.8;
    const windZ = opts?.windZ ?? 0.15;
    const pScale = opts?.particleScale ?? 1.0;
    const lookSteam = opts?.lookSteam ?? 1.0;
    const range = opts?.range ?? 95;
    const rand = opts?.rand ?? Math.random;

    // Emit wisps at night only (`night >= 0.1`)
    if (night >= 0.1 && safeDt > 0) {
      const chance = (safeDt / STEAM_EVERY) * pScale * night * lookSteam;
      const r2 = range * range;
      for (let i = 0; i < this.vents.length; i++) {
        const v = this.vents[i];
        const dx = v.x - viewX, dz = v.z - viewZ;
        if (dx * dx + dz * dz > r2) continue;
        if (rand() < chance) {
          const slot = this.puffs[this.cursor];
          this.cursor = (this.cursor + 1) % this.capacity;
          const [r, g, b] = steamPuffColor(v.district, i);
          slot.alive = true;
          slot.x = v.x + (rand() - 0.5) * 0.5;
          slot.y = 0.15;
          slot.z = v.z + (rand() - 0.5) * 0.5;
          slot.vx = windX * 0.5 + (rand() - 0.5) * 0.3;
          slot.vy = 0.7 + rand() * 0.5;
          slot.vz = windZ * 0.5 + (rand() - 0.5) * 0.3;
          slot.age = 0;
          slot.life = 2.2 + rand() * 1.2;
          slot.s0 = 0.9 + rand() * 0.4;
          slot.s1 = 4.2 + rand() * 1.6;
          slot.r = r; slot.g = g; slot.b = b;
        }
      }
    }

    const drag = 1 / (1 + 0.5 * safeDt);
    let count = 0;
    for (let i = 0; i < this.capacity; i++) {
      const p = this.puffs[i];
      if (!p.alive) continue;
      p.age += safeDt;
      if (p.age >= p.life) { p.alive = false; continue; }
      p.vx *= drag; p.vy *= drag; p.vz *= drag;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.z += p.vz * safeDt;
      const t = p.age / p.life;
      const ease = 1 - (1 - t) * (1 - t);
      const size = p.s0 + (p.s1 - p.s0) * ease;
      const alpha = steamAlphaRamp(t);
      this.aPos.setXYZW(count, p.x, p.y, p.z, size);
      this.aCol.setXYZW(count, p.r, p.g, p.b, alpha);
      count++;
    }

    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.aPos.needsUpdate = true;
      this.aCol.needsUpdate = true;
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
}
