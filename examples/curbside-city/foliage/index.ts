/**
 * Everything that grows on a Curbside map: its place's `foliage` (`plan.ts`) drawn by the engine's `FoliageField`, in
 * the game's light, weather and wind. Two materials, whatever the place grows; made and pictured while loading, freed
 * with the map.
 */
import * as THREE from 'three/webgpu';
import { FOLIAGE_BUDGETS, FoliageField, PaintedFoliageTiles, buildWind, type FoliageBudget, type FoliagePlant, type FoliageStats, type WindField } from '../../../src/webgpu/index';
import type { ReactingGround } from '../../../src/webgpu/terrain/reactingGround';
import { addWorldLight } from '../../../src/kits/urban/index';
import { allAtOnce, type QualityTier, type Steps } from '../../../src/index';
import type { ForestSolid } from '../island/forest';
import { CurbsideBladeGrass, type BladeGrassStats } from './bladeGrass';
import { bakeBladeGrassMask } from './bladeGrassMask';
import { clearBladeGrassGround, setBladeGrassGround } from '../island/grassTsl';
import { foliagePlanSteps, type FoliagePlan, type FoliageSite, type PlaceFoliage } from './plan';

export * from './plan';
export type { BladeGrassStats } from './bladeGrass';

export interface FoliageFrame {
  dt: number;
  time: number;
  camera: THREE.Camera;
  /** The picture's height in pixels. */
  pixels: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  /** Optional scene lighting values so blade grass matches MeshStandard ground luminance exactly. */
  sunIntensity?: number;
  skyColor?: THREE.Color;
  groundColor?: THREE.Color;
  hemiIntensity?: number;
  ambientColor?: THREE.Color;
  ambientIntensity?: number;
  night: number;
  snow: number;
  wetness: number;
  /** The wind the rain falls in, m/s. */
  windX: number;
  windZ: number;
  /** Reduced motion: hardly a sway. */
  still: boolean;
}

export interface FoliagePlantOptions {
  renderer?: THREE.WebGPURenderer | null;
  reactGround?: ReactingGround | null;
  envMap?: THREE.Texture | null;
}

/** The game's budgets: its streets, cars and people have the rest of each tier's triangles. */
const budgetFor = (tier: QualityTier): FoliageBudget => FOLIAGE_BUDGETS[tier];
/** Lighter and a little cooler than life, as the rest of the game is painted. */
const TONE = [1.3, 0.9, 1.25] as const;
/** Its materials take the opening over the player in the overhead view by this name (`applySeeThrough`). */
const MATERIAL = 'curbside-forest';
/** One map's paintings serve the next: most of a place's plants grow in the others too. */
const PAINTED = new PaintedFoliageTiles();

const DEFAULT_SKY = new THREE.Color(0x8db6f8);
const DEFAULT_GROUND = new THREE.Color(0x7d684c);
const DEFAULT_AMBIENT = new THREE.Color(0x7088b8);

/** `?grass=old` reverts places using curved blade grass back to the legacy card cover. */
function useOldGrass(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).get('grass') === 'old';
}

