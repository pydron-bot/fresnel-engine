/**
 * What makes one of Curbside's maps itself. Each map is one file here (`places/<id>.ts`) holding a {@link CurbsidePlace};
 * the rest of the game asks the registry (`places/index.ts`) and never tests a map's name. Geometry (roads, lots, props,
 * jobs) stays in the map's JSON, which the Studio edits. docs/curbside-places.md walks through adding one.
 */
import type { CurbsideEvent } from '../events/types';
import type { AgxGradeTuning, CollisionWorld, LifeCycleSpawns, QualityTier, Rest, SkyKey } from '../../../src/index';
import type { CityMapFile, TrafficProfile } from '../../../src/kits/urban/index';
import type { PlaceFoliage } from '../foliage/plan';
import type { HarbourInput, Pier } from '../harbour';
import type { RoadGraph } from '../island/roadGraph';
import type { BarkBank } from '../citizensAndGangs';
import type { HauntSound, Place as SoundPlace } from '../citySounds';
import type { ScorePlace } from '../music/places';
import type { NightRoute } from '../nightCircuit';
import type { CurbsideTrafficArchetype } from '../trafficProfile';
import type { MapProp } from '../workshop/mapFile';
import type { CurbsideMapId } from './ids';

export interface CurbsideMapMeta {
  id: CurbsideMapId;
  name: string;
  tagline: string;
  defaultHour: number;
  hasWater: boolean;
  waterLevel: number;
  hasSnow: boolean;
  hasShark: boolean;
  crossingTo?: { targetMap: CurbsideMapId; label: string; x: number; z: number }[];
}

/** The title screen's entry for a place. */
export interface PlaceTitle {
  /** Its row among the maps. */
  order: number;
  /** Off the title's list (still opened by address and from the Studio). */
  hidden?: boolean;
  /** As in "welcome to …". */
  place: string;
  /** Under its name on the button that goes there, and from particular places. */
  sub: string;
  subFrom?: Partial<Record<CurbsideMapId, string>>;
  icon: 'sun' | 'peak' | 'map';
  /** Under OBSERVE and STREET DETAIL when it is the map being played. */
  observe: string;
  detail: string;
}

/** What the sky dome draws beyond sun, stars, cloud and storm (`island/sky.ts`). */
export interface PlaceSky {
  /**
   * The light show: a red reef dusk, an aurora at night (`island/aurora.ts`: curtains over the north, -Z, and east, that also
   * tint the light on the ground), or meteors.
   */
  show?: 'reef-dusk' | 'aurora' | 'meteors';
  /** Far from any town's light: many more stars, the Milky Way, and clouds that thin out at night. */
  dark?: boolean;
  /** How much of its night sky's own light is left where the frame is graded, 0..1 (all of it): less, and the lights under it carry the night. */
  night?: number;
  /** Hills round the horizon, or snow-capped mountains. */
  ridges?: 'hills' | 'alpine';
  /** Buildings round the horizon: how much of them stands at each bearing (0..1), and chimneys with red lamps. */
  skyline?: { coast(bearing: number): number; chimneys?: boolean };
  /** Which of the engine's cloud looks drifts over in fair weather. */
  clouds: 'Fair-weather cumulus' | 'Layered stratus';
}

export interface PlaceLook {
  /** The light by the hour, and the grade over it. */
  keys: readonly SkyKey[];
  grade: Readonly<AgxGradeTuning>;
  sky: PlaceSky;
  /** The farthest anything is drawn from the street, m (400). The fog should be done by then. */
  view?: number;
  /** The last word on the frame's fog (its colour, near and far), after the hour and the weather have set it. */
  air?(fog: { color: { r: number; g: number; b: number }; near: number; far: number }, sky: { hour: number; mist: number }): void;
}

export interface PlaceGround {
  /** The land under everything: a meadow or a forest floor. Null: paved, with yards. */
  biome: 'meadow' | 'forest' | null;
  /** Roads that bend (`via` points): the map builder's own centre lines follow them. */
  bends: boolean;
  /** Cut every bending road into short straights for traffic, not only the bridges'. */
  shapeRoads?: boolean;
  /** Mountains in relief from the map's `mountain` areas, in place of the builder's flat ones. */
  relief?: boolean;
  /** Some of its roads lie over one another beside their junctions (`islandPaving.ts`, `Builder.steps`). */
  roadsOverlap?: boolean;
  /** Its builder makes the causeways (`PlaceKit`): decks, parapets, feet and lamps. */
  ownCauseways?: boolean;
  /** Working docks: concrete slabs on the paving, ballast beside it and a grey-green channel. */
  quay?: boolean;
  /** Stains, cracks and old paint are laid on its streets and walls (`streetDecals.ts`). */
  marks?: boolean;
  /** What tires and feet press into, away from the streets (left out: grass), and how damp it is in dry weather, 0 … 1. */
  tracks?: { kind: 'sand' | 'gravel' | 'grass'; damp?: number };
  /** The offshore sea: how steep its chop is, its deep and shallow colours, and optional StormSea tuning. */
  sea: {
    chop: number;
    deep: number;
    shallow: number;
    bottom?: number;
    calmBase?: number;
    waveScale?: number;
    deepLerp?: number;
    surfScale?: number;
    facetScale?: number;
    shelter?: number;
  };
}

