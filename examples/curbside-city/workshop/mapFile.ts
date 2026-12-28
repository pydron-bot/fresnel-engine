// Curbside 0.74.1 map reader, adapted to Fresnel. Validate imported maps before loading the game.
import type { MapTerrain, MapTerrainSpan } from '../../../src/kits/urban/index';
import { parseContent, type MapContent } from './mapContent';
import { DISTRICTS, type District } from './mapContent';
type RoadAccess = 'open' | 'closed' | 'pedestrian';
type RoadKind = 'boulevard' | 'street' | 'lane' | 'causeway' | 'highway' | 'gravel' | 'dirt';
type LotKind =
  | 'house'
  | 'trailer'
  | 'shop'
  | 'motel'
  | 'boathouse'
  | 'lighthouse'
  | 'police'
  | 'fire'
  | 'hospital'
  | 'building';
export const STREET_PROP_KINDS = [
  'streetlamp',
  'traffic_light',
  'hydrant',
  'bench',
  'trash_bin',
  'bollard',
  'newspaper_box',
  'mailbox',
  'dumpster',
  'tree_round',
  'tree_tall',
  'palm',
  'power_pole',
  'power_pole_transformer',
  'flame_tree',
  'pier_lamp',
  'buoy',
  'beach_umbrella',
  'beach_lounger',
  'traffic_signal_island',
  'flag_string',
  'parking_meter',
  'planter',
  'bike_rack',
  'recycling_bin',
  'shopping_cart',
  'cafe_table',
  'vending_machine',
  'atm',
  'bus_shelter',
  'food_cart_hotdog',
  'food_cart_coffee',
  'fruit_stand',
  'traffic_cone',
  'traffic_barrel',
  'work_barrier',
  'roadwork_sign',
  'steel_plate',
  'work_trench',
  'skip',
  'mini_digger',
  'portable_toilet',
  'shrub',
  'shrub_flower',
  'hedge',
  'palmetto',
  'agave',
  'potted_plant',
  'trash_bags',
  'cardboard_boxes',
  'pallets',
  'lawn_flamingo',
  'cooler',
  'surfboards',
  'kayak',
  'lawn_chairs',
  'lobster_traps',
  'bicycle',
  'stop_sign',
  'street_sign',
  'mailbox_post',
  'yard_sign',
  'garden_gnome',
  'bird_bath',
  'wishing_well',
  'tyres',
  'mattress',
  'milk_crates',
  'old_sofa',
  'loose_litter',
  'old_fridge',
  'ramp',
  'kicker',
  'chainlink_fence',
  'yard_gate',
  'delineator',
  'split_rail_fence',
  'guard_rail',
  'mailbox_rural',
  'mailbox_row',
  'deer_sign',
  'wood_sign',
  'log_pile',
  'bear_bin',
  'picnic_table',
  'tent',
  'campfire',
  'outhouse',
  'chainsaw_bear',
  'hay_bale',
  'gas_pump',
  'lumber_stack',
  'stump_cut',
  'carving_shop_sign',
  'car_stack',
  'car_wreck',
  'car_crusher',
  'scrap_pile',
  'gas_canopy',
  'church_steeple',
  'water_tower',
  'welcome_sign',
  'sawmill',
  'wigwam_burner',
  'log_deck',
  'barn',
  'silo',
  'boulder_l',
  'rock_cluster',
  'rock_slab',
  'cliff_face',
  'cliff_face_b',
  'talus',
  'crag',
  'lookout_tower',
  'tunnel_portal',
  'mine_entrance',
  'drive_in_screen',
  'ski_lodge',
  'chairlift_tower',
  'covered_bridge',
  'quarry_crusher',
] as const;
type StreetPropKind = (typeof STREET_PROP_KINDS)[number];

export const MAP_FORMAT = 'curbside-map';
export const MAP_VERSION = 1;
/** A map's roads, land and lots must fit in this square (2 × 2 km), m. */
export const MAP_MAX_EXTENT = 2000;
/** Caps a shared map can't pass (the iPhone's budget). */
export const MAP_LIMITS = {
  nodes: 400,
  edges: 600,
  lots: 1500,
  pads: 1500,
  props: 12000,
  surfaces: 64,
  areas: 64,
  polyPoints: 4000,
  fountains: 64,
  sprinklers: 256,
  terrain: 40000,
  spans: 16,
  yards: 64,
} as const;

export type Pt = [number, number];

export interface MapNode {
  id: string;
  x: number;
  z: number;
  /** Traffic lights, or stop signs (drivers off a minor road stop, then give way). */
  control?: 'signal' | 'stop';
  /** A dead end with a barrier across the road just short of it. */
  barrier?: true;
  /** On a barrier dead end: the road goes on to this world (a shipped map's id), through the mist (game/crossing.ts). */
  link?: string;
}

