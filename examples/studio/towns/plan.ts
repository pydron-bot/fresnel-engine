import { fitRoom, roomPlan, freshRoom, styles, type RoomDesign } from './room';
import { SeededRandom } from '../../../src/core/random';
import { townBlocks } from '../../../src/experimental/townBlocks';
import { design } from '../../../src/experimental/buildings/parcel';
import { townLimits } from '../../../src/experimental/town';
import { newCurbsideTown } from '../curbsideMaker';
import type { MapFile, MapLot, Pt } from '../../curbside-city/workshop/mapFile';

export const types = ['Highway stop', 'Small town', 'Port', 'Suburb'] as const;
export const sizes = ['Compact', 'Standard', 'Large'] as const;
export const buildings = ['cabin', 'keys', 'shop', 'brick', 'row', 'diner', 'motel', 'fuel', 'church'] as const;
export type House = {
  id: string;
  kind: (typeof buildings)[number];
  x: number;
  z: number;
  turn: number;
  sign: string;
  room?: RoomDesign;
  seed: number;
};
export type Town = {
  version: 1;
  name: string;
  kind: (typeof types)[number];
  size: (typeof sizes)[number];
  seed: number;
  edits: Record<string, House | null>;
  streets: Record<string, number>;
};
export function fresh(): Town {
  return { version: 1, name: 'Cedar Bay', kind: 'Small town', size: 'Standard', seed: 17, edits: {}, streets: {} };
}
export const labels: Record<House['kind'], string> = {
  keys: 'Porch house',
  cabin: 'Cottage',
  shop: 'Shop',
  brick: 'Brick flats',
  row: 'Row house',
  diner: 'Diner',
  motel: 'Motel',
  fuel: 'Filling station',
  church: 'Church',
};
const names = ['SUNRISE', 'MARKET', 'BOOKS', 'BAKERY', 'CAFE', 'RECORDS', 'FLORIST', 'PROVISIONS', 'HARBOUR'];
const span: Record<House['kind'], [number, number, number]> = {
  cabin: [10, 10, 6],
  keys: [11, 10, 7],
  shop: [12, 9, 8],
  brick: [14, 12, 11],
  row: [7, 12, 10],
  diner: [18, 12, 5],
  motel: [38, 24, 7],
  fuel: [32, 30, 6],
  church: [16, 20, 15],
};
function footprint(h: House) {
  const base = span[h.kind];
  if (!h.room) return base;
  const f = fitRoom(h.room, h.kind);
  return [Math.max(base[0], f.span), Math.max(base[1], f.depth + (h.kind === 'cabin' ? 2 : 0)), base[2]];
}
export function recipe(h: House) {
  const f = h.room && fitRoom(h.room, h.kind);
  return design({
    kind: h.kind,
    seed: h.seed,
    palette: h.seed % 6,
    sign: h.sign,
    wear: 0.12,
    ...(f ? { width: f.span, depth: f.depth, ...(h.kind === 'motel' ? { bays: 6 } : {}) } : {}),
    ...(h.kind === 'shop'
      ? { width: 12, floors: 2 + (h.seed % 2) }
      : h.kind === 'brick'
        ? { floors: 3 }
        : h.kind === 'cabin'
          ? { floors: 1 }
          : {}),
  });
}
export function bounds(h: House) {
  const [w, d] = footprint(h);
  return h.turn % 2 ? { w: d, d: w } : { w, d };
}
export type Road = { id: string; a: Pt; b: Pt; width: number; axis: 0 | 1 };
export type Plan = { roads: Road[]; houses: House[]; half: number; top: number; bottom: number; water: boolean };
const round = (x: number) => Math.round(x * 2) / 2;
// Keep parcel keys independent of the appearance seed. A stable flat substrate
// lets the same Exit 195 frontages be edited and played in a Curbside map.
const site = townBlocks({ entry: { x: 0, y: 0, z: 30 }, height: () => 0 }, 17);
const issue = (p: Plan, h: House) => {
  const { w, d } = bounds(h);
  if (Math.abs(h.x) + w / 2 > p.half - 2 || h.z - d / 2 < p.top + 2 || h.z + d / 2 > p.bottom - 2)
    return 'Keep the building on land.';
  for (const r of p.roads) {
    const dx = Math.max(0, Math.min(r.a[0], r.b[0]) - h.x, h.x - Math.max(r.a[0], r.b[0]));
    const dz = Math.max(0, Math.min(r.a[1], r.b[1]) - h.z, h.z - Math.max(r.a[1], r.b[1]));
    if (dx < w / 2 + r.width / 2 + 1 && dz < d / 2 + r.width / 2 + 1) return 'Leave room for the pavement.';
  }
  for (const o of p.houses) {
    const b = bounds(o);
    if (Math.abs(o.x - h.x) < (w + b.w) / 2 + 0.5 && Math.abs(o.z - h.z) < (d + b.d) / 2 + 0.5)
      return 'Leave a gap between buildings.';
  }
};
export function generate(t: Town): Plan {
  const last = sizes.indexOf(t.size) + 2;
  const end = site.spine[last].b.z;
  const water = t.kind === 'Port';
  const p: Plan = { roads: [], houses: [], half: 165, top: -Math.ceil(end) - 42, bottom: 14, water };
  // The waterfront has a quay road, the suburb has shorter side lanes.
  const spread = water ? 9 : t.kind === 'Suburb' || t.kind === 'Highway stop' ? -6 : 0;
  const point = (x: number, z: number): Pt => [
    round(x) + Math.sign(x) * spread + (t.streets[x === 0 ? 'main' : x < 0 ? 'west' : 'east'] ?? 0),
    -round(z) + (t.streets['cross' + site.spine.findIndex((s) => s.b.z === z)] ?? 0),
  ];
  function road(a: Pt, b: Pt, id: string, width: number) {
    p.roads.push({ a, b, id, width, axis: a[0] === b[0] ? 0 : 1 });
  }
  for (const s of site.streets) {
    if (s.a.z > end || s.b.z > end) continue;
    const id = s.main
      ? 'main'
      : s.a.x === s.b.x
        ? s.a.x < 0
          ? 'west'
          : 'east'
        : 'cross' + site.spine.findIndex((j) => j.b === s.a);
    if (t.kind === 'Highway stop' && (id === 'west' || id === 'east')) continue;
    road(point(s.a.x, s.a.z), point(s.b.x, s.b.z), id, s.main ? 12 : 9);
  }
  if (t.kind === 'Highway stop') {
    const start = point(0, 30);
    road([-148, start[1]], start, 'cross-1', 18);
    road(start, [148, start[1]], 'cross-1', 18);
  }
  for (const house of Object.values(t.edits)) {
    if (!house) continue;
    const why = issue(p, house);
    if (why) throw Error(why);
    p.houses.push(house);
  }
  for (const [i, l] of site.lots.entries()) {
    const id = 'lot' + i;
    if (l.street.b.z > end || Object.hasOwn(t.edits, id)) continue;
    const rng = new SeededRandom((t.seed + Math.imul(i + 1, 0x85ebca6b)) >>> 0);
    const home = () => (rng.next() < 0.54 ? 'cabin' : 'keys');
    let kind = l.recipe.kind as House['kind'];
    if (t.kind === 'Suburb') kind = i === 0 ? 'shop' : rng.next() < 0.16 ? 'row' : home();
    else if (water && l.x < -35) kind = rng.next() < 0.6 ? 'row' : 'brick';
    else if (t.kind === 'Small town' && i < 2) kind = i ? 'brick' : 'shop';
    else if (kind === 'cabin' || kind === 'keys') kind = home();
    else if (kind === 'shop' && rng.next() < 0.18) kind = 'brick';
    const across = site.spine.findIndex((s) => s.b === l.street.a);
    const x = round(l.x + rng.range(-1, 1)) + (l.street.main ? (t.streets.main ?? 0) : 0),
      z = round(-l.z + rng.range(-1, 1)) + (l.street.main ? 0 : (t.streets['cross' + across] ?? 0));
    const h: House = {
      id,
      kind,
      seed: rng.int(0xffffffff),
      x,
      z,
      turn: (Math.round((l.turn * 2) / Math.PI) + 4) % 4,
      sign:
        kind === 'diner'
          ? 'DINER'
          : kind === 'fuel'
            ? 'FUEL + MARKET'
            : kind === 'motel'
              ? 'MOTEL'
              : names[rng.int(names.length)],
    };
    if (!issue(p, h)) p.houses.push(h);
  }
  return p;
}

