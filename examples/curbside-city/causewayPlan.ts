/**
 * Pure geometry planner for Curbside's roads over the water (`causewayPlan.ts`):
 * shared by `curbsideSea.ts` (so every foam collar wraps a real concrete pier column) and `causeways.ts`
 * (merged/instanced concrete decks, piers, expansion joints, breakable parapets, coastal lamps, perched gulls,
 * fishing lay-bys with anglers, distance boards, and twin cable-stayed Skyway towers).
 *
 * Pure: no three.js, directly testable under Vitest.
 */
import { coastDistance, type IslandField } from './island/islandField';
import type { RoadGraph } from './island/roadGraph';

/** Spacing between pier bents and transverse expansion joints along over-water spans, m. */
export const PIER_SPACING = 22;
/** Length of each modular breakable parapet/guardrail panel along the deck edge, m. */
export const PARAPET_SEG = 5.5;
/** Below this speed (m/s), a parapet holds a car on the bridge (60 km/h = 16.7 m/s). */
export const PARAPET_HOLD_SPEED = 29;
/** At or above this speed (m/s), a parapet breaks away and tumbles into the sea (150 km/h = 41.7 m/s). */
export const PARAPET_BREAK_SPEED = 34.5;
/** Deck fascia edge depth below asphalt (`y = 0.04` down to `-0.89`), m. */
export const DECK_THICKNESS = 0.93;
/** Offset from kerb outward to the pier column centre, m. */
export const PIER_OUT = 0.4;
/** Height of the Skyway's cable-stayed towers, m. */
export const TOWER_HEIGHT = 48;

export interface PierPoint {
  x: number;
  z: number;
  /** Deck tangent (unit length). */
  tx: number;
  tz: number;
  /** Deck half-width, m. */
  hw: number;
  /** Side of the deck (-1 left, +1 right). */
  side: -1 | 1;
  /** Waterline collar radius for `StormSea` (`collarAt`). */
  collarR: number;
  /** True for twin-tower main piers (extra heavy footing). */
  heavy: boolean;
}

export interface DeckEdgeSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  nx: number;
  nz: number;
  side: -1 | 1;
  hw: number;
  /** Height of deck top above sea level (0.04 for street-level causeways). */
  topY: number;
}

export interface ExpansionJoint {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  hw: number;
}

export interface ParapetSeg {
  x: number;
  z: number;
  /** Unit tangent along road. */
  tx: number;
  tz: number;
  /** Unit outward normal (pointing from road toward sea). */
  nx: number;
  nz: number;
  length: number;
  side: -1 | 1;
  edge: number;
  s: number;
  /** True if this segment borders the windward edge (receives storm spray over the rail). */
  spray: boolean;
}

export interface CausewayLamp {
  x: number;
  z: number;
  /** Direction arm reaches (unit vector, inward toward the road). */
  ix: number;
  iz: number;
  /** Lamp head world position (feeds `worldLight` lamp field so it lights the asphalt at night). */
  headX: number;
  headY: number;
  headZ: number;
  side: -1 | 1;
  /** True if a seagull perches on this lamp arm. */
  gull: boolean;
  /** Gull perch phase seed. */
  seed: number;
}

export interface BridgeTower {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  hw: number;
  height: number;
  /** Cable fan reach forward/back along deck, m. */
  reach: number;
}

export interface FishingLayby {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  side: -1 | 1;
  hw: number;
  length: number;
  depth: number;
  /** Angler world positions & outward look yaw. */
  anglers: { x: number; z: number; yaw: number; color: number; seed: number }[];
}

export interface DistanceBoard {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  side: -1 | 1;
  /** Distance readout label, e.g. `"2 km"`. */
  km: number;
}

export interface CausewayPlan {
  piers: PierPoint[];
  edges: DeckEdgeSeg[];
  joints: ExpansionJoint[];
  parapets: ParapetSeg[];
  lamps: CausewayLamp[];
  towers: BridgeTower[];
  laybys: FishingLayby[];
  boards: DistanceBoard[];
  spraySpots: { x: number; z: number; nx: number; nz: number }[];
  lampHeads: { x: number; y: number; z: number; color?: number }[];
}

const isOverWater = (field: IslandField, x: number, z: number, threshold = -0.8): boolean =>
  coastDistance(field, x, z) < threshold;

