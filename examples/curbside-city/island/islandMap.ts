/**
 * A Curbside map file's road graph, as the original builds it (`world/mapIsland.ts` `graphFromMap`): the same
 * `RoadGraph` (this folder's copy of the original's `world/roadGraph.ts`), so the paving, decks and markings built
 * from it (`islandPaving.ts`) sit exactly where the original's do. Pure: no three.js.
 */
import type { CityMapFile } from '../../../src/kits/urban/index';
import { RoadGraph, type EdgeSpec, type NodeSpec, type RoadAccess, type RoadKind } from './roadGraph';

/** The worlds in this build (the original's `mapChoice.ts` WORLDS, and Port Sterling): a road linked to one of them runs on out of sight. */
const WORLDS = new Set(['city', 'lowkey', 'testlake', 'northridge', 'sterling']);
/** Default ramp length per metre of a deck's height (`mapFile.ts`). */
const DECK_RAMP_PER_M = 7;
const liveLink = (id: string | undefined): boolean => !!id && WORLDS.has(id);

/** A map road node as the file has it. */
interface FileNode { id: string; x: number; z: number; control?: string; barrier?: boolean; link?: string }
/** A map road edge as the file has it. */
interface FileEdge {
  a: string;
  b: string;
  style: RoadKind;
  width: number;
  median?: number;
  lanes: [number, number];
  access?: RoadAccess;
  major?: boolean;
  speed?: number;
  deck?: { height: number; ramp?: number | [number, number] };
  via?: Array<[number, number]>;
}

/** The map's road graph (`graphFromMap`). */
export function graphFromMap(map: CityMapFile): RoadGraph {
  const fileNodes = map.roads.nodes as unknown as FileNode[];
  const fileEdges = map.roads.edges as unknown as FileEdge[];
  const nodeIndex = new Map(fileNodes.map((n, i) => [n.id, i]));
  const nodes: NodeSpec[] = fileNodes.map((n) => ({ x: n.x, z: n.z, signal: n.control === 'signal', stop: n.control === 'stop', barrier: !!n.barrier, linked: liveLink(n.link) }));
  const edges: EdgeSpec[] = fileEdges.map((e) => ({
    a: nodeIndex.get(e.a)!,
    b: nodeIndex.get(e.b)!,
    via: e.via?.map(([x, z]) => ({ x, z })),
    kind: e.style,
    width: e.width,
    median: e.median ?? 0,
    // One-way: [n, 0] a→b, [0, n] b→a.
    lanes: Math.max(e.lanes[0], e.lanes[1]),
    oneway: e.lanes[1] === 0 ? 1 : e.lanes[0] === 0 ? -1 : undefined,
    access: e.access,
    major: e.major,
    speed: e.speed,
    deck: e.deck ? deckOf(e.deck) : undefined,
  }) as EdgeSpec);
  const g = new RoadGraph(nodes, edges);
  g.cityStreets = map.lots.some((l) => !!l.style);
  return g;
}

/** A deck as the original reads it (`mapFile.ts` readDeck): ramps one number or [a, b], by default DECK_RAMP_PER_M × height. */
function deckOf(d: { height: number; ramp?: number | [number, number] }): { height: number; rampA: number; rampB: number } {
  const r = d.ramp;
  const [a, b] = r === undefined ? [d.height * DECK_RAMP_PER_M, d.height * DECK_RAMP_PER_M] : typeof r === 'number' ? [r, r] : r;
  return { height: d.height, rampA: a, rampB: b };
}
