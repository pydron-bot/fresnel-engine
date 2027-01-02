/**
 * Job 389 — Opt-in `?next=1` engine showcase inside TETHER (`OFF` by default).
 *
 * Strictly client-side visual layer (never writes to `World`, `match`, `room`, or `netClient`):
 *   1. Color-faithful edge & under-ledge arena wear layered over the baked kit surfaces
 *      (zero wash/soot/rust over flat faces — yellow stays yellow; hue & lightness within 10%).
 *   2. Pooled hit-spark and shield-impact effects via `src/experimental/effects`
 *      (single procedural-shape shader; GPU compute on WebGPU High, CPU fallback on WebGL 2 / Phone).
 *   3. Match-end film camera via `src/experimental/filmCamera`
 *      (`crane` / `drone` / `shoulder` rigs aimed at chest with full-body headroom,
 *      wall-occlusion check against `world.map.boxes`, HUD/weapon/names hidden, subtle letterbox).
 */
import * as THREE from 'three/webgpu';
import { clamp, materialColor, materialRoughness, normalWorldGeometry, smoothstep, texture, vec3 } from 'three/tsl';
import { addClusteredLighting, type ClusteredLightManager } from '../../../../src/webgpu/lighting/clusteredLights.ts';
import { specularAaRoughness } from '../../../../src/webgpu/materials/surfaceFx.ts';
import {
  createEffectRuntime,
  EFFECT_FORMAT,
  EFFECT_FORMAT_VERSION,
  validateEffectFile,
  type EffectFile,
  type EffectRuntimeHandle,
  type EffectTier,
} from '../../../../src/experimental/effects';
import {
  adaptExposure,
  sampleCameraRig,
  updateRackFocus,
  type CameraRigId,
} from '../../../../src/experimental/filmCamera';
import type { Kit } from '../kit/dress.ts';
import type { MapBox } from '../sim/map.ts';
import type { SceneMood } from './orbit.ts';
import type { Player, World } from '../sim/world.ts';

/** True only when `?next=1` is present in the URL query string. */
export function isTetherNextEnabled(search?: string): boolean {
  if (search === undefined) {
    if (typeof location === 'undefined') return false;
    search = location.search;
  }
  return new URLSearchParams(search).get('next') === '1';
}

// ---------------------------------------------------------------------------
// 1. Color-faithful edge & under-ledge arena materials (zero face wash)
// ---------------------------------------------------------------------------

export interface ArenaSurfaceTone {
  underLedgeDarken: number;
  cavityDarken: number;
  topWetMul: number;
  topDustMul: number;
}

export function buildArenaSurfaceTone(mood: SceneMood, isNight: boolean): ArenaSurfaceTone {
  return {
    underLedgeDarken: 0.08,
    cavityDarken: 0.06,
    topWetMul: mood === 'storm' ? 0.62 : isNight ? 0.88 : 0.96,
    topDustMul: mood === 'dust' ? 1.12 : 1.0,
  };
}

/**
 * Caches color-faithful arena materials for both the dressed GLB map (`overrideForKit`)
 * and the stand-in box fallback (`fallbackMaterial`).
 *
 * Every flat face keeps its exact baked kit albedo × vertex-color tint (0% hue shift,
 * well under 10% lightness delta). Wear only touches undersides (`normal.y < -0.45`)
 * and deep ORM seams, while mood wetness/dust adjusts top-face roughness only.
 */
export class TetherArenaMaterials {
  private readonly cache = new Map<string, THREE.MeshStandardNodeMaterial>();
  private mood: SceneMood;
  private isNight: boolean;
  private tone: ArenaSurfaceTone;

  constructor(mood: SceneMood, isNight: boolean) {
    this.mood = mood;
    this.isNight = isNight;
    this.tone = buildArenaSurfaceTone(mood, isNight);
  }

  /** Refresh surface roughness mood when switching maps or lighting mood. */
  setEnvironment(mood: SceneMood, isNight: boolean): void {
    this.mood = mood;
    this.isNight = isNight;
    this.tone = buildArenaSurfaceTone(mood, isNight);
    for (const m of this.cache.values()) m.needsUpdate = true;
  }

  get activeMood(): SceneMood {
    return this.mood;
  }

