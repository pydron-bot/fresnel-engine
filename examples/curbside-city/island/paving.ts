/** Where a town by the sea is paved, and with what: from its map and its field alone, without three.js (`town/plain.ts`). */
import { allAtOnce, type Steps } from '../../../src/core/steps';
import type { CityMapFile } from '../../../src/kits/urban/index';
import { distanceSteps, type IslandField } from './islandField';

/** What a cell is paved with: the shops' tiles, a square's wave, the beach walk's boards, a car park; or a kept lawn. */
export const PAVED = { none: 0, tiles: 1, wave: 2, boards: 3, asphalt: 4, lawn: 5 } as const;
const KIND: Readonly<Record<string, number>> = { plaza: PAVED.wave, paved: PAVED.boards, carpark: PAVED.asphalt, waste: PAVED.tiles, park: PAVED.lawn };
/** Tiles reach this far out from a shop's or a hotel's walls, m. */
export const FORECOURT = 6.5;
export interface CoastPaving { /** Per cell of the field, {@link PAVED}. */ kind: Uint8Array; /** + inside the paving, − outside, m. */ edge: Float32Array; /** How open the sky is over a cell between the walls, 0..1. */ open: Float32Array }

/** Where a town's paving lies: its squares, and a forecourt round every building that isn't a house. */
export function planPaving(map: Pick<CityMapFile, 'surfaces' | 'lots'>, f: IslandField): CoastPaving {
  return allAtOnce(planPavingSteps(map, f));
}

/** Sliced version of {@link planPaving}. */
export function* planPavingSteps(map: Pick<CityMapFile, 'surfaces' | 'lots'>, f: IslandField): Steps<CoastPaving> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  const n = f.cols * f.rows, kind = new Uint8Array(n), hard = new Uint8Array(n), wall = new Uint8Array(n);
  if (f.urban) for (let i = 0; i < n; i++) {
    if (f.urban[i]) kind[i] = KIND[map.surfaces[f.urban[i] - 1].kind] ?? PAVED.tiles;
    if ((i & 32767) === 32767 && now() - since >= 4) { yield 'the ground'; since = now(); }
  }
  for (let li = 0; li < map.lots.length; li++) {
    const l = map.lots[li];
    const house = l.kind === 'house' || l.kind === 'trailer', s = Math.sin(l.rot), c = Math.cos(l.rot), out = house ? 0 : FORECOURT, r = Math.hypot(l.w, l.d) / 2 + out;
    for (let row = Math.max(0, Math.floor((l.z - r - f.minZ) / f.cell)); row <= Math.min(f.rows - 1, (l.z + r - f.minZ) / f.cell); row++) {
      for (let col = Math.max(0, Math.floor((l.x - r - f.minX) / f.cell)); col <= Math.min(f.cols - 1, (l.x + r - f.minX) / f.cell); col++) {
        const dx = f.minX + (col + 0.5) * f.cell - l.x, dz = f.minZ + (row + 0.5) * f.cell - l.z, a = Math.abs(dx * c - dz * s) - l.w / 2, b = Math.abs(dx * s + dz * c) - l.d / 2, i = row * f.cols + col;
        if (a < 0 && b < 0) wall[i] = 1;
        if (a < out && b < out && !house && f.coast[i] > 0 && (f.sand.length === 1 || f.sand[i] < 0) && (!kind[i] || kind[i] === PAVED.lawn)) kind[i] = PAVED.tiles;
      }
    }
    if ((li & 7) === 7 && now() - since >= 4) { yield 'the ground'; since = now(); }
  }
  for (let i = 0; i < n; i++) hard[i] = kind[i] && kind[i] !== PAVED.lawn ? 1 : 0;
  yield 'the ground';
  const edge = yield* distanceSteps(hard, f.cols, f.rows, f.cell);
  const toWall = yield* distanceSteps(wall, f.cols, f.rows, f.cell);
  const open = new Float32Array(n);
  since = now();
  for (let i = 0; i < n; i++) {
    open[i] = 1 - 0.55 * Math.exp(Math.min(0, toWall[i]) / 1.6);
    if ((i & 16383) === 16383 && now() - since >= 4) { yield 'the ground'; since = now(); }
  }
  // The edge runs between cells: those just past it keep their neighbour's paving.
  for (let pass = 0; pass < 2; pass++) {
    const was = kind.slice();
    for (let i = f.cols; i < n - f.cols; i++) {
      if (!hard[i] && edge[i] > -6 && (was[i] === PAVED.none || was[i] === PAVED.lawn)) for (const o of [1, -1, f.cols, -f.cols]) if (was[i + o] && was[i + o] !== PAVED.lawn) { kind[i] = was[i + o] | (was[i] === PAVED.lawn ? 8 : was[i] & 8); break; }
      if ((i & 32767) === 32767 && now() - since >= 4) { yield 'the ground'; since = now(); }
    }
    yield 'the ground';
  }
  return { kind, edge, open };
}

const plans = new WeakMap<IslandField, CoastPaving>();
/** {@link planPaving}, worked out once for a map's ground. */
export function pavingOf(map: Pick<CityMapFile, 'surfaces' | 'lots'>, f: IslandField): CoastPaving {
  return allAtOnce(pavingOfSteps(map, f));
}

/** {@link pavingOf}, a piece at a time. */
export function* pavingOfSteps(map: Pick<CityMapFile, 'surfaces' | 'lots'>, f: IslandField): Steps<CoastPaving> {
  let plan = plans.get(f);
  if (!plan) plans.set(f, (plan = yield* planPavingSteps(map, f)));
  return plan;
}
/** This is it, worked out elsewhere. */
export const setPaving = (f: IslandField, plan: CoastPaving): void => void plans.set(f, plan);

/** Whether (x, z) is paved in it. */
export function pavedAt({ edge }: CoastPaving, f: IslandField, x: number, z: number): boolean {
  const c = Math.floor((x - f.minX) / f.cell), r = Math.floor((z - f.minZ) / f.cell);
  return c >= 0 && r >= 0 && c < f.cols && r < f.rows && edge[r * f.cols + c] > -0.3;
}
