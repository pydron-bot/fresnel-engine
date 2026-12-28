import type { Box, V3 } from '../../tethered/src/sim/math.ts';
import type { VehicleKind } from '../../tethered/src/sim/vehicles.ts';
import type { EditorDoc } from '../../tethered/src/editor/doc.ts';
import {
  addVehiclePad,
  addRelay,
  addShutter,
  removeRelay,
  removeShutter,
  removeVehiclePad,
} from '../../tethered/src/editor/authoredTools.ts';

export type FixtureKind = 'vehicle' | 'relay' | 'shutter' | 'gate';
export type Ref = { kind: FixtureKind; index: number };
export type Footprint = { x: number; z: number; yaw: number; width: number; depth: number };
export type Fixture = Ref & Footprint & { label: string };
export type Point = { x: number; z: number };
type Pad = { radius?: number; yaw?: number };
function place(p: V3, pad: Pad, radius: number): Footprint {
  const width = 2 * (pad.radius ?? radius);
  return { x: p.x, z: p.z, yaw: pad.yaw ?? 0, width, depth: width };
}
function rect(b: Box): Footprint {
  return {
    x: (b.min.x + b.max.x) / 2,
    z: (b.min.z + b.max.z) / 2,
    width: b.max.x - b.min.x,
    depth: b.max.z - b.min.z,
    yaw: 0,
  };
}
export function fixtures(d: EditorDoc): Fixture[] {
  const out: Fixture[] = [];
  d.authored?.vehicles?.forEach((v, index) =>
    out.push({ kind: 'vehicle', label: v.kind, index, ...place(v.pos, v, 3) }),
  );
  if (d.mode === 'assault') {
    d.gates.forEach((b, index) => out.push({ kind: 'gate', label: 'Shield gate', index, ...rect(b) }));
  } else {
    d.authored?.relays?.forEach((p, index) =>
      out.push({ kind: 'relay', label: 'Relay', index, ...place(p, p as Pad, 7) }),
    );
    d.authored?.shutters?.forEach((s, index) =>
      out.push({ kind: 'shutter', label: 'Breakable gate', index, ...rect(s.box) }),
    );
  }
  return out;
}
export function writeFixture(d: EditorDoc, ref: Ref, f: Footprint) {
  const { x, z, width, depth, yaw } = f;
  if (![x, z, width, depth, yaw].every(Number.isFinite) || width <= 0 || depth <= 0)
    throw Error('Choose a valid size and position.');
  const { kind, index } = ref;
  if (kind === 'vehicle' || kind === 'relay') {
    const v = kind === 'vehicle' ? d.authored!.vehicles![index] : d.authored!.relays![index];
    const pos = 'pos' in v ? v.pos : v;
    pos.x = x;
    pos.z = z;
    Object.assign(v, { yaw, radius: width / 2 });
  } else {
    const b = kind === 'gate' ? d.gates[index] : d.authored!.shutters![index].box;
    Object.assign(b.min, { x: x - width / 2, z: z - depth / 2 });
    Object.assign(b.max, { x: x + width / 2, z: z + depth / 2 });
  }
}
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
/** Collision boxes are axis aligned. Turn those in quarter turns and keep their center fixed. */
export function transform(f: Fixture, action: 'move' | 'size' | 'turn', from: Point, to: Point): Footprint {
  const out = { ...f };
  const dx = to.x - from.x,
    dz = to.z - from.z;
  const gate = f.kind === 'gate' || f.kind === 'shutter';
  if (action === 'move') {
    out.x = clamp(Math.round((f.x + dx) * 2) / 2, -400 + f.width / 2, 400 - f.width / 2);
    out.z = clamp(Math.round((f.z + dz) * 2) / 2, -400 + f.depth / 2, 400 - f.depth / 2);
  } else if (action === 'turn') {
    const a = Math.atan2(to.x - f.x, f.z - to.z) - Math.atan2(from.x - f.x, f.z - from.z);
    if (gate) {
      if (Math.round(a / (Math.PI / 2)) % 2) [out.width, out.depth] = [f.depth, f.width];
    } else out.yaw = Math.atan2(Math.sin(f.yaw - a), Math.cos(f.yaw - a));
  } else if (gate) {
    out.width = clamp(f.width + 2 * dx, 0.25, 80);
    out.depth = clamp(f.depth + 2 * dz, 0.25, 80);
  } else {
    out.width = out.depth =
      2 * clamp(f.width / 2 + Math.hypot(to.x - f.x, to.z - f.z) - Math.hypot(from.x - f.x, from.z - f.z), 1, 20);
  }
  return out;
}
export function addFixture(d: EditorDoc, kind: FixtureKind, pos: V3, model: VehicleKind = 'bike') {
  if (kind === 'vehicle') addVehiclePad(d, model, -1, pos);
  else if (kind === 'relay') {
    if (d.mode === 'assault' || (d.authored?.relays?.length ?? 0) >= 3)
      throw Error('Use up to three relays outside Assault.');
    addRelay(d, pos);
  } else {
    const { x, y, z } = pos;
    const b = { min: { x: x - 3, y, z: z - 0.5 }, max: { x: x + 3, y: y + 4, z: z + 0.5 } };
    if (d.mode === 'assault') d.gates.push({ ...b, uid: d.nextUid++, opens: d.stages[1]?.uid ?? 0 });
    else addShutter(d, b);
  }
}
export function removeFixture(d: EditorDoc, { kind, index }: Ref) {
  switch (kind) {
    case 'relay':
      return removeRelay(d, index);
    case 'vehicle':
      return removeVehiclePad(d, index);
    case 'shutter':
      return removeShutter(d, index);
    case 'gate':
      d.gates.splice(index, 1);
  }
}
