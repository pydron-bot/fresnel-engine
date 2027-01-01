/**
 * Job 363 — Opt-in `?next=1` engine showcase inside TETHER (`OFF` by default).
 *
 * Strictly client-side visual layer (never writes to `World`, `match`, `room`, or `netClient`):
 *   1. Worn metal & layered materials on the arena via `src/experimental/materialsShelf`
 *      and `src/experimental/weathering` (preserving team vertex-color tints & contact AO).
 *   2. Pooled hit-spark and shield-impact effects via `src/experimental/effects`
 *      (single procedural-shape shader; GPU compute on WebGPU High, CPU fallback on WebGL 2 / Phone).
 *   3. Match-end film camera via `src/experimental/filmCamera`
 *      (`crane` / `drone` / `shoulder` rigs, lens breathing, asymmetric auto-exposure, subtle letterbox).
 */
import * as THREE from 'three/webgpu';
import { texture, vertexColor } from 'three/tsl';
import { addClusteredLighting, type ClusteredLightManager } from '../../../../src/webgpu/lighting/clusteredLights.ts';
import {
  createShelfMaterial,
  type MaterialLayerSettings,
  type ShelfMaterialInstance,
} from '../../../../src/experimental/materialsShelf';
import {
  createWeatheringUniforms,
  makeWeatheredMaterial,
  WEATHER_CLIMATES,
  type WeatheringProfile,
  type WeatheringUniformPack,
} from '../../../../src/experimental/weathering';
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
// 1. Worn metal & layered materials (`materialsShelf` + `weathering`)
// ---------------------------------------------------------------------------

export function buildArenaWeatherProfile(mood: SceneMood, isNight: boolean): WeatheringProfile {
  return {
    ageYears: 12,
    ageNorm: 0.42,
    climate: mood === 'dust' ? WEATHER_CLIMATES.arid : WEATHER_CLIMATES.industrial,
    rainStreaks: mood === 'storm' ? 0.36 : 0.14,
    moss: 0.0,
    rust: 0.24,
    sunFade: isNight ? 0.08 : 0.12,
    soot: 0.18,
    dust: mood === 'dust' ? 0.34 : 0.12,
    rainWash: mood === 'storm' ? 0.72 : 0.22,
    sunDir: mood === 'storm' ? [0.42, 0.72, 0.54] : [0.68, 0.52, 0.48],
  };
}

export function buildArenaShelfLayers(mood: SceneMood, isNight: boolean): Partial<MaterialLayerSettings> {
  return {
    wear: 0.20,
    dust: mood === 'dust' ? 0.28 : 0.08,
    wetness: mood === 'storm' ? 0.50 : isNight ? 0.16 : 0.08,
    frost: 0.0,
  };
}

/**
 * Caches worn-metal & layered materials for both the dressed GLB map (`overrideForKit`)
 * and the stand-in box fallback (`createFallbackPalette`), sharing one `WeatheringUniformPack`.
 */
export class TetherArenaMaterials {
  readonly weatherPack: WeatheringUniformPack;
  private readonly shelfCache = new Map<string, ShelfMaterialInstance>();
  private readonly weatheredCache = new Map<string, THREE.MeshStandardNodeMaterial>();
  private readonly ownedMaterials = new Set<THREE.Material>();
  private mood: SceneMood;
  private isNight: boolean;
  private layers: Partial<MaterialLayerSettings>;

  constructor(mood: SceneMood, isNight: boolean) {
    this.mood = mood;
    this.isNight = isNight;
    this.weatherPack = createWeatheringUniforms();
    this.weatherPack.applyProfile(buildArenaWeatherProfile(mood, isNight));
    this.layers = buildArenaShelfLayers(mood, isNight);
  }

  /** Refresh environment wear/wetness/dust when switching maps or lighting mood. */
  setEnvironment(mood: SceneMood, isNight: boolean): void {
    this.mood = mood;
    this.isNight = isNight;
    this.weatherPack.applyProfile(buildArenaWeatherProfile(mood, isNight));
    this.layers = buildArenaShelfLayers(mood, isNight);
    for (const inst of this.shelfCache.values()) inst.setLayers(this.layers);
  }

  get activeMood(): SceneMood {
    return this.mood;
  }

  get cachedCount(): number {
    return this.shelfCache.size + this.weatheredCache.size;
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
    const existingShelf = this.shelfCache.get(key);
    if (existingShelf) return existingShelf.material;
    const existingW = this.weatheredCache.get(key);
    if (existingW) return existingW;

    if (surface === 'plate' || surface === 'tank' || surface === 'grating' || surface === 'tread') {
      const recipeId =
        surface === 'tank'
          ? 'painted_chipped'
          : surface === 'grating' || surface === 'tread'
            ? 'steel'
            : 'brushed_aluminum';
      const inst = createShelfMaterial(recipeId, {
        layers: {
          ...this.layers,
          wear: surface === 'grating' || surface === 'tread' ? 0.34 : this.layers.wear,
        },
        compose: (sample) => {
          // Preserve baked kit albedo + vertex-color team tints & contact AO beneath subtle brushed wear/wetness.
          const texRgb = texture(s.albedo).rgb;
          const vtx = vertexColor().rgb;
          return {
            ...sample,
            col: texRgb.mul(0.90).add(sample.col.mul(0.10)).mul(vtx),
            rough: sample.rough.clamp(0.22, 0.88),
          };
        },
      });
      inst.material.name = `tether-next-shelf-${surface}`;
      if (clustered) addClusteredLighting(inst.material, clustered);
      this.shelfCache.set(key, inst);
      this.ownedMaterials.add(inst.material);
      return inst.material;
    }

    if (surface === 'cladding' || surface === 'corrugated') {
      const mat = makeWeatheredMaterial(this.weatherPack, {
        recipeId: surface === 'cladding' ? 'steel' : 'brushed_aluminum',
        map: s.albedo,
        useVertexColors: true,
        // Keep painted shipping containers & ribbed cladding faithful instead of turning dark bare metal.
        metalnessOverride: surface === 'corrugated' ? 0.28 : 0.45,
        roughnessOverride: surface === 'corrugated' ? 0.58 : 0.62,
        // Use lighter 1-octave world-space weathering so painted crates keep crisp ribs and stay fast on High.
        phone: true,
        groundY: 0,
        rustBandY: 0.9,
        sootOrigin: [0, 3.8, 0],
        sootRadius: 8.5,
      });
      mat.name = `tether-next-weathered-${surface}`;
      if (s.normal) mat.normalMap = s.normal;
      if (s.orm) {
        mat.aoMap = s.orm;
        mat.aoMapIntensity = 0.85;
      }
      if (clustered) addClusteredLighting(mat, clustered);
      this.weatheredCache.set(key, mat);
      this.ownedMaterials.add(mat);
      return mat;
    }

    return null;
  }

