// Curbside 0.74.1 map reader, adapted to Fresnel. Validate imported maps before loading the game.
import type { MapJobDef as MissionDef, DialogueLine } from '../missions';
import { ALL_VEHICLE_ARCHETYPES as ARCHETYPES } from '../vehicles';
type VehicleArchetype = (typeof ARCHETYPES)[number];
type MissionArc = 'main' | 'night';
type Snap = 'kerb' | 'lane' | 'pavement';
export const DISTRICTS = ['downtown', 'oldtown', 'arts', 'industrial', 'residential'] as const;
export type District = (typeof DISTRICTS)[number];
const BODY_KINDS = [
  'player',
  'player_f',
  'ped_slim',
  'ped_stocky',
  'ped_coat',
  'cop',
  'vex',
  'tuna',
  'pike',
] as const;
type BodyKind = (typeof BODY_KINDS)[number];
const FRENZY_GOALS = [
  'knockdown',
  'wreck',
  'drift',
  'nearMiss',
  'carjack',
  'hitAndRun',
  'smash',
  'combo',
] as const;
type FrenzyGoal = (typeof FRENZY_GOALS)[number];
export const WEAPON_KINDS = [
  'pistol',
  'smg',
  'shotgun',
  'grenade',
  'molotov',
  'rocket',
  'horn',
  'taser',
  'stinger',
  'smoke',
  'charge',
] as const;
type WeaponKind = (typeof WEAPON_KINDS)[number];
const MISSION_SCENES = [
  'ambulance',
  'fire',
  'tow',
  'alarm',
  'chaseCar',
  'chaseBike',
  'chaseFoot',
  'race',
  'accident',
  'doublePark',
  'bus',
  'iceCream',
  'vendors',
  'busker',
  'fight',
  'mugging',
  'turf',
  'dogs',
  'dogChase',
  'cashRun',
  'kebab',
  'funeral',
  'hydrant',
  'conga',
  'filmShoot',
  'roadRage',
  'breakdown',
  'chat',
  'argue',
  'jaywalk',
  'phoneZombie',
  'jogger',
  'photo',
  'shoplift',
  'dogWalk',
  'dogBolt',
  'delivery',
  'march',
  'roadworks',
  'binDay',
  'parcels',
] as const;

export type Pt = [number, number];

/** What a place is for, besides being named: one of each at most. */
export type PlaceRole = 'safehouse' | 'exports' | 'yard';

/** A named place. */
export interface ContentPlace {
  id: string;
  x: number;
  z: number;
  heading?: number;
  snap?: Snap;
  /** Another place this one stands by (`off` [right, ahead] of it); x and z are worked out at load. */
  at?: string;
  off?: Pt;
  /** The safehouse (the shop's door), the export garage's bay, the tow side job's yard. */
  role?: PlaceRole;
  /** A drive-in bay (the export garage): half its width and half its length, m. */
  bay?: Pt;
  /** A bus shelter stands here (someone in a job waits at it). */
  shelter?: true;
}

export interface ContentSpot {
  id: string;
  x: number;
  z: number;
  snap?: Snap;
}

export interface ContentFrenzy extends ContentSpot {
  goal: FrenzyGoal;
  target: number;
  seconds: number;
  /** Handed over at GO. */
  gift?: WeaponKind;
}

export type PackageWhere = 'alley' | 'park' | 'plaza';

/** A hidden package; its place in the list is its index in the save. */
export interface ContentPackage {
  x: number;
  z: number;
  where?: PackageWhere;
}

export interface ContentRace {
  id: string;
  name: string;
  /** The start, then each checkpoint; the last is the finish. Snapped to the roads' centrelines. */
  points: Pt[];
  /** The sports car's developer time, s (worked out from the course if left out). */
  par?: number;
}

export interface ContentHangout {
  x: number;
  z: number;
  snap?: Snap;
  /** Where each member stands (along the pavement either side, if left out). */
  crew?: Pt[];
}

