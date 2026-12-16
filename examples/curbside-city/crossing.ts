/**
 * The crossing between maps, ported 1:1 from the original's `game/crossing.ts` (its docs/systems/crossing.md): a
 * road's barrier dead end marked `link` in the map file goes on to another world. The road runs on out of sight past
 * its crossing point (the cut, LINK_RUN_ON in from the end); toward the cut a sea-mist bank thickens; through it the
 * other world boots (`?map=`; in the same page since 6.18.0, `main.ts`, a reload before) with the player handed
 * across (a small record in sessionStorage), and they come out of the same mist on the far map's linked road,
 * driving in. Here: the roads, where someone is on one,
 * the mist, the star rule and the hand-off record. Pure (no three.js, no DOM). The runtime is `crossingRuntime.ts`.
 *
 * The hand-off carries what the port has of the original's: the car (archetype, paint, damage, speed), on foot their
 * speed, health and armour, the stars, nitro, the hour, how dark it was and the weather's mode. (Cash rides the
 * save, as on any reload; the port has no per-run score, weapons inventory or sea to swim in to carry.)
 */
/** A world: the original's `WorldId` (the port's `CurbsideMapId`). */
export type WorldId = string;

/** The bit of a map file the crossing reads: each road node's `link`. */
export interface CrossingMap {
  id: WorldId;
  roads: { nodes: ReadonlyArray<{ link?: string }> };
}

/**
 * A linked road runs on this far past its crossing point (the cut) to its
 * end, m, so the end is never in view before the crossing: the widest view
 * (the angled camera at 852×340 at top speed) sees 132 m along the road,
 * so 102 m past the cut from CROSS_AT. No barrier at a linked end.
 */
export const LINK_RUN_ON = 250;
/** The mist starts thickening this far from the cut, m. */
export const MIST_FROM = 140;
/** Through the mist (the crossing happens) this far from the cut, m. */
export const CROSS_AT = 30;
/** Come out on the far map this far in from its cut, m (past CROSS_AT, heading in). */
export const ARRIVE_AT = 52;
/** How far off the centreline still counts as on the road, past its kerb, m. */
const ROAD_SLACK = 1.5;
/** Heading off the road's line kept across, at most, rad (a car mid-slide comes out straightened a little). */
const MAX_TURN = 0.6;
/** A hand-off older than this is ignored (a tab left mid-reload, a crash), ms. */
export const HANDOFF_MAX_AGE = 60_000;
/** Where the hand-off waits for the next page (sessionStorage; localStorage if that's blocked). */
export const HANDOFF_KEY = 'curbside.crossing';
export const HANDOFF_VERSION = 1;

/** The bit of a road graph the crossing reads (world/roadGraph.ts). */
export interface CrossingGraph {
  /** `linked`: the world it goes to is in this build (mapIsland.ts graphFromMap); left out, taken as linked. */
  nodes: ReadonlyArray<{ x: number; z: number; edges: readonly number[]; linked?: boolean }>;
  edges: ReadonlyArray<{ a: number; b: number; width: number; xs: ArrayLike<number>; zs: ArrayLike<number>; cum: ArrayLike<number>; length: number; kind?: string }>;
}

/** How far a linked road of `length` m runs on past its cut: LINK_RUN_ON, less on a road too short for that and the mist. */
export function runOnFor(length: number): number {
  return Math.max(0, Math.min(LINK_RUN_ON, length - MIST_FROM - 20));
}

/** A linked road, from its end inward. */
export interface CrossingRoad {
  /** The world it goes on to. */
  to: WorldId;
  /** The dead end's node and its road (graph indices: a map's node i is the graph's node i). */
  node: number;
  edge: number;
  /** Kerb to kerb, m. */
  width: number;
  /** Over the water (a causeway) or a road through a pass (Northridge's), for the words: THE BRIDGE / THE ROAD TO... */
  bridge: boolean;
  /** How far it runs on past the cut to its end, m. */
  runOn: number;
  /** Centreline points from the end inward, and each one's distance from the cut, m (negative past it, out on the run-on). */
  xs: Float32Array;
  zs: Float32Array;
  ds: Float32Array;
}

/** Each dead end in `map` that links to another world, with its road from `graph` (built from the same map). */
export function crossingRoads(map: CrossingMap, graph: CrossingGraph): CrossingRoad[] {
  const out: CrossingRoad[] = [];
  map.roads.nodes.forEach((n, i) => {
    if (!n.link || n.link === map.id) return;
    const node = graph.nodes[i];
    // A link to a world this build doesn't have is a closed road's end (mapIsland.ts).
    if (!node || node.edges.length !== 1 || node.linked === false) return;
    const edge = node.edges[0];
    const E = graph.edges[edge];
    const atA = E.a === i;
    const n0 = E.xs.length;
    const xs = new Float32Array(n0);
    const zs = new Float32Array(n0);
    const ds = new Float32Array(n0);
    const runOn = runOnFor(E.length);
    for (let k = 0; k < n0; k++) {
      const j = atA ? k : n0 - 1 - k;
      xs[k] = E.xs[j];
      zs[k] = E.zs[j];
      ds[k] = (atA ? E.cum[j] : E.length - E.cum[j]) - runOn;
    }
    out.push({ to: n.link, node: i, edge, width: E.width, bridge: E.kind === undefined || E.kind === 'causeway', runOn, xs, zs, ds });
  });
  return out;
}

