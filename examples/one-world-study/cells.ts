/**
 * Job 366 · Spatial cell slicer for the standalone one-world streaming study.
 *
 * Cuts the real `city.json` (5 districts, 1,405 lots, 7,788 props, 545 road edges)
 * and real `sterling.json` (77 lots, 88 props, 28 road edges, 8 piers) onto a
 * 256 m × 256 m grid aligned to The City's 64 m block cadence, linked by a
 * 1,536 m (6-cell) coastal highway along z = 0 from The City's east edge (x = 512)
 * straight into Port Sterling's main harbor avenue (shifted to z = 0, x = 2048..2648).
 */
import type { CityMapFile, MapLotDef, MapPropDef, MapSurfaceDef } from '../../src/kits/urban/index';

export const CELL_SIZE = 256;
export const CITY_HALF = 512; // 4 × 4 = 16 cells spanning [-512, +512] × [-512, +512]
export const HIGHWAY_START_X = 512;
export const HIGHWAY_END_X = 2048; // 6 cells × 256 m = 1,536 m coastal road
export const STERLING_OFFSET_X = 2348; // sterling x ∈ [-300, +300] → [2048, 2648]
export const STERLING_OFFSET_Z = 95;   // align sterling z = -95 harbor avenue to z = 0
export const ROUTE_START_X = -460;
export const ROUTE_END_X = 2560;
export const ROUTE_Z = 0;

export type CellZone = 'city' | 'highway' | 'sterling';

export interface WorldCell {
  id: string;
  cx: number;
  cz: number;
  zone: CellZone;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  map: CityMapFile;
  stats: {
    lots: number;
    props: number;
    edges: number;
    nodes: number;
    piers: number;
  };
}

export function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function cellCoords(x: number, z: number): [number, number] {
  return [Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)];
}

function emptyCellMap(
  base: CityMapFile,
  id: string,
  cx: number,
  cz: number,
): CityMapFile {
  return {
    ...base,
    id: `${base.id}-${id}`,
    name: id,
    areas: base.areas ?? [],
    surfaces: [],
    roads: { nodes: [], edges: [] },
    lots: [],
    pads: [],
    piers: [],
    boats: [],
    slips: [],
    props: [],
    fountains: [],
    sprinklers: [],
    content: undefined,
  };
}

