/**
 * The roads between Curbside's places: which place each joins to which, and where it leaves them. A place added to the
 * ring adds its links to {@link LINKS} and nothing else: the road, its traffic, its rails and buoys, its signs, the
 * hand-over and the maps' own drawing all come from the map file as {@link withLinks} returns it.
 *
 *   City — Port Sterling — Palmera — Low Key — City, and Low Key — Northridge — Northpass
 *
 * The two ends of a link are one road (`stretch.ts`): their last straights run the same way, so that a car driving
 * out of one is driving in at the other as it is. An end's `way` says which way the road leaves; the far end's is
 * the opposite. `tests/curbsideTravel.test.ts` checks that, and that the straights are long enough.
 *
 * Map files stay as they were made (the original's, checked against it by tests; the Studio's). A link can put its
 * road in by hand, lay one the file has again another way (its `road.id`; what stood along the old way goes with it),
 * or, without a `road`, use the file's.
 */
import type { CityMapFile } from '../../../src/kits/urban/index';
import type { WorldId } from '../crossing';

type Point = readonly [x: number, z: number];

export interface LinkEnd {
  map: WorldId;
  /** The road's dead end: its node's id in the map file, or a new one's. */
  end: string;
  /** Lay (or lay again) the road from node `from` through `via` to `at`. Without it the file's own road is the link's. */
  road?: { from: string; via: readonly Point[]; at: Point; id: string; style: 'causeway' | 'highway'; width: number; speed: number };
  /** The file's roads that were shut because they led nowhere, by id: open now, their barriers gone. */
  opens?: readonly string[];
}

export interface Link {
  ends: readonly [LinkEnd, LinkEnd];
}

export const LINKS: readonly Link[] = [
  { ends: [{ map: 'city', end: 'bridge-end' }, { map: 'lowkey', end: 'n10' }] },
  {
    // South out of the City's grid over the water; into Port Sterling's north bank.
    ends: [
      { map: 'city', end: 'sterling-end', road: { id: 'sterling-bridge', from: 'j12_16', via: [[256, 580], [284, 690], [300, 790], [300, 840]], at: [300, 1090], style: 'causeway', width: 18, speed: 17 } },
      { map: 'sterling', end: 'city-end', road: { id: 'city-bridge', from: 'n20', via: [[0, -290], [-18, -390], [-30, -490], [-30, -540]], at: [-30, -790], style: 'causeway', width: 18, speed: 17 } },
    ],
  },
  {
    // Low Key's northern causeway bends round to due north, and Northridge's pass road runs straight on from there.
    ends: [
      { map: 'lowkey', end: 'n11', road: { id: 'e10', from: 'n9', via: [[546.95, -94.3], [682.28, -222.93], [768, -345], [790, -450], [790, -500]], at: [790, -750], style: 'causeway', width: 18, speed: 17 } },
      { map: 'northridge', end: 'pass-end', road: { id: 'r9-pass', from: 'r9-a', via: [[62, 735], [62, 785]], at: [62, 1090], style: 'highway', width: 14, speed: 22 } },
    ],
  },
  {
    // East off Port Sterling's docks; Palmera's own Skyway comes in from the west.
    ends: [
      { map: 'sterling', end: 'palmera-end', road: { id: 'palmera-bridge', from: 'n41', via: [[390, -95], [560, -95], [610, -95]], at: [860, -95], style: 'causeway', width: 18, speed: 17 } },
      { map: 'palmera', end: 'sterling-end' },
    ],
  },
  {
    // The Skyway's other end, over to Low Key's west shore.
    ends: [
      { map: 'palmera', end: 'lowkey-end' },
      { map: 'lowkey', end: 'palmera-end', road: { id: 'palmera-bridge', from: 'n26', via: [[-560, -40], [-700, -60], [-750, -60]], at: [-1000, -60], style: 'causeway', width: 18, speed: 17 } },
    ],
  },
  {
    // Over Northridge's gorge and up between the peaks; into Northpass from the south, by its tunnel.
    ends: [
      { map: 'northridge', end: 'north-end', road: { id: 'r9-runon', from: 'gorge-n', via: [[6, -850], [6, -900]], at: [6, -1212], style: 'highway', width: 14, speed: 22 }, opens: ['r9-bridge'] },
      { map: 'northpass', end: 'south-end', road: { id: 'pass-tunnel', from: 'pass-top', via: [[312, 914], [318, 960], [318, 1010]], at: [318, 1290], style: 'highway', width: 14, speed: 22 } },
    ],
  },
];

/** The places `map` has a road to, each with this map's end of it. */
export function linksOf(map: WorldId, links: readonly Link[] = LINKS): { to: WorldId; end: LinkEnd }[] {
  const out: { to: WorldId; end: LinkEnd }[] = [];
  for (const { ends: [a, b] } of links) {
    if (a.map === map) out.push({ to: b.map, end: a });
    if (b.map === map) out.push({ to: a.map, end: b });
  }
  return out;
}