/** Where someone is on a crossing road. */
export interface RoadSpot {
  /** Distance from the cut, m (negative past it). */
  d: number;
  /** Off the centreline, m, + to the right facing the end (outward). */
  lateral: number;
  /** The outward direction there (unit). */
  ox: number;
  oz: number;
}

/**
 * Where (x, z) is on `road`, or null if it's not on it within `reach` m of
 * its cut (off the side, or further in); out on the run-on counts.
 * Allocation-free with `out`.
 */
export function onRoad(road: CrossingRoad, x: number, z: number, out: RoadSpot, reach = MIST_FROM + 10): RoadSpot | null {
  const { xs, zs, ds } = road;
  const ex = x - xs[0];
  const ez = z - zs[0];
  const r = reach + road.runOn + road.width;
  if (ex * ex + ez * ez > r * r) return null;
  let best = Infinity;
  let found = false;
  for (let k = 0; k + 1 < xs.length && ds[k] <= reach; k++) {
    // Segment k→k+1 runs inward; outward is k+1→k.
    const ax = xs[k + 1], az = zs[k + 1];
    const sx = xs[k] - ax, sz = zs[k] - az;
    const len = Math.hypot(sx, sz);
    if (len < 1e-6) continue;
    const ux = sx / len, uz = sz / len;
    const px = x - ax, pz = z - az;
    const t = Math.max(0, Math.min(len, px * ux + pz * uz));
    const cx = ax + ux * t, cz = az + uz * t;
    const dist2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
    if (dist2 >= best) continue;
    best = dist2;
    found = true;
    out.d = ds[k + 1] - t;
    // Right of the outward direction (ux, uz) is (uz, −ux)... in x/z with heading (sin, cos): right is (cos h, −sin h) = (uz, −ux).
    out.lateral = px * uz - pz * ux;
    out.ox = ux;
    out.oz = uz;
  }
  if (!found || Math.abs(out.lateral) > road.width / 2 + ROAD_SLACK) return null;
  return out;
}

/** A point `d` m in from the cut, `lateral` m to the right of the way IN (heading inward), and that heading. */
export function pointIn(road: CrossingRoad, d: number, lateral: number): { x: number; z: number; heading: number } {
  const { xs, zs, ds } = road;
  let k = 0;
  while (k + 2 < xs.length && ds[k + 1] < d) k++;
  const span = Math.max(1e-6, ds[k + 1] - ds[k]);
  const t = Math.max(0, Math.min(1, (d - ds[k]) / span));
  // Inward along k→k+1.
  let ix = xs[k + 1] - xs[k];
  let iz = zs[k + 1] - zs[k];
  const len = Math.hypot(ix, iz) || 1;
  ix /= len;
  iz /= len;
  const half = road.width / 2 - 1;
  const l = Math.max(-half, Math.min(half, lateral));
  // Right of heading (ix, iz) is (iz, −ix).
  return { x: xs[k] + (xs[k + 1] - xs[k]) * t + iz * l, z: zs[k] + (zs[k + 1] - zs[k]) * t - ix * l, heading: Math.atan2(ix, iz) };
}

/** The mist's thickness at `d` m from the cut: 0 out of it, 1 at the crossing and past it. */
export function mistAt(d: number): number {
  if (d >= MIST_FROM) return 0;
  if (d <= CROSS_AT) return 1;
  const t = (MIST_FROM - d) / (MIST_FROM - CROSS_AT);
  return t * t;
}

/**
 * The stars on the far side: the police there pick the chase up, a star
 * down (it's their manor now and the call came in second-hand); one star
 * stays one (the bridge alone never shakes them).
 */
export function starsAfterCrossing(stars: number): number {
  const s = Math.max(0, Math.min(5, Math.floor(stars)));
  return s >= 2 ? s - 1 : s;
}

/** The heading kept relative to the road: `heading` against the outward direction, wrapped and capped. */
export function turnFromRoad(heading: number, ox: number, oz: number): number {
  let a = heading - Math.atan2(ox, oz);
  a = Math.atan2(Math.sin(a), Math.cos(a));
  return Math.max(-MAX_TURN, Math.min(MAX_TURN, a));
}

// --- The hand-off ---

export interface HandoffCar {
  archetype: string;
  /** The paint as a 0xrrggbb number. */
  paint: number;
  health: number;
  maxHealth: number;
  burning: boolean;
  /** Forward speed, m/s. */
  speed: number;
}

/** The port's weather (`WeatherSystem.mode`). */
export type HandoffWeather = 'clear' | 'rain' | 'storm' | 'snow';

