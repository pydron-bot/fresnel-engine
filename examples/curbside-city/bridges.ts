/**
 * The bridges (the original's causeways: the City's to Low Key, Low Key's to the City and to Northridge) for the
 * engine's road graph. The engine's `RoadGraph.fromNetwork` runs every edge straight from junction to junction; a
 * causeway curves out over the water (its `via` points), so its traffic and its lane snapping would leave the road
 * for the sea. Here each causeway is cut into a chain of short straight edges through shape nodes on the original's
 * own centreline (`island/roadGraph.ts`, the curve the paving draws): one lane each way, no junctions on it (a node
 * with two roads is passed straight through), its kind, width, lanes and limit kept. Pure: no three.js.
 */
import type { CityMapFile } from '../../src/kits/urban/index';
import { graphFromMap } from './island/islandMap';
import { isPlaceId } from './places/ids';
import { placeFor } from './places/index';

/** A shape node every this many metres along a causeway's centreline (bends of a few degrees between them). */
export const SHAPE_STEP = 24;

type Roads = CityMapFile['roads'];
type FileEdge = Roads['edges'][number] & { id?: string; style?: string; via?: Array<[number, number]> };

/** `roads` with no link to a map this build does not have: a barrier stands there (`planClosedRoadBarriers`), and nobody drives on. */
export function withLiveLinks(roads: Roads): Roads {
  const lost = (n: Roads['nodes'][number]): boolean => {
    const { link } = n as { link?: string };
    return link !== undefined && !isPlaceId(link);
  };
  return roads.nodes.some(lost) ? { ...roads, nodes: roads.nodes.map((n) => (lost(n) ? { ...n, link: undefined } : n)) } : roads;
}

/** `map.roads` with every causeway (on a place with `shapeRoads`, every road) that curves (has `via` points) cut into straight pieces along its curve. */
export function withCausewayShapeNodes(map: CityMapFile): Roads {
  const edges = map.roads.edges as FileEdge[];
  // (A port's perimeter roads bend tightly between its freight depots.)
  const { shapeRoads } = placeFor(map.id).ground;
  if (!edges.some((e) => (shapeRoads || e.style === 'causeway') && e.via?.length)) return map.roads;
  const g = graphFromMap(map);
  const nodes = [...map.roads.nodes];
  const out: FileEdge[] = [];
  const tail: FileEdge[] = [];
  edges.forEach((e, i) => {
    if ((!shapeRoads && e.style !== 'causeway') || !e.via?.length) {
      out.push(e);
      return;
    }
    const E = g.edges[i];
    const ids: string[] = [];
    const steps = Math.max(1, Math.round(E.length / SHAPE_STEP));
    for (let k = 1; k < steps; k++) {
      const s = (E.length * k) / steps;
      const p = { x: 0, z: 0, tx: 0, tz: 1 };
      g.centre(i, s, p);
      const id = `${e.id ?? `e${i}`}~${k}`;
      nodes.push({ id, x: p.x, z: p.z, shape: true } as Roads['nodes'][number]);
      ids.push(id);
    }
    const chain = [e.a, ...ids, e.b];
    for (let k = 0; k + 1 < chain.length; k++) {
      const { via: _via, ...rest } = e;
      const piece: FileEdge = { ...rest, ...(e.id ? { id: k === 0 ? e.id : `${e.id}~${k}` } : {}), a: chain[k], b: chain[k + 1] };
      // The first piece keeps the edge's place in the list; the rest go after every file edge.
      (k === 0 ? out : tail).push(piece);
    }
  });
  return { ...map.roads, nodes, edges: [...out, ...tail] as Roads['edges'] };
}
