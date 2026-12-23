/**
 * The roads between Curbside's places: which place each joins to which, and where it leaves them. A place added to the
 * ring adds its links to {@link LINKS} and nothing else: the road, its traffic, its rails and buoys, its signs, the
 * hand-over and the maps' own drawing all come from the map file as {@link withLinks} returns it.
 *
 *   City — Port Sterling — Palmera — Low Key — City, and Low Key — Northridge — Northpass
 *
 * The two ends of a link are one road (`stretch.ts`): their last straights run the same way, so that a car driving
 * out of one is driving in at the other as it is. An end's `way` says which way the road leaves; the far end's is
 * the opposite. `tests/curbsideTravelLinks.test.ts` checks that, and that the straights are long enough.
 *
 * Map files stay as they were made (the original's, checked against it by tests; the Studio's). A link can put its
 * road in by hand (`via`, `end`), re-lay the end of one the file has (`relay`), or, with neither, use the file's.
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
type FileEdge = Roads['edges'][number] & { id?: string; via?: [number, number][]; speed?: number; major?: boolean };

/** `map` with its links' roads laid and marked. A map with none comes back as it is; the file's data isn't touched. */
export function withLinks(map: CityMapFile, links: readonly Link[] = LINKS): CityMapFile {
  const mine = linksOf(map.id as WorldId, links);
  if (!mine.length) return map;
  const nodes = [...map.roads.nodes] as FileNode[];
  const edges = [...map.roads.edges] as FileEdge[];
  for (const { to, end } of mine) {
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
      ...edges[old], id: road.id, a: road.from, b: end.end, style: road.style, width: road.width, lanes: [1, 1], speed: road.speed,
      ...(road.style === 'highway' ? { major: true } : {}), via: road.via.map(([x, z]) => [x, z]),
    } as unknown as FileEdge;
    if (old < 0) edges.push(edge);
    else edges[old] = edge;
  }
  return { ...map, roads: { ...map.roads, nodes, edges } };
}
