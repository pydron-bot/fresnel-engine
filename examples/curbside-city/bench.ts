/**
 * Curbside City benchmark scenarios on the engine's `GameBenchmark` (`?bench`, `?bench=drive,combat`,
 * `&benchTiers=phone,medium,high`, `&benchQuick`). Each scenario scripts the demo through its public test hooks
 * (`window.curbsideDemo`) on the scenario clock, so a phone, a desktop and a headless software renderer play the same
 * game. What matters in the report: pipelines compiled after warm-up and post rebuilds (should be 0), and the hitches.
 */
import { GameBenchmark, type GameBenchScenario, type GamePipeline } from '../../src/webgpu';
import type { QualityTier } from '../../src/index';

/** The subset of `window.curbsideDemo` the scenarios drive. */
export interface CurbsideBenchApi {
  teleport(x: number, z: number): void;
  setAutoDemo(on: boolean): void;
  setTime(h: number): void;
  setWeather(m: 'clear' | 'rain' | 'snow'): void;
  setHeat(h: number): void;
  toggleOnFoot(): void;
  selectWeaponSlot(idx: number): void;
  triggerDetonateOrHorn(): void;
  fireOnce(): void;
  readonly onFoot: boolean;
  readonly spawn: { x: number; z: number };
  /** Extra people around the player (a crowd batch grows mid-play); see main.ts. */
  crowdSurge?(n?: number): number;
  clearCrowdSurge?(): void;
  /** v6.6.2: the camera (first person: on foot, or the hood view in a vehicle) and a first-person look (rad). */
  setCameraMode?(mode: 'overhead' | 'chase' | 'firstPerson'): void;
  setLook?(yaw: number, pitch: number): void;
  /** v6.6.2: rockets on the `n` nearest cars (a chain of burning and exploding cars round the player). */
  blastNearestCars?(n: number): number;
  /** v6.6.2: the map's edge nearest the spawn, looking out (the low views' horizon). */
  readonly mapEdge?: { x: number; z: number; yaw: number };
  /** 9.0: the town's events (`events/`). */
  readonly events?: { start(id: string): boolean; stop(): void; where(id: string): { x: number; z: number } | null };
}

/** Weapon slots (`WEAPON_SPECS` order). */
const W = { fists: 0, pistol: 1, smg: 2, shotgun: 3, grenade: 4, molotov: 5, rocket: 6, smoke: 10, charge: 11 } as const;

const onFoot = (g: CurbsideBenchApi) => { if (!g.onFoot) g.toggleOnFoot(); };
const inCar = (g: CurbsideBenchApi) => { if (g.onFoot) g.toggleOnFoot(); };
/** A clear midday downtown at the spawn with no heat, no autopilot. */
const reset = (g: CurbsideBenchApi) => {
  g.setAutoDemo(false);
  g.setHeat(0);
  g.setWeather('clear');
  g.setTime(13);
  g.teleport(g.spawn.x, g.spawn.z);
};
/** iOS fires viewport resizes during play (toolbar, safe-area changes): dispatch one with an unchanged size. */
const viewportResize = () => { window.dispatchEvent(new Event('resize')); window.visualViewport?.dispatchEvent(new Event('resize')); };

/** First-person look directions: round the compass, up at the horizon, down at the street. */
const lookRound = (start: number, every: number): NonNullable<GameBenchScenario<CurbsideBenchApi>['steps']> =>
  [[0, 0], [Math.PI / 2, 0], [Math.PI, 0], [-Math.PI / 2, 0], [Math.PI / 4, 0.25], [-3 * Math.PI / 4, 0.3], [3 * Math.PI / 4, -0.35], [0, 0.1]].map(([yaw, pitch], i) => ({
    at: start + i * every,
    label: `look ${yaw.toFixed(1)}/${pitch.toFixed(2)}`,
    run: (g: CurbsideBenchApi) => g.setLook?.(yaw, pitch),
  }));
const lowView = (g: CurbsideBenchApi, mode: 'chase' | 'firstPerson') => g.setCameraMode?.(mode);
const backToOverhead = (g: CurbsideBenchApi) => { g.setAutoDemo(false); g.setCameraMode?.('overhead'); };