export interface ContentGang {
  id: string;
  name: string;
  /** The district (or area style) they run. */
  turf: District;
  shirt: string;
  pants: string;
  bodies: BodyKind[];
  hangouts: ContentHangout[];
}

export interface ContentArc {
  id: MissionArc;
  /** As PROGRESS names it. */
  name: string;
  /** The payphone it rings from, for every job that doesn't name one (the Night Shift's yard phone). */
  phone?: string;
}

/** Tow contracts (game/modes/serviceMode.ts): who rings a tow truck on duty after dark, and their calls in turn. */
export interface ContentContracts {
  calls: DialogueLine[][];
}

export interface MapContent {
  places: ContentPlace[];
  payphones: ContentSpot[];
  frenzies: ContentFrenzy[];
  packages: ContentPackage[];
  races: ContentRace[];
  gangs: ContentGang[];
  arcs: ContentArc[];
  contracts: ContentContracts | null;
  /** MissionDefs whose points may be `at` places or snapped (systems/missions.ts Placed). */
  jobs: MissionDef[];
}

export const CONTENT_LIMITS = {
  places: 64,
  payphones: 32,
  frenzies: 64,
  packages: 200,
  races: 32,
  racePoints: 40,
  gangs: 8,
  hangouts: 32,
  jobs: 120,
  steps: 40,
  actions: 60,
  lines: 40,
  textLength: 160,
} as const;

export const emptyContent = (): MapContent => ({
  places: [],
  payphones: [],
  frenzies: [],
  packages: [],
  races: [],
  gangs: [],
  arcs: [],
  contracts: null,
  jobs: [],
});

/** Nothing in it: written without a content section. */
export function contentEmpty(c: MapContent): boolean {
  return (
    !c.places.length &&
    !c.payphones.length &&
    !c.frenzies.length &&
    !c.packages.length &&
    !c.races.length &&
    !c.gangs.length &&
    !c.arcs.length &&
    !c.contracts &&
    !c.jobs.length
  );
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const ID = /^[A-Za-z0-9_.-]{1,40}$/;
const SNAPS: readonly Snap[] = ['kerb', 'lane', 'pavement'];
const ROLES: readonly PlaceRole[] = ['safehouse', 'exports', 'yard'];
const WHERE: readonly PackageWhere[] = ['alley', 'park', 'plaza'];
const ARCS: readonly MissionArc[] = ['main', 'night'];

const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const text = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= CONTENT_LIMITS.textLength;
const pt = (v: unknown): Pt | null =>
  Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1]) ? [v[0], v[1]] : null;
function ptList(v: unknown, min: number, max: number): Pt[] | null {
  if (!Array.isArray(v) || v.length < min || v.length > max) return null;
  const out: Pt[] = [];
  for (const p of v) {
    const q = pt(p);
    if (!q) return null;
    out.push(q);
  }
  return out;
}

// --- Jobs: what each step and action may hold ---------------------------------------

/** A field's type: a point (x, z or `at`) is `pos`; `pose` is a point with a heading. */
type Field =
  | 'str'
  | 'num'
  | 'int'
  | 'bool'
  | 'tag'
  | 'tags'
  | 'pts'
  | 'lines'
  | 'arch'
  | 'weapon'
  | 'body'
  | 'scene'
  | 'district'
  | 'near'
  | 'color';
/** The fields an entry may have; `!` after the type: required. */
type Spec = Readonly<Record<string, `${Field}` | `${Field}!`>>;