export function asMap(t: Town, p = generate(t), taken = (_: string) => false): MapFile {
  const m = newCurbsideTown(t.name, taken);
  m.seed = t.seed;
  const { half: x, top: a, bottom: b } = p;
  const land: Pt[] = [
    [-x, a],
    [x, a],
    [x, b],
    [-x, b],
  ];
  m.surfaces = [{ id: 'ground', kind: 'land', poly: land }];
  m.areas = [
    {
      id: 'town',
      name: t.name,
      style: p.water ? 'industrial' : t.kind === 'Small town' ? 'oldtown' : 'residential',
      poly: land,
    },
  ];
  if (p.water) {
    for (let z = a + 60; z < b - 40; z += 64)
      m.piers.push({ id: 'pier' + m.piers.length, x: -x, z, rot: -Math.PI / 2, length: 24, width: 6, lamp: true });
  }
  m.roads = { nodes: [], edges: [] };
  function node([x, z]: Pt) {
    let n = m.roads.nodes.find((v) => v.x === x && v.z === z);
    if (!n) {
      n = { x, z, id: 'n' + m.roads.nodes.length };
      m.roads.nodes.push(n);
    }
    return n.id;
  }
  for (const [i, r] of p.roads.entries()) {
    const wide = r.width > 14;
    m.roads.edges.push({
      id: 'r' + i,
      a: node(r.a),
      b: node(r.b),
      width: r.width,
      style: wide ? 'highway' : r.id === 'main' ? 'boulevard' : 'street',
      lanes: wide ? [2, 2] : [1, 1],
    });
  }
  const start = p.roads[0].a;
  m.places.spawn = { x: start[0] + 2.4, z: start[1] - 16, heading: Math.PI };
  m.lots = p.houses.map((h): MapLot => {
    const [w, d, height] = footprint(h);
    const kind =
      h.kind === 'motel'
        ? 'motel'
        : h.kind === 'shop' || h.kind === 'diner' || h.kind === 'fuel'
          ? 'shop'
          : h.kind === 'brick' || h.kind === 'row' || h.kind === 'church'
            ? 'building'
            : 'house';
    return {
      id: h.id,
      kind,
      x: h.x,
      z: h.z,
      rot: (h.turn * Math.PI) / 2,
      w,
      d,
      h: height,
      wall: h.seed % 4,
      roof: h.seed % 3,
      seed: h.seed / 0xffffffff,
      ...(kind === 'shop' ? { sign: h.sign } : {}),
      ...(kind === 'building' ? { style: h.kind === 'row' ? 'industrial' : 'oldtown' } : {}),
    };
  });
  for (const h of p.houses) {
    const offset = bounds(h).w / 2 + 2;
    const x = h.x + offset,
      z = h.z;
    if (
      p.houses.some((o) => Math.abs(o.x - x) < bounds(o).w / 2 + 1.5 && Math.abs(o.z - z) < bounds(o).d / 2 + 1.5)
    )
      continue;
    if (
      p.roads.some(
        (r) =>
          x > Math.min(r.a[0], r.b[0]) - r.width / 2 - 1 &&
          x < Math.max(r.a[0], r.b[0]) + r.width / 2 + 1 &&
          z > Math.min(r.a[1], r.b[1]) - r.width / 2 - 1 &&
          z < Math.max(r.a[1], r.b[1]) + r.width / 2 + 1,
      )
    )
      continue;
    if (x < p.half - 1)
      m.props.push({
        kind: p.water ? 'palm' : h.seed % 2 ? 'tree_round' : 'tree_tall',
        x,
        z,
        heading: 0,
        scale: 1,
      });
  }
  return m;
}