  /** Layered stand-in material when `?kit=0` or GLB kit is unavailable. */
  fallbackMaterial(
    key: string,
    recipeId: string,
    colorHex: number | null,
    clustered: ClusteredLightManager | null | undefined,
    phone: boolean,
  ): THREE.MeshStandardNodeMaterial | THREE.MeshPhysicalNodeMaterial {
    const cacheKey = `fb:${key}:${phone ? 1 : 0}`;
    const existing = this.shelfCache.get(cacheKey);
    if (existing) return existing.material;
    const inst = createShelfMaterial(recipeId, { layers: this.layers });
    if (colorHex !== null) inst.setBaseColor(colorHex);
    inst.material.name = `tether-next-fb-${key}`;
    if (clustered) addClusteredLighting(inst.material, clustered);
    this.shelfCache.set(cacheKey, inst);
    this.ownedMaterials.add(inst.material);
    return inst.material;
  }

  dispose(): void {
    for (const inst of this.shelfCache.values()) inst.dispose();
    this.shelfCache.clear();
    for (const m of this.weatheredCache.values()) m.dispose();
    this.weatheredCache.clear();
    this.ownedMaterials.clear();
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
        loop: true,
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
          { kind: 'bounce_ground', height: 0.02, restitution: 0.38, friction: 0.3 },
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
        loop: true,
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
        loop: true,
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
    this.mode = isWebGpu && tier !== 'phone' ? 'gpu' : 'cpu';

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
    slot.handle.group.visible = true;
    slot.remaining = duration;
    this.hitTriggers++;
  }

  triggerShield(pos: THREE.Vector3, duration = 0.44): void {
    if (!this.shields.length) return;
    const slot = this.shields[this.shieldCursor];
    this.shieldCursor = (this.shieldCursor + 1) % this.shields.length;
    slot.handle.setOrigin(pos.x, pos.y, pos.z);
    slot.handle.group.visible = true;
    slot.remaining = duration;
    this.shieldTriggers++;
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
        'pointer-events:none;z-index:4;transition:opacity 0.5s ease;opacity:0;';
      document.body.appendChild(el);
      return el;
    };
    this.bars = [mk('top'), mk('bottom')];
  }

  private showBars(show: boolean): void {
    if (!show && !this.bars) return;
    this.ensureBars();
    if (!this.bars) return;
    const op = show ? '1' : '0';
    this.bars[0].style.opacity = op;
    this.bars[1].style.opacity = op;
  }

  private pickHero(world: World): [number, number, number] {
    const winTeam = world.winner === 0 || world.winner === 1 ? world.winner : -1;
    let best: Player | null = null;
    for (const p of world.players) {
      if (winTeam >= 0 && p.team !== winTeam) continue;
      if (!best || (p.kills > best.kills) || (p.kills === best.kills && p.alive && !best.alive)) {
        best = p;
      }
    }
    if (best) return [best.pos.x, best.pos.y + 0.9, best.pos.z];
    if (world.relay) return [world.relay.x, world.relay.y + 1.2, world.relay.z];
    return [0, 1.4, 0];
  }

  /** Apply cinematic rig + lens breathing + asymmetric exposure adaptation during `world.over`. */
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
        this.showBars(false);
      }
      return null;
    }

    if (!this.active) {
      this.active = true;
      this.elapsed = 0;
      this.exposureGain = 1.0;
      this.showBars(true);
    }

    this.elapsed += dt;
    const hero = this.pickHero(world);
    const companion: [number, number, number] = world.relay
      ? [world.relay.x, world.relay.y + 1.0, world.relay.z]
      : [hero[0] + 6.5, hero[1], hero[2] - 4.0];
    const rig = END_RIG_ORDER[Math.floor(this.elapsed / 4.5) % END_RIG_ORDER.length];
    this.lastRig = rig;

    const basePose = sampleCameraRig(rig, this.elapsed, hero, companion, 'coupe', 0);
    const rack = updateRackFocus(this.focusDist, basePose.focusDist, dt);
    this.focusDist = rack.dist;
    const pose = sampleCameraRig(rig, this.elapsed, hero, companion, 'coupe', rack.breathFovDeltaDeg);

    // Keep match-end crane/drone/shoulder cleanly clear of arena floor & low props.
    cam.position.set(pose.position[0], Math.max(hero[1] + 1.6, pose.position[1]), pose.position[2]);
    cam.lookAt(pose.target[0], pose.target[1], pose.target[2]);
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
    if (this.bars) {
      this.bars[0].remove();
      this.bars[1].remove();
      this.bars = null;
    }
  }
}
