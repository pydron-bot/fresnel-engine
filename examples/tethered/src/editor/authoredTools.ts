// Native Editor World-Data Tools (Phase 6): promotes terrain heightfields,
// vehicle pads (bike/hammer/apc/tank/kestrel), destructible shutters, Relay
// Control points, and community map rotation out of read-only blobs.
// Pure functions over EditorDoc so everything participates in Undo/Redo and unit tests.

import type { Box, V3 } from '../sim/math.ts';
import type { Terrain } from '../sim/terrain.ts';
import type { VehicleKind, VehiclePad } from '../sim/vehicles.ts';
import type { EditorDoc } from './doc.ts';

function ensureAuthored(doc: EditorDoc) {
  doc.authored ??= {};
  return doc.authored;
}

/** Initialize a flat heightfield grid if the map doesn't have terrain yet. */
export function ensureTerrain(doc: EditorDoc, halfX = 60, halfZ = 40, cell = 4): Terrain {
  const a = ensureAuthored(doc);
  if (!a.terrain) {
    const nx = Math.max(4, Math.floor((halfX * 2) / cell) + 1);
    const nz = Math.max(4, Math.floor((halfZ * 2) / cell) + 1);
    a.terrain = { x0: -halfX, z0: -halfZ, cell, nx, nz, h: new Array(nx * nz).fill(0) };
  }
  return a.terrain;
}

export type TerrainBrushMode = 'raise' | 'lower' | 'flatten';

/** Apply a smooth circular brush stroke to `doc.authored.terrain` heights. */
export function sculptTerrain(
  doc: EditorDoc,
  cx: number,
  cz: number,
  radius: number,
  amount: number,
  mode: TerrainBrushMode,
  flattenY = 0,
): number {
  const t = ensureTerrain(doc);
  let touched = 0;
  for (let iz = 0; iz < t.nz; iz++) {
    const wz = t.z0 + iz * t.cell;
    for (let ix = 0; ix < t.nx; ix++) {
      const wx = t.x0 + ix * t.cell;
      const d = Math.hypot(wx - cx, wz - cz);
      if (d > radius) continue;
      const k = 1 - (d / Math.max(0.01, radius)) ** 2;
      const idx = iz * t.nx + ix;
      if (mode === 'raise') t.h[idx] += amount * k;
      else if (mode === 'lower') t.h[idx] -= amount * k;
      else t.h[idx] += (flattenY - t.h[idx]) * Math.min(1, k * amount);
      t.h[idx] = Math.round(t.h[idx] * 100) / 100;
      touched++;
    }
  }
  return touched;
}

export function addVehiclePad(doc: EditorDoc, kind: VehicleKind, team: number, pos: V3, yaw = 0): VehiclePad {
  const a = ensureAuthored(doc);
  a.vehicles ??= [];
  const pad: VehiclePad = { kind, team, pos: { ...pos }, yaw };
  a.vehicles.push(pad);
  return pad;
}

export function removeVehiclePad(doc: EditorDoc, index: number): void {
  const a = ensureAuthored(doc);
  if (!a.vehicles) return;
  a.vehicles.splice(index, 1);
  if (!a.vehicles.length) delete a.vehicles;
}

export function addShutter(doc: EditorDoc, box: Box): void {
  const a = ensureAuthored(doc);
  a.shutters ??= [];
  a.shutters.push({ box: { min: { ...box.min }, max: { ...box.max } } });
}

export function removeShutter(doc: EditorDoc, index: number): void {
  const a = ensureAuthored(doc);
  if (!a.shutters) return;
  a.shutters.splice(index, 1);
  if (!a.shutters.length) delete a.shutters;
}

export function addRelay(doc: EditorDoc, pos: V3): void {
  const a = ensureAuthored(doc);
  a.relays ??= [];
  a.relays.push({ x: pos.x, y: pos.y, z: pos.z });
}

export function removeRelay(doc: EditorDoc, index: number): void {
  const a = ensureAuthored(doc);
  if (!a.relays) return;
  a.relays.splice(index, 1);
  if (!a.relays.length) delete a.relays;
}

const ROTATION_KEY = 'tethered.communityRotation';

export function loadRotation(storage?: Pick<Storage, 'getItem'>): string[] {
  try {
    const raw = (storage ?? localStorage).getItem(ROTATION_KEY);
    const arr = JSON.parse(raw ?? '[]');
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleRotation(id: string, storage?: Pick<Storage, 'getItem' | 'setItem'>): string[] {
  const st = storage ?? localStorage;
  const cur = new Set(loadRotation(st));
  if (cur.has(id)) cur.delete(id);
  else cur.add(id);
  const out = [...cur];
  try {
    st.setItem(ROTATION_KEY, JSON.stringify(out));
  } catch {
    /* ignore quota errors */
  }
  return out;
}
