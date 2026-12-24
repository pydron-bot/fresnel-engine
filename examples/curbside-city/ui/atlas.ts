/**
 * The world as a road map: every place on it, the roads between them and what is known of each. The places are a ring
 * (City, Port Sterling, Palmera, Low Key and back) with a road up into the mountains from Low Key (Northridge, then
 * Northpass). Test Lake is a proving ground off the map.
 *
 * A place whose map this build doesn't have shows with its road closed, and opens by itself once `CURBSIDE_MAPS`
 * lists it. Pure data and helpers; `worldMapScreen.ts` draws it.
 */
import type { CurbsideSaveData } from '../story/curbsideSave';

export interface AtlasPlace {
  id: string;
  name: string;
  /** What it is, in a line. */
  about: string;
  /** Its number on the road signs. */
  route: string;
  /** Its paint: the shield, its roads' signs. */
  colour: string;
  /** On the map, in the drawing's units ({@link ATLAS_SIZE}). */
  x: number;
  y: number;
  /** Which side of its shield the name goes. */
  label: 'left' | 'right' | 'below';
  /** Off the road network: a place to try things. */
  sandbox?: boolean;
  /** How much there is to do there, where it is known. */
  jobs?: number;
  packages?: number;
  races?: number;
}

export interface AtlasRoad {
  a: string;
  b: string;
  kind: 'causeway' | 'bridge' | 'coast road' | 'tunnel' | 'pass';
  /** SVG path, from `a` to `b`. */
  path: string;
}

export const ATLAS_SIZE = { width: 1000, height: 720 } as const;

export const ATLAS_PLACES: readonly AtlasPlace[] = [
  { id: 'city', name: 'The City', about: 'Five districts, and all of them loud', route: '1', colour: '#ffc629', x: 215, y: 285, label: 'left', jobs: 25, packages: 40, races: 6 },
  { id: 'sterling', name: 'Port Sterling', about: 'Cranes, containers and twin bridges', route: '2', colour: '#ff9a3d', x: 330, y: 560, label: 'right', jobs: 2, packages: 5, races: 1 },
  { id: 'palmera', name: 'Palmera', about: 'Neon hotels on a long beach', route: '3', colour: '#ff7eb6', x: 700, y: 612, label: 'right', jobs: 3, packages: 24, races: 4 },
  { id: 'lowkey', name: 'Low Key', about: 'A palm island at the end of the causeway', route: '4', colour: '#4fe0c0', x: 560, y: 372, label: 'right', jobs: 3, packages: 10, races: 2 },
  { id: 'northridge', name: 'Northridge', about: 'Snow, a quarry and a ski lodge', route: '5', colour: '#8fd0ff', x: 688, y: 178, label: 'left', jobs: 3, packages: 11, races: 2 },
  { id: 'northpass', name: 'Northpass', about: 'A national park in autumn', route: '6', colour: '#e8894a', x: 872, y: 92, label: 'below', jobs: 3, packages: 20, races: 3 },
  { id: 'testlake', name: 'Test Lake', about: 'A quiet lake to try things out', route: 'T', colour: '#b9c1bd', x: 92, y: 620, label: 'below', sandbox: true },
];

export const ATLAS_ROADS: readonly AtlasRoad[] = [
  { a: 'city', b: 'sterling', kind: 'bridge', path: 'M215 285C222 350 268 392 262 446C258 496 292 528 330 560' },
  { a: 'sterling', b: 'palmera', kind: 'coast road', path: 'M330 560C392 612 452 654 530 650C598 646 640 632 700 612' },
  { a: 'palmera', b: 'lowkey', kind: 'bridge', path: 'M700 612C690 548 640 520 624 470C614 434 590 402 560 372' },
  { a: 'lowkey', b: 'city', kind: 'causeway', path: 'M560 372C480 342 396 336 336 316C292 302 252 290 215 285' },
  { a: 'lowkey', b: 'northridge', kind: 'tunnel', path: 'M560 372C578 318 596 286 632 256C658 232 676 210 688 178' },
  { a: 'northridge', b: 'northpass', kind: 'pass', path: 'M688 178C730 130 742 176 786 146C822 122 812 86 872 92' },
];

export const atlasPlace = (id: string): AtlasPlace | undefined => ATLAS_PLACES.find((p) => p.id === id);

/** What to call a map in passing (loading, "you are in"); a map that isn't on the atlas has no name here. */
export const placeName = (id: string | null): string => atlasPlace((id ?? 'city').toLowerCase())?.name ?? '';

/** The places passed through from one to another by road, both ends included; null with no open road between them. */
export function roadRoute(from: string, to: string, open: (id: string) => boolean = () => true): string[] | null {
  const came = new Map<string, string | null>([[from, null]]);
  const queue = [from];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    if (at === to) {
      const out: string[] = [];
      for (let p: string | null = to; p !== null; p = came.get(p) ?? null) out.unshift(p);
      return out;
    }
    for (const r of ATLAS_ROADS) {
      const next = r.a === at ? r.b : r.b === at ? r.a : null;
      if (next === null || came.has(next) || !open(next)) continue;
      came.set(next, at);
      queue.push(next);
    }
  }
  return null;
}

/** 15.8 → "3:48 pm". */
export function formatHour(hour: number): string {
  const minutes = Math.floor((((hour % 24) + 24) % 24) * 60);
  const h = Math.floor(minutes / 60);
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

export interface PlaceProgress {
  jobs: number;
  packages: number;
  races: number;
}

/** What a place's own save says has been done there. A save that can't be read is a place never visited. */
export function progressFromSave(text: string | null): PlaceProgress & { weather: 'clear' | 'rain' | 'snow'; visited: boolean } {
  let raw: Partial<CurbsideSaveData> | null = null;
  try {
    raw = text ? (JSON.parse(text) as Partial<CurbsideSaveData>) : null;
  } catch {
    // An unreadable save is dealt with when that map loads it.
  }
  const count = (v: unknown): number => (Array.isArray(v) ? new Set(v).size : 0);
  const weather = raw?.weather;
  return {
    jobs: count(raw?.missions),
    packages: count(raw?.packages),
    races: raw?.raceTimes && typeof raw.raceTimes === 'object' ? Object.keys(raw.raceTimes).length : 0,
    weather: weather?.snowing ? 'snow' : weather?.raining ? 'rain' : 'clear',
    visited: raw !== null,
  };
}