export interface PlaceBuildings {
  /** The place's own kit draws every lot and pier (`PlaceKit`): no walls, roofs, awnings or decks but its. */
  kit?: boolean;
  /** Where the kit lays the planks of the map's piers, m; left out: where the map builder has them (`DECK_TOP`). */
  deck?: number;
  /** City blocks: the map builder draws the lots (at their full heights), and cameras see through them. */
  blocks: boolean;
  /** Paints for the walls of plain lots (left out: the pastel set, or the country set on a country map). */
  walls?: readonly string[];
  /** Brick, stone and concrete between the paint. */
  masonry?: boolean;
  /** Which lots get a pitched roof: all, the older districts' or none. */
  pitched: 'all' | 'old' | 'none';
  /** Shops' striped awnings. */
  awnings: boolean;
  /** False: no blinking beacons on the station's and the hospital's roofs. */
  beacons?: boolean;
  /** Its respray shop has a front and a sign of its own: only the ring on the ground marks the bay. */
  ownSpray?: boolean;
  /** Modelled shopfronts. */
  fronts?: 'neon' | 'port';
}

export interface PlaceStreets {
  traffic: TrafficProfile;
  /** Metres of road per moving car, where the roads can't take a full load. */
  metresPerCar: number;
  /** What it always has one of on the road. */
  always: readonly CurbsideTrafficArchetype[];
}

export interface PlaceLife {
  /** Mountain country: its herds roam, and the busy streets' scenes stay away. */
  wild: boolean;
  /** The blackout job (`lightsOut.ts`): its districts and substations are the City's. */
  lightsOut?: boolean;
  /** Beach clothes. */
  beachwear?: boolean;
  /** Carved models on trial here (`?visit=1`, web page only): a worker on his round, his dog and a cannon. */
  visitors?: boolean;
  /** Scenes only this place has (`livingCity.ts`). */
  scenes?: readonly ('plough' | 'hunters')[];
  /** Who comes down to the water. */
  waterside: readonly ('angler' | 'beach')[];
  /** Crews work the piers. */
  docks?: boolean;
  /** Where a ranger stands by day. (Hikers go by the map's own trails: `trailLines`.) */
  posts?: readonly { x: number; z: number; heading: number }[];
  /** Said only here, beside what people say everywhere. */
  barks?: BarkBank;
  /** The share of the planes over it that are water bombers. */
  bombers?: number;
  /** Things that can happen only here, beside `events/catalogue.ts`'s. docs/curbside-events.md */
  events?: readonly CurbsideEvent[];
}

export interface PlaceAir {
  /** What it sounds like (`citySounds.ts`). */
  sound: SoundPlace;
  /** Falling water, how far it carries, m, and the running water (by its surfaces' ids) heard from its banks. */
  falls?: { x: number; z: number; reach: number };
  brooks?: readonly string[];
  /** Where something is always going on, and the hours it does (all day when left out; `to` may be past midnight): the nearest of each kind is heard. `reach`: how wide it is, m. */
  haunts?: readonly { sound: HauntSound; x: number; z: number; reach?: number; from?: number; to?: number; gain?: number }[];
  /** A sound pack only this place needs. */
  pack?: string;
  /** Its theme in the score (`music/places.ts`): its own, or the one it is nearest in spirit. */
  score: ScorePlace;
  /** The share of its showers that fall as snow. */
  snowShare: number;
  /** What closes in at the end of a road out. */
  mist: 'sea' | 'mountain';
  /** The leaves in its wind, by colour, in place of a street's litter. */
  leaves?: readonly number[];
  /** Steam from the street grates. */
  steam?: boolean;
  /** What shows of it at night from the end of a road that leads to it. */
  afar: 'towers' | 'beach' | 'hills';
}

/** The After Hours series: three contracts, and the poster over them. */
export interface PlaceAfterHours {
  label: string;
  legend: string;
  /** The poster's landscape, as SVG in a 260 × 245 box, over the shared dusk disc. */
  art: string;
  /** The poster's and the drive readout's colours (left out: the City's). */
  palette?: Readonly<Record<'ink' | 'glow' | 'neon' | 'gold' | 'dusk', string>>;
  hour: number;
  routes: readonly NightRoute[];
  /** The night sky of towers and searchlights (`afterHours.ts`). */
  skyline?: boolean;
}