export interface MapEdge {
  id: string;
  a: string;
  b: string;
  /** Points the centreline passes through between a and b, in order. */
  via?: Pt[];
  style: RoadKind;
  /** Kerb to kerb, m (the median included). */
  width: number;
  median?: number;
  /** Lanes a→b and b→a: equal, or one of them 0 (a one-way road). */
  lanes: [number, number];
  /** Shut to traffic: barriers across both ends (closed), or a street for people on foot. Open if omitted. */
  access?: Exclude<RoadAccess, 'open'>;
  /** A main road: traffic off the others gives way to it (and stops first at a `stop` junction). */
  major?: true;
  /** Speed limit, m/s. */
  speed?: number;
  /** Raised on a deck: a bridge or an overpass (its junctions stay on the ground). */
  deck?: MapDeck;
}

/**
 * A raised road: `height` m up (the deck's road surface), reached by ramps
 * `ramp[0]` m long from the junction at a and `ramp[1]` m from b (each
 * starting where the junction's disc ends). In the file `ramp` is one
 * number for both, and left out for the default (DECK_RAMP_PER_M a metre
 * of height).
 */
export interface MapDeck {
  height: number;
  ramp: [number, number];
}

/** A deck's height, m: low enough over water, high enough to pass a road under (DECK_CLEAR). */
export const DECK_MIN_HEIGHT = 1;
export const DECK_MAX_HEIGHT = 12;
/** Default ramp length per metre of height (about 1 in 7), and the steepest allowed (1 in 4). */
export const DECK_RAMP_PER_M = 7;
export const DECK_STEEPEST = 4;

/**
 * Ground, painted in file order: land (grass), sand on the land under it,
 * water cut out of it (a lake, a bay). Past every shape is the sea. The
 * city's grounds are land too, each with its own look: `paved` (the yards
 * between buildings), `park` (lawn, paths, a flower bed), `plaza` (slabs and
 * a fountain), `carpark` (bays) and `waste` (an empty lot).
 */
export interface MapSurface {
  id: string;
  kind: SurfaceKind;
  /** A closed outline. */
  poly: Pt[];
  /** 0..1: a city ground's variety (whether a park has a basketball court and which half, a waste lot's old slab); left out, seeded. */
  seed?: number;
  /** A gorge's floor, m below the ground (GORGE_MIN_DEPTH to GORGE_DEPTH: a dry creek under a bridge); left out, GORGE_DEPTH. */
  depth?: number;
}
export type SurfaceKind = 'land' | 'sand' | 'water' | UrbanGround | RuralGround | Relief;
export type UrbanGround = 'paved' | 'park' | 'plaza' | 'carpark' | 'waste';
/** The city's grounds, in the order the ground shader numbers them (world/ground.ts LOT_KIND). */
export const URBAN_GROUNDS: readonly UrbanGround[] = ['paved', 'park', 'plaza', 'carpark', 'waste'];
/**
 * The country's grounds (Northridge): on a map with any of them the base
 * land is forest floor, and these lie on it: open woods, meadow, gravel
 * (yards, lots, the mill), packed dirt (farmyards, the quarry). Their
 * order is the rural ground's kind numbers (world/islandField.ts RURAL).
 */
export type RuralGround = 'woods' | 'meadow' | 'gravel' | 'dirt';
export const RURAL_GROUNDS: readonly RuralGround[] = ['woods', 'meadow', 'gravel', 'dirt'];
/**
 * Raised and sunken ground nobody goes on (world/relief.ts): a `mountain`
 * (the ring round a valley, drawn as a height-field skirt, walled at its
 * foot) and a `gorge` (a ravine under a bridge, walled at its rim). A
 * mountain isn't counted in the map's extent, but reaches at most
 * MOUNTAIN_REACH past it.
 */
export type Relief = 'mountain' | 'gorge';
export const RELIEFS: readonly Relief[] = ['mountain', 'gorge'];
/** How far a mountain may reach past the rest of the map, m. */
export const MOUNTAIN_REACH = 400;
/** A gorge's floor, m below the ground: the default (the ravine) and the shallowest (a dry creek). */
export const GORGE_DEPTH = 14;
export const GORGE_MIN_DEPTH = 2;
/** Is this a rural ground or relief (a map with any is drawn as country: world/islandField.ts)? */
export const isRuralKind = (k: SurfaceKind): boolean =>
  (RURAL_GROUNDS as readonly string[]).includes(k) || (RELIEFS as readonly string[]).includes(k);
/** Is this one of the City's grounds? */
export const isUrbanKind = (k: SurfaceKind): boolean => (URBAN_GROUNDS as readonly string[]).includes(k);

/** A named area: what the area card calls it, the District it behaves as. The first outline holding a point wins; outside them all, the nearest. */
export interface MapArea {
  id: string;
  name: string;
  style: District;
  poly: Pt[];
}