export interface Handoff {
  v: number;
  /** When it was written (Date.now()), ms. */
  at: number;
  from: WorldId;
  to: WorldId;
  /** The maps' names, for the card the page shows before the game loads (LEAVING <from> / <to>). */
  toName: string;
  fromName: string;
  /** Off the centreline, + to the right of the way they were going. */
  lateral: number;
  /** Heading against the road, rad (+ clockwise from straight on). */
  turn: number;
  /** In a car (null on foot), and its state. */
  car: HandoffCar | null;
  /** On foot: their speed, m/s. */
  footSpeed: number;
  health: number;
  armour: number;
  /** Stars before the crossing (starsAfterCrossing applies on arrival). */
  stars: number;
  /** Nitro in the tank, 0..1. */
  nitro: number;
  hour: number;
  /** How dark it was, 0..1 (the mist's colour on the far side before the game's up). */
  night: number;
  weather: HandoffWeather;
  /**
   * Not a crossing: the same map again after the GPU was lost (`gpuRecovery.ts`), with play picked up where it was
   * (`from` = `to`), the stars as they were.
   */
  resume?: { x: number; z: number; heading: number };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: unknown, lo: number, hi: number, fallback: number): number => (fin(v) ? Math.max(lo, Math.min(hi, v)) : fallback);
const NAME = /^[A-Za-z0-9_.:-]{1,40}$/;
const WEATHERS: readonly HandoffWeather[] = ['clear', 'rain', 'storm', 'snow'];

/**
 * The hand-off as read back on the far side: null if it isn't one, isn't for `world`, or is older than
 * HANDOFF_MAX_AGE at `now`. Every number is checked and clamped; `known` says which car archetypes this build has
 * (an unknown car comes across on foot).
 */
export function readHandoff(text: string | null, world: WorldId, now: number, known: { archetype: (a: string) => boolean }): Handoff | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(raw) || raw.v !== HANDOFF_VERSION || raw.to !== world || typeof raw.from !== 'string' || !NAME.test(raw.from)) return null;
  if (!fin(raw.at) || now - raw.at > HANDOFF_MAX_AGE || raw.at - now > 5000) return null;
  let car: HandoffCar | null = null;
  const c = raw.car;
  if (isObj(c) && typeof c.archetype === 'string' && known.archetype(c.archetype)) {
    const maxHealth = clamp(c.maxHealth, 1, 10_000, 100);
    car = {
      archetype: c.archetype,
      paint: fin(c.paint) ? Math.max(0, Math.min(0xffffff, Math.floor(c.paint))) : 0xcccccc,
      maxHealth,
      health: clamp(c.health, 1, maxHealth, maxHealth),
      burning: c.burning === true,
      speed: clamp(c.speed, -20, 80, 0),
    };
  }
  return {
    v: HANDOFF_VERSION,
    at: raw.at,
    from: raw.from,
    to: world,
    toName: typeof raw.toName === 'string' ? raw.toName.slice(0, 40) : '',
    fromName: typeof raw.fromName === 'string' ? raw.fromName.slice(0, 40) : '',
    lateral: clamp(raw.lateral, -20, 20, 0),
    turn: clamp(raw.turn, -MAX_TURN, MAX_TURN, 0),
    car,
    footSpeed: clamp(raw.footSpeed, 0, 12, 0),
    health: clamp(raw.health, 1, 10_000, 100),
    armour: clamp(raw.armour, 0, 10_000, 0),
    stars: Math.floor(clamp(raw.stars, 0, 5, 0)),
    nitro: clamp(raw.nitro, 0, 1, 0),
    hour: clamp(raw.hour, 0, 24, 12) % 24,
    night: clamp(raw.night, 0, 1, 0),
    weather: WEATHERS.includes(raw.weather as HandoffWeather) ? (raw.weather as HandoffWeather) : 'clear',
    ...(readResume(raw.resume, raw.from === world) ?? {}),
  };
}

/** A resume spot, only on the map it was taken on and within the maps' reach. */
function readResume(v: unknown, sameWorld: boolean): { resume: NonNullable<Handoff['resume']> } | null {
  if (!sameWorld || !isObj(v) || !fin(v.x) || !fin(v.z) || Math.abs(v.x) > 5000 || Math.abs(v.z) > 5000) return null;
  return { resume: { x: v.x, z: v.z, heading: fin(v.heading) ? v.heading : 0 } };
}

/** Where the record goes: sessionStorage, or localStorage where that's blocked (the age check covers a stale one). */
export interface HandoffStores {
  session: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  local: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}

/** Write the hand-off; false if neither store took it (the crossing then doesn't happen). */
export function storeHandoff(h: Handoff, stores: HandoffStores): boolean {
  const text = JSON.stringify(h);
  for (const s of [stores.session, stores.local]) {
    try {
      if (!s) continue;
      s.setItem(HANDOFF_KEY, text);
      return true;
    } catch {
      // Blocked or full: the next store.
    }
  }
  return false;
}

/** Read the hand-off's text once and clear it from both stores (a reload after this boots normally). */
export function takeHandoff(stores: HandoffStores): string | null {
  let text: string | null = null;
  for (const s of [stores.session, stores.local]) {
    try {
      if (!s) continue;
      text ??= s.getItem(HANDOFF_KEY);
      s.removeItem(HANDOFF_KEY);
    } catch {
      // Blocked: nothing there.
    }
  }
  return text;
}