function sliceMapIntoCells(
  source: CityMapFile,
  zone: CellZone,
  offsetX: number,
  offsetZ: number,
  clipBounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null,
  out: Map<string, WorldCell>,
): void {
  const nodeMap = new Map(source.roads.nodes.map((n) => [n.id, n]));
  const cellLots = new Map<string, MapLotDef[]>();
  const cellProps = new Map<string, MapPropDef[]>();
  const cellSurfs = new Map<string, MapSurfaceDef[]>();
  const cellEdges = new Map<string, CityMapFile['roads']['edges'][number][]>();
  const cellPiers = new Map<string, CityMapFile['piers']>();

  const ensure = (cx: number, cz: number): string => {
    const k = cellKey(cx, cz);
    if (!cellLots.has(k)) {
      cellLots.set(k, []);
      cellProps.set(k, []);
      cellSurfs.set(k, []);
      cellEdges.set(k, []);
      cellPiers.set(k, []);
    }
    return k;
  };

  for (const lot of source.lots) {
    const x = lot.x + offsetX;
    const z = lot.z + offsetZ;
    if (clipBounds && (x < clipBounds.minX || x > clipBounds.maxX || z < clipBounds.minZ || z > clipBounds.maxZ)) continue;
    const [cx, cz] = cellCoords(x, z);
    cellLots.get(ensure(cx, cz))!.push({ ...lot, x, z });
  }

  for (const p of source.props ?? []) {
    const x = p.x + offsetX;
    const z = p.z + offsetZ;
    if (clipBounds && (x < clipBounds.minX || x > clipBounds.maxX || z < clipBounds.minZ || z > clipBounds.maxZ)) continue;
    const [cx, cz] = cellCoords(x, z);
    cellProps.get(ensure(cx, cz))!.push({ ...p, x, z });
  }

  for (const s of source.surfaces ?? []) {
    if (!s.poly?.length) continue;
    let sx = 0, sz = 0;
    for (const [px, pz] of s.poly) { sx += px + offsetX; sz += pz + offsetZ; }
    sx /= s.poly.length; sz /= s.poly.length;
    if (clipBounds && (sx < clipBounds.minX || sx > clipBounds.maxX || sz < clipBounds.minZ || sz > clipBounds.maxZ)) continue;
    const [cx, cz] = cellCoords(sx, sz);
    cellSurfs.get(ensure(cx, cz))!.push({
      ...s,
      poly: s.poly.map(([px, pz]) => [px + offsetX, pz + offsetZ] as [number, number]),
    });
  }

  for (const edge of source.roads.edges) {
    const na = nodeMap.get(edge.a);
    const nb = nodeMap.get(edge.b);
    if (!na || !nb) continue;
    const mx = (na.x + nb.x) * 0.5 + offsetX;
    const mz = (na.z + nb.z) * 0.5 + offsetZ;
    if (clipBounds && (mx < clipBounds.minX || mx > clipBounds.maxX || mz < clipBounds.minZ || mz > clipBounds.maxZ)) continue;
    const [cx, cz] = cellCoords(mx, mz);
    cellEdges.get(ensure(cx, cz))!.push(edge);
  }

  for (const pier of source.piers ?? []) {
    const x = pier.x + offsetX;
    const z = pier.z + offsetZ;
    const [cx, cz] = cellCoords(x, z);
    cellPiers.get(ensure(cx, cz))!.push({ ...pier, x, z });
  }

  const shiftedAreas = (source.areas ?? []).map((a) => ({
    ...a,
    poly: a.poly.map(([px, pz]) => [px + offsetX, pz + offsetZ] as [number, number]),
  }));

  for (const k of cellLots.keys()) {
    const [cx, cz] = k.split(',').map(Number);
    const edges = cellEdges.get(k)!;
    const usedNodes = new Set<string>();
    for (const e of edges) { usedNodes.add(e.a); usedNodes.add(e.b); }
    const nodes = [...usedNodes]
      .map((nid) => nodeMap.get(nid))
      .filter((n): n is NonNullable<typeof n> => !!n)
      .map((n) => ({ ...n, x: n.x + offsetX, z: n.z + offsetZ }));

    const baseShifted: CityMapFile = { ...source, areas: shiftedAreas };
    const map = emptyCellMap(baseShifted, `${zone}_${cx}_${cz}`, cx, cz);
    map.lots = cellLots.get(k)!;
    map.props = cellProps.get(k)!;
    map.surfaces = cellSurfs.get(k)!;
    map.roads = { nodes, edges };
    const piers = cellPiers.get(k)!;
    map.piers = piers;

    // Preserve real pier boats/slips near Sterling
    if (zone === 'sterling' && piers.length > 0 && source.boats?.length) {
      map.boats = source.boats.map((b) => ({ ...b, x: b.x + offsetX, z: b.z + offsetZ }));
    }

    const existing = out.get(k);
    if (existing) {
      // Merge overlapping border cell (e.g. highway meeting Sterling at x = 2048)
      const seenN = new Set(existing.map.roads.nodes.map((n) => n.id));
      const mergedNodes = [...existing.map.roads.nodes, ...nodes.filter((n) => !seenN.has(n.id))];
      const mergedEdges = [...existing.map.roads.edges, ...edges];
      const mergedLots = [...existing.map.lots, ...map.lots];
      const mergedProps = [...(existing.map.props ?? []), ...map.props];
      const mergedSurfs = [...(existing.map.surfaces ?? []), ...(map.surfaces ?? [])];
      const mergedPiers = [...(existing.map.piers ?? []), ...piers];
      existing.map = {
        ...existing.map,
        lots: mergedLots,
        props: mergedProps,
        surfaces: mergedSurfs,
        roads: { nodes: mergedNodes, edges: mergedEdges },
        piers: mergedPiers,
      };
      existing.stats = {
        lots: mergedLots.length,
        props: mergedProps.length,
        edges: mergedEdges.length,
        nodes: mergedNodes.length,
        piers: mergedPiers.length,
      };
      if (zone === 'sterling') existing.zone = 'sterling';
      continue;
    }

    out.set(k, {
      id: k,
      cx,
      cz,
      zone,
      minX: cx * CELL_SIZE,
      maxX: (cx + 1) * CELL_SIZE,
      minZ: cz * CELL_SIZE,
      maxZ: (cz + 1) * CELL_SIZE,
      centerX: (cx + 0.5) * CELL_SIZE,
      centerZ: (cz + 0.5) * CELL_SIZE,
      map,
      stats: {
        lots: map.lots.length,
        props: map.props.length,
        edges: edges.length,
        nodes: nodes.length,
        piers: map.piers?.length ?? 0,
      },
    });
  }
}