export const length = (p: Plan) => p.roads.reduce((n, r) => n + Math.hypot(r.a[0] - r.b[0], r.a[1] - r.b[1]), 0);
export const over = (p: Plan) =>
  p.houses.length > townLimits.houses || length(p) > townLimits.length || p.roads.length > townLimits.roads;
// The preview and handoff use the same plan. Only side return links are optional.
// Hand-edited lots precede generated lots. Never drop a user's work to meet the limit.
export function fit(p: Plan, t: Town) {
  const out = { ...p, houses: p.houses.slice(0, townLimits.houses), roads: p.roads.slice() };
  if (
    out.houses.some((h) => !Number.isFinite(h.x)) ||
    p.houses.slice(townLimits.houses).some((h) => t.edits[h.id])
  )
    throw Error('Restore an edited house before fitting this town.');
  for (let i = out.roads.length - 1; i >= 0 && over(out); i--) {
    if (['east', 'west'].includes(out.roads[i].id)) out.roads.splice(i, 1);
  }
  if (over(out)) throw Error('Choose a smaller town.');
  return out;
}

// Work only on the visible, phone-sized town. Check the full plan including
// optional roads and previously fitted neighbours before expanding a shell.
export function furnishTown(t: Town) {
  const raw = generate(t);
  const edits = { ...t.edits };
  const added: string[] = [];
  for (const h of fit(raw, t).houses) {
    if (Object.hasOwn(edits, h.id) || !['motel', 'cabin', 'diner'].includes(h.kind)) continue;
    const base = freshRoom(h.kind === 'diner' ? 'diner' : 'motel', h.seed);
    const style = styles[h.seed % (h.kind === 'diner' ? styles.length : styles.length - 1)];
    const neighbours = { ...raw, houses: raw.houses.filter((other) => other !== h) };
    for (let size = (h.seed >>> 8) % 3; size >= 0; size--) {
      const candidate = { ...h, room: { ...base, style, size } };
      if (issue(neighbours, candidate)) continue;
      edits[h.id] = candidate;
      raw.houses[raw.houses.indexOf(h)] = candidate;
      added.push(h.id);
      break;
    }
  }
  return { edits, added };
}