export interface Spot { x: number; z: number; heading: number }
/** An arch over a road into a district, and the low planting at its feet. */
export interface DistrictSite { x: number; z: number; heading: number; label: string; accent: string; base: string }
export interface PlaceDistricts {
  /** The arch and plant models in `landmarks.glb`, and half the arch's span. */
  kit: { arch: 'City' | 'Key' | 'Ridge' | 'Lake'; plant: 'Heath' | 'Rushes' | 'Yucca'; halfSpan: number };
  /** Distances in metres. The two posts of each stand 74 cm past the road. */
  sites: readonly DistrictSite[];
  /** Low planting besides the arches' own. */
  beds?(): { x: number; z: number; scale: number }[];
  /** Props planted in the Studio after the map file was made. Its own props keep their places in the list before them. */
  planting?: readonly (Omit<MapProp, 'kind'> & { kind: string })[];
}

/** What a place builds that no other has. Loaded with the map, so the others never pay for it. */
export interface PlaceKit {
  group?: import('three').Object3D;
  /** The models are in. */
  ready?: Promise<unknown>;
  update?(time: number, night: number, x: number, z: number): void;
  /** What draws only what the camera looks towards (`instanceCuller.follow`). */
  views?: readonly Pick<import('../../../src/world/indexBatch').IndexBatch, 'view'>[];
  /** The ground it built on: nothing is planted there. */
  stands?: readonly { x: number; z: number; w: number; d: number; rot: number }[];
  /** The ground it paved, where no lawn or wood grows. */
  paved?(x: number, z: number): boolean;
  /** What shines in a wet street or on the water: packed as the engine's `packNeonSources` packs them, and where it can be seen in them. */
  neon?: { sources: Float32Array; wet(x: number, z: number): boolean; /** What shines there without rain, 0..1. */ wetAt?(x: number, z: number): number; /** How brightly, beside the City's (1). */ bright?: number };
  /** Land it laid over the map's (a hill over a tunnel): how high at (x, z), m. What grows there grows on top. */
  over?(x: number, z: number): number;
  dispose(): void;
}
export interface PlaceKitContext {
  /** Where it goes in the scene. */
  parent: import('three').Group;
  map: CityMapFile;
  tier: QualityTier;
  collision?: CollisionWorld;
  /** The hills, and the woods as they look from afar, on a map in relief. */
  lift?: import('../../../src/kits/urban/index').WorldLift | null;
  canopy?: import('../island/mountainLand').Canopy | null;
  /** Its roads, and where its coast and sand are, as the ground was made from them. */
  graph: import('../island/roadGraph').RoadGraph;
  field: import('../island/islandField').IslandField;
  /** False on a map someone edited: leave out what is tied to the published streets. */
  authored: boolean;
  /** Called between the pieces of what it loads (`inSteps`); what it returns is waited for. */
  rest?: Rest;
}

export interface CurbsidePlace {
  id: CurbsideMapId;
  /** Its short name on boards and lists, and its full one. */
  names: { short: string; full: string };
  meta: Omit<CurbsideMapMeta, 'id'>;
  title: PlaceTitle;
  /** The jobs that open the title's extras and the side modes (null: open from the start). */
  story: { openingJob: string | null; sideModesAfter: string | null };
  look: PlaceLook;
  ground: PlaceGround;
  buildings: PlaceBuildings;
  streets: PlaceStreets;
  life: PlaceLife;
  air: PlaceAir;
  afterHours: PlaceAfterHours;
  districts: PlaceDistricts;
  /** What grows here (left out: the map file's plants as the prop models draw them). docs/curbside-places.md */
  foliage?: PlaceFoliage;
  /** Its replay board (`examples/replay`): the ground (an island's: the sea) and the roofs. */
  board: { ground: string; roof: number };
  /** Where the player wakes: the safe house, the station steps and the hospital's. */
  spawns: Readonly<LifeCycleSpawns>;
  /** Where a new game's car starts instead of at the map file's spawn, for as long as that is `insteadOf`: a spawn someone moved wins ({@link startOf}). */
  start?: Spot & { insteadOf: Spot };
  /** Where the first jobs of a new game lead by road, if not down the first road of its list (`travel/links.ts`). */
  firstRoadTo?: CurbsideMapId;
  /** The bay that buys listed cars. */
  exportBay?: { x: number; z: number };
  /** Parks with modelled lawns, paths and fountains, and planted boulevards. */
  parks?: boolean;
  /** Its props include `forest.glb`'s. */
  forestProps?: boolean;
  /** Its log piles' cut ends are weathered: the model's fresh wood is glaring in low sun. */
  weatheredLogs?: boolean;
  /** Low Key's flame trees among the yards' and medians' palms. */
  flameTrees?: boolean;
  /** Piers and boats at their moorings that its kit draws and the map file doesn't know. */
  waterside?(map: CityMapFile, graph: RoadGraph): Pick<HarbourInput, 'solids'> & { piers: readonly Pier[] };
  kit?(): Promise<(ctx: PlaceKitContext) => PlaceKit | null | import('../../../src/index').Steps<PlaceKit | null>>;
}
