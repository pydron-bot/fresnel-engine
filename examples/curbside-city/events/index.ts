/**
 * Curbside's living world (docs/curbside-events.md): the unexpected (`catalogue.ts`, paced by the engine's
 * `EventDirector`, staged by `stage.ts`), the everyday (`everyday.ts`) and the news of both (`bulletins.ts`).
 * The game makes one per map, gives it `EventHooks`, and calls `step` once a frame after the town's own life.
 */
import type * as THREE from 'three/webgpu';
import { EventDirector, type EventMemory, type EventNotice } from '../../../src/index';
import type { TrafficAgent } from '../../../src/kits/urban/index';
import type { CityLifeStepDeps } from '../livingCity';
import type { PlaceLife } from '../places/types';
import { Bulletins } from './bulletins';
import { CATALOGUE } from './catalogue';
import { Everyday, type Shop } from './everyday';
import type { ModelKind } from './models';
import { EventProps } from './props';
import { EventWorld, Stage, type EventHooks, type NoiseKind } from './stage';
import type { CurbsideEvent } from './types';

export type { CurbsideEvent } from './types';
export type { EventHooks, NoiseKind, Script, StageRules } from './stage';
export { eventModelSteps } from './models';
export { Stage } from './stage';
export { shopsOf, type Shop } from './everyday';

export interface CurbsideEventsOptions {
  scene: THREE.Scene;
  hooks: EventHooks;
  /** The place's life: which events suit it, and its own. */
  life: Pick<PlaceLife, 'wild' | 'docks' | 'beachwear' | 'events'>;
  seed: number;
  shops?: readonly Shop[];
  /** A phone gets smaller flocks. */
  phone?: boolean;
  /** The things events stand about (`eventModelSteps`), made beforehand. */
  models?: ReadonlyMap<ModelKind, THREE.BufferGeometry>;
}

/** What only the game knows about this moment. */
export interface EventMoment {
  weekday: number;
  /** Rain, 0..1, and the storm's lightning just now, 0..1. */
  raining: number;
  lightning: number;
  /** The player is in a car with the radio on. */
  radio: boolean;
  /** Nothing new just now: a cutscene, the title, the demo. */
  held?: boolean;
}

/** Big ones a few minutes apart, one at a time; small ones between them. */
const TRACKS = [{ name: 'big', gap: [70, 160] }, { name: 'small', gap: [40, 90] }] as const;

/** What has been seen lately, from one map to the next. */
let remembered: EventMemory | null = null;

export class CurbsideEvents {
  readonly props: EventProps;
  readonly world: EventWorld;
  readonly director: EventDirector<EventWorld>;
  readonly everyday: Everyday;
  private readonly bulletins: Bulletins;
  private readonly titles = new Map<string, string>();
  private readonly seed: number;
  private simTime = 0;
  /** What events alone took to step lately, ms (smoothed; for the debug panel). */
  stepMs = 0;

  constructor(o: CurbsideEventsOptions) {
    this.props = new EventProps(o.scene, o.models);
    this.bulletins = new Bulletins((x, z) => o.hooks.areaAt(x, z), (text) => o.hooks.scanner(text));
    const hooks: EventHooks = {
      ...o.hooks,
      gossip: (lines, x, z) => {
        o.hooks.gossip(lines, x, z);
        this.bulletins.add(lines, x, z, this.simTime);
      },
    };
    this.world = new EventWorld(hooks, this.props, o.life);
    this.director = new EventDirector<EventWorld>({ seed: o.seed, tracks: TRACKS });
    for (const e of [...CATALOGUE, ...(o.life.events ?? [])]) this.add(e);
    this.seed = o.seed;
    this.recall();
    this.everyday = new Everyday(this.world, o.shops ?? [], this.director.rand, o.phone ? 7 : 11);
  }

  /** What has been seen here, for the next map ({@link recall}): it may be made already, before this one goes. */
  remember(): void {
    remembered = this.director.save();
  }