export interface MapLot {
  id: string;
  kind: LotKind;
  /** Footprint centre; the front faces (sin rot, cos rot). */
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  /** Palette indices (lowKey.ts WALLS, ROOFS); a city building's are 0 and unused. */
  wall: number;
  roof: number;
  /** The shop sign's name (lowKey.ts SIGNS), if any. */
  sign?: string;
  /** 0..1, small variations (a city building's wall colour). */
  seed: number;
  /**
   * Drawn as the city's buildings (world/cityMesh.ts) in this district's
   * look: walls, windows, roofs and their kit, shopfronts, awnings, neon. Its
   * footprint keeps to a quarter turn. A `building` always has one.
   */
  style?: District;
  /** A city building's stair hut or plant box on the roof: [x, z] from its footprint's north-west corner, [w, d] and height, m; [] for none. Left out, a seeded one or none (world/cityLots.ts). */
  box?: RoofBoxSpec;
}

/** A city lot's roof box: x and z in from the footprint's −x −z corner, its size along x and z, its height, m; or none. */
export type RoofBoxSpec = [x: number, z: number, w: number, d: number, h: number] | [];

export interface MapPad {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  bays: boolean;
}

export interface MapPier {
  id: string;
  x: number;
  z: number;
  rot: number;
  length: number;
  width: number;
  lamp: boolean;
}

export interface MapBoat {
  x: number;
  z: number;
  rot: number;
  length: number;
  paint: number;
}

export interface MapSlip {
  pier: string;
  side: 1 | -1;
  x: number;
  z: number;
  rot: number;
}

export interface MapProp {
  kind: StreetPropKind;
  x: number;
  z: number;
  heading: number;
  scale: number;
  /** Colour of the model's `paint` surfaces ('#rrggbb': a café umbrella's stripes, a vending machine's body), or the model's own. */
  tint?: string;
  /** Studio's mark on a plant of `planting` while it stands among the props (`examples/studio/curbsidePlants.ts`). Not in a file for the game. */
  planted?: true;
}

export interface MapSpot {
  x: number;
  z: number;
  heading: number;
}

/** A parking spot; `archetype`: always this vehicle there (a snowmobile at the ski lodge), else any car, some of the time. */
export interface MapParking extends MapSpot {
  archetype?: string;
}

/** A fountain: it stands in a plaza, its basin there (one to a plaza; world/parkWater.ts). */
export interface MapFountain {
  x: number;
  z: number;
}

/** A lawn sprinkler: `heading` the middle of its sweep (facing (sin, cos)). */
export interface MapSprinkler extends MapSpot {}

export interface MapBay extends MapSpot {}

export interface MapStation extends MapSpot {
  bays: MapBay[];
}

export interface MapPlaces {
  spawn: MapSpot;
  police?: MapStation;
  fire?: MapStation & { frontX: number; frontZ: number };
  hospital?: MapStation & { bayX: number; bayZ: number };
  /** Respray booths: the bay's middle, facing the way a car drives in. Without any, a shop with a car park takes one. */
  sprays?: MapSpot[];
}

export interface MapFile {
  format: typeof MAP_FORMAT;
  version: typeof MAP_VERSION;
  /** Saves are kept per map id. */
  id: string;
  name: string;
  author: string;
  /** Seeds what the game scatters at load (street furniture, clutter, parked cars). */
  seed: number;
  surfaces: MapSurface[];
  areas: MapArea[];
  roads: { nodes: MapNode[]; edges: MapEdge[] };
  lots: MapLot[];
  pads: MapPad[];
  piers: MapPier[];
  boats: MapBoat[];
  slips: MapSlip[];
  props: MapProp[];
  /**
   * The street plants the game adds after its poles and clutter (`districtPlanting.ts`), in place of the town's own.
   * {@link parseMapFile} puts them after the props: a test drive and the road editor have one list.
   */
  planting?: MapProp[];
  /** Park water (world/parkWater.ts): fountains in the plazas, sprinklers on the lawns. */
  fountains: MapFountain[];
  sprinklers: MapSprinkler[];
  /** Cars parked at the start of a life. */
  parking: MapParking[];
  places: MapPlaces;
  /** Hills (`island/terrain.ts`): heights in decimetres every `cell` m. Without it the map is flat. */
  terrain?: MapTerrain;
  /** Activities and story (world/mapContent.ts); a map without any plays as free roam. */
  content: MapContent;
}

export interface MapRead {
  map: MapFile | null;
  problems: string[];
}