const STEP_BASE: Spec = { text: 'str!', timer: 'num', timeout: 'str' };
const STEPS: Readonly<Record<string, { spec: Spec; pos?: boolean }>> = {
  goto: { spec: { r: 'num', inCar: 'bool' }, pos: true },
  enter: { spec: { tag: 'tag', archetype: 'arch' } },
  deliver: { spec: { r: 'num', tag: 'tag', archetype: 'arch', minHealth: 'num' }, pos: true },
  pickup: { spec: { tag: 'tag!' } },
  destroy: { spec: { tags: 'tags!' } },
  knockOut: { spec: { tag: 'tag!' } },
  knockOutAll: { spec: { tags: 'tags!' } },
  survive: { spec: { seconds: 'num!' } },
  loseHeat: { spec: {} },
  collect: { spec: { points: 'pts!', r: 'num' } },
  race: { spec: { points: 'pts!' } },
  mayhem: { spec: { points: 'num!', near: 'near' } },
};
const ACTIONS: Readonly<Record<string, { spec: Spec; pos?: 'pos' | 'pose' }>> = {
  spawnCar: {
    spec: {
      tag: 'tag!',
      archetype: 'arch!',
      paint: 'color!',
      drive: 'bool',
      wait: 'num',
      cruise: 'num',
      route: 'pts',
      parked: 'bool',
    },
    pos: 'pose',
  },
  spawnPed: {
    spec: {
      tag: 'tag!',
      shirt: 'color',
      armed: 'bool',
      hostile: 'bool',
      body: 'body',
      walkTo: 'tag',
      delay: 'num',
    },
    pos: 'pos',
  },
  wanted: { spec: { stars: 'int!' } },
  give: { spec: { weapon: 'weapon!' } },
  drive: { spec: { tag: 'tag!', cruise: 'num', route: 'pts' } },
  say: { spec: { lines: 'lines!', first: 'num', every: 'num' } },
  board: { spec: { tag: 'tag!' } },
  tow: { spec: { tag: 'tag!', truck: 'tag!' } },
  alight: { spec: { tag: 'tag!' } },
  scene: { spec: { scene: 'scene!', r: 'num' }, pos: 'pos' },
};
const FAIL_SPEC: Spec = {
  wrecked: 'tag',
  down: 'tag',
  lost: 'tag',
  damaged: 'tag',
  below: 'num',
  reach: 'tag',
  by: 'tags',
  reason: 'str!',
};
const NEAR_SPEC: Spec = { r: 'num', district: 'district', tag: 'tag' };

function lines(v: unknown): DialogueLine[] | null {
  if (!Array.isArray(v) || v.length > CONTENT_LIMITS.lines) return null;
  const out: DialogueLine[] = [];
  for (const l of v) {
    if (!isObj(l) || !text(l.who) || !text(l.text)) return null;
    out.push({ who: l.who, text: l.text });
  }
  return out;
}

/** One field's value, checked; undefined if it isn't one. */
function field(type: Field, v: unknown): unknown {
  switch (type) {
    case 'str':
      return text(v) ? v : undefined;
    case 'num':
      return num(v) ? v : undefined;
    case 'int':
      return Number.isInteger(v) ? v : undefined;
    case 'bool':
      return typeof v === 'boolean' ? v : undefined;
    case 'tag':
      return isId(v) ? v : undefined;
    case 'tags':
      return Array.isArray(v) && v.length > 0 && v.length <= 40 && v.every(isId) ? [...v] : undefined;
    case 'pts':
      return ptList(v, 1, CONTENT_LIMITS.racePoints) ?? undefined;
    case 'lines':
      return lines(v) ?? undefined;
    case 'arch':
      return ARCHETYPES.includes(v as VehicleArchetype) ? v : undefined;
    case 'weapon':
      return WEAPON_KINDS.includes(v as WeaponKind) ? v : undefined;
    case 'body':
      return BODY_KINDS.includes(v as BodyKind) ? v : undefined;
    case 'scene':
      return (MISSION_SCENES as readonly unknown[]).includes(v) ? v : undefined;
    case 'district':
      return (DISTRICTS as readonly unknown[]).includes(v) ? v : undefined;
    case 'color':
      return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : undefined;
    case 'near':
      return isObj(v) ? v : undefined;
  }
}