/**
 * v6.6.2: the low views (first person on foot, the hood view, the chase camera) look along the streets to the
 * horizon, so they see far more of the map than the top-down camera: the phone tier's draw budget (`bench.mjs
 * --draw-budget`, `--tri-budget`) is checked in each, looking every way, at the spawn and at the map's edge, and
 * through a chain of car explosions.
 */
export const CURBSIDE_LOW_VIEW_SCENARIOS: GameBenchScenario<CurbsideBenchApi>[] = [
  {
    name: 'fpview',
    label: 'First person on foot: look round, at the spawn and at the map edge',
    duration: 9,
    setup: (g) => { reset(g); onFoot(g); lowView(g, 'firstPerson'); },
    steps: [
      ...lookRound(0.3, 0.5),
      { at: 4.4, label: 'map edge', run: (g) => { if (g.mapEdge) g.teleport(g.mapEdge.x, g.mapEdge.z); } },
      ...lookRound(4.8, 0.5),
    ],
    teardown: backToOverhead,
  },
  {
    name: 'hoodview',
    label: 'Hood view, autopilot: look round',
    duration: 8,
    setup: (g) => { reset(g); inCar(g); lowView(g, 'firstPerson'); },
    steps: [{ at: 0, label: 'autopilot on', run: (g) => g.setAutoDemo(true) }, ...lookRound(0.4, 0.8)],
    teardown: backToOverhead,
  },
  {
    name: 'chaseview',
    label: 'Chase camera, autopilot',
    duration: 8,
    setup: (g) => { reset(g); inCar(g); lowView(g, 'chase'); },
    steps: [{ at: 0, label: 'autopilot on', run: (g) => g.setAutoDemo(true) }],
    teardown: backToOverhead,
  },
  {
    name: 'fpboom',
    label: 'First person: a chain of car explosions',
    duration: 9,
    setup: (g) => { reset(g); onFoot(g); lowView(g, 'firstPerson'); },
    steps: [
      { at: 0.4, label: 'rockets on 6 cars', run: (g) => { g.blastNearestCars?.(6); } },
      { at: 3, label: 'rockets on 6 more', run: (g) => { g.blastNearestCars?.(6); } },
      ...lookRound(0.8, 0.9),
    ],
    teardown: backToOverhead,
  },
  {
    name: 'eventview',
    label: 'Chase camera: events, right up to them',
    duration: 14,
    setup: (g) => { reset(g); inCar(g); lowView(g, 'chase'); },
    steps: ['van-heist', 'carnival', 'city-run', 'gas-leak'].flatMap((id, i) => [
      { at: 0.1 + i * 3.5, label: id, run: (g: CurbsideBenchApi) => { g.events?.start(id); } },
      { at: 1.4 + i * 3.5, label: `at ${id}`, run: (g: CurbsideBenchApi) => { const at = g.events?.where(id); if (at) g.teleport(at.x + 9, at.z + 9); } },
    ]),
    teardown: (g) => { g.events?.stop(); backToOverhead(g); },
  },
];

