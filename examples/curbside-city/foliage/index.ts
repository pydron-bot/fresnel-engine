/**
 * Everything that grows on a Curbside map: its place's `foliage` (`plan.ts`) drawn by the engine's `FoliageField`, in
 * the game's light, weather and wind. Two materials, whatever the place grows; made and pictured while loading, freed
 * with the map.
 */
import * as THREE from 'three/webgpu';
import { FOLIAGE_BUDGETS, FoliageField, PaintedFoliageTiles, buildWind, type FoliageBudget, type FoliagePlant, type FoliageStats, type WindField } from '../../../src/webgpu/index';
import { addWorldLight } from '../../../src/kits/urban/index';
import { allAtOnce, type QualityTier, type Steps } from '../../../src/index';
import type { ForestSolid } from '../island/forest';
import { foliagePlanSteps, type FoliagePlan, type FoliageSite, type PlaceFoliage } from './plan';

export * from './plan';

export interface FoliageFrame {
  dt: number;
  time: number;
  camera: THREE.Camera;
  /** The picture's height in pixels. */
  pixels: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  night: number;
  snow: number;
  wetness: number;
  /** The wind the rain falls in, m/s. */
  windX: number;
  windZ: number;
  /** Reduced motion: hardly a sway. */
  still: boolean;
}

/** The game's budgets: its streets, cars and people have the rest of each tier's triangles. */
const budgetFor = (tier: QualityTier): FoliageBudget => FOLIAGE_BUDGETS[tier];
/** Lighter and a little cooler than life, as the rest of the game is painted. */
const TONE = [1.3, 0.9, 1.25] as const;
/** Its materials take the opening over the player in the overhead view by this name (`applySeeThrough`). */
const MATERIAL = 'curbside-forest';
/** One map's paintings serve the next: most of a place's plants grow in the others too. */
const PAINTED = new PaintedFoliageTiles();

export class CurbsideFoliage {
  readonly group = new THREE.Group();
  /** What this place planted besides the map's own: its trunks, boulders, logs and hedges. */
  readonly solids: readonly ForestSolid[];
  private readonly wind: WindField = buildWind();
  private readonly noBoat = new THREE.Vector4();
  private readonly sun = new THREE.Color();
  private field!: FoliageField;
  /** The tier the field was made for. */
  private grown: QualityTier | null = null;

  private constructor(private readonly spec: PlaceFoliage, private readonly plan: FoliagePlan, private tier: QualityTier) {
    this.group.name = 'curbside-foliage';
    this.solids = plan.solids;
  }

  /** In small steps, so that it can grow while another map is being played. */
  static *plant(spec: PlaceFoliage, site: FoliageSite, tier: QualityTier): Steps<CurbsideFoliage> {
    const foliage = new CurbsideFoliage(spec, yield* foliagePlanSteps(spec, site), tier);
    yield 'plants: the wind';
    yield* foliage.grow();
    return foliage;
  }

  get stats(): FoliageStats { return this.field.stats; }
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
  setTier(tier: QualityTier): void { this.tier = tier; }

  /**
   * Behind the loading screen, before anything compiles: change to the tier asked for, and take the trees' pictures,
   * in steps that can go between the frames of the place on screen (each waited for before the next).
   */
  prepareSteps(renderer: THREE.WebGPURenderer): (() => void | Promise<void>)[] {
    if (this.tier !== this.grown) {
      this.field.dispose();
      allAtOnce(this.grow());
    }
    return this.field.prepareSteps(renderer);
  }

  update(f: FoliageFrame): void {
    // A breeze moves leaves, a gale bends trunks: not in proportion, or a storm would lay them flat.
    const speed = Math.hypot(f.windX, f.windZ);
    if (speed > 0.05) this.wind.setDirection?.(f.windX, f.windZ);
    this.wind.update(f.dt, f.time, f.still ? 0.08 : Math.min(2.6, 0.32 + 0.36 * speed ** 0.8), f.camera, this.noBoat);
    this.field.weather(f.snow, f.wetness);
    this.field.light({ dir: f.sunDir, color: this.sun.copy(f.sunColor).multiplyScalar(1 - f.night) });
    this.field.update(f.camera, f.pixels);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.field.dispose();
    this.wind.dispose();
  }
}