  get cachedCount(): number {
    return this.cache.size;
  }

  /** Override callback passed into `dressMap(..., { overrideMaterial })` when `?next=1`. */
  overrideForKit(
    kit: Kit,
    surface: string,
    clustered: ClusteredLightManager | null | undefined,
    phone: boolean,
  ): THREE.Material | null {
    const s = kit.surfaces[surface];
    if (!s) return null;
    const key = `kit:${surface}:${phone ? 1 : 0}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const m = new THREE.MeshStandardNodeMaterial({
      name: `tether-next-${surface}`,
      vertexColors: true,
      map: s.albedo,
      normalMap: s.normal,
      aoMap: s.orm,
      aoMapIntensity: 0.80,
      roughnessMap: s.orm,
      metalnessMap: s.orm,
      roughness: 0.89,
      metalness: 0.62,
      color: 0xffffff,
    });

    const nY = normalWorldGeometry.y;
    // Darken strictly under overhangs/ledges and inside deep ORM seams; flat vertical & top faces stay 1.0× exact.
    const underLedge = smoothstep(-0.35, -0.85, nY).mul(this.tone.underLedgeDarken);
    const ormAo = texture(s.orm).r;
    const cavity = smoothstep(0.60, 0.22, ormAo).mul(this.tone.cavityDarken);
    const edgeShade = clamp(underLedge.add(cavity), 0.0, 0.14);
    // Match `src/kit/dress.ts:160` cool balance on unshadowed phone concrete so bare slabs do not shift pink.
    const baseRgb = phone && surface === 'concrete' ? materialColor.rgb.mul(vec3(0.76, 0.89, 1.0)) : materialColor.rgb;
    m.colorNode = baseRgb.mul(edgeShade.oneMinus());

    // Mood wetness/dust adjusts specular roughness on upward-facing surfaces only — albedo stays untouched.
    const topMask = smoothstep(0.55, 0.90, nY);
    const topRoughScale = this.mood === 'storm' ? this.tone.topWetMul : this.tone.topDustMul;
    const roughAdj = materialRoughness.mul(topMask.mul(topRoughScale - 1.0).add(1.0));
    m.roughnessNode = specularAaRoughness(roughAdj.clamp(0.18, 0.98), normalWorldGeometry);

    if (clustered) addClusteredLighting(m, clustered);
    this.cache.set(key, m);
    return m;
  }

  /** Stand-in material when `?kit=0` or GLB kit is unavailable (preserves base color exactly). */
  fallbackMaterial(
    key: string,
    _recipeId: string,
    colorHex: number | null,
    clustered: ClusteredLightManager | null | undefined,
    phone: boolean,
  ): THREE.MeshStandardNodeMaterial {
    const cacheKey = `fb:${key}:${phone ? 1 : 0}`;
    const existing = this.cache.get(cacheKey);
    if (existing) return existing;
    const m = new THREE.MeshStandardNodeMaterial({
      name: `tether-next-fb-${key}`,
      color: colorHex ?? 0x808488,
      roughness: key === 'conc' ? 0.92 : 0.68,
      metalness: key === 'conc' ? 0.05 : 0.50,
    });
    const underLedge = smoothstep(-0.35, -0.85, normalWorldGeometry.y).mul(this.tone.underLedgeDarken);
    m.colorNode = materialColor.rgb.mul(underLedge.oneMinus());
    m.roughnessNode = specularAaRoughness(materialRoughness, normalWorldGeometry);
    if (clustered) addClusteredLighting(m, clustered);
    this.cache.set(cacheKey, m);
    return m;
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    this.cache.clear();
  }
}

// ---------------------------------------------------------------------------
// 2. Pooled combat effects via `src/experimental/effects` (client-only)
// ---------------------------------------------------------------------------

export function buildTetherHitSparksEffect(): EffectFile {
  return {
    format: EFFECT_FORMAT,
    version: EFFECT_FORMAT_VERSION,
    id: 'tether_hit_sparks',
    name: 'TETHER Hit Sparks',
    description: 'Directional armor/headshot sparks bouncing across arena steel.',
    seed: 36301,
    tierScale: { phone: 0.4, low: 0.65, medium: 0.85, high: 1.0, ultra: 1.25 },
    emitters: [
      {
        id: 'hit_sparks',
        name: 'Armor spark burst',
        enabled: true,
        offset: [0, 0, 0],
        maxParticles: 64,
        rate: 0,
        bursts: [{ time: 0.0, count: [42, 60] }],
        duration: 0.55,
        loop: false,
        prewarm: 0.0,
        shape: { kind: 'sphere', radius: 0.14, shell: false },
        life: [0.22, 0.48],
        direction: [0, 0.65, 0],
        speed: [3.4, 7.6],
        spread: 1.5,
        size: { keys: [{ t: 0, v: 0.048 }, { t: 0.5, v: 0.032 }, { t: 1, v: 0.008 }], range: [0.7, 1.35] },
        color: {
          stops: [
            { t: 0.0, rgb: [4.6, 3.8, 2.4] },
            { t: 0.35, rgb: [3.4, 1.6, 0.32] },
            { t: 0.8, rgb: [1.8, 0.35, 0.05] },
            { t: 1.0, rgb: [0.35, 0.05, 0.01] },
          ],
        },
        opacity: { keys: [{ t: 0, v: 1.0 }, { t: 0.65, v: 0.8 }, { t: 1, v: 0.0 }] },
        look: {
          kind: 'shape',
          shape: 'spark',
          orientation: 'velocity',
          shading: 'glow',
          blend: 'additive',
          velocityStretch: 4.2,
        },
        behaviors: [
          { kind: 'gravity', accel: [0, -11.5, 0] },
          { kind: 'drag', amount: 1.1 },
        ],
      },
    ],
  };
}

export function buildTetherShieldBurstEffect(): EffectFile {
  return {
    format: EFFECT_FORMAT,
    version: EFFECT_FORMAT_VERSION,
    id: 'tether_shield_burst',
    name: 'TETHER Shield Burst',
    description: 'Electric cyan ripple and glow sparks when an energy shield absorbs or shatters.',
    seed: 36302,
    tierScale: { phone: 0.45, low: 0.65, medium: 0.85, high: 1.0, ultra: 1.25 },
    emitters: [
      {
        id: 'shield_ring',
        name: 'Energy shockwave ring',
        enabled: true,
        offset: [0, 0, 0],
        maxParticles: 6,
        rate: 0,
        bursts: [{ time: 0.0, count: [2, 3] }],
        duration: 0.42,
        loop: false,
        prewarm: 0.0,
        shape: { kind: 'point' },
        life: [0.24, 0.38],
        direction: [0, 1, 0],
        speed: [0.05, 0.15],
        spread: 0.25,
        size: { keys: [{ t: 0, v: 0.35 }, { t: 0.5, v: 1.15 }, { t: 1, v: 1.55 }] },
        color: {
          stops: [
            { t: 0.0, rgb: [1.4, 3.6, 4.8] },
            { t: 0.5, rgb: [0.45, 2.2, 4.2] },
            { t: 1.0, rgb: [0.08, 0.65, 1.8] },
          ],
        },
        opacity: { keys: [{ t: 0, v: 0.95 }, { t: 0.6, v: 0.45 }, { t: 1, v: 0.0 }] },
        look: { kind: 'shape', shape: 'ring', orientation: 'camera', shading: 'glow', blend: 'additive' },
        behaviors: [],
      },
      {
        id: 'shield_motes',
        name: 'Electric shield shards',
        enabled: true,
        offset: [0, 0, 0],
        maxParticles: 24,
        rate: 0,
        bursts: [{ time: 0.0, count: [14, 22] }],
        duration: 0.45,
        loop: false,
        prewarm: 0.0,
        shape: { kind: 'sphere', radius: 0.55, shell: true },
        life: [0.22, 0.42],
        direction: [0, 0.25, 0],
        speed: [1.2, 2.8],
        radialSpeed: [1.0, 2.2],
        spread: 3.14,
        size: { keys: [{ t: 0, v: 0.09 }, { t: 0.5, v: 0.12 }, { t: 1, v: 0.02 }] },
        color: {
          stops: [
            { t: 0.0, rgb: [2.2, 4.0, 5.2] },
            { t: 0.6, rgb: [0.5, 2.0, 4.0] },
            { t: 1.0, rgb: [0.1, 0.4, 1.2] },
          ],
        },
        opacity: { keys: [{ t: 0, v: 1.0 }, { t: 0.7, v: 0.6 }, { t: 1, v: 0.0 }] },
        look: { kind: 'shape', shape: 'glow', orientation: 'camera', shading: 'glow', blend: 'additive' },
        behaviors: [
          { kind: 'drag', amount: 2.2 },
          { kind: 'swirl', strength: 4.5, axis: [0, 1, 0], radius: 1.6 },
        ],
      },
    ],
  };
}

interface EffectSlot {
  handle: EffectRuntimeHandle;
  remaining: number;
}

export class TetherNextEffects {
  readonly group = new THREE.Group();
  readonly mode: 'gpu' | 'cpu';
  private readonly hits: EffectSlot[] = [];
  private readonly shields: EffectSlot[] = [];
  private hitCursor = 0;
  private shieldCursor = 0;
  hitTriggers = 0;
  shieldTriggers = 0;

  constructor(scene: THREE.Scene, isWebGpu: boolean, tier: EffectTier) {
    this.group.name = 'tether-next-effects';
    // Tiny one-shot hit/shield pools (<= 64 particles): run on CPU on every tier so bursts play once cleanly.
    this.mode = 'cpu';
    void isWebGpu;

    const hitFile = buildTetherHitSparksEffect();
    const shieldFile = buildTetherShieldBurstEffect();
    const vHit = validateEffectFile(hitFile);
    const vShield = validateEffectFile(shieldFile);
    if (!vHit.ok || !vShield.ok) {
      throw new Error(`Invalid TETHER effect preset: ${[...vHit.errors, ...vShield.errors].join('; ')}`);
    }

    const poolCount = tier === 'phone' ? 1 : 2;
    for (let i = 0; i < poolCount; i++) {
      const h = createEffectRuntime(hitFile, { mode: this.mode, isWebGpu, tier });
      h.group.visible = false;
      this.group.add(h.group);
      this.hits.push({ handle: h, remaining: 0 });

      const s = createEffectRuntime(shieldFile, { mode: this.mode, isWebGpu, tier });
      s.group.visible = false;
      this.group.add(s.group);
      this.shields.push({ handle: s, remaining: 0 });
    }
    scene.add(this.group);
  }

  get prewarmObjects(): THREE.Object3D[] {
    return [...this.hits.map((s) => s.handle.group), ...this.shields.map((s) => s.handle.group)];
  }

  triggerHit(pos: THREE.Vector3, duration = 0.52): void {
    if (!this.hits.length) return;
    const slot = this.hits[this.hitCursor];
    this.hitCursor = (this.hitCursor + 1) % this.hits.length;
    slot.handle.setOrigin(pos.x, pos.y, pos.z);
    slot.handle.restart();
    slot.handle.group.visible = true;
    slot.remaining = duration;
    this.hitTriggers++;
  }

  triggerShield(pos: THREE.Vector3, duration = 0.44): void {
    if (!this.shields.length) return;
    const slot = this.shields[this.shieldCursor];
    this.shieldCursor = (this.shieldCursor + 1) % this.shields.length;
    slot.handle.setOrigin(pos.x, pos.y, pos.z);
    slot.handle.restart();
    slot.handle.group.visible = true;
    slot.remaining = duration;
    this.shieldTriggers++;
  }

  /** Compile compute pipelines while loading so the first hit mid-match never stalls. */
  warmCompute(renderer: THREE.WebGPURenderer): void {
    for (const slot of [...this.hits, ...this.shields]) {
      slot.handle.setOrigin(0, -500, 0);
      slot.handle.restart();
      slot.handle.group.visible = true;
      try {
        slot.handle.update(renderer, 0);
      } catch {
        /* ignore on unsupported headless fallback */
      }
      slot.handle.group.visible = false;
      slot.remaining = 0;
    }
  }

  update(renderer: THREE.WebGPURenderer, dt: number): void {
    for (const slot of this.hits) {
      if (slot.remaining <= 0) continue;
      slot.handle.update(renderer, dt);
      slot.remaining = Math.max(0, slot.remaining - dt);
      if (slot.remaining <= 0) slot.handle.group.visible = false;
    }
    for (const slot of this.shields) {
      if (slot.remaining <= 0) continue;
      slot.handle.update(renderer, dt);
      slot.remaining = Math.max(0, slot.remaining - dt);
      if (slot.remaining <= 0) slot.handle.group.visible = false;
    }
  }

  clear(): void {
    for (const slot of this.hits) {
      slot.remaining = 0;
      slot.handle.group.visible = false;
    }
    for (const slot of this.shields) {
      slot.remaining = 0;
      slot.handle.group.visible = false;
    }
  }

  dispose(): void {
    for (const slot of this.hits) slot.handle.dispose();
    for (const slot of this.shields) slot.handle.dispose();
    this.hits.length = 0;
    this.shields.length = 0;
    this.group.removeFromParent();
  }
}

// ---------------------------------------------------------------------------
// 3. Match-end film camera via `src/experimental/filmCamera`
// ---------------------------------------------------------------------------

const END_RIG_ORDER: readonly CameraRigId[] = ['crane', 'drone', 'shoulder'];
const HERO_CHEST_HEIGHT = 1.12;
const HERO_FULL_HEIGHT = 2.15;
const HERO_SPAN_HEIGHT = 2.85; // full 2.15 m body + headroom + foot clearance inside the 8vh letterbox bars.
const CAM_WALL_PAD = 0.48;

/** First hit fraction `t in [0, 1]` along segment `a -> b` against solid `MapBox` bounds (pulled back by `pad`), or `1`. */
export function clipSegmentToBoxes(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  boxes: readonly MapBox[],
  pad = CAM_WALL_PAD,
): number {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const segLen = Math.hypot(dx, dy, dz);
  if (segLen < 1e-6) return 1;
  let best = 1;
  for (const box of boxes) {
    if (box.kind === 'slag') continue;
    const minX = box.min.x, maxX = box.max.x;
    const minY = box.min.y, maxY = box.max.y;
    const minZ = box.min.z, maxZ = box.max.z;
    // Never skip a box the hero stands close to: only clamp to 0 if origin itself is strictly inside solid geometry.
    if (ax > minX && ax < maxX && ay > minY && ay < maxY && az > minZ && az < maxZ) return 0;
    let t0 = 0, t1 = best;
    const axis = (o: number, d: number, lo: number, hi: number): boolean => {
      if (Math.abs(d) < 1e-6) return o >= lo && o <= hi;
      const inv = 1 / d;
      let s0 = (lo - o) * inv;
      let s1 = (hi - o) * inv;
      if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp; }
      if (s0 > t0) t0 = s0;
      if (s1 < t1) t1 = s1;
      return t0 <= t1;
    };
    if (axis(ax, dx, minX, maxX) && axis(ay, dy, minY, maxY) && axis(az, dz, minZ, maxZ) && t0 < best) {
      best = Math.max(0, t0 - pad / segLen);
    }
  }
  return best;
}

/** Clip segment `a -> b` against both solid boxes and optional world ray / hill height queries. */
export function clipSegmentToWorld(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  boxes: readonly MapBox[],
  col?: {
    ray?: (o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, max: number) => { t: number } | null;
    groundBelow?: (p: { x: number; y: number; z: number }, max: number) => number | null;
  },
  pad = CAM_WALL_PAD,
): number {
  let best = clipSegmentToBoxes(ax, ay, az, bx, by, bz, boxes, pad);
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const segLen = Math.hypot(dx, dy, dz);
  if (segLen < 1e-6) return best;
  if (col?.ray) {
    const hit = col.ray({ x: ax, y: ay, z: az }, { x: dx / segLen, y: dy / segLen, z: dz / segLen }, segLen * best);
    if (hit && hit.t >= 0) best = Math.min(best, Math.max(0, (hit.t - pad) / segLen));
  }
  if (col?.groundBelow) {
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const f = (i / steps) * best;
      const sx = ax + dx * f, sy = ay + dy * f, sz = az + dz * f;
      const gy = col.groundBelow({ x: sx, y: sy + 20, z: sz }, 40);
      if (gy !== null && sy < gy + 0.35) {
        best = Math.max(0, ((i - 1) / steps) * best);
        break;
      }
    }
  }
  return best;
}

function pointInsideBoxes(x: number, y: number, z: number, boxes: readonly MapBox[], pad = 0.28): boolean {
  for (const b of boxes) {
    if (b.kind === 'slag') continue;
    if (
      x > b.min.x - pad && x < b.max.x + pad &&
      y > b.min.y - pad * 0.5 && y < b.max.y + pad * 0.5 &&
      z > b.min.z - pad && z < b.max.z + pad
    ) return true;
  }
  return false;
}

const ORBIT_TRIES_RAD = [0, 0.55, -0.55, 1.15, -1.15, 1.85, -1.85, 2.5, -2.5, Math.PI];

export class TetherEndFilmCamera {
  private elapsed = 0;
  private focusDist = 14;
  private exposureGain = 1.0;
  private active = false;
  private bars: [HTMLDivElement, HTMLDivElement] | null = null;
  lastRig: CameraRigId = 'crane';
  lastExposureGain = 1.0;

  private ensureBars(): void {
    if (this.bars || typeof document === 'undefined') return;
    const mk = (edge: 'top' | 'bottom') => {
      const el = document.createElement('div');
      el.id = `tether-next-letterbox-${edge}`;
      el.style.cssText =
        `position:fixed;left:0;right:0;${edge}:0;height:8vh;background:#000;` +
        'pointer-events:none;z-index:1;transition:opacity 0.5s ease;opacity:0;display:none;';
      document.body.appendChild(el);
      return el;
    };
    this.bars = [mk('top'), mk('bottom')];
  }

  private setFilmPresentation(show: boolean): void {
    if (typeof document !== 'undefined') {
      document.body.classList.toggle('tether-film-cam', show);
    }
    if (!show && !this.bars) return;
    this.ensureBars();
    if (!this.bars) return;
    if (show) {
      this.bars[0].style.display = 'block';
      this.bars[1].style.display = 'block';
      this.bars[0].style.opacity = '1';
      this.bars[1].style.opacity = '1';
    } else {
      this.bars[0].style.opacity = '0';
      this.bars[1].style.opacity = '0';
      this.bars[0].style.display = 'none';
      this.bars[1].style.display = 'none';
    }
  }

  /** Immediately clear film bars, CSS class, and exposure (menu, rematch, disconnect). */
  clear(baseExposure?: number, setExposure?: (v: number) => void): void {
    this.active = false;
    this.elapsed = 0;
    this.exposureGain = 1.0;
    this.lastExposureGain = 1.0;
    if (baseExposure !== undefined && setExposure) setExposure(baseExposure);
    this.setFilmPresentation(false);
  }

  private pickHero(world: World): { feetY: number; chest: [number, number, number] } {
    const winTeam = world.winner === 0 || world.winner === 1 ? world.winner : -1;
    let bestLiving: Player | null = null;
    let bestAny: Player | null = null;
    for (const p of world.players) {
      if (winTeam >= 0 && p.team !== winTeam) continue;
      if (!bestAny || p.kills > bestAny.kills) bestAny = p;
      if (p.alive && (!bestLiving || p.kills > bestLiving.kills)) bestLiving = p;
    }
    const chosen = bestLiving ?? bestAny;
    if (chosen) return { feetY: chosen.pos.y, chest: [chosen.pos.x, chosen.pos.y + HERO_CHEST_HEIGHT, chosen.pos.z] };
    if (world.relay) return { feetY: world.relay.y, chest: [world.relay.x, world.relay.y + 1.2, world.relay.z] };
    return { feetY: 0, chest: [0, 1.4, 0] };
  }

  /** Apply cinematic rig aimed at chest with full-body headroom, wall avoidance, and hidden HUD. */
  apply(
    cam: THREE.PerspectiveCamera,
    world: World,
    dt: number,
    baseExposure: number,
    setExposure: (v: number) => void,
  ): { fovDeg: number; rig: CameraRigId; exposureGain: number } | null {
    if (!world.over) {
      if (this.active) {
        this.active = false;
        this.elapsed = 0;
        this.exposureGain = 1.0;
        this.lastExposureGain = 1.0;
        setExposure(baseExposure);
        this.setFilmPresentation(false);
      }
      return null;
    }

    if (!this.active) {
      this.active = true;
      this.elapsed = 0;
      this.exposureGain = 1.0;
      this.setFilmPresentation(true);
    }

    this.elapsed += dt;
    const { feetY, chest } = this.pickHero(world);
    const companion: [number, number, number] = world.relay
      ? [world.relay.x, world.relay.y + 1.1, world.relay.z]
      : [chest[0] + 6.5, chest[1], chest[2] - 4.0];
    const rig = END_RIG_ORDER[Math.floor(this.elapsed / 4.5) % END_RIG_ORDER.length];
    this.lastRig = rig;

    const basePose = sampleCameraRig(rig, this.elapsed, chest, companion, 'coupe', 0);
    const rack = updateRackFocus(this.focusDist, basePose.focusDist, dt);
    this.focusDist = rack.dist;
    const pose = sampleCameraRig(rig, this.elapsed, chest, companion, 'coupe', rack.breathFovDeltaDeg);

    // Enforce minimum pullback so head + feet fit cleanly between the 8vh letterbox bars with headroom.
    const fovRad = THREE.MathUtils.degToRad(Math.max(28, Math.min(68, pose.fovDeg)));
    const minDist = Math.max(5.4, (HERO_SPAN_HEIGHT / 0.72) / (2 * Math.tan(fovRad * 0.5)));
    const desiredVx = pose.position[0] - chest[0];
    const desiredVz = pose.position[2] - chest[2];
    const horizLen = Math.hypot(desiredVx, desiredVz) || 1;
    const wantDist = Math.max(minDist, Math.min(9.6, horizLen));
    const dirX = desiredVx / horizLen;
    const dirZ = desiredVz / horizLen;
    const wantY = Math.max(feetY + HERO_FULL_HEIGHT * 0.72, Math.min(feetY + 4.4, pose.position[1]));

    const boxes = world.map.boxes ?? [];
    let chosenX = chest[0] + dirX * wantDist;
    let chosenY = wantY;
    let chosenZ = chest[2] + dirZ * wantDist;
    let bestScore = -1;
    for (const ang of ORBIT_TRIES_RAD) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const rx = dirX * ca - dirZ * sa;
      const rz = dirX * sa + dirZ * ca;
      const tx = chest[0] + rx * wantDist;
      const tz = chest[2] + rz * wantDist;
      const hitT = clipSegmentToWorld(chest[0], chest[1], chest[2], tx, wantY, tz, boxes, world.col);
      const px = chest[0] + rx * wantDist * hitT;
      const py = chest[1] + (wantY - chest[1]) * hitT;
      const pz = chest[2] + rz * wantDist * hitT;
      if (pointInsideBoxes(px, py, pz, boxes)) continue;
      // Prefer full clear distance closest to the rig's original angle.
      const clearDist = hitT * wantDist;
      if (clearDist >= minDist * 0.85) {
        chosenX = px; chosenY = py; chosenZ = pz; bestScore = clearDist;
        break;
      }
      if (clearDist > bestScore) {
        bestScore = clearDist; chosenX = px; chosenY = py; chosenZ = pz;
      }
    }

    cam.position.set(chosenX, Math.max(feetY + 1.15, chosenY), chosenZ);
    cam.lookAt(chest[0], chest[1] + 0.08, chest[2]);
    cam.rotation.z += pose.rollRad;

    const targetLum = world.map.look?.night ? 0.55 : 0.95;
    this.exposureGain = adaptExposure(this.exposureGain, targetLum, dt);
    const clampedGain = Math.max(0.84, Math.min(1.22, this.exposureGain));
    this.lastExposureGain = clampedGain;
    setExposure(baseExposure * clampedGain);

    return { fovDeg: pose.fovDeg, rig, exposureGain: clampedGain };
  }

  get isActive(): boolean {
    return this.active;
  }

  dispose(): void {
    this.active = false;
    if (typeof document !== 'undefined') document.body.classList.remove('tether-film-cam');
    if (this.bars) {
      this.bars[0].remove();
      this.bars[1].remove();
      this.bars = null;
    }
  }
}