/**
 * Shared pier bent coordinates for both `curbsideSea.ts` (`collarAt`) and `causeways.ts` (concrete piers).
 * Every foam collar emitted for a road over water corresponds 1:1 to a rendered concrete pier column.
 */
export function planCausewayPiers(graph: RoadGraph, field: IslandField): PierPoint[] {
  const piers: PierPoint[] = [];
  const pt = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.length < 18) continue;
    const isCauseway = E.kind === 'causeway';
    const hw = E.width * 0.5;
    const count = Math.max(1, Math.floor(E.length / PIER_SPACING));
    const ra = graph.nodes[E.a].radius + 4;
    const rb = E.length - graph.nodes[E.b].radius - 4;
    for (let i = 1; i <= count; i++) {
      const s = (i / (count + 1)) * E.length;
      if (s < ra || s > rb) continue;
      graph.centre(e, s, pt);
      if (!isCauseway && !isOverWater(field, pt.x, pt.z, -1.0)) continue;
      if (isCauseway && !isOverWater(field, pt.x, pt.z, -0.5)) continue;
      const nx = -pt.tz, nz = pt.tx;
      const off = hw + PIER_OUT;
      for (const side of [-1, 1] as const) {
        const cx = pt.x + nx * off * side;
        const cz = pt.z + nz * off * side;
        if (!isOverWater(field, cx, cz, 0.2)) continue;
        piers.push({
          x: cx,
          z: cz,
          tx: pt.tx,
          tz: pt.tz,
          hw,
          side,
          collarR: 2.0,
          heavy: false,
        });
      }
    }
  }
  return piers;
}

/**
 * Full structural & visual plan for all over-water roads in `graph`.
 * Ensures zero props block drivable lanes, zero orphan foam collars, and clean spacing near linked crossing cuts.
 */