const SURFACE_KINDS: readonly SurfaceKind[] = [
  'land',
  'sand',
  'water',
  ...URBAN_GROUNDS,
  ...RURAL_GROUNDS,
  ...RELIEFS,
];
const ROAD_STYLES: readonly RoadKind[] = ['boulevard', 'street', 'lane', 'causeway', 'highway', 'gravel', 'dirt'];
const ROAD_ACCESS: readonly RoadAccess[] = ['open', 'closed', 'pedestrian'];
const CONTROLS: ReadonlyArray<MapNode['control']> = ['signal', 'stop'];
/** A crossing's world id (`city`, `lowkey`): letters, digits and `_.:-`. */
const LINK_ID = /^[A-Za-z0-9_.:-]{1,40}$/;
const LOT_KINDS: readonly LotKind[] = [
  'house',
  'trailer',
  'shop',
  'motel',
  'boathouse',
  'lighthouse',
  'police',
  'fire',
  'hospital',
  'building',
];
const ID = /^[A-Za-z0-9_.-]{1,40}$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Read a map file (text or parsed JSON). Never throws. */
export function parseMapFile(input: unknown): MapRead {
  const problems: string[] = [];
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { map: null, problems: ['not JSON'] };
    }
  }
  if (!isObj(raw) || raw.format !== MAP_FORMAT) return { map: null, problems: ['not a Curbside map'] };
  if (raw.version !== MAP_VERSION)
    return { map: null, problems: [`map version ${String(raw.version)} isn't one this build reads`] };
  const id = typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : null;
  if (!id) return { map: null, problems: ['the map has no usable id'] };

  // A list section: each entry checked, the bad ones dropped with a reason.
  const list = <T>(key: string, cap: number, read: (o: Obj, i: number) => T | string): T[] => {
    const v = raw[key as keyof typeof raw];
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      problems.push(`${key}: not a list`);
      return [];
    }
    if (v.length > cap) problems.push(`${key}: ${v.length} entries, over the cap of ${cap}`);
    const out: T[] = [];
    v.forEach((e, i) => {
      if (!isObj(e)) return void problems.push(`${key}[${i}]: not an object`);
      const r = read(e, i);
      if (typeof r === 'string') problems.push(`${key}[${i}]: ${r}`);
      else out.push(r);
    });
    return out;
  };
  const ids = new Map<string, Set<string>>();
  const fresh = (group: string, v: unknown): string | null => {
    if (typeof v !== 'string' || !ID.test(v)) return null;
    const seen = ids.get(group) ?? new Set<string>();
    ids.set(group, seen);
    if (seen.has(v)) return null;
    seen.add(v);
    return v;
  };
  const pt = (v: unknown): Pt | null =>
    Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1]) ? [v[0], v[1]] : null;
  const pts = (v: unknown, min: number): Pt[] | null => {
    if (!Array.isArray(v) || v.length < min || v.length > MAP_LIMITS.polyPoints) return null;
    const out: Pt[] = [];
    for (const p of v) {
      const q = pt(p);
      if (!q) return null;
      out.push(q);
    }
    return out;
  };
  const spot = (o: unknown): MapSpot | null =>
    isObj(o) && num(o.x) && num(o.z) && num(o.heading) ? { x: o.x, z: o.z, heading: o.heading } : null;
  const nums = (o: Obj, keys: readonly string[]): string | null => {
    for (const k of keys) if (!num(o[k])) return `${k} isn't a number`;
    return null;
  };

  const surfaces = list<MapSurface>('surfaces', MAP_LIMITS.surfaces, (o) => {
    const sid = fresh('surface', o.id);
    if (!sid) return 'missing or repeated id';
    if (!SURFACE_KINDS.includes(o.kind as SurfaceKind)) return `unknown kind ${String(o.kind)}`;
    const poly = pts(o.poly, 3);
    if (!poly) return 'poly needs 3 or more [x, z] points';
    const surface: MapSurface = { id: sid, kind: o.kind as SurfaceKind, poly };
    if (o.seed !== undefined) {
      if (!num(o.seed) || o.seed < 0 || o.seed > 1)
        problems.push(`surfaces ${sid}: seed must be 0 to 1 (left out)`);
      else surface.seed = o.seed;
    }
    if (o.depth !== undefined) {
      if (o.kind !== 'gorge' || !num(o.depth) || o.depth < GORGE_MIN_DEPTH || o.depth > GORGE_DEPTH)
        problems.push(`surfaces ${sid}: depth is a gorge's, ${GORGE_MIN_DEPTH} to ${GORGE_DEPTH} m (left out)`);
      else surface.depth = o.depth;
    }
    return surface;
  });

  const areas = list<MapArea>('areas', MAP_LIMITS.areas, (o) => {
    const aid = fresh('area', o.id);
    if (!aid) return 'missing or repeated id';
    if (typeof o.name !== 'string' || !o.name.trim()) return 'no name';
    if (!(DISTRICTS as readonly string[]).includes(o.style as string)) return `unknown style ${String(o.style)}`;
    const poly = pts(o.poly, 3);
    if (!poly) return 'poly needs 3 or more [x, z] points';
    return { id: aid, name: o.name.trim().slice(0, 30), style: o.style as District, poly };
  });

  const roadsRaw = isObj(raw.roads) ? raw.roads : {};
  const nodesIn = Array.isArray(roadsRaw.nodes) ? roadsRaw.nodes : [];
  const edgesIn = Array.isArray(roadsRaw.edges) ? roadsRaw.edges : [];
  const nodes: MapNode[] = [];
  nodesIn.slice(0, MAP_LIMITS.nodes).forEach((o, i) => {
    if (!isObj(o)) return void problems.push(`roads.nodes[${i}]: not an object`);
    const nid = fresh('node', o.id);
    if (!nid) return void problems.push(`roads.nodes[${i}]: missing or repeated id`);
    if (!num(o.x) || !num(o.z)) return void problems.push(`roads.nodes[${i}]: x, z must be numbers`);
    const n: MapNode = { id: nid, x: o.x, z: o.z };
    if (CONTROLS.includes(o.control as MapNode['control'])) n.control = o.control as MapNode['control'];
    else if (o.control !== undefined)
      problems.push(`roads.nodes[${i}]: unknown control ${String(o.control)} (left without)`);
    if (o.barrier === true) n.barrier = true;
    if (o.link !== undefined) {
      if (typeof o.link === 'string' && LINK_ID.test(o.link) && n.barrier) n.link = o.link;
      else problems.push(`roads.nodes[${i}]: a link needs a world id on a barrier dead end (left without)`);
    }
    nodes.push(n);
  });
  if (nodesIn.length > MAP_LIMITS.nodes) problems.push(`roads.nodes: over the cap of ${MAP_LIMITS.nodes}`);
  const nodeIds = ids.get('node') ?? new Set<string>();
  const edges: MapEdge[] = [];
  edgesIn.slice(0, MAP_LIMITS.edges).forEach((o, i) => {
    const where = `roads.edges[${i}]`;
    if (!isObj(o)) return void problems.push(`${where}: not an object`);
    const eid = fresh('edge', o.id);
    if (!eid) return void problems.push(`${where}: missing or repeated id`);
    if (typeof o.a !== 'string' || !nodeIds.has(o.a) || typeof o.b !== 'string' || !nodeIds.has(o.b))
      return void problems.push(`${where}: a and b must be node ids`);
    if (o.a === o.b && !Array.isArray(o.via)) return void problems.push(`${where}: a loop needs via points`);
    if (!ROAD_STYLES.includes(o.style as RoadKind))
      return void problems.push(`${where}: unknown style ${String(o.style)}`);
    const bad = nums(o, ['width']);
    if (bad || (o.width as number) <= 0) return void problems.push(`${where}: width must be a positive number`);
    const lanes =
      Array.isArray(o.lanes) &&
      o.lanes.length === 2 &&
      o.lanes.every((n) => Number.isInteger(n) && n >= 0 && n <= 4)
        ? (o.lanes as [number, number])
        : null;
    // The same both ways, or one way only ([n, 0] a→b, [0, n] b→a).
    if (!lanes || lanes[0] + lanes[1] === 0 || (lanes[0] !== lanes[1] && lanes[0] !== 0 && lanes[1] !== 0)) {
      return void problems.push(`${where}: lanes must be [n, n] or one way [n, 0] / [0, n], n 1 to 4`);
    }
    if (o.access !== undefined && !ROAD_ACCESS.includes(o.access as RoadAccess))
      return void problems.push(`${where}: unknown access ${String(o.access)}`);
    const via = o.via === undefined ? undefined : pts(o.via, 1);
    if (via === null) return void problems.push(`${where}: via must be [x, z] points`);
    const e: MapEdge = {
      id: eid,
      a: o.a,
      b: o.b,
      style: ROAD_STYLES[ROAD_STYLES.indexOf(o.style as RoadKind)],
      width: o.width as number,
      lanes,
    };
    if (via) e.via = via;
    if (num(o.median) && o.median > 0) e.median = o.median;
    if (num(o.speed) && o.speed > 0) e.speed = o.speed;
    if (o.access === 'closed' || o.access === 'pedestrian') e.access = o.access;
    if (o.major === true) e.major = true;
    if (o.deck !== undefined) {
      const deck = readDeck(o.deck);
      if (typeof deck === 'string') problems.push(`${where}: ${deck} (left on the ground)`);
      else e.deck = deck;
    }
    edges.push(e);
  });
  if (edgesIn.length > MAP_LIMITS.edges) problems.push(`roads.edges: over the cap of ${MAP_LIMITS.edges}`);
  // A deck's ramps must fit between its junctions' discs (as the road graph sizes them).
  const disc = new Map<string, number>();
  const degree0 = new Map<string, number>();
  for (const e of edges) {
    for (const n of [e.a, e.b]) {
      degree0.set(n, (degree0.get(n) ?? 0) + 1);
      disc.set(n, Math.max(disc.get(n) ?? 0, e.width / 2));
    }
  }
  const radius = (n: string) => ((degree0.get(n) ?? 0) > 1 ? (disc.get(n) ?? 0) + 2 : 0);
  for (const e of edges) {
    if (!e.deck) continue;
    const room = curveLength(nodes, e) - radius(e.a) - radius(e.b);
    if (e.deck.ramp[0] + e.deck.ramp[1] > room) {
      problems.push(
        `roads.edges ${e.id}: the deck's ramps (${e.deck.ramp[0] + e.deck.ramp[1]} m) don't fit its ${Math.max(0, Math.round(room))} m between the junctions (left on the ground)`,
      );
      delete e.deck;
    }
  }
  // Kept, but worth saying: traffic down a one-way road into a dead end has nowhere to go.
  const degree = new Map<string, number>();
  for (const e of edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  for (const e of edges) {
    if (e.lanes[0] === e.lanes[1] || e.access) continue;
    if (degree.get(e.a) === 1 || degree.get(e.b) === 1)
      problems.push(`roads.edges ${e.id}: a one-way road to a dead end (traffic can't turn round there)`);
  }

  const lots = list<MapLot>('lots', MAP_LIMITS.lots, (o) => {
    const lid = fresh('lot', o.id);
    if (!lid) return 'missing or repeated id';
    if (!LOT_KINDS.includes(o.kind as LotKind)) return `unknown kind ${String(o.kind)}`;
    const style = (DISTRICTS as readonly unknown[]).includes(o.style) ? (o.style as District) : undefined;
    if (o.style !== undefined && !style) return `unknown style ${String(o.style)}`;
    if (o.kind === 'building' && !style) return 'a building needs a style';
    // A city building's palette is its district's: wall and roof may be left out.
    const bad = nums(
      o,
      style ? ['x', 'z', 'rot', 'w', 'd', 'h', 'seed'] : ['x', 'z', 'rot', 'w', 'd', 'h', 'wall', 'roof', 'seed'],
    );
    if (bad) return bad;
    if (!((o.w as number) > 0 && (o.d as number) > 0 && (o.h as number) > 0)) return 'w, d and h must be positive';
    const l: MapLot = {
      id: lid,
      kind: LOT_KINDS[LOT_KINDS.indexOf(o.kind as LotKind)],
      x: o.x as number,
      z: o.z as number,
      rot: o.rot as number,
      w: o.w as number,
      d: o.d as number,
      h: o.h as number,
      wall: num(o.wall) ? o.wall : 0,
      roof: num(o.roof) ? o.roof : 0,
      seed: o.seed as number,
    };
    if (typeof o.sign === 'string' && o.sign.length > 0) l.sign = o.sign.slice(0, 24);
    if (style) l.style = DISTRICTS[DISTRICTS.indexOf(style)];
    const box = o.box;
    if (style && Array.isArray(box) && box.length === 0) l.box = [];
    else if (
      style &&
      Array.isArray(box) &&
      box.length === 5 &&
      box.every((v) => num(v)) &&
      box[2] > 0 &&
      box[3] > 0 &&
      box[4] > 0
    )
      l.box = box.slice() as RoofBoxSpec;
    return l;
  });
  const pads = list<MapPad>(
    'pads',
    MAP_LIMITS.pads,
    (o) =>
      nums(o, ['x', 'z', 'rot', 'w', 'd']) ?? {
        x: o.x as number,
        z: o.z as number,
        rot: o.rot as number,
        w: o.w as number,
        d: o.d as number,
        bays: o.bays === true,
      },
  );
  const piers = list<MapPier>('piers', MAP_LIMITS.pads, (o) => {
    const pid = fresh('pier', o.id);
    if (!pid) return 'missing or repeated id';
    return (
      nums(o, ['x', 'z', 'rot', 'length', 'width']) ?? {
        id: pid,
        x: o.x as number,
        z: o.z as number,
        rot: o.rot as number,
        length: o.length as number,
        width: o.width as number,
        lamp: o.lamp === true,
      }
    );
  });
  const pierIds = ids.get('pier') ?? new Set<string>();
  const boats = list<MapBoat>(
    'boats',
    MAP_LIMITS.pads,
    (o) =>
      nums(o, ['x', 'z', 'rot', 'length', 'paint']) ?? {
        x: o.x as number,
        z: o.z as number,
        rot: o.rot as number,
        length: o.length as number,
        paint: o.paint as number,
      },
  );
  const slips = list<MapSlip>('slips', MAP_LIMITS.pads, (o) => {
    if (typeof o.pier !== 'string' || !pierIds.has(o.pier)) return 'pier must be a pier id';
    if (o.side !== 1 && o.side !== -1) return 'side must be 1 or -1';
    return (
      nums(o, ['x', 'z', 'rot']) ?? {
        pier: o.pier,
        side: o.side,
        x: o.x as number,
        z: o.z as number,
        rot: o.rot as number,
      }
    );
  });
  const readProp = (o: Obj): MapProp | string => {
    if (!(STREET_PROP_KINDS as readonly string[]).includes(o.kind as string))
      return `unknown kind ${String(o.kind)}`;
    // The kinds list's own string, not the file's copy (thousands of props share a few kinds).
    const prop: MapProp = {
      kind: STREET_PROP_KINDS[STREET_PROP_KINDS.indexOf(o.kind as StreetPropKind)],
      x: o.x as number,
      z: o.z as number,
      heading: o.heading as number,
      scale: num(o.scale) && o.scale > 0 ? o.scale : 1,
    };
    if (typeof o.tint === 'string' && /^#[0-9a-f]{6}$/i.test(o.tint)) prop.tint = o.tint.toLowerCase();
    return nums(o, ['x', 'z', 'heading']) ?? prop;
  };
  const props = list<MapProp>('props', MAP_LIMITS.props, readProp);
  props.push(...list<MapProp>('planting', MAP_LIMITS.props - props.length, readProp));
  const parking = list<MapParking>('parking', MAP_LIMITS.pads, (o) => {
    const s: MapParking | null = spot(o);
    if (!s) return 'x, z, heading must be numbers';
    if (isObj(o) && typeof o.archetype === 'string' && /^[a-z_]{1,24}$/.test(o.archetype))
      s.archetype = o.archetype;
    return s;
  });
  const fountains = list<MapFountain>(
    'fountains',
    MAP_LIMITS.fountains,
    (o) => nums(o, ['x', 'z']) ?? { x: o.x as number, z: o.z as number },
  );
  const sprinklers = list<MapSprinkler>(
    'sprinklers',
    MAP_LIMITS.sprinklers,
    (o) => spot(o) ?? 'x, z, heading must be numbers',
  );

  const placesRaw = isObj(raw.places) ? raw.places : {};
  const spawn = spot(placesRaw.spawn);
  if (!spawn) return { map: null, problems: [...problems, 'places.spawn: the map needs a spawn'] };
  const places: MapPlaces = { spawn };
  const station = (key: string): MapStation | null => {
    const o = placesRaw[key];
    if (o === undefined) return null;
    const s = spot(o);
    if (!s || !isObj(o)) return (void problems.push(`places.${key}: x, z, heading must be numbers`), null);
    const bays = Array.isArray(o.bays) ? o.bays.map(spot).filter((b): b is MapSpot => b !== null) : [];
    return { ...s, bays };
  };
  const police = station('police');
  if (police) places.police = police;
  const fire = station('fire');
  const fireRaw = placesRaw.fire;
  if (fire && isObj(fireRaw)) {
    if (num(fireRaw.frontX) && num(fireRaw.frontZ))
      places.fire = { ...fire, frontX: fireRaw.frontX, frontZ: fireRaw.frontZ };
    else problems.push('places.fire: frontX, frontZ must be numbers');
  }
  const hospital = station('hospital');
  const hosRaw = placesRaw.hospital;
  if (hospital && isObj(hosRaw)) {
    if (num(hosRaw.bayX) && num(hosRaw.bayZ))
      places.hospital = { ...hospital, bayX: hosRaw.bayX, bayZ: hosRaw.bayZ };
    else problems.push('places.hospital: bayX, bayZ must be numbers');
  }

  if (placesRaw.sprays !== undefined) {
    const sprays = Array.isArray(placesRaw.sprays) ? placesRaw.sprays.map(spot) : [];
    if (!Array.isArray(placesRaw.sprays) || sprays.some((s) => !s))
      problems.push('places.sprays: each needs x, z, heading');
    const ok = sprays.filter((s): s is MapSpot => s !== null);
    if (ok.length) places.sprays = ok.slice(0, 8);
  }

  const map: MapFile = {
    format: MAP_FORMAT,
    version: MAP_VERSION,
    id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : id,
    author: typeof raw.author === 'string' ? raw.author.slice(0, 60) : '',
    seed: num(raw.seed) ? Math.floor(raw.seed) : 1,
    surfaces,
    areas,
    roads: { nodes, edges },
    lots,
    pads,
    piers,
    boats,
    slips,
    props,
    fountains,
    sprinklers,
    parking,
    places,
    content: parseContent(raw.content, problems),
  };
  if (raw.terrain !== undefined) {
    const t = readTerrain(raw.terrain);
    if (typeof t === 'string') problems.push(`terrain: ${t}`);
    else map.terrain = t;
  }
  const ext = mapExtent(map);
  if (ext.maxX - ext.minX > MAP_MAX_EXTENT || ext.maxZ - ext.minZ > MAP_MAX_EXTENT) {
    return {
      map: null,
      problems: [
        ...problems,
        `the map is ${Math.round(ext.maxX - ext.minX)} × ${Math.round(ext.maxZ - ext.minZ)} m, over ${MAP_MAX_EXTENT} × ${MAP_MAX_EXTENT}`,
      ],
    };
  }
  // Mountains past the rest of the map: at most MOUNTAIN_REACH out (the ground and its field cover no further).
  map.surfaces = map.surfaces.filter((s) => {
    if (s.kind !== 'mountain') return true;
    const out = s.poly.some(
      ([x, z]) =>
        x < ext.minX - MOUNTAIN_REACH ||
        x > ext.maxX + MOUNTAIN_REACH ||
        z < ext.minZ - MOUNTAIN_REACH ||
        z > ext.maxZ + MOUNTAIN_REACH,
    );
    if (out)
      problems.push(`surfaces ${s.id}: a mountain reaches more than ${MOUNTAIN_REACH} m past the map (left out)`);
    return !out;
  });
  return { map, problems };
}

/** The land's heights as read: all there, whole decimetres, no higher than a kilometre. */
function readTerrain(v: unknown): MapTerrain | string {
  if (!isObj(v)) return 'must be an object';
  const { cell, minX, minZ, cols, rows, heights } = v;
  if (!num(cell) || !num(minX) || !num(minZ) || !num(cols) || !num(rows)) return 'cell, minX, minZ, cols, rows must be numbers';
  if (cell < 8 || cell > 64) return 'cell must be 8 to 64 m';
  if (cols < 2 || rows < 2 || cols % 1 || rows % 1 || cols * rows > MAP_LIMITS.terrain) return `cols × rows must be whole, two of each at least, ${MAP_LIMITS.terrain} at most`;
  if (!Array.isArray(heights) || heights.length !== cols * rows) return `needs ${cols * rows} heights`;
  if (!heights.every((h) => num(h) && Math.abs(h) <= 10000)) return 'heights must be numbers, in decimetres';
  const out: MapTerrain = { cell, minX, minZ, cols, rows, heights: heights.map((h: number) => Math.round(h)), ...(v.sea === true ? { sea: true } : {}) };
  if (v.yards !== undefined) {
    if (!Array.isArray(v.yards) || v.yards.length > MAP_LIMITS.yards) return `yards must be a list, ${MAP_LIMITS.yards} at most`;
    const yards: { x: number; z: number; rot: number; w: number; d: number }[] = [];
    for (const y of v.yards) {
      if (!isObj(y) || !num(y.x) || !num(y.z) || !num(y.rot) || !num(y.w) || !num(y.d) || y.w <= 0 || y.d <= 0) return 'each yard needs x, z, rot, w and d';
      yards.push({ x: y.x, z: y.z, rot: y.rot, w: y.w, d: y.d });
    }
    out.yards = yards;
  }
  if (v.spans === undefined) return out;
  if (!Array.isArray(v.spans) || v.spans.length > MAP_LIMITS.spans) return `spans must be a list, ${MAP_LIMITS.spans} at most`;
  const spans: MapTerrainSpan[] = [];
  for (const s of v.spans) {
    const pt = (p: unknown): p is Pt => Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1]);
    if (!isObj(s) || typeof s.id !== 'string' || !pt(s.from) || !pt(s.to) || !num(s.width) || s.width < 1 || s.width > 60) return 'each span needs id, from, to and a width of 1 to 60 m';
    if (s.y !== undefined && !pt(s.y)) return `span ${s.id}: y must be two heights, m`;
    if (s.rise !== undefined && !(num(s.rise) && Math.abs(s.rise) <= 20)) return `span ${s.id}: rise must be 20 m at most`;
    spans.push({ id: s.id, from: [s.from[0], s.from[1]], to: [s.to[0], s.to[1]], width: s.width, ...(s.y ? { y: [s.y[0], s.y[1]] } : {}), ...(s.rise ? { rise: s.rise as number } : {}) });
  }
  return { ...out, spans };
}