/** Removes `'grass'` and `'tallGrass'` cover cards when blade grass replaces them, preserving/boosting flower groups. */
function withoutGrassCover(spec: PlaceFoliage): PlaceFoliage {
  if (!spec.cover?.length) return spec;
  const fBoost = spec.bladeGrass?.flowerBoost ?? 1;
  const cover = spec.cover
    .map((c) => {
      const total = c.mix.reduce((s, [, w]) => s + w, 0);
      const mix = c.mix.filter(([k]) => k !== 'grass' && k !== 'tallGrass');
      if (!mix.length || total <= 0) return null;
      const kept = mix.reduce((s, [, w]) => s + w, 0);
      return { ...c, mix, density: (c.density * kept * fBoost) / total, patches: fBoost > 1 ? Math.max(c.patches ?? 0, 0.72) : c.patches };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);
  return { ...spec, cover };
}

export class CurbsideFoliage {
  readonly group = new THREE.Group();
  /** What this place planted besides the map's own: its trunks, boulders, logs and hedges. */
  readonly solids: readonly ForestSolid[];
  private readonly wind: WindField = buildWind();
  private readonly noBoat = new THREE.Vector4();
  private readonly sun = new THREE.Color();
  private field!: FoliageField;
  private bladeGrass: CurbsideBladeGrass | null = null;
  /** The tier the field was made for. */
  private grown: QualityTier | null = null;

  private constructor(private readonly spec: PlaceFoliage, private readonly plan: FoliagePlan, private tier: QualityTier) {
    this.group.name = 'curbside-foliage';
    this.solids = plan.solids;
  }

  /** In small steps, so that it can grow while another map is being played. */
  static *plant(spec: PlaceFoliage, site: FoliageSite, tier: QualityTier, opts: FoliagePlantOptions = {}): Steps<CurbsideFoliage> {
    const useBlades = !!spec.bladeGrass && !useOldGrass();
    const effective = useBlades ? withoutGrassCover(spec) : spec;
    const foliage = new CurbsideFoliage(effective, yield* foliagePlanSteps(effective, site), tier);
    yield 'plants: the wind';
    yield* foliage.grow();
    if (useBlades && spec.bladeGrass) {
      const mask = yield* bakeBladeGrassMask(site, spec.bladeGrass, 1024);
      setBladeGrassGround(mask.texture, mask.minX, mask.minZ, mask.spanX, mask.spanZ);
      foliage.bladeGrass = new CurbsideBladeGrass(spec.bladeGrass, mask, tier, opts.renderer ?? null, opts.reactGround ?? null, opts.envMap ?? null);
      foliage.group.add(foliage.bladeGrass.group);
    } else {
      clearBladeGrassGround();
    }
    return foliage;
  }

  get stats(): FoliageStats { return this.field.stats; }
  get grassMode(): 'blades' | 'old' { return this.bladeGrass ? 'blades' : 'old'; }
  /** Optional blade-grass diagnostics (for benchmarks). */
  readBladeStats(renderer: THREE.WebGPURenderer): Promise<BladeGrassStats> | null {
    return this.bladeGrass ? this.bladeGrass.readCounts(renderer) : null;
  }
  /** Toggle blade-grass visibility (for ground vs blades color-match diagnostics). */
  setGrassVisible(on: boolean): void {
    if (this.bladeGrass) this.bladeGrass.group.visible = on;
  }
  /** Toggle flat-color coverage mode (green blades vs magenta floor) for bare-ground % verification. */
  setGrassCoverageMode(on: boolean): void {
    this.bladeGrass?.setCoverageMode(on);
  }
  /** Refresh blade culling immediately when an external camera jump occurs before render. */
  refreshGrassCamera(camera: THREE.Camera): void {
    this.bladeGrass?.refreshCamera(camera);
  }
  /** Everything planted but the ground cover. */
  get plants(): readonly FoliagePlant[] { return this.plan.plants; }
  /** How far off trees are still drawn as trees, m. */
  get reach(): number { return budgetFor(this.tier).far; }

  private *grow(): Steps<void> {
    this.grown = this.tier;
    const { cover } = this.plan, lush = this.tier === 'high' || this.tier === 'ultra' ? this.spec.lush ?? 1 : 1;
    const field = yield* FoliageField.build({
      budget: budgetFor(this.tier), plants: this.plan.plants, kinds: this.plan.coverKinds,
      cover: cover && lush > 1 ? (x, z, side, density) => cover(x, z, side, density * lush) : cover, coverPerKind: Math.round(240 * lush),
      season: this.spec.season, wind: this.wind, dress: addWorldLight, name: MATERIAL, painted: PAINTED,
    });
    field.tone(...(this.spec.tone ?? TONE));
    this.group.add(field.group);
    this.field = field;
  }

  /**
   * Another quality tier: the same plants, drawn to its budget. The next `prepareSteps` changes over, so that until the
   * loading screen is up the old ones stand, and no frame shows trees without their pictures or compiles new materials.
   */
  setTier(tier: QualityTier): void {
    this.tier = tier;
    this.bladeGrass?.setTier(tier);
  }

  /**
   * Behind the loading screen, before anything compiles: change to the tier asked for, and take the trees' pictures,
   * in steps that can go between the frames of the place on screen (each waited for before the next).
   */
  prepareSteps(renderer: THREE.WebGPURenderer): (() => void | Promise<void>)[] {
    if (this.tier !== this.grown) {
      this.field.dispose();
      allAtOnce(this.grow());
    }
    const steps = this.field.prepareSteps(renderer);
    if (this.bladeGrass) steps.push(...this.bladeGrass.prepareSteps(renderer));
    return steps;
  }

  update(f: FoliageFrame): void {
    // A breeze moves leaves, a gale bends trunks: not in proportion, or a storm would lay them flat.
    const speed = Math.hypot(f.windX, f.windZ);
    if (speed > 0.05) this.wind.setDirection?.(f.windX, f.windZ);
    this.wind.update(f.dt, f.time, f.still ? 0.08 : Math.min(2.6, 0.32 + 0.36 * speed ** 0.8), f.camera, this.noBoat);
    this.field.weather(f.snow, f.wetness);
    this.field.light({ dir: f.sunDir, color: this.sun.copy(f.sunColor).multiplyScalar(1 - f.night) });
    this.field.update(f.camera, f.pixels);
    this.bladeGrass?.update({
      time: f.time,
      camera: f.camera,
      pixels: f.pixels,
      sunDir: f.sunDir,
      sunColor: f.sunColor,
      sunIntensity: f.sunIntensity ?? 4.0,
      skyColor: f.skyColor ?? DEFAULT_SKY,
      groundColor: f.groundColor ?? DEFAULT_GROUND,
      hemiIntensity: f.hemiIntensity ?? 0.45,
      ambientColor: f.ambientColor ?? DEFAULT_AMBIENT,
      ambientIntensity: f.ambientIntensity ?? 0.1,
      night: f.night,
      snow: f.snow,
      wetness: f.wetness,
      windX: f.windX,
      windZ: f.windZ,
      still: f.still,
    });
  }

  dispose(): void {
    this.group.removeFromParent();
    if (this.bladeGrass) clearBladeGrassGround();
    this.bladeGrass?.dispose();
    this.field.dispose();
    this.wind.dispose();
  }
}