export function planCauseways(graph: RoadGraph, field: IslandField): CausewayPlan {
  const piers = planCausewayPiers(graph, field);
  const edges: DeckEdgeSeg[] = [];
  const joints: ExpansionJoint[] = [];
  const parapets: ParapetSeg[] = [];
  const lamps: CausewayLamp[] = [];
  const towers: BridgeTower[] = [];
  const laybys: FishingLayby[] = [];
  const boards: DistanceBoard[] = [];
  const spraySpots: { x: number; z: number; nx: number; nz: number }[] = [];
  const lampHeads: { x: number; y: number; z: number; color?: number }[] = [];

  const pt = { x: 0, z: 0, tx: 0, tz: 1 };
  const pPrev = { x: 0, z: 0, tx: 0, tz: 1 };
  const pNext = { x: 0, z: 0, tx: 0, tz: 1 };
  const anglerPalette = [0xe05a47, 0x2d7d9a, 0xe8b931, 0x4b8f5c, 0xd87a38];

  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.length < 22) continue;
    const isCauseway = E.kind === 'causeway';
    const hw = E.width * 0.5;
    const nodeA = graph.nodes[E.a];
    const nodeB = graph.nodes[E.b];
    const linkedEndA = Boolean(nodeA.linked);
    const linkedEndB = Boolean(nodeB.linked);
    const sStart = Math.max(nodeA.radius + 3, linkedEndA ? 24 : 6);
    const sEnd = Math.min(E.length - nodeB.radius - 3, E.length - (linkedEndB ? 24 : 6));
    if (sEnd <= sStart + 8) continue;

    // 1. Check whether this edge carries a significant over-water stretch.
    let wetSamples = 0;
    const checks = Math.max(3, Math.ceil((sEnd - sStart) / 20));
    for (let k = 0; k <= checks; k++) {
      graph.centre(e, sStart + ((sEnd - sStart) * k) / checks, pt);
      if (isOverWater(field, pt.x, pt.z, -1.0)) wetSamples++;
    }
    if (wetSamples === 0) continue;

    // 2. Deck edge fascia girders (runs along every over-water segment).
    const edgeStep = 11;
    const nEdge = Math.max(1, Math.ceil((sEnd - sStart) / edgeStep));
    for (let i = 0; i < nEdge; i++) {
      const sa = sStart + ((sEnd - sStart) * i) / nEdge;
      const sb = sStart + ((sEnd - sStart) * (i + 1)) / nEdge;
      graph.centre(e, sa, pPrev);
      graph.centre(e, sb, pNext);
      const mx = (pPrev.x + pNext.x) * 0.5;
      const mz = (pPrev.z + pNext.z) * 0.5;
      if (!isCauseway && !isOverWater(field, mx, mz, -0.4)) continue;
      if (isCauseway && !isOverWater(field, mx, mz, -0.1)) continue;
      const nax = -pPrev.tz, naz = pPrev.tx;
      const nbx = -pNext.tz, nbz = pNext.tx;
      const topY = E.deck ? 0.05 : 0.06;
      for (const side of [-1, 1] as const) {
        edges.push({
          ax: pPrev.x + nax * (hw + 0.15) * side,
          az: pPrev.z + naz * (hw + 0.15) * side,
          bx: pNext.x + nbx * (hw + 0.15) * side,
          bz: pNext.z + nbz * (hw + 0.15) * side,
          nx: ((nax + nbx) * 0.5) * side,
          nz: ((naz + nbz) * 0.5) * side,
          side,
          hw,
          topY,
        });
      }
    }

    // 3. Transverse expansion joints aligned to pier bents.
    const count = Math.max(1, Math.floor(E.length / PIER_SPACING));
    for (let i = 1; i <= count; i++) {
      const s = (i / (count + 1)) * E.length;
      if (s < sStart || s > sEnd) continue;
      graph.centre(e, s, pt);
      if (!isOverWater(field, pt.x, pt.z, -0.5)) continue;
      joints.push({
        x: pt.x,
        z: pt.z,
        tx: pt.tx,
        tz: pt.tz,
        nx: -pt.tz,
        nz: pt.tx,
        hw,
      });
    }

    // Only causeways receive the full parapet, coastal lamp, lay-by, distance board & tower kit.
    if (!isCauseway) continue;

    // 4. Plan fishing lay-by on long causeways (strictly clear of crossing run-on & junctions).
    let laybyS = -1;
    let laybySide: -1 | 1 = 1;
    if (E.length >= 260) {
      const candS = E.length * 0.42;
      // Avoid linked repeat stretch (keep lay-by on the town/mid-bay half of the bridge).
      const safeS = linkedEndB ? Math.min(candS, E.length - 165) : linkedEndA ? Math.max(candS, 165) : candS;
      if (safeS > sStart + 36 && safeS < sEnd - 36) {
        graph.centre(e, safeS, pt);
        if (isOverWater(field, pt.x, pt.z, -4.0)) {
          laybyS = safeS;
          laybySide = e % 2 === 0 ? 1 : -1;
          const nx = -pt.tz * laybySide, nz = pt.tx * laybySide;
          const depth = 4.8;
          const length = 26;
          const lx = pt.x + nx * (hw + depth * 0.5);
          const lz = pt.z + nz * (hw + depth * 0.5);
          const yaw = Math.atan2(nx, nz);
          const anglers: FishingLayby['anglers'] = [];
          for (let a = -1; a <= 1; a++) {
            const along = a * 6.8 + ((e + a) % 2) * 0.9;
            anglers.push({
              x: lx + pt.tx * along + nx * (depth * 0.3),
              z: lz + pt.tz * along + nz * (depth * 0.3),
              yaw,
              color: anglerPalette[(e * 3 + a + 2) % anglerPalette.length],
              seed: e * 17 + a * 5,
            });
          }
          laybys.push({ x: lx, z: lz, tx: pt.tx, tz: pt.tz, nx, nz, side: laybySide, hw, length, depth, anglers });
        }
      }
    }

    // 5. Modular breakable parapets / guardrails (skip the opening beside the fishing lay-by).
    const nPar = Math.max(2, Math.floor((sEnd - sStart) / PARAPET_SEG));
    for (let i = 0; i < nPar; i++) {
      const s = sStart + (i + 0.5) * ((sEnd - sStart) / nPar);
      graph.centre(e, s, pt);
      if (!isOverWater(field, pt.x, pt.z, -0.3)) continue;
      const nxBase = -pt.tz, nzBase = pt.tx;
      for (const side of [-1, 1] as const) {
        if (laybyS > 0 && side === laybySide && Math.abs(s - laybyS) < 13.5) continue;
        const nx = nxBase * side, nz = nzBase * side;
        const px = pt.x + nx * (hw + 0.42);
        const pz = pt.z + nz * (hw + 0.42);
        // Windward side faces ~32 deg (wind comes from (+0.85, +0.53) or (-0.85, -0.53)).
        const spray = nx * 0.85 + nz * 0.53 > 0.35;
        parapets.push({
          x: px,
          z: pz,
          tx: pt.tx,
          tz: pt.tz,
          nx,
          nz,
          length: (sEnd - sStart) / nPar - 0.14,
          side,
          edge: e,
          s,
          spray,
        });
        if (spray && i % 2 === 0) spraySpots.push({ x: px, z: pz, nx, nz });
      }
    }

    // 6. Coastal road lamps every 44 m (alternating sides, or paired near Skyway towers) + perched gulls.
    const lampStep = 44;
    let lampIdx = 0;
    for (let s = sStart + 18; s < sEnd - 18; s += lampStep, lampIdx++) {
      graph.centre(e, s, pt);
      if (!isOverWater(field, pt.x, pt.z, -0.8)) continue;
      const nxBase = -pt.tz, nzBase = pt.tx;
      const sides: readonly (-1 | 1)[] = E.length >= 260 ? [-1, 1] : [lampIdx % 2 === 0 ? 1 : -1];
      for (const side of sides) {
        if (laybyS > 0 && side === laybySide && Math.abs(s - laybyS) < 15) continue;
        const ix = -nxBase * side, iz = -nzBase * side;
        const px = pt.x + nxBase * (hw + 0.72) * side;
        const pz = pt.z + nzBase * (hw + 0.72) * side;
        const headX = px + ix * 2.4;
        const headY = 8.4;
        const headZ = pz + iz * 2.4;
        lamps.push({
          x: px,
          z: pz,
          ix,
          iz,
          headX,
          headY,
          headZ,
          side,
          gull: (lampIdx + (side > 0 ? 0 : 1)) % 2 === 0,
          seed: e * 31 + lampIdx * 7 + (side > 0 ? 3 : 0),
        });
        lampHeads.push({ x: headX, y: headY, z: headZ, color: 0xffd296 });
      }
    }

    // 7. Signature twin cable-stayed towers on major causeway spans (visible from both towns).
    if (E.length >= 260) {
      const midA = linkedEndB ? E.length * 0.34 : linkedEndA ? E.length * 0.66 : E.length * 0.38;
      const midB = linkedEndB ? Math.min(E.length - 125, midA + 108) : linkedEndA ? Math.max(125, midA - 108) : E.length * 0.62;
      const tPositions = Math.abs(midB - midA) > 78 ? [midA, midB] : [(sStart + sEnd) * 0.5];
      for (const ts of tPositions) {
        if (ts < sStart + 38 || ts > sEnd - 38) continue;
        graph.centre(e, ts, pt);
        if (!isOverWater(field, pt.x, pt.z, -2.5)) continue;
        const nx = -pt.tz, nz = pt.tx;
        towers.push({
          x: pt.x,
          z: pt.z,
          tx: pt.tx,
          tz: pt.tz,
          nx,
          nz,
          hw: hw + 1.0,
          height: TOWER_HEIGHT,
          reach: 44,
        });
        // Mark nearby piers as heavy tower footings.
        for (const p of piers) {
          if (Math.hypot(p.x - pt.x, p.z - pt.z) < hw + 14) {
            p.heavy = true;
            p.collarR = 3.2;
          }
        }
      }
    }

    // 8. Distance boards mid-causeway on longer crossings.
    if (E.length >= 220) {
      const bs = sStart + (sEnd - sStart) * 0.5;
      if (!(laybyS > 0 && Math.abs(bs - laybyS) < 20)) {
        graph.centre(e, bs, pt);
        if (isOverWater(field, pt.x, pt.z, -1.0)) {
          boards.push({
            x: pt.x + (-pt.tz) * (hw + 1.3),
            z: pt.z + pt.tx * (hw + 1.3),
            tx: pt.tx,
            tz: pt.tz,
            nx: -pt.tz,
            nz: pt.tx,
            side: 1,
            km: 1,
          });
        }
      }
    }
  }

  return { piers, edges, joints, parapets, lamps, towers, laybys, boards, spraySpots, lampHeads };
}