/** Read `o`'s fields by `spec` into `out`; an error string if one is wrong or missing. */
function readSpec(o: Obj, spec: Spec, out: Obj): string | null {
  for (const [k, t] of Object.entries(spec)) {
    const required = t.endsWith('!');
    const type = (required ? t.slice(0, -1) : t) as Field;
    if (o[k] === undefined) {
      if (required) return `no ${k}`;
      continue;
    }
    const v = field(type, o[k]);
    if (v === undefined) return `bad ${k}`;
    out[k] = v;
  }
  return null;
}

/** A point: (x, z) with a snap hint, or `at` a place (x, z left 0 until load); `pose` takes a heading too. */
function readPos(o: Obj, out: Obj, pose: boolean): string | null {
  if (o.at !== undefined) {
    if (!isId(o.at)) return 'bad at';
    out.at = o.at;
    out.x = 0;
    out.z = 0;
    if (o.off !== undefined) {
      const off = pt(o.off);
      if (!off) return 'bad off';
      out.off = off;
    }
  } else {
    if (!num(o.x) || !num(o.z)) return 'no x, z (or at)';
    out.x = o.x;
    out.z = o.z;
  }
  if (o.snap !== undefined) {
    if (!SNAPS.includes(o.snap as Snap)) return `unknown snap ${String(o.snap)}`;
    out.snap = o.snap;
  }
  if (pose) {
    if (o.heading !== undefined && !num(o.heading)) return 'bad heading';
    out.heading = num(o.heading) ? o.heading : 0;
  } else if (num(o.heading)) out.heading = o.heading;
  return null;
}

function readActions(v: unknown): Obj[] | string {
  if (!Array.isArray(v) || v.length > CONTENT_LIMITS.actions) return 'not a list (or too long)';
  const out: Obj[] = [];
  for (let i = 0; i < v.length; i++) {
    const a = v[i];
    if (!isObj(a)) return `[${i}] not an object`;
    const def = typeof a.do === 'string' ? ACTIONS[a.do] : undefined;
    if (!def) return `[${i}] unknown action ${String(a.do)}`;
    const o: Obj = { do: a.do };
    const err = (def.pos ? readPos(a, o, def.pos === 'pose') : null) ?? readSpec(a, def.spec, o);
    if (err) return `[${i}] ${String(a.do)}: ${err}`;
    out.push(o);
  }
  return out;
}

function readStep(s: unknown): Obj | string {
  if (!isObj(s)) return 'not an object';
  const def = typeof s.kind === 'string' ? STEPS[s.kind] : undefined;
  if (!def) return `unknown kind ${String(s.kind)}`;
  const o: Obj = { kind: s.kind };
  const err = (def.pos ? readPos(s, o, false) : null) ?? readSpec(s, def.spec, o) ?? readSpec(s, STEP_BASE, o);
  if (err) return `${String(s.kind)}: ${err}`;
  if (s.kind === 'mayhem' && o.near) {
    const n = o.near as Obj;
    const near: Obj = {};
    const e = readPos(n, near, false) ?? readSpec(n, NEAR_SPEC, near);
    if (e) return `mayhem near: ${e}`;
    o.near = near;
  }
  for (const k of ['start', 'done'] as const) {
    if (s[k] === undefined) continue;
    const a = readActions(s[k]);
    if (typeof a === 'string') return `${k}${a}`;
    o[k] = a;
  }
  if (s.fail !== undefined) {
    if (!Array.isArray(s.fail) || s.fail.length > 8) return 'fail: not a list';
    const fails: Obj[] = [];
    for (const f of s.fail) {
      if (!isObj(f)) return 'fail: not an object';
      const o2: Obj = {};
      const e = readSpec(f, FAIL_SPEC, o2);
      if (e) return `fail: ${e}`;
      fails.push(o2);
    }
    o.fail = fails;
  }
  return o;
}

