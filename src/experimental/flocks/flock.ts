/**
 * A flock: thousands of starlings over their roost, or a shoal of fish. Each animal goes by what those next to it do
 * (`rules.ts`); on WebGPU all of it is worked out on the graphics chip, elsewhere on the page with fewer of them.
 *
 *   const flock = new Flock({ renderer, kind: 'starlings', count: flockCount(tier, chip), home: { x: 0, y: 60, z: 0, r: 40 } });
 *   scene.add(flock.mesh);
 *   await flock.warm(15);        // behind the loading screen: they have found each other
 *   // each frame
 *   flock.update(dt);
 *   flock.threat(0, falcon.position, 24);   // they part, and a dark wave runs through them
 *   flock.settle();              // down to `perches`, and flock.flyUp()
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { QualityTier } from '../../core/quality';
import { ChipFlock } from './chip';
import { birdGeometry, birdMaterial, fishGeometry, fishMaterial, type FlockUniforms } from './look';
import { PageFlock } from './page';
import { chance, GROUND, rulesFor, SARDINES, STARLINGS, STEP, THINGS, THREATS, type FlockRules, type FlockThing, type FlockWorld } from './rules';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const { modelWorldMatrixInverse, uniform, vec4 } = TSL as N;
interface At { x: number; y: number; z: number }

export interface FlockOptions {
  renderer: THREE.WebGPURenderer;
  kind?: 'starlings' | 'sardines';
  /** How many; {@link flockCount} knows what a tier can bear. */
  count: number;
  /** Changes to the rules of its kind, which go by how many there are (`rulesFor`). */
  rules?: Partial<FlockRules>;
  /** The middle of their roost and how far they stray from it, m. */
  home: At & { r: number };
  /** The same number gives the same flock on the same kind of graphics. */
  seed?: number;
  /** Trees, houses and the like they fly round (16 at most). */
  things?: readonly FlockThing[];
  /** How high the ground is, asked for once over `groundWide` metres about the roost. */
  ground?: (x: number, z: number) => number;
  groundWide?: number;
  /** What they stay below: the surface, for fish. */
  roof?: number;
  /** Where they can sit, x y z each, one animal a place: wires, roofs, reeds. */
  perches?: Float32Array;
  /** From wing tip to wing tip, or from nose to tail, m. */
  size?: number;
  /** For fish: the colour of far water by direction, how bright the light from above is, and how thick the water is, 1/m. */
  water?: { colour: (way: N) => N; light: N; thick: number };
}

/** On the page a thousandth of a second counts for more than on the chip. */
const PAGE = { phone: 6000, low: 6000, medium: 8000, high: 10_000, ultra: 12_000 } as const;
const CHIP = { phone: 10_000, low: 16_000, medium: 32_000, high: 60_000, ultra: 100_000 } as const;
/** How many a tier can bear. `chip`: is there compute (`flocksOnChip`)? */
export const flockCount = (tier: QualityTier, chip: boolean): number => (chip ? CHIP : PAGE)[tier];
/**
 * Can this renderer work a flock out on the graphics chip? Not with WebGL 2, and not with the smaller WebGPU of phones that
 * only have OpenGL ES: there a drawing cannot read what a hunter is placed by.
 */
export const flocksOnChip = (renderer: THREE.WebGPURenderer): boolean => {
  const { backend } = renderer as unknown as { backend?: { isWebGPUBackend?: boolean; compatibilityMode?: boolean | null } };
  return !!backend?.isWebGPUBackend && !backend.compatibilityMode;
};

export class Flock {
  /** All of them, in one draw. */
  readonly mesh: THREE.Mesh;
  readonly rules: FlockRules;
  readonly count: number;
  readonly onChip: boolean;
  readonly world: FlockWorld;
  private readonly renderer: THREE.WebGPURenderer;
  private readonly chip: ChipFlock | null;
  private readonly page: PageFlock | null;
  private readonly u: FlockUniforms;
  private readonly meshes: THREE.Mesh[] = [];
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly way: THREE.InstancedBufferAttribute;
  /** Where the thick of the flock is, for a camera or a sound. From the chip it comes a few times a second and a moment late. */
  readonly where = new THREE.Vector3();
  /** On the page the same, for {@link beside}. */
  private readonly thick = uniform(this.where);
  private waiting = 0;
  /** Steps until the chip is asked again; it is being asked. */
  private asked = 1;
  private asking = false;
  /** Seconds left of a fright of {@link scare}. */
  private frightened = 0;
  private disposed = false;