type Roads = CityMapFile['roads'];
type FileNode = Roads['nodes'][number] & { barrier?: boolean; link?: string };
type FileEdge = Roads['edges'][number] & { id?: string; access?: string; via?: [number, number][]; speed?: number; major?: boolean };

/** `map` with its links' roads laid and marked. A map with none comes back as it is; the file's data isn't touched. */
export function withLinks(map: CityMapFile, links: readonly Link[] = LINKS): CityMapFile {
  const mine = linksOf(map.id as WorldId, links);
  if (!mine.length) return map;
  const nodes = [...map.roads.nodes] as FileNode[];
  const edges = [...map.roads.edges] as FileEdge[];
  let props = map.props;
  for (const { to, end } of mine) {
    edges.forEach((e, i) => { if (end.opens?.includes(e.id ?? '')) edges[i] = { ...e, access: undefined }; });
    const at = nodes.findIndex((n) => n.id === end.end);
    const { road } = end;
    if (!road) {
      if (at < 0) throw new Error(`${map.id}: no road end ${end.end} for its link to ${to}`);
      nodes[at] = { ...nodes[at], barrier: true, link: to };
      continue;
    }
    if (!nodes.some((n) => n.id === road.from)) throw new Error(`${map.id}: no junction ${road.from} for its link to ${to}`);
    const node = { ...nodes[at], id: end.end, x: road.at[0], z: road.at[1], barrier: true, link: to } as FileNode;
    if (at < 0) nodes.push(node);
    else nodes[at] = node;
    const old = edges.findIndex((e) => e.id === road.id);
    const edge = {
      ...edges[old], id: road.id, a: road.from, b: end.end, access: undefined, style: road.style, width: road.width, lanes: [1, 1], speed: road.speed,
      ...(road.style === 'highway' ? { major: true } : {}), via: road.via.map(([x, z]) => [x, z]),
    } as unknown as FileEdge;
    const was = old < 0 ? null : wayOf(edges[old], map.roads.nodes as FileNode[]);
    if (old < 0) edges.push(edge);
    else edges[old] = edge;
    const now = wayOf(edge, nodes);
    const others = was ? edges.filter((e) => e !== edge).map((e) => wayOf(e, nodes)) : [];
    // The first of it, up to where the new road leaves the old one: there things stay as they are.
    const parts = now.findIndex((q, i) => !was?.[i] || Math.hypot(q[0] - was[i][0], q[1] - was[i][1]) > 0.5);
    const same = now.slice(0, parts < 0 ? now.length : parts);
    props = props?.filter((p) => {
      // Nothing stands on the new road...
      if (awayFrom(now, p.x, p.z) < road.width / 2 + CLEARANCE) return false;
      // ...and the old one's rails and posts, those nearer to it than to any other road, are gone with it.
      if (!was || !ROAD_KINDS.has(p.kind)) return true;
      const near = awayFrom(was, p.x, p.z);
      return near > ROADSIDE || awayFrom(same, p.x, p.z) <= near || others.some((way) => awayFrom(way, p.x, p.z) < near);
    });
  }
  return { ...map, roads: { ...map.roads, nodes, edges }, ...(props ? { props } : {}) };
}

/** Is (x, z) clear of the roads {@link withLinks} lays on `map`? */
export function clearOfLinks(map: WorldId, links: readonly Link[] = LINKS): (x: number, z: number) => boolean {
  const roads = linksOf(map, links).flatMap(({ end: { road } }) => (road ? [{ way: [...road.via, road.at], reach: road.width / 2 + CLEARANCE }] : []));
  return (x, z) => roads.every((r) => awayFrom(r.way, x, z) >= r.reach);
}

/** What stands beside a road for the road's sake. */
const ROAD_KINDS: ReadonlySet<string> = new Set(['guard_rail', 'delineator', 'welcome_sign', 'deer_sign', 'mailbox_row', 'mailbox_rural']);
/** How far from the line through a road's points such things stand at most (its bends are rounded), m. */
const ROADSIDE = 25;
/** Everything else stands at least this far from the edge of a road, m. */
const CLEARANCE = 1;

function wayOf(e: FileEdge, nodes: readonly FileNode[]): Point[] {
  const at = (id: string): Point[] => nodes.filter((n) => n.id === id).map((n) => [n.x, n.z] as const);
  return [...at(e.a), ...(e.via ?? []), ...at(e.b)];
}

/** How far (x, z) is from the line through `way`, m. */
function awayFrom(way: readonly Point[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < way.length; i++) {
    const [ax, az] = way[i];
    const dx = way[i + 1][0] - ax, dz = way[i + 1][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}