function buildHighwayCells(cityBase: CityMapFile, out: Map<string, WorldCell>): void {
  const numSegs = (HIGHWAY_END_X - HIGHWAY_START_X) / CELL_SIZE; // 6 cells
  for (let i = 0; i < numSegs; i++) {
    const x0 = HIGHWAY_START_X + i * CELL_SIZE;
    const x1 = x0 + CELL_SIZE;
    const cx = Math.floor(x0 / CELL_SIZE);
    const cz = 0;
    const k = cellKey(cx, cz);
    const map = emptyCellMap(cityBase, `highway_${cx}_${cz}`, cx, cz);
    map.areas = [];
    map.roads = {
      nodes: [
        { id: `hw_${i}_a`, x: x0, z: ROUTE_Z },
        { id: `hw_${i}_b`, x: x1, z: ROUTE_Z },
      ],
      edges: [
        { a: `hw_${i}_a`, b: `hw_${i}_b`, style: 'highway', width: 20, lanes: [2, 2], major: true },
      ],
    };
    const props: MapPropDef[] = [];
    // Real streetlamps & guard bollards every 32 m along both shoulders
    for (let x = x0 + 16; x < x1; x += 32) {
      props.push({ kind: 'streetlamp', x, z: ROUTE_Z - 11.5, heading: 0 });
      props.push({ kind: 'streetlamp', x, z: ROUTE_Z + 11.5, heading: Math.PI });
      props.push({ kind: 'bollard', x, z: ROUTE_Z - 10.2, heading: 0 });
      props.push({ kind: 'bollard', x, z: ROUTE_Z + 10.2, heading: 0 });
    }
    // Roadside coastal pines / trees spaced outside the shoulder
    for (let x = x0 + 24; x < x1; x += 48) {
      props.push({ kind: 'tree_round', x, z: ROUTE_Z - 26 - ((i * 7) % 8), heading: x * 0.13 });
      props.push({ kind: 'tree_round', x, z: ROUTE_Z + 28 + ((i * 5) % 8), heading: x * 0.21 });
    }
    map.props = props;
    out.set(k, {
      id: k,
      cx,
      cz,
      zone: 'highway',
      minX: x0,
      maxX: x1,
      minZ: 0,
      maxZ: CELL_SIZE,
      centerX: x0 + CELL_SIZE * 0.5,
      centerZ: ROUTE_Z,
      map,
      stats: { lots: 0, props: props.length, edges: 1, nodes: 2, piers: 0 },
    });
  }
}

export async function loadOneWorldCells(assetBase: string): Promise<{
  cells: Map<string, WorldCell>;
  totals: { cityCells: number; highwayCells: number; sterlingCells: number; lots: number; props: number; edges: number };
}> {
  const [cityRes, sterlingRes] = await Promise.all([
    fetch(`${assetBase}city.json`),
    fetch(`${assetBase}sterling.json`),
  ]);
  if (!cityRes.ok) throw new Error(`city.json: ${cityRes.status}`);
  if (!sterlingRes.ok) throw new Error(`sterling.json: ${sterlingRes.status}`);
  const city = (await cityRes.json()) as CityMapFile;
  const sterling = (await sterlingRes.json()) as CityMapFile;

  const cells = new Map<string, WorldCell>();
  // Exclude the far stub link node at x = 1051 so The City spans cleanly [-512, +512]
  sliceMapIntoCells(city, 'city', 0, 0, { minX: -CITY_HALF - 4, maxX: CITY_HALF + 4, minZ: -CITY_HALF - 4, maxZ: CITY_HALF + 4 }, cells);
  buildHighwayCells(city, cells);
  sliceMapIntoCells(sterling, 'sterling', STERLING_OFFSET_X, STERLING_OFFSET_Z, null, cells);

  let cityCells = 0, highwayCells = 0, sterlingCells = 0, lots = 0, props = 0, edges = 0;
  for (const c of cells.values()) {
    if (c.zone === 'city') cityCells++;
    else if (c.zone === 'highway') highwayCells++;
    else sterlingCells++;
    lots += c.stats.lots;
    props += c.stats.props;
    edges += c.stats.edges;
  }
  return { cells, totals: { cityCells, highwayCells, sterlingCells, lots, props, edges } };
}