/** A deck as read: height in range, ramps (one number or [a, b]; default DECK_RAMP_PER_M × height) no steeper than DECK_STEEPEST. */
function readDeck(v: unknown): MapDeck | string {
  if (!isObj(v) || !num(v.height)) return 'deck needs a height';
  const h = v.height;
  if (h < DECK_MIN_HEIGHT || h > DECK_MAX_HEIGHT)
    return `deck height must be ${DECK_MIN_HEIGHT} to ${DECK_MAX_HEIGHT} m`;
  const r = v.ramp;
  const ramp: [number, number] | null =
    r === undefined
      ? [h * DECK_RAMP_PER_M, h * DECK_RAMP_PER_M]
      : num(r)
        ? [r, r]
        : Array.isArray(r) && r.length === 2 && num(r[0]) && num(r[1])
          ? [r[0], r[1]]
          : null;
  if (!ramp) return 'deck ramp must be a number or [a, b]';
  if (Math.min(ramp[0], ramp[1]) < h * DECK_STEEPEST)
    return `deck ramps must be ${h * DECK_STEEPEST} m or longer (1 in ${DECK_STEEPEST} at the steepest)`;
  return { height: h, ramp };
}

/** Roughly how long an edge's centreline is (through its via points), m: for the ramps' fit. */
function curveLength(nodes: readonly MapNode[], e: MapEdge): number {
  const a = nodes.find((n) => n.id === e.a)!;
  const b = nodes.find((n) => n.id === e.b)!;
  const pts: Pt[] = [[a.x, a.z], ...(e.via ?? []), [b.x, b.z]];
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return len;
}

/** What the map covers: its land (not water or mountains), roads and lots (no margin), m. */
export function mapExtent(map: MapFile): { minX: number; minZ: number; maxX: number; maxZ: number } {
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  const add = (x: number, z: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };
  for (const s of map.surfaces)
    if (s.kind !== 'water' && s.kind !== 'mountain') for (const [x, z] of s.poly) add(x, z);
  for (const n of map.roads.nodes) add(n.x, n.z);
  for (const e of map.roads.edges) for (const [x, z] of e.via ?? []) add(x, z);
  for (const l of map.lots) add(l.x, l.z);
  add(map.places.spawn.x, map.places.spawn.z);
  return { minX, minZ, maxX, maxZ };
}