/** Every tag a job spawns, and every tag it names. */
function jobTags(steps: readonly Obj[]): { spawned: Set<string>; named: string[] } {
  const spawned = new Set<string>();
  const named: string[] = [];
  const name = (v: unknown) => {
    if (typeof v === 'string') named.push(v);
    else if (Array.isArray(v)) for (const t of v) named.push(t as string);
  };
  for (const s of steps) {
    name(s.tag);
    name(s.tags);
    if (s.near) name((s.near as Obj).tag);
    for (const a of [...((s.start as Obj[]) ?? []), ...((s.done as Obj[]) ?? [])]) {
      if (a.do === 'spawnCar' || a.do === 'spawnPed') spawned.add(a.tag as string);
      else name(a.tag);
      name(a.truck);
      name(a.walkTo);
    }
    for (const f of (s.fail as Obj[]) ?? [])
      for (const k of ['wrecked', 'down', 'lost', 'damaged', 'reach', 'by']) name(f[k]);
  }
  return { spawned, named };
}

/** Every `at` in a job's steps. */
function jobPlaces(steps: readonly Obj[], out: string[] = []): string[] {
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!isObj(v)) return;
    if (typeof v.at === 'string') out.push(v.at);
    for (const c of Object.values(v)) walk(c);
  };
  walk(steps);
  return out;
}

// --- Reading ---------------------------------------------------------------------

/**
 * Read a content section (or the City's content file). Never throws: bad
 * entries go with a reason (prefixed `content.`). `known` names the tags the
 * glue lends a direct job (the cold open's getaway), which nothing spawns.
 */
