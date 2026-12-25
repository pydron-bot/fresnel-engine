/**
 * What Curbside's roads over the water are made of (`planCauseways`), worked out from the road graph and the coast:
 * the deck's edge and its lay-by, the rail along it in lengths a car can knock out, lamps, joints, the feet the sea
 * foams round, and the towers. `causeways.ts` builds it, `curbsideSea.ts` puts foam round its feet, `harbour.ts` keeps
 * boats off it.
 *
 * Everything is laid out from the road's cut, where the next place takes over (`crossing.ts`), in steps that go into
 * {@link REPEAT}: so out on the stretch between two places both maps show the same bridge, and it can be moved back a
 * step without anybody seeing it (`travel/stretch.ts`).
 *
 * Pure: no three.js. Lengths in metres.
 */
import { runOnFor } from './crossing';
import { coastDistance, type IslandField } from './island/islandField';
import type { RoadGraph } from './island/roadGraph';
import { LAMP_ARM } from '../../src/kits/urban/index';

/** Everything along a bridge comes round again after this. */
export const REPEAT = 48;
/** One length of rail. */
export const RAIL = 6;
/** From one joint in the deck, and the feet under it, to the next. */
export const BENT = 24;
/** From one pair of lamps to the next. */
export const LAMP = 48;
/** The road's top. */
export const DECK_Y = 0.05;
/** The rail's middle, out from the kerb, and how high it stands. */
export const RAIL_OUT = 0.42;
export const RAIL_HIGH = 0.95;
/** A car going at least this fast, m/s, and this fast into it, goes through a rail; anything less it holds. */
export const BREAKS_AT = { speed: 34, across: 4.5 } as const;
/** How far a lay-by reaches out, and how many lengths of rail it takes, the slanted one at each end included. */
export const LAYBY = { deep: 4.8, lengths: 6 } as const;
export const TOWER = { high: 48, reach: 44, out: 2.85 } as const;

/** A point of the road's middle, and the way it runs there (unit). */
export interface Along { x: number; z: number; tx: number; tz: number }
/** A place on the deck's edge: the kerb, and the way out from the road. */
export interface Edge { x: number; z: number; nx: number; nz: number; /** How far the deck reaches past the kerb there. */ out: number }
/** One length of deck between two stations {@link RAIL} apart; a side's `rail` is false on land and on a bridge that has its own. */
export interface Length { a: Along; b: Along; /** Left and right edge at `a` and at `b`. */ left: [Edge, Edge]; right: [Edge, Edge]; rail: [boolean, boolean] }
export interface Foot { x: number; z: number; r: number }
export interface Layby { x: number; z: number; rot: number; length: number; width: number; /** Rods leaning on the rail, with somebody at each. */ rods: { x: number; z: number; rot: number }[] }
export interface Bridge {
  edge: number;
  /** Kerb to kerb. */
  width: number;
  /** A road with nothing but its own kerbs: no rail, no lamps. */
  plain: boolean;
  lengths: Length[];
  joints: Along[];
  lamps: { x: number; z: number; /** Where its arm reaches, over the road. */ hx: number; hz: number; gull: boolean }[];
  towers: Along[];
  laybys: Layby[];
  /** What it stands on, at its edges. */
  feet: Foot[];
}
/** `feet`: all that stands in the water, the towers' and those of a place's own bridges too. */
export interface CausewayPlan { bridges: Bridge[]; feet: Foot[]; /** The lamps' posts as `lampHeads` takes them: each one's light is over the road. */ posts: { x: number; z: number; heading: number }[] }

/** The bridge and its lay-bys as a pier is given (`island/islandBuoys.ts`), for whoever asks where the water is. */
export const laybyDecks = (plan: CausewayPlan): Layby[] => plan.bridges.flatMap((b) => b.laybys);

/**
 * `own`: the place builds its causeways itself (Palmera's Skyway, `resort/shore.ts`), so high over the ground at
 * (x, z); only what it hasn't got is added, and its feet and lamps are where `skyway()` puts them.
 */