  /** What had been seen on the map before. */
  recall(): void {
    if (remembered) this.director.restore({ ...remembered, rng: (remembered.rng ^ this.seed) >>> 0 });
  }

  /** One more event: a place's, a mission's, a mod's. */
  add(e: CurbsideEvent): void {
    this.titles.set(e.id, e.title);
    this.director.register({
      id: e.id,
      track: e.size,
      group: e.group,
      cooldown: e.cooldown ?? (e.size === 'big' ? 1200 : 540),
      weight: (w) => (e.rules?.blocks && w.hooks.busy() ? 0 : e.when(w)),
      start: (w, rand) => {
        const stage = new Stage(w, rand, e.rules, e.id);
        const script = e.run(stage);
        if (script) return stage.begin(script);
        // Nowhere for it: whoever it had already borrowed goes back.
        stage.end(w, 'cut');
        return null;
      },
    });
  }

  /** Once a frame, with what the town's life was just stepped with. */
  step(deps: CityLifeStepDeps, now: EventMoment): void {
    const t0 = performance.now();
    this.simTime = deps.simTime;
    const { world, director } = this;
    world.weekday = now.weekday;
    world.raining = now.raining;
    world.lightning = now.lightning;
    world.step(deps.dt, deps);
    director.held = now.held === true || world.hooks.busy();
    if ((deps.wanted ?? 0) >= 2) director.excite(0.6 + (deps.wanted ?? 0) * 0.08);
    director.step(deps.dt, world);
    this.everyday.step(deps.dt);
    this.bulletins.step(deps.simTime, deps.hour, now.radio && director.excitement < 0.5 && !director.held);
    world.forgetTaken();
    this.props.flush(deps.simTime);
    this.stepMs += (performance.now() - t0 - this.stepMs) * 0.05;
  }

  /** Something loud. People, birds and whoever is in the middle of something will have heard it. */
  noise(kind: NoiseKind, x: number, z: number, byPlayer: boolean): void {
    this.world.noise(kind, x, z, byPlayer);
    if (byPlayer && (kind === 'shot' || kind === 'blast')) this.director.excite(kind === 'blast' ? 0.8 : 0.6);
  }

  /** The player has got into this car, whoever's it was. */
  took(a: TrafficAgent): void {
    this.world.took(a);
  }

  /** How frightened a bird over (x, z) is, 0..1: a bang near by, and how long ago. */
  readonly startled = (x: number, z: number): number => this.everyday.startled(x, z);

  /** What is on the radar, if anything is. */
  get mark(): { x: number; z: number } | null {
    return this.world.mark;
  }

  /** How much is going on, 0..1, for the score. */
  get intensity(): number {
    return this.director.intensity;
  }

  /** A big one is on. */
  get eventful(): boolean {
    return this.director.live.some((l) => l.track === 'big');
  }

  /** Hear of every start and end (the score, the achievements, a mission). */
  listen(fn: (n: EventNotice) => void): () => void {
    return this.director.listen(fn);
  }

  /** Every event there is, for the debug menu. */
  get list(): { id: string; title: string }[] {
    return [...this.titles].map(([id, title]) => ({ id, title }));
  }

  /** Start one now, whatever the hour. False when there is nowhere for it here. */
  start(id: string): boolean {
    if (!this.world.deps) return false;
    for (let i = 0; i < 6; i++) if (this.director.force(id, this.world)) return true;
    return false;
  }

  /** Where one that is running is. */
  where(id: string): { x: number; z: number } | null {
    const live = this.director.live.find((l) => l.id === id);
    return live ? (live.run as Stage) : null;
  }

  /** Everything over, everybody home. */
  stop(): void {
    if (!this.world.deps) return;
    this.director.cut(this.world);
    this.everyday.clear();
    this.world.clear();
    this.props.flush(this.simTime);
  }

  dispose(): void {
    this.stop();
    this.world.hooks.power(0, 0, 0);
    this.world.hooks.fog(0);
    this.props.dispose();
  }
}