export function parseContent(
  raw: unknown,
  problems: string[],
  known: readonly string[] = ['getaway'],
): MapContent {
  const c = emptyContent();
  if (raw === undefined) return c;
  if (!isObj(raw)) {
    problems.push('content: not an object');
    return c;
  }
  const list = (key: string, cap: number, read: (o: Obj, i: number) => string | null): void => {
    const v = raw[key];
    if (v === undefined) return;
    if (!Array.isArray(v)) return void problems.push(`content.${key}: not a list`);
    if (v.length > cap) problems.push(`content.${key}: ${v.length} entries, over the cap of ${cap}`);
    v.slice(0, cap).forEach((e, i) => {
      const err = isObj(e) ? read(e, i) : 'not an object';
      if (err) problems.push(`content.${key}[${i}]: ${err}`);
    });
  };
  const ids = new Set<string>();
  const fresh = (v: unknown): v is string => {
    if (!isId(v) || ids.has(v)) return false;
    ids.add(v);
    return true;
  };

  // Places first: anything after may stand `at` one.
  const roles = new Set<PlaceRole>();
  list('places', CONTENT_LIMITS.places, (o) => {
    if (!fresh(o.id)) return 'missing or repeated id';
    const p: Obj = { id: o.id };
    const err = readPos(o, p, false);
    if (err) return err;
    if (p.at !== undefined && !c.places.some((q) => q.id === p.at))
      return `at ${String(p.at)}: no such place (before it)`;
    if (o.role !== undefined) {
      if (!ROLES.includes(o.role as PlaceRole)) return `unknown role ${String(o.role)}`;
      if (roles.has(o.role as PlaceRole)) return `a second ${String(o.role)}`;
      roles.add(o.role as PlaceRole);
      p.role = o.role;
    }
    if (o.bay !== undefined) {
      const b = pt(o.bay);
      if (!b || b[0] <= 0 || b[1] <= 0) return 'bay must be [half width, half length]';
      p.bay = b;
    }
    if (p.role === 'exports' && !p.bay) return 'the export garage needs a bay';
    if (o.shelter === true) p.shelter = true;
    c.places.push(p as unknown as ContentPlace);
    return null;
  });
  const spot = (o: Obj): ContentSpot | string => {
    if (!fresh(o.id)) return 'missing or repeated id';
    const s: Obj = { id: o.id };
    if (o.at !== undefined) return "can't be at a place";
    return readPos(o, s, false) ?? (s as unknown as ContentSpot);
  };
  list('payphones', CONTENT_LIMITS.payphones, (o) => {
    const s = spot(o);
    if (typeof s === 'string') return s;
    c.payphones.push({ id: s.id, x: s.x, z: s.z, ...(s.snap ? { snap: s.snap } : {}) });
    return null;
  });
  list('frenzies', CONTENT_LIMITS.frenzies, (o) => {
    if (!FRENZY_GOALS.includes(o.goal as FrenzyGoal)) return `unknown goal ${String(o.goal)}`;
    if (!Number.isInteger(o.target) || (o.target as number) < 1) return 'target must be a whole number, 1 or more';
    if (!num(o.seconds) || o.seconds < 5 || o.seconds > 600) return 'seconds must be 5 to 600';
    if (o.gift !== undefined && !WEAPON_KINDS.includes(o.gift as WeaponKind))
      return `unknown gift ${String(o.gift)}`;
    const s = spot(o);
    if (typeof s === 'string') return s;
    c.frenzies.push({
      ...s,
      goal: o.goal as FrenzyGoal,
      target: o.target as number,
      seconds: o.seconds,
      ...(o.gift ? { gift: o.gift as WeaponKind } : {}),
    });
    return null;
  });
  list('packages', CONTENT_LIMITS.packages, (o) => {
    if (!num(o.x) || !num(o.z)) return 'x, z must be numbers';
    if (o.where !== undefined && !WHERE.includes(o.where as PackageWhere))
      return `unknown where ${String(o.where)}`;
    c.packages.push({ x: o.x, z: o.z, ...(o.where ? { where: o.where as PackageWhere } : {}) });
    return null;
  });
  list('races', CONTENT_LIMITS.races, (o) => {
    if (!fresh(o.id)) return 'missing or repeated id';
    if (!text(o.name)) return 'no name';
    const points = ptList(o.points, 3, CONTENT_LIMITS.racePoints);
    if (!points) return `points: 3 to ${CONTENT_LIMITS.racePoints} [x, z]`;
    if (o.par !== undefined && (!num(o.par) || o.par <= 0)) return 'bad par';
    c.races.push({ id: o.id, name: o.name.trim(), points, ...(num(o.par) ? { par: o.par } : {}) });
    return null;
  });
  list('gangs', CONTENT_LIMITS.gangs, (o) => {
    if (!fresh(o.id)) return 'missing or repeated id';
    if (!text(o.name)) return 'no name';
    if (!(DISTRICTS as readonly unknown[]).includes(o.turf)) return `unknown turf ${String(o.turf)}`;
    if (field('color', o.shirt) === undefined || field('color', o.pants) === undefined)
      return 'shirt and pants must be #rrggbb';
    if (!Array.isArray(o.bodies) || !o.bodies.length || !o.bodies.every((b) => BODY_KINDS.includes(b as BodyKind)))
      return 'bodies: a list of body kinds';
    if (!Array.isArray(o.hangouts) || o.hangouts.length > CONTENT_LIMITS.hangouts) return 'hangouts: a list';
    const hangouts: ContentHangout[] = [];
    for (const h of o.hangouts) {
      if (!isObj(h) || !num(h.x) || !num(h.z)) return 'a hangout needs x, z';
      if (h.snap !== undefined && !SNAPS.includes(h.snap as Snap))
        return `a hangout's unknown snap ${String(h.snap)}`;
      const crew = h.crew === undefined ? undefined : ptList(h.crew, 1, 8);
      if (crew === null) return "a hangout's crew: [x, z] points";
      hangouts.push({ x: h.x, z: h.z, ...(h.snap ? { snap: h.snap as Snap } : {}), ...(crew ? { crew } : {}) });
    }
    c.gangs.push({
      id: o.id,
      name: o.name.trim(),
      turf: o.turf as District,
      shirt: o.shirt as string,
      pants: o.pants as string,
      bodies: o.bodies as BodyKind[],
      hangouts,
    });
    return null;
  });
  list('arcs', ARCS.length, (o) => {
    if (!ARCS.includes(o.id as MissionArc) || c.arcs.some((a) => a.id === o.id))
      return `id must be ${ARCS.join(' or ')}, once each`;
    if (!text(o.name)) return 'no name';
    if (o.phone !== undefined && !c.payphones.some((p) => p.id === o.phone))
      return `phone ${String(o.phone)}: no such payphone`;
    c.arcs.push({
      id: o.id as MissionArc,
      name: o.name.trim(),
      ...(typeof o.phone === 'string' ? { phone: o.phone } : {}),
    });
    return null;
  });
  if (raw.contracts !== undefined) {
    const k = raw.contracts;
    const calls = isObj(k) && Array.isArray(k.calls) && k.calls.length > 0 ? k.calls.map(lines) : null;
    if (!calls || calls.some((l) => !l || !l.length))
      problems.push('content.contracts: calls must be a list of dialogue lists');
    else if (!c.places.some((p) => p.role === 'yard'))
      problems.push('content.contracts: no yard to tow to (left out)');
    else c.contracts = { calls: calls as DialogueLine[][] };
  }

  const placeIds = new Set(c.places.map((p) => p.id));
  const phoneIds = new Set(c.payphones.map((p) => p.id));
  let opening = false;
  let gate = false;
  list('jobs', CONTENT_LIMITS.jobs, (o) => {
    if (!fresh(o.id)) return 'missing or repeated id';
    if (!text(o.title)) return 'no title';
    const arc = (o.arc ?? 'main') as MissionArc;
    const a = c.arcs.find((x) => x.id === arc);
    if (!a) return `arc ${String(arc)}: not in content.arcs`;
    if (!num(o.reward) || o.reward < 0) return 'bad reward';
    const direct = o.direct === true;
    const phone = direct ? '' : (o.phone ?? a.phone);
    if (!direct && !phoneIds.has(phone as string)) return `phone ${String(phone)}: no such payphone`;
    if (o.opening === true && (!direct || opening)) return 'the opening job must be direct, and the only one';
    if (o.opensSideModes === true && gate) return 'a second job opening the side modes';
    if (o.hour !== undefined && (!num(o.hour) || o.hour < 0 || o.hour >= 24)) return 'bad hour';
    if (o.chapter !== undefined && (!Number.isInteger(o.chapter) || (o.chapter as number) < 1))
      return 'bad chapter';
    if (o.shelf !== undefined && (!Array.isArray(o.shelf) || !o.shelf.every(isId)))
      return 'shelf: a list of shop item ids';
    const intro = lines(o.intro ?? []);
    const outro = lines(o.outro ?? []);
    if (!intro || !outro) return 'intro and outro: lists of { who, text }';
    if (!Array.isArray(o.steps) || o.steps.length === 0 || o.steps.length > CONTENT_LIMITS.steps)
      return `steps: 1 to ${CONTENT_LIMITS.steps}`;
    const steps: Obj[] = [];
    for (let i = 0; i < o.steps.length; i++) {
      const s = readStep(o.steps[i]);
      if (typeof s === 'string') return `steps[${i}] ${s}`;
      steps.push(s);
    }
    const { spawned, named } = jobTags(steps);
    const missing = named.find((t) => !spawned.has(t) && !(direct && known.includes(t)));
    if (missing) return `tag ${missing}: nothing in the job spawns it`;
    const nowhere = jobPlaces(steps).find((p) => !placeIds.has(p));
    if (nowhere) return `at ${nowhere}: no such place`;
    opening ||= o.opening === true;
    gate ||= o.opensSideModes === true;
    const job: Obj = { id: o.id, title: o.title, arc, phone, reward: o.reward };
    if (direct) job.direct = true;
    if (o.opening === true) job.opening = true;
    if (o.opensSideModes === true) job.opensSideModes = true;
    if (o.shelf !== undefined) job.shelf = [...(o.shelf as string[])];
    if (num(o.hour)) job.hour = o.hour;
    if (o.chapter !== undefined && o.chapter !== 1) job.chapter = o.chapter;
    if (o.quiet === true) job.quiet = true;
    job.intro = intro;
    job.outro = outro;
    job.steps = steps;
    c.jobs.push(job as unknown as MissionDef);
    return null;
  });
  return c;
}