export function planCauseways(graph: RoadGraph, field: IslandField, own: ((x: number, z: number) => number) | null = null): CausewayPlan {
  const bridges: Bridge[] = [], feet: Foot[] = [], posts: CausewayPlan['posts'] = [];
  const light = (x: number, z: number, hx: number, hz: number): void => {
    const heading = Math.atan2(hx - x, hz - z);
    posts.push({ x: hx - Math.sin(heading) * LAMP_ARM, z: hz - Math.cos(heading) * LAMP_ARM, heading });
  };
  const wet = (x: number, z: number, by = 0.4): boolean => coastDistance(field, x, z) < -by;
  graph.edges.forEach((E, e) => {
    if (E.length < 22) return;
    const plain = E.kind !== 'causeway', half = E.width / 2, a = graph.nodes[E.a], b = graph.nodes[E.b];
    const linked = plain ? 0 : b.linked ? 1 : a.linked ? -1 : 0;
    // The cut and the way from it to the town, along the road.
    const cut = linked > 0 ? E.length - runOnFor(E.length) : linked < 0 ? runOnFor(E.length) : 0, way = linked > 0 ? -1 : 1;
    const from = a.linked && linked ? 0 : a.radius + 3, to = E.length - (b.linked && linked ? 0 : b.radius + 3);
    const at = (d: number): Along => {
      const p = { x: 0, z: 0, tx: 0, tz: 1 };
      graph.centre(e, Math.max(0, Math.min(E.length, cut + way * d)), p);
      return p;
    };
    const on = (d: number): boolean => { const s = cut + way * d; return s >= from - 1e-6 && s <= to + 1e-6; };
    const first = Math.min((from - cut) * way, (to - cut) * way), last = Math.max((from - cut) * way, (to - cut) * way);
    const steps = (every: number, off = 0): number[] => {
      const out: number[] = [];
      for (let d = Math.ceil((first - off) / every) * every + off; d <= last; d += every) out.push(d);
      return out;
    };
    const stations = steps(RAIL).filter(on);
    if (!stations.some((d) => { const p = at(d); return wet(p.x, p.z, 1); })) return;

    // On a long bridge two towers, on the town's part of it, and between their cables a lay-by.
    const middle = plain || last - first < 260 ? null : Math.round(Math.max(168, last * 0.5) / BENT) * BENT;
    const deep = (d: number): boolean => { const p = at(d); return wet(p.x, p.z, 5); };
    const laybyAt = middle !== null && !own && deep(middle) ? middle : null;
    const side = e % 2 ? -1 : 1, reach = (LAYBY.lengths / 2) * RAIL;
    const outAt = (d: number, s: number): number => (laybyAt !== null && s === side && Math.abs(d - laybyAt) < reach - 0.1 ? LAYBY.deep : 0);
    const edgeAt = (p: Along, d: number, s: number): Edge => ({ x: p.x - p.tz * half * s, z: p.z + p.tx * half * s, nx: -p.tz * s, nz: p.tx * s, out: outAt(d, s) });

    const lengths: Length[] = [];
    for (let i = 0; i + 1 < stations.length; i++) {
      const p = at(stations[i]), q = at(stations[i + 1]), mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
      const left: [Edge, Edge] = [edgeAt(p, stations[i], -1), edgeAt(q, stations[i + 1], -1)], right: [Edge, Edge] = [edgeAt(p, stations[i], 1), edgeAt(q, stations[i + 1], 1)];
      const over = ([m, n]: [Edge, Edge]) => wet((m.x + n.x) / 2, (m.z + n.z) / 2, 0);
      if (!wet(mid.x, mid.z, 0) && !over(left) && !over(right)) continue;
      lengths.push({ a: p, b: q, left, right, rail: [!plain && !own && over(left), !plain && !own && over(right)] });
    }
    const stands: Foot[] = [];
    const joints = steps(BENT).filter(on).map(at).filter((p) => wet(p.x, p.z));
    for (const [i, d] of steps(BENT).filter(on).entries()) {
      const p = at(d);
      if (!own) for (const s of [-1, 1]) {
        const g = edgeAt(p, d, s), o = half + g.out + 0.5, x = p.x - p.tz * o * s, z = p.z + p.tx * o * s;
        if (wet(x, z, 1) && i) stands.push({ x, z, r: 1.3 });
      }
    }
    feet.push(...stands);
    const lamps = plain || own ? [] : steps(LAMP, LAMP / 4).filter(on).flatMap((d, i) => [-1, 1].flatMap((s) => {
      const p = at(d), g = edgeAt(p, d, s), o = RAIL_OUT + 0.45;
      if (g.out || !wet(g.x + g.nx * o, g.z + g.nz * o)) return [];
      return [{ x: g.x + g.nx * o, z: g.z + g.nz * o, hx: g.x - g.nx * 1.9, hz: g.z - g.nz * 1.9, gull: (i + (s > 0 ? 1 : 0)) % 2 === 0 }];
    }));
    for (const l of lamps) light(l.x, l.z, l.hx, l.hz);
    if (own && !plain) for (let s = 18, k = 0; s < E.length - 10; s += 36, k++) {
      const p = { x: 0, z: 0, tx: 0, tz: 1 };
      graph.centre(e, s, p);
      if (own(p.x, p.z) < 2.4 || !wet(p.x, p.z, -2)) continue;
      for (const u of [-0.29, 0.29]) feet.push({ x: p.x - p.tz * E.width * u, z: p.z + p.tx * E.width * u, r: 1.7 });
      const out = (k % 2 ? 1 : -1) * (half + 0.45), over = (k % 2 ? 1 : -1) * (half - 2.05);
      light(p.x - p.tz * out, p.z + p.tx * out, p.x - p.tz * over, p.z + p.tx * over);
    }
    const towers = middle === null ? [] : [middle - 72, middle + 72].filter((d) => on(d) && deep(d)).map(at);
    for (const t of towers) for (const s of [-1, 1]) feet.push({ x: t.x - t.tz * (half + TOWER.out) * s, z: t.z + t.tx * (half + TOWER.out) * s, r: 2.6 });

    const laybys: Layby[] = [];
    if (laybyAt !== null) {
      const p = at(laybyAt - reach), q = at(laybyAt + reach), m = at(laybyAt), rot = Math.atan2(q.x - p.x, q.z - p.z), nx = -m.tz * side, nz = m.tx * side, o = half + LAYBY.deep / 2;
      const facing = Math.atan2(nx, nz), rail = half + LAYBY.deep + RAIL_OUT - 0.75;
      laybys.push({
        x: m.x + nx * o - Math.sin(rot) * reach, z: m.z + nz * o - Math.cos(rot) * reach, rot, length: reach * 2, width: LAYBY.deep + 0.8,
        rods: [-7.4, -1.2, 5.8].map((u) => ({ x: m.x + m.tx * u + nx * rail, z: m.z + m.tz * u + nz * rail, rot: facing })),
      });
    }
    bridges.push({ edge: e, width: E.width, plain, lengths, joints, lamps, towers, laybys, feet: stands });
  });
  return { bridges, feet, posts };
}