export function readTown(text: string): Town {
  if (text.length > 100000) throw Error('Choose a smaller town file.');
  const t: Town = JSON.parse(text);
  const validSeed = (n: number) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
  const invalid = () => {
    throw Error('Choose a Studio town design.');
  };
  if (
    t?.version !== 1 ||
    !sizes.includes(t.size) ||
    !types.includes(t.kind) ||
    !validSeed(t.seed) ||
    typeof t.name !== 'string' ||
    !t.name.trim() ||
    t.name.length > 30 ||
    !t.edits ||
    !t.streets ||
    typeof t.edits !== 'object' ||
    typeof t.streets !== 'object' ||
    Array.isArray(t.edits) ||
    Array.isArray(t.streets)
  )
    invalid();
  for (const [key, n] of Object.entries(t.streets)) {
    if (!/^(west|east|main|cross(-1|[0-4]))$/.test(key) || !Number.isFinite(n) || Math.abs(n) > 12) invalid();
  }
  for (const [key, h] of Object.entries(t.edits)) {
    if (!/^lot(0|[1-9]\d?)$/.test(key) || Number(key.slice(3)) >= site.lots.length) invalid();
    if (h === null) continue;
    if (
      h?.id !== key ||
      !buildings.includes(h.kind) ||
      ![h.x, h.z].every(Number.isFinite) ||
      !validSeed(h.seed) ||
      ![0, 1, 2, 3].includes(h.turn)
    )
      invalid();
    if (h.room !== undefined) {
      if (!h.room || fitRoom(h.room, h.kind).shell !== h.kind) invalid();
      roomPlan(h.room);
    }
    recipe(h);
  }
  fit(generate(t), t);
  return t;
}