export const CURBSIDE_BENCH_SCENARIOS: GameBenchScenario<CurbsideBenchApi>[] = [
  {
    name: 'idle',
    label: 'Idle on foot, downtown',
    duration: 8,
    setup: (g) => { reset(g); onFoot(g); },
    steps: [
      // A crowd forms around the player: the body's batch grows past its start capacity mid-play (6.4.0 crashed
      // here on high / ultra, where motion blur builds the instancing's previous-frame path).
      { at: 0.5, label: 'crowd surge', run: (g) => g.crowdSurge?.(48) },
      { at: 2, label: 'viewport resize', run: viewportResize },
      { at: 5, label: 'viewport resize', run: viewportResize },
    ],
    teardown: (g) => g.clearCrowdSurge?.(),
  },
  {
    name: 'drive',
    label: 'Fast autopilot drive (motion-blur threshold)',
    duration: 14,
    setup: (g) => { reset(g); inCar(g); },
    steps: [
      { at: 0, label: 'autopilot on', run: (g) => g.setAutoDemo(true) },
      // Stop and restart: the car drops below and climbs back over the motion-blur speed threshold.
      { at: 6, label: 'autopilot off', run: (g) => g.setAutoDemo(false) },
      { at: 8, label: 'autopilot on', run: (g) => g.setAutoDemo(true) },
    ],
    teardown: (g) => g.setAutoDemo(false),
  },
  {
    name: 'rain',
    label: 'Rain starts while driving (wet roads, puddles)',
    duration: 12,
    setup: (g) => { reset(g); inCar(g); },
    steps: [
      { at: 0, label: 'autopilot on', run: (g) => g.setAutoDemo(true) },
      { at: 1, label: 'rain', run: (g) => g.setWeather('rain') },
      { at: 8, label: 'snow', run: (g) => g.setWeather('snow') },
    ],
    teardown: (g) => { g.setAutoDemo(false); g.setWeather('clear'); },
  },
  {
    name: 'night',
    label: 'Night falls while driving',
    duration: 10,
    setup: (g) => { reset(g); inCar(g); },
    steps: [
      { at: 0, label: 'autopilot on', run: (g) => g.setAutoDemo(true) },
      { at: 1, label: 'night', run: (g) => g.setTime(23) },
      { at: 6, label: 'dawn', run: (g) => g.setTime(6.2) },
    ],
    teardown: (g) => { g.setAutoDemo(false); g.setTime(13); },
  },
  {
    name: 'combat',
    label: 'Combat on foot: guns, grenade, molotov, smoke, C4, rocket',
    duration: 14,
    setup: (g) => { reset(g); onFoot(g); },
    steps: [
      { at: 0.5, label: 'pistol', run: (g) => { g.selectWeaponSlot(W.pistol); g.fireOnce(); } },
      { at: 1.0, label: 'pistol', run: (g) => g.fireOnce() },
      { at: 1.6, label: 'smg', run: (g) => { g.selectWeaponSlot(W.smg); g.fireOnce(); } },
      { at: 2.0, label: 'smg', run: (g) => g.fireOnce() },
      { at: 2.6, label: 'shotgun', run: (g) => { g.selectWeaponSlot(W.shotgun); g.fireOnce(); } },
      { at: 3.4, label: 'grenade', run: (g) => { g.selectWeaponSlot(W.grenade); g.fireOnce(); } },
      { at: 5.2, label: 'molotov', run: (g) => { g.selectWeaponSlot(W.molotov); g.fireOnce(); } },
      { at: 7.0, label: 'smoke', run: (g) => { g.selectWeaponSlot(W.smoke); g.fireOnce(); } },
      { at: 8.4, label: 'c4 throw', run: (g) => { g.selectWeaponSlot(W.charge); g.fireOnce(); } },
      { at: 10.0, label: 'c4 detonate', run: (g) => g.triggerDetonateOrHorn() },
      { at: 11.2, label: 'rocket', run: (g) => { g.selectWeaponSlot(W.rocket); g.fireOnce(); } },
      { at: 12.6, label: 'fists', run: (g) => g.selectWeaponSlot(W.fists) },
    ],
  },
  {
    name: 'chase',
    label: 'Police chase 3★ → 5★ with helicopter',
    duration: 14,
    setup: (g) => { reset(g); inCar(g); },
    steps: [
      { at: 0, label: 'autopilot on', run: (g) => g.setAutoDemo(true) },
      { at: 0.5, label: 'heat 3', run: (g) => g.setHeat(3) },
      { at: 5, label: 'heat 5', run: (g) => g.setHeat(5) },
    ],
    teardown: (g) => { g.setAutoDemo(false); g.setHeat(0); },
  },
];

export interface CurbsideBenchOptions {
  ready: () => unknown;
  applyTier: (tier: QualityTier) => unknown;
  /** The game's warm-up (null = none: measure a cold start). */
  prewarm: ((tier: QualityTier) => unknown) | null;
  version: string;
}

/** Create Curbside's benchmark (scenarios registered); run it with `runFromUrl()`. */
export function createCurbsideBench(pipeline: GamePipeline, api: CurbsideBenchApi, o: CurbsideBenchOptions): GameBenchmark<CurbsideBenchApi> {
  const bench = new GameBenchmark<CurbsideBenchApi>(pipeline, {
    ctx: api,
    appName: 'Curbside City',
    version: o.version,
    ready: o.ready,
    applyTier: o.applyTier,
    prewarm: o.prewarm,
  });
  bench.register(...CURBSIDE_BENCH_SCENARIOS, ...CURBSIDE_LOW_VIEW_SCENARIOS);
  return bench;
}