  constructor(o: FlockOptions) {
    const kind = o.kind ?? 'starlings', fish = kind === 'sardines', seed = o.seed ?? 1;
    this.renderer = o.renderer;
    this.count = Math.max(1, Math.floor(o.count));
    this.rules = { ...rulesFor(fish ? SARDINES : STARLINGS, this.count), ...o.rules };
    this.world = {
      home: { ...o.home }, threats: new Float32Array(THREATS * 4), hunter: { x: 0, y: 0, z: 0, r: 0 }, things: new Float32Array(THINGS * 8), call: { x: 0, y: 0, z: 0, pull: 0 }, ground: new Float32Array(GROUND * GROUND).fill(-1e6),
      middle: { x: o.home.x, z: o.home.z, wide: (o.groundWide ?? o.home.r * 8) / GROUND }, roof: o.roof ?? 1e6, time: 0, settling: -1, flying: 1e3, perches: o.perches ?? new Float32Array(0),
    };
    this.where.set(o.home.x, o.home.y, o.home.z);
    this.setThings(o.things ?? []);
    this.fillGround(o.ground);
    this.onChip = flocksOnChip(o.renderer);
    this.chip = this.onChip ? new ChipFlock(this.count, this.rules, this.world, seed) : null;
    this.page = this.onChip ? null : new PageFlock(this.count, this.rules, this.world.home, seed);
    if (this.chip) { this.place = this.chip.placeBuffer; this.way = this.chip.wayBuffer; } else {
      this.place = new THREE.InstancedBufferAttribute(this.page!.place, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      this.way = new THREE.InstancedBufferAttribute(this.page!.way, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    }
    this.u = {
      back: uniform(0), time: uniform(0), size: uniform(o.size ?? (fish ? 0.26 : 0.6)), tint: uniform(new THREE.Color(0x07080c)), haze: uniform(fish ? new THREE.Color(o.water?.thick ?? 0.06, 0, 0) : new THREE.Color(0x6a5560)), thin: uniform(1.6),
    };
    const geometry = (fish ? fishGeometry : birdGeometry)({ place: this.place, way: this.way }, this.count);
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: this.count }, (_, i) => chance(i, seed + 5)), 1));
    const material = fish ? fishMaterial(this.u, o.water?.colour ?? (() => uniform(new THREE.Color(0x0a4a63))), o.water?.light ?? uniform(new THREE.Color(0xbfe8f0))) : birdMaterial(this.u);
    this.mesh = this.drawn(geometry, material, `flock-${kind}`);
  }

  private drawn(geometry: THREE.BufferGeometry, material: THREE.Material, name: string): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.meshes.push(mesh);
    return mesh;
  }

  /** The same birds as still water that high shows them: one more draw. */
  mirror(level: number): THREE.Mesh {
    return this.drawn(this.mesh.geometry, birdMaterial(this.u, uniform(level)), 'flock-mirror');
  }
  /** Birds: their colour, and the one the air between takes on far away. */
  setColours(tint: THREE.ColorRepresentation, haze: THREE.ColorRepresentation): void {
    (this.u.tint.value as THREE.Color).set(tint);
    (this.u.haze.value as THREE.Color).set(haze);
  }

  /** Something to be afraid of, in slot 0 to 2, where it is in the world; `null` takes it away. */
  threat(slot: number, at: At | null, reach = this.rules.near * 11): void {
    const t = this.world.threats, o = slot * 4;
    if (at) { t[o] = at.x; t[o + 1] = at.y; t[o + 2] = at.z; }
    t[o + 3] = at ? reach : 0;
  }
  /**
   * A hunter so far from the thick of the flock, wherever that is: the chip knows, the page never asks. Draw it with
   * {@link beside}. `null`: it is gone.
   */
  hunt(from: At | null, reach = this.rules.near * 13): void {
    const h = this.world.hunter;
    if (from) { h.x = from.x; h.y = from.y; h.z = from.z; }
    h.r = from ? reach : 0;
  }
  /** For a material's `positionNode`: the mesh stands as far from the thick of the flock as its place is from (0, 0, 0). */
  beside(position: N): N {
    const m = this.chip?.middle, at = m ? m.element(0).xyz.sub(m.element(1).xyz.mul(this.u.back)) : this.thick;
    return position.add(modelWorldMatrixInverse.mul(vec4(at, 0)).xyz);
  }
  /** A bang there: they scatter, and the wave runs. */
  scare(at: At, reach = this.rules.near * 14): void {
    this.threat(THREATS - 1, at, reach);
    this.frightened = 0.3;
  }
  /** Come here; `null`: as you like. */
  call(at: At | null, pull = this.rules.home * 1.6): void {
    const c = this.world.call;
    if (at) { c.x = at.x; c.y = at.y; c.z = at.z; }
    c.pull = at ? pull : 0;
  }
  moveHome(x: number, y: number, z: number): void { Object.assign(this.world.home, { x, y, z }); }

  /** Down to where they can sit, one after the other over some fifteen seconds; those without a place fly on. */
  settle(perches?: Float32Array): void {
    if (perches) { this.world.perches = perches; this.chip?.seat(this.world); }
    if (this.world.settling < 0) this.world.settling = 0;
  }
  flyUp(): void {
    if (this.world.settling < 0) return;
    this.world.settling = -1;
    this.world.flying = 0;
  }
  get settling(): boolean { return this.world.settling >= 0; }

  setThings(things: readonly FlockThing[]): void {
    const { things: to } = this.world;
    to.fill(0);
    things.slice(0, THINGS).forEach((t, i) => to.set([t.x, t.z, t.r, t.y0, t.y1], i * 8));
  }
  setGround(ground: (x: number, z: number) => number): void {
    this.fillGround(ground);
    this.chip?.grounded();
  }
  private fillGround(ground?: (x: number, z: number) => number): void {
    const { ground: to, middle: m } = this.world;
    if (ground) for (let k = 0; k < GROUND; k++) for (let i = 0; i < GROUND; i++) to[k * GROUND + i] = ground(m.x + (i - GROUND / 2) * m.wide, m.z + (k - GROUND / 2) * m.wide);
  }

  private step(): void {
    const { world: w } = this;
    w.time += STEP;
    if (w.settling >= 0) w.settling += STEP;
    w.flying += STEP;
    if (this.frightened > 0 && (this.frightened -= STEP) <= 0) w.threats[THREATS * 4 - 1] = 0;
    if (this.chip) this.chip.step(this.renderer, w);
    else { this.page!.step(w); this.place.needsUpdate = this.way.needsUpdate = true; }
  }

  /** So many seconds at once, unseen: behind a loading screen, until they have found each other. `rest` between steps lets the page live; it is told how far it is, 0 to 1. */
  async warm(seconds: number, rest?: (done: number) => Promise<void>): Promise<void> {
    for (let i = 1, n = Math.round(seconds / STEP); i <= n && !this.disposed; i++) {
      this.step();
      if (i % 15 && i < n) continue;
      // (Not hundreds of steps ahead of the chip: the first picture would wait for all of them.)
      if (this.chip && !this.asking) await this.ask();
      if (rest) await rest(i / n);
    }
  }

  private async ask(): Promise<void> {
    this.asking = true;
    await this.chip!.where(this.renderer, this.where);
    this.asking = false;
  }

  /**
   * Once a frame. Long frames are not made up for by more than three steps, on the page by two: there a step may be what
   * makes them long.
   */
  update(dt: number): void {
    if (this.disposed) return;
    this.waiting = Math.min(this.waiting + dt, STEP * (this.page ? 2 : 3));
    while (this.waiting >= STEP) { this.waiting -= STEP; this.step(); this.asked--; }
    if (this.page) this.page.ahead(this.world, this.world.time + STEP, this.waiting / STEP);
    else if (this.asked <= 0 && !this.asking) { this.asked = 8; void this.ask(); }
    // Shown a step behind, on the way to where they are: smooth at any frame rate.
    this.u.back.value = STEP - this.waiting;
    if (this.page) { const m = this.page.middle, b = this.u.back.value; this.where.set(m[0] - m[4] * b, m[1] - m[5] * b, m[2] - m[6] * b); }
    this.u.time.value = (this.world.time - STEP + this.waiting) % 3600;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const m of this.meshes) { m.removeFromParent(); (m.material as THREE.Material).dispose(); }
    this.mesh.geometry.dispose();
    this.chip?.dispose(this.renderer);
  }
}
